import { describe, expect, it } from 'vitest';
import {
  movimentosDoPlano,
  planoDaOperacao,
  planoDeDesvincular,
  planoDeVincular,
  podeMexerNaCarteira,
  validarOperacao,
  type OperacaoDominio,
  type VinculoVigente,
} from './carteira-movimento';
import type { PessoaHierarquia } from './hierarquia-superior';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G = id(1), G2 = id(2), S = id(3), S2 = id(4), VA = id(5), VB = id(6), VC = id(7), VOUT = id(8), PRO = id(9), ADM = id(10);
const p = (i: string, cargo: PessoaHierarquia['cargo'], superior_id: string | null = null, extra: Partial<PessoaHierarquia> = {}): PessoaHierarquia => ({
  id: i, cargo, superior_id, ativo: true, acessa_sistema: true, ...extra,
});
const pessoas: PessoaHierarquia[] = [
  p(G, 'gerente'), p(G2, 'gerente'), p(S, 'supervisor', G), p(S2, 'supervisor', G2),
  p(VA, 'vendedor', S), p(VB, 'vendedor', S), p(VC, 'vendedor', S2), p(VOUT, 'vendedor', S2), p(PRO, 'promotor', S), p(ADM, 'administrativo'),
];
const admin = { id: ADM, cargo: 'administrativo' as const, admin: true };
const c = (n: number) => id(200 + n);
const vig = (n: number, usuario: string, extra: Partial<VinculoVigente> = {}): VinculoVigente => ({
  id: id(300 + n * 10 + (usuario === VA ? 1 : 2)), cliente_id: c(n), usuario_id: usuario, papel: 'vendedor', external_id: null, frequencia_semanas: 2, dia_semana: 3, ...extra,
});
const OP = id(900);
const transferir = (de: string, para: string, clientes: OperacaoDominio['clientes'] = { todos: true }, papel: 'vendedor' | 'promotor' = 'vendedor'): OperacaoDominio => ({
  id: OP, tipo: 'transferir', papel, de_usuario_id: de, para_usuario_id: para, clientes,
});

describe('RN-CORE-90: escopo da transferência de carteira', () => {
  it('RN-CORE-90: o supervisor transfere só entre vendedores da equipe dele', () => {
    const sup = { id: S, cargo: 'supervisor' as const, admin: false };
    expect(podeMexerNaCarteira(sup, [VA, VB], pessoas)).toEqual({ pode: true });
    expect(podeMexerNaCarteira(sup, [VA, VC], pessoas)).toMatchObject({ pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE' });
    expect(podeMexerNaCarteira(sup, [VA, VOUT], pessoas)).toMatchObject({ pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE' });
  });
  it('RN-CORE-90: o supervisor não mexe na carteira de si mesmo nem de outro supervisor', () => {
    const sup = { id: S, cargo: 'supervisor' as const, admin: false };
    expect(podeMexerNaCarteira(sup, [S, VA], pessoas)).toMatchObject({ pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE' });
    expect(podeMexerNaCarteira(sup, [S2, VA], pessoas)).toMatchObject({ pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE' });
  });
  it('RN-CORE-90: o gerente transfere dentro da equipe dele (diretos e indiretos) e não fora', () => {
    const ger = { id: G, cargo: 'gerente' as const, admin: false };
    expect(podeMexerNaCarteira(ger, [VA, PRO], pessoas)).toEqual({ pode: true });
    expect(podeMexerNaCarteira(ger, [VA, VC], pessoas)).toMatchObject({ pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE' });
  });
  it('RN-CORE-90: o administrador transfere entre quaisquer carteiras do tenant', () => {
    expect(podeMexerNaCarteira(admin, [VA, VC], pessoas)).toEqual({ pode: true });
  });
  it('RN-CORE-90: vendedor e promotor não mexem em carteira; a recusa traz o motivo legível', () => {
    const r = podeMexerNaCarteira({ id: VA, cargo: 'vendedor', admin: false }, [VA, VB], pessoas);
    expect(r).toMatchObject({ pode: false, codigo: 'CARTEIRA_SEM_PERMISSAO' });
    const f = podeMexerNaCarteira({ id: S, cargo: 'supervisor', admin: false }, [VC], pessoas);
    expect(f.pode === false && f.mensagem).toMatch(/sua equipe/);
  });
});

describe('RN-CORE-86: validação da operação de carteira', () => {
  it('RN-CORE-86: A igual a B é OPERACAO_INVALIDA', () => {
    expect(validarOperacao(transferir(VA, VA), { operador: admin, pessoas }).map((e) => e.codigo)).toEqual(['OPERACAO_INVALIDA']);
  });
  it('RN-CORE-86: mais de 5.000 clientes é OPERACAO_GRANDE_DEMAIS', () => {
    const ids = Array.from({ length: 5001 }, (_, i) => id(10000 + i));
    expect(validarOperacao(transferir(VA, VB, { ids }), { operador: admin, pessoas }).map((e) => e.codigo)).toEqual(['OPERACAO_GRANDE_DEMAIS']);
    expect(validarOperacao(transferir(VA, VB, { ids: ids.slice(0, 5000) }), { operador: admin, pessoas })).toEqual([]);
  });
  it('RN-CORE-86: o papel segue o cargo (papel promotor para usuário vendedor é PAPEL_INCOMPATIVEL)', () => {
    expect(validarOperacao(transferir(VA, VB, { todos: true }, 'promotor'), { operador: admin, pessoas }).map((e) => e.codigo)).toEqual(['PAPEL_INCOMPATIVEL']);
  });
  it('RN-CORE-86: usuário inativo ou inexistente é USUARIO_INVALIDO; o destino pode estar sem acesso', () => {
    const inativo = pessoas.map((x) => (x.id === VB ? { ...x, ativo: false } : x));
    expect(validarOperacao(transferir(VA, VB), { operador: admin, pessoas: inativo }).map((e) => e.codigo)).toEqual(['USUARIO_INVALIDO']);
    expect(validarOperacao(transferir(VA, id(777)), { operador: admin, pessoas }).map((e) => e.codigo)).toEqual(['USUARIO_INVALIDO']);
    const semAcesso = pessoas.map((x) => (x.id === VB ? { ...x, acessa_sistema: false } : x));
    expect(validarOperacao(transferir(VA, VB), { operador: admin, pessoas: semAcesso })).toEqual([]);
  });
  it('RN-CORE-86 e RN-CORE-90: a recusa de escopo faz parte da validação, para transferir, acrescentar e retirar', () => {
    const sup = { id: S, cargo: 'supervisor' as const, admin: false };
    expect(validarOperacao(transferir(VA, VC), { operador: sup, pessoas }).map((e) => e.codigo)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
    expect(validarOperacao(transferir(VA, VB), { operador: sup, pessoas })).toEqual([]);
    expect(validarOperacao({ id: OP, tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: VC, clientes: { ids: [c(1)] } }, { operador: sup, pessoas }).map((e) => e.codigo)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
    expect(validarOperacao({ id: OP, tipo: 'retirar', papel: 'vendedor', de_usuario_id: VC, clientes: { todos: true } }, { operador: sup, pessoas }).map((e) => e.codigo)).toEqual(['CARTEIRA_FORA_DA_EQUIPE']);
  });
});

describe('RN-CORE-86: plano da operação de carteira', () => {
  const hoje = '2026-11-30';
  const vinculos: VinculoVigente[] = [
    vig(1, VA, { frequencia_semanas: 4, dia_semana: 2 }),
    vig(2, VA), { ...vig(2, VB) },
    vig(3, VA, { external_id: 'ERP-3' }),
  ];
  it('RN-CORE-86: transferir todos (3 clientes, 1 já com B, 1 do ERP) encerra 2 de A, cria 1 para B e ignora 1 do ERP', () => {
    const r = planoDaOperacao(transferir(VA, VB), vinculos, hoje);
    expect(r.encerrar.map((x) => x.cliente_id).sort()).toEqual([c(1), c(2)].sort());
    expect(r.encerrar.every((x) => x.usuario_id === VA && x.fim === hoje)).toBe(true);
    expect(r.criar).toHaveLength(1);
    expect(r.criar[0]).toMatchObject({ cliente_id: c(1), usuario_id: VB, papel: 'vendedor', inicio: hoje, frequencia_semanas: 4, dia_semana: 2 });
    expect(r.ignorados).toEqual([{ cliente_id: c(3), motivo: 'carteira_do_erp' }]);
  });
  it('RN-CORE-86: transferir por lista com cliente repetido conta uma vez; cliente que A não tem é fora_da_carteira', () => {
    const r = planoDaOperacao(transferir(VA, VB, { ids: [c(1), c(1), c(9)] }), vinculos, hoje);
    expect(r.encerrar).toHaveLength(1);
    expect(r.criar).toHaveLength(1);
    expect(r.ignorados).toEqual([{ cliente_id: c(9), motivo: 'fora_da_carteira' }]);
  });
  it('RN-CORE-86: vínculo do promotor com external_id não é tratado como do ERP (só o papel vendedor)', () => {
    const r = planoDaOperacao(transferir(PRO, id(11), { todos: true }, 'promotor'), [{ ...vig(5, PRO), papel: 'promotor', external_id: 'X' }], hoje);
    expect(r.encerrar).toHaveLength(1);
    expect(r.ignorados).toEqual([]);
  });
  it('RN-CORE-86: acrescentar cria o vínculo sem tirar ninguém e ignora quem já está (ja_na_carteira)', () => {
    const r = planoDaOperacao({ id: OP, tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: VB, clientes: { ids: [c(1), c(2), c(1)] } }, vinculos, hoje);
    expect(r.encerrar).toEqual([]);
    expect(r.criar.map((x) => x.cliente_id)).toEqual([c(1)]);
    expect(r.criar[0]).toMatchObject({ frequencia_semanas: null, dia_semana: null, inicio: hoje });
    expect(r.ignorados).toEqual([{ cliente_id: c(2), motivo: 'ja_na_carteira' }]);
  });
  it('RN-CORE-86: acrescentar é permitido mesmo em cliente de vendedor do ERP', () => {
    const r = planoDaOperacao({ id: OP, tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: VB, clientes: { ids: [c(3)] } }, vinculos, hoje);
    expect(r.criar).toHaveLength(1);
  });
  it('RN-CORE-86: retirar encerra o de A; cliente fora da carteira é fora_da_carteira; do ERP não se retira', () => {
    const r = planoDaOperacao({ id: OP, tipo: 'retirar', papel: 'vendedor', de_usuario_id: VA, clientes: { ids: [c(1), c(9), c(3)] } }, vinculos, hoje);
    expect(r.encerrar.map((x) => x.cliente_id)).toEqual([c(1)]);
    expect(r.criar).toEqual([]);
    expect(r.ignorados).toEqual([{ cliente_id: c(9), motivo: 'fora_da_carteira' }, { cliente_id: c(3), motivo: 'carteira_do_erp' }]);
  });
  it('RN-CORE-86: cliente fora do escopo de quem opera é ignorado como fora_do_escopo, sem revelar', () => {
    const r = planoDaOperacao(transferir(VA, VB), vinculos, hoje, { clientesNoEscopo: new Set([c(1)]) });
    expect(r.encerrar.map((x) => x.cliente_id)).toEqual([c(1)]);
    expect(r.ignorados.map((x) => x.motivo)).toEqual(['fora_do_escopo', 'fora_do_escopo']);
  });
  it('RN-CORE-86: a prévia e a gravação usam o mesmo plano (função pura, mesma entrada, mesma saída)', () => {
    expect(planoDaOperacao(transferir(VA, VB), vinculos, hoje)).toEqual(planoDaOperacao(transferir(VA, VB), vinculos, hoje));
  });
});

describe('RN-CORE-87: histórico da carteira', () => {
  const hoje = '2026-11-30';
  const ctx = { operacao_id: OP, operacao: 'transferir' as const, origem: 'bko' as const, autor_id: ADM, motivo: 'Férias', papel: 'vendedor' as const, ocorrido_em: '2026-11-30T20:00:00.000Z' };
  it('RN-CORE-87: transferir A para B em 2 clientes grava 4 movimentos (2 saiu de A, 2 entrou de B) com o mesmo operacao_id', () => {
    const plano = planoDaOperacao(transferir(VA, VB), [vig(1, VA), vig(2, VA)], hoje);
    const m = movimentosDoPlano(plano, ctx);
    expect(m).toHaveLength(4);
    expect(m.filter((x) => x.efeito === 'saiu' && x.usuario_id === VA)).toHaveLength(2);
    expect(m.filter((x) => x.efeito === 'entrou' && x.usuario_id === VB)).toHaveLength(2);
    expect(new Set(m.map((x) => x.operacao_id))).toEqual(new Set([OP]));
    expect(m[0]).toMatchObject({ origem: 'bko', autor_id: ADM, motivo: 'Férias', papel: 'vendedor' });
  });
  it('RN-CORE-87: a carga do ERP que troca o vendedor grava saiu do antigo e entrou do novo, origem erp, sem autor', () => {
    const plano = { encerrar: [{ vinculo_id: id(1), cliente_id: c(1), usuario_id: VA, fim: hoje }], criar: [{ cliente_id: c(1), usuario_id: VB, papel: 'vendedor' as const, inicio: hoje, frequencia_semanas: null, dia_semana: null }], ignorados: [] };
    const m = movimentosDoPlano(plano, { ...ctx, operacao: 'erp', origem: 'erp', autor_id: null, motivo: null });
    expect(m.map((x) => [x.efeito, x.usuario_id, x.origem, x.autor_id, x.operacao])).toEqual([['saiu', VA, 'erp', null, 'erp'], ['entrou', VB, 'erp', null, 'erp']]);
  });
  it('RN-CORE-87: o PUT de um vínculo que já existe, só com frequência nova, não grava movimento', () => {
    expect(movimentosDoPlano(planoDeVincular(vig(1, VA), { cliente_id: c(1), usuario_id: VA, papel: 'vendedor', inicio: hoje, frequencia_semanas: 1, dia_semana: 2 }), { ...ctx, operacao: 'vincular' })).toEqual([]);
  });
  it('RN-CORE-87: o PUT de um vínculo novo grava 1 entrou; o DELETE grava 1 saiu', () => {
    const novo = movimentosDoPlano(planoDeVincular(null, { cliente_id: c(1), usuario_id: VA, papel: 'vendedor', inicio: hoje, frequencia_semanas: 1, dia_semana: 2 }), { ...ctx, operacao: 'vincular' });
    expect(novo.map((x) => x.efeito)).toEqual(['entrou']);
    const fim = movimentosDoPlano(planoDeDesvincular(vig(1, VA), hoje), { ...ctx, operacao: 'desvincular' });
    expect(fim.map((x) => [x.efeito, x.usuario_id])).toEqual([['saiu', VA]]);
  });
});
