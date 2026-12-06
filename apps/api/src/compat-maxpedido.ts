/**
 * Plugin HTTP Fastify para o Modo 3 — Compatibilidade Plug-and-Play maxPedido (ADR 0092, RN-INT-34..RN-INT-41).
 * - Encapsulado em `CAMINHO_BASE_COMPAT_MAXPEDIDO` (`/compat/maxpedido`), isolado de `/v1/*` e `/integracao/v1/*`.
 * - Suporta rotas duais com e sem `/api/v1` (ex.: `/Login` e `/api/v1/Login`, `/:endpoint` e `/api/v1/:endpoint`),
 *   com matching case-insensitive de nomes de endpoint delegado à fachada isolada `criarServicoCompatMaxPedido`.
 * - Compressão GZIP / Brotli em streaming na entrada com trava anti-zip-bomb:
 *   teto wire comprimido = 2 MiB (`TETO_CORPO_COMPRIMIDO_COMPAT_BYTES`),
 *   teto pós-descompressão = 10 MiB (`TETO_DESCOMPRESSAO_COMPAT_BYTES`, HTTP 413),
 *   timeout = 5 s (`TIMEOUT_DESCOMPRESSAO_COMPAT_MS`, HTTP 408).
 * - Compressão `br`/`gzip` negociada na saída (`Accept-Encoding`) com `Vary: Accept-Encoding`.
 * - Zero dado pessoal, senha, token ou payload bruto em logs (`log-seguro.test.ts`).
 */
import { Readable } from 'node:stream';
import {
  CAMINHO_BASE_COMPAT_MAXPEDIDO,
  criarServicoCompatMaxPedido,
  type BancoServicoCompat,
  type OpcoesServicoCompat,
  type ServicoCompatMaxPedido,
} from '@macuxi/integracao/api';
import type { AcessoBanco, Manifesto } from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { esperaDoPoolEsgotada } from './banco';
import {
  comprimirResposta,
  descomprimirStreamComTeto,
  ErroDescompressaoCorpo,
  lerEncodingEntrada,
  LIMIAR_COMPRESSAO_RESPOSTA_BYTES,
  negociarEncodingResposta,
  TETO_CORPO_COMPRIMIDO_COMPAT_BYTES,
  TETO_DESCOMPRESSAO_COMPAT_BYTES,
  TIMEOUT_DESCOMPRESSAO_COMPAT_MS,
} from './compressao';
import { bancoFora, RETRY_AFTER_INDISPONIVEL_S } from './conector';
import { ErroHttp } from './erros';
import { transacaoTenant } from './outbox';

/** Marca das rotas de compatibilidade em `routeOptions.config` (isenta de `excedeElementos` global, pois aplica teto próprio). */
export interface ConfigRotaCompatMaxPedido {
  macuxiCompatMaxPedido: true;
}

export function ehRotaCompatMaxPedido(req: FastifyRequest): boolean {
  return (req.routeOptions?.config as Partial<ConfigRotaCompatMaxPedido> | undefined)?.macuxiCompatMaxPedido === true;
}

export interface DependenciasCompatMaxPedido {
  manifestos: readonly Manifesto[];
  acesso: AcessoBanco;
  relogio: () => Date;
  servico?: ServicoCompatMaxPedido;
  opcoesServico?: OpcoesServicoCompat;
}

interface CorpoCompatBruto {
  readonly dados: unknown;
  readonly bytes: number;
}

function extrairBytesCorpo(req: FastifyRequest): CorpoCompatBruto {
  const b = req.body as Partial<CorpoCompatBruto> | undefined;
  if (b && typeof b === 'object' && 'dados' in b && typeof b.bytes === 'number') {
    return { dados: b.dados, bytes: b.bytes };
  }
  return { dados: req.body ?? {}, bytes: 0 };
}

/**
 * Monta as rotas `/compat/maxpedido/*` e devolve o controlador de invalidação de cache por tenant
 * (usado por `bko-compat` ao ativar, rotacionar senha ou desativar o Modo 3).
 */
export function registrarCompatMaxPedido(
  app: FastifyInstance,
  dep: DependenciasCompatMaxPedido,
): { invalidarCacheTenant: (tenantId: string) => void } {
  const servico = dep.servico ?? criarServicoCompatMaxPedido(dep.opcoesServico);
  const banco: BancoServicoCompat = {
    semTenant: (fn) => dep.acesso.semTenant(fn),
    comTenant: (tenantId, fn) =>
      dep.acesso.comTenant(tenantId, (db) =>
        fn(
          db,
          transacaoTenant(db, {
            manifestos: dep.manifestos,
            modulo: 'integracao',
            tenantId,
            usuarioId: null,
            requestId: 'compat-maxpedido',
            agora: dep.relogio,
            fuso: () => 'America/Manaus',
            log: app.log,
          }),
        ),
      ),
  };

  void app.register(
    async (inst) => {
      inst.addHook('onRequest', async (_req, reply) => {
        reply.header('cache-control', 'no-store');
      });

      // Parser dedicado que aceita JSON puro, GZIP e Brotli respeitando teto wire 2 MiB (comprimido) / 10 MiB (descomprimido)
      inst.removeAllContentTypeParsers();
      inst.addContentTypeParser(['application/json', 'text/plain', 'application/octet-stream'], async (req: FastifyRequest, payload: Readable) => {
        const encoding = lerEncodingEntrada(req.headers['content-encoding']);
        if (encoding === 'nao_suportado') {
          throw new ErroDescompressaoCorpo(415, 'codificacao_nao_suportada', 'Content-Encoding não suportado; use gzip, br ou identity.');
        }

        const limiteWire = encoding === 'identity' ? TETO_DESCOMPRESSAO_COMPAT_BYTES : TETO_CORPO_COMPRIMIDO_COMPAT_BYTES;
        const chunks: Buffer[] = [];
        let totalWire = 0;
        for await (const chunk of payload) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
          totalWire += buf.length;
          if (totalWire > limiteWire) {
            throw new ErroDescompressaoCorpo(
              413,
              'corpo_grande',
              encoding === 'identity'
                ? 'Payload excede o limite de 10 MB.'
                : 'Payload comprimido excede o limite de 2 MB.',
            );
          }
          chunks.push(buf);
        }

        const bruto = Buffer.concat(chunks);
        let descomprimido: Buffer;
        if (encoding === 'identity') {
          descomprimido = bruto;
        } else {
          descomprimido = await descomprimirStreamComTeto(
            Readable.from([bruto]),
            encoding,
            TETO_DESCOMPRESSAO_COMPAT_BYTES,
            {
              tetoMaximoBytes: TETO_DESCOMPRESSAO_COMPAT_BYTES,
              timeoutMs: TIMEOUT_DESCOMPRESSAO_COMPAT_MS,
            },
          );
        }

        const texto = descomprimido.toString('utf8').trim();
        if (!texto) return { dados: {}, bytes: descomprimido.length } satisfies CorpoCompatBruto;
        try {
          return { dados: JSON.parse(texto) as unknown, bytes: descomprimido.length } satisfies CorpoCompatBruto;
        } catch {
          throw new ErroDescompressaoCorpo(400, 'json_invalido', 'Corpo JSON inválido.');
        }
      });

      // Negociação de compressão `br` / `gzip` na saída com `Vary: Accept-Encoding`
      inst.addHook('onSend', async (req, reply, payload) => {
        reply.header('vary', 'Accept-Encoding');
        if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
        const tamanho = typeof payload === 'string' ? Buffer.byteLength(payload, 'utf8') : payload.length;
        if (tamanho < LIMIAR_COMPRESSAO_RESPOSTA_BYTES) return payload;
        const enc = negociarEncodingResposta(req.headers['accept-encoding']);
        if (!enc) return payload;
        reply.header('content-encoding', enc);
        reply.removeHeader('content-length');
        return comprimirResposta(payload, enc);
      });

      inst.setErrorHandler((erro, req, reply) => {
        if (erro instanceof ErroDescompressaoCorpo) {
          return reply.code(erro.statusCode).send({
            codigo: erro.codigo,
            mensagem: erro.message,
          });
        }
        const codigoFastify = (erro as { code?: string }).code;
        if (codigoFastify === 'FST_ERR_CTP_BODY_TOO_LARGE') {
          return reply.code(413).send({
            codigo: 'corpo_grande',
            mensagem: 'Payload excede o limite permitido.',
          });
        }
        if (codigoFastify === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
          return reply.code(415).send({
            codigo: 'tipo_conteudo_nao_suportado',
            mensagem: 'Envie o payload com Content-Type application/json.',
          });
        }
        if ((erro instanceof ErroHttp && erro.status === 503) || esperaDoPoolEsgotada(erro) || bancoFora(erro)) {
          req.log.warn({ modulo: 'integracao', rota: 'compat_maxpedido', codigo: 'SERVICO_INDISPONIVEL' }, 'serviço indisponível na camada de compatibilidade');
          reply.header('retry-after', String(RETRY_AFTER_INDISPONIVEL_S));
          return reply.code(503).send({
            codigo: 'servico_indisponivel',
            mensagem: 'Serviço temporariamente indisponível.',
          });
        }
        req.log.error({ err: erro, modulo: 'integracao', rota: 'compat_maxpedido' }, 'erro não tratado na camada de compatibilidade');
        return reply.code(500).send({
          codigo: 'erro_interno',
          mensagem: 'Erro interno ao processar requisição.',
        });
      });

      const cfg: ConfigRotaCompatMaxPedido = { macuxiCompatMaxPedido: true };

      const autenticar = async (req: FastifyRequest, reply: FastifyReply) => {
        const auth = await servico.autenticar({
          authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
          banco,
          agora: dep.relogio,
        });
        if (!auth.ok) {
          void reply.code(auth.resposta.status).send(auth.resposta.corpo);
          return null;
        }
        return auth.ctx;
      };

      const logReq = (req: FastifyRequest) => ({
        info: (obj: Record<string, unknown>, msg: string) => req.log.info({ ...obj, request_id: req.id }, msg),
        warn: (obj: Record<string, unknown>, msg: string) => req.log.warn({ ...obj, request_id: req.id }, msg),
      });

      const registrarPar = (
        method: 'GET' | 'POST' | 'PUT' | 'DELETE',
        caminho: string,
        handler: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
      ) => {
        for (const url of [caminho, `/api/v1${caminho}`]) {
          inst.route({
            method,
            url,
            bodyLimit: TETO_DESCOMPRESSAO_COMPAT_BYTES,
            config: cfg,
            handler,
          });
        }
      };

      // 1. Login dedicado (sem JWT prévio)
      const tratarLogin = async (req: FastifyRequest, reply: FastifyReply) => {
        const { dados } = extrairBytesCorpo(req);
        const res = await servico.login({
          corpo: dados,
          ip: req.ip || '0.0.0.0',
          banco,
          agora: dep.relogio,
          log: logReq(req),
        });
        return reply.code(res.status).send(res.corpo);
      };
      registrarPar('POST', '/Login', tratarLogin);
      registrarPar('POST', '/login', tratarLogin);

      // 2. Polling e retornos de pedidos
      const tratarGetStatusPedidos = async (req: FastifyRequest, reply: FastifyReply) => {
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const p = req.params as { listaStatus?: string; tipoPedido?: string };
        const res = await servico.consultarStatusPedidos({
          listaStatus: p.listaStatus ?? '1',
          tipoPedido: p.tipoPedido ?? '0',
          auth: ctx,
          banco,
          agora: dep.relogio,
        });
        return reply.code(res.status).send(res.corpo);
      };
      registrarPar('GET', '/StatusPedidos/:listaStatus/:tipoPedido', tratarGetStatusPedidos);
      registrarPar('GET', '/StatusPedidos/:listaStatus', tratarGetStatusPedidos);

      registrarPar('PUT', '/StatusPedidos', async (req, reply) => {
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const { dados } = extrairBytesCorpo(req);
        const res = await servico.processarRetornoPedidos({
          endpoint: 'StatusPedidos',
          corpo: dados,
          auth: ctx,
          banco,
          agora: dep.relogio,
        });
        return reply.code(res.status).send(res.corpo);
      });

      registrarPar('PUT', '/StatusCriticas', async (req, reply) => {
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const { dados } = extrairBytesCorpo(req);
        const res = await servico.processarRetornoPedidos({
          endpoint: 'StatusCriticas',
          corpo: dados,
          auth: ctx,
          banco,
          agora: dep.relogio,
        });
        return reply.code(res.status).send(res.corpo);
      });

      // 3. Polling e retornos de pré-cadastros de clientes
      registrarPar('GET', '/StatusClientes/:listaStatus', async (req, reply) => {
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const p = req.params as { listaStatus?: string };
        const res = await servico.consultarStatusClientes({
          listaStatus: p.listaStatus ?? '1',
          auth: ctx,
          banco,
          agora: dep.relogio,
        });
        return reply.code(res.status).send(res.corpo);
      });

      registrarPar('PUT', '/StatusClientes', async (req, reply) => {
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const { dados } = extrairBytesCorpo(req);
        const res = await servico.processarRetornoClientes({
          corpo: dados,
          auth: ctx,
          banco,
          agora: dep.relogio,
        });
        return reply.code(res.status).send(res.corpo);
      });

      // 4. Entrada genérica para os 111+ endpoints ativos e passivos (Escudo 200 OK)
      const tratarEntrada = async (req: FastifyRequest, reply: FastifyReply) => {
        const endpoint = String((req.params as { endpoint?: string }).endpoint ?? '').trim();
        if (endpoint.toLowerCase() === 'login' && req.method === 'POST') {
          return tratarLogin(req, reply);
        }
        const ctx = await autenticar(req, reply);
        if (!ctx) return;
        const { dados, bytes } = extrairBytesCorpo(req);
        const res = await servico.processarEntrada({
          endpoint,
          corpo: dados,
          bytesCorpo: bytes,
          auth: ctx,
          banco,
          agora: dep.relogio,
          log: logReq(req),
        });
        return reply.code(res.status).send(res.corpo);
      };

      registrarPar('POST', '/:endpoint', tratarEntrada);
      registrarPar('PUT', '/:endpoint', tratarEntrada);
      registrarPar('DELETE', '/:endpoint', tratarEntrada);
    },
    { prefix: CAMINHO_BASE_COMPAT_MAXPEDIDO },
  );

  return { invalidarCacheTenant: (tenantId: string) => servico.invalidarCacheTenant(tenantId) };
}
