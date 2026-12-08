/**
 * Testes de integração e segurança das rotas `/v1/plataforma/banco/*` e do controlador local `macuxi-fdv-dbctl` (ADR 0091).
 *
 * Sobe o servidor Unix socket REAL do `macuxi-fdv-dbctl` em diretório temporário, validando:
 * - RN-BD-01: bloqueio de não-autenticado (401), admin_cliente (403), administrador (403) e consulta_equipe (403); só Master passa;
 * - RF-BD-02/03/04: `GET /status` com monitoramento (vector, RLS, timer de backup, maiores tabelas, papéis, Cache-Control: no-store);
 * - RN-BD-05/06/07: `POST /testar` com bloqueio SSRF, TLS obrigatório, PG 16, vector >= 0.8 e privilégios CREATEDB/CREATEROLE;
 * - RN-BD-14: confirmação forte (senha Argon2id + TOTP RFC 6238 quando ativo na conta, sem reuso de passo);
 * - Verbo `copiar`: detecção de sobrescrita (`confirmar_sobrescrita: true`), progresso assíncrono em 4 etapas via `GET /operacoes/:id`,
 *   conferência pós-cópia (contagens, migração, papéis, RLS = 0) e falha segura retomando worker sem vazar senhas;
 * - Trava pré-ativação + `ativar` com cofre AES-256-GCM (0600, AAD isolado) + rollback automático ≤ 30 s se `/v1/saude` falhar;
 * - Verbo `reverter`: restaura banco anterior acessível e recusa quando inacessível;
 * - RN-BD-13 (Regra 8): zero vazamento de senhas, CA PEM ou strings `postgres://` em respostas, erros e auditorias.
 */
import { createCipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  CODIGOS_BANCO_DADOS,
  ROTAS_BANCO_DADOS,
  StatusBancoRespostaSchema,
  type AcessoPortalAutenticado,
  type PerfilPlataforma,
} from '@macuxi/platform-sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarClienteDbctlSocket } from '../src/banco-dados-cliente';
import type { TelemetriaSqlBanco } from '../src/banco-dados-monitoramento';
import { decodificarBase32, gerarCodigoTotpPasso } from '../src/banco-dados-totp';
import type { EstadoTentativaPortal, FonteReautenticar } from '../src/empresa-acoes-portal';
import type { FontePlataforma, LinhaAuditoriaPlataforma } from '../src/plataforma';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bancoFalso, bancoPortalFalso, opcoesDeTeste } from './apoio';

interface ModuloDbctl {
  AAD_FDV: string;
  carregarChaveMestra(caminho: string): Buffer;
  decifrarCofreBanco(buf: Buffer, chave: Buffer, aad?: string): Record<string, unknown>;
  diagnosticarErroPg(
    err: unknown,
    contexto?: { host?: string; porta?: number; binario?: string; segredos?: (string | undefined | null)[]; destino?: Record<string, unknown> },
  ): { codigo: string; mensagem: string };
  criarControladorDbctl(op?: Record<string, unknown>): Record<string, unknown>;
  iniciarServidorDbctl(op?: Record<string, unknown>): Promise<{ socketPath: string; fechar(): Promise<void> }>;
}

const CAMINHO_DBCTL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../scripts/deploy/producao/dbctl-servidor.mjs',
);
const dbctlModulo = (await import(pathToFileURL(CAMINHO_DBCTL).href)) as ModuloDbctl;
const { AAD_FDV, carregarChaveMestra, criarControladorDbctl, decifrarCofreBanco, diagnosticarErroPg, iniciarServidorDbctl } = dbctlModulo;

const MASTER: Extract<AcessoPortalAutenticado, { tipo: 'super_admin' }> = {
  tipo: 'super_admin',
  id: '5a000000-0000-4000-8000-000000000010',
  sessao_id: '5e000000-0000-4000-8000-000000000010',
};
const ADMIN_CLIENTE: AcessoPortalAutenticado = {
  tipo: 'admin_cliente',
  sessao_id: '5e000000-0000-4000-8000-000000000020',
  empresa: {
    tenant_id: '0a000000-0000-4000-8000-000000000001',
    usuario_id: '0b000000-0000-4000-8000-000000000001',
  },
};
const SEGREDO_PORTAL = 's'.repeat(48);
const CHAVE_TOTP_BYTES = randomBytes(32);
const CHAVE_TOTP_B64 = CHAVE_TOTP_BYTES.toString('base64');
const SEGREDO_TOTP_BASE32 = 'JBSWY3DPEHPK3PXP';
const SENHA_MASTER = 'Master#Segura2026!';
const HASH_MASTER = '$argon2id$v=19$m=19456,t=2,p=1$salt$hash';
const SENHA_ADMIN_DESTINO = 'DbAdmin#UltraSecreta2026!';
const CA_PEM = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----';

const DESTINO = {
  host: '10.42.0.25',
  porta: 5432,
  banco: 'macuxi_novo',
  volume_gib: 100,
  admin_usuario: 'pgadmin',
  admin_senha: SENHA_ADMIN_DESTINO,
  ca_pem: CA_PEM,
};

const TELEMETRIA_OK: TelemetriaSqlBanco = {
  conectado: true,
  latencia_ms: 4,
  banco: 'macuxi',
  versao_pg: '16.6 (Ubuntu)',
  tls_ativo: true,
  tls_versao: 'TLSv1.3',
  vector_versao: '0.8.0',
  uso_bytes: 2 * 1024 * 1024 * 1024,
  conexoes_ativas: 4,
  conexoes_totais: 14,
  conexoes_max: 100,
  ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade',
  total_migracoes: 127,
  rls_violacoes: 0,
  tabelas_protegidas_rls: 74,
  maiores_tabelas: [
    { schema: 'catalogo', tabela: 'produto', tamanho_bytes: 420_000_000, linhas_estimadas: 45_000 },
    { schema: 'vendedor', tabela: 'pedido', tamanho_bytes: 180_000_000, linhas_estimadas: 22_000 },
  ],
  papeis: [
    { nome: 'macuxi_app', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_worker', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_portal', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_manutencao', ativo: true, login: false, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
  ],
};

function cifrarTotpTeste(segredoBase32: string, superAdminId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', CHAVE_TOTP_BYTES, iv);
  cipher.setAAD(Buffer.from(superAdminId, 'utf8'));
  const enc = Buffer.concat([cipher.update(Buffer.from(segredoBase32, 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function totpAgora(agora: Date): string {
  const passo = Math.floor(agora.getTime() / 30_000);
  return gerarCodigoTotpPasso(decodificarBase32(SEGREDO_TOTP_BASE32), passo);
}

const limpezas: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  while (limpezas.length > 0) {
    const fn = limpezas.pop();
    if (fn) await fn();
  }
});

interface OpcoesCenario {
  ator?: AcessoPortalAutenticado | null;
  perfil?: PerfilPlataforma;
  totpAtivo?: boolean;
  agora?: Date;
  bancoTemDados?: boolean;
  diagnosticoOverride?: Record<string, unknown>;
  falharCopiaNaEtapa3?: boolean;
  falharSaudeNaAtivacao?: boolean;
  falharSondaNoReverter?: boolean;
}

async function montarCenario(op: OpcoesCenario = {}) {
  const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-test-'));
  const dirConfig = path.join(dirBase, 'etc-fdv');
  const dirApp = path.join(dirBase, 'opt-macuxi');
  const dirTmpBase = path.join(dirBase, 'tmp');
  const caminhoChave = path.join(dirBase, 'dbctl-master.key');
  const caminhoAuditoria = path.join(dirBase, 'auditoria.jsonl');
  const caminhoLock = path.join(dirBase, 'macuxi-producao-vm.lock');
  const socketPath = path.join(dirBase, 'fdv.sock');
  const agora = op.agora ?? new Date('2026-12-05T22:30:00.000Z');

  // Estado inicial da VM (vindo dos Secrets do GitHub)
  rmSync(dirApp, { recursive: true, force: true });
  const fsSync = await import('node:fs');
  fsSync.mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
  writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
  writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOriginal2026\n', { mode: 0o600 });
  writeFileSync(path.join(dirApp, 'imagens.env'), 'MACUXI_VERSAO=v1.0.50\nMACUXI_PG_SSL_LIBPQ=require\nMACUXI_PG_SSL_NODE=no-verify\n', { mode: 0o600 });

  const eventosHost: string[] = [];
  let ativacoes = 0;

  const controlador = criarControladorDbctl({
    dirConfig,
    caminhoChave,
    dirApp,
    caminhoAuditoria,
    caminhoLock,
    dirTmpBase,
    conferirRota: true,
    timeoutSaudeMs: 120,
    intervaloSaudeMs: 25,
    relogio: () => agora,
    validarCaPem: async () => undefined,
    validarRota: async () => 'eth0',
    lerBackupTimer: async () => ({
      timer_ativo: true,
      ultimo_em_utc: '2026-12-05T06:15:00.000Z',
      proximo_em_utc: '2026-12-06T06:15:00.000Z',
      situacao: 'ok',
      detalhe: 'macuxi-backup.timer ativo',
    }),
    sondarDestino: async (dest: { host: string }) => {
      if (op.falharSondaNoReverter && dest.host === '172.18.3.212') {
        throw new Error(`timeout conectando em postgresql://pgadmin:${SENHA_ADMIN_DESTINO}@172.18.3.212:5432/macuxi`);
      }
      return {
        versao_pg: '16.6',
        tls: true,
        tls_verificado: true,
        latencia_ms: 5,
        createdb: true,
        createrole: true,
        banco_existe: Boolean(op.bancoTemDados),
        banco_tem_dados: Boolean(op.bancoTemDados),
        tabelas_existentes: op.bancoTemDados ? 18 : 0,
        espaco_livre_bytes: 50 * 1024 * 1024 * 1024,
        tamanho_atual_bytes: 2 * 1024 * 1024 * 1024,
        vector_versao: '0.8.0',
        ...(op.diagnosticoOverride ?? {}),
      };
    },
    pausarWorker: async () => {
      eventosHost.push('worker:stop');
    },
    retomarWorker: async () => {
      eventosHost.push('worker:start');
    },
    executarCopiaDados: async () => {
      eventosHost.push('copia:pg_dump_restore');
      if (op.falharCopiaNaEtapa3) {
        throw new Error(`pg_restore falhou em postgresql://pgadmin:${SENHA_ADMIN_DESTINO}@10.42.0.25:5432/macuxi_novo PGPASSWORD=${SENHA_ADMIN_DESTINO}`);
      }
    },
    executarConferenciaPosCopia: async () => ({
      tabelas_conferidas: [
        { tabela: 'plataforma.tenant', origem: 4, destino: 4, igual: true },
        { tabela: 'core.produto', origem: 45000, destino: 45000, igual: true },
      ],
      divergencias: 0,
      ultima_migracao_origem: '0127_ibge_enderecos_caixa_master_preco_unidade',
      ultima_migracao_destino: '0127_ibge_enderecos_caixa_master_preco_unidade',
      migracoes_iguais: true,
      papeis_ok: true,
      rls_violacoes: 0,
      vector_versao: '0.8.0',
    }),
    recriarServicos: async () => {
      ativacoes += 1;
      eventosHost.push(`compose:recreate:${ativacoes}`);
    },
    sondarSaude: async () => {
      if (op.falharSaudeNaAtivacao && ativacoes === 1) {
        return { ok: false, versao: null };
      }
      return { ok: true, versao: 'v1.0.50' };
    },
  });

  const srv = await iniciarServidorDbctl({ socketPath, controlador });
  limpezas.push(async () => {
    await srv.fechar();
    rmSync(dirBase, { recursive: true, force: true });
  });

  const auditoriasApi: LinhaAuditoriaPlataforma[] = [];
  const atorAtual = op.ator === undefined ? MASTER : op.ator;
  const perfilAtual = op.perfil ?? 'superadmin';
  const fontePlataforma: FontePlataforma = {
    tenantAtivo: async () => true,
    listarEmpresas: async () => ({ itens: [] }),
    provisionar: async () => ({}),
    auditar: async (linha) => {
      auditoriasApi.push(linha);
    },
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

  let falhasSenha = 0;
  const fonteReautenticar: FonteReautenticar = {
    reautenticar: async () => ({ super_admin_id: MASTER.id, email: 'master@macuxi.com.br', senha_hash: HASH_MASTER }),
    tentativaEstado: async (): Promise<EstadoTentativaPortal> => ({ falhas: falhasSenha, bloqueado_ate: null }),
    tentativaFalha: async (): Promise<EstadoTentativaPortal> => {
      falhasSenha += 1;
      return { falhas: falhasSenha, bloqueado_ate: null };
    },
    tentativaSucesso: async () => {
      falhasSenha = 0;
    },
  };

  const app = createApp({
    ...opcoesDeTeste(),
    banco: bancoFalso().banco,
    bancoPortal: bancoPortalFalso().banco,
    autenticarPortal: async () => atorAtual,
    plataforma: fontePlataforma,
    relogio: () => agora,
    clienteDbctl: criarClienteDbctlSocket(socketPath),
    bancoDadosPortal: {
      fonteReautenticar,
      conferirSenha: (s, h) => s === SENHA_MASTER && h === HASH_MASTER,
      segredoPlataforma: () => SEGREDO_PORTAL,
      chaveTotp: () => CHAVE_TOTP_B64,
      lerTotpSuperAdmin: async () =>
        op.totpAtivo
          ? { ativo: true, segredoCifrado: cifrarTotpTeste(SEGREDO_TOTP_BASE32, MASTER.id) }
          : { ativo: false },
      coletarTelemetria: async () => TELEMETRIA_OK,
    },
  });
  limpezas.push(() => app.close());

  return { app, dirBase, dirConfig, dirApp, caminhoChave, caminhoAuditoria, eventosHost, auditoriasApi, agora };
}

async function esperarConclusaoOperacao(app: ReturnType<typeof createApp>, operacaoId: string) {
  for (let i = 0; i < 40; i++) {
    const res = await app.inject({ method: 'GET', url: `/v1/plataforma/banco/operacoes/${operacaoId}` });
    const corpo = res.json();
    if (corpo.status === 'concluida' || corpo.status === 'falhou') return corpo;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Operação assíncrona não concluiu no tempo do teste.');
}

describe('RN-BD-01: controle de acesso exclusivo ao perfil Master', () => {
  it('bloqueia não autenticado (401), admin_cliente (403), administrador (403) e consulta_equipe (403)', async () => {
    const s1 = await montarCenario({ ator: null });
    expect((await s1.app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).statusCode).toBe(401);

    const s2 = await montarCenario({ ator: ADMIN_CLIENTE });
    expect((await s2.app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).statusCode).toBe(403);

    const s3 = await montarCenario({ ator: MASTER, perfil: 'administrador' });
    expect((await s3.app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).statusCode).toBe(403);

    const s4 = await montarCenario({ ator: MASTER, perfil: 'consulta_equipe' });
    expect((await s4.app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } })).statusCode).toBe(403);
  });

  it('permite Master ler GET /status com vector_versao, rls_violacoes, ultimo_backup_timer e Cache-Control: no-store', async () => {
    const { app } = await montarCenario();
    const res = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    const corpo = StatusBancoRespostaSchema.parse(res.json());
    expect(corpo.conectado).toBe(true);
    expect(corpo.vector_versao).toBe('0.8.0');
    expect(corpo.rls_violacoes).toBe(0);
    expect(corpo.ultimo_backup_timer.timer_ativo).toBe(true);
    expect(corpo.papeis.map((p) => p.nome)).toEqual(['macuxi_app', 'macuxi_worker', 'macuxi_portal', 'macuxi_manutencao']);
    expect(corpo.maiores_tabelas).toHaveLength(2);
  });
});

describe('RN-BD-05/06/07: testar conexão (SSRF, TLS, PG 16, vector >= 0.8)', () => {
  it('bloqueia SSRF (localhost, 169.254.169.254) e recusa servidor sem TLS ou vector < 0.8', async () => {
    const { app } = await montarCenario();
    const rLocal = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: { ...DESTINO, host: '127.0.0.1' } } });
    expect(rLocal.statusCode).toBe(400);

    const rMeta = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: { ...DESTINO, host: '169.254.169.254' } } });
    expect(rMeta.statusCode).toBe(400);

    const semTls = await montarCenario({ diagnosticoOverride: { tls: false } });
    const rTls = await semTls.app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    expect(rTls.statusCode).toBe(422);
    expect(rTls.json().codigo).toBe(CODIGOS_BANCO_DADOS.tlsObrigatorio);

    const vecAntigo = await montarCenario({ diagnosticoOverride: { vector_versao: '0.7.4' } });
    const rVecAviso = await vecAntigo.app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    expect(rVecAviso.statusCode).toBe(200);
    expect(rVecAviso.json().diagnostico.vector_aviso).toContain('pgvector');

    const prevExigir = process.env.MACUXI_EXIGIR_VECTOR;
    process.env.MACUXI_EXIGIR_VECTOR = '1';
    try {
      const vecExigido = await montarCenario({ diagnosticoOverride: { vector_versao: '0.7.4' } });
      const rVec = await vecExigido.app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
      expect(rVec.statusCode).toBe(422);
      expect(rVec.json().codigo).toBe(CODIGOS_BANCO_DADOS.vectorIndisponivel);
    } finally {
      if (prevExigir === undefined) delete process.env.MACUXI_EXIGIR_VECTOR;
      else process.env.MACUXI_EXIGIR_VECTOR = prevExigir;
    }
  });
});

describe('Complemento do Alexandre: verbo copiar (2FA, sobrescrita, 4 etapas e falha segura)', () => {
  it('exige senha + 2FA quando ativo, exige confirmar_sobrescrita se destino tem dados, executa 4 etapas e libera ativar', async () => {
    const { app, agora, eventosHost, caminhoAuditoria } = await montarCenario({ totpAtivo: true, bancoTemDados: true });

    // 1. Testar detecta banco_tem_dados: true
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    expect(rTest.statusCode).toBe(200);
    const { operacao_id, diagnostico } = rTest.json();
    expect(diagnostico.banco_tem_dados).toBe(true);

    // 2. Senha errada -> 403
    const rSenha = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: true, senha_superadmin: 'errada' },
    });
    expect(rSenha.statusCode).toBe(403);
    expect(rSenha.json().codigo).toBe(CODIGOS_BANCO_DADOS.reautenticacaoFalhou);

    // 3. Sem TOTP com 2FA ativo -> 403 TOTP_OBRIGATORIO
    const rSemTotp = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: true, senha_superadmin: SENHA_MASTER },
    });
    expect(rSemTotp.statusCode).toBe(403);
    expect(rSemTotp.json().codigo).toBe(CODIGOS_BANCO_DADOS.totpObrigatorio);

    // 4. TOTP inválido -> 403 TOTP_INVALIDO
    const rTotpRuim = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: true, senha_superadmin: SENHA_MASTER, codigo_totp: '000000' },
    });
    expect(rTotpRuim.statusCode).toBe(403);
    expect(rTotpRuim.json().codigo).toBe(CODIGOS_BANCO_DADOS.totpInvalido);

    // 5. Sem confirmar_sobrescrita quando destino já tem dados -> 409 SOBRESCRITA_NAO_CONFIRMADA
    const codigoValido = totpAgora(agora);
    const rSob = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: false, senha_superadmin: SENHA_MASTER, codigo_totp: codigoValido },
    });
    expect(rSob.statusCode).toBe(409);
    expect(rSob.json().codigo).toBe(CODIGOS_BANCO_DADOS.sobrescritaNaoConfirmada);

    // 6. Reuso do mesmo código TOTP no mesmo passo é bloqueado (anti-replay)
    const rReplay = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: true, senha_superadmin: SENHA_MASTER, codigo_totp: codigoValido },
    });
    expect(rReplay.statusCode).toBe(403);
    expect(rReplay.json().codigo).toBe(CODIGOS_BANCO_DADOS.totpInvalido);

    // 7. Próximo passo TOTP (janela +1) + confirmar_sobrescrita: true -> 202 e 4 etapas concluídas
    const codigoProximo = gerarCodigoTotpPasso(decodificarBase32(SEGREDO_TOTP_BASE32), Math.floor(agora.getTime() / 30_000) + 1);
    const rCopia = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, confirmar_sobrescrita: true, senha_superadmin: SENHA_MASTER, codigo_totp: codigoProximo },
    });
    expect(rCopia.statusCode).toBe(202);
    const final = await esperarConclusaoOperacao(app, operacao_id);
    expect(final.status).toBe('concluida');
    expect(final.progresso_pct).toBe(100);
    expect(final.pronto_para_ativar).toBe(true);
    expect(final.worker_retomado).toBe(true);
    expect(final.etapas).toHaveLength(4);
    expect(final.etapas.every((e: { status: string }) => e.status === 'concluida')).toBe(true);
    expect(final.conferencia_pos_copia.divergencias).toBe(0);
    expect(final.conferencia_pos_copia.rls_violacoes).toBe(0);
    expect(eventosHost).toEqual(['worker:stop', 'copia:pg_dump_restore', 'worker:start']);

    // Zero vazamento de segredos na auditoria local
    const logAuditoria = readFileSync(caminhoAuditoria, 'utf8');
    expect(logAuditoria).not.toContain(SENHA_ADMIN_DESTINO);
    expect(logAuditoria).not.toContain(SENHA_MASTER);
    expect(logAuditoria).not.toContain('MIIBIjAN');
  });

  it('em falha na etapa 3 retoma o worker, mantém banco atual intacto e não vaza senha na mensagem de erro', async () => {
    const { app, dirApp, eventosHost } = await montarCenario({ falharCopiaNaEtapa3: true });
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();

    const rCopia = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rCopia.statusCode).toBe(202);
    const final = await esperarConclusaoOperacao(app, operacao_id);
    expect(final.status).toBe('falhou');
    expect(final.pronto_para_ativar).toBe(false);
    expect(final.worker_retomado).toBe(true);
    expect(eventosHost).toEqual(['worker:stop', 'copia:pg_dump_restore', 'worker:start']);
    expect(final.erro_mensagem).toContain('postgresql://[REDIGIDO]');
    expect(final.erro_mensagem).not.toContain(SENHA_ADMIN_DESTINO);
    // Banco atual permanece intacto
    expect(readFileSync(path.join(dirApp, 'banco.env'), 'utf8')).toContain('172.18.3.212');

    // Trava pré-ativação: após cópia falha, ativar é recusado
    const rAtivar = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rAtivar.statusCode).toBe(409);
    expect(rAtivar.json().codigo).toBe(CODIGOS_BANCO_DADOS.preValidacaoObrigatoria);
  });
});

describe('Trava pré-ativação, cofre AES-256-GCM, rollback automático ≤ 30 s e verbo reverter', () => {
  it('bloqueia ativar sem testar/copiar ou se parâmetros mudarem após testar', async () => {
    const { app } = await montarCenario();
    const rSem = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id: '22222222-2222-4222-8222-222222222222', destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rSem.statusCode).toBe(404);

    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();
    const rDiv = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: { ...DESTINO, host: '10.42.0.99' }, senha_superadmin: SENHA_MASTER },
    });
    expect(rDiv.statusCode).toBe(409);
    expect(rDiv.json().codigo).toBe(CODIGOS_BANCO_DADOS.operacaoDivergente);
  });

  it('executa rollback automático ≤ 30 s se /v1/saude falhar na ativação e restaura banco anterior intacto', async () => {
    const { app, dirApp, dirConfig, caminhoAuditoria } = await montarCenario({ falharSaudeNaAtivacao: true });
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();

    const rAtivar = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rAtivar.statusCode).toBe(503);
    expect(rAtivar.json().codigo).toBe(CODIGOS_BANCO_DADOS.rollbackExecutado);
    expect(rAtivar.json().detalhes?.rollback_executado).toBe(true);

    // Configuração original restaurada automaticamente e cofre novo removido
    expect(readFileSync(path.join(dirApp, 'banco.env'), 'utf8')).toContain('172.18.3.212');
    expect(existsSync(path.join(dirConfig, 'banco-gerenciado.env.enc'))).toBe(false);
    expect(readFileSync(caminhoAuditoria, 'utf8')).toContain('"acao":"rollback"');
  });

  it('ativa com cofre AES-256-GCM (0600, AAD isolado) e permite reverter para banco anterior acessível', async () => {
    const { app, dirApp, dirConfig, caminhoChave, caminhoAuditoria } = await montarCenario();
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();

    const rAtivar = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rAtivar.statusCode).toBe(200);
    expect(rAtivar.json().rollback_executado).toBe(false);
    expect(rAtivar.json().host).toBe(DESTINO.host);
    expect(JSON.stringify(rAtivar.json())).not.toContain(SENHA_ADMIN_DESTINO);

    // Verifica permissões 0600 e integridade AES-256-GCM + AAD do cofre
    const cofrePath = path.join(dirConfig, 'banco-gerenciado.env.enc');
    expect(statSync(cofrePath).mode & 0o777).toBe(0o600);
    const chave = carregarChaveMestra(caminhoChave);
    const buf = readFileSync(cofrePath);
    const decifrado = decifrarCofreBanco(buf, chave, AAD_FDV);
    expect(decifrado.host).toBe(DESTINO.host);
    expect(decifrado.admin_senha).toBe(SENHA_ADMIN_DESTINO);
    // AAD de outro produto (ERP) falha fechada
    expect(() => decifrarCofreBanco(buf, chave, 'macuxi-dbctl:erp:v1')).toThrow();

    // Status passa a indicar origem superadmin e pode_reverter: true
    const rStatus = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(rStatus.json().origem).toBe('superadmin');
    expect(rStatus.json().pode_reverter).toBe(true);
    expect(rStatus.json().banco_anterior.host).toBe('172.18.3.212');

    // Reverter restaura banco anterior
    const rRev = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.reverter,
      payload: { senha_superadmin: SENHA_MASTER, motivo: 'Teste de reversão controlada' },
    });
    expect(rRev.statusCode).toBe(200);
    expect(rRev.json().host).toBe('172.18.3.212');
    expect(readFileSync(path.join(dirApp, 'banco.env'), 'utf8')).toContain('172.18.3.212');
    expect(readFileSync(caminhoAuditoria, 'utf8')).toContain('"acao":"reverter"');
  });

  it('recusa reverter quando banco anterior não está acessível (sem vazar senha)', async () => {
    const { app } = await montarCenario({ falharSondaNoReverter: true });
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();
    await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });

    const rRev = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.reverter,
      payload: { senha_superadmin: SENHA_MASTER },
    });
    expect(rRev.statusCode).toBe(409);
    expect(rRev.json().codigo).toBe(CODIGOS_BANCO_DADOS.bancoAnteriorIndisponivel);
    expect(JSON.stringify(rRev.json())).not.toContain(SENHA_ADMIN_DESTINO);
  });
});

describe('Hotfix isolamento macuxi-fdv-dbctl, permissão 0660 do socket e trava flock', () => {
  it('usa caminhos padrão exclusivos do FDV (zero colisão com ERP) e cria socket com modo 0660', async () => {
    const ctlPadrao = criarControladorDbctl() as {
      caminhos: Record<string, string>;
    };
    expect(ctlPadrao.caminhos.caminhoChave).toBe('/etc/macuxi/fdv/dbctl-master.key');
    expect(ctlPadrao.caminhos.caminhoAuditoria).toBe('/var/log/macuxi-fdv-dbctl/auditoria.jsonl');
    expect(ctlPadrao.caminhos.dirTmpBase).toBe('/run/macuxi-fdv-dbctl/tmp');
    expect(ctlPadrao.caminhos.caminhoCofre).toBe('/etc/macuxi/fdv/banco-gerenciado.env.enc');

    const { dirBase } = await montarCenario();
    const sockPath = path.join(dirBase, 'fdv.sock');
    expect(statSync(sockPath).mode & 0o777).toBe(0o660);

    const cliente = criarClienteDbctlSocket(sockPath);
    const resp = await cliente.chamar({ verbo: 'status' });
    expect(resp.ok).toBe(true);
  });

  it('permite ativar quando o arquivo de trava já existe sem flock ativo (resíduo de implantar.sh)', async () => {
    const { app, dirBase } = await montarCenario();
    // Simula arquivo /var/lock/macuxi-producao-vm.lock deixado por implantar.sh já encerrado
    writeFileSync(path.join(dirBase, 'macuxi-producao-vm.lock'), '', { mode: 0o600 });

    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    expect(rTest.statusCode).toBe(200);
    const { operacao_id } = rTest.json();

    const rAtivar = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rAtivar.statusCode).toBe(200);
    expect(rAtivar.json().host).toBe(DESTINO.host);
  });

  it('retorna mensagem clara mencionando macuxi-fdv-dbctl quando o socket não existe', async () => {
    const clienteAusente = criarClienteDbctlSocket('/tmp/macuxi-fdv-dbctl-inexistente-teste.sock');
    await expect(clienteAusente.chamar({ verbo: 'status' })).rejects.toThrow(/macuxi-fdv-dbctl/);
  });
});

interface ControladorDbctlTestavel {
  processarMensagem(req: Record<string, unknown>): Promise<Record<string, unknown>>;
  operacoes: Map<string, { promessaCopia?: Promise<unknown> }>;
}

function criarErroExec(mensagem: string, extra: { stderr?: string; code?: string | number; killed?: boolean } = {}) {
  const err = new Error(mensagem) as Error & { stderr?: string; code?: string | number; killed?: boolean };
  if (extra.stderr !== undefined) err.stderr = extra.stderr;
  if (extra.code !== undefined) err.code = extra.code;
  if (extra.killed !== undefined) err.killed = extra.killed;
  return err;
}

describe('Hotfix dbctl FDV: dirTmpBase, diagnóstico claro do psql e fallback de banco de manutenção', () => {
  it('recria dirTmpBase automaticamente sem ENOENT antes de sondarDestino (testar), preparar e copiar', async () => {
    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-tmp-test-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));

    const dirTmpBase = path.join(dirBase, 'run', 'macuxi-fdv-dbctl', 'tmp');
    const dirApp = path.join(dirBase, 'opt-macuxi');
    const dirConfig = path.join(dirBase, 'etc-fdv');
    const caminhoLock = path.join(dirBase, 'vm.lock');
    const caminhoAuditoria = path.join(dirBase, 'auditoria.jsonl');
    const fsSync = await import('node:fs');
    fsSync.mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, '.env'), 'MACUXI_PG_APP_SENHA=App#Teste2026\nMACUXI_PG_WORKER_SENHA=Worker#Teste2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'portal.env'), 'MACUXI_PG_PORTAL_SENHA=Portal#Teste2026\n', { mode: 0o600 });

    const executarFalso = async (comando: string, args: string[]) => {
      if (comando === 'psql') {
        if (args.includes('-f')) return { stdout: '', stderr: '' };
        const sql = args[args.indexOf('-c') + 1] ?? '';
        if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|f\n', stderr: '' };
        if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
        if (sql.includes('pg_database where datname')) return { stdout: '\n', stderr: '' };
        if (sql.includes('to_regclass(')) return { stdout: 'ok\n', stderr: '' };
        if (sql.includes('bit_xor(hashtextextended')) return { stdout: '0|0\n', stderr: '' };
        if (sql.includes('group by tenant_id')) return { stdout: '', stderr: '' };
        if (sql.includes('from public.macuxi_migracao')) return { stdout: '0139_remover_catalogo\n', stderr: '' };
        if (sql.includes('pg_roles where rolname in')) {
          return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
        }
        if (sql.includes('from pg_policy p join pg_class')) return { stdout: '0|74|120\n', stderr: '' };
        if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };
        if (sql.includes('plataforma.tenant t where t.deleted_at')) return { stdout: '', stderr: '' };
        if (sql.includes('set_config(\'app.tenant_id\'')) return { stdout: '0|0\n', stderr: '' };
        if (sql.includes('plataforma.tenants_ativos()')) return { stdout: '0|0\n', stderr: '' };
        if (sql.includes('has_table_privilege')) return { stdout: 'f|f|f|f\n', stderr: '' };
        return { stdout: '0\n', stderr: '' };
      }
      if (comando === 'pg_dump' || comando === 'pg_restore') return { stdout: '', stderr: '' };
      if (comando === 'docker') return { stdout: '1048576\n', stderr: '' };
      return { stdout: '', stderr: '' };
    };

    const ctl = criarControladorDbctl({
      dirConfig,
      dirApp,
      dirTmpBase,
      caminhoLock,
      caminhoAuditoria,
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: executarFalso,
    }) as unknown as ControladorDbctlTestavel;

    // 1. Inicialização cria dirTmpBase
    expect(existsSync(dirTmpBase)).toBe(true);

    // 2. Simula tmpfs apagado antes de `testar` (`sondarDestino` -> `sonda-`)
    rmSync(dirTmpBase, { recursive: true, force: true });
    expect(existsSync(dirTmpBase)).toBe(false);
    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    expect(rTestar.ok).toBe(true);
    expect(existsSync(dirTmpBase)).toBe(true);

    // 3. Simula tmpfs apagado antes de `preparar` (`prep-`)
    rmSync(dirTmpBase, { recursive: true, force: true });
    expect(existsSync(dirTmpBase)).toBe(false);
    const rPreparar = await ctl.processarMensagem({
      verbo: 'preparar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
      modo_preparo: 'completo',
    });
    expect(rPreparar.ok).toBe(true);
    expect(existsSync(dirTmpBase)).toBe(true);

    // 4. Simula tmpfs apagado antes de `copiar` (`copia-`)
    rmSync(dirTmpBase, { recursive: true, force: true });
    expect(existsSync(dirTmpBase)).toBe(false);
    const rCopiar = await ctl.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
    });
    expect(rCopiar.ok).toBe(true);
    const reg = ctl.operacoes.get(String(rTestar.operacao_id));
    await reg?.promessaCopia;
    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rTestar.operacao_id });
    expect((rOp.operacao as { status: string }).status).toBe('concluida');
    expect(existsSync(dirTmpBase)).toBe(true);
  });

  it('traduz todos os 7 códigos de diagnóstico do psql/pg_dump/pg_restore e devolve linha limpa sem Command failed nem senha', () => {
    const ctx = { host: '10.42.0.25', porta: 5432, segredos: [SENHA_ADMIN_DESTINO, CA_PEM] };

    // 1. PSQL_AUSENTE
    const rAusente = diagnosticarErroPg(criarErroExec('spawn psql ENOENT', { code: 'ENOENT' }), ctx);
    expect(rAusente).toEqual({
      codigo: 'PSQL_AUSENTE',
      mensagem: 'Cliente PostgreSQL (psql) não encontrado na VM.',
    });

    // 2. TLS_NAO_SUPORTADO
    const rTlsOff = diagnosticarErroPg(
      criarErroExec('Command failed: psql -X -v ON_ERROR_STOP=1 -d postgres -c select 1', {
        stderr: 'psql: error: connection to server at "10.42.0.25", port 5432 failed: server does not support SSL, but SSL was required\n',
      }),
      ctx,
    );
    expect(rTlsOff).toEqual({
      codigo: 'TLS_NAO_SUPORTADO',
      mensagem: 'O servidor PostgreSQL destino (10.42.0.25:5432) está com SSL/TLS desligado; ative TLS no servidor destino.',
    });

    // 3. TLS_CERTIFICADO_INVALIDO (todas as variantes)
    for (const stderrTls of [
      'psql: error: SSL error: certificate verify failed',
      'psql: error: SSL SYSCALL error: EOF detected',
      'psql: error: connection failed: self-signed certificate in certificate chain',
    ]) {
      const rCert = diagnosticarErroPg(
        criarErroExec('Command failed: psql -X -d postgres', { stderr: stderrTls }),
        ctx,
      );
      expect(rCert).toEqual({
        codigo: 'TLS_CERTIFICADO_INVALIDO',
        mensagem: 'Falha na validação do certificado TLS do servidor destino; confira o Certificado CA PEM.',
      });
    }

    // 4. CONEXAO_RECUSADA
    const rRecusada = diagnosticarErroPg(
      criarErroExec('Command failed: psql -X -d postgres', {
        stderr: 'psql: error: connection to server at "10.42.0.25", port 5432 failed: Connection refused\n',
      }),
      ctx,
    );
    expect(rRecusada).toEqual({
      codigo: 'CONEXAO_RECUSADA',
      mensagem: 'Conexão recusada em 10.42.0.25:5432 (verifique se o PostgreSQL está ativo, listen_addresses e firewall/Security Group).',
    });

    // 5. TIMEOUT_CONEXAO (timeout expired, ETIMEDOUT e timed out)
    for (const errTimeout of [
      criarErroExec('Command failed: psql -X -d postgres', { stderr: 'psql: error: timeout expired\n' }),
      criarErroExec('Command failed: psql -X -d postgres', { code: 'ETIMEDOUT' }),
      criarErroExec('Command failed: pg_restore -d macuxi', { stderr: 'pg_restore: error: connection timed out' }),
    ]) {
      const rTimeout = diagnosticarErroPg(errTimeout, ctx);
      expect(rTimeout).toEqual({
        codigo: 'TIMEOUT_CONEXAO',
        mensagem: 'Tempo esgotado ao conectar em 10.42.0.25:5432 (verifique rota privada VPC e Security Group/firewall na porta informada).',
      });
    }

    // 6. CREDENCIAIS_INVALIDAS (password authentication failed e role does not exist)
    for (const stderrCred of [
      `psql: error: FATAL:  password authentication failed for user "pgadmin" (PGPASSWORD=${SENHA_ADMIN_DESTINO})`,
      'psql: error: FATAL:  role "pgadmin" does not exist',
    ]) {
      const rCred = diagnosticarErroPg(criarErroExec('Command failed: psql -X -d postgres', { stderr: stderrCred }), ctx);
      expect(rCred).toEqual({
        codigo: 'CREDENCIAIS_INVALIDAS',
        mensagem: 'Usuário ou senha admin recusados pelo servidor PostgreSQL destino.',
      });
      expect(rCred.mensagem).not.toContain(SENHA_ADMIN_DESTINO);
    }

    // 7. PG_HBA_BLOQUEADO
    const rHba = diagnosticarErroPg(
      criarErroExec('Command failed: psql -X -d postgres', {
        stderr: 'psql: error: FATAL:  no pg_hba.conf entry for host "10.42.0.10", user "pgadmin", database "postgres", no encryption\n',
      }),
      ctx,
    );
    expect(rHba).toEqual({
      codigo: 'PG_HBA_BLOQUEADO',
      mensagem: 'O servidor PostgreSQL destino recusou o IP desta VM no pg_hba.conf (ou exige SSL/regra de rede).',
    });

    // 8. Demais erros SQL: linha limpa do stderr sanitizado, sem Command failed e sem vazar senha/URL
    const rSql = diagnosticarErroPg(
      criarErroExec(`Command failed: psql -X -v ON_ERROR_STOP=1 -At -d postgres -c "select 1" PGPASSWORD=${SENHA_ADMIN_DESTINO}`, {
        stderr: `ERROR:  permission denied for database macuxi_novo (postgresql://pgadmin:${SENHA_ADMIN_DESTINO}@10.42.0.25:5432/macuxi_novo)\nDETAIL:  sem privilégio\n`,
      }),
      ctx,
    );
    expect(rSql.codigo).toBe('ERRO_POSTGRESQL');
    expect(rSql.mensagem).toContain('ERROR: permission denied for database macuxi_novo');
    expect(rSql.mensagem).not.toContain('Command failed');
    expect(rSql.mensagem).not.toContain('psql -X');
    expect(rSql.mensagem).not.toContain(SENHA_ADMIN_DESTINO);
  });

  it('nunca expõe Command failed: psql -X em testar, preparar ou copiar quando psql/pg_restore falha', async () => {
    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-diag-e2e-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp: path.join(dirBase, 'app'),
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async () => {
        throw criarErroExec(`Command failed: psql -X -v ON_ERROR_STOP=1 -d postgres PGPASSWORD=${SENHA_ADMIN_DESTINO}`, {
          stderr: 'psql: error: connection to server at "10.42.0.25", port 5432 failed: server does not support SSL, but SSL was required\n',
        });
      },
    }) as unknown as ControladorDbctlTestavel;

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    expect(rTestar.ok).toBe(false);
    expect(rTestar.codigo).toBe('TLS_NAO_SUPORTADO');
    expect(String(rTestar.mensagem)).not.toContain('Command failed');
    expect(String(rTestar.mensagem)).not.toContain('psql -X');
    expect(String(rTestar.mensagem)).not.toContain(SENHA_ADMIN_DESTINO);
  });

  it('faz fallback -d postgres -> -d <destino.banco> -> -d template1 na sonda e reaproveita template1 no CREATE DATABASE', async () => {
    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-fallback-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));
    const dirApp = path.join(dirBase, 'app');
    const fsSync = await import('node:fs');
    fsSync.mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, '.env'), 'MACUXI_PG_APP_SENHA=App#Teste2026\nMACUXI_PG_WORKER_SENHA=Worker#Teste2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'portal.env'), 'MACUXI_PG_PORTAL_SENHA=Portal#Teste2026\n', { mode: 0o600 });

    const chamadasPsql: { banco: string; sql: string }[] = [];
    let bancoDestinoCriado = false;

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async (comando: string, args: string[]) => {
        if (comando === 'psql') {
          if (args.includes('-f')) return { stdout: '', stderr: '' };
          const idxD = args.indexOf('-d');
          const banco = idxD >= 0 ? args[idxD + 1] ?? '' : '';
          const sql = args[args.indexOf('-c') + 1] ?? '';
          chamadasPsql.push({ banco, sql });

          if (banco === 'postgres') {
            throw criarErroExec('Command failed: psql -X -d postgres', {
              stderr: 'psql: error: connection to server at "10.42.0.25", port 5432 failed: FATAL:  database "postgres" does not exist\n',
            });
          }
          if (banco === DESTINO.banco && !bancoDestinoCriado) {
            throw criarErroExec(`Command failed: psql -X -d ${DESTINO.banco}`, {
              stderr: `psql: error: FATAL:  database "${DESTINO.banco}" does not exist\n`,
            });
          }
          if (sql.includes("current_setting('server_version')")) {
            return { stdout: `16.6|t|TLSv1.3|t|t|${bancoDestinoCriado ? 't' : 'f'}\n`, stderr: '' };
          }
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) {
            return { stdout: bancoDestinoCriado ? '1\n' : '\n', stderr: '' };
          }
          if (sql.toLowerCase().startsWith('create database ')) {
            bancoDestinoCriado = true;
            return { stdout: 'CREATE DATABASE\n', stderr: '' };
          }
          if (sql.includes('to_regclass(')) return { stdout: 'ok\n', stderr: '' };
          if (sql.includes('bit_xor(hashtextextended')) return { stdout: '0|0\n', stderr: '' };
          if (sql.includes('group by tenant_id')) return { stdout: '', stderr: '' };
          if (sql.includes('from public.macuxi_migracao')) return { stdout: '0139_remover_catalogo\n', stderr: '' };
          if (sql.includes('pg_roles where rolname in')) {
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes('from pg_policy p join pg_class')) return { stdout: '0|74|120\n', stderr: '' };
          if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('plataforma.tenant t where t.deleted_at')) return { stdout: '', stderr: '' };
          if (sql.includes("set_config('app.tenant_id'")) return { stdout: '0|0\n', stderr: '' };
          if (sql.includes('plataforma.tenants_ativos()')) return { stdout: '0|0\n', stderr: '' };
          if (sql.includes('has_table_privilege')) return { stdout: 'f|f|f|f\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump' || comando === 'pg_restore') return { stdout: '', stderr: '' };
        if (comando === 'docker') return { stdout: '1048576\n', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    }) as unknown as ControladorDbctlTestavel;

    // 1. Sonda tenta -d postgres -> -d macuxi_novo -> -d template1 e descobre template1
    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    expect(rTestar.ok).toBe(true);
    const bancosSonda = chamadasPsql.slice(0, 4).map((c) => c.banco);
    expect(bancosSonda).toEqual(['postgres', DESTINO.banco, 'template1', 'template1']);
    expect((rTestar.diagnostico as { banco_manutencao?: string }).banco_manutencao).toBe('template1');

    // 2. Preparar completo reaproveita -d template1 na checagem e no CREATE DATABASE
    chamadasPsql.length = 0;
    const rPreparar = await ctl.processarMensagem({
      verbo: 'preparar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
      modo_preparo: 'completo',
    });
    expect(rPreparar.ok).toBe(true);
    expect(bancoDestinoCriado).toBe(true);
    const chamadaCreate = chamadasPsql.find((c) => c.sql.toLowerCase().startsWith('create database '));
    expect(chamadaCreate).toEqual({
      banco: 'template1',
      sql: `create database "${DESTINO.banco}"`,
    });
    // Não tentou mais `-d postgres` porque reaproveitou `template1` descoberto na sonda
    expect(chamadasPsql.some((c) => c.banco === 'postgres')).toBe(false);
  });

  it('faz fallback -d postgres -> -d <destino.banco> quando postgres não existe mas o banco destino já existe', async () => {
    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-fallback-dest-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));

    const bancosTentados: string[] = [];
    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp: path.join(dirBase, 'app'),
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async (comando: string, args: string[]) => {
        if (comando === 'psql') {
          const banco = args[args.indexOf('-d') + 1] ?? '';
          const sql = args[args.indexOf('-c') + 1] ?? '';
          bancosTentados.push(banco);
          if (banco === 'postgres') {
            throw criarErroExec('Command failed: psql -X -d postgres', {
              stderr: 'psql: error: FATAL:  database "postgres" does not exist\n',
            });
          }
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|t\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        return { stdout: '0\n', stderr: '' };
      },
    }) as unknown as ControladorDbctlTestavel;

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    expect(rTestar.ok).toBe(true);
    expect(bancosTentados[0]).toBe('postgres');
    expect(bancosTentados[1]).toBe(DESTINO.banco);
    expect(bancosTentados).not.toContain('template1');
    expect((rTestar.diagnostico as { banco_manutencao?: string }).banco_manutencao).toBe(DESTINO.banco);
  });

  it('preparar-vm.sh cria /run/macuxi-fdv-dbctl/tmp via RuntimeDirectory mantendo o hardening systemd', () => {
    const prepararVm = readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../scripts/deploy/producao/preparar-vm.sh'),
      'utf8',
    );
    expect(prepararVm).toContain('RuntimeDirectory=macuxi-fdv-dbctl macuxi-fdv-dbctl/tmp');
    expect(prepararVm).toContain('RuntimeDirectoryMode=0750');
    expect(prepararVm).toContain('NoNewPrivileges=yes');
    expect(prepararVm).toContain('ProtectSystem=strict');
  });
});

describe('Multibanco: POST /v1/plataforma/banco/inspecionar, bancos em /testar e banco_origem em /copiar', () => {
  it('bloqueia não-Master em /inspecionar (403) e permite Master consultar sem senha do Master com Cache-Control: no-store', async () => {
    const sNaoMaster = await montarCenario({ ator: MASTER, perfil: 'administrador' });
    const r403 = await sNaoMaster.app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.inspecionar,
      payload: { destino: DESTINO },
    });
    expect(r403.statusCode).toBe(403);

    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-insp-api-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));
    const socketPath = path.join(dirBase, 'fdv.sock');
    const dirApp = path.join(dirBase, 'app');
    const fsSync = await import('node:fs');
    fsSync.mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });

    let bancoOrigemRecebido: string | null = null;
    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      sondarDestino: async () => ({
        versao_pg: '16.6',
        tls: true,
        tls_verificado: true,
        latencia_ms: 4,
        createdb: true,
        createrole: true,
        banco_existe: true,
        banco_tem_dados: false,
        tabelas_existentes: 0,
        espaco_livre_bytes: 50 * 1024 * 1024 * 1024,
        tamanho_atual_bytes: 1024 * 1024,
        vector_versao: '0.8.0',
      }),
      inspecionarDestino: async (dest: { banco: string }) => ({
        banco_selecionado: dest.banco,
        bancos_destino: [
          { nome: dest.banco, tamanho_bytes: 16_777_216, tabelas_qtd: 68, ultima_migracao: '0139_remover_catalogo', rls_violacoes: 0, situacao: 'preparado' },
          { nome: 'outro_db', tamanho_bytes: 8_388_608, tabelas_qtd: 0, ultima_migracao: null, rls_violacoes: null, situacao: 'vazio' },
        ],
        bancos_origem: ['macuxi', 'macuxi_homolog'],
        tabelas: [{ schema: 'catalogo', tabela: 'produto', tamanho_bytes: 4_096_000, linhas_estimadas: 2500 }],
        atualizado_em_utc: '2026-12-07T10:30:00.000Z',
      }),
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executarCopiaDados: async (_d: unknown, _t: unknown, op: { bancoOrigem?: string | null }) => {
        bancoOrigemRecebido = op?.bancoOrigem ?? null;
      },
      executarConferenciaPosCopia: async () => ({
        tabelas_conferidas: [{ tabela: 'plataforma.tenant', origem: 1, destino: 1, igual: true }],
        divergencias: 0,
        ultima_migracao_origem: '0139_remover_catalogo',
        ultima_migracao_destino: '0139_remover_catalogo',
        migracoes_iguais: true,
        papeis_ok: true,
        rls_violacoes: 0,
        vector_versao: '0.8.0',
      }),
    });
    const srv = await iniciarServidorDbctl({ socketPath, controlador: ctl });
    limpezas.push(() => srv.fechar());

    const fontePlataforma: FontePlataforma = {
      tenantAtivo: async () => true,
      listarEmpresas: async () => ({ itens: [] }),
      provisionar: async () => ({}),
      auditar: async () => undefined,
      adminsDaEmpresa: async () => [],
      redefinirSenhaAdmin: async () => ({}),
      perfilDaSessao: async () => ({
        perfil: 'superadmin',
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
    const fonteReautenticar: FonteReautenticar = {
      reautenticar: async () => ({ super_admin_id: MASTER.id, email: 'master@macuxi.com.br', senha_hash: HASH_MASTER }),
      tentativaEstado: async () => ({ falhas: 0, bloqueado_ate: null }),
      tentativaFalha: async () => ({ falhas: 1, bloqueado_ate: null }),
      tentativaSucesso: async () => undefined,
    };

    const app = createApp({
      ...opcoesDeTeste(),
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async () => MASTER,
      plataforma: fontePlataforma,
      clienteDbctl: criarClienteDbctlSocket(socketPath),
      bancoDadosPortal: {
        fonteReautenticar,
        conferirSenha: (s, h) => s === SENHA_MASTER && h === HASH_MASTER,
        segredoPlataforma: () => SEGREDO_PORTAL,
        coletarTelemetria: async () => TELEMETRIA_OK,
      },
    });
    limpezas.push(() => app.close());

    // 1. POST /testar já devolve bancos_destino e bancos_origem
    const rTestar = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    expect(rTestar.statusCode).toBe(200);
    expect(rTestar.json().bancos_destino).toHaveLength(2);
    expect(rTestar.json().bancos_origem).toEqual(['macuxi', 'macuxi_homolog']);

    // 2. POST /inspecionar funciona sem senha do Master e devolve tabelas internas + Cache-Control: no-store
    const rInsp = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.inspecionar, payload: { destino: DESTINO } });
    expect(rInsp.statusCode).toBe(200);
    expect(rInsp.headers['cache-control']).toContain('no-store');
    expect(rInsp.json().banco_selecionado).toBe(DESTINO.banco);
    expect(rInsp.json().bancos_destino).toHaveLength(2);
    expect(rInsp.json().tabelas).toEqual([{ schema: 'catalogo', tabela: 'produto', tamanho_bytes: 4_096_000, linhas_estimadas: 2500 }]);

    // 3. POST /copiar repassa banco_origem opcional ao dbctl
    const rCopiar = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: {
        operacao_id: rTestar.json().operacao_id,
        destino: DESTINO,
        banco_origem: 'macuxi_homolog',
        senha_superadmin: SENHA_MASTER,
      },
    });
    expect(rCopiar.statusCode).toBe(202);
    const final = await esperarConclusaoOperacao(app, rCopiar.json().operacao_id);
    expect(final.status).toBe('concluida');
    expect(bancoOrigemRecebido).toBe('macuxi_homolog');

    // 4. POST /copiar recusa banco_origem inválido (400)
    const rInvalido = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.copiar,
      payload: {
        destino: DESTINO,
        banco_origem: 'Invalido;DROP',
        senha_superadmin: SENHA_MASTER,
      },
    });
    expect(rInvalido.statusCode).toBe(400);
  });
});

describe('Virada resiliente: repasse de operacao_vm_em_andamento e ultima_virada no GET /status', () => {
  it('repassa operacao_vm_em_andamento durante ativação e ultima_virada após ativação, reversão e rollback', async () => {
    const dirBase = mkdtempSync(path.join(tmpdir(), 'fdv-virada-status-test-'));
    limpezas.push(() => rmSync(dirBase, { recursive: true, force: true }));

    const dirConfig = path.join(dirBase, 'etc-fdv');
    const dirApp = path.join(dirBase, 'opt-macuxi');
    const dirTmpBase = path.join(dirBase, 'tmp');
    const caminhoChave = path.join(dirBase, 'dbctl-master.key');
    const caminhoAuditoria = path.join(dirBase, 'auditoria.jsonl');
    const caminhoLock = path.join(dirBase, 'vm.lock');
    const socketPath = path.join(dirBase, 'fdv.sock');
    const fsSync = await import('node:fs');
    fsSync.mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOriginal2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'imagens.env'), 'MACUXI_VERSAO=v1.0.50\nMACUXI_PG_SSL_LIBPQ=require\nMACUXI_PG_SSL_NODE=no-verify\n', { mode: 0o600 });

    const controleRecriacao: { entrou: (() => void) | null; liberar: (() => void) | null } = {
      entrou: null,
      liberar: null,
    };
    let bloquearProximaRecriacao = false;
    let falharProximaSaude = false;
    let recriacoes = 0;

    const ctl = criarControladorDbctl({
      dirConfig,
      caminhoChave,
      dirApp,
      dirTmpBase,
      caminhoLock,
      caminhoAuditoria,
      conferirRota: false,
      timeoutSaudeMs: 120,
      intervaloSaudeMs: 20,
      validarCaPem: async () => undefined,
      lerBackupTimer: async () => ({
        timer_ativo: true,
        ultimo_em_utc: '2026-12-07T06:00:00.000Z',
        proximo_em_utc: '2026-12-08T06:00:00.000Z',
        situacao: 'ok',
        detalhe: 'ativo',
      }),
      sondarDestino: async () => ({
        versao_pg: '16.6',
        tls: true,
        tls_verificado: true,
        latencia_ms: 4,
        createdb: true,
        createrole: true,
        banco_existe: true,
        banco_tem_dados: false,
        tabelas_existentes: 0,
        espaco_livre_bytes: 50 * 1024 * 1024 * 1024,
        tamanho_atual_bytes: 1024 * 1024,
        vector_versao: '0.8.0',
      }),
      recriarServicos: async () => {
        recriacoes += 1;
        if (bloquearProximaRecriacao) {
          bloquearProximaRecriacao = false;
          controleRecriacao.entrou?.();
          await new Promise<void>((resolve) => {
            controleRecriacao.liberar = resolve;
          });
        }
      },
      sondarSaude: async () => {
        if (falharProximaSaude && recriacoes === 3) {
          return { ok: false, versao: null };
        }
        return { ok: true, versao: 'v1.0.50' };
      },
    });
    const srv = await iniciarServidorDbctl({ socketPath, controlador: ctl });
    limpezas.push(() => srv.fechar());

    const fontePlataforma: FontePlataforma = {
      tenantAtivo: async () => true,
      listarEmpresas: async () => ({ itens: [] }),
      provisionar: async () => ({}),
      auditar: async () => undefined,
      adminsDaEmpresa: async () => [],
      redefinirSenhaAdmin: async () => ({}),
      perfilDaSessao: async () => ({
        perfil: 'superadmin',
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
    const fonteReautenticar: FonteReautenticar = {
      reautenticar: async () => ({ super_admin_id: MASTER.id, email: 'master@macuxi.com.br', senha_hash: HASH_MASTER }),
      tentativaEstado: async () => ({ falhas: 0, bloqueado_ate: null }),
      tentativaFalha: async () => ({ falhas: 1, bloqueado_ate: null }),
      tentativaSucesso: async () => undefined,
    };

    const app = createApp({
      ...opcoesDeTeste(),
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async () => MASTER,
      plataforma: fontePlataforma,
      clienteDbctl: criarClienteDbctlSocket(socketPath),
      bancoDadosPortal: {
        fonteReautenticar,
        conferirSenha: (s, h) => s === SENHA_MASTER && h === HASH_MASTER,
        segredoPlataforma: () => SEGREDO_PORTAL,
        coletarTelemetria: async () => TELEMETRIA_OK,
      },
    });
    limpezas.push(() => app.close());

    // 1. Estado inicial
    const st0 = StatusBancoRespostaSchema.parse((await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).json());
    expect(st0.operacao_vm_em_andamento).toBe(false);
    expect(st0.ultima_virada).toBeNull();

    // 2. Durante ativação em andamento -> operacao_vm_em_andamento: true
    const rTest = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const { operacao_id } = rTest.json();
    bloquearProximaRecriacao = true;
    const pEntrou = new Promise<void>((resolve) => {
      controleRecriacao.entrou = resolve;
    });
    const pAtivar = app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    await pEntrou;

    const stEmAndamento = StatusBancoRespostaSchema.parse((await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).json());
    expect(stEmAndamento.operacao_vm_em_andamento).toBe(true);

    controleRecriacao.liberar?.();
    const rAtivar = await pAtivar;
    expect(rAtivar.statusCode).toBe(200);

    const stAtivado = StatusBancoRespostaSchema.parse((await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).json());
    expect(stAtivado.operacao_vm_em_andamento).toBe(false);
    expect(stAtivado.ultima_virada).toMatchObject({
      tipo: 'ativar',
      resultado: 'ok',
      host: DESTINO.host,
      porta: DESTINO.porta,
      banco: DESTINO.banco,
      motivo: null,
    });

    // 3. Após reversão -> ultima_virada tipo: 'reverter', resultado: 'ok'
    const rRev = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.reverter,
      payload: { senha_superadmin: SENHA_MASTER },
    });
    expect(rRev.statusCode).toBe(200);

    const stRevertido = StatusBancoRespostaSchema.parse((await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).json());
    expect(stRevertido.operacao_vm_em_andamento).toBe(false);
    expect(stRevertido.ultima_virada).toMatchObject({
      tipo: 'reverter',
      resultado: 'ok',
      host: '172.18.3.212',
      porta: 5432,
      banco: 'macuxi',
      motivo: null,
    });

    // 4. Após rollback na ativação -> ultima_virada tipo: 'ativar', resultado: 'rollback_executado'
    falharProximaSaude = true;
    const rTest2 = await app.inject({ method: 'POST', url: ROTAS_BANCO_DADOS.testar, payload: { destino: DESTINO } });
    const rAtivarRollback = await app.inject({
      method: 'POST',
      url: ROTAS_BANCO_DADOS.ativar,
      payload: { operacao_id: rTest2.json().operacao_id, destino: DESTINO, senha_superadmin: SENHA_MASTER },
    });
    expect(rAtivarRollback.statusCode).toBe(503);

    const stRollback = StatusBancoRespostaSchema.parse((await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status })).json());
    expect(stRollback.operacao_vm_em_andamento).toBe(false);
    expect(stRollback.ultima_virada?.tipo).toBe('ativar');
    expect(stRollback.ultima_virada?.resultado).toBe('rollback_executado');
    expect(stRollback.ultima_virada?.motivo).toBeTruthy();
    expect(stRollback.ultima_virada?.motivo).not.toContain(SENHA_ADMIN_DESTINO);
  });

  it('normaliza para null quando dbctl devolve ultima_virada malformada sem quebrar GET /status', async () => {
    const fontePlataforma: FontePlataforma = {
      tenantAtivo: async () => true,
      listarEmpresas: async () => ({ itens: [] }),
      provisionar: async () => ({}),
      auditar: async () => undefined,
      adminsDaEmpresa: async () => [],
      redefinirSenhaAdmin: async () => ({}),
      perfilDaSessao: async () => ({
        perfil: 'superadmin',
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
    const app = createApp({
      ...opcoesDeTeste(),
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async () => MASTER,
      plataforma: fontePlataforma,
      clienteDbctl: {
        chamar: async () => ({
          ok: true,
          origem: 'superadmin',
          host: '10.42.0.25',
          porta: 5432,
          banco: 'macuxi_novo',
          tls_modo: 'require',
          operacao_vm_em_andamento: true,
          ultima_virada: { tipo: 'desconhecido', resultado: 123 },
        }),
      },
      bancoDadosPortal: {
        segredoPlataforma: () => SEGREDO_PORTAL,
        coletarTelemetria: async () => TELEMETRIA_OK,
      },
    });
    limpezas.push(() => app.close());

    const res = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(res.statusCode).toBe(200);
    const corpo = StatusBancoRespostaSchema.parse(res.json());
    expect(corpo.operacao_vm_em_andamento).toBe(true);
    expect(corpo.ultima_virada).toBeNull();
  });

  it('repassa admin_usuario opcional de admin.env em status.servidor sem expor senha nem CA PEM', async () => {
    const { app, dirApp } = await montarCenario();
    writeFileSync(
      path.join(dirApp, 'admin.env'),
      `MACUXI_PG_ADMIN_USUARIO=macuxi_admin\nMACUXI_PG_ADMIN_SENHA=${SENHA_ADMIN_DESTINO}\n`,
      { mode: 0o600 },
    );
    writeFileSync(path.join(dirApp, 'certs', 'dbaas-ca.pem'), `${CA_PEM}\n`, { mode: 0o644 });

    const resCom = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(resCom.statusCode).toBe(200);
    const corpoCom = StatusBancoRespostaSchema.parse(resCom.json());
    expect(corpoCom.servidor.admin_usuario).toBe('macuxi_admin');
    expect(corpoCom.servidor.tls_modo).toBe('verify-full');

    const textoCom = resCom.body;
    expect(textoCom).not.toContain(SENHA_ADMIN_DESTINO);
    expect(textoCom).not.toContain('admin_senha');
    expect(textoCom).not.toContain('ca_pem');
    expect(textoCom).not.toContain('BEGIN CERTIFICATE');
    expect(textoCom).not.toContain('MIIBIjAN');

    // Quando admin.env não existe, status.servidor.admin_usuario é omitido sem erro
    rmSync(path.join(dirApp, 'admin.env'), { force: true });
    const resSem = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(resSem.statusCode).toBe(200);
    const corpoSem = StatusBancoRespostaSchema.parse(resSem.json());
    expect(corpoSem.servidor.admin_usuario).toBeUndefined();
  });

  it('descarta campos sensíveis mesmo se dbctl retornar chaves extras junto com admin_usuario', async () => {
    const fontePlataforma: FontePlataforma = {
      tenantAtivo: async () => true,
      listarEmpresas: async () => ({ itens: [] }),
      provisionar: async () => ({}),
      auditar: async () => undefined,
      adminsDaEmpresa: async () => [],
      redefinirSenhaAdmin: async () => ({}),
      perfilDaSessao: async () => ({
        perfil: 'superadmin',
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
    const app = createApp({
      ...opcoesDeTeste(),
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async () => MASTER,
      plataforma: fontePlataforma,
      clienteDbctl: {
        chamar: async () => ({
          ok: true,
          origem: 'superadmin',
          host: '10.42.0.25',
          porta: 5432,
          banco: 'macuxi_novo',
          admin_usuario: '  pgadmin  ',
          admin_senha: SENHA_ADMIN_DESTINO,
          ca_pem: CA_PEM,
          tls_modo: 'verify-full',
        }),
      },
      bancoDadosPortal: {
        segredoPlataforma: () => SEGREDO_PORTAL,
        coletarTelemetria: async () => TELEMETRIA_OK,
      },
    });
    limpezas.push(() => app.close());

    const res = await app.inject({ method: 'GET', url: ROTAS_BANCO_DADOS.status });
    expect(res.statusCode).toBe(200);
    const corpo = StatusBancoRespostaSchema.parse(res.json());
    expect(corpo.servidor.admin_usuario).toBe('pgadmin');
    expect(res.body).not.toContain(SENHA_ADMIN_DESTINO);
    expect(res.body).not.toContain('admin_senha');
    expect(res.body).not.toContain('ca_pem');
    expect(res.body).not.toContain('BEGIN CERTIFICATE');
  });
});



