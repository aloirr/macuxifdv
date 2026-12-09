/**
 * Regras puras e cliente HTTP do assistente de `Primeira configuração` (`/primeira-configuracao`, `/v1/setup/*`).
 *
 * Garantias:
 * - Zero presets não autorizados de host/porta/banco/provedor;
 * - Cookie `macuxi_setup_sessao` encaminhado automaticamente via `credentials: 'same-origin'` no `/api-proxy/setup/*`
 *   (com suporte opcional a header `x-macuxi-setup-token` apenas em memória durante a sessão);
 * - Nunca reabre em `operacao` nem em `manutencao_banco`: `lerEstadoSetupCliente` consulta `/v1/saude` quando
 *   `/v1/setup/estado` devolve `403 SETUP_ENCERRADO` para distinguir `manutencao_banco` de `operacao`.
 */
import {
  AtivarBancoRespostaSchema,
  CODIGOS_SETUP_SMTP,
  ConcluirSetupEntradaSchema,
  DestinoBancoSchema,
  EstadoSetupSchema,
  ModoServidorSchema,
  PrepararBancoRespostaSchema,
  ProgressoOperacaoBancoSchema,
  PROXY_BASE,
  TestarBancoRespostaSchema,
  type AtivarBancoResposta,
  type ConcluirSetupEntrada,
  type DestinoBanco,
  type EstadoSetup,
  type ModoServidor,
  type PrepararBancoResposta,
  type ProgressoOperacaoBanco,
  type TestarBancoResposta,
} from '@macuxi/platform-sdk';
import { z, type ZodType } from 'zod';

import { ErroPortal, lerErroDaApi, MENSAGEM_FORMATO, MENSAGEM_SEM_CONEXAO } from './portal-api';
import { ROTAS_SETUP_PROXY } from './portal-rotas';

/** Comando local na VM exibido na etapa de autorização temporária do Macuxi FDV. */
export const COMANDO_CODIGO_SETUP_FDV = 'sudo macuxi-setup codigo --produto fdv';

export const TEXTOS_SETUP = {
  marcaTitulo: 'Macuxi FDV · Primeira configuração',
  tituloAcesso: 'Autorização da instalação',
  metaAcesso: 'Gere o código no terminal da VM e informe abaixo para abrir o painel.',
  tituloPainel: 'Primeira configuração do servidor',
  tituloConcluir: 'Concluir instalação',
  metaPainel: 'Configure Banco de Dados e E-mail (SMTP) em qualquer ordem.',
  metaConcluir: 'Banco pronto. Crie o 1º Superadmin para entrar em operação.',
  tituloManutencao: 'Serviço em manutenção',
  mensagemManutencao:
    'A primeira configuração já foi encerrada nesta instalação. O banco de dados está temporariamente indisponível; o assistente não é reaberto em queda do banco.',
  btnValidarCodigo: 'Validar código e continuar',
  btnConfigurarBanco: 'Configurar Banco de Dados',
  btnConfigurarSmtp: 'Configurar E-mail (SMTP)',
  btnBancoCurto: 'Banco de Dados',
  btnSmtpCurto: 'E-mail (SMTP)',
  btnConcluirSetup: 'Criar Superadmin e encerrar',
  btnTestarBanco: '1. Conectar e testar',
  btnPrepararBanco: '2. Criar e preparar banco',
  btnAtivarBanco: '4. Ativar banco',
  btnVoltarPainel: 'Voltar ao painel',
} as const;

export interface FormularioBancoSetup {
  host: string;
  porta: string;
  banco: string;
  volume_gib: string;
  admin_usuario: string;
  admin_senha: string;
  ca_pem: string;
}

/** Estado inicial sem presets não autorizados de servidor/porta/banco. */
export const FORMULARIO_BANCO_SETUP_INICIAL: FormularioBancoSetup = {
  host: '',
  porta: '',
  banco: '',
  volume_gib: '',
  admin_usuario: '',
  admin_senha: '',
  ca_pem: '',
};

export interface FormularioSuperadminSetup {
  nome: string;
  email: string;
  senha: string;
}

export const FORMULARIO_SUPERADMIN_INICIAL: FormularioSuperadminSetup = {
  nome: '',
  email: '',
  senha: '',
};

export const AutorizarSetupRespostaSchema = z.object({
  ok: z.literal(true),
  autorizado: z.literal(true),
  token: z.string().min(1).optional(),
  expira_em: z.string().min(1),
});
export type AutorizarSetupResposta = z.infer<typeof AutorizarSetupRespostaSchema>;

export const ConcluirSetupRespostaSchema = z.object({
  ok: z.literal(true),
  produto: z.literal('fdv'),
  concluido_em: z.string().optional(),
  super_admin_id: z.string().nullable().optional(),
});
export type ConcluirSetupResposta = z.infer<typeof ConcluirSetupRespostaSchema>;

const SaudeModoSchema = z.object({
  modo: ModoServidorSchema.optional(),
});

export type ResultadoEstadoSetup =
  | { tipo: 'primeira_configuracao'; estado: EstadoSetup }
  | { tipo: 'manutencao_banco' }
  | { tipo: 'operacao' };

/** Valida e monta o payload `DestinoBanco` para o setup inicial (sem presets). */
export function montarDestinoBancoSetup(
  form: FormularioBancoSetup,
): { ok: true; destino: DestinoBanco } | { ok: false; erro: string } {
  const portaTexto = form.porta.trim();
  const volumeTexto = form.volume_gib.trim();
  if (!portaTexto || !/^\d+$/.test(portaTexto)) {
    return { ok: false, erro: 'Informe a porta do PostgreSQL (ex.: 5432).' };
  }
  const volume = volumeTexto ? Number(volumeTexto) : 20;
  const r = DestinoBancoSchema.safeParse({
    host: form.host.trim(),
    porta: Number(portaTexto),
    banco: form.banco.trim(),
    volume_gib: volume,
    admin_usuario: form.admin_usuario.trim(),
    admin_senha: form.admin_senha,
    ...(form.ca_pem.trim() ? { ca_pem: form.ca_pem.trim() } : {}),
  });
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente os dados do banco de dados.' };
  }
  return { ok: true, destino: r.data };
}

/** Valida o formulário do 1º Superadmin (exige banco ativo e senha >= 8 caracteres, com letras e caractere especial). */
export function validarSuperadminSetup(
  estado: EstadoSetup,
  form: FormularioSuperadminSetup,
): { ok: true; entrada: ConcluirSetupEntrada } | { ok: false; erro: string } {
  if (estado.etapas.banco !== 'ativo') {
    return { ok: false, erro: 'Configure e ative o banco de dados antes de criar o primeiro Superadmin.' };
  }
  const r = ConcluirSetupEntradaSchema.safeParse({
    nome: form.nome,
    email: form.email,
    senha: form.senha,
  });
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha nome, e-mail válido e senha com no mínimo 8 caracteres, com letras e caractere especial.' };
  }
  return { ok: true, entrada: r.data };
}

/** Calcula contagem e texto de progresso das 3 etapas do painel de Primeira Configuração. */
export function resumoProgressoSetup(estado: EstadoSetup): {
  prontas: number;
  rotuloProgresso: string;
  superadminLiberado: boolean;
} {
  const prontas =
    (estado.etapas.banco === 'ativo' ? 1 : 0) +
    (estado.etapas.smtp === 'ativo' ? 1 : 0) +
    (estado.etapas.superadmin === 'concluido' ? 1 : 0);
  const superadminLiberado = estado.etapas.banco === 'ativo';
  const sufixo = estado.etapas.banco === 'ativo' && estado.etapas.smtp !== 'ativo' ? ' (SMTP opcional)' : '';
  return {
    prontas,
    rotuloProgresso: `${prontas} de 3 etapas prontas${sufixo}`,
    superadminLiberado,
  };
}

// ---------- Cliente HTTP de `/v1/setup/*` via `/api-proxy` ----------

async function chamarApiSetup<T>(
  metodo: 'GET' | 'POST',
  caminho: string,
  op: { corpo?: unknown; schema: ZodType<T>; tokenSetup?: string | null; timeoutMs?: number },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (op.corpo !== undefined) headers['content-type'] = 'application/json';
  if (op.tokenSetup) headers['x-macuxi-setup-token'] = op.tokenSetup;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), op.timeoutMs ?? 30_000);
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
  let corpo: unknown = null;
  try {
    corpo = await res.json();
  } catch {
    corpo = null;
  }
  if (!res.ok) throw lerErroDaApi(res.status, corpo);
  const parsed = op.schema.safeParse(corpo);
  if (!parsed.success) throw new ErroPortal(res.status, 'FORMATO_INVALIDO', MENSAGEM_FORMATO);
  return parsed.data;
}

/** Consulta silenciosa de `/api-proxy/saude` para detectar `primeira_configuracao` ou `manutencao_banco`. */
export async function lerModoServidorCliente(): Promise<ModoServidor | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await fetch(`${PROXY_BASE}${ROTAS_SETUP_PROXY.saude}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const dados: unknown = await res.json().catch(() => null);
    const parsed = SaudeModoSchema.safeParse(dados);
    return parsed.success && parsed.data.modo ? parsed.data.modo : 'operacao';
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Lê o estado oficial de `/v1/setup/estado`; em `403 SETUP_ENCERRADO`, distingue `manutencao_banco` de `operacao`. */
export async function lerEstadoSetupCliente(tokenSetup?: string | null): Promise<ResultadoEstadoSetup> {
  try {
    const estado = await chamarApiSetup('GET', ROTAS_SETUP_PROXY.estado, {
      schema: EstadoSetupSchema,
      tokenSetup,
    });
    if (estado.modo === 'primeira_configuracao') {
      return { tipo: 'primeira_configuracao', estado };
    }
    if (estado.modo === 'manutencao_banco') {
      return { tipo: 'manutencao_banco' };
    }
    return { tipo: 'operacao' };
  } catch (e) {
    if (e instanceof ErroPortal && (e.status === 403 || e.codigo === CODIGOS_SETUP_SMTP.setupEncerrado)) {
      const modo = await lerModoServidorCliente();
      return modo === 'manutencao_banco' ? { tipo: 'manutencao_banco' } : { tipo: 'operacao' };
    }
    throw e;
  }
}

export function autorizarSessaoSetup(codigo: string): Promise<AutorizarSetupResposta> {
  return chamarApiSetup('POST', ROTAS_SETUP_PROXY.autorizar, {
    corpo: { codigo: codigo.trim() },
    schema: AutorizarSetupRespostaSchema,
  });
}

export function testarBancoSetup(destino: DestinoBanco, tokenSetup?: string | null): Promise<TestarBancoResposta> {
  return chamarApiSetup('POST', ROTAS_SETUP_PROXY.bancoTestar, {
    corpo: { destino, modo_preparo: 'primeira_instalacao' },
    schema: TestarBancoRespostaSchema,
    tokenSetup,
    timeoutMs: 45_000,
  });
}

export function prepararBancoSetup(
  entrada: { operacao_id: string; destino: DestinoBanco; confirmar_sobrescrita?: boolean },
  tokenSetup?: string | null,
): Promise<PrepararBancoResposta> {
  return chamarApiSetup('POST', ROTAS_SETUP_PROXY.bancoPreparar, {
    corpo: {
      operacao_id: entrada.operacao_id,
      destino: entrada.destino,
      modo_preparo: 'primeira_instalacao',
      confirmar_sobrescrita: entrada.confirmar_sobrescrita ?? false,
    },
    schema: PrepararBancoRespostaSchema,
    tokenSetup,
    timeoutMs: 180_000,
  });
}

export function lerOperacaoBancoSetup(
  operacaoId: string,
  tokenSetup?: string | null,
): Promise<ProgressoOperacaoBanco> {
  return chamarApiSetup('GET', ROTAS_SETUP_PROXY.bancoOperacao(operacaoId), {
    schema: ProgressoOperacaoBancoSchema,
    tokenSetup,
  });
}

export function ativarBancoSetup(
  entrada: { operacao_id: string; destino: DestinoBanco },
  tokenSetup?: string | null,
): Promise<AtivarBancoResposta> {
  return chamarApiSetup('POST', ROTAS_SETUP_PROXY.bancoAtivar, {
    corpo: entrada,
    schema: AtivarBancoRespostaSchema,
    tokenSetup,
    timeoutMs: 120_000,
  });
}

export function concluirPrimeiraConfiguracao(
  entrada: ConcluirSetupEntrada,
  tokenSetup?: string | null,
): Promise<ConcluirSetupResposta> {
  return chamarApiSetup('POST', ROTAS_SETUP_PROXY.concluir, {
    corpo: entrada,
    schema: ConcluirSetupRespostaSchema,
    tokenSetup,
    timeoutMs: 90_000,
  });
}
