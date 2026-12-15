/**
 * Teste real contra PostgreSQL migrado (RLS com `macuxi_app`, fixture `DOIS_TENANTS`) provando que:
 *   1. Todas as queries SQL de `apps/api/src/ia/ferramentas.ts` executam 100% sem divergência de colunas:
 *      - `core.cliente_financeiro` (`credito_disponivel_cents`, `limite_cents`, `saldo_aberto_cents`, `credito_devolucao_cents`) + `core.titulo`;
 *      - `catalogo.produto_conteudo.aplicacoes` e `catalogo.estoque_saldo.quantidade`;
 *      - `vendedor.prazo_pagamento` (`descricao`, `valor_minimo_cents`, `percentual_ajuste`);
 *   2. `buscarClientePorIdCarteira` e `resolverPagamentoParaCliente` aplicam escopo de carteira e `RN-VEN-24/25`;
 *   3. `sugerir_mix_perfil_regiao` executa a cascata geográfica LGPD (`cold_start_bairro_cidade_uf`):
 *      1º bairro+cidade com >= 3 clientes → 2º cidade → 3º uf/filial, últimos 180 dias `status <> 'cancelled'`,
 *      com preço na tabela do cliente atual e estoque na filial do cliente atual, ZERO PII e ZERO custo/margem (`RN-CORE-18`);
 *   4. `POST /v1/vendedor/orcamentos/sugerir-itens-ia` executa ponta a ponta contra o Postgres real e grava telemetria
 *      compatível com os CHECKs da migration 0128 (`atalho_utilizado = 'mix_valor_alvo'`, `intencao_principal = 'mix_valor_alvo'`).
 *
 * Pula sem Postgres; com `MACUXI_PG_EXIGIR=1` falha.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ContextoBase, ModuloId } from '@macuxi/platform-sdk';
import { carregarChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp } from '../src/banco';
import { precoOrcamentoIa } from '@macuxi/vendedor/api';
import { MODULOS_API } from '../src/modulos';
import { registroDeConsultas, transacaoTenant } from '../src/outbox';
import { cifrarChaveProvedorIa } from '../src/ia/cofre';
import {
  buscarClientePorIdCarteira,
  fonteDadosFerramentasIaNoBanco,
  resolverPagamentoParaCliente,
  sugerir_mix_perfil_regiao,
} from '../src/ia/ferramentas';
import type { AdaptadorProvedorIa } from '../src/ia/provedores';
import { fonteExecucaoIaNoBanco } from '../src/ia/rotas-vendedor';

const A = DOIS_TENANTS.A;
const TAG = `iasug${randomUUID().slice(0, 6)}`;
const CHAVES_TESTE = carregarChavesSegredos({ MACUXI_CHAVE_SEGREDOS_V1: randomBytes(32).toString('base64') });
const CONFIG_CLAUDE_ID = '77777777-7777-4777-8777-777777777799';

describe.skipIf(semBanco())('Assistente IA — ferramentas SQL, mix regional LGPD e sugerir-itens-ia × Postgres real', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  let bancoApp: ReturnType<typeof criarBancoApp>;
  let filialPadrao: string;

  const tabelaId = randomUUID();
  const depositoId = randomUUID();
  const formaBolId = randomUUID();
  const formaPixId = randomUUID();
  const prazo3060Id = randomUUID();
  const prazo90Id = randomUUID();
  const prazoPixId = randomUUID();

  const prodCarrinhoId = randomUUID();
  const prodBairroId = randomUUID();
  const prodCidadeId = randomUUID();
  const prodUfId = randomUUID();
  const prodSemEstoqueId = randomUUID();

  const cliBairroAlvoId = randomUUID();
  const cliCidadeAlvoId = randomUUID();
  const cliUfAlvoId = randomUUID();
  const cliHistoricoId = randomUUID();

  const vizBairroIds = [randomUUID(), randomUUID(), randomUUID()];
  const vizFloresIds = [randomUUID(), randomUUID()];
  const vizUfId = randomUUID();

  const todosClientes = [
    cliBairroAlvoId,
    cliCidadeAlvoId,
    cliUfAlvoId,
    cliHistoricoId,
    ...vizBairroIds,
    ...vizFloresIds,
    vizUfId,
  ];
  const todosProdutos = [prodCarrinhoId, prodBairroId, prodCidadeId, prodUfId, prodSemEstoqueId];
  const pedidosCriados: string[] = [];
  const telemetriasCriadas: string[] = [];

  const limpar = async () => {
    if (telemetriasCriadas.length > 0) {
      await admin.query('delete from plataforma.ia_telemetria_execucao where id = any($1)', [telemetriasCriadas]);
    }
    if (pedidosCriados.length > 0) {
      await admin.query('delete from vendedor.pedido_item where pedido_id = any($1)', [pedidosCriados]);
      await admin.query('delete from vendedor.pedido where id = any($1)', [pedidosCriados]);
    }
    await admin.query('delete from core.titulo where cliente_id = any($1)', [todosClientes]);
    await admin.query('delete from core.cliente_financeiro where cliente_id = any($1)', [todosClientes]);
    await admin.query('delete from catalogo.cliente_tabela_preco where cliente_id = any($1)', [todosClientes]);
    await admin.query('delete from core.carteira where cliente_id = any($1)', [todosClientes]);
    await admin.query('delete from core.cliente where id = any($1)', [todosClientes]);

    await admin.query('delete from catalogo.estoque_saldo where deposito_id = $1', [depositoId]);
    await admin.query('delete from catalogo.deposito where id = $1', [depositoId]);
    await admin.query('delete from catalogo.tabela_preco_item where tabela_preco_id = $1', [tabelaId]);
    await admin.query('delete from catalogo.tabela_preco where id = $1', [tabelaId]);
    await admin.query('delete from catalogo.produto_relacao where produto_id = any($1)', [todosProdutos]);
    await admin.query('delete from catalogo.produto_conteudo where produto_id = any($1)', [todosProdutos]);
    await admin.query('delete from core.produto where id = any($1)', [todosProdutos]);

    await admin.query('delete from vendedor.prazo_pagamento where id = any($1)', [[prazo3060Id, prazo90Id, prazoPixId]]);
    await admin.query('delete from vendedor.forma_pagamento where id = any($1)', [[formaBolId, formaPixId]]);
  };

  async function inserirPedido(op: {
    clienteId: string;
    produtoId: string;
    quantidade: number;
    precoUnitCents: number;
    totalCents: number;
    status?: string;
    diasAtras?: number;
  }): Promise<void> {
    const pid = randomUUID();
    const itemId = randomUUID();
    pedidosCriados.push(pid);
    const dias = op.diasAtras ?? 15;
    await admin.query(
      `insert into vendedor.pedido (
         id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_tabela_cents, total_cents, created_at
       ) values (
         $1, $2, $3, $4, $4, $5, $6, $6, now() - ($7::int * interval '1 day')
       )`,
      [pid, A.tenantId, op.clienteId, A.usuarios.vendedor1, op.status ?? 'approved', op.totalCents, dias],
    );
    await admin.query(
      `insert into vendedor.pedido_item (
         id, tenant_id, pedido_id, sequencia, produto_id, quantidade, preco_tabela_cents, preco_unitario_cents,
         total_cents, fator, quantidade_base, quantidade_embalagem, quantidade_unidades, unidade, medida
       ) values (
         $1, $2, $3, 1, $4, $5, $6, $6, $7, 1, $5, 1, $5, 'UN', 'UN'
       )`,
      [itemId, A.tenantId, pid, op.produtoId, op.quantidade, op.precoUnitCents, op.totalCents],
    );
  }

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    bancoApp = criarBancoApp(pool);

    const fil = await admin.query<{ id: string }>(
      `select id from core.filial where tenant_id = $1 and deleted_at is null order by padrao desc, codigo asc limit 1`,
      [A.tenantId],
    );
    filialPadrao = fil.rows[0]!.id;

    // 1) Formas e prazos com descricao, valor_minimo_cents e percentual_ajuste
    const codBol = `B${TAG.slice(-5).toUpperCase()}`;
    const codPix = `P${TAG.slice(-5).toUpperCase()}`;
    await admin.query(
      `insert into vendedor.forma_pagamento (id, tenant_id, codigo, nome, ativo, ordem)
       values ($1, $3, $4, 'Boleto IA', true, 90),
              ($2, $3, $5, 'PIX IA', true, 91)`,
      [formaBolId, formaPixId, A.tenantId, codBol, codPix],
    );
    await admin.query(
      `insert into vendedor.prazo_pagamento (
         id, tenant_id, forma_pagamento_id, codigo, descricao, parcelas_dias, prazo_medio_dias,
         valor_minimo_cents, percentual_ajuste, ativo, ordem
       ) values
         ($1, $4, $5, $7, 'Boleto 30/60 IA', '{30,60}', 45, 100000, 0, true, 1),
         ($2, $4, $5, $8, 'Boleto 60/90/120 IA', '{60,90,120}', 90, 250000, 3.5, true, 2),
         ($3, $4, $6, $9, 'PIX À vista IA', '{0}', 0, 0, -2.0, true, 1)`,
      [
        prazo3060Id,
        prazo90Id,
        prazoPixId,
        A.tenantId,
        formaBolId,
        formaPixId,
        `${TAG}-3060`.slice(0, 20),
        `${TAG}-90`.slice(0, 20),
        `${TAG}-PIX`.slice(0, 20),
      ],
    );

    // 2) Tabela de preço, depósito, produtos, conteúdo (aplicacoes) e estoque (quantidade)
    await admin.query(
      `insert into catalogo.tabela_preco (id, tenant_id, codigo, nome, ativo)
       values ($1, $2, $3, 'Tabela IA Teste', true)`,
      [tabelaId, A.tenantId, `${TAG}-TAB`],
    );
    await admin.query(
      `insert into catalogo.deposito (id, tenant_id, codigo, nome, filial_id)
       values ($1, $2, $3, 'Depósito IA Teste', $4)`,
      [depositoId, A.tenantId, `${TAG}-DEP`, filialPadrao],
    );

    const produtosSeed: Array<{
      id: string;
      sku: string;
      nome: string;
      aplicacoes: string;
      precoUn: number;
      cmUnidade?: string;
      cmQtd?: number;
      precoCm?: number;
      estoque: number;
    }> = [
      { id: prodCarrinhoId, sku: `${TAG}-CAR`, nome: 'Filtro Óleo Carrinho', aplicacoes: 'Hilux 2.8 Diesel IA', precoUn: 10_000, estoque: 50 },
      {
        id: prodBairroId,
        sku: `${TAG}-BAI`,
        nome: 'Pastilha Freio Bairro',
        aplicacoes: 'Corolla Cross IA',
        precoUn: 30_000,
        cmUnidade: 'CX',
        cmQtd: 4,
        precoCm: 112_000,
        estoque: 40,
      },
      { id: prodCidadeId, sku: `${TAG}-CID`, nome: 'Vela Ignição Cidade', aplicacoes: 'Onix Turbo IA', precoUn: 25_000, estoque: 30 },
      { id: prodUfId, sku: `${TAG}-UF`, nome: 'Amortecedor Regional UF', aplicacoes: 'Strada IA', precoUn: 20_000, estoque: 25 },
      { id: prodSemEstoqueId, sku: `${TAG}-Z0`, nome: 'Item Zerado Estoque', aplicacoes: 'Sem Estoque IA', precoUn: 15_000, estoque: 0 },
    ];

    for (const pr of produtosSeed) {
      await admin.query(
        `insert into core.produto (id, tenant_id, sku, nome, unidade, ativo, caixa_master_unidade, caixa_master_quantidade)
         values ($1, $2, $3, $4, 'UN', true, $5, $6)`,
        [pr.id, A.tenantId, pr.sku, pr.nome, pr.cmUnidade ?? null, pr.cmQtd ?? null],
      );
      await admin.query(
        `insert into catalogo.produto_conteudo (id, tenant_id, produto_id, aplicacoes)
         values ($1, $2, $3, $4)`,
        [randomUUID(), A.tenantId, pr.id, pr.aplicacoes],
      );
      await admin.query(
        `insert into catalogo.tabela_preco_item (id, tenant_id, tabela_preco_id, produto_id, unidade, filial_id, preco_cents)
         values ($1, $2, $3, $4, 'UN', $5, $6)`,
        [randomUUID(), A.tenantId, tabelaId, pr.id, filialPadrao, pr.precoUn],
      );
      if (pr.cmUnidade && pr.precoCm) {
        await admin.query(
          `insert into catalogo.tabela_preco_item (id, tenant_id, tabela_preco_id, produto_id, unidade, filial_id, preco_cents)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), A.tenantId, tabelaId, pr.id, pr.cmUnidade, filialPadrao, pr.precoCm],
        );
      }
      await admin.query(
        `insert into catalogo.estoque_saldo (id, tenant_id, deposito_id, produto_id, quantidade)
         values ($1, $2, $3, $4, $5)`,
        [randomUUID(), A.tenantId, depositoId, pr.id, pr.estoque],
      );
    }

    await admin.query(
      `insert into catalogo.produto_relacao (id, tenant_id, produto_id, relacionado_id, tipo, ordem)
       values ($1, $2, $3, $4, 'complementar', 1), ($5, $2, $3, $6, 'complementar', 2)`,
      [randomUUID(), A.tenantId, prodCarrinhoId, prodCidadeId, randomUUID(), prodSemEstoqueId],
    );

    // 3) Clientes para a cascata bairro+cidade (>=3) → cidade → uf/filial
    const bairroUnico = `Bairro_${TAG}`;
    const bairroPequeno = `Flores_${TAG}`;
    const cidadePrincipal = `Manaus_${TAG}`;
    const cidadeIsolada = `Parintins_${TAG}`;

    const inserirCliente = async (c: {
      id: string;
      nome: string;
      bairro: string;
      cidade: string;
      uf: string;
      porte?: 'MEI' | 'ME' | 'EPP' | 'DEMAIS';
      canal?: string;
      segmento?: string;
      formas?: string[] | null;
      prazoMax?: number | null;
      naTabela?: boolean;
    }) => {
      await admin.query(
        `insert into core.cliente (
           id, tenant_id, razao_social, nome_fantasia, bairro, cidade, uf, porte, canal, segmento,
           filial_id, formas_pagamento, prazo_medio_max_dias, ativo
         ) values ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)`,
        [
          c.id,
          A.tenantId,
          c.nome,
          c.bairro,
          c.cidade,
          c.uf,
          c.porte ?? 'EPP',
          c.canal ?? 'OFICINA',
          c.segmento ?? 'AUTOPECAS',
          filialPadrao,
          c.formas ?? null,
          c.prazoMax ?? null,
        ],
      );
      if (c.naTabela) {
        await admin.query(
          `insert into catalogo.cliente_tabela_preco (id, tenant_id, cliente_id, tabela_preco_id)
           values ($1, $2, $3, $4)`,
          [randomUUID(), A.tenantId, c.id, tabelaId],
        );
      }
    };

    await inserirCliente({
      id: cliBairroAlvoId,
      nome: `Oficina Alvo Bairro ${TAG}`,
      bairro: bairroUnico,
      cidade: cidadePrincipal,
      uf: 'AM',
      formas: [codBol],
      prazoMax: 60,
      naTabela: true,
    });
    await inserirCliente({
      id: cliCidadeAlvoId,
      nome: `Oficina Alvo Cidade ${TAG}`,
      bairro: bairroPequeno,
      cidade: cidadePrincipal,
      uf: 'AM',
      naTabela: true,
    });
    await inserirCliente({
      id: cliUfAlvoId,
      nome: `Oficina Alvo UF ${TAG}`,
      bairro: `Centro_${TAG}`,
      cidade: cidadeIsolada,
      uf: 'AM',
      naTabela: true,
    });
    await inserirCliente({
      id: cliHistoricoId,
      nome: `Oficina Com Historico ${TAG}`,
      bairro: `Hist_${TAG}`,
      cidade: cidadePrincipal,
      uf: 'AM',
      naTabela: true,
    });

    // Financeiro + NCC + título vencido no cliente alvo de bairro
    await admin.query(
      `insert into core.cliente_financeiro (
         id, tenant_id, cliente_id, limite_cents, saldo_aberto_cents, credito_disponivel_cents, credito_devolucao_cents, bloqueado
       ) values ($1, $2, $3, 500000, 100000, null, 50000, false)`,
      [randomUUID(), A.tenantId, cliBairroAlvoId],
    );
    await admin.query(
      `insert into core.titulo (
         id, tenant_id, cliente_id, documento, emissao, vencimento, valor_cents, saldo_cents, situacao
       ) values ($1, $2, $3, $4, current_date - 40, current_date - 10, 25000, 25000, 'aberto')`,
      [randomUUID(), A.tenantId, cliBairroAlvoId, `${TAG}-TIT-1`],
    );

    // 3 vizinhos no mesmo bairro+cidade (habilita nível 1 bairro+cidade >= 3)
    for (let i = 0; i < vizBairroIds.length; i++) {
      await inserirCliente({
        id: vizBairroIds[i]!,
        nome: `Vizinho Sigiloso Bairro ${i + 1} ${TAG}`,
        bairro: bairroUnico,
        cidade: cidadePrincipal,
        uf: 'AM',
      });
      await inserirPedido({
        clienteId: vizBairroIds[i]!,
        produtoId: prodBairroId,
        quantidade: 2,
        precoUnitCents: 30_000,
        totalCents: 140_000,
        diasAtras: 20,
      });
    }
    // Pedido cancelado (deve ser ignorado) e pedido antigo > 180d (deve ser ignorado)
    await inserirPedido({
      clienteId: vizBairroIds[0]!,
      produtoId: prodUfId,
      quantidade: 10,
      precoUnitCents: 20_000,
      totalCents: 999_999,
      status: 'cancelled',
      diasAtras: 5,
    });
    await inserirPedido({
      clienteId: vizBairroIds[1]!,
      produtoId: prodUfId,
      quantidade: 10,
      precoUnitCents: 20_000,
      totalCents: 999_999,
      diasAtras: 220,
    });

    // Apenas 2 vizinhos em bairroPequeno (< 3 → força fallback para cidade!)
    for (let i = 0; i < vizFloresIds.length; i++) {
      await inserirCliente({
        id: vizFloresIds[i]!,
        nome: `Vizinho Flores ${i + 1} ${TAG}`,
        bairro: bairroPequeno,
        cidade: cidadePrincipal,
        uf: 'AM',
      });
      await inserirPedido({
        clienteId: vizFloresIds[i]!,
        produtoId: prodCidadeId,
        quantidade: 3,
        precoUnitCents: 25_000,
        totalCents: 120_000,
        diasAtras: 10,
      });
    }

    // 1 vizinho em outra cidade do AM (para fallback UF/filial)
    await inserirCliente({
      id: vizUfId,
      nome: `Vizinho Interior AM ${TAG}`,
      bairro: `Orla_${TAG}`,
      cidade: `Itacoatiara_${TAG}`,
      uf: 'AM',
    });
    await inserirPedido({
      clienteId: vizUfId,
      produtoId: prodUfId,
      quantidade: 4,
      precoUnitCents: 20_000,
      totalCents: 160_000,
      diasAtras: 12,
    });

    // Pedido histórico do próprio cliHistoricoId
    await inserirPedido({
      clienteId: cliHistoricoId,
      produtoId: prodCidadeId,
      quantidade: 2,
      precoUnitCents: 25_000,
      totalCents: 180_000,
      diasAtras: 25,
    });
  });

  afterAll(async () => {
    if (admin) await limpar();
    await admin?.end();
    await pool?.end();
  });

  it('executa todas as queries de ferramentas.ts contra o schema real (crédito+NCC, títulos, aplicacoes, estoque.quantidade, prazo.descricao/valor_minimo/percentual_ajuste)', async () => {
    await bancoApp.comTenant(A.tenantId, async (db) => {
      const carteira = new Set([cliBairroAlvoId, cliHistoricoId]);

      // 1) buscarClientesCarteira + buscarClientePorIdCarteira
      const lista = await fonteDadosFerramentasIaNoBanco.buscarClientesCarteira(db, carteira, TAG, 10);
      expect(lista.some((c) => c.id === cliBairroAlvoId)).toBe(true);

      const cli = await buscarClientePorIdCarteira(db, carteira, cliBairroAlvoId);
      expect(cli).not.toBeNull();
      expect(cli!.limite_disponivel_cents).toBe(450_000); // 500_000 - 100_000 + 50_000 (NCC)
      expect(cli!.inadimplente).toBe(true); // título vencido em aberto em core.titulo
      expect(cli!.bairro).toBe(`Bairro_${TAG}`);
      expect(cli!.cidade).toBe(`Manaus_${TAG}`);
      expect(cli!.uf).toBe('AM');
      expect(cli!.porte).toBe('EPP');
      expect(cli!.canal).toBe('OFICINA');
      expect(cli!.segmento).toBe('AUTOPECAS');
      expect(cli!.prazo_medio_max_dias).toBe(60);

      // Cliente fora da carteira retorna null
      const fora = await buscarClientePorIdCarteira(db, carteira, cliUfAlvoId);
      expect(fora).toBeNull();

      // 2) lerHistoricoComprasCliente
      const hist = await fonteDadosFerramentasIaNoBanco.lerHistoricoComprasCliente(db, cliHistoricoId, 5);
      expect(hist.total_pedidos).toBe(1);
      expect(hist.ticket_medio_cents).toBe(180_000);
      expect(hist.top_produtos[0]!.product_id).toBe(prodCidadeId);

      // 3) buscarProdutosCatalogo (busca por catalogo.produto_conteudo.aplicacoes + estoque_saldo.quantidade + Caixa Master)
      const usuario = { id: A.usuarios.vendedor1, tenant_id: A.tenantId, perfil: 'vendedor', modulos: ['core', 'catalogo', 'vendedor'] } as const;
      const agora = () => new Date();
      const tx = transacaoTenant(db, {
        manifestos: MODULOS_API.map((m) => m.manifesto), modulo: 'vendedor', tenantId: A.tenantId,
        usuarioId: usuario.id, requestId: TAG, agora, usuario, consultas: registroDeConsultas(MODULOS_API),
      });
      const ctx = { usuario, agora, fuso: () => 'America/Manaus', parametros: () => ({}) } as unknown as ContextoBase;
      const resultados = await fonteDadosFerramentasIaNoBanco.buscarProdutosCatalogo(ctx, db, tx, cli!, [
        { consulta: 'Corolla Cross IA', somente_com_estoque: true, limite: 10 },
        { consulta: `${TAG}-CAR` }, { consulta: `${TAG}-Z0`, somente_com_estoque: true },
      ], [], precoOrcamentoIa);
      expect(resultados[0]!.situacao).toBe('conferir');
      expect(resultados[1]!.situacao).toBe('confirmada');
      expect(resultados[2]!.situacao).toBe('ausente');
      const porAplicacao = resultados[0]!.produtos;
      expect(porAplicacao).toHaveLength(1);
      expect(porAplicacao[0]!.product_id).toBe(prodBairroId);
      expect(porAplicacao[0]!.aplicacao).toBe('Corolla Cross IA');
      expect(porAplicacao[0]!.preco_unitario_cents).toBe(30_000);
      expect(porAplicacao[0]!.preco_caixa_master_cents).toBe(112_000);
      expect(porAplicacao[0]!.estoque_disponivel_base).toBe(40);
      // RN-CORE-18: zero custo/margem
      expect(Object.keys(porAplicacao[0]!)).not.toContain('custo_cents');
      expect(Object.keys(porAplicacao[0]!)).not.toContain('margem');

      // 4) buscarProdutosPorIds e sugerirCrossSellEMix
      const porIds = await fonteDadosFerramentasIaNoBanco.buscarProdutosPorIds(db, cli!, [prodCarrinhoId, prodBairroId]);
      expect(porIds).toHaveLength(2);

      const cross = await fonteDadosFerramentasIaNoBanco.sugerirCrossSellEMix(db, cli!, 'cross_sell_ultima_compra', [prodCarrinhoId]);
      expect(cross.map((p) => p.product_id)).toEqual([prodCidadeId]);
      expect(await fonteDadosFerramentasIaNoBanco.sugerirCrossSellEMix(db, cli!, 'cross_sell_ultima_compra', [])).toEqual([]);
      expect(await fonteDadosFerramentasIaNoBanco.sugerirCrossSellEMix(db, cli!, 'cross_sell_ultima_compra', [prodUfId])).toEqual([]);
      expect((await fonteDadosFerramentasIaNoBanco.sugerirCrossSellEMix(db, cli!, 'mix_valor_alvo', [])).length).toBeGreaterThan(1);

      // 5) buscarPagamentoPadrao e resolverPagamentoParaCliente (RN-VEN-24/25)
      const padrao = await fonteDadosFerramentasIaNoBanco.buscarPagamentoPadrao(db);
      expect(padrao.forma_pagamento_id).not.toBeNull();
      expect(padrao.prazo_pagamento_nome).not.toBeNull();

      const pagValido = await resolverPagamentoParaCliente(db, cli!, {
        forma_pagamento_id: formaBolId,
        prazo_pagamento_id: prazo3060Id,
      });
      expect(pagValido.forma_pagamento_nome).toBe('Boleto IA');
      expect(pagValido.prazo_pagamento_nome).toBe('Boleto 30/60 IA');
      expect(pagValido.prazo_valor_minimo_cents).toBe(100_000);
      expect(pagValido.prazo_percentual_ajuste).toBe(0);

      // RN-VEN-25: forma não aceita pelo cliente (só aceita codBol) → 422
      await expect(
        resolverPagamentoParaCliente(db, cli!, { forma_pagamento_id: formaPixId, prazo_pagamento_id: prazoPixId }),
      ).rejects.toMatchObject({ status: 422, codigo: 'RN-VEN-25' });

      // RN-VEN-25: prazo 90 dias > teto 60 dias do cliente → 422
      await expect(
        resolverPagamentoParaCliente(db, cli!, { forma_pagamento_id: formaBolId, prazo_pagamento_id: prazo90Id }),
      ).rejects.toMatchObject({ status: 422, codigo: 'RN-VEN-25' });

      // RN-VEN-24: prazo de outra forma → 422
      await expect(
        resolverPagamentoParaCliente(db, cli!, { forma_pagamento_id: formaBolId, prazo_pagamento_id: prazoPixId }),
      ).rejects.toMatchObject({ status: 422, codigo: 'RN-VEN-24' });
    });
  });

  it('cold_start_bairro_cidade_uf: cascata geográfica LGPD (1º bairro+cidade >= 3 → 2º cidade → 3º uf/filial) sem PII e ignorando cancelados/>180d', async () => {
    await bancoApp.comTenant(A.tenantId, async (db) => {
      const cliBairro = (await buscarClientePorIdCarteira(db, 'tenant', cliBairroAlvoId))!;
      const cliCidade = (await buscarClientePorIdCarteira(db, 'tenant', cliCidadeAlvoId))!;
      const cliUf = (await buscarClientePorIdCarteira(db, 'tenant', cliUfAlvoId))!;

      // 1º nível: bairro+cidade com 3 vizinhos distintos → perfil_bairro_cidade
      const mixBairro = await sugerir_mix_perfil_regiao(db, cliBairro, [prodCarrinhoId], 20);
      expect(mixBairro.fonte_mix).toBe('perfil_bairro_cidade');
      expect(mixBairro.escopo_geografico_usado).toBe('bairro_cidade');
      expect(mixBairro.clientes_no_perfil).toBe(3);
      // Ticket médio apenas dos 3 pedidos válidos (R$ 1.400), ignorando cancelado e > 180d (R$ 9.999,99)
      expect(mixBairro.ticket_medio_perfil_regiao_cents).toBe(140_000);
      expect(mixBairro.candidatos_perfil_regiao[0]!.product_id).toBe(prodBairroId);
      // ZERO PII nos candidatos
      expect(JSON.stringify(mixBairro)).not.toContain('Vizinho Sigiloso');
      // Item sem estoque (prodSemEstoqueId) e item excluído (prodCarrinhoId) não entram
      expect(mixBairro.candidatos_catalogo_filial.map((c) => c.product_id)).not.toContain(prodSemEstoqueId);
      expect(mixBairro.candidatos_catalogo_filial.map((c) => c.product_id)).not.toContain(prodCarrinhoId);

      // 2º nível: bairro com apenas 2 vizinhos (< 3) → fallback LGPD para perfil_cidade
      const mixCidade = await sugerir_mix_perfil_regiao(db, cliCidade, [prodCarrinhoId], 20);
      expect(mixCidade.fonte_mix).toBe('perfil_cidade');
      expect(mixCidade.escopo_geografico_usado).toBe('cidade');
      expect(mixCidade.clientes_no_perfil).toBeGreaterThanOrEqual(5);

      // 3º nível: cidade isolada sem vizinhos → fallback para perfil_uf_filial
      const mixUf = await sugerir_mix_perfil_regiao(db, cliUf, [prodCarrinhoId], 20);
      expect(mixUf.fonte_mix).toBe('perfil_uf_filial');
      expect(mixUf.escopo_geografico_usado).toBe('uf_filial');
      expect(mixUf.candidatos_perfil_regiao.length).toBeGreaterThan(0);
    });
  });

  it.each(['sugerir-itens-ia', 'gerar-ia', 'ultima-cota-usuario', 'ultima-cota-empresa'] as const)(
    'POST /v1/vendedor/orcamentos × Postgres real (%s) — preço da caixa, cota e telemetria',
    async (caso) => {
      const emParalelo = caso === 'ultima-cota-usuario' || caso === 'ultima-cota-empresa';
      const eventos: string[] = [];
      const segundoUsuario = caso === 'ultima-cota-empresa' ? A.usuarios.vendedor2 : A.usuarios.vendedor1;
      // A fixture pode conter gerações do mês. Conte o saldo real a partir deste caso.
      const inicial = await bancoApp.comTenant(A.tenantId, async (db) => {
        const primeiro = await fonteExecucaoIaNoBanco.obterContexto(db, A.usuarios.vendedor1);
        const segundo = await fonteExecucaoIaNoBanco.obterContexto(db, segundoUsuario);
        return {
          empresa: primeiro.empresa.uso_empresa_mes,
          usuarios: new Map<string, number>([
            [A.usuarios.vendedor1, primeiro.usuario.uso_usuario_mes],
            [segundoUsuario, segundo.usuario.uso_usuario_mes],
          ]),
        };
      });
      let turnos = 0;
      // Ambas as requisições devem ter autorizado a mesma última vaga antes da primeira conclusão.
      let liberar!: () => void;
      const ambasNoProvedor = new Promise<void>((resolve) => { liberar = resolve; });
      const cifrada = cifrarChaveProvedorIa(CHAVES_TESTE, {
        provedor: 'claude',
        configId: CONFIG_CLAUDE_ID,
        chaveApi: 'sk-ant-api03-chave-teste-db',
      });

      const adaptadorMock: AdaptadorProvedorIa = {
        provedor: 'claude',
        async testarConexao({ modelo }) {
          return { ok: true, modelo_testado: modelo, latencia_ms: 5, mensagem: 'ok' };
        },
        async executarTurno() {
          turnos++;
          if (emParalelo) {
            if (turnos === 2) liberar();
            await ambasNoProvedor;
          }
          if (caso !== 'sugerir-itens-ia') {
            return {
              texto: '', chamadas: [{ id: 'db_busca', nome: 'buscar_produtos_catalogo', argumentos: {
                cliente_id: cliBairroAlvoId,
                pecas: [
                  { consulta: TAG + '-CAR', codigo: TAG + '-CAR', tipo_codigo: 'sku', quantidade: 2, unidade: 'UN' },
                  { consulta: TAG + '-BAI', codigo: TAG + '-BAI', tipo_codigo: 'sku', quantidade: 1, unidade: 'CX' },
                ],
              } }],
              uso: { tokens_entrada: 350, tokens_cache_leitura: 0, tokens_saida: 60 },
            };
          }
          return {
            texto: '',
            chamadas: [
              {
                id: 'db_c1',
                nome: 'selecionar_itens_sugestao',
                argumentos: {
                  itens: [{ product_id: prodBairroId, unidade: 'UN', quantidade: 1, justificativa_curta: 'Alto giro no bairro' }],
                },
              },
            ],
            uso: { tokens_entrada: 320, tokens_cache_leitura: 0, tokens_saida: 60 },
          };
        },
        async gerarResumoExecutivo() {
          return { resumoMarkdown: '', uso: { tokens_entrada: 0, tokens_cache_leitura: 0, tokens_saida: 0 } };
        },
      };

      const app = createApp({
        modulos: MODULOS_API.filter((m) => ['core', 'catalogo', 'vendedor'].includes(m.manifesto.id)),
        banco: bancoApp,
        licencas: async () => ({
          ativosNoTenant: ['core', 'catalogo', 'vendedor'] as ModuloId[],
          doPerfil: ['core', 'catalogo', 'vendedor'] as ModuloId[],
          removidosDoUsuario: [] as ModuloId[],
          parametros: { vendedor: { pedido_minimo_cents: 100_000, credito_excedido_acao: 'aprovacao' } },
        }),
        autenticar: async (cabecalhos) => ({
          id: cabecalhos.authorization === 'Bearer segundo' ? segundoUsuario : A.usuarios.vendedor1,
          tenant_id: A.tenantId,
          perfil: 'vendedor',
          cargo: 'vendedor',
        }),
        carteira: async () => new Set([cliBairroAlvoId]),
        chavesIa: CHAVES_TESTE,
        adaptadoresIa: {
          claude: adaptadorMock,
          chatgpt: { ...adaptadorMock, provedor: 'chatgpt' },
          gemini: { ...adaptadorMock, provedor: 'gemini' },
        },
        fonteExecucaoIa: {
          ...fonteExecucaoIaNoBanco,
          async registrarTelemetria(db, t) {
            await fonteExecucaoIaNoBanco.registrarTelemetria(db, t);
            eventos.push(t.id);
            telemetriasCriadas.push(t.id);
          },
          async obterContexto(db, usuarioId) {
            const atual = await fonteExecucaoIaNoBanco.obterContexto(db, usuarioId);
            return {
              ...atual,
              provedor_ativo: {
                id: CONFIG_CLAUDE_ID,
                provedor: 'claude',
                modelo_padrao: 'claude-haiku-5-5',
                modelo_complexo: 'claude-sonnet-5-5',
                modelo_customizado_id: null,
                chave_api_cifrada_b64: cifrada.cifrado.toString('base64'),
                chave_api_iv_b64: cifrada.iv.toString('base64'),
                chave_api_tag_b64: cifrada.tag.toString('base64'),
                chave_versao: cifrada.versao,
              },
              empresa: {
                ...atual.empresa,
                cota_mensal_empresa: caso === 'ultima-cota-empresa' ? inicial.empresa + 1 : atual.empresa.cota_mensal_empresa,
              },
              usuario: {
                ...atual.usuario,
                cota_mensal: caso === 'ultima-cota-usuario' ? inicial.usuarios.get(usuarioId)! + 1 : atual.usuario.cota_mensal,
              },
            };
          },
        },
        // Usa fonteDadosFerramentasIaNoBanco (100% SQL real no Postgres!)
      });

      try {
        if (caso !== 'sugerir-itens-ia') {
          const gerar = (token: string) => app.inject({
            method: 'POST', url: '/v1/vendedor/orcamentos/gerar-ia', headers: { authorization: 'Bearer ' + token },
            payload: { cliente_id: cliBairroAlvoId, forma_pagamento_id: formaBolId, prazo_pagamento_id: prazo3060Id,
              origem_app: 'campo', canal: 'texto', solicitacao: '2 un SKU ' + TAG + '-CAR\n1 cx SKU ' + TAG + '-BAI' },
          });
          // Se uma chamada falhar antes do provedor, a outra deve conseguir terminar também.
          const respostas = await Promise.all((emParalelo ? ['primeiro', 'segundo'] : ['primeiro']).map(async (token) => {
            try { return await gerar(token); } finally { liberar(); }
          }));
          expect(turnos).toBe(respostas.length);
          expect(respostas.map((r) => r.statusCode).sort(), respostas.map((r) => r.body).join(' ')).toEqual(emParalelo ? [200, 429] : [200]);
          const indiceAceito = respostas.findIndex((r) => r.statusCode === 200);
          const aceito = respostas[indiceAceito]!.json();
          expect(aceito.total_cents).toBe(132_000);
          expect(aceito.itens).toMatchObject([
            { product_id: prodCarrinhoId, quantidade: 2, unidade: 'UN', subtotal_cents: 20_000 },
            { product_id: prodBairroId, quantidade: 1, unidade: 'CX', quantidade_base: 4, subtotal_cents: 112_000 },
          ]);
          if (emParalelo) {
            const negado = respostas.find((r) => r.statusCode === 429)!.json();
            expect(negado.codigo).toBe(caso === 'ultima-cota-usuario' ? 'IA_COTA_USUARIO_ATINGIDA' : 'IA_COTA_EMPRESA_ATINGIDA');
          }
          const gravados = await admin.query<{ id: string; usuario_id: string; resultado: string; tokens_entrada: number }>(
            'select id, usuario_id, resultado, tokens_entrada from plataforma.ia_telemetria_execucao where id = any($1::uuid[]) order by resultado',
            [eventos],
          );
          const usuarios = emParalelo ? [A.usuarios.vendedor1, segundoUsuario] : [A.usuarios.vendedor1];
          expect(gravados.rows.map((r) => r.usuario_id).sort()).toEqual([...usuarios].sort());
          const vencedor = gravados.rows.find((r) => r.resultado === 'rascunho_gerado')!;
          expect(vencedor.id).toBe(aceito.telemetria_id);
          expect(vencedor.usuario_id).toBe(usuarios[indiceAceito]);
          expect(aceito.cota_usuario.usado_mes).toBe(inicial.usuarios.get(vencedor.usuario_id)! + 1);
          expect(gravados.rows.map(({ resultado, tokens_entrada }) => ({ resultado, tokens_entrada }))).toEqual([
            ...(emParalelo ? [{ resultado: 'bloqueado_regra', tokens_entrada: 350 }] : []),
            { resultado: 'rascunho_gerado', tokens_entrada: 350 },
          ]);
          return;
        }
        const res = await app.inject({
          method: 'POST',
          url: '/v1/vendedor/orcamentos/sugerir-itens-ia',
          headers: { authorization: 'Bearer tok' },
          payload: {
            cliente_id: cliBairroAlvoId,
            forma_pagamento_id: formaBolId,
            prazo_pagamento_id: prazo3060Id,
            itens_atuais: [{ product_id: prodCarrinhoId, unidade: 'UN', quantidade: 1 }], // R$ 100
            origem_app: 'campo',
          },
        });

        expect(res.statusCode, res.body).toBe(200);
        const body = res.json();

        expect(body.itens.map((i: { product_id: string }) => i.product_id)).not.toContain(prodCarrinhoId);
        expect(body.resumo.subtotal_carrinho_atual_cents).toBe(10_000);
        expect(body.resumo.piso_minimo_cents).toBe(100_000);
        expect(body.resumo.piso_estrito_acima_minimo_cents).toBe(125_000);
        expect(body.resumo.total_projetado_cents).toBeGreaterThan(100_000);
        expect(body.resumo.total_projetado_cents).toBeGreaterThanOrEqual(125_000);
        expect(body.resumo.fonte_mix).toBe('perfil_bairro_cidade');

        // Confere linha gravada realmente em plataforma.ia_telemetria_execucao (CHECKs da 0128!)
        const tel = await admin.query<{ atalho_utilizado: string; intencao_principal: string; resultado: string }>(
          `select atalho_utilizado, intencao_principal, resultado
             from plataforma.ia_telemetria_execucao
            where id = $1`,
          [body.telemetria_id],
        );
        expect(tel.rows).toEqual([
          { atalho_utilizado: 'mix_valor_alvo', intencao_principal: 'mix_valor_alvo', resultado: 'rascunho_gerado' },
        ]);
      } finally {
        await app.close();
      }
    },
  );
});
