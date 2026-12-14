/**
 * T-0209 (v1.0.44; ADR 0078, RN-CORE-32/33/34): login só com e-mail e senha, 1 usuário = 1 empresa. Conformidade dos critérios
 * 2, 3, 4 e 6 pelo caminho real: `createApp` × Core × Postgres com a 0111 (índice global, `tenant_por_email` e
 * `email_em_outra_empresa`). Matriz: docs/testes/T-0209.md.
 *  - E1 401 "E-mail ou senha inválidos." igual (corpo e número de conferências argon2) para e-mail inexistente, senha errada e
 *    empresa encerrada; o tempo de resposta fica na mesma ordem (argon2 real);
 *  - E2 403 EMPRESA_SUSPENSA só com a senha certa (senha errada = o 401 de sempre), sem sessão nem último login;
 *  - E3 "Esqueci a senha": sempre 202 {} (a tela mostra MENSAGEM_ESQUECI_SENHA); e-mail só para o usuário ativo de empresa ativa;
 *  - E4 cadastro e edição com e-mail de outra empresa = 409 USUARIO_EMAIL_EM_OUTRA_EMPRESA com o texto exato; nada gravado;
 *  - E5 fora da unicidade: o super-admin, o provisório do ERP (@sem-email.invalid) e o usuário apagado;
 *  - E6 a sessão aberta antes (JWT e refresh no formato de sempre) continua valendo;
 *  - E7 `codigo_empresa` legado (APK até a v1.0.43): aceito e ignorado, inclusive errado ou fora do formato;
 *  - E8 nenhuma MENSAGEM_* dos contracts começa por prefixo de aviso (`temPrefixoDeAviso` do kit, ADR 0078 D6);
 *  - E9 o "Seu acesso ao Macuxi" não leva o código da empresa.
 */
import { randomUUID } from 'node:crypto';
import * as contratosCatalogo from '@macuxi/catalogo/contracts';
import * as contratosCore from '@macuxi/core/contracts';
import {
  CODIGOS_AUTH,
  CODIGOS_USUARIO,
  MENSAGEM_CREDENCIAIS,
  MENSAGEM_EMAIL_EM_OUTRA_EMPRESA,
  MENSAGEM_EMPRESA_SUSPENSA,
  MENSAGEM_ESQUECI_SENHA,
  SessaoRespostaSchema,
  type SessaoResposta,
} from '@macuxi/core/contracts';
import { semBanco } from '@macuxi/db/teste/estado';
import * as contratosGestor from '@macuxi/gestor/contracts';
import * as contratosIntegracao from '@macuxi/integracao/contracts';
import * as contratosPesquisa from '@macuxi/pesquisa/contracts';
import * as contratosPromotor from '@macuxi/promotor/contracts';
import { temPrefixoDeAviso } from '@macuxi/ui/mobile/puro';
import * as contratosVendedor from '@macuxi/vendedor/contracts';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assinarAcesso, gastarTempoDeSenha, hashSenha, novoRefresh, verificarSenha } from '../../../modules/core/api/seguranca';
import { A, B, comToken, EMAIL_VENDEDOR_B, erroDe, novoIp, SEGREDO_JWT, SENHA, subirApi, type ApiDeTeste } from '../apoio/api';
import { criarEspiaoEmail } from '../apoio/email';
import { camposDeFilial } from '../apoio/filial-usuario';
import { criarSuperAdmin, criarUsuarioNoTenant, entrarNoPortal } from '../apoio/portal';

const EM = (x: string) => `${x}.t0209@exemplo.com.br`;
const SENHA_ERRADA = 'Errada#T0209-0';
const SENHA_NOVA = 'Criada#T0209-b2';
const ADMIN_A = 'admin@exemplo.com.br';
const ADMIN_B = 'admin.b@exemplo.com.br';

/** Os textos exatos do dono do produto (R-20261128-003116), conferidos contra os contracts e contra a resposta. */
const TEXTOS = {
  emOutraEmpresa: 'Este e-mail já está em uso em outra empresa. Use outro e-mail.',
  credenciais: 'E-mail ou senha inválidos.',
  suspensa: 'Sua empresa está suspensa. Fale com o administrador da Macuxi.',
  esqueci: 'Se o e-mail estiver cadastrado, enviamos as instruções.',
} as const;

const mediana = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe.skipIf(semBanco())('T-0209 — login só com e-mail e senha, 1 usuário = 1 empresa (ADR 0078 × createApp real × Postgres 0111)', () => {
  let api: ApiDeTeste;
  const email = criarEspiaoEmail();
  /** Conferências argon2 da última chamada: `verificar` (hash existe) + `gastar` (hash nulo), as duas de custo igual. */
  const conferencias = { n: 0 };
  const senhas = {
    verificar: async (s: string, phc: string) => {
      conferencias.n += 1;
      return verificarSenha(s, phc);
    },
    gastar: async (s: string) => {
      conferencias.n += 1;
      await gastarTempoDeSenha(s);
    },
    hash: (s: string) => hashSenha(s),
  };
  let tokenAdminA = '';
  let tokenAdminB = '';

  const post = (url: string, payload: object, ip = novoIp()) => api.app.inject({ method: 'POST', url, remoteAddress: ip, payload });
  const login = (payload: object) => post('/v1/auth/login', payload);
  /** Status, código, mensagem e detalhes: o que o app recebe (sem nada que dependa da chamada). */
  const resposta = (r: LightMyRequestResponse) => {
    const e = erroDe(r);
    return { status: r.statusCode, codigo: e.codigo, mensagem: e.mensagem, detalhes: e.detalhes };
  };
  const contando = async (fn: () => Promise<LightMyRequestResponse>) => {
    conferencias.n = 0;
    const r = await fn();
    return { r, n: conferencias.n };
  };
  const sessaoDe = (r: LightMyRequestResponse): SessaoResposta => {
    expect(r.statusCode, r.body).toBe(200);
    return SessaoRespostaSchema.parse(r.json());
  };
  const estadoDaEmpresa = (tenantId: string, status: 'ativo' | 'suspenso' | 'encerrado') =>
    api.admin.query('update plataforma.tenant set status = $2 where id = $1', [tenantId, status]);
  const usuarioPorEmail = async (e: string) =>
    (
      await api.admin.query<{ id: string; tenant_id: string; ultimo_login_em: Date | null }>(
        'select id::text, tenant_id::text, ultimo_login_em from core.usuario where lower(email) = lower($1) and deleted_at is null',
        [e],
      )
    ).rows;
  const sessoesDe = async (id: string) => (await api.admin.query<{ n: number }>('select count(*)::int as n from core.sessao where usuario_id = $1', [id])).rows[0]!.n;
  const criarPeloBko = async (token: string, tenantId: string, e: string) =>
    api.chamar(token, { method: 'POST', url: '/v1/core/usuarios', payload: { nome: 'Pessoa Fictícia T0209', email: e, perfil: 'vendedor', senha: 'Inicial#T0209-a1', ...(await camposDeFilial(api.admin, tenantId)) } });

  beforeAll(async () => {
    api = await subirApi({ senhas, email, plataforma: { segredo: () => 'segredo-de-plataforma-do-agente-testes-t0209-com-folga' } });
    tokenAdminA = sessaoDe(await login({ email: ADMIN_A, senha: SENHA, app: 'web' })).access_token;
    tokenAdminB = sessaoDe(await login({ email: ADMIN_B, senha: SENHA, app: 'web' })).access_token;
  }, 180_000);
  afterAll(async () => {
    await api?.fechar();
  });

  it('textos exatos do dono do produto nos contracts (R-20261128-003116)', () => {
    expect({ emOutraEmpresa: MENSAGEM_EMAIL_EM_OUTRA_EMPRESA, credenciais: MENSAGEM_CREDENCIAIS, suspensa: MENSAGEM_EMPRESA_SUSPENSA, esqueci: MENSAGEM_ESQUECI_SENHA }).toEqual(TEXTOS);
    expect(CODIGOS_AUTH.empresaSuspensa).toBe('EMPRESA_SUSPENSA');
    expect(CODIGOS_USUARIO.emailEmOutraEmpresa).toBe('USUARIO_EMAIL_EM_OUTRA_EMPRESA');
  });

  describe('E1 401 "E-mail ou senha inválidos." sem oráculo (critério 3)', () => {
    it('e-mail inexistente, senha errada e empresa encerrada: mesma resposta e as MESMAS 2 conferências argon2', async () => {
      const inexistente = await contando(() => login({ email: EM('ninguem'), senha: SENHA_ERRADA }));
      const errada = await contando(() => login({ email: ADMIN_A, senha: SENHA_ERRADA }));
      await estadoDaEmpresa(B.tenantId, 'encerrado');
      try {
        const encerrada = await contando(() => login({ email: ADMIN_B, senha: SENHA }));
        const esperado = { status: 401, codigo: CODIGOS_AUTH.credenciais, mensagem: TEXTOS.credenciais, detalhes: undefined };
        for (const [nome, x] of [['inexistente', inexistente], ['senha errada', errada], ['empresa encerrada', encerrada]] as const) {
          expect(resposta(x.r), nome).toEqual(esperado);
          expect(x.n, `${nome}: conferências argon2`).toBe(2);
          expect(x.r.body, nome).not.toMatch(/access_token|refresh_token|tenant/);
        }
      } finally {
        await estadoDaEmpresa(B.tenantId, 'ativo');
      }
    });

    it('tempo de resposta na mesma ordem: mediana do e-mail inexistente × a da senha errada (argon2 real) entre 0,5 e 2', async () => {
      const t = { inexistente: [] as number[], errada: [] as number[] };
      for (let i = 0; i < 7; i += 1) {
        for (const [chave, corpo] of [['inexistente', { email: EM(`tempo${i}`), senha: SENHA_ERRADA }], ['errada', { email: 'gerente@exemplo.com.br', senha: SENHA_ERRADA }]] as const) {
          const inicio = performance.now();
          const r = await login(corpo);
          t[chave].push(performance.now() - inicio);
          expect(r.statusCode).toBe(401);
        }
      }
      // a fixture recarregada zera as falhas; o gerente não chega ao bloqueio (7 erradas < 10 e cada uma de um IP)
      await api.admin.query("update core.usuario set tentativas_falhas = 0, bloqueio_ate = null where email = 'gerente@exemplo.com.br'");
      const razao = mediana(t.inexistente) / mediana(t.errada);
      expect(razao, `medianas ${mediana(t.inexistente).toFixed(1)} ms × ${mediana(t.errada).toFixed(1)} ms`).toBeGreaterThan(0.5);
      expect(razao).toBeLessThan(2);
    });

    it('e-mail com maiúsculas e espaços nas pontas entra (normalizado: minúsculas, sem espaços)', async () => {
      const s = sessaoDe(await login({ email: `  ${ADMIN_B.toUpperCase()}  `, senha: SENHA }));
      expect(s.tenant.id).toBe(B.tenantId);
    });
  });

  describe('E2 403 EMPRESA_SUSPENSA só com a senha certa (critério 3)', () => {
    it('senha errada = o 401 de sempre (2 conferências); senha certa = 403 com o texto exato, sem sessão e sem último login', async () => {
      const [u] = await usuarioPorEmail(ADMIN_B);
      const antes = { sessoes: await sessoesDe(u!.id), ultimo: u!.ultimo_login_em };
      await estadoDaEmpresa(B.tenantId, 'suspenso');
      try {
        const errada = await contando(() => login({ email: ADMIN_B, senha: SENHA_ERRADA, app: 'web' }));
        expect(resposta(errada.r)).toEqual({ status: 401, codigo: CODIGOS_AUTH.credenciais, mensagem: TEXTOS.credenciais, detalhes: undefined });
        expect(errada.n).toBe(2);
        const certa = await contando(() => login({ email: ADMIN_B, senha: SENHA, app: 'web' }));
        expect(resposta(certa.r)).toEqual({ status: 403, codigo: 'EMPRESA_SUSPENSA', mensagem: TEXTOS.suspensa, detalhes: undefined });
        expect(certa.n).toBe(2);
        expect(certa.r.body).not.toMatch(/access_token|refresh_token/);
        // "Crie sua senha" usa o mesmo caminho
        const troca = await post('/v1/auth/senha/trocar', { email: ADMIN_B, senha_atual: SENHA, senha_nova: SENHA_NOVA, app: 'web' });
        expect(resposta(troca)).toMatchObject({ status: 403, codigo: 'EMPRESA_SUSPENSA', mensagem: TEXTOS.suspensa });
        const [depois] = await usuarioPorEmail(ADMIN_B);
        expect({ sessoes: await sessoesDe(u!.id), ultimo: depois!.ultimo_login_em }).toEqual(antes);
      } finally {
        await estadoDaEmpresa(B.tenantId, 'ativo');
      }
      expect(sessaoDe(await login({ email: ADMIN_B, senha: SENHA })).tenant.id).toBe(B.tenantId);
    });

    it('a empresa suspensa vem antes do bloqueio do usuário: bloqueado + senha certa = 403 EMPRESA_SUSPENSA', async () => {
      const [u] = await usuarioPorEmail(EMAIL_VENDEDOR_B);
      await api.admin.query('update core.usuario set bloqueado_em = now() where id = $1', [u!.id]);
      await estadoDaEmpresa(B.tenantId, 'suspenso');
      try {
        expect(resposta(await login({ email: EMAIL_VENDEDOR_B, senha: SENHA }))).toMatchObject({ status: 403, codigo: 'EMPRESA_SUSPENSA' });
      } finally {
        await estadoDaEmpresa(B.tenantId, 'ativo');
        await api.admin.query('update core.usuario set bloqueado_em = null where id = $1', [u!.id]);
      }
    });
  });

  describe('E3 "Esqueci a senha" sempre igual (critérios 1 e 3)', () => {
    it('202 {} para existente, inexistente, empresa suspensa e encerrada e com código legado errado; e-mail só para o existente ativo', async () => {
      const id = await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, email: EM('rita'), nome: 'Rita Fictícia', senha: 'Atual#T0209-c3', perfil: 'gerente' });
      const idB = await criarUsuarioNoTenant(api.admin, { tenantId: B.tenantId, email: EM('suspensa'), nome: 'Bia Fictícia', senha: 'Atual#T0209-c3', perfil: 'gerente' });
      const antes = email.anotados.length;
      const respostas: string[] = [];
      respostas.push(`${(await post('/v1/auth/senha/esqueci', { email: EM('ninguem') })).statusCode}`);
      for (const status of ['suspenso', 'encerrado'] as const) {
        await estadoDaEmpresa(B.tenantId, status);
        try {
          const r = await post('/v1/auth/senha/esqueci', { email: EM('suspensa') });
          respostas.push(`${r.statusCode} ${r.body}`);
        } finally {
          await estadoDaEmpresa(B.tenantId, 'ativo');
        }
      }
      const existente = await post('/v1/auth/senha/esqueci', { email: ` ${EM('rita').toUpperCase()} `, codigo_empresa: 'beta' });
      expect(`${existente.statusCode} ${existente.body}`).toBe('202 {}');
      expect(respostas).toEqual(['202', '202 {}', '202 {}']);
      const novos = email.anotados.slice(antes);
      expect(novos.map((m) => m.usuario_id)).toEqual([id]);
      expect(novos.map((m) => m.usuario_id)).not.toContain(idB);
      expect(novos[0]!.dados).not.toHaveProperty('codigo_empresa');
    });
  });

  describe('E4 cadastro com e-mail de outra empresa (critério 2)', () => {
    it('POST no BKO com o e-mail de B (inclusive em maiúsculas) = 409 USUARIO_EMAIL_EM_OUTRA_EMPRESA com o texto exato; nada gravado', async () => {
      for (const e of [ADMIN_B, ADMIN_B.toUpperCase(), EMAIL_VENDEDOR_B]) {
        const r = await criarPeloBko(tokenAdminA, A.tenantId, e);
        expect(resposta(r), e).toEqual({ status: 409, codigo: 'USUARIO_EMAIL_EM_OUTRA_EMPRESA', mensagem: TEXTOS.emOutraEmpresa, detalhes: undefined });
      }
      expect((await usuarioPorEmail(ADMIN_B)).map((u) => u.tenant_id)).toEqual([B.tenantId]);
    });

    it('a mesma empresa continua com o 409 USUARIO_EMAIL_DUPLICADO (vem antes do de outra empresa)', async () => {
      const r = await criarPeloBko(tokenAdminA, A.tenantId, 'gerente@exemplo.com.br');
      expect(`${r.statusCode} ${erroDe(r).codigo}`).toBe(`409 ${CODIGOS_USUARIO.emailDuplicado}`);
    });

    it('editar o e-mail para o de outra empresa = o mesmo 409; o e-mail não muda', async () => {
      const criado = await criarPeloBko(tokenAdminB, B.tenantId, EM('edicao'));
      expect(criado.statusCode, criado.body).toBe(201);
      const id = (criado.json() as { id: string }).id;
      const r = await api.chamar(tokenAdminB, { method: 'PUT', url: `/v1/core/usuarios/${id}`, payload: { email: ADMIN_A } });
      expect(resposta(r)).toEqual({ status: 409, codigo: 'USUARIO_EMAIL_EM_OUTRA_EMPRESA', mensagem: TEXTOS.emOutraEmpresa, detalhes: undefined });
      expect((await usuarioPorEmail(EM('edicao'))).map((u) => u.id)).toEqual([id]);
    });

    it('e-mail livre entra e a pessoa entra só com e-mail e senha, na empresa de quem cadastrou', async () => {
      const r = await criarPeloBko(tokenAdminB, B.tenantId, EM('livre'));
      expect(r.statusCode, r.body).toBe(201);
      const [u] = await usuarioPorEmail(EM('livre'));
      expect(u!.tenant_id).toBe(B.tenantId);
    });
  });

  describe('E5 fora da unicidade (critério 2)', () => {
    it('super-admin com o e-mail de um admin de cliente: os dois existem; o BKO entra na empresa e o portal no super-admin', async () => {
      const senhaSuper = 'SuperAdmin#T0209-k2';
      await criarSuperAdmin(api.admin, { email: ADMIN_A, nome: 'Super Admin Fictício', senha: senhaSuper });
      expect(sessaoDe(await login({ email: ADMIN_A, senha: SENHA, app: 'web' })).tenant.id).toBe(A.tenantId);
      if (api.poolPortal) {
        const portal = await entrarNoPortal(api, ADMIN_A, senhaSuper);
        expect(portal.statusCode, portal.body).toBe(200);
      }
    });

    it('provisório do ERP (@sem-email.invalid) igual nas duas empresas e não entra; apagado libera o e-mail para outra empresa', async () => {
      const prov = 'erp-777@sem-email.invalid';
      await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, email: prov, nome: 'Provisório A', senha: SENHA, perfil: 'vendedor' });
      await criarUsuarioNoTenant(api.admin, { tenantId: B.tenantId, email: prov, nome: 'Provisório B', senha: SENHA, perfil: 'vendedor' });
      expect(resposta(await login({ email: prov, senha: SENHA }))).toMatchObject({ status: 401, codigo: CODIGOS_AUTH.credenciais });

      const apagado = await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, email: EM('mudou'), nome: 'Mudou De Empresa', senha: SENHA, perfil: 'vendedor' });
      expect(resposta(await criarPeloBko(tokenAdminB, B.tenantId, EM('mudou')))).toMatchObject({ status: 409, codigo: 'USUARIO_EMAIL_EM_OUTRA_EMPRESA' });
      await api.admin.query('update core.usuario set deleted_at = now() where id = $1', [apagado]);
      const r = await criarPeloBko(tokenAdminB, B.tenantId, EM('mudou'));
      expect(r.statusCode, r.body).toBe(201);
    });
  });

  describe('E6 a sessão já aberta continua valendo (critério 6)', () => {
    it('JWT e refresh no formato de antes da v1.0.44 (sem `did`, refresh <tenant>.<segredo>): /v1/me/modulos = 200 e o refresh renova', async () => {
      const [u] = await usuarioPorEmail(EMAIL_VENDEDOR_B);
      const versao = (await api.admin.query<{ v: number }>('select sessao_versao as v from core.usuario where id = $1', [u!.id])).rows[0]!.v;
      const refresh = novoRefresh(B.tenantId);
      await api.admin.query(
        "insert into core.sessao (tenant_id, usuario_id, familia_id, token_hash, expira_em) values ($1, $2, $3, $4, now() + interval '20 days')",
        [B.tenantId, u!.id, randomUUID(), refresh.hash],
      );
      const agora = new Date();
      const acesso = assinarAcesso({ sub: u!.id, tid: B.tenantId, perfil: 'vendedor', sv: versao }, agora, new Date(agora.getTime() + 10 * 60_000), SEGREDO_JWT);
      const mods = await api.app.inject({ method: 'GET', url: '/v1/me/modulos', headers: comToken(acesso) });
      expect(mods.statusCode, mods.body).toBe(200);
      const r = await post('/v1/auth/refresh', { refresh_token: refresh.token });
      expect(r.statusCode, r.body).toBe(200);
      const novo = r.json() as { access_token: string };
      expect((await api.app.inject({ method: 'GET', url: '/v1/me/modulos', headers: comToken(novo.access_token) })).statusCode).toBe(200);
    });

    it('a sessão aberta no login com o código legado segue no refresh', async () => {
      const s = sessaoDe(await login({ codigo_empresa: B.codigo, email: ADMIN_B, senha: SENHA }));
      const r = await post('/v1/auth/refresh', { refresh_token: s.refresh_token });
      expect(r.statusCode, r.body).toBe(200);
    });
  });

  describe('E7 `codigo_empresa` legado aceito e ignorado (ADR 0078 D4)', () => {
    it('login: certo, de outra empresa, inexistente ou fora do formato = a mesma sessão da empresa do e-mail', async () => {
      for (const codigo of [A.codigo, B.codigo, 'nao-existe-t0209', 'alfa!', '']) {
        const s = sessaoDe(await login({ codigo_empresa: codigo, email: ADMIN_A, senha: SENHA }));
        expect(s.tenant.id, `código "${codigo}"`).toBe(A.tenantId);
      }
    });

    it('senha errada com código legado = o mesmo 401; campo desconhecido continua 400 (strict)', async () => {
      expect(resposta(await login({ codigo_empresa: 'beta', email: ADMIN_A, senha: SENHA_ERRADA }))).toMatchObject({ status: 401, mensagem: TEXTOS.credenciais });
      expect((await login({ empresa: 'alfa', email: ADMIN_A, senha: SENHA })).statusCode).toBe(400);
    });

    it('"Esqueci" com código legado errado ou fora do formato = 202 {}', async () => {
      for (const codigo of ['beta', 'alfa!', '']) {
        const r = await post('/v1/auth/senha/esqueci', { codigo_empresa: codigo, email: EM('ninguem.legado') });
        expect(`${r.statusCode} ${r.body}`, `código "${codigo}"`).toBe('202 {}');
      }
    });
  });

  describe('E8 avisos sem prefixo (critério 4, ADR 0078 D6)', () => {
    it('nenhuma MENSAGEM_* dos contracts começa por "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso." (temPrefixoDeAviso do kit)', () => {
      const contratos = { core: contratosCore, catalogo: contratosCatalogo, vendedor: contratosVendedor, promotor: contratosPromotor, gestor: contratosGestor, pesquisa: contratosPesquisa, integracao: contratosIntegracao };
      const mensagens = Object.entries(contratos).flatMap(([m, c]) =>
        Object.entries(c as Record<string, unknown>)
          .filter(([nome, v]) => nome.startsWith('MENSAGEM_') && typeof v === 'string')
          .map(([nome, v]) => [`${m}.${nome}`, v as string] as const),
      );
      expect(mensagens.length).toBeGreaterThan(20);
      expect(mensagens.filter(([, v]) => temPrefixoDeAviso(v)).map(([n]) => n)).toEqual([]);
      // a regra do kit pega o que deve pegar
      expect(['Erro. x', 'Atenção: y', 'Sucesso! z', 'pronto. w'].every(temPrefixoDeAviso)).toBe(true);
      expect(temPrefixoDeAviso('Errou a senha.')).toBe(false);
    });
  });

  describe('E9 o e-mail de acesso sem o código da empresa (critério 1, RN-CORE-32)', () => {
    it('"Seu acesso ao Macuxi" do cadastro no BKO: login, senha e validade, sem `codigo_empresa`', async () => {
      tokenAdminA = sessaoDe(await login({ email: ADMIN_A, senha: SENHA, app: 'web' })).access_token;
      const antes = email.anotados.length;
      const r = await criarPeloBko(tokenAdminA, A.tenantId, EM('acesso'));
      expect(r.statusCode, r.body).toBe(201);
      const [m] = email.anotados.slice(antes);
      expect(m).toMatchObject({ modelo: 'acesso_inicial', dados: { login: EM('acesso'), validade_horas: 72 } });
      expect(m!.dados).not.toHaveProperty('codigo_empresa');
    });
  });
});
