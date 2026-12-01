/**
 * T-0221 × Postgres real (fixture dois-tenants, RLS): exclusão da conta pedida pelo próprio usuário (RN-CORE-97; desenho
 * `docs/desenho/T-0221.md` §3). Pedido pelo push do app e pela rota do BKO (idempotente, um aberto por usuário, único admin), decisão do admin
 * (decisão única, 422), execução (login desativado, sessões revogadas, localização e aparelhos apagados, dados pessoais anonimizados,
 * o que fica) e recusa (motivo ao usuário). Multi-tenant: o admin de A não vê nem decide pedido de B. Pula sem Postgres.
 * Os usuários são descartáveis (faixa `0e9c0000`): os da fixture não mudam. O DELETE de `ponto_trajeto` e `deslocamento_dia` pelo
 * `macuxi_app` vem da migração 0120 (grant + política restritiva `so_anonimizado`): só apaga se o usuário já está zerado
 * (ativo=false, sem senha), então a ordem ZERAR_USUARIO -> DELETE é obrigatória (RN-CORE-97 e).
 */
import { semBanco } from '@macuxi/db/teste/estado';
import type { ItemPush, UsuarioAutenticado } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emailAnonimizado } from '../domain/conta-exclusao';
import { A, AmbienteBanco, B, idDe, U } from './apoio-teste-t0170';
import { provedoresDeContaExclusao, rotasDeContaExclusao } from './conta-exclusao';

const FAIXA = '0e9c0000';
const id = idDe(FAIXA);
const PEDIR = ['POST', 'conta/exclusao'] as const;
const EXECUTAR = ['POST', 'conta/exclusao/solicitacoes/:id/executar'] as const;
const RECUSAR = ['POST', 'conta/exclusao/solicitacoes/:id/recusar'] as const;
const LISTAR = ['GET', 'conta/exclusao/solicitacoes'] as const;

describe.skipIf(semBanco())('Core T-0221 × Postgres: exclusão da conta pedida pelo usuário (RN-CORE-97)', () => {
  const amb = new AmbienteBanco();
  const admin = amb.usuario(U.admin, 'admin');
  const adminB = amb.usuario(B.usuarios.admin, 'admin', B.tenantId);
  const como = (n: number, perfil: UsuarioAutenticado['perfil'], tenant: string = A.tenantId) => amb.usuario(id(n), perfil, tenant);

  const criarUsuario = (n: number, perfil: string, tenant: string = A.tenantId) =>
    amb.limpar(
      `insert into core.usuario (id, tenant_id, nome, email, perfil, ativo, external_id, telefone, casa_cep, casa_logradouro, casa_numero, casa_bairro, casa_cidade, casa_uf, casa_lat, casa_lng, base_tipo, base_lat, base_lng)
       values ($1, $2, $3, $4, $5, true, $6, '92999990000', '69000000', 'Rua das Flores', '10', 'Centro', 'Manaus', 'AM', -3.1, -60.0, 'outro', -3.2, -60.1)`,
      [id(n), tenant, `Pessoa ${n} Silva`, `pessoa${n}@exclusao.teste`, perfil, `EXCL-${n}`],
    );
  /** Dados que a execução apaga: aparelho com sessão, trilha, resumo do km, foto e último contato. */
  const povoar = async (n: number, tenant: string = A.tenantId) => {
    await amb.limpar("insert into core.dispositivo (id, tenant_id, usuario_id, nome, plataforma, push_token, push_plataforma) values ($1, $2, $3, 'Celular da Pessoa', 'android', 'ExponentPushToken[abc]', 'android')", [id(n + 100), tenant, id(n)]);
    await amb.limpar(
      "insert into core.sessao (id, tenant_id, usuario_id, familia_id, token_hash, dispositivo_id, expira_em) values ($1, $2, $3, $4, $5, $6, now() + interval '30 days')",
      [id(n + 200), tenant, id(n), id(n + 300), `${String(n).padStart(2, '0')}`.repeat(32), id(n + 100)],
    );
    await amb.limpar("insert into core.ponto_trajeto (id, tenant_id, usuario_id, capturado_em, latitude, longitude) values ($1, $2, $3, now(), -3.1, -60.0)", [id(n + 400), tenant, id(n)]);
    await amb.limpar("insert into core.deslocamento_dia (id, tenant_id, usuario_id, data, metros, pontos) values ($1, $2, $3, current_date, 1000, 3)", [id(n + 500), tenant, id(n)]);
    await amb.limpar("insert into core.usuario_avatar (id, tenant_id, usuario_id, tipo, avatar_codigo, alterado_em, alterado_por) values ($1, $2, $3, 'avatar', 'm1', now(), $3)", [id(n + 600), tenant, id(n)]);
    await amb.limpar('insert into core.usuario_contato (id, tenant_id, usuario_id, contato_em) values ($1, $2, $3, now())', [id(n + 700), tenant, id(n)]);
    await amb.limpar("insert into core.usuario_convite (id, tenant_id, usuario_id, token_hash, expira_em) values ($1, $2, $3, $4, now() + interval '7 days')", [id(n + 800), tenant, id(n), String(n).padStart(2, '0').repeat(32)]);
  };
  const limpar = async () => {
    const f = `'${FAIXA}-%'`;
    await amb.limpar(`delete from core.conta_exclusao_pedido where id::text like ${f} or usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.notificacao where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.sessao where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.dispositivo where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.ponto_trajeto where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.deslocamento_dia where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.usuario_avatar where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.usuario_convite where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.usuario_contato where usuario_id::text like ${f}`);
    // a projeção da hierarquia (0115) cria a equipe de quem chefia (o gerente 4): sai antes do usuário
    await amb.limpar(`update core.usuario set equipe_id = null, superior_id = null where equipe_id in (select id from core.equipe where responsavel_id::text like ${f})`);
    await amb.limpar(`delete from core.equipe where responsavel_id::text like ${f}`);
    await amb.limpar(`delete from core.usuario where id::text like ${f}`);
  };
  const linhasDe = async (tabela: string, uid: string, tenant: string = A.tenantId) => amb.noTenant(tenant, async (db) => (await db.query(`select * from ${tabela} where usuario_id = $1`, [uid])).rows as Array<Record<string, any>>); // eslint-disable-line @typescript-eslint/no-explicit-any
  const pedidos = async (uid: string, tenant: string = A.tenantId) => linhasDe('core.conta_exclusao_pedido', uid, tenant);
  const usuarioDe = async (uid: string, tenant: string = A.tenantId) => (await amb.noTenant(tenant, async (db) => (await db.query('select * from core.usuario where id = $1', [uid])).rows))[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const push = (u: UsuarioAutenticado, pedido: string) => amb.receber(provedoresDeContaExclusao, 'conta_exclusao', u, [{ id: pedido, operacao: 'upsert', payload: { id: pedido } } as unknown as ItemPush]);
  const eventosDe = (nome: string) => amb.eventos.filter((e) => e.nome === nome);

  beforeAll(async () => {
    await amb.abrir();
    await limpar();
    // A: vendedores 1 e 2, promotor 3, gerente 4, segundo admin 5; B: vendedor 10
    await criarUsuario(1, 'vendedor');
    await criarUsuario(2, 'vendedor');
    await criarUsuario(3, 'promotor');
    await criarUsuario(4, 'gerente');
    await criarUsuario(5, 'admin');
    await criarUsuario(10, 'vendedor', B.tenantId);
    // B: segundo admin "só cadastro" (RN-CORE-85): não conta como "outro administrador"
    await criarUsuario(61, 'admin', B.tenantId);
    await amb.limpar('update core.usuario set acessa_sistema = false where id = $1', [id(61)]);
    await povoar(1);
    await povoar(2);
    await povoar(10, B.tenantId);
  });
  afterAll(async () => {
    await limpar();
    await amb.fechar();
  });

  it('RN-CORE-97 (a) e (b): o pedido do app é do usuário da sessão, fica aberto, publica o evento sem dado pessoal e o reenvio não duplica', async () => {
    expect(await push(como(1, 'vendedor'), id(11))).toEqual([{ id: id(11), status: 'aceito' }]);
    const p = await pedidos(id(1));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ id: id(11), usuario_id: id(1), origem: 'app', situacao: 'pedida', motivo_recusa: null, decidida_por: null });
    expect(eventosDe('core.usuario.exclusao_pedida@1')).toEqual([{ nome: 'core.usuario.exclusao_pedida@1', payload: { pedido_id: id(11), usuario_id: id(1), origem: 'app', pedida_em: expect.any(String) } }]);
    // reenvio do mesmo id (fila) e id novo: devolve o aberto, sem segunda linha e sem segundo evento
    expect(await push(como(1, 'vendedor'), id(11))).toEqual([{ id: id(11), status: 'aceito' }]);
    expect(await push(como(1, 'vendedor'), id(12))).toEqual([{ id: id(12), status: 'aceito' }]);
    expect(await pedidos(id(1))).toHaveLength(1);
    expect(eventosDe('core.usuario.exclusao_pedida@1')).toHaveLength(1);
  });

  it('RN-CORE-97 (a): o id do pedido de outro usuário é conflito 409 e o corpo nunca escolhe o usuário', async () => {
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, como(2, 'vendedor'), { corpo: { id: id(11) } })).rejects.toMatchObject({ status: 409, codigo: 'ID_EM_USO' });
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, como(2, 'vendedor'), { corpo: { id: id(21), usuario_id: id(1) } })).rejects.toThrow();
    expect(await pedidos(id(2))).toHaveLength(0);
  });

  it('RN-CORE-97 (a): o BKO logado pede pela rota (qualquer perfil, promotor inclusive) e a resposta traz id, situação e data', async () => {
    const r = await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(3, 'promotor'), { corpo: { id: id(31) } });
    expect(r).toEqual({ id: id(31), situacao: 'pedida', pedida_em: expect.any(String) });
    const igual = await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(3, 'promotor'), { corpo: { id: id(31) } });
    expect(igual).toEqual(r);
    expect(await pedidos(id(3))).toHaveLength(1);
  });

  it('RN-CORE-97 (d): o único admin ativo da empresa não pede a própria exclusão; com outro admin, pede', async () => {
    // B tem um admin só; A tem o admin da fixture e o admin 5
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, adminB, { corpo: { id: id(41) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97', message: 'Antes de excluir sua conta, defina outro administrador.' });
    expect(await pedidos(B.usuarios.admin, B.tenantId)).toHaveLength(0);
    expect(await push(como(5, 'admin'), id(51))).toEqual([{ id: id(51), status: 'aceito' }]);
    // RN-CORE-97 (d) e RN-CORE-85: o admin de B com outro admin sem acesso ao sistema segue como o único
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, adminB, { corpo: { id: id(43) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    const rej = await amb.receber(provedoresDeContaExclusao, 'conta_exclusao', adminB, [{ id: id(42), operacao: 'upsert', payload: { id: id(42) } } as unknown as ItemPush]);
    expect(rej).toEqual([{ id: id(42), status: 'rejeitado', codigo: 'RN-CORE-97', mensagem: 'Antes de excluir sua conta, defina outro administrador.' }]);
  });

  it('RN-CORE-97 (c): a lista do admin traz só os pedidos abertos do tenant dele (multi-tenant)', async () => {
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(10, 'vendedor', B.tenantId), { corpo: { id: id(101) } });
    const a = await amb.chamar(rotasDeContaExclusao, ...LISTAR, admin);
    const idsA = a.itens.map((i: { id: string }) => i.id);
    expect(idsA).toEqual(expect.arrayContaining([id(11), id(31), id(51)]));
    expect(idsA).not.toContain(id(101));
    const itemUm = a.itens.find((i: { id: string }) => i.id === id(11));
    expect(itemUm).toMatchObject({ usuario_id: id(1), nome: 'Pessoa 1 Silva', perfil: 'vendedor', origem: 'app', situacao: 'pedida', decidida_em: null });
    const b = await amb.chamar(rotasDeContaExclusao, ...LISTAR, adminB);
    expect(b.itens.map((i: { id: string }) => i.id)).toContain(id(101));
    expect(b.itens.map((i: { id: string }) => i.id)).not.toContain(id(11));
  });

  it('RN-CORE-97 (c): o admin de uma empresa não decide o pedido de outra (404) e o pedido segue aberto', async () => {
    await expect(amb.chamar(rotasDeContaExclusao, ...EXECUTAR, admin, { params: { id: id(101) } })).rejects.toMatchObject({ status: 404 });
    await expect(amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(101) }, corpo: { motivo: 'Motivo bem escrito' } })).rejects.toMatchObject({ status: 404 });
    expect((await pedidos(id(10), B.tenantId))[0]).toMatchObject({ situacao: 'pedida' });
  });

  it('RN-CORE-97 (c): a recusa grava o motivo, avisa o usuário no sino e a conta segue ativa; decidir de novo é 422', async () => {
    const r = await amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(31) }, corpo: { motivo: '  Há tarefas abertas deste promotor.  ' } });
    expect(r).toMatchObject({ id: id(31), situacao: 'recusada' });
    expect((await pedidos(id(3)))[0]).toMatchObject({ situacao: 'recusada', motivo_recusa: 'Há tarefas abertas deste promotor.', decidida_por: U.admin });
    expect((await usuarioDe(id(3))).ativo).toBe(true);
    const aviso = await linhasDe('core.notificacao', id(3));
    expect(aviso).toHaveLength(1);
    expect(aviso[0]).toMatchObject({ tipo: 'sistema', titulo: 'Pedido de exclusão recusado', corpo: 'Motivo: Há tarefas abertas deste promotor.' });
    await expect(amb.chamar(rotasDeContaExclusao, ...EXECUTAR, admin, { params: { id: id(31) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    await expect(amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(31) }, corpo: { motivo: 'Outro motivo suficiente' } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    // recusado, o usuário pode pedir de novo (novo pedido aberto)
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(3, 'promotor'), { corpo: { id: id(32) } });
    expect((await pedidos(id(3))).filter((p) => p.situacao === 'pedida')).toHaveLength(1);
  });

  it('RN-CORE-97 (c): motivo curto ou longo demais é recusado antes de gravar; só o admin chama (a ação do manifesto) e decidir o próprio pedido é 422', async () => {
    await expect(amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(11) }, corpo: { motivo: 'curto' } })).rejects.toThrow();
    await expect(amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(11) }, corpo: { motivo: 'x'.repeat(501) } })).rejects.toThrow();
    expect((await pedidos(id(1)))[0]).toMatchObject({ situacao: 'pedida' });
    // o pedido do admin 5 só o outro admin decide
    await expect(amb.chamar(rotasDeContaExclusao, ...EXECUTAR, como(5, 'admin'), { params: { id: id(51) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    expect((await usuarioDe(id(5))).ativo).toBe(true);
  });

  it('RN-CORE-97 (e) e (f): executar desativa o login, encerra as sessões, apaga localização e aparelhos e anonimiza; o vínculo com o ERP fica', async () => {
    const antes = await usuarioDe(id(1));
    expect((await linhasDe('core.ponto_trajeto', id(1))).length).toBeGreaterThan(0);
    expect((await linhasDe('core.deslocamento_dia', id(1))).length).toBeGreaterThan(0);
    const r = await amb.chamar(rotasDeContaExclusao, ...EXECUTAR, admin, { params: { id: id(11) } });
    expect(r).toMatchObject({ id: id(11), situacao: 'executada' });

    const u = await usuarioDe(id(1));
    expect(u).toMatchObject({
      nome: 'Usuário excluído 0e9c0000',
      email: emailAnonimizado(id(1)),
      ativo: false,
      telefone: null,
      nome_curto: null,
      casa_cep: null,
      casa_logradouro: null,
      casa_lat: null,
      base_tipo: null,
      base_lat: null,
      senha_hash: null,
      senha_temporaria_hash: null,
      external_id: 'EXCL-1',
      sessao_versao: antes.sessao_versao + 1,
    });
    expect(u.desligado_no_bko_em).not.toBeNull();
    expect(u.deleted_at).toBeNull();

    expect((await linhasDe('core.sessao', id(1))).every((s) => s.revogado_em !== null)).toBe(true);
    const aparelhos = await linhasDe('core.dispositivo', id(1));
    expect(aparelhos).toHaveLength(1);
    expect(aparelhos[0]).toMatchObject({ nome: null, push_token: null, push_plataforma: null });
    expect(aparelhos[0]!.deleted_at).not.toBeNull();
    expect(await linhasDe('core.ponto_trajeto', id(1))).toHaveLength(0);
    expect(await linhasDe('core.deslocamento_dia', id(1))).toHaveLength(0);
    expect((await linhasDe('core.usuario_avatar', id(1))).every((a) => a.deleted_at !== null)).toBe(true);
    expect((await linhasDe('core.usuario_contato', id(1))).every((c) => c.deleted_at !== null)).toBe(true);
    // RN-CORE-97 (e): o convite de 1º acesso pendente é revogado
    const convites = await linhasDe('core.usuario_convite', id(1));
    expect(convites).toHaveLength(1);
    expect(convites[0]!.revogado_em).not.toBeNull();

    expect((await pedidos(id(1)))[0]).toMatchObject({ situacao: 'executada', decidida_por: U.admin });
    expect((await pedidos(id(1)))[0]!.decidida_em).not.toBeNull();
    expect(eventosDe('core.usuario.anonimizado@1')).toEqual([{ nome: 'core.usuario.anonimizado@1', payload: { usuario_id: id(1), anonimizado_em: expect.any(String) } }]);
  });

  it('RN-CORE-97 (c): executar de novo é 422 e a auditoria da decisão não leva nome, e-mail nem telefone do titular', async () => {
    await expect(amb.chamar(rotasDeContaExclusao, ...EXECUTAR, admin, { params: { id: id(11) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    const a = await amb.admin.query("select acao, entidade_id, usuario_id, antes::text, depois::text from plataforma.auditoria where entidade = 'conta_exclusao_pedido' and entidade_id::text like $1 order by created_at", [`${FAIXA}-%`]);
    expect(a.rows.map((x) => x.acao)).toEqual(expect.arrayContaining(['conta_exclusao.recusar', 'conta_exclusao.executar']));
    const texto = JSON.stringify(a.rows);
    expect(texto).not.toMatch(/Pessoa|exclusao\.teste|92999990000|Rua das Flores/);
    expect(a.rows.every((x) => x.usuario_id === U.admin)).toBe(true);
  });

  it('RN-CORE-97 (e): a ordem é ZERAR_USUARIO antes dos DELETEs; a política so_anonimizado barra o DELETE de quem ainda está ativo (0 linhas, sem erro)', async () => {
    const r = await amb.noTenant(A.tenantId, async (db) => (await db.query('delete from core.ponto_trajeto where usuario_id = $1', [id(2)])).rowCount);
    expect(r).toBe(0);
    expect(await linhasDe('core.ponto_trajeto', id(2))).toHaveLength(1);
  });

  it('RN-CORE-97 (a): a conta anonimizada não pede de novo e a execução não mexe nas outras contas', async () => {
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, como(1, 'vendedor'), { corpo: { id: id(13) } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
    expect(await usuarioDe(id(2))).toMatchObject({ nome: 'Pessoa 2 Silva', ativo: true, telefone: '92999990000' });
    expect(await linhasDe('core.ponto_trajeto', id(2))).toHaveLength(1);
    expect(await linhasDe('core.deslocamento_dia', id(2))).toHaveLength(1);
    expect(await usuarioDe(id(10), B.tenantId)).toMatchObject({ ativo: true });
  });
});
