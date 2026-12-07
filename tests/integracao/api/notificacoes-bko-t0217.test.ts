/**
 * T-0217 — sino de notificações do BKO (desenho docs/desenho/T-0217.md §5 e §6.1; ADR 0084; RN-CORE-93 a RN-CORE-96). Integração
 * de ponta a ponta: API real (`createApp` + Core, pool do `macuxi_app` com RLS e o 2º pool do `macuxi_portal`) sobre o banco
 * efêmero do arquivo com a 0117. Os comunicados entram SÓ pelo caminho de produção: o super-admin publica em
 * `/v1/plataforma/comunicados` (as `sa_*` distribuem uma linha por empresa ativa) e o BKO lê em `/v1/core/notificacoes/bko`.
 *
 * NB-01 (crit. 3, RN-CORE-93) "todas as empresas" grava uma linha em cada empresa ATIVA na hora (A e B), com o mesmo
 *       `publicacao_id`; a suspensa (C) não recebe; o reenvio do mesmo id depois de criar a empresa D não duplica nem chega a D;
 * NB-02 (crit. 2, RN-CORE-93) lista do mais novo para o mais antigo (`publicado_em`, depois `id`), só os da empresa, item no
 *       contrato `notificacao@v1`; valor × regra: `nao_lidas` = contagem pela regra (sem leitura e publicado depois da conta),
 *       `publicado_em` = a hora gravada, em UTC com `Z`;
 * NB-03 (crit. 2, RN-CORE-93) cursor: página a página com limite 1 entrega a lista inteira, sem repetir nem pular, e
 *       `nao_lidas` é o total (não o da página); limite fora de 1..50 e cursor malformado = 400;
 * NB-04 (crit. 3, RN-CORE-93) isolamento: B nunca vê nem marca o de A (404 igual ao inexistente e ao retirado);
 * NB-05 (crit. 3, RN-CORE-94) lido por usuário: marcar um muda só quem marcou; repetir mantém a primeira hora;
 * NB-06 (crit. 2, RN-CORE-94) "Marcar todas como lidas" zera o ponto (nao_lidas 0) só de quem marcou; repetir marca 0;
 * NB-07 (RN-CORE-94) conta criada depois da publicação já vê os anteriores como lidos; o publicado depois conta como não lido;
 * NB-08 (crit. 1/4, RN-CORE-33) perfil: vendedor, promotor e supervisor 403 `PERFIL_SEM_BKO`; sem token e token do portal 401;
 *       licença: o Core não desliga (RN-CORE-01), então a rota nunca dá `MODULO_INATIVO`;
 * NB-09 (RN-CORE-93/95) editar no portal muda título e texto em A e em B sem mexer no lido; retirar tira das duas;
 * NB-10 (crit. 5, RN-CORE-96) a recusa do ERP gravada em `core.notificacao` não aparece no sino nem conta como não lida; o
 *       `macuxi_app` não grava em `core.comunicado` (só as `sa_*` do portal gravam).
 * Roda só com banco e o papel do portal; sem eles, pula. Textos fictícios.
 */
import crypto from 'node:crypto';
import { estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import {
  CABECALHO_TENANT_PLATAFORMA,
  CAMINHO_NOTIFICACOES_BKO,
  ComunicadoPortalSchema,
  ItemNotificacaoSchema,
  PaginaNotificacoesSchema,
  ROTA_PORTAL_COMUNICADOS,
  type ComunicadoPortal,
  type PaginaNotificacoes,
} from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, B, comToken, erroDe, licenca, subirApi, type ApiDeTeste } from '../apoio/api';
import { criarSuperAdmin, criarUsuarioNoTenant, sessaoDoPortal } from '../apoio/portal';

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-do-agente-testes-t0217-com-folga';
const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;
const SUPER = { email: 'sino.t0217@exemplo.com.br', nome: 'Operador Sino Fictício', senha: 'Sino#Macuxi-2026' };
const URL_BKO = `/v1/core/${CAMINHO_NOTIFICACOES_BKO}`;
const C_SUSPENSA = '0e217c00-0000-4000-8000-00000000000c';
const D_NOVA = '0e217d00-0000-4000-8000-00000000000d';

type Item = PaginaNotificacoes['itens'][number];
/** Os comunicados publicados neste arquivo (a fixture dois-tenants já traz um, anterior às contas). */
const deTeste = (titulo: string) => titulo.endsWith(' T0217');

describe.skipIf(semBanco() || !!SEM_PORTAL)('T-0217 sino do BKO: comunicados do time Macuxi por empresa, lido por usuário (RN-CORE-93 a 96)', () => {
  let api: ApiDeTeste;
  let tokenSA = '';
  const tk: Record<string, string> = {};
  /** publicacao_id de cada comunicado publicado nos casos. */
  const pub = { todas1: crypto.randomUUID(), todas2: crypto.randomUUID(), soB: crypto.randomUUID(), soA: crypto.randomUUID(), depois: crypto.randomUUID() };

  const publicar = async (corpo: object): Promise<ComunicadoPortal> => {
    const r = await api.app.inject({ method: 'POST', url: ROTA_PORTAL_COMUNICADOS, headers: comToken(tokenSA), payload: corpo });
    expect(r.statusCode, r.body).toBe(201);
    return ComunicadoPortalSchema.parse(r.json());
  };
  const pagina = async (quem: string, query = 'limite=50'): Promise<PaginaNotificacoes> => {
    const r = await api.chamar(tk[quem]!, { method: 'GET', url: `${URL_BKO}?${query}` });
    expect(r.statusCode, `${quem}: ${r.body}`).toBe(200);
    expect(r.headers['cache-control'] ?? '').toMatch(/no-store/);
    return PaginaNotificacoesSchema.parse(r.json());
  };
  const marcar = (quem: string, id: string) => api.chamar(tk[quem]!, { method: 'POST', url: `${URL_BKO}/${id}/lida` });
  const marcarTodas = (quem: string) => api.chamar(tk[quem]!, { method: 'POST', url: `${URL_BKO}/lidas`, payload: {} });
  /** Linhas vivas de uma empresa como o banco guarda (pela administração, sem RLS), na ordem da RN-CORE-93. */
  const doBanco = async (tenantId: string) =>
    (
      await api.admin.query<{ id: string; publicacao_id: string; publicado_em: Date; titulo: string; texto: string }>(
        `select id::text, publicacao_id::text, publicado_em, titulo, texto from core.comunicado
          where tenant_id = $1 and deleted_at is null order by publicado_em desc, id desc`,
        [tenantId],
      )
    ).rows;
  /** Não lidas pela regra (RN-CORE-94), calculadas aqui a partir do banco: sem leitura do usuário e publicado depois da conta. */
  const naoLidasPelaRegra = async (tenantId: string, usuarioId: string) =>
    Number(
      (
        await api.admin.query<{ n: string }>(
          `select count(*)::text as n from core.comunicado c join core.usuario u on u.id = $2
            where c.tenant_id = $1 and c.deleted_at is null and c.publicado_em >= u.created_at
              and not exists (select 1 from core.comunicado_leitura l where l.comunicado_id = c.id and l.usuario_id = $2 and l.deleted_at is null)`,
          [tenantId, usuarioId],
        )
      ).rows[0]!.n,
    );
  const linhaDe = async (tenantId: string, publicacaoId: string) => (await doBanco(tenantId)).find((l) => l.publicacao_id === publicacaoId);

  beforeAll(async () => {
    api = await subirApi({ plataforma: { segredo: () => SEGREDO_PLATAFORMA } });
    await criarSuperAdmin(api.admin, SUPER);
    tokenSA = (await sessaoDoPortal(api, SUPER.email, SUPER.senha)).token;
    // empresa C suspensa ANTES das publicações: não recebe o "todas as empresas"
    await api.admin.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-susp', 'Suspensa T0217')", [C_SUSPENSA]);
    await api.admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [C_SUSPENSA]);
    for (const [k, email, t] of [
      ['analista', 'analista@exemplo.com.br', A],
      ['gerente', 'gerente@exemplo.com.br', A],
      ['admin', 'admin@exemplo.com.br', A],
      ['assistente', 'assistente@exemplo.com.br', A],
      ['vendedor', 'vendedor@exemplo.com.br', A],
      ['promotor', 'promotor@exemplo.com.br', A],
      ['supervisor', 'supervisor@exemplo.com.br', A],
      ['adminB', 'admin.b@exemplo.com.br', B],
    ] as const) {
      tk[k] = (await api.sessao(email, t)).access_token;
    }
    // publicações na ordem (cada uma na sua transação: publicado_em crescente)
    await publicar({ id: pub.todas1, tipo: 'aviso', titulo: 'Manutenção programada T0217', texto: 'Terça, das 22h às 23h.' });
    await publicar({ id: pub.todas2, tipo: 'lancamento', titulo: 'Macuxi Campo novo T0217', texto: '', link: '/bko/notificacoes' });
    await publicar({ id: pub.soB, tipo: 'versao', titulo: 'Versão só da Beta T0217', tenant_alvo_id: B.tenantId });
    await publicar({ id: pub.soA, tipo: 'versao', titulo: 'Versão só da Alfa T0217', texto: 'ERP novo.', link: 'https://exemplo.com.br/notas', tenant_alvo_id: A.tenantId });
  }, 180_000);
  afterAll(async () => {
    await api?.fechar();
  });

  describe('NB-01 distribuição (crit. 3, RN-CORE-93)', () => {
    it('RN-CORE-93: "todas as empresas" grava uma linha em cada empresa ativa (A e B) com o mesmo publicacao_id; a suspensa não recebe', async () => {
      const r = await api.admin.query<{ tenant_id: string; para_todas: boolean; publicado_em: Date }>(
        'select tenant_id::text, para_todas, publicado_em from core.comunicado where publicacao_id = $1 order by tenant_id',
        [pub.todas1],
      );
      const ativas = (await api.admin.query<{ id: string }>("select id::text from plataforma.tenant where status = 'ativo' and deleted_at is null order by id")).rows.map((x) => x.id);
      expect(r.rows.map((x) => x.tenant_id)).toEqual(ativas);
      expect(ativas).toEqual(expect.arrayContaining([A.tenantId, B.tenantId]));
      expect(ativas).not.toContain(C_SUSPENSA);
      expect(r.rows.every((x) => x.para_todas)).toBe(true);
      // a mesma hora em todas as empresas da publicação
      expect(new Set(r.rows.map((x) => x.publicado_em.toISOString())).size).toBe(1);
    });

    it('RN-CORE-93: o reenvio do mesmo publicacao_id depois de criar a empresa D devolve o já gravado e não chega a D', async () => {
      await api.admin.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-nova', 'Nova T0217')", [D_NOVA]);
      try {
        const antes = await api.admin.query('select count(*)::int as n from core.comunicado where publicacao_id = $1', [pub.todas1]);
        const de_novo = await publicar({ id: pub.todas1, tipo: 'aviso', titulo: 'Manutenção programada T0217', texto: 'Terça, das 22h às 23h.' });
        expect(de_novo.id).toBe(pub.todas1);
        expect(de_novo.tenant_alvo_id).toBeNull();
        const depois = await api.admin.query('select count(*)::int as n from core.comunicado where publicacao_id = $1', [pub.todas1]);
        expect(depois.rows[0].n).toBe(antes.rows[0].n);
        const emD = await api.admin.query('select count(*)::int as n from core.comunicado where tenant_id = $1', [D_NOVA]);
        expect(emD.rows[0].n).toBe(0);
      } finally {
        await api.admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [D_NOVA]);
      }
    });

    it('RN-CORE-93: publicado para uma empresa grava só nela (para_todas falso)', async () => {
      const r = await api.admin.query<{ tenant_id: string; para_todas: boolean }>('select tenant_id::text, para_todas from core.comunicado where publicacao_id = $1', [pub.soB]);
      expect(r.rows).toEqual([{ tenant_id: B.tenantId, para_todas: false }]);
    });
  });

  describe('NB-02 lista e valor × regra (crit. 2, RN-CORE-93 e RN-CORE-94)', () => {
    it('RN-CORE-93: A vê só os dela, do mais novo para o mais antigo; o item segue o notificacao@v1 e a hora é a gravada, em UTC', async () => {
      const p = await pagina('analista');
      const esperado = await doBanco(A.tenantId);
      expect(p.itens.map((i) => i.id)).toEqual(esperado.map((l) => l.id));
      // ordem da RN-CORE-93 conferida também pelos valores: publicado_em nunca cresce
      for (let k = 1; k < p.itens.length; k++) expect(p.itens[k]!.publicado_em <= p.itens[k - 1]!.publicado_em).toBe(true);
      expect(p.itens.map((i) => i.titulo).filter(deTeste)).toEqual(['Versão só da Alfa T0217', 'Macuxi Campo novo T0217', 'Manutenção programada T0217']);
      for (const [k, i] of p.itens.entries()) {
        ItemNotificacaoSchema.parse(i);
        expect(i.publicado_em).toMatch(/Z$/);
        expect(new Date(i.publicado_em).toISOString()).toBe(esperado[k]!.publicado_em.toISOString());
      }
      // rótulo × valor: tipo, link e texto vazio saem como publicados
      const campo = p.itens.find((i) => i.titulo === 'Macuxi Campo novo T0217')!;
      expect(campo).toMatchObject({ tipo: 'lancamento', texto: '', link: '/bko/notificacoes', lida: false });
      expect(p.itens.find((i) => i.titulo === 'Versão só da Alfa T0217')).toMatchObject({ tipo: 'versao', link: 'https://exemplo.com.br/notas' });
    });

    it('RN-CORE-94: nao_lidas = a contagem pela regra (sem leitura e publicado depois da conta), para cada usuário do BKO', async () => {
      for (const [quem, id] of [['analista', A.usuarios.analista], ['gerente', A.usuarios.gerente], ['admin', A.usuarios.admin], ['adminB', B.usuarios.admin]] as const) {
        const p = await pagina(quem);
        const tenant = quem === 'adminB' ? B.tenantId : A.tenantId;
        expect(p.nao_lidas, quem).toBe(await naoLidasPelaRegra(tenant, id));
        expect(p.nao_lidas, quem).toBe(p.itens.filter((i) => !i.lida).length);
      }
      // os 3 deste arquivo; o comunicado da fixture (dois-tenants) é anterior às contas e já conta como lido
      expect((await pagina('analista')).nao_lidas).toBe(3);
    });
  });

  describe('NB-03 cursor (crit. 2, RN-CORE-93)', () => {
    it('RN-CORE-93: com limite 1, as páginas entregam a lista inteira sem repetir nem pular; nao_lidas é o total, não o da página', async () => {
      const inteira = await pagina('analista');
      const vistos: string[] = [];
      let cursor: string | null = null;
      let paginas = 0;
      do {
        const p: PaginaNotificacoes = await pagina('analista', `limite=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        expect(p.itens.length).toBeLessThanOrEqual(1);
        expect(p.nao_lidas).toBe(inteira.nao_lidas);
        vistos.push(...p.itens.map((i) => i.id));
        cursor = p.proximo_cursor;
        paginas += 1;
      } while (cursor && paginas < 20);
      expect(vistos).toEqual(inteira.itens.map((i) => i.id));
      expect(cursor).toBeNull();
    });

    it('RN-CORE-93: limite padrão 20; limite 0, 51 e cursor malformado = 400', async () => {
      const r = await api.chamar(tk.analista!, { method: 'GET', url: URL_BKO });
      expect(r.statusCode, r.body).toBe(200);
      for (const q of ['limite=0', 'limite=51', 'cursor=qualquer', `cursor=${encodeURIComponent('2026-11-30T10:00:00Z~nao-uuid')}`]) {
        const x = await api.chamar(tk.analista!, { method: 'GET', url: `${URL_BKO}?${q}` });
        expect(x.statusCode, `${q}: ${x.body}`).toBe(400);
      }
    });
  });

  describe('NB-04 isolamento entre empresas (crit. 3, RN-CORE-93)', () => {
    it('RN-CORE-93: B vê só os que recebeu (as linhas de B), nunca a linha nem o comunicado só de A', async () => {
      const p = await pagina('adminB');
      const deB = await doBanco(B.tenantId);
      expect(p.itens.map((i) => i.id)).toEqual(deB.map((l) => l.id));
      expect(p.itens.map((i) => i.titulo).filter(deTeste)).toEqual(['Versão só da Beta T0217', 'Macuxi Campo novo T0217', 'Manutenção programada T0217']);
      const idsDeA = (await doBanco(A.tenantId)).map((l) => l.id);
      expect(p.itens.some((i) => idsDeA.includes(i.id))).toBe(false);
      // e o contrário: A não vê o só da Beta
      expect((await pagina('analista')).itens.some((i) => i.titulo === 'Versão só da Beta T0217')).toBe(false);
    });

    it('RN-CORE-93: B marcar a linha de A responde 404 igual ao inexistente; nenhuma leitura é gravada', async () => {
      const deA = (await linhaDe(A.tenantId, pub.soA))!;
      const r = await marcar('adminB', deA.id);
      expect(r.statusCode, r.body).toBe(404);
      expect(erroDe(r).codigo).toBe('NOTIFICACAO_NAO_ENCONTRADA');
      const inexistente = await marcar('adminB', crypto.randomUUID());
      expect(inexistente.statusCode).toBe(404);
      expect(erroDe(inexistente)).toEqual(erroDe(r));
      const lidas = await api.admin.query('select count(*)::int as n from core.comunicado_leitura where comunicado_id = $1', [deA.id]);
      expect(lidas.rows[0].n).toBe(0);
    });
  });

  describe('NB-05 e NB-06 lido por usuário (crit. 2 e 3, RN-CORE-94)', () => {
    it('RN-CORE-94: marcar um muda só para quem marcou; repetir é idempotente e mantém a primeira hora', async () => {
      const alvo = (await linhaDe(A.tenantId, pub.soA))!;
      const gerenteAntes = (await pagina('gerente')).nao_lidas;
      const r = await marcar('analista', alvo.id);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toEqual({ id: alvo.id, lida: true });
      const primeira = await api.admin.query<{ lida_em: Date }>('select lida_em from core.comunicado_leitura where comunicado_id = $1 and usuario_id = $2', [alvo.id, A.usuarios.analista]);
      expect(primeira.rowCount).toBe(1);
      expect((await marcar('analista', alvo.id)).statusCode).toBe(200);
      const segunda = await api.admin.query<{ lida_em: Date }>('select lida_em from core.comunicado_leitura where comunicado_id = $1 and usuario_id = $2', [alvo.id, A.usuarios.analista]);
      expect(segunda.rowCount).toBe(1);
      expect(segunda.rows[0]!.lida_em.toISOString()).toBe(primeira.rows[0]!.lida_em.toISOString());
      const dele = await pagina('analista');
      expect(dele.itens.find((i) => i.id === alvo.id)!.lida).toBe(true);
      expect(dele.nao_lidas).toBe(2);
      const doGerente = await pagina('gerente');
      expect(doGerente.itens.find((i) => i.id === alvo.id)!.lida).toBe(false);
      expect(doGerente.nao_lidas).toBe(gerenteAntes);
    });

    it('RN-CORE-94: "Marcar todas como lidas" zera nao_lidas de quem marcou (o ponto apaga), não muda o colega; repetir marca 0', async () => {
      const antes = (await pagina('gerente')).nao_lidas;
      expect(antes).toBeGreaterThan(0);
      const analistaAntes = (await pagina('analista')).nao_lidas;
      const r = await marcarTodas('gerente');
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toEqual({ marcadas: antes, nao_lidas: 0 });
      const p = await pagina('gerente');
      expect(p.nao_lidas).toBe(0);
      expect(p.itens.every((i) => i.lida)).toBe(true);
      expect((await pagina('analista')).nao_lidas).toBe(analistaAntes);
      const de_novo = await marcarTodas('gerente');
      expect(de_novo.json()).toEqual({ marcadas: 0, nao_lidas: 0 });
      // corpo fora do contrato ({} estrito)
      const extra = await api.chamar(tk.gerente!, { method: 'POST', url: `${URL_BKO}/lidas`, payload: { todas: true } });
      expect(extra.statusCode, extra.body).toBe(400);
    });

    it('RN-CORE-94: a conta criada depois da publicação já vê os anteriores como lidos; o publicado depois chega não lido', async () => {
      const email = 'novo.analista.t0217@exemplo.com.br';
      const senha = 'Novo#Analista-2026';
      await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, email, nome: 'Analista Novo T0217', senha, perfil: 'analista' });
      const login = await api.entrar(email, { senha });
      expect(login.statusCode, login.body).toBe(200);
      tk.novo = (login.json() as { access_token: string }).access_token;
      const antes = await pagina('novo');
      expect(antes.itens.map((i) => i.id)).toEqual((await doBanco(A.tenantId)).map((l) => l.id));
      expect(antes.itens.every((i) => i.lida)).toBe(true);
      expect(antes.nao_lidas).toBe(0);
      await publicar({ id: pub.depois, tipo: 'aviso', titulo: 'Aviso depois da conta T0217' });
      const depois = await pagina('novo');
      expect(depois.itens[0]).toMatchObject({ titulo: 'Aviso depois da conta T0217', lida: false });
      expect(depois.nao_lidas).toBe(1);
    });
  });

  describe('NB-08 perfil e licença (crit. 1 e 4, RN-CORE-33 e RN-CORE-01)', () => {
    it('RN-CORE-33: vendedor, promotor e supervisor recebem 403 PERFIL_SEM_BKO na lista, no marcar e no marcar todas', async () => {
      const alvo = (await linhaDe(A.tenantId, pub.todas1))!;
      for (const quem of ['vendedor', 'promotor', 'supervisor']) {
        for (const op of [
          { method: 'GET' as const, url: URL_BKO },
          { method: 'POST' as const, url: `${URL_BKO}/${alvo.id}/lida` },
          { method: 'POST' as const, url: `${URL_BKO}/lidas`, payload: {} },
        ]) {
          const r = await api.chamar(tk[quem]!, op);
          expect(r.statusCode, `${quem} ${op.method} ${op.url}: ${r.body}`).toBe(403);
          expect(erroDe(r).codigo).toBe('PERFIL_SEM_BKO');
        }
      }
      const lidas = await api.admin.query('select count(*)::int as n from core.comunicado_leitura where usuario_id = any($1::uuid[])', [
        [A.usuarios.vendedor1, A.usuarios.promotor, A.usuarios.supervisor],
      ]);
      expect(lidas.rows[0].n).toBe(0);
    });

    it('RN-CORE-93: todo perfil de BKO (admin, gerente, analista, assistente) lê o sino', async () => {
      for (const quem of ['admin', 'gerente', 'analista', 'assistente']) expect((await pagina(quem)).itens.length, quem).toBeGreaterThan(0);
    });

    it('sem token = 401; super-admin sem empresa = 400 TENANT_OBRIGATORIO e com x-macuxi-tenant = 200 (casca unificada)', async () => {
      expect((await api.chamar(null, { method: 'GET', url: URL_BKO })).statusCode).toBe(401);
      const semTenant = await api.chamar(tokenSA, { method: 'GET', url: URL_BKO });
      expect(semTenant.statusCode, semTenant.body).toBe(400);
      expect(erroDe(semTenant).codigo).toBe('TENANT_OBRIGATORIO');
      const comTenant = await api.app.inject({
        method: 'GET',
        url: URL_BKO,
        headers: { ...comToken(tokenSA), [CABECALHO_TENANT_PLATAFORMA]: A.tenantId },
      });
      expect(comTenant.statusCode, comTenant.body).toBe(200);
      expect(PaginaNotificacoesSchema.parse(comTenant.json())).toEqual({ itens: [], nao_lidas: 0, proximo_cursor: null });
    });

    it('RN-CORE-01: o Core não desliga em nenhum nível, então o sino nunca responde MODULO_INATIVO', async () => {
      for (const [nivel, alvo] of [['tenant', undefined], ['perfil', 'analista'], ['usuario', A.usuarios.analista]] as const) {
        const r = await licenca(api, tk.admin!, nivel, 'core', false, alvo);
        expect(r.statusCode, `${nivel}: ${r.body}`).toBe(422);
      }
      expect((await api.chamar(tk.analista!, { method: 'GET', url: URL_BKO })).statusCode).toBe(200);
    });
  });

  describe('NB-09 editar e retirar no portal (RN-CORE-93 e RN-CORE-95)', () => {
    it('RN-CORE-95: corrigir título e texto muda em A e em B, mantém tipo, hora e o lido de quem já leu', async () => {
      const alvoA = (await linhaDe(A.tenantId, pub.todas1))!;
      const r = await api.app.inject({ method: 'PATCH', url: `${ROTA_PORTAL_COMUNICADOS}/${pub.todas1}`, headers: comToken(tokenSA), payload: { titulo: 'Manutenção remarcada T0217', texto: 'Quarta, das 22h às 23h.' } });
      expect(r.statusCode, r.body).toBe(200);
      for (const quem of ['gerente', 'adminB']) {
        const i = (await pagina(quem)).itens.find((x) => x.titulo === 'Manutenção remarcada T0217');
        expect(i, quem).toMatchObject({ tipo: 'aviso', texto: 'Quarta, das 22h às 23h.' });
      }
      const g = (await pagina('gerente')).itens.find((x) => x.id === alvoA.id)!;
      expect(g.lida).toBe(true); // o gerente marcou todas antes
      expect(new Date(g.publicado_em).toISOString()).toBe(alvoA.publicado_em.toISOString());
    });

    it('RN-CORE-93: retirar tira o comunicado do sino de A e de B; marcar o retirado dá 404 igual; nao_lidas segue a regra', async () => {
      const alvoA = (await linhaDe(A.tenantId, pub.todas2))!;
      const r = await api.app.inject({ method: 'DELETE', url: `${ROTA_PORTAL_COMUNICADOS}/${pub.todas2}`, headers: comToken(tokenSA) });
      expect(r.statusCode, r.body).toBe(204);
      for (const quem of ['analista', 'adminB']) {
        const p = await pagina(quem);
        expect(p.itens.some((i) => i.titulo === 'Macuxi Campo novo T0217'), quem).toBe(false);
      }
      expect((await pagina('analista')).nao_lidas).toBe(await naoLidasPelaRegra(A.tenantId, A.usuarios.analista));
      const m = await marcar('analista', alvoA.id);
      expect(m.statusCode).toBe(404);
      expect(erroDe(m).codigo).toBe('NOTIFICACAO_NAO_ENCONTRADA');
    });
  });

  describe('NB-10 pendência operacional fora do sino (crit. 5, RN-CORE-96)', () => {
    it('RN-CORE-96: a recusa do ERP em core.notificacao não aparece no sino nem conta como não lida', async () => {
      const antes = await pagina('analista');
      await api.admin.query(
        `insert into core.notificacao (id, tenant_id, usuario_id, tipo, titulo, corpo, origem_modulo, prioridade)
         values ($1, $2, $3, 'pedido', 'Pedido recusado pelo ERP T0217', 'Recusa do ERP no pedido de teste', 'integracao', 'alta'),
                ($4, $2, $3, 'sistema', 'Falha do Conector T0217', 'Conector sem contato', 'integracao', 'alta')`,
        [crypto.randomUUID(), A.tenantId, A.usuarios.analista, crypto.randomUUID()],
      );
      const depois = await pagina('analista');
      expect(depois.itens.map((i) => i.id)).toEqual(antes.itens.map((i) => i.id));
      expect(depois.itens.some((i: Item) => i.titulo.includes('recusado pelo ERP') || i.titulo.includes('Conector'))).toBe(false);
      expect(depois.nao_lidas).toBe(antes.nao_lidas);
    });

    it('RN-CORE-96: o macuxi_app (rotas, consumidores e workers do tenant) não grava, altera nem apaga em core.comunicado', async () => {
      const cli = await api.pool.connect();
      try {
        for (const sql of [
          `insert into core.comunicado (tenant_id, publicacao_id, para_todas, tipo, titulo, publicado_por) values ('${A.tenantId}', gen_random_uuid(), false, 'aviso', 'x', gen_random_uuid())`,
          "update core.comunicado set titulo = 'x'",
          'delete from core.comunicado',
        ]) {
          const e = await cli.query(sql).then(
            () => null,
            (x: { code?: string }) => x,
          );
          expect(e?.code, sql).toBe('42501');
        }
      } finally {
        cli.release();
      }
    });
  });
});
