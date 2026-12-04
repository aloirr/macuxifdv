import { describe, expect, it } from 'vitest';
import {
  OPCOES_PRESET_MATRIZ_FDV,
  RECURSOS_MATRIZ_CADASTROS_FDV,
  RECURSOS_MATRIZ_EXCLUSIVOS_FDV,
  RECURSOS_MATRIZ_OPERACIONAIS_FDV,
  alternarEscopoMatrizFdv,
  aplicarPresetEscoposFdv,
  contarChavesFdvTexto,
  escoposEfetivosDaCredencial,
  filtrarChavesFdv,
  formatarResultadoTesteErp,
  gerarSlugConectorFdv,
  mapearEscoposParaTopologiaHub,
  mascararChaveFdv,
  modoVisualDoSeletor,
  montarUrlCompletaWebhookFdv,
  nomeSoftwareDaCredencial,
  resumirEscoposFdv,
  situacaoChaveFdv,
  validarConexaoErpRest,
  validarEdicaoChaveFdv,
  validarNovaChaveFdv,
} from './api-rest-fdv';

describe('api-rest-fdv (lógica pura da Fase 4 — T-0227)', () => {
  it('expõe exatamente os 17 recursos oficiais do FDV (10 Cadastros + 4 Operacionais + 3 Exclusivos FDV)', () => {
    expect(RECURSOS_MATRIZ_CADASTROS_FDV).toHaveLength(10);
    expect(RECURSOS_MATRIZ_OPERACIONAIS_FDV).toHaveLength(4);
    expect(RECURSOS_MATRIZ_EXCLUSIVOS_FDV).toHaveLength(3);
    expect(RECURSOS_MATRIZ_EXCLUSIVOS_FDV.map((r) => r.recurso)).toEqual([
      'transportadoras',
      'tabelas-escalonadas',
      'rotas',
    ]);

    const pedidos = RECURSOS_MATRIZ_OPERACIONAIS_FDV.find((r) => r.recurso === 'pedidos');
    const preCadastros = RECURSOS_MATRIZ_OPERACIONAIS_FDV.find((r) => r.recurso === 'pre-cadastros');
    const notas = RECURSOS_MATRIZ_OPERACIONAIS_FDV.find((r) => r.recurso === 'notas-fiscais');
    const titulos = RECURSOS_MATRIZ_OPERACIONAIS_FDV.find((r) => r.recurso === 'titulos');

    expect(pedidos).toMatchObject({ podeLer: true, podeEscrever: true, podeLote: false, podeWebhook: true });
    expect(preCadastros).toMatchObject({ podeLer: true, podeEscrever: true, podeLote: false, podeWebhook: true });
    expect(notas).toMatchObject({ podeLer: true, podeEscrever: true, podeLote: true, podeWebhook: true });
    expect(titulos).toMatchObject({ podeLer: true, podeEscrever: true, podeLote: true, podeWebhook: true });
  });

  it('aplica os presets oficiais da ADR 0089 e impede combinações fora da matriz (ex.: pedidos:lote)', () => {
    expect(OPCOES_PRESET_MATRIZ_FDV.map((o) => o.id)).toEqual([
      'conector_erp_local',
      'erp_nuvem_rest',
      'bi_somente_leitura',
      'limpar',
    ]);

    const bi = aplicarPresetEscoposFdv('bi_somente_leitura');
    expect(bi).toHaveLength(17);
    expect(bi.every((e) => e.endsWith(':ler'))).toBe(true);

    const rest = aplicarPresetEscoposFdv('erp_nuvem_rest');
    expect(rest).toHaveLength(66);
    expect(rest).not.toContain('pedidos:lote');
    expect(rest).not.toContain('pre-cadastros:lote');

    expect(aplicarPresetEscoposFdv('limpar')).toEqual([]);

    const semLote = alternarEscopoMatrizFdv(bi, 'pedidos', 'lote', true);
    expect(semLote).toEqual(bi);

    const comEscrita = alternarEscopoMatrizFdv(bi, 'produtos', 'escrever', true);
    expect(comEscrita).toContain('produtos:escrever');
  });

  it('expande credencial legada integracao.v1 para os escopos granulares equivalentes e mapeia topologia do Hub', () => {
    const expandido = escoposEfetivosDaCredencial({
      entidades: ['produto', 'cliente'],
      recebe_pedidos: true,
      chave: {
        prefixo: 'mxf_1234',
        escopos: ['integracao.v1'],
        criada_em: '2026-12-01T10:00:00.000Z',
        anterior_prefixo: null,
        anterior_valida_ate: null,
        expira_em: null,
      },
    });
    expect(expandido).toContain('produtos:ler');
    expect(expandido).toContain('produtos:lote');
    expect(expandido).toContain('clientes:escrever');
    expect(expandido).toContain('pedidos:ler');
    expect(expandido).not.toContain('produtos:webhook');

    const topo = mapearEscoposParaTopologiaHub(['produtos:ler', 'clientes:escrever', 'pedidos:ler']);
    expect(topo.entidades).toContain('produto');
    expect(topo.entidades).toContain('produto_unidade');
    expect(topo.entidades).toContain('cliente');
    expect(topo.recebe_pedidos).toBe(true);
  });

  it('exige Nome do software obrigatório na criação e edição de chave de API (sem campo Sentido)', () => {
    const semNome = validarNovaChaveFdv({
      nome: '   ',
      conector_id: 'erp-matriz',
      escopos: ['produtos:ler'],
    });
    expect(semNome.ok).toBe(false);
    if (!semNome.ok) expect(semNome.campos.nome).toBe('Informe o nome do software.');

    const semEscopo = validarNovaChaveFdv({
      nome: 'ERP Conector Matriz',
      conector_id: 'erp-matriz',
      escopos: [],
    });
    expect(semEscopo.ok).toBe(false);
    if (!semEscopo.ok) expect(semEscopo.campos.escopos).toContain('Selecione pelo menos uma permissão');

    const okCriacao = validarNovaChaveFdv({
      nome: '  ERP Conector Matriz  ',
      conector_id: 'erp-matriz',
      escopos: ['produtos:ler', 'clientes:ler'],
    });
    expect(okCriacao).toEqual({
      ok: true,
      dados: {
        nome: 'ERP Conector Matriz',
        conector_id: 'erp-matriz',
        escopos: ['produtos:ler', 'clientes:ler'],
      },
    });

    const edicaoSemNome = validarEdicaoChaveFdv({ nome: '', escopos: ['produtos:ler'] });
    expect(edicaoSemNome.ok).toBe(false);
  });

  it('valida conexão com o Macuxi ERP (HTTPS, chave >= 16 chars, cadência >= 15 min) e permite manter chave na edição', () => {
    const invalida = validarConexaoErpRest({
      url_base: 'http://inseguro.local',
      conector_id: '',
      chave_api: 'curta',
      webhook_segredo: 'curto',
      cadencia_delta_min: 5,
      webhook_ativo: true,
      edicao: false,
    });
    expect(invalida.ok).toBe(false);
    if (!invalida.ok) {
      expect(invalida.campos.url_base).toContain('HTTPS');
      expect(invalida.campos.conector_id).toContain('código identificador');
      expect(invalida.campos.chave_api).toContain('16 caracteres');
      expect(invalida.campos.webhook_segredo).toContain('16 caracteres');
      expect(invalida.campos.cadencia_delta_min).toContain('15');
    }

    const edicaoSemChave = validarConexaoErpRest({
      url_base: 'https://erp.macuxifdv.com.br/',
      conector_id: 'macuxi-fdv-norte',
      chave_api: '',
      webhook_segredo: '',
      cadencia_delta_min: 15,
      webhook_ativo: true,
      edicao: true,
    });
    expect(edicaoSemChave).toEqual({
      ok: true,
      dados: {
        url_base: 'https://erp.macuxifdv.com.br',
        conector_id: 'macuxi-fdv-norte',
        cadencia_delta_min: 15,
        webhook_ativo: true,
        ativo: true,
      },
    });
  });

  it('formata diagnóstico de teste do Macuxi ERP para 200 e alerta acionável para 403 ESCOPO_INSUFICIENTE', () => {
    const sucesso = formatarResultadoTesteErp({
      ok: true,
      status_http: 200,
      codigo_erro: null,
      mensagem: 'Conexão com o Macuxi ERP validada com sucesso.',
      latencia_ms: 94,
      testado_em: '2026-12-04T15:00:00.000Z',
      escopo_insuficiente: false,
    });
    expect(sucesso.tom).toBe('sucesso');
    expect(sucesso.titulo).toContain('200 (94 ms)');

    const escopoInsuficiente = formatarResultadoTesteErp({
      ok: false,
      status_http: 403,
      codigo_erro: 'ESCOPO_INSUFICIENTE',
      mensagem: 'Chave sem escopo necessário no Macuxi ERP.',
      latencia_ms: 118,
      testado_em: '2026-12-04T15:00:00.000Z',
      escopo_insuficiente: true,
    });
    expect(escopoInsuficiente.tom).toBe('escopo_insuficiente');
    expect(escopoInsuficiente.titulo).toContain('403');
    expect(escopoInsuficiente.titulo).toContain('ESCOPO_INSUFICIENTE');
    expect(escopoInsuficiente.detalhe).toContain('Endpoints');
    expect(escopoInsuficiente.detalhe).toContain('Macuxi FDV');
  });

  it('exibe selo apenas na exceção, gera slug, filtra, mascara e compõe URL de webhook corretamente', () => {
    // hora-fixa-ok: testa comparação determinística com anterior_valida_ate
    const agoraMs = Date.parse('2026-12-04T12:00:00.000Z');
    const chaveBase = {
      prefixo: 'mxf_live',
      criada_em: '2026-12-01T10:00:00.000Z',
      anterior_prefixo: null,
      anterior_valida_ate: null,
      expira_em: null,
    };

    expect(situacaoChaveFdv({ ativo: true, chave: chaveBase }, agoraMs)).toEqual({
      codigo: 'ativa',
      rotulo: 'Ativa',
      mostrarSelo: false,
      classeSelo: null,
    });
    expect(situacaoChaveFdv({ ativo: false, chave: null }, agoraMs)).toMatchObject({
      codigo: 'inativa',
      mostrarSelo: true,
      classeSelo: 'selo-inativo',
    });
    expect(
      situacaoChaveFdv(
        { ativo: true, chave: { ...chaveBase, anterior_valida_ate: '2026-12-05T12:00:00.000Z' } },
        agoraMs,
      ),
    ).toMatchObject({ codigo: 'em_rotacao', mostrarSelo: true, classeSelo: 'selo-aviso' });

    expect(gerarSlugConectorFdv('ERP Conector Matriz — Norte')).toBe('erp-conector-matriz-norte');
    expect(mascararChaveFdv('mxf_1234')).toBe('mxf_1234••••••••');
    expect(mascararChaveFdv(null)).toBe('Sem chave ativa');
    expect(resumirEscoposFdv(['produtos:ler', 'clientes:ler', 'clientes:escrever'])).toBe('2 recursos · Ler, Escrever');
    expect(montarUrlCompletaWebhookFdv('/integracao/v1/webhooks/macuxi-erp/norte-ap')).toBe(
      'https://api.macuxifdv.com.br/integracao/v1/webhooks/macuxi-erp/norte-ap',
    );
    expect(modoVisualDoSeletor('hub_proprio')).toBe('api');
    expect(modoVisualDoSeletor('em_virada_validacao')).toBe('erp');
    expect(modoVisualDoSeletor('consumidor_erp_rest')).toBe('erp');

    const itens = [
      { nome: 'ERP Matriz', conector_id: 'erp-matriz', ativo: true, chave: { ...chaveBase, nome: 'ERP Conector Matriz' } },
      { nome: 'BI', conector_id: 'bi-comercial', ativo: false, chave: null },
    ];
    expect(nomeSoftwareDaCredencial(itens[0]!)).toBe('ERP Conector Matriz');
    expect(filtrarChavesFdv(itens, 'matriz', 'todos')).toHaveLength(1);
    expect(filtrarChavesFdv(itens, '', 'inativa')).toHaveLength(1);
    expect(contarChavesFdvTexto(itens)).toBe('2 chaves · 1 ativa');
  });
});
