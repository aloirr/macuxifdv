/**
 * T-0221 (Play Store, PS1), critério 4 — exclusão da conta pedida pelo próprio usuário (RN-CORE-97; ADR 0088; desenho
 * docs/desenho/T-0221.md §3), com a API REAL (createApp × Postgres como macuxi_app × fixture dois-tenants) e a porta de e-mail
 * REAL (`portaRealDeTeste`, outbox cifrada). Matriz e roteiro: docs/testes/T-0221.md.
 *
 * Cobre, entre módulos e de ponta a ponta: o pedido de cada perfil (só o próprio), a fila do app (push `conta_exclusao`, reenvio),
 * a página pública (e-mail e senha; senha vencida, bloqueado e senha errada não gravam e a resposta não muda), só o admin do
 * tenant decide (os outros perfis 403, o de outra empresa 404), único admin 422 (outro admin sem `acessa_sistema` não conta), a
 * execução (login desativado, sessões encerradas, localização apagada, convite pendente revogado, pedidos guardados), o usuário anonimizado que não volta nem pelo BKO nem pela carga do ERP e os 3 e-mails.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { definirTenant } from '@macuxi/db/teste';
import type { ContextoConsumo, ItemPush, ResultadoItemPush } from '@macuxi/platform-sdk';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { A, B, erroDe, novoIp, SEGREDO_JWT, SENHA, subirApi, type ApiDeTeste } from '../apoio/api';
import { cargaDaOutbox, criarEspiaoEmail, logEmMemoria, portaRealDeTeste } from '../apoio/email';
import type { CifraEmail } from '../../../apps/api/src/email';

const URL_PEDIR = '/v1/core/conta/exclusao';
const URL_LISTA = '/v1/core/conta/exclusao/solicitacoes';
const URL_PUBLICA = '/v1/publico/conta/exclusao';
const EVENTO_VENDEDOR_ERP = 'integracao.vendedor.atualizado@1';
const MSG_UNICO_ADMIN = 'Antes de excluir sua conta, defina outro administrador.';

describe.skipIf(semBanco())('T-0221 — exclusão da conta (RN-CORE-97) ponta a ponta: app, BKO, página pública, decisão e e-mails', () => {
  let api: ApiDeTeste;
  let cifra: CifraEmail;
  const tk = { admin: '', analista: '', assistente: '', gerente: '', supervisor: '', vendedor1: '', vendedor2: '', promotor: '', adminB: '', vendedorB: '' };
  /** Pedido de cada usuário (id gerado "no aparelho"). */
  const pedidoDe: Record<string, string> = {};

  const pedir = (token: string, id: string, extra: Record<string, unknown> = {}) => api.chamar(token, { method: 'POST', url: URL_PEDIR, payload: { id, ...extra } });
  const decidir = (token: string, id: string, acao: 'executar' | 'recusar', motivo?: string) =>
    api.chamar(token, { method: 'POST', url: `${URL_LISTA}/${id}/${acao}`, payload: acao === 'recusar' ? { motivo } : {} });
  const pedidosDo = async (usuarioId: string) =>
    (await api.admin.query<{ id: string; situacao: string; origem: string }>('select id::text, situacao, origem from core.conta_exclusao_pedido where usuario_id = $1 and deleted_at is null order by created_at', [usuarioId])).rows;
  const usuario = async (id: string) =>
    (await api.admin.query<{ nome: string; email: string; ativo: boolean; telefone: string | null; senha_hash: string | null; tentativas_falhas: number; external_id: string | null }>(
      'select nome, email, ativo, telefone, senha_hash, tentativas_falhas, external_id from core.usuario where id = $1',
      [id],
    )).rows[0]!;
  const publica = (corpo: { id: string; email: string; senha: string }) => api.app.inject({ method: 'POST', url: URL_PUBLICA, payload: corpo, remoteAddress: novoIp() });
  const push = async (token: string, itens: ItemPush[]): Promise<ResultadoItemPush[]> => {
    const r = await api.chamar(token, { method: 'POST', url: '/v1/sync/push', payload: { itens } });
    expect(r.statusCode, r.body).toBe(200);
    return (r.json() as { resultados: ResultadoItemPush[] }).resultados;
  };
  const itemFila = (id: string, operacao: 'upsert' | 'remover' = 'upsert', payload: Record<string, unknown> = { id }): ItemPush => ({ id, entidade: 'conta_exclusao', operacao, payload }) as ItemPush;
  const emailsDo = async (usuarioId: string) =>
    (await api.admin.query<{ id: string; modelo: string }>("select id::text, modelo from plataforma.email_saida where usuario_id = $1 and modelo like 'conta_exclusao_%' order by created_at, id", [usuarioId])).rows;

  beforeAll(async () => {
    const espiao = criarEspiaoEmail();
    const real = portaRealDeTeste(espiao, { segredoJwt: SEGREDO_JWT, log: logEmMemoria([]) });
    cifra = real.cifra;
    api = await subirApi({ email: espiao, emailReal: real.porta });
    for (const [chave, email] of [
      ['admin', 'admin@exemplo.com.br'],
      ['analista', 'analista@exemplo.com.br'],
      ['assistente', 'assistente@exemplo.com.br'],
      ['gerente', 'gerente@exemplo.com.br'],
      ['supervisor', 'supervisor@exemplo.com.br'],
      ['vendedor1', 'vendedor@exemplo.com.br'],
      ['vendedor2', 'vendedor2@exemplo.com.br'],
      ['promotor', 'promotor@exemplo.com.br'],
    ] as const) {
      tk[chave] = (await api.sessao(email)).access_token;
    }
    tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
    tk.vendedorB = (await api.sessao('vendedor@exemplo.com.br', B)).access_token;
  }, 180_000);

  afterAll(async () => {
    if (api) await api.fechar();
  });

  // ------------------------------------------------------------------------------------------------ pedir (RN-CORE-97 a, b)
  it('a. todo perfil pede a exclusão da PRÓPRIA conta pela rota (BKO/app logado): promotor, vendedor, supervisor, gerente e analista; o corpo não escolhe o usuário', async () => {
    for (const quem of ['promotor', 'vendedor2', 'supervisor', 'gerente', 'analista'] as const) {
      const id = randomUUID();
      const r = await pedir(tk[quem], id);
      expect(r.statusCode, `${quem}: ${r.body}`).toBe(200);
      expect(r.json()).toMatchObject({ id, situacao: 'pedida' });
      pedidoDe[quem] = id;
      const usuarioId = A.usuarios[quem];
      expect(await pedidosDo(usuarioId), quem).toEqual([{ id, situacao: 'pedida', origem: 'app' }]);
    }
    // o corpo é estrito: `usuario_id` de outro usuário é recusado (400), nunca grava pedido para ele
    const r = await pedir(tk.vendedor1, randomUUID(), { usuario_id: A.usuarios.gerente });
    expect(r.statusCode, r.body).toBe(400);
    expect(await pedidosDo(A.usuarios.vendedor1)).toEqual([]);
  });

  it('b. idempotente: o reenvio do mesmo id devolve o mesmo pedido; outro id com pedido aberto devolve o aberto (um só por usuário)', async () => {
    const r1 = await pedir(tk.promotor, pedidoDe.promotor!);
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toMatchObject({ id: pedidoDe.promotor, situacao: 'pedida' });
    const r2 = await pedir(tk.promotor, randomUUID());
    expect(r2.statusCode).toBe(200);
    expect(r2.json()).toMatchObject({ id: pedidoDe.promotor });
    expect(await pedidosDo(A.usuarios.promotor)).toHaveLength(1);
    // a assistente já tem o pedido aberto da fixture: pedir de novo devolve o da fixture
    const aberto = (await pedidosDo(A.usuarios.assistente))[0]!;
    const r3 = await pedir(tk.assistente, randomUUID());
    expect(r3.json()).toMatchObject({ id: aberto.id, situacao: 'pedida' });
    // o id de outro usuário é conflito (409), não "o meu pedido"
    const r4 = await pedir(tk.supervisor, pedidoDe.promotor!);
    expect(r4.statusCode, r4.body).toBe(409);
    expect(erroDe(r4).codigo).toBe('ID_EM_USO');
  });

  it('d. o único admin ativo da empresa não pede a própria exclusão (422 RN-CORE-97, com o texto da regra) e nada é gravado', async () => {
    const r = await pedir(tk.admin, randomUUID());
    expect(r.statusCode, r.body).toBe(422);
    expect(erroDe(r)).toMatchObject({ codigo: 'RN-CORE-97', mensagem: MSG_UNICO_ADMIN });
    expect(await pedidosDo(A.usuarios.admin)).toEqual([]);
  });

  it('d. (limite) outro admin ATIVO mas sem `acessa_sistema` não conta: o admin segue "único" (422); com acesso, ele pode pedir', async () => {
    const outro = A.usuarios.analista;
    const antes = (await api.admin.query<{ perfil: string; acessa_sistema: boolean }>('select perfil, acessa_sistema from core.usuario where id = $1', [outro])).rows[0]!;
    try {
      await api.admin.query("update core.usuario set perfil = 'admin', acessa_sistema = false where id = $1", [outro]);
      const r = await pedir(tk.admin, randomUUID());
      expect(r.statusCode, r.body).toBe(422);
      expect(erroDe(r)).toMatchObject({ codigo: 'RN-CORE-97', mensagem: MSG_UNICO_ADMIN });
      expect(await pedidosDo(A.usuarios.admin)).toEqual([]);
      // controle: o mesmo admin COM acesso ao sistema libera o pedido (a regra conta só quem entra)
      await api.admin.query('update core.usuario set acessa_sistema = true where id = $1', [outro]);
      const id = randomUUID();
      const ok = await pedir(tk.admin, id);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json()).toMatchObject({ id, situacao: 'pedida' });
    } finally {
      // o pedido de controle sai (a massa dos casos seguintes conta o admin sem pedido) e o analista volta ao que era
      await api.admin.query('update core.conta_exclusao_pedido set deleted_at = now() where usuario_id = $1 and deleted_at is null', [A.usuarios.admin]);
      await api.admin.query('update core.usuario set perfil = $2, acessa_sistema = $3 where id = $1', [outro, antes.perfil, antes.acessa_sistema]);
    }
  });

  // ------------------------------------------------------------------------------------------------ app sem sinal (fila)
  it('offline → reconexão: o item `conta_exclusao` da fila é aceito, o reenvio do mesmo item não duplica e "remover" é recusado', async () => {
    const id = randomUUID();
    expect((await push(tk.vendedor1, [itemFila(id)]))[0]).toMatchObject({ id, status: 'aceito' });
    expect((await push(tk.vendedor1, [itemFila(id)]))[0]).toMatchObject({ id, status: 'aceito' });
    expect(await pedidosDo(A.usuarios.vendedor1)).toEqual([{ id, situacao: 'pedida', origem: 'app' }]);
    pedidoDe.vendedor1 = id;
    const ev = await api.admin.query<{ payload: Record<string, unknown> }>("select payload from plataforma.evento where agregado_id = $1 and nome = 'core.usuario.exclusao_pedida@1'", [id]);
    expect(ev.rows).toHaveLength(1);
    expect(JSON.stringify(ev.rows[0]!.payload)).not.toMatch(/@exemplo|Vendedor/);
    expect((await push(tk.vendedor1, [itemFila(id, 'remover')]))[0]).toMatchObject({ status: 'rejeitado', codigo: 'OPERACAO_NAO_SUPORTADA' });
    // o id do payload diferente do id do item é recusado e nada grava
    const outro = randomUUID();
    expect((await push(tk.vendedor2, [itemFila(outro, 'upsert', { id: randomUUID() })]))[0]).toMatchObject({ status: 'rejeitado', codigo: 'PAYLOAD_INVALIDO' });
    expect((await pedidosDo(A.usuarios.vendedor2)).map((p) => p.id)).not.toContain(outro);
  });

  // ------------------------------------------------------------------------------------------------ quem decide (RN-CORE-97 c)
  it('c. só o admin do tenant vê e decide: vendedor, promotor, supervisor, gerente, analista e assistente recebem 403 na lista, no executar e no recusar', async () => {
    for (const quem of ['vendedor1', 'promotor', 'supervisor', 'gerente', 'analista', 'assistente'] as const) {
      const lista = await api.chamar(tk[quem], { method: 'GET', url: URL_LISTA });
      expect(lista.statusCode, `${quem} lista: ${lista.body}`).toBe(403);
      expect((await decidir(tk[quem], pedidoDe.vendedor2!, 'executar')).statusCode, `${quem} executar`).toBe(403);
      expect((await decidir(tk[quem], pedidoDe.vendedor2!, 'recusar', 'Motivo qualquer com mais de dez letras')).statusCode, `${quem} recusar`).toBe(403);
    }
    expect((await pedidosDo(A.usuarios.vendedor2))[0]!.situacao).toBe('pedida');
  });

  it('multi-tenant: a lista do admin de A traz só pedidos de A; o admin de B não vê nem decide pedido de A (404) e o pedido segue aberto', async () => {
    const lista = await api.chamar(tk.admin, { method: 'GET', url: URL_LISTA });
    expect(lista.statusCode, lista.body).toBe(200);
    const itens = (lista.json() as { itens: { usuario_id: string }[] }).itens;
    const deA = new Set(Object.values(A.usuarios));
    expect(itens.length).toBeGreaterThanOrEqual(6);
    expect(itens.every((i) => deA.has(i.usuario_id))).toBe(true);
    const listaB = await api.chamar(tk.adminB, { method: 'GET', url: `${URL_LISTA}?situacao=recusada` });
    expect((listaB.json() as { itens: { usuario_id: string }[] }).itens.map((i) => i.usuario_id)).toEqual([B.usuarios.vendedor]);
    const listaBAberta = await api.chamar(tk.adminB, { method: 'GET', url: URL_LISTA });
    expect((listaBAberta.json() as { itens: unknown[] }).itens).toEqual([]);
    expect((await decidir(tk.adminB, pedidoDe.vendedor2!, 'executar')).statusCode).toBe(404);
    expect((await decidir(tk.adminB, pedidoDe.vendedor2!, 'recusar', 'Tentativa de outra empresa')).statusCode).toBe(404);
    expect((await pedidosDo(A.usuarios.vendedor2))[0]!.situacao).toBe('pedida');
    // RLS: pelo papel do app no tenant B, a linha de A não existe
    const c = await api.pool.connect();
    try {
      await c.query('begin');
      await definirTenant(c, B.tenantId);
      const n = await c.query<{ n: number }>('select count(*)::int as n from core.conta_exclusao_pedido where usuario_id = $1', [A.usuarios.vendedor2]);
      expect(n.rows[0]!.n).toBe(0);
      await c.query('rollback');
    } finally {
      c.release();
    }
  });

  it('c. recusa: exige motivo de 10 a 500 letras; recusada, a conta segue ativa, o titular recebe o aviso e o e-mail com o motivo; decidir de novo é 422', async () => {
    const curto = await decidir(tk.admin, pedidoDe.analista!, 'recusar', 'curto');
    expect(curto.statusCode).toBe(400);
    const motivo = 'Há relatórios do mês ainda abertos com você.';
    const r = await decidir(tk.admin, pedidoDe.analista!, 'recusar', motivo);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ id: pedidoDe.analista, situacao: 'recusada' });
    expect((await usuario(A.usuarios.analista)).ativo).toBe(true);
    const notif = await api.admin.query<{ corpo: string }>("select corpo from core.notificacao where usuario_id = $1 and titulo = 'Pedido de exclusão recusado'", [A.usuarios.analista]);
    expect(notif.rows.map((x) => x.corpo)).toEqual([`Motivo: ${motivo}`]);
    const de2 = await decidir(tk.admin, pedidoDe.analista!, 'executar');
    expect(de2.statusCode).toBe(422);
    expect(erroDe(de2).codigo).toBe('RN-CORE-97');
    const emails = await emailsDo(A.usuarios.analista);
    expect(emails.map((e) => e.modelo)).toEqual(['conta_exclusao_recebida', 'conta_exclusao_recusada']);
    const carga = await cargaDaOutbox(api.admin, emails[1]!.id, cifra);
    expect(carga.para).toBe('analista@exemplo.com.br');
    expect(JSON.stringify(carga.dados)).toContain(motivo);
  });

  // ------------------------------------------------------------------------------------------------ execução (RN-CORE-97 e, f, g)
  it('e/f. executar: login desativado, sessão cai (401), localização apagada, convite pendente revogado, dados pessoais anonimizados; pedidos e visitas ficam; e-mail "executada" vai ao endereço ORIGINAL', async () => {
    const v1 = A.usuarios.vendedor1;
    await api.admin.query('update core.usuario set telefone = $2, external_id = $3 where id = $1', [v1, '92999998888', 'ERP-V1-T0221']);
    await api.admin.query(
      `insert into core.ponto_trajeto (tenant_id, usuario_id, capturado_em, latitude, longitude, precisao_m)
       values ($1, $2, now() - interval '1 hour', -3.1, -60.02, 10), ($1, $2, now() - interval '30 minutes', -3.11, -60.03, 10)`,
      [A.tenantId, v1],
    );
    // RN-CORE-97 (e): convite de 1º acesso pendente (link ainda válido) não pode criar senha para a conta anonimizada
    const convite = randomUUID();
    await api.admin.query(
      "insert into core.usuario_convite (id, tenant_id, usuario_id, token_hash, expira_em) values ($1, $2, $3, $4, now() + interval '7 days')",
      [convite, A.tenantId, v1, 'f0'.repeat(32)],
    );
    const contar = async (sql: string) => (await api.admin.query<{ n: number }>(sql, [v1])).rows[0]!.n;
    const pedidosAntes = await contar('select count(*)::int as n from vendedor.pedido where vendedor_id = $1');
    const visitasAntes = await contar('select count(*)::int as n from core.visita where usuario_id = $1');
    expect(await contar('select count(*)::int as n from core.ponto_trajeto where usuario_id = $1')).toBeGreaterThanOrEqual(2);

    const r = await decidir(tk.admin, pedidoDe.vendedor1!, 'executar');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ situacao: 'executada' });

    const u = await usuario(v1);
    expect(u.ativo).toBe(false);
    expect(u.senha_hash).toBeNull();
    expect(u.telefone).toBeNull();
    expect(u.email).toMatch(/^excluido\+[0-9a-f-]{36}@excluido\.invalid$/);
    expect(u.nome).not.toMatch(/Vendedor/);
    expect(u.external_id, 'o vínculo com o ERP fica (prazo legal)').toBe('ERP-V1-T0221');
    expect(await contar('select count(*)::int as n from core.ponto_trajeto where usuario_id = $1')).toBe(0);
    expect(await contar('select count(*)::int as n from core.deslocamento_dia where usuario_id = $1')).toBe(0);
    expect(await contar('select count(*)::int as n from core.dispositivo where usuario_id = $1 and deleted_at is null')).toBe(0);
    const conv = await api.admin.query<{ revogado_em: Date | null; usado_em: Date | null }>('select revogado_em, usado_em from core.usuario_convite where id = $1', [convite]);
    expect(conv.rows[0]!.revogado_em, 'convite pendente revogado').not.toBeNull();
    expect(conv.rows[0]!.usado_em).toBeNull();
    expect(await contar('select count(*)::int as n from core.usuario_convite where usuario_id = $1 and usado_em is null and revogado_em is null and deleted_at is null'), 'nenhum convite pendente').toBe(0);
    expect(await contar('select count(*)::int as n from vendedor.pedido where vendedor_id = $1'), 'pedidos guardados 5 anos').toBe(pedidosAntes);
    expect(await contar('select count(*)::int as n from core.visita where usuario_id = $1'), 'visitas guardadas 5 anos').toBe(visitasAntes);

    // a sessão aberta cai e o login não entra mais (nem com a senha antiga, nem com o e-mail original)
    const me = await api.chamar(tk.vendedor1, { method: 'GET', url: '/v1/me/modulos' });
    expect(me.statusCode, me.body).toBe(401);
    expect((await api.entrar('vendedor@exemplo.com.br')).statusCode).toBe(401);

    // auditoria só com ids
    const aud = await api.admin.query<{ t: string }>("select row_to_json(a)::text as t from plataforma.auditoria a where entidade_id = $1 and acao = 'conta_exclusao.executar'", [pedidoDe.vendedor1]);
    expect(aud.rows).toHaveLength(1);
    expect(aud.rows[0]!.t).not.toMatch(/vendedor@exemplo|92999998888|Vendedor Um/);

    const emails = await emailsDo(v1);
    expect(emails.map((e) => e.modelo)).toEqual(['conta_exclusao_recebida', 'conta_exclusao_executada']);
    const carga = await cargaDaOutbox(api.admin, emails[1]!.id, cifra);
    expect(carga.para).toBe('vendedor@exemplo.com.br');
  });

  it('g. o usuário anonimizado não volta a ficar ativo: nem pelo BKO (422 RN-CORE-97) nem pela carga do ERP (nome, e-mail e ativo ficam)', async () => {
    const v1 = A.usuarios.vendedor1;
    const bko = await api.chamar(tk.admin, { method: 'PUT', url: `/v1/core/usuarios/${v1}/ativo`, payload: { ativo: true } });
    expect(bko.statusCode, bko.body).toBe(422);
    expect(erroDe(bko).codigo).toBe('RN-CORE-97');
    expect((await usuario(v1)).ativo).toBe(false);

    const core = api.modulos.find((m) => m.manifesto.id === 'core')!;
    const consumidor = (core.consumidores ?? []).find((c) => c.evento.nome === EVENTO_VENDEDOR_ERP)!;
    expect(consumidor, 'Core consome a carga de vendedores').toBeTruthy();
    const c = await api.pool.connect();
    try {
      await c.query('begin');
      await definirTenant(c, A.tenantId);
      const ctx = {
        db: c,
        agora: () => new Date(),
        fuso: () => 'America/Manaus',
        parametros: () => ({}),
        envelope: { evento_id: randomUUID(), tenant_id: A.tenantId },
        publicar: vi.fn(async () => ({})),
        consultar: vi.fn(),
        log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      } as unknown as ContextoConsumo;
      const registro = { external_id: 'ERP-V1-T0221', ativo: true, nome: 'Vendedor Um', email: 'vendedor@exemplo.com.br', alterado_em: new Date().toISOString() };
      const payload = { lote_id: randomUUID(), entidade: 'vendedor', external_id: registro.external_id, acao: 'atualizado', hash: randomUUID(), registro, ocorrido_em: registro.alterado_em };
      await consumidor.executar(consumidor.evento.schema.parse(payload), ctx);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    const u = await usuario(v1);
    expect(u.ativo).toBe(false);
    expect(u.email).toMatch(/@excluido\.invalid$/);
    expect(u.nome).not.toBe('Vendedor Um');
    const outro = await api.admin.query<{ n: number }>("select count(*)::int as n from core.usuario where tenant_id = $1 and lower(email) = 'vendedor@exemplo.com.br' and ativo", [A.tenantId]);
    expect(outro.rows[0]!.n, 'a carga não recria a pessoa ativa com o e-mail original pelo mesmo external_id').toBe(0);
  });

  it('a. a conta anonimizada não pede de novo (nem pela rota, nem pela fila: a sessão já caiu)', async () => {
    expect((await pedir(tk.vendedor1, randomUUID())).statusCode).toBe(401);
  });

  // ------------------------------------------------------------------------------------------------ página pública (RN-CORE-97 a)
  describe('página pública (POST /v1/publico/conta/exclusao): responde sempre 202 {} e só grava com a senha certa e o login em dia', () => {
    it('senha certa grava (origem web) com o e-mail "recebida"; repetir não duplica; a tentativa não conta para o bloqueio do login', async () => {
      const id = randomUUID();
      const r = await publica({ id, email: 'supervisor.b@nao-existe.com.br', senha: SENHA });
      expect(r.statusCode).toBe(202);
      expect(r.json()).toEqual({});
      // B: o vendedor-B (pedido recusado na fixture) pede de novo pela página
      const idB = randomUUID();
      const rB = await publica({ id: idB, email: 'vendedor.beta@exemplo.com.br', senha: SENHA });
      expect(rB.statusCode).toBe(202);
      expect(await pedidosDo(B.usuarios.vendedor)).toEqual(expect.arrayContaining([{ id: idB, situacao: 'pedida', origem: 'web' }]));
      const rB2 = await publica({ id: idB, email: 'vendedor.beta@exemplo.com.br', senha: SENHA });
      expect(rB2.statusCode).toBe(202);
      expect((await pedidosDo(B.usuarios.vendedor)).filter((p) => p.situacao === 'pedida')).toHaveLength(1);
      const emails = await emailsDo(B.usuarios.vendedor);
      expect(emails.filter((e) => e.modelo === 'conta_exclusao_recebida')).toHaveLength(1);
      // senha errada: 202 igual, nada gravado e tentativas_falhas do login sem mudança
      const antes = (await usuario(B.usuarios.admin)).tentativas_falhas;
      const errada = await publica({ id: randomUUID(), email: 'admin.b@exemplo.com.br', senha: 'Errada@1234' });
      expect(errada.statusCode).toBe(202);
      expect(errada.json()).toEqual({});
      expect(await pedidosDo(B.usuarios.admin)).toEqual([]);
      expect((await usuario(B.usuarios.admin)).tentativas_falhas).toBe(antes);
    }, 60_000);

    it('defeito 2 do corretor: senha VENCIDA (trocar_senha e senha_expira_em no passado) responde 202 e NÃO grava', async () => {
      const ger = A.usuarios.gerente;
      // o gerente pediu pela rota no caso (a); a recusa abre caminho para um pedido novo
      await api.admin.query("update core.conta_exclusao_pedido set situacao = 'recusada', motivo_recusa = 'reset do teste T-0221', decidida_por = $2, decidida_em = now() where usuario_id = $1 and situacao = 'pedida'", [ger, A.usuarios.admin]);
      await api.admin.query("update core.usuario set trocar_senha = true, senha_expira_em = now() - interval '1 day' where id = $1", [ger]);
      try {
        const id = randomUUID();
        const r = await publica({ id, email: 'gerente@exemplo.com.br', senha: SENHA });
        expect(r.statusCode).toBe(202);
        expect((await pedidosDo(ger)).filter((p) => p.situacao === 'pedida')).toEqual([]);
      } finally {
        await api.admin.query('update core.usuario set trocar_senha = false, senha_expira_em = null where id = $1', [ger]);
      }
    }, 60_000);

    it('defeito 2 do corretor: usuário BLOQUEADO (pelo admin ou por tentativas) responde 202 e NÃO grava', async () => {
      const sup = A.usuarios.supervisor;
      await api.admin.query("update core.conta_exclusao_pedido set situacao = 'recusada', motivo_recusa = 'reset do teste T-0221', decidida_por = $2, decidida_em = now() where usuario_id = $1 and situacao = 'pedida'", [sup, A.usuarios.admin]);
      for (const bloqueio of ["bloqueado_em = now()", "bloqueio_ate = now() + interval '1 hour'"]) {
        await api.admin.query(`update core.usuario set ${bloqueio} where id = $1`, [sup]);
        try {
          const r = await publica({ id: randomUUID(), email: 'supervisor@exemplo.com.br', senha: SENHA });
          expect(r.statusCode, bloqueio).toBe(202);
          expect((await pedidosDo(sup)).filter((p) => p.situacao === 'pedida'), bloqueio).toEqual([]);
        } finally {
          await api.admin.query('update core.usuario set bloqueado_em = null, bloqueio_ate = null where id = $1', [sup]);
        }
      }
    }, 60_000);

    it('o único admin pela página: 202 igual e nada gravado (a página não revela a regra)', async () => {
      const r = await publica({ id: randomUUID(), email: 'admin@exemplo.com.br', senha: SENHA });
      expect(r.statusCode).toBe(202);
      expect(r.json()).toEqual({});
      expect(await pedidosDo(A.usuarios.admin)).toEqual([]);
    }, 30_000);
  });
});
