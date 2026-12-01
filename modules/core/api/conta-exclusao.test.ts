/**
 * Exclusão da conta pedida pelo próprio usuário (RN-CORE-97; T-0221) sem banco: permissão por perfil, forma das rotas, o push do app,
 * o serviço com banco falso e a regra (g) no consumidor do ERP. O comportamento sobre dados reais está em `conta-exclusao.db.test.ts`.
 */
import { criarPermissoes, ErroHttpModulo, PERFIS, verificarAcao, type ClienteBanco, type ContextoBase, type ContextoConsumo, type ItemPush, type TransacaoTenant } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { ENTIDADE_SYNC_CONTA_EXCLUSAO } from '../contracts';
import { emailAnonimizado } from '../domain/conta-exclusao';
import { manifest } from '../manifest';
import { consumidorExclusaoPedida, provedoresDeContaExclusao, receberPedidosDeExclusao, registrarPedidoDeExclusao, rotasDeContaExclusao } from './conta-exclusao';
import { consumidorVendedorDoErp } from './consumidores-erp-vendedor';

const U = '0e900000-0000-4000-8000-000000000001';
const P = '0e900000-0000-4000-8000-0000000000a1';
const AGORA = new Date('2026-11-30T20:00:00.000Z');
const permissoes = criarPermissoes([manifest]);
const quem = (acao: string) => PERFIS.filter((perfil) => verificarAcao({ id: 'x', tenant_id: 'y', perfil, modulos: ['core'] }, permissoes, acao).ok);

describe('RN-CORE-97 (a) e (c): permissão por perfil', () => {
  it('RN-CORE-97 (a): todo perfil pede a exclusão da própria conta, promotor inclusive', () => {
    expect(quem('conta_exclusao.pedir')).toEqual(['vendedor', 'promotor', 'supervisor', 'gerente', 'analista', 'assistente', 'admin']);
  });
  it('RN-CORE-97 (c): só o admin vê e decide os pedidos', () => {
    expect(quem('conta_exclusao.decidir')).toEqual(['admin']);
  });
  it('RN-CORE-97: o manifesto declara a entidade de sync, os dois eventos publicados e o consumido', () => {
    expect(manifest.sync).toContain('conta_exclusao');
    expect(manifest.publica).toEqual(expect.arrayContaining(['core.usuario.exclusao_pedida@1', 'core.usuario.anonimizado@1']));
    expect(manifest.consome).toContain('core.usuario.exclusao_pedida@1');
  });
});

describe('RN-CORE-97: forma das rotas (a ação e a superfície; a licença do core vale em toda rota do módulo)', () => {
  const rota = (m: string, c: string) => rotasDeContaExclusao.find((r) => r.metodo === m && r.caminho === c)!;
  it('RN-CORE-97 (a): pedir é do usuário logado e o corpo só tem o id (nunca o usuário)', () => {
    const r = rota('POST', 'conta/exclusao');
    expect(r.acao).toBe('conta_exclusao.pedir');
    expect(r.corpo!.safeParse({ id: P }).success).toBe(true);
    expect(r.corpo!.safeParse({ id: P, usuario_id: U }).success).toBe(false);
  });
  it('RN-CORE-97 (c): lista, executar e recusar são do BKO e da ação de decidir', () => {
    for (const [m, c] of [['GET', 'conta/exclusao/solicitacoes'], ['POST', 'conta/exclusao/solicitacoes/:id/executar'], ['POST', 'conta/exclusao/solicitacoes/:id/recusar']] as const) {
      expect(rota(m, c)).toMatchObject({ acao: 'conta_exclusao.decidir', superficie: 'bko' });
    }
  });
  it('RN-CORE-97 (c): a recusa exige motivo de 10 a 500 letras', () => {
    const r = rota('POST', 'conta/exclusao/solicitacoes/:id/recusar');
    expect(r.corpo!.safeParse({ motivo: 'curto' }).success).toBe(false);
    expect(r.corpo!.safeParse({ motivo: 'x'.repeat(501) }).success).toBe(false);
    expect(r.corpo!.safeParse({ motivo: 'Há pedido em aberto' }).success).toBe(true);
  });
});

function banco(o: { perfil?: string; ativo?: boolean; email?: string; outrosAdmins?: number; usuarioExiste?: boolean; aberto?: boolean } = {}) {
  const sqls: Array<{ sql: string; valores: readonly unknown[] }> = [];
  const eventos: Array<{ nome: string; payload: unknown }> = [];
  const linha = { id: P, usuario_id: U, situacao: 'pedida', pedida_em: AGORA.toISOString() };
  const db = {
    query: async (sql: string, valores: readonly unknown[] = []) => {
      sqls.push({ sql, valores });
      if (/select perfil = 'admin' as eh_admin, ativo, email, nome from core\.usuario/.test(sql)) {
        return o.usuarioExiste === false ? { rows: [], rowCount: 0 } : { rows: [{ eh_admin: o.perfil === 'admin', ativo: o.ativo ?? true, email: o.email ?? 'a@b.com', nome: 'Maria' }], rowCount: 1 };
      }
      if (/count\(\*\) as n/.test(sql)) return { rows: [{ n: String(o.outrosAdmins ?? 0) }], rowCount: 1 };
      if (/where usuario_id = \$1 and situacao = 'pedida'/.test(sql)) return { rows: o.aberto ? [linha] : [], rowCount: o.aberto ? 1 : 0 };
      if (/^\s*insert into core\.conta_exclusao_pedido/.test(sql)) return { rows: [linha], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as ClienteBanco;
  const tx = { publicar: async (def: { nome: string }, payload: unknown) => (eventos.push({ nome: def.nome, payload }), {}) } as unknown as Pick<TransacaoTenant, 'publicar'>;
  return { db, tx, sqls, eventos };
}
const entrada = { id: P, usuario_id: U, origem: 'app' as const, agora: AGORA };

describe('RN-CORE-97: serviço do pedido (banco falso)', () => {
  it('RN-CORE-97 (a): usuário ativo cria o pedido e o evento sai sem dado pessoal', async () => {
    const b = banco();
    const r = await registrarPedidoDeExclusao(b.db, b.tx, entrada);
    expect(r).toMatchObject({ criado: true, pedido: { id: P, situacao: 'pedida' } });
    expect(b.eventos).toEqual([{ nome: 'core.usuario.exclusao_pedida@1', payload: { pedido_id: P, usuario_id: U, origem: 'app', pedida_em: AGORA.toISOString() } }]);
  });
  it('RN-CORE-97 (b): com pedido aberto devolve o aberto, sem inserir nem publicar de novo', async () => {
    const b = banco({ aberto: true });
    const r = await registrarPedidoDeExclusao(b.db, b.tx, { ...entrada, id: '0e900000-0000-4000-8000-0000000000a2' });
    expect(r).toMatchObject({ criado: false, pedido: { id: P } });
    expect(b.eventos).toEqual([]);
    expect(b.sqls.some((s) => /insert into core\.conta_exclusao_pedido/.test(s.sql))).toBe(false);
  });
  it('RN-CORE-97 (d): o único admin ativo recebe 422 com o texto da regra e nada é gravado', async () => {
    const b = banco({ perfil: 'admin', outrosAdmins: 0 });
    await expect(registrarPedidoDeExclusao(b.db, b.tx, entrada)).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97', message: 'Antes de excluir sua conta, defina outro administrador.' });
    expect(b.eventos).toEqual([]);
  });
  it('RN-CORE-97 (a): usuário que não existe no tenant é 404 e conta já anonimizada é 422', async () => {
    await expect(registrarPedidoDeExclusao(banco({ usuarioExiste: false }).db, banco().tx, entrada)).rejects.toMatchObject({ status: 404 });
    const b = banco({ email: emailAnonimizado(U), ativo: false });
    await expect(registrarPedidoDeExclusao(b.db, b.tx, entrada)).rejects.toMatchObject({ status: 422, codigo: 'RN-CORE-97' });
  });
});

describe('RN-CORE-97 (a): push conta_exclusao do app', () => {
  const ctx = (b: ReturnType<typeof banco>) =>
    ({ usuario: { id: U, tenant_id: 't', perfil: 'vendedor' }, agora: () => AGORA, comTenant: (fn: (db: ClienteBanco, tx: unknown) => Promise<unknown>) => fn(b.db, b.tx) }) as unknown as ContextoBase;
  const item = (extra: Partial<ItemPush> & { payload?: unknown } = {}): ItemPush => ({ id: P, operacao: 'upsert', payload: { id: P }, ...extra }) as ItemPush;

  it('RN-CORE-97 (a): o provedor é só de envio (sem pull) e usa a entidade do contrato', () => {
    expect(provedoresDeContaExclusao).toHaveLength(1);
    expect(provedoresDeContaExclusao[0]!.entidade).toBe(ENTIDADE_SYNC_CONTA_EXCLUSAO);
    expect(provedoresDeContaExclusao[0]!.puxar).toBeUndefined();
  });
  it('RN-CORE-97 (a): o pedido é do usuário da sessão e vem com origem app', async () => {
    const b = banco();
    expect(await receberPedidosDeExclusao(ctx(b), [item()])).toEqual([{ id: P, status: 'aceito' }]);
    expect(b.eventos[0]).toMatchObject({ payload: { usuario_id: U, origem: 'app' } });
  });
  it('RN-CORE-97 (d): o único admin volta rejeitado com o texto da regra (a fila mostra a mensagem)', async () => {
    const b = banco({ perfil: 'admin' });
    expect(await receberPedidosDeExclusao(ctx(b), [item()])).toEqual([{ id: P, status: 'rejeitado', codigo: 'RN-CORE-97', mensagem: 'Antes de excluir sua conta, defina outro administrador.' }]);
  });
  it('RN-CORE-97 (a): remover, id divergente e payload com usuário a mais são rejeitados', async () => {
    const b = banco();
    const r = await receberPedidosDeExclusao(ctx(b), [item({ operacao: 'remover' }), item({ payload: { id: '0e900000-0000-4000-8000-0000000000a9' } }), item({ payload: { id: P, usuario_id: U } })]);
    expect(r.map((x) => x.status)).toEqual(['rejeitado', 'rejeitado', 'rejeitado']);
    expect(r.map((x) => (x.status === 'rejeitado' ? x.codigo : ''))).toEqual(['OPERACAO_NAO_SUPORTADA', 'PAYLOAD_INVALIDO', 'PAYLOAD_INVALIDO']);
    expect(b.eventos).toEqual([]);
  });
  it('RN-CORE-97: erro de regra vira rejeição, erro de infraestrutura sobe', async () => {
    const b = banco();
    const quebrado = { ...ctx(b), comTenant: async () => { throw new Error('banco fora'); } } as unknown as ContextoBase;
    await expect(receberPedidosDeExclusao(quebrado, [item()])).rejects.toThrow('banco fora');
    expect(new ErroHttpModulo(422, 'RN-CORE-97', 'x').status).toBe(422);
  });
});

const inserts0 = (c: Array<{ sql: string; valores: readonly unknown[] }>) => c.filter((x) => /insert into core\.notificacao/.test(x.sql));
describe('RN-CORE-97 (c): aviso aos admins', () => {
  it('RN-CORE-97 (c): cada admin ativo, menos quem pediu, recebe uma notificação sem nome nem e-mail', async () => {
    const consultas: Array<{ sql: string; valores: readonly unknown[] }> = [];
    const db = {
      query: async (sql: string, valores: readonly unknown[] = []) => {
        consultas.push({ sql, valores });
        if (/select id from core\.usuario where perfil = 'admin'/.test(sql)) return { rows: [{ id: 'adm-1' }, { id: 'adm-2' }], rowCount: 2 };
        return { rows: [{ id: 'n-1' }], rowCount: 1 };
      },
    } as unknown as ClienteBanco;
    const publicados: unknown[] = [];
    const ctx = { db, envelope: { evento_id: 'e1' }, publicar: async (_d: unknown, p: unknown) => void publicados.push(p) } as unknown as ContextoConsumo;
    await consumidorExclusaoPedida.executar({ pedido_id: P, usuario_id: U, origem: 'web', pedida_em: AGORA.toISOString() } as never, ctx);
    expect(consultas[0]!.valores).toEqual([U]);
    // RN-CORE-97 (d) e RN-CORE-85: só admin que entra no sistema recebe o aviso
    expect(consultas[0]!.sql).toContain('acessa_sistema');
    // RD-4019: o corpo não repete o título e diz onde decidir (link null: o CHECK da 0006 só aceita rota do app, /m/...)
    expect(inserts0(consultas)[0]!.valores).toContain('Decida em Acesso › Pedidos de exclusão.');
    const inserts = consultas.filter((c) => /insert into core\.notificacao/.test(c.sql));
    expect(inserts).toHaveLength(2);
    expect(JSON.stringify(inserts.map((i) => i.valores))).not.toMatch(/@/);
    expect(publicados).toHaveLength(2);
  });
});

describe('RN-CORE-97 (g): a carga do ERP não reativa a conta anonimizada', () => {
  it('RN-CORE-97 (g): vendedor do ERP com o mesmo código de um usuário anonimizado não é atualizado nem reativado', async () => {
    const chamadas: Array<{ sql: string }> = [];
    const db = {
      query: async (sql: string) => {
        chamadas.push({ sql });
        if (/erp_alterado_em::text/.test(sql) && /where external_id = \$1/.test(sql)) return { rows: [{ id: U, email: emailAnonimizado(U), erp_alterado_em: null, desligado_no_bko_em: '2026-11-30T20:00:00Z' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
    } as unknown as ClienteBanco;
    const avisos: unknown[] = [];
    const ctx = { db, envelope: { evento_id: 'e1' }, log: { info: () => undefined, error: () => undefined, warn: (o: unknown) => void avisos.push(o) } } as unknown as ContextoConsumo;
    const p = { lote_id: '0e900000-0000-4000-8000-000000000009', entidade: 'vendedor', external_id: 'V-1', acao: 'atualizado', hash: 'h', ocorrido_em: '2026-12-01T10:00:00Z', registro: { external_id: 'V-1', alterado_em: '2026-12-01T10:00:00Z', ativo: true, nome: 'Vera', email: 'vera@empresa.com' } } as never;
    await consumidorVendedorDoErp.executar(p, ctx);
    expect(chamadas.filter((c) => /^\s*(update|insert)/i.test(c.sql))).toEqual([]);
    expect(avisos).toEqual([{ external_id: 'V-1' }]);
  });
});
