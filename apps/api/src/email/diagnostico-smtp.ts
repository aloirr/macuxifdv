/**
 * Diagnóstico SMTP separado para o painel `/v1/plataforma/smtp/*` e `/v1/setup/smtp/*` (paridade 1:1 com Macuxi ERP).
 *
 * - `testarConexaoSmtp(cfg)`: testa DNS, TCP/porta, TLS/STARTTLS e AUTH em etapas distintas, retornando categoria precisa.
 * - `enviarEmailTesteSmtp(cfg, destinatario)`: valida destinatário e remetente, dispara um e-mail de teste real e diferencia
 *   rejeição de remetente (`550`/`553` -> `'remetente_rejeitado'`), rejeição de destinatário (`'destinatario_rejeitado'`),
 *   autenticação, TLS e rede/porta.
 * - Segurança (RN-CORE-34 / Regra 8): nenhuma mensagem de retorno ou erro jamais ecoa senha, credencial ou resposta bruta do servidor.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import {
  CODIGOS_EMAIL,
  MENSAGEM_SMTP_ACEITA,
  type CategoriaConexaoSmtp,
  type CategoriaEnvioSmtp,
  type EnviarTesteSmtpResposta,
  type TestarConexaoSmtpResposta,
} from '@macuxi/platform-sdk';
import { z } from 'zod';
import { lerRemetente, TIMEOUT_SMTP_PADRAO_MS, type ModoTlsSmtp } from './config';
import { ErroEmail } from './erros';
import { enviarSmtp, testarSessaoSmtp, type OpcoesClienteSmtp } from './smtp';

export interface ConfigDiagnosticoSmtp {
  host: string;
  porta: number;
  tls: 'starttls' | 'tls' | ModoTlsSmtp;
  usuario?: string;
  senha?: string;
  remetente?: string;
  timeoutMs?: number;
  /** Usado apenas em testes unitários locais (certificado self-signed ou SMTP plano local). */
  tlsOpcoes?: OpcoesClienteSmtp['tlsOpcoes'];
  permitirCredencialSemTls?: boolean;
  /** Injetável em testes para simular falhas de resolução DNS sem depender de rede externa. */
  resolverDns?: (host: string) => Promise<{ address: string }>;
}

const EmailDestinatarioSchema = z.string().trim().toLowerCase().email().max(254);

function latenciaDesde(inicio: number): number {
  return Math.max(0, Date.now() - inicio);
}

/** Verifica formato básico do servidor/porta/TLS/credenciais antes de abrir socket. */
function validarConfigBase(cfg: ConfigDiagnosticoSmtp): string | null {
  const host = cfg.host?.trim();
  if (!host || /[\s/@]/.test(host)) return 'Informe um endereço de servidor SMTP válido.';
  if (!Number.isInteger(cfg.porta) || cfg.porta < 1 || cfg.porta > 65_535) {
    return 'A porta SMTP deve ser um número inteiro entre 1 e 65535.';
  }
  if (cfg.tls !== 'starttls' && cfg.tls !== 'tls' && !(cfg.tls === 'nenhum' && cfg.permitirCredencialSemTls)) {
    return 'Modo TLS inválido: use STARTTLS ou TLS implícito.';
  }
  const temUsuario = Boolean(cfg.usuario?.trim());
  const temSenha = Boolean(cfg.senha && cfg.senha.length > 0);
  if (temUsuario && !temSenha) return 'Informe a senha SMTP para o usuário configurado.';
  if (!temUsuario && temSenha) return 'Informe o usuário SMTP junto com a senha.';
  return null;
}

/** Resolve DNS do host (quando não for IP literal) para diagnosticar `'dns'` separadamente de `'rede_porta'`. */
async function verificarDns(
  host: string,
  resolver: (h: string) => Promise<{ address: string }>,
): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  const limpo = host.trim().replace(/^\[|\]$/g, '');
  if (net.isIP(limpo) !== 0) return { ok: true };
  try {
    await resolver(limpo);
    return { ok: true };
  } catch (e) {
    const code = typeof (e as { code?: unknown } | null)?.code === 'string' ? (e as { code: string }).code : '';
    const sufixo = /^[A-Z0-9_]+$/.test(code) ? ` (${code})` : '';
    return {
      ok: false,
      mensagem: `Não foi possível resolver o endereço DNS do servidor SMTP${sufixo}. Verifique o nome do host.`,
    };
  }
}

/** Converte um erro do `smtp.ts` em categoria + mensagem segura em PT-BR (nunca ecoa senha). */
function classificarErroSmtp(
  e: unknown,
  modo: 'conexao' | 'envio',
): { categoria: CategoriaEnvioSmtp; mensagem: string } {
  if (e instanceof ErroEmail) {
    const codigoSmtp = e.codigoSmtp;
    const sufixoCodigo = typeof codigoSmtp === 'number' ? ` (SMTP ${codigoSmtp})` : '';
    if (e.etapa === 'auth' || e.codigo === CODIGOS_EMAIL.AUTENTICACAO) {
      return {
        categoria: 'autenticacao',
        mensagem: `Autenticação SMTP recusada pelo servidor${sufixoCodigo}. Confira usuário e senha.`,
      };
    }
    if (e.etapa === 'starttls' || e.etapa === 'tls' || e.codigo === CODIGOS_EMAIL.TLS_INDISPONIVEL) {
      return {
        categoria: 'tls',
        mensagem: `Falha na negociação TLS/STARTTLS com o servidor SMTP${sufixoCodigo}. Verifique a porta e o modo TLS.`,
      };
    }
    if (modo === 'envio' && e.etapa === 'mail_from') {
      if (codigoSmtp === 550 || codigoSmtp === 553 || (typeof codigoSmtp === 'number' && codigoSmtp >= 500 && codigoSmtp < 600)) {
        return {
          categoria: 'remetente_rejeitado',
          mensagem: `O servidor SMTP rejeitou o endereço de remetente informado${sufixoCodigo}. Verifique o domínio autorizado.`,
        };
      }
    }
    if (modo === 'envio' && e.etapa === 'rcpt_to') {
      if (typeof codigoSmtp === 'number' && codigoSmtp >= 500 && codigoSmtp < 600) {
        return {
          categoria: 'destinatario_rejeitado',
          mensagem: `O servidor SMTP rejeitou o endereço do destinatário informado${sufixoCodigo}.`,
        };
      }
    }
    if (e.codigo === CODIGOS_EMAIL.DADOS_INVALIDOS) {
      return {
        categoria: 'validacao',
        mensagem: 'Dados de remetente ou destinatário inválidos para envio SMTP.',
      };
    }
    if (e.codigo === CODIGOS_EMAIL.TEMPO_ESGOTADO) {
      return {
        categoria: 'rede_porta',
        mensagem: 'Tempo esgotado ao conectar ao servidor SMTP. Verifique o host, a porta e regras de firewall.',
      };
    }
    if (e.codigo === CODIGOS_EMAIL.CONEXAO) {
      return {
        categoria: 'rede_porta',
        mensagem: 'Não foi possível conectar à porta SMTP informada. Verifique o host, a porta e conectividade de saída.',
      };
    }
    return {
      categoria: 'rede_porta',
      mensagem: `O servidor SMTP recusou a operação${sufixoCodigo}.`,
    };
  }
  return {
    categoria: 'rede_porta',
    mensagem: 'Falha de rede ao se comunicar com o servidor SMTP.',
  };
}

function montarOpcoesCliente(cfg: ConfigDiagnosticoSmtp): OpcoesClienteSmtp {
  const usuario = cfg.usuario?.trim();
  const senha = cfg.senha;
  return {
    host: cfg.host.trim(),
    porta: cfg.porta,
    tls: cfg.tls,
    ...(usuario && senha ? { credencial: { usuario, senha } } : {}),
    timeoutMs: cfg.timeoutMs ?? TIMEOUT_SMTP_PADRAO_MS,
    permitirCredencialSemTls: cfg.permitirCredencialSemTls ?? false,
    ...(cfg.tlsOpcoes ? { tlsOpcoes: cfg.tlsOpcoes } : {}),
  };
}

/**
 * Testa DNS, conexão TCP/porta, negociação TLS/STARTTLS e autenticação SMTP (sem disparar e-mail).
 */
export async function testarConexaoSmtp(cfg: ConfigDiagnosticoSmtp): Promise<TestarConexaoSmtpResposta> {
  const inicio = Date.now();
  const erroVal = validarConfigBase(cfg);
  if (erroVal) {
    return { ok: false, categoria: 'validacao', mensagem: erroVal, latencia_ms: latenciaDesde(inicio) };
  }

  const resolver = cfg.resolverDns ?? ((h: string) => dns.lookup(h));
  const dnsRes = await verificarDns(cfg.host, resolver);
  if (!dnsRes.ok) {
    return { ok: false, categoria: 'dns', mensagem: dnsRes.mensagem, latencia_ms: latenciaDesde(inicio) };
  }

  try {
    await testarSessaoSmtp(montarOpcoesCliente(cfg));
    return {
      ok: true,
      categoria: 'ok',
      mensagem: 'Conexão TLS e autenticação SMTP validadas com sucesso.',
      latencia_ms: latenciaDesde(inicio),
    };
  } catch (e) {
    const classificado = classificarErroSmtp(e, 'conexao');
    const categoria: CategoriaConexaoSmtp =
      classificado.categoria === 'remetente_rejeitado' || classificado.categoria === 'destinatario_rejeitado'
        ? 'rede_porta'
        : classificado.categoria;
    return {
      ok: false,
      categoria,
      mensagem: classificado.mensagem,
      latencia_ms: latenciaDesde(inicio),
    };
  }
}

function montarMimeTeste(remetenteHeader: string, remetenteEmail: string, destinatario: string, agora: Date): string {
  const dominio = remetenteEmail.split('@')[1] || 'macuxifdv.com.br';
  const messageId = `<teste-${randomUUID()}@${dominio}>`;
  const corpo = [
    'Olá,',
    '',
    'Esta é uma mensagem de teste enviada pelo Macuxi FDV para confirmar a comunicação com o servidor SMTP configurado.',
    `Data/hora UTC: ${agora.toISOString()}`,
    '',
    'Nenhuma ação adicional é necessária.',
  ].join('\r\n');
  return [
    `From: ${remetenteHeader}`,
    `To: <${destinatario}>`,
    'Subject: =?UTF-8?B?W01hY3V4aSBGRFZdIFRlc3RlIGRlIGVudmlvIFNNVFA=?=',
    `Date: ${agora.toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    corpo,
    '',
  ].join('\r\n');
}

/**
 * Envia um e-mail de teste real pelo servidor SMTP e diferencia rejeição de remetente (`550`/`553`),
 * destinatário, autenticação, TLS, DNS e rede/porta.
 */
export async function enviarEmailTesteSmtp(
  cfg: ConfigDiagnosticoSmtp,
  destinatarioBruto: string,
): Promise<EnviarTesteSmtpResposta> {
  const inicio = Date.now();
  const erroVal = validarConfigBase(cfg);
  if (erroVal) {
    return {
      ok: false,
      categoria: 'validacao',
      mensagem: erroVal,
      aceita_pelo_servidor: false,
      latencia_ms: latenciaDesde(inicio),
    };
  }

  const destParse = EmailDestinatarioSchema.safeParse(destinatarioBruto);
  if (!destParse.success) {
    return {
      ok: false,
      categoria: 'validacao',
      mensagem: 'Informe um endereço de e-mail de destinatário válido para o teste.',
      aceita_pelo_servidor: false,
      latencia_ms: latenciaDesde(inicio),
    };
  }
  const destinatario = destParse.data;

  const remetenteBruto = cfg.remetente?.trim() ?? '';
  const remetente = lerRemetente(remetenteBruto);
  if (!remetente) {
    return {
      ok: false,
      categoria: 'validacao',
      mensagem: 'Endereço de remetente inválido (use "Nome <email@dominio>" ou "email@dominio").',
      aceita_pelo_servidor: false,
      latencia_ms: latenciaDesde(inicio),
    };
  }

  const resolver = cfg.resolverDns ?? ((h: string) => dns.lookup(h));
  const dnsRes = await verificarDns(cfg.host, resolver);
  if (!dnsRes.ok) {
    return {
      ok: false,
      categoria: 'dns',
      mensagem: dnsRes.mensagem,
      aceita_pelo_servidor: false,
      latencia_ms: latenciaDesde(inicio),
    };
  }

  const remetenteHeader = remetente.nome ? `${remetente.nome} <${remetente.email}>` : `<${remetente.email}>`;
  const mime = montarMimeTeste(remetenteHeader, remetente.email, destinatario, new Date());

  try {
    await enviarSmtp(montarOpcoesCliente(cfg), { de: remetente.email, para: destinatario }, mime);
    return {
      ok: true,
      categoria: 'ok',
      mensagem: MENSAGEM_SMTP_ACEITA,
      aceita_pelo_servidor: true,
      latencia_ms: latenciaDesde(inicio),
    };
  } catch (e) {
    const classificado = classificarErroSmtp(e, 'envio');
    return {
      ok: false,
      categoria: classificado.categoria,
      mensagem: classificado.mensagem,
      aceita_pelo_servidor: false,
      latencia_ms: latenciaDesde(inicio),
    };
  }
}
