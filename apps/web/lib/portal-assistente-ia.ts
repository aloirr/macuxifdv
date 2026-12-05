/**
 * Regras puras, formatadores pt-BR/Manaus e cliente HTTP da tela `/config › Assistente IA`
 * (ADR 0090, RF-IA-01..05, RN-IA-01..05, RN-IA-07, RN-IA-12).
 *
 * - Zero cores literais; zero segredos persistidos no cliente.
 * - Lista oficial de provedores vem diretamente de `CATALOGO_PROVEDORES_IA` do SDK (Claude com `claude-haiku-5-5` e
 *   `claude-sonnet-5-5`, mais ID customizado).
 * - Selo só na exceção: estados normais (`Ativa` / `Normal`) retornam `tom: null` (texto limpo, sem badge verde).
 */
import {
  AtualizarEmpresaIaEntradaSchema,
  AtualizarUsuarioCotaIaEntradaSchema,
  CATALOGO_PROVEDORES_IA,
  MonitoramentoIaRespostaSchema,
  PainelConfigIaRespostaSchema,
  PERIODOS_MONITORAMENTO_IA,
  ProvedorIaResumoSchema,
  ResumoExecutivoIaSchema,
  ROTULOS_PERIODO_IA,
  SalvarProvedorIaEntradaSchema,
  TestarProvedorIaRespostaSchema,
  TravasFinanceirasIaSchema,
  type AtualizarEmpresaIaEntrada,
  type AtualizarUsuarioCotaIaEntrada,
  type CatalogoProvedorIa,
  type MonitoramentoIaResposta,
  type PainelConfigIaResposta,
  type PeriodoMonitoramentoIa,
  type ProvedorIa,
  type ProvedorIaResumo,
  type ResumoExecutivoIa,
  type SalvarProvedorIaEntrada,
  type TestarProvedorIaResposta,
  type TravasFinanceirasIa,
} from '@macuxi/platform-sdk';

import { noPortal } from './portal';
import { chamarPortal } from './portal-api';
import { ROTAS_PORTAL } from './portal-rotas';

/** Caminho canônico da tela no portal `/config` (ADR 0090). */
export const CAMINHO_ASSISTENTE_IA = noPortal('/ia');

export const TEXTOS_ASSISTENTE_IA = {
  titulo: 'Assistente IA',
  carregando: 'Carregando Assistente IA…',
  abaProvedores: 'Provedores e Travas',
  abaConsumo: 'Consumo e Pesquisas',
  tituloConfigProvedor: 'Configuração do provedor',
  tituloTravas: 'Travas financeiras',
  tituloPorEmpresa: 'Consumo por empresa',
  tituloPorUsuario: 'Consumo por usuário',
  tituloPesquisas: 'Pesquisas e intenções',
  tituloResumo: 'Resumo executivo do período',
  btnSalvarProvedor: 'Salvar provedor',
  btnTestarConexao: 'Testar conexão',
  btnSalvarTravas: 'Salvar travas',
  btnRevogarChave: 'Revogar chave',
  btnGerarResumo: 'Gerar resumo executivo do período',
} as const;

export const OPCOES_PERIODO_IA = PERIODOS_MONITORAMENTO_IA.map((valor) => ({
  valor,
  rotulo: ROTULOS_PERIODO_IA[valor],
}));

const FMT_INTEIRO = new Intl.NumberFormat('pt-BR');
const FMT_DECIMAL_2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FMT_DECIMAL_1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Formata inteiro em pt-BR (`1.240`). */
export function formatarInteiroIa(valor: number): string {
  return FMT_INTEIRO.format(Math.max(0, Math.round(valor)));
}

/** Formata centavos em dólar (`US$ 218,40`). */
export function formatarUsdCents(cents: number): string {
  return `US$ ${FMT_DECIMAL_2.format(Math.max(0, cents) / 100)}`;
}

/** Formata microdólares em dólar (`US$ 218,40`). */
export function formatarMicroUsd(microUsd: number): string {
  const cents = Math.round(Math.max(0, microUsd) / 10_000);
  return formatarUsdCents(cents);
}

/** Formata centavos em real (`R$ 2.900,00`). */
export function formatarBrlCents(cents: number): string {
  return `R$ ${FMT_DECIMAL_2.format(Math.max(0, cents) / 100)}`;
}

/** Formata percentual com 1 casa decimal (`43,7%`). */
export function formatarPercentualIa(valor: number): string {
  return `${FMT_DECIMAL_1.format(Math.max(0, valor))}%`;
}

/** Formata quantidade de tokens de forma compacta (`1,42 M`, `480 mil`, `850`). */
export function formatarTokensCompactos(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n >= 1_000_000) return `${FMT_DECIMAL_2.format(n / 1_000_000)} M`;
  if (n >= 1_000) return `${FMT_INTEIRO.format(Math.round(n / 1_000))} mil`;
  return FMT_INTEIRO.format(n);
}

/** Calcula o teto mensal em centavos de BRL a partir de `teto_mensal_usd_cents` e `cambio_usd_brl_milesimos`. */
export function calcularTetoBrlCents(tetoUsdCents: number, cambioMilesimos: number): number {
  return Math.max(0, Math.round((Math.max(0, tetoUsdCents) * Math.max(0, cambioMilesimos)) / 1000));
}

/** Calcula o percentual consumido do teto mensal global (`gasto_mes_micro_usd` vs `teto_mensal_usd_cents`). */
export function calcularPercentualTetoGlobal(gastoMicroUsd: number, tetoUsdCents: number): number {
  if (tetoUsdCents <= 0) return 0;
  const gastoCents = Math.max(0, gastoMicroUsd) / 10_000;
  return Number(((gastoCents / tetoUsdCents) * 100).toFixed(1));
}

/** Formata carimbo ISO UTC no fuso oficial de Manaus (`dd/MM/yyyy às HH:mm`). */
export function formatarDataManausIa(isoUtc: string | null | undefined): string {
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

/** Retorna a definição oficial do provedor no catálogo do SDK. */
export function obterCatalogoProvedor(provedor: ProvedorIa): CatalogoProvedorIa {
  return CATALOGO_PROVEDORES_IA.find((c) => c.codigo === provedor) ?? CATALOGO_PROVEDORES_IA[0]!;
}

/** Resumo curto do último teste do card de provedor (sem textos decorativos). */
export function resumoUltimoTesteProvedor(p: ProvedorIaResumo): { texto: string; falha: boolean } {
  if (!p.ultimo_teste_em || p.ultimo_teste_ok === null) {
    return { texto: 'Não testado', falha: false };
  }
  const latencia = p.ultimo_teste_latencia_ms !== null ? ` · ${p.ultimo_teste_latencia_ms} ms` : '';
  return p.ultimo_teste_ok
    ? { texto: `OK${latencia}`, falha: false }
    : { texto: `Falha${latencia}`, falha: true };
}

export type TomSituacaoIa = 'warning' | 'danger' | 'neutral' | null;

export interface SituacaoIaFormatada {
  readonly rotulo: string;
  /** `null` = texto limpo sem badge (regra "selo só na exceção", zero badge verde). */
  readonly tom: TomSituacaoIa;
}

/** Coluna Situação unificada para tabela de empresas (selo só na exceção; zero badge verde). */
export function formatarSituacaoEmpresaIa(
  item: Pick<MonitoramentoIaResposta['por_empresa'][number], 'habilitado' | 'pausada' | 'excecao'>,
  alertaPct = 80,
): SituacaoIaFormatada {
  if (item.excecao === 'cota_atingida') return { rotulo: 'Cota atingida', tom: 'danger' };
  if (item.excecao === 'alerta_80') return { rotulo: `Alerta ${alertaPct}%`, tom: 'warning' };
  if (item.excecao === 'pausada' || item.pausada) return { rotulo: 'Pausada', tom: 'warning' };
  if (item.excecao === 'desligada' || !item.habilitado) return { rotulo: 'Desligada', tom: 'neutral' };
  return { rotulo: 'Ativa', tom: null };
}

/** Coluna Situação unificada para tabela de usuários (selo só na exceção; zero badge verde). */
export function formatarSituacaoUsuarioIa(
  item: Pick<MonitoramentoIaResposta['por_usuario'][number], 'excecao'>,
  alertaPct = 80,
): SituacaoIaFormatada {
  if (item.excecao === 'bloqueado') return { rotulo: 'Bloqueado', tom: 'danger' };
  if (item.excecao === 'cota_atingida') return { rotulo: 'Cota atingida', tom: 'danger' };
  if (item.excecao === 'alerta_80') return { rotulo: `Alerta ${alertaPct}%`, tom: 'warning' };
  return { rotulo: 'Normal', tom: null };
}

export interface FormularioProvedorIa {
  provedor: ProvedorIa;
  definir_como_ativo: boolean;
  modelo_padrao: string;
  modelo_complexo: string;
  modelo_customizado_id: string;
  chave_api: string;
}

/** Cria o estado editável do formulário a partir do resumo retornado pela API. */
export function formularioDoProvedor(resumo: ProvedorIaResumo | undefined, provedor: ProvedorIa): FormularioProvedorIa {
  const cat = obterCatalogoProvedor(provedor);
  return {
    provedor,
    definir_como_ativo: resumo?.ativo ?? false,
    modelo_padrao: resumo?.modelo_padrao ?? cat.modeloPadraoSugerido,
    modelo_complexo: resumo?.modelo_complexo ?? cat.modeloComplexoSugerido,
    modelo_customizado_id: resumo?.modelo_customizado_id ?? '',
    chave_api: '',
  };
}

/** Valida e monta o payload de gravação de provedor (`chave_api` só vai quando preenchida). */
export function montarPayloadSalvarProvedor(
  form: FormularioProvedorIa,
): { ok: true; dados: SalvarProvedorIaEntrada } | { ok: false; erro: string } {
  const chaveLimpa = form.chave_api.trim();
  const customLimpo = form.modelo_customizado_id.trim();
  const bruto = {
    provedor: form.provedor,
    definir_como_ativo: form.definir_como_ativo,
    modelo_padrao: form.modelo_padrao.trim(),
    modelo_complexo: form.modelo_complexo.trim(),
    modelo_customizado_id: customLimpo || null,
    ...(chaveLimpa ? { chave_api: chaveLimpa } : {}),
  };
  const r = SalvarProvedorIaEntradaSchema.safeParse(bruto);
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente os dados do provedor.' };
  }
  return { ok: true, dados: r.data };
}

export interface FormularioTravasIa {
  teto_mensal_usd: string;
  cambio_usd_brl: string;
  alerta_percentual: string;
  pausar_automaticamente_100: boolean;
  cota_mensal_usuario_padrao: string;
}

/** Converte `TravasFinanceirasIa` da API em strings editáveis no padrão decimal pt-BR. */
export function formularioDasTravas(travas: TravasFinanceirasIa): FormularioTravasIa {
  return {
    teto_mensal_usd: (travas.teto_mensal_usd_cents / 100).toFixed(2).replace('.', ','),
    cambio_usd_brl: (travas.cambio_usd_brl_milesimos / 1000).toFixed(2).replace('.', ','),
    alerta_percentual: String(travas.alerta_percentual),
    pausar_automaticamente_100: travas.pausar_automaticamente_100,
    cota_mensal_usuario_padrao: String(travas.cota_mensal_usuario_padrao),
  };
}

function parseNumeroDecimalPtBr(texto: string): number {
  const s = texto.trim();
  if (!s) return Number.NaN;
  const limpo = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(limpo);
}

/** Converte o formulário de travas para o payload validado pelo Zod do SDK. */
export function montarPayloadSalvarTravas(
  form: FormularioTravasIa,
): { ok: true; dados: TravasFinanceirasIa } | { ok: false; erro: string } {
  const tetoUsd = parseNumeroDecimalPtBr(form.teto_mensal_usd);
  const cambio = parseNumeroDecimalPtBr(form.cambio_usd_brl);
  const alerta = Number.parseInt(form.alerta_percentual.trim(), 10);
  const cota = Number.parseInt(form.cota_mensal_usuario_padrao.trim(), 10);

  if (!Number.isFinite(tetoUsd) || tetoUsd < 1) {
    return { ok: false, erro: 'Informe um teto mensal válido (mínimo US$ 1,00).' };
  }
  if (!Number.isFinite(cambio) || cambio < 1) {
    return { ok: false, erro: 'Informe um câmbio válido (mínimo R$ 1,00).' };
  }

  const bruto = {
    teto_mensal_usd_cents: Math.round(tetoUsd * 100),
    cambio_usd_brl_milesimos: Math.round(cambio * 1000),
    alerta_percentual: alerta,
    pausar_automaticamente_100: form.pausar_automaticamente_100,
    cota_mensal_usuario_padrao: cota,
  };
  const r = TravasFinanceirasIaSchema.safeParse(bruto);
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente as travas financeiras.' };
  }
  return { ok: true, dados: r.data };
}

// ---------- Chamadas HTTP tipadas ----------

export function lerConfigIa(uso = true): Promise<PainelConfigIaResposta> {
  return chamarPortal(ROTAS_PORTAL.iaConfig, { schema: PainelConfigIaRespostaSchema, uso });
}

export function salvarProvedorIa(entrada: SalvarProvedorIaEntrada): Promise<ProvedorIaResumo> {
  return chamarPortal(ROTAS_PORTAL.iaProvedores, {
    metodo: 'PUT',
    corpo: entrada,
    schema: ProvedorIaResumoSchema,
  });
}

export function testarProvedorIa(provedor: ProvedorIa, modeloTeste?: string): Promise<TestarProvedorIaResposta> {
  return chamarPortal(ROTAS_PORTAL.iaProvedorTestar, {
    metodo: 'POST',
    corpo: { provedor, ...(modeloTeste ? { modelo_teste: modeloTeste } : {}) },
    schema: TestarProvedorIaRespostaSchema,
  });
}

export function revogarChaveIa(provedor: ProvedorIa, senha: string): Promise<unknown> {
  return chamarPortal(ROTAS_PORTAL.iaProvedorRevogar, {
    metodo: 'POST',
    corpo: { provedor, senha },
  });
}

export function salvarTravasIa(entrada: TravasFinanceirasIa): Promise<TravasFinanceirasIa> {
  return chamarPortal(ROTAS_PORTAL.iaTravas, {
    metodo: 'PUT',
    corpo: entrada,
    schema: TravasFinanceirasIaSchema,
  });
}

export function lerMonitoramentoIa(
  periodo: PeriodoMonitoramentoIa,
  tenantId?: string | null,
  uso = true,
): Promise<MonitoramentoIaResposta> {
  const qs = new URLSearchParams({ periodo });
  if (tenantId) qs.set('tenant_id', tenantId);
  return chamarPortal(`${ROTAS_PORTAL.iaMonitoramento}?${qs.toString()}`, {
    schema: MonitoramentoIaRespostaSchema,
    uso,
  });
}

export function atualizarEmpresaIa(tenantId: string, entrada: AtualizarEmpresaIaEntrada): Promise<unknown> {
  const validado = AtualizarEmpresaIaEntradaSchema.parse(entrada);
  return chamarPortal(ROTAS_PORTAL.iaEmpresa(tenantId), {
    metodo: 'PUT',
    corpo: validado,
  });
}

export function atualizarUsuarioCotaIa(
  tenantId: string,
  usuarioId: string,
  entrada: AtualizarUsuarioCotaIaEntrada,
): Promise<unknown> {
  const validado = AtualizarUsuarioCotaIaEntradaSchema.parse(entrada);
  return chamarPortal(ROTAS_PORTAL.iaUsuarioCota(tenantId, usuarioId), {
    metodo: 'PUT',
    corpo: validado,
  });
}

export function gerarResumoExecutivoIa(
  periodo: PeriodoMonitoramentoIa,
  tenantId?: string | null,
): Promise<ResumoExecutivoIa> {
  return chamarPortal(ROTAS_PORTAL.iaResumoExecutivo, {
    metodo: 'POST',
    corpo: { periodo, ...(tenantId ? { tenant_id: tenantId } : {}) },
    schema: ResumoExecutivoIaSchema,
  });
}
