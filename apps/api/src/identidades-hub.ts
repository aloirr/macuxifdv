/**
 * Hub de Identidades FDV ↔ ERP (T-0250 — Paridade 1:1 com ERP; zero cruzamento direto de tabelas entre bancos).
 *
 * - Rotas internas assinadas por HMAC-SHA256:
 *   - `POST /integracao/v1/identidades/consultar` e `/v1/identidades/consultar`
 *   - `POST /integracao/v1/identidades/sincronizar` e `/v1/identidades/sincronizar`
 * - Cliente HTTP HMAC `PortaIdentidadesErp` para o FDV consultar/sincronizar identidades no ERP.
 */
import {
  CABECALHOS_IDENTIDADE_HMAC,
  ConsultarIdentidadeEntrada,
  IdentidadeHubResposta,
  SincronizarIdentidadeEntrada,
  type AcessoBanco,
} from '@macuxi/platform-sdk';
import {
  assinarRequisicaoIdentidadeHmac,
  verificarRequisicaoIdentidadeHmac,
} from '@macuxi/platform-sdk/identidade-hmac';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export interface ContaRemotaErp {
  usuario_id: string;
  nome: string;
  email: string;
  tenant_id: string;
  empresa_nome: string;
  slug_subdominio: string | null;
  erp_ativo: boolean;
  erp_perfil: string | null;
  erp_modulos: string[];
  email_corporativo_ativo?: boolean;
  mail_conta_id?: string | null;
  ativo: boolean;
}

export interface EmpresaRemotaErp {
  id: string;
  nome: string;
  slug_subdominio: string | null;
  situacao: string;
  modulos_erp: string[];
}

export interface PortaIdentidadesErp {
  consultarPorEmail(email: string): Promise<IdentidadeHubResposta>;
  liberarAcesso(entrada: {
    email: string;
    slug_subdominio: string;
    nome: string;
    perfil: string;
    senha_hash_argon2id: string;
  }): Promise<{ ok: boolean; erro?: string }>;
  sincronizar(entrada: {
    email: string;
    senha_hash_argon2id?: string;
    ativa?: boolean;
    nome?: string;
  }): Promise<{ ok: boolean }>;
  listarContas(): Promise<{ contas: ContaRemotaErp[]; empresas: EmpresaRemotaErp[] }>;
}

export function criarClienteIdentidadesErpHttp(cfg: {
  baseUrl: string;
  segredo: string;
  fetchFn?: typeof fetch;
}): PortaIdentidadesErp {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  const fetchFn = cfg.fetchFn ?? fetch;

  async function postAssinado<T>(caminho: string, corpo: unknown): Promise<{ status: number; json: T | null }> {
    const { corpoUtf8, cabecalhos } = assinarRequisicaoIdentidadeHmac({ segredo: cfg.segredo, corpo });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      const res = await fetchFn(`${base}${caminho}`, {
        method: 'POST',
        headers: cabecalhos,
        body: corpoUtf8,
        signal: controller.signal,
      });
      const texto = await res.text();
      let json: T | null = null;
      try {
        json = texto ? (JSON.parse(texto) as T) : null;
      } catch {
        json = null;
      }
      return { status: res.status, json };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async consultarPorEmail(email) {
      try {
        const { status, json } = await postAssinado<unknown>('/v1/identidades/consultar', { email });
        if (status >= 200 && status < 300 && json) {
          return IdentidadeHubResposta.parse(json);
        }
      } catch {
        // Falha de rede não derruba a tela
      }
      return { encontrada: false };
    },

    async liberarAcesso(entrada) {
      const { status, json } = await postAssinado<{ ok?: boolean; mensagem?: string }>(
        '/v1/identidades/sincronizar',
        {
          acao: 'liberar_acesso',
          email: entrada.email,
          slug_subdominio: entrada.slug_subdominio,
          nome: entrada.nome,
          perfil: entrada.perfil,
          senha_hash_argon2id: entrada.senha_hash_argon2id,
        },
      );
      if (status >= 200 && status < 300) return { ok: true };
      return { ok: false, erro: json?.mensagem ?? `ERP respondeu HTTP ${status}.` };
    },

    async sincronizar(entrada) {
      try {
        const { status } = await postAssinado('/v1/identidades/sincronizar', {
          acao: 'sincronizar',
          email: entrada.email,
          ...(entrada.senha_hash_argon2id ? { senha_hash_argon2id: entrada.senha_hash_argon2id } : {}),
          ...(entrada.ativa !== undefined ? { ativa: entrada.ativa } : {}),
          ...(entrada.nome ? { nome: entrada.nome } : {}),
        });
        return { ok: status >= 200 && status < 300 };
      } catch {
        return { ok: false };
      }
    },

    async listarContas() {
      try {
        const { status, json } = await postAssinado<{ contas?: ContaRemotaErp[]; empresas?: EmpresaRemotaErp[] }>(
          '/v1/identidades/sincronizar',
          { acao: 'listar_contas' },
        );
        if (status >= 200 && status < 300 && json) {
          return {
            contas: Array.isArray(json.contas) ? json.contas : [],
            empresas: Array.isArray(json.empresas) ? json.empresas : [],
          };
        }
      } catch {
        // fallback seguro
      }
      return { contas: [], empresas: [] };
    },
  };
}

export const portaIdentidadesErpVazia: PortaIdentidadesErp = {
  async consultarPorEmail() {
    return { encontrada: false };
  },
  async liberarAcesso() {
    return { ok: false, erro: 'Integração de identidades com o Macuxi ERP não configurada.' };
  },
  async sincronizar() {
    return { ok: false };
  },
  async listarContas() {
    return { contas: [], empresas: [] };
  },
};

export function registrarRotasIdentidadesHubFdv(
  app: FastifyInstance,
  deps: { banco: AcessoBanco | null; segredoHmac: string | null },
): void {
  const exigirHmac = (req: FastifyRequest, reply: FastifyReply): boolean => {
    if (!deps.segredoHmac || deps.segredoHmac.trim().length < 16) {
      void reply.status(503).send({ codigo: 'HUB_IDENTIDADE_INDISPONIVEL', mensagem: 'Chave HMAC de identidades não configurada.' });
      return false;
    }
    const corpoUtf8 = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
    const ok = verificarRequisicaoIdentidadeHmac({
      segredo: deps.segredoHmac,
      timestampCabecalho: req.headers[CABECALHOS_IDENTIDADE_HMAC.timestamp] as string | undefined,
      assinaturaCabecalho: req.headers[CABECALHOS_IDENTIDADE_HMAC.assinatura] as string | undefined,
      corpoUtf8,
    });
    if (!ok) {
      void reply.status(401).send({ codigo: 'ASSINATURA_HMAC_INVALIDA', mensagem: 'Assinatura HMAC inválida ou expirada.' });
      return false;
    }
    return true;
  };

  const handlerConsultar = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!exigirHmac(req, reply)) return;
    if (!deps.banco) {
      return reply.status(503).send({ codigo: 'BANCO_INDISPONIVEL', mensagem: 'Banco de dados indisponível.' });
    }
    const entrada = ConsultarIdentidadeEntrada.parse(req.body);
    const res = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{ d: unknown }>(
        'select plataforma.identidade_consultar_por_email($1) as d',
        [entrada.email],
      );
      return r.rows[0]?.d ?? { encontrada: false };
    });
    return reply.header('cache-control', 'no-store').send(IdentidadeHubResposta.parse(res));
  };

  const handlerSincronizar = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!exigirHmac(req, reply)) return;
    if (!deps.banco) {
      return reply.status(503).send({ codigo: 'BANCO_INDISPONIVEL', mensagem: 'Banco de dados indisponível.' });
    }
    const entrada = SincronizarIdentidadeEntrada.parse(req.body);

    if (entrada.acao === 'sincronizar') {
      if (!entrada.email) {
        return reply.status(400).send({ codigo: 'EMAIL_OBRIGATORIO', mensagem: 'Informe o e-mail para sincronizar.' });
      }
      const res = await deps.banco.semTenant(async (c) => {
        const r = await c.query<{ d: unknown }>(
          'select plataforma.identidade_sincronizar_local($1, $2, $3, $4) as d',
          [
            entrada.email,
            entrada.senha_hash_argon2id ?? null,
            entrada.ativa ?? null,
            entrada.nome ?? null,
          ],
        );
        return r.rows[0]?.d;
      });
      return reply.header('cache-control', 'no-store').send({ ok: true, resultado: res });
    }

    if (entrada.acao === 'liberar_acesso') {
      if (!entrada.email || !entrada.slug_subdominio || !entrada.nome || !entrada.senha_hash_argon2id) {
        return reply.status(400).send({
          codigo: 'DADOS_INCOMPLETOS',
          mensagem: 'Informe email, slug_subdominio, nome e senha_hash_argon2id para liberar acesso.',
        });
      }
      const res = await deps.banco.semTenant(async (c) => {
        const t = await c.query<{ id: string | null }>(
          'select plataforma.identidade_tenant_por_subdominio($1) as id',
          [entrada.slug_subdominio],
        );
        const tenantId = t.rows[0]?.id ?? null;
        if (!tenantId) {
          return { erro: 404 as const, mensagem: 'Empresa não encontrada no Macuxi FDV para este subdomínio.' };
        }
        const r = await c.query<{ d: unknown }>(
          'select plataforma.identidade_liberar_acesso($1::uuid, $2, $3, $4, $5) as d',
          [
            tenantId,
            entrada.email,
            entrada.nome,
            entrada.perfil ?? 'vendedor',
            entrada.senha_hash_argon2id,
          ],
        );
        return { erro: null, dados: r.rows[0]?.d };
      });
      if (res.erro === 404) {
        return reply.status(404).send({ codigo: 'EMPRESA_NAO_ENCONTRADA', mensagem: res.mensagem });
      }
      return reply.header('cache-control', 'no-store').status(201).send({ ok: true, usuario: res.dados });
    }

    if (entrada.acao === 'atualizar_acesso') {
      if (!entrada.email) {
        return reply.status(400).send({ codigo: 'EMAIL_OBRIGATORIO', mensagem: 'Informe o e-mail para atualizar acesso.' });
      }
      const res = await deps.banco.semTenant(async (c) => {
        const r = await c.query<{ d: unknown }>(
          'select plataforma.identidade_sincronizar_local($1, $2, $3, $4) as d',
          [entrada.email, null, entrada.ativa ?? null, null],
        );
        return r.rows[0]?.d;
      });
      return reply.header('cache-control', 'no-store').send({ ok: true, resultado: res });
    }

    if (entrada.acao === 'listar_contas') {
      const dados = await deps.banco.semTenant(async (c) => {
        const r = await c.query<{ d: { contas: unknown[]; empresas: unknown[] } }>(
          'select plataforma.identidade_listar_contas_hub() as d',
        );
        return r.rows[0]?.d ?? { contas: [], empresas: [] };
      });
      return reply.header('cache-control', 'no-store').send(dados);
    }

    return reply.status(400).send({ codigo: 'ACAO_NAO_SUPORTADA', mensagem: 'Ação não suportada.' });
  };

  for (const prefixo of ['/integracao/v1/identidades', '/v1/identidades']) {
    app.post(`${prefixo}/consultar`, handlerConsultar);
    app.post(`${prefixo}/sincronizar`, handlerSincronizar);
  }
}
