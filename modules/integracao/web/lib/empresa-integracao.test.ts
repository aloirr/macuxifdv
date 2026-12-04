import { describe, expect, it, vi } from 'vitest';
import { servicoIntegracaoDaEmpresa } from './empresa-integracao';

const id = 'f0aeb133-7829-4580-86ee-eecff59f557b';
const conexaoId = '7b3e302a-b5ad-4b2c-9478-e6f33fd8c3aa';

const resumoConexaoBase = {
  id: conexaoId,
  url_base: 'https://erp.macuxifdv.com.br',
  conector_id: 'macuxi-fdv-norte',
  chave_api_prefixo: 'mk_live_',
  chave_api_mascarada: 'mk_live_••••••••',
  tem_chave_api: true,
  webhook_segredo_prefixo: 'whsec_ab',
  webhook_segredo_mascarado: 'whsec_ab••••••••',
  tem_webhook_segredo: true,
  webhook_rotacao_ativa: false,
  webhook_rotacao_expira_em: null,
  webhook_url: '/integracao/v1/webhooks/macuxi-erp/norte-ap',
  cadencia_delta_min: 15,
  webhook_ativo: true,
  ultimo_sincronismo_em: null,
  ultimo_status: null,
  ultimo_teste_em: null,
  ultimo_teste_ok: null,
  pausado_em: null,
  motivo_pausa: null,
  ativo: true,
  atualizado_em: '2026-12-04T15:00:00.000Z',
};

describe('Integração da empresa na sessão BKO', () => {
  it('lista pelo escopo da sessão e propaga o cancelamento da consulta', async () => {
    const chamar = vi.fn().mockResolvedValue({ itens: [] });
    const sinal = new AbortController().signal;
    await expect(servicoIntegracaoDaEmpresa(chamar).listar(sinal)).resolves.toEqual([]);
    expect(chamar).toHaveBeenCalledWith('/integracao/conectores', { signal: sinal });
  });

  it('preserva os campos omitidos e normaliza somente os fornecidos ao criar uma credencial', async () => {
    const recusa = new Error('Recusa sintética depois do envio.');
    const chamar = vi.fn().mockRejectedValue(recusa);
    const servico = servicoIntegracaoDaEmpresa(chamar);
    const minimo = { conector_id: 'erp-api', nome: '  ERP  ' };
    await expect(servico.criar(minimo)).rejects.toBe(recusa);
    expect(chamar).toHaveBeenLastCalledWith('/integracao/conectores', { method: 'POST', body: { conector_id: 'erp-api', nome: 'ERP' } });

    const api = { conector_id: 'erp-api', nome: 'ERP', tipo: 'nuvem', entidades: ['forma_pagamento'], recebe_pedidos: false } as const;
    const entrada = { ...api, entidades: [...api.entidades] };
    await expect(servico.criar(entrada)).rejects.toBe(recusa);
    expect(chamar).toHaveBeenLastCalledWith('/integracao/conectores', { method: 'POST', body: entrada });
    await expect(servico.criar({ ...entrada, aceita_cancelamento: false, ips_permitidos: ['  192.0.2.1  '] })).rejects.toBe(recusa);
    expect(chamar).toHaveBeenLastCalledWith('/integracao/conectores', { method: 'POST', body: { ...entrada, aceita_cancelamento: false, ips_permitidos: ['192.0.2.1'] } });
  });

  it('mantém a recusa do servidor sem nova tentativa, e usa PATCH para alterar as bases', async () => {
    const recusa = new Error('Operação não permitida');
    const chamar = vi.fn().mockRejectedValue(recusa);
    const servico = servicoIntegracaoDaEmpresa(chamar);
    await expect(servico.atualizar(id, { ativo: false })).rejects.toBe(recusa);
    expect(chamar.mock.calls).toEqual([['/integracao/conectores/' + id, { method: 'PATCH', body: { ativo: false } }]]);
  });

  it('interrompe a reativação quando a API recusa o PATCH e preserva o erro original', async () => {
    const erro = new Error('As bases já estão em outro conector.');
    const chamar = vi.fn().mockRejectedValue(erro);
    const corpo: { entidades: ['cliente']; recebe_pedidos: boolean } = { entidades: ['cliente'], recebe_pedidos: false };
    await expect(servicoIntegracaoDaEmpresa(chamar).reativar(id, corpo)).rejects.toBe(erro);
    expect(chamar.mock.calls).toEqual([['/integracao/conectores/' + id, { method: 'PATCH', body: { ...corpo, ativo: true } }]]);
  });

  it('repassa escopos e nome da credencial ao gerarChave durante a reativação para não rebaixar ao legado (r2)', async () => {
    const conectorReativado = {
      id,
      conector_id: 'bi-comercial',
      nome: 'BI Comercial',
      tipo: 'nuvem' as const,
      ativo: true,
      recebe_pedidos: false,
      aceita_cancelamento: false,
      entidades: ['produto' as const, 'cliente' as const],
      ips_permitidos: [],
      versao_conector: null,
      situacao_versao: 'sem_politica' as const,
      ultimo_sinal_em: null,
      saude: 'nunca_conectou' as const,
      chave: null,
      chave_copiavel: false,
      criado_em: '2026-12-01T10:00:00.000Z',
    };
    const chaveReativada = {
      conector_id: 'bi-comercial',
      escopo: 'integracao.v1' as const,
      prefixo: 'mxf_bi02',
      chave: 'mxf_bi02_chave_sintetica_reativada_123456',
      escopos: ['produtos:ler', 'clientes:ler'],
      nome: 'BI Comercial',
      criada_em: '2026-12-04T16:00:00.000Z',
      anterior_valida_ate: null,
    };
    const chamar = vi
      .fn()
      .mockResolvedValueOnce(conectorReativado)
      .mockResolvedValueOnce(chaveReativada);

    const servico = servicoIntegracaoDaEmpresa(chamar);
    await expect(
      servico.reativar(id, {
        entidades: ['produto', 'cliente'],
        recebe_pedidos: false,
        escopos: ['produtos:ler', 'clientes:ler'],
        nome: 'BI Comercial',
      }),
    ).resolves.toEqual(chaveReativada);

    expect(chamar).toHaveBeenNthCalledWith(1, '/integracao/conectores/' + id, {
      method: 'PATCH',
      body: { entidades: ['produto', 'cliente'], recebe_pedidos: false, ativo: true },
    });
    expect(chamar).toHaveBeenNthCalledWith(2, '/integracao/conectores/' + id + '/chave', {
      method: 'POST',
      body: { escopos: ['produtos:ler', 'clientes:ler'], nome: 'BI Comercial' },
    });
  });

  it('envia entidades e recebe_pedidos junto com nome, nome_credencial e escopos no PATCH de edição (r2)', async () => {
    const conectorAtualizado = {
      id,
      conector_id: 'erp-matriz',
      nome: 'ERP Matriz',
      tipo: 'conector' as const,
      ativo: true,
      recebe_pedidos: true,
      aceita_cancelamento: false,
      entidades: ['produto' as const, 'produto_unidade' as const],
      ips_permitidos: [],
      versao_conector: '1.2.0',
      situacao_versao: 'em_dia' as const,
      ultimo_sinal_em: null,
      saude: 'ok' as const,
      chave: null,
      chave_copiavel: true,
      criado_em: '2026-12-01T10:00:00.000Z',
    };
    const chamar = vi.fn().mockResolvedValueOnce(conectorAtualizado);
    const servico = servicoIntegracaoDaEmpresa(chamar);
    const payload = {
      nome: 'ERP Matriz',
      nome_credencial: 'ERP Matriz',
      escopos: ['produtos:ler' as const, 'pedidos:ler' as const],
      entidades: ['produto' as const, 'produto_unidade' as const],
      recebe_pedidos: true,
    };

    await expect(servico.atualizar(id, payload)).resolves.toEqual(conectorAtualizado);
    expect(chamar).toHaveBeenCalledWith('/integracao/conectores/' + id, {
      method: 'PATCH',
      body: payload,
    });
  });

  it('copia somente após reautenticação pela rota da sessão, com a senha no corpo', async () => {
    const resposta = { chave: 'x'.repeat(32), prefixo: 'demo' };
    const chamar = vi.fn().mockResolvedValue(resposta);
    const servico = servicoIntegracaoDaEmpresa(chamar);
    await expect(servico.copiarChave(id, '')).rejects.toThrow();
    expect(chamar).not.toHaveBeenCalled();
    await expect(servico.copiarChave(id, 'teste-sintetico')).resolves.toEqual(resposta);
    expect(chamar).toHaveBeenCalledWith('/integracao/conectores/' + id + '/chave/copia', { method: 'POST', body: { senha: 'teste-sintetico' } });
  });

  it('descarta a resposta da cópia e as operações pendentes se a sessão mudar durante a requisição', async () => {
    let ativa = true;
    const chamar = vi.fn(async () => {
      ativa = false;
      return { chave: 'x'.repeat(32), prefixo: 'demo' };
    });
    const servico = servicoIntegracaoDaEmpresa(chamar, () => ativa);
    await expect(servico.copiarChave(id, 'senha-sintetica')).rejects.toThrow('A sessão da empresa mudou.');
    await expect(servico.gerarChave(id)).rejects.toThrow('A sessão da empresa mudou.');
    expect(chamar).toHaveBeenCalledTimes(1);
  });

  it('recusa identificador e respostas que não satisfazem os contratos oficiais', async () => {
    const chamar = vi.fn().mockResolvedValue({});
    const servico = servicoIntegracaoDaEmpresa(chamar);
    await expect(servico.gerarChave('id-invalido')).rejects.toThrow();
    expect(chamar).not.toHaveBeenCalled();
    await expect(servico.listar()).rejects.toThrow();
    await expect(servico.baixarConector()).rejects.toThrow();
    expect(chamar).toHaveBeenLastCalledWith('/integracao/conector/download', { method: 'POST', body: {} });
  });

  it('consulta e altera o modo de integração via GET/PUT /integracao/modo (fluxo hub_proprio -> em_virada_validacao -> consumidor_erp_rest)', async () => {
    const modoInicial = {
      modo: 'hub_proprio' as const,
      origem: 'padrao' as const,
      alterado_em: null,
      alterado_por_usuario_id: null,
      motivo: null,
      virada_iniciada_em: null,
      virada_concluida_em: null,
      ultima_reconciliacao_em: null,
      reconciliacao_ok: false,
      transicoes_permitidas: ['em_virada_validacao' as const],
    };
    const modoVirada = {
      ...modoInicial,
      modo: 'em_virada_validacao' as const,
      origem: 'configurado' as const,
      alterado_em: '2026-12-04T15:00:00.000Z',
      virada_iniciada_em: '2026-12-04T15:00:00.000Z',
      transicoes_permitidas: ['consumidor_erp_rest' as const, 'hub_proprio' as const],
    };
    const modoConsumidor = {
      ...modoVirada,
      modo: 'consumidor_erp_rest' as const,
      reconciliacao_ok: true,
      virada_concluida_em: '2026-12-04T15:10:00.000Z',
      transicoes_permitidas: ['hub_proprio' as const],
    };

    const chamar = vi
      .fn()
      .mockResolvedValueOnce(modoInicial)
      .mockResolvedValueOnce(modoVirada)
      .mockResolvedValueOnce(modoConsumidor);
    const servico = servicoIntegracaoDaEmpresa(chamar);
    const sinal = new AbortController().signal;

    await expect(servico.lerModo(sinal)).resolves.toEqual(modoInicial);
    expect(chamar).toHaveBeenNthCalledWith(1, '/integracao/modo', { signal: sinal });

    await expect(servico.alterarModo({ modo: 'em_virada_validacao', motivo: 'Início' })).resolves.toEqual(modoVirada);
    expect(chamar).toHaveBeenNthCalledWith(2, '/integracao/modo', {
      method: 'PUT',
      body: { modo: 'em_virada_validacao', motivo: 'Início' },
    });

    await expect(
      servico.alterarModo({ modo: 'consumidor_erp_rest', reconciliacao_ok: true, pedido_teste_validado: true }),
    ).resolves.toEqual(modoConsumidor);
    expect(chamar).toHaveBeenNthCalledWith(3, '/integracao/modo', {
      method: 'PUT',
      body: { modo: 'consumidor_erp_rest', reconciliacao_ok: true, pedido_teste_validado: true },
    });
  });

  it('gerencia a conexão com o Macuxi ERP via GET/PUT/DELETE /integracao/conexao-erp, /testar e /rotacionar-webhook', async () => {
    const testeOk = {
      ok: true,
      status_http: 200,
      codigo_erro: null,
      mensagem: 'Conexão com o Macuxi ERP validada com sucesso.',
      latencia_ms: 85,
      testado_em: '2026-12-04T15:01:00.000Z',
      escopo_insuficiente: false,
    };
    const teste403 = {
      ok: false,
      status_http: 403,
      codigo_erro: 'ESCOPO_INSUFICIENTE',
      mensagem: 'Chave sem escopo necessário.',
      latencia_ms: 95,
      testado_em: '2026-12-04T15:02:00.000Z',
      escopo_insuficiente: true,
    };
    const rotacao = {
      conexao: { ...resumoConexaoBase, webhook_rotacao_ativa: true, webhook_rotacao_expira_em: '2026-12-05T15:03:00.000Z' },
      webhook_segredo_gerado: 'whsec_gerado_sintetico_123456',
      rotacao_expira_em: '2026-12-05T15:03:00.000Z',
    };

    const chamar = vi
      .fn()
      .mockResolvedValueOnce({ conexao: resumoConexaoBase, webhook_url: resumoConexaoBase.webhook_url })
      .mockResolvedValueOnce({ conexao: resumoConexaoBase, webhook_segredo_gerado: 'whsec_gerado_sintetico_000001' })
      .mockResolvedValueOnce(testeOk)
      .mockResolvedValueOnce(teste403)
      .mockResolvedValueOnce(rotacao)
      .mockResolvedValueOnce({ desativada: true, id: conexaoId });

    const servico = servicoIntegracaoDaEmpresa(chamar);

    await expect(servico.lerConexaoErp()).resolves.toEqual({
      conexao: resumoConexaoBase,
      webhook_url: resumoConexaoBase.webhook_url,
    });
    expect(chamar).toHaveBeenNthCalledWith(1, '/integracao/conexao-erp', { signal: undefined });

    await expect(
      servico.salvarConexaoErp({
        url_base: 'https://erp.macuxifdv.com.br',
        conector_id: 'macuxi-fdv-norte',
        chave_api: 'mk_live_sintetica_1234567890',
        cadencia_delta_min: 15,
        webhook_ativo: true,
      }),
    ).resolves.toMatchObject({
      conexao: resumoConexaoBase,
      webhook_segredo_gerado: 'whsec_gerado_sintetico_000001',
    });
    expect(chamar).toHaveBeenNthCalledWith(2, '/integracao/conexao-erp', {
      method: 'PUT',
      body: {
        url_base: 'https://erp.macuxifdv.com.br',
        conector_id: 'macuxi-fdv-norte',
        chave_api: 'mk_live_sintetica_1234567890',
        cadencia_delta_min: 15,
        webhook_ativo: true,
        ativo: true,
      },
    });

    await expect(servico.testarConexaoErp()).resolves.toEqual(testeOk);
    expect(chamar).toHaveBeenNthCalledWith(3, '/integracao/conexao-erp/testar', { method: 'POST', body: {} });

    await expect(servico.testarConexaoErp()).resolves.toEqual(teste403);
    expect(chamar).toHaveBeenNthCalledWith(4, '/integracao/conexao-erp/testar', { method: 'POST', body: {} });

    await expect(servico.rotacionarWebhookErp()).resolves.toEqual(rotacao);
    expect(chamar).toHaveBeenNthCalledWith(5, '/integracao/conexao-erp/rotacionar-webhook', { method: 'POST', body: {} });

    await expect(servico.desativarConexaoErp()).resolves.toEqual({ desativada: true, id: conexaoId });
    expect(chamar).toHaveBeenNthCalledWith(6, '/integracao/conexao-erp', { method: 'DELETE' });
  });
});
