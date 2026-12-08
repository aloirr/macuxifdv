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
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { execFile as execFileCb, spawn } from 'node:child_process';
import dns from 'node:dns/promises';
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
import tls from 'node:tls';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const AAD_FDV = 'macuxi-dbctl:fdv:v1';
export const AAD_EMAIL_FDV = 'macuxi-dbctl-email:fdv:v1';
export const AAD_EMAIL_ERP = 'macuxi-dbctl-email:erp:v1';
const MAGIC_CIFRA = Buffer.from('MDB1');
const MAX_PAYLOAD_BYTES = 128 * 1024;
const TTL_OPERACAO_MS = 30 * 60 * 1000;
const TTL_SETUP_CODIGO_MS = 30 * 60 * 1000;
const RE_ID_PG = /^[a-z_][a-z0-9_]{0,62}$/;
const RE_HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const RE_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const RE_IPV6 = /^[0-9a-fA-F:]+$/;
const RE_CERT_PEM = /^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/;
const RE_CHAVE_PRIVADA = /-----\s*BEGIN\s+[A-Z0-9 ]*PRIVATE KEY\s*-----/i;
const MENSAGEM_SMTP_ACEITA =
  'Mensagem aceita pelo servidor SMTP. A entrega final na caixa de entrada depende do provedor de destino.';
const VERBOS_PERMITIDOS = new Set([
  'status',
  'testar',
  'inspecionar',
  'preparar',
  'copiar',
  'operacao',
  'ativar',
  'reverter',
  'setup_status',
  'setup_gerar_codigo',
  'setup_consumir_codigo',
  'setup_criar_superadmin',
  'setup_concluir',
  'email_status',
  'email_testar_conexao',
  'email_enviar_teste',
  'email_salvar',
  'email_pendente',
]);

export const TABELAS_CONFERENCIA_FDV = [
  'plataforma.tenant',
  'plataforma.super_admin',
  'core.usuario',
  'core.cliente',
  'core.produto',
  'vendedor.pedido',
];

export const TABELAS_CONFERENCIA_TENANT_FDV = [
  'core.usuario',
  'core.cliente',
  'core.produto',
  'vendedor.pedido',
];

/**
 * Validação pura de integridade pós-migração do schema real do Macuxi FDV.
 * Exige as 6 tabelas reais (`plataforma.tenant`, `plataforma.super_admin`, `core.usuario`,
 * `core.cliente`, `core.produto`, `vendedor.pedido`) — regressão `catalogo.produto` -> `core.produto`.
 * Quando migrações estão marcadas como aplicadas mas qualquer tabela obrigatória está ausente,
 * retorna `ok: false` com `codigo: 'SCHEMA_INCONSISTENTE'`.
 */
export function validarIntegridadeSchemaFdv(tabelasPresentes, migracoesAplicadas) {
  const presentes = new Set(
    Array.from(tabelasPresentes ?? [])
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean),
  );
  const qtdMigracoes = Array.isArray(migracoesAplicadas)
    ? migracoesAplicadas.filter((m) => String(m ?? '').trim().length > 0).length
    : Number.isFinite(Number(migracoesAplicadas))
      ? Math.max(0, Math.trunc(Number(migracoesAplicadas)))
      : 0;
  const tabelasAusentes = TABELAS_CONFERENCIA_FDV.filter((t) => !presentes.has(t));
  if (tabelasAusentes.length > 0) {
    const detalhe =
      qtdMigracoes > 0
        ? `${qtdMigracoes} migração(ões) registrada(s), mas tabela(s) obrigatória(s) ausente(s): ${tabelasAusentes.join(', ')}.`
        : `Tabela(s) obrigatória(s) ausente(s): ${tabelasAusentes.join(', ')}.`;
    return {
      ok: false,
      codigo: 'SCHEMA_INCONSISTENTE',
      tabelas_ausentes: tabelasAusentes,
      migracoes_aplicadas: qtdMigracoes,
      mensagem: `Schema FDV inconsistente: ${detalhe}`,
    };
  }
  if (qtdMigracoes <= 0) {
    return {
      ok: false,
      codigo: 'SCHEMA_INCONSISTENTE',
      tabelas_ausentes: [],
      migracoes_aplicadas: 0,
      mensagem: 'Schema FDV inconsistente: nenhuma migração aplicada encontrada em public.macuxi_migracao.',
    };
  }
  return {
    ok: true,
    codigo: null,
    tabelas_ausentes: [],
    migracoes_aplicadas: qtdMigracoes,
    mensagem: null,
  };
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Gera identificador PostgreSQL válido (<= 63 chars) para banco temporário de staging ou backup de cutover (BD-03). */
export function montarNomeBancoTemporario(bancoBase, sufixo = 'stg') {
  const baseLimpa = String(bancoBase ?? 'macuxi')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^[^a-z_]/, 'b_');
  const tag = randomBytes(4).toString('hex');
  const prefixo = baseLimpa.slice(0, Math.max(1, 63 - sufixo.length - tag.length - 2));
  return `${prefixo}_${sufixo}_${tag}`;
}

/** Localiza a rotina SQL oficial de reaplicação de GRANTs pós-restore (PR #1258 / BD-02). */
export function resolverSqlGrantsPadrao() {
  const candidatos = [
    process.env.MACUXI_DBCTL_SQL_GRANTS,
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../db/sql/reaplicar-grants-pos-restore.sql'),
    '/opt/macuxi-fdv-dbctl/reaplicar-grants-pos-restore.sql',
  ];
  for (const c of candidatos) {
    if (typeof c === 'string' && c.trim() && existsSync(c.trim())) return c.trim();
  }
  return null;
}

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
    .replace(
      /\b(PGPASSWORD|MACUXI_PG_[A-Z0-9_]*SENHA|MACUXI_SMTP_SENHA|smtp_senha|admin_senha|senha_superadmin|password|passwd)\s*=\s*['"]?[^\s;,&'"]+['"]?/gi,
      '$1=[REDIGIDO]',
    )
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

/** Cifra objeto JSON de credenciais SMTP em AES-256-GCM com AAD de e-mail do FDV. */
export function cifrarCofreEmail(dados, chave, aad = AAD_EMAIL_FDV) {
  return cifrarCofreBanco(dados, chave, aad);
}

/** Decifra cofre SMTP cifrado; falha fechada se adulterado ou AAD divergente. */
export function decifrarCofreEmail(buf, chave, aad = AAD_EMAIL_FDV) {
  return decifrarCofreBanco(buf, chave, aad);
}

function extrairEmailRemetente(valor) {
  const v = String(valor ?? '').trim();
  if (!v || /[\r\n]/.test(v)) return null;
  const m = /^(.*?)\s*<([^<>]+)>$/.exec(v);
  const email = (m ? m[2] : v).trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || email.length > 254) return null;
  return { email, header: v };
}

function validarEntradaSmtp(entrada, { exigirSenha = false } = {}) {
  if (!entrada || typeof entrada !== 'object') return { codigo: 'VALIDACAO', mensagem: 'Configuração SMTP ausente.' };
  const host = String(entrada.host ?? '').trim();
  if (!host || host.length > 253 || /[\s/@]/.test(host)) {
    return { codigo: 'VALIDACAO', mensagem: 'Servidor SMTP inválido.' };
  }
  const porta = Number(entrada.porta);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    return { codigo: 'VALIDACAO', mensagem: 'A porta SMTP deve estar entre 1 e 65535.' };
  }
  const tlsModo = String(entrada.tls ?? '').trim().toLowerCase();
  if (tlsModo !== 'starttls' && tlsModo !== 'tls') {
    return { codigo: 'VALIDACAO', mensagem: 'Modo TLS SMTP inválido (use starttls ou tls).' };
  }
  const usuario = String(entrada.usuario ?? '').trim();
  if (!usuario || usuario.length > 254 || /[\r\n]/.test(usuario)) {
    return { codigo: 'VALIDACAO', mensagem: 'Informe o usuário SMTP.' };
  }
  const senha = typeof entrada.senha === 'string' ? entrada.senha : '';
  if (exigirSenha && !senha) {
    return { codigo: 'SMTP_SENHA_OBRIGATORIA', mensagem: 'Informe a senha SMTP.' };
  }
  const remetente = extrairEmailRemetente(entrada.remetente);
  if (!remetente) {
    return { codigo: 'VALIDACAO', mensagem: 'Remetente SMTP inválido (use "Nome <email>" ou "email").' };
  }
  const escopo = entrada.escopo === 'ambos' ? 'ambos' : 'produto';
  return {
    ok: true,
    valor: { host, porta, tls: tlsModo, usuario, senha, remetente: remetente.header, remetenteEmail: remetente.email, escopo },
  };
}

/** Cliente SMTP mínimo zero-dependência para testes de conexão e envio no dbctl (sem vazar credenciais). */
async function executarSessaoSmtpDbctl(cfg, envio = null) {
  const inicio = Date.now();
  const latencia = () => Math.max(0, Date.now() - inicio);
  const timeoutMs = Number(cfg.timeoutMs ?? 15_000);
  const limpoHost = cfg.host.replace(/^\[|\]$/g, '');
  if (net.isIP(limpoHost) === 0) {
    try {
      await dns.lookup(limpoHost);
    } catch (e) {
      const code = typeof e?.code === 'string' && /^[A-Z0-9_]+$/.test(e.code) ? ` (${e.code})` : '';
      return {
        ok: false,
        categoria: 'dns',
        mensagem: `Não foi possível resolver o endereço DNS do servidor SMTP${code}.`,
        aceita_pelo_servidor: false,
        latencia_ms: latencia(),
      };
    }
  }

  let socket = null;
  let etapa = 'conexao';
  const esperarEvento = (sock, ev) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        limpar();
        sock.destroy();
        const err = new Error('timeout');
        err.codigoInterno = 'TIMEOUT';
        reject(err);
      }, timeoutMs);
      const onOk = () => {
        limpar();
        resolve();
      };
      const onErr = (err) => {
        limpar();
        sock.destroy();
        reject(err);
      };
      const limpar = () => {
        clearTimeout(timer);
        sock.off(ev, onOk);
        sock.off('error', onErr);
      };
      sock.once(ev, onOk);
      sock.once('error', onErr);
    });

  let buffer = '';
  let linhasAtuais = [];
  const prontas = [];
  let espera = null;
  let erroSocket = null;
  const onData = (chunk) => {
    buffer += chunk.toString('latin1');
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const linha = buffer.slice(0, i).replace(/\r$/, '');
      buffer = buffer.slice(i + 1);
      const m = /^(\d{3})(?:([ -])(.*))?$/.exec(linha);
      if (!m) {
        erroSocket = Object.assign(new Error('protocolo'), { codigoInterno: 'PROTOCOLO' });
        espera?.reject(erroSocket);
        espera = null;
        return;
      }
      linhasAtuais.push(m[3] ?? '');
      if (m[2] !== '-') {
        const resp = { codigo: Number(m[1]), linhas: linhasAtuais };
        linhasAtuais = [];
        if (espera) {
          const w = espera;
          espera = null;
          w.resolve(resp);
        } else {
          prontas.push(resp);
        }
      }
    }
  };
  const onErr = (err) => {
    if (!erroSocket) erroSocket = err;
    espera?.reject(erroSocket);
    espera = null;
  };
  const anexar = (s) => {
    s.on('data', onData);
    s.on('error', onErr);
  };
  const desanexar = (s) => {
    s.off('data', onData);
    s.off('error', onErr);
  };
  const ler = (novaEtapa) => {
    etapa = novaEtapa;
    if (prontas.length > 0) return Promise.resolve(prontas.shift());
    if (erroSocket) return Promise.reject(erroSocket);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        espera = null;
        reject(Object.assign(new Error('timeout'), { codigoInterno: 'TIMEOUT' }));
      }, timeoutMs);
      espera = {
        resolve: (r) => {
          clearTimeout(t);
          resolve(r);
        },
        reject: (e) => {
          clearTimeout(t);
          reject(e);
        },
      };
    });
  };
  const cmd = async (texto, novaEtapa, aceitos) => {
    etapa = novaEtapa;
    socket.write(`${texto}\r\n`);
    const r = await ler(novaEtapa);
    if (!aceitos.includes(r.codigo)) {
      throw Object.assign(new Error(`SMTP ${novaEtapa}: ${r.codigo}`), { codigoSmtp: r.codigo, etapa: novaEtapa });
    }
    return r;
  };
  const lerExt = (r) => {
    const ext = new Set();
    const auth = new Set();
    for (const l of r.linhas.slice(1)) {
      const p = l.trim().toUpperCase().split(/[\s=]+/);
      if (p[0]) ext.add(p[0]);
      if (p[0] === 'AUTH') for (const m of p.slice(1)) auth.add(m);
    }
    return { ext, auth };
  };

  try {
    if (cfg.tls === 'tls') {
      etapa = 'tls';
      socket = tls.connect({ host: cfg.host, port: cfg.porta, servername: cfg.host, ...(cfg.tlsOpcoes ?? {}) });
      await esperarEvento(socket, 'secureConnect');
    } else {
      etapa = 'conexao';
      socket = net.connect({ host: cfg.host, port: cfg.porta });
      await esperarEvento(socket, 'connect');
    }
    anexar(socket);
    const saud = await ler('saudacao');
    if (saud.codigo !== 220) throw Object.assign(new Error('saudacao'), { codigoSmtp: saud.codigo, etapa: 'saudacao' });
    let info = lerExt(await cmd('EHLO macuxifdv.local', 'ehlo', [250]));
    if (cfg.tls === 'starttls') {
      if (!info.ext.has('STARTTLS')) {
        throw Object.assign(new Error('sem STARTTLS'), { etapa: 'starttls', codigoInterno: 'TLS' });
      }
      await cmd('STARTTLS', 'starttls', [220]);
      desanexar(socket);
      etapa = 'tls';
      const seguro = tls.connect({ socket, servername: cfg.host, ...(cfg.tlsOpcoes ?? {}) });
      await esperarEvento(seguro, 'secureConnect');
      socket = seguro;
      anexar(socket);
      info = lerExt(await cmd('EHLO macuxifdv.local', 'ehlo', [250]));
    }
    if (cfg.usuario && cfg.senha) {
      if (info.auth.has('PLAIN')) {
        const tok = Buffer.from(`\u0000${cfg.usuario}\u0000${cfg.senha}`, 'utf8').toString('base64');
        await cmd(`AUTH PLAIN ${tok}`, 'auth', [235]);
      } else if (info.auth.has('LOGIN')) {
        await cmd('AUTH LOGIN', 'auth', [334]);
        await cmd(Buffer.from(cfg.usuario, 'utf8').toString('base64'), 'auth', [334]);
        await cmd(Buffer.from(cfg.senha, 'utf8').toString('base64'), 'auth', [235]);
      } else {
        throw Object.assign(new Error('sem AUTH'), { etapa: 'auth', codigoInterno: 'AUTH' });
      }
    }
    if (envio) {
      await cmd(`MAIL FROM:<${envio.de}>`, 'mail_from', [250]);
      await cmd(`RCPT TO:<${envio.para}>`, 'rcpt_to', [250, 251]);
      await cmd('DATA', 'data', [354]);
      const dataAgora = new Date();
      const corpo = [
        `From: ${envio.remetenteHeader}`,
        `To: <${envio.para}>`,
        'Subject: =?UTF-8?B?W01hY3V4aSBGRFZdIFRlc3RlIGRlIGVudmlvIFNNVFA=?=',
        `Date: ${dataAgora.toUTCString()}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        `Teste de envio SMTP realizado pelo Macuxi FDV em ${dataAgora.toISOString()}.`,
        '.',
      ].join('\r\n');
      await cmd(corpo, 'corpo', [250]);
    }
    try {
      await cmd('QUIT', 'quit', [221]);
    } catch {
      // ok
    }
    return envio
      ? { ok: true, categoria: 'ok', mensagem: MENSAGEM_SMTP_ACEITA, aceita_pelo_servidor: true, latencia_ms: latencia() }
      : { ok: true, categoria: 'ok', mensagem: 'Conexão TLS e autenticação SMTP validadas com sucesso.', latencia_ms: latencia() };
  } catch (e) {
    const et = e?.etapa ?? etapa;
    const cod = typeof e?.codigoSmtp === 'number' ? e.codigoSmtp : null;
    const suf = cod !== null ? ` (SMTP ${cod})` : '';
    const sysCode = typeof e?.code === 'string' ? e.code : '';
    const ehTls =
      et === 'starttls' ||
      et === 'tls' ||
      e?.codigoInterno === 'TLS' ||
      /^(ERR_TLS|ERR_SSL|CERT_|UNABLE_TO|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH)/.test(sysCode);
    let categoria = 'rede_porta';
    let mensagem = 'Não foi possível conectar ao servidor SMTP na porta informada.';
    if (et === 'auth' || e?.codigoInterno === 'AUTH') {
      categoria = 'autenticacao';
      mensagem = `Autenticação SMTP recusada pelo servidor${suf}. Confira usuário e senha.`;
    } else if (ehTls) {
      categoria = 'tls';
      mensagem = `Falha na negociação TLS/STARTTLS com o servidor SMTP${suf}.`;
    } else if (envio && et === 'mail_from' && cod !== null && cod >= 500 && cod < 600) {
      categoria = 'remetente_rejeitado';
      mensagem = `O servidor SMTP rejeitou o endereço de remetente informado${suf}.`;
    } else if (envio && et === 'rcpt_to' && cod !== null && cod >= 500 && cod < 600) {
      categoria = 'destinatario_rejeitado';
      mensagem = `O servidor SMTP rejeitou o endereço de destinatário informado${suf}.`;
    } else if (e?.codigoInterno === 'TIMEOUT') {
      categoria = 'rede_porta';
      mensagem = 'Tempo esgotado ao conectar ao servidor SMTP.';
    }
    return envio
      ? { ok: false, categoria, mensagem, aceita_pelo_servidor: false, latencia_ms: latencia() }
      : { ok: false, categoria, mensagem, latencia_ms: latencia() };
  } finally {
    if (socket) {
      desanexar(socket);
      socket.on('error', () => undefined);
      socket.destroy();
    }
  }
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

function versaoVectorSuficiente(v, minMinor = 8) {
  if (!v) return false;
  const m = /^(\d+)\.(\d+)/.exec(String(v).trim());
  if (!m) return false;
  const maj = Number(m[1]);
  const min = Number(m[2]);
  return maj > 0 || min >= minMinor;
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
  return new Promise((resolve, reject) => {
    const filho = execFileCb(
      comando,
      args,
      {
        cwd: op.cwd,
        env: op.env ? { ...process.env, ...op.env } : process.env,
        timeout: op.timeoutMs ?? 60_000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          err.stdout = stdout;
          err.stderr = stderr;
          reject(err);
          return;
        }
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
    if (op.input !== undefined && filho.stdin) {
      filho.stdin.end(op.input);
    }
  });
}

/**
 * Instancia a máquina de estados e os 7 verbos do `macuxi-fdv-dbctl`.
 * Todas as dependências de IO de host são configuráveis para testes isolados sem Docker.
 */
export function criarControladorDbctl(op = {}) {
  const dirConfig = op.dirConfig ?? process.env.MACUXI_DBCTL_CONFIG_DIR ?? '/etc/macuxi/fdv';
  const caminhoChave = op.caminhoChave ?? process.env.MACUXI_DBCTL_MASTER_KEY ?? '/etc/macuxi/fdv/dbctl-master.key';
  const dirApp = op.dirApp ?? process.env.MACUXI_DIR ?? '/opt/macuxi';
  const dirConfigErp = op.dirConfigErp ?? process.env.MACUXI_ERP_DBCTL_CONFIG_DIR ?? '/etc/macuxi/erp';
  const dirAppErp = op.dirAppErp ?? process.env.MACUXI_ERP_DIR ?? '/opt/macuxi-erp';
  const caminhoAuditoria = op.caminhoAuditoria ?? process.env.MACUXI_DBCTL_AUDIT_LOG ?? '/var/log/macuxi-fdv-dbctl/auditoria.jsonl';
  const caminhoLock = op.caminhoLock ?? process.env.MACUXI_DBCTL_LOCK ?? '/var/lock/macuxi-producao-vm.lock';
  const dirTmpBase = op.dirTmpBase ?? process.env.MACUXI_DBCTL_TMP_DIR ?? '/run/macuxi-fdv-dbctl/tmp';
  const caminhoSqlGrants = op.caminhoSqlGrants !== undefined ? op.caminhoSqlGrants : resolverSqlGrantsPadrao();
  const minVectorMinor = typeof op.minVectorMinor === 'number' && Number.isInteger(op.minVectorMinor) ? op.minVectorMinor : 8;
  const exigirVector = op.exigirVector !== undefined ? Boolean(op.exigirVector) : process.env.MACUXI_EXIGIR_VECTOR === '1';
  const conferirRota = op.conferirRota ?? process.env.MACUXI_CONFERIR_ROTA !== '0';
  const timeoutSaudeMs = op.timeoutSaudeMs ?? Number(process.env.MACUXI_DBCTL_TIMEOUT_SAUDE_MS || 90_000);
  const intervaloSaudeMs = op.intervaloSaudeMs ?? 2_000;
  const relogio = op.relogio ?? (() => new Date());
  const executar = op.executar ?? executarComandoPadrao;
  const portaApiHost = String(op.portaApiHost ?? process.env.MACUXI_API_PORTA_HOST ?? '8100').trim() || '8100';
  const sondarSaude = op.sondarSaude ?? (async () => {
    const res = await executar('curl', ['-fsS', '-m', '5', `http://127.0.0.1:${portaApiHost}/v1/saude`], { timeoutMs: 7_000 });
    const json = JSON.parse(res.stdout);
    const modoOk = json?.modo === 'primeira_configuracao' && json?.ok === true;
    const bancoOk = json?.banco === 'ok' || json?.dependencias?.banco === 'ok';
    return { ok: bancoOk || modoOk, versao: typeof json?.versao === 'string' ? json.versao : null };
  });

  const caminhoCofre = path.join(dirConfig, 'banco-gerenciado.env.enc');
  const caminhoMeta = path.join(dirConfig, 'banco-gerenciado.meta.json');
  const caminhoCaConfig = path.join(dirConfig, 'dbaas-ca.pem');
  const caminhoUltimaVirada = path.join(dirConfig, 'ultima-virada.json');
  const dirAnterior = path.join(dirConfig, 'banco-anterior');
  const caminhoEmailCofre = path.join(dirConfig, 'email-gerenciado.env.enc');
  const caminhoEmailMeta = path.join(dirConfig, 'email-gerenciado.meta.json');
  const dirEmailAnterior = path.join(dirConfig, 'email-anterior');
  const caminhoSetupConcluido = path.join(dirConfig, 'setup-concluido.json');
  const caminhoSetupToken = path.join(dirConfig, 'setup-token.json');
  const operacoes = new Map();
  let travaInternaAtiva = false;
  let operacaoVmEmAndamento = false;
  let ultimaViradaMemoria = null;

  const agoraIso = () => relogio().toISOString();

  function normalizarUltimaVirada(bruto) {
    if (!bruto || typeof bruto !== 'object') return null;
    const tipo = bruto.tipo === 'ativar' || bruto.tipo === 'reverter' ? bruto.tipo : null;
    const resultado =
      bruto.resultado === 'ok' || bruto.resultado === 'rollback_executado' || bruto.resultado === 'falhou'
        ? bruto.resultado
        : null;
    const host = typeof bruto.host === 'string' && bruto.host.trim() ? bruto.host.trim() : null;
    const porta = Number(bruto.porta);
    const banco = typeof bruto.banco === 'string' && bruto.banco.trim() ? bruto.banco.trim() : null;
    const concluidaEmUtc =
      typeof bruto.concluida_em_utc === 'string' && bruto.concluida_em_utc.trim() ? bruto.concluida_em_utc.trim() : null;
    if (!tipo || !resultado || !host || !Number.isInteger(porta) || porta <= 0 || !banco || !concluidaEmUtc) {
      return null;
    }
    const motivo = typeof bruto.motivo === 'string' && bruto.motivo.trim() ? redigirSegredos(bruto.motivo.trim()) : null;
    return {
      tipo,
      resultado,
      host,
      porta,
      banco,
      motivo,
      concluida_em_utc: concluidaEmUtc,
    };
  }

  function registrarUltimaVirada(registro, segredos = []) {
    const motivoLimpo =
      typeof registro.motivo === 'string' && registro.motivo.trim()
        ? redigirSegredos(registro.motivo.trim(), segredos)
        : null;
    const normalizado = normalizarUltimaVirada({
      ...registro,
      motivo: motivoLimpo,
    });
    if (!normalizado) return null;
    ultimaViradaMemoria = normalizado;
    try {
      mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
      gravarAtomico(caminhoUltimaVirada, JSON.stringify(normalizado, null, 2), 0o640);
    } catch {
      // mantém em memória mesmo se o diretório de config não for gravável
    }
    return normalizado;
  }

  function lerUltimaVirada() {
    if (ultimaViradaMemoria) {
      return { ...ultimaViradaMemoria };
    }
    if (!existsSync(caminhoUltimaVirada)) return null;
    try {
      const bruto = JSON.parse(readFileSync(caminhoUltimaVirada, 'utf8'));
      const normalizado = normalizarUltimaVirada(bruto);
      if (normalizado) ultimaViradaMemoria = normalizado;
      return normalizado ? { ...normalizado } : null;
    } catch {
      return null;
    }
  }

  function verificarLockExternoEmAndamento() {
    if (!existsSync(caminhoLock)) return false;
    try {
      const st = statSync(caminhoLock, { bigint: true });
      const ino = st.ino.toString();
      const locks = readFileSync('/proc/locks', 'utf8');
      const re = new RegExp(`\\bFLOCK\\s+\\S+\\s+WRITE\\s+\\d+\\s+[0-9a-f]+:[0-9a-f]+:${ino}\\b`);
      return re.test(locks);
    } catch {
      return false;
    }
  }

  function operacaoVmEmAndamentoAtiva() {
    return Boolean(travaInternaAtiva || operacaoVmEmAndamento || verificarLockExternoEmAndamento());
  }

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
    operacaoVmEmAndamento = true;
    try {
      return await fn();
    } finally {
      try {
        if (liberarTrava) await liberarTrava();
      } finally {
        operacaoVmEmAndamento = false;
        travaInternaAtiva = false;
      }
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
    const alvoBruto = String(host ?? '').trim();
    let ips = [];
    if (net.isIP(alvoBruto) !== 0) {
      ips = [alvoBruto];
    } else {
      try {
        const resolvidos = await dns.lookup(alvoBruto, { all: true });
        ips = resolvidos.map((r) => r.address).filter(Boolean);
      } catch {
        throw new ErroControlador('HOST_BLOQUEADO', 'Não foi possível resolver o endereço DNS do servidor PostgreSQL informado.');
      }
      if (ips.length === 0) {
        throw new ErroControlador('HOST_BLOQUEADO', 'O nome do servidor PostgreSQL não retornou nenhum endereço IP.');
      }
    }
    let devPrincipal = null;
    for (const ip of ips) {
      if (
        ip === '::1' ||
        ip === '::' ||
        ip.startsWith('fe80:') ||
        /^127\./.test(ip) ||
        /^0\./.test(ip) ||
        /^169\.254\./.test(ip)
      ) {
        throw new ErroControlador('HOST_BLOQUEADO', 'O endereço resolvido do servidor PostgreSQL aponta para loopback ou metadata.');
      }
      const r = await executar('ip', ['-o', 'route', 'get', ip], { timeoutMs: 5_000 });
      const m = /\bdev\s+([^\s]+)/.exec(r.stdout);
      const dev = m?.[1] ?? null;
      if (!dev) throw new ErroControlador('HOST_BLOQUEADO', 'A VM não possui rota de rede até o servidor PostgreSQL informado.');
      if (/^(docker|br-|veth|lo)/.test(dev)) {
        throw new ErroControlador('HOST_BLOQUEADO', `A rota até o banco passa pela interface proibida ${dev} (Docker/loopback).`);
      }
      devPrincipal ??= dev;
    }
    return devPrincipal;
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
    if (!versaoVectorSuficiente(diag.vector_versao, minVectorMinor)) {
      const aviso = `Extensão pgvector >= 0.${minVectorMinor} indisponível no destino (encontrado: ${diag.vector_versao ?? 'ausente'}).`;
      if (exigirVector) {
        throw new ErroControlador('VECTOR_INDISPONIVEL', aviso);
      }
      diag.vector_aviso = `${aviso} Instalação liberada com aviso (defina MACUXI_EXIGIR_VECTOR=1 para exigir).`;
    } else {
      diag.vector_aviso = null;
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

  async function confirmarWorkerRodandoCompose() {
    if (op.confirmarWorkerRodando) {
      return Boolean(await op.confirmarWorkerRodando());
    }
    if (op.retomarWorker) {
      return true;
    }
    const res = await executar(
      'docker',
      ['compose', '--env-file', '.env', '--env-file', 'imagens.env', 'ps', '--status', 'running', '--services', 'worker'],
      { cwd: dirApp, timeoutMs: 15_000 },
    );
    const servicos = String(res.stdout ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return servicos.includes('worker');
  }

  async function retomarWorkerCompose() {
    if (op.retomarWorker) {
      await op.retomarWorker();
    } else {
      await executar('docker', ['compose', '--env-file', '.env', '--env-file', 'imagens.env', 'start', 'worker'], {
        cwd: dirApp,
        timeoutMs: 30_000,
      });
    }
    const rodando = await confirmarWorkerRodandoCompose();
    if (!rodando) {
      throw new ErroControlador(
        'WORKER_NAO_RETOMADO',
        'O serviço worker não retornou ao estado running após a tentativa de retomada.',
      );
    }
  }

  async function tentarRetomarWorkerSeguro(progresso, segredosParaRedigir = []) {
    try {
      await retomarWorkerCompose();
      progresso.worker_retomado = true;
      progresso.erro_worker = null;
      return { ok: true, erro: null };
    } catch (errWorker) {
      const msgWorker = redigirSegredos(
        errWorker instanceof Error ? errWorker.message : String(errWorker),
        segredosParaRedigir,
      );
      progresso.worker_retomado = false;
      progresso.erro_worker = msgWorker;
      return { ok: false, erro: msgWorker };
    }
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
   * Lê as credenciais obrigatórias dos papéis de aplicação da VM (`.env` e `portal.env`).
   * Nunca engole falta de senha: falha fechada com `CONFIG_VM_INCOMPLETA` (BD-02).
   */
  function lerCredenciaisPapeisVm() {
    const envVm = lerEnvSimples(path.join(dirApp, '.env'));
    const portalVm = lerEnvSimples(path.join(dirApp, 'portal.env'));
    const faltando = [];
    if (!envVm.MACUXI_PG_APP_SENHA) faltando.push('MACUXI_PG_APP_SENHA (.env)');
    if (!envVm.MACUXI_PG_WORKER_SENHA) faltando.push('MACUXI_PG_WORKER_SENHA (.env)');
    if (!portalVm.MACUXI_PG_PORTAL_SENHA) faltando.push('MACUXI_PG_PORTAL_SENHA (portal.env)');
    if (faltando.length > 0) {
      throw new ErroControlador(
        'CONFIG_VM_INCOMPLETA',
        `Credenciais de papéis da VM ausentes para configurar e validar o banco destino: ${faltando.join(', ')}.`,
      );
    }
    return {
      appSenha: envVm.MACUXI_PG_APP_SENHA,
      workerSenha: envVm.MACUXI_PG_WORKER_SENHA,
      portalSenha: portalVm.MACUXI_PG_PORTAL_SENHA,
      segredos: [envVm.MACUXI_PG_APP_SENHA, envVm.MACUXI_PG_WORKER_SENHA, portalVm.MACUXI_PG_PORTAL_SENHA],
    };
  }

  /**
   * Garante de forma idempotente no banco alvo do destino:
   * 1) banco criado se faltar (com fallback `-d postgres` → `-d <banco>` → `-d template1`);
   * 2) extensão `vector` instalada;
   * 3) papel `macuxi_manutencao` concedido ao `destino.admin_usuario` com `WITH INHERIT TRUE`.
   */
  async function garantirBancoEExtensao(
    destino,
    envDestino,
    contextoDestino,
    bancoManutencaoConhecido = null,
    bancoAlvo = destino.banco,
  ) {
    const { res: existe, bancoManutencao } = await executarPsqlComFallbackManutencao(
      destino,
      `select 1 from pg_database where datname = '${bancoAlvo}'`,
      { env: envDestino, timeoutMs: 15_000 },
      {
        flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At'],
        bancoPreferido: bancoManutencaoConhecido,
        contexto: contextoDestino,
      },
    );
    let bancoCriado = false;
    if (!existe.stdout.trim()) {
      const bancoCriacao = bancoManutencao === bancoAlvo ? 'template1' : bancoManutencao;
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoCriacao, '-c', `create database "${bancoAlvo}"`],
        { env: envDestino, timeoutMs: 30_000 },
        contextoDestino,
      );
      bancoCriado = true;
    }
    let vectorAviso = null;
    try {
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoAlvo, '-c', 'create extension if not exists vector'],
        { env: envDestino, timeoutMs: 30_000 },
        contextoDestino,
      );
    } catch (e) {
      if (exigirVector) throw e;
      vectorAviso =
        'Extensão pgvector não pôde ser habilitada no banco destino; prosseguindo sem bloqueio (defina MACUXI_EXIGIR_VECTOR=1 para exigir).';
    }
    const sqlManutencao = [
      "do $$ begin if not exists (select 1 from pg_roles where rolname = 'macuxi_manutencao') then create role macuxi_manutencao nologin; end if; end $$;",
      `grant macuxi_manutencao to "${destino.admin_usuario}" with inherit true;`,
    ].join(' ');
    await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoAlvo, '-c', sqlManutencao],
      { env: envDestino, timeoutMs: 15_000 },
      contextoDestino,
    );
    return { bancoCriado, bancoManutencao, vectorAviso };
  }

  /** Garante extensões auxiliares tolerantes no banco alvo do destino. */
  async function garantirExtensoesAuxiliares(bancoAlvo, envDestino, contextoDestino) {
    for (const ext of ['pgcrypto', 'pg_trgm', 'unaccent']) {
      try {
        await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoAlvo, '-c', `create extension if not exists ${ext}`],
          { env: envDestino, timeoutMs: 15_000 },
          contextoDestino,
        );
      } catch {
        // Tolerante: extensão opcional já pode existir ou não ser necessária no destino
      }
    }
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

  /**
   * Executa a rotina oficial e idempotente de reaplicação de GRANTs pós-restore (PR #1258 / BD-02):
   * - Preferencialmente via `psql -X -v ON_ERROR_STOP=1 -f db/sql/reaplicar-grants-pos-restore.sql`;
   * - Fallback na VM via `docker compose ... banco reaplicar-grants` quando o `.sql` não estiver no host.
   */
  async function reaplicarGrantsPosRestoreDestino(destino, envDestino, contextoDestino, bancoAlvo = destino.banco) {
    if (op.reaplicarGrantsDestino) {
      await op.reaplicarGrantsDestino(destino, bancoAlvo);
      return;
    }
    if (caminhoSqlGrants && existsSync(caminhoSqlGrants)) {
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoAlvo, '-f', caminhoSqlGrants],
        { env: envDestino, timeoutMs: 120_000 },
        contextoDestino,
      );
      return;
    }
    try {
      await executar(
        'docker',
        [
          'compose', '--env-file', '.env', '--env-file', 'imagens.env', '--profile', 'ferramentas',
          'run', '--rm', '--no-deps', '-T',
          '-e', `MACUXI_PG_HOST=${destino.host}`,
          '-e', `MACUXI_PG_PORTA=${destino.porta}`,
          '-e', `MACUXI_PG_BANCO=${bancoAlvo}`,
          '-e', `MACUXI_PG_ADMIN_USUARIO=${destino.admin_usuario}`,
          '-e', 'MACUXI_PG_ADMIN_SENHA',
          'banco', 'reaplicar-grants',
        ],
        { cwd: dirApp, env: { MACUXI_PG_ADMIN_SENHA: destino.admin_senha }, timeoutMs: 120_000 },
      );
    } catch (err) {
      if (err instanceof ErroControlador) throw err;
      if (err?.code === 'ENOENT') {
        throw new ErroControlador('DOCKER_AUSENTE', 'Docker Compose e arquivo SQL de GRANTs ausentes para reaplicar privilégios pós-restore.');
      }
      const diag = diagnosticarErroPg(err, { ...contextoDestino, binario: 'docker' });
      throw new ErroControlador(diag.codigo, diag.mensagem);
    }
  }

  /**
   * Aplica migrações/papéis SCRAM e SEMPRE executa a rotina oficial de GRANTs pós-restore no destino (BD-02).
   * Exige credenciais válidas dos 3 papéis obrigatórios (sem `exigirSenhas: false`).
   */
  async function aplicarMigracoesDestino(destino, envDestino, contextoDestino, { bancoAlvo = destino.banco } = {}) {
    lerCredenciaisPapeisVm();
    if (op.aplicarMigracoesDestino) {
      await op.aplicarMigracoesDestino(destino, bancoAlvo);
    } else {
      try {
        await executar(
          'docker',
          [
            'compose', '--env-file', '.env', '--env-file', 'imagens.env', '--profile', 'ferramentas',
            'run', '--rm', '--no-deps', '-T',
            '-e', `MACUXI_PG_HOST=${destino.host}`,
            '-e', `MACUXI_PG_PORTA=${destino.porta}`,
            '-e', `MACUXI_PG_BANCO=${bancoAlvo}`,
            '-e', `MACUXI_PG_ADMIN_USUARIO=${destino.admin_usuario}`,
            '-e', 'MACUXI_PG_ADMIN_SENHA',
            'banco', 'migrar', 'up',
          ],
          { cwd: dirApp, env: { MACUXI_PG_ADMIN_SENHA: destino.admin_senha }, timeoutMs: 180_000 },
        );
      } catch (err) {
        if (err instanceof ErroControlador) throw err;
        if (err?.code === 'ENOENT') {
          throw new ErroControlador('DOCKER_AUSENTE', 'Docker Compose não encontrado na VM para aplicar as migrações no banco destino.');
        }
        const diag = diagnosticarErroPg(err, { ...contextoDestino, binario: 'docker' });
        throw new ErroControlador(diag.codigo, diag.mensagem);
      }
    }
    await reaplicarGrantsPosRestoreDestino(destino, envDestino, contextoDestino, bancoAlvo);
    return true;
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

  /** Resolve um banco de manutenção distinto de `bancoExcluido` para operações DDL de staging/rename (BD-03). */
  async function resolverBancoManutencaoExterno(bancoExcluido, bancoPreferido, envDestino, contextoDestino) {
    const candidatos = [];
    for (const nome of [bancoPreferido, 'postgres', 'template1']) {
      if (typeof nome === 'string' && nome.trim() && nome.trim() !== bancoExcluido && !candidatos.includes(nome.trim())) {
        candidatos.push(nome.trim());
      }
    }
    for (const bancoAtual of candidatos) {
      try {
        await executar('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAtual, '-c', 'select 1'], {
          env: envDestino,
          timeoutMs: 10_000,
        });
        return bancoAtual;
      } catch (err) {
        if (erroBancoNaoExiste(err, bancoAtual)) continue;
        const diag = diagnosticarErroPg(err, { ...contextoDestino, binario: 'psql' });
        throw new ErroControlador(diag.codigo, diag.mensagem);
      }
    }
    return null;
  }

  /** Encerra conexões ativas e remove banco temporário de staging/backup (tolerante a erro). */
  async function limparBancoTemporario(nomeBancoTmp, bancoManutencao, envDestino) {
    if (!nomeBancoTmp || !bancoManutencao || nomeBancoTmp === bancoManutencao) return;
    try {
      await executar(
        'psql',
        [
          '-X', '-At', '-d', bancoManutencao,
          '-c', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${nomeBancoTmp}' and pid <> pg_backend_pid()`,
        ],
        { env: envDestino, timeoutMs: 15_000 },
      );
    } catch {
      // tolerante na limpeza
    }
    try {
      await executar(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoManutencao, '-c', `drop database if exists "${nomeBancoTmp}"`],
        { env: envDestino, timeoutMs: 30_000 },
      );
    } catch {
      // tolerante na limpeza
    }
  }

  /**
   * Promove atomicamente `<nomeStaging>` para `<bancoDestino>` usando backup temporário + rollback em caso de erro (BD-03).
   */
  async function promoverStagingParaDestino(bancoDestino, nomeStaging, bancoManutencao, envDestino, contextoDestino) {
    const nomeBackup = montarNomeBancoTemporario(bancoDestino, 'old');
    await executarPg(
      'psql',
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoManutencao,
        '-c', `select pg_terminate_backend(pid) from pg_stat_activity where datname in ('${bancoDestino}', '${nomeStaging}') and pid <> pg_backend_pid()`,
      ],
      { env: envDestino, timeoutMs: 15_000 },
      contextoDestino,
    );
    await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoManutencao, '-c', `alter database "${bancoDestino}" rename to "${nomeBackup}"`],
      { env: envDestino, timeoutMs: 30_000 },
      contextoDestino,
    );
    try {
      await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoManutencao, '-c', `alter database "${nomeStaging}" rename to "${bancoDestino}"`],
        { env: envDestino, timeoutMs: 30_000 },
        contextoDestino,
      );
    } catch (errPromover) {
      // Reverte imediatamente o nome original para manter o destino intacto
      await executar(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-d', bancoManutencao, '-c', `alter database "${nomeBackup}" rename to "${bancoDestino}"`],
        { env: envDestino, timeoutMs: 30_000 },
      ).catch(() => {});
      throw errPromover;
    }
    await limparBancoTemporario(nomeBackup, bancoManutencao, envDestino);
  }

  /**
   * Consulta `information_schema.tables` para as 6 tabelas reais do FDV (incluindo `core.produto`,
   * nunca `catalogo.produto`) e valida via `validarIntegridadeSchemaFdv`.
   * Lança `SCHEMA_INCONSISTENTE` se migrações estiverem aplicadas mas alguma tabela obrigatória faltar.
   */
  async function verificarIntegridadeSchemaDestino(envDestino, contextoDestino, bancoAlvo) {
    const infoRes = await executarPg(
      'psql',
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo,
        '-c', "select table_schema || '.' || table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('plataforma','core','vendedor') order by 1",
      ],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const bruto = infoRes.stdout.trim();
    let tabelasPresentes;
    if (bruto === '0') {
      // Compatibilidade com mocks legados que retornam '0' para queries não interceptadas
      tabelasPresentes = [];
      for (const tab of TABELAS_CONFERENCIA_FDV) {
        const reg = await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo, '-c', `select coalesce(to_regclass('${tab}')::text, '')`],
          { env: envDestino, timeoutMs: 10_000 },
          contextoDestino,
        );
        if (reg.stdout.trim()) tabelasPresentes.push(tab);
      }
    } else {
      tabelasPresentes = bruto
        .split(/\r?\n/)
        .map((l) => l.trim().toLowerCase())
        .filter((l) => /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(l));
    }

    const migRes = await executarPg(
      'psql',
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo,
        '-c', 'select nome from public.macuxi_migracao order by aplicada_em desc, nome desc',
      ],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const migracoesAplicadas = migRes.stdout
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const integridade = validarIntegridadeSchemaFdv(tabelasPresentes, migracoesAplicadas);
    if (!integridade.ok) {
      throw new ErroControlador('SCHEMA_INCONSISTENTE', integridade.mensagem, {
        tabelas_ausentes: integridade.tabelas_ausentes,
        migracoes_aplicadas: integridade.migracoes_aplicadas,
      });
    }
    return integridade;
  }

  /**
   * Prepara um banco zerado no destino: cria banco, tenta instalar vector (com aviso se opcional),
   * aplica migrações/papéis + GRANTs oficiais, valida integridade real (`core.produto` via `information_schema.tables`)
   * e copia superadmins ativos (exceto no modo `primeira_instalacao`, onde não existe banco de origem).
   */
  async function executarPreparoLimpo(destino, dirTmp, bancoManutencaoConhecido = null, opcoesLimpo = {}) {
    if (op.executarPreparoLimpo) return op.executarPreparoLimpo(destino, dirTmp, bancoManutencaoConhecido, opcoesLimpo);
    const primeiraInstalacao = Boolean(opcoesLimpo?.primeiraInstalacao);
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);
    const { bancoCriado, vectorAviso } = await garantirBancoEExtensao(destino, envDestino, contextoDestino, bancoManutencaoConhecido);
    await aplicarMigracoesDestino(destino, envDestino, contextoDestino, { bancoAlvo: destino.banco });
    await verificarIntegridadeSchemaDestino(envDestino, contextoDestino, destino.banco);
    if (primeiraInstalacao) {
      return { bancoCriado, superadminsCopiados: 0, vectorAviso };
    }
    const { copiados } = await copiarSuperAdminsParaDestino(destino, dirTmp, envDestino, contextoDestino);
    return { bancoCriado, superadminsCopiados: copiados, vectorAviso };
  }

  /**
   * Executa dump/restore completo com proteção `--single-transaction` (BD-03) e reaplicação oficial de GRANTs (BD-02).
   * Quando o banco destino já existe e o admin possui `CREATEDB`, restaura e valida em banco staging temporário
   * antes de promover atomicamente para `destino.banco`, garantindo que interrupções jamais mutilem o destino.
   */
  async function executarCopiaDados(destino, dirTmp, opcoes = null, aoProgressoArg = null) {
    const opts =
      typeof opcoes === 'string'
        ? { bancoManutencao: opcoes, bancoOrigem: null, aoProgresso: aoProgressoArg }
        : (opcoes ?? {});
    const bancoManutencaoConhecido = opts.bancoManutencao ?? null;
    const bancoOrigemOverride = opts.bancoOrigem ?? null;
    const podeCriarBanco = opts.createdb !== false;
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
    // Falha rápido se credenciais obrigatórias dos papéis estiverem ausentes (BD-02)
    lerCredenciaisPapeisVm();

    const arquivoDump = path.join(dirTmp, 'macuxi-origem.dump');
    const arquivoLista = path.join(dirTmp, 'restore.list');
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);

    // Verifica se o banco destino já existe e decide entre staging atômico ou criação direta (BD-03)
    notificarProgresso(45, 'Passo 1/4 · Preparando extensões e papéis no destino…');
    const { res: existeRes, bancoManutencao } = await executarPsqlComFallbackManutencao(
      destino,
      `select 1 from pg_database where datname = '${destino.banco}'`,
      { env: envDestino, timeoutMs: 15_000 },
      {
        flags: ['-X', '-v', 'ON_ERROR_STOP=1', '-At'],
        bancoPreferido: bancoManutencaoConhecido,
        contexto: contextoDestino,
      },
    );
    const destinoJaExiste = Boolean(existeRes.stdout.trim());

    let bancoManutencaoExterno = null;
    let usarStaging = false;
    let nomeStaging = null;
    if (destinoJaExiste && podeCriarBanco) {
      bancoManutencaoExterno = await resolverBancoManutencaoExterno(
        destino.banco,
        bancoManutencao,
        envDestino,
        contextoDestino,
      );
      if (bancoManutencaoExterno) {
        usarStaging = true;
        nomeStaging = montarNomeBancoTemporario(destino.banco, 'stg');
      }
    }

    const bancoAlvo = usarStaging ? nomeStaging : destino.banco;
    let bancoCriado = false;
    let stagingPromovido = false;

    try {
      const resBanco = await garantirBancoEExtensao(
        destino,
        envDestino,
        contextoDestino,
        usarStaging ? bancoManutencaoExterno : bancoManutencao,
        bancoAlvo,
      );
      bancoCriado = !destinoJaExiste && resBanco.bancoCriado;
      await garantirExtensoesAuxiliares(bancoAlvo, envDestino, contextoDestino);

      // Passo 2/4: pg_dump --no-owner --no-privileges --enable-row-security da origem
      notificarProgresso(55, 'Passo 2/4 · Gerando backup da origem (pg_dump)…');
      const { envOrigem, contextoOrigem } = montarConexaoOrigem(bancoOrigemOverride);
      await garantirManutencaoOrigem(envOrigem, contextoOrigem);
      await executarPg(
        'pg_dump',
        ['--format=custom', '--no-owner', '--no-privileges', '--enable-row-security', '--file', arquivoDump],
        { env: envOrigem, timeoutMs: 600_000 },
        contextoOrigem,
      );

      // Passo 3/4: filtra TOC (sem EXTENSION/EVENT TRIGGER/SCHEMA public) -> pg_restore --single-transaction --use-list
      notificarProgresso(
        68,
        usarStaging
          ? 'Passo 3/4 · Restaurando tabelas em base staging atômica (pg_restore --single-transaction)…'
          : 'Passo 3/4 · Restaurando tabelas no destino (pg_restore --single-transaction)…',
      );
      const listaRes = await executarPg(
        'pg_restore',
        ['--list', arquivoDump],
        { env: envDestino, timeoutMs: 60_000 },
        contextoDestino,
      );
      const tocFiltrado = filtrarTocRestore(listaRes.stdout);
      writeFileSync(arquivoLista, tocFiltrado, { mode: 0o600 });
      const argsRestore = [
        '--use-list',
        arquivoLista,
        '--no-comments',
        ...(destinoJaExiste && !usarStaging ? ['--clean', '--if-exists'] : []),
        '--no-owner',
        '--no-privileges',
        '--exit-on-error',
        '--single-transaction',
        '-d',
        bancoAlvo,
        arquivoDump,
      ];
      await executarPg('pg_restore', argsRestore, { env: envDestino, timeoutMs: 600_000 }, contextoDestino);

      // Passo 4/4: Reaplicar papéis SCRAM, migrações e rotina oficial de GRANTs pós-restore (BD-02)
      notificarProgresso(76, 'Passo 4/4 · Reaplicando papéis SCRAM, migrações e GRANTs pós-restore…');
      await aplicarMigracoesDestino(destino, envDestino, contextoDestino, { bancoAlvo });

      if (usarStaging && nomeStaging && bancoManutencaoExterno) {
        notificarProgresso(78, 'Validando base staging antes da troca atômica do destino…');
        const confStaging = await executarConferenciaPosCopia(destino, dirTmp, {
          bancoOrigem: bancoOrigemOverride,
          bancoAlvo: nomeStaging,
          conferirContagensOrigem: true,
        });
        validarConferenciaPosCopia(confStaging, true);
        await promoverStagingParaDestino(destino.banco, nomeStaging, bancoManutencaoExterno, envDestino, contextoDestino);
        stagingPromovido = true;
      }

      return { bancoCriado, usouStaging: usarStaging };
    } finally {
      if (usarStaging && nomeStaging && !stagingPromovido && bancoManutencaoExterno) {
        await limparBancoTemporario(nomeStaging, bancoManutencaoExterno, envDestino);
      }
    }
  }

  /**
   * Confere existência obrigatória de uma tabela (BD-01: NUNCA converte `to_regclass(...) IS NULL` em `0`)
   * e retorna `{ existe, contagem }`.
   */
  async function contarTabelaObrigatoria(tab, argsBase, env, contexto) {
    const regRes = await executarPg(
      'psql',
      [...argsBase, '-c', `select coalesce(to_regclass('${tab}')::text, '')`],
      { env, timeoutMs: 15_000 },
      contexto,
    );
    const reg = regRes.stdout.trim();
    if (!reg || reg.toLowerCase() === 'null' || reg === '0' || reg === 'f' || reg === 'false') {
      return { existe: false, contagem: 0 };
    }
    const cntRes = await executarPg(
      'psql',
      [...argsBase, '-c', `select count(*) from ${tab}`],
      { env, timeoutMs: 15_000 },
      contexto,
    );
    const contagem = Number.parseInt(cntRes.stdout.trim(), 10);
    if (!Number.isFinite(contagem) || contagem < 0) {
      throw new ErroControlador('CONFERENCIA_FALHOU', `Contagem inválida ao conferir tabela obrigatória ${tab}.`);
    }
    return { existe: true, contagem };
  }

  /** Reconcilia `COUNT(*)` agrupado por `tenant_id` em tabela multi-tenant crítica (BD-01). */
  async function contarPorTenant(tab, argsBase, env, contexto) {
    const res = await executarPg(
      'psql',
      [
        ...argsBase,
        '-F', '|',
        '-c', `select tenant_id::text, count(*)::bigint from ${tab} group by tenant_id order by tenant_id`,
      ],
      { env, timeoutMs: 20_000 },
      contexto,
    );
    const mapa = new Map();
    for (const linha of res.stdout.split(/\r?\n/)) {
      const t = linha.trim();
      if (!t || !t.includes('|')) continue;
      const [tid, qtdStr] = t.split('|');
      const qtd = Number.parseInt(qtdStr, 10);
      if (tid && Number.isFinite(qtd)) mapa.set(tid, qtd);
    }
    return mapa;
  }

  function mapasTenantIguais(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a.entries()) {
      if (b.get(k) !== v) return false;
    }
    return true;
  }

  /** Calcula checksum determinístico em O(1) memória para uma tabela crítica (BD-05). */
  async function checksumTabelaDeterministico(tab, argsBase, env, contexto) {
    const res = await executarPg(
      'psql',
      [
        ...argsBase,
        '-c',
        `select count(*)::text || '|' || coalesce(bit_xor(hashtextextended(to_jsonb(t)::text, 0)), 0)::text from ${tab} t`,
      ],
      { env, timeoutMs: 30_000 },
      contexto,
    );
    return res.stdout.trim();
  }

  /**
   * Executa verificações reais AUTENTICADAS com cada papel (`macuxi_app`, `macuxi_worker`, `macuxi_portal`)
   * e prova isolamento RLS efetivo entre 2 empresas + 0 linhas sem `app.tenant_id` (BD-02).
   */
  async function verificarPapeisAutenticadosERls(destino, envDestino, contextoDestino, bancoAlvo = destino.banco) {
    if (op.verificarPapeisAutenticados) {
      return op.verificarPapeisAutenticados(destino, bancoAlvo);
    }
    const creds = lerCredenciaisPapeisVm();
    const ctxComPapeis = {
      ...contextoDestino,
      segredos: [...(contextoDestino.segredos ?? []), ...creds.segredos],
    };
    const envParaPapel = (papel, senha) => ({
      PGHOST: destino.host,
      PGPORT: String(destino.porta),
      PGUSER: papel,
      PGPASSWORD: senha,
      PGSSLMODE: envDestino.PGSSLMODE,
      PGCONNECT_TIMEOUT: '15',
      ...(envDestino.PGSSLROOTCERT ? { PGSSLROOTCERT: envDestino.PGSSLROOTCERT } : {}),
    });

    // Descobre até 2 tenants reais existentes (preferindo os que possuem registros em core.produto)
    const tenantsRes = await executarPg(
      'psql',
      [
        '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo,
        '-c',
        'select id::text from (select t.id, exists(select 1 from core.produto p where p.tenant_id = t.id) as tem_prod from plataforma.tenant t where t.deleted_at is null) q order by tem_prod desc, id asc limit 2',
      ],
      { env: envDestino, timeoutMs: 15_000 },
      contextoDestino,
    );
    const tenants = tenantsRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((id) => RE_UUID.test(id));

    const envApp = envParaPapel('macuxi_app', creds.appSenha);
    const envWorker = envParaPapel('macuxi_worker', creds.workerSenha);
    const envPortal = envParaPapel('macuxi_portal', creds.portalSenha);

    // (a) + (c.1) macuxi_app SEM app.tenant_id deve retornar 0 linhas em core.produto (sem 42501!)
    const semTenantRes = await executarPg(
      'psql',
      ['-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo, '-c', 'begin; select count(*) from core.produto; commit;'],
      { env: envApp, timeoutMs: 15_000 },
      ctxComPapeis,
    );
    const linhasSemTenant = Number.parseInt(semTenantRes.stdout.trim(), 10);
    if (!Number.isFinite(linhasSemTenant) || linhasSemTenant !== 0) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Isolamento RLS violado: macuxi_app sem app.tenant_id enxergou ${semTenantRes.stdout.trim() || 'valor inválido'} linha(s) em core.produto.`,
      );
    }

    // (a) + (c.2) macuxi_app COM app.tenant_id: isolamento efetivo entre 2 empresas (A não vê B; B não vê A)
    const consultarAppPorTenant = async (tenantId) => {
      const sql = [
        'begin;',
        `do $$ begin perform set_config('app.tenant_id', '${tenantId}', true); end $$;`,
        `select count(*), count(*) filter (where tenant_id::text <> '${tenantId}') from core.produto;`,
        'commit;',
      ].join(' ');
      const res = await executarPg(
        'psql',
        ['-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo, '-c', sql],
        { env: envApp, timeoutMs: 15_000 },
        ctxComPapeis,
      );
      const linha = res.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .pop() ?? '';
      const [totalStr, outrosStr] = linha.split('|');
      const total = Number.parseInt(totalStr, 10);
      const outros = Number.parseInt(outrosStr, 10);
      if (!Number.isFinite(total) || !Number.isFinite(outros)) {
        throw new ErroControlador('CONFERENCIA_FALHOU', 'Resposta inválida ao validar consulta autenticada de macuxi_app em core.produto.');
      }
      if (outros !== 0) {
        throw new ErroControlador(
          'CONFERENCIA_FALHOU',
          `Isolamento RLS violado: macuxi_app com tenant ${tenantId} enxergou ${outros} produto(s) de outra empresa.`,
        );
      }
      return total;
    };

    if (tenants.length >= 2) {
      const [tenantA, tenantB] = tenants;
      const adminCountsRes = await executarPg(
        'psql',
        [
          '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo,
          '-c',
          `select count(*) filter (where tenant_id = '${tenantA}'::uuid), count(*) filter (where tenant_id = '${tenantB}'::uuid) from core.produto`,
        ],
        { env: envDestino, timeoutMs: 15_000 },
        contextoDestino,
      );
      const [espAStr, espBStr] = adminCountsRes.stdout.trim().split('|');
      const espA = Number.parseInt(espAStr, 10);
      const espB = Number.parseInt(espBStr, 10);
      const vistoA = await consultarAppPorTenant(tenantA);
      const vistoB = await consultarAppPorTenant(tenantB);
      if ((Number.isFinite(espA) && vistoA !== espA) || (Number.isFinite(espB) && vistoB !== espB)) {
        throw new ErroControlador(
          'CONFERENCIA_FALHOU',
          `Contagem de core.produto como macuxi_app divergiu do esperado por empresa (A=${vistoA}/${espA}, B=${vistoB}/${espB}).`,
        );
      }
    } else if (tenants.length === 1) {
      const tenantA = tenants[0];
      const tenantSintetico =
        tenantA.toLowerCase() === '00000000-0000-4000-8000-000000000099'
          ? '00000000-0000-4000-8000-000000000098'
          : '00000000-0000-4000-8000-000000000099';
      await consultarAppPorTenant(tenantA);
      const vistoOutro = await consultarAppPorTenant(tenantSintetico);
      if (vistoOutro !== 0) {
        throw new ErroControlador(
          'CONFERENCIA_FALHOU',
          `Isolamento RLS violado: tenant sintético enxergou ${vistoOutro} produto(s) de outra empresa.`,
        );
      }
    } else {
      await consultarAppPorTenant('00000000-0000-4000-8000-000000000001');
    }

    // (b.1) Verificação autenticada como macuxi_worker (consulta representativa de plataforma.evento e tenants_ativos)
    const workerRes = await executarPg(
      'psql',
      [
        '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo,
        '-c', 'select (select count(*) from plataforma.evento), (select count(*) from plataforma.tenants_ativos())',
      ],
      { env: envWorker, timeoutMs: 15_000 },
      ctxComPapeis,
    );
    const workerPartes = workerRes.stdout.trim().split('|');
    if (workerPartes.length < 2 || !Number.isFinite(Number.parseInt(workerPartes[0], 10))) {
      throw new ErroControlador('CONFERENCIA_FALHOU', 'Consulta autenticada como macuxi_worker falhou na conferência pós-cópia.');
    }

    // (b.2) Verificação autenticada como macuxi_portal (consulta representativa via função SECURITY DEFINER sa_*)
    const portalRes = await executarPg(
      'psql',
      [
        '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo,
        '-c', "select count(*) from plataforma.sa_contas_para_login('verificacao-dbctl@macuxi.invalid')",
      ],
      { env: envPortal, timeoutMs: 15_000 },
      ctxComPapeis,
    );
    if (!Number.isFinite(Number.parseInt(portalRes.stdout.trim(), 10))) {
      throw new ErroControlador('CONFERENCIA_FALHOU', 'Consulta autenticada como macuxi_portal falhou na conferência pós-cópia.');
    }

    // Menor privilégio: garante que bloqueios críticos permaneceram revogados pós-restore
    const privRes = await executarPg(
      'psql',
      [
        '-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo,
        '-c',
        "select has_table_privilege('macuxi_app', 'public.macuxi_migracao', 'SELECT'), has_table_privilege('macuxi_app', 'plataforma.super_admin', 'SELECT'), has_table_privilege('macuxi_worker', 'core.produto', 'SELECT'), has_table_privilege('macuxi_portal', 'core.produto', 'SELECT')",
      ],
      { env: envDestino, timeoutMs: 15_000 },
      contextoDestino,
    );
    if (privRes.stdout.trim() !== 'f|f|f|f') {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Privilégios excessivos detectados pós-restore nos papéis de aplicação (${privRes.stdout.trim()}).`,
      );
    }

    return { grantsVerificados: true, rlsIsolamentoOk: true };
  }

  /** Valida todos os critérios obrigatórios da conferência pós-cópia/pós-preparo (BD-01/BD-02/BD-05). */
  function validarConferenciaPosCopia(conf, modoCompleto = true) {
    if (Array.isArray(conf.tabelas_ausentes) && conf.tabelas_ausentes.length > 0) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Tabela(s) obrigatória(s) ausente(s) na conferência: ${conf.tabelas_ausentes.join(', ')}.`,
      );
    }
    if (modoCompleto && conf.divergencias > 0) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Conferência pós-cópia encontrou ${conf.divergencias} tabela(s) com contagem ou checksum divergente.`,
      );
    }
    if (modoCompleto && (conf.divergencias_por_tenant ?? 0) > 0) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Conferência pós-cópia encontrou ${conf.divergencias_por_tenant} tabela(s) multi-tenant com divergência por empresa (tenant_id).`,
      );
    }
    if (modoCompleto && conf.checksums_ok === false) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        'Conferência pós-cópia detectou divergência de checksum determinístico nas tabelas críticas.',
      );
    }
    if (!conf.migracoes_iguais) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        'A última migração aplicada no destino está ausente ou diverge da origem.',
      );
    }
    if (!conf.papeis_ok) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        'Papéis de aplicação (macuxi_app/worker/portal) fora do padrão no destino.',
      );
    }
    if (conf.rls_violacoes > 0) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        `Conferência RLS encontrou ${conf.rls_violacoes} violação(ões) ou divergência de políticas/FORCE RLS no destino.`,
      );
    }
    if (conf.grants_verificados === false || conf.rls_isolamento_ok === false) {
      throw new ErroControlador(
        'CONFERENCIA_FALHOU',
        'Falha na verificação autenticada dos papéis (macuxi_app/worker/portal) ou no teste efetivo de isolamento RLS.',
      );
    }
  }

  /**
   * Etapa 4 do `copiar` e conferência pós-preparo (BD-01, BD-02, BD-05):
   * - existência obrigatória das 6 tabelas (sem mascarar ausente como 0);
   * - contagens totais + reconciliação por `tenant_id` nas 4 tabelas multi-tenant críticas;
   * - checksum determinístico das tabelas críticas;
   * - última migração não-nula e idêntica (proíbe `null === null`);
   * - papéis + políticas/`FORCE RLS` + verificação autenticada de `macuxi_app`, `macuxi_worker` e `macuxi_portal` com isolamento RLS.
   */
  async function executarConferenciaPosCopia(destino, dirTmp, opConf = {}) {
    if (op.executarConferenciaPosCopia) return op.executarConferenciaPosCopia(destino, opConf);
    const conferirContagensOrigem = opConf.conferirContagensOrigem !== false;
    const bancoOrigemOverride = opConf.bancoOrigem ?? null;
    const bancoAlvo = opConf.bancoAlvo ?? destino.banco;
    const { envDestino, contextoDestino } = montarConexaoDestino(destino, dirTmp);

    const tabelasConferidas = [];
    const tabelasAusentes = [];
    let divergenciasPorTenant = 0;
    let checksumsOk = true;
    let migOrigem = null;
    const sqlMig = "select coalesce((select nome from public.macuxi_migracao order by aplicada_em desc, nome desc limit 1), '')";
    const sqlRlsResumo =
      "select count(*) filter (where not c.relrowsecurity or not c.relforcerowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid)), count(*) filter (where c.relrowsecurity and c.relforcerowsecurity), coalesce((select count(*) from pg_policy p join pg_class pc on pc.oid = p.polrelid join pg_namespace pn on pn.oid = pc.relnamespace where pn.nspname not in ('pg_catalog','information_schema','public') and pn.nspname not like 'pg\\_%'), 0) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%'";

    let envOrigem = null;
    let contextoOrigem = null;

    if (conferirContagensOrigem) {
      const orig = montarConexaoOrigem(bancoOrigemOverride);
      envOrigem = orig.envOrigem;
      contextoOrigem = orig.contextoOrigem;
      await garantirManutencaoOrigem(envOrigem, contextoOrigem);

      for (const tab of TABELAS_CONFERENCIA_FDV) {
        const [origInfo, destInfo] = await Promise.all([
          contarTabelaObrigatoria(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At'], envOrigem, contextoOrigem),
          contarTabelaObrigatoria(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo], envDestino, contextoDestino),
        ]);
        if (!origInfo.existe) tabelasAusentes.push(`origem:${tab}`);
        if (!destInfo.existe) tabelasAusentes.push(`destino:${tab}`);

        let tabelaIgual = origInfo.existe && destInfo.existe && origInfo.contagem === destInfo.contagem;
        if (origInfo.existe && destInfo.existe) {
          if (TABELAS_CONFERENCIA_TENANT_FDV.includes(tab)) {
            const [porTenantOrigem, porTenantDest] = await Promise.all([
              contarPorTenant(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At'], envOrigem, contextoOrigem),
              contarPorTenant(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo], envDestino, contextoDestino),
            ]);
            if (!mapasTenantIguais(porTenantOrigem, porTenantDest)) {
              divergenciasPorTenant += 1;
              tabelaIgual = false;
            }
          }
          const [hashOrigem, hashDest] = await Promise.all([
            checksumTabelaDeterministico(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At'], envOrigem, contextoOrigem),
            checksumTabelaDeterministico(tab, ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo], envDestino, contextoDestino),
          ]);
          if (!hashOrigem || !hashDest || hashOrigem !== hashDest) {
            checksumsOk = false;
            tabelaIgual = false;
          }
        }
        tabelasConferidas.push({
          tabela: tab,
          origem: origInfo.contagem,
          destino: destInfo.contagem,
          igual: tabelaIgual,
        });
      }

      const mo = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sqlMig],
        { env: envOrigem, timeoutMs: 10_000 },
        contextoOrigem,
      );
      migOrigem = mo.stdout.trim() || null;
    } else {
      // Mesmo no modo `preparar superadmin`, exige existência obrigatória das 6 tabelas no destino (BD-01)
      for (const tab of TABELAS_CONFERENCIA_FDV) {
        const destInfo = await contarTabelaObrigatoria(
          tab,
          ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo],
          envDestino,
          contextoDestino,
        );
        if (!destInfo.existe) tabelasAusentes.push(`destino:${tab}`);
      }
    }

    const divergencias = tabelasConferidas.filter((t) => !t.igual).length;

    const md = await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo, '-c', sqlMig],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const migDestino = md.stdout.trim() || null;
    // BD-05: proibido `migOrigem === null && migDestino === null` dar `migracoes_iguais: true`
    const migracoesIguais = conferirContagensOrigem
      ? Boolean(migOrigem && migDestino && migOrigem === migDestino)
      : Boolean(migDestino);

    const papeisRes = await executarPg(
      'psql',
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo,
        '-c', "select rolname, rolcanlogin, rolsuper, rolbypassrls, pg_has_role(rolname, 'macuxi_manutencao', 'MEMBER') from pg_roles where rolname in ('macuxi_app','macuxi_portal','macuxi_worker') order by 1",
      ],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const papeisOk = papeisRes.stdout.trim() === 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f';

    const rlsDestRes = await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', bancoAlvo, '-c', sqlRlsResumo],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const rlsDestPartes = rlsDestRes.stdout.trim().split('|');
    let rlsViolacoes = Number.parseInt(rlsDestPartes[0] || '0', 10) || 0;
    const forceRlsDest = Number.parseInt(rlsDestPartes[1] || '0', 10) || 0;
    const politicasDest = Number.parseInt(rlsDestPartes[2] || '0', 10) || 0;

    if (conferirContagensOrigem && envOrigem && contextoOrigem) {
      const rlsOrigRes = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', sqlRlsResumo],
        { env: envOrigem, timeoutMs: 10_000 },
        contextoOrigem,
      );
      const rlsOrigPartes = rlsOrigRes.stdout.trim().split('|');
      const forceRlsOrig = Number.parseInt(rlsOrigPartes[1] || '0', 10) || 0;
      const politicasOrig = Number.parseInt(rlsOrigPartes[2] || '0', 10) || 0;
      if (forceRlsDest < forceRlsOrig) rlsViolacoes += forceRlsOrig - forceRlsDest;
      if (politicasDest < politicasOrig) rlsViolacoes += politicasOrig - politicasDest;
    }

    const vecRes = await executarPg(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', bancoAlvo, '-c', "select coalesce((select extversion from pg_extension where extname = 'vector'), '')"],
      { env: envDestino, timeoutMs: 10_000 },
      contextoDestino,
    );
    const vectorVersao = vecRes.stdout.trim() || null;

    let grantsVerificados = false;
    let rlsIsolamentoOk = false;
    if (tabelasAusentes.length === 0 && papeisOk && rlsViolacoes === 0) {
      const verif = await verificarPapeisAutenticadosERls(destino, envDestino, contextoDestino, bancoAlvo);
      grantsVerificados = Boolean(verif.grantsVerificados);
      rlsIsolamentoOk = Boolean(verif.rlsIsolamentoOk);
    }

    return {
      tabelas_conferidas: tabelasConferidas,
      divergencias,
      divergencias_por_tenant: divergenciasPorTenant,
      tabelas_ausentes: tabelasAusentes,
      checksums_ok: checksumsOk,
      grants_verificados: grantsVerificados,
      rls_isolamento_ok: rlsIsolamentoOk,
      ultima_migracao_origem: migOrigem,
      ultima_migracao_destino: migDestino,
      migracoes_iguais: migracoesIguais,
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

  /**
   * Coleta resumo seguro de um banco individual do servidor destino (BD-05):
   * - substitui `pg_class.reltuples` por `SELECT EXISTS (SELECT 1 FROM plataforma.tenant LIMIT 1)`;
   * - diferencia explicitamente `'vazio'`, `'incompleto'`, `'preparado'`, `'com_dados'`, `'outro_sistema'` e `'historico_ilegivel'`;
   * - nunca engole erro ao ler `public.macuxi_migracao` (erro => `'historico_ilegivel'`).
   */
  async function inspecionarBancoUnico(envDestino, contextoDestino, nomeBanco, tamanhoBytes) {
    const condObrigatorias = TABELAS_CONFERENCIA_FDV.map((t) => `to_regclass('${t}') is not null`).join(' and ');
    const sqlResumo = [
      'select',
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg\\_%'),",
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%'),",
      "  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema','public') and n.nspname not like 'pg\\_%' and (not c.relrowsecurity or not c.relforcerowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))),",
      "  (to_regclass('public.macuxi_migracao') is not null),",
      "  (to_regclass('plataforma.tenant') is not null),",
      `  (${condObrigatorias})`,
    ].join(' ');
    try {
      const res = await executarPg(
        'psql',
        ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-d', nomeBanco, '-c', sqlResumo],
        { env: envDestino, timeoutMs: 10_000 },
        contextoDestino,
      );
      const partes = res.stdout.trim().split('|');
      if (partes.length < 6) {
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
      const tabelasDominio = Math.max(0, Number.parseInt(partes[1], 10) || 0);
      const rlsViolacoes = Math.max(0, Number.parseInt(partes[2], 10) || 0);
      const temMigracao = partes[3] === 't';
      const temTabelaTenant = partes[4] === 't';
      const tabelasObrigatoriasOk = partes[5] === 't';

      if (tabelasTotal === 0) {
        return {
          nome: nomeBanco,
          tamanho_bytes: tamanhoBytes,
          tabelas_qtd: 0,
          ultima_migracao: null,
          rls_violacoes: null,
          situacao: 'vazio',
        };
      }

      if (!temMigracao) {
        return {
          nome: nomeBanco,
          tamanho_bytes: tamanhoBytes,
          tabelas_qtd: tabelasTotal,
          ultima_migracao: null,
          rls_violacoes: null,
          situacao: 'outro_sistema',
        };
      }

      // BD-05: nunca engolir erro ao ler `public.macuxi_migracao`
      let ultimaMigracao = null;
      try {
        const migRes = await executarPg(
          'psql',
          [
            '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', nomeBanco,
            '-c', "select coalesce((select nome from public.macuxi_migracao order by aplicada_em desc, nome desc limit 1), '')",
          ],
          { env: envDestino, timeoutMs: 8_000 },
          contextoDestino,
        );
        ultimaMigracao = migRes.stdout.trim() || null;
      } catch {
        return {
          nome: nomeBanco,
          tamanho_bytes: tamanhoBytes,
          tabelas_qtd: tabelasTotal,
          ultima_migracao: null,
          rls_violacoes: null,
          situacao: 'historico_ilegivel',
        };
      }

      // Validação real de integridade pós-migração (regressão catalogo.produto -> core.produto)
      let integridadeInspecao = null;
      if (ultimaMigracao) {
        try {
          const infoTab = await executarPg(
            'psql',
            [
              '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', nomeBanco,
              '-c', "select table_schema || '.' || table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('plataforma','core','vendedor') order by 1",
            ],
            { env: envDestino, timeoutMs: 8_000 },
            contextoDestino,
          );
          const brutoInfo = infoTab.stdout.trim();
          const listaPresentes = brutoInfo
            .split(/\r?\n/)
            .map((l) => l.trim().toLowerCase())
            .filter((l) => /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(l));
          if (listaPresentes.length > 0) {
            integridadeInspecao = validarIntegridadeSchemaFdv(listaPresentes, [ultimaMigracao]);
          } else if (!tabelasObrigatoriasOk) {
            integridadeInspecao = validarIntegridadeSchemaFdv([], [ultimaMigracao]);
          }
        } catch {
          // fallback para tabelasObrigatoriasOk do SQL principal
        }
      }

      // BD-05: apenas `macuxi_migracao` sem schemas/tabelas obrigatórias (ou histórico vazio) => `'incompleto'`, nunca `'preparado'`
      if (!tabelasObrigatoriasOk || tabelasDominio === 0 || !ultimaMigracao || (integridadeInspecao && !integridadeInspecao.ok)) {
        return {
          nome: nomeBanco,
          tamanho_bytes: tamanhoBytes,
          tabelas_qtd: tabelasTotal,
          ultima_migracao: ultimaMigracao,
          rls_violacoes: rlsViolacoes,
          situacao: 'incompleto',
          ...(integridadeInspecao && !integridadeInspecao.ok
            ? { erro_codigo: integridadeInspecao.codigo, tabelas_ausentes: integridadeInspecao.tabelas_ausentes }
            : {}),
        };
      }

      // BD-05: `SELECT EXISTS (SELECT 1 FROM plataforma.tenant LIMIT 1)` no lugar de `pg_class.reltuples`
      let temDadosTenant = false;
      if (temTabelaTenant) {
        const tenantRes = await executarPg(
          'psql',
          ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', nomeBanco, '-c', 'select exists (select 1 from plataforma.tenant limit 1)'],
          { env: envDestino, timeoutMs: 8_000 },
          contextoDestino,
        );
        temDadosTenant = tenantRes.stdout.trim() === 't';
      }

      return {
        nome: nomeBanco,
        tamanho_bytes: tamanhoBytes,
        tabelas_qtd: tabelasTotal,
        ultima_migracao: ultimaMigracao,
        rls_violacoes: rlsViolacoes,
        situacao: temDadosTenant ? 'com_dados' : 'preparado',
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
    let adminEnv = {};
    try {
      adminEnv = lerEnvSimples(path.join(dirApp, 'admin.env'));
    } catch {
      adminEnv = {};
    }
    const adminUsuarioBruto =
      typeof adminEnv.MACUXI_PG_ADMIN_USUARIO === 'string' ? adminEnv.MACUXI_PG_ADMIN_USUARIO.trim() : '';
    const adminUsuario = RE_ID_PG.test(adminUsuarioBruto) ? adminUsuarioBruto : undefined;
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
      ...(adminUsuario ? { admin_usuario: adminUsuario } : {}),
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
      operacao_vm_em_andamento: operacaoVmEmAndamentoAtiva(),
      ultima_virada: lerUltimaVirada(),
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
    const modoPreparo =
      req.modo_preparo === 'completo'
        ? 'completo'
        : req.modo_preparo === 'primeira_instalacao'
          ? 'primeira_instalacao'
          : 'superadmin';
    let resumo;
    await comTravaVm(async () => {
      garantirDirTmpBase();
      const dirTmp = mkdtempSync(path.join(dirTmpBase, 'prep-'), { mode: 0o700 });
      try {
        if (op.executarPreparo) {
          resumo = await op.executarPreparo(destino, modoPreparo, dirTmp);
        } else {
          let bancoCriado = !reg.diagnostico.banco_existe;
          let vectorAviso = reg.diagnostico?.vector_aviso ?? null;
          if (modoPreparo === 'completo') {
            const resCopia = await executarCopiaDados(destino, dirTmp, {
              bancoManutencao: reg.diagnostico?.banco_manutencao ?? null,
              bancoOrigem: null,
              createdb: reg.diagnostico?.createdb !== false,
            });
            if (resCopia?.bancoCriado) bancoCriado = true;
          } else {
            const resLimpo = await executarPreparoLimpo(destino, dirTmp, reg.diagnostico?.banco_manutencao ?? null, {
              primeiraInstalacao: modoPreparo === 'primeira_instalacao',
            });
            if (resLimpo?.bancoCriado) bancoCriado = true;
            if (resLimpo?.vectorAviso) vectorAviso = resLimpo.vectorAviso;
          }
          const conf = await executarConferenciaPosCopia(destino, dirTmp, {
            conferirContagensOrigem: modoPreparo === 'completo',
          });
          validarConferenciaPosCopia(conf, modoPreparo === 'completo');
          resumo = {
            banco_criado: bancoCriado,
            ultima_migracao: conf.ultima_migracao_destino,
            papeis_ok: conf.papeis_ok,
            rls_violacoes: conf.rls_violacoes,
            vector_versao: conf.vector_versao,
            ...(vectorAviso ? { vector_aviso: vectorAviso } : {}),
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
      erro_worker: null,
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
          progresso.erro_worker = null;
          atualizarEtapa(1, { status: 'concluida', concluida_em_utc: agoraIso(), detalhe: 'Worker pausado com segurança' });
          progresso.progresso_pct = 40;

          // Etapa 3: preparar vector + papéis SCRAM e copiar 100% via pg_dump/pg_restore --single-transaction + GRANTs oficiais
          progresso.etapa_atual = 3;
          atualizarEtapa(2, {
            status: 'em_andamento',
            iniciada_em_utc: agoraIso(),
            detalhe: 'Passo 1/4 · Preparando extensões e papéis no destino…',
          });
          await executarCopiaDados(destino, dirTmp, {
            bancoManutencao: diag.banco_manutencao ?? null,
            bancoOrigem,
            createdb: diag.createdb !== false,
            aoProgresso: (pct, detalhe) => {
              progresso.progresso_pct = pct;
              atualizarEtapa(2, { detalhe });
            },
          });
          atualizarEtapa(2, { status: 'concluida', concluida_em_utc: agoraIso(), detalhe: 'Dump e restauração concluídos sem erros' });
          progresso.progresso_pct = 80;

          // Etapa 4: conferência pós-cópia (6 tabelas, contagens por tenant, checksum, migração, papéis autenticados e RLS = 0)
          progresso.etapa_atual = 4;
          atualizarEtapa(3, { status: 'em_andamento', iniciada_em_utc: agoraIso(), detalhe: 'Conferindo contagens, checksum, migração, papéis autenticados e RLS' });
          const conf = await executarConferenciaPosCopia(destino, dirTmp, { bancoOrigem });
          progresso.conferencia_pos_copia = conf;
          validarConferenciaPosCopia(conf, true);
          atualizarEtapa(3, {
            status: 'concluida',
            concluida_em_utc: agoraIso(),
            detalhe: `${conf.tabelas_conferidas.length} tabelas conferidas, 0 divergências, 0 violações RLS`,
          });

          if (workerPausado) {
            workerPausado = false;
            const resWorker = await tentarRetomarWorkerSeguro(progresso, segredosParaRedigir);
            if (!resWorker.ok) {
              throw new ErroControlador(
                'WORKER_NAO_RETOMADO',
                resWorker.erro ?? 'Falha ao retomar o worker de escrita após a cópia.',
              );
            }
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
            worker_retomado: progresso.worker_retomado,
          });
        });
      } catch (e) {
        const idx = Math.max(0, Math.min(3, (progresso.etapa_atual || 1) - 1));
        const codigo = e instanceof ErroControlador ? e.codigo : 'ERRO_COPIA';
        const msg = redigirSegredos(e instanceof Error ? e.message : String(e), segredosParaRedigir);
        if (workerPausado) {
          workerPausado = false;
          // BD-04: nunca marcar worker_retomado = true quando retomarWorkerCompose() falha; registra erro_worker sem sobrescrever erro_mensagem
          await tentarRetomarWorkerSeguro(progresso, segredosParaRedigir);
        }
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
          worker_retomado: progresso.worker_retomado,
          erro_worker: progresso.erro_worker,
        });
      } finally {
        if (workerPausado) {
          workerPausado = false;
          await tentarRetomarWorkerSeguro(progresso, segredosParaRedigir);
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
        const motivoLimpo = redigirSegredos(motivoFalha, segredosParaRedigir);
        restaurarSnapshotAnterior();
        try {
          await recriarServicosCompose();
          await aguardarSaude(Math.max(timeoutSaudeMs, 5_000));
        } catch {
          // registra rollback mesmo se recriação reportar aviso
        }
        registrarUltimaVirada(
          {
            tipo: 'ativar',
            resultado: 'rollback_executado',
            host: payloadCofre.host,
            porta: payloadCofre.porta,
            banco: payloadCofre.banco,
            motivo: motivoLimpo,
            concluida_em_utc: agoraIso(),
          },
          segredosParaRedigir,
        );
        auditar({
          acao: 'rollback',
          ator_id: req.ator_id ?? null,
          request_id: req.request_id ?? null,
          resultado: 'rollback_executado',
          host: payloadCofre.host,
          porta: payloadCofre.porta,
          banco: payloadCofre.banco,
          motivo: motivoLimpo,
        });
        throw new ErroControlador(
          'ROLLBACK_EXECUTADO',
          `A ativação falhou (${motivoLimpo}) e o rollback automático restaurou o banco anterior.`,
          { rollback_executado: true },
        );
      }

      const ativadoEm = agoraIso();
      registrarUltimaVirada(
        {
          tipo: 'ativar',
          resultado: 'ok',
          host: payloadCofre.host,
          porta: payloadCofre.porta,
          banco: payloadCofre.banco,
          motivo: null,
          concluida_em_utc: ativadoEm,
        },
        segredosParaRedigir,
      );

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
        ativado_em_utc: ativadoEm,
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

    const segredosReverter = [destinoAnt.admin_senha, destinoAnt.ca_pem];

    // Verifica acessibilidade do banco anterior antes de virar
    try {
      const diag = await sondarDestino(destinoAnt);
      if (!diag.tls || !String(diag.versao_pg ?? '').startsWith('16.')) {
        throw new Error('Banco anterior não atende TLS ou PostgreSQL 16.');
      }
    } catch (e) {
      throw new ErroControlador(
        'BANCO_ANTERIOR_INDISPONIVEL',
        `O banco anterior (${metaAnt.host}:${metaAnt.porta}/${metaAnt.banco}) não está mais acessível: ${redigirSegredos(e instanceof Error ? e.message : String(e), segredosReverter)}`,
      );
    }

    return comTravaVm(async () => {
      const restaurado = restaurarSnapshotAnterior();
      let saude;
      try {
        await recriarServicosCompose();
        saude = await aguardarSaude(timeoutSaudeMs);
      } catch (e) {
        const motivoLimpo = redigirSegredos(e instanceof Error ? e.message : String(e), segredosReverter);
        registrarUltimaVirada(
          {
            tipo: 'reverter',
            resultado: 'falhou',
            host: restaurado.host,
            porta: Number(restaurado.porta),
            banco: restaurado.banco,
            motivo: motivoLimpo,
            concluida_em_utc: agoraIso(),
          },
          segredosReverter,
        );
        throw e;
      }
      if (!saude.ok) {
        const motivoLimpo = redigirSegredos(saude.motivo ?? 'timeout', segredosReverter);
        registrarUltimaVirada(
          {
            tipo: 'reverter',
            resultado: 'falhou',
            host: restaurado.host,
            porta: Number(restaurado.porta),
            banco: restaurado.banco,
            motivo: motivoLimpo,
            concluida_em_utc: agoraIso(),
          },
          segredosReverter,
        );
        throw new ErroControlador('BANCO_ANTERIOR_INDISPONIVEL', `Falha ao validar /v1/saude após reverter: ${motivoLimpo}`);
      }
      const revertidoEm = agoraIso();
      registrarUltimaVirada(
        {
          tipo: 'reverter',
          resultado: 'ok',
          host: restaurado.host,
          porta: Number(restaurado.porta),
          banco: restaurado.banco,
          motivo: null,
          concluida_em_utc: revertidoEm,
        },
        segredosReverter,
      );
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
        revertido_em_utc: revertidoEm,
        host: restaurado.host,
        porta: restaurado.porta,
        banco: restaurado.banco,
        tls_modo: restaurado.tls_modo,
        versao_saude: saude.versao,
      };
    });
  }

  // ---------- Cofre SMTP cifrado (0600) e Primeira Configuração ----------

  function lerEmailMeta() {
    if (!existsSync(caminhoEmailMeta)) {
      return {
        status: 'pendente',
        tem_senha: false,
        escopo: 'produto',
      };
    }
    try {
      const m = JSON.parse(readFileSync(caminhoEmailMeta, 'utf8'));
      const base = {
        status: m.status === 'ativo' ? 'ativo' : 'pendente',
        tem_senha: Boolean(m.tem_senha) && existsSync(caminhoEmailCofre),
        escopo: m.escopo === 'ambos' ? 'ambos' : 'produto',
      };
      if (typeof m.host === 'string' && m.host) base.host = m.host;
      if (Number.isInteger(Number(m.porta)) && Number(m.porta) >= 1 && Number(m.porta) <= 65535) base.porta = Number(m.porta);
      if (m.tls === 'starttls' || m.tls === 'tls') base.tls = m.tls;
      if (typeof m.usuario === 'string' && m.usuario) base.usuario = m.usuario;
      if (typeof m.remetente === 'string' && m.remetente) base.remetente = m.remetente;
      if (typeof m.atualizado_em === 'string' && m.atualizado_em) base.atualizado_em = m.atualizado_em;
      if (m.ultimo_teste && typeof m.ultimo_teste === 'object') base.ultimo_teste = m.ultimo_teste;
      return base;
    } catch {
      return { status: 'pendente', tem_senha: false, escopo: 'produto' };
    }
  }

  function lerCofreEmailSeExistir() {
    if (!existsSync(caminhoEmailCofre)) return null;
    const chave = carregarChaveMestra(caminhoChave);
    return decifrarCofreEmail(readFileSync(caminhoEmailCofre), chave, AAD_EMAIL_FDV);
  }

  function gravarUltimoTesteEmail(ultimoTeste) {
    mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
    const atual = lerEmailMeta();
    const novo = { ...atual, ultimo_teste: ultimoTeste };
    gravarAtomico(caminhoEmailMeta, JSON.stringify(novo, null, 2), 0o640);
  }

  function montarConteudoEmailEnv(dados) {
    if (!dados || dados.status !== 'ativo') {
      return 'MACUXI_EMAIL_TRANSPORTE=desligado\n';
    }
    const linhas = [
      'MACUXI_EMAIL_TRANSPORTE=smtp',
      `MACUXI_SMTP_HOST=${dados.host}`,
      `MACUXI_SMTP_PORTA=${dados.porta}`,
      `MACUXI_SMTP_TLS=${dados.tls}`,
      `MACUXI_SMTP_USUARIO=${dados.usuario}`,
      `MACUXI_SMTP_SENHA=${dados.senha}`,
      `MACUXI_SMTP_REMETENTE=${dados.remetente}`,
    ];
    return `${linhas.join('\n')}\n`;
  }

  function materializarEmailParaCompose(dados, pastaAlvo = dirApp) {
    mkdirSync(pastaAlvo, { recursive: true });
    gravarAtomico(path.join(pastaAlvo, 'email.env'), montarConteudoEmailEnv(dados), 0o600);
  }

  function criarSnapshotEmailAnterior() {
    rmSync(dirEmailAnterior, { recursive: true, force: true });
    mkdirSync(dirEmailAnterior, { recursive: true, mode: 0o700 });
    const arquivos = [
      [path.join(dirApp, 'email.env'), path.join(dirEmailAnterior, 'email.env'), 0o600],
      [caminhoEmailCofre, path.join(dirEmailAnterior, 'email-gerenciado.env.enc'), 0o600],
      [caminhoEmailMeta, path.join(dirEmailAnterior, 'email-gerenciado.meta.json'), 0o640],
    ];
    for (const [origem, destino, modo] of arquivos) {
      if (existsSync(origem)) {
        copyFileSync(origem, destino);
        chmodSync(destino, modo);
      }
    }
  }

  function restaurarSnapshotEmailAnterior() {
    const restaurarOuRemover = (snap, alvo, modo) => {
      if (existsSync(snap)) {
        mkdirSync(path.dirname(alvo), { recursive: true });
        copyFileSync(snap, alvo);
        chmodSync(alvo, modo);
      } else if (existsSync(alvo)) {
        rmSync(alvo, { force: true });
      }
    };
    restaurarOuRemover(path.join(dirEmailAnterior, 'email.env'), path.join(dirApp, 'email.env'), 0o600);
    restaurarOuRemover(path.join(dirEmailAnterior, 'email-gerenciado.env.enc'), caminhoEmailCofre, 0o600);
    restaurarOuRemover(path.join(dirEmailAnterior, 'email-gerenciado.meta.json'), caminhoEmailMeta, 0o640);
  }

  function sincronizarEmailComErpSePresente(payloadCofre, metaSemSenha) {
    const chaveErpPath = path.join(dirConfigErp, 'dbctl-master.key');
    if (!existsSync(chaveErpPath)) return false;
    const chaveErp = carregarChaveMestra(chaveErpPath);
    const cifradoErp = cifrarCofreEmail(payloadCofre, chaveErp, AAD_EMAIL_ERP);
    gravarAtomico(path.join(dirConfigErp, 'email-gerenciado.env.enc'), cifradoErp, 0o600);
    gravarAtomico(path.join(dirConfigErp, 'email-gerenciado.meta.json'), JSON.stringify(metaSemSenha, null, 2), 0o640);
    if (existsSync(dirAppErp)) {
      materializarEmailParaCompose(payloadCofre, dirAppErp);
    }
    return true;
  }

  function resolverEntradaSmtpComCofre(entradaBruta) {
    const val = validarEntradaSmtp(entradaBruta, { exigirSenha: false });
    if (!val.ok) throw new ErroControlador(val.codigo, val.mensagem);
    const dados = { ...val.valor };
    if (!dados.senha) {
      const salvo = lerCofreEmailSeExistir();
      if (salvo && typeof salvo.senha === 'string' && salvo.senha.length > 0) {
        dados.senha = salvo.senha;
      } else {
        throw new ErroControlador('SMTP_SENHA_OBRIGATORIA', 'Informe a senha SMTP (nenhuma senha anterior salva no cofre).');
      }
    }
    return dados;
  }

  async function verboEmailStatus() {
    const meta = lerEmailMeta();
    return { ok: true, ...meta };
  }

  async function verboEmailTestarConexao(req) {
    const entrada = req.smtp ?? req.config ?? req;
    const dados = resolverEntradaSmtpComCofre(entrada);
    const res = op.testarConexaoSmtp
      ? await op.testarConexaoSmtp(dados)
      : await executarSessaoSmtpDbctl({
          host: dados.host,
          porta: dados.porta,
          tls: dados.tls,
          usuario: dados.usuario,
          senha: dados.senha,
          timeoutMs: 15_000,
          ...(op.tlsOpcoesSmtp ? { tlsOpcoes: op.tlsOpcoesSmtp } : {}),
        });
    const resultado = {
      ok: Boolean(res.ok),
      categoria: res.categoria ?? (res.ok ? 'ok' : 'rede_porta'),
      mensagem: redigirSegredos(res.mensagem ?? '', [dados.senha]),
      latencia_ms: Math.max(0, Number(res.latencia_ms ?? 0)),
    };
    gravarUltimoTesteEmail({
      tipo: 'conexao',
      ok: resultado.ok,
      categoria: resultado.categoria,
      mensagem: resultado.mensagem,
      em: agoraIso(),
    });
    auditar({
      acao: 'email_testar_conexao',
      ator_id: req.ator_id ?? null,
      request_id: req.request_id ?? null,
      resultado: resultado.ok ? 'ok' : resultado.categoria,
      host: dados.host,
      porta: dados.porta,
    });
    return resultado;
  }

  async function verboEmailEnviarTeste(req) {
    const entrada = req.smtp ?? req.config ?? req;
    const destinatario = String(req.destinatario ?? entrada?.destinatario ?? '').trim().toLowerCase();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(destinatario) || destinatario.length > 254) {
      return {
        ok: false,
        categoria: 'validacao',
        mensagem: 'Informe um endereço de e-mail de destinatário válido para o teste.',
        aceita_pelo_servidor: false,
        latencia_ms: 0,
      };
    }
    const dados = resolverEntradaSmtpComCofre(entrada);
    const res = op.enviarTesteSmtp
      ? await op.enviarTesteSmtp(dados, destinatario)
      : await executarSessaoSmtpDbctl(
          {
            host: dados.host,
            porta: dados.porta,
            tls: dados.tls,
            usuario: dados.usuario,
            senha: dados.senha,
            timeoutMs: 15_000,
            ...(op.tlsOpcoesSmtp ? { tlsOpcoes: op.tlsOpcoesSmtp } : {}),
          },
          { de: dados.remetenteEmail, para: destinatario, remetenteHeader: dados.remetente },
        );
    const resultado = {
      ok: Boolean(res.ok),
      categoria: res.categoria ?? (res.ok ? 'ok' : 'rede_porta'),
      mensagem: redigirSegredos(res.mensagem ?? (res.ok ? MENSAGEM_SMTP_ACEITA : 'Falha no envio de teste SMTP.'), [dados.senha]),
      aceita_pelo_servidor: Boolean(res.ok && res.aceita_pelo_servidor !== false),
      latencia_ms: Math.max(0, Number(res.latencia_ms ?? 0)),
    };
    gravarUltimoTesteEmail({
      tipo: 'envio',
      ok: resultado.ok,
      categoria: resultado.categoria,
      mensagem: resultado.mensagem,
      em: agoraIso(),
    });
    auditar({
      acao: 'email_enviar_teste',
      ator_id: req.ator_id ?? null,
      request_id: req.request_id ?? null,
      resultado: resultado.ok ? 'ok' : resultado.categoria,
      host: dados.host,
      porta: dados.porta,
    });
    return resultado;
  }

  async function verboEmailSalvar(req) {
    const entrada = req.smtp ?? req.config ?? req;
    const dados = resolverEntradaSmtpComCofre(entrada);
    const aplicarServicos = req.aplicar_servicos !== false;
    const segredosParaRedigir = [dados.senha];

    return comTravaVm(async () => {
      mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
      criarSnapshotEmailAnterior();

      const atualizadoEm = agoraIso();
      const chave = carregarChaveMestra(caminhoChave);
      const payloadCofre = {
        status: 'ativo',
        host: dados.host,
        porta: dados.porta,
        tls: dados.tls,
        usuario: dados.usuario,
        senha: dados.senha,
        remetente: dados.remetente,
        escopo: dados.escopo,
        atualizado_em: atualizadoEm,
      };
      const metaAnterior = lerEmailMeta();
      const metaSemSenha = {
        status: 'ativo',
        host: dados.host,
        porta: dados.porta,
        tls: dados.tls,
        usuario: dados.usuario,
        tem_senha: true,
        remetente: dados.remetente,
        escopo: dados.escopo,
        atualizado_em: atualizadoEm,
        ...(metaAnterior.ultimo_teste ? { ultimo_teste: metaAnterior.ultimo_teste } : {}),
      };

      const cifrado = cifrarCofreEmail(payloadCofre, chave, AAD_EMAIL_FDV);
      gravarAtomico(caminhoEmailCofre, cifrado, 0o600);
      gravarAtomico(caminhoEmailMeta, JSON.stringify(metaSemSenha, null, 2), 0o640);
      materializarEmailParaCompose(payloadCofre, dirApp);

      let erpSincronizado = false;
      if (dados.escopo === 'ambos') {
        erpSincronizado = sincronizarEmailComErpSePresente(payloadCofre, metaSemSenha);
      }

      if (aplicarServicos) {
        let motivoFalha = null;
        try {
          await recriarServicosCompose();
          const saude = await aguardarSaude(timeoutSaudeMs);
          if (!saude.ok) motivoFalha = saude.motivo ?? 'Verificação de /v1/saude falhou após aplicar SMTP.';
        } catch (e) {
          motivoFalha = redigirSegredos(e instanceof Error ? e.message : String(e), segredosParaRedigir);
        }
        if (motivoFalha) {
          const motivoLimpo = redigirSegredos(motivoFalha, segredosParaRedigir);
          restaurarSnapshotEmailAnterior();
          try {
            await recriarServicosCompose();
            await aguardarSaude(Math.max(timeoutSaudeMs, 5_000));
          } catch {
            // registra rollback
          }
          auditar({
            acao: 'email_salvar_rollback',
            ator_id: req.ator_id ?? null,
            request_id: req.request_id ?? null,
            resultado: 'rollback_executado',
            motivo: motivoLimpo,
          });
          throw new ErroControlador(
            'ROLLBACK_EXECUTADO',
            `Falha ao aplicar configuração SMTP em api/worker (${motivoLimpo}); estado anterior restaurado.`,
            { rollback_executado: true },
          );
        }
      }

      auditar({
        acao: 'email_salvar',
        ator_id: req.ator_id ?? null,
        request_id: req.request_id ?? null,
        resultado: 'ok',
        host: dados.host,
        porta: dados.porta,
        escopo: dados.escopo,
        erp_sincronizado: erpSincronizado,
      });

      return { ok: true, ...metaSemSenha, erp_sincronizado: erpSincronizado };
    });
  }

  async function verboEmailPendente(req) {
    const aplicarServicos = req.aplicar_servicos !== false;
    return comTravaVm(async () => {
      mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
      criarSnapshotEmailAnterior();
      const anterior = lerEmailMeta();
      const atualizadoEm = agoraIso();
      const meta = {
        ...anterior,
        status: 'pendente',
        atualizado_em: atualizadoEm,
      };
      gravarAtomico(caminhoEmailMeta, JSON.stringify(meta, null, 2), 0o640);
      materializarEmailParaCompose({ status: 'pendente' }, dirApp);

      if (aplicarServicos) {
        let motivoFalha = null;
        try {
          await recriarServicosCompose();
          const saude = await aguardarSaude(timeoutSaudeMs);
          if (!saude.ok) motivoFalha = saude.motivo ?? 'Verificação de /v1/saude falhou após pausar SMTP.';
        } catch (e) {
          motivoFalha = redigirSegredos(e instanceof Error ? e.message : String(e));
        }
        if (motivoFalha) {
          restaurarSnapshotEmailAnterior();
          try {
            await recriarServicosCompose();
          } catch {
            // ok
          }
          throw new ErroControlador('ROLLBACK_EXECUTADO', `Falha ao atualizar serviços (${motivoFalha}); rollback aplicado.`, {
            rollback_executado: true,
          });
        }
      }

      auditar({
        acao: 'email_pendente',
        ator_id: req.ator_id ?? null,
        request_id: req.request_id ?? null,
        resultado: 'ok',
      });
      return { ok: true, ...meta };
    });
  }

  function exigirSetupAberto() {
    if (existsSync(caminhoSetupConcluido)) {
      throw new ErroControlador(
        'SETUP_ENCERRADO',
        'A primeira configuração já foi concluída nesta instalação e não pode ser reaberta.',
      );
    }
  }

  function lerSetupConcluido() {
    if (!existsSync(caminhoSetupConcluido)) return null;
    try {
      return JSON.parse(readFileSync(caminhoSetupConcluido, 'utf8'));
    } catch {
      return { produto: 'fdv', concluido: true };
    }
  }

  async function verboSetupStatus() {
    const concluido = lerSetupConcluido();
    let bancoResumo = null;
    if (existsSync(caminhoMeta)) {
      try {
        const m = JSON.parse(readFileSync(caminhoMeta, 'utf8'));
        if (m?.host && m?.banco) {
          bancoResumo = {
            host: String(m.host),
            porta: Number(m.porta ?? 5432),
            banco: String(m.banco),
            ...(typeof m.tls_modo === 'string' ? { tls_modo: m.tls_modo } : {}),
            ...(typeof m.atualizado_em_utc === 'string' ? { atualizado_em: m.atualizado_em_utc } : {}),
          };
        }
      } catch {
        bancoResumo = null;
      }
    }
    const bancoEnv = lerEnvSimples(path.join(dirApp, 'banco.env'));
    if (!bancoResumo && bancoEnv.MACUXI_PG_HOST) {
      bancoResumo = {
        host: bancoEnv.MACUXI_PG_HOST,
        porta: Number(bancoEnv.MACUXI_PG_PORTA ?? 5432),
        banco: bancoEnv.MACUXI_PG_BANCO ?? 'macuxi',
      };
    }
    const emailMeta = lerEmailMeta();
    let temTokenAtivo = false;
    if (existsSync(caminhoSetupToken)) {
      try {
        const tok = JSON.parse(readFileSync(caminhoSetupToken, 'utf8'));
        const expMs = Date.parse(tok.expira_em ?? '');
        temTokenAtivo = Boolean(tok.hash_sha256) && !tok.usado_em && Number.isFinite(expMs) && expMs > relogio().getTime();
      } catch {
        temTokenAtivo = false;
      }
    }
    return {
      ok: true,
      produto: 'fdv',
      setup_concluido: Boolean(concluido),
      ...(concluido?.concluido_em ? { concluido_em: concluido.concluido_em } : {}),
      banco_ativo: Boolean(bancoResumo && (existsSync(caminhoCofre) || bancoEnv.MACUXI_PG_HOST)),
      smtp_status: emailMeta.status,
      ...(bancoResumo ? { banco_resumo: bancoResumo } : {}),
      smtp_resumo: {
        status: emailMeta.status,
        ...(emailMeta.host ? { host: emailMeta.host } : {}),
        ...(emailMeta.porta ? { porta: emailMeta.porta } : {}),
        ...(emailMeta.tls ? { tls: emailMeta.tls } : {}),
        ...(emailMeta.usuario ? { usuario: emailMeta.usuario } : {}),
        tem_senha: emailMeta.tem_senha,
        ...(emailMeta.remetente ? { remetente: emailMeta.remetente } : {}),
        escopo: emailMeta.escopo,
        ...(emailMeta.atualizado_em ? { atualizado_em: emailMeta.atualizado_em } : {}),
      },
      tem_token_ativo: temTokenAtivo,
    };
  }

  async function verboSetupGerarCodigo(req) {
    exigirSetupAberto();
    mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
    const ttlMin = Number.isInteger(Number(req?.ttl_minutos)) && Number(req.ttl_minutos) > 0 && Number(req.ttl_minutos) <= 240
      ? Number(req.ttl_minutos)
      : Math.round(TTL_SETUP_CODIGO_MS / 60_000);
    const bruto = randomBytes(12).toString('hex').toUpperCase();
    const codigo = `${bruto.slice(0, 6)}-${bruto.slice(6, 12)}-${bruto.slice(12, 18)}-${bruto.slice(18, 24)}`;
    const hash = createHash('sha256').update(codigo, 'utf8').digest('hex');
    const agora = relogio();
    const expiraEm = new Date(agora.getTime() + ttlMin * 60_000).toISOString();
    const registro = {
      hash_sha256: hash,
      criado_em: agora.toISOString(),
      expira_em: expiraEm,
      usado_em: null,
    };
    gravarAtomico(caminhoSetupToken, JSON.stringify(registro, null, 2), 0o600);
    auditar({ acao: 'setup_gerar_codigo', request_id: req?.request_id ?? null, resultado: 'ok', expira_em: expiraEm });
    return { ok: true, codigo, expira_em: expiraEm };
  }

  async function verboSetupConsumirCodigo(req) {
    exigirSetupAberto();
    const codigo = String(req?.codigo ?? '').trim().toUpperCase();
    if (!codigo || !existsSync(caminhoSetupToken)) {
      throw new ErroControlador('SETUP_CODIGO_INVALIDO', 'Código temporário inválido ou não gerado nesta VM.');
    }
    let registro;
    try {
      registro = JSON.parse(readFileSync(caminhoSetupToken, 'utf8'));
    } catch {
      throw new ErroControlador('SETUP_CODIGO_INVALIDO', 'Arquivo de código temporário inválido.');
    }
    if (registro.usado_em) {
      throw new ErroControlador('SETUP_CODIGO_JA_USADO', 'Este código temporário já foi utilizado. Gere um novo código na VM.');
    }
    const expMs = Date.parse(registro.expira_em ?? '');
    if (!Number.isFinite(expMs) || relogio().getTime() > expMs) {
      throw new ErroControlador('SETUP_CODIGO_EXPIRADO', 'Código temporário expirado. Gere um novo código na VM.');
    }
    const esperado = Buffer.from(String(registro.hash_sha256 ?? ''), 'hex');
    const recebido = createHash('sha256').update(codigo, 'utf8').digest();
    if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) {
      throw new ErroControlador('SETUP_CODIGO_INVALIDO', 'Código temporário incorreto.');
    }
    const consumidoEm = agoraIso();
    gravarAtomico(caminhoSetupToken, JSON.stringify({ ...registro, usado_em: consumidoEm }, null, 2), 0o600);
    auditar({ acao: 'setup_consumir_codigo', request_id: req?.request_id ?? null, resultado: 'ok' });
    return { ok: true, autorizado: true, consumido_em: consumidoEm };
  }

  async function verboSetupCriarSuperadmin(req) {
    exigirSetupAberto();
    const nome = String(req?.nome ?? '').trim();
    const email = String(req?.email ?? '').trim().toLowerCase();
    const senhaHash = String(req?.senha_hash ?? '').trim();
    if (!nome || !email || !senhaHash.startsWith('$argon2id$')) {
      throw new ErroControlador('VALIDACAO', 'Dados inválidos para criação do primeiro Superadmin.');
    }
    if (!existsSync(caminhoCofre)) {
      throw new ErroControlador('BANCO_PENDENTE', 'Configure e ative o banco de dados antes de criar o primeiro Superadmin.');
    }
    const chave = carregarChaveMestra(caminhoChave);
    const cfg = decifrarCofreBanco(readFileSync(caminhoCofre), chave, AAD_FDV);
    const payload = JSON.stringify({ acao: 'criar', email, nome, senha_hash: senhaHash });
    const sqlEsc = `'${payload.replace(/'/g, "''")}'`;
    const caPath = path.join(dirApp, 'certs', 'dbaas-ca.pem');
    const temCa = existsSync(caPath);
    const envPg = {
      ...process.env,
      PGHOST: String(cfg.host),
      PGPORT: String(cfg.porta || 5432),
      PGDATABASE: String(cfg.banco || 'macuxi'),
      PGUSER: String(cfg.admin_usuario),
      PGPASSWORD: String(cfg.admin_senha),
      PGSSLMODE: temCa ? 'verify-full' : 'require',
      ...(temCa ? { PGSSLROOTCERT: caPath } : {}),
    };
    const res = await executar(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', `select plataforma.criar_super_admin(${sqlEsc}::jsonb)::text;`],
      { env: envPg, timeoutMs: 25_000 },
    );
    let parsed = {};
    try {
      parsed = JSON.parse(String(res.stdout ?? '').trim() || '{}');
    } catch {
      parsed = {};
    }
    auditar({ acao: 'setup_criar_superadmin', request_id: req?.request_id ?? null, resultado: 'ok' });
    return {
      ok: true,
      resultado: typeof parsed.resultado === 'string' ? parsed.resultado : 'criado',
      super_admin_id: typeof parsed.super_admin_id === 'string' ? parsed.super_admin_id : null,
    };
  }

  async function verboSetupConcluir(req) {
    exigirSetupAberto();
    mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
    const concluidoEm = agoraIso();
    const statusAtual = await verboSetupStatus();
    const marcador = {
      produto: 'fdv',
      concluido_em: concluidoEm,
      banco_host: statusAtual.banco_resumo?.host ?? null,
      banco_nome: statusAtual.banco_resumo?.banco ?? null,
      smtp_status: statusAtual.smtp_status,
      ...(typeof req?.superadmin_email_mascarado === 'string' ? { superadmin: req.superadmin_email_mascarado } : {}),
    };
    gravarAtomico(caminhoSetupConcluido, JSON.stringify(marcador, null, 2), 0o640);
    if (existsSync(caminhoSetupToken)) {
      try {
        rmSync(caminhoSetupToken, { force: true });
      } catch {
        // ok
      }
    }
    if (req?.recriar_servicos === true) {
      setTimeout(() => {
        comTravaVm(async () => {
          await recriarServicosCompose();
        }).catch(() => {});
      }, 600);
    }
    auditar({ acao: 'setup_concluir', request_id: req?.request_id ?? null, resultado: 'ok', concluido_em: concluidoEm });
    return { ok: true, concluido_em: concluidoEm, produto: 'fdv' };
  }

  async function processarMensagem(req) {
    if (!req || typeof req !== 'object' || typeof req.verbo !== 'string' || !VERBOS_PERMITIDOS.has(req.verbo)) {
      return { ok: false, codigo: 'VERBO_INVALIDO', mensagem: 'Verbo não suportado pelo macuxi-fdv-dbctl.' };
    }
    const segredos = [req.destino?.admin_senha, req.destino?.ca_pem, req.smtp?.senha, req.config?.senha, req.senha, req.senha_hash, req.codigo];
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
        case 'setup_status':
          return await verboSetupStatus();
        case 'setup_gerar_codigo':
          return await verboSetupGerarCodigo(req);
        case 'setup_consumir_codigo':
          return await verboSetupConsumirCodigo(req);
        case 'setup_criar_superadmin':
          return await verboSetupCriarSuperadmin(req);
        case 'setup_concluir':
          return await verboSetupConcluir(req);
        case 'email_status':
          return await verboEmailStatus();
        case 'email_testar_conexao':
          return await verboEmailTestarConexao(req);
        case 'email_enviar_teste':
          return await verboEmailEnviarTeste(req);
        case 'email_salvar':
          return await verboEmailSalvar(req);
        case 'email_pendente':
          return await verboEmailPendente(req);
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

  /** Materializa os cofres cifrados (banco e SMTP) para `/opt/macuxi/{banco,admin,email}.env` (usado por `materializar.sh`). */
  function materializarDoCofre() {
    let materializou = false;
    if (existsSync(caminhoCofre)) {
      const chave = carregarChaveMestra(caminhoChave);
      const dados = decifrarCofreBanco(readFileSync(caminhoCofre), chave, AAD_FDV);
      materializarParaCompose(dados);
      materializou = true;
    }
    if (existsSync(caminhoEmailCofre)) {
      const chave = carregarChaveMestra(caminhoChave);
      const dadosEmail = decifrarCofreEmail(readFileSync(caminhoEmailCofre), chave, AAD_EMAIL_FDV);
      const meta = lerEmailMeta();
      materializarEmailParaCompose(meta.status === 'ativo' ? dadosEmail : { status: 'pendente' }, dirApp);
      materializou = true;
    }
    return materializou;
  }

  return {
    processarMensagem,
    materializarDoCofre,
    operacoes,
    caminhos: {
      caminhoChave,
      caminhoCofre,
      caminhoMeta,
      caminhoCaConfig,
      caminhoUltimaVirada,
      dirAnterior,
      caminhoEmailCofre,
      caminhoEmailMeta,
      dirEmailAnterior,
      caminhoSetupConcluido,
      caminhoSetupToken,
      caminhoAuditoria,
      caminhoLock,
      dirTmpBase,
    },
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
    console.log(ok ? '[macuxi-fdv-dbctl] cofres cifrados materializados em /opt/macuxi' : '[macuxi-fdv-dbctl] nenhum cofre cifrado ativo');
    process.exit(0);
  }
  if (process.argv.includes('--setup-gerar-codigo')) {
    const ctl = criarControladorDbctl();
    const res = await ctl.processarMensagem({ verbo: 'setup_gerar_codigo' });
    console.log(JSON.stringify(res));
    process.exit(res.ok ? 0 : 1);
  }
  if (process.argv.includes('--setup-status')) {
    const ctl = criarControladorDbctl();
    const res = await ctl.processarMensagem({ verbo: 'setup_status' });
    console.log(JSON.stringify(res));
    process.exit(res.ok ? 0 : 1);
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
