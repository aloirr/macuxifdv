/**
 * T-0219 (ADR 0086, RN-CORE-67): rota pública com `redireciona` (o link fixo do app, `GET /v1/apps/baixar/:variante`). Só no
 * core, só `GET`, sem nenhuma outra forma de resposta; a recusa vale na subida (`definirModuloApi` e montagem da API).
 */
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { definirModuloApi, problemasRotaPublica, type ContextoPublico, type RedirecionamentoPublico, type RotaPublica } from './api';
import { linkFixoDoApp, URL_API_PUBLICA_PADRAO } from './app-versao';
import { defineModule } from './manifesto';
import { criarServicoPacotesMemoria } from './pacotes';

const core = defineModule({ id: 'core', versao: '1.0.0', perfis: ['admin'] });

const linkFixo = (r: Partial<RotaPublica> = {}): RotaPublica => ({
  metodo: 'GET',
  caminho: 'apps/baixar/:variante',
  redireciona: true,
  params: z.object({ variante: z.string().max(20) }).strict(),
  limite: { max: 60, janelaMs: 300_000 },
  executar: async (ctx): Promise<RedirecionamentoPublico> => {
    const link = await ctx.pacotes?.linkDoUltimo('campo');
    return { local: link?.url ?? 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo' };
  },
  ...r,
});

describe('rota pública com redireciona (T-0219, ADR 0086)', () => {
  it('o core declara GET apps/baixar/:variante com redireciona', () => {
    expect(problemasRotaPublica('core', linkFixo())).toEqual([]);
    expect(definirModuloApi({ manifesto: core, rotasPublicas: [linkFixo()] }).rotasPublicas?.[0]?.redireciona).toBe(true);
  });

  it('recusa redireciona fora do core, fora do GET e com corpo, cache, conexao, cookieSessao, tipoConteudo, nomeArquivo ou status', () => {
    const p = (r: Partial<RotaPublica>, modulo = 'core') => problemasRotaPublica(modulo, linkFixo(r)).join('\n');
    expect(p({}, 'integracao')).toMatch(/redireciona só no manifesto core/);
    expect(p({ metodo: 'POST' })).toMatch(/redireciona só em GET/);
    expect(p({ corpo: z.object({}) })).toMatch(/não usa corpo/);
    expect(p({ cache: { maxAgeSegundos: 60 } })).toMatch(/não usa cache/);
    expect(p({ conexao: 'portal' })).toMatch(/não usa conexao/);
    expect(p({ cookieSessao: { papel: 'emitir', validadeSegundos: 60 } })).toMatch(/não usa cookieSessao/);
    expect(p({ status: 200 })).toMatch(/não usa status/);
    expect(p({ tipoConteudo: 'application/pdf', nomeArquivo: 'a.pdf' })).toMatch(/não usa tipoConteudo/);
    expect(p({ redireciona: false as never })).toMatch(/redireciona só aceita true/);
    expect(() => definirModuloApi({ manifesto: core, rotasPublicas: [linkFixo({ metodo: 'POST' })] })).toThrow(/redireciona só em GET/);
  });

  it('rota pública sem redireciona não muda (login do core segue válido)', () => {
    expect(problemasRotaPublica('core', linkFixo({ redireciona: undefined, metodo: 'POST', caminho: 'auth/login', corpo: z.object({}) }))).toEqual([]);
  });

  it('o executar lê ctx.pacotes e devolve { local }', async () => {
    const ctx = {
      params: { variante: 'campo' },
      pacotes: criarServicoPacotesMemoria({ campo: { versao: '1.0.46', arquivo: 'campo.apk' } }),
      destinosApp: {},
    } as unknown as ContextoPublico;
    const r = (await linkFixo().executar(ctx)) as RedirecionamentoPublico;
    expect(r.local).toMatch(/^https:\/\/pacotes\.teste\/campo\/campo\.apk\?/);
    expect(linkFixoDoApp(URL_API_PUBLICA_PADRAO, 'campo').endsWith('/v1/apps/baixar/campo')).toBe(true);
  });
});
