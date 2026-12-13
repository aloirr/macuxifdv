import { describe, expect, it, vi } from 'vitest';
import {
  RECURSOS_MATRIZ_CADASTROS_FDV,
  RECURSOS_MATRIZ_EXCLUSIVOS_FDV,
  RECURSOS_MATRIZ_OPERACIONAIS_FDV,
  alternarEscopoMatrizFdv,
  contarChavesFdvTexto,
  contarIntegracoesFdvTexto,
  copiarTextoParaAreaTransferencia,
  escoposEfetivosDaCredencial,
  filtrarChavesFdv,
  formatarResultadoTesteErp,
  gerarSlugConectorFdv,
  mapearEscoposParaTopologiaHub,
  mascararChaveFdv,
  modoVisualDoSeletor,
  montarPayloadEdicaoChaveFdv,
  montarUrlCompletaWebhookFdv,
  nomeSoftwareDaCredencial,
  opcoesCadenciaDeltaFdv,
  resumirEscoposFdv,
  situacaoChaveFdv,
  validarConexaoErpRest,
  validarEdicaoChaveFdv,
  validarNovaChaveFdv,
} from './api-rest-fdv';

describe('api-rest-fdv (lógica pura da Fase 4 — T-0227)', () => {
  it('expõe exatamente os 15 recursos oficiais do FDV (8 Cadastros + 4 Operacionais + 3 Exclusivos FDV)', () => {
    expect(RECURSOS_MATRIZ_CADASTROS_FDV).toHaveLength(8);
    expect(RECURSOS_MATRIZ_CADASTROS_FDV.some((r) => (r.recurso as string) === 'enderecos')).toBe(false);
    expect(RECURSOS_MATRIZ_CADASTROS_FDV.some((r) => (r.recurso as string) === 'catalogo')).toBe(false);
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

  it('alterna escopos diretamente na matriz e impede combinações fora da matriz (ex.: pedidos:lote e pre-cadastros:lote)', () => {
    const inicial = alternarEscopoMatrizFdv([], 'produtos', 'ler', true);
    expect(inicial).toEqual(['produtos:ler']);

    const semPedidosLote = alternarEscopoMatrizFdv(inicial, 'pedidos', 'lote', true);
    expect(semPedidosLote).toEqual(['produtos:ler']);

    const semPreCadastrosLote = alternarEscopoMatrizFdv(inicial, 'pre-cadastros', 'lote', true);
    expect(semPreCadastrosLote).toEqual(['produtos:ler']);

    const comEscrita = alternarEscopoMatrizFdv(inicial, 'produtos', 'escrever', true);
    expect(comEscrita).toEqual(['produtos:ler', 'produtos:escrever']);

    const removido = alternarEscopoMatrizFdv(comEscrita, 'produtos', 'ler', false);
    expect(removido).toEqual(['produtos:escrever']);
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

  it('recalcula entidades e recebe_pedidos na edição de chave/endpoints mantendo coerência com o Hub (r2)', () => {
    const semPedidos = montarPayloadEdicaoChaveFdv(
      {
        nome: '  ERP Atualizado  ',
        escopos: ['produtos:ler', 'produtos:escrever', 'clientes:ler'],
      },
      ['filial', 'produto', 'produto_unidade', 'cliente'],
    );
    expect(semPedidos).toEqual({
      ok: true,
      dados: {
        nome: 'ERP Atualizado',
        nome_credencial: 'ERP Atualizado',
        escopos: ['produtos:ler', 'produtos:escrever', 'clientes:ler'],
        entidades: ['produto', 'produto_unidade', 'cliente'],
        recebe_pedidos: false,
      },
    });

    const comPedidos = montarPayloadEdicaoChaveFdv(
      {
        nome: 'ERP Pedidos',
        escopos: ['filiais:ler', 'pedidos:ler', 'pedidos:escrever'],
      },
      ['filial', 'cliente'],
    );
    expect(comPedidos).toEqual({
      ok: true,
      dados: {
        nome: 'ERP Pedidos',
        nome_credencial: 'ERP Pedidos',
        escopos: ['filiais:ler', 'pedidos:ler', 'pedidos:escrever'],
        entidades: ['filial'],
        recebe_pedidos: true,
      },
    });

    const invalido = montarPayloadEdicaoChaveFdv({ nome: ' ', escopos: [] }, ['filial']);
    expect(invalido.ok).toBe(false);
    if (!invalido.ok) {
      expect(invalido.campos.nome).toBe('Informe o nome do software.');
      expect(invalido.campos.escopos).toContain('Selecione pelo menos uma permissão');
    }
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

  it('valida conexão com API do ERP (HTTPS, chave 16 a 512 chars, cadência >= 15 min) e permite manter chave na edição', () => {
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
      expect(invalida.campos.url_base).not.toMatch(/macuxi erp/i);
      expect(invalida.campos.conector_id).toContain('identificador da integração');
      expect(invalida.campos.chave_api).toContain('16 a 512 caracteres');
      expect(invalida.campos.chave_api).not.toMatch(/macuxi erp/i);
      expect(invalida.campos.webhook_segredo).toContain('16 caracteres');
      expect(invalida.campos.cadencia_delta_min).toContain('15');
    }

    const edicaoSemChave = validarConexaoErpRest({
      url_base: 'https://api.seudominio.com.br/',
      conector_id: 'erp-principal',
      chave_api: '',
      webhook_segredo: '',
      cadencia_delta_min: 15,
      webhook_ativo: true,
      edicao: true,
    });
    expect(edicaoSemChave).toEqual({
      ok: true,
      dados: {
        url_base: 'https://api.seudominio.com.br',
        conector_id: 'erp-principal',
        cadencia_delta_min: 15,
        webhook_ativo: true,
        ativo: true,
      },
    });
  });

  it('inclui cadência personalizada válida nas opções do select de cadência delta (r2)', () => {
    expect(opcoesCadenciaDeltaFdv(null)).toEqual([15, 30, 60, 120, 240]);
    expect(opcoesCadenciaDeltaFdv(60)).toEqual([15, 30, 60, 120, 240]);
    expect(opcoesCadenciaDeltaFdv(45)).toEqual([15, 30, 45, 60, 120, 240]);
    expect(opcoesCadenciaDeltaFdv(360)).toEqual([15, 30, 60, 120, 240, 360]);
    expect(opcoesCadenciaDeltaFdv(5)).toEqual([15, 30, 60, 120, 240]);
    expect(opcoesCadenciaDeltaFdv(2000)).toEqual([15, 30, 60, 120, 240]);
  });

  it('formata diagnóstico de teste da API do ERP para 200 e alerta acionável para 403 ESCOPO_INSUFICIENTE sem citar Macuxi ERP', () => {
    const sucesso = formatarResultadoTesteErp({
      ok: true,
      status_http: 200,
      codigo_erro: null,
      mensagem: 'Conexão com a API do ERP validada com sucesso.',
      latencia_ms: 94,
      testado_em: '2026-12-04T15:00:00.000Z',
      escopo_insuficiente: false,
    });
    expect(sucesso.tom).toBe('sucesso');
    expect(sucesso.titulo).toBe('API do ERP respondeu 200 (94 ms).');
    expect(sucesso.titulo).not.toMatch(/macuxi erp/i);

    const escopoInsuficiente = formatarResultadoTesteErp({
      ok: false,
      status_http: 403,
      codigo_erro: 'ESCOPO_INSUFICIENTE',
      mensagem: 'Chave sem escopo necessário na API do ERP.',
      latencia_ms: 118,
      testado_em: '2026-12-04T15:00:00.000Z',
      escopo_insuficiente: true,
    });
    expect(escopoInsuficiente.tom).toBe('escopo_insuficiente');
    expect(escopoInsuficiente.titulo).toContain('403');
    expect(escopoInsuficiente.titulo).toContain('ESCOPO_INSUFICIENTE');
    expect(escopoInsuficiente.titulo).not.toMatch(/macuxi erp/i);
    expect(escopoInsuficiente.detalhe).toContain('escopos necessários');
    expect(escopoInsuficiente.detalhe).not.toMatch(/macuxi erp/i);
    expect(escopoInsuficiente.detalhe).not.toContain('preset');
  });

  it('exibe selo apenas na exceção, gera slug, filtra, mascara via SDK e compõe URL de webhook corretamente', async () => {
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
      classeSelo: 'selo-perigo',
    });
    expect(situacaoChaveFdv({ ativo: true, chave: chaveBase, saude: 'parado_por_versao' }, agoraMs)).toMatchObject({
      codigo: 'erro',
      rotulo: 'Com erro',
      mostrarSelo: true,
      classeSelo: 'selo-perigo',
    });
    expect(
      situacaoChaveFdv(
        { ativo: true, chave: { ...chaveBase, anterior_valida_ate: '2026-12-05T12:00:00.000Z' } },
        agoraMs,
      ),
    ).toMatchObject({ codigo: 'em_rotacao', mostrarSelo: true, classeSelo: 'selo-aviso' });

    expect(gerarSlugConectorFdv('ERP Conector Matriz — Norte')).toBe('erp-conector-matriz-norte');
    expect(mascararChaveFdv('mxf_1234')).toBe('mxf_1234••••••••');
    expect(mascararChaveFdv('mxf_1234_segredo_completo')).toBe('mxf_1234••••••••');
    expect(mascararChaveFdv('   ')).toBe('Sem chave ativa');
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

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(copiarTextoParaAreaTransferencia('https://api.macuxifdv.com.br/x')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://api.macuxifdv.com.br/x');
    await expect(copiarTextoParaAreaTransferencia('')).resolves.toBe(false);
    vi.unstubAllGlobals();
  });

  it('selecionar todos da linha e selecionar todos os endpoints no FDV respeitam combinações válidas', async () => {
    const {
      TODOS_ESCOPOS_MATRIZ_FDV,
      alternarLinhaMatrizFdv,
      alternarTodosEscoposMatrizFdv,
      escoposDoRecursoMatrizFdv,
      estadoSelecaoEscoposFdv,
    } = await import('./api-rest-fdv');

    const linhaFiliais = alternarLinhaMatrizFdv([], 'filiais', true);
    expect(linhaFiliais).toEqual(['filiais:ler', 'filiais:escrever', 'filiais:lote', 'filiais:webhook']);
    expect(alternarLinhaMatrizFdv(linhaFiliais, 'filiais', false)).toEqual([]);

    const linhaPedidos = alternarLinhaMatrizFdv([], 'pedidos', true);
    expect(linhaPedidos).not.toContain('pedidos:lote');
    expect(linhaPedidos.length).toBeGreaterThan(0);

    const todos = alternarTodosEscoposMatrizFdv(true);
    expect(todos).toEqual([...TODOS_ESCOPOS_MATRIZ_FDV]);
    expect(todos.some((e) => e.startsWith('catalogo:'))).toBe(false);
    expect(alternarTodosEscoposMatrizFdv(false)).toEqual([]);

    expect(
      escoposEfetivosDaCredencial({
        entidades: ['catalogo_no', 'produto'],
        recebe_pedidos: false,
        chave: {
          prefixo: 'mxf_1234',
          escopos: ['integracao.v1'],
          criada_em: '2026-12-01T10:00:00.000Z',
          anterior_prefixo: null,
          anterior_valida_ate: null,
          expira_em: null,
        },
      }).some((e) => e.startsWith('catalogo:')),
    ).toBe(false);
    expect(resumirEscoposFdv(['catalogo:ler', 'produtos:ler'])).toBe('1 recurso · Ler');

    expect(estadoSelecaoEscoposFdv(new Set(todos), TODOS_ESCOPOS_MATRIZ_FDV)).toEqual({
      todos: true,
      parcial: false,
    });
    expect(estadoSelecaoEscoposFdv(new Set(['filiais:ler']), escoposDoRecursoMatrizFdv('filiais'))).toEqual({
      todos: false,
      parcial: true,
    });
  });

  it('ACH-3B-03: contarIntegracoesFdvTexto exibe contador enxuto "N integrações" sem redundância', () => {
    expect(contarIntegracoesFdvTexto([])).toBe('0 integrações');
    expect(contarIntegracoesFdvTexto([{ ativo: true }])).toBe('1 integração');
    expect(contarIntegracoesFdvTexto([{ ativo: true }, { ativo: false }])).toBe('2 integrações');
  });
});
