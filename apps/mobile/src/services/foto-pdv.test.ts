/**
 * T-0147 e T-0186 (RD-2409): o download dos dois visores (`baixarArquivoDoVisor`) — `GET /v1/arquivos/<id>` no-store,
 * com o mesmo limite de tempo e mensagens de falha por formato.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sim = vi.hoisted(() => ({
  locais: new Set<string>(),
  online: true,
  pedidos: [] as { url: string; cache?: string; app: string | null; autenticado: boolean }[],
  resposta: new Uint8Array() as Uint8Array | number | Error,
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-file-system', () => {
  const caminho = (partes: unknown[]) => partes.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class Directory {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = caminho(partes);
    }
  }
  class File {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = caminho(partes);
    }
    get exists() {
      return sim.locais.has(this.uri);
    }
    get size() {
      return 1;
    }
  }
  return { Directory, File, Paths: { document: 'file:///doc' } };
});

import { completarApiUrl } from '@/lib/api-url';
import { definirIdentidadeDoApp } from '@/lib/versao-app';

import { ApiClient } from './api';
import { baixarArquivoDoVisor, carregarFotoPdv, ligarFonteFotoPdv } from './foto-pdv';
import { carregarPdf } from './visor-pdf';

vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
  const headers = new Headers(init.headers);
  sim.pedidos.push({ url, cache: init.cache, app: headers.get('x-macuxi-app'), autenticado: headers.get('authorization') === 'Bearer tok' });
  if (sim.resposta instanceof Error) throw sim.resposta;
  if (typeof sim.resposta === 'number') return new Response(null, { status: sim.resposta });
  return new Response(sim.resposta as unknown as BodyInit);
});

const ID = '0b9f6c3e-6a7d-4c1e-9f0a-2b3c4d5e6f70';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const SEM_INTERNET = { tipo: 'erro', mensagem: 'Sem internet' };
const INDISPONIVEL = { tipo: 'erro', mensagem: 'Não foi possível abrir a foto. Volte e tente de novo.' };
let desligar = () => {};

beforeEach(() => {
  sim.locais.clear();
  sim.pedidos.length = 0;
  sim.online = true;
  sim.resposta = JPEG;
  desligar();
  desligar = ligarFonteFotoPdv(() => new ApiClient(completarApiUrl('https://api.teste/v1/'), 'tok'), () => sim.online);
});

describe('baixarArquivoDoVisor', () => {
  it.each(['campo', 'gestao'] as const)('%s: foto e PDF usam uma única vez o /v1 da base autenticada', async (app) => {
    definirIdentidadeDoApp(app, '1.0.87');
    const bytes = vi.spyOn(ApiClient.prototype, 'bytes');
    try {
      expect(await carregarFotoPdv(ID)).toEqual({ tipo: 'ok', uri: expect.stringMatching(/^data:image\/jpeg;base64,/) });
      sim.resposta = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
      expect(await baixarArquivoDoVisor(ID)).toEqual({ tipo: 'ok', bytes: sim.resposta });
      const pedido = { url: `https://api.teste/v1/arquivos/${ID}`, cache: 'no-store', app: `${app}/1.0.87`, autenticado: true };
      expect(sim.pedidos).toEqual([pedido, pedido]);
      expect(bytes).toHaveBeenCalledWith(`/arquivos/${ID}`, { maxBytes: 20 * 1024 * 1024, timeoutMs: 30_000 });
    } finally {
      bytes.mockRestore();
      definirIdentidadeDoApp(app, null);
    }
  });

  it('sem sinal: "Sem internet" sem pedir nada; a rede que cai no meio também', async () => {
    sim.online = false;
    expect(await baixarArquivoDoVisor(ID)).toEqual(SEM_INTERNET);
    expect(sim.pedidos).toEqual([]);
    sim.online = true;
    sim.resposta = new TypeError('Network request failed');
    expect(await baixarArquivoDoVisor(ID)).toEqual(SEM_INTERNET);
  });

  it.each(['campo', 'gestao'] as const)('%s identifica foto e PDF indisponíveis sem atribuir a falha à conexão', async (app) => {
    definirIdentidadeDoApp(app, '1.0.87');
    try {
      const falhaPdf = { tipo: 'erro', mensagem: 'Não foi possível abrir o PDF. Volte e tente de novo.' };
      sim.resposta = 404;
      expect(await carregarFotoPdv(ID)).toEqual(INDISPONIVEL);
      expect(await carregarPdf(ID)).toEqual(falhaPdf);
      sim.online = false;
      expect(await carregarPdf(ID)).toEqual(SEM_INTERNET);
      desligar();
      expect(await carregarPdf(ID)).toEqual(falhaPdf);
      expect(sim.pedidos).toHaveLength(2);
    } finally {
      definirIdentidadeDoApp(app, null);
    }
  });

  it('orienta a reabrir a foto se o servidor falha, a resposta vem vazia ou a sessão termina', async () => {
    sim.resposta = 404;
    expect(await baixarArquivoDoVisor(ID)).toEqual(INDISPONIVEL);
    sim.resposta = new Uint8Array();
    expect(await baixarArquivoDoVisor(ID)).toEqual(INDISPONIVEL);
    desligar();
    expect(await baixarArquivoDoVisor(ID)).toEqual(INDISPONIVEL);
  });
});

describe('carregarFotoPdv', () => {
  it('a foto deste aparelho abre sem sinal e sem download', async () => {
    sim.online = false;
    sim.locais.add(`file:///doc/fotos/${ID}.jpg`);
    const r = await carregarFotoPdv(ID);
    expect(r.tipo).toBe('ok');
    expect(sim.pedidos).toEqual([]);
  });

  it('sem cópia local: baixa em memória (data: URI); sem sinal, "Sem internet"; bytes que não são imagem, erro', async () => {
    expect(await carregarFotoPdv(ID)).toEqual({ tipo: 'ok', uri: expect.stringMatching(/^data:image\/jpeg;base64,/) });
    sim.online = false;
    expect(await carregarFotoPdv(ID)).toEqual(SEM_INTERNET);
    sim.online = true;
    sim.resposta = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    expect(await carregarFotoPdv(ID)).toEqual(INDISPONIVEL);
  });
});
