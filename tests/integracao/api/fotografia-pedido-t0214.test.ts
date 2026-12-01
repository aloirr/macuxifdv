/**
 * T-0214 (H3; ADR 0081 D6a; RN-CORE-88) — fotografia da hierarquia no pedido e a consulta `vendedor.fotografia_do_pedido@1`,
 * com a API REAL (createApp × Postgres como macuxi_app × fixture dois-tenants; migrações 0115 e 0116).
 *
 * Critérios:
 * - pedido NOVO recebido pelo servidor grava o trio do momento (vendedor, supervisor e gerente);
 * - trocar o supervisor do vendedor depois NÃO muda o pedido gravado nem o que a consulta devolve; o reenvio também não;
 * - outro tenant não encontra o pedido (RLS): `encontrado: false` e nulos, nunca erro.
 *
 * ORÁCULO pelo texto da RN-CORE-88, sem chamar a função testada: com vendedor-1 → superior = supervisor (perfil supervisor) →
 * superior = gerente (perfil gerente), o trio esperado é (vendedor-1, supervisor, gerente). Depois da troca (superior do
 * vendedor-1 passa a ser o gerente), a hierarquia ATUAL é (sem supervisor, gerente) e o pedido gravado continua com a antiga.
 * A consulta roda como o registro da API a executa: a implementação de `ModuloApi.consultas` do Vendedor, na transação do
 * tenant (macuxi_app, `app.tenant_id`). Convenção: `it` = critério (vermelho = defeito em recado ao dono).
 */
import { comTenant, PAGAMENTO_FIXTURE } from '@macuxi/db/teste';
import { semBanco } from '@macuxi/db/teste/estado';
import type { ContextoConsulta, ImplementacaoConsulta, ResultadoItemPush } from '@macuxi/platform-sdk';
import { FotografiaDoPedidoSaidaSchema } from '@macuxi/vendedor/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, B, subirApi, type ApiDeTeste } from '../apoio/api';

const NOME = 'vendedor.fotografia_do_pedido@1';
const PED = { novo: '0f214000-0000-4000-8000-000000000001', troca: '0f214000-0000-4000-8000-000000000002' } as const;
const PA = PAGAMENTO_FIXTURE.A;

interface Trio {
  vendedor_id: string | null;
  supervisor_id: string | null;
  gerente_id: string | null;
}

describe.skipIf(semBanco())('T-0214 H3 — fotografia do pedido e vendedor.fotografia_do_pedido@1 (RN-CORE-88, Postgres)', () => {
  let api: ApiDeTeste;
  let vendedor = '';
  let prodA = '';
  const U = { vendedor1: A.usuarios.vendedor1, supervisor: A.usuarios.supervisor, gerente: A.usuarios.gerente };

  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await api.admin.query<T>(sql, p)).rows;
  const trioGravado = async (pid: string): Promise<Trio | undefined> =>
    (await q<Trio>('select vendedor_id::text, supervisor_id::text, gerente_id::text from vendedor.pedido where id = $1', [pid]))[0];
  const hierarquiaAtual = async (usuario: string) =>
    (await q<{ supervisor_id: string | null; gerente_id: string | null }>('select supervisor_id::text, gerente_id::text from core.fotografia_da_hierarquia($1, $2)', [A.tenantId, usuario]))[0];
  const push = async (itens: object[]): Promise<ResultadoItemPush[]> => {
    const r = await api.chamar(vendedor, { method: 'POST', url: '/v1/sync/push', payload: { itens } });
    expect(r.statusCode, r.body).toBe(200);
    return (r.json() as { resultados: ResultadoItemPush[] }).resultados;
  };
  const pedido = (pid: string) => ({
    entidade: 'pedido',
    id: pid,
    operacao: 'upsert',
    payload: {
      id: pid,
      created_offline_at: new Date().toISOString(),
      customer_id: A.clientes.c1,
      discount_pct: 0,
      items: [{ product_id: prodA, quantity: 1 }],
      forma_pagamento_id: PA.formas.pix,
      prazo_pagamento_id: PA.prazos.pixAvista,
    },
  });
  /** A consulta como o registro da API a executa: a implementação que o módulo Vendedor monta em `ModuloApi.consultas`. */
  const consultar = async (tenant: string, pid: string) => {
    const impl = api.modulos.find((m) => m.manifesto.id === 'vendedor')?.consultas?.find((c) => c.consulta.nome === NOME) as
      | (ImplementacaoConsulta & { executar(e: unknown, ctx: ContextoConsulta): Promise<unknown> })
      | undefined;
    if (!impl) throw new Error(`${NOME} não está em ModuloApi.consultas do Vendedor`);
    const saida = await comTenant(api.pool, tenant, (c) =>
      impl.executar(impl.consulta.entrada.parse({ pedido_uuid: pid }), { db: c, usuario: { id: U.gerente, perfil: 'gerente', tenant_id: tenant } } as unknown as ContextoConsulta),
    );
    return FotografiaDoPedidoSaidaSchema.parse(saida);
  };

  beforeAll(async () => {
    api = await subirApi();
    vendedor = (await api.sessao('vendedor@exemplo.com.br')).access_token;
    prodA = (await q<{ id: string }>("select id from core.produto where tenant_id = $1 and sku = 'ALFA-001'", [A.tenantId]))[0]!.id;
    // a hierarquia do oráculo: vendedor-1 → supervisor → gerente (RN-CORE-83)
    await q('update core.usuario set superior_id = $2 where tenant_id = $1 and id = $3', [A.tenantId, U.gerente, U.supervisor]);
    await q('update core.usuario set superior_id = $2 where tenant_id = $1 and id = $3', [A.tenantId, U.supervisor, U.vendedor1]);
    expect(await hierarquiaAtual(U.vendedor1)).toEqual({ supervisor_id: U.supervisor, gerente_id: U.gerente });
  }, 120_000);

  afterAll(async () => {
    await api?.fechar();
  });

  it('o Vendedor oferece e implementa vendedor.fotografia_do_pedido@1 (registro da API)', () => {
    const v = api.modulos.find((m) => m.manifesto.id === 'vendedor')!;
    expect(v.manifesto.ofereceConsultas ?? []).toContain(NOME);
    expect((v.consultas ?? []).map((c) => c.consulta.nome)).toContain(NOME);
  });

  it('RN-CORE-88: pedido novo grava o trio do momento em que o servidor o recebe (vendedor, supervisor e gerente)', async () => {
    const [r] = await push([pedido(PED.novo)]);
    expect(r, JSON.stringify(r)).toMatchObject({ id: PED.novo, status: 'aceito' });
    const esperado: Trio = { vendedor_id: U.vendedor1, supervisor_id: U.supervisor, gerente_id: U.gerente };
    expect(await trioGravado(PED.novo)).toEqual(esperado);
    expect(await consultar(A.tenantId, PED.novo)).toEqual({ encontrado: true, ...esperado });
  });

  it('RN-CORE-88: trocar o supervisor do vendedor depois não muda o pedido gravado, nem pela consulta, nem no reenvio', async () => {
    // pedido próprio com o trio do oráculo gravado (independe do caso de cima): o que se confere aqui é que nada o reescreve
    const [r0] = await push([pedido(PED.troca)]);
    expect(r0, JSON.stringify(r0)).toMatchObject({ id: PED.troca, status: 'aceito' });
    const gravado: Trio = { vendedor_id: U.vendedor1, supervisor_id: U.supervisor, gerente_id: U.gerente };
    await q('update vendedor.pedido set supervisor_id = $2, gerente_id = $3 where id = $1', [PED.troca, U.supervisor, U.gerente]);
    expect(await consultar(A.tenantId, PED.troca)).toEqual({ encontrado: true, ...gravado });
    // troca: o superior do vendedor-1 passa a ser o gerente (sai o supervisor)
    await q('update core.usuario set superior_id = $2 where tenant_id = $1 and id = $3', [A.tenantId, U.gerente, U.vendedor1]);
    expect(await hierarquiaAtual(U.vendedor1)).toEqual({ supervisor_id: null, gerente_id: U.gerente });
    expect(await trioGravado(PED.troca)).toEqual(gravado);
    expect(await consultar(A.tenantId, PED.troca)).toEqual({ encontrado: true, ...gravado });
    // reenvio do mesmo pedido (idempotência): não fotografa de novo com a hierarquia nova
    const [r] = await push([pedido(PED.troca)]);
    expect(r?.status, JSON.stringify(r)).not.toBe('rejeitado');
    expect(await trioGravado(PED.troca)).toEqual(gravado);
  });

  it('RLS: outro tenant não encontra o pedido (encontrado=false e nulos, sem erro); pedido inexistente idem', async () => {
    expect(await consultar(B.tenantId, PED.novo)).toEqual({ encontrado: false, vendedor_id: null, supervisor_id: null, gerente_id: null });
    expect(await consultar(A.tenantId, '0f214000-0000-4000-8000-0000000000ff')).toEqual({ encontrado: false, vendedor_id: null, supervisor_id: null, gerente_id: null });
  });
});
