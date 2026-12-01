/**
 * T-0219 (ADR 0086, RN-CORE-67): montagem da rota pública com `redireciona` (o link fixo do app), com uma rota de fixture no
 * Core. 302 para o `local` com `Cache-Control: no-store` e `Referrer-Policy: no-referrer`, sem corpo; `no-store` também no 404,
 * no 429 e no 503; `local` fora de `urlDePacoteValida` = 500 sem o valor no log; `ctx.pacotes` e `ctx.destinosApp` só nesta rota;
 * `ctx.cabecalhos` vazio e `ctx.banco.comTenant` lança. Dados fictícios.
 */
import { Writable } from 'node:stream';
import {
  criarServicoPacotesMemoria,
  definirModuloApi,
  ErroHttpModulo,
  SERVICO_PACOTES_DESLIGADO,
  type ContextoPublico,
  type ModuloApi,
  type RotaPublica,
  type VarianteApp,
} from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp, type OpcoesApp } from '../src/app';
import { MODULOS_API } from '../src/modulos';
import { bancoFalso, LICENCAS_PADRAO, modulosDeTeste, opcoesDeTeste } from './apoio';

const coreReal = MODULOS_API.find((m) => m.manifesto.id === 'core') as ModuloApi;
const LOJA_CAMPO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo';
const PACOTES = criarServicoPacotesMemoria({ campo: { versao: '1.0.46', arquivo: 'campo.apk' } });

type Vista = Pick<ContextoPublico, 'cabecalhos' | 'pacotes' | 'destinosApp' | 'email' | 'banco'>;

function montar(op: { executar?: (ctx: ContextoPublico) => Promise<unknown>; extra?: Partial<OpcoesApp>; max?: number } = {}) {
  const vistos: Vista[] = [];
  const outrasVistas: Vista[] = [];
  const redirecionar: RotaPublica = {
    metodo: 'GET',
    caminho: 'teste/baixar/:variante',
    redireciona: true,
    limite: { max: op.max ?? 100, janelaMs: 60_000, chave: (e) => (e.params as { variante: string }).variante },
    executar: async (ctx) => {
      vistos.push(ctx);
      if (op.executar) return op.executar(ctx);
      const variante = (ctx.params as { variante: string }).variante as VarianteApp;
      if (ctx.destinosApp?.[variante]) return { local: ctx.destinosApp[variante] };
      const link = await ctx.pacotes!.linkDoUltimo(variante);
      if (!link) throw new ErroHttpModulo(404, 'APP_SEM_PACOTE', 'O app ainda não foi publicado.');
      return { local: link.url };
    },
  };
  const outra: RotaPublica = {
    metodo: 'GET',
    caminho: 'teste/outra',
    limite: { max: 100, janelaMs: 60_000 },
    executar: async (ctx) => {
      outrasVistas.push(ctx);
      return { ok: true };
    },
  };
  const core = definirModuloApi({ ...coreReal, rotasPublicas: [...(coreReal.rotasPublicas ?? []), redirecionar, outra] });
  const app = createApp({
    ...opcoesDeTeste(LICENCAS_PADRAO, { modulos: modulosDeTeste({ core }), pacotes: PACOTES, ...op.extra }),
    banco: bancoFalso().banco,
  });
  return { app, vistos, outrasVistas };
}

const URL_CAMPO = '/v1/teste/baixar/campo';

describe('rota pública com redireciona (T-0219, ADR 0086)', () => {
  it('302 sem token para o local, no-store e no-referrer, sem corpo e sem cookie; o mesmo com Authorization', async () => {
    const { app } = montar();
    for (const headers of [{}, { authorization: 'Bearer qualquer' }]) {
      const r = await app.inject({ method: 'GET', url: URL_CAMPO, headers });
      expect(r.statusCode, r.body).toBe(302);
      expect(r.headers.location).toMatch(/^https:\/\/pacotes\.teste\/campo\/campo\.apk\?expira=/);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(r.body).toBe('');
    }
  });

  it('HEAD responde igual, sem corpo', async () => {
    const r = await montar().app.inject({ method: 'HEAD', url: URL_CAMPO });
    expect([r.statusCode, r.headers['cache-control'], r.body]).toEqual([302, 'no-store', '']);
    expect(r.headers.location).toMatch(/^https:\/\/pacotes\.teste\//);
  });

  it('o contexto: ctx.pacotes e ctx.destinosApp da API, ctx.cabecalhos vazio, sem e-mail; a outra rota pública não recebe nada disso', async () => {
    const { app, vistos, outrasVistas } = montar({ extra: { destinosApp: { gestao: 'apk' } } });
    await app.inject({ method: 'GET', url: URL_CAMPO, headers: { authorization: 'Bearer x' } });
    await app.inject({ method: 'GET', url: '/v1/teste/outra' });
    const [ctx] = vistos;
    expect(ctx?.pacotes).toBe(PACOTES);
    expect(ctx?.destinosApp).toEqual({ gestao: 'apk' });
    expect(Object.isFrozen(ctx?.destinosApp)).toBe(true);
    expect(ctx?.cabecalhos).toEqual({});
    expect(ctx?.email).toBeUndefined();
    const [outra] = outrasVistas;
    expect(outra?.pacotes).toBeUndefined();
    expect(outra?.destinosApp).toBeUndefined();
  });

  it('destino configurado (PS3): o local é o que a rota devolve, e o destino de um app não vale para o outro', async () => {
    const { app } = montar({ extra: { destinosApp: { campo: LOJA_CAMPO } } });
    expect((await app.inject({ method: 'GET', url: URL_CAMPO })).headers.location).toBe(LOJA_CAMPO);
    const g = await app.inject({ method: 'GET', url: '/v1/teste/baixar/gestao' });
    expect([g.statusCode, g.json().codigo, g.headers['cache-control']]).toEqual([404, 'APP_SEM_PACOTE', 'no-store']);
  });

  it('erros também com no-store: 404 da rota, 503 do armazenamento e 429 com Retry-After', async () => {
    const semArmazenamento = montar({ extra: { pacotes: SERVICO_PACOTES_DESLIGADO } });
    const r503 = await semArmazenamento.app.inject({ method: 'GET', url: URL_CAMPO });
    expect([r503.statusCode, r503.json().codigo, r503.headers['cache-control']]).toEqual([503, 'ARMAZENAMENTO_INDISPONIVEL', 'no-store']);

    const { app } = montar({ max: 1 });
    expect((await app.inject({ method: 'GET', url: URL_CAMPO })).statusCode).toBe(302);
    const r429 = await app.inject({ method: 'GET', url: URL_CAMPO });
    expect([r429.statusCode, r429.json().codigo, r429.headers['cache-control']]).toEqual([429, 'MUITAS_TENTATIVAS', 'no-store']);
    expect(Number(r429.headers['retry-after'])).toBeGreaterThan(0);
    // o limite é por IP e app: outro app e outro IP seguem
    expect((await app.inject({ method: 'GET', url: '/v1/teste/baixar/gestao' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: URL_CAMPO, remoteAddress: '10.0.0.9' })).statusCode).toBe(302);
  });

  it('local fora de urlDePacoteValida = 500, sem o valor no corpo nem no log; http://localhost só fora de produção', async () => {
    const linhas: string[] = [];
    const stream = new Writable({
      write(c: Buffer, _e, cb) {
        linhas.push(c.toString());
        cb();
      },
    });
    const ruins = ['http://localhost:9000/x.apk?X-Amz-Signature=segredo', 'javascript:alert(1)', 'ftp://exemplo.com/x', '', 42];
    for (const local of ruins) {
      const { app } = montar({ executar: async () => ({ local }), extra: { producao: true, logger: { level: 'info', stream } } });
      const r = await app.inject({ method: 'GET', url: URL_CAMPO });
      expect([r.statusCode, r.headers['cache-control'], r.headers.location], String(local)).toEqual([500, 'no-store', undefined]);
      expect(r.body).not.toContain(String(local) || 'local');
    }
    expect(linhas.join('\n')).not.toMatch(/segredo|javascript:|ftp:/);
    const sem = montar({ executar: async () => ({}) });
    expect((await sem.app.inject({ method: 'GET', url: URL_CAMPO })).statusCode).toBe(500);
    const local = montar({ executar: async () => ({ local: 'http://localhost:9000/x.apk' }), extra: { producao: false } });
    expect((await local.app.inject({ method: 'GET', url: URL_CAMPO })).headers.location).toBe('http://localhost:9000/x.apk');
  });

  it('a rota não abre sessão de tenant: ctx.banco.comTenant lança (500)', async () => {
    const { app } = montar({ executar: (ctx) => ctx.banco!.comTenant('00000000-0000-4000-8000-000000000001', async () => ({ local: 'https://x.teste' })) });
    const r = await app.inject({ method: 'GET', url: URL_CAMPO });
    expect([r.statusCode, r.headers['cache-control']]).toEqual([500, 'no-store']);
  });

  it('a API recusa subir com redireciona fora do core ou fora do GET (problemasRotaPublica)', () => {
    const rota: RotaPublica = { metodo: 'POST', caminho: 'x', redireciona: true, limite: { max: 1, janelaMs: 1000 }, executar: async () => ({ local: 'https://x.teste' }) };
    const core = { ...coreReal, rotasPublicas: [rota] } as ModuloApi;
    expect(() => createApp(opcoesDeTeste(LICENCAS_PADRAO, { modulos: modulosDeTeste({ core }) }))).toThrow(/redireciona só em GET/);
  });
});

