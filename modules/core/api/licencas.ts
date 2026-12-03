/**
 * Rotas de administração de licenças de módulo (tenant → perfil → usuário; RN-CORE-01/02/03). Só `admin`
 * (ação `modulo.gerir_licencas` do manifesto; a API revalida). Escrevem `plataforma.tenant_modulo`,
 * `plataforma.perfil_modulo` e `plataforma.usuario_modulo` por `ctx.comTenant` (RLS) e, na MESMA transação,
 * publicam `core.usuario.modulos_alterados@1` (outbox) e gravam a auditoria (RN-AUD-01). A licença vale na
 * requisição seguinte do usuário (a plataforma recalcula a cada chamada; `versao_licencas` muda no `/me/modulos`).
 * - O `core` nunca desliga em nenhum nível (RN-CORE-01 → 422).
 * - Exceção do usuário só REMOVE (esclarecimento do doc 03).
 */
import { MODULOS, PERFIS, TIPOS_LICENCA, ehModulo, ErroNaoEncontrado, ErroRegraNegocio, type ClienteBanco, type ContextoBase, type ModuloId, type Perfil, type RotaModulo } from '@macuxi/platform-sdk';
import { z } from 'zod';
import { LicencasDaEmpresaSchema, AlterarLicencaRequestSchema, EVENTO_MODULOS_ALTERADOS, ModuloIdSchema, PerfilSchema, type LicencasEstado, type ModulosAlterados } from '../contracts';
import { podeDesativarModulo } from '../domain';

const modulosDe = (rows: readonly { modulo: string }[]): ModuloId[] => rows.map((r) => r.modulo).filter(ehModulo);

/** Dependências entre módulos (RN-CORE-03), quando a plataforma as fornece no contexto (`ctx.dependencias`). */
export function dependenciasDoContexto(ctx: ContextoBase): Record<string, ModuloId[]> {
  const d = (ctx as { dependencias?: Readonly<Partial<Record<ModuloId, readonly ModuloId[]>>> }).dependencias;
  if (!d) return {};
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, [...(v ?? [])]]));
}

export async function lerEstadoDeLicencas(db: ClienteBanco, dependencias: Record<string, ModuloId[]>, somenteComAcesso = false): Promise<LicencasEstado> {
  const tenant = await db.query<{ modulo: string; ativo: boolean }>('select modulo, ativo from plataforma.tenant_modulo where deleted_at is null');
  const perfis = await db.query<{ perfil: string; modulo: string }>('select perfil, modulo from plataforma.perfil_modulo where deleted_at is null');
  // O perfil da empresa do usuário pela mesma função que a API usa nos módulos efetivos (`plataforma.perfis_do_usuario`, já na
  // ordem dela; RN-CORE-54: um só); sem vínculo (usuário antigo), o código do perfil padrão de `core.usuario.perfil`
  const usuarios = await db.query<{ id: string; nome: string; email: string; perfil: Perfil; perfil_codigo: string }>(
    `select u.id, u.nome, u.email, u.perfil,
            coalesce((select p.codigo from plataforma.perfis_do_usuario(u.id) p limit 1), u.perfil) as perfil_codigo
       from core.usuario u where u.deleted_at is null and u.ativo and (not $1::boolean or u.acessa_sistema) order by u.nome, u.id`, [somenteComAcesso],
  );
  const removidos = await db.query<{ usuario_id: string; modulo: string }>("select usuario_id, modulo from plataforma.usuario_modulo where efeito = 'remover' and deleted_at is null");
  const tenantMapa: Record<string, boolean> = {};
  for (const m of MODULOS) tenantMapa[m] = m === 'core';
  for (const l of tenant.rows) if (ehModulo(l.modulo)) tenantMapa[l.modulo] = l.ativo || l.modulo === 'core';
  const perfisMapa: Record<string, ModuloId[]> = Object.fromEntries(PERFIS.map((p) => [p, [] as ModuloId[]]));
  for (const l of perfis.rows) if (ehModulo(l.modulo)) (perfisMapa[l.perfil] ??= []).push(l.modulo);
  return {
    modulos: [...MODULOS],
    dependencias,
    tenant: tenantMapa,
    perfis: perfisMapa,
    usuarios: usuarios.rows.map((u) => ({
      ...u,
      removidos: modulosDe(removidos.rows.filter((r) => r.usuario_id === u.id)),
    })),
  };
}

function recusarCore(modulo: ModuloId, ativo: boolean): void {
  if (!ativo && !podeDesativarModulo(modulo)) {
    throw new ErroRegraNegocio('RN-CORE-01', 'O módulo Core faz parte de todas as licenças e não pode ser desativado.');
  }
}

const ModuloParam = z.object({ modulo: ModuloIdSchema });
const PerfilModuloParam = z.object({ perfil: PerfilSchema, modulo: ModuloIdSchema });
const UsuarioModuloParam = z.object({ id: z.string().uuid(), modulo: ModuloIdSchema });

type Gravacao = { antes: boolean; depois: boolean; evento: ModulosAlterados; entidadeId: string | null };

/** Grava auditoria e evento dentro da transação já aberta. */
async function auditarEPublicar(
  ctx: ContextoBase,
  db: ClienteBanco,
  tx: Parameters<Parameters<ContextoBase['comTenant']>[0]>[1],
  g: Gravacao,
): Promise<void> {
  await db.query(
    `insert into plataforma.auditoria (tenant_id, usuario_id, modulo, acao, entidade, entidade_id, antes, depois, request_id)
     values (plataforma.tenant_atual(), $1, 'core', 'licenca.alterar', 'licenca', $2, $3::jsonb, $4::jsonb, $5)`,
    [ctx.usuario.id, g.entidadeId, JSON.stringify({ ativo: g.antes }), JSON.stringify(g.evento), ctx.requestId],
  );
  if (g.antes !== g.depois) await tx.publicar(EVENTO_MODULOS_ALTERADOS, g.evento, g.entidadeId);
}

export const rotasDeLicencas: readonly RotaModulo[] = [
  {
    metodo: 'GET',
    caminho: 'empresa/licencas',
    superficie: 'bko',
    acao: 'acesso.portal',
    carteira: 'nao_se_aplica',
    query: z.object({}).strict(),
    executar: (ctx) => ctx.comTenant(async (db) => {
      const plano = await db.query<{ nome: string }>(
        'select p.nome from plataforma.assinatura a join plataforma.plano p on p.id = a.plano_id where a.tenant_id = plataforma.tenant_atual() and a.deleted_at is null',
      );
      const modulos = await db.query<{ modulo: string }>(
        'select modulo from plataforma.tenant_modulo where tenant_id = plataforma.tenant_atual() and ativo and deleted_at is null order by modulo',
      );
      // Pesquisa e Treinamento são adicionais por usuário. Somá-los contaria a mesma pessoa duas vezes.
      const { rows } = await db.query<{ em_uso: number | null; contratadas: number | null }>(
        `select sum(em_uso)::int as em_uso, case when count(contratadas) = count(*) then sum(contratadas)::int end as contratadas
           from plataforma.licencas_do_tenant() where item = any($1::text[])`, [[...TIPOS_LICENCA]],
      );
      return LicencasDaEmpresaSchema.parse({ plano: plano.rows[0]?.nome ?? null, modulos: modulosDe(modulos.rows), ...rows[0] });
    }),
  },
  {
    metodo: 'GET',
    caminho: 'empresa/licencas/usuarios',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    query: z.object({}).strict(),
    executar: (ctx) => ctx.comTenant(db => lerEstadoDeLicencas(db, dependenciasDoContexto(ctx), true)),
  },
  {
    metodo: 'GET',
    caminho: 'licencas',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    executar: (ctx) => ctx.comTenant((db) => lerEstadoDeLicencas(db, dependenciasDoContexto(ctx))),
  },
  {
    metodo: 'PUT',
    caminho: 'licencas/tenant/:modulo',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    params: ModuloParam,
    corpo: AlterarLicencaRequestSchema,
    executar: async (ctx) => {
      const { modulo } = ctx.params;
      const { ativo } = ctx.corpo;
      recusarCore(modulo, ativo);
      return ctx.comTenant(async (db, tx) => {
        const atual = await db.query<{ ativo: boolean }>('select ativo from plataforma.tenant_modulo where modulo = $1 and deleted_at is null', [modulo]);
        const antes = atual.rows[0]?.ativo ?? false;
        await db.query(
          `insert into plataforma.tenant_modulo (tenant_id, modulo, ativo, ativado_em, desativado_em)
           values (plataforma.tenant_atual(), $1, $2, case when $2 then now() end, case when not $2 then now() end)
           on conflict (tenant_id, modulo) where deleted_at is null
           do update set ativo = excluded.ativo,
                         ativado_em = case when excluded.ativo and not plataforma.tenant_modulo.ativo then now() else plataforma.tenant_modulo.ativado_em end,
                         desativado_em = case when not excluded.ativo and plataforma.tenant_modulo.ativo then now() else plataforma.tenant_modulo.desativado_em end`,
          [modulo, ativo],
        );
        await auditarEPublicar(ctx, db, tx, { antes, depois: ativo, entidadeId: null, evento: { nivel: 'tenant', modulo, ativo, perfil: null, usuario_id: null } });
        return { nivel: 'tenant', modulo, ativo };
      });
    },
  },
  {
    metodo: 'PUT',
    caminho: 'licencas/perfis/:perfil/:modulo',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    params: PerfilModuloParam,
    corpo: AlterarLicencaRequestSchema,
    executar: async (ctx) => {
      const { modulo, perfil } = ctx.params;
      const { ativo } = ctx.corpo;
      recusarCore(modulo, ativo);
      return ctx.comTenant(async (db, tx) => {
        const atual = await db.query('select 1 from plataforma.perfil_modulo where perfil = $1 and modulo = $2 and deleted_at is null', [perfil, modulo]);
        const antes = atual.rows.length > 0;
        if (ativo && !antes) {
          await db.query('insert into plataforma.perfil_modulo (tenant_id, perfil, modulo) values (plataforma.tenant_atual(), $1, $2)', [perfil, modulo]);
        } else if (!ativo && antes) {
          await db.query('update plataforma.perfil_modulo set deleted_at = now() where perfil = $1 and modulo = $2 and deleted_at is null', [perfil, modulo]);
        }
        await auditarEPublicar(ctx, db, tx, { antes, depois: ativo, entidadeId: null, evento: { nivel: 'perfil', modulo, ativo, perfil, usuario_id: null } });
        return { nivel: 'perfil', perfil, modulo, ativo };
      });
    },
  },
  {
    metodo: 'PUT',
    caminho: 'licencas/usuarios/:id/:modulo',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    params: UsuarioModuloParam,
    corpo: AlterarLicencaRequestSchema,
    executar: async (ctx) => {
      const { id, modulo } = ctx.params;
      const { ativo } = ctx.corpo;
      recusarCore(modulo, ativo);
      return ctx.comTenant(async (db, tx) => {
        const u = await db.query<{ id: string }>('select id from core.usuario where id = $1 and deleted_at is null', [id]);
        if (u.rows.length === 0) throw new ErroNaoEncontrado('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
        const atual = await db.query("select 1 from plataforma.usuario_modulo where usuario_id = $1 and modulo = $2 and efeito = 'remover' and deleted_at is null", [id, modulo]);
        const removido = atual.rows.length > 0;
        // exceção só REMOVE: "ativo" = sem exceção; "inativo" = exceção que remove
        if (!ativo && !removido) {
          await db.query("insert into plataforma.usuario_modulo (tenant_id, usuario_id, modulo, efeito) values (plataforma.tenant_atual(), $1, $2, 'remover')", [id, modulo]);
        } else if (ativo && removido) {
          await db.query("update plataforma.usuario_modulo set deleted_at = now() where usuario_id = $1 and modulo = $2 and efeito = 'remover' and deleted_at is null", [id, modulo]);
        }
        await auditarEPublicar(ctx, db, tx, { antes: !removido, depois: ativo, entidadeId: id, evento: { nivel: 'usuario', modulo, ativo, perfil: null, usuario_id: id } });
        return { nivel: 'usuario', usuario_id: id, modulo, ativo };
      });
    },
  },
];
