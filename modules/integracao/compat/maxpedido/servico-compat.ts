/**
 * Serviço HTTP agnóstico de framework para o Modo 3 — Compatibilidade Plug-and-Play maxPedido (ADR 0092).
 *
 * Responsabilidades:
 * - `POST /Login`: Argon2id + pepper + hash dummy tempo constante + rate-limit (10 falhas / 5 min -> 429) + JWT HKDF isolado;
 * - Verificação do Bearer JWT em toda chamada subsequente (assinatura, `aud`, `typ`, `ver` vigente e `empresa_modo = 'compatibilidade_maxpedido'`);
 * - `POST|PUT|DELETE /:endpoint`: teto 5.000 registros (413), tradução dos endpoints ativos -> `gravarLote` (pipeline canônico ADR 0089)
 *   + Escudo Anti-Quebra 200 OK para os 111 endpoints com telemetria sem PII em `integracao.compat_endpoint_metrica`;
 * - `GET/PUT StatusPedidos`, `PUT StatusCriticas`, `GET/PUT StatusClientes` (polling passivo + retornos T-0242 / ADR 0069).
 */
import { createHash, randomUUID } from 'node:crypto';
import type { ClienteBanco, TransacaoTenant } from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import type { CompatLoginAutenticacao } from '../../db/nuvem';
import { gravarLote } from '../../api/rotas-lotes';
import { executarRetornoPedidoTx } from '../../api/motor-retornos';
import {
  lerPepperCompat,
  LimitadorLoginCompat,
  PARAMETROS_ARGON2_COMPAT,
  verificarDummyTempoConstante,
  verificarSenhaCompat,
  type ParametrosHashCompat,
} from './auth/credencial';
import { emitirJwtCompat, resolverChavesJwtCompat, verificarJwtCompat, type ClaimsJwtCompat } from './auth/jwt-compat';
import { resolverEndpointCatalogo } from './contratos/endpoints-catalogo';
import { extrairLoginCompat, respostaLoginInvalido, respostaLoginOk } from './contratos/login';
import { extrairListaRegistrosMaiusculos } from './http/normalizador';
import {
  consultarStatusClientesCompat,
  consultarStatusPedidosCompat,
  processarRetornoClientesCompat,
  processarRetornoPedidosCompat,
} from './saida/pedidos-clientes';
import { resolverPedidoUuidPorIdCompat } from './saida/mapa-sequencial';
import { registrarMetricaEndpointCompat } from './telemetria/metrica-endpoint';
import { traduzirEntradaMaxPedido } from './tradutores/entrada-tradutores';

export const CAMINHO_BASE_COMPAT_MAXPEDIDO = '/compat/maxpedido' as const;
export const IDENTIFICADOR_CONECTOR_COMPAT_MAXPEDIDO = 'compat-maxpedido' as const;
export const MAX_REGISTROS_LOTE_COMPAT = 5_000;

export interface BancoServicoCompat {
  semTenant<T>(fn: (db: ClienteBanco) => Promise<T>): Promise<T>;
  comTenant<T>(tenantId: string, fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T>;
}

export interface LogCompat {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface OpcoesServicoCompat {
  chaves?: ChavesSegredos;
  envSegredos?: () => Readonly<Record<string, string | undefined>>;
  parametrosArgon2?: ParametrosHashCompat;
  ttlTokenSegundos?: number;
}

export interface RespostaHttpCompat {
  readonly status: number;
  readonly corpo: Record<string, unknown>;
}

export interface ContextoAutenticadoCompat {
  readonly claims: ClaimsJwtCompat;
  readonly tenantId: string;
  readonly fuso: string;
  readonly credencialId: string;
}

type CacheCredencial = {
  versaoSenha: number;
  modoAtivo: boolean;
  fuso: string;
  expiraMs: number;
};

const CACHE_TTL_MS = 30_000;

export interface ServicoCompatMaxPedido {
  invalidarCacheTenant(tenantId: string): void;
  login(entrada: {
    corpo: unknown;
    ip: string;
    banco: BancoServicoCompat;
    agora: () => Date;
    log: LogCompat;
  }): Promise<RespostaHttpCompat>;
  autenticar(entrada: {
    authorization: string | undefined;
    banco: BancoServicoCompat;
    agora: () => Date;
  }): Promise<{ ok: true; ctx: ContextoAutenticadoCompat } | { ok: false; resposta: RespostaHttpCompat }>;
  processarEntrada(entrada: {
    endpoint: string;
    corpo: unknown;
    bytesCorpo: number;
    auth: ContextoAutenticadoCompat;
    banco: BancoServicoCompat;
    agora: () => Date;
    log: LogCompat;
  }): Promise<RespostaHttpCompat>;
  consultarStatusPedidos(entrada: {
    listaStatus: string;
    tipoPedido: string;
    auth: ContextoAutenticadoCompat;
    banco: BancoServicoCompat;
    agora: () => Date;
  }): Promise<RespostaHttpCompat>;
  processarRetornoPedidos(entrada: {
    endpoint: 'StatusPedidos' | 'StatusCriticas';
    corpo: unknown;
    auth: ContextoAutenticadoCompat;
    banco: BancoServicoCompat;
    agora: () => Date;
  }): Promise<RespostaHttpCompat>;
  consultarStatusClientes(entrada: {
    listaStatus: string;
    auth: ContextoAutenticadoCompat;
    banco: BancoServicoCompat;
    agora: () => Date;
  }): Promise<RespostaHttpCompat>;
  processarRetornoClientes(entrada: {
    corpo: unknown;
    auth: ContextoAutenticadoCompat;
    banco: BancoServicoCompat;
    agora: () => Date;
  }): Promise<RespostaHttpCompat>;
}

async function garantirConectorTecnicoCompat(
  db: ClienteBanco,
  tenantId: string,
): Promise<{ id: string; identificador: string }> {
  const existente = await db.query<{ id: string; identificador: string }>(
    `select id, identificador
       from integracao.conector
      where tenant_id = $1 and identificador = $2 and deleted_at is null
      limit 1`,
    [tenantId, IDENTIFICADOR_CONECTOR_COMPAT_MAXPEDIDO],
  );
  if (existente.rows[0]) return existente.rows[0];

  const { rows } = await db.query<{ id: string; identificador: string }>(
    `insert into integracao.conector
       (tenant_id, identificador, nome, tipo, ativo, recebe_pedidos, entidades)
     values ($1, $2, 'Compatibilidade Plug-and-Play', 'nuvem', false, false, $3::text[])
     on conflict (tenant_id, identificador) where deleted_at is null do update set updated_at = now()
     returning id, identificador`,
    [
      tenantId,
      IDENTIFICADOR_CONECTOR_COMPAT_MAXPEDIDO,
      [
        'filial', 'vendedor', 'catalogo_no', 'forma_pagamento', 'prazo_pagamento',
        'produto', 'preco', 'tabela_escalonada', 'estoque', 'cliente',
        'transportadora', 'rota', 'titulo', 'nota',
      ],
    ],
  );
  return rows[0]!;
}

export function criarServicoCompatMaxPedido(opcoes: OpcoesServicoCompat = {}): ServicoCompatMaxPedido {
  const limitador = new LimitadorLoginCompat(10, 5 * 60 * 1000);
  const cacheCred = new Map<string, CacheCredencial>();

  const obterEnv = () => (opcoes.envSegredos ? opcoes.envSegredos() : process.env);
  const obterChaves = () => resolverChavesJwtCompat({ chaves: opcoes.chaves, env: obterEnv() });

  return {
    invalidarCacheTenant(tenantId: string) {
      cacheCred.delete(tenantId);
    },

    async login({ corpo, ip, banco, agora, log }) {
      const credEntrada = extrairLoginCompat(corpo);
      if (!credEntrada) {
        return { status: 401, corpo: respostaLoginInvalido() as unknown as Record<string, unknown> };
      }

      const agoraDt = agora();
      const agoraMs = agoraDt.getTime();
      if (limitador.estaBloqueado(ip, credEntrada.login, agoraMs)) {
        log.warn({ modulo: 'integracao', rota: 'compat_login', codigo: 'RATE_LIMIT' }, 'tentativas excessivas no login compat');
        return {
          status: 429,
          corpo: respostaLoginInvalido('Muitas tentativas. Aguarde alguns minutos.') as unknown as Record<string, unknown>,
        };
      }

      const registro = await banco.semTenant(async (db) => {
        const { rows } = await db.query<CompatLoginAutenticacao>(
          'select credencial_id, tenant_id, tenant_codigo, tenant_fuso, login, senha_hash, versao_senha, versao_pepper from integracao.autenticar_compat_login($1)',
          [credEntrada.login],
        );
        return rows[0] ?? null;
      });

      const env = obterEnv();
      const versaoPepper = registro?.versao_pepper ?? 1;
      let pepper: string;
      try {
        pepper = lerPepperCompat(env, versaoPepper).pepper;
      } catch {
        return {
          status: 503,
          corpo: respostaLoginInvalido('Serviço temporariamente indisponível') as unknown as Record<string, unknown>,
        };
      }

      if (!registro) {
        verificarDummyTempoConstante(credEntrada.password, pepper, opcoes.parametrosArgon2 ?? PARAMETROS_ARGON2_COMPAT);
        limitador.registrarFalha(ip, credEntrada.login, agoraMs);
        return { status: 401, corpo: respostaLoginInvalido() as unknown as Record<string, unknown> };
      }

      const valida = verificarSenhaCompat(credEntrada.password, registro.senha_hash, pepper);
      if (!valida) {
        limitador.registrarFalha(ip, credEntrada.login, agoraMs);
        log.warn({ modulo: 'integracao', rota: 'compat_login', tenant_id: registro.tenant_id, codigo: 'SENHA_INVALIDA' }, 'falha de autenticação compat');
        return { status: 401, corpo: respostaLoginInvalido() as unknown as Record<string, unknown> };
      }

      limitador.limpar(ip, credEntrada.login);

      const emitido = emitirJwtCompat({
        credencialId: registro.credencial_id,
        tenantId: registro.tenant_id,
        versaoSenha: registro.versao_senha,
        chaves: obterChaves(),
        agora: agoraDt,
        ttlSegundos: opcoes.ttlTokenSegundos,
      });

      await banco.comTenant(registro.tenant_id, async (db) => {
        await db.query(
          'update integracao.compat_credencial set ultimo_login_em = $2::timestamptz where tenant_id = $1 and id = $3',
          [registro.tenant_id, agoraDt.toISOString(), registro.credencial_id],
        );
      });

      cacheCred.set(registro.tenant_id, {
        versaoSenha: registro.versao_senha,
        modoAtivo: true,
        fuso: registro.tenant_fuso || 'America/Manaus',
        expiraMs: agoraMs + CACHE_TTL_MS,
      });

      log.info({ modulo: 'integracao', rota: 'compat_login', tenant_id: registro.tenant_id }, 'login compat autenticado');
      return {
        status: 200,
        corpo: respostaLoginOk({
          criadoEmIso: emitido.criadoEmIso,
          expiraEmIso: emitido.expiraEmIso,
          token: emitido.token,
        }) as unknown as Record<string, unknown>,
      };
    },

    async autenticar({ authorization, banco, agora }) {
      const m = typeof authorization === 'string' ? /^Bearer\s+(\S+)$/i.exec(authorization.trim()) : null;
      if (!m) {
        return { ok: false, resposta: { status: 401, corpo: { Sucess: false, Resposta: 'Token ausente ou inválido' } } };
      }

      let chaves: ChavesSegredos;
      try {
        chaves = obterChaves();
      } catch {
        return { ok: false, resposta: { status: 503, corpo: { Sucess: false, Resposta: 'Serviço indisponível' } } };
      }

      const agoraDt = agora();
      const ver = verificarJwtCompat(m[1]!, chaves, agoraDt);
      if (!ver.ok) {
        return { ok: false, resposta: { status: 401, corpo: { Sucess: false, Resposta: 'Token inválido ou expirado' } } };
      }

      const { claims } = ver;
      const emCache = cacheCred.get(claims.tid);
      if (emCache && emCache.expiraMs > agoraDt.getTime()) {
        if (!emCache.modoAtivo) {
          return {
            ok: false,
            resposta: { status: 409, corpo: { Sucess: false, codigo: 'MODO_COMPAT_MAXPEDIDO_INATIVO', Resposta: 'Modo de compatibilidade inativo' } },
          };
        }
        if (emCache.versaoSenha !== claims.ver) {
          return { ok: false, resposta: { status: 401, corpo: { Sucess: false, Resposta: 'Credencial revogada ou rotacionada' } } };
        }
        return {
          ok: true,
          ctx: { claims, tenantId: claims.tid, fuso: emCache.fuso, credencialId: claims.sub },
        };
      }

      const estado = await banco.comTenant(claims.tid, async (db) => {
        const [{ rows: modos }, { rows: creds }, { rows: tenants }] = await Promise.all([
          db.query<{ modo: string }>('select modo from integracao.empresa_modo where tenant_id = $1 and deleted_at is null limit 1', [claims.tid]),
          db.query<{ id: string; versao_senha: number; ativo: boolean; revogada_em: Date | null }>(
            'select id, versao_senha, ativo, revogada_em from integracao.compat_credencial where tenant_id = $1 and id = $2 and deleted_at is null limit 1',
            [claims.tid, claims.sub],
          ),
          db.query<{ fuso: string; status: string }>('select fuso, status from plataforma.tenant where id = $1 and deleted_at is null limit 1', [claims.tid]),
        ]);
        return { modo: modos[0]?.modo ?? 'hub_proprio', cred: creds[0] ?? null, tenant: tenants[0] ?? null };
      });

      if (!estado.tenant || estado.tenant.status !== 'ativo') {
        return { ok: false, resposta: { status: 401, corpo: { Sucess: false, Resposta: 'Empresa inativa' } } };
      }

      const modoAtivo = estado.modo === 'compatibilidade_maxpedido';
      if (!modoAtivo) {
        cacheCred.set(claims.tid, { versaoSenha: -1, modoAtivo: false, fuso: estado.tenant.fuso, expiraMs: agoraDt.getTime() + 5_000 });
        return {
          ok: false,
          resposta: { status: 409, corpo: { Sucess: false, codigo: 'MODO_COMPAT_MAXPEDIDO_INATIVO', Resposta: 'Modo de compatibilidade inativo' } },
        };
      }

      if (!estado.cred || !estado.cred.ativo || estado.cred.revogada_em !== null || estado.cred.versao_senha !== claims.ver) {
        return { ok: false, resposta: { status: 401, corpo: { Sucess: false, Resposta: 'Credencial revogada ou rotacionada' } } };
      }

      cacheCred.set(claims.tid, {
        versaoSenha: estado.cred.versao_senha,
        modoAtivo: true,
        fuso: estado.tenant.fuso || 'America/Manaus',
        expiraMs: agoraDt.getTime() + CACHE_TTL_MS,
      });

      return {
        ok: true,
        ctx: { claims, tenantId: claims.tid, fuso: estado.tenant.fuso || 'America/Manaus', credencialId: claims.sub },
      };
    },

    async processarEntrada({ endpoint, corpo, bytesCorpo, auth, banco, agora, log }) {
      const def = resolverEndpointCatalogo(endpoint);
      const registros = extrairListaRegistrosMaiusculos(corpo);
      if (registros.length > MAX_REGISTROS_LOTE_COMPAT) {
        return {
          status: 413,
          corpo: { Sucess: false, Resposta: `Lote excede o limite de ${MAX_REGISTROS_LOTE_COMPAT.toLocaleString('pt-BR')} registros` },
        };
      }

      const agoraDt = agora();
      const agoraIso = agoraDt.toISOString();

      await banco.comTenant(auth.tenantId, async (db, tx) => {
        if (def.modo === 'ativo' || def.hidrataAuxiliar) {
          try {
            const traduzido = await traduzirEntradaMaxPedido(def.nome, registros, {
              db,
              tenantId: auth.tenantId,
              fuso: auth.fuso,
              agora: agoraDt,
            });

            if (traduzido.lotes.length > 0 || traduzido.retornosHistorico.length > 0) {
              const conector = await garantirConectorTecnicoCompat(db, auth.tenantId);

              for (const lote of traduzido.lotes) {
                const payloadJson = JSON.stringify(lote.registros);
                const hashConteudo = createHash('sha256').update(payloadJson).digest('hex');
                const chave = `compat:${def.nome.toLowerCase()}:${lote.entidade}:${randomUUID()}`;
                await gravarLote(db, tx, {
                  tenantId: auth.tenantId,
                  conector,
                  chave,
                  hashConteudo,
                  env: {
                    entidade: lote.entidade,
                    modo: 'delta',
                    versao_contrato: lote.versaoContrato ?? 'v1',
                    registros: lote.registros,
                  },
                  recebidas: lote.registros.length,
                  versaoConector: 'compat-maxpedido-v2026.10.08',
                  bytes: bytesCorpo,
                  agora: agoraDt,
                  log,
                });
              }

              for (const ret of traduzido.retornosHistorico) {
                const pedidoUuid = await resolverPedidoUuidPorIdCompat(db, auth.tenantId, ret.numpedrca);
                if (!pedidoUuid) continue;
                await executarRetornoPedidoTx(db, tx, {
                  tenantId: auth.tenantId,
                  conectorId: conector.id,
                  retorno: {
                    versao_contrato: 'v1',
                    pedido_uuid: pedidoUuid,
                    status: ret.status === 'cancelado' ? 'cancelado' : 'integrado',
                    numero_erp: ret.numped ?? String(ret.numpedrca),
                    ...(ret.posicaoOperacional ? { posicao_operacional: ret.posicaoOperacional } : {}),
                    ...(ret.itensCortados.length > 0 ? { itens_cortados: ret.itensCortados } : {}),
                    ocorrido_em: ret.ocorridoEm,
                  },
                });
              }
            }
          } catch (err) {
            if (def.modo === 'passivo') {
              // Endpoint passivo (ex.: Cidades) nunca falha o lote
              log.warn({ modulo: 'integracao', rota: 'compat_passivo', endpoint: def.nome }, 'falha não bloqueante ao hidratar auxiliar passivo');
            } else {
              throw err;
            }
          }
        }

        await registrarMetricaEndpointCompat(db, {
          tenantId: auth.tenantId,
          endpoint: def.nome,
          modoTratamento: def.modo,
          direcao: def.direcao,
          registros: registros.length,
          statusHttp: 200,
          agoraIso,
        });
      });

      return {
        status: 200,
        corpo: {
          Sucess: true,
          Resposta: 'OK',
          Registros: registros.length,
        },
      };
    },

    async consultarStatusPedidos({ listaStatus, tipoPedido, auth, banco, agora }) {
      const agoraDt = agora();
      const resultado = await banco.comTenant(auth.tenantId, async (db) => {
        const res = await consultarStatusPedidosCompat(db, {
          tenantId: auth.tenantId,
          listaStatus,
          tipoPedido,
          fuso: auth.fuso,
          agora: agoraDt,
        });
        await registrarMetricaEndpointCompat(db, {
          tenantId: auth.tenantId,
          endpoint: 'StatusPedidos',
          modoTratamento: 'ativo',
          direcao: 'saida_retorno',
          registros: res.sucess.length,
          statusHttp: 200,
          agoraIso: agoraDt.toISOString(),
        });
        return res;
      });
      return { status: 200, corpo: resultado };
    },

    async processarRetornoPedidos({ endpoint, corpo, auth, banco, agora }) {
      const agoraDt = agora();
      const resumo = await banco.comTenant(auth.tenantId, async (db, tx) => {
        const conector = await garantirConectorTecnicoCompat(db, auth.tenantId);
        const r = await processarRetornoPedidosCompat(db, tx, {
          tenantId: auth.tenantId,
          conectorId: conector.id,
          corpo,
          agora: agoraDt,
        });
        await registrarMetricaEndpointCompat(db, {
          tenantId: auth.tenantId,
          endpoint,
          modoTratamento: 'ativo',
          direcao: 'saida_retorno',
          registros: r.processados,
          statusHttp: 200,
          agoraIso: agoraDt.toISOString(),
        });
        return r;
      });
      return {
        status: 200,
        corpo: { Sucess: true, Resposta: 'OK', Registros: resumo.processados },
      };
    },

    async consultarStatusClientes({ listaStatus, auth, banco, agora }) {
      const agoraDt = agora();
      const resultado = await banco.comTenant(auth.tenantId, async (db) => {
        const res = await consultarStatusClientesCompat(db, {
          tenantId: auth.tenantId,
          listaStatus,
          agora: agoraDt,
        });
        await registrarMetricaEndpointCompat(db, {
          tenantId: auth.tenantId,
          endpoint: 'StatusClientes',
          modoTratamento: 'ativo',
          direcao: 'saida_retorno',
          registros: res.sucess.length,
          statusHttp: 200,
          agoraIso: agoraDt.toISOString(),
        });
        return res;
      });
      return { status: 200, corpo: resultado };
    },

    async processarRetornoClientes({ corpo, auth, banco, agora }) {
      const agoraDt = agora();
      const resumo = await banco.comTenant(auth.tenantId, async (db, tx) => {
        const conector = await garantirConectorTecnicoCompat(db, auth.tenantId);
        const r = await processarRetornoClientesCompat(db, tx, {
          tenantId: auth.tenantId,
          conectorId: conector.id,
          corpo,
          agora: agoraDt,
        });
        await registrarMetricaEndpointCompat(db, {
          tenantId: auth.tenantId,
          endpoint: 'StatusClientes',
          modoTratamento: 'ativo',
          direcao: 'saida_retorno',
          registros: r.processados,
          statusHttp: 200,
          agoraIso: agoraDt.toISOString(),
        });
        return r;
      });
      return {
        status: 200,
        corpo: { Sucess: true, Resposta: 'OK', Registros: resumo.processados },
      };
    },
  };
}
