/**
 * Cliente HMAC-SHA256 do módulo core do FDV para o Hub de Identidades do Macuxi ERP (T-0250).
 * Respeita estritamente a fronteira de bancos: o FDV nunca lê tabelas do ERP;
 * toda consulta e sincronização trafega via HTTP assinado por HMAC (`/v1/identidades/*`).
 */
import { IdentidadeHubResposta } from '@macuxi/platform-sdk';
import { assinarRequisicaoIdentidadeHmac } from '@macuxi/platform-sdk/identidade-hmac';

export interface PortaIdentidadesRemotasCoreFdv {
  consultarPorEmail(email: string): Promise<IdentidadeHubResposta>;
  sincronizar(entrada: {
    email: string;
    senha_hash_argon2id?: string;
    ativa?: boolean;
    nome?: string;
  }): Promise<{ ok: boolean }>;
}

export const portaIdentidadesRemotasFdvVazia: PortaIdentidadesRemotasCoreFdv = {
  async consultarPorEmail() {
    return { encontrada: false };
  },
  async sincronizar() {
    return { ok: false };
  },
};

export function criarPortaIdentidadesRemotasCoreFdvHttp(cfg: {
  baseUrl: string;
  segredo: string;
  fetchFn?: typeof fetch;
}): PortaIdentidadesRemotasCoreFdv {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  const fetchFn = cfg.fetchFn ?? fetch;

  async function postAssinado<T>(caminho: string, corpo: unknown): Promise<{ status: number; json: T | null }> {
    const { corpoUtf8, cabecalhos } = assinarRequisicaoIdentidadeHmac({ segredo: cfg.segredo, corpo });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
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
    async consultarPorEmail(email: string): Promise<IdentidadeHubResposta> {
      try {
        const { status, json } = await postAssinado<unknown>('/v1/identidades/consultar', {
          email: email.trim().toLowerCase(),
        });
        if (status >= 200 && status < 300 && json) {
          const parsed = IdentidadeHubResposta.safeParse(json);
          if (parsed.success) return parsed.data;
        }
      } catch {
        // Fallback seguro quando o Hub remoto não estiver acessível no ambiente local/teste
      }
      return { encontrada: false };
    },

    async sincronizar(entrada): Promise<{ ok: boolean }> {
      try {
        const { status } = await postAssinado<unknown>('/v1/identidades/sincronizar', {
          acao: 'sincronizar',
          email: entrada.email.trim().toLowerCase(),
          ...(entrada.senha_hash_argon2id ? { senha_hash_argon2id: entrada.senha_hash_argon2id } : {}),
          ...(entrada.ativa !== undefined ? { ativa: entrada.ativa } : {}),
          ...(entrada.nome ? { nome: entrada.nome } : {}),
        });
        return { ok: status >= 200 && status < 300 };
      } catch {
        return { ok: false };
      }
    },
  };
}

let portaOverrideTeste: PortaIdentidadesRemotasCoreFdv | null = null;

/** Injeção apenas para testes unitários/integrados do módulo core (sem tocar na configuração de produção). */
export function definirPortaIdentidadesRemotasParaTeste(porta: PortaIdentidadesRemotasCoreFdv | null): void {
  portaOverrideTeste = porta;
}

export function obterPortaIdentidadesRemotasCoreFdv(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: typeof fetch,
): PortaIdentidadesRemotasCoreFdv {
  if (portaOverrideTeste) return portaOverrideTeste;
  const baseUrl = (env.MACUXI_ERP_URL ?? '').trim();
  const segredo = (env.MACUXI_CHAVE_IDENTIDADE ?? env.MACUXIERP_CHAVE_IDENTIDADE ?? '').trim();
  if (!baseUrl || segredo.length < 16) return portaIdentidadesRemotasFdvVazia;
  return criarPortaIdentidadesRemotasCoreFdvHttp({ baseUrl, segredo, fetchFn });
}
