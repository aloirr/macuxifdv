/**
 * T-0218 (RN-CORE-67; desenho docs/desenho/T-0218.md §2) — `GET /v1/core/apps/novidades`, a rota da página oficial "Apps Macuxi"
 * do BKO. API REAL (`createApp` + 8 módulos + Postgres como macuxi_app, fixture dois-tenants, portal no 2º pool), sem S3. Desde a
 * T-0219 (ADR 0086) a rota devolve o `link` fixo do app no lugar de `baixavel`, e o `POST /v1/core/apps/download` saiu (404).
 * Matrizes: docs/testes/T-0218.md e docs/testes/T-0219.md.
 *  - AN-01 critério 1: sem token = 401; token de plataforma (super-admin e admin do cliente pelo portal) = 401; nenhuma rota nova
 *          responde sem token (varredura do registro de rotas do Fastify);
 *  - AN-02 critério 4: quem não administra (gerente, analista, assistente) recebe `link:null` + `SEM_PERMISSAO` nos dois apps
 *          e vê as novidades; vendedor, promotor e supervisor = 403 `PERFIL_SEM_BKO`;
 *  - AN-03 critério 3: admin sem a licença do módulo do app = `APP_SEM_LICENCA` e `link:null` (Campo: Vendedor ou Promotor;
 *          Gestão: Gestor); com só o Promotor, o Campo segue com o link;
 *  - AN-04 critério 2: admin licenciado = `link` fixo (`<url pública>/v1/apps/baixar/<app>`), `motivo:null`;
 *  - AN-05 critério 5: só a versão vigente tem `vigente_em`; versão mais nova que a publicada fica escondida; versão vigente sem
 *          entrada no arquivo não quebra (o app aparece com a versão e sem notas); sem nada publicado = `APP_SEM_PACOTE` e histórico
 *          vazio;
 *  - AN-06 critério 6: multi-tenant: a licença é a do tenant da sessão (A com Gestor, B sem) e nada do outro tenant aparece;
 *          T-0219 critério 8: o link do Campo é o MESMO para A e B.
 * O contrato da resposta é espelhado aqui (cópia do desenho §2.2), para o teste não acompanhar uma mudança do contrato do Core.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { CABECALHO_TENANT_PLATAFORMA } from '@macuxi/platform-sdk';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { VersoesApp } from '../../../apps/api/src/app-versao';
import { A, B, comToken, erroDe, SENHA, subirApi, type ApiDeTeste, type Tenant } from '../apoio/api';
import { criarSuperAdmin, sessaoDoPortal } from '../apoio/portal';

const ROTA = '/v1/core/apps/novidades';
/** T-0219 (AP2): a rota de gerar link saiu; o link fixo vem na própria resposta. */
const ROTA_LINK_ANTIGA = '/v1/core/apps/download';
const URL_PUBLICA = 'https://api.teste.macuxi.invalid';
const LINK = (v: Variante) => `${URL_PUBLICA}/v1/apps/baixar/${v}`;
const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-do-agente-testes-t0218-com-folga';
const SA = { email: 'operador.t0218@exemplo.com.br', nome: 'Operador Fictício T0218', senha: 'Senha-Forte-T0218-2026' };
const VARIANTES = ['campo', 'gestao'] as const;
type Variante = (typeof VARIANTES)[number];
/** Folga para vencer o cache de 5 min da fonte das versões (`criarFonteVersoesApp`) a cada troca da versão publicada. */
const PULO_CACHE_MS = 6 * 60_000;

const Variante = z.enum(VARIANTES);
const Itens = z.array(z.string());
const RespostaSchema = z
  .object({
    apps: z.array(
      z
        .object({
          variante: Variante,
          versao: z.string().nullable(),
          publicada_em: z.string().nullable(),
          link: z.string().url().nullable(),
          motivo: z.enum(['SEM_PERMISSAO', 'APP_SEM_LICENCA', 'APP_SEM_PACOTE']).nullable(),
        })
        .strict(),
    ),
    versoes: z.array(
      z
        .object({
          versao: z.string().regex(/^\d+\.\d+\.\d+$/),
          data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          apps: z.array(Variante).min(1),
          destaque: z.object({ titulo: z.string(), texto: z.string() }).strict().optional(),
          novidades: Itens,
          correcoes: Itens,
          vigente_em: z.array(Variante),
        })
        .strict(),
    ),
  })
  .strict();
type Resposta = z.infer<typeof RespostaSchema>;

const cmp = (a: string, b: string) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
};
const resumo = (r: Resposta) => r.apps.map((a) => [a.variante, a.versao, a.link, a.motivo]);

/** `printRoutes({ commonPrefix: false })` do Fastify é uma árvore (4 colunas por nível, filho = prefixo do pai + segmento): devolve "MÉTODO /caminho" de cada rota, sem HEAD/OPTIONS. */
function rotasRegistradas(arvore: string): string[] {
  const pilha: string[] = [];
  const saida: string[] = [];
  for (const linha of arvore.split('\n')) {
    const m = /^((?:[│ ] {3})*)[├└]── (.+?)(?: \(([^)]*)\))?$/.exec(linha);
    if (!m) continue;
    const nivel = m[1]!.length / 4;
    const caminho = (pilha[nivel - 1] ?? '') + m[2]!;
    pilha[nivel] = caminho;
    pilha.length = nivel + 1;
    for (const metodo of (m[3] ?? '').split(', ')) if (metodo && metodo !== '-' && metodo !== 'HEAD' && metodo !== 'OPTIONS') saida.push(`${metodo} ${caminho}`);
  }
  return saida;
}

describe.skipIf(semBanco())('T-0218 — GET /v1/core/apps/novidades (createApp real × Postgres)', () => {
  let api: ApiDeTeste;
  let desvio = 0;
  /** Versões publicadas (fonte de reserva do servidor sem S3); trocar = `publicar(...)`, que pula o cache. */
  const versoes: VersoesApp = {
    campo: { variante: 'campo', versao: '1.0.44', publicada_em: '2026-11-30T20:00:00.000Z' },
    gestao: { variante: 'gestao', versao: '1.0.43', publicada_em: '2026-11-28T20:00:00.000Z' },
  } as VersoesApp;
  const tk = { adminA: '', adminB: '', gerenteA: '', analistaA: '', assistenteA: '', vendedorA: '', promotorA: '', supervisorA: '', sa: '', portalB: '' };

  const ler = (token: string | null, headers: Record<string, string> = {}): Promise<LightMyRequestResponse> =>
    api.app.inject({ method: 'GET', url: ROTA, headers: { ...comToken(token), ...headers } });
  async function novidades(token: string): Promise<Resposta> {
    const r = await ler(token);
    expect(r.statusCode, r.body).toBe(200);
    return RespostaSchema.parse(r.json());
  }
  const linkAntigo = (token: string, variante: Variante) => api.app.inject({ method: 'POST', url: ROTA_LINK_ANTIGA, payload: { variante }, headers: comToken(token) });
  const tm = (t: Tenant, modulo: string, ativo: boolean) =>
    api.admin.query(
      "insert into plataforma.tenant_modulo (tenant_id, modulo, ativo, plano) values ($1, $2, $3, 'piloto') on conflict (tenant_id, modulo) where deleted_at is null do update set ativo = excluded.ativo",
      [t.tenantId, modulo, ativo],
    );
  function publicar(campo: string | null, gestao: string | null) {
    const v = versoes as Record<Variante, unknown>;
    v.campo = campo ? { variante: 'campo', versao: campo, publicada_em: '2026-11-30T20:00:00.000Z' } : undefined;
    v.gestao = gestao ? { variante: 'gestao', versao: gestao, publicada_em: '2026-11-28T20:00:00.000Z' } : undefined;
    desvio += PULO_CACHE_MS;
  }

  beforeAll(async () => {
    api = await subirApi({
      plataforma: { segredo: () => SEGREDO_PLATAFORMA },
      versoesApp: versoes,
      urlApiPublica: URL_PUBLICA,
      // hora-fixa-ok: só pula o cache de 5 min da versão publicada; o JWT segue o relógio real
      relogio: () => new Date(Date.now() + desvio),
    });
    const s = (email: string, t: Tenant = A) => api.sessao(email, t).then((x) => x.access_token);
    tk.adminA = await s('admin@exemplo.com.br');
    tk.adminB = await s('admin.b@exemplo.com.br', B);
    tk.gerenteA = await s('gerente@exemplo.com.br');
    tk.analistaA = await s('analista@exemplo.com.br');
    tk.assistenteA = await s('assistente@exemplo.com.br');
    tk.vendedorA = await s('vendedor@exemplo.com.br');
    tk.promotorA = await s('promotor@exemplo.com.br');
    tk.supervisorA = await s('supervisor@exemplo.com.br');
    await criarSuperAdmin(api.admin, SA);
    tk.sa = (await sessaoDoPortal(api, SA.email, SA.senha)).token;
    tk.portalB = (await sessaoDoPortal(api, 'admin.b@exemplo.com.br', SENHA)).token;
    // licenças de partida: A com Vendedor, Promotor e Gestor; B com Vendedor e sem Gestor
    await tm(A, 'vendedor', true);
    await tm(A, 'promotor', true);
    await tm(A, 'gestor', true);
    await tm(B, 'vendedor', true);
    await tm(B, 'gestor', false);
  }, 180_000);

  afterAll(async () => {
    await api?.fechar();
  });

  describe('AN-01 critério 1: só com token do BKO; nenhuma rota nova sem token', () => {
    it('sem token = 401, sem nada das novidades nem dos apps', async () => {
      for (const token of [null, 'token-qualquer', `${tk.adminA}x`]) {
        const r = await ler(token);
        expect(r.statusCode, `${String(token).slice(0, 8)}: ${r.body}`).toBe(401);
        for (const proibido of ['versoes', 'vigente_em', '/v1/apps/baixar', '1.0.4']) expect(r.body).not.toContain(proibido);
      }
    });

    it('token de plataforma: super-admin sem empresa = 400 TENANT_OBRIGATORIO, com x-macuxi-tenant = 200 (casca unificada); admin_cliente pela sessão do portal = 401', async () => {
      const saSemTenant = await ler(tk.sa, {});
      expect(saSemTenant.statusCode, saSemTenant.body).toBe(400);
      expect(erroDe(saSemTenant).codigo).toBe('TENANT_OBRIGATORIO');
      expect(saSemTenant.body).not.toContain('vigente_em');

      const saComTenant = await ler(tk.sa, { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId });
      expect(saComTenant.statusCode, saComTenant.body).toBe(200);

      const portalCli = await ler(tk.portalB, { [CABECALHO_TENANT_PLATAFORMA]: B.tenantId });
      expect(portalCli.statusCode, portalCli.body).toBe(401);
      expect(portalCli.body).not.toContain('vigente_em');
    });

    it('varredura do registro de rotas: só o GET novidades em /v1/core/apps (o POST download saiu, T-0219); a única pública de apps é o link fixo', async () => {
      const rotas = rotasRegistradas(api.app.printRoutes({ commonPrefix: false }));
      expect(rotas.filter((r) => r.startsWith('GET /v1/core/apps') || r.startsWith('POST /v1/core/apps')).sort()).toEqual([`GET ${ROTA}`]);
      const publicas: string[] = [];
      for (const rota of rotas) {
        const [metodo, url] = rota.split(' ') as [string, string];
        const alvo = url.replace(/:[a-z_]+/gi, '00000000-0000-4000-8000-000000000000').replace(/\*$/, 'x');
        const r = await api.app.inject({ method: metodo as 'GET', url: alvo, ...(metodo === 'GET' || metodo === 'DELETE' ? {} : { payload: {} }) });
        if (r.statusCode !== 401) publicas.push(rota);
      }
      // as públicas que já existiam (login, saúde, versão do app, Conector com chave própria etc.) ficam fora do Core; de apps, só o
      // link fixo do T-0219 (ADR 0086), público por decisão do dono do produto (AP1)
      expect(publicas.length).toBeGreaterThan(0);
      expect(publicas.filter((r) => /\/v1\/core\/|novidades|\/apps(\/|$)/.test(r))).toEqual(['GET /v1/apps/baixar/:variante']);
    });
  });

  describe('AN-02 critério 4: quem não administra vê as novidades e não baixa', () => {
    it('gerente, analista e assistente de A: 200 com SEM_PERMISSAO e link:null nos dois apps (sem revelar licença), histórico visível; sem o link no corpo', async () => {
      for (const [nome, token] of Object.entries({ gerenteA: tk.gerenteA, analistaA: tk.analistaA, assistenteA: tk.assistenteA })) {
        const r = await novidades(token);
        expect(r.apps.map((a) => [a.variante, a.link, a.motivo]), nome).toEqual([
          ['campo', null, 'SEM_PERMISSAO'],
          ['gestao', null, 'SEM_PERMISSAO'],
        ]);
        expect(r.versoes.length, nome).toBeGreaterThan(0);
        expect(JSON.stringify(r), nome).not.toContain('/v1/apps/baixar');
      }
    });

    it('vendedor, promotor e supervisor (sem BKO) = 403 PERFIL_SEM_BKO', async () => {
      for (const [nome, token] of Object.entries({ vendedorA: tk.vendedorA, promotorA: tk.promotorA, supervisorA: tk.supervisorA })) {
        const r = await ler(token);
        expect(r.statusCode, `${nome}: ${r.body}`).toBe(403);
        expect(erroDe(r).codigo, nome).toBe('PERFIL_SEM_BKO');
      }
    });
  });

  describe('AN-03/AN-04 critérios 2 e 3: admin, licença e o link fixo', () => {
    it('admin A licenciado (Vendedor, Promotor, Gestor): link fixo nos dois apps; o POST antigo de gerar link = 404 de rota (T-0219, AP2)', async () => {
      const r = await novidades(tk.adminA);
      expect(resumo(r)).toEqual([
        ['campo', '1.0.44', LINK('campo'), null],
        ['gestao', '1.0.43', LINK('gestao'), null],
      ]);
      expect(r.apps.map((a) => a.publicada_em)).toEqual(['2026-11-30T20:00:00.000Z', '2026-11-28T20:00:00.000Z']);
      for (const v of VARIANTES) {
        const p = await linkAntigo(tk.adminA, v);
        expect(p.statusCode, `${v}: ${p.body}`).toBe(404);
        expect(p.body).not.toContain('https://');
      }
    });

    it('admin B sem o Gestor: Gestão APP_SEM_LICENCA sem link; Campo com o link fixo', async () => {
      const r = await novidades(tk.adminB);
      expect(resumo(r)).toEqual([
        ['campo', '1.0.44', LINK('campo'), null],
        ['gestao', '1.0.43', null, 'APP_SEM_LICENCA'],
      ]);
    });

    it('Campo: só o Promotor basta; sem Vendedor e sem Promotor = APP_SEM_LICENCA e link:null', async () => {
      try {
        await tm(A, 'vendedor', false);
        expect(resumo(await novidades(tk.adminA))[0]).toEqual(['campo', '1.0.44', LINK('campo'), null]);
        await tm(A, 'promotor', false);
        expect(resumo(await novidades(tk.adminA))[0]).toEqual(['campo', '1.0.44', null, 'APP_SEM_LICENCA']);
        // quem não administra continua só com SEM_PERMISSAO (não fica sabendo de licença)
        expect((await novidades(tk.gerenteA)).apps.map((a) => a.motivo)).toEqual(['SEM_PERMISSAO', 'SEM_PERMISSAO']);
      } finally {
        await tm(A, 'vendedor', true);
        await tm(A, 'promotor', true);
      }
      expect(resumo(await novidades(tk.adminA))[0]).toEqual(['campo', '1.0.44', LINK('campo'), null]);
    });
  });

  describe('AN-05 critério 5: changelog do arquivo, só a vigente baixável', () => {
    it('histórico decrescente até a maior vigente; vigente_em só na vigente de cada app; as anteriores só leitura', async () => {
      const r = await novidades(tk.adminA);
      const lista = r.versoes.map((v) => v.versao);
      expect(lista.length).toBeGreaterThan(0);
      expect([...lista].sort((a, b) => cmp(b, a))).toEqual(lista);
      expect(new Set(lista).size).toBe(lista.length);
      expect(cmp(lista[0]!, '1.0.44')).toBeLessThanOrEqual(0);
      for (const v of r.versoes) {
        const esperado = VARIANTES.filter((x) => r.apps.find((a) => a.variante === x)?.versao === v.versao);
        expect(v.vigente_em, v.versao).toEqual(esperado);
      }
      expect(r.versoes.find((v) => v.versao === '1.0.44')?.vigente_em).toEqual(['campo']);
      expect(r.versoes.find((v) => v.versao === '1.0.43')?.vigente_em).toEqual(['gestao']);
      // a entrada da vigente tem as notas do arquivo (critério 5: "O que mudou" vem do arquivo)
      const atual = r.versoes[0]!;
      expect(atual.novidades.length + atual.correcoes.length + (atual.destaque ? 1 : 0)).toBeGreaterThan(0);
    });

    it('publicada mais antiga: a entrada mais nova do arquivo fica escondida; versão sem entrada no arquivo não quebra', async () => {
      try {
        publicar('1.0.43', '1.0.43');
        const r = await novidades(tk.adminA);
        expect(r.versoes.map((v) => v.versao)).not.toContain('1.0.44');
        expect(r.versoes[0]).toMatchObject({ versao: '1.0.43', vigente_em: ['campo', 'gestao'] });
        // versão vigente que não está no arquivo (nem nunca estará): o app aparece com a versão, sem notas, e a rota não quebra
        publicar('1.0.19', '1.0.19');
        const s = await novidades(tk.adminA);
        expect(resumo(s)).toEqual([
          ['campo', '1.0.19', LINK('campo'), null],
          ['gestao', '1.0.19', LINK('gestao'), null],
        ]);
        expect(s.versoes.every((v) => cmp(v.versao, '1.0.19') <= 0)).toBe(true);
        expect(s.versoes.some((v) => v.versao === '1.0.19')).toBe(false);
      } finally {
        publicar('1.0.44', '1.0.43');
      }
    });

    it('nada publicado: APP_SEM_PACOTE para o admin licenciado, SEM_PERMISSAO para quem não administra, histórico vazio (falha fechada)', async () => {
      try {
        publicar(null, null);
        const r = await novidades(tk.adminA);
        expect(resumo(r)).toEqual([
          ['campo', null, null, 'APP_SEM_PACOTE'],
          ['gestao', null, null, 'APP_SEM_PACOTE'],
        ]);
        expect(r.versoes).toEqual([]);
        expect((await novidades(tk.gerenteA)).apps.map((a) => a.motivo)).toEqual(['SEM_PERMISSAO', 'SEM_PERMISSAO']);
        // precedência: sem licença vem antes de sem pacote
        expect(resumo(await novidades(tk.adminB))[1]).toEqual(['gestao', null, null, 'APP_SEM_LICENCA']);
      } finally {
        publicar('1.0.44', '1.0.43');
      }
    });
  });

  describe('AN-06 critério 6: multi-tenant', () => {
    it('a licença é a do tenant da sessão: A (com Gestor) e B (sem) respondem diferente na mesma hora; nada do outro tenant no corpo', async () => {
      const [a, b] = await Promise.all([novidades(tk.adminA), novidades(tk.adminB)]);
      expect(a.apps.map((x) => x.link)).toEqual([LINK('campo'), LINK('gestao')]);
      expect(b.apps.map((x) => x.link)).toEqual([LINK('campo'), null]);
      // T-0219 critério 8: o link do Campo é o MESMO nos dois tenants (sem id, código nem nome de empresa)
      expect(a.apps[0]!.link).toBe(b.apps[0]!.link);
      // o changelog é o mesmo (arquivo da plataforma); nenhum id, código ou nome de tenant no corpo
      expect(a.versoes).toEqual(b.versoes);
      const corpos = [JSON.stringify(a), JSON.stringify(b)];
      for (const t of [A, B]) for (const c of corpos) for (const proibido of [t.tenantId, t.codigo]) expect(c).not.toContain(proibido);
    });

    it('o cabeçalho de empresa do portal não troca o tenant do token do BKO', async () => {
      const r = await ler(tk.adminB, { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId });
      if (r.statusCode === 200) expect(RespostaSchema.parse(r.json()).apps.map((x) => x.link)).toEqual([LINK('campo'), null]);
      else expect([400, 401, 403], r.body).toContain(r.statusCode);
    });
  });
});
