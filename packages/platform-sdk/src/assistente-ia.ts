/**
 * Contratos canônicos, sanitizador LGPD, tabela de custos e constantes do Assistente IA
 * (ADR 0090, RF-IA-01..08, RN-IA-01..12).
 *
 * Puro TypeScript (zero `node:*`, zero `Buffer`): roda na API, no BKO Web e nos apps mobile (Hermes).
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------------------
// 1. Rotas, provedores, modelos oficiais e constantes HKDF/anti-SSRF
// ---------------------------------------------------------------------------------------------------------------------

export const ROTA_PORTAL_IA = '/v1/plataforma/ia' as const;
export const ROTA_VENDEDOR_IA_GERAR = '/v1/vendedor/orcamentos/gerar-ia' as const;
export const ROTA_VENDEDOR_IA_SUGERIR_ITENS = '/v1/vendedor/orcamentos/sugerir-itens-ia' as const;
export const ROTA_VENDEDOR_IA_STATUS = '/v1/vendedor/orcamentos/ia/status' as const;
export const ROTA_VENDEDOR_IA_CONVERSAO = '/v1/vendedor/orcamentos/ia/conversao' as const;

export const ORIGENS_APP_IA = ['bko', 'campo', 'gestao'] as const;
export const OrigemAppIaSchema = z.enum(ORIGENS_APP_IA);
export type OrigemAppIa = z.infer<typeof OrigemAppIaSchema>;

export const PROVEDORES_IA = ['claude', 'chatgpt', 'gemini'] as const;
export const ProvedorIaSchema = z.enum(PROVEDORES_IA);
export type ProvedorIa = z.infer<typeof ProvedorIaSchema>;

export const PERIODOS_MONITORAMENTO_IA = ['hoje', '7d', 'mes_atual', 'mes_anterior'] as const;
export const PeriodoMonitoramentoIaSchema = z.enum(PERIODOS_MONITORAMENTO_IA);
export type PeriodoMonitoramentoIa = z.infer<typeof PeriodoMonitoramentoIaSchema>;

export const ROTULOS_PERIODO_IA: Readonly<Record<PeriodoMonitoramentoIa, string>> = Object.freeze({
  hoje: 'Hoje',
  '7d': '7 dias',
  mes_atual: 'Mês atual',
  mes_anterior: 'Mês anterior',
});

export const CANAIS_IA = ['texto', 'voz'] as const;
export const CanalIaSchema = z.enum(CANAIS_IA);
export type CanalIa = z.infer<typeof CanalIaSchema>;

/** Exclusivamente os 3 atalhos rápidos autorizados pelo dono do produto (RN-IA-12). */
export const ATALHOS_RAPIDOS_IA = [
  'cross_sell_ultima_compra',
  'mix_valor_alvo',
  'veiculo_peca',
] as const;
export const AtalhoRapidoIaSchema = z.enum(ATALHOS_RAPIDOS_IA);
export type AtalhoRapidoIa = z.infer<typeof AtalhoRapidoIaSchema>;

export interface DefinicaoAtalhoIa {
  readonly codigo: AtalhoRapidoIa;
  readonly rotulo: string;
  readonly modeloPrompt: string;
}

export const DEFINICOES_ATALHOS_IA: readonly DefinicaoAtalhoIa[] = Object.freeze([
  {
    codigo: 'cross_sell_ultima_compra',
    rotulo: 'Complementar última compra — cross-sell',
    modeloPrompt: 'Complementar a última compra do cliente com itens de cross-sell compatíveis em estoque.',
  },
  {
    codigo: 'mix_valor_alvo',
    rotulo: 'Montar mix por valor alvo',
    modeloPrompt: 'Montar um mix de produtos para atingir valor alvo de R$ ',
  },
  {
    codigo: 'veiculo_peca',
    rotulo: 'Orçamento por veículo/peça',
    modeloPrompt: 'Montar orçamento de peças para o veículo ',
  },
]);

export const INTENCOES_IA = [
  'cross_sell_ultima_compra',
  'mix_valor_alvo',
  'busca_veiculo_peca',
  'reposicao_estoque',
  'orcamento_rapido_lista',
  'outro_tecnico',
] as const;
export const IntencaoIaSchema = z.enum(INTENCOES_IA);
export type IntencaoIa = z.infer<typeof IntencaoIaSchema>;

export const MOTIVOS_ATRITO_IA = [
  'sem_estoque_filial',
  'cliente_bloqueado_ou_incompleto',
  'termo_sem_correspondencia',
  'multiplo_ou_caixa_master_ajustado',
  'limite_credito_insuficiente',
  'timeout_provedor',
] as const;
export const MotivoAtritoIaSchema = z.enum(MOTIVOS_ATRITO_IA);
export type MotivoAtritoIa = z.infer<typeof MotivoAtritoIaSchema>;

/** Contexto HKDF-SHA256 fechado para derivar a subchave de cifragem das chaves de provedor IA (RN-IA-02). */
export const HKDF_IA_PROVEDOR_CHAVE_API = 'plataforma.ia_provedor.chave_api@v1' as const;

/** Prefixo do AAD das chaves cifradas em `plataforma.ia_provedor_config` (RN-IA-02). */
export const PREFIXO_AAD_IA_PROVEDOR = 'plataforma.ia_provedor' as const;

/** Monta o AAD canônico imutável para AES-256-GCM (`plataforma.ia_provedor|<provedor>|<config_id>`). */
export function montarAadProvedorIa(provedor: ProvedorIa, configId: string): string {
  return `${PREFIXO_AAD_IA_PROVEDOR}|${provedor.trim().toLowerCase()}|${configId.trim().toLowerCase()}`;
}

/** Mascara uma chave de API exibindo apenas o prefixo seguro (8 caracteres + reticências, RN-IA-02). */
export function mascararPrefixoChaveIa(chave: string): string {
  const limpa = chave.trim();
  if (limpa.length <= 8) return `${limpa.slice(0, 4)}...`;
  return `${limpa.slice(0, 8)}...`;
}

/** Allowlist estrita de hosts HTTPS oficiais dos 3 provedores (RN-IA-03, anti-SSRF). */
export const HOSTS_OFICIAIS_IA: Readonly<Record<ProvedorIa, string>> = Object.freeze({
  claude: 'api.anthropic.com',
  chatgpt: 'api.openai.com',
  gemini: 'generativelanguage.googleapis.com',
});

export interface CatalogoProvedorIa {
  readonly codigo: ProvedorIa;
  readonly nome: string;
  readonly empresa: string;
  readonly placeholderChave: string;
  readonly modelosOficiais: readonly string[];
  readonly modeloPadraoSugerido: string;
  readonly modeloComplexoSugerido: string;
}

/** Catálogo oficial dos 3 provedores com modelos atualizados (Parecer de enxugamento 05/12/2026). */
export const CATALOGO_PROVEDORES_IA: readonly CatalogoProvedorIa[] = Object.freeze([
  {
    codigo: 'claude',
    nome: 'Claude',
    empresa: 'Anthropic',
    placeholderChave: 'sk-ant-api03-...',
    modelosOficiais: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    modeloPadraoSugerido: 'claude-haiku-5-5',
    modeloComplexoSugerido: 'claude-sonnet-5-5',
  },
  {
    codigo: 'chatgpt',
    nome: 'ChatGPT',
    empresa: 'OpenAI',
    placeholderChave: 'sk-proj-...',
    modelosOficiais: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5-mini'],
    modeloPadraoSugerido: 'gpt-4.1-mini',
    modeloComplexoSugerido: 'gpt-5-mini',
  },
  {
    codigo: 'gemini',
    nome: 'Gemini',
    empresa: 'Google',
    placeholderChave: 'AIzaSy...',
    modelosOficiais: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-argon', 'gemini-2.5-flash-lite'],
    modeloPadraoSugerido: 'gemini-3.5-flash-lite',
    modeloComplexoSugerido: 'gemini-3.8-flash',
  },
]);

export interface TarifaModeloIa {
  /** Microdólares por 1 milhão de tokens de entrada (1 US$ = 1.000.000 micro_usd). */
  readonly entradaPorMilhaoUsd: number;
  /** Microdólares por 1 milhão de tokens lidos de cache. */
  readonly cacheLeituraPorMilhaoUsd: number;
  /** Microdólares por 1 milhão de tokens de saída. */
  readonly saidaPorMilhaoUsd: number;
}

/** Tabela oficial de referência para cálculo determinístico de `custo_estimado_micro_usd` (ADR 0090). */
export const TABELA_PRECOS_IA_USD: Readonly<Record<string, TarifaModeloIa>> = Object.freeze({
  'claude-haiku-5-5': { entradaPorMilhaoUsd: 0.8, cacheLeituraPorMilhaoUsd: 0.08, saidaPorMilhaoUsd: 4.0 },
  'claude-sonnet-5-5': { entradaPorMilhaoUsd: 3.0, cacheLeituraPorMilhaoUsd: 0.3, saidaPorMilhaoUsd: 15.0 },
  'gpt-4o-mini': { entradaPorMilhaoUsd: 0.15, cacheLeituraPorMilhaoUsd: 0.075, saidaPorMilhaoUsd: 0.6 },
  'gpt-4.1-mini': { entradaPorMilhaoUsd: 0.4, cacheLeituraPorMilhaoUsd: 0.1, saidaPorMilhaoUsd: 1.6 },
  'gpt-5-mini': { entradaPorMilhaoUsd: 0.25, cacheLeituraPorMilhaoUsd: 0.025, saidaPorMilhaoUsd: 2.0 },
  'gemini-3.5-flash-lite': { entradaPorMilhaoUsd: 0.3, cacheLeituraPorMilhaoUsd: 0.075, saidaPorMilhaoUsd: 2.5 },
  'gemini-3.8-flash': { entradaPorMilhaoUsd: 0.75, cacheLeituraPorMilhaoUsd: 0.1875, saidaPorMilhaoUsd: 3.75 },
  'gemini-4-argon': { entradaPorMilhaoUsd: 4.0, cacheLeituraPorMilhaoUsd: 0.4, saidaPorMilhaoUsd: 20.0 },
  'gemini-2.5-flash-lite': { entradaPorMilhaoUsd: 0.1, cacheLeituraPorMilhaoUsd: 0.025, saidaPorMilhaoUsd: 0.4 },
  'gemini-2.5-flash': { entradaPorMilhaoUsd: 0.3, cacheLeituraPorMilhaoUsd: 0.075, saidaPorMilhaoUsd: 2.5 },
  'gemini-3.1-pro': { entradaPorMilhaoUsd: 2.0, cacheLeituraPorMilhaoUsd: 0.2, saidaPorMilhaoUsd: 12.0 },
});

const TARIFA_PADRAO_DESCONHECIDO: TarifaModeloIa = {
  entradaPorMilhaoUsd: 1.0,
  cacheLeituraPorMilhaoUsd: 0.1,
  saidaPorMilhaoUsd: 5.0,
};

/** Calcula custo estimado em microdólares (inteiro >= 0; 1 US$ = 1.000.000 micro_usd). */
export function calcularCustoEstimadoMicroUsd(
  modelo: string,
  tokensEntrada: number,
  tokensCacheLeitura: number,
  tokensSaida: number,
): number {
  const chave = modelo.trim().toLowerCase();
  const tarifa = TABELA_PRECOS_IA_USD[chave] ?? TARIFA_PADRAO_DESCONHECIDO;
  const entrada = Math.max(0, Math.trunc(tokensEntrada));
  const cache = Math.max(0, Math.trunc(tokensCacheLeitura));
  const saida = Math.max(0, Math.trunc(tokensSaida));
  // 1 token a X USD/1M = X microdólares por token!
  const micro =
    entrada * tarifa.entradaPorMilhaoUsd +
    cache * tarifa.cacheLeituraPorMilhaoUsd +
    saida * tarifa.saidaPorMilhaoUsd;
  return Math.max(0, Math.round(micro));
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Sanitizador 100% LGPD e classificador de intenção (RN-IA-07)
// ---------------------------------------------------------------------------------------------------------------------

// Lista fechada: termos desconhecidos (nomes, lojas, placas e códigos livres) não vão à telemetria.
const TERMOS_TECNICOS_IA = new Set([
  'filtro', 'filtros', 'oleo', 'motor', 'combustivel', 'cabine', 'lubrificante', 'correia', 'tensor',
  'suspensao', 'amortecedor', 'amortecedores', 'mola', 'bucha', 'bandeja', 'bieleta', 'direcao',
  'freio', 'freios', 'disco', 'discos', 'pastilha', 'pastilhas', 'lonas', 'tambor', 'sapata', 'abs',
  'radiador', 'bomba', 'embreagem', 'cambio', 'rolamento', 'vela', 'velas', 'ignicao', 'bobina',
  'bateria', 'alternador', 'partida', 'lanterna', 'farol', 'pneu', 'roda', 'eixo', 'dianteiro', 'traseiro',
  'hilux', 'gol', 'onix', 'strada', 'corolla', 'hb20', 'palio', 'civic', 'uno', 'fox', 'siena', 'corsa',
  'fiat', 'ford', 'chevrolet', 'toyota', 'honda', 'volkswagen', 'renault', 'hyundai', 'diesel', 'flex',
]);

/** Extrai até doze termos do vocabulário técnico sem registrar texto livre (RN-IA-07). */
export function sanitizarTermosTecnicosIa(texto: string): string[] {
  const semPii = texto
    // e-mails
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ')
    // URLs
    .replace(/https?:\/\/\S+/gi, ' ')
    // CPF / CNPJ formatados ou puros (11 a 14 dígitos)
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, ' ')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, ' ')
    // telefones brasileiros (com ou sem DDD / +55)
    .replace(/(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}[-\s]?\d{4}\b/g, ' ')
    // valores monetários
    .replace(/r\$\s*\d[\d.,]*/gi, ' ')
    // sequências numéricas longas (>= 6 dígitos: documento/conta/CEP)
    .replace(/\b\d{6,}\b/g, ' ');

  const normalizado = semPii
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const tokens = normalizado
    .split(/[^a-z0-9-]+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => TERMOS_TECNICOS_IA.has(t));

  const unicos: string[] = [];
  const vistos = new Set<string>();
  for (const tk of tokens) {
    if (!vistos.has(tk)) {
      vistos.add(tk);
      unicos.push(tk);
      if (unicos.length >= 12) break;
    }
  }
  return unicos;
}

/** Classifica a intenção principal em enum fechado para telemetria anônima (RN-IA-07). */
export function classificarIntencaoIa(solicitacao: string, atalho?: AtalhoRapidoIa): IntencaoIa {
  if (atalho === 'cross_sell_ultima_compra') return 'cross_sell_ultima_compra';
  if (atalho === 'mix_valor_alvo') return 'mix_valor_alvo';
  if (atalho === 'veiculo_peca') return 'busca_veiculo_peca';
  const s = solicitacao.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\b(cross[\s-]?sell|complementar|ultima compra)\b/.test(s)) return 'cross_sell_ultima_compra';
  if (/\b(valor alvo|mix|atingir|r\$\s*\d+)\b/.test(s)) return 'mix_valor_alvo';
  if (/\b(veiculo|carro|moto|hilux|gol|onix|strada|corolla|hb20|fiat|vw|ford|chevrolet|toyota|honda)\b/.test(s)) {
    return 'busca_veiculo_peca';
  }
  if (/\b(repor|reposicao|ruptura|acabando|estoque)\b/.test(s)) return 'reposicao_estoque';
  if (/\b(lista|itens|unidades|caixas|cx)\b/.test(s)) return 'orcamento_rapido_lista';
  return 'outro_tecnico';
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Schemas Zod do Portal (/config › Assistente IA)
// ---------------------------------------------------------------------------------------------------------------------

export const ProvedorIaResumoSchema = z.object({
  id: z.string().uuid(),
  provedor: ProvedorIaSchema,
  ativo: z.boolean(),
  modelo_padrao: z.string().min(1).max(120),
  modelo_complexo: z.string().min(1).max(120),
  modelo_customizado_id: z.string().min(1).max(160).nullable(),
  chave_configurada: z.boolean(),
  chave_prefixo: z.string().min(4).max(16).nullable(),
  ultimo_teste_em: z.string().nullable(),
  ultimo_teste_ok: z.boolean().nullable(),
  ultimo_teste_latencia_ms: z.number().int().nonnegative().nullable(),
  ultimo_teste_erro_codigo: z.string().nullable().optional(),
});
export type ProvedorIaResumo = z.infer<typeof ProvedorIaResumoSchema>;

export const TravasFinanceirasIaSchema = z.object({
  teto_mensal_usd_cents: z.number().int().min(100).max(100_000_000),
  cambio_usd_brl_milesimos: z.number().int().min(1_000).max(50_000),
  alerta_percentual: z.number().int().min(50).max(99),
  pausar_automaticamente_100: z.boolean(),
  cota_mensal_usuario_padrao: z.number().int().min(10).max(50_000),
}).strict();
export type TravasFinanceirasIa = z.infer<typeof TravasFinanceirasIaSchema>;

export const PainelConfigIaRespostaSchema = z.object({
  provedores: z.array(ProvedorIaResumoSchema),
  travas: TravasFinanceirasIaSchema.extend({
    gasto_mes_micro_usd: z.number().int().nonnegative(),
  }),
});
export type PainelConfigIaResposta = z.infer<typeof PainelConfigIaRespostaSchema>;

export const SalvarProvedorIaEntradaSchema = z.object({
  provedor: ProvedorIaSchema,
  definir_como_ativo: z.boolean().optional(),
  modelo_padrao: z.string().trim().min(1).max(120),
  modelo_complexo: z.string().trim().min(1).max(120),
  modelo_customizado_id: z.string().trim().max(160).nullable().optional(),
  /** Opcional na edição de modelos; obrigatório na 1ª gravação ou troca de chave. */
  chave_api: z.string().trim().min(12).max(512).optional(),
}).strict();
export type SalvarProvedorIaEntrada = z.infer<typeof SalvarProvedorIaEntradaSchema>;

export const TestarProvedorIaEntradaSchema = z.object({
  provedor: ProvedorIaSchema,
  modelo_teste: z.string().trim().min(1).max(160).optional(),
}).strict();
export type TestarProvedorIaEntrada = z.infer<typeof TestarProvedorIaEntradaSchema>;

export const TestarProvedorIaRespostaSchema = z.object({
  ok: z.boolean(),
  provedor: ProvedorIaSchema,
  modelo_testado: z.string(),
  latencia_ms: z.number().int().nonnegative(),
  mensagem: z.string().max(240),
});
export type TestarProvedorIaResposta = z.infer<typeof TestarProvedorIaRespostaSchema>;

export const RevogarChaveIaEntradaSchema = z.object({
  provedor: ProvedorIaSchema,
  senha: z.string().min(1).max(200),
}).strict();
export type RevogarChaveIaEntrada = z.infer<typeof RevogarChaveIaEntradaSchema>;

export const AtualizarEmpresaIaEntradaSchema = z.object({
  habilitado: z.boolean(),
  cota_mensal_empresa: z.number().int().min(10).max(500_000).nullable().optional(),
  cota_mensal_usuario_padrao: z.number().int().min(10).max(50_000).nullable().optional(),
  motivo_pausa: z.string().trim().max(300).nullable().optional(),
}).strict();
export type AtualizarEmpresaIaEntrada = z.infer<typeof AtualizarEmpresaIaEntradaSchema>;

export const AtualizarUsuarioCotaIaEntradaSchema = z.object({
  cota_mensal: z.number().int().min(0).max(50_000),
  bloqueado: z.boolean().default(false),
}).strict();
export type AtualizarUsuarioCotaIaEntrada = z.infer<typeof AtualizarUsuarioCotaIaEntradaSchema>;

export const MonitoramentoIaQuerySchema = z.object({
  periodo: PeriodoMonitoramentoIaSchema.default('mes_atual'),
  tenant_id: z.string().uuid().optional(),
});
export type MonitoramentoIaQuery = z.infer<typeof MonitoramentoIaQuerySchema>;

export const ResumoExecutivoIaSchema = z.object({
  id: z.string().uuid(),
  periodo_codigo: PeriodoMonitoramentoIaSchema,
  provedor: ProvedorIaSchema,
  modelo: z.string(),
  resumo_markdown: z.string(),
  created_at: z.string(),
});
export type ResumoExecutivoIa = z.infer<typeof ResumoExecutivoIaSchema>;

export const MonitoramentoIaRespostaSchema = z.object({
  periodo: PeriodoMonitoramentoIaSchema,
  periodo_inicio: z.string().optional(),
  periodo_fim: z.string().optional(),
  kpis: z.object({
    orcamentos_gerados: z.number().int().nonnegative(),
    empresas_ativas: z.number().int().nonnegative(),
    usuarios_ativos: z.number().int().nonnegative(),
    tokens_entrada: z.number().int().nonnegative(),
    tokens_cache_leitura: z.number().int().nonnegative(),
    tokens_saida: z.number().int().nonnegative(),
    custo_estimado_usd_cents: z.number().int().nonnegative(),
    custo_estimado_brl_cents: z.number().int().nonnegative(),
    percentual_teto_global: z.number().nonnegative(),
    taxa_conversao_pct: z.number().min(0).max(100),
  }),
  por_empresa: z.array(z.object({
    tenant_id: z.string().uuid(),
    empresa_nome: z.string(),
    habilitado: z.boolean(),
    pausada: z.boolean(),
    orcamentos_gerados: z.number().int().nonnegative(),
    usuarios_ativos: z.number().int().nonnegative(),
    cota_mensal_empresa: z.number().int().nullable(),
    cota_mensal_usuario_padrao: z.number().int(),
    custo_estimado_usd_cents: z.number().int().nonnegative(),
    taxa_conversao_pct: z.number().min(0).max(100),
    excecao: z.enum(['alerta_80', 'cota_atingida', 'pausada', 'desligada']).nullable(),
  })),
  por_usuario: z.array(z.object({
    tenant_id: z.string().uuid(),
    empresa_nome: z.string(),
    usuario_id: z.string().uuid(),
    usuario_nome: z.string(),
    perfil_rotulo: z.string(),
    canal_predominante: CanalIaSchema,
    uso_periodo: z.number().int().nonnegative(),
    cota_mensal: z.number().int().nonnegative(),
    taxa_conversao_pct: z.number().min(0).max(100),
    excecao: z.enum(['alerta_80', 'cota_atingida', 'bloqueado']).nullable(),
  })),
  pesquisas_lgpd: z.object({
    intencoes: z.array(z.object({
      codigo: z.string(),
      rotulo: z.string(),
      quantidade: z.number().int().nonnegative(),
      participacao_pct: z.number().min(0).max(100),
    })),
    termos_tecnicos: z.array(z.object({
      termo: z.string(),
      ocorrencias: z.number().int().nonnegative(),
    })),
    motivos_atrito: z.array(z.object({
      codigo: z.string(),
      rotulo: z.string(),
      ocorrencias: z.number().int().nonnegative(),
    })),
  }),
  ultimo_resumo_executivo: ResumoExecutivoIaSchema.nullable().optional(),
});
export type MonitoramentoIaResposta = z.infer<typeof MonitoramentoIaRespostaSchema>;

export const GerarResumoExecutivoIaEntradaSchema = z.object({
  periodo: PeriodoMonitoramentoIaSchema.default('mes_atual'),
  tenant_id: z.string().uuid().optional(),
}).strict();
export type GerarResumoExecutivoIaEntrada = z.infer<typeof GerarResumoExecutivoIaEntradaSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// 4. Schemas Zod da Geração de Orçamento com IA (BKO Web + App Campo)
// ---------------------------------------------------------------------------------------------------------------------

export const GerarOrcamentoIaEntradaSchema = z.object({
  /** Pedido em linguagem natural (texto digitado ou transcrição transitória); NUNCA persistido (RN-IA-07). */
  solicitacao: z.string().trim().min(3).max(1500).optional(),
  /** Áudio transitório opcional em base64 (transcrito em memória e descartado imediatamente — RN-IA-07). */
  audio_base64: z.string().min(16).max(4_000_000).optional(),
  audio_mime_type: z.enum(['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav']).optional(),
  canal: CanalIaSchema.default('texto'),
  origem_app: OrigemAppIaSchema,
  atalho_rapido: AtalhoRapidoIaSchema.optional(),
  cliente_id: z.string().uuid().optional(),
  forma_pagamento_id: z.string().uuid().optional(),
  prazo_pagamento_id: z.string().uuid().optional(),
  filial_id: z.string().uuid().optional(),
  em_nome_de_usuario_id: z.string().uuid().optional(),
}).strict().refine((d) => Boolean(d.solicitacao || d.audio_base64), {
  message: 'Informe a solicitação em texto ou grave um áudio.',
});
export type GerarOrcamentoIaEntrada = z.infer<typeof GerarOrcamentoIaEntradaSchema>;

export const ItemAtualPedidoIaSchema = z.object({
  product_id: z.string().uuid(),
  unidade: z.string().trim().min(1).max(16),
  quantidade: z.number().positive(),
}).strict();
export type ItemAtualPedidoIa = z.infer<typeof ItemAtualPedidoIaSchema>;

export const SugerirItensIaEntradaSchema = z.object({
  cliente_id: z.string().uuid(),
  forma_pagamento_id: z.string().uuid(),
  prazo_pagamento_id: z.string().uuid().optional(),
  itens_atuais: z.array(ItemAtualPedidoIaSchema).max(200).default([]),
  filial_id: z.string().uuid().optional(),
  em_nome_de_usuario_id: z.string().uuid().optional(),
  origem_app: OrigemAppIaSchema,
}).strict();
export type SugerirItensIaEntrada = z.infer<typeof SugerirItensIaEntradaSchema>;

export const FONTES_MIX_SUGESTAO_IA = [
  'historico_cliente',
  'perfil_bairro_cidade',
  'perfil_cidade',
  'perfil_uf_filial',
  'catalogo_filial',
] as const;
export const FonteMixSugestaoIaSchema = z.enum(FONTES_MIX_SUGESTAO_IA);
export type FonteMixSugestaoIa = z.infer<typeof FonteMixSugestaoIaSchema>;

export const ItemSugeridoIaSchema = z.object({
  /** Valores de venda da medida escolhida, já com o prazo. Sem custo ou margem. */
  faixas_de_preco: z.array(z.object({
    quantidade_minima: z.number().int().positive(), preco_cents: z.number().int().positive(),
  })).optional(),
  product_id: z.string().uuid(),
  sku: z.string(),
  nome: z.string(),
  unidade: z.string().regex(/^[A-Z0-9]{1,10}$/),
  quantidade: z.number().positive(),
  preco_unitario_cents: z.number().int().nonnegative(),
  subtotal_cents: z.number().int().nonnegative(),
  caixa_master_unidade: z.string().nullable(),
  caixa_master_quantidade: z.number().int().min(1).nullable(),
  estoque_disponivel_base: z.number().nullable(),
  justificativa_curta: z.string().max(160),
});
export type ItemSugeridoIa = z.infer<typeof ItemSugeridoIaSchema>;

export const ResumoSugestaoItensIaSchema = z.object({
  subtotal_carrinho_atual_cents: z.number().int().nonnegative(),
  subtotal_sugerido_cents: z.number().int().nonnegative(),
  total_projetado_cents: z.number().int().nonnegative(),
  piso_minimo_cents: z.number().int().nonnegative(),
  piso_estrito_acima_minimo_cents: z.number().int().nonnegative(),
  alvo_comercial_cents: z.number().int().nonnegative(),
  fonte_mix: FonteMixSugestaoIaSchema,
});
export type ResumoSugestaoItensIa = z.infer<typeof ResumoSugestaoItensIaSchema>;

export const SugerirItensIaRespostaSchema = z.object({
  telemetria_id: z.string().uuid(),
  itens: z.array(ItemSugeridoIaSchema),
  resumo: ResumoSugestaoItensIaSchema,
  alertas: z.array(z.string().max(240)),
  cota_usuario: z.object({
    usado_mes: z.number().int().nonnegative(),
    limite_mes: z.number().int().positive(),
  }),
});
export type SugerirItensIaResposta = z.infer<typeof SugerirItensIaRespostaSchema>;

export const ItemRascunhoIaSchema = z.object({
  product_id: z.string().uuid(),
  sku: z.string(),
  nome: z.string(),
  aplicacao: z.string().nullable(),
  unidade: z.string().regex(/^[A-Z0-9]{1,10}$/),
  embalagem_rotulo: z.string(),
  fator_embalagem: z.number().int().min(1),
  quantidade: z.number().positive(),
  quantidade_base: z.number().positive(),
  preco_unitario_cents: z.number().int().nonnegative(),
  preco_embalagem_cents: z.number().int().nonnegative(),
  subtotal_cents: z.number().int().nonnegative(),
  estoque_disponivel_base: z.number().nullable(),
  estoque_suficiente: z.boolean(),
  justificativa_curta: z.string().max(160),
});
export type ItemRascunhoIa = z.infer<typeof ItemRascunhoIaSchema>;

export const AlertaRascunhoIaSchema = z.object({
  tipo: z.enum(['estoque', 'credito', 'inadimplencia', 'cadastro_incompleto', 'multiplo_ajustado']),
  severidade: z.enum(['aviso', 'perigo']),
  mensagem: z.string().max(240),
});
export type AlertaRascunhoIa = z.infer<typeof AlertaRascunhoIaSchema>;

export const RascunhoOrcamentoIaRespostaSchema = z.object({
  telemetria_id: z.string().uuid(),
  cliente: z.object({
    id: z.string().uuid(),
    codigo: z.string(),
    nome: z.string(),
    filial_id: z.string().uuid(),
    tabela_preco_nome: z.string(),
    bloqueado_so_orcamento: z.boolean(),
  }),
  forma_pagamento_id: z.string().uuid().nullable(),
  forma_pagamento_nome: z.string().nullable(),
  prazo_pagamento_id: z.string().uuid().nullable(),
  prazo_pagamento_nome: z.string().nullable(),
  frete_tipo: z.enum(['CIF', 'FOB']),
  itens: z.array(ItemRascunhoIaSchema).min(1),
  subtotal_tabela_cents: z.number().int().nonnegative(),
  descontos_cents: z.number().int().nonnegative(),
  total_cents: z.number().int().nonnegative(),
  minimo_prazo_cents: z.number().int().nonnegative().optional(),
  /** Área Alertas padronizada (RN-VEN-42 — nunca duplicar na linha do item). */
  alertas: z.array(AlertaRascunhoIaSchema),
  nao_encontrados: z.array(z.string().max(120)),
  cota_usuario: z.object({
    usado_mes: z.number().int().nonnegative(),
    limite_mes: z.number().int().positive(),
  }),
});
export type RascunhoOrcamentoIaResposta = z.infer<typeof RascunhoOrcamentoIaRespostaSchema>;

export const StatusIaUsuarioRespostaSchema = z.object({
  disponivel: z.boolean(),
  habilitado_empresa: z.boolean(),
  provedor_configurado: z.boolean(),
  usado_mes: z.number().int().nonnegative(),
  limite_mes: z.number().int().nonnegative(),
});
export type StatusIaUsuarioResposta = z.infer<typeof StatusIaUsuarioRespostaSchema>;

export const MarcarConversaoIaEntradaSchema = z.object({
  telemetria_id: z.string().uuid(),
  tipo: z.enum(['orcamento', 'pedido']),
}).strict();
export type MarcarConversaoIaEntrada = z.infer<typeof MarcarConversaoIaEntradaSchema>;
