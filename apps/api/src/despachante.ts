/**
 * Despachante da outbox (ADR 0007, seção "Implementação (T-0022)"; migração 0003; RN-CORE-05).
 *
 * Lê `plataforma.evento` de TODOS os tenants com o papel `macuxi_worker` (sem BYPASSRLS: política própria só nesta
 * tabela, só as colunas do envelope) e entrega cada evento aos consumidores declarados nos módulos
 * (`ModuloApi.consumidores`, que só aceitam eventos de `consome` do manifesto):
 *   1. lote em ordem `(ocorrido_em, id)` com `for no key update skip locked` (vários processos não pegam o mesmo evento;
 *      "no key" porque o `insert` em `evento_consumo` do handler checa a FK com `for key share` na mesma linha: com
 *      `for update` o handler esperaria o lote e o lote o handler);
 *      só eventos com algum consumidor instalado — os outros ficam pendentes e um consumidor que chegar depois recebe o
 *      histórico (a outbox acumula e nada é perdido);
 *   2. consumidor sem o módulo ativo no tenant (licença, RN-CORE-02/03) não recebe; licenças, parâmetros e fuso do
 *      tenant são lidos uma vez por ciclo (`plataforma.tenant_modulo`, `parametro`, `tenant.fuso`);
 *   3. o handler roda com `macuxi_app` em `comTenant(tenant do envelope)` e, na MESMA transação, grava
 *      `plataforma.evento_consumo (consumidor, evento_id)` com `on conflict do nothing`: reentrega não repete o efeito,
 *      e um handler que falha desfaz o efeito e o registro juntos;
 *   3b. T-0121 (N2): efeito fora do banco (push, HTTP) é agendado com `ctx.aposConfirmar` e roda DEPOIS do commit, sem
 *      transação do `macuxi_app` aberta (não segura o horizonte do pull de nenhum tenant); se ele lançar, o registro do
 *      consumo é desfeito numa transação curta e o evento volta com espera (o handler roda de novo e confere no banco);
 *   4. todos os consumidores ok → `publicado_em`; alguma falha → `tentativas + 1`, `ultimo_erro` e espera crescente
 *      (`esperaPadrao`) antes da próxima tentativa; os que já tinham consumido não repetem (passo 3). O evento em espera
 *      sai do lote e os outros (de qualquer tenant) seguem. Com `tentativas >= maxTentativas` o evento para (fica
 *      pendente para análise). Reprocesso dos parados: `reprocessarParados` (docs/desenho/outbox-parada-v1014.md, §7).
 * A ordem entre eventos não é garantida quando há retentativa: o consumidor usa `envelope.ocorrido_em`.
 * `ctx.consultar` (ADR 0012; T-0060): consulta a outro módulo na transação do consumo, só as `usaConsultas` do módulo
 * consumidor; a implementação recebe o usuário de sistema (`USUARIO_SISTEMA_ID`, perfil admin, efetivos do tenant).
 * A espera fica na memória do processo (reiniciar tenta logo de novo uma vez; vários processos não compartilham a espera).
 * Logs: tenant_id, modulo, evento, evento_id, request_id, tentativas; nunca o payload (dado pessoal fica no banco).
 */
import { PAPEL_WORKER } from '@macuxi/db';
import {
  fusoDoTenantOuPadrao,
  modulosEfetivos,
  USUARIO_SISTEMA_ID,
  type AcessoBanco,
  type ConsumidorEvento,
  type ContextoAposConfirmar,
  type EnvelopeEvento,
  type LogRota,
  type ModuloApi,
  type ModuloId,
  type UsuarioDaRequisicao,
} from '@macuxi/platform-sdk';
import type pg from 'pg';
import { ErroPapelBanco } from './banco';
import { licencasDoTenantNoBanco, type LicencasTenant } from './licencas';
import { mensagemSegura } from './log-seguro';
import { FILTRO_OUTBOX_ABERTA } from './observabilidade';
import { publicadorTenant, registroDeConsultas, transacaoTenant } from './outbox';
import { classeDoErro, ErroTetoReprocesso, selecionarParados, TETO_REPROCESSO, type ResultadoReprocesso } from './reprocessar-outbox';
import { consumidoresDoModulo } from './trabalhos';

export interface OpcoesDespachante {
  /** Pool com o papel `macuxi_worker` (lê e marca a outbox de todos os tenants; não enxerga mais nada). */
  worker: Pick<pg.Pool, 'connect'>;
  /** Banco com o papel `macuxi_app` (`criarBancoApp`): licenças e handlers, sempre em `comTenant`. */
  app: AcessoBanco;
  /** Módulos instalados (padrão do processo: `MODULOS_API`). */
  modulos: readonly ModuloApi[];
  /**
   * Licenças do tenant (padrão: `licencasDoTenantNoBanco`: `plataforma.tenant_modulo`, `parametro` e `tenant.fuso`);
   * as dependências (RN-CORE-03) são aplicadas aqui. Os parâmetros e o fuso chegam ao consumidor e às consultas.
   */
  licencasNoTenant?: (tenantId: string) => Promise<LicencasTenant>;
  agora?: () => Date;
  /** Eventos por ciclo (padrão 100). Dentro de cada tenant a ordem `(ocorrido_em, id)` é preservada. */
  lote?: number;
  /** Máximo de tenants processados em paralelo dentro do mesmo lote (padrão 4). */
  concorrencia?: number;
  /** Tentativas até o evento parar (padrão 10). */
  maxTentativas?: number;
  /** Espera (ms) depois da n-ésima tentativa com falha (padrão `esperaPadrao`). */
  espera?: (tentativas: number) => number;
  log?: LogRota;
}

export interface ResumoCiclo {
  /** Eventos lidos no lote. */
  lidos: number;
  /** Marcados com `publicado_em` (todos os consumidores ativos ok). */
  publicados: number;
  /** Com alguma falha (voltam depois da espera). */
  comFalha: number;
  /** Handlers executados com sucesso (sem contar os já consumidos e os sem licença). */
  entregas: number;
}

export const LOTE_PADRAO = 100;
export const CONCORRENCIA_PADRAO = 4;
export const MAX_TENTATIVAS_PADRAO = 10;
const ESPERA_BASE_MS = 5_000;
const ESPERA_TETO_MS = 15 * 60_000;
const MAX_ERRO = 500;

/** 5 s, 10 s, 20 s… dobrando até 15 min (10 tentativas ≈ 50 min). */
export function esperaPadrao(tentativas: number): number {
  return Math.min(ESPERA_BASE_MS * 2 ** Math.max(0, tentativas - 1), ESPERA_TETO_MS);
}

const semLog: LogRota = { info: () => undefined, warn: () => undefined, error: () => undefined };

interface LinhaEvento {
  id: string;
  tenant_id: string;
  nome: string;
  modulo: string;
  payload: unknown;
  ocorrido_em: Date;
  tentativas: number;
  usuario_id: string | null;
  request_id: string | null;
}

// Só as colunas com grant para o worker (migração 0003; `deleted_at` pela migração do banco-dados da v1.0.30).
// O evento apagado (`deleted_at`, limpeza de cadastros da produção) sai da outbox: nem o ciclo nem o reprocesso o
// despacham. `deleted_at` só filtra; não vai no envelope.
const COLUNAS_EVENTO = 'id, tenant_id, nome, modulo, payload, ocorrido_em, tentativas, usuario_id, request_id';

const SQL_LOTE = `
  select ${COLUNAS_EVENTO}
    from plataforma.evento
   where ${FILTRO_OUTBOX_ABERTA}
     and nome = any($1::text[])
     and tentativas < $2
     and id <> all($3::uuid[])
   order by ocorrido_em, id
   limit $4
   for no key update skip locked`;

interface Assinatura {
  modulo: ModuloId;
  consumidor: ConsumidorEvento;
}

/** Licenças, parâmetros e fuso de um tenant, lidos uma vez por ciclo. */
interface TenantDoCiclo {
  efetivos: ReadonlySet<ModuloId>;
  /** Usuário de sistema das consultas feitas pelo consumidor (ADR 0012). */
  sistema: UsuarioDaRequisicao;
  parametros: (modulo: ModuloId) => Readonly<Record<string, unknown>>;
  fuso: string;
}

/** Sem `detail`/valores do erro do Postgres (T-0078 D-L1a): vai para o log e para a coluna de erro da outbox. */
const mensagemDe = (e: unknown): string => mensagemSegura(e).slice(0, MAX_ERRO);

function envelopeDe(l: LinhaEvento): EnvelopeEvento {
  return {
    evento_id: l.id,
    nome: l.nome,
    origem: l.modulo as ModuloId,
    tenant_id: l.tenant_id,
    usuario_id: l.usuario_id,
    request_id: l.request_id,
    ocorrido_em: l.ocorrido_em.toISOString(),
    payload: l.payload,
  };
}

type ClienteWorker = Pick<pg.ClientBase, 'query'>;

/** Todos os consumidores ativos ok: sai da outbox. */
async function marcarPublicado(c: ClienteWorker, id: string): Promise<void> {
  await c.query('update plataforma.evento set publicado_em = now(), tentativas = tentativas + 1, ultimo_erro = null where id = $1', [id]);
}

/** Marca todos os eventos concluídos do lote em um único UPDATE (reduz round-trips na drenagem em massa — 1D-02). */
async function marcarPublicadosEmLote(c: ClienteWorker, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await c.query('update plataforma.evento set publicado_em = now(), tentativas = tentativas + 1, ultimo_erro = null where id = any($1::uuid[])', [ids]);
}

/** Alguma falha: `tentativas + 1` e `ultimo_erro`; devolve as tentativas depois da soma. */
async function marcarFalha(c: ClienteWorker, id: string, falhas: readonly string[]): Promise<number> {
  const r = await c.query<{ tentativas: number }>('update plataforma.evento set tentativas = tentativas + 1, ultimo_erro = $2 where id = $1 returning tentativas', [
    id,
    falhas.join(' | ').slice(0, MAX_ERRO),
  ]);
  return r.rows[0]!.tentativas;
}

/** Falha fechada na subida: a conexão do despachante tem de ser o `macuxi_worker`, sem SUPERUSER nem BYPASSRLS. */
export async function verificarPapelWorker(pool: Pick<pg.Pool, 'query'>): Promise<void> {
  const r = await pool.query<{ usuario: string; superusuario: boolean; ignora_rls: boolean }>(
    'select current_user as usuario, r.rolsuper as superusuario, r.rolbypassrls as ignora_rls from pg_roles r where r.rolname = current_user',
  );
  const papel = r.rows[0];
  if (!papel) throw new ErroPapelBanco('Não foi possível ler o papel da conexão do despachante.');
  if (papel.usuario !== PAPEL_WORKER) throw new ErroPapelBanco(`O despachante só lê a outbox como ${PAPEL_WORKER} (conectou como ${papel.usuario}).`);
  if (papel.superusuario || papel.ignora_rls) throw new ErroPapelBanco(`${PAPEL_WORKER} não pode ser superusuário nem ter BYPASSRLS.`);
}

/** Eventos com consumidor instalado (o despachante só olha estes; os outros ficam na outbox). Também no resumo de `/v1/saude`. */
export function nomesConsumidos(modulos: readonly ModuloApi[]): string[] {
  return [...new Set(modulos.flatMap((m) => consumidoresDoModulo(m).map((c) => c.evento.nome)))];
}

export function criarDespachante(op: OpcoesDespachante) {
  const relogio = op.agora ?? (() => new Date());
  const lote = Number.isFinite(op.lote) ? Math.max(1, Math.trunc(op.lote!)) : LOTE_PADRAO;
  const concorrencia = Number.isFinite(op.concorrencia) ? Math.max(1, Math.trunc(op.concorrencia!)) : CONCORRENCIA_PADRAO;
  const maxTentativas = op.maxTentativas ?? MAX_TENTATIVAS_PADRAO;
  const espera = op.espera ?? esperaPadrao;
  const log = op.log ?? semLog;
  const manifestos = op.modulos.map((m) => m.manifesto);
  const instalados = manifestos.map((m) => m.id);

  const porEvento = new Map<string, Assinatura[]>();
  for (const m of op.modulos) {
    // ADR 0058: os trabalhos sob demanda entram como consumidores do módulo (gravam o pedido em plataforma.trabalho)
    for (const c of consumidoresDoModulo(m)) {
      const lista = porEvento.get(c.evento.nome) ?? [];
      lista.push({ modulo: m.manifesto.id, consumidor: c });
      porEvento.set(c.evento.nome, lista);
    }
  }
  const nomes = [...porEvento.keys()];

  const fonteLicencas = op.licencasNoTenant ?? ((tenantId: string) => licencasDoTenantNoBanco(tenantId, op.app));
  const consultas = registroDeConsultas(op.modulos);

  /** evento_id → instante (ms) antes do qual não tenta de novo. */
  const emEspera = new Map<string, number>();

  async function tenantDoCiclo(tenantId: string): Promise<TenantDoCiclo> {
    const l = await fonteLicencas(tenantId);
    // licença no nível do tenant: ativos ∩ instalados, menos quem perdeu dependência (RN-CORE-03); core sempre ativo
    const efetivos = modulosEfetivos({ manifestos, ativosNoTenant: l.ativosNoTenant, doPerfil: instalados });
    return {
      efetivos: new Set(efetivos),
      // ADR 0012: não há pessoa no consumo; a consulta enxerga o tenant inteiro (o consumidor já enxerga, pelo RLS)
      sistema: { id: USUARIO_SISTEMA_ID, tenant_id: tenantId, perfil: 'admin', modulos: efetivos },
      parametros: (m) => l.parametros[m] ?? {},
      fuso: fusoDoTenantOuPadrao(l.fuso),
    };
  }

  /** Entrega a todos os consumidores ativos; devolve as falhas e quantos handlers rodaram agora. */
  async function entregar(env: EnvelopeEvento, t: TenantDoCiclo): Promise<{ falhas: string[]; entregas: number }> {
    const falhas: string[] = [];
    let entregas = 0;
    for (const a of porEvento.get(env.nome) ?? []) {
      if (!t.efetivos.has(a.modulo)) continue;
      const campos = { tenant_id: env.tenant_id, modulo: a.modulo, evento: env.nome, evento_id: env.evento_id, request_id: env.request_id };
      const logConsumidor: LogRota = {
        info: (o, msg) => log.info({ ...campos, ...o }, msg),
        warn: (o, msg) => log.warn({ ...campos, ...o }, msg),
        error: (o, msg) => log.error({ ...campos, ...o }, msg),
      };
      // T-0121 (N2): efeitos fora do banco agendados pelo handler; só rodam depois do commit do consumo
      const efeitos: ((c: ContextoAposConfirmar) => Promise<void>)[] = [];
      try {
        const rodou = await op.app.comTenant(env.tenant_id, async (db) => {
          // idempotência (consumidor, evento_id) na mesma transação do efeito; a 2ª entrega espera a 1ª e não faz nada
          const r = await db.query(
            `insert into plataforma.evento_consumo (tenant_id, consumidor, evento_id) values ($1, $2, $3)
             on conflict (tenant_id, consumidor, evento_id) do nothing`,
            [env.tenant_id, a.modulo, env.evento_id],
          );
          if (!r.rowCount) return false;
          const payload: unknown = a.consumidor.evento.schema.parse(env.payload);
          const origem = { manifestos, modulo: a.modulo, tenantId: env.tenant_id, usuarioId: env.usuario_id, agora: relogio };
          await a.consumidor.executar(payload, {
            envelope: { ...env, payload },
            db,
            publicar: publicadorTenant(db, { ...origem, requestId: env.request_id }),
            // mesma transação do consumo; sem request_id no envelope, o rastreio da consulta usa o id do evento
            consultar: transacaoTenant(db, {
              ...origem,
              requestId: env.request_id ?? env.evento_id,
              usuario: t.sistema,
              // ADR 0025: no consumo a licença já é a do tenant; `{ licenca: 'tenant' }` dá o mesmo resultado
              modulosDoTenant: t.sistema.modulos,
              consultas,
              parametros: t.parametros,
              fuso: () => t.fuso,
              log: logConsumidor,
            }).consultar,
            parametros: () => t.parametros(a.modulo),
            fuso: () => t.fuso,
            agora: relogio,
            log: logConsumidor,
            aposConfirmar: (efeito) => {
              efeitos.push(efeito);
            },
          });
          return true;
        });
        if (rodou) entregas += 1;
      } catch (e) {
        falhas.push(`${a.modulo}: ${mensagemDe(e)}`);
        logConsumidor.warn({ erro: mensagemDe(e) }, 'consumidor falhou');
        continue;
      }
      const erroEfeito = await rodarEfeitos(efeitos, env, a.modulo, logConsumidor);
      if (erroEfeito) falhas.push(`${a.modulo}: ${erroEfeito}`);
    }
    return { falhas, entregas };
  }

  /**
   * T-0121 (N2): efeitos depois do commit, em ordem, sem transação aberta. No 1º que lança, os seguintes não rodam e o
   * registro do consumo é desfeito (transação curta) para o evento voltar com espera e o handler rodar de novo
   * ("no mínimo uma vez"; o handler confere no banco o que já foi feito). Devolve a mensagem do erro, ou `undefined`.
   */
  async function rodarEfeitos(
    efeitos: readonly ((c: ContextoAposConfirmar) => Promise<void>)[],
    env: EnvelopeEvento,
    modulo: ModuloId,
    logConsumidor: LogRota,
  ): Promise<string | undefined> {
    const c: ContextoAposConfirmar = {
      comTenant: (fn) => op.app.comTenant(env.tenant_id, fn),
      agora: relogio,
      log: logConsumidor,
    };
    for (const efeito of efeitos) {
      try {
        await efeito(c);
      } catch (e) {
        const msg = `efeito depois do commit: ${mensagemDe(e)}`;
        logConsumidor.warn({ erro: msg }, 'efeito depois do commit falhou; consumo desfeito');
        try {
          await op.app.comTenant(env.tenant_id, (db) =>
            db.query('delete from plataforma.evento_consumo where tenant_id = $1 and consumidor = $2 and evento_id = $3', [env.tenant_id, modulo, env.evento_id]),
          );
        } catch (e2) {
          // sem desfazer, a reentrega não roda o handler: o efeito se perde (fica no log para análise)
          logConsumidor.error({ erro: mensagemDe(e2) }, 'não foi possível desfazer o consumo depois do efeito com falha');
        }
        return msg;
      }
    }
    return undefined;
  }

  /** Um ciclo: lê um lote, entrega (paralelo entre tenants distintos, ordenado dentro de cada tenant) e marca. */
  async function ciclo(): Promise<ResumoCiclo> {
    const resumo: ResumoCiclo = { lidos: 0, publicados: 0, comFalha: 0, entregas: 0 };
    if (nomes.length === 0) return resumo;
    const agoraMs = relogio().getTime();
    for (const [id, ate] of emEspera) if (ate <= agoraMs) emEspera.delete(id);

    const c = await op.worker.connect();
    try {
      await c.query('begin');
      const linhas = (await c.query<LinhaEvento>(SQL_LOTE, [nomes, maxTentativas, [...emEspera.keys()], lote])).rows;
      resumo.lidos = linhas.length;
      if (linhas.length === 0) {
        await c.query('commit');
        return resumo;
      }

      // Agrupa por tenant preservando a ordem `(ocorrido_em, id)` dentro de cada tenant (1D-02)
      const porTenant = new Map<string, LinhaEvento[]>();
      for (const l of linhas) {
        const lista = porTenant.get(l.tenant_id);
        if (lista) lista.push(l);
        else porTenant.set(l.tenant_id, [l]);
      }

      const publicadosIds: string[] = [];
      const falhasDoLote: Array<{ linha: LinhaEvento; falhas: string[] }> = [];

      const processarGrupoTenant = async (tenantId: string, eventosTenant: readonly LinhaEvento[]): Promise<void> => {
        let t: TenantDoCiclo | undefined;
        let erroLicencas: string | undefined;
        try {
          t = await tenantDoCiclo(tenantId);
        } catch (e) {
          erroLicencas = `licencas: ${mensagemDe(e)}`;
        }
        for (const l of eventosTenant) {
          if (erroLicencas || !t) {
            falhasDoLote.push({ linha: l, falhas: [erroLicencas ?? 'licencas: erro desconhecido'] });
            continue;
          }
          const r = await entregar(envelopeDe(l), t);
          resumo.entregas += r.entregas;
          if (r.falhas.length === 0) {
            publicadosIds.push(l.id);
          } else {
            falhasDoLote.push({ linha: l, falhas: r.falhas });
          }
        }
      };

      const grupos = [...porTenant.entries()];
      const limiteParalelo = Math.min(concorrencia, grupos.length);
      if (limiteParalelo <= 1) {
        for (const [tenantId, eventosTenant] of grupos) {
          await processarGrupoTenant(tenantId, eventosTenant);
        }
      } else {
        let idx = 0;
        const trabalhadores = Array.from({ length: limiteParalelo }, async () => {
          while (idx < grupos.length) {
            const atual = grupos[idx++]!;
            await processarGrupoTenant(atual[0], atual[1]);
          }
        });
        await Promise.all(trabalhadores);
      }

      await marcarPublicadosEmLote(c, publicadosIds);
      resumo.publicados = publicadosIds.length;

      for (const { linha: l, falhas } of falhasDoLote) {
        const t = await marcarFalha(c, l.id, falhas);
        resumo.comFalha += 1;
        const campos = { tenant_id: l.tenant_id, evento: l.nome, evento_id: l.id, request_id: l.request_id, tentativas: t };
        if (t >= maxTentativas) {
          log.error(campos, 'evento parado: tentativas esgotadas');
        } else {
          emEspera.set(l.id, agoraMs + espera(t));
          log.warn({ ...campos, espera_ms: espera(t) }, 'evento volta depois da espera');
        }
      }
      await c.query('commit');
      return resumo;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /**
   * Reprocesso único dos parados de um tenant (desenho, §7). A lista sai sem payload e sem gravar nada; com `confirmar`,
   * cada evento roda na própria transação do `macuxi_worker` (trava `skip locked` só se ainda estiver parado, entrega e
   * marca), e o que já foi confirmado não volta a ser tentado mesmo se a rodada cair no meio.
   */
  async function reprocessarParados(o: { tenantId: string; confirmar: boolean; teto?: number }): Promise<ResultadoReprocesso> {
    const teto = o.teto ?? TETO_REPROCESSO;
    const c0 = await op.worker.connect();
    let lista: { id: string; nome: string; tentativas: number }[];
    try {
      lista = (
        await c0.query<{ id: string; nome: string; tentativas: number }>(
          `select id, nome, tentativas from plataforma.evento
            where ${FILTRO_OUTBOX_ABERTA} and tenant_id = $1 and nome = any($2::text[]) and tentativas >= $3
            order by ocorrido_em, id`,
          [o.tenantId, nomes, maxTentativas],
        )
      ).rows;
    } finally {
      c0.release();
    }
    const { reprocessar, jaTentados } = selecionarParados(lista, maxTentativas);
    if (reprocessar.length > teto) throw new ErroTetoReprocesso(reprocessar.length, teto);
    const erros = new Map<string, string | null>();
    if (reprocessar.length > 0) {
      const r = await op.app.comTenant(o.tenantId, (db) =>
        db.query<{ id: string; ultimo_erro: string | null }>('select id, ultimo_erro from plataforma.evento where id = any($1::uuid[])', [reprocessar.map((e) => e.id)]),
      );
      for (const l of r.rows) erros.set(l.id, l.ultimo_erro);
    }
    const resultado: ResultadoReprocesso = {
      modo: o.confirmar ? 'reprocessado' : 'leitura',
      maxTentativas,
      selecionados: reprocessar.map((e) => ({ evento_id: e.id, nome: e.nome, classe: classeDoErro(erros.get(e.id) ?? null) })),
      ja_tentados: jaTentados.length,
      itens: [],
    };
    if (!o.confirmar || reprocessar.length === 0) return resultado;

    const t = await tenantDoCiclo(o.tenantId);
    for (const s of reprocessar) {
      const c = await op.worker.connect();
      try {
        await c.query('begin');
        const l = (
          await c.query<LinhaEvento>(
            `select ${COLUNAS_EVENTO} from plataforma.evento
              where id = $1 and tenant_id = $2 and ${FILTRO_OUTBOX_ABERTA} and tentativas = $3
              for no key update skip locked`,
            [s.id, o.tenantId, maxTentativas],
          )
        ).rows[0];
        // outra rodada pegou ou já resolveu este evento: não tenta de novo
        if (!l) {
          await c.query('rollback');
          continue;
        }
        const { falhas } = await entregar(envelopeDe(l), t);
        const campos = { tenant_id: l.tenant_id, evento: l.nome, evento_id: l.id, request_id: l.request_id };
        if (falhas.length === 0) {
          await marcarPublicado(c, l.id);
          await c.query('commit');
          log.info({ ...campos, reprocesso: 'publicado' }, 'evento parado reprocessado e publicado');
          resultado.itens.push({ evento_id: l.id, nome: l.nome, resultado: 'publicado', classe_depois: null });
          continue;
        }
        await marcarFalha(c, l.id, falhas);
        await c.query('commit');
        log.error({ ...campos, reprocesso: 'parado_de_novo' }, 'evento reprocessado parou de novo (não é tentado outra vez)');
        resultado.itens.push({ evento_id: l.id, nome: l.nome, resultado: 'parado_de_novo', classe_depois: classeDoErro(falhas.join(' | ')) });
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    }
    return resultado;
  }

  return {
    /** Eventos que têm consumidor instalado (os outros ficam na outbox). */
    eventos: (): readonly string[] => nomes,
    ciclo,
    reprocessarParados,
    /** Ids em espera (testes e diagnóstico). */
    emEspera: (): ReadonlyMap<string, number> => emEspera,
    /**
     * Laço do processo: ciclo; lote cheio → próximo ciclo imediatamente (`setImmediate`); senão espera `intervaloMs` (padrão 1 s).
     * Erro do ciclo (banco fora) é logado e o laço continua.
     */
    iniciar(o: { intervaloMs?: number } = {}): { parar(): Promise<void> } {
      const intervalo = o.intervaloMs ?? 1_000;
      let ativo = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let imediato: ReturnType<typeof setImmediate> | undefined;
      let atual: Promise<void> = Promise.resolve();
      const passo = async (): Promise<void> => {
        let cheio = false;
        try {
          cheio = (await ciclo()).lidos >= lote;
        } catch (e) {
          log.error({ erro: mensagemDe(e) }, 'ciclo do despachante falhou');
        }
        if (!ativo) return;
        if (cheio) {
          imediato = setImmediate(() => {
            imediato = undefined;
            atual = passo();
          });
        } else {
          timer = setTimeout(() => {
            timer = undefined;
            atual = passo();
          }, intervalo);
        }
      };
      atual = passo();
      return {
        async parar() {
          ativo = false;
          if (imediato) clearImmediate(imediato);
          if (timer) clearTimeout(timer);
          await atual;
        },
      };
    },
  };
}

export type Despachante = ReturnType<typeof criarDespachante>;
