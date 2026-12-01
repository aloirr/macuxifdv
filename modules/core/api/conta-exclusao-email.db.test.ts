/**
 * T-0221 × Postgres real: os três e-mails da exclusão da conta (RN-CORE-97) entram na fila NA MESMA transação do tenant.
 * `recebida` (app, BKO e página pública), `recusada` (com o motivo) e `executada` (para o e-mail ORIGINAL, lido antes da anonimização, sem nome).
 * Repetido, recusa da regra e credenciais erradas não enfileiram nada; falha do e-mail desfaz o pedido; `indisponivel` não derruba a operação.
 * Usuários descartáveis (faixa `0e9d0000`). Pula sem Postgres.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { criarServicoEmailMemoria } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, AmbienteBanco, idDe, U } from './apoio-teste-t0170';
import { provedoresDeContaExclusao, rotasDeContaExclusao } from './conta-exclusao';
import { pedirExclusaoPublica } from './conta-exclusao-publica';
import { fabricaSql, type FabricaRepositorios } from './repositorio';

const FAIXA = '0e9d0000';
const id = idDe(FAIXA);
const PEDIR = ['POST', 'conta/exclusao'] as const;
const EXECUTAR = ['POST', 'conta/exclusao/solicitacoes/:id/executar'] as const;
const RECUSAR = ['POST', 'conta/exclusao/solicitacoes/:id/recusar'] as const;

describe.skipIf(semBanco())('Core T-0221 × Postgres: e-mails da exclusão da conta, na transação do tenant (RN-CORE-97)', () => {
  const amb = new AmbienteBanco();
  const admin = amb.usuario(U.admin, 'admin');
  const como = (n: number) => amb.usuario(id(n), 'vendedor', A.tenantId);
  const limpar = async () => {
    const f = `'${FAIXA}-%'`;
    await amb.limpar(`delete from core.conta_exclusao_pedido where id::text like ${f} or usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.notificacao where usuario_id::text like ${f}`);
    await amb.limpar(`delete from core.usuario where id::text like ${f}`);
  };
  const empresa = async () => (await amb.admin.query('select nome from plataforma.tenant where id = $1', [A.tenantId])).rows[0].nome as string;
  const pedidosDe = async (uid: string) => (await amb.admin.query('select id, situacao from core.conta_exclusao_pedido where usuario_id = $1', [uid])).rows;

  beforeAll(async () => {
    await amb.abrir();
    await limpar();
    for (const n of [1, 2, 3, 4, 5]) {
      await amb.limpar("insert into core.usuario (id, tenant_id, nome, email, perfil, ativo, external_id) values ($1, $2, $3, $4, 'vendedor', true, $5)", [id(n), A.tenantId, `Pessoa ${n} Silva`, `pessoa${n}@email.teste`, `EXE-${n}`]);
    }
    await amb.limpar("update core.usuario set senha_hash = '$argon2id$teste' where id = $1", [id(3)]);
  });
  afterAll(async () => {
    amb.email = undefined;
    await limpar();
    await amb.fechar();
  });

  it('RN-CORE-97 (a): o pedido pelo BKO ou app enfileira "recebida" e o reenvio (repetido) não enfileira de novo', async () => {
    const mem = criarServicoEmailMemoria();
    amb.email = mem;
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(1), { corpo: { id: id(11) } });
    expect(mem.enviadosContaExclusao).toHaveLength(1);
    expect(mem.enviadosContaExclusao[0]).toMatchObject({ modelo: 'conta_exclusao_recebida', usuario_id: id(1), para: 'pessoa1@email.teste', dados: { nome: 'Pessoa 1 Silva', empresa_nome: await empresa() }, chave_idempotencia: `conta_exclusao:${id(11)}:recebida` });
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(1), { corpo: { id: id(11) } });
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(1), { corpo: { id: id(12) } });
    expect(mem.enviadosContaExclusao).toHaveLength(1);
    // o push do app (offline) é o mesmo serviço
    const r = await amb.receber(provedoresDeContaExclusao, 'conta_exclusao', como(2), [{ id: id(21), operacao: 'upsert', payload: { id: id(21) } } as never]);
    expect(r).toEqual([{ id: id(21), status: 'aceito' }]);
    expect(mem.enviadosContaExclusao.map((m) => m.chave_idempotencia)).toEqual([`conta_exclusao:${id(11)}:recebida`, `conta_exclusao:${id(21)}:recebida`]);
  });

  it('RN-CORE-97 (a): a página pública enfileira "recebida" na transação do tenant; senha errada e repetido não enfileiram nada', async () => {
    const mem = criarServicoEmailMemoria();
    const publicador = () => ({ publicar: async () => ({}) }) as never;
    const senhas = { verificar: async (s: string) => s === 'certa', gastar: async () => undefined };
    // a empresa pelo e-mail é a função da plataforma (fora do ambiente de teste); o usuário e o pedido são os reais do tenant A
    const repos: FabricaRepositorios = { ...fabricaSql, publico: () => ({ tenantPorEmail: async () => ({ id: A.tenantId, status: 'ativo' }), tenantParaExibicao: async () => null }) as never };
    const pedir = (pedido: string, senha: string) => pedirExclusaoPublica(amb.acesso, { id: pedido, email: 'pessoa3@email.teste', senha, agora: new Date(), publicador, servicoEmail: mem }, { repos, senhas });
    expect((await pedir(id(31), 'errada')).resultado).toBe('credenciais');
    expect(mem.enviadosContaExclusao).toHaveLength(0);
    expect((await pedir(id(31), 'certa')).resultado).toBe('criado');
    expect(mem.enviadosContaExclusao).toHaveLength(1);
    expect(mem.enviadosContaExclusao[0]).toMatchObject({ modelo: 'conta_exclusao_recebida', para: 'pessoa3@email.teste' });
    expect((await pedir(id(32), 'certa')).resultado).toBe('repetido');
    expect(mem.enviadosContaExclusao).toHaveLength(1);
  });

  it('RN-CORE-97 (a): se enfileirar falha, o pedido é desfeito (mesma transação); sem adaptador ("indisponivel") o pedido segue', async () => {
    const quebrado = criarServicoEmailMemoria();
    quebrado.enfileirarContaExclusao = async () => {
      throw new Error('outbox fora');
    };
    amb.email = quebrado;
    await expect(amb.chamar(rotasDeContaExclusao, ...PEDIR, como(4), { corpo: { id: id(41) } })).rejects.toThrow('outbox fora');
    expect(await pedidosDe(id(4))).toHaveLength(0);
    amb.email = criarServicoEmailMemoria({ disponivel: false });
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(4), { corpo: { id: id(42) } });
    expect(await pedidosDe(id(4))).toHaveLength(1);
  });

  it('RN-CORE-97 (c): a recusa enfileira "recusada" com o motivo; decidir de novo (422) não enfileira', async () => {
    const mem = criarServicoEmailMemoria();
    amb.email = mem;
    await amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(42) }, corpo: { motivo: '  Há tarefas abertas deste usuário.  ' } });
    expect(mem.enviadosContaExclusao).toHaveLength(1);
    expect(mem.enviadosContaExclusao[0]).toMatchObject({ modelo: 'conta_exclusao_recusada', usuario_id: id(4), para: 'pessoa4@email.teste', dados: { nome: 'Pessoa 4 Silva', motivo_recusa: 'Há tarefas abertas deste usuário.' }, chave_idempotencia: `conta_exclusao:${id(42)}:recusada` });
    await expect(amb.chamar(rotasDeContaExclusao, ...RECUSAR, admin, { params: { id: id(42) }, corpo: { motivo: 'Outro motivo suficiente' } })).rejects.toMatchObject({ status: 422 });
    expect(mem.enviadosContaExclusao).toHaveLength(1);
  });

  it('RN-CORE-97 (e): a execução enfileira "executada" para o e-mail ORIGINAL (lido antes da anonimização), sem nome', async () => {
    const mem = criarServicoEmailMemoria();
    amb.email = mem;
    await amb.chamar(rotasDeContaExclusao, ...PEDIR, como(5), { corpo: { id: id(51) } });
    const antes = mem.enviadosContaExclusao.length;
    await amb.chamar(rotasDeContaExclusao, ...EXECUTAR, admin, { params: { id: id(51) } });
    const u = (await amb.admin.query('select email from core.usuario where id = $1', [id(5)])).rows[0];
    expect(u.email).not.toBe('pessoa5@email.teste');
    expect(mem.enviadosContaExclusao).toHaveLength(antes + 1);
    expect(mem.enviadosContaExclusao[antes]).toMatchObject({ modelo: 'conta_exclusao_executada', usuario_id: id(5), para: 'pessoa5@email.teste', dados: { nome: '', empresa_nome: await empresa() }, chave_idempotencia: `conta_exclusao:${id(51)}:executada` });
    expect(JSON.stringify(mem.enviadosContaExclusao[antes])).not.toContain('Pessoa 5');
  });
});
