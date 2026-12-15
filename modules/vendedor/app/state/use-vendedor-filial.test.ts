import { criarArmazenamentoEmMemoria, type RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import type { CustomerSummary } from '@macuxi/core/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { rascunhoVazio } from '../lib/pedidos';
import { criarRepositorio } from '../lib/repositorio';
import { useVendedor } from './use-vendedor';

const sim = vi.hoisted(() => ({ ambiente: {}, motor: {} }));
vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({ motor: sim.motor, estado: { fila: [], aceitos: [], sincronizado_em: 'sync-1' } }),
  useAmbiente: () => sim.ambiente,
}));

async function montar(filialA: string | null, filialB: string | null, precoB: number, legado = false) {
  const arm = criarArmazenamentoEmMemoria({
    produtos: { T: { items: [{ id: 'p', price_cents: 7, stock_total: 888 }], synced_at: 'antes',
      base_sync: 'sync-1', precos_embalagens: { p: { CX: 700 } } } },
  });
  const clientes = [{ id: 'A', ativo: true, filial_id: filialA }, { id: 'B', ativo: true, filial_id: filialB }];
  const linhas: Record<string, unknown[]> = {
    cliente: clientes,
    forma_pagamento: [{ id: 'f', codigo: '01', nome: 'Pix', ativo: true, ordem: 1 }],
    prazo_pagamento: [{ id: 'z', codigo: '01', descricao: 'À vista', forma_pagamento_id: 'f', ativo: true, parcelas_dias: [0], prazo_medio_dias: 0, ordem: 1 }],
    cliente_tabela_preco: clientes.map((c) => ({ cliente_id: c.id, tabela_preco_id: 'T' })),
    produto: [{ id: 'p', nome: 'Produto', sku: 'P', unidade: 'UN', ativo: true }],
    produto_unidade: [{ produto_id: 'p', unidade: 'CX', fator: 10, padrao: false, ativo: true }],
    deposito: [{ id: 'd1', filial_id: filialA }, { id: 'd2', filial_id: filialB }],
    estoque_saldo: [{ produto_id: 'p', deposito_id: 'd1', quantidade: 40 }, { produto_id: 'p', deposito_id: 'd2', quantidade: 15 }],
  };
  const consultar = vi.fn(async (_consulta: unknown, { cliente_id }: { cliente_id: string }) => ({
    itens: [{ produto_id: 'p', preco_cents: 1000, embalagens: [{ unidade: 'CX', preco_cents: cliente_id === 'A' ? 9000 : precoB }] }],
  }));
  sim.motor = {
    armazenamentoDoModulo: () => arm,
    linhas: async (entidade: string) => linhas[entidade] ?? [],
  };
  sim.ambiente = {
    usuario: () => ({ id: 'v', nome: 'Vendedor', perfil: 'vendedor', fuso: legado ? undefined : 'America/Manaus' }),
    parametros: () => ({}), online: () => false, consultar, novoId: () => 'id',
  };
  const instancias: ReturnType<typeof useVendedor>[] = [];
  function Tela() {
    instancias.push(useVendedor());
    return null;
  }
  renderToStaticMarkup(createElement(Tela));
  const app = instancias[0]!;
  await app.recarregar();
  const cliente = (id: string) => ({ id, price_table_id: 'T', trade_name: id }) as CustomerSummary;
  return { app, repo: criarRepositorio(arm), consultar, a: cliente('A'), b: cliente('B') };
}

describe('RN-CAT-20 / RN-VEN-20: clientes com a mesma tabela no mesmo sync', () => {
  it.each([9500, 9000])('preserva o saldo por filial e os preços da CX de A e B (B = %i centavos)', async (precoB) => {
    const { app, consultar, a, b } = await montar('f1', 'f2', precoB);
    expect(app.tabelaDe(a)).toEqual([]);
    for (const [cliente, preco, saldo] of [[a, 9000, 40], [b, precoB, 15], [a, 9000, 40]] as const) {
      const catalogo = await app.garantirProdutos(cliente);
      expect(catalogo[0]).toMatchObject({ price_cents: 1000, stock_total: saldo });
      expect(app.tabelaDe(cliente)[0]?.stock_total).toBe(saldo);
      const r = { ...rascunhoVazio(cliente.id), lines: { 'p@CX': 1 } };
      expect(app.prepararDoRascunho(r, cliente, catalogo).display.total_cents).toBe(preco);
    }
    expect(consultar.mock.calls.map(([, p]) => p.cliente_id)).toEqual(['A', 'B']);
  });

  it('RN-IA-11: a revisão de B recusa a filial de A antes de gravar e mantém o preço correto até a fila', async () => {
    const { app, a, b, repo } = await montar('f1', 'f2', 9500);
    // A renderização estática não redesenha a carteira depois de recarregar.
    app.dados.clientes.push(a, b);
    await app.garantirProdutos(a);
    const previa: RascunhoOrcamentoIaResposta = {
      telemetria_id: 'teste',
      cliente: { id: 'B', codigo: 'B', nome: 'Cliente B', filial_id: 'f2', tabela_preco_nome: 'T', bloqueado_so_orcamento: false },
      forma_pagamento_id: 'f', forma_pagamento_nome: 'Pix', prazo_pagamento_id: 'z', prazo_pagamento_nome: 'À vista', frete_tipo: 'CIF',
      itens: [{
        product_id: 'p', sku: 'P', nome: 'Produto', aplicacao: null, unidade: 'CX', embalagem_rotulo: 'CX c/ 10',
        quantidade: 1, quantidade_base: 10, fator_embalagem: 10, preco_unitario_cents: 1000, preco_embalagem_cents: 9500,
        subtotal_cents: 9500, estoque_disponivel_base: 15, estoque_suficiente: true, justificativa_curta: 'Código confirmado',
      }],
      subtotal_tabela_cents: 9500, total_cents: 9500, descontos_cents: 0, alertas: [], nao_encontrados: [],
      cota_usuario: { usado_mes: 1, limite_mes: 10 },
    };
    await expect(app.salvarRascunhoIa({ ...previa, cliente: { ...previa.cliente, filial_id: 'f1' } })).rejects.toThrow(/Sincronize/);
    expect(await repo.ler('rascunhos')).toEqual({});
    const salvo = await app.salvarRascunhoIa(previa);
    const r = (await repo.ler('rascunhos'))[salvo.chave]!;
    expect(r.lines).toEqual({ 'p@CX': 1 });
    expect(app.prepararDoRascunho(r, b, app.tabelaDe(b)).display.total_cents).toBe(9500);
  });

  it('isola consultas simultâneas e mantém ambas as tabelas no armazenamento', async () => {
    const { app, repo, consultar, a, b } = await montar('f1', 'f2', 9500);
    const [ta, tb] = await Promise.all([app.garantirProdutos(a), app.garantirProdutos(b)]);
    expect([ta[0]?.stock_total, tb[0]?.stock_total]).toEqual([40, 15]);
    expect(consultar).toHaveBeenCalledTimes(2);
    const tabelas = await repo.ler('produtos');
    expect(tabelas[app.chaveDaTabela(a)]?.precos_embalagens?.p?.CX).toBe(9000);
    expect(tabelas[app.chaveDaTabela(b)]?.precos_embalagens?.p?.CX).toBe(9500);
  });

  it('sem filial conhecida, cada cliente v1 usa a própria consulta', async () => {
    const { app, consultar, a, b } = await montar(null, null, 9500);
    await app.garantirProdutos(a);
    await app.garantirProdutos(b);
    expect(consultar).toHaveBeenCalledTimes(2);
  });

  it('a demonstração segue usando a chave antiga', async () => {
    const { app, consultar, a } = await montar(null, null, 9500, true);
    expect((await app.garantirProdutos(a))[0]?.price_cents).toBe(7);
    expect(consultar).not.toHaveBeenCalled();
  });
});
