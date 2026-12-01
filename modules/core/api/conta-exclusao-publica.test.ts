/**
 * Serviço público do pedido de exclusão (RN-CORE-97 a; T-0221): a conferência é a do login. Sem banco: repositórios e senhas em memória,
 * para contar as conferências (tempo constante) e provar que senha vencida e usuário bloqueado não gravam pedido.
 */
import { ErroHttpModulo, type AcessoBanco, type ClienteBanco, type ServicoEmail } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { pedirExclusaoPublica } from './conta-exclusao-publica';
import type { FabricaRepositorios, UsuarioLogin } from './repositorio';

const AGORA = new Date('2026-11-30T20:00:00.000Z');
const ID = '0e900000-0000-4000-8000-0000000000a1';
const TENANT = '0e900000-0000-4000-8000-0000000000b1';
const futuro = new Date(AGORA.getTime() + 3_600_000);
const passado = new Date(AGORA.getTime() - 3_600_000);

const usuario = (o: Partial<UsuarioLogin> = {}): UsuarioLogin =>
  ({
    id: '0e900000-0000-4000-8000-000000000001',
    nome: 'Maria',
    nome_curto: null,
    email: 'maria@empresa.com',
    perfil: 'vendedor',
    senha_hash: 'hash:certa',
    ativo: true,
    bloqueado_em: null,
    bloqueio_ate: null,
    tentativas_falhas: 0,
    ultimo_login_em: AGORA,
    trocar_senha: false,
    senha_expira_em: null,
    senha_temporaria_hash: null,
    senha_temporaria_expira_em: null,
    senha_temporaria_criada_em: null,
    sessao_versao: 1,
    ...o,
  }) as UsuarioLogin;

function montar(o: { tenant?: { id: string; status: string } | null; usuario?: UsuarioLogin | null; recusa?: ErroHttpModulo; criado?: boolean } = {}) {
  const contagem = { verificar: 0, gastar: 0, registrar: 0, tentativasGravadas: 0, emailRecebido: undefined as unknown };
  const banco = { comTenant: async (_id: string, fn: (db: ClienteBanco) => Promise<unknown>) => fn({} as ClienteBanco) } as unknown as AcessoBanco;
  const repos = {
    publico: () => ({ tenantPorEmail: async () => (o.tenant === undefined ? { id: TENANT, status: 'ativo' } : o.tenant), tenantParaExibicao: async () => null }),
    doTenant: () => ({
      usuarioPorEmail: async () => (o.usuario === undefined ? usuario() : o.usuario),
      gravarTentativas: async () => void contagem.tentativasGravadas++,
    }),
  } as unknown as FabricaRepositorios;
  const senhas = {
    verificar: async (s: string, phc: string) => (contagem.verificar++, phc === `hash:${s}`),
    gastar: async () => void contagem.gastar++,
  };
  const registrar = async (_db: unknown, _tx: unknown, entrada: { email?: unknown }) => {
    contagem.registrar++;
    contagem.emailRecebido = entrada.email;
    if (o.recusa) throw o.recusa;
    return { pedido: { id: ID, situacao: 'pedida' as const, pedida_em: AGORA.toISOString() }, criado: o.criado ?? true };
  };
  const publicador = () => ({ publicar: async () => ({}) }) as never;
  const pedir = (senha = 'certa', email?: ServicoEmail) => pedirExclusaoPublica(banco, { id: ID, email: ' Maria@Empresa.com ', senha, agora: AGORA, publicador, servicoEmail: email }, { repos, senhas, registrar: registrar as never });
  return { pedir, contagem };
}

describe('RN-CORE-97 (a): pedido pela página pública, com a conferência do login', () => {
  it('RN-CORE-97 (a): e-mail e senha certos gravam o pedido (origem web)', async () => {
    const m = montar();
    expect(await m.pedir()).toEqual({ resultado: 'criado', tenantId: TENANT });
    expect(m.contagem.registrar).toBe(1);
  });
  it('RN-CORE-97 (a): a porta de e-mail segue até o serviço do pedido (o "recebida" entra na mesma transação)', async () => {
    const porta = { disponivel: () => true, enfileirar: async () => 'enfileirado' as const };
    const m = montar();
    await m.pedir('certa', porta);
    expect(m.contagem.emailRecebido).toBe(porta);
  });
  it('RN-CORE-97 (b): pedido já aberto volta como repetido', async () => {
    expect((await montar({ criado: false }).pedir()).resultado).toBe('repetido');
  });
  it('RN-CORE-97 (a): senha errada, e-mail sem usuário e empresa inexistente ou encerrada não gravam nada', async () => {
    for (const m of [montar(), montar({ usuario: null }), montar({ tenant: null }), montar({ tenant: { id: TENANT, status: 'encerrado' } })]) {
      const r = await m.pedir('errada');
      expect(['credenciais', 'sem_empresa']).toContain(r.resultado);
      expect(m.contagem.registrar).toBe(0);
    }
  });
  it('RN-CORE-97 (a): a senha temporária do "Esqueci a senha" vale só dentro da validade', async () => {
    const valida = montar({ usuario: usuario({ senha_hash: 'hash:outra', senha_temporaria_hash: 'hash:temp', senha_temporaria_expira_em: futuro }) });
    expect((await valida.pedir('temp')).resultado).toBe('criado');
    const vencida = montar({ usuario: usuario({ senha_hash: 'hash:outra', senha_temporaria_hash: 'hash:temp', senha_temporaria_expira_em: passado }) });
    expect((await vencida.pedir('temp')).resultado).toBe('recusado');
    expect(vencida.contagem.registrar).toBe(0);
  });
  it('RN-CORE-97 (a): senha expirada (RN-CORE-34) com a senha certa não grava pedido', async () => {
    const m = montar({ usuario: usuario({ trocar_senha: true, senha_expira_em: passado }) });
    expect((await m.pedir()).resultado).toBe('recusado');
    expect(m.contagem.registrar).toBe(0);
  });
  it('RN-CORE-97 (a): usuário bloqueado (administrador ou tentativas) ou desativado não grava pedido', async () => {
    for (const u of [usuario({ bloqueado_em: passado }), usuario({ bloqueio_ate: futuro }), usuario({ ativo: false })]) {
      const m = montar({ usuario: u });
      expect((await m.pedir()).resultado).toBe('recusado');
      expect(m.contagem.registrar).toBe(0);
    }
  });
  it('RN-CORE-97 (a) e RN-CORE-85: usuário sem acesso ao sistema (só cadastro) não grava pedido, como no login', async () => {
    const m = montar({ usuario: usuario({ acessa_sistema: false }) });
    expect((await m.pedir()).resultado).toBe('recusado');
    expect(m.contagem.registrar).toBe(0);
  });
  it('RN-CORE-97 (a): a tentativa não conta para o bloqueio do login', async () => {
    const m = montar();
    await m.pedir('errada');
    expect(m.contagem.tentativasGravadas).toBe(0);
  });
  it('RN-CORE-97 (a): tempo constante, sempre duas conferências de senha (existindo o usuário ou não)', async () => {
    const casos = [montar(), montar({ usuario: null }), montar({ tenant: null }), montar({ usuario: usuario({ senha_hash: null }) })];
    for (const m of casos) {
      await m.pedir('errada');
      expect(m.contagem.verificar + m.contagem.gastar).toBe(2);
    }
  });
  it('RN-CORE-97 (d): recusa da regra (único administrador) não grava e não revela', async () => {
    const m = montar({ recusa: new ErroHttpModulo(422, 'RN-CORE-97', 'Antes de excluir sua conta, defina outro administrador.') });
    expect((await m.pedir()).resultado).toBe('recusado');
  });
  it('RN-CORE-97: falha de infraestrutura sobe (a rota responde 503 no mesmo tempo)', async () => {
    const m = montar({ recusa: new ErroHttpModulo(503, 'X', 'falha') });
    await expect(m.pedir()).rejects.toMatchObject({ status: 503 });
  });
});
