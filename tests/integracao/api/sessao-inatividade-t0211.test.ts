/**
 * T-0211 (v1.0.44; ADR 0079, RN-CORE-82): a sessão do BKO e a do portal `config.` acabam depois de 60 min sem uso ou no teto desde
 * o login (12 h no BKO, 8 h no portal); Campo e Gestão não mudam. Conformidade do critério 6 pelo caminho real: `createApp` × Core
 * × Postgres com a 0113 (`core.sessao.canal/iniciada_em/ultimo_uso_em`, `sa_sessao_valida` só leitura, `sa_marcar_uso_portal`).
 * O tempo "passa" no banco (as colunas de início e último uso recuam), nunca no relógio da API. Matriz: docs/testes/T-0211.md.
 *  - S1 BKO: 59 min sem uso passa; 61 min recusa com 401 SESSAO_INATIVA e o texto exato; a família cai no banco;
 *  - S2 BKO: 12 h desde o login recusa com 401 SESSAO_TETO mesmo com uso recente e `x-macuxi-uso: 1` (rota, refresh e Continuar);
 *  - S3 BKO: o refresh (cookie) e a consulta sem `x-macuxi-uso` não renovam o último uso; com o cabeçalho, renova;
 *  - S4 BKO: "Continuar" (`POST /v1/auth/continuar`) conta como uso na hora; inativa ou no teto não volta; acesso do app = 401;
 *  - S5 portal: 59 min passa; 61 min = 401 SESSAO_INATIVA e sessão revogada; 8 h = 401 SESSAO_TETO mesmo com uso (rota, renovar e
 *    Continuar); renovar e consulta sem uso não renovam; `POST /v1/plataforma/auth/continuar` renova;
 *  - S6 Campo e Gestão: sessão com 2 h sem uso e 13 h de idade continua (rota e refresh), sem `fid`, sem cabeçalho de expiração e
 *    sem nada gravado, mesmo com `x-macuxi-uso: 1`;
 *  - S7 multi-tenant: o uso e o fim da sessão de um tenant não mexem na do outro; `fid` de outro tenant não acha a família (RLS);
 *  - S8 sessão do BKO aberta antes da 0113 (down → linhas antigas → up): login há mais de 12 h cai no 1º refresh com SESSAO_TETO,
 *    sem anistia; sem rotação na última hora cai com SESSAO_INATIVA; a recente segue; a do app (com aparelho) não muda;
 *  - S9 premissa da 0113 (D7): o login do BKO grava a sessão sem `dispositivo_id`; o do Campo e do Gestão, com.
 */
import { randomUUID } from 'node:crypto';
import { CODIGOS_AUTH, MENSAGEM_SESSAO_INATIVA, MENSAGEM_SESSAO_TETO, RefreshRespostaSchema, RefreshWebRespostaSchema, SessaoAtividadeSchema, SessaoPortalSchema, SessaoWebRespostaSchema } from '@macuxi/core/contracts';
import { lerMigracoes, migrarDown, migrarUp } from '@macuxi/db';
import { semBanco } from '@macuxi/db/teste/estado';
import { CABECALHO_EXPIRA_INATIVIDADE, CABECALHO_EXPIRA_TETO, CABECALHO_USO, NOME_COOKIE_SESSAO_SEGURO, SESSAO_WEB } from '@macuxi/platform-sdk';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assinarAcesso } from '../../../modules/core/api/seguranca';
import { A, B, comToken, EMAIL_VENDEDOR_A, erroDe, novoIp, SEGREDO_JWT, SENHA, subirApi, type ApiDeTeste } from '../apoio/api';
import { claimsDe, criarSuperAdmin, postPortal, sessaoDoPortal } from '../apoio/portal';

/** Os textos exatos do dono do produto (T-0211, complemento do gerente sênior de 30/11). */
const TEXTO = { inativa: 'Sua sessão expirou por inatividade.', teto: 'Sua sessão chegou ao limite de tempo. Entre novamente.' } as const;
const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-do-agente-testes-t0211-com-folga';
const SA = { email: 'super.t0211@exemplo.com.br', nome: 'Super Fictício T0211', senha: 'Portal#T0211-a1' } as const;
/** O BKO pelo rewrite (T-0117): o cabeçalho próprio e o `Sec-Fetch-Site` da própria origem. */
const WEB = { 'x-macuxi-csrf': '1', 'sec-fetch-site': 'same-origin' } as const;
const USO = { [CABECALHO_USO]: '1' } as const;
const MIN = 60_000;
const HORA = 60 * MIN;

const fimEsperado = (estado: 'inativa' | 'teto') =>
  estado === 'inativa' ? { status: 401, codigo: CODIGOS_AUTH.sessaoInativa, mensagem: TEXTO.inativa } : { status: 401, codigo: CODIGOS_AUTH.sessaoTeto, mensagem: TEXTO.teto };
const resposta = (r: LightMyRequestResponse) => {
  const e = erroDe(r);
  return { status: r.statusCode, codigo: e.codigo, mensagem: e.mensagem };
};
/** O token do único `Set-Cookie` de renovação da resposta. */
function cookieDe(r: LightMyRequestResponse): string {
  const v = r.headers['set-cookie'];
  const linhas = v === undefined ? [] : Array.isArray(v) ? v : [String(v)];
  const m = linhas.map((l) => new RegExp(`^${NOME_COOKIE_SESSAO_SEGURO}=([^;]+);`).exec(l)).find((x) => x && x[1]);
  if (!m) throw new Error(`sem cookie de renovação: ${r.statusCode} ${r.body}`);
  return m[1]!;
}
/** Diferença em ms entre duas datas (ISO ou Date). */
const dif = (a: string | Date | number, b: string | Date | number) => Math.abs(new Date(a).getTime() - new Date(b).getTime());

interface SessaoBko {
  acesso: string;
  cookie: string;
  familia: string;
}

/** Linhas da família no banco (pela administração), da mais nova para a mais antiga. */
type LinhaSessao = { canal: string; iniciada_em: Date | null; ultimo_uso_em: Date | null; revogado_em: Date | null; usado_em: Date | null; dispositivo_id: string | null; tenant_id: string };

function apoio(api: () => ApiDeTeste) {
  const post = (url: string, payload: object | undefined, headers: Record<string, string> = {}) =>
    api().app.inject({ method: 'POST', url, remoteAddress: novoIp(), headers, ...(payload !== undefined ? { payload } : {}) });
  const familia = async (fid: string): Promise<LinhaSessao[]> =>
    (
      await api().admin.query<LinhaSessao>(
        'select canal, iniciada_em, ultimo_uso_em, revogado_em, usado_em, dispositivo_id::text, tenant_id::text from core.sessao where familia_id = $1 order by created_at desc',
        [fid],
      )
    ).rows;
  const viva = async (fid: string) => (await familia(fid)).find((l) => !l.revogado_em && !l.usado_em) ?? null;
  return {
    post,
    familia,
    viva,
    /** Login do BKO no modo cookie (`app: 'web'`). */
    async entrarBko(email: string): Promise<SessaoBko> {
      const r = await post('/v1/auth/login', { email, senha: SENHA, app: 'web' }, WEB);
      expect(r.statusCode, r.body).toBe(200);
      const s = SessaoWebRespostaSchema.strict().parse(r.json());
      const fid = claimsDe(s.access_token).fid;
      expect(typeof fid, 'o acesso do BKO leva fid').toBe('string');
      return { acesso: s.access_token, cookie: cookieDe(r), familia: fid as string };
    },
    renovarBko: (cookie: string) => post('/v1/auth/refresh', {}, { ...WEB, cookie: `${NOME_COOKIE_SESSAO_SEGURO}=${cookie}` }),
    /** "Passa o tempo" na família: início há `inicioMs` e último uso há `usoMs` (todas as linhas web da família). */
    async tempos(fid: string, inicioMs: number, usoMs: number) {
      await api().admin.query(
        `update core.sessao set iniciada_em = now() - make_interval(secs => $2::double precision / 1000), ultimo_uso_em = now() - make_interval(secs => $3::double precision / 1000)
          where familia_id = $1 and canal = 'web'`,
        [fid, inicioMs, usoMs],
      );
    },
    rota: (token: string, headers: Record<string, string> = {}) => api().app.inject({ method: 'GET', url: '/v1/me/modulos', headers: { ...comToken(token), ...headers } }),
    continuar: (token: string | null) => post('/v1/auth/continuar', undefined, { ...USO, ...(token ? comToken(token) : {}) }),
    agoraDoBanco: async () => (await api().admin.query<{ t: Date }>('select now() as t')).rows[0]!.t,
  };
}

describe.skipIf(semBanco())('T-0211 — sessão do BKO e do portal por inatividade (ADR 0079 × createApp real × Postgres 0113)', () => {
  let api: ApiDeTeste;
  const h = apoio(() => api);

  beforeAll(async () => {
    api = await subirApi({ plataforma: { segredo: () => SEGREDO_PLATAFORMA } });
    await criarSuperAdmin(api.admin, SA);
  }, 180_000);
  afterAll(async () => {
    await api?.fechar();
  });

  it('textos e limites exatos nos contracts e no SDK (sem prefixo, ADR 0078 D6)', () => {
    expect({ inativa: MENSAGEM_SESSAO_INATIVA, teto: MENSAGEM_SESSAO_TETO }).toEqual(TEXTO);
    expect([CODIGOS_AUTH.sessaoInativa, CODIGOS_AUTH.sessaoTeto]).toEqual(['SESSAO_INATIVA', 'SESSAO_TETO']);
    expect(SESSAO_WEB).toMatchObject({ inatividadeMin: 60, tetoHorasBko: 12, tetoHorasPortal: 8, marcarUsoS: 60, avisoAntesS: 120 });
  });

  describe('S1 BKO por inatividade (critério 1 e 6)', () => {
    it('59 min sem uso passa (com os cabeçalhos de expiração); 61 min recusa com 401 SESSAO_INATIVA e o texto exato; a família cai', async () => {
      const s = await h.entrarBko('admin@exemplo.com.br');
      await h.tempos(s.familia, 2 * HORA, 59 * MIN);
      const ok = await h.rota(s.acesso);
      expect(ok.statusCode, ok.body).toBe(200);
      const l = (await h.viva(s.familia))!;
      expect(dif(String(ok.headers[CABECALHO_EXPIRA_INATIVIDADE]), l.ultimo_uso_em!.getTime() + HORA)).toBeLessThan(1000);
      expect(dif(String(ok.headers[CABECALHO_EXPIRA_TETO]), l.iniciada_em!.getTime() + 12 * HORA)).toBeLessThan(1000);

      await h.tempos(s.familia, 2 * HORA, 61 * MIN);
      const r = await h.rota(s.acesso, USO);
      expect(resposta(r)).toEqual(fimEsperado('inativa'));
      expect((await h.familia(s.familia)).every((x) => x.revogado_em !== null), 'família revogada').toBe(true);
      // encerrada na hora: nem o refresh nem o mesmo acesso voltam (sem SESSAO_INATIVA de novo: a sessão já não existe)
      expect((await h.rota(s.acesso)).statusCode).toBe(401);
      expect((await h.renovarBko(s.cookie)).statusCode).toBe(401);
    });

    it('o refresh também confere: 61 min sem uso = 401 SESSAO_INATIVA no refresh (sem renovar)', async () => {
      const s = await h.entrarBko('gerente@exemplo.com.br');
      await h.tempos(s.familia, 3 * HORA, 61 * MIN);
      expect(resposta(await h.renovarBko(s.cookie))).toEqual(fimEsperado('inativa'));
      expect((await h.familia(s.familia)).every((x) => x.revogado_em !== null)).toBe(true);
    });
  });

  describe('S2 BKO no teto de 12 h, mesmo com uso (critério 1 e 6)', () => {
    it('11 h 59 min com uso recente passa; 12 h com uso há 30 s e x-macuxi-uso: 1 = 401 SESSAO_TETO e o texto exato', async () => {
      const s = await h.entrarBko('admin@exemplo.com.br');
      await h.tempos(s.familia, 12 * HORA - MIN, 30_000);
      expect((await h.rota(s.acesso, USO)).statusCode).toBe(200);
      await h.tempos(s.familia, 12 * HORA, 30_000);
      expect(resposta(await h.rota(s.acesso, USO))).toEqual(fimEsperado('teto'));
      expect((await h.familia(s.familia)).every((x) => x.revogado_em !== null)).toBe(true);
    });

    it('no teto, o refresh e o "Continuar" também recusam com SESSAO_TETO (não há como continuar)', async () => {
      const a = await h.entrarBko('analista@exemplo.com.br');
      await h.tempos(a.familia, 12 * HORA + MIN, 10_000);
      expect(resposta(await h.continuar(a.acesso))).toEqual(fimEsperado('teto'));
      const b = await h.entrarBko('analista@exemplo.com.br');
      await h.tempos(b.familia, 13 * HORA, 10_000);
      expect(resposta(await h.renovarBko(b.cookie))).toEqual(fimEsperado('teto'));
    });
  });

  describe('S3 BKO: renovação e consulta automática não contam como uso (critério 1 e 6)', () => {
    it('refresh com 30 min sem uso: 200, a linha nova herda o MESMO último uso e o corpo diz a mesma expiração; GET sem x-macuxi-uso não marca; com, marca', async () => {
      const s = await h.entrarBko('admin@exemplo.com.br');
      await h.tempos(s.familia, 2 * HORA, 30 * MIN);
      const antes = (await h.viva(s.familia))!;
      const r = await h.renovarBko(s.cookie);
      expect(r.statusCode, r.body).toBe(200);
      const t = RefreshWebRespostaSchema.strict().parse(r.json());
      const depois = (await h.viva(s.familia))!;
      expect(depois.ultimo_uso_em!.getTime(), 'o refresh não renova o último uso').toBe(antes.ultimo_uso_em!.getTime());
      expect(depois.iniciada_em!.getTime()).toBe(antes.iniciada_em!.getTime());
      expect(dif(t.expira_inatividade_em!, antes.ultimo_uso_em!.getTime() + HORA)).toBeLessThan(1000);
      expect(claimsDe(t.access_token).fid).toBe(s.familia);

      // consulta automática (refetchInterval) sem o cabeçalho: confere, mas não grava
      expect((await h.rota(t.access_token)).statusCode).toBe(200);
      expect((await h.viva(s.familia))!.ultimo_uso_em!.getTime()).toBe(antes.ultimo_uso_em!.getTime());
      // ação do usuário (x-macuxi-uso: 1): grava agora em todas as linhas não revogadas da família
      const agora = await h.agoraDoBanco();
      expect((await h.rota(t.access_token, USO)).statusCode).toBe(200);
      expect(dif((await h.viva(s.familia))!.ultimo_uso_em!, agora)).toBeLessThan(5_000);

      // 30 min de refresh seguidos não salvam a sessão: 61 min depois do último USO, o refresh recusa
      await h.tempos(s.familia, 2 * HORA, 61 * MIN);
      expect(resposta(await h.renovarBko(cookieDe(r)))).toEqual(fimEsperado('inativa'));
    });

    it('marca de uso no máximo 1x/min: com uso há 20 s, x-macuxi-uso não regrava', async () => {
      const s = await h.entrarBko('admin@exemplo.com.br');
      await h.tempos(s.familia, HORA, 20_000);
      const antes = (await h.viva(s.familia))!.ultimo_uso_em!.getTime();
      expect((await h.rota(s.acesso, USO)).statusCode).toBe(200);
      expect((await h.viva(s.familia))!.ultimo_uso_em!.getTime()).toBe(antes);
    });
  });

  describe('S4 BKO: "Continuar" (POST /v1/auth/continuar) conta como uso (critério 2)', () => {
    it('com 58 min sem uso: 200 com as duas expirações, último uso = agora; acesso do app (sem fid) = 401 SESSAO_INVALIDA; inativa não revive', async () => {
      const s = await h.entrarBko('admin@exemplo.com.br');
      await h.tempos(s.familia, 3 * HORA, 58 * MIN);
      const agora = await h.agoraDoBanco();
      const r = await h.continuar(s.acesso);
      expect(r.statusCode, r.body).toBe(200);
      const e = SessaoAtividadeSchema.parse(r.json());
      const l = (await h.viva(s.familia))!;
      expect(dif(l.ultimo_uso_em!, agora)).toBeLessThan(5_000);
      expect(dif(e.expira_inatividade_em, l.ultimo_uso_em!.getTime() + HORA)).toBeLessThan(1000);
      expect(dif(e.expira_teto_em, l.iniciada_em!.getTime() + 12 * HORA)).toBeLessThan(1000);
      // "Continuar" marca sempre (sem esperar 1 min)
      await h.tempos(s.familia, 3 * HORA, 10_000);
      expect((await h.continuar(s.acesso)).statusCode).toBe(200);
      expect(dif((await h.viva(s.familia))!.ultimo_uso_em!, await h.agoraDoBanco())).toBeLessThan(5_000);

      const app = await api.entrar(EMAIL_VENDEDOR_A, { app: 'campo', dispositivo_id: randomUUID() });
      expect(app.statusCode, app.body).toBe(200);
      expect(resposta(await h.continuar((app.json() as { access_token: string }).access_token)).codigo).toBe(CODIGOS_AUTH.sessao);
      expect((await h.continuar(null)).statusCode).toBe(401);

      await h.tempos(s.familia, 3 * HORA, 61 * MIN);
      expect(resposta(await h.continuar(s.acesso))).toEqual(fimEsperado('inativa'));
    });
  });

  describe('S5 portal config. (critério 1 e 6)', () => {
    const sid = (token: string) => String(claimsDe(token).sid);
    const empresas = (token: string, headers: Record<string, string> = {}) =>
      api.app.inject({ method: 'GET', url: '/v1/plataforma/empresas', remoteAddress: novoIp(), headers: { ...comToken(token), ...headers } });
    const linha = async (id: string) =>
      (await api.admin.query<{ criada_em: Date; ultimo_uso_em: Date; expira_em: Date; revogada_em: Date | null }>('select criada_em, ultimo_uso_em, expira_em, revogada_em from plataforma.portal_sessao where id = $1', [id])).rows[0]!;
    /** Início há `inicioMs`, último uso há `usoMs`; o teto do banco (expira_em) acompanha o início (check portal_sessao_teto). */
    const tempos = (id: string, inicioMs: number, usoMs: number) =>
      api.admin.query(
        `update plataforma.portal_sessao set criada_em = now() - make_interval(secs => $2::double precision / 1000),
                ultimo_uso_em = now() - make_interval(secs => $3::double precision / 1000),
                expira_em = now() - make_interval(secs => $2::double precision / 1000) + interval '8 hours'
          where id = $1`,
        [id, inicioMs, usoMs],
      );
    const entrar = async () => (await sessaoDoPortal(api, SA.email, SA.senha)).token;

    it('59 min sem uso passa; 61 min = 401 SESSAO_INATIVA com o texto exato e a sessão revogada no banco', async () => {
      const t = await entrar();
      await tempos(sid(t), 2 * HORA, 59 * MIN);
      const ok = await empresas(t);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(dif(String(ok.headers[CABECALHO_EXPIRA_INATIVIDADE]), (await linha(sid(t))).ultimo_uso_em.getTime() + HORA)).toBeLessThan(1000);
      await tempos(sid(t), 2 * HORA, 61 * MIN);
      expect(resposta(await empresas(t, USO))).toEqual(fimEsperado('inativa'));
      expect((await linha(sid(t))).revogada_em).not.toBeNull();
    });

    it('renovar e consulta sem x-macuxi-uso não renovam o último uso; com o cabeçalho, renovam; 61 min depois do uso, o renovar recusa', async () => {
      const t = await entrar();
      await tempos(sid(t), 2 * HORA, 30 * MIN);
      const antes = (await linha(sid(t))).ultimo_uso_em.getTime();
      const r = await postPortal(api, 'renovar', { token: t });
      expect(r.statusCode, r.body).toBe(200);
      const s = SessaoPortalSchema.parse(r.json());
      expect((await linha(sid(t))).ultimo_uso_em.getTime(), 'o renovar não conta como uso').toBe(antes);
      expect(dif(s.expira_inatividade_em!, antes + HORA)).toBeLessThan(1000);
      expect((await empresas(s.token)).statusCode).toBe(200);
      expect((await linha(sid(t))).ultimo_uso_em.getTime(), 'a consulta automática não conta como uso').toBe(antes);
      const agora = await h.agoraDoBanco();
      expect((await empresas(s.token, USO)).statusCode).toBe(200);
      expect(dif((await linha(sid(t))).ultimo_uso_em, agora)).toBeLessThan(5_000);
      await tempos(sid(t), 2 * HORA, 61 * MIN);
      expect(resposta(await postPortal(api, 'renovar', { token: s.token }))).toEqual(fimEsperado('inativa'));
    });

    it('"Continuar" (POST /v1/plataforma/auth/continuar) com 58 min sem uso: 200, token novo e último uso = agora', async () => {
      const t = await entrar();
      await tempos(sid(t), 2 * HORA, 58 * MIN);
      const agora = await h.agoraDoBanco();
      const r = await postPortal(api, 'continuar', { token: t });
      expect(r.statusCode, r.body).toBe(200);
      const s = SessaoPortalSchema.parse(r.json());
      const l = await linha(sid(t));
      expect(dif(l.ultimo_uso_em, agora)).toBeLessThan(5_000);
      expect(dif(s.expira_inatividade_em!, l.ultimo_uso_em.getTime() + HORA)).toBeLessThan(1000);
      expect((await empresas(s.token)).statusCode).toBe(200);
    });

    it('7 h 59 min com uso passa; no teto de 8 h, com uso recente e x-macuxi-uso: 1: 401 SESSAO_TETO na rota, no renovar e no Continuar', async () => {
      const t = await entrar();
      await tempos(sid(t), 8 * HORA - MIN, 30_000);
      expect((await empresas(t, USO)).statusCode).toBe(200);
      // o token que o navegador tem perto do teto: emitido pelo renovar, vence junto com a sessão (exp = expira_em) e leva o `sti`
      await tempos(sid(t), 8 * HORA - 3_000, 1_000);
      const r = await postPortal(api, 'renovar', { token: t });
      expect(r.statusCode, r.body).toBe(200);
      const s = SessaoPortalSchema.parse(r.json());
      expect(dif(s.sessao_expira_em, s.expira_em)).toBeLessThan(1000);
      await new Promise((ok) => setTimeout(ok, 4_000));
      expect(resposta(await empresas(s.token, USO))).toEqual(fimEsperado('teto'));
      expect(resposta(await postPortal(api, 'renovar', { token: s.token }))).toEqual(fimEsperado('teto'));
      expect(resposta(await postPortal(api, 'continuar', { token: s.token }))).toEqual(fimEsperado('teto'));
    }, 30_000);
  });

  describe('S6 Campo e Gestão não mudam (critério 4)', () => {
    for (const [app, email] of [['campo', EMAIL_VENDEDOR_A], ['gestao', 'supervisor@exemplo.com.br']] as const) {
      it(`${app}: 2 h sem uso e 13 h de idade, com x-macuxi-uso: 1, continua (rota e refresh) sem inatividade/teto, sem cabeçalho de expiração e sem nada gravado`, async () => {
        const dispositivo = randomUUID();
        const r = await api.entrar(email, { app, dispositivo_id: dispositivo });
        expect(r.statusCode, r.body).toBe(200);
        const corpo = r.json() as Record<string, unknown>;
        expect(corpo).not.toHaveProperty('expira_inatividade_em');
        const acesso = String(corpo.access_token);
        // P1 2A-04 (#1432): app leva fid para revogação imediata no logout, mas segue isento de inatividade e teto (canal app)
        expect(typeof claimsDe(acesso).fid).toBe('string');
        const { rows } = await api.admin.query<{ familia_id: string }>('select familia_id::text from core.sessao where token_hash is not null and dispositivo_id = $1', [dispositivo]);
        const fid = rows[0]!.familia_id;
        await api.admin.query(`update core.sessao set created_at = now() - interval '13 hours', updated_at = now() - interval '2 hours' where familia_id = $1`, [fid]);

        const rota = await h.rota(acesso, USO);
        expect(rota.statusCode, rota.body).toBe(200);
        expect(rota.headers).not.toHaveProperty(CABECALHO_EXPIRA_INATIVIDADE);
        expect(rota.headers).not.toHaveProperty(CABECALHO_EXPIRA_TETO);
        const ref = await h.post('/v1/auth/refresh', { refresh_token: String(corpo.refresh_token), dispositivo_id: dispositivo }, USO);
        expect(ref.statusCode, ref.body).toBe(200);
        const t = RefreshRespostaSchema.parse(ref.json());
        expect(ref.json()).not.toHaveProperty('expira_inatividade_em');
        expect(claimsDe(t.access_token).fid).toBe(fid);
        expect((await h.rota(t.access_token, USO)).statusCode).toBe(200);
        expect((await h.continuar(t.access_token)).statusCode, 'Continuar não é do app').toBe(401);
        const linhas = await h.familia(fid);
        expect(linhas).toHaveLength(2);
        for (const l of linhas) expect({ canal: l.canal, iniciada_em: l.iniciada_em, ultimo_uso_em: l.ultimo_uso_em, dispositivo_id: l.dispositivo_id }).toEqual({ canal: 'app', iniciada_em: null, ultimo_uso_em: null, dispositivo_id: dispositivo });
        expect(linhas.filter((l) => l.revogado_em)).toHaveLength(0);
      });
    }
  });

  describe('S7 multi-tenant (critério 6)', () => {
    it('uso e fim da sessão de A não mexem na de B; acesso de A com o fid da família de B não acha nada (RLS) e B segue intacta', async () => {
      const a = await h.entrarBko('admin@exemplo.com.br');
      const b = await h.entrarBko('admin.b@exemplo.com.br');
      expect((await h.viva(b.familia))!.tenant_id).toBe(B.tenantId);
      await h.tempos(a.familia, 2 * HORA, 30 * MIN);
      await h.tempos(b.familia, 2 * HORA, 30 * MIN);
      const usoB = (await h.viva(b.familia))!.ultimo_uso_em!.getTime();
      expect((await h.rota(a.acesso, USO)).statusCode).toBe(200);
      expect((await h.continuar(a.acesso)).statusCode).toBe(200);
      expect((await h.viva(b.familia))!.ultimo_uso_em!.getTime(), 'o uso de A não renova B').toBe(usoB);

      // acesso assinado de verdade para o admin de A, mas com o fid de B: a leitura da família é sob o RLS de A
      const forjado = assinarAcesso({ sub: A.usuarios.admin, tid: A.tenantId, perfil: 'admin', sv: Number(claimsDe(a.acesso).sv ?? 0), fid: b.familia }, new Date(), new Date(Date.now() + 10 * MIN), SEGREDO_JWT);
      await h.tempos(b.familia, 2 * HORA, 61 * MIN);
      expect((await h.rota(forjado, USO)).statusCode).toBe(401);
      expect((await h.continuar(forjado)).statusCode).toBe(401);
      expect((await h.familia(b.familia)).every((l) => l.revogado_em === null), 'a família de B não foi revogada pelo acesso de A').toBe(true);
      await h.tempos(b.familia, 2 * HORA, 30 * MIN);

      await h.tempos(a.familia, 2 * HORA, 61 * MIN);
      expect(resposta(await h.rota(a.acesso))).toEqual(fimEsperado('inativa'));
      expect((await h.familia(b.familia)).every((l) => l.revogado_em === null)).toBe(true);
      expect((await h.rota(b.acesso)).statusCode).toBe(200);
      expect((await h.renovarBko(b.cookie)).statusCode).toBe(200);
    });
  });

  describe('S9 premissa da 0113 (D7): sessão sem dispositivo_id é do BKO', () => {
    it('o login do BKO grava sem aparelho e canal web; o do Campo e do Gestão, com aparelho e canal app', async () => {
      const bko = await h.entrarBko('gerente@exemplo.com.br');
      expect((await h.familia(bko.familia)).map((l) => [l.canal, l.dispositivo_id])).toEqual([['web', null]]);
      for (const [app, email] of [['campo', EMAIL_VENDEDOR_A], ['gestao', 'gerente@exemplo.com.br']] as const) {
        const d = randomUUID();
        const r = await api.entrar(email, { app, dispositivo_id: d });
        expect(r.statusCode, r.body).toBe(200);
        const { rows } = await api.admin.query<{ canal: string }>('select canal from core.sessao where dispositivo_id = $1', [d]);
        expect(rows.map((x) => x.canal)).toEqual(['app']);
      }
    });
  });
});

describe.skipIf(semBanco())('T-0211 S8 — sessão do BKO aberta antes da 0113 cai no 1º refresh, sem anistia (ADR 0079 D7a)', () => {
  let api: ApiDeTeste;
  const h = apoio(() => api);

  beforeAll(async () => {
    api = await subirApi();
  }, 180_000);
  afterAll(async () => {
    await api?.fechar();
  });

  it('down da 0113 → linhas antigas → up: teto (login há 13 h, rotação há 5 min) = SESSAO_TETO; sem rotação há 61 min = SESSAO_INATIVA; recente segue; app não muda', async () => {
    // famílias abertas pela API (o formato real das linhas), envelhecidas com a 0113 fora do banco
    const teto = await h.entrarBko('admin@exemplo.com.br');
    const r1 = await h.renovarBko(teto.cookie);
    expect(r1.statusCode, r1.body).toBe(200);
    const cookieTeto = cookieDe(r1);
    const inativa = await h.entrarBko('gerente@exemplo.com.br');
    const recente = await h.entrarBko('admin.b@exemplo.com.br');
    const r3 = await h.renovarBko(recente.cookie);
    expect(r3.statusCode, r3.body).toBe(200);
    const cookieRecente = cookieDe(r3);
    const dispositivo = randomUUID();
    const app = await api.entrar(EMAIL_VENDEDOR_A, { app: 'campo', dispositivo_id: dispositivo });
    expect(app.statusCode, app.body).toBe(200);
    const refreshApp = String((app.json() as { refresh_token: string }).refresh_token);

    const migracoes = lerMigracoes();
    const passos = migracoes.filter((m) => m.versao >= '0113').length;
    const c = await api.admin.connect();
    try {
      const desfeitas = await migrarDown(c, { passos });
      expect(desfeitas.aplicadas).toContain('0113_core_sessao_inatividade');
      const { rows: colunas } = await c.query<{ n: number }>(`select count(*)::int as n from information_schema.columns where table_schema = 'core' and table_name = 'sessao' and column_name in ('canal', 'iniciada_em', 'ultimo_uso_em')`);
      expect(colunas[0]!.n, 'banco de antes da 0113').toBe(0);
      // família "teto": login há 13 h (linha usada) e a última rotação há 5 min (linha viva)
      await c.query(`update core.sessao set created_at = now() - interval '13 hours' where familia_id = $1 and usado_em is not null`, [teto.familia]);
      await c.query(`update core.sessao set created_at = now() - interval '5 minutes' where familia_id = $1 and usado_em is null`, [teto.familia]);
      // família "inativa": login e nenhuma rotação há 61 min (aba fechada)
      await c.query(`update core.sessao set created_at = now() - interval '61 minutes' where familia_id = $1`, [inativa.familia]);
      // família "recente": login há 2 h e rotação há 10 min
      await c.query(`update core.sessao set created_at = now() - interval '2 hours' where familia_id = $1 and usado_em is not null`, [recente.familia]);
      await c.query(`update core.sessao set created_at = now() - interval '10 minutes' where familia_id = $1 and usado_em is null`, [recente.familia]);
      // app: 13 h de idade, com aparelho
      await c.query(`update core.sessao set created_at = now() - interval '13 hours' where dispositivo_id = $1`, [dispositivo]);
      await migrarUp(c);
    } finally {
      c.release();
    }

    // preenchimento da 0113: as 3 do BKO viram web (início = login, uso = última rotação); a do app fica app
    const vivaTeto = (await h.viva(teto.familia))!;
    expect(vivaTeto.canal).toBe('web');
    expect(Date.now() - vivaTeto.iniciada_em!.getTime()).toBeGreaterThan(13 * HORA - MIN);
    expect(Date.now() - vivaTeto.ultimo_uso_em!.getTime()).toBeLessThan(6 * MIN);
    const { rows: appRows } = await api.admin.query<{ canal: string; iniciada_em: Date | null }>('select canal, iniciada_em from core.sessao where dispositivo_id = $1', [dispositivo]);
    expect(appRows.map((x) => [x.canal, x.iniciada_em])).toEqual([['app', null]]);

    expect(resposta(await h.renovarBko(cookieTeto))).toEqual(fimEsperado('teto'));
    expect((await h.familia(teto.familia)).every((l) => l.revogado_em !== null)).toBe(true);
    expect(resposta(await h.renovarBko(inativa.cookie))).toEqual(fimEsperado('inativa'));
    const ok = await h.renovarBko(cookieRecente);
    expect(ok.statusCode, ok.body).toBe(200);
    const t = RefreshWebRespostaSchema.strict().parse(ok.json());
    expect(claimsDe(t.access_token).fid).toBe(recente.familia);
    expect(Date.now() + 10 * HORA - new Date(t.expira_teto_em!).getTime(), 'teto = login + 12 h').toBeLessThan(MIN);
    const refApp = await h.post('/v1/auth/refresh', { refresh_token: refreshApp, dispositivo_id: dispositivo });
    expect(refApp.statusCode, refApp.body).toBe(200);
  }, 120_000);
});
