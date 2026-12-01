/**
 * T-0219 (RN-CORE-67, ADR 0086; desenho docs/desenho/T-0219.md §2, §8 e §10) — link fixo e permanente do APK:
 * `GET /v1/apps/baixar/:variante`, público, igual para todos os clientes. API REAL (`createApp` + 8 módulos + Postgres como
 * macuxi_app, fixture dois-tenants) com a porta dos pacotes REAL (`criarPacotesS3`) sobre o S3 FALSO local
 * (`apps/api/test/s3-falso.ts`, que confere a assinatura). Nunca contra o bucket real. Matriz: docs/testes/T-0219.md.
 *  - LF-01 critério 1: 302 sem token para a URL assinada do APK vigente (Campo e Gestão), `no-store`, `no-referrer`, corpo vazio,
 *          sem cookie e sem dado de tenant; o 302 seguido baixa o APK; com token de A ou de B a resposta é a mesma;
 *  - LF-02 critério 2: `apk-publicar` grava a 1.0.46 e o MESMO link passa a entregar a 1.0.46 no clique seguinte;
 *  - LF-03 critério 3: 61º clique do mesmo IP e app em 5 min = 429 `MUITAS_TENTATIVAS` com `Retry-After`; outro IP e outro app seguem;
 *  - LF-04 critério 4: sem `ultimo.json` = 404 `APP_SEM_PACOTE`; variante desconhecida = 404 `APP_NAO_ENCONTRADO`; sem S3 ou bucket
 *          fora = 503; nenhum corpo cita bucket, chave nem arquivo; todos `no-store`;
 *  - LF-05 critério 5: log (trace) sem a URL assinada; nenhuma auditoria `core.app_download_link`/`core.app_apk_link`;
 *  - LF-07 critério 7: `POST /v1/core/apps/download` = 404 de rota;
 *  - LF-10 critério 10: destino `loja` no Campo = 302 para a Play Store sem tocar na porta (espiã que lança); Gestão segue no APK;
 *          a mesma API recriada sem destino volta ao APK no mesmo endereço; limite e variante valem na loja; o `app/apk` segue
 *          entregando o APK com destino loja; `apk_url` do contrato antigo = o link fixo nos dois destinos.
 * O critério 8 (mesmo link em dois tenants) está em apps-novidades-t0218.test.ts (AN-06) e no e2e da página Apps.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { LinkApkProprioSchema } from '@macuxi/core/contracts';
import { ROTA_CORE_APP_APK, SERVICO_PACOTES_DESLIGADO, VALIDADE_LINK_PACOTE_S, type ServicoPacotes } from '@macuxi/platform-sdk';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opcoesLogger } from '../../../apps/api/src/config';
import { criarClienteS3 } from '../../../apps/api/src/armazenamento-s3';
import { publicarPacote } from '../../../apps/api/src/cli/publicar-pacote';
import { criarPacotesS3 } from '../../../apps/api/src/pacotes';
import { CRED_TESTE, subirS3Falso, type S3Falso } from '../../../apps/api/test/s3-falso';
import { A, B, comToken, erroDe, novoIp, subirApi, type ApiDeTeste } from '../apoio/api';

const URL_PUBLICA = 'https://api.teste.macuxi.invalid';
const LINK = (v: 'campo' | 'gestao') => `${URL_PUBLICA}/v1/apps/baixar/${v}`;
const CAMINHO = (v: string) => `/v1/apps/baixar/${v}`;
const LOJA_CAMPO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo';
const APK = {
  campo: { arquivo: 'Campo-Oficial-v1.0.45.apk', versao: '1.0.45', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x63, 0x34, 0x35]) },
  gestao: { arquivo: 'Gestao-Oficial-v1.0.45.apk', versao: '1.0.45', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x67, 0x34, 0x35]) },
};
const APK_CAMPO_NOVO = { arquivo: 'Campo-Oficial-v1.0.46.apk', versao: '1.0.46', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x63, 0x34, 0x36]) };
/** Texto que nunca aparece em corpo de erro do link fixo (bucket, chave do objeto, caminho interno, arquivo). */
const INTERNOS = ['macuxi-teste', 'pacotes/', 'ultimo.json', '.apk', 'X-Amz', 'https://'];

type Modo = 's3' | 'desligado' | 'vazio';

describe.skipIf(semBanco())('T-0219 — link fixo do APK (createApp real × Postgres × S3 falso)', () => {
  let s3: S3Falso;
  let api: ApiDeTeste;
  let modo: Modo = 's3';
  const linhasLog: string[] = [];
  const urlsAssinadas: string[] = [];
  const tk = { vendedorA: '', adminA: '', adminB: '' };

  const cliente = () => criarClienteS3({ endpoint: s3.endpoint, regiao: CRED_TESTE.regiao, bucket: s3.bucket, chaveId: CRED_TESTE.chaveId, segredo: CRED_TESTE.segredo });
  /** Porta real sobre o S3 falso, trocável: `vazio` = prefixo sem nada publicado; `desligado` = servidor sem S3. */
  function portaTrocavel(): ServicoPacotes {
    const real = criarPacotesS3(cliente(), { prefixo: 'pacotes/', validadeS: VALIDADE_LINK_PACOTE_S.padrao, log: { warn: () => undefined } });
    const vazio = criarPacotesS3(cliente(), { prefixo: 'vazio/', validadeS: VALIDADE_LINK_PACOTE_S.padrao, log: { warn: () => undefined } });
    const atual = () => (modo === 's3' ? real : modo === 'vazio' ? vazio : SERVICO_PACOTES_DESLIGADO);
    return {
      disponivel: () => atual().disponivel(),
      linkDoUltimo: (p) => atual().linkDoUltimo(p),
      manifestoDoUltimo: (p) => atual().manifestoDoUltimo!(p),
    };
  }

  const baixar = (a: ApiDeTeste, v: string, o: { ip?: string; headers?: Record<string, string>; method?: 'GET' | 'HEAD' } = {}): Promise<LightMyRequestResponse> =>
    a.app.inject({ method: o.method ?? 'GET', url: CAMINHO(v), remoteAddress: o.ip ?? novoIp(), headers: o.headers ?? {} });

  /** 302 do destino `apk`: confere os cabeçalhos do critério 1 e guarda a URL (segredo) para a varredura do log. */
  function redirecionamentoApk(r: LightMyRequestResponse, variante: 'campo' | 'gestao', arquivo: string): URL {
    expect(r.statusCode, r.body).toBe(302);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.body).toBe('');
    const local = String(r.headers.location);
    urlsAssinadas.push(local);
    const u = new URL(local);
    expect(u.origin).toBe(new URL(s3.endpoint).origin);
    expect(decodeURIComponent(u.pathname).endsWith(`/pacotes/${variante}/${arquivo}`), u.pathname).toBe(true);
    expect(u.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    const validade = Number(u.searchParams.get('X-Amz-Expires'));
    expect(validade).toBeGreaterThan(0);
    expect(validade).toBeLessThanOrEqual(VALIDADE_LINK_PACOTE_S.max); // curta: nunca as 24 h da ADR 0074
    return u;
  }

  function semDadoDeTenant(r: LightMyRequestResponse) {
    const tudo = `${JSON.stringify(r.headers)}\n${r.body}`;
    for (const t of [A, B]) for (const proibido of [t.tenantId, t.codigo]) expect(tudo).not.toContain(proibido);
  }

  beforeAll(async () => {
    s3 = await subirS3Falso();
    // hora-fixa-ok: a assinatura segue o relógio real; o instante é só o `publicado_em` do manifesto
    for (const v of ['campo', 'gestao'] as const) await publicarPacote(cliente(), 'pacotes/', { produto: v, ...APK[v], agora: new Date() });
    api = await subirApi({
      logger: { ...opcoesLogger('trace'), stream: { write: (s: string) => void linhasLog.push(s) } },
      pacotes: portaTrocavel(),
      urlApiPublica: URL_PUBLICA,
    });
    tk.vendedorA = (await api.sessao('vendedor@exemplo.com.br', A)).access_token;
    tk.adminA = (await api.sessao('admin@exemplo.com.br', A)).access_token;
    tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
  }, 180_000);

  afterAll(async () => {
    await api?.fechar();
    await s3?.fechar();
  });

  describe('LF-01 critério 1: 302 sem token para a URL assinada da vigente', () => {
    it('Campo e Gestão: 302 com no-store e no-referrer, corpo vazio, sem cookie; o 302 seguido baixa o APK; nada de tenant', async () => {
      for (const v of ['campo', 'gestao'] as const) {
        const r = await baixar(api, v);
        const u = redirecionamentoApk(r, v, APK[v].arquivo);
        semDadoDeTenant(r);
        const arq = await fetch(u);
        expect(arq.status, v).toBe(200);
        expect(new Uint8Array(await arq.arrayBuffer()), v).toEqual(APK[v].bytes);
      }
    });

    it('com Authorization de A ou de B a resposta é a mesma (o link não depende de tenant)', async () => {
      const respostas = await Promise.all([baixar(api, 'campo'), baixar(api, 'campo', { headers: comToken(tk.adminA) }), baixar(api, 'campo', { headers: comToken(tk.adminB) })]);
      const caminhos = respostas.map((r) => decodeURIComponent(redirecionamentoApk(r, 'campo', APK.campo.arquivo).pathname));
      expect(new Set(caminhos).size).toBe(1);
      for (const r of respostas) semDadoDeTenant(r);
    });
  });

  describe('LF-02 critério 2: versão nova, mesmo link', () => {
    it('publicada a 1.0.46 (novo ultimo.json), o mesmo GET já redireciona ao arquivo novo, sem esperar o cache de 5 min', async () => {
      redirecionamentoApk(await baixar(api, 'campo'), 'campo', APK.campo.arquivo);
      // hora-fixa-ok: só o `publicado_em` do manifesto novo
      await publicarPacote(cliente(), 'pacotes/', { produto: 'campo', ...APK_CAMPO_NOVO, agora: new Date() });
      try {
        const u = redirecionamentoApk(await baixar(api, 'campo'), 'campo', APK_CAMPO_NOVO.arquivo);
        expect(new Uint8Array(await (await fetch(u)).arrayBuffer())).toEqual(APK_CAMPO_NOVO.bytes);
      } finally {
        await publicarPacote(cliente(), 'pacotes/', { produto: 'campo', ...APK.campo, agora: new Date() }); // hora-fixa-ok
      }
    });
  });

  describe('LF-03 critério 3: limite por IP e app', () => {
    it('60 cliques passam; o 61º = 429 MUITAS_TENTATIVAS com Retry-After e no-store; outro IP e o outro app do mesmo IP seguem com 302', async () => {
      const ip = novoIp();
      for (let i = 1; i <= 60; i++) expect((await baixar(api, 'campo', { ip })).statusCode, `clique ${i}`).toBe(302);
      const r = await baixar(api, 'campo', { ip });
      expect(r.statusCode, r.body).toBe(429);
      expect(erroDe(r).codigo).toBe('MUITAS_TENTATIVAS');
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers.location).toBeUndefined();
      expect((await baixar(api, 'campo')).statusCode).toBe(302);
      expect((await baixar(api, 'gestao', { ip })).statusCode).toBe(302);
    });
  });

  describe('LF-04 critério 4: sem pacote, variante desconhecida, sem armazenamento', () => {
    const conferirErro = (r: LightMyRequestResponse, status: number, codigo: string, nome: string) => {
      expect(r.statusCode, `${nome}: ${r.body}`).toBe(status);
      expect(erroDe(r).codigo, nome).toBe(codigo);
      expect(r.headers['cache-control'], nome).toBe('no-store');
      expect(r.headers.location, nome).toBeUndefined();
      for (const i of INTERNOS) expect(r.body, `${nome} ${i}`).not.toContain(i);
    };

    it('variante fora da lista (conector, web, Campo, CAMPO, vazio codificado) = 404 APP_NAO_ENCONTRADO', async () => {
      for (const v of ['conector', 'web', 'Campo', 'CAMPO', 'campo%20']) conferirErro(await baixar(api, v), 404, 'APP_NAO_ENCONTRADO', v);
    });

    it('sem ultimo.json = 404 APP_SEM_PACOTE; sem S3 = 503 ARMAZENAMENTO_INDISPONIVEL; bucket fora (500) = 503', async () => {
      try {
        modo = 'vazio';
        for (const v of ['campo', 'gestao']) conferirErro(await baixar(api, v), 404, 'APP_SEM_PACOTE', `vazio ${v}`);
        modo = 'desligado';
        for (const v of ['campo', 'gestao']) conferirErro(await baixar(api, v), 503, 'ARMAZENAMENTO_INDISPONIVEL', `desligado ${v}`);
        modo = 's3';
        s3.falharProxima(500);
        conferirErro(await baixar(api, 'campo'), 503, 'ARMAZENAMENTO_INDISPONIVEL', 'bucket 500');
      } finally {
        modo = 's3';
      }
      expect((await baixar(api, 'campo')).statusCode).toBe(302);
    });
  });

  describe('LF-07 critério 7: o fluxo antigo de gerar link saiu', () => {
    it('POST /v1/core/apps/download = 404 de rota (com e sem token), sem link no corpo', async () => {
      for (const token of [null, tk.adminA]) {
        const r = await api.app.inject({ method: 'POST', url: '/v1/core/apps/download', payload: { variante: 'campo' }, headers: comToken(token) });
        expect(r.statusCode, r.body).toBe(404);
        expect(r.body).not.toContain('https://');
      }
    });
  });

  describe('LF-05 critério 5: nada de URL assinada em log nem auditoria', () => {
    it('o app/apk (vendedor) segue devolvendo o APK assinado, sem auditoria', async () => {
      const r = await api.app.inject({ method: 'POST', url: ROTA_CORE_APP_APK, payload: {}, headers: comToken(tk.vendedorA), remoteAddress: novoIp() });
      expect(r.statusCode, r.body).toBe(200);
      const l = LinkApkProprioSchema.parse(r.json());
      expect(l).toMatchObject({ variante: 'campo', versao: APK.campo.versao, arquivo: APK.campo.arquivo });
      urlsAssinadas.push(l.url);
    });

    it('log da API (trace) sem as URLs assinadas nem X-Amz-Signature; nenhuma linha de auditoria do link do app', async () => {
      expect(urlsAssinadas.length).toBeGreaterThan(3);
      const log = linhasLog.join('');
      expect(log.length).toBeGreaterThan(0);
      for (const u of urlsAssinadas) {
        expect(log).not.toContain(u);
        expect(log).not.toContain(new URL(u).searchParams.get('X-Amz-Signature')!);
      }
      expect(log).not.toContain('X-Amz-Signature');
      const n = await api.admin.query<{ n: number }>("select count(*)::int as n from plataforma.auditoria where acao in ('core.app_download_link', 'core.app_apk_link')");
      expect(n.rows[0]!.n).toBe(0);
    });
  });

  describe('LF-10 critério 10: destino por app (APK ou Play Store), mesmo endereço', () => {
    let loja: ApiDeTeste;
    /** Espiã: armada, qualquer método conta e LANÇA (o destino loja não pode tocar no bucket). */
    const espia = { armada: false, chamadas: 0 };
    function portaEspia(): ServicoPacotes {
      const base = portaTrocavel();
      const guarda = <T>(f: () => T): T => {
        if (espia.armada) {
          espia.chamadas++;
          throw new Error('o destino loja não pode tocar na porta dos pacotes');
        }
        return f();
      };
      return {
        disponivel: () => guarda(() => base.disponivel()),
        linkDoUltimo: (p) => guarda(() => base.linkDoUltimo(p)),
        manifestoDoUltimo: (p) => guarda(() => base.manifestoDoUltimo!(p)),
      };
    }
    /** Só o clique no Campo com a porta armada. */
    async function cliqueCampoArmado(a: ApiDeTeste, ip?: string) {
      espia.armada = true;
      try {
        return await baixar(a, 'campo', ip ? { ip } : {});
      } finally {
        espia.armada = false;
      }
    }

    beforeAll(async () => {
      loja = await subirApi({ pacotes: portaEspia(), urlApiPublica: URL_PUBLICA, destinosApp: { campo: LOJA_CAMPO } });
    }, 180_000);
    afterAll(async () => {
      await loja?.fechar();
    });

    it('apk → loja: Campo = 302 para a Play Store (no-store, no-referrer, corpo vazio) com ZERO chamadas à porta; Gestão segue no APK', async () => {
      const antes = espia.chamadas;
      const r = await cliqueCampoArmado(loja);
      expect(r.statusCode, r.body).toBe(302);
      expect(r.headers.location).toBe(LOJA_CAMPO);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.headers['referrer-policy']).toBe('no-referrer');
      expect(r.body).toBe('');
      expect(espia.chamadas - antes).toBe(0);
      redirecionamentoApk(await baixar(loja, 'gestao'), 'gestao', APK.gestao.arquivo);
    });

    it('loja sem pacote e sem armazenamento: ainda 302 para a loja (nem 404 APP_SEM_PACOTE nem 503)', async () => {
      try {
        for (const m of ['vazio', 'desligado'] as const) {
          modo = m;
          const r = await cliqueCampoArmado(loja);
          expect(r.statusCode, `${m}: ${r.body}`).toBe(302);
          expect(r.headers.location).toBe(LOJA_CAMPO);
        }
      } finally {
        modo = 's3';
      }
      expect(espia.chamadas).toBe(0);
    });

    it('limite e variante valem no destino loja: 61º = 429 com Retry-After; /conector = 404', async () => {
      const ip = novoIp();
      for (let i = 1; i <= 60; i++) expect((await cliqueCampoArmado(loja, ip)).statusCode, `clique ${i}`).toBe(302);
      const r = await cliqueCampoArmado(loja, ip);
      expect(r.statusCode, r.body).toBe(429);
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
      const c = await baixar(loja, 'conector');
      expect(c.statusCode).toBe(404);
      expect(erroDe(c).codigo).toBe('APP_NAO_ENCONTRADO');
      expect(espia.chamadas).toBe(0);
    });

    it('loja → apk: a API sem destino (a principal) responde no MESMO endereço com o APK assinado do ultimo.json', async () => {
      redirecionamentoApk(await baixar(api, 'campo'), 'campo', APK.campo.arquivo);
    });

    it('app instalado com destino loja: POST app/apk devolve o APK assinado da vigente, nunca a loja', async () => {
      const token = (await loja.sessao('vendedor@exemplo.com.br', A)).access_token;
      const r = await loja.app.inject({ method: 'POST', url: ROTA_CORE_APP_APK, payload: {}, headers: comToken(token), remoteAddress: novoIp() });
      expect(r.statusCode, r.body).toBe(200);
      const l = LinkApkProprioSchema.parse(r.json());
      expect(l).toMatchObject({ variante: 'campo', versao: APK.campo.versao, arquivo: APK.campo.arquivo });
      expect(l.url).not.toContain('play.google.com');
    });

    it('página Apps igual nos dois destinos: GET /v1/core/apps/novidades do admin A devolve o mesmo link fixo com apk e com loja', async () => {
      const links: string[][] = [];
      for (const a of [api, loja]) {
        const token = (await a.sessao('admin@exemplo.com.br', A)).access_token;
        const r = await a.app.inject({ method: 'GET', url: '/v1/core/apps/novidades', headers: comToken(token), remoteAddress: novoIp() });
        expect(r.statusCode, r.body).toBe(200);
        links.push((r.json() as { apps: { link: string | null }[] }).apps.map((x) => x.link ?? ''));
      }
      expect(links[0]![0]).toBe(LINK('campo')); // o Gestão depende da licença do Gestor no tenant (fora deste critério)
      expect(links[1]).toEqual(links[0]);
    });

    it('apk_url do contrato antigo de /v1/app/versao = o link fixo, com destino apk e com loja', async () => {
      for (const [nome, a] of [
        ['apk', api],
        ['loja', loja],
      ] as const) {
        for (const v of ['campo', 'gestao'] as const) {
          const r = await a.app.inject({ method: 'GET', url: `/v1/app/versao?variante=${v}` });
          expect(r.statusCode, `${nome} ${v}: ${r.body}`).toBe(200);
          expect((r.json() as { apk_url: string }).apk_url, `${nome} ${v}`).toBe(LINK(v));
        }
      }
    });
  });
});
