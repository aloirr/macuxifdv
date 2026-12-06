/**
 * Regras puras, formatadores pt-BR/Manaus e cliente HTTP da tela `/config › Banco de Dados` (ADR 0091).
 *
 * - Zero cores literais; zero presets de servidor; zero segredos em estado persistido.
 * - `podeAtivarDestino`: ativa o botão "Ativar novo banco" SOMENTE quando `Testar conexão` ou
 *   `Copiar banco atual → novo banco` concluiu com sucesso para os MESMOS parâmetros atuais do formulário.
 */
import {
  AtivarBancoRespostaSchema,
  calcularHashParametrosDestino,
  CopiarBancoRespostaSchema,
  DestinoBancoSchema,
  PrepararBancoRespostaSchema,
  ProgressoOperacaoBancoSchema,
  ReverterBancoRespostaSchema,
  StatusBancoRespostaSchema,
  TestarBancoRespostaSchema,
  type AtivarBancoResposta,
  type CopiarBancoResposta,
  type DestinoBanco,
  type PapelBancoStatus,
  type PrepararBancoResposta,
  type ProgressoOperacaoBanco,
  type ReverterBancoResposta,
  type StatusBancoResposta,
  type TestarBancoResposta,
} from '@macuxi/platform-sdk';

import { noPortal } from './portal';
import { chamarPortal, TIMEOUTS_BANCO_PORTAL_MS } from './portal-api';
import { ROTAS_PORTAL } from './portal-rotas';

/** Caminhos oficiais da tela no portal `/config` (ADR 0091). */
export const CAMINHO_BANCO_DADOS = noPortal('/banco');
export const CAMINHO_BANCO_DADOS_ALIAS = noPortal('/banco-dados');

/** Intervalo de acompanhamento da cópia assíncrona em andamento (3 s, só enquanto `status === 'em_andamento'`). */
export const INTERVALO_OPERACAO_BANCO_MS = 3_000;

export const TEXTOS_BANCO_DADOS = {
  titulo: 'Banco de Dados',
  carregando: 'Carregando monitoramento do banco de dados…',
  semAcesso: 'Apenas o perfil Master da plataforma pode acessar o gerenciamento de banco de dados.',
  abaMonitoramento: 'Monitoramento',
  abaTrocar: 'Configurar e trocar servidor',
  avisoPrevalencia: 'A configuração salva na VM prevalece sobre os Secrets do GitHub em deploys futuros.',
  subtituloFormulario: 'Novo servidor PostgreSQL',
  tituloMaioresTabelas: 'Maiores tabelas / schemas',
  tituloPapeis: 'Papéis do PostgreSQL',
  tituloCopia: 'Copiar banco atual → novo banco',
  tituloConferencia: 'Conferência pós-cópia (Origem × Destino)',
  btnAtualizar: 'Atualizar',
  btnTestar: 'Testar conexão',
  btnPreparar: 'Preparar novo banco',
  btnCopiar: 'Copiar banco atual → novo banco',
  btnAtivar: 'Ativar novo banco',
  btnReverter: 'Reverter para banco anterior',
} as const;

export interface FormularioServidorBanco {
  host: string;
  porta: string;
  banco: string;
  volume_gib: string;
  admin_usuario: string;
  admin_senha: string;
  ca_pem: string;
}

export const FORMULARIO_SERVIDOR_INICIAL: FormularioServidorBanco = {
  host: '',
  porta: '5432',
  banco: 'macuxi',
  volume_gib: '40',
  admin_usuario: '',
  admin_senha: '',
  ca_pem: '',
};

const FORMATO_INTEIRO = new Intl.NumberFormat('pt-BR');
const FORMATO_DECIMAL = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** Formata bytes em KB/MB/GB/TB no padrão pt-BR (`8,9 GB`, `720 MB`). */
export function formatarBytesBanco(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < unidades.length - 1) {
    v /= 1024;
    i += 1;
  }
  return i <= 1 ? `${FORMATO_INTEIRO.format(Math.round(v))} ${unidades[i]}` : `${FORMATO_DECIMAL.format(v)} ${unidades[i]}`;
}

/** Formata inteiros em pt-BR (`3.120.840`). */
export function formatarInteiroPtBr(n: number): string {
  return FORMATO_INTEIRO.format(Math.max(0, Math.round(n)));
}

/** Formata carimbo ISO UTC no fuso oficial de Manaus (`dd/MM/yyyy às HH:mm`). */
export function formatarDataManausBanco(isoUtc: string | null | undefined): string {
  if (!isoUtc) return '—';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '—';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')}/${p('year')} às ${p('hour')}:${p('minute')}`;
}

/** Formata data curta em Manaus (`05/12 às 02:15`) para o subtítulo do KPI de backup. */
export function formatarDataCurtaManausBanco(isoUtc: string | null | undefined): string {
  if (!isoUtc) return 'Sem registro';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return 'Sem registro';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')} às ${p('hour')}:${p('minute')}`;
}

/** Converte o estado do formulário em payload `DestinoBanco` validado pelo Zod do SDK. */
export function montarDestinoDoFormulario(
  form: FormularioServidorBanco,
): { ok: true; destino: DestinoBanco; hash: string } | { ok: false; erro: string } {
  const bruto = {
    host: form.host.trim(),
    porta: Number(form.porta),
    banco: form.banco.trim(),
    volume_gib: Number(form.volume_gib),
    admin_usuario: form.admin_usuario.trim(),
    admin_senha: form.admin_senha,
    ...(form.ca_pem.trim() ? { ca_pem: form.ca_pem.trim() } : {}),
  };
  const r = DestinoBancoSchema.safeParse(bruto);
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente os dados do servidor destino.' };
  }
  return { ok: true, destino: r.data, hash: calcularHashParametrosDestino(r.data) };
}

/** Calcula o hash dos campos de destino (mesmo com senha vazia) para invalidar pré-validação ao editar campos. */
export function hashCamposDestino(form: FormularioServidorBanco): string {
  const porta = Number.parseInt(form.porta, 10);
  const volume = Number.parseInt(form.volume_gib, 10);
  return calcularHashParametrosDestino({
    host: form.host.trim(),
    porta: Number.isFinite(porta) ? porta : 5432,
    banco: form.banco.trim(),
    volume_gib: Number.isFinite(volume) ? volume : 40,
    admin_usuario: form.admin_usuario.trim(),
    ca_pem: form.ca_pem.trim() || null,
  });
}

/**
 * Trava de interface (RN-BD-09): "Ativar novo banco" só habilita após `Testar conexão` ou
 * `Copiar banco atual → novo banco` concluído com sucesso para o MESMO hash de parâmetros.
 */
export function podeAtivarServidor(estado: {
  hashAtual: string;
  hashValidado: string | null;
  operacaoId: string | null;
  copiaEmAndamento: boolean;
  copiaFalhou: boolean;
}): boolean {
  if (!estado.operacaoId || !estado.hashValidado) return false;
  if (estado.hashAtual !== estado.hashValidado) return false;
  if (estado.copiaEmAndamento || estado.copiaFalhou) return false;
  return true;
}

/** Descrição legível dos privilégios de cada papel oficial do Macuxi FDV (RF-BD-04 / PNG 05). */
export function descricaoPrivilegiosPapel(papel: PapelBancoStatus): string {
  if (!papel.ativo) return 'Ausente';
  if (papel.motivo_desvio) return papel.motivo_desvio;
  if (papel.nome === 'macuxi_portal') return 'Exclusivo plataforma.sa_*';
  if (papel.nome === 'macuxi_manutencao') return 'Herdado pelo admin (B1)';
  return 'Padrão (sem superuser / bypassrls)';
}

/** Descrição da coluna RLS para cada papel oficial do Macuxi FDV (RF-BD-04 / PNG 05). */
export function descricaoRlsPapel(papel: PapelBancoStatus, tabelasProtegidas: number, violacoes: number): string {
  if (!papel.ativo) return '—';
  if (papel.nome === 'macuxi_portal') {
    return papel.grants_tabela === 0 ? 'Sem grant em tabelas' : `${papel.grants_tabela} grant(s) em tabela`;
  }
  if (papel.nome === 'macuxi_manutencao') return 'Manutenção controlada';
  return violacoes === 0
    ? `${formatarInteiroPtBr(tabelasProtegidas)} tabelas · 0 violações`
    : `${formatarInteiroPtBr(tabelasProtegidas)} tabelas · ${violacoes} violação(ões)`;
}

/** Confere se a versão do pgvector atende `>= 0.8` (RN-BD-07). */
export function vectorConforme(versao: string | null): boolean {
  if (!versao) return false;
  const m = /^(\d+)\.(\d+)/.exec(versao.trim());
  if (!m) return false;
  return Number(m[1]) > 0 || Number(m[2]) >= 8;
}

/** Duração legível entre dois carimbos UTC (`2m 18s` / `45s`). */
export function formatarDuracaoOperacao(inicioIso: string, fimIso: string | null): string | null {
  if (!fimIso) return null;
  const ms = new Date(fimIso).getTime() - new Date(inicioIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const seg = Math.max(1, Math.round(ms / 1000));
  const min = Math.floor(seg / 60);
  const resto = seg % 60;
  return min > 0 ? `${min}m ${resto}s` : `${seg}s`;
}

// ---------- Chamadas HTTP tipadas ----------

export function lerStatusBanco(uso = true): Promise<StatusBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoStatus, { schema: StatusBancoRespostaSchema, uso });
}

export function testarConexaoBanco(destino: DestinoBanco): Promise<TestarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoTestar, {
    metodo: 'POST',
    corpo: { destino, modo_preparo: 'completo' },
    schema: TestarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.testar,
  });
}

export function prepararNovoBanco(entrada: {
  operacao_id: string;
  destino: DestinoBanco;
  modo_preparo: 'superadmin' | 'completo';
  confirmar_sobrescrita?: boolean;
  senha_superadmin?: string;
  codigo_totp?: string | null;
}): Promise<PrepararBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoPreparar, {
    metodo: 'POST',
    corpo: entrada,
    schema: PrepararBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.preparar,
  });
}

export function iniciarCopiaBanco(entrada: {
  operacao_id?: string;
  destino: DestinoBanco;
  confirmar_sobrescrita?: boolean;
  senha_superadmin: string;
  codigo_totp?: string | null;
}): Promise<CopiarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoCopiar, {
    metodo: 'POST',
    corpo: entrada,
    schema: CopiarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.copiar,
  });
}

export function lerProgressoOperacaoBanco(operacaoId: string): Promise<ProgressoOperacaoBanco> {
  return chamarPortal(ROTAS_PORTAL.bancoOperacao(operacaoId), {
    schema: ProgressoOperacaoBancoSchema,
    uso: false,
  });
}

export function ativarNovoBanco(entrada: {
  operacao_id: string;
  destino: DestinoBanco;
  senha_superadmin: string;
  codigo_totp?: string | null;
}): Promise<AtivarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoAtivar, {
    metodo: 'POST',
    corpo: entrada,
    schema: AtivarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.ativar,
  });
}

export function reverterParaBancoAnterior(entrada: {
  senha_superadmin: string;
  codigo_totp?: string | null;
  motivo?: string;
}): Promise<ReverterBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoReverter, {
    metodo: 'POST',
    corpo: entrada,
    schema: ReverterBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.reverter,
  });
}
