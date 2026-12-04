/**
 * Receptor HTTP de Webhooks do Macuxi ERP (`POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo`,
 * T-0227 Fase 3B, ADR 0089 §3.3, RN-INT-30):
 * - Plugin Fastify encapsulado em `CAMINHO_BASE_WEBHOOK_ERP` (`/integracao/v1/webhooks/macuxi-erp`), convivendo sem
 *   interferência com o Hub `/integracao/v1/*` (`conector.ts`): sem JWT de usuário e sem chave de Conector;
 * - Preserva os bytes/texto exatos (`corpoBrutoUtf8`) do JSON recebido para validação HMAC-SHA256 sem re-serializar,
 *   aceitando exclusivamente `Content-Type: application/json` e respeitando o limite de 1 MiB (`LIMITE_CORPO_WEBHOOK_ERP`);
 * - A autenticação (consulta `integracao.autenticar_webhook_erp(tenant_codigo)`, anti-replay ±5 min, rotação 24 h e
 *   HMAC-SHA256 em tempo constante) e a persistência idempotente em `integracao.webhook_recebido` vivem em
 *   `criarReceptorWebhookErp` (`@macuxi/integracao/api`);
 * - Nenhum segredo, assinatura HMAC ou payload bruto é registrado em log.
 */
import {
  CAMINHO_WEBHOOK_ERP,
  criarReceptorWebhookErp,
  type BancoReceptorWebhookErp,
  type OpcoesReceptorWebhookErp,
  type ReceptorWebhookErp,
} from '@macuxi/integracao/api';
import { CAMINHO_BASE_WEBHOOK_ERP } from '@macuxi/integracao/contracts';
import { erroCorpoGrande, LIMITE_CORPO_ROTA_PADRAO, type AcessoBanco } from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { esperaDoPoolEsgotada } from './banco';
import { ErroHttp } from './erros';

/** Limite máximo de bytes do corpo bruto do webhook do Macuxi ERP (1 MiB). */
export const LIMITE_CORPO_WEBHOOK_ERP = LIMITE_CORPO_ROTA_PADRAO;

/** `Retry-After` (segundos) em indisponibilidade transitória (banco ou cofre). */
const RETRY_AFTER_WEBHOOK_INDISPONIVEL_S = 30;

/** Marca da rota de webhook do Macuxi ERP em `routeOptions.config`. */
export interface ConfigRotaWebhookErp {
  macuxiWebhookErp: true;
}

export function ehRotaWebhookErp(req: FastifyRequest): boolean {
  return (req.routeOptions?.config as Partial<ConfigRotaWebhookErp> | undefined)?.macuxiWebhookErp === true;
}

export interface DependenciasWebhookErp {
  /** Banco `macuxi_app` (`semTenant` para `autenticar_webhook_erp` e `comTenant` para gravar `webhook_recebido`). */
  acesso: AcessoBanco;
  relogio: () => Date;
  /** Receptor injetável (padrão: `criarReceptorWebhookErp(opcoes)`). */
  receptor?: ReceptorWebhookErp;
  /** Opções de chaves/env passadas a `criarReceptorWebhookErp` quando `receptor` não é injetado. */
  opcoesReceptor?: OpcoesReceptorWebhookErp;
}

/** Erros transitórios de disponibilidade do Postgres/rede (o resto é 500). */
function bancoIndisponivel(e: unknown): boolean {
  const codigo = String((e as { code?: unknown })?.code ?? '');
  if (/^08/.test(codigo) || ['57P01', '57P02', '57P03', '53300', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(codigo)) {
    return true;
  }
  const msg = e instanceof Error ? e.message : '';
  return /timeout exceeded when trying to connect|Connection terminated/i.test(msg);
}

/** Monta `POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo` com preservação de raw body UTF-8 exato. */
export function registrarWebhookErp(app: FastifyInstance, dep: DependenciasWebhookErp): void {
  const receptor = dep.receptor ?? criarReceptorWebhookErp(dep.opcoesReceptor);
  const banco: BancoReceptorWebhookErp = {
    semTenant: (fn) => dep.acesso.semTenant(fn),
    comTenant: (tenantId, fn) => dep.acesso.comTenant(tenantId, fn),
  };

  // Garante em tempo de carga que o prefixo e o sufixo formam exatamente o caminho canônico do módulo
  const sufixo = CAMINHO_WEBHOOK_ERP.startsWith(`${CAMINHO_BASE_WEBHOOK_ERP}/`)
    ? CAMINHO_WEBHOOK_ERP.slice(CAMINHO_BASE_WEBHOOK_ERP.length)
    : '/:tenant_codigo';

  void app.register(
    async (inst) => {
      // Apenas `application/json` (inclui `application/json; charset=utf-8`), preservando os bytes exatos para HMAC-SHA256
      inst.removeAllContentTypeParsers();
      inst.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, corpo, done) => {
        done(null, (corpo as Buffer).toString('utf8'));
      });

      inst.setErrorHandler((erro, req, reply) => {
        const codigoFastify = (erro as { code?: string }).code;
        if (codigoFastify === 'FST_ERR_CTP_BODY_TOO_LARGE') {
          return reply.code(413).send(erroCorpoGrande(LIMITE_CORPO_WEBHOOK_ERP, false));
        }
        if (codigoFastify === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
          return reply.code(415).send({
            codigo: 'TIPO_CONTEUDO_NAO_SUPORTADO',
            mensagem: 'Envie o webhook com Content-Type application/json.',
          });
        }
        if ((erro instanceof ErroHttp && erro.status === 503) || esperaDoPoolEsgotada(erro) || bancoIndisponivel(erro)) {
          req.log.warn({ modulo: 'integracao', rota: 'webhook_erp', codigo: 'SERVICO_INDISPONIVEL' }, 'serviço indisponível ao receber webhook do Macuxi ERP');
          reply.header('retry-after', String(RETRY_AFTER_WEBHOOK_INDISPONIVEL_S));
          return reply.code(503).send({
            codigo: 'SERVICO_INDISPONIVEL',
            mensagem: 'Serviço temporariamente indisponível.',
          });
        }
        const status = (erro as { statusCode?: number }).statusCode;
        if (status && status >= 400 && status < 500) {
          return reply.code(status).send({
            codigo: 'REQUISICAO_INVALIDA',
            mensagem: 'Requisição inválida.',
          });
        }
        req.log.error({ err: erro, modulo: 'integracao', rota: 'webhook_erp' }, 'erro não tratado no receptor de webhook do Macuxi ERP');
        return reply.code(500).send({
          codigo: 'ERRO_INTERNO',
          mensagem: 'Erro interno ao processar webhook.',
        });
      });

      inst.setNotFoundHandler((_req, reply) =>
        reply.code(404).send({
          codigo: 'NAO_ENCONTRADO',
          mensagem: 'Endpoint de webhook indisponível.',
        }),
      );

      inst.route({
        method: 'POST',
        url: sufixo,
        bodyLimit: LIMITE_CORPO_WEBHOOK_ERP,
        config: { macuxiWebhookErp: true } satisfies ConfigRotaWebhookErp,
        handler: async (req: FastifyRequest, reply: FastifyReply) => {
          reply.header('cache-control', 'no-store');
          const tenantCodigo = String((req.params as { tenant_codigo?: unknown } | undefined)?.tenant_codigo ?? '');
          const corpoBrutoUtf8 = typeof req.body === 'string' ? req.body : '';
          const log = req.log.child({ modulo: 'integracao', rota: 'webhook_erp', request_id: req.id });
          const resultado = await receptor.receber({
            tenantCodigo,
            cabecalhos: req.headers,
            corpoBrutoUtf8,
            banco,
            agora: dep.relogio,
            log,
          });
          if (resultado.status === 503) {
            reply.header('retry-after', String(RETRY_AFTER_WEBHOOK_INDISPONIVEL_S));
          }
          return reply.code(resultado.status).send(resultado.corpo);
        },
      });
    },
    { prefix: CAMINHO_BASE_WEBHOOK_ERP },
  );
}
