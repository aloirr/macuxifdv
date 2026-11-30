/**
 * ADR 0079 D5 (T-0211, RN-CORE-82): cabeçalhos `x-macuxi-expira-inatividade` e `x-macuxi-expira-teto` na resposta de toda rota
 * autenticada do BKO e do portal. Quem decide a sessão (conferir, marcar uso, revogar, 401 `SESSAO_INATIVA`/`SESSAO_TETO`) é o
 * `autenticar`/`autenticarPortal` do Core; ele devolve as expirações em `sessao_web` e a API só as repassa.
 * - Sem `sessao_web` (app Campo e Gestão, API do Core anterior à v1.0.44), a resposta sai sem os cabeçalhos.
 * - O navegador chama a API pelo `/api-proxy` na mesma origem: sem CORS, sem `Access-Control-Expose-Headers`.
 * - Os cabeçalhos saem também nas respostas de erro da rota (403, 422…): a sessão continua viva e o aviso usa o prazo novo.
 */
import { cabecalhosDeExpiracao, type ExpiracoesSessao } from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export interface ExpiracoesDaResposta {
  /** Guarda as expirações de quem entrou (usuário do BKO ou do portal) e devolve o mesmo valor. */
  guardar<T extends { sessao_web?: ExpiracoesSessao } | null>(req: FastifyRequest, quem: T): T;
}

/** Liga o `onSend` que escreve os cabeçalhos e devolve quem guarda as expirações da requisição. */
export function registrarExpiracoesDaSessao(app: FastifyInstance): ExpiracoesDaResposta {
  const porRequisicao = new WeakMap<FastifyRequest, ExpiracoesSessao>();
  app.addHook('onSend', async (req, reply, corpo) => {
    const exp = porRequisicao.get(req);
    if (exp) for (const [nome, valor] of Object.entries(cabecalhosDeExpiracao(exp))) reply.header(nome, valor);
    return corpo;
  });
  return {
    guardar(req, quem) {
      if (quem?.sessao_web) porRequisicao.set(req, quem.sessao_web);
      return quem;
    },
  };
}
