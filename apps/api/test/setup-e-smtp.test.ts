import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CODIGOS_BANCO_DADOS,
  CODIGOS_SETUP_SMTP,
  MENSAGEM_SMTP_ACEITA,
  ROTAS_SETUP,
  ROTAS_SMTP_PLATAFORMA,
  type AcessoPortalAutenticado,
} from '@macuxi/platform-sdk';
import { createApp } from '../src/app';
import { criarClienteDbctlSocket } from '../src/banco-dados-cliente';
import { decodificarBase32, gerarCodigoTotpPasso } from '../src/banco-dados-totp';
import type { FontePlataforma } from '../src/plataforma';
import { detectarModoServidor } from '../src/setup/estado';
import { criarAppSetup } from '../src/setup/rotas';

interface ModuloDbctlSetup {
  criarControladorDbctl(op?: Record<string, unknown>): {
    processarMensagem(req: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  iniciarServidorDbctl(op?: Record<string, unknown>): Promise<{ socketPath: string; fechar(): Promise<void> }>;
}

const CAMINHO_DBCTL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../scripts/deploy/producao/dbctl-servidor.mjs',
);
const { criarControladorDbctl, iniciarServidorDbctl } = (await import(pathToFileURL(CAMINHO_DBCTL).href)) as ModuloDbctlSetup;

const DESTINO = {
  host: '10.42.0.55',
  porta: 5432,
  banco: 'macuxi_fdv',
  volume_gib: 50,
  admin_usuario: 'pgadmin',
  admin_senha: 'Admin-PG-Secret#2026',
};

const SEGREDO_TOTP_BASE32 = 'JBSWY3DPEHPK3PXP';
const MASTER: AcessoPortalAutenticado = {
  tipo: 'super_admin',
  id: '11111111-1111-4111-8111-111111111111',
  sessao_id: '22222222-2222-4222-8222-222222222222',
};

const limpezas: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (limpezas.length > 0) {
    const fn = limpezas.pop()!;
    await fn().catch(() => undefined);
  }
});

async function montarDbctlReal(op: { agora?: () => Date; senhasRecebidas?: string[] } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'api-setup-smtp-'));
  const dirConfig = path.join(base, 'etc-fdv');
  const dirApp = path.join(base, 'opt-fdv');
  const dirTmpBase = path.join(base, 'tmp');
  const socketPath = path.join(base, 'fdv.sock');
  mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
  mkdirSync(dirApp, { recursive: true, mode: 0o750 });
  mkdirSync(dirTmpBase, { recursive: true, mode: 0o700 });

  const chave = randomBytes(32);
  const caminhoChave = path.join(dirConfig, 'dbctl-master.key');
  writeFileSync(caminhoChave, chave.toString('hex'), { mode: 0o600 });

  const controlador = criarControladorDbctl({
    dirConfig,
    dirApp,
    dirTmpBase,
    caminhoChave,
    caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
    caminhoLock: path.join(base, 'vm.lock'),
    conferirRota: false,
    exigirVector: false,
    ...(op.agora ? { relogio: op.agora } : {}),
    sondarDestino: async () => ({
      versao_pg: '16.6',
      tls: true,
      tls_verificado: true,
      latencia_ms: 5,
      createdb: true,
      createrole: true,
      banco_existe: false,
      banco_tem_dados: false,
      tabelas_existentes: 0,
      espaco_livre_bytes: 50 * 1024 ** 3,
      tamanho_atual_bytes: 0,
      vector_versao: null,
    }),
    executarPreparo: async (_dest: unknown, modo: string) => ({
      banco_criado: true,
      ultima_migracao: '0137_plataforma_usuarios',
      papeis_ok: true,
      rls_violacoes: 0,
      vector_versao: null,
      vector_aviso: 'Extensão pgvector ausente; prosseguindo com aviso.',
      modo_preparo: modo,
      tabelas_copiadas: 0,
      duracao_ms: 15,
    }),
    recriarServicos: async () => undefined,
    sondarSaude: async () => ({ ok: true, versao: 'v1.0.70' }),
    testarConexaoSmtp: async (cfg: { senha: string }) => {
      op.senhasRecebidas?.push(cfg.senha);
      return { ok: true, categoria: 'ok', mensagem: 'Conexão TLS e autenticação SMTP validadas com sucesso.', latencia_ms: 11 };
    },
    enviarTesteSmtp: async (cfg: { senha: string }) => {
      op.senhasRecebidas?.push(cfg.senha);
      return { ok: true, categoria: 'ok', mensagem: MENSAGEM_SMTP_ACEITA, aceita_pelo_servidor: true, latencia_ms: 19 };
    },
  });

  const srv = await iniciarServidorDbctl({ socketPath, controlador });
  limpezas.push(async () => {
    await srv.fechar();
    rmSync(base, { recursive: true, force: true });
  });

  return {
    base,
    dirConfig,
    dirApp,
    socketPath,
    controlador,
    cliente: criarClienteDbctlSocket(socketPath),
    caminhoSetupConcluido: path.join(dirConfig, 'setup-concluido.json'),
  };
}

describe('detectarModoServidor: boot sem PG/SMTP e trava permanente pós-setup-concluido.json', () => {
  it('entra em primeira_configuracao em produção sem banco ou com MACUXI_MODO_SETUP=1 e jamais reabre após setup-concluido.json', () => {
    expect(detectarModoServidor({ NODE_ENV: 'production' }, { setupConcluido: false })).toBe('primeira_configuracao');
    expect(detectarModoServidor({ MACUXI_MODO_SETUP: '1' }, { setupConcluido: false })).toBe('primeira_configuracao');
    expect(
      detectarModoServidor(
        { NODE_ENV: 'production', MACUXI_PG_HOST: '10.0.0.5', MACUXI_PG_APP_SENHA: 'ok' },
        { setupConcluido: true },
      ),
    ).toBe('operacao');
    // Se setup-concluido.json existe e o PG cai / some do env (mesmo com MACUXI_MODO_SETUP=1): manutencao_banco, JAMAIS primeira_configuracao!
    expect(detectarModoServidor({ NODE_ENV: 'production', MACUXI_MODO_SETUP: '1' }, { setupConcluido: true })).toBe('manutencao_banco');
    expect(detectarModoServidor({ NODE_ENV: 'production' }, { setupConcluido: true })).toBe('manutencao_banco');
  });
});

describe('API Primeira Configuração (/v1/setup/*): boot sem PG/SMTP, token uso único/expirado e trava definitiva', () => {
  it('sobe sem PostgreSQL/SMTP, exige token uso único, conclui setup e bloqueia reabertura com 403 SETUP_ENCERRADO', async () => {
    let agoraMs = Date.parse('2026-12-08T02:00:00.000Z');
    const relogio = () => new Date(agoraMs);
    const senhasUsadas: string[] = [];
    const dbctl = await montarDbctlReal({ agora: relogio, senhasRecebidas: senhasUsadas });

    const superAdminsCriados: Array<{ nome: string; email: string }> = [];
    const app = criarAppSetup({
      modo: 'primeira_configuracao',
      versao: '1.0.70',
      clienteDbctl: dbctl.cliente,
      caminhoSetupConcluido: dbctl.caminhoSetupConcluido,
      relogio,
      criarPrimeiroSuperAdmin: async (e) => {
        superAdminsCriados.push({ nome: e.nome, email: e.email });
        return { super_admin_id: '33333333-3333-4333-8333-333333333333', resultado: 'criado' };
      },
    });
    limpezas.push(() => app.close());

    // 1. /v1/saude responde 200 sem banco
    const rSaude = await app.inject({ method: 'GET', url: '/v1/saude' });
    expect(rSaude.statusCode).toBe(200);
    expect(rSaude.json()).toMatchObject({
      ok: true,
      modo: 'primeira_configuracao',
      dependencias: { banco: 'pendente' },
    });

    // 2. Estado inicial sem autenticação
    const rEst0 = await app.inject({ method: 'GET', url: ROTAS_SETUP.estado });
    expect(rEst0.statusCode).toBe(200);
    expect(rEst0.json()).toMatchObject({
      modo: 'primeira_configuracao',
      sessao_autenticada: false,
      produto: 'fdv',
      etapas: { banco: 'pendente', smtp: 'pendente', superadmin: 'pendente' },
    });

    // 3. Rota protegida sem sessão -> 401
    const rSemSessao = await app.inject({ method: 'GET', url: ROTAS_SETUP.smtp });
    expect(rSemSessao.statusCode).toBe(401);
    expect(rSemSessao.json().codigo).toBe(CODIGOS_SETUP_SMTP.setupNaoAutorizado);

    // 4. Token expirado -> 403 SETUP_CODIGO_EXPIRADO
    const codExp = await dbctl.controlador.processarMensagem({ verbo: 'setup_gerar_codigo', ttl_minutos: 5 });
    agoraMs += 6 * 60_000;
    const rExp = await app.inject({ method: 'POST', url: ROTAS_SETUP.autorizar, payload: { codigo: codExp.codigo } });
    expect(rExp.statusCode).toBe(403);
    expect(rExp.json().codigo).toBe(CODIGOS_SETUP_SMTP.codigoExpirado);

    // 5. Token válido uso único -> 200; reuso -> 403 SETUP_CODIGO_JA_USADO
    const codOk = await dbctl.controlador.processarMensagem({ verbo: 'setup_gerar_codigo', ttl_minutos: 15 });
    const rAuth = await app.inject({ method: 'POST', url: ROTAS_SETUP.autorizar, payload: { codigo: codOk.codigo } });
    expect(rAuth.statusCode).toBe(200);
    const { token } = rAuth.json();
    expect(typeof token).toBe('string');

    const rReuso = await app.inject({ method: 'POST', url: ROTAS_SETUP.autorizar, payload: { codigo: codOk.codigo } });
    expect(rReuso.statusCode).toBe(403);
    expect(rReuso.json().codigo).toBe(CODIGOS_SETUP_SMTP.codigoJaUsado);

    const headers = { 'x-macuxi-setup-token': token };

    // 6. Banco: testar -> preparar (primeira_instalacao) -> ativar
    const rTestar = await app.inject({ method: 'POST', url: ROTAS_SETUP.bancoTestar, headers, payload: { destino: DESTINO } });
    expect(rTestar.statusCode).toBe(200);
    const opId = rTestar.json().operacao_id;

    const rPrep = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.bancoPreparar,
      headers,
      payload: { operacao_id: opId, destino: DESTINO, modo_preparo: 'primeira_instalacao' },
    });
    expect(rPrep.statusCode).toBe(200);

    const rAtiv = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.bancoAtivar,
      headers,
      payload: { operacao_id: opId, destino: DESTINO },
    });
    expect(rAtiv.statusCode).toBe(200);

    // 7. SMTP no setup: salvar + testar-conexao sem reenviar senha + enviar-teste
    const senhaSmtp = 'S3nh4-Smtp-Wizard#2026';
    const rSmtpSalvar = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.smtpSalvar,
      headers,
      payload: {
        host: 'smtp.provedor.test',
        porta: 587,
        tls: 'starttls',
        usuario: 'envio@macuxifdv.com.br',
        senha: senhaSmtp,
        remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
        escopo: 'produto',
      },
    });
    expect(rSmtpSalvar.statusCode).toBe(200);
    expect(rSmtpSalvar.json()).toMatchObject({ status: 'ativo', tem_senha: true });
    expect(JSON.stringify(rSmtpSalvar.json())).not.toContain(senhaSmtp);

    const rSmtpEnvio = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.smtpEnviarTeste,
      headers,
      payload: {
        host: 'smtp.provedor.test',
        porta: 587,
        tls: 'starttls',
        usuario: 'envio@macuxifdv.com.br',
        remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
        escopo: 'produto',
        destinatario: 'destinatario@empresa.com.br',
      },
    });
    expect(rSmtpEnvio.statusCode).toBe(200);
    expect(rSmtpEnvio.json()).toMatchObject({ ok: true, aceita_pelo_servidor: true });
    expect(rSmtpEnvio.json().mensagem).toContain('Mensagem aceita pelo servidor SMTP');
    expect(senhasUsadas).toEqual([senhaSmtp]);

    // 8. Concluir setup: recusa senha < 12 e depois conclui criando 1º Superadmin
    const rCurta = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.concluir,
      headers,
      payload: { nome: 'Alexandre', email: 'alexandre@macuxifdv.com.br', senha: 'curta' },
    });
    expect(rCurta.statusCode).toBe(400);

    const rConcluir = await app.inject({
      method: 'POST',
      url: ROTAS_SETUP.concluir,
      headers,
      payload: { nome: 'Alexandre', email: 'alexandre@macuxifdv.com.br', senha: 'SenhaSuperAdminForte#2026' },
    });
    expect(rConcluir.statusCode).toBe(200);
    expect(superAdminsCriados).toEqual([{ nome: 'Alexandre', email: 'alexandre@macuxifdv.com.br' }]);
    expect(existsSync(dbctl.caminhoSetupConcluido)).toBe(true);

    // 9. Pós-conclusão: /v1/setup/* retorna 403 SETUP_ENCERRADO e /v1/saude entra em manutencao_banco (nunca reabre setup!)
    const rBloq1 = await app.inject({ method: 'GET', url: ROTAS_SETUP.estado, headers });
    expect(rBloq1.statusCode).toBe(403);
    expect(rBloq1.json().codigo).toBe(CODIGOS_SETUP_SMTP.setupEncerrado);

    const rSaudePos = await app.inject({ method: 'GET', url: '/v1/saude' });
    expect(rSaudePos.json().modo).toBe('manutencao_banco');
  });
});

describe('Painel SMTP pós-setup (/v1/plataforma/smtp/*): Master + 2FA + preservação de senha mascarada + zero vazamento', () => {
  it('exige Master + 2FA quando ativo, preserva senha mascarada na edição/teste e bloqueia /v1/setup/* em operação', async () => {
    const agora = new Date('2026-12-08T02:30:00.000Z');
    const senhasUsadas: string[] = [];
    const dbctl = await montarDbctlReal({ agora: () => agora, senhasRecebidas: senhasUsadas });

    let atorAtual: AcessoPortalAutenticado | null = MASTER;
    let perfilAtual: 'superadmin' | 'administrador' = 'superadmin';
    const fontePlataforma: FontePlataforma = {
      tenantAtivo: async () => true,
      listarEmpresas: async () => ({ itens: [] }),
      provisionar: async () => ({}),
      auditar: async () => undefined,
      adminsDaEmpresa: async () => [],
      redefinirSenhaAdmin: async () => ({}),
      perfilDaSessao: async () => ({
        perfil: perfilAtual,
        matriz: {
          empresas: { ver: true, criar: true, editar: true, inativar: true },
          usuarios_plataforma: { ver: true, criar: true, editar: true, inativar: true },
          usuarios_clientes: { ver: true, criar: true, editar: true, inativar: true },
          integracao: { ver: true, criar: true, editar: true, inativar: true },
          auditoria: { ver: true, criar: true, editar: true, inativar: true },
          notificacoes: { ver: true, criar: true, editar: true, inativar: true },
        },
      }),
    };

    const bancoPortalFalso = {
      verificar: async () => undefined,
      comTenant: async <T,>(_t: string, fn: (db: never) => Promise<T>) => fn({} as never),
      semTenant: async <T,>(fn: (db: never) => Promise<T>) => fn({} as never),
    };

    const app = createApp({
      bancoPortal: bancoPortalFalso,
      autenticarPortal: async () => atorAtual,
      plataforma: fontePlataforma,
      clienteDbctl: dbctl.cliente,
      relogio: () => agora,
      bancoDadosPortal: {
        lerTotpSuperAdmin: async () => ({ ativo: true, segredoBase32: SEGREDO_TOTP_BASE32 }),
      },
    });
    limpezas.push(() => app.close());

    // Em modo operacao, /v1/setup/* sempre devolve 403 SETUP_ENCERRADO
    const rSetupBloq = await app.inject({ method: 'GET', url: ROTAS_SETUP.estado });
    expect(rSetupBloq.statusCode).toBe(403);
    expect(rSetupBloq.json().codigo).toBe(CODIGOS_SETUP_SMTP.setupEncerrado);

    // Sem autenticação -> 401
    atorAtual = null;
    expect((await app.inject({ method: 'GET', url: ROTAS_SMTP_PLATAFORMA.status })).statusCode).toBe(401);

    // Perfil administrador (não Master) -> 403
    atorAtual = MASTER;
    perfilAtual = 'administrador';
    expect((await app.inject({ method: 'GET', url: ROTAS_SMTP_PLATAFORMA.status })).statusCode).toBe(403);

    // Master lê status inicial (pendente, sem senha, Cache-Control: private, no-store)
    perfilAtual = 'superadmin';
    const rGet0 = await app.inject({ method: 'GET', url: ROTAS_SMTP_PLATAFORMA.status });
    expect(rGet0.statusCode).toBe(200);
    expect(rGet0.headers['cache-control']).toBe('private, no-store');
    expect(rGet0.json()).toEqual({ status: 'pendente', tem_senha: false, escopo: 'produto' });

    // Salvar sem 2FA quando 2FA está ativo -> 403 TOTP_OBRIGATORIO
    const senhaInicial = 'S3nh4-SMTP-Producao#2026';
    const rSemTotp = await app.inject({
      method: 'POST',
      url: ROTAS_SMTP_PLATAFORMA.salvar,
      payload: {
        host: 'smtp.producao.test',
        porta: 587,
        tls: 'starttls',
        usuario: 'smtp@macuxifdv.com.br',
        senha: senhaInicial,
        remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
        escopo: 'produto',
      },
    });
    expect(rSemTotp.statusCode).toBe(403);
    expect(rSemTotp.json().codigo).toBe(CODIGOS_BANCO_DADOS.totpObrigatorio);

    // Salvar com 2FA válido -> 200, nunca devolve senha e grava email.env
    const totp1 = gerarCodigoTotpPasso(decodificarBase32(SEGREDO_TOTP_BASE32), Math.floor(agora.getTime() / 30_000));
    const rSalvar = await app.inject({
      method: 'POST',
      url: ROTAS_SMTP_PLATAFORMA.salvar,
      payload: {
        host: 'smtp.producao.test',
        porta: 587,
        tls: 'starttls',
        usuario: 'smtp@macuxifdv.com.br',
        senha: senhaInicial,
        remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
        escopo: 'produto',
        codigo_totp: totp1,
      },
    });
    expect(rSalvar.statusCode).toBe(200);
    expect(rSalvar.json()).toMatchObject({ status: 'ativo', host: 'smtp.producao.test', tem_senha: true });
    expect(JSON.stringify(rSalvar.json())).not.toContain(senhaInicial);
    expect(readFileSync(path.join(dbctl.dirApp, 'email.env'), 'utf8')).toContain('MACUXI_SMTP_HOST=smtp.producao.test');

    // Testar conexão sem reenviar senha -> preserva a senha cifrada salva no cofre!
    const rTeste = await app.inject({
      method: 'POST',
      url: ROTAS_SMTP_PLATAFORMA.testarConexao,
      payload: {
        host: 'smtp.producao.test',
        porta: 587,
        tls: 'starttls',
        usuario: 'smtp@macuxifdv.com.br',
        remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
        escopo: 'produto',
      },
    });
    expect(rTeste.statusCode).toBe(200);
    expect(rTeste.json().ok).toBe(true);
    expect(senhasUsadas).toEqual([senhaInicial]);
  });
});
