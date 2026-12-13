import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiClient } from './api';

const local = 'https://127.0.0.1:18443/v1';
const api = new ApiClient(local, null);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Endereço interno da API', () => {
  it('falhas de transporte em JSON e arquivos não expõem o endereço do build', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error(local)));
    for (const chamada of [() => api.request('GET', '/dados'), () => api.bytes('/foto', { maxBytes: 50 })]) {
      await expect(chamada()).rejects.toMatchObject({ name: 'NetworkError', message: 'Sem conexão com o servidor.' });
    }
  });

  it('oculta uma URL devolvida pelo servidor sem esconder o código da falha', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ codigo: 'RECUSADO', mensagem: local }), { status: 403 })));
    await expect(api.request('GET', '/dados')).rejects.toMatchObject({ code: 'RECUSADO', message: 'Erro 403 do servidor.' });
  });

  it('a verificação de saúde distingue o erro técnico sem devolver a URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('erro', { status: 502 })));
    await expect(api.health('/saude', { exigirHttps: true })).rejects.toMatchObject({
      codigo: 'SERVIDOR_INVALIDO',
      message: 'Servidor indisponível — tente mais tarde',
      detalhes: { motivo: 'erro_do_servidor' },
    });
  });
});
