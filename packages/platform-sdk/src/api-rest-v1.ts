/**
 * Contratos e utilitários puros da API REST do Macuxi FDV e do Consumidor Nativo do Macuxi ERP
 * (ADR 0089, alinhada 1:1 à ADR 0027 do Macuxi ERP; RF-INT-07..12, RN-INT-24..33).
 *
 * Puro TypeScript (zero `node:*`, zero `Buffer`): roda na API, no BKO Web e nos apps mobile (Hermes).
 */
import { z } from 'zod';
import { FREQUENCIA_MINIMA_COLETA_MIN } from './coleta-erp';
import type { ModuloId } from './nomes';
import { hmacSha256Bytes, hmacSha256Hex, timingSafeEqualBytes, utf8Bytes } from './sha256';

// ---------------------------------------------------------------------------------------------------------------------
// 1. Prefixos, cabeçalhos, constantes HKDF e cadência delta (RN-INT-25, RN-INT-28, RN-INT-30, RN-INT-32)
// ---------------------------------------------------------------------------------------------------------------------

/** Prefixo canônico completo da API REST própria do FDV (sem restrição de nome). */
export const PREFIXO_API_REST_CANONICO = '/integracao/v1' as const;

/** Prefixo do alias REST curto do FDV (`/v1/<recurso>`, mapeamento 1:1 para os 16 recursos; ADR 0096). */
export const PREFIXO_API_REST_ALIAS = '/v1' as const;

/** Contexto HKDF-SHA256 para cifrar a Chave de API gerada no Macuxi ERP (RN-INT-28). */
export const HKDF_ERP_REST_CHAVE_API = 'erp_rest.chave_api@v1' as const;

/** Contexto HKDF-SHA256 para cifrar o segredo HMAC do Webhook do Macuxi ERP (RN-INT-28). */
export const HKDF_ERP_REST_WEBHOOK_SEGREDO = 'erp_rest.webhook_segredo@v1' as const;

/** Finalidades fechadas de derivação HKDF do consumidor Macuxi ERP (RN-INT-28). */
export const FINALIDADES_HKDF_ERP_REST = Object.freeze([
  HKDF_ERP_REST_CHAVE_API,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
] as const);
export type FinalidadeHkdfErpRest = (typeof FINALIDADES_HKDF_ERP_REST)[number];

/** Prefixo do AAD das credenciais cifradas em `integracao.conexao_erp_rest` (RN-INT-28). */
export const PREFIXO_AAD_CONEXAO_ERP = 'integracao.conexao_erp' as const;

/** Quantidade de caracteres exibidos no prefixo mascarado de chaves/segredos (RN-INT-28). */
export const TAMANHO_PREFIXO_SEGREDO = 8;

/** Piso oficial de cadência delta do consumidor Macuxi ERP (15 min, alinhado à ADR 0066 / RN-INT-17 / RN-INT-32). */
export const CADENCIA_DELTA_MIN_MINUTOS = FREQUENCIA_MINIMA_COLETA_MIN;

/** Cadências padrão do consumidor REST do Macuxi ERP por grupo de recurso (RN-INT-32). */
export const CADENCIA_DELTA_PADRAO_MINUTOS = Object.freeze({
  precos: 15,
  estoque: 15,
  pedidos: 15,
  'notas-fiscais': 15,
  demais: 60,
} as const);

/** Backoff exponencial em minutos para falhas transitórias do consumidor ERP (RN-INT-32). */
export const BACKOFF_CONSUMIDOR_ERP_MINUTOS = Object.freeze([1, 2, 4, 8, 16] as const);

/** Janela anti-replay de timestamp de webhook em segundos (±5 minutos, RN-INT-30). */
export const JANELA_ANTI_REPLAY_WEBHOOK_S = 300;

/** Janela dupla de rotação de segredo HMAC de webhook em horas (24 horas, RN-INT-30). */
export const JANELA_ROTACAO_SEGREDO_WEBHOOK_H = 24;

/** Limite máximo de caracteres do `external_id` alinhado à ADR 0019 / ADR 0027. */
export const EXTERNAL_ID_REST_MAX = 200;

/** Limites de paginação delta alinhados à ADR 0027 §4 (RN-INT-25). */
export const LIMITE_LISTA_DELTA_MIN = 1;
export const LIMITE_LISTA_DELTA_PADRAO = 100;
export const LIMITE_LISTA_DELTA_MAX = 500;

/** Cabeçalhos padronizados da API REST e dos Webhooks do Macuxi ERP (RN-INT-25, RN-INT-30). */
export const CABECALHOS_API_REST_FDV = Object.freeze({
  autorizacao: 'authorization',
  conectorId: 'x-macuxi-conector-id',
  idempotencia: 'idempotency-key',
  idempotenciaReplayed: 'idempotency-replayed',
  confirmarInativacao: 'x-macuxi-confirmar-inativacao',
  requestId: 'x-request-id',
  webhookId: 'x-macuxi-webhook-id',
  webhookEvent: 'x-macuxi-webhook-event',
  webhookTimestamp: 'x-macuxi-webhook-timestamp',
  webhookSignature: 'x-macuxi-webhook-signature',
} as const);

/** Monta o AAD canônico `integracao.conexao_erp|<tenant_id>|<conexao_id>` em minúsculas (RN-INT-28). */
export function montarAadConexaoErp(tenantId: string, conexaoId: string): string {
  const t = tenantId.trim().toLowerCase();
  const c = conexaoId.trim().toLowerCase();
  if (!t || !c || t.includes('|') || c.includes('|')) {
    throw new RangeError('montarAadConexaoErp: tenantId e conexaoId são obrigatórios e não podem conter "|"');
  }
  return `${PREFIXO_AAD_CONEXAO_ERP}|${t}|${c}`;
}

/** Retorna apenas os 8 primeiros caracteres seguidos de máscara, sem expor o restante do segredo (RN-INT-28). */
export function mascararPrefixoSegredo(segredo: string): string {
  const limpo = segredo.trim();
  if (limpo.length === 0) return '';
  return `${limpo.slice(0, TAMANHO_PREFIXO_SEGREDO)}••••••••`;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Catálogo canônico dos 16 recursos REST do FDV (13 alinhados ADR 0027/0035 + 3 exclusivos FDV — RN-INT-25, ADR 0096)
// ---------------------------------------------------------------------------------------------------------------------

/** Os 13 recursos alinhados com a ADR 0027 / ADR 0035 do Macuxi ERP (`arvore_catalogo` embutida em `produtos`). */
export const RECURSOS_ALINHADOS_ADR_0027 = [
  'filiais',
  'vendedores',
  'formas-pagamento',
  'prazos-pagamento',
  'produtos',
  'precos',
  'estoque',
  'clientes',
  'enderecos',
  'pedidos',
  'pre-cadastros',
  'titulos',
  'notas-fiscais',
] as const;
export type RecursoAlinhadoErp = (typeof RECURSOS_ALINHADOS_ADR_0027)[number];

/** Os 3 recursos exclusivos do Macuxi FDV fora da ADR 0027. */
export const RECURSOS_EXCLUSIVOS_FDV = [
  'transportadoras',
  'tabelas-escalonadas',
  'rotas',
] as const;
export type RecursoExclusivoFdv = (typeof RECURSOS_EXCLUSIVOS_FDV)[number];

/** Os 16 recursos oficiais da API REST do Macuxi FDV (ADR 0089 §2.2, atualizado pela ADR 0096). */
export const RECURSOS_API_REST_FDV = [
  ...RECURSOS_ALINHADOS_ADR_0027,
  ...RECURSOS_EXCLUSIVOS_FDV,
] as const;
export const RecursoApiRestFdv = z.enum(RECURSOS_API_REST_FDV);
export type RecursoApiRestFdv = z.infer<typeof RecursoApiRestFdv>;

/** Ordem de dependência para sincronização delta ERP → FDV (RN-INT-04 / RN-INT-32, ADR 0096). */
export const ORDEM_DELTA_RECURSOS_ERP: readonly RecursoAlinhadoErp[] = Object.freeze([
  'filiais',
  'vendedores',
  'formas-pagamento',
  'prazos-pagamento',
  'produtos',
  'precos',
  'estoque',
  'clientes',
  'enderecos',
  'titulos',
  'notas-fiscais',
]);

export const ACOES_ESCOPO_REST_FDV = ['ler', 'escrever', 'lote', 'webhook'] as const;
export const AcaoEscopoRestFdv = z.enum(ACOES_ESCOPO_REST_FDV);
export type AcaoEscopoRestFdv = z.infer<typeof AcaoEscopoRestFdv>;

export type OrigemRecursoRestFdv = 'alinhado_adr_0027' | 'exclusivo_fdv';

export const ENTIDADES_LEGADAS_HUB_FDV = [
  'filial',
  'vendedor',
  'catalogo_no',
  'forma_pagamento',
  'prazo_pagamento',
  'produto',
  'produto_unidade',
  'preco',
  'estoque',
  'cliente',
  'cliente_endereco',
  'titulo',
  'nota',
  'transportadora',
  'tabela_escalonada',
  'rota',
] as const;
export type EntidadeLegadaHubFdv = (typeof ENTIDADES_LEGADAS_HUB_FDV)[number];

export interface MetadadosRecursoRestFdv {
  readonly recurso: RecursoApiRestFdv;
  /** Segmento usado sob `/v1/<segmento>` (mapeamento 1:1 com `recurso` após a ADR 0096). */
  readonly segmentoAliasV1: string;
  readonly caminhoCanonico: string;
  readonly caminhoAliasV1: string;
  readonly origem: OrigemRecursoRestFdv;
  readonly modulo: ModuloId;
  readonly acoesPermitidas: readonly AcaoEscopoRestFdv[];
  /** Entidade clássica em `ENTIDADES` do Hub, quando houver mapeamento direto. */
  readonly entidadeLegada?: EntidadeLegadaHubFdv;
}

const ACOES_COM_LOTE: readonly AcaoEscopoRestFdv[] = Object.freeze(['ler', 'escrever', 'lote', 'webhook']);
const ACOES_FILA_FDV: readonly AcaoEscopoRestFdv[] = Object.freeze(['ler', 'escrever', 'webhook']);

function defRecurso(
  recurso: RecursoApiRestFdv,
  origem: OrigemRecursoRestFdv,
  modulo: ModuloId,
  acoesPermitidas: readonly AcaoEscopoRestFdv[],
  entidadeLegada?: EntidadeLegadaHubFdv,
  segmentoAliasV1: string = recurso,
): MetadadosRecursoRestFdv {
  return Object.freeze({
    recurso,
    segmentoAliasV1,
    caminhoCanonico: `${PREFIXO_API_REST_CANONICO}/${recurso}`,
    caminhoAliasV1: `${PREFIXO_API_REST_ALIAS}/${segmentoAliasV1}`,
    origem,
    modulo,
    acoesPermitidas,
    ...(entidadeLegada ? { entidadeLegada } : {}),
  });
}

/** Metadados congelados dos 16 recursos REST do FDV (ADR 0089 §2.2, ADR 0096). */
export const METADADOS_RECURSOS_REST_FDV: Readonly<Record<RecursoApiRestFdv, MetadadosRecursoRestFdv>> = Object.freeze({
  filiais: defRecurso('filiais', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'filial'),
  vendedores: defRecurso('vendedores', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'vendedor'),
  'formas-pagamento': defRecurso('formas-pagamento', 'alinhado_adr_0027', 'vendedor', ACOES_COM_LOTE, 'forma_pagamento'),
  'prazos-pagamento': defRecurso('prazos-pagamento', 'alinhado_adr_0027', 'vendedor', ACOES_COM_LOTE, 'prazo_pagamento'),
  produtos: defRecurso('produtos', 'alinhado_adr_0027', 'catalogo', ACOES_COM_LOTE, 'produto'),
  precos: defRecurso('precos', 'alinhado_adr_0027', 'catalogo', ACOES_COM_LOTE, 'preco'),
  estoque: defRecurso('estoque', 'alinhado_adr_0027', 'catalogo', ACOES_COM_LOTE, 'estoque'),
  clientes: defRecurso('clientes', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'cliente'),
  enderecos: defRecurso('enderecos', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'cliente_endereco'),
  pedidos: defRecurso('pedidos', 'alinhado_adr_0027', 'vendedor', ACOES_FILA_FDV),
  'pre-cadastros': defRecurso('pre-cadastros', 'alinhado_adr_0027', 'core', ACOES_FILA_FDV),
  titulos: defRecurso('titulos', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'titulo'),
  'notas-fiscais': defRecurso('notas-fiscais', 'alinhado_adr_0027', 'core', ACOES_COM_LOTE, 'nota'),
  transportadoras: defRecurso('transportadoras', 'exclusivo_fdv', 'vendedor', ACOES_COM_LOTE, 'transportadora'),
  'tabelas-escalonadas': defRecurso('tabelas-escalonadas', 'exclusivo_fdv', 'vendedor', ACOES_COM_LOTE, 'tabela_escalonada'),
  rotas: defRecurso('rotas', 'exclusivo_fdv', 'core', ACOES_COM_LOTE, 'rota'),
});

/** Mapa `segmento alias /v1/ -> recurso canônico` (mapeamento 1:1 para os 16 recursos REST do FDV). */
export const MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO: Readonly<Record<string, RecursoApiRestFdv>> = Object.freeze(
  Object.fromEntries(
    RECURSOS_API_REST_FDV.map((r) => [METADADOS_RECURSOS_REST_FDV[r].segmentoAliasV1, r]),
  ) as Record<string, RecursoApiRestFdv>,
);

/** Mapa das 16 entidades legadas do Hub para o recurso REST canônico do FDV (`catalogo_no` e `produto_unidade` convergem em `produtos`, ADR 0096). */
export const MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV: Readonly<Record<EntidadeLegadaHubFdv, RecursoApiRestFdv>> = Object.freeze({
  filial: 'filiais',
  vendedor: 'vendedores',
  catalogo_no: 'produtos',
  forma_pagamento: 'formas-pagamento',
  prazo_pagamento: 'prazos-pagamento',
  produto: 'produtos',
  produto_unidade: 'produtos',
  preco: 'precos',
  estoque: 'estoque',
  cliente: 'clientes',
  cliente_endereco: 'enderecos',
  titulo: 'titulos',
  nota: 'notas-fiscais',
  transportadora: 'transportadoras',
  tabela_escalonada: 'tabelas-escalonadas',
  rota: 'rotas',
});

const CONJUNTO_EXCLUSIVOS_FDV = new Set<string>(RECURSOS_EXCLUSIVOS_FDV);

/** Resolve nome canônico REST, segmento de alias `/v1/<recurso>` ou entidade legada (`catalogo_no`, `cliente_endereco`, `produto_unidade`). */
export function resolverRecursoRestFdv(nome: string): RecursoApiRestFdv | null {
  if ((RECURSOS_API_REST_FDV as readonly string[]).includes(nome)) {
    return nome as RecursoApiRestFdv;
  }
  if (Object.prototype.hasOwnProperty.call(MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO, nome)) {
    return MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO[nome]!;
  }
  if (Object.prototype.hasOwnProperty.call(MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV, nome)) {
    return MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV[nome as EntidadeLegadaHubFdv];
  }
  return null;
}

/** Indica se o recurso (ou entidade legada) é um dos 3 exclusivos do FDV (`transportadoras`, `tabelas-escalonadas`, `rotas`). */
export function ehRecursoExclusivoFdv(recursoOuEntidade: string): boolean {
  const resolvido = resolverRecursoRestFdv(recursoOuEntidade);
  return resolvido !== null && CONJUNTO_EXCLUSIVOS_FDV.has(resolvido);
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Modos de integração da empresa, máquina de estados e trava anti-duplicidade 409 (RN-INT-24, RN-INT-33)
// ---------------------------------------------------------------------------------------------------------------------

export const MODOS_INTEGRACAO_EMPRESA = [
  'hub_proprio',
  'em_virada_validacao',
  'consumidor_erp_rest',
  'compatibilidade_maxpedido',
] as const;
export const ModoIntegracaoEmpresa = z.enum(MODOS_INTEGRACAO_EMPRESA);
export type ModoIntegracaoEmpresa = z.infer<typeof ModoIntegracaoEmpresa>;

/** Padrão de toda empresa nova ou sem linha em `integracao.empresa_modo`. */
export const MODO_INTEGRACAO_PADRAO: ModoIntegracaoEmpresa = 'hub_proprio';

/** Transições permitidas na máquina de estados `integracao.empresa_modo` (RN-INT-33, RN-INT-35). */
export const TRANSICOES_MODO_INTEGRACAO: Readonly<Record<ModoIntegracaoEmpresa, readonly ModoIntegracaoEmpresa[]>> = Object.freeze({
  hub_proprio: Object.freeze(['em_virada_validacao', 'compatibilidade_maxpedido'] as const),
  em_virada_validacao: Object.freeze(['consumidor_erp_rest', 'hub_proprio'] as const),
  consumidor_erp_rest: Object.freeze(['hub_proprio'] as const),
  compatibilidade_maxpedido: Object.freeze(['hub_proprio'] as const),
});

export type MotivoTransicaoModoInvalida =
  | 'mesmo_modo'
  | 'transicao_nao_permitida'
  | 'reconciliacao_pendente'
  | 'pedido_teste_pendente'
  | 'worker_erp_ativo';

export type ResultadoTransicaoModo =
  | { readonly ok: true; readonly de: ModoIntegracaoEmpresa; readonly para: ModoIntegracaoEmpresa }
  | { readonly ok: false; readonly motivo: MotivoTransicaoModoInvalida; readonly mensagem: string };

/** Verifica se o arco `de -> para` existe na máquina de estados `integracao.empresa_modo` (RN-INT-33, RN-INT-35). */
export function transicaoModoIntegracaoPermitida(de: ModoIntegracaoEmpresa, para: ModoIntegracaoEmpresa): boolean {
  return TRANSICOES_MODO_INTEGRACAO[de].includes(para);
}

/**
 * Avalia uma transição de `integracao.empresa_modo` com pré-condições da RN-INT-33 e RN-INT-35:
 * - `hub_proprio -> consumidor_erp_rest` direto é proibido (precisa passar por `em_virada_validacao`);
 * - `em_virada_validacao -> consumidor_erp_rest` exige `reconciliacaoOk === true` e `pedidoTesteValidado === true`;
 * - `consumidor_erp_rest -> hub_proprio` (rollback) exige `workerErpPausado === true` antes de liberar o Hub;
 * - `hub_proprio <-> compatibilidade_maxpedido` ativa/desativa o Modo 3 (sem salto direto para `consumidor_erp_rest`).
 */
export function avaliarTransicaoModoIntegracao(entrada: {
  de: ModoIntegracaoEmpresa;
  para: ModoIntegracaoEmpresa;
  reconciliacaoOk?: boolean;
  pedidoTesteValidado?: boolean;
  workerErpPausado?: boolean;
}): ResultadoTransicaoModo {
  const { de, para } = entrada;
  if (de === para) {
    return { ok: false, motivo: 'mesmo_modo', mensagem: `A empresa já está no modo ${de}.` };
  }
  if (!transicaoModoIntegracaoPermitida(de, para)) {
    return {
      ok: false,
      motivo: 'transicao_nao_permitida',
      mensagem: `Transição direta de ${de} para ${para} não é permitida (RN-INT-33).`,
    };
  }
  if (de === 'em_virada_validacao' && para === 'consumidor_erp_rest') {
    if (entrada.reconciliacaoOk !== true) {
      return {
        ok: false,
        motivo: 'reconciliacao_pendente',
        mensagem: 'Conclua a reconciliação de paridade sem divergências antes de promover para consumidor_erp_rest (RN-INT-33).',
      };
    }
    if (entrada.pedidoTesteValidado !== true) {
      return {
        ok: false,
        motivo: 'pedido_teste_pendente',
        mensagem: 'Valide um ciclo completo de pedido e retorno antes de promover para consumidor_erp_rest (RN-INT-33).',
      };
    }
  }
  if (de === 'consumidor_erp_rest' && para === 'hub_proprio' && entrada.workerErpPausado !== true) {
    return {
      ok: false,
      motivo: 'worker_erp_ativo',
      mensagem: 'Pause o worker consumidor do Macuxi ERP antes de reverter para hub_proprio (RN-INT-33).',
    };
  }
  return { ok: true, de, para };
}

export type CodigoBloqueioHubPorModo =
  | 'MODO_CONSUMIDOR_ERP_ATIVO'
  | 'EM_VIRADA_VALIDACAO'
  | 'MODO_COMPAT_MAXPEDIDO_ATIVO';

export type ResultadoBloqueioHubPorModo =
  | { readonly bloqueado: false }
  | {
      readonly bloqueado: true;
      readonly status: 409;
      readonly codigo: CodigoBloqueioHubPorModo;
      readonly mensagem: string;
      readonly detalhes: {
        readonly modo_atual: Exclude<ModoIntegracaoEmpresa, 'hub_proprio'>;
        readonly entidade: string;
      };
    };

/**
 * Trava anti-duplicidade do Hub FDV (`RN-INT-24`, `RN-INT-35`):
 * - Leituras (`GET`, `sinal`) são sempre permitidas;
 * - Em `hub_proprio`, escritas são permitidas;
 * - Em `compatibilidade_maxpedido` → bloqueia TODAS as escritas no Hub (inclusive transportadoras, tabelas-escalonadas
 *   e rotas, pois o Modo 3 ingere esses dados) com HTTP `409 MODO_COMPAT_MAXPEDIDO_ATIVO`;
 * - Em `consumidor_erp_rest` e `em_virada_validacao`, os 3 recursos exclusivos do FDV permanecem permitidos e os 13
 *   alinhados ao ERP são bloqueados com HTTP `409`.
 */
export function bloqueioHubPorModo(entrada: {
  modo: ModoIntegracaoEmpresa;
  recursoOuEntidade: string;
  operacao?: 'leitura' | 'escrita';
}): ResultadoBloqueioHubPorModo {
  const operacao = entrada.operacao ?? 'escrita';
  if (operacao === 'leitura' || entrada.modo === 'hub_proprio') {
    return { bloqueado: false };
  }
  if (entrada.modo === 'compatibilidade_maxpedido') {
    return {
      bloqueado: true,
      status: 409,
      codigo: 'MODO_COMPAT_MAXPEDIDO_ATIVO',
      mensagem:
        'Esta empresa está operando no modo de compatibilidade Plug-and-Play. Envios de escrita pelo Hub estão bloqueados para evitar duplicidade.',
      detalhes: {
        modo_atual: 'compatibilidade_maxpedido',
        entidade: entrada.recursoOuEntidade,
      },
    };
  }
  if (ehRecursoExclusivoFdv(entrada.recursoOuEntidade)) {
    return { bloqueado: false };
  }
  if (entrada.modo === 'consumidor_erp_rest') {
    return {
      bloqueado: true,
      status: 409,
      codigo: 'MODO_CONSUMIDOR_ERP_ATIVO',
      mensagem:
        'Esta empresa está integrada pelo modo nativo Conectar ao Macuxi ERP. Envios de escrita pelo Hub legado estão bloqueados para evitar duplicidade.',
      detalhes: {
        modo_atual: 'consumidor_erp_rest',
        entidade: entrada.recursoOuEntidade,
      },
    };
  }
  return {
    bloqueado: true,
    status: 409,
    codigo: 'EM_VIRADA_VALIDACAO',
    mensagem:
      'Esta empresa está em virada de validação para o Macuxi ERP. Envios de escrita pelo Hub legado estão bloqueados para evitar duplicidade.',
    detalhes: {
      modo_atual: 'em_virada_validacao',
      entidade: entrada.recursoOuEntidade,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 3.1 Isolamento criptográfico e de escopo do JWT do Modo 3 (ADR 0092, RN-INT-36)
// ---------------------------------------------------------------------------------------------------------------------

export const FINALIDADE_HKDF_COMPAT_JWT = 'compat_maxpedido.jwt@v1' as const;
export const ISS_JWT_COMPAT_MAXPEDIDO = 'macuxi-fdv-compat' as const;
export const AUD_JWT_COMPAT_MAXPEDIDO = 'macuxi-compat-maxpedido' as const;
export const TYP_JWT_COMPAT_MAXPEDIDO = 'compat_jwt' as const;

function decodificarParteBase64Url(parte: string): Record<string, unknown> | null {
  try {
    const norm = parte.replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(norm + pad, 'base64').toString('utf8')
        : atob(norm + pad);
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Barreira defensiva (ADR 0092 §4.2, RN-INT-36): identifica se um cabeçalho `Authorization: Bearer <jwt>`
 * pertence ao escopo fechado do Modo 3 (`typ === 'compat_jwt'` ou `aud === 'macuxi-compat-maxpedido'`),
 * garantindo recusa imediata em BKO, Portal e App antes de qualquer verificação de usuário.
 */
export function ehTokenJwtCompat(authorizationHeader: string | undefined): boolean {
  if (!authorizationHeader) return false;
  const m = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/i.exec(authorizationHeader.trim());
  if (!m) return false;
  const header = decodificarParteBase64Url(m[1]!);
  const payload = decodificarParteBase64Url(m[2]!);
  if (header?.typ === TYP_JWT_COMPAT_MAXPEDIDO) return true;
  if (payload?.typ === TYP_JWT_COMPAT_MAXPEDIDO) return true;
  if (payload?.aud === AUD_JWT_COMPAT_MAXPEDIDO) return true;
  if (Array.isArray(payload?.aud) && payload.aud.includes(AUD_JWT_COMPAT_MAXPEDIDO)) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// 4. Escopos `<recurso>:<acao>`, compatibilidade legada `integracao.v1` e presets oficiais (RN-INT-26)
// ---------------------------------------------------------------------------------------------------------------------

/** Escopo legado das chaves de Conectores on-premise já instalados (compatibilidade 100%, RN-INT-26). */
export const ESCOPO_LEGADO_CONECTOR = 'integracao.v1' as const;

export type EscopoApiRestFdv = `${RecursoApiRestFdv}:${AcaoEscopoRestFdv}`;

/** Lista fechada de todos os escopos granulares válidos da matriz do FDV (62 escopos). */
export const ESCOPOS_API_REST_FDV_VALIDOS: readonly EscopoApiRestFdv[] = Object.freeze(
  RECURSOS_API_REST_FDV.flatMap((recurso) =>
    METADADOS_RECURSOS_REST_FDV[recurso].acoesPermitidas.map((acao) => `${recurso}:${acao}` as EscopoApiRestFdv),
  ),
);

const CONJUNTO_ESCOPOS_VALIDOS_FDV = new Set<string>(ESCOPOS_API_REST_FDV_VALIDOS);

/** Schema Zod estrito para um escopo granular `<recurso>:<acao>` válido na matriz do FDV. */
export const EscopoApiRestFdvSchema = z
  .string()
  .refine((v): v is EscopoApiRestFdv => CONJUNTO_ESCOPOS_VALIDOS_FDV.has(v), 'Escopo da API REST do FDV inválido ou não permitido para o recurso');

/** Schema Zod para escopo armazenado em `integracao.credencial.escopos` (granulares ou legado `integracao.v1`). */
export const EscopoCredencialFdvSchema = z.union([z.literal(ESCOPO_LEGADO_CONECTOR), EscopoApiRestFdvSchema]);

/** Formata `<recurso>:<acao>` se permitido pela matriz do FDV; retorna `null` caso contrário (ex.: `pedidos:lote`). */
export function montarEscopoRestFdv(recurso: RecursoApiRestFdv, acao: AcaoEscopoRestFdv): EscopoApiRestFdv | null {
  const meta = METADADOS_RECURSOS_REST_FDV[recurso];
  if (!meta.acoesPermitidas.includes(acao)) return null;
  return `${recurso}:${acao}`;
}

export interface ContextoLegadoConector {
  /** Entidades ou recursos habilitados no cadastro do Conector legado. Se omitido, assume todos os 14 recursos de carga. */
  readonly entidades?: readonly string[];
  /** Se o Conector tem `recebe_pedidos = true` (libera `pedidos:ler,escrever` e `pre-cadastros:ler,escrever`). */
  readonly recebePedidos?: boolean;
}

const RECURSOS_CARGA_FDV: readonly RecursoApiRestFdv[] = Object.freeze(
  RECURSOS_API_REST_FDV.filter((r) => METADADOS_RECURSOS_REST_FDV[r].acoesPermitidas.includes('lote')),
);

/**
 * Expande uma credencial legada `integracao.v1` nos escopos granulares equivalentes (`RN-INT-26`):
 * - `ler`, `escrever`, `lote` para cada entidade cadastrada no Conector (ou todos os 14 recursos de carga quando omitido);
 * - `pedidos:ler,escrever` e `pre-cadastros:ler,escrever` quando `recebePedidos` for `true` (padrão `true` se omitido).
 * Webhooks não pertencem ao escopo legado `integracao.v1`.
 */
export function expandirEscopoLegadoConector(contexto?: ContextoLegadoConector): EscopoApiRestFdv[] {
  const saida = new Set<EscopoApiRestFdv>();
  const recursosCarga: RecursoApiRestFdv[] = contexto?.entidades
    ? Array.from(
        new Set(
          contexto.entidades
            .map((e) => resolverRecursoRestFdv(e))
            .filter((r): r is RecursoApiRestFdv => r !== null && METADADOS_RECURSOS_REST_FDV[r].acoesPermitidas.includes('lote')),
        ),
      )
    : [...RECURSOS_CARGA_FDV];

  for (const recurso of recursosCarga) {
    saida.add(`${recurso}:ler`);
    saida.add(`${recurso}:escrever`);
    saida.add(`${recurso}:lote`);
  }

  const recebePedidos = contexto?.recebePedidos ?? true;
  if (recebePedidos) {
    saida.add('pedidos:ler');
    saida.add('pedidos:escrever');
    saida.add('pre-cadastros:ler');
    saida.add('pre-cadastros:escrever');
  }

  return Array.from(saida);
}

/**
 * Valida se `escopos` de uma Chave de API do FDV autoriza `(recurso, acao)` (`RN-INT-26`):
 * - Bloqueia sempre combinações fora da matriz fechada (ex.: `pedidos:lote`);
 * - Aceita correspondência direta `<recurso>:<acao>`;
 * - Mantém 100% de compatibilidade com chaves legadas contendo `'integracao.v1'`.
 */
export function escopoRestPermitido(
  escopos: readonly string[],
  recurso: RecursoApiRestFdv,
  acao: AcaoEscopoRestFdv,
  contextoLegado?: ContextoLegadoConector,
): boolean {
  const alvo = montarEscopoRestFdv(recurso, acao);
  if (!alvo) return false;
  if (escopos.includes(alvo)) return true;
  if (escopos.includes(ESCOPO_LEGADO_CONECTOR)) {
    return expandirEscopoLegadoConector(contextoLegado).includes(alvo);
  }
  return false;
}

export const IDS_PRESET_ESCOPOS_REST_FDV = [
  'conector_erp_local',
  'erp_nuvem_rest',
  'bi_somente_leitura',
] as const;
export type PresetEscoposRestFdvId = (typeof IDS_PRESET_ESCOPOS_REST_FDV)[number];

export interface PresetEscoposRestFdv {
  readonly id: PresetEscoposRestFdvId;
  readonly rotulo: string;
  readonly descricao: string;
  readonly escopos: readonly EscopoApiRestFdv[];
}

/** Presets oficiais da tela `/config › Integração` no modo `API REST do Macuxi FDV` (ADR 0089 §2.3, ADR 0096). */
export const PRESETS_ESCOPOS_REST_FDV: Readonly<Record<PresetEscoposRestFdvId, PresetEscoposRestFdv>> = Object.freeze({
  conector_erp_local: Object.freeze({
    id: 'conector_erp_local',
    rotulo: 'Conector / ERP local',
    descricao: 'Leitura, escrita e lotes nos cadastros, exclusivos FDV, títulos e notas; leitura e retorno de pedidos e pré-cadastros.',
    escopos: Object.freeze<EscopoApiRestFdv[]>(expandirEscopoLegadoConector({ recebePedidos: true })),
  }),
  erp_nuvem_rest: Object.freeze({
    id: 'erp_nuvem_rest',
    rotulo: 'ERP Nuvem (REST)',
    descricao: 'Todos os escopos válidos (leitura, escrita, lote onde permitido e webhook) nos 16 recursos do FDV.',
    escopos: ESCOPOS_API_REST_FDV_VALIDOS,
  }),
  bi_somente_leitura: Object.freeze({
    id: 'bi_somente_leitura',
    rotulo: 'BI somente leitura',
    descricao: 'Somente leitura em todos os 16 recursos licenciados do FDV.',
    escopos: Object.freeze<EscopoApiRestFdv[]>(RECURSOS_API_REST_FDV.map((r) => `${r}:ler` as EscopoApiRestFdv)),
  }),
});

/** Filtra escopos preservando apenas escopos válidos da matriz cujos módulos estão licenciados para a empresa (sem duplicatas). */
export function filtrarEscoposRestFdvPorLicencas(
  escopos: readonly EscopoApiRestFdv[],
  modulosLicenciados: readonly ModuloId[],
): EscopoApiRestFdv[] {
  const permitidos = new Set<ModuloId>(modulosLicenciados);
  const vistos = new Set<EscopoApiRestFdv>();
  const saida: EscopoApiRestFdv[] = [];
  for (const escopo of escopos) {
    if (vistos.has(escopo) || !CONJUNTO_ESCOPOS_VALIDOS_FDV.has(escopo)) continue;
    const sep = escopo.indexOf(':');
    if (sep <= 0) continue;
    const recurso = escopo.slice(0, sep);
    if (!Object.prototype.hasOwnProperty.call(METADADOS_RECURSOS_REST_FDV, recurso)) continue;
    const meta = METADADOS_RECURSOS_REST_FDV[recurso as RecursoApiRestFdv];
    if (permitidos.has(meta.modulo)) {
      vistos.add(escopo);
      saida.push(escopo);
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. Desambiguação determinística de `:id` (UUID vs `ext:<external_id>`) — ADR 0027 / RN-INT-25
// ---------------------------------------------------------------------------------------------------------------------

export const PREFIXO_EXTERNAL_ID_REST = 'ext:' as const;

const PADRAO_UUID_REST = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex
const CONTROLE_ASCII = /[\x00-\x1f\x7f]/;

export type IdentificadorRest =
  | { readonly tipo: 'uuid'; readonly id: string }
  | { readonly tipo: 'external_id'; readonly externalId: string };

export type MotivoIdentificadorRestInvalido =
  | 'vazio'
  | 'uuid_invalido'
  | 'external_id_invalido'
  | 'percent_encoding_invalido';

export type ResultadoAnaliseIdentificadorRest =
  | { readonly ok: true; readonly identificador: IdentificadorRest }
  | { readonly ok: false; readonly motivo: MotivoIdentificadorRestInvalido };

/**
 * Desambigua o parâmetro `:id` das rotas `/integracao/v1/<recurso>/:id` e `/v1/<recurso>/:id` (`RN-INT-25` / ADR 0027):
 * - Com prefixo `ext:` → resolve exclusivamente como `external_id` (`1..200` chars, sem controle ASCII),
 *   mesmo quando o valor externo tiver formato de UUID. Por padrão decodifica URL; informe `{ jaDecodificado: true }`
 *   quando o parâmetro já vier decodificado pelo roteador (ex.: `request.params.id` do Fastify) para evitar *double-decoding*;
 * - Sem prefixo → exige UUID canônico (chave primária `id`), nunca fazendo fallback silencioso para `external_id`.
 */
export function analisarIdentificadorRest(
  bruto: string,
  opcoes?: { readonly jaDecodificado?: boolean },
): ResultadoAnaliseIdentificadorRest {
  if (!bruto || bruto.trim().length === 0) {
    return { ok: false, motivo: 'vazio' };
  }
  if (bruto.startsWith(PREFIXO_EXTERNAL_ID_REST)) {
    const trecho = bruto.slice(PREFIXO_EXTERNAL_ID_REST.length);
    if (trecho.length === 0) {
      return { ok: false, motivo: 'external_id_invalido' };
    }
    let decodificado: string;
    if (opcoes?.jaDecodificado) {
      decodificado = trecho;
    } else {
      try {
        decodificado = decodeURIComponent(trecho);
      } catch {
        return { ok: false, motivo: 'percent_encoding_invalido' };
      }
    }
    if (
      decodificado.length === 0
      || decodificado.length > EXTERNAL_ID_REST_MAX
      || decodificado.trim().length === 0
      || CONTROLE_ASCII.test(decodificado)
    ) {
      return { ok: false, motivo: 'external_id_invalido' };
    }
    return { ok: true, identificador: { tipo: 'external_id', externalId: decodificado } };
  }
  if (!PADRAO_UUID_REST.test(bruto)) {
    return { ok: false, motivo: 'uuid_invalido' };
  }
  return { ok: true, identificador: { tipo: 'uuid', id: bruto.toLowerCase() } };
}

// ---------------------------------------------------------------------------------------------------------------------
// 6. Paginação por cursor delta opaco `{ u, i }` em base64url TS puro — ADR 0027 / RN-INT-25
// ---------------------------------------------------------------------------------------------------------------------

const CURSOR_DELTA_MAX_CHARS = 512;
const BASE64URL_ESTRITO = /^[A-Za-z0-9_-]+$/;

const InstanteUtcRest = z.string().datetime({ message: 'Instante deve estar em ISO-8601 UTC com Z' });

const UuidRestSchema = z.string().regex(PADRAO_UUID_REST, 'UUID inválido');

export const CursorDeltaDados = z.object({
  updated_at: InstanteUtcRest,
  id: UuidRestSchema,
});
export type CursorDeltaDados = z.infer<typeof CursorDeltaDados>;

const CursorDeltaInterno = z
  .object({
    u: InstanteUtcRest,
    i: UuidRestSchema,
  })
  .strict();

const ALFABETO_B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MAPA_B64URL: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(Array.from(ALFABETO_B64URL).map((c, idx) => [c, idx])),
);

function bytesParaBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += ALFABETO_B64URL[(n >>> 18) & 63];
    out += ALFABETO_B64URL[(n >>> 12) & 63];
    if (i + 1 < bytes.length) out += ALFABETO_B64URL[(n >>> 6) & 63];
    if (i + 2 < bytes.length) out += ALFABETO_B64URL[n & 63];
  }
  return out;
}

function base64UrlParaUtf8(token: string): string | null {
  if (token.length % 4 === 1) return null;
  const bytes: number[] = [];
  for (let i = 0; i < token.length; i += 4) {
    const c0 = MAPA_B64URL[token[i]!];
    const c1 = MAPA_B64URL[token[i + 1]!];
    if (c0 === undefined || c1 === undefined) return null;
    const temC2 = i + 2 < token.length;
    const temC3 = i + 3 < token.length;
    const c2 = temC2 ? MAPA_B64URL[token[i + 2]!] : 0;
    const c3 = temC3 ? MAPA_B64URL[token[i + 3]!] : 0;
    if (c2 === undefined || c3 === undefined) return null;
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((n >>> 16) & 255);
    if (temC2) bytes.push((n >>> 8) & 255);
    if (temC3) bytes.push(n & 255);
  }
  // decodificação UTF-8 estrita em TS puro (roda em Node, navegador e Hermes)
  let texto = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++]!;
    if (b0 < 0x80) {
      texto += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      if (i >= bytes.length) return null;
      const b1 = bytes[i++]!;
      if ((b1 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) return null;
      texto += String.fromCharCode(cp);
    } else if ((b0 & 0xf0) === 0xe0) {
      if (i + 1 >= bytes.length) return null;
      const b1 = bytes[i++]!;
      const b2 = bytes[i++]!;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      texto += String.fromCharCode(cp);
    } else if ((b0 & 0xf8) === 0xf0) {
      if (i + 2 >= bytes.length) return null;
      const b1 = bytes[i++]!;
      const b2 = bytes[i++]!;
      const b3 = bytes[i++]!;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      const off = cp - 0x10000;
      texto += String.fromCharCode(0xd800 | (off >> 10), 0xdc00 | (off & 0x3ff));
    } else {
      return null;
    }
  }
  return texto;
}

/** Codifica `(updated_at, id)` em cursor opaco `base64url` (`{ "u": "<iso_utc>", "i": "<uuid>" }`, compatível 1:1 com ADR 0027). */
export function codificarCursorDelta(cursor: CursorDeltaDados): string {
  const validado = CursorDeltaDados.safeParse(cursor);
  if (!validado.success) {
    throw new RangeError('Cursor delta inválido: informe updated_at em ISO-8601 UTC (com Z) e id UUID válido.');
  }
  const carga = JSON.stringify({ u: validado.data.updated_at, i: validado.data.id.toLowerCase() });
  return bytesParaBase64Url(utf8Bytes(carga));
}

/** Decodifica o cursor delta opaco; retorna `null` para qualquer token inválido ou adulterado (nunca lança). */
export function decodificarCursorDelta(token: string): CursorDeltaDados | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > CURSOR_DELTA_MAX_CHARS || !BASE64URL_ESTRITO.test(token)) {
    return null;
  }
  const texto = base64UrlParaUtf8(token);
  if (texto === null) return null;
  try {
    const bruto: unknown = JSON.parse(texto);
    const parsed = CursorDeltaInterno.safeParse(bruto);
    if (!parsed.success) return null;
    return { updated_at: parsed.data.u, id: parsed.data.i.toLowerCase() };
  } catch {
    return null;
  }
}

const BooleanoQuery = z
  .union([
    z.boolean(),
    z.enum(['true', 'false']).transform((v) => v === 'true'),
  ])
  .default(false);

const LimiteQuery = z
  .union([
    z.number(),
    z.string().regex(/^\d+$/, 'limite deve ser um número inteiro positivo').transform((v) => Number(v)),
  ])
  .pipe(z.number().int().min(LIMITE_LISTA_DELTA_MIN).max(LIMITE_LISTA_DELTA_MAX))
  .default(LIMITE_LISTA_DELTA_PADRAO);

/** Schema de query de listagem/delta da API REST (`RN-INT-25`). */
export const QueryListaDeltaFdv = z.object({
  cursor: z
    .string()
    .min(1)
    .max(CURSOR_DELTA_MAX_CHARS)
    .refine((v) => decodificarCursorDelta(v) !== null, 'cursor inválido')
    .optional(),
  alterado_desde: InstanteUtcRest.optional(),
  incluir_inativos: BooleanoQuery,
  limite: LimiteQuery,
});
export type QueryListaDeltaFdv = z.infer<typeof QueryListaDeltaFdv>;

// ---------------------------------------------------------------------------------------------------------------------
// 7. Assinatura e verificação HMAC-SHA256 de Webhooks do Macuxi ERP (RN-INT-30)
// ---------------------------------------------------------------------------------------------------------------------

const PADRAO_HEX_SHA256 = /^[0-9a-f]{64}$/;
const PADRAO_TIMESTAMP_S = /^\d{1,12}$/;

function hexParaBytes32(hex: string): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  }
  return out;
}

function calcularHmacWebhookBytes(segredo: string, timestampS: number, corpoUtf8: string): Uint8Array {
  return hmacSha256Bytes(utf8Bytes(segredo), utf8Bytes(`${timestampS}.${corpoUtf8}`));
}

/**
 * Gera o cabeçalho `X-Macuxi-Webhook-Signature` (`t=<ts>,v1=<hex>[,v1=<hex_anterior>]`), idêntico ao emissor do Macuxi ERP.
 */
export function assinarWebhookErp(entrada: {
  segredo: string;
  segredoAnterior?: string | null;
  timestampS: number;
  corpoUtf8: string;
}): string {
  if (!entrada.segredo || entrada.segredo.trim().length === 0) {
    throw new RangeError('assinarWebhookErp: segredo obrigatório');
  }
  if (!Number.isInteger(entrada.timestampS) || entrada.timestampS < 0) {
    throw new RangeError('assinarWebhookErp: timestampS deve ser inteiro não-negativo em segundos');
  }
  const mensagem = `${entrada.timestampS}.${entrada.corpoUtf8}`;
  const partes = [
    `t=${entrada.timestampS}`,
    `v1=${hmacSha256Hex(entrada.segredo, mensagem)}`,
  ];
  if (entrada.segredoAnterior && entrada.segredoAnterior.trim().length > 0) {
    partes.push(`v1=${hmacSha256Hex(entrada.segredoAnterior, mensagem)}`);
  }
  return partes.join(',');
}

export type MotivoWebhookErpInvalido =
  | 'segredo_ausente'
  | 'cabecalho_invalido'
  | 'timestamp_fora_da_janela'
  | 'assinatura_invalida';

export type CodigoErroWebhookErp =
  | 'SEGREDO_AUSENTE'
  | 'CABECALHO_INVALIDO'
  | 'ASSINATURA_EXPIRADA'
  | 'ASSINATURA_INVALIDA';

export type ResultadoVerificacaoWebhookErp =
  | { readonly ok: true; readonly timestampS: number; readonly usouSegredoAnterior: boolean }
  | {
      readonly ok: false;
      readonly status: 401;
      readonly codigo: CodigoErroWebhookErp;
      readonly motivo: MotivoWebhookErpInvalido;
      readonly timestampS?: number;
    };

/**
 * Verifica `X-Macuxi-Webhook-Signature` (`t=<ts>,v1=<hex>[,v1=<hex2>]`) do receptor do Macuxi ERP (`RN-INT-30`):
 * - Valida formato estrito do cabeçalho (e opcionalmente coerência com `X-Macuxi-Webhook-Timestamp`);
 * - Aplica janela anti-replay `|agoraS - timestampS| <= 300` (±5 min → `401 ASSINATURA_EXPIRADA`);
 * - Compara `HMAC-SHA256(segredo, "${ts}.${corpoUtf8}")` em tempo constante (`timingSafeEqualBytes`) contra o segredo
 *   atual e, enquanto dentro da janela de rotação de 24 h (`rotacaoAte`), também contra o segredo anterior.
 */
export function verificarAssinaturaWebhookErp(entrada: {
  assinaturaCabecalho: string;
  segredoAtual: string;
  segredoAnterior?: string | null;
  /** Limite da janela dupla de rotação de 24 h (epoch em segundos, `Date` ou ISO-8601 UTC). */
  rotacaoAte?: number | Date | string | null;
  corpoUtf8: string;
  /** Opcional: valor do cabeçalho `X-Macuxi-Webhook-Timestamp`; quando fornecido, deve coincidir com `t`. */
  timestampCabecalho?: string | number | null;
  agoraS?: number;
  janelaSegundos?: number;
}): ResultadoVerificacaoWebhookErp {
  if (typeof entrada.segredoAtual !== 'string' || entrada.segredoAtual.trim().length === 0) {
    return { ok: false, status: 401, codigo: 'SEGREDO_AUSENTE', motivo: 'segredo_ausente' };
  }

  if (typeof entrada.assinaturaCabecalho !== 'string' || entrada.assinaturaCabecalho.trim().length === 0) {
    return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' };
  }

  let timestampS: number | null = null;
  const assinaturasV1: Uint8Array[] = [];

  for (const trechoBruto of entrada.assinaturaCabecalho.split(',')) {
    const trecho = trechoBruto.trim();
    if (!trecho) continue;
    const eq = trecho.indexOf('=');
    if (eq <= 0) {
      return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' };
    }
    const chave = trecho.slice(0, eq).trim();
    const valor = trecho.slice(eq + 1).trim();
    if (chave === 't') {
      if (timestampS !== null || !PADRAO_TIMESTAMP_S.test(valor)) {
        return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' };
      }
      timestampS = Number(valor);
    } else if (chave === 'v1') {
      const hex = valor.toLowerCase();
      if (!PADRAO_HEX_SHA256.test(hex)) {
        return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' };
      }
      assinaturasV1.push(hexParaBytes32(hex));
    }
  }

  if (timestampS === null || assinaturasV1.length === 0) {
    return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' };
  }

  if (entrada.timestampCabecalho !== undefined && entrada.timestampCabecalho !== null) {
    const tsCabStr = String(entrada.timestampCabecalho).trim();
    if (!PADRAO_TIMESTAMP_S.test(tsCabStr) || Number(tsCabStr) !== timestampS) {
      return { ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido', timestampS };
    }
  }

  const agoraS = entrada.agoraS ?? Math.floor(Date.now() / 1000);
  const janela = entrada.janelaSegundos ?? JANELA_ANTI_REPLAY_WEBHOOK_S;
  if (!Number.isFinite(agoraS) || !Number.isFinite(janela) || janela < 0 || Math.abs(agoraS - timestampS) > janela) {
    return { ok: false, status: 401, codigo: 'ASSINATURA_EXPIRADA', motivo: 'timestamp_fora_da_janela', timestampS };
  }

  const esperadoAtual = calcularHmacWebhookBytes(entrada.segredoAtual, timestampS, entrada.corpoUtf8);
  let casouAtual = false;
  for (const recebida of assinaturasV1) {
    if (timingSafeEqualBytes(recebida, esperadoAtual)) casouAtual = true;
  }

  let casouAnterior = false;
  const anteriorValido =
    typeof entrada.segredoAnterior === 'string'
    && entrada.segredoAnterior.trim().length > 0
    && dentroDaJanelaRotacao(entrada.rotacaoAte, agoraS);

  if (anteriorValido) {
    const esperadoAnterior = calcularHmacWebhookBytes(entrada.segredoAnterior!, timestampS, entrada.corpoUtf8);
    for (const recebida of assinaturasV1) {
      if (timingSafeEqualBytes(recebida, esperadoAnterior)) casouAnterior = true;
    }
  }

  if (casouAtual) {
    return { ok: true, timestampS, usouSegredoAnterior: false };
  }
  if (casouAnterior) {
    return { ok: true, timestampS, usouSegredoAnterior: true };
  }
  return { ok: false, status: 401, codigo: 'ASSINATURA_INVALIDA', motivo: 'assinatura_invalida', timestampS };
}

function dentroDaJanelaRotacao(rotacaoAte: number | Date | string | null | undefined, agoraS: number): boolean {
  if (rotacaoAte === undefined || rotacaoAte === null) return false;
  if (typeof rotacaoAte === 'number') {
    return Number.isFinite(rotacaoAte) && agoraS <= rotacaoAte;
  }
  const ms = rotacaoAte instanceof Date ? rotacaoAte.getTime() : Date.parse(rotacaoAte);
  if (!Number.isFinite(ms)) return false;
  return agoraS <= Math.floor(ms / 1000);
}
