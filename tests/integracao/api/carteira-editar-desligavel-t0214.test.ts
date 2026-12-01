/**
 * T-0214 H5 desligável (decisão do dono do produto, 30/11/2026 ~19h50: "H5 sim mas isso deve ser uma permissao que pode ser
 * desligada no perfil de usuario") pela API REAL (createApp × Postgres como macuxi_app × fixture dois-tenants; 0118).
 *
 * O administrador do cliente desliga `carteira.editar` no perfil de FÁBRICA Supervisor pelo mesmo PUT da tela de Perfis
 * (Acesso › Perfis de acesso, `PUT /v1/core/perfis/:codigo`, grava `plataforma.perfil_concessao`) e:
 * - desligada: o supervisor no app Gestão (`x-macuxi-app: gestao/...`) recebe 403 PERFIL_SEM_ACESSO em `PUT /carteira`,
 *   `DELETE /carteira/:id`, `POST /carteira/movimentos/previa` e `POST /carteira/movimentos`, sem gravar nada;
 * - `GET /carteira/movimentos` é leitura (`carteira.ver`, superfície BKO): não depende de `carteira.editar` (mesmo status
 *   ligada ou desligada);
 * - religada: volta ao escopo da equipe (RN-CORE-90): transferência para fora da equipe = 422 CARTEIRA_FORA_DA_EQUIPE nas
 *   rotas de movimento e também no `PUT /carteira` (vincular cliente a vendedor fora da equipe) e no `DELETE /carteira/:id`
 *   (desvincular vendedor fora da equipe); dentro da equipe = 200/204.
 * A fixture dois-tenants deixa a empresa A em 'legado' (a tela recusa gravar, 422 PERFIS_NAO_MIGRADOS): o 1º caso confere isso e
 * liga a leitura por concessão (`plataforma.ligar_leitura_por_concessao`, como a 0109 fez nas empresas sem conflito).
 * Convenção: `it` = critério (vermelho = defeito em recado ao dono). O perfil volta ao estado da fixture no afterAll.
 */
import { randomUUID } from 'node:crypto';
import { PerfilDetalheV2Schema, type PerfilDetalheV2 } from '@macuxi/core/contracts';
import { semBanco } from '@macuxi/db/teste/estado';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, erroDe, subirApi, type ApiDeTeste } from '../apoio/api';

const U = A.usuarios;
const CHAVE = 'carteira.editar';
const GESTAO = { 'x-macuxi-app': 'gestao/1.0.45' };

describe.skipIf(semBanco())('T-0214 H5 — carteira.editar desligável no perfil (RN-CORE-90, Postgres)', () => {
  let api: ApiDeTeste;
  let admin = '';
  let supervisor = '';
  let original: PerfilDetalheV2 | null = null;

  const q = async <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
    (await api.admin.query<T>(sql, p)).rows;
  const detalhe = async (): Promise<PerfilDetalheV2> => {
    const r = await api.chamar(admin, { method: 'GET', url: '/v1/core/perfis/supervisor' });
    expect(r.statusCode, r.body).toBe(200);
    return PerfilDetalheV2Schema.parse(r.json());
  };
  /** O mesmo corpo que a tela monta (`corpoDoPut`): o conjunto inteiro concedido, sem as travadas pelo cargo. */
  const gravar = async (ligada: boolean) => {
    const d = await detalhe();
    const permissoes = d.permissoes
      .filter((p) => p.concedida && !p.trava && p.chave !== CHAVE)
      .map((p) => ({ chave: p.chave, ...(p.nivel ? { nivel: p.nivel } : {}), ...(p.alvos ? { alvos: p.alvos } : {}) }));
    if (ligada) permissoes.push({ chave: CHAVE });
    const r = await api.chamar(admin, {
      method: 'PUT',
      url: '/v1/core/perfis/supervisor',
      payload: { nome: d.perfil.nome, descricao: d.perfil.descricao, permissoes, atualizado_em: d.atualizado_em },
    });
    expect(r.statusCode, r.body).toBe(200);
    const depois = PerfilDetalheV2Schema.parse(r.json());
    expect(depois.permissoes.find((p) => p.chave === CHAVE)?.concedida, 'concessão gravada').toBe(ligada);
  };
  const concessaoViva = async () =>
    (
      await q(
        `select 1 from plataforma.perfil_concessao c join plataforma.perfil p on p.id = c.perfil_id
          where c.tenant_id = $1 and p.codigo = 'supervisor' and c.chave = $2 and c.deleted_at is null`,
        [A.tenantId, CHAVE],
      )
    ).length;
  const chamarGestao = (metodo: 'PUT' | 'DELETE' | 'POST' | 'GET', url: string, payload?: object) =>
    api.chamar(supervisor, { method: metodo, url, headers: GESTAO, ...(payload ? { payload } : {}) });
  const transferir = (id: string, de: string, para: string, clientes: string[]) => ({
    id,
    tipo: 'transferir',
    papel: 'vendedor',
    de_usuario_id: de,
    para_usuario_id: para,
    clientes: { ids: clientes },
  });
  const movimentosDa = async (op: string) =>
    Number((await q<{ n: string }>('select count(*) as n from core.carteira_movimento where operacao_id = $1', [op]))[0]!.n);
  const vinculos = async (cliente: string, usuario: string) =>
    (
      await q<{ id: string }>(
        "select id::text from core.carteira where cliente_id = $1 and usuario_id = $2 and papel = 'vendedor' and deleted_at is null",
        [cliente, usuario],
      )
    ).map((l) => l.id);

  beforeAll(async () => {
    api = await subirApi();
    admin = (await api.sessao('admin@exemplo.com.br')).access_token;
    supervisor = (await api.sessao('supervisor@exemplo.com.br')).access_token;
  });

  afterAll(async () => {
    try {
      if (original) await gravar(original.permissoes.find((p) => p.chave === CHAVE)?.concedida ?? false);
    } finally {
      await api?.fechar();
    }
  });

  it("1 (legado): na empresa em 'legado' a tela de Perfis não grava (422 PERFIS_NAO_MIGRADOS, para qualquer chave) e o supervisor segue com carteira.editar", async () => {
    expect((await q<{ l: string }>('select plataforma.leitura_de_perfis($1) as l', [A.tenantId]))[0]!.l).toBe('legado');
    const d = await detalhe();
    const r = await api.chamar(admin, {
      method: 'PUT',
      url: '/v1/core/perfis/supervisor',
      payload: { nome: d.perfil.nome, descricao: d.perfil.descricao, permissoes: [], atualizado_em: d.atualizado_em },
    });
    expect([r.statusCode, erroDe(r).codigo], r.body).toEqual([422, 'PERFIS_NAO_MIGRADOS']);
    expect(d.permissoes.find((p) => p.chave === CHAVE)?.concedida).toBe(true);
    // daqui em diante a empresa em 'concessao', como as de produção sem conflito (0109) e toda empresa nova
    expect((await q<{ r: string }>('select plataforma.ligar_leitura_por_concessao($1) as r', [A.tenantId]))[0]!.r).toBe('ligado');
    original = await detalhe();
  });

  it('1: o perfil de fábrica Supervisor mostra carteira.editar livre (sem trava do cargo) e ligada pela 0118', async () => {
    const d = await detalhe();
    const linha = d.permissoes.find((p) => p.chave === CHAVE);
    expect(linha, 'carteira.editar na tabela de Perfis').toBeDefined();
    expect(linha).toMatchObject({ concedida: true, trava: null, disponivel: true });
    expect(await concessaoViva()).toBe(1);
  });

  it('1 e 2: desligada pelo PUT da tela, as 4 rotas de escrita da carteira recusam o supervisor do app Gestão com 403 PERFIL_SEM_ACESSO, sem gravar', async () => {
    await gravar(false);
    expect(await concessaoViva()).toBe(0);
    const op = randomUUID();
    const vinculo = (await vinculos(A.clientes.c1, U.vendedor1))[0] ?? randomUUID();
    const casos: Array<[string, () => ReturnType<typeof chamarGestao>]> = [
      ['PUT /carteira', () => chamarGestao('PUT', '/v1/core/carteira', { cliente_id: A.clientes.c2, usuario_id: U.vendedor1, papel: 'vendedor' })],
      ['DELETE /carteira/:id', () => chamarGestao('DELETE', `/v1/core/carteira/${vinculo}`)],
      ['POST movimentos/previa', () => chamarGestao('POST', '/v1/core/carteira/movimentos/previa', transferir(op, U.vendedor1, U.vendedor1, [A.clientes.c1]))],
      ['POST movimentos', () => chamarGestao('POST', '/v1/core/carteira/movimentos', transferir(op, U.vendedor1, U.vendedor1, [A.clientes.c1]))],
    ];
    for (const [nome, chamar] of casos) {
      const r = await chamar();
      expect([r.statusCode, erroDe(r).codigo], `${nome}: ${r.body}`).toEqual([403, 'PERFIL_SEM_ACESSO']);
    }
    expect(await movimentosDa(op)).toBe(0);
    expect(await vinculos(A.clientes.c2, U.vendedor1)).toEqual([]);
  });

  it('2: GET carteira/movimentos é leitura (carteira.ver): o status não muda com carteira.editar ligada ou desligada', async () => {
    await gravar(false);
    const desligada = (await chamarGestao('GET', '/v1/core/carteira/movimentos')).statusCode;
    await gravar(true);
    const ligada = (await chamarGestao('GET', '/v1/core/carteira/movimentos')).statusCode;
    expect(desligada).toBe(ligada);
  });

  it('religada: movimentos voltam ao escopo da equipe (fora = 422 CARTEIRA_FORA_DA_EQUIPE; dentro, a prévia = 200)', async () => {
    await gravar(true);
    expect(await concessaoViva()).toBe(1);
    const op = randomUUID();
    for (const url of ['/v1/core/carteira/movimentos/previa', '/v1/core/carteira/movimentos']) {
      const r = await chamarGestao('POST', url, transferir(op, U.vendedor1, U.vendedor2, [A.clientes.c1]));
      expect(r.statusCode, `${url}: ${r.body}`).toBe(422);
      expect(erroDe(r).detalhes).toMatchObject({ erro: 'CARTEIRA_FORA_DA_EQUIPE' });
    }
    expect(await movimentosDa(op)).toBe(0);
    const dentro = await chamarGestao('POST', '/v1/core/carteira/movimentos/previa', transferir(randomUUID(), U.vendedor1, U.vendedor1, [A.clientes.c1]));
    expect(dentro.statusCode, dentro.body).not.toBe(403);
  });

  it('religada (RN-CORE-90): PUT /carteira e DELETE /carteira/:id também ficam na equipe — vincular ou desvincular vendedor fora da equipe = 422, sem gravar', async () => {
    await gravar(true);
    const antes = await vinculos(A.clientes.c2, U.vendedor2);
    const put = await chamarGestao('PUT', '/v1/core/carteira', { cliente_id: A.clientes.c2, usuario_id: U.vendedor2, papel: 'vendedor' });
    const novos = (await vinculos(A.clientes.c2, U.vendedor2)).filter((id) => !antes.includes(id));
    // limpeza antes do expect: se a API gravou vínculo novo (defeito), ele não fica para os outros casos
    if (novos.length) await q('update core.carteira set deleted_at = now() where id = any($1::uuid[])', [novos]);
    expect(put.statusCode, `PUT fora da equipe: ${put.body}`).toBe(422);

    const alheio = (await vinculos(A.clientes.c3, U.vendedor2))[0];
    if (alheio) {
      const del = await chamarGestao('DELETE', `/v1/core/carteira/${alheio}`);
      if (del.statusCode === 204) await q('update core.carteira set deleted_at = null where id = $1', [alheio]);
      expect(del.statusCode, `DELETE fora da equipe: ${del.body}`).toBe(422);
    }
  });
});
