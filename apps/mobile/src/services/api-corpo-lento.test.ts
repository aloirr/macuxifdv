import { afterEach, expect, it, vi } from 'vitest';
import { ApiClient, NetworkError } from './api';
import { transporteV1 } from './transporte';
import {
  criarArmazenamentoEmMemoria,
  criarMotorSync,
  criarRegistroSync,
  definirEntidadeSync,
  defineModule,
} from '@macuxi/platform-sdk';
import { z } from 'zod';

function corpoInterrompido(signal: AbortSignal) {
  const stream = new ReadableStream({
    start(controller) {
      signal.addEventListener(
        'abort',
        () => controller.error(new DOMException('Tempo esgotado', 'AbortError')),
        { once: true },
      );
    },
  });
  return new Response(stream);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('aborta a leitura de um corpo JSON que parou depois dos cabeçalhos', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => corpoInterrompido(init.signal)),
  );
  const api = new ApiClient('https://exemplo.invalid', null);
  let erro: unknown;
  const pedido = api.request('GET', '/sync/pull').catch((e) => {
    erro = e;
  });
  await vi.advanceTimersByTimeAsync(11_999);
  expect(erro).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(erro).toBeInstanceOf(NetworkError);
  await pedido;
});

it('mantém o item pendente após interrupção e reenvia o mesmo UUID e conteúdo', async () => {
  vi.useFakeTimers();
  const envios: unknown[][] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const { itens } = JSON.parse(init.body);
      envios.push(itens);
      if (envios.length === 1) return corpoInterrompido(init.signal);
      return Response.json({
        resultados: itens.map((i: { id: string }) => ({ id: i.id, status: 'aceito' })),
      });
    }),
  );
  const api = new ApiClient('https://exemplo.invalid', null);
  const registro = criarRegistroSync([
    defineModule({ id: 'core', versao: '1.0.0', perfis: ['vendedor'], sync: ['visita'] }),
  ]);
  registro.registrar(
    definirEntidadeSync({
      nome: 'visita',
      modulo: 'core',
      direcao: 'ambos',
      conflito: 'somente_insercao',
      schema: z.object({ texto: z.string() }),
    }),
  );
  const armazenamento = criarArmazenamentoEmMemoria();
  const motor = () => criarMotorSync({ registro, armazenamento, transporte: transporteV1(() => api) });
  const m = motor();
  await m.carregar();
  await m.aplicarModulosAtivos(['core']);
  const id = '00000000-0000-4000-8000-000000000001';
  const payload = { texto: 'rascunho sintético' };
  await m.enfileirar({ id, entidade: 'visita', payload });
  const primeira = m.enviar();
  await vi.advanceTimersByTimeAsync(12_001);
  expect(m.estado().enviando).toBe(false);
  await primeira;
  expect(m.estado().fila).toMatchObject([{ id, payload, situacao: 'pendente' }]);
  const reaberto = motor();
  await reaberto.carregar();
  expect(reaberto.estado().fila).toMatchObject([{ id, payload, situacao: 'pendente' }]);
  await reaberto.enviar();
  expect(envios).toHaveLength(2);
  expect(envios[1]).toEqual(envios[0]);
  expect(reaberto.estado().fila).toEqual([]);
});
