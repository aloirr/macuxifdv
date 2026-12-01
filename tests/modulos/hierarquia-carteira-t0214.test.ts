/**
 * T-0214, etapa A (ADR 0081): testes do agente `testes` sobre o domain da hierarquia e da carteira do Core, além dos testes
 * unitários do módulo. Cobrem as combinações entre as regras (RN-CORE-83, 84, 88, 89 e 90), a premissa Q1 (vendedor com o gerente
 * como superior direto), as decisões H4 e H5 e o isolamento por tenant (a lista de pessoas é sempre a do tenant de quem opera).
 * Funções puras: sem banco, sem API (a rota e o `db.test` entram na etapa B).
 */
import { OperacaoCarteiraSchema, LIMITE_CLIENTES_OPERACAO, MENSAGENS_OPERACAO_CARTEIRA } from '../../modules/core/contracts/carteira-movimento';
import { podeMexerNaCarteira, planoDaOperacao, validarOperacao, type OperacaoDominio } from '../../modules/core/domain/carteira-movimento';
import {
  enxerga,
  errosDoSuperior,
  fotografiaDaHierarquia,
  gerenteHerdado,
  usuariosVisiveis,
  type PessoaHierarquia,
  type Solicitante,
} from '../../modules/core/domain/hierarquia-superior';
import { describe, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const p = (i: string, cargo: PessoaHierarquia['cargo'], superior_id: string | null = null, extra: Partial<PessoaHierarquia> = {}): PessoaHierarquia => ({
  id: i, cargo, superior_id, ativo: true, acessa_sistema: true, ...extra,
});

// Tenant A: diretor DIR (gerente) acima do gerente regional G; G chefia o supervisor S (vendedores V1 e V2, promotor P1),
// o vendedor direto VG (premissa Q1) e o promotor direto PG. G2 é outro gerente sob DIR, com S2 e V3.
const DIR = id(1), G = id(2), G2 = id(3), S = id(4), S2 = id(5), V1 = id(6), V2 = id(7), V3 = id(8), VG = id(9), P1 = id(10), PG = id(11), ADM = id(12);
const tenantA: PessoaHierarquia[] = [
  p(DIR, 'gerente'), p(G, 'gerente', DIR), p(G2, 'gerente', DIR),
  p(S, 'supervisor', G), p(S2, 'supervisor', G2),
  p(V1, 'vendedor', S), p(V2, 'vendedor', S), p(V3, 'vendedor', S2), p(VG, 'vendedor', G),
  p(P1, 'promotor', S), p(PG, 'promotor', G), p(ADM, 'administrativo'),
];
// Tenant B: mesma forma, ids diferentes. Nunca entra na lista do tenant A (a API lê as pessoas com o tenant da sessão).
const GB = id(101), SB = id(102), VB = id(103);
const tenantB: PessoaHierarquia[] = [p(GB, 'gerente'), p(SB, 'supervisor', GB), p(VB, 'vendedor', SB)];

const ger: Solicitante = { id: G, cargo: 'gerente', admin: false };
const dir: Solicitante = { id: DIR, cargo: 'gerente', admin: false };
const sup: Solicitante = { id: S, cargo: 'supervisor', admin: false };
const adm: Solicitante = { id: ADM, cargo: 'administrativo', admin: true };
const ordenar = (s: ReadonlySet<string> | 'tenant') => (s === 'tenant' ? 'tenant' : [...s].sort());
const codigos = (op: OperacaoDominio, operador: Solicitante, pessoas = tenantA) => validarOperacao(op, { operador, pessoas }).map((e) => e.codigo);
const OP = id(900);
const transferir = (de: string, para: string, papel: 'vendedor' | 'promotor' = 'vendedor'): OperacaoDominio => ({
  id: OP, tipo: 'transferir', papel, de_usuario_id: de, para_usuario_id: para, clientes: { todos: true },
});

describe('RN-CORE-83 e premissa Q1: superior do vendedor', () => {
  it('RN-CORE-83 (Q1): vendedor com o gerente como superior direto é aceito; com promotor, administrativo ou outro vendedor, não', () => {
    const vendedor = { id: id(50), cargo: 'vendedor' as const, acessa_sistema: true };
    expect(errosDoSuperior(vendedor, G, tenantA, [])).toEqual([]);
    expect(errosDoSuperior(vendedor, PG, tenantA, [])).toEqual(['SUPERIOR_CARGO']);
    expect(errosDoSuperior(vendedor, ADM, tenantA, [])).toEqual(['SUPERIOR_CARGO']);
    expect(errosDoSuperior(vendedor, V1, tenantA, [])).toEqual(['SUPERIOR_CARGO']);
  });
  it('RN-CORE-83: superior de outro tenant é SUPERIOR_INVALIDO, igual ao inexistente (nada revelado)', () => {
    const vendedor = { id: id(50), cargo: 'vendedor' as const, acessa_sistema: true };
    expect(errosDoSuperior(vendedor, SB, tenantA, [])).toEqual(['SUPERIOR_INVALIDO']);
    expect(errosDoSuperior(vendedor, id(999), tenantA, [])).toEqual(errosDoSuperior(vendedor, SB, tenantA, []));
  });
  it('RN-CORE-83: ciclo entre gerentes em quatro níveis e entre administrativos é SUPERIOR_CICLO', () => {
    // DIR passaria a ter como superior um gerente abaixo dele (G, que está sob DIR).
    expect(errosDoSuperior({ id: DIR, cargo: 'gerente', acessa_sistema: true }, G, tenantA, [tenantA[1]!, tenantA[2]!])).toContain('SUPERIOR_CICLO');
    const adms = [p(id(60), 'administrativo', id(61)), p(id(61), 'administrativo')];
    expect(errosDoSuperior({ id: id(61), cargo: 'administrativo', acessa_sistema: true }, id(60), adms, [adms[0]!])).toEqual(['SUPERIOR_CICLO']);
  });
  it('RN-CORE-83: subir o gerente de um nível (G passa a ter G2 como superior) não é ciclo', () => {
    expect(errosDoSuperior({ id: G, cargo: 'gerente', acessa_sistema: true }, G2, tenantA, tenantA.filter((x) => x.superior_id === G))).toEqual([]);
  });
  it('RN-CORE-83: o gerente com vendedor direto (Q1) não vira supervisor sem antes mover o supervisor que tem abaixo', () => {
    const subs = tenantA.filter((x) => x.superior_id === G);
    expect(errosDoSuperior({ id: G, cargo: 'supervisor', acessa_sistema: true }, DIR, tenantA, subs)).toContain('SUPERIOR_COM_SUBORDINADOS');
  });
  // Lacuna 🟡 (recado ao modulo-core): a invariante I4 do desenho (cadeia termina em até 10 passos) só é conferida pelo banco;
  // um ciclo com mais de 10 níveis passa no domain e cai no `23514` em vez do 422 `SUPERIOR_CICLO`.
  it.todo('RN-CORE-83 (I4): ciclo ou cadeia com mais de 10 níveis é recusado no domain, antes do banco');
});

describe('RN-CORE-84 e RN-CORE-88: gerente herdado e fotografia com a premissa Q1', () => {
  it('RN-CORE-84: o vendedor direto do gerente regional herda o regional, não o diretor', () => {
    expect(gerenteHerdado(VG, tenantA)).toBe(G);
    expect(gerenteHerdado(V1, tenantA)).toBe(G);
    expect(gerenteHerdado(G, tenantA)).toBe(DIR);
    expect(gerenteHerdado(DIR, tenantA)).toBeNull();
  });
  it('RN-CORE-88: fotografia do vendedor direto do gerente fica sem supervisor; a do gerente regional guarda ele mesmo', () => {
    expect(fotografiaDaHierarquia(VG, tenantA)).toEqual({ supervisor_id: null, gerente_id: G });
    expect(fotografiaDaHierarquia(PG, tenantA)).toEqual({ supervisor_id: null, gerente_id: G });
    expect(fotografiaDaHierarquia(P1, tenantA)).toEqual({ supervisor_id: S, gerente_id: G });
    expect(fotografiaDaHierarquia(G, tenantA)).toEqual({ supervisor_id: null, gerente_id: G });
  });
  it('RN-CORE-88 × RN-CORE-89: o supervisor e o gerente da fotografia sempre enxergam o dono do pedido ou da meta', () => {
    for (const x of tenantA) {
      const f = fotografiaDaHierarquia(x.id, tenantA);
      if (f.supervisor_id) expect(enxerga(usuariosVisiveis({ id: f.supervisor_id, cargo: 'supervisor', admin: false }, tenantA), x.id)).toBe(true);
      if (f.gerente_id) expect(enxerga(usuariosVisiveis({ id: f.gerente_id, cargo: 'gerente', admin: false }, tenantA), x.id)).toBe(true);
    }
  });
  it('RN-CORE-88: usuário de outro tenant não tem fotografia na lista deste tenant', () => {
    expect(fotografiaDaHierarquia(VB, tenantA)).toEqual({ supervisor_id: null, gerente_id: null });
    expect(fotografiaDaHierarquia(VB, tenantB)).toEqual({ supervisor_id: SB, gerente_id: GB });
  });
});

describe('RN-CORE-89 (H4): o gerente vê só a equipe dele', () => {
  it('RN-CORE-89: o gerente regional vê o supervisor, os vendedores e promotores abaixo e o vendedor direto (Q1); não vê o diretor nem o par', () => {
    expect(ordenar(usuariosVisiveis(ger, tenantA))).toEqual([G, S, V1, V2, VG, P1, PG].sort());
    const vis = usuariosVisiveis(ger, tenantA);
    for (const fora of [DIR, G2, S2, V3, ADM]) expect(enxerga(vis, fora)).toBe(false);
  });
  it('RN-CORE-89: o diretor vê os gerentes abaixo e toda a cadeia deles; o administrador vê o tenant', () => {
    expect(ordenar(usuariosVisiveis(dir, tenantA))).toEqual(tenantA.filter((x) => x.id !== ADM).map((x) => x.id).sort());
    expect(usuariosVisiveis(adm, tenantA)).toBe('tenant');
  });
  it('RN-CORE-89: o supervisor não vê o vendedor direto do gerente (Q1) nem o próprio gerente', () => {
    const vis = usuariosVisiveis(sup, tenantA);
    expect(ordenar(vis)).toEqual([S, V1, V2, P1].sort());
    expect(enxerga(vis, VG)).toBe(false);
    expect(enxerga(vis, G)).toBe(false);
  });
  it('RN-CORE-89: supervisor inativo no meio não corta a visão do gerente sobre os vendedores dele', () => {
    const comInativo = tenantA.map((x) => (x.id === S ? { ...x, ativo: false } : x));
    expect(enxerga(usuariosVisiveis(ger, comInativo), V1)).toBe(true);
  });
  it('RN-CORE-89: o gerente do tenant B não enxerga ninguém do tenant A, e vice-versa', () => {
    const visB = usuariosVisiveis({ id: GB, cargo: 'gerente', admin: false }, tenantB);
    for (const x of tenantA) expect(enxerga(visB, x.id)).toBe(false);
    for (const x of tenantB) expect(enxerga(usuariosVisiveis(ger, tenantA), x.id)).toBe(false);
  });
});

describe('RN-CORE-90 (H5): quem transfere carteira de quem', () => {
  it('RN-CORE-90: o supervisor transfere entre os vendedores dele, inclusive a carteira de promotor do promotor dele', () => {
    expect(codigos(transferir(V1, V2), sup)).toEqual([]);
    expect(podeMexerNaCarteira(sup, [P1], tenantA)).toEqual({ pode: true });
  });
  it('RN-CORE-90: o supervisor não transfere para o vendedor direto do gerente (Q1), nem tira do promotor direto do gerente', () => {
    expect(codigos(transferir(V1, VG), sup)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
    expect(codigos({ id: OP, tipo: 'retirar', papel: 'promotor', de_usuario_id: PG, clientes: { todos: true } }, sup)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
  });
  it('RN-CORE-90: o gerente transfere do vendedor direto (Q1) para o vendedor sob o supervisor dele; para a equipe do par, não', () => {
    expect(codigos(transferir(VG, V1), ger)).toEqual([]);
    expect(codigos(transferir(VG, V3), ger)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
    expect(codigos({ id: OP, tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: V3, clientes: { ids: [id(500)] } }, ger)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
  });
  it('RN-CORE-90: o diretor transfere entre as equipes dos gerentes abaixo dele; o administrador, em qualquer uma', () => {
    expect(codigos(transferir(V1, V3), dir)).toEqual([]);
    expect(codigos(transferir(VG, V3), adm)).toEqual([]);
  });
  it('RN-CORE-90: administrativo sem perfil de admin e promotor não mexem em carteira', () => {
    expect(codigos(transferir(V1, V2), { id: ADM, cargo: 'administrativo', admin: false })).toEqual(['CARTEIRA_SEM_PERMISSAO']);
    expect(codigos(transferir(V1, V2), { id: P1, cargo: 'promotor', admin: false })).toEqual(['CARTEIRA_SEM_PERMISSAO']);
  });
  it('RN-CORE-86 × RN-CORE-90: destino de outro tenant é USUARIO_INVALIDO, com a mesma mensagem do inexistente, mesmo para o administrador', () => {
    const r = validarOperacao(transferir(V1, VB), { operador: adm, pessoas: tenantA });
    expect(r).toEqual(validarOperacao(transferir(V1, id(998)), { operador: adm, pessoas: tenantA }));
    expect(r).toEqual([{ codigo: 'USUARIO_INVALIDO', mensagem: MENSAGENS_OPERACAO_CARTEIRA.USUARIO_INVALIDO }]);
  });
  it('RN-CORE-86: cliente de outro tenant fica fora do escopo e é ignorado, sem encerrar nem criar vínculo', () => {
    const vinculos = [{ id: id(700), cliente_id: id(600), usuario_id: V1, papel: 'vendedor' as const, external_id: null, frequencia_semanas: 1, dia_semana: 1 }];
    const plano = planoDaOperacao(
      { id: OP, tipo: 'transferir', papel: 'vendedor', de_usuario_id: V1, para_usuario_id: V2, clientes: { ids: [id(600), id(601)] } },
      vinculos,
      '2026-11-30',
      { clientesNoEscopo: new Set([id(600)]) },
    );
    expect(plano.encerrar.map((e) => e.cliente_id)).toEqual([id(600)]);
    expect(plano.criar.map((e) => e.cliente_id)).toEqual([id(600)]);
    expect(plano.ignorados).toEqual([{ cliente_id: id(601), motivo: 'fora_do_escopo' }]);
  });
});

describe('RN-CORE-86: contrato da operação (limites e forma)', () => {
  const base = { id: OP, papel: 'vendedor', de_usuario_id: V1, para_usuario_id: V2 };
  const lista = (n: number) => Array.from({ length: n }, (_, i) => id(20000 + i));
  it('RN-CORE-86: exatamente 5.000 clientes passa; 5.001 é recusado já no contrato', () => {
    expect(LIMITE_CLIENTES_OPERACAO).toBe(5000);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { ids: lista(5000) } }).success).toBe(true);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { ids: lista(5001) } }).success).toBe(false);
  });
  it('RN-CORE-86: acrescentar exige a lista (não aceita "todos"); lista vazia e campo a mais são recusados', () => {
    const { de_usuario_id: _de, ...semDe } = base;
    expect(OperacaoCarteiraSchema.safeParse({ ...semDe, tipo: 'acrescentar', clientes: { todos: true } }).success).toBe(false);
    expect(OperacaoCarteiraSchema.safeParse({ ...semDe, tipo: 'acrescentar', clientes: { ids: [] } }).success).toBe(false);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { todos: true }, tenant_id: id(1) }).success).toBe(false);
  });
});
