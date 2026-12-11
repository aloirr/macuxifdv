/**
 * Rotas do portal super-admin para Painel Unificado `Plataforma › Contas` e subdomínio de empresa no FDV (T-0250).
 * Paridade 1:1 com Macuxi ERP (`GET /v1/plataforma/contas`, `PATCH /v1/plataforma/contas/:email`,
 * `POST /v1/plataforma/contas/:email/inativar`, `PATCH /v1/plataforma/empresas/:tenant_id/subdominio`).
 */
import {
  AtualizarContaUnificadaEntrada,
  ContaUnificadaItem,
  DefinirSubdominioEmpresaEntrada,
  PainelContasUnificadasResposta,
  type AcessoBanco,
  type EmpresaUnificadaResumo,
} from '@macuxi/platform-sdk';
import type { FastifyInstance } from 'fastify';
import { ErroHttp } from './erros';
import { conferirRetorno, exigirSuperAdmin, traduzirErroSa, type AutenticarPortal } from './portal-comum';
import { portaIdentidadesErpVazia, type PortaIdentidadesErp } from './identidades-hub';

/** Normaliza e valida o e-mail de uma conta (ignora null, vazio, `@sem-email.invalid` ou formato inválido). */
export function normalizarEmailConta(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const limpo = raw.trim().toLowerCase();
  if (!limpo || limpo.endsWith('@sem-email.invalid')) return null;
  return ContaUnificadaItem.shape.email.safeParse(limpo).success ? limpo : null;
}

interface ListaFdvRaw {
  contas: Array<{
    usuario_id: string;
    nome: string;
    email: string | null;
    tenant_id: string;
    empresa_nome: string;
    slug_subdominio: string | null;
    fdv_ativo: boolean;
    fdv_perfil: string | null;
    fdv_modulos: string[];
    ativo: boolean;
  }>;
  empresas: Array<{
    id: string;
    nome: string;
    slug_subdominio: string | null;
    status: string;
    modulos_fdv: string[];
  }>;
}

export function registrarRotasContasPortal(
  app: FastifyInstance,
  deps: {
    autenticar: AutenticarPortal;
    acessoPortal: AcessoBanco;
    acessoApp?: AcessoBanco;
    identidadesErp?: PortaIdentidadesErp;
  },
): void {
  const erp = deps.identidadesErp ?? portaIdentidadesErpVazia;
  const acessoApp = deps.acessoApp ?? deps.acessoPortal;

  app.patch('/v1/plataforma/empresas/:tenant_id/subdominio', async (req, reply) => {
    const quem = await exigirSuperAdmin(
      deps.autenticar,
      req,
      null,
      'Apenas o super-admin pode alterar o subdomínio da empresa.',
    );
    const tenantId = (req.params as { tenant_id?: string }).tenant_id ?? '';
    const corpo = DefinirSubdominioEmpresaEntrada.parse(req.body);
    try {
      const res = await deps.acessoPortal.semTenant(async (c) => {
        const r = await c.query<{ d: unknown }>(
          'select plataforma.sa_definir_subdominio_empresa($1::uuid, $2::uuid, $3) as d',
          [quem.sessao_id, tenantId, corpo.slug_subdominio],
        );
        return r.rows[0]?.d;
      });
      return reply.header('cache-control', 'no-store').send(res);
    } catch (e) {
      traduzirErroSa(e, (code) => {
        if (code === '23505') throw new ErroHttp(409, 'SUBDOMINIO_EM_USO', 'Este subdomínio já está em uso por outra empresa.');
        if (code === 'P0002') throw new ErroHttp(404, 'EMPRESA_NAO_ENCONTRADA', 'Empresa não encontrada.');
      });
    }
  });

  app.get('/v1/plataforma/contas', async (req, reply) => {
    const quem = await exigirSuperAdmin(
      deps.autenticar,
      req,
      null,
      'Apenas o super-admin pode consultar o painel unificado de contas.',
    );
    let dadosFdv: ListaFdvRaw;
    try {
      dadosFdv = await deps.acessoPortal.semTenant(async (c) => {
        const r = await c.query<{ d: ListaFdvRaw }>('select plataforma.sa_contas_unificadas_listar($1::uuid) as d', [
          quem.sessao_id,
        ]);
        return r.rows[0]?.d ?? { contas: [], empresas: [] };
      });
    } catch (e) {
      traduzirErroSa(e);
    }

    const dadosErp = await erp.listarContas();
    const mapa = new Map<string, ContaUnificadaItem>();

    for (const u of dadosFdv.contas ?? []) {
      const chave = normalizarEmailConta(u.email);
      if (!chave) continue;
      mapa.set(chave, {
        email: chave,
        nome: u.nome,
        empresa_nome: u.empresa_nome,
        slug_subdominio: u.slug_subdominio,
        erp_ativo: false,
        erp_perfil: null,
        erp_modulos: [],
        fdv_ativo: Boolean(u.fdv_ativo),
        fdv_perfil: u.fdv_perfil,
        fdv_modulos: Array.isArray(u.fdv_modulos) ? u.fdv_modulos : [],
        email_corporativo_ativo: false,
        mail_conta_id: null,
        mail_totp_status: 'desligado',
        mail_cargo: '',
        mail_email_secundario: null,
        ativa: Boolean(u.fdv_ativo),
      });
    }

    for (const u of dadosErp.contas ?? []) {
      const chave = normalizarEmailConta(u.email);
      if (!chave) continue;
      const ex = mapa.get(chave);
      if (ex) {
        ex.erp_ativo = Boolean(u.erp_ativo);
        ex.erp_perfil = u.erp_perfil;
        ex.erp_modulos = Array.isArray(u.erp_modulos) ? u.erp_modulos : [];
        ex.email_corporativo_ativo = Boolean(u.email_corporativo_ativo);
        ex.mail_conta_id = u.mail_conta_id ?? null;
        ex.ativa = ex.erp_ativo || ex.fdv_ativo || ex.email_corporativo_ativo;
      } else {
        mapa.set(chave, {
          email: chave,
          nome: u.nome,
          empresa_nome: u.empresa_nome,
          slug_subdominio: u.slug_subdominio,
          erp_ativo: Boolean(u.erp_ativo),
          erp_perfil: u.erp_perfil,
          erp_modulos: Array.isArray(u.erp_modulos) ? u.erp_modulos : [],
          fdv_ativo: false,
          fdv_perfil: null,
          fdv_modulos: [],
          email_corporativo_ativo: Boolean(u.email_corporativo_ativo),
          mail_conta_id: u.mail_conta_id ?? null,
          mail_totp_status: 'desligado',
          mail_cargo: '',
          mail_email_secundario: null,
          ativa: Boolean(u.erp_ativo || u.email_corporativo_ativo),
        });
      }
    }

    const empMapa = new Map<string, EmpresaUnificadaResumo>();
    for (const emp of dadosFdv.empresas ?? []) {
      const chave = (emp.slug_subdominio ?? emp.nome).toLowerCase();
      empMapa.set(chave, {
        nome: emp.nome,
        slug_subdominio: emp.slug_subdominio,
        modulos_erp: [],
        modulos_fdv: Array.isArray(emp.modulos_fdv) ? emp.modulos_fdv : [],
      });
    }
    for (const emp of dadosErp.empresas ?? []) {
      const chave = (emp.slug_subdominio ?? emp.nome).toLowerCase();
      const ex = empMapa.get(chave);
      if (ex) {
        ex.modulos_erp = Array.isArray(emp.modulos_erp) ? emp.modulos_erp : [];
      } else {
        empMapa.set(chave, {
          nome: emp.nome,
          slug_subdominio: emp.slug_subdominio,
          modulos_erp: Array.isArray(emp.modulos_erp) ? emp.modulos_erp : [],
          modulos_fdv: [],
        });
      }
    }

    const contas = [...mapa.values()].sort((a, b) =>
      `${a.empresa_nome}\0${a.nome}`.localeCompare(`${b.empresa_nome}\0${b.nome}`, 'pt-BR'),
    );
    const empresas = [...empMapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

    return reply
      .header('cache-control', 'no-store')
      .send(conferirRetorno(PainelContasUnificadasResposta, { contas, empresas }, 'GET /v1/plataforma/contas'));
  });

  app.patch('/v1/plataforma/contas/:email', async (req, reply) => {
    const quem = await exigirSuperAdmin(
      deps.autenticar,
      req,
      null,
      'Apenas o super-admin pode editar acessos no painel unificado de contas.',
    );
    const email = decodeURIComponent((req.params as { email?: string }).email ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new ErroHttp(400, 'VALIDACAO', 'Informe um e-mail válido.');
    }
    const corpo = AtualizarContaUnificadaEntrada.parse(req.body);

    const identFdv = await deps.acessoPortal.semTenant(async (c) => {
      const r = await c.query<{ d: { encontrada: boolean; slug_subdominio?: string; nome?: string; senha_hash_argon2id?: string } }>(
        'select plataforma.sa_conta_obter_hash_por_email($1::uuid, $2) as d',
        [quem.sessao_id, email],
      );
      return r.rows[0]?.d ?? { encontrada: false };
    });
    const identErp = await erp.consultarPorEmail(email);

    if (!identFdv.encontrada && !identErp.encontrada) {
      throw new ErroHttp(404, 'NAO_ENCONTRADO', 'Conta não encontrada no Macuxi FDV nem no Macuxi ERP.');
    }

    const senhaHash = identFdv.senha_hash_argon2id ?? identErp.senha_hash_argon2id;
    const nomeConta = identFdv.nome ?? identErp.nome ?? email.split('@')[0]!;
    const slugSub = identFdv.slug_subdominio ?? identErp.slug_subdominio ?? null;

    // Atualiza ou libera acesso no FDV (respeitando RN-PRO-01)
    if (corpo.fdv_ativo !== undefined || corpo.fdv_perfil !== undefined || corpo.fdv_modulos !== undefined) {
      const modulosFdv =
        corpo.fdv_perfil === 'promotor' && Array.isArray(corpo.fdv_modulos)
          ? corpo.fdv_modulos.filter((m) => m !== 'vendedor')
          : corpo.fdv_modulos;

      try {
        if (identFdv.encontrada) {
          await deps.acessoPortal.semTenant(async (c) => {
            await c.query(
              'select plataforma.sa_conta_fdv_atualizar_acesso($1::uuid, $2, $3, $4, $5)',
              [quem.sessao_id, email, corpo.fdv_ativo ?? null, corpo.fdv_perfil ?? null, modulosFdv ?? null],
            );
          });
        } else if (corpo.fdv_ativo === true && slugSub && senhaHash) {
          await acessoApp.semTenant(async (c) => {
            const t = await c.query<{ id: string }>(
              'select id from plataforma.tenant where lower(slug_subdominio) = lower($1) and deleted_at is null limit 1',
              [slugSub],
            );
            const tenant = t.rows[0];
            if (!tenant) {
              throw new ErroHttp(404, 'EMPRESA_NAO_ENCONTRADA', 'Empresa ainda não cadastrada no Macuxi FDV.');
            }
            await c.query('select plataforma.identidade_liberar_acesso($1::uuid, $2, $3, $4, $5)', [
              tenant.id,
              email,
              nomeConta,
              corpo.fdv_perfil ?? 'vendedor',
              senhaHash,
            ]);
          });
        }
      } catch (e) {
        if (e instanceof ErroHttp) throw e;
        traduzirErroSa(e);
      }
    }

    // Atualiza ou libera acesso no ERP via Hub HMAC
    if (corpo.erp_ativo !== undefined || corpo.erp_perfil !== undefined) {
      if (identErp.encontrada) {
        await erp.sincronizar({ email, ...(corpo.erp_ativo !== undefined ? { ativa: corpo.erp_ativo } : {}) });
      } else if (corpo.erp_ativo === true && slugSub && senhaHash) {
        const rErp = await erp.liberarAcesso({
          email,
          slug_subdominio: slugSub,
          nome: nomeConta,
          perfil: corpo.erp_perfil ?? 'operador',
          senha_hash_argon2id: senhaHash,
        });
        if (!rErp.ok && rErp.erro) {
          throw new ErroHttp(503, 'ERP_INDISPONIVEL', rErp.erro);
        }
      }
    }

    return reply.header('cache-control', 'no-store').send({ ok: true, email });
  });

  app.post('/v1/plataforma/contas/:email/inativar', async (req, reply) => {
    await exigirSuperAdmin(
      deps.autenticar,
      req,
      null,
      'Apenas o super-admin pode inativar contas no painel unificado.',
    );
    const email = decodeURIComponent((req.params as { email?: string }).email ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new ErroHttp(400, 'VALIDACAO', 'Informe um e-mail válido.');
    }
    await acessoApp.semTenant(async (c) => {
      await c.query('select plataforma.identidade_sincronizar_local($1, $2, $3, $4)', [email, null, false, null]);
    });
    await erp.sincronizar({ email, ativa: false });
    return reply.header('cache-control', 'no-store').send({ ok: true, email, ativa: false });
  });
}
