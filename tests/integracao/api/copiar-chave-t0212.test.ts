/**
 * T-0212 (v1.0.44; ADR 0080, RN-INT-23): copiar a chave de API no portal, ponta a ponta na API REAL (`createApp` com os módulos de
 * `criarModulosApi`, a integração com a porta `ReautenticarAdmin` do `apps/api`, o banco do portal na reautenticação do super-admin,
 * banco efêmero dois-tenants pelo `macuxi_app` com RLS e a 0114). Matriz: docs/testes/T-0212.md.
 *  - K1 a chave gerada na v1.0.44 nasce cifrada (AES-256-GCM, nonce 12 bytes, versão do segredo) e copiável; o admin do BKO copia
 *    com a senha de novo: 200, a chave é a gerada, `Cache-Control: no-store`, auditoria `conector.chave_copiar` sem o valor nem a senha;
 *  - K2 perfil sem `conector.gerenciar` (vendedor e gerente, com a Integração licenciada no perfil): 403 `PERFIL_SEM_ACESSO`, nada auditado;
 *  - K3 senha errada: 422 `senha_incorreta` "Senha incorreta."; 5 erradas seguidas: a seguinte (mesmo a certa) é 429 com
 *    "Muitas tentativas. Tente de novo em alguns minutos."; outro admin não é afetado;
 *  - K4 não copiável = 409 `chave_nao_copiavel` "Esta chave não pode ser copiada. Gere uma vez para poder copiar depois.": a chave da
 *    fixture (anterior à v1.0.44, sem cifra), a atual revogada (o gatilho apaga a cifra) e a revogada na rotação com convivência 0;
 *    na rotação com convivência, a anterior não volta: a cópia devolve só a atual;
 *  - K5 multi-tenant: o admin de B com o id do Conector de A = 404, sem auditoria em A nem em B; a cifra de A levada para a linha de B
 *    não abre (AAD com tenant e credencial) = 503;
 *  - K6 sem vazamento: a chave e a senha não aparecem em nenhuma linha do log (logger real em trace), nem na URL; `no-store` também no
 *    gerar e nas recusas;
 *  - K7 sem `MACUXI_HUB_CHAVE_CIFRA`: gerar continua (201) e a chave sai não copiável (409); a cifra guardada com o segredo ausente
 *    ou com outra versão = 503 com a frase de indisponível;
 *  - K8 portal: o admin do cliente (sessão do portal, empresa escolhida) e o super-admin (cabeçalho da empresa) copiam com a própria
 *    senha; a senha errada do super-admin = 422;
 *  - K9 Integração desligada no tenant: 403 `MODULO_INATIVO`;
 *  - K10 kit × API: os textos do `@macuxi/ui` (TEXTOS_SEGREDO) são as mensagens do domain e as que a API devolve.
 */
import { randomBytes } from 'node:crypto';
import { ChaveCopiada, ChaveNovaConector, ConectorResumo } from '@macuxi/integracao/contracts';
import { MSG_CHAVE_NAO_COPIAVEL, MSG_COPIA_INDISPONIVEL, MSG_MUITAS_TENTATIVAS, MSG_SENHA_INCORRETA } from '../../../modules/integracao/domain';
import { PEPPER_HUB_FIXTURE } from '@macuxi/db/teste';
import { semBanco, estadoBanco } from '@macuxi/db/teste/estado';
import { CABECALHO_TENANT_PLATAFORMA } from '@macuxi/platform-sdk';
import { TEXTOS_SEGREDO } from '@macuxi/ui/web';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { opcoesLogger } from '../../../apps/api/src/config';
import { A, B, erroDe, licenca, novoIp, SENHA, subirApi, type ApiDeTeste, type Tenant } from '../apoio/api';
import { coletor } from '../apoio/coletor-log';
import { criarSuperAdmin, criarUsuarioNoTenant, escolherEmpresa, sessaoDoPortal } from '../apoio/portal';

const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-do-agente-testes-t0212-com-folga';
const CIFRA_V1 = `1:${randomBytes(32).toString('base64')}`;
const CIFRA_SO_V2 = `2:${randomBytes(32).toString('base64')}`;
const ADMIN2_A = { email: 'admin2.t0212@exemplo.com.br', nome: 'Admin Dois Alfa Fictício' };
const PORTAL_A = { email: 'admin.portal.t0212.a@exemplo.com.br', senha: 'PortalA#T0212-ok', nome: 'Admin Portal Alfa Fictício' };
const SUPER = { email: 'super.t0212@macuxi.exemplo', senha: 'Super#T0212-ok-forte', nome: 'Operador Fictício T0212' };
const URL = '/v1/integracao/conectores';
const Lista = z.object({ itens: z.array(ConectorResumo) });
const ACAO_COPIAR = 'conector.chave_copiar';

describe.skipIf(semBanco() || !!SEM_PORTAL)('T-0212 — copiar a chave de API (RN-INT-23) na API montada', () => {
  let api: ApiDeTeste;
  const log = coletor();
  const ambiente: Record<string, string | undefined> = {};
  const VARS = ['MACUXI_HUB_CHAVE_PEPPER', 'MACUXI_HUB_CHAVE_CIFRA', 'MACUXI_JWT_SEGREDO_PLATAFORMA'] as const;
  const tk = { adminA: '', admin2A: '', adminB: '', vendedorA: '', gerenteA: '', portalA: '', superSA: '' };
  /** Toda chave e senha que passou pelo teste: nenhuma pode aparecer no log (K6). */
  const segredos = new Set<string>([SENHA, PORTAL_A.senha, SUPER.senha]);
  let gerada: ChaveNovaConector;

  const conectorA = A.integracao.conector;
  const conectorB = B.integracao.conector;
  const copiar = (token: string, conector: string, senha: string, extra: Record<string, string> = {}) =>
    api.chamar(token, { method: 'POST', url: `${URL}/${conector}/chave/copia`, payload: { senha }, headers: extra, remoteAddress: novoIp() });
  const gerar = async (token: string, conector: string, corpo?: { convivencia_min: number }) => {
    const r = await api.chamar(token, { method: 'POST', url: `${URL}/${conector}/chave`, ...(corpo ? { payload: corpo } : {}) });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.headers['cache-control']).toContain('no-store');
    const k = ChaveNovaConector.parse(r.json());
    segredos.add(k.chave);
    return k;
  };
  const resumo = async (token: string, conector: string) => {
    const r = await api.chamar(token, { method: 'GET', url: URL });
    expect(r.statusCode, r.body).toBe(200);
    return Lista.parse(r.json()).itens.find((c) => c.id === conector);
  };
  const auditorias = async (tenant: Tenant, conector: string) =>
    (
      await api.admin.query<{ usuario_id: string | null; antes: unknown; depois: unknown; ocorrido_em: Date }>(
        'select usuario_id, antes, depois, ocorrido_em from plataforma.auditoria where tenant_id = $1 and entidade_id = $2 and acao = $3 order by ocorrido_em',
        [tenant.tenantId, conector, ACAO_COPIAR],
      )
    ).rows;
  const credAtual = async (tenant: Tenant, conector: string) =>
    (
      await api.admin.query<{ id: string; prefixo: string; chave_cifrada: Buffer | null; chave_nonce: Buffer | null; versao_cifra: number | null; hash_chave: string }>(
        "select id, prefixo, chave_cifrada, chave_nonce, versao_cifra, hash_chave from integracao.credencial where tenant_id = $1 and conector_id = $2 and papel = 'atual' and revogada_em is null and deleted_at is null",
        [tenant.tenantId, conector],
      )
    ).rows[0];
  const recusa = (r: LightMyRequestResponse, status: number, codigo: string, mensagem: string) => {
    expect(r.statusCode, r.body).toBe(status);
    expect(erroDe(r)).toMatchObject({ codigo, mensagem });
    expect(r.body).not.toMatch(/mxc_/);
  };

  beforeAll(async () => {
    for (const v of VARS) ambiente[v] = process.env[v];
    process.env.MACUXI_HUB_CHAVE_PEPPER = PEPPER_HUB_FIXTURE;
    process.env.MACUXI_HUB_CHAVE_CIFRA = CIFRA_V1;
    process.env.MACUXI_JWT_SEGREDO_PLATAFORMA = SEGREDO_PLATAFORMA;
    api = await subirApi({ plataforma: { segredo: () => SEGREDO_PLATAFORMA }, logger: { ...opcoesLogger('trace'), stream: log.stream } });
    await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, ...ADMIN2_A, senha: SENHA });
    await criarUsuarioNoTenant(api.admin, { tenantId: A.tenantId, ...PORTAL_A });
    await criarSuperAdmin(api.admin, SUPER);
    tk.adminA = (await api.sessao('admin@exemplo.com.br', A)).access_token;
    tk.admin2A = (await api.sessao(ADMIN2_A.email, A)).access_token;
    tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
    tk.vendedorA = (await api.sessao('vendedor@exemplo.com.br', A)).access_token;
    tk.gerenteA = (await api.sessao('gerente@exemplo.com.br', A)).access_token;
    // RN-CORE-02: a Integração no tenant e no perfil (vendedor e gerente também: o 403 do K2 é de PERFIL, não de licença)
    for (const [t, token, perfis] of [
      [A, tk.adminA, ['admin', 'vendedor', 'gerente']],
      [B, tk.adminB, ['admin']],
    ] as const) {
      const r = await licenca(api, token, 'tenant', 'integracao', true);
      expect(r.statusCode, `licença integracao em ${t.codigo}: ${r.body}`).toBe(200);
      for (const perfil of perfis) {
        const rp = await licenca(api, token, 'perfil', 'integracao', true, perfil);
        expect(rp.statusCode, `licença do perfil ${perfil} em ${t.codigo}: ${rp.body}`).toBe(200);
      }
    }
    const s = await sessaoDoPortal(api, PORTAL_A.email, PORTAL_A.senha);
    if (s.empresa?.id === A.tenantId) tk.portalA = s.token;
    else {
      const esc = await escolherEmpresa(api, s.token, A.tenantId);
      expect(esc.statusCode, esc.body).toBe(200);
      tk.portalA = (esc.json() as { token: string }).token;
    }
    tk.superSA = (await sessaoDoPortal(api, SUPER.email, SUPER.senha)).token;
  }, 240_000);

  afterAll(async () => {
    await api?.fechar();
    for (const v of VARS) {
      if (ambiente[v] === undefined) delete process.env[v];
      else process.env[v] = ambiente[v];
    }
  });

  it('K4a: a chave da fixture (gerada antes da v1.0.44, sem cifra) = 409 chave_nao_copiavel; o resumo diz chave_copiavel false', async () => {
    expect(await credAtual(A, conectorA)).toMatchObject({ chave_cifrada: null, chave_nonce: null, versao_cifra: null });
    expect((await resumo(tk.adminA, conectorA))?.chave_copiavel).toBe(false);
    const r = await copiar(tk.adminA, conectorA, SENHA);
    recusa(r, 409, 'chave_nao_copiavel', MSG_CHAVE_NAO_COPIAVEL);
    expect(r.headers['cache-control']).toContain('no-store');
    expect(await auditorias(A, conectorA)).toHaveLength(0);
  });

  it('K1: "Gerar nova chave" continua; a nova nasce cifrada e copiável; o admin copia com a senha: 200, a mesma chave, no-store, auditoria sem o valor', async () => {
    gerada = await gerar(tk.adminA, conectorA);
    const cred = await credAtual(A, conectorA);
    expect(cred?.prefixo).toBe(gerada.prefixo);
    expect(cred?.chave_cifrada).toBeInstanceOf(Buffer);
    expect(cred?.chave_nonce?.length).toBe(12);
    expect(cred?.versao_cifra).toBe(1);
    // a cifra não é a chave em claro, nem a contém (critério 1: guarda criptografada)
    expect(cred?.chave_cifrada?.toString('utf8')).not.toContain(gerada.chave);
    expect(cred?.chave_cifrada?.toString('base64')).not.toContain(Buffer.from(gerada.chave).toString('base64'));
    expect((await resumo(tk.adminA, conectorA))?.chave_copiavel).toBe(true);

    const antes = Date.now();
    const r = await copiar(tk.adminA, conectorA, SENHA);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers['cache-control']).toContain('no-store');
    expect(ChaveCopiada.parse(r.json())).toEqual({ chave: gerada.chave, prefixo: gerada.prefixo });
    // a chave copiada autentica no Hub (é a chave de verdade, não um eco)
    const hub = await api.app.inject({
      method: 'GET',
      url: '/integracao/v1/cursores/produto',
      headers: { authorization: `Bearer ${gerada.chave}`, 'x-macuxi-conector-id': A.integracao.identificador },
      remoteAddress: '203.0.113.10',
    });
    expect(hub.statusCode, hub.body).toBe(200);

    const aud = await auditorias(A, conectorA);
    expect(aud).toHaveLength(1);
    const sessaoAdmin = JSON.parse(Buffer.from(tk.adminA.split('.')[1]!, 'base64url').toString()) as { sub: string };
    expect(aud[0]!.usuario_id).toBe(sessaoAdmin.sub);
    expect(aud[0]!.ocorrido_em.getTime()).toBeGreaterThanOrEqual(antes - 5_000);
    expect(aud[0]!.depois).toMatchObject({ identificador: A.integracao.identificador, prefixo: gerada.prefixo });
    const textoAud = JSON.stringify(aud);
    expect(textoAud).not.toContain(gerada.chave);
    expect(textoAud).not.toContain(SENHA);
    expect(textoAud).not.toMatch(/senha|cifr|nonce/i);
  });

  it('K2: vendedor e gerente (Integração licenciada, sem conector.gerenciar) = 403 PERFIL_SEM_ACESSO, nada auditado, nada no corpo', async () => {
    const n = (await auditorias(A, conectorA)).length;
    for (const [quem, token] of [
      ['vendedor', tk.vendedorA],
      ['gerente', tk.gerenteA],
    ] as const) {
      const r = await copiar(token, conectorA, SENHA);
      expect(r.statusCode, `${quem}: ${r.body}`).toBe(403);
      expect(erroDe(r).codigo, quem).toBe('PERFIL_SEM_ACESSO');
      expect(r.body).not.toContain(gerada.chave);
    }
    const sem = await copiar('', conectorA, SENHA);
    expect(sem.statusCode).toBe(401);
    expect(await auditorias(A, conectorA)).toHaveLength(n);
  });

  it('K3: senha errada = 422 e conta; 5 erradas = a seguinte (mesmo a certa) 429 "Muitas tentativas…"; outro admin segue copiando', async () => {
    const n = (await auditorias(A, conectorA)).length;
    for (let i = 1; i <= 5; i++) {
      const r = await copiar(tk.admin2A, conectorA, `Errada#${i}x`);
      recusa(r, 422, 'senha_incorreta', MSG_SENHA_INCORRETA);
      expect(r.headers['cache-control']).toContain('no-store');
    }
    const travado = await copiar(tk.admin2A, conectorA, SENHA);
    recusa(travado, 429, 'muitas_tentativas', 'Muitas tentativas. Tente de novo em alguns minutos.');
    expect(await auditorias(A, conectorA)).toHaveLength(n);
    // o limite é por quem copia: o admin principal não é travado pelas falhas do outro
    const outro = await copiar(tk.adminA, conectorA, SENHA);
    expect(outro.statusCode, outro.body).toBe(200);
    expect(await auditorias(A, conectorA)).toHaveLength(n + 1);
  });

  it('K5: multi-tenant: o admin de B com o Conector de A = 404 (sem chave, sem auditoria); a cifra de A na linha de B não abre (503)', async () => {
    const nA = (await auditorias(A, conectorA)).length;
    const r = await copiar(tk.adminB, conectorA, SENHA);
    expect(r.statusCode, r.body).toBe(404);
    expect(erroDe(r).codigo).toBe('CONECTOR_NAO_ENCONTRADO');
    expect(r.body).not.toContain(gerada.chave);
    expect(await auditorias(A, conectorA)).toHaveLength(nA);
    expect(await auditorias(B, conectorA)).toHaveLength(0);

    // B gera a própria (cifrada); depois a cifra de A é posta na linha atual de B: a AAD (tenant|credencial) não confere
    await gerar(tk.adminB, conectorB);
    const credA = (await credAtual(A, conectorA))!;
    const credB = (await credAtual(B, conectorB))!;
    await api.admin.query('update integracao.credencial set chave_cifrada = $2, chave_nonce = $3, versao_cifra = $4 where id = $1', [credB.id, credA.chave_cifrada, credA.chave_nonce, credA.versao_cifra]);
    const levada = await copiar(tk.adminB, conectorB, SENHA);
    recusa(levada, 503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
    expect(levada.body).not.toContain(gerada.chave);
    expect(await auditorias(B, conectorB)).toHaveLength(0);
  });

  it('K4b: rotação com convivência: a anterior não volta (a cópia é a atual); convivência 0 e revogação apagam a cifra = 409', async () => {
    const velha = gerada;
    const nova = await gerar(tk.adminA, conectorA, { convivencia_min: 60 });
    const anterior = (
      await api.admin.query<{ chave_cifrada: Buffer | null; revogada_em: Date | null }>(
        "select chave_cifrada, revogada_em from integracao.credencial where tenant_id = $1 and conector_id = $2 and papel = 'anterior' and prefixo = $3",
        [A.tenantId, conectorA, velha.prefixo],
      )
    ).rows[0];
    expect(anterior?.revogada_em).toBeNull();
    const r = await copiar(tk.adminA, conectorA, SENHA);
    expect(r.statusCode, r.body).toBe(200);
    expect(ChaveCopiada.parse(r.json()).chave).toBe(nova.chave);
    expect(r.body).not.toContain(velha.chave);

    // convivência 0: a anterior é revogada na hora e a cifra dela some (gatilho da 0114)
    const terceira = await gerar(tk.adminA, conectorA, { convivencia_min: 0 });
    const revogada = (
      await api.admin.query<{ chave_cifrada: Buffer | null; revogada_em: Date | null }>(
        'select chave_cifrada, revogada_em from integracao.credencial where tenant_id = $1 and conector_id = $2 and prefixo = $3',
        [A.tenantId, conectorA, nova.prefixo],
      )
    ).rows[0];
    expect(revogada?.revogada_em).not.toBeNull();
    expect(revogada?.chave_cifrada).toBeNull();
    gerada = terceira;

    // a atual revogada (fora da rotação): sem chave copiável = 409, nunca a revogada
    const atual = (await credAtual(A, conectorA))!;
    await api.admin.query('update integracao.credencial set revogada_em = now() where id = $1', [atual.id]);
    expect((await api.admin.query('select chave_cifrada from integracao.credencial where id = $1', [atual.id])).rows[0]).toEqual({ chave_cifrada: null });
    const r2 = await copiar(tk.adminA, conectorA, SENHA);
    recusa(r2, 409, 'chave_nao_copiavel', MSG_CHAVE_NAO_COPIAVEL);
    expect(r2.body).not.toContain(terceira.chave);
  });

  it('K7: sem MACUXI_HUB_CHAVE_CIFRA gerar continua (201) e a chave sai não copiável (409); cifra guardada sem o segredo ou só com outra versão = 503', async () => {
    delete process.env.MACUXI_HUB_CHAVE_CIFRA;
    try {
      const semCifra = await gerar(tk.adminA, conectorA);
      expect(await credAtual(A, conectorA)).toMatchObject({ prefixo: semCifra.prefixo, chave_cifrada: null, versao_cifra: null });
      expect((await resumo(tk.adminA, conectorA))?.chave_copiavel).toBe(false);
      recusa(await copiar(tk.adminA, conectorA, SENHA), 409, 'chave_nao_copiavel', MSG_CHAVE_NAO_COPIAVEL);

      // cifra já guardada (gerada com o segredo) e o segredo some do servidor: 503, nada auditado
      process.env.MACUXI_HUB_CHAVE_CIFRA = CIFRA_V1;
      gerada = await gerar(tk.adminA, conectorA);
      delete process.env.MACUXI_HUB_CHAVE_CIFRA;
      const n = (await auditorias(A, conectorA)).length;
      const r = await copiar(tk.adminA, conectorA, SENHA);
      recusa(r, 503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
      expect(r.headers['cache-control']).toContain('no-store');
      // segredo só com a versão 2 (a 1 saiu da lista): a cifra da versão 1 não abre = 503
      process.env.MACUXI_HUB_CHAVE_CIFRA = CIFRA_SO_V2;
      recusa(await copiar(tk.adminA, conectorA, SENHA), 503, 'servico_indisponivel', MSG_COPIA_INDISPONIVEL);
      // rotação do segredo: as duas versões, a 1 ainda decifra
      process.env.MACUXI_HUB_CHAVE_CIFRA = `${CIFRA_V1},${CIFRA_SO_V2}`;
      const ok = await copiar(tk.adminA, conectorA, SENHA);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ChaveCopiada.parse(ok.json()).chave).toBe(gerada.chave);
      expect(await auditorias(A, conectorA)).toHaveLength(n + 1);
    } finally {
      process.env.MACUXI_HUB_CHAVE_CIFRA = CIFRA_V1;
    }
  });

  it('K8: portal: o admin do cliente (empresa escolhida) e o super-admin (cabeçalho da empresa) copiam com a própria senha; senha errada do super-admin = 422', async () => {
    gerada = await gerar(tk.adminA, conectorA);
    const doPortal = await copiar(tk.portalA, conectorA, PORTAL_A.senha, { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId });
    expect(doPortal.statusCode, doPortal.body).toBe(200);
    expect(doPortal.headers['cache-control']).toContain('no-store');
    expect(ChaveCopiada.parse(doPortal.json()).chave).toBe(gerada.chave);
    // a senha do outro admin não vale para o admin do portal
    recusa(await copiar(tk.portalA, conectorA, 'Outra#Senha-1', { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId }), 422, 'senha_incorreta', MSG_SENHA_INCORRETA);

    const errada = await copiar(tk.superSA, conectorA, 'Errada#Super-1', { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId });
    recusa(errada, 422, 'senha_incorreta', MSG_SENHA_INCORRETA);
    const sa = await copiar(tk.superSA, conectorA, SUPER.senha, { [CABECALHO_TENANT_PLATAFORMA]: A.tenantId });
    expect(sa.statusCode, sa.body).toBe(200);
    expect(sa.headers['cache-control']).toContain('no-store');
    expect(ChaveCopiada.parse(sa.json()).chave).toBe(gerada.chave);
    const aud = JSON.stringify(await auditorias(A, conectorA));
    expect(aud).not.toContain(gerada.chave);
    expect(aud).not.toContain(SUPER.senha);
    // super-admin com o cabeçalho de B não acha o Conector de A
    expect((await copiar(tk.superSA, conectorA, SUPER.senha, { [CABECALHO_TENANT_PLATAFORMA]: B.tenantId })).statusCode).toBe(404);
  });

  it('K6: sem vazamento: nenhuma chave nem senha em linha alguma do log (logger real em trace); a chave nunca vai na URL', async () => {
    expect(log.linhas.length).toBeGreaterThan(0);
    const vazou = log.linhas.filter((l) => [...segredos].some((s) => l.includes(s)));
    expect(vazou).toEqual([]);
    expect(log.linhas.some((l) => /mxc_[A-Za-z0-9_-]{20,}/.test(l))).toBe(false);
    // a URL da cópia só leva o id do Conector (a senha e a chave vão no corpo)
    const urls = log.json().map((l) => (l.req as { url?: string } | undefined)?.url).filter((u): u is string => typeof u === 'string' && u.includes('/chave/copia'));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).toMatch(/^\/v1\/integracao\/conectores\/[0-9a-f-]{36}\/chave\/copia$/);
  });

  it('K9: Integração desligada no tenant = 403 MODULO_INATIVO na cópia (a chave não sai)', async () => {
    const r = await licenca(api, tk.adminB, 'tenant', 'integracao', false);
    expect(r.statusCode, r.body).toBe(200);
    const c = await copiar(tk.adminB, conectorB, SENHA);
    expect(c.statusCode, c.body).toBe(403);
    expect(erroDe(c).codigo).toBe('MODULO_INATIVO');
    expect(c.body).not.toMatch(/mxc_/);
  });
});

describe('T-0212 K10 — kit × API: os textos da cópia no @macuxi/ui são as mensagens do domain da integração', () => {
  it('não copiável, senha incorreta, muitas tentativas e indisponível: a mesma frase nos dois lados', () => {
    expect(TEXTOS_SEGREDO.naoCopiavel).toBe(MSG_CHAVE_NAO_COPIAVEL);
    expect(TEXTOS_SEGREDO.senhaIncorreta).toBe(MSG_SENHA_INCORRETA);
    expect(TEXTOS_SEGREDO.bloqueado).toBe(MSG_MUITAS_TENTATIVAS);
    expect(TEXTOS_SEGREDO.indisponivel).toBe(MSG_COPIA_INDISPONIVEL);
    // as frases do dono do produto (T-0212 critério 5 e a frase do 429)
    expect(MSG_CHAVE_NAO_COPIAVEL).toBe('Esta chave não pode ser copiada. Gere uma vez para poder copiar depois.');
    expect(MSG_MUITAS_TENTATIVAS).toBe('Muitas tentativas. Tente de novo em alguns minutos.');
  });
});
