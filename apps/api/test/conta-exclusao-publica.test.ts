/**
 * POST /v1/publico/conta/exclusao sem banco real (T-0221, RN-CORE-97 a; desenho docs/desenho/T-0221.md §3.2 e §3.8): a rota chama o
 * serviço do Core (`pedirExclusaoPublica`) com repositórios e senhas em memória; 202 {} em todos os casos, sempre duas conferências
 * de senha e o mesmo piso de tempo; o pedido só sai com a senha certa (atual ou temporária válida), não vencida e com o usuário
 * ativo e sem bloqueio, com a origem `web` e o UUID da página; tenant pelo e-mail; limite por IP e por e-mail; corpo inválido,
 * banco fora e falha; nada de e-mail ou senha no log. O Postgres real está em `conta-exclusao-publica.banco.test.ts`.
 */
import type { DepsPedidoPublico } from '@macuxi/core/api';
import { criarServicoEmailMemoria, ErroHttpModulo, ErroNaoEncontrado, ROTA_CONTA_EXCLUSAO_PUBLICA, type ClienteBanco, type ServicoEmail } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { LIMITE_CONTA_EXCLUSAO_EMAIL_HORA, LIMITE_CONTA_EXCLUSAO_IP_HORA, LIMITE_CONTA_EXCLUSAO_IP_MIN, PISO_CONTA_EXCLUSAO_MS } from '../src/conta-exclusao-publica';
import { bancoFalso, opcoesDeTeste } from './apoio';

const TA = '0a000000-0000-4000-8000-0000000000a1';
const TB = '0a000000-0000-4000-8000-0000000000b1';
const PEDIDO = '0c000000-0000-4000-8000-000000000001';
const HASH = '$argon2id$v=19$m=1,t=1,p=1$c2Fs$aGFzaA';
const HASH_TEMP = '$argon2id$v=19$m=1,t=1,p=1$c2Fs$dGVtcA';
const AGORA = Date.parse('2026-11-30T15:00:00.000Z');

/** O que o repositório do login devolve (só os campos que a conferência usa). */
interface UsuarioFalso {
  id: string;
  senha_hash: string | null;
  senha_temporaria_hash: string | null;
  senha_temporaria_expira_em: Date | null;
  senha_expira_em: Date | null;
  trocar_senha: boolean;
  ultimo_login_em: Date | null;
  ativo: boolean;
  bloqueado_em: Date | null;
  bloqueio_ate: Date | null;
}
const usuario = (id: string, extra: Partial<UsuarioFalso> = {}): UsuarioFalso => ({
  id,
  senha_hash: HASH,
  senha_temporaria_hash: null,
  senha_temporaria_expira_em: null,
  senha_expira_em: null,
  trocar_senha: false,
  ultimo_login_em: new Date(AGORA - 86_400_000),
  ativo: true,
  bloqueado_em: null,
  bloqueio_ate: null,
  ...extra,
});

interface Cenario {
  empresas?: Record<string, { id: string; status: string }>;
  usuarios?: Record<string, Record<string, UsuarioFalso>>;
  erroRegistrar?: Error;
  repetido?: boolean;
  semBanco?: boolean;
  erroFonte?: boolean;
}

function montar(c: Cenario = {}) {
  let instante = AGORA;
  let relogioMs = 0;
  const empresas = c.empresas ?? { 'ana@a.exemplo': { id: TA, status: 'ativo' }, 'bia@b.exemplo': { id: TB, status: 'ativo' } };
  const usuarios = c.usuarios ?? { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1') }, [TB]: { 'bia@b.exemplo': usuario('0b000000-0000-4000-8000-0000000000b1') } };
  const conferencias: string[] = [];
  const esperas: number[] = [];
  const registrados: Array<{ tenant: string; id: string; usuario_id: string; origem: string }> = [];
  const logs: string[] = [];
  const email = criarServicoEmailMemoria();
  /** A porta de e-mail que chegou ao registro do Core em cada pedido (T-0221: o e-mail de recebimento sai na transação). */
  const portasEmail: Array<ServicoEmail | null | undefined> = [];
  const { banco, tenants } = bancoFalso();
  // o cliente do `comTenant` diz de que tenant é: o repositório e o registro recebem a conexão do tenant do e-mail
  const clientes = new Map<string, ClienteBanco>();
  const comTenant = banco.comTenant.bind(banco);
  banco.comTenant = (t, fn) => comTenant(t, () => fn(clientes.get(t) ?? clientes.set(t, { query: async () => ({ rows: [], rowCount: 0 }) }).get(t)!));
  const tenantDoCliente = (db: ClienteBanco) => [...clientes].find(([, v]) => v === db)?.[0] ?? 'nenhum';
  const repos = {
    publico: () => ({
      tenantPorEmail: async (email: string) => {
        if (c.erroFonte) throw Object.assign(new Error('falha com ana@a.exemplo'), { code: '57P01' });
        return empresas[email] ?? null;
      },
    }),
    doTenant: (db: ClienteBanco) => ({ usuarioPorEmail: async (email: string) => usuarios[tenantDoCliente(db)]?.[email] ?? null }),
  } as unknown as NonNullable<DepsPedidoPublico['repos']>;
  const servico: DepsPedidoPublico = {
    repos,
    senhas: {
      verificar: async (senha, phc) => {
        conferencias.push(phc);
        relogioMs += 40;
        return (senha === 'Senha#Certa1' && phc === HASH) || (senha === 'Temporaria#1' && phc === HASH_TEMP);
      },
      gastar: async () => {
        conferencias.push('FALSO');
        relogioMs += 40;
      },
    },
    registrar: async (db, _tx, e) => {
      portasEmail.push(e.email);
      if (c.erroRegistrar) throw c.erroRegistrar;
      registrados.push({ tenant: tenantDoCliente(db), id: e.id, usuario_id: e.usuario_id, origem: e.origem });
      return { pedido: { id: e.id, situacao: 'pedida', pedida_em: new Date(instante).toISOString() }, criado: !c.repetido };
    },
  };
  const app = createApp(
    opcoesDeTeste(undefined, {
      ...(c.semBanco ? {} : { banco }),
      relogio: () => new Date(instante),
      email,
      logger: { level: 'info', stream: { write: (l: string) => void logs.push(l) } },
      contaExclusaoPublica: {
        servico,
        cronometro: () => relogioMs,
        esperar: async (ms) => void esperas.push(ms),
      },
    }),
  );
  const pedir = (corpo: unknown, ip = '10.0.0.1') => app.inject({ method: 'POST', url: ROTA_CONTA_EXCLUSAO_PUBLICA, payload: corpo as object, remoteAddress: ip });
  return { app, pedir, conferencias, esperas, registrados, tenants, logs, email, portasEmail, avancar: (ms: number) => void (instante += ms) };
}

const corpo = (email: string, senha: string, id = PEDIDO) => ({ id, email, senha });

describe('POST /v1/publico/conta/exclusao: 202 {} sempre, no mesmo tempo (RN-CORE-97 a)', () => {
  const casos: Array<[string, Cenario, ReturnType<typeof corpo>]> = [
    ['e-mail sem empresa', {}, corpo('ninguem@x.exemplo', 'Senha#Certa1')],
    ['empresa encerrada', { empresas: { 'ana@a.exemplo': { id: TA, status: 'encerrado' } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['empresa sem o usuário do e-mail', { usuarios: { [TA]: {} } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['senha errada', {}, corpo('ana@a.exemplo', 'Senha#Errada1')],
    ['usuário sem senha (nunca entrou)', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { senha_hash: null }) } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['senha temporária vencida', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { senha_temporaria_hash: HASH_TEMP, senha_temporaria_expira_em: new Date(AGORA - 1) }) } } }, corpo('ana@a.exemplo', 'Temporaria#1')],
    ['senha certa, mas vencida', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { trocar_senha: true, senha_expira_em: new Date(AGORA - 1) }) } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['senha certa, usuário bloqueado', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { bloqueado_em: new Date(AGORA - 60_000) }) } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['senha certa, bloqueio temporário em curso', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { bloqueio_ate: new Date(AGORA + 60_000) }) } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
    ['senha certa, usuário desativado', { usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { ativo: false }) } } }, corpo('ana@a.exemplo', 'Senha#Certa1')],
  ];
  it.each(casos)('%s: 202 {}, duas conferências, piso de tempo e nenhum pedido', async (_n, c, body) => {
    const t = montar(c);
    const r = await t.pedir(body);
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({});
    expect(r.headers['cache-control']).toBe('no-store');
    expect(t.conferencias).toHaveLength(2);
    expect(t.esperas).toEqual([PISO_CONTA_EXCLUSAO_MS - 80]);
    expect(t.registrados).toEqual([]);
    expect(t.portasEmail).toEqual([]);
  });

  it('senha certa: o registro do Core recebe a porta de e-mail do app (o recebimento sai na transação do pedido)', async () => {
    const t = montar();
    expect((await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'))).statusCode).toBe(202);
    expect(t.portasEmail).toHaveLength(1);
    expect(t.portasEmail[0]).toBe(t.email);
  });

  it('senha certa: pedido pelo serviço do Core no tenant do e-mail, origem web e o UUID da página; mesma resposta e o mesmo piso', async () => {
    const t = montar();
    const r = await t.pedir(corpo('  Ana@A.Exemplo ', 'Senha#Certa1'));
    expect([r.statusCode, r.json()]).toEqual([202, {}]);
    expect(t.registrados).toEqual([{ tenant: TA, id: PEDIDO, usuario_id: '0b000000-0000-4000-8000-0000000000a1', origem: 'web' }]);
    expect(t.conferencias).toEqual([HASH, 'FALSO']);
    expect(t.esperas).toEqual([PISO_CONTA_EXCLUSAO_MS - 80]);
  });

  it('senha temporária do "Esqueci a senha" dentro da validade também pede', async () => {
    const t = montar({ usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { senha_temporaria_hash: HASH_TEMP, senha_temporaria_expira_em: new Date(AGORA + 60_000) }) } } });
    expect((await t.pedir(corpo('ana@a.exemplo', 'Temporaria#1'))).statusCode).toBe(202);
    expect(t.registrados).toHaveLength(1);
  });

  it('empresa suspensa com a senha certa grava o pedido (desenho §3.2)', async () => {
    const t = montar({ empresas: { 'ana@a.exemplo': { id: TA, status: 'suspenso' } } });
    expect((await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'))).statusCode).toBe(202);
    expect(t.registrados).toHaveLength(1);
  });

  it('idempotência: pedido repetido (o Core devolve o aberto, criado=false) responde igual', async () => {
    const t = montar({ repetido: true });
    for (let i = 0; i < 2; i++) expect((await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'))).json()).toEqual({});
    expect(t.registrados.map((x) => x.id)).toEqual([PEDIDO, PEDIDO]);
  });

  it.each([
    ['único admin (422 RN-CORE-97)', new ErroHttpModulo(422, 'RN-CORE-97', 'Antes de excluir sua conta, defina outro administrador.')],
    ['id já usado (409 ID_EM_USO)', new ErroHttpModulo(409, 'ID_EM_USO', 'x')],
    ['usuário sumiu (404)', new ErroNaoEncontrado('USUARIO_NAO_ENCONTRADO', 'x')],
  ])('recusa do Core, %s: 202 {} igual (a página não revela)', async (_n, erro) => {
    const t = montar({ erroRegistrar: erro });
    const r = await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'));
    expect([r.statusCode, r.json()]).toEqual([202, {}]);
  });

  it('senha vencida e usuário bloqueado ficam no log como recusado, sem id de pedido', async () => {
    const t = montar({ usuarios: { [TA]: { 'ana@a.exemplo': usuario('0b000000-0000-4000-8000-0000000000a1', { trocar_senha: true, senha_expira_em: new Date(AGORA - 1) }) }, [TB]: { 'bia@b.exemplo': usuario('0b000000-0000-4000-8000-0000000000b1', { bloqueado_em: new Date(AGORA - 1) }) } } });
    await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'));
    await t.pedir(corpo('bia@b.exemplo', 'Senha#Certa1'));
    const linhas = t.logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.msg === 'exclusão de conta pública');
    expect(linhas.map((l) => [l.resultado, l.tenant_id, l.pedido_id ?? null])).toEqual([
      ['recusado', TA, null],
      ['recusado', TB, null],
    ]);
    expect(t.registrados).toEqual([]);
  });

  it('multi-tenant: cada e-mail abre só a transação do próprio tenant', async () => {
    const t = montar();
    await t.pedir(corpo('bia@b.exemplo', 'Senha#Certa1'));
    expect(t.tenants).toEqual([TB]);
    expect(t.registrados.map((r) => r.tenant)).toEqual([TB]);
  });
});

describe('POST /v1/publico/conta/exclusao: limites, corpo, banco e log', () => {
  it(`limite por IP: ${LIMITE_CONTA_EXCLUSAO_IP_MIN} por minuto e ${LIMITE_CONTA_EXCLUSAO_IP_HORA} por hora (429 com Retry-After)`, async () => {
    const t = montar();
    for (let i = 0; i < LIMITE_CONTA_EXCLUSAO_IP_MIN; i++) expect((await t.pedir(corpo(`p${i}@x.exemplo`, 'x'))).statusCode).toBe(202);
    const r = await t.pedir(corpo('p9@x.exemplo', 'x'));
    expect(r.statusCode).toBe(429);
    expect(r.json().codigo).toBe('MUITAS_TENTATIVAS');
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    // outro IP segue livre; passado o minuto, o teto por hora vale
    expect((await t.pedir(corpo('q@x.exemplo', 'x'), '10.0.0.2')).statusCode).toBe(202);
    let aceitos = LIMITE_CONTA_EXCLUSAO_IP_MIN;
    for (let min = 1; aceitos < LIMITE_CONTA_EXCLUSAO_IP_HORA; min++) {
      t.avancar(60_000);
      for (let i = 0; i < LIMITE_CONTA_EXCLUSAO_IP_MIN && aceitos < LIMITE_CONTA_EXCLUSAO_IP_HORA; i++, aceitos++) expect((await t.pedir(corpo(`h${min}.${i}@x.exemplo`, 'x'))).statusCode).toBe(202);
    }
    t.avancar(60_000);
    expect((await t.pedir(corpo('z@x.exemplo', 'x'))).statusCode).toBe(429);
  });

  it(`limite por e-mail: ${LIMITE_CONTA_EXCLUSAO_EMAIL_HORA} por hora, de qualquer IP, na forma normalizada`, async () => {
    const t = montar();
    for (let i = 0; i < LIMITE_CONTA_EXCLUSAO_EMAIL_HORA; i++) expect((await t.pedir(corpo(i % 2 ? 'ANA@a.exemplo' : 'ana@a.exemplo', 'x'), `10.0.1.${i}`)).statusCode).toBe(202);
    expect((await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'), '10.0.2.1')).statusCode).toBe(429);
    expect(t.registrados).toEqual([]);
  });

  it('corpo inválido (sem id, campo a mais) = 400; corpo acima de 2 KB = 413', async () => {
    const t = montar();
    expect((await t.pedir({ email: 'ana@a.exemplo', senha: 'x' })).statusCode).toBe(400);
    expect((await t.pedir({ ...corpo('ana@a.exemplo', 'x'), usuario_id: PEDIDO })).statusCode).toBe(400);
    expect((await t.pedir(corpo('ana@a.exemplo', 'x'.repeat(2100)))).statusCode).toBe(413);
    expect(t.conferencias).toEqual([]);
  });

  it('sem banco = 503; falha do banco = 503 depois do piso, sem e-mail nem senha no log', async () => {
    expect((await montar({ semBanco: true }).pedir(corpo('ana@a.exemplo', 'Senha#Certa1'))).statusCode).toBe(503);
    const t = montar({ erroFonte: true });
    const r = await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'));
    expect(r.statusCode).toBe(503);
    expect(t.esperas).toHaveLength(1);
    const log = t.logs.join('\n');
    expect(log).toContain('57P01');
    expect(log).not.toMatch(/ana@a\.exemplo|Senha#Certa1/i);
  });

  it('o log do pedido leva o resultado, o tenant e o id do pedido, nunca o e-mail nem a senha', async () => {
    const t = montar();
    await t.pedir(corpo('ana@a.exemplo', 'Senha#Certa1'));
    await t.pedir(corpo('ana@a.exemplo', 'Senha#Errada1'));
    const linhas = t.logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.msg === 'exclusão de conta pública');
    expect(linhas.map((l) => [l.resultado, l.tenant_id, l.pedido_id ?? null])).toEqual([
      ['criado', TA, PEDIDO],
      ['credenciais', TA, null],
    ]);
    expect(t.logs.join('\n')).not.toMatch(/ana@a\.exemplo|Senha#Certa1|Senha#Errada1/i);
  });
});
