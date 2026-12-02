import { describe, expect, it, vi } from 'vitest';
import { servicoIntegracaoDaEmpresa } from './empresa-integracao';

const id = 'f0aeb133-7829-4580-86ee-eecff59f557b';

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
});
