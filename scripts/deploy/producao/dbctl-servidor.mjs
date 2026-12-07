#!/usr/bin/env node
/**
 * Controlador local seguro `macuxi-fdv-dbctl` do Macuxi FDV (ADR 0091, paridade 1:1 com ADR 0028 do ERP).
 *
 * - Ouve EXCLUSIVAMENTE em Unix socket (`/run/macuxi-fdv-dbctl/fdv.sock`, modo 0660, grupo GID 1000) — zero porta TCP.
 * - Roda sem `root` (usuário de deploy, grupo GID 1000, grupo suplementar `docker`) com sandboxing systemd (`macuxi-fdv-dbctl.service`).
 * - Opera EXCLUSIVAMENTE em `/etc/macuxi/fdv/` e `/opt/macuxi/` (isolamento total FDV ↔ ERP).
 * - Protocolo JSON fechado de 7 verbos: `status`, `testar`, `preparar`, `copiar`, `operacao`, `ativar`, `reverter`.
 * - Zero shell livre: todos os comandos rodam por `execFile`/`spawn` com caminhos fixos e segredos via `env`/`stdin`.
 * - Armazenamento cifrado em AES-256-GCM (`0600`, AAD=`macuxi-dbctl:fdv:v1`), trava `/var/lock/macuxi-producao-vm.lock`,
 *   cópia assíncrona em 4 etapas com falha segura e rollback automático ≤ 30 s.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile as execFileCb, spawn } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  closeSync,
} from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFileCb);

export const AAD_FDV = 'macuxi-dbctl:fdv:v1';
const MAGIC_CIFRA = Buffer.from('MDB1');
const MAX_PAYLOAD_BYTES = 128 * 1024;
const TTL_OPERACAO_MS = 30 * 60 * 1000;
const RE_ID_PG = /^[a-z_][a-z0-9_]{0,62}$/;
const RE_HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const RE_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const RE_IPV6 = /^[0-9a-fA-F:]+$/;
const RE_CERT_PEM = /^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/;
const RE_CHAVE_PRIVADA = /-----\s*BEGIN\s+[A-Z0-9 ]*PRIVATE KEY\s*-----/i;
const VERBOS_PERMITIDOS = new Set(['status', 'testar', 'inspecionar', 'preparar', 'copiar', 'operacao', 'ativar', 'reverter']);

export const TABELAS_CONFERENCIA_FDV = [
  'plataforma.tenant',
  'plataforma.super_admin',
  'core.usuario',
  'core.cliente',
  'core.produto',
  'vendedor.pedido',
];

/**
 * Filtra o TOC de `pg_restore --list` removendo objetos gerenciados pelo servidor DBaaS
 * (`EXTENSION`, `EVENT TRIGGER`, `COMMENT - EXTENSION` e `SCHEMA - public`) que causam
 * `ERROR: must be owner of extension pgaudit` quando o usuário admin não é SUPERUSER.
 */
export function filtrarTocRestore(tocTexto) {
  const linhas = String(tocTexto ?? '').split(/\r?\n/);
  const filtradas = linhas.filter((linha) => {
    const l = linha.trimStart();
    if (/^\d+;\s+\d+\s+\d+\s+(?:EXTENSION|EVENT TRIGGER)\b/.test(l)) return false;
    if (/^\d+;\s+\d+\s+\d+\s+COMMENT\s+-\s+EXTENSION\b/.test(l)) return false;
    if (/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public(?:\s|$)/.test(l)) return false;
    return true;
  });
  const corpo = filtradas.join('\n').trimEnd();
  return corpo ? `${corpo}\n` : '';
}

/** Remove qualquer senha, string postgres:// ou PEM de textos técnicos (RN-BD-13 / Regra 8). */
export function redigirSegredos(texto, segredos = []) {
  let out = String(texto ?? '')
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, 'postgresql://[REDIGIDO]')
    .replace(/\b(PGPASSWORD|MACUXI_PG_[A-Z0-9_]*SENHA|admin_senha|senha_superadmin|password|passwd)\s*=\s*['"]?[^\s;,&'"]+['"]?/gi, '$1=[REDIGIDO]')
    .replace(/-----\s*BEGIN\s+[A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)\s*-----[\s\S]*?-----\s*END\s+[A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)\s*-----/gi, '[PEM_REDIGIDO]');
  for (const s of segredos) {
    if (typeof s === 'string' && s.length >= 4) out = out.split(s).join('[REDIGIDO]');
  }
  return out;
}

function extrairStderrErro(err) {
  if (!err || err.stderr === undefined || err.stderr === null) return '';
  return Buffer.isBuffer(err.stderr) ? err.stderr.toString('utf8') : String(err.stderr);
}

function extrairStdoutErro(err) {
  if (!err || err.stdout === undefined || err.stdout === null) return '';
  return Buffer.isBuffer(err.stdout) ? err.stdout.toString('utf8') : String(err.stdout);
}

const RE_ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');
const RE_RUIDO_DOCKER_COMPOSE =
  /^(?:(?:Container|Network|Volume)\s+\S+\s+(?:Creating|Created|Starting|Started|Stopping|Stopped|Removing|Removed|Waiting|Running)\b|[✔⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏])/i;
const RE_ERRO_REAL_INICIO = /^(?:ERROR:|FATAL:|Error:|FALHA\b|psql:|pg_dump:|pg_restore:)/;
const RE_ERRO_REAL_QUALQUER = /(?:ERROR:|FATAL:|Error:|\bFALHA\b|psql:|pg_dump:|pg_restore:)/;

function limparLinhasErro(texto) {
  return String(texto ?? '')
    .replace(RE_ANSI, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*Command failed:\s*.*$/i, '').trim())
    .filter((l) => l && !RE_RUIDO_DOCKER_COMPOSE.test(l));
}

/** Detecta erro específico do PostgreSQL indicando banco inexistente (`database "<nome>" does not exist`). */
function erroBancoNaoExiste(err, nomeBanco) {
  const texto = [extrairStderrErro(err), err instanceof Error ? err.message : typeof err === 'string' ? err : '']
    .filter(Boolean)
    .join('\n');
  if (!texto) return false;
  if (nomeBanco) {
    const escapado = nomeBanco.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`database\\s+["']?${escapado}["']?\\s+does not exist`, 'i').test(texto);
  }
  return /database\s+["']?[^"'\s]+["']?\s+does not exist/i.test(texto);
}

/**
 * Traduz erros de execução de `psql`, `pg_dump`, `pg_restore` e `docker compose` em `{ codigo, mensagem }` claros e acionáveis em português,
 * sanitizando segredos via `redigirSegredos`, filtrando ruído de progresso do Docker Compose e removendo prefixos técnicos `Command failed: ...`.
 */
export function diagnosticarErroPg(err, contexto = {}) {
  const host = String(contexto.host ?? contexto.destino?.host ?? 'destino').trim() || 'destino';
  const portaNum = Number(contexto.porta ?? contexto.destino?.porta ?? 5432);
  const porta = Number.isFinite(portaNum) && portaNum > 0 ? portaNum : 5432;
  const segredos = [
    ...(Array.isArray(contexto.segredos) ? contexto.segredos : []),
    contexto.destino?.admin_senha,
    contexto.destino?.ca_pem,
  ].filter((s) => typeof s === 'string' && s.length > 0);

  const stderrBruto = extrairStderrErro(err);
  const stdoutBruto = extrairStdoutErro(err);
  const msgBruta = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  const textoAnalise = redigirSegredos([stderrBruto, stdoutBruto, msgBruta].filter(Boolean).join('\n'), segredos);

  if (
    err?.code === 'ENOENT' ||
    /\bspawn\s+(?:psql|pg_dump|pg_restore)\s+ENOENT\b/i.test(textoAnalise) ||
    /\b(?:psql|pg_dump|pg_restore):\s*(?:not found|No such file or directory)\b/i.test(textoAnalise)
  ) {
    return {
      codigo: 'PSQL_AUSENTE',
      mensagem: 'Cliente PostgreSQL (psql) não encontrado na VM.',
    };
  }

  if (/server does not support SSL/i.test(textoAnalise)) {
    return {
      codigo: 'TLS_NAO_SUPORTADO',
      mensagem: `O servidor PostgreSQL destino (${host}:${porta}) está com SSL/TLS desligado; ative TLS no servidor destino.`,
    };
  }

  if (/no pg_hba\.conf entry/i.test(textoAnalise)) {
    return {
      codigo: 'PG_HBA_BLOQUEADO',
      mensagem: 'O servidor PostgreSQL destino recusou o IP desta VM no pg_hba.conf (ou exige SSL/regra de rede).',
    };
  }

  if (
    /certificate verify failed|SSL error|SSL SYSCALL error|self[- ]signed certificate|unable to get local issuer certificate|unable to verify the first certificate|does not match host name/i.test(
      textoAnalise,
    )
  ) {
    return {
      codigo: 'TLS_CERTIFICADO_INVALIDO',
      mensagem: 'Falha na validação do certificado TLS do servidor destino; confira o Certificado CA PEM.',
    };
  }

  if (/connection refused|ECONNREFUSED/i.test(textoAnalise)) {
    return {
      codigo: 'CONEXAO_RECUSADA',
      mensagem: `Conexão recusada em ${host}:${porta} (verifique se o PostgreSQL está ativo, listen_addresses e firewall/Security Group).`,
    };
  }

  if (
    err?.code === 'ETIMEDOUT' ||
    (err?.killed === true && !stderrBruto.trim() && !stdoutBruto.trim()) ||
    /timeout expired|ETIMEDOUT|timed out/i.test(textoAnalise)
  ) {
    return {
      codigo: 'TIMEOUT_CONEXAO',
      mensagem: `Tempo esgotado ao conectar em ${host}:${porta} (verifique rota privada VPC e Security Group/firewall na porta informada).`,
    };
  }

  if (/password authentication failed|role\s+["']?[^"'\s]+["']?\s+does not exist|no password supplied|fe_sendauth/i.test(textoAnalise)) {
    return {
      codigo: 'CREDENCIAIS_INVALIDAS',
      mensagem: 'Usuário ou senha admin recusados pelo servidor PostgreSQL destino.',
    };
  }

  const linhasStderr = limparLinhasErro(redigirSegredos(stderrBruto, segredos));
  const linhasStdout = limparLinhasErro(redigirSegredos(stdoutBruto, segredos));
  const linhasMsg = limparLinhasErro(redigirSegredos(msgBruta, segredos));
  const candidatas =
    linhasStderr.length > 0 || linhasStdout.length > 0
      ? [...linhasStderr, ...linhasStdout]
      : linhasMsg;

  const linhaPrincipal =
    candidatas.find((l) => RE_ERRO_REAL_INICIO.test(l)) ??
    candidatas.find((l) => RE_ERRO_REAL_QUALQUER.test(l)) ??
    candidatas[candidatas.length - 1] ??
    'Falha ao executar comando no servidor PostgreSQL destino.';

  return {
    codigo: 'ERRO_POSTGRESQL',
    mensagem: linhaPrincipal.replace(/\s+/g, ' ').slice(0, 400),
  };
}

/** Grava arquivo de forma atômica (`tmp` + `chmod` + `fsync` + `rename`). */
export function gravarAtomico(caminho, conteudo, modo = 0o600) {
  const dir = path.dirname(caminho);
  mkdirSync(dir, { recursive: true });
  const tmp = `${caminho}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const fd = openSync(tmp, 'w', modo);
  try {
    writeFileSync(fd, conteudo);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  chmodSync(tmp, modo);
  renameSync(tmp, caminho);
}

/** Carrega (ou gera se ausente, modo 0600) a chave mestra AES-256 de 32 bytes. */
export function carregarChaveMestra(caminhoChave) {
  if (!existsSync(caminhoChave)) {
    const chave = randomBytes(32);
    gravarAtomico(caminhoChave, chave, 0o600);
    return chave;
  }
  const bruto = readFileSync(caminhoChave);
  if (bruto.length === 32) return bruto;
  const texto = bruto.toString('utf8').trim();
  if (/^[0-9a-fA-F]{64}$/.test(texto)) return Buffer.from(texto, 'hex');
  const b64 = Buffer.from(texto, 'base64');
  if (b64.length === 32) return b64;
  throw new Error('Chave mestra do macuxi-fdv-dbctl inválida (esperado 32 bytes).');
}

/** Cifra objeto JSON de credenciais do banco em AES-256-GCM com AAD fixo do FDV. */
export function cifrarCofreBanco(dados, chave, aad = AAD_FDV) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', chave, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const claro = Buffer.from(JSON.stringify(dados), 'utf8');
  const enc = Buffer.concat([cipher.update(claro), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC_CIFRA, iv, tag, enc]);
}

/** Decifra o cofre AES-256-GCM; falha fechada se adulterado ou AAD divergente. */
export function decifrarCofreBanco(buf, chave, aad = AAD_FDV) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 + 12 + 16 + 2) {
    throw new Error('Cofre cifrado de banco corrompido ou truncado.');
  }
  if (!buf.subarray(0, 4).equals(MAGIC_CIFRA)) {
    throw new Error('Assinatura inválida no cofre cifrado de banco.');
  }
  const iv = buf.subarray(4, 16);
  const tag = buf.subarray(16, 32);
  const enc = buf.subarray(32);
  const decipher = createDecipheriv('aes-256-gcm', chave, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const claro = Buffer.concat([decipher.update(enc), decipher.final()]);
  return JSON.parse(claro.toString('utf8'));
}

/** Valida destino contra SSRF/loopback/metadata/injeção (RN-BD-05). */
export function validarDestino(destino) {
  if (!destino || typeof destino !== 'object') return { codigo: 'VALIDACAO', mensagem: 'Destino ausente.' };
  const host = String(destino.host ?? '').trim();
  const limpo = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || /\s|[/@?#\\]/.test(host)) return { codigo: 'HOST_BLOQUEADO', mensagem: 'Host inválido.' };
  if (
    limpo === 'localhost' ||
    limpo.endsWith('.localhost') ||
    limpo === '::1' ||
    limpo === '0.0.0.0' ||
    limpo === '::' ||
    limpo.startsWith('fe80:') ||
    limpo.startsWith('::ffff:127.') ||
    limpo.startsWith('::ffff:169.254.') ||
    limpo === 'metadata.google.internal' ||
    limpo === 'metadata'
  ) {
    return { codigo: 'HOST_BLOQUEADO', mensagem: 'Endereço de loopback ou metadata de nuvem não é permitido.' };
  }
  const m4 = RE_IPV4.exec(limpo);
  if (m4) {
    const oct = [Number(m4[1]), Number(m4[2]), Number(m4[3]), Number(m4[4])];
    if (oct.some((n) => n < 0 || n > 255)) return { codigo: 'HOST_BLOQUEADO', mensagem: 'IPv4 inválido.' };
    if (oct[0] === 127 || oct[0] === 0 || (oct[0] === 169 && oct[1] === 254)) {
      return { codigo: 'HOST_BLOQUEADO', mensagem: 'Endereço reservado (loopback/link-local/metadata) bloqueado.' };
    }
  } else if (limpo.includes(':')) {
    if (!RE_IPV6.test(limpo) || limpo.length > 45) return { codigo: 'HOST_BLOQUEADO', mensagem: 'IPv6 inválido.' };
  } else if (!RE_HOST.test(host) || host.includes('..')) {
    return { codigo: 'HOST_BLOQUEADO', mensagem: 'Host DNS inválido.' };
  }

  const porta = Number(destino.porta ?? 5432);
  if (!Number.isInteger(porta) || porta < 1024 || porta > 65535) {
    return { codigo: 'VALIDACAO', mensagem: 'Porta fora do intervalo permitido (1024..65535).' };
  }
  const banco = String(destino.banco ?? '').trim();
  if (!RE_ID_PG.test(banco)) return { codigo: 'VALIDACAO', mensagem: 'Nome do banco inválido.' };
  const adminUsuario = String(destino.admin_usuario ?? '').trim();
  if (!RE_ID_PG.test(adminUsuario)) return { codigo: 'VALIDACAO', mensagem: 'Usuário admin inválido.' };
  const adminSenha = String(destino.admin_senha ?? '');
  if (!adminSenha || adminSenha.length > 512) return { codigo: 'VALIDACAO', mensagem: 'Senha admin inválida.' };
  const volumeGib = Number(destino.volume_gib ?? 50);
  if (!Number.isInteger(volumeGib) || volumeGib < 5 || volumeGib > 65536) {
    return { codigo: 'VALIDACAO', mensagem: 'Volume contratado inválido (5..65536 GiB).' };
  }
  const caPem = destino.ca_pem ? String(destino.ca_pem).trim() : null;
  if (caPem) {
    if (Buffer.byteLength(caPem, 'utf8') > 65_536) return { codigo: 'VALIDACAO', mensagem: 'CA PEM acima de 64 KiB.' };
    if (RE_CHAVE_PRIVADA.test(caPem)) return { codigo: 'VALIDACAO', mensagem: 'Chave privada recusada no campo CA PEM.' };
    if (!RE_CERT_PEM.test(caPem)) return { codigo: 'VALIDACAO', mensagem: 'Certificado CA PEM inválido.' };
  }
  return null;
}

export function hashDestino(destino) {
  const caLimpo = destino.ca_pem ? String(destino.ca_pem).trim() : null;
  const caSha = caLimpo ? createHash('sha256').update(caLimpo, 'utf8').digest('hex') : '';
  const canonico = JSON.stringify([
    String(destino.host).trim().toLowerCase(),
    Number(destino.porta ?? 5432),
    String(destino.banco).trim(),
    Number(destino.volume_gib ?? 50),
    String(destino.admin_usuario).trim(),
    caSha,
  ]);
  return createHash('sha256').update(canonico, 'utf8').digest('hex');
}

function lerEnvSimples(caminho) {
  if (!existsSync(caminho)) return {};
  const out = {};
  for (const linha of readFileSync(caminho, 'utf8').split(/\r?\n/)) {
    const t = linha.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function versaoVectorSuficiente(v) {
  if (!v) return false;
  const m = /^(\d+)\.(\d+)/.exec(String(v).trim());
  if (!m) return false;
  const maj = Number(m[1]);
  const min = Number(m[2]);
  return maj > 0 || min >= 8;
}

/** Cria o template inicial das 4 etapas reais do verbo `copiar`. */
function criarEtapasCopia() {
  return [
    { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino, TLS, PG 16, pgvector e espaço', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
    { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar worker de escrita', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
    { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Preparar extensão, papéis SCRAM e copiar banco (pg_dump/pg_restore)', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
    { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia (contagens, migração, papéis e RLS)', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
  ];
}

class ErroControlador extends Error {
  constructor(codigo, mensagem, extra = {}) {
    super(mensagem);
    this.codigo = codigo;
    this.extra = extra;
  }
}

/** Executor padrão de comandos do host (sem shell livre: sempre `execFile`). */
async function executarComandoPadrao(comando, args, op = {}) {
  const { stdout, stderr } = await execFileAsync(comando, args, {
    cwd: op.cwd,
    env: op.env ? { ...process.env, ...op.env } : process.env,
    input: op.input,
    timeout: op.timeoutMs ?? 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') };
}

/**
 * Instancia a máquina de estados e os 7 verbos do `macuxi-fdv-dbctl`.
 * Todas as dependências de IO de host são configuráveis para testes isolados sem Docker.
 */
export function criarControladorDbctl(op = {}) {
  const dirConfig = op.dirConfig ?? process.env.MACUXI_DBCTL_CONFIG_DIR ?? '/etc/macuxi/fdv';
  const caminhoChave = op.caminhoChave ?? process.env.MACUXI_DBCTL_MASTER_KEY ?? '/etc/macuxi/fdv/dbctl-master.key';
  const dirApp = op.dirApp ?? process.env.MACUXI_DIR ?? '/opt/macuxi';
  const caminhoAuditoria = op.caminhoAuditoria ?? process.env.MACUXI_DBCTL_AUDIT_LOG ?? '/var/log/macuxi-fdv-dbctl/auditoria.jsonl';
  const caminhoLock = op.caminhoLock ?? process.env.MACUXI_DBCTL_LOCK ?? '/var/lock/macuxi-producao-vm.lock';
  const dirTmpBase = op.dirTmpBase ?? process.env.MACUXI_DBCTL_TMP_DIR ?? '/run/macuxi-fdv-dbctl/tmp';
  const conferirRota = op.conferirRota ?? process.env.MACUXI_CONFERIR_ROTA !== '0';
  const timeoutSaudeMs = op.timeoutSaudeMs ?? 30_000;
  const intervaloSaudeMs = op.intervaloSaudeMs ?? 2_000;
  const relogio = op.relogio ?? (() => new Date());
  const executar = op.executar ?? executarComandoPadrao;
  const sondarSaude = op.sondarSaude ?? (async () => {
    const res = await executar('curl', ['-fsS', '-m', '5', 'http://127.0.0.1:8100/v1/saude'], { timeoutMs: 7_000 });
    const json = JSON.parse(res.stdout);
    return { ok: json?.banco === 'ok', versao: typeof json?.versao === 'string' ? json.versao : null };
  });

  const caminhoCofre = path.join(dirConfig, 'banco-gerenciado.env.enc');
  const caminhoMeta = path.join(dirConfig, 'banco-gerenciado.meta.json');
  const caminhoCaConfig = path.join(dirConfig, 'dbaas-ca.pem');
  const dirAnterior = path.join(dirConfig, 'banco-anterior');
  const operacoes = new Map();
  let travaInternaAtiva = false;

  const agoraIso = () => relogio().toISOString();

  function garantirDirTmpBase() {
    mkdirSync(dirTmpBase, { recursive: true, mode: 0o700 });
  }

  try {
    garantirDirTmpBase();
  } catch {
    // Em ambientes de teste sem permissão em /run, será garantido novamente antes de cada mkdtempSync.
  }

  async function executarPg(comando, args, opExec, contexto = {}) {
    try {
      return await executar(comando, args, opExec);
    } catch (err) {
      if (err instanceof ErroControlador) throw err;
      const diag = diagnosticarErroPg(err, { ...contexto, binario: comando });
      throw new ErroControlador(diag.codigo, diag.mensagem);
    }
  }

  async function executarPsqlComFallbackManutencao(
    destino,
    sql,
    opExec,
    { flags = ['-X', '-v', 'ON_ERROR_STOP=1', '-At'], bancoPreferido = null, contexto = {} } = {},
  ) {
    const candidatos = [];
    for (const nome of [bancoPreferido, 'postgres', destino.banco, 'template1']) {
      if (typeof nome === 'string' && nome.trim() && !candidatos.includes(nome.trim())) {
        candidatos.push(nome.trim());
      }
    }
    let ultimoErro = null;
    for (let i = 0; i < candidatos.length; i += 1) {
      const bancoAtual = candidatos[i];
      try {
        const res = await executar('psql', [...flags, '-d', bancoAtual, '-c', sql], opExec);
        return { res, bancoManutencao: bancoAtual };
      } catch (err) {
        ultimoErro = err;
        const temProximo = i + 1 < candidatos.length;
        if (temProximo && erroBancoNaoExiste(err, bancoAtual)) {
          continue;
        }
        if (err instanceof ErroControlador) throw err;
        const diag = diagnosticarErroPg(err, { ...contexto, binario: 'psql' });
        throw new ErroControlador(diag.codigo, diag.mensagem);
      }
    }
    const diag = diagnosticarErroPg(ultimoErro, { ...contexto, binario: 'psql' });
    throw new ErroControlador(diag.codigo, diag.mensagem);
  }

  function auditar(evento) {
    try {
      mkdirSync(path.dirname(caminhoAuditoria), { recursive: true });
      const linha = JSON.stringify({
        timestamp_utc: agoraIso(),
        produto: 'fdv',
        ...evento,
      });
      appendFileSync(caminhoAuditoria, `${linha}\n`, { mode: 0o640 });
    } catch {
      // auditoria local nunca derruba operação se o diretório não for gravável em dev
    }
  }

  /** Adquire trava de kernel `flock -n` compatível com `implantar.sh` (sem shell livre). */
  function adquirirFlock() {
    return new Promise((resolve, reject) => {
      const filho = spawn(
        'flock',
        ['-n', caminhoLock, process.execPath, '-e', 'process.stdout.write("OK\\n"); process.stdin.resume();'],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      let buf = '';
      let pronto = false;
      filho.stdout.setEncoding('utf8');
      filho.stdout.on('data', (chunk) => {
        buf += chunk;
        if (!pronto && buf.includes('OK')) {
          pronto = true;
          resolve({
            liberar: () =>
              new Promise((res) => {
                let terminou = false;
                const fim = () => {
                  if (terminou) return;
                  terminou = true;
                  res();
                };
                filho.once('exit', fim);
                try {
                  filho.stdin.end();
                } catch {}
                const t = setTimeout(() => {
                  try {
                    if (!terminou) filho.kill('SIGTERM');
                  } catch {}
                  fim();
                }, 1500);
                if (typeof t.unref === 'function') t.unref();
              }),
          });
        }
      });
      filho.once('error', (err) => {
        if (!pronto) reject(err);
      });
      filho.once('exit', (code) => {
        if (!pronto) {
          const erro = new Error(`flock saiu com código ${code ?? 'desconhecido'}`);
          erro.code = 'FLOCK_OCUPADO';
          reject(erro);
        }
      });
    });
  }

  /** Trava exclusiva `/var/lock/macuxi-producao-vm.lock` (RN-BD-10). */
  async function comTravaVm(fn) {
    if (travaInternaAtiva) {
      throw new ErroControlador('OPERACAO_EM_ANDAMENTO', 'Já existe uma operação de banco ou deploy em andamento na VM.');
    }
    mkdirSync(path.dirname(caminhoLock), { recursive: true });
    let liberarTrava = null;
    try {
      const handle = await adquirirFlock();
      liberarTrava = handle.liberar;
    } catch (e) {
      if (e && e.code === 'FLOCK_OCUPADO') {
        throw new ErroControlador('OPERACAO_EM_ANDAMENTO', 'Existe um deploy ou outra operação de banco em andamento na VM. Aguarde concluir e tente novamente.');
      }
      if (e && e.code === 'ENOENT') {
        // Fallback em SO sem binário flock
        let fdLock = null;
        try {
          fdLock = openSync(caminhoLock, 'wx', 0o600);
          writeFileSync(fdLock, `${process.pid}\n`);
        } catch (errWx) {
          if (errWx && errWx.code === 'EEXIST') {
            throw new ErroControlador('OPERACAO_EM_ANDAMENTO', 'Existe um deploy ou outra operação de banco em andamento na VM. Aguarde concluir e tente novamente.');
          }
          throw errWx;
        }
        liberarTrava = async () => {
          try {
            if (fdLock !== null) closeSync(fdLock);
          } catch {}
          try {
            unlinkSync(caminhoLock);
          } catch {}
        };
      } else {
        throw e;
      }
    }
    travaInternaAtiva = true;
    try {
      return await fn();
    } finally {
      travaInternaAtiva = false;
      if (liberarTrava) await liberarTrava();
    }
  }

  /** Valida o certificado CA PEM com `openssl x509 -noout` (RN-BD-05). */
  async function validarCaComOpenssl(caPem) {
    if (!caPem || !caPem.trim()) return;
    if (op.validarCaPem) {
      await op.validarCaPem(caPem);
      return;
    }
    try {
      await executar('openssl', ['x509', '-noout'], { input: caPem, timeoutMs: 5_000 });
    } catch {
      throw new ErroControlador('VALIDACAO', 'Certificado CA PEM inválido segundo o OpenSSL.');
    }
  }

  /** Valida que a rota para o host não passa por interfaces Docker/loopback (RN-BD-05). */
  async function validarRotaVpc(host) {
    if (!conferirRota) return null;
    if (op.validarRota) return op.validarRota(host);
    const r = await executar('ip', ['-o', 'route', 'get', host], { timeoutMs: 5_000 });
    const m = /\bdev\s+([^\s]+)/.exec(r.stdout);
    const dev = m?.[1] ?? null;
    if (!dev) throw new ErroControlador('HOST_BLOQUEADO', 'A VM não possui rota de rede até o servidor PostgreSQL informado.');
    if (/^(docker|br-|veth|lo)/.test(dev)) {
      throw new ErroControlador('HOST_BLOQUEADO', `A rota até o banco passa pela interface proibida ${dev} (Docker/loopback).`);
    }
    return dev;
  }

  /** Sonda técnica do destino (TLS, PG 16, privilégios, pgvector >= 0.8, dados existentes e espaço livre). */
  async function sondarDestino(destino) {
    if (op.sondarDestino) return op.sondarDestino(destino);
    const inicio = Date.now();
    const sslMode = destino.ca_pem?.trim() ? 'verify-full' : 'require';
    garantirDirTmpBase();
    const dirTmp = mkdtempSync(path.join(dirTmpBase, 'sonda-'), { mode: 0o700 });
    const contextoDestino = {
      host: destino.host,
      porta: destino.porta,
      segredos: [destino.admin_senha, destino.ca_pem],
    };
    try {
      const caPath = path.join(dirTmp, 'ca.pem');
      if (destino.ca_pem?.trim()) writeFileSync(caPath, destino.ca_pem.trim() + '\n', { mode: 0o600 });
      const env = {
        PGHOST: destino.host,
        PGPORT: String(destino.porta),
        PGUSER: destino.admin_usuario,
        PGPASSWORD: destino.admin_senha,
        PGSSLMODE: sslMode,
        PGCONNECT_TIMEOUT: '10',
        ...(destino.ca_pem?.trim() ? { PGSSLROOTCERT: caPath } : {}),
      };
      const sqlInfo = [
        "select current_setting('server_version'), s.ssl, coalesce(s.version, '-'), r.rolcreatedb, r.rolcreaterole,",
        `exists(select 1 from pg_database where datname = '${destino.banco}')`,
        'from pg_stat_ssl s, pg_roles r where s.pid = pg_backend_pid() and r.rolname = current_user',
      ].join(' ');
      const { res: infoRes, bancoManutencao } = await executarPsqlComFallbackManutencao(
        destino,
        sqlInfo,
        { env, timeoutMs: 15_000 },
        {
          flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|'],
          contexto: contextoDestino,
        },
      );
      const [versaoPg, sslStr, , createdbStr, createroleStr, bancoExisteStr] = infoRes.stdout.trim().split('|');
      const latenciaMs = Math.max(1, Date.now() - inicio);
      const tls = sslStr === 't';
      const createdb = createdbStr === 't';
      const createrole = createroleStr === 't';
      const bancoExiste = bancoExisteStr === 't';

      let vectorVersao = null;
      let tabelasExistentes = 0;
      const vecRes = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoExiste ? destino.banco : bancoManutencao, '-c', "select coalesce((select extversion from pg_extension where extname = 'vector'), (select default_version from pg_available_extensions where name = 'vector'), '')"],
        { env, timeoutMs: 10_000 },
        contextoDestino,
      );
      vectorVersao = vecRes.stdout.trim() || null;

      if (bancoExiste) {
        const tabRes = await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', destino.banco, '-c', "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%'"],
          { env, timeoutMs: 10_000 },
          contextoDestino,
        );
        tabelasExistentes = Number(tabRes.stdout.trim() || '0');
      }

      const tamanhoAtualRes = await executar(
        'docker',
        ['compose', '--env-file', '.env', '--env-file', 'imagens.env', '--profile', 'ferramentas', 'run', '--rm', '--no-deps', '-T', 'pgcliente', 'psql', '-X', '-At', '-c', 'select pg_database_size(current_database())'],
        { cwd: dirApp, timeoutMs: 15_000 },
      ).catch(() => ({ stdout: '0' }));
      const tamanhoAtualBytes = Number(tamanhoAtualRes.stdout.trim() || '0') || 0;
      const espacoLivreBytes = Math.max(0, Number(destino.volume_gib ?? 50) * 1024 * 1024 * 1024);

      return {
        versao_pg: versaoPg || 'desconhecida',
        tls,
        tls_verificado: sslMode === 'verify-full',
        latencia_ms: latenciaMs,
        createdb,
        createrole,
        banco_existe: bancoExiste,
        banco_tem_dados: tabelasExistentes > 0,
        tabelas_existentes: tabelasExistentes,
        espaco_livre_bytes: espacoLivreBytes,
        tamanho_atual_bytes: tamanhoAtualBytes,
        vector_versao: vectorVersao,
        banco_manutencao: bancoManutencao,
      };
    } finally {
      rmSync(dirTmp, { recursive: true, force: true });
    }
  }

  function validarPreRequisitosDiagnostico(diag, exigirEspaco = false) {
    if (!diag.tls) {
      throw new ErroControlador('TLS_OBRIGATORIO', 'Conexão sem TLS recusada: o Macuxi FDV exige TLS obrigatório.');
    }
    if (!String(diag.versao_pg ?? '').startsWith('16.')) {
      throw new ErroControlador('PG_VERSAO_INCOMPATIVEL', `Esperado PostgreSQL 16.x, mas o servidor destino respondeu ${diag.versao_pg}.`);
    }
    if (!diag.createdb || !diag.createrole) {
      throw new ErroControlador('PRIVILEGIOS_INSUFICIENTES', 'O usuário admin informado precisa possuir privilégios CREATEDB e CREATEROLE.');
    }
    if (!versaoVectorSuficiente(diag.vector_versao)) {
      throw new ErroControlador('VECTOR_INDISPONIVEL', `Extensão pgvector >= 0.8 indisponível no destino (encontrado: ${diag.vector_versao ?? 'ausente'}).`);
    }
    if (
      exigirEspaco &&
      typeof diag.espaco_livre_bytes === 'number' &&
      typeof diag.tamanho_atual_bytes === 'number' &&
      diag.espaco_livre_bytes < diag.tamanho_atual_bytes
    ) {
      throw new ErroControlador('ESPACO_INSUFICIENTE', 'Espaço livre no banco destino é menor que o tamanho atual do banco de origem.');
    }
  }

  /** Materializa `/opt/macuxi/{banco,admin}.env`, `certs/dbaas-ca.pem` e atualiza TLS em `imagens.env`. */
  function materializarParaCompose(credenciais) {
    mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
    const bancoEnv = `MACUXI_PG_HOST=${credenciais.host}\nMACUXI_PG_PORTA=${credenciais.porta}\nMACUXI_PG_BANCO=${credenciais.banco}\n`;
    const adminEnv = `MACUXI_PG_ADMIN_USUARIO=${credenciais.admin_usuario}\nMACUXI_PG_ADMIN_SENHA=${credenciais.admin_senha}\n`;
    gravarAtomico(path.join(dirApp, 'banco.env'), bancoEnv, 0o600);
    gravarAtomico(path.join(dirApp, 'admin.env'), adminEnv, 0o600);
    const caDestino = path.join(dirApp, 'certs', 'dbaas-ca.pem');
    if (credenciais.ca_pem?.trim()) {
      gravarAtomico(caDestino, `${credenciais.ca_pem.trim()}\n`, 0o644);
    } else if (existsSync(caDestino)) {
      rmSync(caDestino, { force: true });
    }
    const imagensPath = path.join(dirApp, 'imagens.env');
    if (existsSync(imagensPath)) {
      const libpq = credenciais.ca_pem?.trim() ? 'verify-full' : 'require';
      const nodeSsl = libpq === 'verify-full' ? 'verify-full' : 'no-verify';
      const linhas = readFileSync(imagensPath, 'utf8')
        .split(/\r?\n/)
        .filter((l) => l && !l.startsWith('MACUXI_PG_SSL_LIBPQ=') && !l.startsWith('MACUXI_PG_SSL_NODE='));
      linhas.push(`MACUXI_PG_SSL_NODE=${nodeSsl}`, `MACUXI_PG_SSL_LIBPQ=${libpq}`);
      gravarAtomico(imagensPath, `${linhas.join('\n')}\n`, 0o600);
    }
  }

  /** Cria snapshot atômico do estado atual em `/etc/macuxi/fdv/banco-anterior/` antes de ativar. */
  function criarSnapshotAnterior() {
    rmSync(dirAnterior, { recursive: true, force: true });
    mkdirSync(dirAnterior, { recursive: true, mode: 0o700 });
    const arquivos = [
      [path.join(dirApp, 'banco.env'), path.join(dirAnterior, 'banco.env'), 0o600],
      [path.join(dirApp, 'admin.env'), path.join(dirAnterior, 'admin.env'), 0o600],
      [path.join(dirApp, 'imagens.env'), path.join(dirAnterior, 'imagens.env'), 0o600],
      [path.join(dirApp, 'certs', 'dbaas-ca.pem'), path.join(dirAnterior, 'dbaas-ca.pem'), 0o644],
      [caminhoCofre, path.join(dirAnterior, 'banco-gerenciado.env.enc'), 0o600],
      [caminhoMeta, path.join(dirAnterior, 'banco-gerenciado.meta.json'), 0o640],
      [caminhoCaConfig, path.join(dirAnterior, 'config-dbaas-ca.pem'), 0o644],
    ];
    for (const [origem, destino, modo] of arquivos) {
      if (existsSync(origem)) {
        copyFileSync(origem, destino);
        chmodSync(destino, modo);
      }
    }
    const envAtual = lerEnvSimples(path.join(dirApp, 'banco.env'));
    const imagensAtual = lerEnvSimples(path.join(dirApp, 'imagens.env'));
    const metaAnterior = {
      origem: existsSync(caminhoCofre) ? 'superadmin' : 'secrets_github',
      host: envAtual.MACUXI_PG_HOST ?? 'desconhecido',
      porta: Number(envAtual.MACUXI_PG_PORTA ?? 5432),
      banco: envAtual.MACUXI_PG_BANCO ?? 'macuxi',
      tls_modo: existsSync(path.join(dirApp, 'certs', 'dbaas-ca.pem'))
        ? 'verify-full'
        : imagensAtual.MACUXI_PG_SSL_LIBPQ === 'verify-full'
          ? 'verify-full'
          : 'require',
      guardado_em_utc: agoraIso(),
    };
    gravarAtomico(path.join(dirAnterior, 'meta.json'), JSON.stringify(metaAnterior, null, 2), 0o640);
    return metaAnterior;
  }

  /** Restaura snapshot de `/etc/macuxi/fdv/banco-anterior/` (rollback automático ou reversão manual). */
  function restaurarSnapshotAnterior() {
    if (!existsSync(path.join(dirAnterior, 'meta.json'))) {
      throw new ErroControlador('BANCO_ANTERIOR_INDISPONIVEL', 'Não há configuração de banco anterior salva para restaurar.');
    }
    const restaurarOuRemover = (snap, destino, modo) => {
      if (existsSync(snap)) {
        mkdirSync(path.dirname(destino), { recursive: true });
        copyFileSync(snap, destino);
        chmodSync(destino, modo);
      } else if (existsSync(destino)) {
        rmSync(destino, { force: true });
      }
    };
    restaurarOuRemover(path.join(dirAnterior, 'banco.env'), path.join(dirApp, 'banco.env'), 0o600);
    restaurarOuRemover(path.join(dirAnterior, 'admin.env'), path.join(dirApp, 'admin.env'), 0o600);
    restaurarOuRemover(path.join(dirAnterior, 'imagens.env'), path.join(dirApp, 'imagens.env'), 0o600);
    restaurarOuRemover(path.join(dirAnterior, 'dbaas-ca.pem'), path.join(dirApp, 'certs', 'dbaas-ca.pem'), 0o644);
    restaurarOuRemover(path.join(dirAnterior, 'banco-gerenciado.env.enc'), caminhoCofre, 0o600);
    restaurarOuRemover(path.join(dirAnterior, 'banco-gerenciado.meta.json'), caminhoMeta, 0o640);
    restaurarOuRemover(path.join(dirAnterior, 'config-dbaas-ca.pem'), caminhoCaConfig, 0o644);
    return JSON.parse(readFileSync(path.join(dirAnterior, 'meta.json'), 'utf8'));
  }

  async function recriarServicosCompose() {
    if (op.recriarServicos) {
      await op.recriarServicos();
      return;
    }
    await executar('docker', ['compose', '--env-file', '.env', '--env-file', 'imagens.env', 'up', '-d', '--force-recreate', 'api', 'worker'], {
      cwd: dirApp,
      timeoutMs: 90_000,
    });
  }

  async function pausarWorkerCompose() {
    if (op.pausarWorker) {
      await op.pausarWorker();
      return;
    }
    await executar('docker', ['compose', '--env-file', '.env', '--env-file', 'imagens.env', 'stop', 'worker'], {
      cwd: dirApp,
      timeoutMs: 30_000,
    });
  }

  async function retomarWorkerCompose() {
    if (op.retomarWorker) {
      await op.retomarWorker();
      return;
    }
    await executar('docker', ['compose', '--env-file', '.env', '--env-file', 'imagens.env', 'start', 'worker'], {
      cwd: dirApp,
      timeoutMs: 30_000,
    });
  }

  async function aguardarSaude(limiteMs = timeoutSaudeMs) {
    const prazo = Date.now() + limiteMs;
    let ultimoErro = 'Timeout aguardando /v1/saude responder banco=ok.';
    while (Date.now() <= prazo) {
      try {
        const s = await sondarSaude();
        if (s && s.ok) return { ok: true, versao: s.versao ?? null };
        ultimoErro = 'Resposta /v1/saude sem banco=ok.';
      } catch (e) {
        ultimoErro = redigirSegredos(e instanceof Error ? e.message : String(e));
      }
      if (Date.now() + intervaloSaudeMs > prazo) break;
      await new Promise((r) => setTimeout(r, intervaloSaudeMs));
    }
    return { ok: false, motivo: ultimoErro };
  }

  async function lerBackupTimer() {
    if (op.lerBackupTimer) return op.lerBackupTimer();
    try {
      const ativoRes = await executar('systemctl', ['is-active', 'macuxi-backup.timer'], { timeoutMs: 5_000 }).catch(() => ({ stdout: 'inactive' }));
      const timerAtivo = ativoRes.stdout.trim() === 'active';
      const showRes = await executar(
        'systemctl',
        ['show', 'macuxi-backup.timer', '-p', 'LastTriggerUSec', '-p', 'NextElapseUSecRealtime', '--value'],
        { timeoutMs: 5_000 },
      ).catch(() => ({ stdout: '' }));
      const [ultimoRaw, proximoRaw] = showRes.stdout.trim().split('\n');
      const parseData = (raw) => {
        if (!raw || raw === 'n/a') return null;
        const d = new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
      };
      const ultimo = parseData(ultimoRaw);
      const proximo = parseData(proximoRaw);
      return {
        timer_ativo: timerAtivo,
        ultimo_em_utc: ultimo,
        proximo_em_utc: proximo,
        situacao: timerAtivo ? 'ok' : 'inativo',
        detalhe: timerAtivo ? 'macuxi-backup.timer ativo (diário 02:15 Manaus)' : 'macuxi-backup.timer inativo',
      };
    } catch {
      return {
        timer_ativo: false,
        ultimo_em_utc: null,
        proximo_em_utc: null,
        situacao: 'desconhecido',
        detalhe: null,
      };
    }
  }

  /** Monta env e contexto de erro sanitizado para conexões ao destino. */
  function montarConexaoDestino(destino, dirTmp) {
    const caPath = path.join(dirTmp, 'destino-ca.pem');
    const sslMode = destino.ca_pem?.trim() ? 'verify-full' : 'require';
    if (destino.ca_pem?.trim() && !existsSync(caPath)) {
      writeFileSync(caPath, `${destino.ca_pem.trim()}\n`, { mode: 0o600 });
    }
    const envDestino = {
      PGHOST: destino.host,
      PGPORT: String(destino.porta),
      PGUSER: destino.admin_usuario,
      PGPASSWORD: destino.admin_senha,
      PGSSLMODE: sslMode,
      PGCONNECT_TIMEOUT: '15',
      ...(destino.ca_pem?.trim() ? { PGSSLROOTCERT: caPath } : {}),
    };
    const contextoDestino = {
      host: destino.host,
      porta: destino.porta,
      segredos: [destino.admin_senha, destino.ca_pem],
    };
    return { envDestino, contextoDestino };
  }

  /** Monta env e contexto de erro sanitizado para conexões ao banco de origem atual da VM. */
  function montarConexaoOrigem(bancoOrigemOverride = null) {
    const bancoOrigem = lerEnvSimples(path.join(dirApp, 'banco.env'));
    const adminOrigem = lerEnvSimples(path.join(dirApp, 'admin.env'));
    const imagensOrigem = lerEnvSimples(path.join(dirApp, 'imagens.env'));
    const bancoOverrideLimpo = typeof bancoOrigemOverride === 'string' && bancoOrigemOverride.trim() ? bancoOrigemOverride.trim() : null;
    if (bancoOverrideLimpo && !RE_ID_PG.test(bancoOverrideLimpo)) {
      throw new ErroControlador('VALIDACAO', 'Nome do banco de origem inválido.');
    }
    const envOrigem = {
      PGHOST: bancoOrigem.MACUXI_PG_HOST ?? '',
      PGPORT: bancoOrigem.MACUXI_PG_PORTA ?? '5432',
      PGDATABASE: bancoOverrideLimpo ?? bancoOrigem.MACUXI_PG_BANCO ?? 'macuxi',
      PGUSER: adminOrigem.MACUXI_PG_ADMIN_USUARIO ?? '',
      PGPASSWORD: adminOrigem.MACUXI_PG_ADMIN_SENHA ?? '',
      PGSSLMODE: imagensOrigem.MACUXI_PG_SSL_LIBPQ ?? 'require',
      ...(existsSync(path.join(dirApp, 'certs', 'dbaas-ca.pem')) ? { PGSSLROOTCERT: path.join(dirApp, 'certs', 'dbaas-ca.pem') } : {}),
    };
    const contextoOrigem = {
      host: envOrigem.PGHOST || 'origem',
      porta: Number(envOrigem.PGPORT || 5432),
      segredos: [envOrigem.PGPASSWORD],
    };
    return { envOrigem, contextoOrigem };
  }

  /**
   * Garante de forma idempotente no destino:
   * 1) banco `destino.banco` criado (com fallback de banco de manutenção `-d postgres` → `-d <banco>` → `-d template1`);
   * 2) extensão `vector` instalada;
   * 3) papel `macuxi_manutencao` concedido ao `destino.admin_usuario` com `WITH INHERIT TRUE`.
   */
  async function garantirBancoEExtensao(destino, envDestino, contextoDestino, bancoManutencaoConhecido = null) {
    const { res: existe, bancoManutencao } = await executarPsqlComFallbackManutencao(
      destino,
      `select 1 from pg_database where datname = '${destino.banco}'`,
      { env: envDestino, timeoutMs: 15_000 },
      {
        flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At'],
        bancoPreferido: bancoManutencaoConhecido,
        contexto: contextoDestino,
      },
    );
    let bancoCriado = false;
    if (!existe.stdout.trim()) {
      const bancoCriacao = bancoManutencao === destino.banco ? 'template1' : bancoManutencao;
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoCriacao, '-c', `create database "${destino.banco}"`],
        { env: envDestino, timeoutMs: 30_000 },
        contextoDestino,
      );
      bancoCriado = true;
    }
    await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-d', destino.banco, '-c', 'create extension if not exists vector'],
      { env: envDestino, timeoutMs: 30_000 },
      contextoDestino,
    );
    const sqlManutencao = [
      "do $$ begin if not exists (select 1 from pg_roles where rolname = 'macuxi_manutencao') then create role macuxi_manutencao nologin; end if; end $$;",
      `grant macuxi_manutencao to "${destino.admin_usuario}" with inherit true;`,
    ].join(' ');
    await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-d', destino.banco, '-c', sqlManutencao],
      { env: envDestino, timeoutMs: 15_000 },
      contextoDestino,
    );
    return { bancoCriado, bancoManutencao };
  }

  /** Garante na origem, de forma tolerante/idempotente, que o admin origem herda `macuxi_manutencao` antes de ler/dump com RLS. */
  async function garantirManutencaoOrigem(envOrigem, contextoOrigem) {
    if (!envOrigem.PGHOST || !envOrigem.PGUSER) return;
    const sqlOrigem = [
      'do $$ begin',
      "  if exists (select 1 from pg_roles where rolname = 'macuxi_manutencao')",
      "     and not pg_has_role(current_user, 'macuxi_manutencao', 'USAGE') then",
      "    execute format('grant macuxi_manutencao to %I with inherit true', current_user);",
      '  end if;',
      'end $$;',
    ].join(' ');
    try {
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-c', sqlOrigem],
        { env: envOrigem, timeoutMs: 15_000 },
        contextoOrigem,
      );
    } catch {
      // Tolerante: na origem a migração 0031 já concedeu `macuxi_manutencao`; não aborta se não houver ADMIN OPTION.
    }
  }

  /** Aplica migrações e papéis SCRAM no banco destino usando o serviço `banco` do compose da VM. */
  async function aplicarMigracoesDestino(destino, contextoDestino, { exigirSenhas = false } = {}) {
    const envVm = lerEnvSimples(path.join(dirApp, '.env'));
    const portalVm = lerEnvSimples(path.join(dirApp, 'portal.env'));
    const faltando = [];
    if (!envVm.MACUXI_PG_APP_SENHA) faltando.push('MACUXI_PG_APP_SENHA (.env)');
    if (!envVm.MACUXI_PG_WORKER_SENHA) faltando.push('MACUXI_PG_WORKER_SENHA (.env)');
    if (!portalVm.MACUXI_PG_PORTAL_SENHA) faltando.push('MACUXI_PG_PORTAL_SENHA (portal.env)');
    if (faltando.length > 0) {
      if (exigirSenhas) {
        throw new ErroControlador(
          'CONFIG_VM_INCOMPLETA',
          `Credenciais de papéis da VM ausentes para aplicar migrações no novo banco: ${faltando.join(', ')}.`,
        );
      }
      return false;
    }
    try {
      await executar(
        'docker',
        [
          'compose', '--env-file', '.env', '--env-file', 'imagens.env', '--profile', 'ferramentas',
          'run', '--rm', '--no-deps', '-T',
          '-e', `MACUXI_PG_HOST=${destino.host}`,
          '-e', `MACUXI_PG_PORTA=${destino.porta}`,
          '-e', `MACUXI_PG_BANCO=${destino.banco}`,
          '-e', `MACUXI_PG_ADMIN_USUARIO=${destino.admin_usuario}`,
          '-e', 'MACUXI_PG_ADMIN_SENHA',
          'banco', 'migrar', 'up',
        ],
        { cwd: dirApp, env: { MACUXI_PG_ADMIN_SENHA: destino.admin_senha }, timeoutMs: 180_000 },
      );
      return true;
    } catch (err) {
      if (err instanceof ErroControlador) throw err;
      if (err?.code === 'ENOENT') {
        throw new ErroControlador('DOCKER_AUSENTE', 'Docker Compose não encontrado na VM para aplicar as migrações no banco destino.');
      }
      const diag = diagnosticarErroPg(err, { ...contextoDestino, binario: 'docker' });
      throw new ErroControlador(diag.codigo, diag.mensagem);
    }
  }

  /**
   * Copia registros ativos de `plataforma.super_admin` da origem para o destino zerado,
   * sempre zerando `ultima_empresa_id` (FK -> `plataforma.tenant(id)`, vazia no banco limpo)
   * e preservando credenciais/TOTP/perfil com `ON CONFLICT (id) DO NOTHING`.
   */
  async function copiarSuperAdminsParaDestino(destino, dirTmp, envDestino, contextoDestino) {
    const { envOrigem, contextoOrigem } = montarConexaoOrigem();
    await garantirManutencaoOrigem(envOrigem, contextoOrigem);

    const sqlExportarSa = [
      "select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('ultima_empresa_id', null)), '[]'::jsonb)::text",
      'from plataforma.super_admin s',
      'where s.ativo = true and s.deleted_at is null',
    ].join(' ');
    const resOrigem = await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sqlExportarSa],
      { env: envOrigem, timeoutMs: 15_000 },
      contextoOrigem,
    );

    const bruto = resOrigem.stdout.trim();
    let registros = [];
    if (bruto) {
      try {
        const parsed = JSON.parse(bruto);
        if (Array.isArray(parsed)) registros = parsed;
      } catch {
        throw new ErroControlador(
          'ERRO_POSTGRESQL',
          'Não foi possível ler os registros de super-admin do banco de origem para copiar ao novo banco.',
        );
      }
    }
    if (registros.length === 0) return { copiados: 0 };

    const sanitizados = registros.map((item) => ({
      ...item,
      ultima_empresa_id: null,
    }));
    const tag = `$sa_${randomBytes(8).toString('hex')}$`;
    const jsonPayload = JSON.stringify(sanitizados);
    const sqlInserirSa = [
      'insert into plataforma.super_admin (',
      '  id, email, nome, senha_hash,',
      '  totp_segredo_cifrado, totp_pendente_cifrado, totp_confirmado_em, totp_ultimo_passo,',
      '  recuperacao_hashes, falhas, bloqueado_ate, ativo,',
      '  ultima_empresa_id, perfil_plataforma,',
      '  created_at, updated_at, deleted_at, external_id',
      ')',
      'select',
      '  r.id, r.email, r.nome, r.senha_hash,',
      '  r.totp_segredo_cifrado, r.totp_pendente_cifrado, r.totp_confirmado_em, r.totp_ultimo_passo,',
      "  coalesce(r.recuperacao_hashes, '{}'::text[]), coalesce(r.falhas, 0), r.bloqueado_ate, coalesce(r.ativo, true),",
      "  null::uuid, coalesce(r.perfil_plataforma, 'superadmin'),",
      '  coalesce(r.created_at, now()), coalesce(r.updated_at, now()), r.deleted_at, r.external_id',
      `from jsonb_populate_recordset(null::plataforma.super_admin, ${tag}${jsonPayload}${tag}::jsonb) as r`,
      'on conflict (id) do nothing;',
      '',
    ].join('\n');

    const arquivoSql = path.join(dirTmp, 'superadmins.sql');
    writeFileSync(arquivoSql, sqlInserirSa, { mode: 0o600 });
    const segredosSa = sanitizados
      .flatMap((r) => [r.senha_hash, r.totp_segredo_cifrado, r.totp_pendente_cifrado])
      .filter((v) => typeof v === 'string' && v.length > 0);
    await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-d', destino.banco, '-f', arquivoSql],
      { env: envDestino, timeoutMs: 30_000 },
      { ...contextoDestino, segredos: [...contextoDestino.segredos, ...segredosSa] },
    );
    return { copiados: sanitizados.length };
  }

  /** Prepara um banco zerado no destino: cria banco, instala vector, aplica migrações/papéis e copia superadmins ativos. */
  async function executarPreparoLimpo(destino, dirTmp, bancoManutencaoConhecido = null) {
    if (op.executarPreparoLimpo) return op.executarPreparoLimpo(destino, dirTmp, bancoManutencaoConhecido);
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);
    const { bancoCriado } = await garantirBancoEExtensao(destino, envDestino, contextoDestino, bancoManutencaoConhecido);
    await aplicarMigracoesDestino(destino, contextoDestino, { exigirSenhas: true });
    const { copiados } = await copiarSuperAdminsParaDestino(destino, dirTmp, envDestino, contextoDestino);
    return { bancoCriado, superadminsCopiados: copiados };
  }

  /** Executa dump/restore completo + preparo de extensões e papéis SCRAM (Etapa 3 do `copiar`). */
  async function executarCopiaDados(destino, dirTmp, opcoes = null, aoProgressoArg = null) {
    const opts =
      typeof opcoes === 'string'
        ? { bancoManutencao: opcoes, bancoOrigem: null, aoProgresso: aoProgressoArg }
        : (opcoes ?? {});
    const bancoManutencaoConhecido = opts.bancoManutencao ?? null;
    const bancoOrigemOverride = opts.bancoOrigem ?? null;
    const aoProgresso =
      typeof opts.aoProgresso === 'function'
        ? opts.aoProgresso
        : typeof aoProgressoArg === 'function'
          ? aoProgressoArg
          : null;
    const notificarProgresso = (pct, detalhe) => {
      if (aoProgresso) aoProgresso(pct, detalhe);
    };

    if (op.executarCopiaDados) return op.executarCopiaDados(destino, dirTmp, opcoes);
    const arquivoDump = path.join(dirTmp, 'macuxi-origem.dump');
    const arquivoLista = path.join(dirTmp, 'restore.list');
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);

    // Passo 1/4: Criar banco destino se faltar, ativar vector >= 0.8 (obrigatória) e conceder macuxi_manutencao ao admin destino
    notificarProgresso(45, 'Passo 1/4 · Preparando extensões e papéis no destino…');
    const { bancoCriado } = await garantirBancoEExtensao(destino, envDestino, contextoDestino, bancoManutencaoConhecido);

    // Garantir extensões auxiliares usadas por schemas/migrações sem abortar caso alguma não seja necessária ou indisponível
    for (const ext of ['pgcrypto', 'pg_trgm', 'unaccent']) {
      try {
        await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-d', destino.banco, '-c', `create extension if not exists ${ext}`],
          { env: envDestino, timeoutMs: 15_000 },
          contextoDestino,
        );
      } catch {
        // Tolerante: extensão opcional já pode existir ou não ser necessária no destino
      }
    }

    // Passo 2/4: pg_dump --no-owner --no-privileges --enable-row-security da origem
    //    (--enable-row-security é obrigatório em PG 16 DBaaS com admin NOSUPERUSER/NOBYPASSRLS + FORCE RLS + política manutencao)
    notificarProgresso(55, 'Passo 2/4 · Gerando backup da origem (pg_dump)…');
    const { envOrigem, contextoOrigem } = montarConexaoOrigem(bancoOrigemOverride);
    await garantirManutencaoOrigem(envOrigem, contextoOrigem);
    await executarPg(
      'pg_dump',
      ['--format=custom', '--no-owner', '--no-privileges', '--enable-row-security', '--file', arquivoDump],
      { env: envOrigem, timeoutMs: 600_000 },
      contextoOrigem,
    );

    // Passo 3/4: filtra TOC (sem EXTENSION/EVENT TRIGGER/SCHEMA public) -> pg_restore --use-list
    notificarProgresso(68, 'Passo 3/4 · Restaurando tabelas no destino (pg_restore)…');
    const listaRes = await executarPg(
      'pg_restore',
      ['--list', arquivoDump],
      { env: envDestino, timeoutMs: 60_000 },
      contextoDestino,
    );
    const tocFiltrado = filtrarTocRestore(listaRes.stdout);
    writeFileSync(arquivoLista, tocFiltrado, { mode: 0o600 });
    await executarPg(
      'pg_restore',
      ['--use-list', arquivoLista, '--no-comments', '--clean', '--if-exists', '--no-owner', '--no-privileges', '--exit-on-error', '-d', destino.banco, arquivoDump],
      { env: envDestino, timeoutMs: 600_000 },
      contextoDestino,
    );

    // Passo 4/4: Reaplicar papéis SCRAM e grants no destino usando a imagem da VM
    notificarProgresso(76, 'Passo 4/4 · Reaplicando papéis SCRAM e migrações…');
    await aplicarMigracoesDestino(destino, contextoDestino, { exigirSenhas: false });
    return { bancoCriado };
  }

  /** Conta linhas de uma tabela em 2 passos seguros (evita erro de parse `relation does not exist` quando ausente). */
  async function contarTabelaSegura(tab, argsBase, env, contexto) {
    const regRes = await executarPg(
      'psql',
      [...argsBase, '-c', `select to_regclass('${tab}')`],
      { env, timeoutMs: 15_000 },
      contexto,
    );
    const reg = regRes.stdout.trim();
    if (!reg || reg === '0' || reg === 'f' || reg === 'false') return 0;
    const cntRes = await executarPg(
      'psql',
      [...argsBase, '-c', `select count(*) from ${tab}`],
      { env, timeoutMs: 15_000 },
      contexto,
    );
    return Number(cntRes.stdout.trim() || '0');
  }

  /** Etapa 4 do `copiar` e conferência pós-preparo: contagens (no modo completo), última migração, papéis e RLS = 0. */
  async function executarConferenciaPosCopia(destino, dirTmp, opConf = {}) {
    if (op.executarConferenciaPosCopia) return op.executarConferenciaPosCopia(destino, opConf);
    const conferirContagensOrigem = opConf.conferirContagensOrigem !== false;
    const bancoOrigemOverride = opConf.bancoOrigem ?? null;
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);

    const tabelasConferidas = [];
    let divergencias = 0;
    let migOrigem = null;
    const sqlMig = "select coalesce((select nome from public.macuxi_migracao order by aplicada_em desc, nome desc limit 1), '')";

    if (conferirContagensOrigem) {
      const { envOrigem, contextoOrigem } = montarConexaoOrigem(bancoOrigemOverride);
      for (const tab of TABELAS_CONFERENCIA_FDV) {
        const [origem, dest] = await Promise.all([
          contarTabelaSegura(tab, ['-X', '-At'], envOrigem, contextoOrigem),
          contarTabelaSegura(tab, ['-X', '-At', '-d', destino.banco], envDestino, contextoDestino),
        ]);
        tabelasConferidas.push({ tabela: tab, origem, destino: dest, igual: origem === dest });
      }
      divergencias = tabelasConferidas.filter((t) => !t.igual).length;

      const mo = await executarPg('psql', ['-X', '-At', '-c', sqlMig], { env: envOrigem, timeoutMs: 10_000 }, contextoOrigem).catch(() => ({ stdout: '' }));
      migOrigem = mo.stdout.trim() || null;
    }

    const md = await executarPg('psql', ['-X', '-At', '-d', destino.banco, '-c', sqlMig], { env: envDestino, timeoutMs: 10_000 }, contextoDestino).catch(() => ({ stdout: '' }));
    const migDestino = md.stdout.trim() || null;

    const papeisRes = await executarPg(
      'psql',
      ['-X', '-At', '-F', '|', '-d', destino.banco, '-c', "select rolname, rolcanlogin, rolsuper, rolbypassrls, pg_has_role(rolname, 'macuxi_manutencao', 'MEMBER') from pg_roles where rolname in ('macuxi_app','macuxi_portal','macuxi_worker') order by 1"],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const papeisOk = papeisRes.stdout.trim() === 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f';

    const rlsRes = await executarPg(
      'psql',
      ['-X', '-At', '-d', destino.banco, '-c', "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%' and (not c.relrowsecurity or not c.relforcerowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))"],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const rlsViolacoes = Number(rlsRes.stdout.trim() || '0');

    const vecRes = await executarPg(
      'psql',
      ['-X', '-At', '-d', destino.banco, '-c', "select coalesce((select extversion from pg_extension where extname = 'vector'), '')"],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const vectorVersao = vecRes.stdout.trim() || null;

    return {
      tabelas_conferidas: tabelasConferidas,
      divergencias,
      ultima_migracao_origem: migOrigem,
      ultima_migracao_destino: migDestino,
      migracoes_iguais: conferirContagensOrigem ? migOrigem === migDestino : true,
      papeis_ok: papeisOk,
      rls_violacoes: rlsViolacoes,
      vector_versao: vectorVersao,
    };
  }

  /** Lista bancos não-template disponíveis no servidor PostgreSQL de origem (para seletor no modal de cópia). */
  async function listarBancosOrigem() {
    const bancoEnvPath = path.join(dirApp, 'banco.env');
    const { envOrigem, contextoOrigem } = montarConexaoOrigem();
    const padrao = envOrigem.PGDATABASE && RE_ID_PG.test(envOrigem.PGDATABASE) ? [envOrigem.PGDATABASE] : [];
    if (!existsSync(bancoEnvPath) || !envOrigem.PGHOST || !envOrigem.PGUSER) {
      return padrao;
    }
    try {
      const { res } = await executarPsqlComFallbackManutencao(
        { banco: envOrigem.PGDATABASE || 'macuxi' },
        'select datname from pg_database where datistemplate = false order by datname',
        { env: envOrigem, timeoutMs: 10_000 },
        {
          flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At'],
          bancoPreferido: envOrigem.PGDATABASE || 'macuxi',
          contexto: contextoOrigem,
        },
      );
      const encontrados = res.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((n) => RE_ID_PG.test(n));
      return encontrados.length > 0 ? encontrados : padrao;
    } catch {
      return padrao;
    }
  }

  /** Coleta resumo seguro de um banco individual do servidor destino (tolerante a falta de permissão CONNECT). */
  async function inspecionarBancoUnico(envDestino, contextoDestino, nomeBanco, tamanhoBytes) {
    const sqlResumo = [
      'select',
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg\\_%'),",
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%'),",
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%' and (not c.relrowsecurity or not c.relforcerowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))),",
      "  (to_regclass('public.macuxi_migracao') is not null),",
      "  case when to_regclass('plataforma.tenant') is not null then coalesce((select greatest(coalesce(reltuples, 0), 0)::bigint from pg_class where oid = 'plataforma.tenant'::regclass), 0) else 0 end",
    ].join(' ');
    try {
      const res = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', nomeBanco, '-c', sqlResumo],
        { env: envDestino, timeoutMs: 10_000 },
        contextoDestino,
      );
      const partes = res.stdout.trim().split('|');
      if (partes.length < 5) {
        return {
          nome: nomeBanco,
          tamanho_bytes: tamanhoBytes,
          tabelas_qtd: 0,
          ultima_migracao: null,
          rls_violacoes: null,
          situacao: 'vazio',
        };
      }
      const tabelasTotal = Math.max(0, Number.parseInt(partes[0], 10) || 0);
      const rlsViolacoes = Math.max(0, Number.parseInt(partes[2], 10) || 0);
      const temMigracao = partes[3] === 't';
      const tenantsEst = Math.max(0, Number.parseInt(partes[4], 10) || 0);

      let ultimaMigracao = null;
      if (temMigracao) {
        const migRes = await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', nomeBanco, '-c', "select coalesce((select nome from public.macuxi_migracao order by aplicada_em desc, nome desc limit 1), '')"],
          { env: envDestino, timeoutMs: 8_000 },
          contextoDestino,
        ).catch(() => ({ stdout: '' }));
        ultimaMigracao = migRes.stdout.trim() || null;
      }

      let situacao = 'vazio';
      if (tabelasTotal === 0) {
        situacao = 'vazio';
      } else if (temMigracao) {
        situacao = tenantsEst > 0 ? 'com_dados' : 'preparado';
      } else {
        situacao = 'outro_sistema';
      }

      return {
        nome: nomeBanco,
        tamanho_bytes: tamanhoBytes,
        tabelas_qtd: tabelasTotal,
        ultima_migracao: ultimaMigracao,
        rls_violacoes: temMigracao ? rlsViolacoes : null,
        situacao,
      };
    } catch {
      return {
        nome: nomeBanco,
        tamanho_bytes: tamanhoBytes,
        tabelas_qtd: 0,
        ultima_migracao: null,
        rls_violacoes: null,
        situacao: 'outro_sistema',
      };
    }
  }

  /** Consulta as 30 maiores tabelas de aplicação (fora de pg_catalog/information_schema) de um banco do destino. */
  async function listarTabelasBanco(envDestino, contextoDestino, nomeBanco) {
    const sqlTabelas = [
      'select n.nspname, c.relname, pg_total_relation_size(c.oid)::bigint, greatest(coalesce(c.reltuples, 0), 0)::bigint',
      'from pg_class c join pg_namespace n on n.oid = c.relnamespace',
      "where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'",
      'order by pg_total_relation_size(c.oid) desc, n.nspname asc, c.relname asc',
      'limit 30',
    ].join(' ');
    try {
      const res = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', nomeBanco, '-c', sqlTabelas],
        { env: envDestino, timeoutMs: 12_000 },
        contextoDestino,
      );
      const linhas = res.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const tabelas = [];
      for (const linha of linhas) {
        const partes = linha.split('|');
        if (partes.length < 4) continue;
        const [schema, tabela, tamStr, linStr] = partes;
        if (!schema || !tabela) continue;
        const tamanhoBytes = Number.parseInt(tamStr, 10);
        const linhasEstimadas = Number.parseInt(linStr, 10);
        if (!Number.isFinite(tamanhoBytes) || !Number.isFinite(linhasEstimadas)) continue;
        tabelas.push({
          schema,
          tabela,
          tamanho_bytes: Math.max(0, tamanhoBytes),
          linhas_estimadas: Math.max(0, linhasEstimadas),
        });
      }
      return tabelas;
    } catch {
      return [];
    }
  }

  /** Inspeciona todos os bancos não-template do servidor destino e as tabelas internas do banco selecionado. */
  async function inspecionarServidorReal(destino, bancoManutencaoConhecido = null) {
    if (op.inspecionarDestino) return op.inspecionarDestino(destino);
    garantirDirTmpBase();
    const dirTmp = mkdtempSync(path.join(dirTmpBase, 'insp-'), { mode: 0o700 });
    try {
      const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);
      const { res: dbsRes } = await executarPsqlComFallbackManutencao(
        destino,
        'select datname, pg_database_size(datname)::bigint from pg_database where datistemplate = false order by datname',
        { env: envDestino, timeoutMs: 15_000 },
        {
          flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|'],
          bancoPreferido: bancoManutencaoConhecido,
          contexto: contextoDestino,
        },
      );

      const bancosBrutos = [];
      for (const linha of dbsRes.stdout.split(/\r?\n/)) {
        const t = linha.trim();
        if (!t || !t.includes('|')) continue;
        const [nome, tamStr] = t.split('|');
        if (!nome || !RE_ID_PG.test(nome)) continue;
        const tam = Number.parseInt(tamStr, 10);
        bancosBrutos.push({ nome, tamanho_bytes: Number.isFinite(tam) ? Math.max(0, tam) : 0 });
      }

      const bancosDestino = [];
      for (const item of bancosBrutos) {
        bancosDestino.push(await inspecionarBancoUnico(envDestino, contextoDestino, item.nome, item.tamanho_bytes));
      }

      const bancoSelecionado = destino.banco.trim();
      const bancoSelecionadoExiste = bancosDestino.some((b) => b.nome === bancoSelecionado);
      const tabelas = bancoSelecionadoExiste
        ? await listarTabelasBanco(envDestino, contextoDestino, bancoSelecionado)
        : [];

      const bancosOrigem = await listarBancosOrigem();

      return {
        banco_selecionado: bancoSelecionado,
        bancos_destino: bancosDestino,
        bancos_origem: bancosOrigem,
        tabelas,
        atualizado_em_utc: agoraIso(),
      };
    } finally {
      rmSync(dirTmp, { recursive: true, force: true });
    }
  }

  function obterOperacaoValida(operacaoId, destino) {
    const reg = operacoes.get(operacaoId);
    if (!reg) throw new ErroControlador('OPERACAO_NAO_ENCONTRADA', 'Operação não encontrada. Execute o teste de conexão novamente.');
    if (relogio().getTime() > reg.expiraEmMs) {
      throw new ErroControlador('OPERACAO_EXPIRADA', 'A validação expirou (limite de 30 minutos). Execute o teste novamente.');
    }
    if (destino && reg.hashParametros !== hashDestino(destino)) {
      throw new ErroControlador('OPERACAO_DIVERGENTE', 'Os parâmetros do destino mudaram desde a validação. Execute o teste novamente.');
    }
    return reg;
  }

  // ---------- Handlers dos 8 verbos ----------

  async function verboStatus() {
    const temCofre = existsSync(caminhoCofre);
    const meta = temCofre && existsSync(caminhoMeta) ? JSON.parse(readFileSync(caminhoMeta, 'utf8')) : null;
    const bancoEnv = lerEnvSimples(path.join(dirApp, 'banco.env'));
    const imagensEnv = lerEnvSimples(path.join(dirApp, 'imagens.env'));
    const temCa = existsSync(path.join(dirApp, 'certs', 'dbaas-ca.pem'));
    const tlsModo = temCa ? 'verify-full' : imagensEnv.MACUXI_PG_SSL_LIBPQ === 'verify-full' ? 'verify-full' : 'require';
    const metaAnteriorPath = path.join(dirAnterior, 'meta.json');
    const bancoAnterior = existsSync(metaAnteriorPath) ? JSON.parse(readFileSync(metaAnteriorPath, 'utf8')) : null;
    const backup = await lerBackupTimer();

    return {
      ok: true,
      origem: temCofre ? 'superadmin' : 'secrets_github',
      host: meta?.host ?? bancoEnv.MACUXI_PG_HOST ?? '127.0.0.1',
      porta: Number(meta?.porta ?? bancoEnv.MACUXI_PG_PORTA ?? 5432),
      banco: meta?.banco ?? bancoEnv.MACUXI_PG_BANCO ?? 'macuxi',
      tls_modo: meta?.tls_modo ?? tlsModo,
      volume_gib: typeof meta?.volume_gib === 'number' ? meta.volume_gib : null,
      ultimo_backup_timer: backup,
      pode_reverter: Boolean(bancoAnterior),
      banco_anterior: bancoAnterior
        ? {
            host: bancoAnterior.host,
            porta: bancoAnterior.porta,
            banco: bancoAnterior.banco,
            tls_modo: bancoAnterior.tls_modo,
            guardado_em_utc: bancoAnterior.guardado_em_utc,
          }
        : null,
      atualizado_em_utc: agoraIso(),
    };
  }

  async function verboTestar(req) {
    const destino = req.destino;
    const erroVal = validarDestino(destino);
    if (erroVal) throw new ErroControlador(erroVal.codigo, erroVal.mensagem);
    await validarCaComOpenssl(destino.ca_pem);
    const rotaDev = await validarRotaVpc(destino.host);
    const diag = await sondarDestino(destino);
    validarPreRequisitosDiagnostico(diag, false);

    let inspecao = null;
    if (op.inspecionarDestino) {
      inspecao = await op.inspecionarDestino(destino).catch(() => null);
    } else if (!op.sondarDestino) {
      inspecao = await inspecionarServidorReal(destino, diag.banco_manutencao ?? null).catch(() => null);
    } else {
      const bancoEnv = lerEnvSimples(path.join(dirApp, 'banco.env'));
      const bancoAtualOrigem = bancoEnv.MACUXI_PG_BANCO ?? 'macuxi';
      inspecao = {
        bancos_destino: diag.banco_existe
          ? [
              {
                nome: destino.banco.trim(),
                tamanho_bytes: 0,
                tabelas_qtd: Number(diag.tabelas_existentes ?? 0),
                ultima_migracao: null,
                rls_violacoes: null,
                situacao: diag.banco_tem_dados ? 'com_dados' : 'vazio',
              },
            ]
          : [],
        bancos_origem: [bancoAtualOrigem],
        tabelas: [],
      };
    }

    const operacaoId = randomUUID();
    const expiraEm = new Date(relogio().getTime() + TTL_OPERACAO_MS);
    const diagCompleto = { ...diag, rota_dev: rotaDev };
    operacoes.set(operacaoId, {
      operacaoId,
      hashParametros: hashDestino(destino),
      expiraEmMs: expiraEm.getTime(),
      testarOk: true,
      preparoOk: false,
      copiaOk: false,
      bancoTemDados: Boolean(diag.banco_tem_dados),
      diagnostico: diagCompleto,
      progresso: null,
    });

    auditar({
      acao: 'testar',
      ator_id: req.ator_id ?? null,
      request_id: req.request_id ?? null,
      resultado: 'ok',
      host: destino.host,
      porta: destino.porta,
      banco: destino.banco,
      operacao_id: operacaoId,
    });

    return {
      ok: true,
      operacao_id: operacaoId,
      expira_em_utc: expiraEm.toISOString(),
      destino: {
        host: destino.host.trim().toLowerCase(),
        porta: Number(destino.porta),
        banco: destino.banco.trim(),
        volume_gib: Number(destino.volume_gib),
        tls_modo: destino.ca_pem?.trim() ? 'verify-full' : 'require',
      },
      diagnostico: diagCompleto,
      ...(inspecao
        ? {
            bancos_destino: Array.isArray(inspecao.bancos_destino) ? inspecao.bancos_destino : [],
            bancos_origem: Array.isArray(inspecao.bancos_origem) ? inspecao.bancos_origem : [],
            tabelas: Array.isArray(inspecao.tabelas) ? inspecao.tabelas : [],
          }
        : {}),
    };
  }

  async function verboInspecionar(req) {
    const destino = req.destino;
    const erroVal = validarDestino(destino);
    if (erroVal) throw new ErroControlador(erroVal.codigo, erroVal.mensagem);
    await validarCaComOpenssl(destino.ca_pem);
    await validarRotaVpc(destino.host);

    const inspecao = await inspecionarServidorReal(destino, null);

    auditar({
      acao: 'inspecionar',
      ator_id: req.ator_id ?? null,
      request_id: req.request_id ?? null,
      resultado: 'ok',
      host: destino.host,
      porta: destino.porta,
      banco: destino.banco,
    });

    return {
      ok: true,
      banco_selecionado: inspecao.banco_selecionado ?? destino.banco.trim(),
      bancos_destino: Array.isArray(inspecao.bancos_destino) ? inspecao.bancos_destino : [],
      bancos_origem: Array.isArray(inspecao.bancos_origem) ? inspecao.bancos_origem : [],
      tabelas: Array.isArray(inspecao.tabelas) ? inspecao.tabelas : [],
      atualizado_em_utc: inspecao.atualizado_em_utc ?? agoraIso(),
    };
  }

  async function verboPreparar(req) {
    const destino = req.destino;
    const erroVal = validarDestino(destino);
    if (erroVal) throw new ErroControlador(erroVal.codigo, erroVal.mensagem);
    const reg = obterOperacaoValida(req.operacao_id, destino);
    if (!reg.testarOk) {
      throw new ErroControlador('PRE_VALIDACAO_OBRIGATORIA', 'Execute o teste de conexão antes de preparar o novo banco.');
    }
    if (reg.bancoTemDados && !req.confirmar_sobrescrita) {
      throw new ErroControlador('SOBRESCRITA_NAO_CONFIRMADA', 'O banco destino já contém dados. Confirme explicitamente a sobrescrita para continuar.');
    }
    const inicio = Date.now();
    const modoPreparo = req.modo_preparo === 'completo' ? 'completo' : 'superadmin';
    let resumo;
    await comTravaVm(async () => {
      garantirDirTmpBase();
      const dirTmp = mkdtempSync(path.join(dirTmpBase, 'prep-'), { mode: 0o700 });
      try {
        if (op.executarPreparo) {
          resumo = await op.executarPreparo(destino, modoPreparo, dirTmp);
        } else {
          let bancoCriado = !reg.diagnostico.banco_existe;
          if (modoPreparo === 'completo') {
            const resCopia = await executarCopiaDados(destino, dirTmp, {
              bancoManutencao: reg.diagnostico?.banco_manutencao ?? null,
              bancoOrigem: null,
            });
            if (resCopia?.bancoCriado) bancoCriado = true;
          } else {
            const resLimpo = await executarPreparoLimpo(destino, dirTmp, reg.diagnostico?.banco_manutencao ?? null);
            if (resLimpo?.bancoCriado) bancoCriado = true;
          }
          const conf = await executarConferenciaPosCopia(destino, dirTmp, {
            conferirContagensOrigem: modoPreparo === 'completo',
          });
          if (!conf.papeis_ok) {
            throw new ErroControlador('CONFERENCIA_FALHOU', 'Papéis de aplicação (macuxi_app/worker/portal) fora do padrão no destino.');
          }
          if (conf.rls_violacoes > 0) {
            throw new ErroControlador('CONFERENCIA_FALHOU', `Conferência RLS encontrou ${conf.rls_violacoes} violação(ões) no destino.`);
          }
          resumo = {
            banco_criado: bancoCriado,
            ultima_migracao: conf.ultima_migracao_destino,
            papeis_ok: conf.papeis_ok,
            rls_violacoes: conf.rls_violacoes,
            vector_versao: conf.vector_versao,
            modo_preparo: modoPreparo,
            tabelas_copiadas: modoPreparo === 'completo' ? conf.tabelas_conferidas.length : 0,
            duracao_ms: Math.max(1, Date.now() - inicio),
          };
        }
      } finally {
        rmSync(dirTmp, { recursive: true, force: true });
      }
    });

    reg.preparoOk = true;
    reg.expiraEmMs = relogio().getTime() + TTL_OPERACAO_MS;

    auditar({
      acao: 'preparar',
      ator_id: req.ator_id ?? null,
      request_id: req.request_id ?? null,
      resultado: 'ok',
      host: destino.host,
      porta: destino.porta,
      banco: destino.banco,
      operacao_id: reg.operacaoId,
      modo_preparo: modoPreparo,
    });

    return { ok: true, operacao_id: reg.operacaoId, preparo_ok: true, resumo };
  }

  async function verboCopiar(req) {
    const destino = req.destino;
    const erroVal = validarDestino(destino);
    if (erroVal) throw new ErroControlador(erroVal.codigo, erroVal.mensagem);
    const bancoOrigem = typeof req.banco_origem === 'string' && req.banco_origem.trim() ? req.banco_origem.trim() : null;
    if (bancoOrigem && !RE_ID_PG.test(bancoOrigem)) {
      throw new ErroControlador('VALIDACAO', 'Nome do banco de origem inválido.');
    }
    await validarCaComOpenssl(destino.ca_pem);

    let reg;
    if (req.operacao_id) {
      reg = obterOperacaoValida(req.operacao_id, destino);
      if (reg.bancoTemDados && !req.confirmar_sobrescrita) {
        throw new ErroControlador(
          'SOBRESCRITA_NAO_CONFIRMADA',
          'O banco destino já possui tabelas/dados. Marque a confirmação de sobrescrita (confirmar_sobrescrita: true) para prosseguir.',
        );
      }
    } else {
      const operacaoId = randomUUID();
      reg = {
        operacaoId,
        hashParametros: hashDestino(destino),
        expiraEmMs: relogio().getTime() + TTL_OPERACAO_MS,
        testarOk: false,
        preparoOk: false,
        copiaOk: false,
        bancoTemDados: false,
        diagnostico: null,
        progresso: null,
      };
      operacoes.set(operacaoId, reg);
    }

    const iniciadaEm = agoraIso();
    const progresso = {
      operacao_id: reg.operacaoId,
      tipo: 'copiar',
      status: 'em_andamento',
      etapa_atual: 1,
      progresso_pct: 5,
      etapas: criarEtapasCopia(),
      conferencia_pos_copia: null,
      pronto_para_ativar: false,
      worker_retomado: true,
      erro_codigo: null,
      erro_mensagem: null,
      iniciada_em_utc: iniciadaEm,
      atualizada_em_utc: iniciadaEm,
      concluida_em_utc: null,
    };
    reg.progresso = progresso;
    reg.copiaOk = false;

    const atualizarEtapa = (indice, patch) => {
      Object.assign(progresso.etapas[indice], patch);
      progresso.atualizada_em_utc = agoraIso();
    };

    const segredosParaRedigir = [destino.admin_senha, destino.ca_pem];

    // Dispara execução assíncrona das 4 etapas reais sem bloquear o retorno HTTP 202
    const executarAssincrono = async () => {
      let workerPausado = false;
      let dirTmp = null;
      try {
        garantirDirTmpBase();
        dirTmp = mkdtempSync(path.join(dirTmpBase, 'copia-'), { mode: 0o700 });
        await comTravaVm(async () => {
          // Etapa 1: validar TLS, PG 16, vector >= 0.8, privilégios e espaço livre >= tamanho atual
          progresso.etapa_atual = 1;
          progresso.progresso_pct = 10;
          atualizarEtapa(0, { status: 'em_andamento', iniciada_em_utc: agoraIso(), detalhe: 'Validando TLS, PG 16, pgvector, privilégios e espaço livre' });
          await validarRotaVpc(destino.host);
          const diag = await sondarDestino(destino);
          validarPreRequisitosDiagnostico(diag, true);
          reg.diagnostico = diag;
          reg.bancoTemDados = Boolean(diag.banco_tem_dados);
          if (diag.banco_tem_dados && !req.confirmar_sobrescrita) {
            throw new ErroControlador(
              'SOBRESCRITA_NAO_CONFIRMADA',
              'O banco destino já contém dados. Confirme explicitamente a sobrescrita para copiar.',
            );
          }
          atualizarEtapa(0, {
            status: 'concluida',
            concluida_em_utc: agoraIso(),
            detalhe: `PG ${diag.versao_pg}, vector ${diag.vector_versao}, TLS ativo`,
          });
          progresso.progresso_pct = 25;

          // Etapa 2: pausar temporariamente o worker de escrita
          progresso.etapa_atual = 2;
          atualizarEtapa(1, { status: 'em_andamento', iniciada_em_utc: agoraIso(), detalhe: 'Pausando worker de escrita para consistência' });
          await pausarWorkerCompose();
          workerPausado = true;
          progresso.worker_retomado = false;
          atualizarEtapa(1, { status: 'concluida', concluida_em_utc: agoraIso(), detalhe: 'Worker pausado com segurança' });
          progresso.progresso_pct = 40;

          // Etapa 3: preparar vector + papéis SCRAM e copiar 100% via pg_dump --no-owner --no-privileges / pg_restore
          progresso.etapa_atual = 3;
          atualizarEtapa(2, {
            status: 'em_andamento',
            iniciada_em_utc: agoraIso(),
            detalhe: 'Passo 1/4 · Preparando extensões e papéis no destino…',
          });
          await executarCopiaDados(destino, dirTmp, {
            bancoManutencao: diag.banco_manutencao ?? null,
            bancoOrigem,
            aoProgresso: (pct, detalhe) => {
              progresso.progresso_pct = pct;
              atualizarEtapa(2, { detalhe });
            },
          });
          atualizarEtapa(2, { status: 'concluida', concluida_em_utc: agoraIso(), detalhe: 'Dump e restauração concluídos sem erros' });
          progresso.progresso_pct = 80;

          // Etapa 4: conferência pós-cópia (contagem origem × destino, última migração, papéis e RLS = 0)
          progresso.etapa_atual = 4;
          atualizarEtapa(3, { status: 'em_andamento', iniciada_em_utc: agoraIso(), detalhe: 'Conferindo contagens origem × destino, migração, papéis e RLS' });
          const conf = await executarConferenciaPosCopia(destino, dirTmp, { bancoOrigem });
          progresso.conferencia_pos_copia = conf;
          if (conf.divergencias > 0) {
            throw new ErroControlador('CONFERENCIA_FALHOU', `Conferência pós-cópia encontrou ${conf.divergencias} tabela(s) com contagem divergente.`);
          }
          if (!conf.migracoes_iguais) {
            throw new ErroControlador('CONFERENCIA_FALHOU', 'A última migração aplicada no destino diverge da origem.');
          }
          if (!conf.papeis_ok) {
            throw new ErroControlador('CONFERENCIA_FALHOU', 'Papéis de aplicação (macuxi_app/worker/portal) fora do padrão no destino.');
          }
          if (conf.rls_violacoes > 0) {
            throw new ErroControlador('CONFERENCIA_FALHOU', `Conferência RLS encontrou ${conf.rls_violacoes} violação(ões) no destino.`);
          }
          atualizarEtapa(3, {
            status: 'concluida',
            concluida_em_utc: agoraIso(),
            detalhe: `${conf.tabelas_conferidas.length} tabelas conferidas, 0 divergências, 0 violações RLS`,
          });

          if (workerPausado) {
            await retomarWorkerCompose();
            workerPausado = false;
            progresso.worker_retomado = true;
          }

          return conf;
        }).then((conf) => {
          reg.testarOk = true;
          reg.copiaOk = true;
          reg.expiraEmMs = relogio().getTime() + TTL_OPERACAO_MS;
          progresso.status = 'concluida';
          progresso.progresso_pct = 100;
          progresso.pronto_para_ativar = true;
          progresso.concluida_em_utc = agoraIso();
          progresso.atualizada_em_utc = progresso.concluida_em_utc;

          auditar({
            acao: 'copiar',
            ator_id: req.ator_id ?? null,
            request_id: req.request_id ?? null,
            resultado: 'ok',
            host: destino.host,
            porta: destino.porta,
            banco: destino.banco,
            operacao_id: reg.operacaoId,
            rls_violacoes: conf.rls_violacoes,
          });
        });
      } catch (e) {
        if (workerPausado) {
          try {
            await retomarWorkerCompose();
          } catch {
            // tenta retomar o worker mesmo em falha
          }
          workerPausado = false;
          progresso.worker_retomado = true;
        }
        const idx = Math.max(0, Math.min(3, (progresso.etapa_atual || 1) - 1));
        const codigo = e instanceof ErroControlador ? e.codigo : 'ERRO_COPIA';
        const msg = redigirSegredos(e instanceof Error ? e.message : String(e), segredosParaRedigir);
        atualizarEtapa(idx, { status: 'falhou', concluida_em_utc: agoraIso(), detalhe: msg });
        progresso.status = 'falhou';
        progresso.pronto_para_ativar = false;
        progresso.erro_codigo = codigo;
        progresso.erro_mensagem = msg;
        progresso.concluida_em_utc = agoraIso();
        progresso.atualizada_em_utc = progresso.concluida_em_utc;
        reg.copiaOk = false;

        auditar({
          acao: 'copiar',
          ator_id: req.ator_id ?? null,
          request_id: req.request_id ?? null,
          resultado: 'erro',
          codigo,
          host: destino.host,
          porta: destino.porta,
          banco: destino.banco,
          operacao_id: reg.operacaoId,
        });
      } finally {
        if (workerPausado) {
          try {
            await retomarWorkerCompose();
          } catch {
            // tenta retomar o worker mesmo em falha
          }
          workerPausado = false;
          progresso.worker_retomado = true;
          progresso.atualizada_em_utc = agoraIso();
        }
        if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
      }
    };

    const promessa = executarAssincrono();
    reg.promessaCopia = promessa;
    // evita unhandledRejection
    promessa.catch(() => {});

    return {
      ok: true,
      operacao_id: reg.operacaoId,
      operacao: JSON.parse(JSON.stringify(progresso)),
    };
  }

  async function verboOperacao(req) {
    const id = String(req.operacao_id ?? '').trim();
    const reg = operacoes.get(id);
    if (!reg || !reg.progresso) {
      throw new ErroControlador('OPERACAO_NAO_ENCONTRADA', 'Operação de banco não encontrada.');
    }
    return { ok: true, operacao: JSON.parse(JSON.stringify(reg.progresso)) };
  }

  async function verboAtivar(req) {
    const destino = req.destino;
    const erroVal = validarDestino(destino);
    if (erroVal) throw new ErroControlador(erroVal.codigo, erroVal.mensagem);
    await validarCaComOpenssl(destino.ca_pem);

    // Trava pré-ativação: exige `operacao_id` validado via `testar`, `preparar` ou `copiar` concluído
    const reg = obterOperacaoValida(req.operacao_id, destino);
    if (reg.progresso && reg.progresso.status === 'em_andamento') {
      throw new ErroControlador('PRE_VALIDACAO_OBRIGATORIA', 'A cópia do banco ainda está em andamento. Aguarde a conclusão das 4 etapas antes de ativar.');
    }
    if (reg.progresso && reg.progresso.status === 'falhou') {
      throw new ErroControlador('PRE_VALIDACAO_OBRIGATORIA', 'A cópia anterior falhou. Corrija o problema e valide ou copie novamente antes de ativar.');
    }
    if (!reg.testarOk && !reg.preparoOk && !reg.copiaOk) {
      throw new ErroControlador('PRE_VALIDACAO_OBRIGATORIA', 'Execute testar ou copiar com sucesso antes de ativar o novo banco.');
    }

    const segredosParaRedigir = [destino.admin_senha, destino.ca_pem];
    const tlsModo = destino.ca_pem?.trim() ? 'verify-full' : 'require';

    return comTravaVm(async () => {
      mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
      criarSnapshotAnterior();

      const chave = carregarChaveMestra(caminhoChave);
      const payloadCofre = {
        host: destino.host.trim().toLowerCase(),
        porta: Number(destino.porta),
        banco: destino.banco.trim(),
        volume_gib: Number(destino.volume_gib),
        admin_usuario: destino.admin_usuario.trim(),
        admin_senha: destino.admin_senha,
        ca_pem: destino.ca_pem?.trim() || null,
        atualizado_em_utc: agoraIso(),
      };
      const cifrado = cifrarCofreBanco(payloadCofre, chave, AAD_FDV);
      gravarAtomico(caminhoCofre, cifrado, 0o600);

      const meta = {
        origem: 'superadmin',
        host: payloadCofre.host,
        porta: payloadCofre.porta,
        banco: payloadCofre.banco,
        volume_gib: payloadCofre.volume_gib,
        tls_modo: tlsModo,
        atualizado_em_utc: payloadCofre.atualizado_em_utc,
        ator_id: req.ator_id ?? null,
      };
      gravarAtomico(caminhoMeta, JSON.stringify(meta, null, 2), 0o640);
      if (payloadCofre.ca_pem) {
        gravarAtomico(caminhoCaConfig, `${payloadCofre.ca_pem}\n`, 0o644);
      } else if (existsSync(caminhoCaConfig)) {
        rmSync(caminhoCaConfig, { force: true });
      }

      materializarParaCompose(payloadCofre);

      let motivoFalha = null;
      let versaoSaude = null;
      try {
        await recriarServicosCompose();
        const saude = await aguardarSaude(timeoutSaudeMs);
        if (!saude.ok) {
          motivoFalha = saude.motivo ?? 'Verificação de /v1/saude falhou em 30 segundos.';
        } else {
          versaoSaude = saude.versao;
        }
      } catch (e) {
        motivoFalha = redigirSegredos(e instanceof Error ? e.message : String(e), segredosParaRedigir);
      }

      if (motivoFalha) {
        // Rollback automático garantido ≤ 30 s (RN-BD-11)
        restaurarSnapshotAnterior();
        try {
          await recriarServicosCompose();
          await aguardarSaude(Math.max(timeoutSaudeMs, 5_000));
        } catch {
          // registra rollback mesmo se recriação reportar aviso
        }
        auditar({
          acao: 'rollback',
          ator_id: req.ator_id ?? null,
          request_id: req.request_id ?? null,
          resultado: 'rollback_executado',
          host: payloadCofre.host,
          porta: payloadCofre.porta,
          banco: payloadCofre.banco,
          motivo: redigirSegredos(motivoFalha, segredosParaRedigir),
        });
        throw new ErroControlador(
          'ROLLBACK_EXECUTADO',
          `A ativação falhou (${redigirSegredos(motivoFalha, segredosParaRedigir)}) e o rollback automático restaurou o banco anterior.`,
          { rollback_executado: true },
        );
      }

      auditar({
        acao: 'ativar',
        ator_id: req.ator_id ?? null,
        request_id: req.request_id ?? null,
        resultado: 'ok',
        host: payloadCofre.host,
        porta: payloadCofre.porta,
        banco: payloadCofre.banco,
        tls_modo: tlsModo,
      });

      return {
        ok: true,
        ativado_em_utc: agoraIso(),
        rollback_executado: false,
        versao_saude: versaoSaude,
        host: payloadCofre.host,
        porta: payloadCofre.porta,
        banco: payloadCofre.banco,
        tls_modo: tlsModo,
      };
    });
  }

  async function verboReverter(req) {
    const metaPath = path.join(dirAnterior, 'meta.json');
    if (!existsSync(metaPath) || !existsSync(path.join(dirAnterior, 'banco.env')) || !existsSync(path.join(dirAnterior, 'admin.env'))) {
      throw new ErroControlador('BANCO_ANTERIOR_INDISPONIVEL', 'Não existe banco anterior salvo para reversão.');
    }
    const metaAnt = JSON.parse(readFileSync(metaPath, 'utf8'));
    const bancoAnt = lerEnvSimples(path.join(dirAnterior, 'banco.env'));
    const adminAnt = lerEnvSimples(path.join(dirAnterior, 'admin.env'));
    const caAntPath = path.join(dirAnterior, 'dbaas-ca.pem');
    const caAnt = existsSync(caAntPath) ? readFileSync(caAntPath, 'utf8') : null;

    const destinoAnt = {
      host: bancoAnt.MACUXI_PG_HOST ?? metaAnt.host,
      porta: Number(bancoAnt.MACUXI_PG_PORTA ?? metaAnt.porta ?? 5432),
      banco: bancoAnt.MACUXI_PG_BANCO ?? metaAnt.banco ?? 'macuxi',
      volume_gib: 50,
      admin_usuario: adminAnt.MACUXI_PG_ADMIN_USUARIO ?? 'pgadmin',
      admin_senha: adminAnt.MACUXI_PG_ADMIN_SENHA ?? '',
      ca_pem: caAnt,
    };

    // Verifica acessibilidade do banco anterior antes de virar
    try {
      const diag = await sondarDestino(destinoAnt);
      if (!diag.tls || !String(diag.versao_pg ?? '').startsWith('16.')) {
        throw new Error('Banco anterior não atende TLS ou PostgreSQL 16.');
      }
    } catch (e) {
      throw new ErroControlador(
        'BANCO_ANTERIOR_INDISPONIVEL',
        `O banco anterior (${metaAnt.host}:${metaAnt.porta}/${metaAnt.banco}) não está mais acessível: ${redigirSegredos(e instanceof Error ? e.message : String(e), [destinoAnt.admin_senha])}`,
      );
    }

    return comTravaVm(async () => {
      const restaurado = restaurarSnapshotAnterior();
      await recriarServicosCompose();
      const saude = await aguardarSaude(timeoutSaudeMs);
      if (!saude.ok) {
        throw new ErroControlador('BANCO_ANTERIOR_INDISPONIVEL', `Falha ao validar /v1/saude após reverter: ${saude.motivo ?? 'timeout'}`);
      }
      auditar({
        acao: 'reverter',
        ator_id: req.ator_id ?? null,
        request_id: req.request_id ?? null,
        resultado: 'ok',
        host: restaurado.host,
        porta: restaurado.porta,
        banco: restaurado.banco,
        motivo: typeof req.motivo === 'string' ? req.motivo.slice(0, 300) : null,
      });
      return {
        ok: true,
        revertido_em_utc: agoraIso(),
        host: restaurado.host,
        porta: restaurado.porta,
        banco: restaurado.banco,
        tls_modo: restaurado.tls_modo,
        versao_saude: saude.versao,
      };
    });
  }

  async function processarMensagem(req) {
    if (!req || typeof req !== 'object' || typeof req.verbo !== 'string' || !VERBOS_PERMITIDOS.has(req.verbo)) {
      return { ok: false, codigo: 'VERBO_INVALIDO', mensagem: 'Verbo não suportado pelo macuxi-fdv-dbctl.' };
    }
    const segredos = [req.destino?.admin_senha, req.destino?.ca_pem];
    try {
      switch (req.verbo) {
        case 'status':
          return await verboStatus();
        case 'testar':
          return await verboTestar(req);
        case 'inspecionar':
          return await verboInspecionar(req);
        case 'preparar':
          return await verboPreparar(req);
        case 'copiar':
          return await verboCopiar(req);
        case 'operacao':
          return await verboOperacao(req);
        case 'ativar':
          return await verboAtivar(req);
        case 'reverter':
          return await verboReverter(req);
        default:
          return { ok: false, codigo: 'VERBO_INVALIDO', mensagem: 'Verbo desconhecido.' };
      }
    } catch (e) {
      if (e instanceof ErroControlador) {
        return {
          ok: false,
          codigo: e.codigo,
          mensagem: redigirSegredos(e.message, segredos),
          ...e.extra,
        };
      }
      return {
        ok: false,
        codigo: 'ERRO_INTERNO_DBCTL',
        mensagem: redigirSegredos(e instanceof Error ? e.message : String(e), segredos),
      };
    }
  }

  /** Materializa o cofre cifrado para `/opt/macuxi/{banco,admin}.env` (usado por `materializar.sh`). */
  function materializarDoCofre() {
    if (!existsSync(caminhoCofre)) return false;
    const chave = carregarChaveMestra(caminhoChave);
    const dados = decifrarCofreBanco(readFileSync(caminhoCofre), chave, AAD_FDV);
    materializarParaCompose(dados);
    return true;
  }

  return {
    processarMensagem,
    materializarDoCofre,
    operacoes,
    caminhos: { caminhoChave, caminhoCofre, caminhoMeta, caminhoCaConfig, dirAnterior, caminhoAuditoria, caminhoLock, dirTmpBase },
  };
}

/** Sobe o servidor Unix socket do `macuxi-fdv-dbctl` (sem TCP, modo 0660). */
export async function iniciarServidorDbctl(op = {}) {
  const socketPath = op.socketPath ?? process.env.MACUXI_DBCTL_SOCKET ?? '/run/macuxi-fdv-dbctl/fdv.sock';
  const timeoutLeituraMs = op.timeoutLeituraMs ?? 15_000;
  const controlador = op.controlador ?? criarControladorDbctl(op);
  mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o750 });
  const dirTmpServidor = op.dirTmpBase ?? controlador?.caminhos?.dirTmpBase;
  if (typeof dirTmpServidor === 'string' && dirTmpServidor.trim()) {
    try {
      mkdirSync(dirTmpServidor, { recursive: true, mode: 0o700 });
    } catch {
      // garantido novamente antes de cada mkdtempSync
    }
  }
  if (existsSync(socketPath)) {
    const st = statSync(socketPath);
    if (st.isSocket()) unlinkSync(socketPath);
  }

  const servidor = net.createServer((conn) => {
    let buffer = '';
    conn.setEncoding('utf8');
    conn.setTimeout(timeoutLeituraMs, () => conn.destroy());

    conn.on('data', (chunk) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, 'utf8') > MAX_PAYLOAD_BYTES) {
        conn.end(`${JSON.stringify({ ok: false, codigo: 'PAYLOAD_GRANDE', mensagem: 'Requisição excede 128 KiB.' })}\n`);
        return;
      }
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      // Linha JSON completa recebida: desliga timeout de leitura para não derrubar operações preparar/ativar > 15 s
      conn.setTimeout(0);
      const linha = buffer.slice(0, nl).trim();
      buffer = '';
      void (async () => {
        let resposta;
        try {
          const parsed = JSON.parse(linha);
          resposta = await controlador.processarMensagem(parsed);
        } catch {
          resposta = { ok: false, codigo: 'JSON_INVALIDO', mensagem: 'JSON malformado.' };
        }
        if (!conn.destroyed) conn.end(`${JSON.stringify(resposta)}\n`);
      })();
    });
  });

  await new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(socketPath, () => {
      try {
        chmodSync(socketPath, 0o660);
      } catch {
        // ok em ambientes restritos
      }
      resolve();
    });
  });

  return {
    socketPath,
    controlador,
    fechar: () =>
      new Promise((resolve) => {
        servidor.close(() => {
          try {
            if (existsSync(socketPath)) unlinkSync(socketPath);
          } catch {}
          resolve();
        });
      }),
  };
}

// Entrypoint CLI / systemd
const ehMain = process.argv[1] && import.meta.url === pathToFileURL(fileURLToPath(pathToFileURL(process.argv[1]).href)).href;
if (ehMain) {
  if (process.argv.includes('--materializar')) {
    const ctl = criarControladorDbctl();
    const ok = ctl.materializarDoCofre();
    console.log(ok ? '[macuxi-fdv-dbctl] banco-gerenciado materializado em /opt/macuxi' : '[macuxi-fdv-dbctl] nenhum cofre cifrado ativo');
    process.exit(0);
  }
  const srv = await iniciarServidorDbctl();
  console.log(`[macuxi-fdv-dbctl] ouvindo em ${srv.socketPath} (FDV, sem TCP)`);
  const encerrar = async () => {
    await srv.fechar();
    process.exit(0);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}
