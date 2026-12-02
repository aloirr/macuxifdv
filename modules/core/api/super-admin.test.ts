import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ErroHttpModulo, type AcessoBanco, type ContextoPublico } from '@macuxi/platform-sdk';
import { CODIGOS_PORTAL, EntrarRequestSchema, EntrarRespostaSchema, EscolherEmpresaPortalSchema, LoginPortalSchema, SessaoPortalSchema, TrocarSenhaPortalSchema } from '../contracts';
import { decidirFalhaSuperAdmin } from '../domain/super-admin';
import { bancoDeTeste, contextoPublico, estadoInicial, fabricaEmMemoria, logSilencioso, senhasDeTeste } from './apoio-teste';
import { assinarTokenPlataforma, chaveDeTentativa, verificarTokenPlataforma } from './seguranca-plataforma';
import { criarAutenticacao } from './autenticacao';
import { entrarWeb } from './entrada-web';
import { criarSuperAdmin } from './super-admin';
import type { ContaParaLogin, EmpresaDaSessao, EntradaAbrirSessao, LinhaAuditoriaAuth, RepositorioSuperAdmin, SessaoViva } from './super-admin-repositorio';

const SEGREDO = 'segredo-da-plataforma-diferente-do-tenant-0123456789';
const EMAIL = 'ana@cliente.com.br';
const SENHA = 'Senha-Forte-1';

let t0 = new Date('2026-11-07T12:00:00Z');
const relogio = () => t0;
const avancar = (s: number) => {
  t0 = new Date(t0.getTime() + s * 1000);
};

/** Banco em memória com a mesma semântica das funções `sa_*` da 0039. */
function repositorioEmMemoria() {
  const contas: (ContaParaLogin & { email: string })[] = [];
  const tentativas = new Map<string, { falhas: number; bloqueadoAte: Date | null }>();
  const usuarios = new Map<string, { falhas: number; bloqueadoAte: Date | null }>();
  const sessoes = new Map<string, { tipo: 'super_admin' | 'admin_cliente'; sa: string | null; empresas: { tenant_id: string; usuario_id: string }[]; atual: string | null; teto: Date; revogada: boolean; ativo: boolean; criada: Date; uso: Date }>();
  const auditoria: LinhaAuditoriaAuth[] = [];
  const semFilial = new Set<string>();
  const consultas: string[] = [];
  /** `sa_marcar_uso_portal` chamadas (ADR 0079 D4). */
  const marcasDeUso: string[] = [];
  const empresasDe = (sid: string): EmpresaDaSessao[] => {
    const s = sessoes.get(sid);
    if (!s) return [];
    if (s.tipo === 'super_admin') return [{ id: 'todas', codigo: 'todas', nome: 'Todas' }];
    return s.empresas.map((e) => {
      const c = contas.find((x) => x.tenant_id === e.tenant_id)!;
      return { id: e.tenant_id, codigo: c.tenant_codigo!, nome: c.tenant_nome! };
    });
  };
  const repo: RepositorioSuperAdmin = {
    async tentativaEstado(chave) {
      const t = tentativas.get(chave);
      return { falhas: t?.falhas ?? 0, bloqueado_ate: t?.bloqueadoAte ?? null };
    },
    async tentativaFalha(chave) {
      const r = decidirFalhaSuperAdmin(tentativas.get(chave) ?? { falhas: 0, bloqueadoAte: null }, relogio());
      tentativas.set(chave, r);
      return { falhas: r.falhas, bloqueado_ate: r.bloqueadoAte };
    },
    async tentativaSucesso(chave) {
      tentativas.delete(chave);
    },
    async contasParaLogin(email) {
      consultas.push('consulta');
      return contas.filter((c) => c.email === email.toLowerCase());
    },
    async abrirSessao(entrada: EntradaAbrirSessao) {
      const sid = randomUUID();
      const teto = new Date(relogio().getTime() + 8 * 3600_000);
      if (entrada.tipo === 'super_admin') sessoes.set(sid, { tipo: 'super_admin', sa: entrada.super_admin_id, empresas: [], atual: null, teto, revogada: false, ativo: true, criada: relogio(), uso: relogio() });
      else sessoes.set(sid, { tipo: 'admin_cliente', sa: null, empresas: entrada.empresas, atual: entrada.empresas.length === 1 ? entrada.empresas[0]!.tenant_id : null, teto, revogada: false, ativo: true, criada: relogio(), uso: relogio() });
      return { sessao_id: sid, expira_em: teto };
    },
    async escolherEmpresa(sid, tenantId) {
      const s = sessoes.get(sid);
      const e = s?.empresas.find((x) => x.tenant_id === tenantId);
      if (!s || s.tipo !== 'admin_cliente' || !e) return null;
      s.atual = tenantId;
      const c = contas.find((x) => x.tenant_id === tenantId)!;
      return { tenant_id: tenantId, usuario_id: e.usuario_id, codigo: c.tenant_codigo!, nome: c.tenant_nome! };
    },
    async sessaoValida(sid): Promise<SessaoViva | null> {
      const s = sessoes.get(sid);
      if (!s || s.revogada || !s.ativo || s.teto.getTime() <= relogio().getTime()) return null;
      const usuario = s.atual ? (s.empresas.find((e) => e.tenant_id === s.atual)?.usuario_id ?? null) : null;
      return { tipo: s.tipo, super_admin_id: s.sa, tenant_id: s.atual, usuario_id: usuario, expira_em: s.teto, criada_em: s.criada, ultimo_uso_em: s.uso, sem_filial: usuario !== null && semFilial.has(usuario) };
    },
    async marcarUso(sid) {
      const s = sessoes.get(sid);
      if (!s || s.revogada || s.teto.getTime() <= relogio().getTime()) throw Object.assign(new Error('sessão inválida'), { code: '28000' });
      marcasDeUso.push(sid);
      s.uso = relogio();
      return s.uso;
    },
    async listarEmpresas(sid) {
      return empresasDe(sid);
    },
    async revogarSessao(sid) {
      const s = sessoes.get(sid);
      if (s) s.revogada = true;
    },
    async quemSou(sid) {
      const s = sessoes.get(sid);
      if (!s || (s.tipo === 'admin_cliente' && !s.atual)) return null;
      return s.tipo === 'super_admin' ? { nome: 'Sara Super', perfil: null, cargo: null } : { nome: 'Ana Admin', perfil: 'Administrador', cargo: 'Diretora' };
    },
    async reautenticar(sid) {
      const s = sessoes.get(sid);
      const c = s?.sa ? contas.find((x) => x.conta_id === s.sa) : undefined;
      return c ? { super_admin_id: c.conta_id, email: c.email, senha_hash: c.senha_hash } : null;
    },
    async gravarSenhaSuperAdmin(sid, atual, novo) {
      const s = sessoes.get(sid);
      const c = s?.sa ? contas.find((x) => x.conta_id === s.sa) : undefined;
      if (!c || c.senha_hash !== atual) return false;
      c.senha_hash = novo;
      for (const x of sessoes.values()) if (x.sa === s!.sa) x.revogada = true;
      return true;
    },
    async reautenticarAdmin(sid) {
      const s = sessoes.get(sid);
      if (!s || s.revogada) throw Object.assign(new Error('sessão inválida'), { code: '28000' });
      const c = s.tipo === 'admin_cliente' && s.atual ? contas.find((x) => x.tenant_id === s.atual) : undefined;
      if (!c) throw Object.assign(new Error('só admin com empresa'), { code: '42501' });
      const u = usuarios.get(c.conta_id) ?? { falhas: 0, bloqueadoAte: null };
      const vivo = u.bloqueadoAte && u.bloqueadoAte.getTime() > relogio().getTime() ? u.bloqueadoAte : null;
      return { tenant_id: c.tenant_id!, usuario_id: c.conta_id, email: c.email, senha_hash: c.senha_hash, falhas: u.falhas, bloqueado_ate: vivo };
    },
    async falhaSenhaAdmin(sid) {
      const c = (await repo.reautenticarAdmin(sid))!;
      const r = decidirFalhaSuperAdmin(usuarios.get(c.usuario_id) ?? { falhas: 0, bloqueadoAte: null }, relogio());
      usuarios.set(c.usuario_id, r);
      return { falhas: r.falhas, bloqueado_ate: r.bloqueadoAte };
    },
    async gravarSenhaAdmin(sid, atual, novo) {
      const s = sessoes.get(sid);
      const c = s?.tipo === 'admin_cliente' && s.atual ? contas.find((x) => x.tenant_id === s.atual) : undefined;
      if (!c || c.senha_hash !== atual) return false;
      c.senha_hash = novo;
      usuarios.delete(c.conta_id);
      for (const x of sessoes.values()) if (x.empresas.some((e) => e.usuario_id === c.conta_id)) x.revogada = true;
      return true;
    },
    async auditar(l) {
      auditoria.push(l);
    },
  };
  return { repo, contas, tentativas, usuarios, sessoes, auditoria, consultas, semFilial, marcasDeUso };
}

let mem: ReturnType<typeof repositorioEmMemoria>;
let conferencias = 0;
const TENANT_A = randomUUID();
const TENANT_B = randomUUID();
const SA_ID = randomUUID();
const USU_A = randomUUID();
const USU_B = randomUUID();

const senhaFalsa = {
  verificar: async (senha: string, hash: string) => {
    conferencias++;
    return hash === `h:${senha}`;
  },
  gastar: async () => {
    conferencias++;
  },
  hash: async (senha: string) => `h:${senha}`,
};
const sa = () => criarSuperAdmin({ segredo: () => SEGREDO, repo: () => mem.repo, senha: senhaFalsa });

const { banco } = bancoDeTeste();
const ctx = <C>(corpo: C, cabecalhos: Record<string, string> = {}): ContextoPublico<C> =>
  ({ ...contextoPublico(corpo, banco as AcessoBanco, relogio, '203.0.113.77'), cabecalhos }) as ContextoPublico<C>;
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

async function falha(p: Promise<unknown>): Promise<ErroHttpModulo> {
  try {
    await p;
  } catch (x) {
    expect(x).toBeInstanceOf(ErroHttpModulo);
    return x as ErroHttpModulo;
  }
  throw new Error('esperava falha');
}

const contaAdmin = (tenant_id: string, conta_id: string, nome: string, senha = SENHA, email = EMAIL) => ({
  email,
  tipo: 'admin_cliente' as const,
  conta_id,
  tenant_id,
  tenant_codigo: nome.toLowerCase(),
  tenant_nome: nome,
  senha_hash: `h:${senha}`,
});

beforeEach(() => {
  t0 = new Date('2026-11-07T12:00:00Z');
  conferencias = 0;
  mem = repositorioEmMemoria();
  logSilencioso.linhas.length = 0;
});

describe('ADR 0031: login do portal só com e-mail e senha', () => {
  it('RN-CORE-32: o contrato do login aceita qualquer senha já gravada (a regra vale só na criação e na troca)', () => {
    expect(LoginPortalSchema.safeParse({ email: 'A@b.co', senha: 'fraca' }).success).toBe(true);
    expect(LoginPortalSchema.safeParse({ email: 'a@b.co', senha: 'x', totp: '123456' }).success).toBe(false);
  });

  it('ADR 0031: admin do cliente com 1 empresa entra direto, com a empresa já escolhida e token cli com tid', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(SessaoPortalSchema.safeParse(r).success).toBe(true);
    expect(r).toMatchObject({ tipo: 'admin_cliente', empresa: { id: TENANT_A, nome: 'Alfa' } });
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO);
    expect(claims).toMatchObject({ typ: 'cli', tid: TENANT_A, sub: USU_A, amr: ['pwd'] });
    expect(Date.parse(r.expira_em) - t0.getTime()).toBe(15 * 60_000);
  });

  it('ADR 0031: admin com 2 empresas recebe token sem empresa (sub = sid) e a lista; escolher devolve token novo', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'), contaAdmin(TENANT_B, USU_B, 'Beta'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(SessaoPortalSchema.safeParse(r).success).toBe(true);
    expect(r.empresa).toBeNull();
    expect(r.empresas.map((e) => e.nome)).toEqual(['Alfa', 'Beta']);
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO)!;
    expect(claims.tid).toBeUndefined();
    expect(claims.sub).toBe(claims.sid);
    // sem empresa: autenticarPortal devolve empresa nula
    expect(await sa().autenticarPortal(bearer(r.token), banco, t0)).toMatchObject({ tipo: 'admin_cliente', sessao_id: claims.sid, empresa: null });

    const e = await sa().escolherEmpresa(ctx({ tenant_id: TENANT_B }, bearer(r.token)));
    expect(e.empresa).toMatchObject({ id: TENANT_B, nome: 'Beta' });
    expect(verificarTokenPlataforma(e.token, t0, SEGREDO)).toMatchObject({ typ: 'cli', tid: TENANT_B, sub: USU_B });
    expect(await sa().autenticarPortal(bearer(e.token), banco, t0)).toMatchObject({ tipo: 'admin_cliente', sessao_id: claims.sid, empresa: { tenant_id: TENANT_B, usuario_id: USU_B } });
  });

  it('ADR 0031: admin com senhas diferentes em duas empresas só recebe a que conferiu', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa', SENHA), contaAdmin(TENANT_B, USU_B, 'Beta', 'Outra-Senha-9!'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(r.empresas.map((e) => e.nome)).toEqual(['Alfa']);
    expect(r.empresa?.nome).toBe('Alfa');
    // a escolha da outra empresa é recusada
    const erro = await falha(sa().escolherEmpresa(ctx({ tenant_id: TENANT_B }, bearer(r.token))));
    expect(erro.status).toBe(403);
    expect(erro.codigo).toBe(CODIGOS_PORTAL.empresaNaoPermitida);
  });

  it('RN-CORE-34 (T-0094 §8.1): admin com senha temporária não entra no portal — 403 SENHA_A_TROCAR, só para quem acertou a senha', async () => {
    mem.contas.push({ ...contaAdmin(TENANT_A, USU_A, 'Alfa'), trocar_senha: true });
    const erro = await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })));
    expect(erro.status).toBe(403);
    expect(erro.codigo).toBe(CODIGOS_PORTAL.senhaATrocar);
    expect(erro.message).toBe('Antes de entrar no portal, crie a sua senha no backoffice.');
    // senha errada continua sendo credencial inválida (não revela o estado da conta)
    expect((await falha(sa().login(ctx({ email: EMAIL, senha: 'errada' })))).status).toBe(401);
  });

  it('RN-CORE-34 (T-0094 §8.1): com uma empresa pendente e outra definitiva, só a definitiva entra e a versão da sessão vai ao banco', async () => {
    mem.contas.push({ ...contaAdmin(TENANT_A, USU_A, 'Alfa'), trocar_senha: true }, { ...contaAdmin(TENANT_B, USU_B, 'Beta'), sessao_versao: 4 });
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(r.empresas.map((e) => e.nome)).toEqual(['Beta']);
  });

  it('ADR 0031: super-admin com a senha certa tem precedência e a sessão não tem empresa', async () => {
    mem.contas.push(
      contaAdmin(TENANT_A, USU_A, 'Alfa'),
      { email: EMAIL, tipo: 'super_admin', conta_id: SA_ID, tenant_id: null, tenant_codigo: null, tenant_nome: null, senha_hash: `h:${SENHA}` },
    );
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(r).toMatchObject({ tipo: 'super_admin', empresa: null, empresas: [] });
    expect(verificarTokenPlataforma(r.token, t0, SEGREDO)).toMatchObject({ typ: 'sa', sub: SA_ID });
    expect(await sa().autenticarPortal(bearer(r.token), banco, t0)).toMatchObject({ tipo: 'super_admin', id: SA_ID });
    // super-admin não escolhe empresa pela rota do cliente
    expect((await falha(sa().escolherEmpresa(ctx({ tenant_id: TENANT_A }, bearer(r.token))))).status).toBe(403);
  });

  it('ADR 0031: super-admin com a senha errada, mas senha certa no admin do cliente, entra como admin do cliente', async () => {
    mem.contas.push(
      contaAdmin(TENANT_A, USU_A, 'Alfa'),
      { email: EMAIL, tipo: 'super_admin', conta_id: SA_ID, tenant_id: null, tenant_codigo: null, tenant_nome: null, senha_hash: 'h:Outra-Senha-9!' },
    );
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(r.tipo).toBe('admin_cliente');
  });

  it('RN-CORE-31: e-mail inexistente e senha errada = mesma resposta e o mesmo número de conferências', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const errada = await falha(sa().login(ctx({ email: EMAIL, senha: 'errada' })));
    const conferenciasErrada = conferencias;
    conferencias = 0;
    const inexistente = await falha(sa().login(ctx({ email: 'ninguem@x.com', senha: 'errada' })));
    expect(conferencias).toBe(conferenciasErrada);
    expect(conferencias).toBe(1);
    expect([errada.status, errada.codigo, errada.message]).toEqual([inexistente.status, inexistente.codigo, inexistente.message]);
    expect(errada.status).toBe(401);
    expect(errada.codigo).toBe(CODIGOS_PORTAL.credenciais);
  });

  it('RN-CORE-31: a 5ª falha bloqueia (423) e a 6ª tentativa também dá 423 para e-mail inexistente, sem conferir senha real', async () => {
    for (let i = 1; i <= 4; i++) expect((await falha(sa().login(ctx({ email: 'fantasma@x.com', senha: 'x' })))).status).toBe(401);
    expect((await falha(sa().login(ctx({ email: 'fantasma@x.com', senha: 'x' })))).status).toBe(423);
    const sexta = await falha(sa().login(ctx({ email: 'fantasma@x.com', senha: 'x' })));
    expect(sexta.status).toBe(423);
    expect(sexta.codigo).toBe(CODIGOS_PORTAL.bloqueado);
    expect(sexta.message).toBe('Muitas tentativas. Tente de novo em 15 minutos.');
    expect((sexta as { detalhes?: unknown }).detalhes).toEqual({ minutos_restantes: 15 });
    expect(mem.consultas.length).toBe(5); // a 6ª nem chegou a consultar contas
  });

  it('RN-CORE-31: bloqueado, a senha certa também recebe 423; passados 15 min volta a entrar', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    for (let i = 0; i < 5; i++) await falha(sa().login(ctx({ email: EMAIL, senha: 'errada' })));
    expect((await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })))).status).toBe(423);
    avancar(10 * 60);
    const restante = await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })));
    expect(restante.message).toBe('Muitas tentativas. Tente de novo em 5 minutos.');
    expect((restante as { detalhes?: unknown }).detalhes).toEqual({ minutos_restantes: 5 });
    avancar(6 * 60);
    expect((await sa().login(ctx({ email: EMAIL, senha: SENHA }))).tipo).toBe('admin_cliente');
  });

  it('RN-CORE-31: a chave de tentativas é o HMAC do e-mail e o e-mail não vai à tabela', async () => {
    await falha(sa().login(ctx({ email: EMAIL, senha: 'x' })));
    const chaves = [...mem.tentativas.keys()];
    expect(chaves).toEqual([chaveDeTentativa(SEGREDO, EMAIL)]);
    expect(chaves[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(chaves[0]).not.toContain('ana');
  });

  it('ADR 0031: sem o segredo da plataforma o login responde 503 antes de consultar', async () => {
    const semSegredo = criarSuperAdmin({ segredo: () => undefined, repo: () => mem.repo, senha: senhaFalsa });
    const e = await falha(semSegredo.login(ctx({ email: EMAIL, senha: SENHA })));
    expect([e.status, e.codigo]).toEqual([503, CODIGOS_PORTAL.indisponivel]);
    expect(mem.consultas.length).toBe(0);
  });

  it('ADR 0031: auditoria sa.login.ok e sa.login.falha sem e-mail, senha nem token; log vazio de dado pessoal', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    await falha(sa().login(ctx({ email: EMAIL, senha: 'Errada-1!' })));
    const ok = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(mem.auditoria.map((a) => a.acao)).toEqual(['sa.login.falha', 'sa.login.ok']);
    expect(mem.auditoria[0]).toMatchObject({ status: 401, ator_tipo: null, usuario_id: null, ip_prefixo: '203.0.113.0/24', detalhes: { motivo: 'credenciais', falhas: 1 } });
    expect(mem.auditoria[1]).toMatchObject({ status: 200, ator_tipo: 'admin_cliente', usuario_id: USU_A, detalhes: { empresas: 1 } });
    const tudo = JSON.stringify(mem.auditoria) + logSilencioso.linhas.join('');
    for (const proibido of [EMAIL, SENHA, 'Errada-1!', ok.token, 'cliente.com.br']) expect(tudo).not.toContain(proibido);
  });
});

describe('ADR 0031: sessão, renovar, sair e autenticarPortal', () => {
  async function entrarComDuasEmpresas() {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'), contaAdmin(TENANT_B, USU_B, 'Beta'));
    return sa().login(ctx({ email: EMAIL, senha: SENHA }));
  }

  it('ADR 0031: trocar de empresa mata o token da empresa anterior na hora', async () => {
    const r = await entrarComDuasEmpresas();
    const emA = await sa().escolherEmpresa(ctx({ tenant_id: TENANT_A }, bearer(r.token)));
    expect(await sa().autenticarPortal(bearer(emA.token), banco, t0)).not.toBeNull();
    const emB = await sa().escolherEmpresa(ctx({ tenant_id: TENANT_B }, bearer(emA.token)));
    expect(await sa().autenticarPortal(bearer(emA.token), banco, t0)).toBeNull();
    expect(await sa().autenticarPortal(bearer(r.token), banco, t0)).toBeNull(); // o sem empresa também morre
    expect(await sa().autenticarPortal(bearer(emB.token), banco, t0)).toMatchObject({ empresa: { tenant_id: TENANT_B } });
    expect((await falha(sa().renovar(ctx({}, bearer(emA.token))))).status).toBe(401);
  });

  it('ADR 0031: token sem typ (o da ADR 0029) é recusado', async () => {
    const r = await entrarComDuasEmpresas();
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO)!;
    const cab = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const corpo = Buffer.from(JSON.stringify({ sub: claims.sub, sid: claims.sid, aud: 'macuxi-plataforma', amr: ['pwd', 'otp'], iat: 1, exp: Math.floor(t0.getTime() / 1000) + 600 })).toString('base64url');
    const { createHmac } = await import('node:crypto');
    const antigo = `${cab}.${corpo}.${createHmac('sha256', SEGREDO).update(`${cab}.${corpo}`).digest('base64url')}`;
    expect(verificarTokenPlataforma(antigo, t0, SEGREDO)).toBeNull();
    expect(await sa().autenticarPortal(bearer(antigo), banco, t0)).toBeNull();
  });

  it('RN-CORE-39: admin sem filial de cadastro que entra pelo portal vem com empresa.sem_filial = true (ADR 0056)', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    mem.semFilial.add(USU_A);
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    const quem = await sa().autenticarPortal(bearer(r.token), banco, t0);
    expect(quem).toMatchObject({ tipo: 'admin_cliente', empresa: { tenant_id: TENANT_A, usuario_id: USU_A, sem_filial: true } });
  });

  it('RN-CORE-39: admin com filial de cadastro entra pelo portal sem a marca sem_filial', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    const quem = await sa().autenticarPortal(bearer(r.token), banco, t0);
    expect(quem).toMatchObject({ empresa: { tenant_id: TENANT_A } });
    expect(quem && 'empresa' in quem ? quem.empresa?.sem_filial : 'x').toBeUndefined();
  });

  it('ADR 0031: token com tipo trocado (typ sa para sub de admin) não passa da sessão', async () => {
    const r = await entrarComDuasEmpresas();
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO)!;
    const falso = assinarTokenPlataforma({ sub: claims.sub, sid: claims.sid, typ: 'sa' }, t0, new Date(t0.getTime() + 600_000), SEGREDO);
    expect(await sa().autenticarPortal(bearer(falso), banco, t0)).toBeNull();
  });

  it('ADR 0031: token de tenant, vencido, de segredo errado ou ausente = null', async () => {
    const r = await entrarComDuasEmpresas();
    expect(await sa().autenticarPortal({}, banco, t0)).toBeNull();
    expect(await sa().autenticarPortal(bearer('x.y.z'), banco, t0)).toBeNull();
    expect(await sa().autenticarPortal(bearer(r.token), banco, new Date(t0.getTime() + 16 * 60_000))).toBeNull();
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO)!;
    const outroSegredo = assinarTokenPlataforma({ sub: claims.sub, sid: claims.sid, typ: 'cli' }, t0, new Date(t0.getTime() + 600_000), 'outro-segredo-com-mais-de-32-caracteres-xx');
    expect(await sa().autenticarPortal(bearer(outroSegredo), banco, t0)).toBeNull();
    const semSegredo = criarSuperAdmin({ segredo: () => undefined, repo: () => mem.repo, senha: senhaFalsa });
    expect(await semSegredo.autenticarPortal(bearer(r.token), banco, t0)).toBeNull();
  });

  it('ADR 0031: sessão revogada ou admin desativado na empresa derruba o token na hora', async () => {
    const r = await entrarComDuasEmpresas();
    const emA = await sa().escolherEmpresa(ctx({ tenant_id: TENANT_A }, bearer(r.token)));
    const sid = verificarTokenPlataforma(emA.token, t0, SEGREDO)!.sid;
    mem.sessoes.get(sid)!.ativo = false;
    expect(await sa().autenticarPortal(bearer(emA.token), banco, t0)).toBeNull();
  });

  it('ADR 0031: renovar mantém a empresa, o teto de 8 h e dá token novo; o token novo vale', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    avancar(10 * 60);
    const n = await sa().renovar(ctx({}, bearer(r.token)));
    expect(n.empresa?.id).toBe(TENANT_A);
    expect(n.sessao_expira_em).toBe(r.sessao_expira_em);
    expect(await sa().autenticarPortal(bearer(n.token), banco, t0)).not.toBeNull();
    avancar(8 * 3600);
    expect((await falha(sa().renovar(ctx({}, bearer(n.token))))).status).toBe(401);
  });

  it('ADR 0031: renovar do super-admin devolve tipo super_admin sem empresa', async () => {
    mem.contas.push({ email: EMAIL, tipo: 'super_admin', conta_id: SA_ID, tenant_id: null, tenant_codigo: null, tenant_nome: null, senha_hash: `h:${SENHA}` });
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    const n = await sa().renovar(ctx({}, bearer(r.token)));
    expect(n).toMatchObject({ tipo: 'super_admin', empresa: null, empresas: [] });
  });

  it('ADR 0031: sair revoga a sessão, audita sem dado pessoal e o token deixa de valer', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    await sa().sair(ctx({}, bearer(r.token)));
    expect(await sa().autenticarPortal(bearer(r.token), banco, t0)).toBeNull();
    expect((await falha(sa().sair(ctx({}, bearer(r.token))))).status).toBe(401);
    const saida = mem.auditoria.find((a) => a.acao === 'sa.sair');
    expect(saida).toMatchObject({ status: 204, ator_tipo: 'admin_cliente', usuario_id: USU_A });
  });

  it('ADR 0031: escolher empresa fora da lista é 403 EMPRESA_NAO_PERMITIDA e fica auditado; sem token é 401', async () => {
    const r = await entrarComDuasEmpresas();
    const e = await falha(sa().escolherEmpresa(ctx({ tenant_id: randomUUID() }, bearer(r.token))));
    expect([e.status, e.codigo]).toEqual([403, CODIGOS_PORTAL.empresaNaoPermitida]);
    expect(mem.auditoria.at(-1)).toMatchObject({ acao: 'sa.empresa.escolher', status: 403 });
    expect((await falha(sa().escolherEmpresa(ctx({ tenant_id: TENANT_A })))).status).toBe(401);
  });

  it('ADR 0031: o corpo de escolher empresa é estrito (só tenant_id uuid)', () => {
    expect(EscolherEmpresaPortalSchema.safeParse({ tenant_id: TENANT_A }).success).toBe(true);
    expect(EscolherEmpresaPortalSchema.safeParse({ tenant_id: 'alfa' }).success).toBe(false);
    expect(EscolherEmpresaPortalSchema.safeParse({ tenant_id: TENANT_A, extra: 1 }).success).toBe(false);
  });

  it('ADR 0031: códigos do portal sem os de TOTP e de convite e com os da escolha de empresa', () => {
    expect(Object.keys(CODIGOS_PORTAL).sort()).toEqual(['bloqueado', 'credenciais', 'empresaNaoEscolhida', 'empresaNaoPermitida', 'indisponivel', 'senhaATrocar', 'senhaMudou', 'sessao', 'trocaSoSuperAdmin']);
    expect(CODIGOS_PORTAL.empresaNaoPermitida).toBe('EMPRESA_NAO_PERMITIDA');
    expect(CODIGOS_PORTAL.empresaNaoEscolhida).toBe('EMPRESA_NAO_ESCOLHIDA');
  });
});

describe('ADR 0075: usuário da sessão e troca da própria senha no portal', () => {
  const NOVA = 'Nova-Senha-9!';
  const entrarSuper = async () => {
    mem.contas.push({ email: EMAIL, tipo: 'super_admin', conta_id: SA_ID, tenant_id: null, tenant_codigo: null, tenant_nome: null, senha_hash: `h:${SENHA}` });
    return sa().login(ctx({ email: EMAIL, senha: SENHA }));
  };

  it('ADR 0075: login, escolha de empresa e renovar trazem o usuário (nome, perfil, cargo); sem escolha vem null', async () => {
    const s = await entrarSuper();
    expect(SessaoPortalSchema.safeParse(s).success).toBe(true);
    expect(s.usuario).toEqual({ nome: 'Sara Super', perfil: null, cargo: null });
    mem.contas.length = 0;
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'), contaAdmin(TENANT_B, USU_B, 'Beta'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    expect(r.usuario).toBeNull();
    const e = await sa().escolherEmpresa(ctx({ tenant_id: TENANT_A }, bearer(r.token)));
    expect(e.usuario).toEqual({ nome: 'Ana Admin', perfil: 'Administrador', cargo: 'Diretora' });
    expect((await sa().renovar(ctx({}, bearer(e.token)))).usuario?.nome).toBe('Ana Admin');
  });

  it('ADR 0075: o nome do usuário nunca vai a log', async () => {
    await entrarSuper();
    expect(JSON.stringify(logSilencioso.linhas)).not.toContain('Sara');
  });

  it('RN-CORE-32: super-admin troca a senha (204), todas as sessões caem e a nova entra', async () => {
    const s = await entrarSuper();
    await sa().trocarSenha(ctx({ senha_atual: SENHA, senha_nova: NOVA }, bearer(s.token)));
    expect(await sa().autenticarPortal(bearer(s.token), banco, t0)).toBeNull();
    expect((await sa().login(ctx({ email: EMAIL, senha: NOVA }))).tipo).toBe('super_admin');
    expect((await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })))).status).toBe(401);
  });

  it('ADR 0075: sem token = 401; sem segredo = 503; corpo estrito', async () => {
    expect((await falha(sa().trocarSenha(ctx({ senha_atual: SENHA, senha_nova: NOVA })))).status).toBe(401);
    const semSegredo = criarSuperAdmin({ segredo: () => undefined, repo: () => mem.repo, senha: senhaFalsa });
    expect((await falha(semSegredo.trocarSenha(ctx({ senha_atual: SENHA, senha_nova: NOVA })))).status).toBe(503);
    expect(TrocarSenhaPortalSchema.safeParse({ senha_atual: 'a', senha_nova: 'b', x: 1 }).success).toBe(false);
  });

  it('ADR 0075 (0103): admin do cliente com empresa troca a senha (204), as sessões dele caem e a nova entra', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    await sa().trocarSenha(ctx({ senha_atual: SENHA, senha_nova: NOVA }, bearer(r.token)));
    expect(await sa().autenticarPortal(bearer(r.token), banco, t0)).toBeNull();
    expect((await sa().login(ctx({ email: EMAIL, senha: NOVA }))).tipo).toBe('admin_cliente');
    expect((await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })))).status).toBe(401);
  });

  describe.each(['super_admin', 'admin_cliente'] as const)('troca de senha, fluxo único (%s)', (tipo) => {
    const entrar = async () => {
      if (tipo === 'super_admin') return (await entrarSuper()).token;
      mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'));
      return (await sa().login(ctx({ email: EMAIL, senha: SENHA }))).token;
    };
    const trocar = (token: string, atual: string, nova: string) => sa().trocarSenha(ctx({ senha_atual: atual, senha_nova: nova }, bearer(token)));

    it('RN-CORE-31 e RN-CORE-01: senha atual errada = 401 CREDENCIAIS_INVALIDAS; a 5ª seguida bloqueia 15 min (423) e a senha certa também é recusada', async () => {
      const token = await entrar();
      for (let i = 0; i < 4; i++) {
        const e = await falha(trocar(token, 'errada', NOVA));
        expect([e.status, e.codigo]).toEqual([401, CODIGOS_PORTAL.credenciais]);
      }
      expect((await falha(trocar(token, 'errada', NOVA))).status).toBe(423);
      const e = await falha(trocar(token, SENHA, NOVA));
      expect([e.status, e.codigo]).toEqual([423, CODIGOS_PORTAL.bloqueado]);
      expect(mem.contas[0]!.senha_hash).toBe(`h:${SENHA}`);
      if (tipo === 'super_admin') {
        expect((await falha(sa().login(ctx({ email: EMAIL, senha: SENHA })))).status).toBe(423);
        expect(mem.tentativas.has(chaveDeTentativa(SEGREDO, EMAIL))).toBe(true);
      }
    });

    it('RN-CORE-32 e RN-CORE-34: nova fraca = 422 com as faltas; igual à atual = 422; nada é gravado', async () => {
      const token = await entrar();
      const fraca = await falha(trocar(token, SENHA, 'abc'));
      expect([fraca.status, fraca.codigo]).toEqual([422, 'RN-CORE-32']);
      const igual = await falha(trocar(token, SENHA, SENHA));
      expect([igual.status, igual.codigo]).toEqual([422, 'RN-CORE-34']);
      expect(mem.contas[0]!.senha_hash).toBe(`h:${SENHA}`);
    });

    it('ADR 0075: hash que mudou no meio da troca = 409 SENHA_MUDOU', async () => {
      const token = await entrar();
      if (tipo === 'super_admin') {
        const gravar = mem.repo.gravarSenhaSuperAdmin;
        mem.repo.gravarSenhaSuperAdmin = async (sid, _atual, novo) => gravar(sid, 'h:outro', novo);
      } else {
        const gravar = mem.repo.gravarSenhaAdmin;
        mem.repo.gravarSenhaAdmin = async (sid, _atual, novo) => gravar(sid, 'h:outro', novo);
      }
      const e = await falha(trocar(token, SENHA, NOVA));
      expect([e.status, e.codigo]).toEqual([409, CODIGOS_PORTAL.senhaMudou]);
    });
  });

  it('ADR 0075 (0103): admin com 2 empresas e sem escolha não troca a senha (42501 do banco = 403)', async () => {
    mem.contas.push(contaAdmin(TENANT_A, USU_A, 'Alfa'), contaAdmin(TENANT_B, USU_B, 'Beta'));
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    const e = await falha(sa().trocarSenha(ctx({ senha_atual: SENHA, senha_nova: NOVA }, bearer(r.token))));
    expect([e.status, e.codigo]).toEqual([403, CODIGOS_PORTAL.empresaNaoPermitida]);
  });
});

describe('RN-CORE-82: a sessão do portal expira por inatividade (60 min) e por teto (8 h) (ADR 0079 D4)', () => {
  const MIN = 60_000;
  const USO = { 'x-macuxi-uso': '1' };
  type Claims = { sub: string; sid: string; tid?: string; sti?: number };
  let inicio: Date;

  /** Entra com 1 empresa e devolve a sessão; o relógio da fábrica em memória é o `t0`, que cada teste move com `irPara`. */
  async function entrar(conta = contaAdmin(TENANT_A, USU_A, 'Alfa')) {
    mem.contas.push(conta);
    inicio = t0;
    const r = await sa().login(ctx({ email: EMAIL, senha: SENHA }));
    const claims = verificarTokenPlataforma(r.token, t0, SEGREDO)!;
    return { r, claims, sid: claims.sid };
  }
  const irPara = (min: number) => {
    t0 = new Date(inicio.getTime() + min * MIN);
  };
  /** Token de 15 min assinado no minuto `min` (o de verdade só dura 15 min). */
  const tokenEm = (c: Claims, min: number, comSti = true) =>
    assinarTokenPlataforma(
      { sub: c.sub, sid: c.sid, typ: 'cli', tid: c.tid ?? null, ...(comSti ? { sti: c.sti ?? null } : {}) },
      new Date(inicio.getTime() + min * MIN),
      new Date(inicio.getTime() + (min + 15) * MIN),
      SEGREDO,
    );
  async function autenticarEm(c: Claims, min: number, comUso = false) {
    irPara(min);
    return sa().autenticarPortal({ ...bearer(tokenEm(c, min)), ...(comUso ? USO : {}) }, banco, t0);
  }

  it('RN-CORE-82: o login devolve expira_inatividade_em (último uso + 60 min) e o token leva o início da sessão (sti)', async () => {
    const { r, claims } = await entrar();
    expect(r.expira_inatividade_em).toBe(new Date(inicio.getTime() + 60 * MIN).toISOString());
    expect(claims.sti).toBe(Math.floor(inicio.getTime() / 1000));
    expect(SessaoPortalSchema.safeParse(r).success).toBe(true);
  });

  it('RN-CORE-82: 59 min sem uso passa; 61 min sem uso é 401 SESSAO_INATIVA, a sessão é revogada (sa_revogar) e depois nada passa', async () => {
    const { claims, sid } = await entrar();
    expect(await autenticarEm(claims, 59)).toMatchObject({ tipo: 'admin_cliente', sessao_id: sid });
    const x = await falha(autenticarEm(claims, 61));
    expect([x.status, x.codigo, x.message]).toEqual([401, 'SESSAO_INATIVA', 'Sua sessão expirou por inatividade.']);
    expect(mem.sessoes.get(sid)!.revogada).toBe(true);
    expect(await autenticarEm(claims, 62)).toBeNull();
  });

  it('RN-CORE-82: o uso (x-macuxi-uso: 1) marca com sa_marcar_uso_portal e adia a inatividade; sem o cabeçalho não marca', async () => {
    const { claims } = await entrar();
    await autenticarEm(claims, 30, false);
    await autenticarEm(claims, 40, false);
    expect(mem.marcasDeUso).toEqual([]);
    await autenticarEm(claims, 50, true);
    expect(mem.marcasDeUso).toHaveLength(1);
    expect(await autenticarEm(claims, 100)).not.toBeNull(); // 50 min depois da marca
    expect((await falha(autenticarEm(claims, 111))).codigo).toBe('SESSAO_INATIVA'); // 61 min depois da marca
  });

  it('RN-CORE-82: o uso grava no máximo uma vez por minuto', async () => {
    const { claims } = await entrar();
    const usarEmSegundos = async (s: number) => {
      t0 = new Date(inicio.getTime() + s * 1000);
      await sa().autenticarPortal({ ...bearer(tokenEm(claims, 0)), ...USO }, banco, t0);
    };
    for (const s of [10, 59]) await usarEmSegundos(s);
    expect(mem.marcasDeUso).toHaveLength(0);
    for (const s of [60, 90, 119, 120]) await usarEmSegundos(s);
    expect(mem.marcasDeUso).toHaveLength(2); // aos 60 s e aos 120 s
  });

  it('RN-CORE-82: a resposta do autenticarPortal traz as duas expirações (a API as põe nos cabeçalhos x-macuxi-expira-*)', async () => {
    const { claims } = await entrar();
    const quem = await autenticarEm(claims, 10, true);
    expect(quem?.tipo === 'admin_cliente' ? quem.sessao_web : null).toEqual({
      expira_inatividade_em: new Date(inicio.getTime() + 70 * MIN).toISOString(),
      expira_teto_em: new Date(inicio.getTime() + 8 * 60 * MIN).toISOString(),
    });
  });

  it('RN-CORE-82: 8 h desde o login é o teto mesmo com uso há pouco: 401 SESSAO_TETO, com a sessão fora do banco e com o token vencido (sti)', async () => {
    const { claims } = await entrar();
    for (let m = 50; m < 8 * 60; m += 50) await autenticarEm(claims, m, true);
    expect(await autenticarEm(claims, 8 * 60 - 1, true)).not.toBeNull();
    const x = await falha(autenticarEm(claims, 8 * 60, true));
    expect([x.status, x.codigo, x.message]).toEqual([401, 'SESSAO_TETO', 'Sua sessão chegou ao limite de tempo. Entre novamente.']);
    // token que já venceu pelo teto (o exp da sessão é o teto): o sti diz que foi o teto
    irPara(8 * 60 + 5);
    const velho = tokenEm(claims, 8 * 60 - 14);
    expect((await falha(sa().autenticarPortal({ ...bearer(velho), ...USO }, banco, t0))).codigo).toBe('SESSAO_TETO');
  });

  it('RN-CORE-82: token de 15 min vencido antes do teto segue null (o navegador renova); token sem sti nunca diz teto', async () => {
    const { claims } = await entrar();
    irPara(30);
    expect(await sa().autenticarPortal(bearer(tokenEm(claims, 5)), banco, t0)).toBeNull();
    irPara(8 * 60 + 5);
    const semSti = tokenEm(claims, 8 * 60 - 14, false);
    expect(await sa().autenticarPortal(bearer(semSti), banco, t0)).toBeNull();
    expect((await falha(sa().renovar(ctx({}, bearer(semSti))))).codigo).toBe(CODIGOS_PORTAL.sessao);
  });

  it('RN-CORE-82: renovar não conta como uso (nem marca) e confere a inatividade: 61 min sem uso é SESSAO_INATIVA', async () => {
    const { claims, sid } = await entrar();
    irPara(30);
    const n = await sa().renovar(ctx({}, bearer(tokenEm(claims, 30))));
    expect(mem.marcasDeUso).toEqual([]);
    expect(n.expira_inatividade_em).toBe(new Date(inicio.getTime() + 60 * MIN).toISOString()); // continua o do login
    expect(verificarTokenPlataforma(n.token, t0, SEGREDO)?.sti).toBe(claims.sti);
    irPara(61);
    const x = await falha(sa().renovar(ctx({}, bearer(tokenEm(claims, 61)))));
    expect([x.status, x.codigo]).toEqual([401, 'SESSAO_INATIVA']);
    expect(mem.sessoes.get(sid)!.revogada).toBe(true);
  });

  it('RN-CORE-82: renovar no teto de 8 h responde SESSAO_TETO (token vencido pelo teto)', async () => {
    const { r } = await entrar();
    irPara(8 * 60);
    const x = await falha(sa().renovar(ctx({}, bearer(r.token))));
    expect([x.status, x.codigo]).toEqual([401, 'SESSAO_TETO']);
  });

  it('RN-CORE-82: o "Continuar" conta como uso na hora, devolve a sessão com o token novo e as expirações novas', async () => {
    const { claims } = await entrar();
    irPara(58);
    const n = await sa().continuar(ctx({}, bearer(tokenEm(claims, 58))));
    expect(mem.marcasDeUso).toHaveLength(1);
    expect(SessaoPortalSchema.safeParse(n).success).toBe(true);
    expect(n.expira_inatividade_em).toBe(new Date(inicio.getTime() + 118 * MIN).toISOString());
    expect(verificarTokenPlataforma(n.token, t0, SEGREDO)).toMatchObject({ sid: claims.sid, sti: claims.sti });
    expect(await autenticarEm(claims, 100)).not.toBeNull(); // 42 min depois do "Continuar"
  });

  it('RN-CORE-82: o "Continuar" depois de 61 min é SESSAO_INATIVA e, no teto, SESSAO_TETO (sem "Continuar")', async () => {
    const { claims } = await entrar();
    irPara(61);
    expect((await falha(sa().continuar(ctx({}, bearer(tokenEm(claims, 61)))))).codigo).toBe('SESSAO_INATIVA');
    t0 = new Date('2026-11-08T12:00:00Z');
    const outra = await entrar(contaAdmin(TENANT_B, USU_B, 'Beta'));
    irPara(8 * 60);
    expect((await falha(sa().continuar(ctx({}, bearer(outra.r.token))))).codigo).toBe('SESSAO_TETO');
  });

  it('RN-CORE-82: sair funciona mesmo com a sessão inativa (a pessoa só quer sair)', async () => {
    const { claims, sid } = await entrar();
    irPara(90);
    await sa().sair(ctx({}, bearer(tokenEm(claims, 90))));
    expect(mem.sessoes.get(sid)!.revogada).toBe(true);
  });

  it('RN-CORE-82: multi-tenant — a sessão inativa de uma empresa não revoga nem marca a de outra', async () => {
    const a = await entrar();
    const inicioA = inicio;
    mem.contas.push({ ...contaAdmin(TENANT_B, USU_B, 'Beta'), email: 'beto@cliente.com.br' });
    const b = await sa().login(ctx({ email: 'beto@cliente.com.br', senha: SENHA }));
    const cb = verificarTokenPlataforma(b.token, t0, SEGREDO)!;
    inicio = inicioA;
    await autenticarEm(cb, 30, true);
    expect((await falha(autenticarEm(a.claims, 61))).codigo).toBe('SESSAO_INATIVA');
    expect(mem.sessoes.get(a.sid)!.revogada).toBe(true);
    expect(mem.sessoes.get(cb.sid)!.revogada).toBe(false);
    expect(await autenticarEm(cb, 70)).not.toBeNull(); // 40 min depois da marca de 30 min
  });
});

describe('T-0226: login único com os dois repositórios, RN-CORE-33', () => {
  async function preparar() {
    const tenant = await estadoInicial();
    const u = tenant.usuarios.get('u-vend')!;
    u.perfil = 'admin';
    const senhas = senhasDeTeste();
    const auth = criarAutenticacao({ segredo: () => SEGREDO, repos: fabricaEmMemoria(tenant), senhas });
    const entrar = (senha = 'Teste@1234', email = u.email) => entrarWeb({ ...ctx({ email, senha }), dbPortal: banco }, auth, sa());
    return { tenant, u, senhas, entrar };
  }

  it('confere as duas origens e prioriza super sem abrir, registrar falha ou alterar o login do tenant bloqueado', async () => {
    const { tenant, u, senhas, entrar } = await preparar();
    u.bloqueado_em = relogio();
    mem.contas.push({ email: u.email, tipo: 'super_admin', conta_id: SA_ID, tenant_id: null, tenant_codigo: null, tenant_nome: null, senha_hash: 'h:Teste@1234' });
    const r = await entrar();
    expect(r).toMatchObject({ destino: 'plataforma', sessao: { tipo: 'super_admin' } });
    expect(EntrarRespostaSchema.safeParse(r).success).toBe(true);
    expect(tenant.sessoes).toHaveLength(0);
    expect(u.ultimo_login_em).toBeNull();
    expect(senhas.contagem.verificar + senhas.contagem.gastar).toBe(2);
    expect(conferencias).toBe(1);
    expect(mem.auditoria).toContainEqual(expect.objectContaining({ acao: 'sa.login.ok', rota: '/v1/auth/entrar' }));
  });

  it('BKO: o portal auxiliar só recebe o usuário e a empresa que passaram pela conferência do tenant', async () => {
    const { tenant, u, entrar } = await preparar();
    mem.contas.push(contaAdmin(u.tenant_id, u.id, 'Alfa', 'Teste@1234', u.email), contaAdmin(TENANT_B, USU_B, 'Beta', 'Teste@1234', u.email));
    const r = await entrar();
    expect(r).toMatchObject({ destino: 'bko', sessao: { usuario: { id: u.id } }, portal: { empresa: { id: u.tenant_id }, empresas: [{ id: u.tenant_id }] } });
    expect(tenant.sessoes).toHaveLength(1);
    expect(mem.sessoes.size).toBe(1);
    if (r.destino === 'bko') {
      const { refresh_token, ...publica } = r.sessao;
      expect(refresh_token).toBeTruthy();
      expect(EntrarRespostaSchema.safeParse({ ...r, sessao: publica }).success).toBe(true);
      expect(EntrarRespostaSchema.safeParse({ destino: 'plataforma', sessao: r.portal }).success).toBe(false);
    }
  });

  it('senha errada: uma falha HMAC por chamada nas duas origens, inclusive para e-mail ausente', async () => {
    const { tenant, u, senhas, entrar } = await preparar();
    for (const email of [u.email, 'ausente@exemplo.invalid']) {
      const e = await falha(entrar('incorreta', email));
      expect([e.status, e.message]).toEqual([401, 'E-mail ou senha inválidos.']);
      expect(mem.tentativas.get(chaveDeTentativa(SEGREDO, email))?.falhas).toBe(1);
    }
    expect(senhas.contagem.verificar + senhas.contagem.gastar).toBe(4);
    expect(conferencias).toBe(2);
    expect(u.tentativas_falhas).toBe(0);
    expect(tenant.sessoes).toHaveLength(0);
    expect(mem.sessoes.size).toBe(0);
    for (let i = 2; i < 5; i++) expect((await falha(entrar('incorreta'))).status).toBe(401);
    expect((await falha(entrar('incorreta'))).status).toBe(423);
    expect((await falha(entrar())).status).toBe(423);
  });

  it('a senha certa mantém os erros de negócio do tenant; o endpoint só aceita a web', async () => {
    const { u, entrar } = await preparar();
    u.perfil = 'vendedor';
    expect((await falha(entrar())).codigo).toBe('PERFIL_FORA_DO_APP');
    u.perfil = 'admin';
    u.bloqueado_em = relogio();
    expect((await falha(entrar())).status).toBe(423);
    u.bloqueado_em = null;
    u.trocar_senha = true;
    expect((await falha(entrar())).codigo).toBe('SENHA_A_TROCAR');
    expect(EntrarRequestSchema.safeParse({ email: u.email, senha: 'x', app: 'campo' }).success).toBe(false);
    expect(mem.sessoes.size).toBe(0);
  });
});
