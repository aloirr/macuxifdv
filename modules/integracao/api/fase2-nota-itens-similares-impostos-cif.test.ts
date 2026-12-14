/**
 * Testes da Fase 2 (T-0244, T-0245, T-0246, T-0247) no módulo Integração:
 * - T-0244: `NotaPayload.itens` (`nota_itens`) no Hub e tradução Modo 2 (`itens` e `nota_itens`);
 * - T-0245: `ProdutoPayload.similares[]` e previsão de chegada (`previsao_chegada_em`, `oc_numero`, `oc_quantidade_escala4`) em `EstoquePayload` + Modo 2;
 * - T-0246: `POST /integracao/v1/pedidos/simular-impostos` + função pura `simularImpostosPorForaHub` em centavos inteiros;
 * - T-0247: `minimo_cif_cents`, `minimo_faturamento_cents`, `modalidade_frete_padrao` em `FilialPayload` + Modo 2.
 * Tudo 100% aditivo e retrocompatível com payloads antigos da v1.
 */
import { describe, expect, it } from 'vitest';
import {
  EstoquePayload,
  FilialPayload,
  NotaPayload,
  ProdutoPayload,
  SimularImpostosEntrada,
  SimularImpostosResposta,
} from '../contracts';
import { simularImpostosPorForaHub, traduzirRegistroErpRestParaHub } from '../domain';
import manifest from '../manifest';
import { consumidorLoteConcluido } from './aplicar-lote';
import { simularImpostosPedido } from './rotas-pedidos';

const AGORA = '2026-12-06T02:00:00.000Z';

describe('Fase 2 — Contratos aditivos e tradução Modo 2 (T-0244..T-0247)', () => {
  it('T-0244: NotaPayload aceita itens[] e mantém retrocompatibilidade sem itens', () => {
    const base = {
      external_id: 'NF-004812',
      ativo: true,
      alterado_em: AGORA,
      cliente_external_id: 'CLI-1042',
      tipo: 'faturamento' as const,
      numero: '004812',
      serie: '1',
      emitida_em: AGORA,
      total_cents: 462_000,
    };
    expect(NotaPayload.parse(base).itens).toBeUndefined();

    const comItens = NotaPayload.parse({
      ...base,
      itens: [
        {
          sequencia: 1,
          produto_external_id: 'PAST-4410',
          produto_codigo: 'PAST-4410',
          produto_nome: 'Pastilha Freio Diant. Cerâmica',
          unidade: 'JG',
          fator: 1,
          quantidade: 12,
          preco_unitario_cents: 11_850,
          total_cents: 142_200,
        },
      ],
    });
    expect(comItens.itens).toHaveLength(1);
    expect(comItens.itens?.[0]?.produto_codigo).toBe('PAST-4410');

    // Modo 2 traduz `nota_itens` (alias) para `itens`
    const trad = traduzirRegistroErpRestParaHub(
      'notas-fiscais',
      {
        id: 'NF-004812',
        cliente_id: 'CLI-1042',
        numero: '004812',
        total_cents: 462_000,
        emitida_em: AGORA,
        nota_itens: [
          {
            sequencia: 1,
            produto_id: 'PAST-4410',
            codigo: 'PAST-4410',
            descricao: 'Pastilha Freio Diant. Cerâmica',
            unidade: 'JG',
            quantidade: 12,
            valor_unitario_cents: 11_850,
            valor_total_cents: 142_200,
          },
        ],
      },
      AGORA,
    );
    expect(trad).toHaveLength(1);
    const parsed = NotaPayload.parse(trad[0]!.registro);
    expect(parsed.itens?.[0]?.total_cents).toBe(142_200);
  });

  it('T-0245: ProdutoPayload aceita similares[] e EstoquePayload aceita previsão de chegada (OC)', () => {
    const prod = ProdutoPayload.parse({
      external_id: 'FIL-0192',
      ativo: true,
      alterado_em: AGORA,
      sku: 'FIL-0192',
      nome: 'Filtro Óleo Blindado 1.0/1.6',
      unidade: 'UN',
      similares: [
        'FIL-0195',
        { produto_external_id: 'FIL-0201', ordem: 2, motivo: 'Substituto direto Mahle' },
      ],
    });
    expect(prod.similares).toHaveLength(2);

    const est = EstoquePayload.parse({
      external_id: 'EST-01-FIL0192',
      ativo: true,
      alterado_em: AGORA,
      deposito_external_id: 'DEP-01',
      produto_external_id: 'FIL-0192',
      saldo: 0,
      previsao_chegada_em: '2026-12-12',
      oc_numero: 'OC-918',
      oc_quantidade_escala4: 4_000_000,
    });
    expect(est.previsao_chegada_em).toBe('2026-12-12');
    expect(est.oc_numero).toBe('OC-918');
    expect(est.oc_quantidade_escala4).toBe(4_000_000);

    // Modo 2 converte oc_quantidade decimal para escala 10^4
    const tradEst = traduzirRegistroErpRestParaHub(
      'estoque',
      {
        id: 'EST-01-FIL0192',
        deposito_id: 'DEP-01',
        produto_id: 'FIL-0192',
        saldo: 0,
        previsao_chegada_em: '2026-12-12',
        oc_numero: 'OC-918',
        oc_quantidade: 400,
      },
      AGORA,
    );
    const estTrad = EstoquePayload.parse(tradEst[0]!.registro);
    expect(estTrad.oc_quantidade_escala4).toBe(4_000_000);
  });

  it('T-0246: simularImpostosPorForaHub e rota simularImpostosPedido calculam ST, IPI e SUFRAMA em centavos inteiros', async () => {
    const entrada = SimularImpostosEntrada.parse({
      cliente_external_id: 'CLI-1042',
      filial_external_id: 'FIL-01',
      uf_destino: 'AM',
      suframa_habilitado: true,
      itens: [
        {
          sequencia: 1,
          produto_external_id: 'PAST-4410',
          quantidade: 10,
          preco_unitario_cents: 11_850,
          desconto_cents: 0,
          aliquota_icms_st_bps: 800, // 8,00%
          aliquota_ipi_bps: 300, // 3,00%
          desconto_suframa_bps: 700, // 7,00%
        },
      ],
    });

    const res = simularImpostosPorForaHub(entrada, 'local');
    expect(SimularImpostosResposta.parse(res)).toEqual({
      origem: 'local',
      subtotal_cents: 118_500,
      v_icms_st_cents: 9_480,
      v_ipi_cents: 3_555,
      v_desconto_suframa_cents: 8_295,
      total_com_impostos_cents: 123_240,
      itens: [
        {
          sequencia: 1,
          produto_external_id: 'PAST-4410',
          subtotal_cents: 118_500,
          v_icms_st_cents: 9_480,
          v_ipi_cents: 3_555,
          v_desconto_suframa_cents: 8_295,
          total_com_impostos_cents: 123_240,
        },
      ],
    });

    // Sem SUFRAMA habilitado: desconto SUFRAMA = 0
    const semSuframa = simularImpostosPorForaHub({ ...entrada, suframa_habilitado: false }, 'local');
    expect(semSuframa.v_desconto_suframa_cents).toBe(0);
    expect(semSuframa.total_com_impostos_cents).toBe(118_500 + 9_480 + 3_555);

    // Rota HTTP valida escopo e retorna a mesma resposta canônica
    const viaRota = await simularImpostosPedido({
      tenantId: 't-1',
      conector: { id: 'c-1', identificador: 'con-1', recebe_pedidos: true, escopos: ['integracao.v1'] },
      corpo: entrada,
    } as unknown as Parameters<typeof simularImpostosPedido>[0]);
    expect(viaRota.total_com_impostos_cents).toBe(123_240);
  });

  it('T-0247: FilialPayload e tradução Modo 2 preservam minimo_cif_cents, minimo_faturamento_cents e modalidade_frete_padrao', () => {
    const trad = traduzirRegistroErpRestParaHub(
      'filiais',
      {
        id: 'FIL-01',
        codigo: '01',
        nome: 'Matriz Manaus',
        cnpj: '11222333000181',
        logradouro: 'Av. Torquato Tapajós',
        numero: '4820',
        bairro: 'Flores',
        cidade: 'Manaus',
        uf: 'AM',
        cep: '69058830',
        minimo_cif_cents: 250_000,
        minimo_faturamento_cents: 50_000,
        modalidade_frete_padrao: 'cif',
      },
      AGORA,
    );
    const parsed = FilialPayload.parse(trad[0]!.registro);
    expect(parsed.minimo_cif_cents).toBe(250_000);
    expect(parsed.minimo_faturamento_cents).toBe(50_000);
    expect(parsed.modalidade_frete_padrao).toBe('cif');
  });

  it('1D-07: integracao declara e consome integracao.lote.concluido@1 para marcar publicado_em na outbox', async () => {
    expect(manifest.consome).toContain('integracao.lote.concluido@1');
    expect(consumidorLoteConcluido.evento.nome).toBe('integracao.lote.concluido@1');
    await expect(
      consumidorLoteConcluido.executar(
        {
          lote_id: '00000000-0000-4000-8000-000000000001',
          entidade: 'produto',
          modo: 'delta',
          status: 'concluido',
          recebidas: 1,
          com_erro: 0,
          concluido_em: AGORA,
        },
        {} as never,
      ),
    ).resolves.toBeUndefined();
  });
});
