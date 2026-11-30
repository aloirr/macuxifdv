import { describe, expect, it } from 'vitest';
import {
  errosDoSuperior,
  estadoDoLoginComAcesso,
  fotografiaDaHierarquia,
  gerenteHerdado,
  podeLigarAcesso,
  podeTirarAcesso,
  superiorDoPedidoAntigo,
  usuariosVisiveis,
  type PessoaHierarquia,
} from './hierarquia-superior';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G = id(1), G2 = id(2), S = id(3), S2 = id(4), V = id(5), P = id(6), ADM = id(7), V2 = id(8);
const p = (i: string, cargo: PessoaHierarquia['cargo'], superior_id: string | null = null, extra: Partial<PessoaHierarquia> = {}): PessoaHierarquia => ({
  id: i, cargo, superior_id, ativo: true, acessa_sistema: true, ...extra,
});
const base: PessoaHierarquia[] = [p(G, 'gerente'), p(G2, 'gerente'), p(S, 'supervisor', G), p(S2, 'supervisor', G2), p(V, 'vendedor', S), p(P, 'promotor', G), p(ADM, 'administrativo')];
const erros = (cargo: PessoaHierarquia['cargo'], superior: string | null, pessoas = base, acessa = true, subs: PessoaHierarquia[] = [], uid = id(99)) =>
  errosDoSuperior({ id: uid, cargo, acessa_sistema: acessa }, superior, pessoas, subs);

describe('RN-CORE-83: superior imediato', () => {
  it('RN-CORE-83: vendedor aceita supervisor e, pela premissa Q1, gerente; recusa promotor e vendedor', () => {
    expect(erros('vendedor', S)).toEqual([]);
    expect(erros('vendedor', G)).toEqual([]);
    expect(erros('vendedor', P)).toEqual(['SUPERIOR_CARGO']);
    expect(erros('vendedor', V)).toEqual(['SUPERIOR_CARGO']);
  });
  it('RN-CORE-83: promotor com gerente ou supervisor; supervisor só com gerente; gerente só com gerente', () => {
    expect(erros('promotor', G)).toEqual([]);
    expect(erros('promotor', S)).toEqual([]);
    expect(erros('supervisor', G)).toEqual([]);
    expect(erros('supervisor', S2)).toEqual(['SUPERIOR_CARGO']);
    expect(erros('gerente', null)).toEqual([]);
    expect(erros('gerente', G)).toEqual([]);
    expect(erros('gerente', S)).toEqual(['SUPERIOR_CARGO']);
  });
  it('RN-CORE-83: administrativo com administrativo ou gerente; com vendedor, não', () => {
    expect(erros('administrativo', ADM, [...base, p(id(50), 'administrativo')])).toEqual([]);
    expect(erros('administrativo', V)).toEqual(['SUPERIOR_CARGO']);
  });
  it('RN-CORE-83: o próprio, inativo, apagado ou de outro tenant (fora da lista) é SUPERIOR_INVALIDO', () => {
    expect(erros('vendedor', id(99))).toEqual(['SUPERIOR_INVALIDO']);
    expect(erros('vendedor', S, base.map((x) => (x.id === S ? { ...x, ativo: false } : x)))).toEqual(['SUPERIOR_INVALIDO']);
    expect(erros('vendedor', id(77))).toEqual(['SUPERIOR_INVALIDO']);
  });
  it('RN-CORE-83: ciclo direto e em três níveis é SUPERIOR_CICLO', () => {
    const pessoas = [p(G, 'gerente', G2), p(G2, 'gerente')];
    expect(errosDoSuperior({ id: G2, cargo: 'gerente', acessa_sistema: true }, G, pessoas, [pessoas[0]!])).toContain('SUPERIOR_CICLO');
    const tres = [p(id(21), 'gerente', id(22)), p(id(22), 'gerente', id(23)), p(id(23), 'gerente')];
    expect(errosDoSuperior({ id: id(23), cargo: 'gerente', acessa_sistema: true }, id(21), tres, [tres[1]!])).toContain('SUPERIOR_CICLO');
  });
  it('RN-CORE-83 caso 11: cadeia que atinge o teto de 10 níveis é SUPERIOR_CICLO, nunca erro', () => {
    const longa = Array.from({ length: 14 }, (_, i) => p(id(100 + i), 'gerente', i < 13 ? id(101 + i) : null));
    expect(errosDoSuperior({ id: id(200), cargo: 'gerente', acessa_sistema: true }, id(100), longa, [])).toContain('SUPERIOR_CICLO');
    const curta = longa.slice(8);
    expect(errosDoSuperior({ id: id(200), cargo: 'gerente', acessa_sistema: true }, id(108), curta, [])).not.toContain('SUPERIOR_CICLO');
  });
  it('RN-CORE-83: vendedor, promotor e supervisor com acesso exigem superior; sem acesso, não; gerente e administrativo, nunca', () => {
    expect(erros('vendedor', null)).toEqual(['SUPERIOR_OBRIGATORIO']);
    expect(erros('promotor', null)).toEqual(['SUPERIOR_OBRIGATORIO']);
    expect(erros('supervisor', null)).toEqual(['SUPERIOR_OBRIGATORIO']);
    expect(erros('vendedor', null, base, false)).toEqual([]);
    expect(erros('gerente', null)).toEqual([]);
    expect(erros('administrativo', null)).toEqual([]);
  });
  it('RN-CORE-83: trocar o cargo de quem tem subordinados vivos só vale se o novo cargo ainda é aceito por todos', () => {
    const subs = [p(id(31), 'vendedor', S), p(id(32), 'vendedor', S), p(id(33), 'vendedor', S)];
    expect(errosDoSuperior({ id: S, cargo: 'promotor', acessa_sistema: true }, G, base, subs)).toContain('SUPERIOR_COM_SUBORDINADOS');
    expect(errosDoSuperior({ id: S, cargo: 'supervisor', acessa_sistema: true }, G, base, subs)).toEqual([]);
    // Q1: o gerente também é aceito como superior de vendedor, então o supervisor pode virar gerente.
    expect(errosDoSuperior({ id: S, cargo: 'gerente', acessa_sistema: true }, null, base, subs)).toEqual([]);
  });
  it('RN-CORE-83: gerente com supervisores que vira administrativo é SUPERIOR_COM_SUBORDINADOS', () => {
    expect(errosDoSuperior({ id: G, cargo: 'administrativo', acessa_sistema: true }, null, base, [p(S, 'supervisor', G)])).toContain('SUPERIOR_COM_SUBORDINADOS');
  });
  it('RN-CORE-83: traduz o pedido antigo (supervisor_id / gerente_id) para o superior', () => {
    expect(superiorDoPedidoAntigo('vendedor', { supervisor_id: S, gerente_id: G }, base)).toEqual({ superior_id: S });
    expect(superiorDoPedidoAntigo('supervisor', { supervisor_id: null, gerente_id: G }, base)).toEqual({ superior_id: G });
    expect(superiorDoPedidoAntigo('promotor', { supervisor_id: S, gerente_id: G }, base)).toEqual({ superior_id: S });
    expect(superiorDoPedidoAntigo('promotor', { supervisor_id: S, gerente_id: G2 }, base)).toEqual({ superior_id: S, erro: 'SUPERIOR_CARGO' });
    expect(superiorDoPedidoAntigo('vendedor', { supervisor_id: null, gerente_id: G }, base)).toEqual({ superior_id: G });
    expect(superiorDoPedidoAntigo('vendedor', { supervisor_id: null, gerente_id: null }, base)).toEqual({ superior_id: null });
  });
});

describe('RN-CORE-84: gerente herdado', () => {
  it('RN-CORE-84: sobe pelos superiores até o primeiro gerente (vendedor, promotor, supervisor)', () => {
    expect(gerenteHerdado(V, base)).toBe(G);
    expect(gerenteHerdado(P, base)).toBe(G);
    expect(gerenteHerdado(S, base)).toBe(G);
  });
  it('RN-CORE-84: gerente com gerente acima herda o de cima; sem superior, nulo', () => {
    expect(gerenteHerdado(G, [...base.filter((x) => x.id !== G), p(G, 'gerente', G2)])).toBe(G2);
    expect(gerenteHerdado(G, base)).toBeNull();
  });
  it('RN-CORE-84: Q1, vendedor direto do gerente herda o próprio superior', () => {
    expect(gerenteHerdado(V2, [...base, p(V2, 'vendedor', G)])).toBe(G);
  });
  it('RN-CORE-84: sem superior ou com cadeia sem gerente, nulo', () => {
    expect(gerenteHerdado(V2, [...base, p(V2, 'vendedor')])).toBeNull();
    expect(gerenteHerdado(V2, [...base, p(id(40), 'supervisor'), p(V2, 'vendedor', id(40))])).toBeNull();
  });
  it('RN-CORE-84: trocar o superior do supervisor muda o herdado do vendedor sem gravar nada nele', () => {
    const depois = base.map((x) => (x.id === S ? { ...x, superior_id: G2 } : x));
    expect(gerenteHerdado(V, depois)).toBe(G2);
  });
  it('RN-CORE-84: ciclo ou cadeia com mais de 10 níveis devolve nulo, sem laço infinito', () => {
    expect(gerenteHerdado(id(61), [p(id(61), 'vendedor', id(62)), p(id(62), 'supervisor', id(61))])).toBeNull();
    const cadeia = Array.from({ length: 12 }, (_, i) => p(id(100 + i), 'supervisor', id(101 + i)));
    cadeia.push(p(id(112), 'gerente'));
    expect(gerenteHerdado(id(100), cadeia)).toBeNull();
  });
  it('RN-CORE-84: superior inativo no meio da cadeia não corta a cadeia', () => {
    expect(gerenteHerdado(V, base.map((x) => (x.id === S ? { ...x, ativo: false } : x)))).toBe(G);
  });
});

describe('RN-CORE-85: acessa o sistema', () => {
  const vaga = { contratadas: { vendedor: 5 }, emUso: { vendedor: 2 }, paga: true, testeAte: null } as never;
  const cheia = { contratadas: { vendedor: 2 }, emUso: { vendedor: 2 }, paga: true, testeAte: null } as never;
  const u = { ativo: true, email: 'ana@empresa.com.br', cargo: 'vendedor' as const, superior_id: S, bases: ['vendedor'] as never, modulos: [] as never };
  it('RN-CORE-85: liga com usuário ativo, e-mail real, superior e vaga', () => {
    expect(podeLigarAcesso(u, vaga, '2026-11-30')).toEqual({ pode: true });
  });
  it('RN-CORE-85: sem vaga, e-mail provisório, sem superior e inativo recusam com o código certo', () => {
    expect(podeLigarAcesso(u, cheia, '2026-11-30')).toMatchObject({ pode: false, codigo: 'LICENCAS_ESGOTADAS' });
    expect(podeLigarAcesso({ ...u, email: 'x@sem-email.invalid' }, vaga, '2026-11-30')).toMatchObject({ pode: false, codigo: 'ACESSO_SEM_EMAIL' });
    expect(podeLigarAcesso({ ...u, superior_id: null }, vaga, '2026-11-30')).toMatchObject({ pode: false, codigo: 'SUPERIOR_OBRIGATORIO' });
    expect(podeLigarAcesso({ ...u, ativo: false }, vaga, '2026-11-30')).toMatchObject({ pode: false, codigo: 'USUARIO_INATIVO' });
  });
  it('RN-CORE-85: teste vencido recusa; empresa sem assinatura (legado) pode', () => {
    expect(podeLigarAcesso(u, { contratadas: { vendedor: 5 }, emUso: { vendedor: 0 }, paga: false, testeAte: '2026-11-01' } as never, '2026-11-30')).toMatchObject({ pode: false, codigo: 'TESTE_VENCIDO' });
    expect(podeLigarAcesso(u, { contratadas: null, emUso: { vendedor: 0 }, paga: false, testeAte: null } as never, '2026-11-30')).toEqual({ pode: true });
  });
  it('RN-CORE-85: gerente sem superior liga o acesso (superior opcional)', () => {
    expect(podeLigarAcesso({ ...u, cargo: 'gerente', superior_id: null, bases: ['gerente'] as never }, { contratadas: null, emUso: {}, paga: false, testeAte: null } as never, '2026-11-30')).toEqual({ pode: true });
  });
  it('RN-CORE-85: tirar o acesso do último admin é ULTIMO_ADMIN; de um vendedor é permitido e derruba as sessões', () => {
    expect(podeTirarAcesso({ admin: true, outrosAdminsComAcesso: 0 })).toMatchObject({ pode: false, codigo: 'ULTIMO_ADMIN' });
    expect(podeTirarAcesso({ admin: true, outrosAdminsComAcesso: 1 })).toEqual({ pode: true, revogar_sessoes: true });
    expect(podeTirarAcesso({ admin: false, outrosAdminsComAcesso: 0 })).toEqual({ pode: true, revogar_sessoes: true });
  });
  it('RN-CORE-85: sem acesso é um estado de login, e o inativo tem precedência', () => {
    const e = { bloqueadoEm: null, bloqueioAte: null, agora: new Date() };
    expect(estadoDoLoginComAcesso({ ativo: true, acessaSistema: false, ...e })).toBe('sem_acesso');
    expect(estadoDoLoginComAcesso({ ativo: false, acessaSistema: false, ...e })).toBe('inativo');
    expect(estadoDoLoginComAcesso({ ativo: true, acessaSistema: true, ...e })).toBe('ok');
  });
});

describe('RN-CORE-88: fotografia da hierarquia', () => {
  it('RN-CORE-88: vendedor, promotor, supervisor e gerente guardam supervisor e gerente do momento', () => {
    expect(fotografiaDaHierarquia(V, base)).toEqual({ supervisor_id: S, gerente_id: G });
    expect(fotografiaDaHierarquia(P, base)).toEqual({ supervisor_id: null, gerente_id: G });
    expect(fotografiaDaHierarquia(S, base)).toEqual({ supervisor_id: S, gerente_id: G });
    expect(fotografiaDaHierarquia(G, base)).toEqual({ supervisor_id: null, gerente_id: G });
  });
  it('RN-CORE-88: vendedor sem superior e usuário inexistente dão tudo nulo; Q1 vendedor do gerente: supervisor vazio', () => {
    expect(fotografiaDaHierarquia(V2, [...base, p(V2, 'vendedor')])).toEqual({ supervisor_id: null, gerente_id: null });
    expect(fotografiaDaHierarquia(id(88), base)).toEqual({ supervisor_id: null, gerente_id: null });
    expect(fotografiaDaHierarquia(V2, [...base, p(V2, 'vendedor', G)])).toEqual({ supervisor_id: null, gerente_id: G });
  });
  it('RN-CORE-88: a fotografia é um valor: trocar o supervisor depois não altera a que já foi tirada', () => {
    const antes = fotografiaDaHierarquia(V, base);
    fotografiaDaHierarquia(V, base.map((x) => (x.id === V ? { ...x, superior_id: S2 } : x)));
    expect(antes).toEqual({ supervisor_id: S, gerente_id: G });
  });
});

describe('RN-CORE-89: escopo de leitura pela equipe', () => {
  const ids = (s: ReadonlySet<string>) => [...s].sort();
  const arvore = [...base, p(V2, 'vendedor', S2)];
  it('RN-CORE-89: o gerente vê a equipe dele, diretos e indiretos, e ele mesmo; não vê a de outro gerente', () => {
    expect(ids(usuariosVisiveis({ id: G, cargo: 'gerente', admin: false }, arvore) as Set<string>)).toEqual([G, S, V, P].sort());
    expect(usuariosVisiveis({ id: G, cargo: 'gerente', admin: false }, arvore)).not.toContain(V2);
  });
  it('RN-CORE-89: o supervisor vê os vendedores dele (e ele mesmo), não os de outro supervisor', () => {
    expect(ids(usuariosVisiveis({ id: S, cargo: 'supervisor', admin: false }, arvore) as Set<string>)).toEqual([S, V].sort());
  });
  it('RN-CORE-89: o administrador vê tudo (o tenant inteiro)', () => {
    expect(usuariosVisiveis({ id: ADM, cargo: 'administrativo', admin: true }, arvore)).toBe('tenant');
  });
  it('RN-CORE-89: vendedor, promotor e administrativo sem perfil admin veem só a si', () => {
    expect(ids(usuariosVisiveis({ id: V, cargo: 'vendedor', admin: false }, arvore) as Set<string>)).toEqual([V]);
    expect(ids(usuariosVisiveis({ id: ADM, cargo: 'administrativo', admin: false }, arvore) as Set<string>)).toEqual([ADM]);
  });
  it('RN-CORE-89: cadeia com ciclo termina; subordinado inativo continua visível', () => {
    const ciclo = [p(id(71), 'gerente', id(72)), p(id(72), 'gerente', id(71))];
    expect(ids(usuariosVisiveis({ id: id(71), cargo: 'gerente', admin: false }, ciclo) as Set<string>)).toEqual([id(71), id(72)].sort());
    expect(usuariosVisiveis({ id: S, cargo: 'supervisor', admin: false }, base.map((x) => (x.id === V ? { ...x, ativo: false } : x)))).toContain(V);
  });
});
