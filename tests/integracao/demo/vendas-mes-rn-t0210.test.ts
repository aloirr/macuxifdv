/**
 * T-0210 (decisão "1 A") — "Vendas do mês" pelas RN-CORE-20/21 na base demo × `createApp` real × despachante real × Postgres,
 * contra um ORÁCULO escrito aqui a partir do texto da RN. Cenários, regras e números: docs/testes/T-0210.md.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { localDate } from '@macuxi/comum';
import { InstanteUtc, IsoDate, IndicadorRanking, PerfilContrato, PeriodoRanking, RankingEquipe, Uuid } from '@macuxi/gestor/contracts';
import pg from 'pg';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarDespachante } from '../../../apps/api/src/despachante';
import { A } from '../apoio/api';
import { blindarPool, DEMO, encerrarPool, subirApiDemo, TENANT_DEMO, type ApiDemo } from '../apoio/demo';

const FUSO = 'America/Manaus';
/**
 * Relógio do teste (só `Date`, andando): dia 20 do mês seguinte ao relógio real, 11h em Manaus. A base demo põe os pedidos,
 * as notas e a devolução do p02 em dias úteis antes de "hoje"; no dia 1º (liberar da v1.0.46, 01/12/2026) tudo caía no mês
 * anterior e o mês corrente ficava vazio. No dia 20, os 12 dias úteis do p01 e a devolução do p02 ficam no mesmo mês.
 * À frente do relógio real porque o `now()` do Postgres não é simulado: um instante no passado ficaria atrás dos carimbos
 * do banco; as notas e devoluções "de hoje" (V9, V14) levam o instante do relógio do teste, não o `now()`. O relógio anda (`shouldAdvanceTime`) para dois eventos seguidos (troca do tipo da meta) não empatarem na versão.
 */
const real = new Date();
const RELOGIO = new Date(Date.UTC(real.getUTCFullYear(), real.getUTCMonth() + 1, 20, 15));
const APROVADOS = ['approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced']; // RN-CORE-21: aprovado, integrado, faturado
type Cenario = 'S0' | 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6';
type TipoMeta = 'pedido' | 'faturamento';
type Vend = 'vendedor' | 'vendedor2';

interface Numeros { vendas_cents: number; pedidos: number | null; positivados: number | null; atingimento_pct: number | null }
interface Linha { cenario: Cenario; tela: string; quem: string; tipo: TipoMeta; base_param: string; hoje: Numeros; rn: Numeros }
interface Rotulos { core: unknown; vendas: unknown; ticket: unknown; positivados: unknown; pedidos: unknown }
type Indicador = 'vendas' | 'positivados' | 'ticket' | 'pedidos';

/** `RankingEquipe` do main 40f57523e (app Gestão instalado): `.strict()` e `base_apuracao` só `aprovado|faturado`. Cópia literal para o V15. */
const RankingEquipeAntigo = z
  .object({
    indicador: IndicadorRanking,
    periodo: PeriodoRanking,
    inicio: IsoDate,
    fim: IsoDate,
    sentido: z.enum(['maior', 'menor']),
    linhas: z.array(z.object({ posicao: z.number().int().positive().nullable(), usuario_id: Uuid, nome: z.string().min(1).max(200), perfil: PerfilContrato, valor: z.number().nullable(), vendas_cents: z.number().int().nonnegative(), pedidos: z.number().int().nonnegative() }).strict()),
    base_apuracao: z.enum(['aprovado', 'faturado']).optional(),
    calculado_em: InstanteUtc,
  })
  .strict();

describe.skipIf(semBanco())('T-0210 — Vendas do mês pelas RN-CORE-20/21 (base demo)', () => {
  let api: ApiDemo;
  let worker: pg.Pool;
  const token: Record<'supervisor' | 'gerente' | 'promotor' | Vend, string> = { supervisor: '', gerente: '', promotor: '', vendedor: '', vendedor2: '' };
  const uid: Record<Vend | 'promotor', string> = { vendedor: '', vendedor2: '', promotor: '' };
  const NOME = { vendedor: 'Lucas', vendedor2: 'Camila' } as const;
  const tabela: Linha[] = [];
  const rotulos = {} as Record<Cenario, Rotulos>;
  /** Ranking por cenário: `antigo` = sem `base_vendas=1` (app instalado); `novo` = com `base_vendas=1`. */
  const respostasRk = {} as Record<Cenario, Record<'antigo' | 'novo', Record<Indicador, Record<string, unknown>>>>;
  const rotulosAntigos = {} as Record<Cenario, Record<Indicador, unknown>>;
  /** E1: Pedidos (ficha e Ranking), Vendas do dia (ficha) e Ticket médio (ficha e Ranking), tela × oráculo. */
  const numerosV14: Array<Record<string, unknown>> = [];
  const diasV13: Array<Record<string, unknown>> = [];
  const e1: Array<{ cenario: Cenario; quem: string; tipo: TipoMeta; tela: Record<string, number | null>; rn: Record<string, number | null> }> = [];
  let periodo = '';

  const sql = async <T extends Record<string, unknown>>(q: string, p: unknown[] = []) => (await api.admin.query<T>(q, p)).rows;
  const diaDe = (iso: string) => localDate(new Date(iso), FUSO);
  const noMes = (iso: string) => diaDe(iso).slice(0, 7) === periodo && diaDe(iso) <= api.hoje;
  const despachar = async () => {
    const d = criarDespachante({ worker, app: criarBancoApp(api.pool), modulos: api.modulos });
    for (let i = 0; i < 40; i += 1) if ((await d.ciclo()).lidos === 0) return;
    throw new Error('a outbox não esvaziou em 40 ciclos');
  };

  /** Notas (valor da nota; parcial = só a nota) e devoluções do vendedor, lidas do banco. */
  async function notasEDevolucoes(vendedorId: string) {
    const fat = await sql<{ pedido_id: string; faturado_em: string; valor: number; cancelado: boolean }>(
      `select f.pedido_id, to_char(f.faturado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as faturado_em,
              coalesce(f.nota_total_cents, (select coalesce(sum((i->>'total_cents')::bigint), 0) from jsonb_array_elements(f.itens) i))::float8 as valor,
              (p.status = 'cancelled') as cancelado
         from vendedor.pedido_faturamento f join vendedor.pedido p on p.tenant_id = f.tenant_id and p.id = f.pedido_id
        where f.tenant_id = $1 and f.deleted_at is null and p.vendedor_id = $2`,
      [TENANT_DEMO, vendedorId],
    );
    const dev = await sql<{ pedido_id: string; emitida_em: string; total_cents: number }>(
      `select n.pedido_id, to_char(n.emitida_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as emitida_em, n.total_cents::float8 as total_cents
         from vendedor.pedido_devolucao n join vendedor.pedido p on p.tenant_id = n.tenant_id and p.id = n.pedido_id
        where n.tenant_id = $1 and n.deleted_at is null and p.status <> 'cancelled' and p.vendedor_id = $2`,
      [TENANT_DEMO, vendedorId],
    );
    const faturado = fat.filter((f) => !f.cancelado && noMes(f.faturado_em)).reduce((s, f) => s + Number(f.valor), 0);
    const devolvido = dev.filter((d) => noMes(d.emitida_em)).reduce((s, d) => s + Number(d.total_cents), 0);
    const faturadoHoje = fat.filter((f) => !f.cancelado && diaDe(f.faturado_em) === api.hoje).reduce((s, f) => s + Number(f.valor), 0);
    const notas = fat.filter((f) => !f.cancelado && noMes(f.faturado_em) && Number(f.valor) > 0).length;
    return { faturado, devolvido, faturadoHoje, notas };
  }

  /** Oráculo pelo texto da RN (fatos lidos do banco, sem passar pelo domínio de nenhum módulo). */
  async function oraculo(vendedorId: string, tipo: TipoMeta, meta: number | null): Promise<Numeros> {
    return (await oraculoCompleto(vendedorId, tipo, meta)).mes;
  }
  /**
   * Decisão E1 do gerente (T-0210, sobre RN-CORE-20/21): "Pedidos" e "Vendas do dia" contam SEMPRE pedidos aprovados (na emissão);
   * Vendas do mês, atingimento e Ticket médio seguem a base da meta; na meta de faturamento, Ticket = faturado líquido ÷ nº de notas.
   */
  async function oraculoCompleto(vendedorId: string, tipo: TipoMeta, meta: number | null): Promise<{ mes: Numeros; ticket: number | null; dia: { vendas_cents: number; pedidos: number } }> {
    const ped = await sql<{ cliente_id: string; status: string; total_cents: number; emitido_em: string }>(
      `select cliente_id, status, total_cents::float8 as total_cents,
              to_char(coalesce(criado_no_aparelho_em, created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as emitido_em
         from vendedor.pedido where tenant_id = $1 and deleted_at is null and tipo = 'pedido' and vendedor_id = $2`,
      [TENANT_DEMO, vendedorId],
    );
    const aprovados = ped.filter((p) => APROVADOS.includes(p.status) && noMes(p.emitido_em));
    // RN-CORE-20: positivado sempre por pedido aprovado emitido no período
    const positivados = new Set(aprovados.map((p) => p.cliente_id)).size;
    const pedidos = aprovados.length; // E1: sempre pedidos aprovados
    const doDia = ped.filter((p) => APROVADOS.includes(p.status) && diaDe(p.emitido_em) === api.hoje);
    const dia = { vendas_cents: doDia.reduce((s, p) => s + Number(p.total_cents), 0), pedidos: doDia.length };
    let vendas = aprovados.reduce((s, p) => s + Number(p.total_cents), 0);
    let divisor = pedidos;
    if (tipo === 'faturamento') {
      // RN-CORE-21 faturamento: Σ valor das notas (parcial = só a nota), na data do faturamento, − cancelado − devolvido; corte em 0 só no total
      const { faturado, devolvido, notas } = await notasEDevolucoes(vendedorId);
      vendas = Math.max(0, faturado - devolvido);
      divisor = notas;
    }
    const ticket = divisor > 0 ? Math.round(vendas / divisor) : null;
    return { mes: { vendas_cents: vendas, pedidos, positivados, atingimento_pct: meta ? Math.round((vendas / meta) * 10_000) / 100 : null }, ticket, dia };
  }

  async function metaDe(vendedorId: string): Promise<{ valor: number; tipo: TipoMeta }> {
    const r = await sql<{ valor: number; tipo: TipoMeta }>("select valor::float8 as valor, tipo from core.meta where tenant_id = $1 and usuario_id = $2 and periodo = $3 and indicador = 'venda_cents' and deleted_at is null", [TENANT_DEMO, vendedorId, periodo]);
    return { valor: Number(r[0]!.valor), tipo: r[0]!.tipo };
  }
  async function baseParam(): Promise<string> {
    const r = await sql<{ modulo: string; valor: string }>(
      "select modulo, valor #>> '{}' as valor from plataforma.parametro where tenant_id = $1 and ((modulo = 'core' and chave = 'metas.base_apuracao') or (modulo = 'gestor' and chave = 'base_apuracao')) and deleted_at is null order by modulo",
      [TENANT_DEMO],
    );
    return r.map((x) => `${x.modulo}:${x.valor}`).join(',') || '(ausente)';
  }
  /** Troca o tipo da meta de venda pela API do Core (gerente, `meta.editar`) e entrega o `core.meta.definida@1` ao Gestor. */
  async function tipoPelaApi(k: Vend, tipo: TipoMeta) {
    const atual = await metaDe(uid[k]);
    if (atual.tipo === tipo) return;
    const r = await api.chamar(token.gerente, { method: 'PUT', url: `/v1/core/metas/${uid[k]}/${periodo}`, payload: { indicador: 'venda_cents', valor: atual.valor, tipo } });
    expect(r.statusCode, r.body).toBe(200);
    await despachar();
  }

  const CENARIOS: Record<Cenario, { core: 'aprovado' | 'faturado'; gestor: 'faturado' | null; tipo: Record<Vend, TipoMeta> }> = {
    S0: { core: 'aprovado', gestor: null, tipo: { vendedor: 'pedido', vendedor2: 'pedido' } },
    S1: { core: 'faturado', gestor: null, tipo: { vendedor: 'pedido', vendedor2: 'pedido' } },
    S2: { core: 'aprovado', gestor: null, tipo: { vendedor: 'faturamento', vendedor2: 'faturamento' } },
    S3: { core: 'faturado', gestor: null, tipo: { vendedor: 'faturamento', vendedor2: 'faturamento' } },
    S4: { core: 'aprovado', gestor: 'faturado', tipo: { vendedor: 'pedido', vendedor2: 'pedido' } },
    S5: { core: 'aprovado', gestor: 'faturado', tipo: { vendedor: 'faturamento', vendedor2: 'faturamento' } },
    S6: { core: 'aprovado', gestor: null, tipo: { vendedor: 'faturamento', vendedor2: 'pedido' } },
  };
  async function aplicar(c: Cenario) {
    const { core, gestor, tipo } = CENARIOS[c];
    await api.admin.query("update plataforma.parametro set valor = to_jsonb($2::text) where tenant_id = $1 and modulo = 'core' and chave = 'metas.base_apuracao'", [TENANT_DEMO, core]);
    await api.admin.query("update plataforma.parametro set deleted_at = now() where tenant_id = $1 and modulo = 'gestor' and chave = 'base_apuracao' and deleted_at is null", [TENANT_DEMO]);
    if (gestor) await api.admin.query("insert into plataforma.parametro (tenant_id, modulo, chave, valor) values ($1, 'gestor', 'base_apuracao', to_jsonb($2::text))", [TENANT_DEMO, gestor]);
    for (const k of ['vendedor', 'vendedor2'] as const) await tipoPelaApi(k, tipo[k]);
  }

  async function telas(c: Cenario) {
    const base_param = await baseParam();
    const core = await api.get(token.supervisor, `/v1/core/indicadores?periodo=${periodo}`);
    expect(core.status).toBe(200);
    const equipe = await api.get(token.supervisor, `/v1/gestor/equipe?data=${api.hoje}`);
    expect(equipe.status).toBe(200);
    const rk = async (indicador: string, novo = false) => {
      const r = await api.get(token.supervisor, `/v1/gestor/ranking?indicador=${indicador}&periodo=mensal&data=${api.hoje}${novo ? '&base_vendas=1' : ''}`);
      expect(r.status, indicador).toBe(200);
      return r.corpo as Record<string, unknown>;
    };
    const [rkV, rkP, rkT, rkPed] = [await rk('vendas_cents'), await rk('positivados'), await rk('ticket_medio_cents'), await rk('pedidos')];
    const [nV, nP, nT, nPed] = [await rk('vendas_cents', true), await rk('positivados', true), await rk('ticket_medio_cents', true), await rk('pedidos', true)];
    respostasRk[c] = { antigo: { vendas: rkV, positivados: rkP, ticket: rkT, pedidos: rkPed }, novo: { vendas: nV, positivados: nP, ticket: nT, pedidos: nPed } };
    rotulos[c] = { core: core.corpo.base_apuracao, vendas: nV.base_vendas, ticket: nT.base_vendas, positivados: nP.base_vendas, pedidos: nPed.base_vendas };
    rotulosAntigos[c] = { vendas: rkV.base_apuracao, ticket: rkT.base_apuracao, positivados: rkP.base_apuracao, pedidos: rkPed.base_apuracao };
    const somaRn: Numeros = { vendas_cents: 0, pedidos: 0, positivados: 0, atingimento_pct: null };
    let metaEquipe = 0;
    for (const k of ['vendedor', 'vendedor2'] as const) {
      const meta = await metaDe(uid[k]);
      expect(meta.tipo, `${c} ${k}: tipo da meta no banco`).toBe(CENARIOS[c].tipo[k]);
      const oc = await oraculoCompleto(uid[k], meta.tipo, meta.valor);
      const rn = oc.mes;
      somaRn.vendas_cents += rn.vendas_cents;
      metaEquipe += meta.valor;
      const ficha = await api.get(token.supervisor, `/v1/gestor/equipe/${uid[k]}?data=${api.hoje}`);
      expect(ficha.status).toBe(200);
      const painel = ficha.corpo.painel as { vendas: { vendas_cents: number; pedidos: number }; mes: { vendas_cents: number; pedidos: number; clientes_positivados: number; atingimento_pct: number | null; ticket_medio_cents: number | null } };
      const mes = painel.mes;
      const doRk = (corpo: Record<string, unknown>) => (corpo.linhas as Array<{ usuario_id: string; valor: number | null }>).find((l) => l.usuario_id === uid[k])?.valor ?? null;
      e1.push({
        cenario: c, quem: NOME[k], tipo: meta.tipo,
        tela: { 'ficha Pedidos do mês': mes.pedidos, 'ficha Ticket médio do mês': mes.ticket_medio_cents, 'ficha Vendas do dia (R$)': painel.vendas.vendas_cents, 'ficha Vendas do dia (pedidos)': painel.vendas.pedidos, 'Ranking Pedidos': doRk(rkPed), 'Ranking Ticket médio': doRk(rkT) },
        rn: { 'ficha Pedidos do mês': rn.pedidos, 'ficha Ticket médio do mês': oc.ticket, 'ficha Vendas do dia (R$)': oc.dia.vendas_cents, 'ficha Vendas do dia (pedidos)': oc.dia.pedidos, 'Ranking Pedidos': rn.pedidos, 'Ranking Ticket médio': oc.ticket },
      });
      tabela.push({ cenario: c, tela: 'Gestão/BKO ficha: Vendas do mês', quem: NOME[k], tipo: meta.tipo, base_param, hoje: { vendas_cents: mes.vendas_cents, pedidos: mes.pedidos, positivados: mes.clientes_positivados, atingimento_pct: mes.atingimento_pct }, rn });
      const linhaV = (rkV.linhas as Array<{ usuario_id: string; valor: number | null }>).find((l) => l.usuario_id === uid[k]);
      const linhaP = (rkP.linhas as Array<{ usuario_id: string; valor: number | null }>).find((l) => l.usuario_id === uid[k]);
      tabela.push({ cenario: c, tela: 'Gestão/BKO Ranking mensal', quem: NOME[k], tipo: meta.tipo, base_param, hoje: { vendas_cents: Number(linhaV?.valor ?? 0), pedidos: null, positivados: Number(linhaP?.valor ?? 0), atingimento_pct: null }, rn: { ...rn, pedidos: null, atingimento_pct: null } });
      const item = (core.corpo.itens as Array<{ usuario_id: string; indicadores: { realizado_cents: number | null; positivados: number | null } }>).find((i) => i.usuario_id === uid[k]);
      tabela.push({ cenario: c, tela: `BKO Indicadores (${String(core.corpo.base_apuracao)})`, quem: NOME[k], tipo: meta.tipo, base_param, hoje: { vendas_cents: Number(item?.indicadores.realizado_cents ?? -1), pedidos: null, positivados: item?.indicadores.positivados ?? null, atingimento_pct: null }, rn: { ...rn, pedidos: null, atingimento_pct: null } });
    }
    const resumo = equipe.corpo.resumo as { atingimento_pct: number | null };
    somaRn.atingimento_pct = Math.round((somaRn.vendas_cents / metaEquipe) * 10_000) / 100;
    // vendas e pedidos do resumo são do DIA (RN-GES-06): do resumo só o atingimento do mês entra na comparação
    const so = { vendas_cents: 0, pedidos: null, positivados: null };
    tabela.push({ cenario: c, tela: 'Gestão/BKO Equipe (resumo, atingimento do mês)', quem: 'Equipe Renata', tipo: CENARIOS[c].tipo.vendedor, base_param, hoje: { ...so, atingimento_pct: resumo.atingimento_pct }, rn: { ...so, atingimento_pct: somaRn.atingimento_pct } });
  }

  const linhasDe = (c: Cenario, tela: RegExp, quem?: string) => tabela.filter((l) => l.cenario === c && tela.test(l.tela) && (!quem || l.quem === quem));
  const iguais = (l: Linha) => {
    expect.soft(l.hoje.vendas_cents, `${l.cenario} ${l.tela} ${l.quem}: vendas`).toBe(l.rn.vendas_cents);
    if (l.rn.atingimento_pct !== null && l.hoje.atingimento_pct !== null) expect.soft(l.hoje.atingimento_pct, `${l.cenario} ${l.tela} ${l.quem}: atingimento`).toBeCloseTo(l.rn.atingimento_pct, 1);
    if (l.rn.positivados !== null) expect.soft(l.hoje.positivados, `${l.cenario} ${l.tela} ${l.quem}: positivados`).toBe(l.rn.positivados);
    if (l.rn.pedidos !== null && l.hoje.pedidos !== null) expect.soft(l.hoje.pedidos, `${l.cenario} ${l.tela} ${l.quem}: pedidos`).toBe(l.rn.pedidos);
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true, advanceTimeDelta: 1 });
    vi.setSystemTime(RELOGIO);
    api = await subirApiDemo({ comDoisTenants: true });
    if (!api.banco.urlWorker) throw new Error('banco de teste sem urlWorker (MACUXI_PG_WORKER_SENHA): o tipo da meta chega ao Gestor pelo despachante');
    worker = blindarPool(new pg.Pool({ connectionString: api.banco.urlWorker, max: 2 }));
    periodo = api.hoje.slice(0, 7);
    for (const k of ['supervisor', 'gerente', 'promotor', 'vendedor', 'vendedor2'] as const) {
      const s = await api.sessao(DEMO[k]);
      token[k] = s.access_token;
      if (k === 'vendedor' || k === 'vendedor2' || k === 'promotor') uid[k] = s.usuario.id;
    }
    await despachar(); // eventos da carga fora do caminho
    for (const c of Object.keys(CENARIOS) as Cenario[]) {
      await aplicar(c);
      await telas(c);
    }
    await aplicar('S0');
    const fmt = (n: Numeros) => `R$ ${(n.vendas_cents / 100).toFixed(2)} | ped ${n.pedidos ?? '-'} | pos ${n.positivados ?? '-'} | at ${n.atingimento_pct ?? '-'}`;
    console.log(`[T-0210] hoje=${api.hoje}\n` + tabela.map((l) => `${l.cenario} | base=${l.base_param} tipo=${l.tipo} | ${l.tela} | ${l.quem} || TELA ${fmt(l.hoje)} || RN ${fmt(l.rn)}`).join('\n') + `\n[T-0210] rótulos ${JSON.stringify(rotulos)}\n[T-0210] rótulos sem base_vendas=1 ${JSON.stringify(rotulosAntigos)}\n[T-0210] E1 ${JSON.stringify(e1)}`);
  }, 300_000);
  afterAll(async () => {
    await encerrarPool(worker);
    await api?.fechar();
    vi.useRealTimers();
  });

  it('V0. S0 (base demo: parâmetro do core "aprovado", metas de pedido): gestor e core mostram o número da RN-CORE-20/21', () => {
    for (const l of linhasDe('S0', /./)) iguais(l);
  });

  it('V1. S1: parâmetro do CORE em "faturado" com meta de pedido: gestor e core apuram por pedido aprovado', () => {
    for (const l of linhasDe('S1', /./)) iguais(l);
  });

  it('V1r. RN-CORE-21 rótulo × valor: com meta de pedido, o BKO Indicadores diz "pedidos aprovados" mesmo com o parâmetro do core em "faturado"', () => {
    expect(rotulos.S1.core).toBe('aprovado');
    expect(linhasDe('S1', /BKO Indicadores/)[0]!.tela).toContain('(aprovado)');
  });

  it('V2. RN-CORE-21 (ponto 1): meta de FATURAMENTO: o gestor (ficha, ranking, atingimento da equipe) apura pelo valor faturado na data do faturamento', () => {
    for (const l of [...linhasDe('S2', /Gestão/), ...linhasDe('S3', /Gestão/)]) iguais(l);
  });

  it('V4. RN-CORE-21 (ponto 1) e RN-CORE-20 (ponto 3): parâmetro do GESTOR "faturado" com meta de PEDIDO: o gestor apura por pedido aprovado na emissão e positiva por aprovado', () => {
    for (const l of linhasDe('S4', /Gestão/)) iguais(l);
  });

  it('V5. RN-CORE-21 (ponto 2) e RN-CORE-20 (ponto 3): parâmetro do gestor "faturado" com meta de faturamento: parcial soma só o faturado e positivados por aprovado', () => {
    for (const l of linhasDe('S5', /Gestão/)) iguais(l);
  });

  it('V6. Core (BKO Indicadores e Metas) segue a RN-CORE-20/21 pelo tipo da meta com meta de pedido (S0, S1, S4, Camila no S6)', () => {
    for (const l of tabela.filter((x) => /BKO Indicadores/.test(x.tela) && x.tipo === 'pedido')) iguais(l);
  });

  it('V7. RN-CORE-21 "líquido de devoluções": com meta de faturamento, Core e Gestor descontam a devolução do Lucas; com meta de pedido a devolução não entra', async () => {
    const { faturado, devolvido } = await notasEDevolucoes(uid.vendedor);
    expect(devolvido, 'a demo tem devolução do Lucas no mês (p02)').toBeGreaterThan(0);
    for (const c of ['S2', 'S3', 'S5', 'S6'] as const) {
      for (const l of linhasDe(c, /Gestão\/BKO (ficha|Ranking)|BKO Indicadores/, 'Lucas')) {
        expect.soft(l.hoje.vendas_cents, `${c} ${l.tela}: faturado − devolvido`).toBe(faturado - devolvido);
        iguais(l);
      }
    }
    // meta de pedido: Σ dos aprovados na emissão, sem descontar a nota de devolução
    for (const c of ['S0', 'S1', 'S4'] as const) for (const l of linhasDe(c, /Gestão\/BKO (ficha|Ranking)|BKO Indicadores/, 'Lucas')) iguais(l);
  });

  it('V8. RN-CORE-21 (ponto 2): faturado parcial soma só a nota emitida (Camila, pedido faturado em parte)', async () => {
    const parcial = await sql<{ total: number; nota: number }>(
      `select p.total_cents::float8 as total,
              (select coalesce(sum(coalesce(f.nota_total_cents, (select coalesce(sum((i->>'total_cents')::bigint), 0) from jsonb_array_elements(f.itens) i))), 0)
                 from vendedor.pedido_faturamento f where f.tenant_id = p.tenant_id and f.pedido_id = p.id and f.deleted_at is null)::float8 as nota
         from vendedor.pedido p where p.tenant_id = $1 and p.vendedor_id = $2 and p.status = 'invoiced_partial' and p.deleted_at is null`,
      [TENANT_DEMO, uid.vendedor2],
    );
    expect(parcial.length, 'a demo tem pedido faturado em parte da Camila').toBeGreaterThan(0);
    for (const p of parcial) expect(p.nota, 'a nota do parcial é menor que o pedido').toBeLessThan(p.total);
    const { faturado, devolvido } = await notasEDevolucoes(uid.vendedor2);
    for (const c of ['S2', 'S3', 'S5'] as const) {
      for (const l of linhasDe(c, /Gestão\/BKO (ficha|Ranking)|BKO Indicadores/, 'Camila')) {
        expect.soft(l.hoje.vendas_cents, `${c} ${l.tela}: só o faturado`).toBe(faturado - devolvido);
        iguais(l);
      }
    }
  });

  it('V9. RN-CORE-21/26: Início do Campo com meta de faturamento responde 200 e realizado do mês ≥ 0 quando a devolução de hoje passa das vendas de hoje', async () => {
    await tipoPelaApi('vendedor', 'faturamento');
    const pedido = (await sql<{ id: string }>("select id from vendedor.pedido where tenant_id = $1 and vendedor_id = $2 and status = 'invoiced' and deleted_at is null order by id limit 1", [TENANT_DEMO, uid.vendedor]))[0]!.id;
    const inserido: string[] = [];
    let devolvidoHoje = 0;
    try {
      const { faturado, devolvido, faturadoHoje } = await notasEDevolucoes(uid.vendedor);
      const antes = faturado - devolvido;
      const passaDoDia = faturadoHoje + 10_000; // devolução de hoje acima das notas de hoje
      expect(antes, 'o mês do Lucas comporta a devolução do caso 1').toBeGreaterThan(passaDoDia);
      // 1) devolução hoje menor que o mês (o mês continua positivo; hoje fica abaixo de 0 se o Core não limitar)
      // 2) devolução hoje maior que o mês inteiro (o mês vai a 0, nunca negativo)
      for (const [n, valor] of [[1, passaDoDia], [2, antes + 50_000]] as const) {
        const r = await sql<{ id: string }>("insert into vendedor.pedido_devolucao (tenant_id, pedido_id, nota_numero, emitida_em, total_cents, external_id) values ($1, $2, $3, $5, $4, $3) returning id", [TENANT_DEMO, pedido, `T0210-V9-${n}`, valor, new Date().toISOString()]);
        inserido.push(r[0]!.id);
        devolvidoHoje += valor;
        const esperado = Math.max(0, antes - devolvidoHoje);
        const ini = await api.get(token.vendedor, '/v1/core/inicio');
        expect(ini.status, `caso ${n}: ${JSON.stringify(ini.corpo).slice(0, 300)}`).toBe(200);
        const eu = (ini.corpo.usuarios as Array<{ usuario_id: string; venda_cents: { ate_ontem: number; hoje: number } | null }>).find((u) => u.usuario_id === uid.vendedor)!;
        expect(eu.venda_cents!.ate_ontem + eu.venda_cents!.hoje, `caso ${n}: realizado do mês pela RN`).toBe(esperado);
        const venda = (ini.corpo.metas_do_dia as Array<{ indicador: string; realizado_ate_ontem: number; realizado_hoje: number }>).find((m) => m.indicador === 'venda_cents');
        if (venda) expect(venda.realizado_ate_ontem + venda.realizado_hoje, `caso ${n}: cartão do mês`).toBe(esperado);
      }
    } finally {
      if (inserido.length) await api.admin.query('delete from vendedor.pedido_devolucao where id = any($1::uuid[])', [inserido]);
      await tipoPelaApi('vendedor', 'pedido');
    }
  });

  it('V10. RN-CORE-20/21 rótulo × valor (base_vendas=1): Ranking Positivados e Pedidos sem rótulo de base; Vendas e Ticket com a base do tipo da meta; "misto" quando a lista mistura tipos', () => {
    for (const c of Object.keys(CENARIOS) as Cenario[]) {
      expect.soft(rotulos[c].positivados, `${c} Ranking Positivados`).toBeUndefined();
      expect.soft(rotulos[c].pedidos, `${c} Ranking Pedidos`).toBeUndefined();
      const t = CENARIOS[c].tipo;
      const esperado = t.vendedor !== t.vendedor2 ? 'misto' : t.vendedor === 'faturamento' ? 'faturado' : 'aprovado';
      expect.soft(rotulos[c].vendas, `${c} Ranking Vendas`).toBe(esperado);
      expect.soft(rotulos[c].ticket, `${c} Ranking Ticket médio`).toBe(esperado);
    }
  });

  it('V10b. RN-CORE-21 rótulo × valor no BKO Indicadores: com as metas de venda dos 2 vendedores de faturamento, o rótulo diz "notas faturadas" (pessoa sem meta de venda não vira "misto")', () => {
    for (const c of ['S2', 'S3', 'S5'] as const) expect.soft(rotulos[c].core, `${c} BKO Indicadores`).toBe('faturado');
    expect.soft(rotulos.S6.core, 'S6 BKO Indicadores').toBe('misto');
  });

  it('V13. Decisão E1 (RN-CORE-20/21 rótulo × valor): Pedidos e Vendas do dia contam pedidos aprovados em todo tipo de meta; Ticket médio = vendas do mês ÷ pedidos (meta de pedido) ou faturado líquido ÷ notas (meta de faturamento)', () => {
    expect(e1.length).toBe(Object.keys(CENARIOS).length * 2);
    for (const l of e1) for (const campo of Object.keys(l.rn)) expect.soft(l.tela[campo], `${l.cenario} ${l.quem} (${l.tipo}) ${campo}`).toBe(l.rn[campo]);
    // na meta de faturamento os pedidos do Lucas (aprovados) não são o nº de notas: prova que a conta não voltou para notas
    const s2 = e1.find((l) => l.cenario === 'S2' && l.quem === 'Lucas')!;
    expect(s2.tela['Ranking Pedidos'], 'S2 Lucas: Pedidos = aprovados (5), não notas').toBe(5);
  });

  it('V13b. Decisão E1: com meta de faturamento, a ficha "Vendas do dia" de cada dia do mês com pedido aprovado ou nota conta os pedidos aprovados emitidos no dia (não as notas do dia)', async () => {
    await tipoPelaApi('vendedor', 'faturamento');
    try {
      const ped = await sql<{ status: string; total_cents: number; emitido_em: string }>(
        `select status, total_cents::float8 as total_cents, to_char(coalesce(criado_no_aparelho_em, created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as emitido_em
           from vendedor.pedido where tenant_id = $1 and deleted_at is null and tipo = 'pedido' and vendedor_id = $2`,
        [TENANT_DEMO, uid.vendedor],
      );
      const fat = await sql<{ faturado_em: string }>(
        `select to_char(f.faturado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as faturado_em
           from vendedor.pedido_faturamento f join vendedor.pedido p on p.tenant_id = f.tenant_id and p.id = f.pedido_id
          where f.tenant_id = $1 and f.deleted_at is null and p.vendedor_id = $2`,
        [TENANT_DEMO, uid.vendedor],
      );
      const aprov = ped.filter((p) => APROVADOS.includes(p.status) && noMes(p.emitido_em));
      const diasNota = new Set(fat.filter((f) => noMes(f.faturado_em)).map((f) => diaDe(f.faturado_em)));
      const dias = [...new Set([...aprov.map((p) => diaDe(p.emitido_em)), ...diasNota])].sort();
      expect([...diasNota].some((d) => !aprov.some((p) => diaDe(p.emitido_em) === d)), 'há dia com nota e sem pedido aprovado (separa pedido de nota)').toBe(true);
      for (const d of dias) {
        const doDia = aprov.filter((p) => diaDe(p.emitido_em) === d);
        const rn = { vendas_cents: doDia.reduce((s0, p) => s0 + Number(p.total_cents), 0), pedidos: doDia.length };
        const ficha = await api.get(token.supervisor, `/v1/gestor/equipe/${uid.vendedor}?data=${d}`);
        expect(ficha.status, d).toBe(200);
        const v = (ficha.corpo.painel as { vendas: { vendas_cents: number; pedidos: number } }).vendas;
        diasV13.push({ dia: d, nota_no_dia: diasNota.has(d), tela: { vendas_cents: v.vendas_cents, pedidos: v.pedidos }, rn });
        expect.soft({ vendas_cents: v.vendas_cents, pedidos: v.pedidos }, `Lucas (faturamento) Vendas do dia ${d}`).toEqual(rn);
      }
    } finally {
      await tipoPelaApi('vendedor', 'pedido');
      console.log(`[T-0210] V13b ${JSON.stringify(diasV13)}`);
    }
  });

  it('V14. E2 (RN-CORE-21 "líquido de cancelamentos e devoluções", corte em 0 só no total): devolução maior que a nota e pedido faturado cancelado, junto com outras notas: Core, Gestor e Início dão o número da RN', async () => {
    await tipoPelaApi('vendedor', 'faturamento');
    const notas = await sql<{ pedido_id: string; valor: number }>(
      `select f.pedido_id, sum(coalesce(f.nota_total_cents, (select coalesce(sum((i->>'total_cents')::bigint), 0) from jsonb_array_elements(f.itens) i)))::float8 as valor
         from vendedor.pedido_faturamento f join vendedor.pedido p on p.tenant_id = f.tenant_id and p.id = f.pedido_id
        where f.tenant_id = $1 and f.deleted_at is null and p.vendedor_id = $2 and p.status <> 'cancelled'
          and (f.faturado_em at time zone $3)::date between date_trunc('month', $4::date) and $4::date
        group by f.pedido_id order by 2, f.pedido_id`,
      [TENANT_DEMO, uid.vendedor, FUSO, api.hoje],
    );
    expect(notas.length, 'o Lucas tem 2+ pedidos com nota no mês').toBeGreaterThanOrEqual(2);
    const [x, y] = [notas[0]!, notas[1]!];
    const inserido: string[] = [];
    // 3ª nota (R$ 800,00, hoje) num pedido aprovado do Lucas ainda sem nota, para o caso 2 ficar acima de 0
    const z = (await sql<{ id: string }>(
      `select p.id from vendedor.pedido p where p.tenant_id = $1 and p.vendedor_id = $2 and p.deleted_at is null and p.tipo = 'pedido' and p.status = 'approved'
          and not exists (select 1 from vendedor.pedido_faturamento f where f.tenant_id = p.tenant_id and f.pedido_id = p.id) order by p.id limit 1`,
      [TENANT_DEMO, uid.vendedor],
    ))[0];
    expect(z, 'o Lucas tem pedido aprovado sem nota').toBeDefined();
    const notaZ = (await sql<{ id: string }>("insert into vendedor.pedido_faturamento (id, tenant_id, pedido_id, evento_id, parcial, nota_total_cents, faturado_em) values (gen_random_uuid(), $1, $2, gen_random_uuid(), false, 80000, $3) returning id", [TENANT_DEMO, z!.id, new Date().toISOString()]))[0]!.id;
    let statusY = '';
    const medir = async (caso: string) => {
      const { faturado, devolvido, notas: n } = await notasEDevolucoes(uid.vendedor);
      const esperado = Math.max(0, faturado - devolvido);
      const ticket = n > 0 ? Math.round(esperado / n) : null;
      const core = await api.get(token.supervisor, `/v1/core/indicadores?periodo=${periodo}`);
      expect(core.status, caso).toBe(200);
      const item = (core.corpo.itens as Array<{ usuario_id: string; indicadores: { realizado_cents: number | null } }>).find((i) => i.usuario_id === uid.vendedor)!;
      const ficha = await api.get(token.supervisor, `/v1/gestor/equipe/${uid.vendedor}?data=${api.hoje}`);
      expect(ficha.status, caso).toBe(200);
      const mes = (ficha.corpo.painel as { mes: { vendas_cents: number; ticket_medio_cents: number | null } }).mes;
      const rk = await api.get(token.supervisor, `/v1/gestor/ranking?indicador=vendas_cents&periodo=mensal&data=${api.hoje}`);
      const linha = (rk.corpo.linhas as Array<{ usuario_id: string; valor: number | null }>).find((l) => l.usuario_id === uid.vendedor);
      const ini = await api.get(token.vendedor, '/v1/core/inicio');
      expect(ini.status, caso).toBe(200);
      const eu = (ini.corpo.usuarios as Array<{ usuario_id: string; venda_cents: { ate_ontem: number; hoje: number } | null }>).find((u) => u.usuario_id === uid.vendedor)!;
      numerosV14.push({ caso, esperado, ticket, core: item.indicadores.realizado_cents, ficha: mes.vendas_cents, ranking: linha?.valor ?? null, inicio: eu.venda_cents!.ate_ontem + eu.venda_cents!.hoje, ficha_ticket: mes.ticket_medio_cents });
      expect.soft(item.indicadores.realizado_cents, `${caso}: BKO Indicadores`).toBe(esperado);
      expect.soft(mes.vendas_cents, `${caso}: ficha Vendas do mês`).toBe(esperado);
      expect.soft(linha?.valor, `${caso}: Ranking Vendas`).toBe(esperado);
      expect.soft(eu.venda_cents!.ate_ontem + eu.venda_cents!.hoje, `${caso}: Início do Campo`).toBe(esperado);
      return esperado;
    };
    try {
      // caso 1: devolução hoje maior que a nota do pedido X (devolvido > valor dessa nota), com as outras notas do mês
      const dev = Number(x.valor) + 10_000;
      const r = await sql<{ id: string }>("insert into vendedor.pedido_devolucao (tenant_id, pedido_id, nota_numero, emitida_em, total_cents, external_id) values ($1, $2, 'T0210-V14', $4, $3, 'T0210-V14') returning id", [TENANT_DEMO, x.pedido_id, dev, new Date().toISOString()]);
      inserido.push(r[0]!.id);
      const total1 = await medir('caso 1 (devolução > nota)');
      const porNota = 80_000 + notas.reduce((s0, n) => s0 + Math.max(0, Number(n.valor) - (n.pedido_id === x.pedido_id ? dev : 0)), 0);
      expect(total1, 'o corte no total é menor que o corte por nota (o caso separa as duas regras)').toBeLessThan(porNota);
      // caso 2: o pedido Y (faturado) é cancelado depois: a nota dele sai (cancelado = valor) e a devolução do X continua debitando
      statusY = (await sql<{ status: string }>('select status from vendedor.pedido where tenant_id = $1 and id = $2', [TENANT_DEMO, y.pedido_id]))[0]!.status;
      await api.admin.query("update vendedor.pedido set status = 'cancelled' where tenant_id = $1 and id = $2", [TENANT_DEMO, y.pedido_id]);
      expect(await medir('caso 2 (+ pedido faturado cancelado)'), 'caso 2 continua > 0 (a nota maior sobra)').toBeGreaterThan(0);
    } finally {
      if (statusY) await api.admin.query('update vendedor.pedido set status = $3 where tenant_id = $1 and id = $2', [TENANT_DEMO, y.pedido_id, statusY]);
      if (inserido.length) await api.admin.query('delete from vendedor.pedido_devolucao where id = any($1::uuid[])', [inserido]);
      await api.admin.query('delete from vendedor.pedido_faturamento where id = $1', [notaZ]);
      await tipoPelaApi('vendedor', 'pedido');
      console.log(`[T-0210] V14 ${JSON.stringify(numerosV14)}`);
    }
  });

  it('V14b. Decisão E1: Ticket médio da meta de faturamento = faturado líquido ÷ nº de notas válidas: a nota do pedido cancelado não conta no divisor (D3)', () => {
    expect(numerosV14.length, 'o V14 rodou os 2 casos').toBe(2);
    for (const n of numerosV14) expect.soft(n.ficha_ticket, `${String(n.caso)}: ficha Ticket médio`).toBe(n.ticket);
  });

  it('V15. Compatibilidade do app Gestão instalado: sem base_vendas=1 o Ranking valida no RankingEquipe .strict() do main (equipe mista inclusive, sem base_apuracao); com base_vendas=1 traz "misto" na equipe mista', () => {
    expect(CENARIOS.S6.tipo.vendedor, 'S6 é a equipe mista').not.toBe(CENARIOS.S6.tipo.vendedor2);
    for (const c of Object.keys(CENARIOS) as Cenario[]) {
      const t = CENARIOS[c].tipo;
      const base = t.vendedor !== t.vendedor2 ? undefined : t.vendedor === 'faturamento' ? 'faturado' : 'aprovado';
      for (const [ind, corpo] of Object.entries(respostasRk[c].antigo) as Array<[Indicador, Record<string, unknown>]>) {
        const r = RankingEquipeAntigo.safeParse(corpo);
        expect.soft(r.success, `${c} ${ind} sem base_vendas=1 no schema antigo: ${r.success ? '' : r.error.message.slice(0, 300)}`).toBe(true);
        expect.soft('base_vendas' in corpo, `${c} ${ind} sem base_vendas=1 não traz base_vendas`).toBe(false);
        expect.soft(corpo.base_apuracao, `${c} ${ind} base_apuracao (antigo)`).toBe(ind === 'vendas' || ind === 'ticket' ? base : undefined);
      }
      for (const [ind, corpo] of Object.entries(respostasRk[c].novo) as Array<[Indicador, Record<string, unknown>]>) {
        expect.soft(RankingEquipe.safeParse(corpo).success, `${c} ${ind} com base_vendas=1 no schema novo`).toBe(true);
        expect.soft(corpo.base_apuracao, `${c} ${ind} base_apuracao (novo, omitido no misto)`).toBe(ind === 'vendas' || ind === 'ticket' ? base : undefined);
      }
    }
    expect(respostasRk.S6.novo.vendas.base_vendas, 'S6 Vendas com base_vendas=1').toBe('misto');
    expect(respostasRk.S6.novo.ticket.base_vendas, 'S6 Ticket médio com base_vendas=1').toBe('misto');
  });

  it('V11. Multi-tenant: o tenant A não vê nem soma pessoa da demo, e a demo não vê pessoa do A', async () => {
    const demoIds = new Set((await sql<{ id: string }>('select id from core.usuario where tenant_id = $1', [TENANT_DEMO])).map((r) => r.id));
    const idsA = (await sql<{ id: string }>('select id from core.usuario where tenant_id = $1', [A.tenantId])).map((r) => r.id);
    expect(idsA.length).toBeGreaterThan(0);
    const core = await api.get(token.supervisor, `/v1/core/indicadores?periodo=${periodo}`);
    for (const i of core.corpo.itens as Array<{ usuario_id: string }>) expect.soft(demoIds.has(i.usuario_id), `indicadores da demo: ${i.usuario_id}`).toBe(true);
    const rk = await api.get(token.supervisor, `/v1/gestor/ranking?indicador=vendas_cents&periodo=mensal&data=${api.hoje}`);
    for (const l of rk.corpo.linhas as Array<{ usuario_id: string }>) expect.soft(demoIds.has(l.usuario_id), `ranking da demo: ${l.usuario_id}`).toBe(true);
    expect((await api.get(token.supervisor, `/v1/gestor/equipe/${idsA[0]}?data=${api.hoje}`)).status, 'ficha de pessoa do A pela demo').not.toBe(200);

    const adminA = await api.sessaoNoTenant(A, 'admin@exemplo.com.br');
    const coreA = await api.get(adminA.access_token, `/v1/core/indicadores?periodo=${periodo}`);
    if (coreA.status === 200) {
      const texto = JSON.stringify(coreA.corpo);
      for (const id of [uid.vendedor, uid.vendedor2, TENANT_DEMO]) expect.soft(texto, `indicadores do A vazou ${id}`).not.toContain(id);
    } else expect(coreA.status).toBe(403);
    expect((await api.get(adminA.access_token, `/v1/core/indicadores?periodo=${periodo}&usuario_id=${uid.vendedor}`)).status, 'Lucas pelo admin do A').not.toBe(200);
    const fichaA = await api.get(adminA.access_token, `/v1/gestor/equipe/${uid.vendedor}?data=${api.hoje}`);
    expect(fichaA.status, 'ficha do Lucas pelo admin do A').not.toBe(200);
  });

  it('V12. Perfil: promotor não vê ranking nem ficha da equipe; vendedor vê só o próprio número (Indicadores e Início), igual ao da RN', async () => {
    for (const url of [`/v1/gestor/ranking?indicador=vendas_cents&periodo=mensal&data=${api.hoje}`, `/v1/gestor/equipe/${uid.vendedor}?data=${api.hoje}`, '/v1/gestor/equipe']) {
      expect.soft((await api.get(token.promotor, url)).status, `promotor ${url}`).toBe(403);
      expect.soft((await api.get(token.vendedor, url)).status, `vendedor ${url}`).toBe(403);
    }
    const corePromotor = await api.get(token.promotor, `/v1/core/indicadores?periodo=${periodo}`);
    if (corePromotor.status === 200) {
      const ids = (corePromotor.corpo.itens as Array<{ usuario_id: string }>).map((i) => i.usuario_id);
      expect.soft(ids, 'promotor não vê o número dos vendedores').not.toContain(uid.vendedor);
      expect.soft(ids, 'promotor não vê o número dos vendedores').not.toContain(uid.vendedor2);
    } else expect.soft(corePromotor.status).toBe(403);

    const core = await api.get(token.vendedor, `/v1/core/indicadores?periodo=${periodo}`);
    expect(core.status).toBe(200);
    const itens = core.corpo.itens as Array<{ usuario_id: string; indicadores: { realizado_cents: number | null; positivados: number | null } }>;
    expect(itens.map((i) => i.usuario_id)).toEqual([uid.vendedor]);
    const meta = await metaDe(uid.vendedor);
    const rn = await oraculo(uid.vendedor, meta.tipo, meta.valor);
    expect([itens[0]!.indicadores.realizado_cents, itens[0]!.indicadores.positivados], 'número do próprio Lucas pela RN').toEqual([rn.vendas_cents, rn.positivados]);
    expect((await api.get(token.vendedor, `/v1/core/indicadores?periodo=${periodo}&usuario_id=${uid.vendedor2}`)).status, 'Lucas pedindo o número da Camila').not.toBe(200);
    const ini = await api.get(token.vendedor, '/v1/core/inicio');
    expect(ini.status).toBe(200);
    expect(ini.corpo.escopo).toBe('proprio');
    expect((ini.corpo.usuarios as Array<{ usuario_id: string }>).map((u) => u.usuario_id)).toEqual([uid.vendedor]);
  });

  it('V16. RN-CORE-21/RF-GES-07: GET /v1/gestor/alertas com membro de meta de faturamento e notas suficientes responde 200 e não abre ritmo_abaixo_meta; POST /alertas/:id/dispensar responde 200', async () => {
    const original = await metaDe(uid.vendedor);
    const definir = async (valor: number) => {
      const r = await api.chamar(token.gerente, { method: 'PUT', url: `/v1/core/metas/${uid.vendedor}/${periodo}`, payload: { indicador: 'venda_cents', valor, tipo: 'faturamento' } });
      expect(r.statusCode, r.body).toBe(200);
      await despachar();
    };
    const ritmoDoLucas = async () => {
      const r = await api.get(token.supervisor, '/v1/gestor/alertas');
      expect(r.status, JSON.stringify(r.corpo).slice(0, 300)).toBe(200);
      return (r.corpo.itens as Array<{ id: string; tipo: string; alvo_id: string; status: string }>).filter((a) => a.tipo === 'ritmo_abaixo_meta' && a.alvo_id === uid.vendedor);
    };
    try {
      const { faturado, devolvido } = await notasEDevolucoes(uid.vendedor);
      const liquido = Math.max(0, faturado - devolvido);
      expect(liquido, 'Lucas tem notas no mês (sem notas o realizado da meta de faturamento seria 0)').toBeGreaterThan(0);
      // Notas suficientes: meta = metade do faturado líquido; se o GET não apurasse as notas, o realizado seria 0 e o alerta abriria.
      await definir(Math.floor(liquido / 2));
      expect(await ritmoDoLucas(), 'meta de faturamento coberta pelas notas: sem ritmo_abaixo_meta').toEqual([]);
      // Controle: meta 100× o líquido abre o alerta (a regra está ativa na demo) e o dispensar responde 200.
      await definir(liquido * 100);
      const abertos = (await ritmoDoLucas()).filter((a) => a.status === 'aberto');
      expect(abertos.length, 'controle: meta inalcançável abre ritmo_abaixo_meta').toBe(1);
      const d = await api.chamar(token.supervisor, { method: 'POST', url: `/v1/gestor/alertas/${abertos[0]!.id}/dispensar` });
      expect(d.statusCode, d.body).toBe(200);
      expect(d.json()).toMatchObject({ id: abertos[0]!.id, status: 'dispensado' });
    } finally {
      const r = await api.chamar(token.gerente, { method: 'PUT', url: `/v1/core/metas/${uid.vendedor}/${periodo}`, payload: { indicador: 'venda_cents', valor: original.valor, tipo: original.tipo } });
      expect(r.statusCode, r.body).toBe(200);
      await despachar();
    }
  });
});
