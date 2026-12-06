/**
 * Receptor de Webhooks do Macuxi ERP (`POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo`, ADR 0089 §3.3, RN-INT-30):
 * 1. Valida cabeçalhos `X-Macuxi-Webhook-Id`, `X-Macuxi-Webhook-Event`, `X-Macuxi-Webhook-Timestamp` e
 *    `X-Macuxi-Webhook-Signature` (`t=<ts>,v1=<hex>`);
 * 2. Localiza a configuração ativa por `integracao.autenticar_webhook_erp(tenant_codigo)` (`0124`, `SECURITY DEFINER`);
 *    se ausente/inativo, responde `404` neutro;
 * 3. Decifra `webhook_segredo_cifrado` (e `webhook_segredo_anterior_cifrado` na janela de 24 h) usando HKDF
 *    `erp_rest.webhook_segredo@v1` + AAD `montarAadConexaoErp(tenant_id, conexao_id)`;
 * 4. Verifica janela anti-replay ±5 min e HMAC-SHA256 em tempo constante (`verificarAssinaturaWebhookErp`);
 *    só após assinatura válida informa `403 WEBHOOK_PAUSADO` caso a conexão esteja pausada (evita enumeração);
 * 5. Valida o corpo JSON com `WebhookErpEnvelope` e grava de forma idempotente em `integracao.webhook_recebido`
 *    (`ON CONFLICT (tenant_id, webhook_id) DO NOTHING`), respondendo `202 Accepted` sem duplicar efeito em reenvios.
 */
import { HKDF_ERP_REST_WEBHOOK_SEGREDO, type ClienteBanco, type LogRota } from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import {
  CAMINHO_BASE_WEBHOOK_ERP,
  CAMINHO_BASE_WEBHOOK_ERP_LEGADO,
  WebhookErpEnvelope,
  type WebhookErpAceitoResposta,
} from '../contracts';
import { extrairCabecalhosWebhookErp, validarRequisicaoWebhookErp } from '../domain';
import { carregarChavesConexaoErp, decifrarSegredoConexaoErp } from './cifra-conexao-erp';

/** Caminho Fastify canônico agnóstico do receptor de webhooks de API do ERP. */
export const CAMINHO_WEBHOOK_ERP = `${CAMINHO_BASE_WEBHOOK_ERP}/:tenant_codigo` as const;

/** Alias retrocompatível mantido ativo para integrações já configuradas. */
export const CAMINHO_WEBHOOK_ERP_LEGADO = `${CAMINHO_BASE_WEBHOOK_ERP_LEGADO}/:tenant_codigo` as const;

/** Acesso mínimo de banco compatível com `AcessoBanco` (`semTenant` + `comTenant`). */
export interface BancoReceptorWebhookErp {
  semTenant<T>(fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
  comTenant<T>(tenantId: string, fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
}

export interface OpcoesReceptorWebhookErp {
  readonly envSegredos?: () => Readonly<Record<string, string | undefined>>;
  readonly chaves?: ChavesSegredos;
}

export interface EntradaReceptorWebhookErp {
  readonly tenantCodigo: string;
  readonly cabecalhos: Readonly<Record<string, string | string[] | undefined>>;
  readonly corpoBrutoUtf8: string;
  readonly banco: BancoReceptorWebhookErp;
  readonly agora?: () => Date;
  readonly log?: Pick<LogRota, 'info' | 'warn' | 'error'>;
}

export type ResultadoHttpWebhookErp =
  | { readonly status: 202; readonly corpo: WebhookErpAceitoResposta }
  | { readonly status: 400 | 401 | 403 | 404 | 503; readonly corpo: { readonly codigo: string; readonly mensagem: string } };

interface LinhaAuthWebhook {
  tenant_id: string;
  conexao_id: string;
  modo: 'em_virada_validacao' | 'consumidor_erp_rest';
  pausado_em: Date | string | null;
  webhook_segredo_cifrado: Buffer;
  webhook_segredo_iv: Buffer;
  webhook_segredo_tag: Buffer;
  webhook_segredo_anterior_cifrado: Buffer | null;
  webhook_segredo_anterior_iv: Buffer | null;
  webhook_segredo_anterior_tag: Buffer | null;
  webhook_segredo_anterior_expira_em: Date | string | null;
  webhook_chave_versao: number;
}

const SQL_AUTENTICAR_WEBHOOK = `
  select tenant_id, conexao_id, modo, pausado_em,
         webhook_segredo_cifrado, webhook_segredo_iv, webhook_segredo_tag,
         webhook_segredo_anterior_cifrado, webhook_segredo_anterior_iv, webhook_segredo_anterior_tag,
         webhook_segredo_anterior_expira_em, webhook_chave_versao
    from integracao.autenticar_webhook_erp($1)
`;

export interface ReceptorWebhookErp {
  receber(entrada: EntradaReceptorWebhookErp): Promise<ResultadoHttpWebhookErp>;
}

/** Cria o receptor de webhooks do Macuxi ERP pronto para ser montado no Fastify ou chamado diretamente em testes. */
export function criarReceptorWebhookErp(opcoes: OpcoesReceptorWebhookErp = {}): ReceptorWebhookErp {
  return {
    async receber(entrada: EntradaReceptorWebhookErp): Promise<ResultadoHttpWebhookErp> {
      const tenantCodigo = entrada.tenantCodigo.trim();
      if (!tenantCodigo) {
        return {
          status: 404,
          corpo: { codigo: 'NAO_ENCONTRADO', mensagem: 'Endpoint de webhook indisponível.' },
        };
      }

      // 1) Pré-valida presença dos 4 cabeçalhos obrigatórios antes de consultar o banco
      const cab = extrairCabecalhosWebhookErp(entrada.cabecalhos);
      if (!cab.ok) {
        return { status: 401, corpo: { codigo: cab.codigo, mensagem: cab.mensagem } };
      }

      // 2) Resolve tenant/conexão/segredos cifrados pela SECURITY DEFINER da migração 0124
      const auth = await entrada.banco.semTenant(async (db) => {
        const { rows } = await db.query<LinhaAuthWebhook>(SQL_AUTENTICAR_WEBHOOK, [tenantCodigo]);
        return rows[0] ?? null;
      });
      if (!auth) {
        return {
          status: 404,
          corpo: { codigo: 'NAO_ENCONTRADO', mensagem: 'Endpoint de webhook indisponível.' },
        };
      }

      // 3) Decifra segredo atual (e anterior, se houver) usando HKDF `erp_rest.webhook_segredo@v1` + AAD
      const chaves = opcoes.chaves ?? carregarChavesConexaoErp(opcoes.envSegredos ? opcoes.envSegredos() : process.env);
      if (!chaves) {
        entrada.log?.error({ motivo: 'cofre_sem_chave' }, 'Cofre indisponível ao validar webhook da API do ERP');
        return {
          status: 503,
          corpo: { codigo: 'SERVICO_INDISPONIVEL', mensagem: 'Serviço temporariamente indisponível.' },
        };
      }

      const versao = Number(auth.webhook_chave_versao);
      const segredoAtual = decifrarSegredoConexaoErp(chaves, {
        tenantId: auth.tenant_id,
        conexaoId: auth.conexao_id,
        finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
        cifrado: auth.webhook_segredo_cifrado,
        iv: auth.webhook_segredo_iv,
        tag: auth.webhook_segredo_tag,
        versao,
      });
      if (!segredoAtual) {
        entrada.log?.error({ conexao_id: auth.conexao_id }, 'Falha ao decifrar segredo HMAC do webhook');
        return {
          status: 503,
          corpo: { codigo: 'SERVICO_INDISPONIVEL', mensagem: 'Serviço temporariamente indisponível.' },
        };
      }

      let segredoAnterior: string | null = null;
      if (
        auth.webhook_segredo_anterior_cifrado
        && auth.webhook_segredo_anterior_iv
        && auth.webhook_segredo_anterior_tag
        && auth.webhook_segredo_anterior_expira_em
      ) {
        segredoAnterior = decifrarSegredoConexaoErp(chaves, {
          tenantId: auth.tenant_id,
          conexaoId: auth.conexao_id,
          finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
          cifrado: auth.webhook_segredo_anterior_cifrado,
          iv: auth.webhook_segredo_anterior_iv,
          tag: auth.webhook_segredo_anterior_tag,
          versao,
        });
      }

      // 4) Valida anti-replay ±5 min e HMAC-SHA256 com suporte à janela dupla de 24 h
      const agora = entrada.agora ? entrada.agora() : new Date();
      const agoraS = Math.floor(agora.getTime() / 1000);
      const validacao = validarRequisicaoWebhookErp({
        cabecalhos: entrada.cabecalhos,
        corpoUtf8: entrada.corpoBrutoUtf8,
        segredoAtual,
        segredoAnterior,
        rotacaoAte: auth.webhook_segredo_anterior_expira_em,
        agoraS,
      });
      if (!validacao.ok) {
        entrada.log?.warn(
          { tenant_id: auth.tenant_id, codigo: validacao.codigo, evento: cab.cabecalhos.eventoNome },
          'Webhook da API do ERP recusado na validação HMAC',
        );
        return {
          status: 401,
          corpo: { codigo: validacao.codigo, mensagem: validacao.mensagem },
        };
      }

      // Só informa estado pausado a emissor autenticado por HMAC válido (evita enumeração de estado)
      if (auth.pausado_em !== null) {
        return {
          status: 403,
          corpo: { codigo: 'WEBHOOK_PAUSADO', mensagem: 'Recepção de webhook pausada para esta empresa.' },
        };
      }

      // 5) Parse e validação do envelope JSON do corpo (após autenticar assinatura)
      let payloadJson: unknown;
      try {
        payloadJson = JSON.parse(entrada.corpoBrutoUtf8) as unknown;
      } catch {
        return {
          status: 400,
          corpo: { codigo: 'VALIDACAO', mensagem: 'Corpo JSON do webhook inválido.' },
        };
      }
      const envelope = WebhookErpEnvelope.passthrough().safeParse(payloadJson);
      if (!envelope.success) {
        return {
          status: 400,
          corpo: { codigo: 'VALIDACAO', mensagem: 'Corpo JSON do webhook fora do contrato esperado.' },
        };
      }

      // 6) Persistência idempotente em `integracao.webhook_recebido` (`ON CONFLICT (tenant_id, webhook_id) DO NOTHING`)
      const inserido = await entrada.banco.comTenant(auth.tenant_id, async (db) => {
        const { rows } = await db.query<{ id: string }>(
          `insert into integracao.webhook_recebido
             (tenant_id, conexao_id, webhook_id, evento_nome, timestamp_s, status, payload, recebido_em)
           values ($1, $2, $3, $4, $5, 'recebido', $6::jsonb, $7::timestamptz)
           on conflict (tenant_id, webhook_id) do nothing
           returning id`,
          [
            auth.tenant_id,
            auth.conexao_id,
            validacao.webhookId,
            validacao.eventoNome,
            validacao.timestampS,
            JSON.stringify(envelope.data),
            agora.toISOString(),
          ],
        );
        return rows.length > 0;
      });

      entrada.log?.info(
        {
          tenant_id: auth.tenant_id,
          webhook_id: validacao.webhookId,
          evento: validacao.eventoNome,
          duplicado: !inserido,
          usou_segredo_anterior: validacao.usouSegredoAnterior,
        },
        'Webhook da API do ERP recebido',
      );

      return {
        status: 202,
        corpo: {
          aceito: true,
          webhook_id: validacao.webhookId,
          duplicado: !inserido,
          status: inserido ? 'recebido' : 'ja_recebido',
        },
      };
    },
  };
}
