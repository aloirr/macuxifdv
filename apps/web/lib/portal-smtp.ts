/**
 * Regras puras, diagnósticos, formatadores pt-BR/Manaus e cliente HTTP do Painel E-mail (SMTP)
 * (`/config/smtp` na Plataforma e etapa SMTP da `Primeira configuração`).
 *
 * Garantias:
 * - Zero presets/sugestões não autorizadas de host, porta ou provedor (campos iniciam vazios);
 * - Zero vazamento de credenciais: a senha nunca é exibida após salvar (`StatusSmtp` só expõe `tem_senha: boolean`);
 * - Na edição com `tem_senha = true`, senha vazia omite o campo para preservar a senha cifrada na VM;
 * - Separação explícita entre `Testar conexão e autenticação` (rede/DNS/TLS/login) e `Enviar e-mail de teste`
 *   (exige destinatário preenchido e diferencia `remetente_rejeitado`, `destinatario_rejeitado` e aceite 250 OK).
 */
import {
  CODIGOS_SETUP_SMTP,
  ConfigSmtpEntradaSchema,
  EnviarTesteSmtpEntradaSchema,
  EnviarTesteSmtpRespostaSchema,
  MENSAGEM_SMTP_ACEITA,
  PROXY_BASE,
  StatusSmtpSchema,
  TestarConexaoSmtpRespostaSchema,
  type CategoriaConexaoSmtp,
  type CategoriaEnvioSmtp,
  type ConfigSmtpEntrada,
  type EnviarTesteSmtpEntrada,
  type EnviarTesteSmtpResposta,
  type EscopoSmtp,
  type StatusSmtp,
  type TestarConexaoSmtpResposta,
  type TlsSmtpPainel,
  type UltimoTesteSmtp,
} from '@macuxi/platform-sdk';
import type { ZodType } from 'zod';

import { noPortal } from './portal';
import { chamarPortal, ErroPortal, lerErroDaApi, MENSAGEM_FORMATO, MENSAGEM_SEM_CONEXAO } from './portal-api';
import { ROTAS_PORTAL, ROTAS_SETUP_PROXY } from './portal-rotas';

/** Caminho oficial da tela E-mail (SMTP) no portal `/config`. */
export const CAMINHO_SMTP = noPortal('/smtp');

export type ModoPainelSmtp = 'plataforma' | 'setup';

export const OPCOES_TLS_SMTP: ReadonlyArray<{ valor: TlsSmtpPainel; rotulo: string }> = [
  { valor: 'starttls', rotulo: 'STARTTLS (porta 587)' },
  { valor: 'tls', rotulo: 'TLS implícito (porta 465)' },
];

export const OPCOES_ESCOPO_SMTP: ReadonlyArray<{ valor: EscopoSmtp; rotulo: string }> = [
  { valor: 'produto', rotulo: 'Aplicar somente neste produto' },
  { valor: 'ambos', rotulo: 'Compartilhar entre Macuxi ERP e Macuxi FDV' },
];

export const TEXTOS_SMTP = {
  titulo: 'E-mail (SMTP)',
  tituloPagina: 'E-mail transacional (SMTP)',
  carregando: 'Carregando configuração de e-mail (SMTP)…',
  semAcesso: 'Apenas o perfil Master da plataforma pode gerenciar as configurações de e-mail SMTP.',
  placeholderHost: 'Ex.: smtp.provedor.com',
  placeholderPorta: '587 ou 465',
  placeholderUsuario: 'Usuário ou chave SMTP',
  placeholderSenhaManter: 'Deixe vazio para manter a senha atual',
  placeholderSenhaObrigatoria: 'Informe a senha SMTP',
  placeholderRemetente: 'Macuxi <nao-responda@seudominio.com.br>',
  placeholderDestinatario: 'destino-teste@seudominio.com.br',
  btnSalvar: 'Salvar e ativar SMTP',
  btnTestarConexao: 'Testar conexão e autenticação',
  btnEnviarTeste: 'Enviar e-mail de teste',
  btnPendente: 'Deixar pendente',
  btnVoltarPainel: 'Voltar ao painel',
} as const;

export interface FormularioSmtp {
  host: string;
  porta: string;
  tls: TlsSmtpPainel;
  usuario: string;
  senha: string;
  remetente: string;
  destinatario: string;
  escopo: EscopoSmtp;
}

/** Estado inicial sem presets não autorizados (nenhum host, porta ou provedor preenchido). */
export const FORMULARIO_SMTP_INICIAL: FormularioSmtp = {
  host: '',
  porta: '',
  tls: 'starttls',
  usuario: '',
  senha: '',
  remetente: '',
  destinatario: '',
  escopo: 'produto',
};

/** Preenche o formulário a partir do status retornado pela API, mantendo a senha sempre vazia. */
export function formularioSmtpDeStatus(status: StatusSmtp | null | undefined): FormularioSmtp {
  if (!status) return { ...FORMULARIO_SMTP_INICIAL };
  return {
    host: status.host ?? '',
    porta: status.porta ? String(status.porta) : '',
    tls: status.tls ?? 'starttls',
    usuario: status.usuario ?? '',
    senha: '',
    remetente: status.remetente ?? '',
    destinatario: '',
    escopo: status.escopo ?? 'produto',
  };
}

/** Monta e valida o payload de `ConfigSmtpEntrada` (omite `senha` vazia quando `temSenha` é true). */
export function montarConfigSmtpEntrada(
  form: FormularioSmtp,
  op: { temSenha: boolean; exigirSenha: boolean },
): { ok: true; dados: ConfigSmtpEntrada } | { ok: false; erro: string } {
  const portaTexto = form.porta.trim();
  if (!portaTexto || !/^\d+$/.test(portaTexto)) {
    return { ok: false, erro: 'Informe a porta SMTP (ex.: 587 ou 465).' };
  }
  const senhaLimpa = form.senha;
  if (op.exigirSenha && !op.temSenha && !senhaLimpa) {
    return { ok: false, erro: 'Informe a senha SMTP.' };
  }
  const bruto = {
    host: form.host.trim(),
    porta: Number(portaTexto),
    tls: form.tls,
    usuario: form.usuario.trim(),
    ...(senhaLimpa ? { senha: senhaLimpa } : {}),
    remetente: form.remetente.trim(),
    escopo: form.escopo,
  };
  const r = ConfigSmtpEntradaSchema.safeParse(bruto);
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente os campos de SMTP.' };
  }
  return { ok: true, dados: r.data };
}

/** Monta e valida o payload de `EnviarTesteSmtpEntrada` (sempre exige destinatário preenchido). */
export function montarEnviarTesteSmtpEntrada(
  form: FormularioSmtp,
  op: { temSenha: boolean },
): { ok: true; dados: EnviarTesteSmtpEntrada } | { ok: false; erro: string } {
  const destinatario = form.destinatario.trim();
  if (!destinatario) {
    return { ok: false, erro: 'Destinatário obrigatório para enviar e-mail de teste.' };
  }
  const base = montarConfigSmtpEntrada(form, { temSenha: op.temSenha, exigirSenha: !op.temSenha });
  if (!base.ok) return base;
  const r = EnviarTesteSmtpEntradaSchema.safeParse({ ...base.dados, destinatario });
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Informe um e-mail de destinatário válido.' };
  }
  return { ok: true, dados: r.data };
}

export interface DiagnosticoSmtpVisual {
  tom: 'ok' | 'aviso' | 'erro' | 'neutro';
  titulo: string;
  detalhe: string;
  categoria?: CategoriaEnvioSmtp | CategoriaConexaoSmtp;
  latenciaMs?: number;
}

const ROTULO_CATEGORIA_SMTP: Record<CategoriaEnvioSmtp, string> = {
  ok: 'Conexão validada',
  dns: 'Falha de DNS',
  rede_porta: 'Falha de rede / porta bloqueada',
  tls: 'Falha de TLS / STARTTLS',
  autenticacao: 'Falha de autenticação SMTP',
  remetente_rejeitado: 'Remetente (From) rejeitado pelo servidor SMTP',
  destinatario_rejeitado: 'Destinatário rejeitado pelo servidor SMTP',
  validacao: 'Dados SMTP inválidos',
};

/** Transforma a resposta de `POST .../testar-conexao` em diagnóstico visual objetivo com categoria e latência. */
export function descreverDiagnosticoConexao(resp: TestarConexaoSmtpResposta): DiagnosticoSmtpVisual {
  const latencia = `${resp.latencia_ms} ms`;
  if (resp.ok) {
    return {
      tom: 'ok',
      titulo: `Conexão e autenticação validadas (${latencia}).`,
      detalhe: resp.mensagem || 'DNS, porta TCP, negociação TLS e login SMTP passaram sem erro.',
      categoria: resp.categoria,
      latenciaMs: resp.latencia_ms,
    };
  }
  return {
    tom: 'erro',
    titulo: `${ROTULO_CATEGORIA_SMTP[resp.categoria]} (${latencia}).`,
    detalhe: resp.mensagem || 'Confira servidor, porta, segurança TLS e credenciais SMTP.',
    categoria: resp.categoria,
    latenciaMs: resp.latencia_ms,
  };
}

/** Transforma a resposta de `POST .../enviar-teste` em diagnóstico visual claro (aceite SMTP ≠ entrega final). */
export function descreverDiagnosticoEnvio(resp: EnviarTesteSmtpResposta, destinatario?: string): DiagnosticoSmtpVisual {
  const latencia = `${resp.latencia_ms} ms`;
  if (resp.ok && resp.aceita_pelo_servidor) {
    const alvo = destinatario?.trim() ? ` para ${destinatario.trim()}` : '';
    return {
      tom: 'ok',
      titulo: `Mensagem aceita pelo servidor SMTP${alvo} (${latencia}).`,
      detalhe: resp.mensagem && /aceita pelo servidor smtp/i.test(resp.mensagem) ? resp.mensagem : MENSAGEM_SMTP_ACEITA,
      categoria: resp.categoria,
      latenciaMs: resp.latencia_ms,
    };
  }
  return {
    tom: 'erro',
    titulo: `${ROTULO_CATEGORIA_SMTP[resp.categoria]} (${latencia}).`,
    detalhe: resp.mensagem || 'O servidor SMTP não aceitou o envio de teste.',
    categoria: resp.categoria,
    latenciaMs: resp.latencia_ms,
  };
}

/** Formata o carimbo do último teste em Manaus (`dd/MM HHhMM`). */
export function formatarDataCurtaManausSmtp(isoUtc: string | null | undefined): string {
  if (!isoUtc) return 'Sem teste';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return 'Sem teste';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')} ${p('hour')}h${p('minute')}`;
}

export function resumoUltimoTesteSmtp(ultimoTeste: UltimoTesteSmtp | undefined): { valor: string; subtitulo: string } {
  if (!ultimoTeste) return { valor: 'Sem registro', subtitulo: 'Nenhum teste executado' };
  const data = formatarDataCurtaManausSmtp(ultimoTeste.em);
  if (ultimoTeste.ok) {
    return {
      valor: data,
      subtitulo: ultimoTeste.tipo === 'envio' ? 'Aceita pelo servidor SMTP' : 'Conexão e autenticação validadas',
    };
  }
  return {
    valor: data,
    subtitulo: ROTULO_CATEGORIA_SMTP[ultimoTeste.categoria] ?? 'Falha no último teste',
  };
}

export function rotuloEscopoSmtp(escopo: EscopoSmtp | undefined): string {
  return escopo === 'ambos' ? 'Compartilhado (ERP + FDV)' : 'Somente este produto';
}

export function rotuloTlsSmtp(tls: TlsSmtpPainel | undefined): string {
  if (tls === 'tls') return 'TLS implícito';
  if (tls === 'starttls') return 'STARTTLS';
  return 'Não definido';
}

/** Erro indica que a conta Master exige 2FA TOTP para alterar SMTP na Plataforma. */
export function erroExigeTotpSmtp(e: unknown): boolean {
  return e instanceof ErroPortal && (e.codigo === 'TOTP_OBRIGATORIO' || e.codigo === 'TOTP_INVALIDO');
}

/** Erro indica que a senha SMTP é obrigatória (primeira gravação sem senha no cofre). */
export function erroExigeSenhaSmtp(e: unknown): boolean {
  return e instanceof ErroPortal && e.codigo === CODIGOS_SETUP_SMTP.smtpSenhaObrigatoria;
}

// ---------- Cliente HTTP (Setup via cookie/token + Plataforma via Bearer) ----------

const TIMEOUT_SMTP_MS = 45_000;

async function chamarRotaSetup<T>(
  metodo: 'GET' | 'POST',
  caminho: string,
  op: { corpo?: unknown; schema: ZodType<T>; tokenSetup?: string | null; timeoutMs?: number },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (op.corpo !== undefined) headers['content-type'] = 'application/json';
  if (op.tokenSetup) headers['x-macuxi-setup-token'] = op.tokenSetup;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), op.timeoutMs ?? TIMEOUT_SMTP_MS);
  let res: Response;
  try {
    res = await fetch(`${PROXY_BASE}${caminho}`, {
      method: metodo,
      headers,
      body: op.corpo === undefined ? undefined : JSON.stringify(op.corpo),
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch {
    throw new ErroPortal(0, 'sem_conexao', MENSAGEM_SEM_CONEXAO);
  } finally {
    clearTimeout(timer);
  }
  let dados: unknown = null;
  try {
    dados = await res.json();
  } catch {
    dados = null;
  }
  if (!res.ok) throw lerErroDaApi(res.status, dados);
  const validado = op.schema.safeParse(dados);
  if (!validado.success) throw new ErroPortal(res.status, 'FORMATO_INVALIDO', MENSAGEM_FORMATO);
  return validado.data;
}

export function lerStatusSmtp(modo: ModoPainelSmtp, tokenSetup?: string | null): Promise<StatusSmtp> {
  if (modo === 'setup') {
    return chamarRotaSetup('GET', ROTAS_SETUP_PROXY.smtp, { schema: StatusSmtpSchema, tokenSetup });
  }
  return chamarPortal(ROTAS_PORTAL.smtpStatus, { schema: StatusSmtpSchema, uso: true });
}

export function testarConexaoSmtp(
  modo: ModoPainelSmtp,
  entrada: ConfigSmtpEntrada,
  tokenSetup?: string | null,
): Promise<TestarConexaoSmtpResposta> {
  if (modo === 'setup') {
    return chamarRotaSetup('POST', ROTAS_SETUP_PROXY.smtpTestarConexao, {
      corpo: entrada,
      schema: TestarConexaoSmtpRespostaSchema,
      tokenSetup,
    });
  }
  return chamarPortal(ROTAS_PORTAL.smtpTestarConexao, {
    metodo: 'POST',
    corpo: entrada,
    schema: TestarConexaoSmtpRespostaSchema,
    timeoutMs: TIMEOUT_SMTP_MS,
  });
}

export function enviarTesteSmtp(
  modo: ModoPainelSmtp,
  entrada: EnviarTesteSmtpEntrada,
  tokenSetup?: string | null,
): Promise<EnviarTesteSmtpResposta> {
  if (modo === 'setup') {
    return chamarRotaSetup('POST', ROTAS_SETUP_PROXY.smtpEnviarTeste, {
      corpo: entrada,
      schema: EnviarTesteSmtpRespostaSchema,
      tokenSetup,
    });
  }
  return chamarPortal(ROTAS_PORTAL.smtpEnviarTeste, {
    metodo: 'POST',
    corpo: entrada,
    schema: EnviarTesteSmtpRespostaSchema,
    timeoutMs: TIMEOUT_SMTP_MS,
  });
}

export function salvarSmtp(
  modo: ModoPainelSmtp,
  entrada: ConfigSmtpEntrada,
  op: { tokenSetup?: string | null; codigoTotp?: string | null } = {},
): Promise<StatusSmtp> {
  if (modo === 'setup') {
    return chamarRotaSetup('POST', ROTAS_SETUP_PROXY.smtpSalvar, {
      corpo: entrada,
      schema: StatusSmtpSchema,
      tokenSetup: op.tokenSetup,
      timeoutMs: 60_000,
    });
  }
  return chamarPortal(ROTAS_PORTAL.smtpSalvar, {
    metodo: 'POST',
    corpo: {
      ...entrada,
      ...(op.codigoTotp ? { codigo_totp: op.codigoTotp } : {}),
    },
    schema: StatusSmtpSchema,
    timeoutMs: 60_000,
  });
}

export function marcarSmtpPendente(
  modo: ModoPainelSmtp,
  op: { tokenSetup?: string | null; codigoTotp?: string | null } = {},
): Promise<StatusSmtp> {
  if (modo === 'setup') {
    return chamarRotaSetup('POST', ROTAS_SETUP_PROXY.smtpPendente, {
      corpo: {},
      schema: StatusSmtpSchema,
      tokenSetup: op.tokenSetup,
    });
  }
  return chamarPortal(ROTAS_PORTAL.smtpPendente, {
    metodo: 'POST',
    corpo: op.codigoTotp ? { codigo_totp: op.codigoTotp } : {},
    schema: StatusSmtpSchema,
    timeoutMs: 60_000,
  });
}
