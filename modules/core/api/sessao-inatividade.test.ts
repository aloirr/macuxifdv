/**
 * RN-CORE-82 (ADR 0079; T-0211): a sessão do BKO (canal `web`) expira por inatividade (60 min) e por teto (12 h); os apps Campo e
 * Gestão (canal `app`) não mudam. O relógio é o `agora` do `autenticar` e do contexto público; o acesso é assinado direto no
 * instante do teste (o acesso real dura 15 min).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CABECALHO_USO, ErroHttpModulo } from '@macuxi/platform-sdk';
import { CODIGOS_AUTH, LoginSenhaRequestSchema, MENSAGEM_SESSAO_INATIVA, MENSAGEM_SESSAO_TETO, SessaoAtividadeSchema } from '../contracts';
import { criarAutenticacao } from './autenticacao';
import { bancoDeTeste, contextoPublico, estadoInicial, fabricaEmMemoria, SEGREDO, senhasDeTeste, TENANT_A, TENANT_B, type EstadoMemoria } from './apoio-teste';
import { assinarAcesso, verificarJwtAcesso } from './seguranca';

const MIN = 60_000;
let t0 = new Date('2026-11-30T12:00:00Z');
let agora = t0;
const relogio = () => agora;
/** Instante do teste: `min` minutos depois do login. */
const em = (min: number) => new Date(t0.getTime() + min * MIN);
const irPara = (min: number) => {
  agora = em(min);
};

let e: EstadoMemoria;
let auth: ReturnType<typeof criarAutenticacao>;
const { banco } = bancoDeTeste();

const ADMIN_A = 'admin@exemplo.com.br';
const ADMIN_B = 'admin.beta@exemplo.com.br';
/** Sem `email`, entra o administrador da empresa A (só o perfil que usa o backoffice entra com `app: 'web'`); os testes do app mandam o vendedor. */
const login = (corpo: Record<string, unknown> = {}) =>
  auth.login(contextoPublico(LoginSenhaRequestSchema.parse({ email: ADMIN_A, senha: 'Teste@1234', app: 'web', ...corpo }), banco, relogio));
const refresh = (token: string) => auth.refresh(contextoPublico({ refresh_token: token }, banco, relogio));
const continuar = (acesso: string) => ({ ...contextoPublico({}, banco, relogio), cabecalhos: { authorization: `Bearer ${acesso}` } });

async function falha(p: Promise<unknown>): Promise<ErroHttpModulo> {
  try {
    await p;
  } catch (x) {
    expect(x).toBeInstanceOf(ErroHttpModulo);
    return x as ErroHttpModulo;
  }
  throw new Error('deveria ter falhado');
}

/** Assina um acesso de 15 min do BKO no instante `min`, com a família do login (o acesso real não dura as 12 h dos testes). */
function acessoEm(sessao: { access_token: string }, min: number): string {
  const c = verificarJwtAcesso(sessao.access_token, t0, SEGREDO)!;
  return assinarAcesso({ sub: c.sub, tid: c.tid, perfil: c.perfil, sv: c.sv ?? 0, fid: c.fid ?? null }, em(min), em(min + 15), SEGREDO);
}
const autenticarEm = (sessao: { access_token: string }, min: number, comUso = false) =>
  auth.autenticar({ authorization: `Bearer ${acessoEm(sessao, min)}`, ...(comUso ? { [CABECALHO_USO]: '1' } : {}) }, banco, em(min));

beforeEach(async () => {
  t0 = new Date('2026-11-30T12:00:00Z');
  agora = t0;
  e = await estadoInicial();
  const vend = e.usuarios.get('u-vend')!;
  e.usuarios.set('u-adm', { ...vend, id: '0b000000-0000-4000-8000-0000000000a1', nome: 'Ana Admin', email: ADMIN_A, perfil: 'admin' });
  e.usuarios.set('u-adm-b', { ...vend, id: '0b000000-0000-4000-8000-0000000000b1', tenant_id: TENANT_B, nome: 'Beto Admin', email: ADMIN_B, perfil: 'admin' });
  auth = criarAutenticacao({ segredo: () => SEGREDO, repos: fabricaEmMemoria(e), senhas: senhasDeTeste() });
});

describe('RN-CORE-82: o login do BKO abre a sessão no canal web', () => {
  it('RN-CORE-82: login com app web grava canal web, início = último uso = agora, fid no acesso e as duas expirações na resposta', async () => {
    const r = await login();
    expect(e.sessoes).toHaveLength(1);
    expect(e.sessoes[0]).toMatchObject({ canal: 'web', iniciada_em: t0, ultimo_uso_em: t0 });
    const claims = verificarJwtAcesso(r.access_token, t0, SEGREDO)!;
    expect(claims.fid).toBe(e.sessoes[0]!.familia_id);
    expect(r).toMatchObject({ expira_inatividade_em: '2026-11-30T13:00:00.000Z', expira_teto_em: '2026-12-01T00:00:00.000Z' });
  });

  it('RN-CORE-82: "Crie sua senha" com app web também abre a família no canal web', async () => {
    e.usuarios.get('u-adm')!.trocar_senha = true;
    const r = await auth.trocarSenha(contextoPublico({ email: ADMIN_A, senha_atual: 'Teste@1234', senha_nova: 'Nova#Senha2026x', app: 'web' }, banco, relogio) as never);
    if ('destino' in r) throw new Error('Esperado resposta de tenant');
    expect(e.sessoes.at(-1)).toMatchObject({ canal: 'web', iniciada_em: t0 });
    expect(verificarJwtAcesso(r.access_token, t0, SEGREDO)?.fid).toBe(e.sessoes.at(-1)!.familia_id);
  });
});

describe('RN-CORE-82: inatividade de 60 min no BKO (autenticar)', () => {
  it('RN-CORE-82: 59 min sem uso passa', async () => {
    const r = await login();
    expect(await autenticarEm(r, 59)).toMatchObject({ tenant_id: TENANT_A });
  });

  it('RN-CORE-82: 61 min sem uso é recusado com 401 SESSAO_INATIVA, a família é encerrada e o refresh dela morre', async () => {
    const r = await login();
    const x = await falha(autenticarEm(r, 61, true));
    expect(x.status).toBe(401);
    expect(x.codigo).toBe(CODIGOS_AUTH.sessaoInativa);
    expect(x.message).toBe(MENSAGEM_SESSAO_INATIVA);
    expect(e.sessoes.every((s) => s.revogado_em)).toBe(true);
    irPara(62);
    expect((await falha(refresh(r.refresh_token))).codigo).toBe(CODIGOS_AUTH.sessao);
  });

  it('RN-CORE-82: a requisição sem x-macuxi-uso também é conferida (recusada quando inativa)', async () => {
    const r = await login();
    expect((await falha(autenticarEm(r, 61, false))).codigo).toBe(CODIGOS_AUTH.sessaoInativa);
  });

  it('RN-CORE-82: o uso (x-macuxi-uso: 1) adia a inatividade a partir da última marca', async () => {
    const r = await login();
    await autenticarEm(r, 50, true); // marca: último uso = 50 min
    expect(await autenticarEm(r, 100)).toMatchObject({ tenant_id: TENANT_A }); // 50 min depois da marca
    expect((await falha(autenticarEm(r, 111))).codigo).toBe(CODIGOS_AUTH.sessaoInativa); // 61 min depois da marca
  });

  it('RN-CORE-82: sem o cabeçalho a requisição não conta como uso (consulta automática não mantém a sessão viva)', async () => {
    const r = await login();
    await autenticarEm(r, 50, false);
    await autenticarEm(r, 55, false);
    expect(e.marcasDeUso).toEqual([]);
    expect((await falha(autenticarEm(r, 61, false))).codigo).toBe(CODIGOS_AUTH.sessaoInativa);
  });

  it('RN-CORE-82: o uso grava no máximo uma vez por minuto', async () => {
    const r = await login();
    const seg = (s: number) => new Date(t0.getTime() + s * 1000);
    const usar = (s: number) => auth.autenticar({ authorization: `Bearer ${acessoEm(r, 0)}`, [CABECALHO_USO]: '1' }, banco, seg(s));
    await usar(10);
    await usar(59);
    expect(e.marcasDeUso).toHaveLength(0); // menos de 1 min desde a marca do login
    await usar(60);
    expect(e.marcasDeUso).toHaveLength(1);
    await usar(90);
    await usar(119);
    expect(e.marcasDeUso).toHaveLength(1); // menos de 1 min desde a última marca (60 s)
    await usar(120);
    expect(e.marcasDeUso).toHaveLength(2);
  });

  it('RN-CORE-82: a resposta do autenticar traz as duas expirações (a API as põe nos cabeçalhos x-macuxi-expira-*)', async () => {
    const r = await login();
    const quem = await autenticarEm(r, 10, true);
    expect(quem?.sessao_web).toEqual({ expira_inatividade_em: '2026-11-30T13:10:00.000Z', expira_teto_em: '2026-12-01T00:00:00.000Z' });
  });
});

describe('RN-CORE-82: teto de 12 h no BKO', () => {
  it('RN-CORE-82: 12 h desde o login recusa com 401 SESSAO_TETO mesmo com uso há um minuto; 11 h 59 min passa', async () => {
    const r = await login();
    for (let m = 50; m < 12 * 60 - 1; m += 50) await autenticarEm(r, m, true); // uso contínuo, sem nunca passar de 60 min
    await autenticarEm(r, 12 * 60 - 2, true);
    expect(await autenticarEm(r, 12 * 60 - 1, true)).toMatchObject({ tenant_id: TENANT_A });
    const x = await falha(autenticarEm(r, 12 * 60, true));
    expect(x.status).toBe(401);
    expect(x.codigo).toBe(CODIGOS_AUTH.sessaoTeto);
    expect(x.message).toBe(MENSAGEM_SESSAO_TETO);
    expect(e.sessoes.every((s) => s.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: o teto vem antes da inatividade (13 h sem uso responde SESSAO_TETO)', async () => {
    const r = await login();
    expect((await falha(autenticarEm(r, 13 * 60))).codigo).toBe(CODIGOS_AUTH.sessaoTeto);
  });
});

describe('RN-CORE-82: o refresh do BKO confere e não conta como uso', () => {
  it('RN-CORE-82: o refresh não renova o último uso: a linha nova herda início e último uso, e 61 min depois do login a sessão cai', async () => {
    const r = await login();
    irPara(30);
    const n = await refresh(r.refresh_token);
    expect(e.sessoes).toHaveLength(2);
    expect(e.sessoes[1]).toMatchObject({ canal: 'web', iniciada_em: t0, ultimo_uso_em: t0, familia_id: e.sessoes[0]!.familia_id });
    expect(verificarJwtAcesso(n.access_token, agora, SEGREDO)?.fid).toBe(e.sessoes[0]!.familia_id);
    expect(n).toMatchObject({ expira_inatividade_em: '2026-11-30T13:00:00.000Z', expira_teto_em: '2026-12-01T00:00:00.000Z' });
    expect(e.marcasDeUso).toEqual([]);
    expect((await falha(autenticarEm(r, 61, true))).codigo).toBe(CODIGOS_AUTH.sessaoInativa);
  });

  it('RN-CORE-82: corrida Continuar + refresh: o uso marcado só na linha já rotacionada não se perde (maior da família)', async () => {
    const r = await login();
    irPara(30);
    const n = await refresh(r.refresh_token); // a rotação cria a linha viva com o último uso antigo (t0)
    const marca = new Date(t0.getTime() + 50 * 60_000);
    e.sessoes[0]!.ultimo_uso_em = marca; // o "Continuar" gravou na linha que a rotação já consumiu
    irPara(100); // 50 min depois da marca, 100 min depois do último uso da linha viva
    const m = await refresh(n.refresh_token!);
    expect(m.refresh_token).toBeTruthy();
    expect(e.sessoes[2]!.ultimo_uso_em!.getTime()).toBe(marca.getTime());
  });

  it('RN-CORE-82: refresh depois de 61 min sem uso responde 401 SESSAO_INATIVA (não SESSAO_INVALIDA) e encerra a família', async () => {
    const r = await login();
    irPara(61);
    const x = await falha(refresh(r.refresh_token));
    expect(x.status).toBe(401);
    expect(x.codigo).toBe(CODIGOS_AUTH.sessaoInativa);
    expect(e.sessoes.every((s) => s.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: refresh em 12 h desde o login responde 401 SESSAO_TETO mesmo com uso recente', async () => {
    const r = await login();
    for (let m = 50; m < 12 * 60; m += 50) await autenticarEm(r, m, true);
    await autenticarEm(r, 11 * 60 + 55, true);
    irPara(12 * 60);
    expect((await falha(refresh(r.refresh_token))).codigo).toBe(CODIGOS_AUTH.sessaoTeto);
  });

  it('RN-CORE-82: o uso marcado depois do refresh vale para a linha nova (a família inteira é marcada)', async () => {
    const r = await login();
    irPara(30);
    const n = await refresh(r.refresh_token);
    await autenticarEm(n, 40, true);
    irPara(95);
    expect((await refresh(n.refresh_token)).access_token).toBeTruthy(); // 55 min desde a marca de 40 min
  });
});

describe('RN-CORE-82: "Continuar" (POST /v1/auth/continuar)', () => {
  it('RN-CORE-82: conta como uso na hora (sem esperar 1 min) e devolve as duas expirações', async () => {
    const r = await login();
    irPara(58);
    const x = SessaoAtividadeSchema.parse(await auth.continuar(continuar(acessoEm(r, 58)) as never));
    expect(x).toEqual({ expira_inatividade_em: '2026-11-30T13:58:00.000Z', expira_teto_em: '2026-12-01T00:00:00.000Z' });
    expect(await autenticarEm(r, 100)).toMatchObject({ tenant_id: TENANT_A }); // 42 min depois do "Continuar"
  });

  it('RN-CORE-82: depois de 61 min sem uso responde 401 SESSAO_INATIVA; no teto, SESSAO_TETO (sem "Continuar")', async () => {
    const r = await login();
    irPara(61);
    expect((await falha(auth.continuar(continuar(acessoEm(r, 61)) as never))).codigo).toBe(CODIGOS_AUTH.sessaoInativa);
    const r2 = await login();
    irPara(61 + 12 * 60);
    expect((await falha(auth.continuar(continuar(acessoEm(r2, 61 + 12 * 60)) as never))).codigo).toBe(CODIGOS_AUTH.sessaoTeto);
  });

  it('RN-CORE-82: acesso do app (canal app) ou sem token não serve ao "Continuar": 401 SESSAO_INVALIDA', async () => {
    const app = await login({ email: 'vendedor@exemplo.com.br', app: 'campo' });
    expect((await falha(auth.continuar(continuar(app.access_token) as never))).codigo).toBe(CODIGOS_AUTH.sessao);
    expect((await falha(auth.continuar(contextoPublico({}, banco, relogio) as never))).codigo).toBe(CODIGOS_AUTH.sessao);
  });
});

describe('RN-CORE-82: os apps Campo e Gestão não expiram por inatividade (ADR 0079 D6)', () => {
  it.each(['campo', undefined] as const)('RN-CORE-82: sessão do app (%s) com 2 h sem uso e 13 h de idade continua autenticando e renovando', async (appId) => {
    const r = await login({ email: 'vendedor@exemplo.com.br', app: appId });
    expect(e.sessoes[0]!.canal ?? 'app').toBe('app');
    const claims = verificarJwtAcesso(r.access_token, t0, SEGREDO)!;
    expect(claims.fid).toBe(e.sessoes[0]!.familia_id);
    expect(Object.keys(claims).sort()).toEqual(['exp', 'fid', 'iat', 'perfil', 'sub', 'sv', 'tid']);
    expect(r).not.toHaveProperty('expira_inatividade_em');
    // 2 h sem uso: o refresh renova e o acesso novo vale
    irPara(120);
    const n = await refresh(r.refresh_token);
    expect(n).not.toHaveProperty('expira_teto_em');
    expect(await auth.autenticar({ authorization: `Bearer ${n.access_token}`, [CABECALHO_USO]: '1' }, banco, agora)).toMatchObject({ tenant_id: TENANT_A });
    // 13 h de idade, sem uso desde o login
    irPara(13 * 60);
    const n2 = await refresh(n.refresh_token);
    const quem = await auth.autenticar({ authorization: `Bearer ${n2.access_token}` }, banco, agora);
    expect(quem).toMatchObject({ tenant_id: TENANT_A });
    expect(quem).not.toHaveProperty('sessao_web');
    // nada foi lido nem gravado do canal web
    expect(e.marcasDeUso).toEqual([]);
    expect(e.sessoes.every((s) => !s.revogado_em)).toBe(true);
  });
});

describe('RN-CORE-82: multi-tenant (a sessão de um tenant não mexe na do outro)', () => {
  it('RN-CORE-82: a sessão inativa de um tenant não encerra nem marca a de outro', async () => {
    const a = await login();
    const b = await login({ email: ADMIN_B });
    expect(verificarJwtAcesso(b.access_token, t0, SEGREDO)!.tid).toBe(TENANT_B);
    await autenticarEm(b, 30, true);
    expect((await falha(autenticarEm(a, 61))).codigo).toBe(CODIGOS_AUTH.sessaoInativa);
    const doA = e.sessoes.filter((s) => s.tenant_id === TENANT_A);
    const doB = e.sessoes.filter((s) => s.tenant_id === TENANT_B);
    expect(doA.every((s) => s.revogado_em)).toBe(true);
    expect(doB.every((s) => !s.revogado_em)).toBe(true);
    expect(await autenticarEm(b, 70)).toMatchObject({ tenant_id: TENANT_B }); // 40 min depois da marca de 30 min
  });

  it('RN-CORE-82: acesso com o tid de um tenant e o fid de outro não acha a família (RLS) e é recusado sem encerrar a do dono', async () => {
    const a = await login();
    const b = await login({ email: ADMIN_B });
    const ca = verificarJwtAcesso(a.access_token, t0, SEGREDO)!;
    const cb = verificarJwtAcesso(b.access_token, t0, SEGREDO)!;
    const forjado = assinarAcesso({ sub: cb.sub, tid: cb.tid, perfil: cb.perfil, sv: 0, fid: ca.fid ?? null }, t0, em(15), SEGREDO);
    expect(await auth.autenticar({ authorization: `Bearer ${forjado}`, [CABECALHO_USO]: '1' }, banco, t0)).toBeNull();
    expect(e.sessoes.filter((s) => s.tenant_id === TENANT_A).every((s) => !s.revogado_em)).toBe(true);
  });

  it('RN-CORE-82: depois do logout o acesso de 15 min do BKO deixa de valer (família sem linha viva)', async () => {
    const r = await login();
    await auth.logout(contextoPublico({ refresh_token: r.refresh_token }, banco, relogio));
    expect(await autenticarEm(r, 5, true)).toBeNull();
  });
});
