/**
 * T-0210 (decisão "1 A") — "Vendas do mês" pelas RN, na base demo (`carregarDemo`) × `createApp` real × despachante real × Postgres.
 * Compara o que a tela recebe com um ORÁCULO escrito aqui a partir do texto da RN (nunca a função testada):
 *  - app Gestão e BKO (módulo gestor): ficha `GET /v1/gestor/equipe/:id` (painel.mes), resumo da equipe `GET /v1/gestor/equipe`
 *    e Ranking mensal `GET /v1/gestor/ranking` (valor e rótulo da base);
 *  - BKO Indicadores e Metas (módulo core): `GET /v1/core/indicadores` (realizado, positivados e rótulo da base);
 *  - Início do Campo (módulo core): `GET /v1/core/inicio` (realizado do mês até ontem + hoje).
 * Regras:
 *  - RN-CORE-21: o realizado depende do TIPO DA META (core.meta.tipo), não de parâmetro do tenant. Meta de pedido = Σ pedidos
 *    aprovados (aprovado, integrado, faturado) na data de EMISSÃO (fuso do tenant). Meta de faturamento = Σ do VALOR FATURADO
 *    (notas), na data do faturamento, líquido de cancelamentos e devoluções (faturado parcial = só o que foi faturado).
 *  - RN-CORE-20: positivado = cliente com ≥ 1 pedido APROVADO emitido no período, qualquer que seja o tipo da meta.
 * O tipo da meta muda pela API do Core (`PUT /v1/core/metas/:usuarioId/:periodo` com `tipo`) e chega ao Gestor pelo evento
 * `core.meta.definida@1` no despachante, como no BKO; os parâmetros do tenant mudam por SQL (admin), como o BKO faria.
 * Matriz e números: docs/testes/T-0210.md. Depende dos PRs do Core, Gestor, Vendedor e Apps da T-0210 (v1.0.44).
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { localDate } from '@macuxi/comum';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarDespachante } from '../../../apps/api/src/despachante';
import { A } from '../apoio/api';
import { blindarPool, DEMO, encerrarPool, subirApiDemo, TENANT_DEMO, type ApiDemo } from '../apoio/demo';

const FUSO = 'America/Manaus';
const APROVADOS = ['approved', 'sent_to_erp', 'integrated', 'invoiced_partial', 'invoiced']; // RN-CORE-21: aprovado, integrado, faturado
type Cenario = 'S0' | 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6';
type TipoMeta = 'pedido' | 'faturamento';
type Vend = 'vendedor' | 'vendedor2';

interface Numeros { vendas_cents: number; pedidos: number | null; positivados: number | null; atingimento_pct: number | null }
interface Linha { cenario: Cenario; tela: string; quem: string; tipo: TipoMeta; base_param: string; hoje: Numeros; rn: Numeros }
interface Rotulos { core: unknown; vendas: unknown; ticket: unknown; positivados: unknown; pedidos: unknown }

describe.skipIf(semBanco())('T-0210 — Vendas do mês pelas RN-CORE-20/21 (base demo)', () => {
  let api: ApiDemo;
  let worker: pg.Pool;
  const token: Record<'supervisor' | 'gerente' | 'promotor' | Vend, string> = { supervisor: '', gerente: '', promotor: '', vendedor: '', vendedor2: '' };
  const uid: Record<Vend | 'promotor', string> = { vendedor: '', vendedor2: '', promotor: '' };
  const NOME = { vendedor: 'Lucas', vendedor2: 'Camila' } as const;
  const tabela: Linha[] = [];
  const rotulos = {} as Record<Cenario, Rotulos>;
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
    return { faturado, devolvido, faturadoHoje };
  }

  /** Oráculo pelo texto da RN (fatos lidos do banco, sem passar pelo domínio de nenhum módulo). */
  async function oraculo(vendedorId: string, tipo: TipoMeta, meta: number | null): Promise<Numeros> {
    const ped = await sql<{ cliente_id: string; status: string; total_cents: number; emitido_em: string }>(
      `select cliente_id, status, total_cents::float8 as total_cents,
              to_char(coalesce(criado_no_aparelho_em, created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as emitido_em
         from vendedor.pedido where tenant_id = $1 and deleted_at is null and tipo = 'pedido' and vendedor_id = $2`,
      [TENANT_DEMO, vendedorId],
    );
    const aprovados = ped.filter((p) => APROVADOS.includes(p.status) && noMes(p.emitido_em));
    // RN-CORE-20: positivado sempre por pedido aprovado emitido no período
    const positivados = new Set(aprovados.map((p) => p.cliente_id)).size;
    let vendas = 0;
    let pedidos: number | null = aprovados.length;
    if (tipo === 'pedido') vendas = aprovados.reduce((s, p) => s + Number(p.total_cents), 0);
    else {
      // RN-CORE-21 faturamento: Σ valor das notas (parcial = só a nota), na data do faturamento, − cancelado − devolvido; nunca < 0
      const { faturado, devolvido } = await notasEDevolucoes(vendedorId);
      vendas = Math.max(0, faturado - devolvido);
      pedidos = null; // a meta de faturamento não define "pedidos"; fica fora da comparação
    }
    return { vendas_cents: vendas, pedidos, positivados, atingimento_pct: meta ? Math.round((vendas / meta) * 10_000) / 100 : null };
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
    const rk = async (indicador: string) => {
      const r = await api.get(token.supervisor, `/v1/gestor/ranking?indicador=${indicador}&periodo=mensal&data=${api.hoje}`);
      expect(r.status, indicador).toBe(200);
      return r.corpo;
    };
    const [rkV, rkP, rkT, rkPed] = [await rk('vendas_cents'), await rk('positivados'), await rk('ticket_medio_cents'), await rk('pedidos')];
    rotulos[c] = { core: core.corpo.base_apuracao, vendas: rkV.base_apuracao, ticket: rkT.base_apuracao, positivados: rkP.base_apuracao, pedidos: rkPed.base_apuracao };
    const somaRn: Numeros = { vendas_cents: 0, pedidos: 0, positivados: 0, atingimento_pct: null };
    let metaEquipe = 0;
    for (const k of ['vendedor', 'vendedor2'] as const) {
      const meta = await metaDe(uid[k]);
      expect(meta.tipo, `${c} ${k}: tipo da meta no banco`).toBe(CENARIOS[c].tipo[k]);
      const rn = await oraculo(uid[k], meta.tipo, meta.valor);
      somaRn.vendas_cents += rn.vendas_cents;
      metaEquipe += meta.valor;
      const ficha = await api.get(token.supervisor, `/v1/gestor/equipe/${uid[k]}?data=${api.hoje}`);
      expect(ficha.status).toBe(200);
      const mes = (ficha.corpo.painel as { mes: { vendas_cents: number; pedidos: number; clientes_positivados: number; atingimento_pct: number | null } }).mes;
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
    console.log(`[T-0210] hoje=${api.hoje}\n` + tabela.map((l) => `${l.cenario} | base=${l.base_param} tipo=${l.tipo} | ${l.tela} | ${l.quem} || TELA ${fmt(l.hoje)} || RN ${fmt(l.rn)}`).join('\n') + `\n[T-0210] rótulos ${JSON.stringify(rotulos)}`);
  }, 300_000);
  afterAll(async () => {
    await encerrarPool(worker);
    await api?.fechar();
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

  it.fails('V9. RN-CORE-21/26: Início do Campo com meta de faturamento responde 200 e realizado do mês ≥ 0 quando a devolução de hoje passa das vendas de hoje', async () => {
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
        const r = await sql<{ id: string }>("insert into vendedor.pedido_devolucao (tenant_id, pedido_id, nota_numero, emitida_em, total_cents, external_id) values ($1, $2, $3, now(), $4, $3) returning id", [TENANT_DEMO, pedido, `T0210-V9-${n}`, valor]);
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

  it('V10. RN-CORE-20/21 rótulo × valor: Ranking Positivados e Pedidos sem rótulo de base; Vendas e Ticket com a base do tipo da meta; "misto" quando a lista mistura tipos', () => {
    for (const c of Object.keys(CENARIOS) as Cenario[]) {
      expect.soft(rotulos[c].positivados, `${c} Ranking Positivados`).toBeUndefined();
      expect.soft(rotulos[c].pedidos, `${c} Ranking Pedidos`).toBeUndefined();
      const t = CENARIOS[c].tipo;
      const esperado = t.vendedor !== t.vendedor2 ? 'misto' : t.vendedor === 'faturamento' ? 'faturado' : 'aprovado';
      expect.soft(rotulos[c].vendas, `${c} Ranking Vendas`).toBe(esperado);
      expect.soft(rotulos[c].ticket, `${c} Ranking Ticket médio`).toBe(esperado);
    }
  });

  it.fails('V10b. RN-CORE-21 rótulo × valor no BKO Indicadores: com as metas de venda dos 2 vendedores de faturamento, o rótulo diz "notas faturadas" (pessoa sem meta de venda não vira "misto")', () => {
    for (const c of ['S2', 'S3', 'S5'] as const) expect.soft(rotulos[c].core, `${c} BKO Indicadores`).toBe('faturado');
    expect.soft(rotulos.S6.core, 'S6 BKO Indicadores').toBe('misto');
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
});
