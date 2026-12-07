/**
 * Rotas de administração de licenças de módulo (tenant → perfil → usuário; RN-CORE-01/02/03). Só `admin`
 * (ação `modulo.gerir_licencas` do manifesto; a API revalida). Escrevem `plataforma.tenant_modulo`,
 * `plataforma.perfil_modulo` e `plataforma.usuario_modulo` por `ctx.comTenant` (RLS) e, na MESMA transação,
 * publicam `core.usuario.modulos_alterados@1` (outbox) e gravam a auditoria (RN-AUD-01). A licença vale na
 * requisição seguinte do usuário (a plataforma recalcula a cada chamada; `versao_licencas` muda no `/me/modulos`).
 * - O `core` nunca desliga em nenhum nível (RN-CORE-01 → 422).
 * - Exceção do usuário só REMOVE (esclarecimento do doc 03).
 */
import {
  compactarLicencasAdicionais,
  conferirTrocaDePlano,
  ehModulo,
  ErroNaoEncontrado,
  ErroRegraNegocio,
  FichaAssinaturaSchema,
  ITENS_CONTADOS,
  licencasAdicionaisDaFicha,
  ListaPlanosSchema,
  MODULOS,
  modulosDaAssinatura,
  PERFIS,
  PlanoSchema,
  TIPOS_LICENCA,
  UsoDeLicencaSchema,
  usoPorItem,
  valorDaAssinatura,
  type AdicionalContratado,
  type Ciclo,
  type ClienteBanco,
  type ContextoBase,
  type FichaAssinatura,
  type ModuloId,
  type Perfil,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import { z } from 'zod';
import {
  AlterarLicencaRequestSchema,
  AtualizarAssinaturaEmpresaSchema,
  EVENTO_MODULOS_ALTERADOS,
  LicencasDaEmpresaSchema,
  ModuloIdSchema,
  PerfilSchema,
  PlanosEmpresaRespostaSchema,
  type LicencasEstado,
  type ModulosAlterados,
} from '../contracts';
import { podeDesativarModulo } from '../domain';
import { auditar } from './auditoria';

const modulosDe = (rows: readonly { modulo: string }[]): ModuloId[] => rows.map((r) => r.modulo).filter(ehModulo);

interface LinhaAssinaturaTenant {
  tenant_id: string;
  ciclo: Ciclo;
  adicionais: AdicionalContratado[];
  teste_ate: string | null;
  paga: boolean;
  desde: string;
  atualizada_em: string;
  plano_id: string;
  codigo: string;
  nome: string;
  ordem: number;
  preco_mensal_centavos: string | number;
  licenca_vendedor: number | null;
  licenca_gestor: number | null;
  licenca_bko: number | null;
  licenca_promotor: number | null;
  modulos: string[];
  plano_adicionais: unknown;
  meses_gratis_anual: number;
  dias_teste: number;
  ativo: boolean;
}

/** Monta a ficha completa da assinatura do tenant atual sob RLS do `macuxi_app` (null se empresa legada sem assinatura). */
async function lerFichaAssinaturaTenant(db: ClienteBanco): Promise<FichaAssinatura | null> {
  const assinatura = await db.query<LinhaAssinaturaTenant>(
    `select a.tenant_id, a.ciclo, a.adicionais,
            to_char(a.teste_ate, 'YYYY-MM-DD') as teste_ate,
            a.paga,
            to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as desde,
            to_char(a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as atualizada_em,
            p.id as plano_id, p.codigo, p.nome, p.ordem, p.preco_mensal_centavos,
            p.licenca_vendedor, p.licenca_gestor, p.licenca_bko, p.licenca_promotor,
            p.modulos, p.adicionais as plano_adicionais, p.meses_gratis_anual, p.dias_teste, p.ativo
       from plataforma.assinatura a
       join plataforma.plano p on p.id = a.plano_id
      where a.tenant_id = plataforma.tenant_atual() and a.deleted_at is null`,
  );
  const row = assinatura.rows[0];
  if (!row) return null;
  const licencasRows = await db.query<{ item: string; contratadas: number | null; em_uso: number }>(
    'select item, contratadas, em_uso from plataforma.licencas_do_tenant()',
  );
  if (licencasRows.rows.length !== ITENS_CONTADOS.length) return null;
  const plano = PlanoSchema.parse({
    id: row.plano_id,
    codigo: row.codigo,
    nome: row.nome,
    ordem: row.ordem,
    preco_mensal_centavos: Number(row.preco_mensal_centavos),
    licencas: {
      vendedor: row.licenca_vendedor,
      gestor: row.licenca_gestor,
      bko: row.licenca_bko,
      promotor: row.licenca_promotor,
    },
    modulos: row.modulos,
    adicionais: row.plano_adicionais,
    meses_gratis_anual: row.meses_gratis_anual,
    dias_teste: row.dias_teste,
    ativo: row.ativo,
  });
  const ordem = (i: string) => (ITENS_CONTADOS as readonly string[]).indexOf(i);
  const licencas = licencasRows.rows
    .map((l) => UsoDeLicencaSchema.parse(l))
    .sort((a, b) => ordem(a.item) - ordem(b.item));
  const extras = licencasAdicionaisDaFicha(plano, licencas);
  return FichaAssinaturaSchema.parse({
    tenant_id: row.tenant_id,
    plano,
    ciclo: row.ciclo,
    adicionais: row.adicionais,
    teste_ate: row.teste_ate,
    paga: row.paga,
    licencas,
    valor: valorDaAssinatura(plano, row.adicionais, row.ciclo, extras),
    desde: row.desde,
    atualizada_em: row.atualizada_em,
  });
}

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
  await auditar(db, ctx, {
    acao: 'licenca.alterar',
    entidade: 'licenca',
    entidadeId: g.entidadeId,
    antes: { ativo: g.antes },
    depois: g.evento,
  });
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
      const ficha = await lerFichaAssinaturaTenant(db);
      const modulos = await db.query<{ modulo: string }>(
        'select modulo from plataforma.tenant_modulo where tenant_id = plataforma.tenant_atual() and ativo and deleted_at is null order by modulo',
      );
      if (ficha) {
        const deTipos = ficha.licencas.filter((l) => (TIPOS_LICENCA as readonly string[]).includes(l.item));
        const emUsoTotal = deTipos.reduce((acc, l) => acc + l.em_uso, 0);
        const todasLimitadas = deTipos.every((l) => l.contratadas !== null);
        const contratadasTotal = todasLimitadas ? deTipos.reduce((acc, l) => acc + (l.contratadas ?? 0), 0) : null;
        return LicencasDaEmpresaSchema.parse({
          plano: ficha.plano.nome,
          modulos: modulosDe(modulos.rows),
          em_uso: emUsoTotal,
          contratadas: contratadasTotal,
          assinatura: ficha,
        });
      }
      const { rows } = await db.query<{ em_uso: number | null; contratadas: number | null }>(
        `select sum(em_uso)::int as em_uso, case when count(contratadas) = count(*) then sum(contratadas)::int end as contratadas
           from plataforma.licencas_do_tenant() where item = any($1::text[])`, [[...TIPOS_LICENCA]],
      );
      return LicencasDaEmpresaSchema.parse({ plano: null, modulos: modulosDe(modulos.rows), em_uso: rows[0]?.em_uso ?? null, contratadas: rows[0]?.contratadas ?? null, assinatura: null });
    }),
  },
  {
    metodo: 'GET',
    caminho: 'empresa/licencas/planos',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    query: z.object({}).strict(),
    executar: (ctx) => ctx.comTenant(async (db) => {
      const r = await db.query<{ r: unknown }>('select plataforma.planos_ativos_bko() as r');
      const parsed = PlanosEmpresaRespostaSchema.parse(r.rows[0]?.r ?? { itens: [] });
      return { itens: [...parsed.itens].sort((a, b) => a.ordem - b.ordem) };
    }),
  },
  {
    metodo: 'PUT',
    caminho: 'empresa/licencas/assinatura',
    superficie: 'bko',
    acao: 'modulo.gerir_licencas',
    carteira: 'nao_se_aplica',
    corpo: AtualizarAssinaturaEmpresaSchema,
    executar: (ctx) => ctx.comTenant(async (db) => {
      const corpo = ctx.corpo;
      const atual = await lerFichaAssinaturaTenant(db);
      if (!atual) throw new ErroNaoEncontrado('SEM_ASSINATURA', 'Esta empresa ainda não tem plano.');
      const planosRaw = (await db.query<{ r: unknown }>('select plataforma.planos_ativos_bko() as r')).rows[0]?.r;
      const listaPlanos = ListaPlanosSchema.parse(planosRaw ?? { itens: [] }).itens;
      const novo = listaPlanos.find((p) => p.codigo === corpo.plano);
      if (!novo) throw new ErroRegraNegocio('PLANO_DESCONHECIDO', 'Plano não encontrado no catálogo.');
      const licencasAdicionais = compactarLicencasAdicionais(corpo.licencas_adicionais);
      const problemas = conferirTrocaDePlano(novo, corpo.adicionais, usoPorItem(atual.licencas).emUso, licencasAdicionais)
        .filter((p) => !(p.codigo === 'PLANO_INATIVO' && novo.id === atual.plano.id));
      if (problemas.length > 0) {
        throw new ErroRegraNegocio(problemas[0]!.codigo, problemas[0]!.mensagem);
      }
      const payload = {
        plano: novo.codigo,
        ciclo: corpo.ciclo,
        adicionais: corpo.adicionais,
        ...(Object.keys(licencasAdicionais).length > 0 ? { licencas_adicionais: licencasAdicionais } : {}),
        pedido_id: corpo.pedido_id,
        modulos: modulosDaAssinatura(novo, corpo.adicionais),
      };
      // plataforma.atualizar_assinatura_bko (0133) exige um core.usuario ativo do tenant; para super_admin
      // resolvemos um usuário ativo da empresa (priorizando admin) e gravamos auditoria adicional com usuario_id = null.
      let atorAssinaturaId: string = ctx.usuario.id;
      if (ctx.superAdmin) {
        const ref = await db.query<{ id: string }>(
          `select id from core.usuario
            where ativo and deleted_at is null
            order by (perfil = 'admin') desc, created_at asc, id asc
            limit 1`,
        );
        if (!ref.rows[0]) {
          throw new ErroRegraNegocio(
            'EMPRESA_SEM_USUARIO_ATIVO',
            'A empresa não tem usuário ativo para registrar a atualização da assinatura.',
          );
        }
        atorAssinaturaId = ref.rows[0].id;
      }
      try {
        await db.query('select plataforma.atualizar_assinatura_bko($1, $2::jsonb, $3) as r', [
          atorAssinaturaId,
          JSON.stringify(payload),
          ctx.requestId,
        ]);
      } catch (e) {
        const x = e as { code?: unknown; hint?: unknown };
        if (x?.code === 'P0002') throw new ErroNaoEncontrado('SEM_ASSINATURA', 'Esta empresa ainda não tem plano.');
        if (x?.code === '22023') {
          const codigo = typeof x.hint === 'string' && /^[A-Z][A-Z0-9_-]{2,40}$/.test(x.hint) ? x.hint : 'VALIDACAO';
          throw new ErroRegraNegocio(codigo, 'O plano não cobre o uso atual da empresa. Confira as licenças em uso.');
        }
        throw e;
      }
      if (ctx.superAdmin) {
        await auditar(db, ctx, {
          acao: 'assinatura.atualizar',
          entidade: 'assinatura',
          entidadeId: null,
          antes: { plano: atual.plano.codigo, ciclo: atual.ciclo, adicionais: atual.adicionais },
          depois: {
            plano: novo.codigo,
            ciclo: corpo.ciclo,
            adicionais: corpo.adicionais,
            licencas_adicionais: licencasAdicionais,
            via: 'super_admin',
          },
        });
      }
      const atualizada = await lerFichaAssinaturaTenant(db);
      if (!atualizada) throw new ErroNaoEncontrado('SEM_ASSINATURA', 'Esta empresa ainda não tem plano.');
      return atualizada;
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
