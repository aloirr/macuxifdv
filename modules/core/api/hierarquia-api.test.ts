/**
 * T-0214 (ADR 0081): rotas novas da carteira com histórico, do acesso e dos superiores, com o banco dublê (as consultas são
 * reconhecidas pelo texto). A prova com o Postgres real, RLS e os dois tenants está em `hierarquia-api.db.test.ts`.
 */
import { ErroNaoEncontrado, ErroRegraNegocio, type RotaModulo } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import type { PessoaHierarquia } from '../domain';
import { registrarMovimentos } from './carteira-movimentos';
import { rotasDeCarteiraMovimentos } from './carteira-movimentos';
import { solicitanteDe } from './hierarquia-superior';
import { rotasDeUsuarioAcesso } from './usuario-acesso';

const OP = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ADMIN, SUP1, SUP2, V1, V2, P1] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const [C1, C2, C3] = [id(101), id(102), id(103)];

const pessoas: PessoaHierarquia[] = [
  { id: ADMIN, cargo: 'administrativo', superior_id: null, ativo: true, acessa_sistema: true },
  { id: SUP1, cargo: 'supervisor', superior_id: null, ativo: true, acessa_sistema: true },
  { id: SUP2, cargo: 'supervisor', superior_id: null, ativo: true, acessa_sistema: true },
  { id: V1, cargo: 'vendedor', superior_id: SUP1, ativo: true, acessa_sistema: true },
  { id: V2, cargo: 'vendedor', superior_id: SUP2, ativo: true, acessa_sistema: true },
  { id: P1, cargo: 'promotor', superior_id: SUP1, ativo: true, acessa_sistema: false },
];

const vinculo = (n: number, cliente_id: string, usuario_id: string, external_id: string | null = null) => ({ id: id(900 + n), cliente_id, usuario_id, papel: 'vendedor', external_id, frequencia_semanas: 2, dia_semana: 3 });

interface Cenario {
  vinculos?: ReturnType<typeof vinculo>[];
  auditoria?: unknown;
  nota?: Record<string, unknown>;
}

function montar(c: Cenario = {}) {
  const sqls: { sql: string; params: unknown[] }[] = [];
  const eventos: { nome: string; payload: Record<string, unknown> }[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []): Promise<{ rows: unknown[]; rowCount: number }> => {
      sqls.push({ sql, params });
      if (sql.includes('join core.v_usuario_hierarquia')) return { rows: pessoas, rowCount: pessoas.length };
      if (sql.includes('from plataforma.auditoria')) return { rows: c.auditoria ? [{ depois: c.auditoria }] : [], rowCount: c.auditoria ? 1 : 0 };
      if (sql.includes('from core.carteira') && sql.includes('papel = $1')) return { rows: c.vinculos ?? [], rowCount: (c.vinculos ?? []).length };
      if (sql.includes('select ativo from core.cliente')) return { rows: [{ ativo: true }], rowCount: 1 };
      if (sql.includes('select count(*) as n')) return { rows: [{ n: '1' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  const tx = {
    publicar: async (def: { nome: string }, payload: Record<string, unknown>) => {
      eventos.push({ nome: def.nome, payload });
      return {};
    },
  };
  const ctx = (usuarioId: string, perfil: string, extra: Record<string, unknown> = {}) =>
    ({
      usuario: { id: usuarioId, tenant_id: 't', perfil },
      requestId: 'req',
      agora: () => new Date('2026-11-30T15:00:00Z'),
      fuso: () => 'America/Manaus',
      carteira: async () => 'tenant',
      usuariosVisiveis: async () => 'tenant',
      comTenant: (fn: (d: typeof db, t: typeof tx) => Promise<unknown>) => fn(db, tx),
      ...extra,
    }) as never;
  const gravou = () => sqls.filter((s) => /^\s*(insert|update|delete)/i.test(s.sql));
  return { db, tx, ctx, sqls, eventos, gravou };
}

const rota = (lista: readonly RotaModulo[], metodo: string, caminho: string): RotaModulo => lista.find((r) => r.metodo === metodo && r.caminho === caminho)!;
const transferir = (extra: Record<string, unknown> = {}) => ({ id: OP, tipo: 'transferir', papel: 'vendedor', de_usuario_id: V1, para_usuario_id: V2, clientes: { todos: true }, ...extra });

async function recusa(p: Promise<unknown>): Promise<ErroRegraNegocio> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ErroRegraNegocio);
    return e as ErroRegraNegocio;
  }
  throw new Error('deveria ter recusado');
}

describe('RN-CORE-87: registrarMovimentos', () => {
  it('RN-CORE-87: sem movimentos não consulta o banco; com movimentos faz um insert só acréscimo (sem update nem delete)', async () => {
    const m = montar();
    await registrarMovimentos(m.db as never, []);
    expect(m.sqls).toHaveLength(0);
    await registrarMovimentos(m.db as never, [{ operacao_id: OP, operacao: 'transferir', origem: 'bko', autor_id: ADMIN, motivo: null, papel: 'vendedor', ocorrido_em: '2026-11-30T15:00:00.000Z', cliente_id: C1, usuario_id: V1, efeito: 'saiu' }]);
    expect(m.sqls).toHaveLength(1);
    expect(m.sqls[0]!.sql).toMatch(/insert into core\.carteira_movimento/);
    expect(m.sqls[0]!.sql).toMatch(/on conflict do nothing/);
    expect(m.sqls[0]!.sql).not.toMatch(/update core\.carteira_movimento|delete from core\.carteira_movimento/);
    expect(m.sqls[0]!.params[7]).toEqual(['2026-11-30T15:00:00.000Z']);
  });
});

describe('RN-CORE-86: prévia e operação de carteira', () => {
  const previa = rota(rotasDeCarteiraMovimentos, 'POST', 'carteira/movimentos/previa');
  const gravar = rota(rotasDeCarteiraMovimentos, 'POST', 'carteira/movimentos');

  it('RN-CORE-86: a prévia devolve afetados e ignorados do mesmo plano e não grava nada', async () => {
    const m = montar({ vinculos: [vinculo(1, C1, V1), vinculo(2, C2, V1, 'ERP-C2'), vinculo(3, C3, V1), vinculo(4, C3, V2)] });
    const r = (await previa.executar({ ...(m.ctx(ADMIN, 'admin') as object), corpo: previa.corpo!.parse(transferir()) } as never)) as { id: string; afetados: number; ignorados: { cliente_id: string; motivo: string }[] };
    expect(r.id).toBe(OP);
    expect(r.afetados).toBe(2);
    expect(r.ignorados).toEqual([{ cliente_id: C2, motivo: 'carteira_do_erp' }]);
    expect(m.gravou()).toHaveLength(0);
    expect(m.eventos).toHaveLength(0);
  });

  it('RN-CORE-86 e RN-CORE-87: a operação encerra, cria, grava os 4 movimentos e publica 1 evento por cliente e 1 da operação', async () => {
    const m = montar({ vinculos: [vinculo(1, C1, V1), vinculo(3, C3, V1)] });
    const r = (await gravar.executar({ ...(m.ctx(ADMIN, 'admin') as object), corpo: gravar.corpo!.parse(transferir({ motivo: 'Saída da pessoa' })) } as never)) as { afetados: number };
    expect(r.afetados).toBe(2);
    const sql = m.gravou().map((s) => s.sql);
    expect(sql.some((s) => /update core\.carteira set deleted_at = now\(\), fim/.test(s))).toBe(true);
    expect(sql.some((s) => /insert into core\.carteira \(/.test(s))).toBe(true);
    const mov = m.sqls.find((s) => /insert into core\.carteira_movimento/.test(s.sql))!;
    expect(mov.params[6]).toEqual(['saiu', 'saiu', 'entrou', 'entrou']);
    expect(mov.params[0]).toEqual([OP, OP, OP, OP]);
    expect(mov.params[9]).toEqual(['Saída da pessoa', 'Saída da pessoa', 'Saída da pessoa', 'Saída da pessoa']);
    expect(m.eventos.filter((e) => e.nome === 'core.cliente.atualizado@1')).toHaveLength(2);
    expect(m.eventos.filter((e) => e.nome === 'core.carteira.transferida@1')).toHaveLength(1);
    expect(m.eventos.find((e) => e.nome === 'core.carteira.transferida@1')!.payload).toMatchObject({ operacao_id: OP, tipo: 'transferir', de_usuario_id: V1, para_usuario_id: V2, origem: 'bko' });
    expect(sql.some((s) => /insert into plataforma\.auditoria/.test(s))).toBe(true);
  });

  it('RN-CORE-86: reenvio com o mesmo id devolve o mesmo resultado e não grava de novo', async () => {
    const guardado = { id: OP, afetados: 5, ignorados: [{ cliente_id: C2, motivo: 'carteira_do_erp' }] };
    const m = montar({ auditoria: guardado });
    const r = await gravar.executar({ ...(m.ctx(ADMIN, 'admin') as object), corpo: gravar.corpo!.parse(transferir()) } as never);
    expect(r).toEqual(guardado);
    expect(m.gravou()).toHaveLength(0);
    expect(m.eventos).toHaveLength(0);
  });

  it('RN-CORE-86: papel que não combina com o cargo e origem igual ao destino são 422 com o código em detalhes.erro', async () => {
    const m = montar();
    const papel = await recusa(Promise.resolve().then(() => gravar.executar({ ...(m.ctx(ADMIN, 'admin') as object), corpo: gravar.corpo!.parse(transferir({ papel: 'promotor' })) } as never)));
    expect(papel.detalhes).toMatchObject({ erro: 'PAPEL_INCOMPATIVEL' });
    const igual = await recusa(Promise.resolve().then(() => gravar.executar({ ...(m.ctx(ADMIN, 'admin') as object), corpo: gravar.corpo!.parse(transferir({ para_usuario_id: V1 })) } as never)));
    expect(igual.detalhes).toMatchObject({ erro: 'OPERACAO_INVALIDA' });
    expect(m.gravou().filter((s) => /carteira/.test(s.sql))).toHaveLength(0);
  });

  it('RN-CORE-90: supervisor transfere só dentro da equipe dele; fora dela é 422 e nada é gravado', async () => {
    const m = montar({ vinculos: [vinculo(1, C1, V1)] });
    const fora = await recusa(Promise.resolve().then(() => gravar.executar({ ...(m.ctx(SUP1, 'supervisor') as object), corpo: gravar.corpo!.parse(transferir()) } as never)));
    expect(fora.detalhes).toMatchObject({ erro: 'CARTEIRA_FORA_DA_EQUIPE', regra: 'RN-CORE-90' });
    expect(m.gravou()).toHaveLength(0);
  });

  it('RN-CORE-90: perfil que não é gerente nem supervisor (vendedor) recebe CARTEIRA_SEM_PERMISSAO', async () => {
    const m = montar();
    const sem = await recusa(Promise.resolve().then(() => gravar.executar({ ...(m.ctx(V1, 'vendedor') as object), corpo: gravar.corpo!.parse(transferir({ de_usuario_id: V1, para_usuario_id: V2 })) } as never)));
    expect(sem.detalhes).toMatchObject({ erro: 'CARTEIRA_SEM_PERMISSAO' });
  });

  it('RN-CORE-89: o histórico é recortado pela carteira e pelos usuários visíveis de quem lê, com o cursor (ocorrido_em, id)', async () => {
    const lista = rota(rotasDeCarteiraMovimentos, 'GET', 'carteira/movimentos');
    const m = montar();
    await lista.executar({ ...(m.ctx(SUP1, 'supervisor', { carteira: async () => new Set([C1]), usuariosVisiveis: async () => new Set([SUP1, V1]) }) as object), query: lista.query!.parse({ limite: '10' }) } as never);
    const q = m.sqls.find((s) => /from core\.carteira_movimento/.test(s.sql))!;
    expect(q.sql).toMatch(/m\.cliente_id = any\(\$1::uuid\[\]\)/);
    expect(q.sql).toMatch(/m\.usuario_id = any\(\$2::uuid\[\]\)/);
    expect(q.sql).toMatch(/order by m\.ocorrido_em desc, m\.id desc\s+limit 11/);
    expect(q.params).toEqual([[C1], [SUP1, V1], [SUP1, V1]]);
    // admin: sem recorte
    const t = montar();
    await lista.executar({ ...(t.ctx(ADMIN, 'admin') as object), query: lista.query!.parse({}) } as never);
    expect(t.sqls.find((s) => /from core\.carteira_movimento/.test(s.sql))!.sql).not.toMatch(/any\(/);
  });

  it('RN-CORE-87: cursor adulterado volta 422 em português, sem consultar o banco', async () => {
    const lista = rota(rotasDeCarteiraMovimentos, 'GET', 'carteira/movimentos');
    const m = montar();
    const e = await recusa(lista.executar({ ...(m.ctx(ADMIN, 'admin') as object), query: lista.query!.parse({ cursor: 'xxxx' }) } as never));
    expect(e.codigo).toBe('CURSOR_INVALIDO');
    expect(m.sqls.filter((s) => /carteira_movimento/.test(s.sql))).toHaveLength(0);
  });
});

describe('RN-CORE-85: acesso ao sistema e superiores possíveis', () => {
  const acesso = rota(rotasDeUsuarioAcesso, 'PUT', 'usuarios/:id/acesso');
  const possiveis = rota(rotasDeUsuarioAcesso, 'GET', 'usuarios/superiores-possiveis');
  const chamar = (m: ReturnType<typeof montar>, usuarioId: string, perfil: string, alvo: string, quer: boolean, extra: Record<string, unknown> = {}) =>
    acesso.executar({ ...(m.ctx(usuarioId, perfil, extra) as object), params: { id: alvo }, corpo: acesso.corpo!.parse({ acessa_sistema: quer }) } as never);

  it('RN-CORE-85: usuário fora dos visíveis é 404 e nada é consultado ou gravado', async () => {
    const m = montar();
    await expect(chamar(m, SUP1, 'supervisor', V2, false, { usuariosVisiveis: async () => new Set([SUP1, V1]) })).rejects.toBeInstanceOf(ErroNaoEncontrado);
    expect(m.sqls).toHaveLength(0);
  });

  it('RN-CORE-85: pedir o estado que já vale é idempotente (sem auditoria nem revogação)', async () => {
    const m = montar();
    const base = m.db.query;
    m.db.query = async (sql: string, params: unknown[] = []) => (sql.includes('select id, email, ativo, acessa_sistema') ? { rows: [{ id: V1, email: 'v1@exemplo.com.br', ativo: true, acessa_sistema: true, superior_id: SUP1, perfil: 'vendedor' }], rowCount: 1 } : base(sql, params));
    expect(await chamar(m, ADMIN, 'admin', V1, true)).toEqual({ id: V1, acessa_sistema: true, sessoes_revogadas: false });
    expect(m.gravou()).toHaveLength(0);
  });

  it('RN-CORE-85: o último admin com acesso não perde o dele (ULTIMO_ADMIN); o motivo vem em detalhes.erro', async () => {
    const m = montar();
    const base = m.db.query;
    m.db.query = async (sql: string, params: unknown[] = []) => {
      if (sql.includes('select id, email, ativo, acessa_sistema')) return { rows: [{ id: ADMIN, email: 'a@exemplo.com.br', ativo: true, acessa_sistema: true, superior_id: null, perfil: 'admin' }], rowCount: 1 };
      if (sql.includes("perfil = 'admin' and ativo and acessa_sistema")) return { rows: [{ n: '0' }], rowCount: 1 };
      return base(sql, params);
    };
    const e = await recusa(chamar(m, ADMIN, 'admin', ADMIN, false));
    expect(e.detalhes).toMatchObject({ erro: 'ULTIMO_ADMIN' });
    expect(m.gravou()).toHaveLength(0);
  });

  it('RN-CORE-85: tirar o acesso sobe a sessao_versao, revoga as sessões e limpa o push, com auditoria', async () => {
    const m = montar();
    const base = m.db.query;
    m.db.query = async (sql: string, params: unknown[] = []) => {
      if (sql.includes('select id, email, ativo, acessa_sistema')) return { rows: [{ id: V1, email: 'v1@exemplo.com.br', ativo: true, acessa_sistema: true, superior_id: SUP1, perfil: 'vendedor' }], rowCount: 1 };
      return base(sql, params);
    };
    expect(await chamar(m, ADMIN, 'admin', V1, false)).toEqual({ id: V1, acessa_sistema: false, sessoes_revogadas: true });
    const sql = m.gravou().map((s) => s.sql).join('\n');
    expect(sql).toMatch(/acessa_sistema = false, sessao_versao = sessao_versao \+ 1/);
    expect(sql).toMatch(/update core\.sessao set revogado_em/);
    expect(sql).toMatch(/push_token = null/);
    expect(m.gravou().find((s) => /plataforma\.auditoria/.test(s.sql))!.params[1]).toBe('usuario.acesso_desligar');
  });

  it('RN-CORE-85: ligar sem e-mail real é 422 ACESSO_SEM_EMAIL; ligar vendedor sem superior é SUPERIOR_OBRIGATORIO', async () => {
    const m = montar();
    const base = m.db.query;
    const linha = (email: string, superior: string | null) => async (sql: string, params: unknown[] = []) =>
      sql.includes('select id, email, ativo, acessa_sistema') ? { rows: [{ id: V1, email, ativo: true, acessa_sistema: false, superior_id: superior, perfil: 'vendedor' }], rowCount: 1 } : base(sql, params);
    m.db.query = linha('v1@sem-email.invalid', SUP1);
    expect((await recusa(chamar(m, ADMIN, 'admin', V1, true))).detalhes).toMatchObject({ erro: 'ACESSO_SEM_EMAIL' });
    m.db.query = linha('v1@exemplo.com.br', null);
    expect((await recusa(chamar(m, ADMIN, 'admin', V1, true))).detalhes).toMatchObject({ erro: 'SUPERIOR_OBRIGATORIO' });
    expect(m.gravou()).toHaveLength(0);
  });

  it('RN-CORE-83: os candidatos a superior seguem o cargo, saem o próprio e os subordinados e respeitam os visíveis', async () => {
    const m = montar();
    const base = m.db.query;
    m.db.query = async (sql: string, params: unknown[] = []) => (sql.includes('from core.usuario where id = any') ? { rows: (params[0] as string[]).map((x) => ({ id: x, nome: `Nome ${x.slice(-3)}` })), rowCount: 0 } : base(sql, params));
    // vendedor aceita supervisor: os dois (SUP1, SUP2)
    const r = (await possiveis.executar({ ...(m.ctx(ADMIN, 'admin') as object), query: possiveis.query!.parse({ cargo: 'vendedor', usuario_id: V1 }) } as never)) as { itens: { id: string }[] };
    expect(r.itens.map((i) => i.id).sort()).toEqual([SUP1, SUP2]);
    // supervisor aceita gerente: nenhum na massa; o subordinado do próprio supervisor nunca aparece
    const s = (await possiveis.executar({ ...(m.ctx(ADMIN, 'admin') as object), query: possiveis.query!.parse({ cargo: 'supervisor', usuario_id: SUP1 }) } as never)) as { itens: unknown[] };
    expect(s.itens).toEqual([]);
    // quem só enxerga a própria equipe não vê o supervisor de fora
    const v = (await possiveis.executar({ ...(m.ctx(SUP1, 'supervisor', { usuariosVisiveis: async () => new Set([SUP1, V1]) }) as object), query: possiveis.query!.parse({ cargo: 'vendedor' }) } as never)) as { itens: { id: string }[] };
    expect(v.itens.map((i) => i.id)).toEqual([SUP1]);
  });
});

describe('RN-CORE-04/89: solicitante administrativo', () => {
  it('RN-CORE-04: admin, analista e assistente (cargo administrativo) veem o tenant; supervisor não', () => {
    for (const perfil of ['admin', 'analista', 'assistente'] as const) expect(solicitanteDe({ id: ADMIN, perfil }, pessoas).admin).toBe(true);
    expect(solicitanteDe({ id: ADMIN, perfil: 'analista' }, pessoas).cargo).toBe('administrativo');
    expect(solicitanteDe({ id: SUP1, perfil: 'supervisor' }, pessoas).admin).toBe(false);
  });
});
