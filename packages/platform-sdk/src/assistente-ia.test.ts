import { describe, expect, it } from 'vitest';
import {
  ATALHOS_RAPIDOS_IA,
  CATALOGO_PROVEDORES_IA,
  DEFINICOES_ATALHOS_IA,
  FONTES_MIX_SUGESTAO_IA,
  GerarOrcamentoIaEntradaSchema,
  HKDF_IA_PROVEDOR_CHAVE_API,
  HOSTS_OFICIAIS_IA,
  ItemAtualPedidoIaSchema,
  ItemRascunhoIaSchema,
  PERIODOS_MONITORAMENTO_IA,
  ROTA_VENDEDOR_IA_SUGERIR_ITENS,
  SalvarProvedorIaEntradaSchema,
  SugerirItensIaEntradaSchema,
  SugerirItensIaRespostaSchema,
  calcularCustoEstimadoMicroUsd,
  classificarIntencaoIa,
  mascararPrefixoChaveIa,
  montarAadProvedorIa,
  sanitizarTermosTecnicosIa,
} from './assistente-ia';

describe('Assistente IA — Contratos, LGPD, Custos e Catálogo Oficial (ADR 0090)', () => {
  it('RN-IA-01: define exatamente os 3 provedores oficiais e modelos Claude 5.5 / ChatGPT / Gemini', () => {
    expect(CATALOGO_PROVEDORES_IA.map((p) => p.codigo)).toEqual(['claude', 'chatgpt', 'gemini']);
    const claude = CATALOGO_PROVEDORES_IA.find((p) => p.codigo === 'claude')!;
    expect(claude.modelosOficiais).toContain('claude-haiku-5-5');
    expect(claude.modelosOficiais).toContain('claude-sonnet-5-5');
    const chatgpt = CATALOGO_PROVEDORES_IA.find((p) => p.codigo === 'chatgpt')!;
    expect(chatgpt.modelosOficiais).toEqual(['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5-mini']);
    const gemini = CATALOGO_PROVEDORES_IA.find((p) => p.codigo === 'gemini')!;
    expect(gemini.modelosOficiais).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-argon', 'gemini-2.5-flash-lite']);
    expect(gemini.modeloPadraoSugerido).toBe('gemini-3.5-flash-lite');
    expect(gemini.modeloComplexoSugerido).toBe('gemini-3.8-flash');
  });

  it('RN-IA-02/03: AAD canônico, contexto HKDF fechado, máscara de prefixo e allowlist HTTPS oficial', () => {
    expect(HKDF_IA_PROVEDOR_CHAVE_API).toBe('plataforma.ia_provedor.chave_api@v1');
    expect(montarAadProvedorIa('claude', '11111111-1111-1111-1111-111111111111')).toBe(
      'plataforma.ia_provedor|claude|11111111-1111-1111-1111-111111111111',
    );
    expect(mascararPrefixoChaveIa('sk-ant-api03-segredo-muito-longo')).toBe('sk-ant-a...');
    expect(HOSTS_OFICIAIS_IA).toEqual({
      claude: 'api.anthropic.com',
      chatgpt: 'api.openai.com',
      gemini: 'generativelanguage.googleapis.com',
    });
  });

  it('RN-IA-04: calcula custo estimado determinístico em microdólares com suporte a prompt caching', () => {
    // 1.000.000 entrada a US$ 0.80 + 1.000.000 cache a US$ 0.08 + 1.000.000 saída a US$ 4.00 = US$ 4.88 = 4.880.000 micro_usd
    expect(calcularCustoEstimadoMicroUsd('claude-haiku-5-5', 1_000_000, 1_000_000, 1_000_000)).toBe(4_880_000);
    expect(calcularCustoEstimadoMicroUsd('gpt-4.1-mini', 1000, 500, 200)).toBe(Math.round(1000 * 0.4 + 500 * 0.1 + 200 * 1.6));
    expect(calcularCustoEstimadoMicroUsd('gemini-3.5-flash-lite', 1_000_000, 1_000_000, 1_000_000)).toBe(2_875_000);
    expect(calcularCustoEstimadoMicroUsd('gemini-3.8-flash', 1_000_000, 1_000_000, 1_000_000)).toBe(4_687_500);
    expect(calcularCustoEstimadoMicroUsd('gemini-4-argon', 1_000_000, 1_000_000, 1_000_000)).toBe(24_400_000);
    expect(calcularCustoEstimadoMicroUsd('modelo-custom-desconhecido', 100, 0, 100)).toBe(600);
  });

  it('RN-IA-07 (LGPD): sanitizador remove CPF, CNPJ, telefone, e-mail, URLs e valores monetários', () => {
    const bruto =
      'Montar orçamento para João CPF 123.456.789-01 CNPJ 12.345.678/0001-99 tel (92) 99123-4567 joao@oficina.com.br ' +
      'valor R$ 4.500,00 filtro oleo hilux pastilha freio corolla https://evil.test/x';
    const termos = sanitizarTermosTecnicosIa(bruto);
    const unido = termos.join(' ');
    expect(unido).not.toMatch(/12345678901|123\.456|12345678|99123|joao@|evil\.test|4500/);
    expect(termos).toEqual(['filtro', 'oleo', 'hilux', 'pastilha', 'freio', 'corolla']);
    expect(sanitizarTermosTecnicosIa('Ana da Oficina Manaus, placa ABC1D23, tel 9999-0000, SK-03 joao@freio.br')).toEqual([]);
    expect(termos.length).toBeLessThanOrEqual(12);
  });

  it('RN-IA-12: somente os 3 atalhos rápidos e 4 períodos expressamente autorizados', () => {
    expect(ATALHOS_RAPIDOS_IA).toEqual(['cross_sell_ultima_compra', 'mix_valor_alvo', 'veiculo_peca']);
    expect(DEFINICOES_ATALHOS_IA).toHaveLength(3);
    expect(PERIODOS_MONITORAMENTO_IA).toEqual(['hoje', '7d', 'mes_atual', 'mes_anterior']);
    expect(classificarIntencaoIa('qualquer texto', 'cross_sell_ultima_compra')).toBe('cross_sell_ultima_compra');
    expect(classificarIntencaoIa('montar mix valor alvo R$ 5000')).toBe('mix_valor_alvo');
    expect(classificarIntencaoIa('pastilha de freio para hilux')).toBe('busca_veiculo_peca');
  });

  it('valida entrada estrita de geração de orçamento e configuração de provedor', () => {
    expect(
      GerarOrcamentoIaEntradaSchema.safeParse({
        solicitacao: 'Filtro de óleo Hilux 2 caixas',
        canal: 'texto',
        origem_app: 'bko',
        cliente_id: '11111111-1111-4111-8111-111111111111',
        forma_pagamento_id: '22222222-2222-4222-8222-222222222222',
        prazo_pagamento_id: '33333333-3333-4333-8333-333333333333',
      }).success,
    ).toBe(true);
    expect(
      GerarOrcamentoIaEntradaSchema.safeParse({
        solicitacao: 'Filtro de óleo Hilux 2 caixas',
        canal: 'texto',
        origem_app: 'bko',
        forma_pagamento_id: 'nao-e-uuid',
      }).success,
    ).toBe(false);
    expect(
      GerarOrcamentoIaEntradaSchema.safeParse({
        canal: 'voz',
        origem_app: 'campo',
      }).success,
    ).toBe(false);
    expect(
      SalvarProvedorIaEntradaSchema.safeParse({
        provedor: 'claude',
        modelo_padrao: 'claude-haiku-5-5',
        modelo_complexo: 'claude-sonnet-5-5',
        chave_api: 'sk-ant-api03-1234567890',
        definir_como_ativo: true,
      }).success,
    ).toBe(true);
    expect(
      ItemRascunhoIaSchema.safeParse({
        product_id: '11111111-1111-4111-8111-111111111111',
        sku: 'FLT-100',
        nome: 'Filtro de Óleo',
        aplicacao: null,
        unidade: 'CAIXAMASTER'.slice(0, 10),
        embalagem_rotulo: 'CAIXAMASTE c/ 12 (Caixa Master)',
        fator_embalagem: 12,
        quantidade: 1,
        quantidade_base: 12,
        preco_unitario_cents: 2500,
        preco_embalagem_cents: 28000,
        subtotal_cents: 28000,
        estoque_disponivel_base: 50,
        estoque_suficiente: true,
        justificativa_curta: 'Caixa Master com preço próprio',
      }).success,
    ).toBe(true);
  });

  it('RN-IA-13: valida rota e schemas estritos de sugestão inteligente de itens', () => {
    expect(ROTA_VENDEDOR_IA_SUGERIR_ITENS).toBe('/v1/vendedor/orcamentos/sugerir-itens-ia');
    expect(FONTES_MIX_SUGESTAO_IA).toEqual([
      'historico_cliente',
      'perfil_bairro_cidade',
      'perfil_cidade',
      'perfil_uf_filial',
      'catalogo_filial',
    ]);

    expect(
      ItemAtualPedidoIaSchema.safeParse({
        product_id: '11111111-1111-4111-8111-111111111111',
        unidade: 'UN',
        quantidade: 2,
      }).success,
    ).toBe(true);
    expect(
      ItemAtualPedidoIaSchema.safeParse({
        product_id: '11111111-1111-4111-8111-111111111111',
        unidade: 'UN',
        quantidade: 0,
      }).success,
    ).toBe(false);

    const entradaOk = SugerirItensIaEntradaSchema.safeParse({
      cliente_id: '11111111-1111-4111-8111-111111111111',
      forma_pagamento_id: '22222222-2222-4222-8222-222222222222',
      prazo_pagamento_id: '33333333-3333-4333-8333-333333333333',
      itens_atuais: [
        {
          product_id: '44444444-4444-4444-8444-444444444444',
          unidade: 'CX',
          quantidade: 1,
        },
      ],
      origem_app: 'campo',
    });
    expect(entradaOk.success).toBe(true);

    // Sem itens_atuais assume lista vazia
    const entradaSemItens = SugerirItensIaEntradaSchema.parse({
      cliente_id: '11111111-1111-4111-8111-111111111111',
      forma_pagamento_id: '22222222-2222-4222-8222-222222222222',
      origem_app: 'bko',
    });
    expect(entradaSemItens.itens_atuais).toEqual([]);

    // Rejeita campo extra (strict)
    expect(
      SugerirItensIaEntradaSchema.safeParse({
        cliente_id: '11111111-1111-4111-8111-111111111111',
        forma_pagamento_id: '22222222-2222-4222-8222-222222222222',
        itens_atuais: [],
        origem_app: 'bko',
        campo_indevido: true,
      }).success,
    ).toBe(false);

    const respostaOk = SugerirItensIaRespostaSchema.safeParse({
      telemetria_id: '55555555-5555-4555-8555-555555555555',
      itens: [
        {
          product_id: '66666666-6666-4666-8666-666666666666',
          sku: 'FLT-100',
          nome: 'Filtro de Óleo',
          unidade: 'CX',
          quantidade: 1,
          preco_unitario_cents: 28_000,
          subtotal_cents: 28_000,
          caixa_master_unidade: 'CX',
          caixa_master_quantidade: 12,
          estoque_disponivel_base: 48,
          justificativa_curta: 'Alto giro no perfil da região',
        },
      ],
      resumo: {
        subtotal_carrinho_atual_cents: 50_000,
        subtotal_sugerido_cents: 28_000,
        total_projetado_cents: 78_000,
        piso_minimo_cents: 60_000,
        piso_estrito_acima_minimo_cents: 75_000,
        alvo_comercial_cents: 75_000,
        fonte_mix: 'perfil_bairro_cidade',
      },
      alertas: [],
      cota_usuario: { usado_mes: 6, limite_mes: 300 },
    });
    expect(respostaOk.success).toBe(true);
  });
});
