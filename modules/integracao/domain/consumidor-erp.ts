/**
 * Regras puras do Consumidor REST do Macuxi ERP (ADR 0089 §§3.1–3.3; RN-INT-27, RN-INT-28, RN-INT-29, RN-INT-31, RN-INT-32).
 *
 * Sem I/O:
 * - Traduz registros da API REST do Macuxi ERP (ADR 0027) para os payloads canônicos do pipeline único do Hub FDV
 *   (`RN-INT-29`), sem duplicar regras de Core/Catálogo/Vendedor, removendo `custo_cents` de produtos (`RN-CORE-18`) e
 *   ignorando notas fiscais de homologação sem `conta_como_real === true` (`RN-INF-19`);
 * - Monta payloads e `Idempotency-Key` de saída para pedidos e pré-cadastros (`RN-INT-31`);
 * - Traduz retornos REST de pedidos e pré-cadastros para `RetornoErp` / `RetornoCliente` do motor existente (`RN-INT-31`);
 * - Calcula cadência efetiva (piso >= 15 min), elegibilidade de ciclo, watermark, classificação de falhas HTTP e backoff
 *   exponencial com jitter (`RN-INT-32`).
 */
import {
  BACKOFF_CONSUMIDOR_ERP_MINUTOS,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  type RecursoAlinhadoErp,
} from '@macuxi/platform-sdk';
import {
  Uuid,
  RetornoCliente,
  RetornoErp,
  VERSAO_CONTRATO,
  type ClienteParaErp,
  type Entidade,
  type PedidoParaErp,
} from '../contracts';
import { textoLimpo } from './texto-erp';

/** Recursos de leitura delta ERP → FDV (os 12 recursos de carga da ADR 0027; pedidos e pré-cadastros têm fila própria). */
export type RecursoDeltaCargaErp = Exclude<RecursoAlinhadoErp, 'pedidos' | 'pre-cadastros'>;

/** Sobreposição de segurança do watermark quando derivado de `updated_at` (2 segundos — RN-INT-32). */
const SOBREPOSICAO_WATERMARK_ERP_MS = 2_000;

/** Teto do `Retry-After` respeitado no consumidor (1 hora — alinhado à ADR 0027 §7.3). */
const RETRY_AFTER_MAX_SEGUNDOS = 3_600;

// ---------------------------------------------------------------------------------------------------------------------
// 1. Paridade e cadência delta / elegibilidade / backoff / watermark (RN-INT-28, RN-INT-32)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Normaliza a URL base HTTPS do Macuxi ERP removendo barras finais redundantes (`RN-INT-28`).
 */
export function normalizarUrlBaseErp(urlBase: string): string {
  return urlBase.trim().replace(/\/+$/, '');
}

/**
 * Calcula a cadência efetiva em minutos para um recurso no consumidor REST do Macuxi ERP (`RN-INT-32`):
 * - Nunca fica abaixo do piso oficial `CADENCIA_DELTA_MIN_MINUTOS = 15`;
 * - Para `precos`, `estoque`, `pedidos` e `notas-fiscais`: mínimo 15 min (respeitando `cadenciaConfigMin` se maior);
 * - Para os demais cadastros e `titulos`: padrão de 60 min (respeitando `cadenciaConfigMin` se maior).
 */
export function cadenciaEfetivaRecursoErp(recurso: RecursoAlinhadoErp, cadenciaConfigMin: number): number {
  const pisoConfig = Math.max(CADENCIA_DELTA_MIN_MINUTOS, Math.trunc(cadenciaConfigMin));
  const grupoRapido =
    recurso === 'precos' || recurso === 'estoque' || recurso === 'pedidos' || recurso === 'notas-fiscais';
  const pisoRecurso = grupoRapido ? CADENCIA_DELTA_PADRAO_MINUTOS[recurso] : CADENCIA_DELTA_PADRAO_MINUTOS.demais;
  return Math.max(pisoConfig, pisoRecurso);
}

export interface EstadoCursorElegibilidade {
  readonly cursor_opaco?: string | null;
  readonly ultimo_sucesso_em: string | null;
  readonly proxima_tentativa_em: string | null;
}

export type DecisaoElegibilidadeDelta =
  | { readonly executar: true; readonly motivo: 'forcar' | 'primeira_execucao' | 'continuacao_paginacao' | 'cadencia_vencida' }
  | { readonly executar: false; readonly motivo: 'em_backoff' | 'aguardando_cadencia'; readonly aguardarAte: string };

/**
 * Decide se um recurso pode executar um novo ciclo delta agora, respeitando backoff e cadência >= 15 min (`RN-INT-32`).
 * Quando há `cursor_opaco` pendente de paginação parcial (`tem_mais === true`), libera continuação imediata
 * desde que o recurso não esteja em backoff (`proxima_tentativa_em`).
 */
export function avaliarElegibilidadeDeltaErp(entrada: {
  recurso: RecursoAlinhadoErp;
  cadenciaConfigMin: number;
  cursor: EstadoCursorElegibilidade | null;
  agoraIso: string;
  forcar?: boolean;
}): DecisaoElegibilidadeDelta {
  if (entrada.forcar === true) {
    return { executar: true, motivo: 'forcar' };
  }
  const agoraMs = Date.parse(entrada.agoraIso);
  if (entrada.cursor?.proxima_tentativa_em) {
    const proxMs = Date.parse(entrada.cursor.proxima_tentativa_em);
    if (Number.isFinite(proxMs) && proxMs > agoraMs) {
      return { executar: false, motivo: 'em_backoff', aguardarAte: new Date(proxMs).toISOString() };
    }
  }
  if (textoLimpo(entrada.cursor?.cursor_opaco) !== null) {
    return { executar: true, motivo: 'continuacao_paginacao' };
  }
  if (!entrada.cursor?.ultimo_sucesso_em) {
    return { executar: true, motivo: 'primeira_execucao' };
  }
  const ultimoMs = Date.parse(entrada.cursor.ultimo_sucesso_em);
  if (!Number.isFinite(ultimoMs)) {
    return { executar: true, motivo: 'primeira_execucao' };
  }
  const cadenciaMin = cadenciaEfetivaRecursoErp(entrada.recurso, entrada.cadenciaConfigMin);
  const proximoCicloMs = ultimoMs + cadenciaMin * 60_000;
  if (agoraMs < proximoCicloMs) {
    return { executar: false, motivo: 'aguardando_cadencia', aguardarAte: new Date(proximoCicloMs).toISOString() };
  }
  return { executar: true, motivo: 'cadencia_vencida' };
}

/** Interpreta o cabeçalho `Retry-After` (segundos inteiros ou data HTTP), limitado a `RETRY_AFTER_MAX_SEGUNDOS`. */
function analisarRetryAfterSegundos(valor: string | string[] | undefined, agoraMs: number): number | null {
  const bruto = Array.isArray(valor) ? valor[0] : valor;
  const limpo = textoLimpo(bruto);
  if (!limpo) return null;
  if (/^\d+$/.test(limpo)) {
    const s = Number(limpo);
    return Number.isFinite(s) && s > 0 ? Math.min(s, RETRY_AFTER_MAX_SEGUNDOS) : null;
  }
  const dataMs = Date.parse(limpo);
  if (!Number.isFinite(dataMs)) return null;
  const diffS = Math.ceil((dataMs - agoraMs) / 1000);
  return diffS > 0 ? Math.min(diffS, RETRY_AFTER_MAX_SEGUNDOS) : null;
}

/**
 * Calcula a espera de backoff exponencial com jitter (`1, 2, 4, 8, 16 min`, ±20%, respeitando `Retry-After`) (`RN-INT-32`).
 * `jitterUnitario` é um número em `[0, 1]` (padrão `0.5` = zero deslocamento para chamadas determinísticas).
 */
export function calcularBackoffConsumidorErp(entrada: {
  tentativaFalha: number;
  agoraIso: string;
  retryAfter?: string | string[] | undefined;
  jitterUnitario?: number;
}): { readonly esperaMs: number; readonly proximaTentativaEm: string } {
  const agoraMs = Date.parse(entrada.agoraIso);
  const retryAfterS = analisarRetryAfterSegundos(entrada.retryAfter, agoraMs);
  if (retryAfterS !== null) {
    const esperaMs = retryAfterS * 1000;
    return { esperaMs, proximaTentativaEm: new Date(agoraMs + esperaMs).toISOString() };
  }
  const indice = Math.min(
    Math.max(0, Math.trunc(entrada.tentativaFalha) - 1),
    BACKOFF_CONSUMIDOR_ERP_MINUTOS.length - 1,
  );
  const baseMs = BACKOFF_CONSUMIDOR_ERP_MINUTOS[indice]! * 60_000;
  const u = Math.min(1, Math.max(0, entrada.jitterUnitario ?? 0.5));
  // fator entre 0.80 (-20%) e 1.20 (+20%)
  const fator = 0.8 + u * 0.4;
  const esperaMs = Math.round(baseMs * fator);
  return { esperaMs, proximaTentativaEm: new Date(agoraMs + esperaMs).toISOString() };
}

export type AcaoFalhaHttpErp =
  | {
      readonly acao: 'pausar_conexao';
      readonly codigo: string;
      readonly escopoInsuficiente: boolean;
      readonly mensagem: string;
    }
  | {
      readonly acao: 'rejeitar_sem_retry';
      readonly codigo: string;
      readonly mensagem: string;
    }
  | {
      readonly acao: 'retentar_com_backoff';
      readonly codigo: string;
      readonly mensagem: string;
    };

/**
 * Classifica o erro HTTP/rede retornado pelo Macuxi ERP segundo a `RN-INT-32` (sem nunca ecoar chave ou corpo bruto):
 * - `401` / `403` (incluindo `403 ESCOPO_INSUFICIENTE`) → pausa coletas e alerta o portal;
 * - `409` / `422` (e `400`/`404` em envio) → rejeita sem loop infinito;
 * - `429` / `5xx` / timeout / erro de rede → aplica backoff exponencial com jitter.
 */
export function classificarErroHttpErp(entrada: {
  status: number | null;
  codigoErp?: string | null;
  codigoRede?: string | null;
}): AcaoFalhaHttpErp {
  const codigoErp = entrada.codigoErp?.trim().toUpperCase() || null;

  if (entrada.status === 401) {
    return {
      acao: 'pausar_conexao',
      codigo: codigoErp ?? 'NAO_AUTENTICADO',
      escopoInsuficiente: false,
      mensagem: 'Chave / Token de API ou identificador da integração recusados pela API do ERP (HTTP 401). Verifique a credencial.',
    };
  }
  if (entrada.status === 403) {
    const escopoInsuficiente = codigoErp === 'ESCOPO_INSUFICIENTE';
    return {
      acao: 'pausar_conexao',
      codigo: codigoErp ?? 'ACESSO_NEGADO',
      escopoInsuficiente,
      mensagem: escopoInsuficiente
        ? 'A chave de API do ERP não possui o escopo necessário para esta operação (HTTP 403 ESCOPO_INSUFICIENTE).'
        : 'Acesso negado pela API do ERP (HTTP 403). Confira as permissões e os escopos da chave de API.',
    };
  }
  if (entrada.status === 409 || entrada.status === 422 || entrada.status === 400) {
    return {
      acao: 'rejeitar_sem_retry',
      codigo: codigoErp ?? `HTTP_${entrada.status}`,
      mensagem: `A API do ERP recusou o registro por regra ou conflito (HTTP ${entrada.status}).`,
    };
  }
  if (entrada.status === 429) {
    return {
      acao: 'retentar_com_backoff',
      codigo: codigoErp ?? 'LIMITE_TAXA_ERP',
      mensagem: 'A API do ERP limitou temporariamente a taxa de requisições (HTTP 429). Tentativa reagendada com backoff.',
    };
  }
  if (entrada.status !== null && entrada.status >= 500) {
    return {
      acao: 'retentar_com_backoff',
      codigo: codigoErp ?? `HTTP_${entrada.status}`,
      mensagem: `API do ERP temporariamente indisponível (HTTP ${entrada.status}). Tentativa reagendada com backoff.`,
    };
  }
  const codigoRede = entrada.codigoRede?.trim().toUpperCase() || 'ERRO_REDE_ERP';
  return {
    acao: 'retentar_com_backoff',
    codigo: codigoRede,
    mensagem: `Falha de comunicação com a API do ERP (${codigoRede}). Tentativa reagendada com backoff.`,
  };
}

/**
 * Calcula o próximo watermark `servidor_em` do ciclo delta (`RN-INT-32`):
 * - Prefere o `servidor_em` retornado na primeira página do ciclo;
 * - Na ausência dele, usa `ultimoUpdatedAt - 2 s` (sobreposição de segurança deduplicada pela guarda monotônica).
 */
export function calcularProximoWatermarkErp(entrada: {
  servidorEmPrimeiraPagina: string | null;
  ultimoUpdatedAt?: string | null;
  watermarkAtual?: string | null;
}): string | null {
  let candidato: string | null = null;
  if (entrada.servidorEmPrimeiraPagina && Number.isFinite(Date.parse(entrada.servidorEmPrimeiraPagina))) {
    candidato = new Date(Date.parse(entrada.servidorEmPrimeiraPagina)).toISOString();
  } else if (entrada.ultimoUpdatedAt && Number.isFinite(Date.parse(entrada.ultimoUpdatedAt))) {
    const ms = Math.max(0, Date.parse(entrada.ultimoUpdatedAt) - SOBREPOSICAO_WATERMARK_ERP_MS);
    candidato = new Date(ms).toISOString();
  }
  if (!candidato) return entrada.watermarkAtual ?? null;
  if (entrada.watermarkAtual && Number.isFinite(Date.parse(entrada.watermarkAtual))) {
    if (Date.parse(candidato) < Date.parse(entrada.watermarkAtual)) {
      return new Date(Date.parse(entrada.watermarkAtual)).toISOString();
    }
  }
  return candidato;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Tradutor canônico ERP REST (ADR 0027) → Pipeline único do Hub FDV (RN-INT-29)
// ---------------------------------------------------------------------------------------------------------------------

export interface RegistroTraduzidoHub {
  readonly entidade: Entidade;
  readonly registro: Record<string, unknown>;
}

function numOuNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function isoOuPadrao(v: unknown, padrao: string): string {
  const s = textoLimpo(v);
  if (s && Number.isFinite(Date.parse(s))) {
    return new Date(Date.parse(s)).toISOString();
  }
  return padrao;
}

function parcelasParaArray(v: unknown): number[] {
  if (Array.isArray(v)) {
    return v
      .map((x) => numOuNull(x))
      .filter((x): x is number => x !== null)
      .map((x) => Math.trunc(x));
  }
  if (typeof v === 'string') {
    return v
      .split(/[/,;\s]+/)
      .map((p) => p.trim())
      .filter((p) => /^\d+$/.test(p))
      .map((p) => Number(p));
  }
  return [];
}

function removerIndefinidos(obj: Record<string, unknown>): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) saida[k] = v;
  }
  return saida;
}

/**
 * 2B-01: normaliza EAN/GTIN vindo do ERP antes da validação do Hub.
 * A SEFAZ usa o sentinela `"SEM GTIN"` (e ERPs também enviam string vazia/espaços) para itens sem código de barras;
 * convertê-los para `null` evita rejeição do produto e falha em cascata em preços, estoque e clientes.
 */
function normalizarEanErp(valor: unknown): unknown {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'string') return valor;
  const limpo = valor.trim();
  if (limpo === '' || limpo.replace(/\s+/g, ' ').toUpperCase() === 'SEM GTIN') return null;
  return limpo;
}

function resolverEanProdutoErp(ean: unknown, gtin: unknown): unknown {
  const eanNorm = normalizarEanErp(ean);
  if (eanNorm !== undefined && eanNorm !== null) return eanNorm;
  const gtinNorm = normalizarEanErp(gtin);
  if (gtinNorm !== undefined) return gtinNorm;
  return eanNorm;
}

const REGEX_EXT_ID_PRE_CADASTRO_UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::r\d+)?$/i;

/**
 * 2B-04: extrai o `cliente_uuid` puro a partir de `cliente_uuid` ou `external_id` (`<uuid>` ou `<uuid>:rN`)
 * retornado pelo ERP em `GET /v1/pre-cadastros/...` ou em webhooks `cadastros.pre_cadastro.decidido@v1`.
 */
export function extrairClienteUuidPreCadastro(valor: unknown): string | null {
  const limpo = textoLimpo(valor);
  if (!limpo) return null;
  const m = REGEX_EXT_ID_PRE_CADASTRO_UUID.exec(limpo);
  return m?.[1] ?? null;
}

/**
 * Traduz um registro retornado pela API REST do Macuxi ERP (`GET /v1/<recurso>`) para o(s) registro(s) canônico(s)
 * do pipeline único do Hub FDV (`RN-INT-29`):
 * - `deleted_at !== null` propaga inativação lógica (`ativo: false`) na mesma regra da `RN-INT-06`;
 * - Em `produtos`: remove `custo_cents` (`RN-CORE-18`) e desdobra `unidades[]` em registros `produto_unidade`;
 * - Em `notas-fiscais`: ignora notas de homologação sem `conta_como_real === true` (`RN-INF-19`).
 */
export function traduzirRegistroErpRestParaHub(
  recurso: RecursoDeltaCargaErp,
  item: Readonly<Record<string, unknown>>,
  agoraIso: string,
): RegistroTraduzidoHub[] {
  const externalId = textoLimpo(item.external_id) ?? textoLimpo(item.id);
  if (!externalId) return [];

  const excluido = item.deleted_at !== undefined && item.deleted_at !== null;
  const ativo = excluido ? false : item.ativo !== false;
  const alteradoEm = isoOuPadrao(
    excluido ? (item.deleted_at ?? item.updated_at ?? item.alterado_em) : (item.updated_at ?? item.alterado_em),
    agoraIso,
  );
  const base = { external_id: externalId, ativo, alterado_em: alteradoEm };

  switch (recurso) {
    case 'filiais':
      return [
        {
          entidade: 'filial',
          registro: removerIndefinidos({
            ...base,
            codigo: item.codigo,
            nome: item.nome ?? item.razao_social,
            cnpj: item.cnpj,
            logradouro: item.logradouro,
            numero: item.numero,
            complemento: item.complemento,
            bairro: item.bairro,
            cidade: item.cidade ?? item.municipio,
            uf: item.uf,
            cep: item.cep,
            telefone: item.telefone,
            minimo_cif_cents: item.minimo_cif_cents,
            minimo_faturamento_cents: item.minimo_faturamento_cents,
            modalidade_frete_padrao: item.modalidade_frete_padrao,
          }),
        },
      ];

    case 'vendedores':
      return [
        {
          entidade: 'vendedor',
          registro: removerIndefinidos({
            ...base,
            nome: item.nome,
            email: item.email,
            telefone: item.telefone,
            filial_external_id: item.filial_external_id ?? item.filial_id,
            supervisor_external_id: item.supervisor_external_id,
            gerente_external_id: item.gerente_external_id,
          }),
        },
      ];

    case 'formas-pagamento':
      return [
        {
          entidade: 'forma_pagamento',
          registro: removerIndefinidos({
            ...base,
            codigo: item.codigo,
            nome: item.nome ?? item.descricao,
            ordem: numOuNull(item.ordem) ?? 0,
          }),
        },
      ];

    case 'prazos-pagamento': {
      const parcelas = parcelasParaArray(item.parcelas_dias);
      return [
        {
          entidade: 'prazo_pagamento',
          registro: removerIndefinidos({
            ...base,
            forma_external_id: item.forma_external_id ?? item.forma_pagamento_external_id ?? item.forma_id,
            codigo: item.codigo,
            descricao: item.descricao ?? item.nome,
            parcelas_dias: parcelas,
            prazo_medio_dias: numOuNull(item.prazo_medio_dias),
            percentual_ajuste: numOuNull(item.percentual_ajuste),
            ordem: numOuNull(item.ordem) ?? 0,
          }),
        },
      ];
    }

    case 'produtos': {
      // RN-CORE-18 / ADR 0089 §3.2: custo_cents do ERP NUNCA é propagado ao produto do FDV
      const arvoreCatalogo = Array.isArray(item.arvore_catalogo)
        ? item.arvore_catalogo
        : item.arvore_catalogo === null
          ? null
          : undefined;
      const categoriaFallback =
        Array.isArray(item.arvore_catalogo) && typeof item.arvore_catalogo[0] === 'string'
          ? item.arvore_catalogo[0]
          : undefined;
      const produtoRegistro = removerIndefinidos({
        ...base,
        sku: item.sku ?? item.codigo,
        ean: resolverEanProdutoErp(item.ean, item.gtin),
        nome: item.nome ?? item.descricao,
        marca: item.marca ?? item.marca_nome,
        marca_codigo: item.marca_codigo,
        categoria: item.categoria ?? categoriaFallback,
        unidade: item.unidade ?? item.unidade_base,
        embalagem_medida: item.embalagem_medida,
        embalagem_quantidade: item.embalagem_quantidade,
        caixa_master_unidade: item.caixa_master_unidade,
        caixa_master_quantidade: numOuNull(item.caixa_master_quantidade),
        caixa_master_ean: normalizarEanErp(item.caixa_master_ean),
        catalogo_no_external_id: item.catalogo_no_external_id ?? item.catalogo_no_id,
        arvore_catalogo: arvoreCatalogo,
        preco_venda_cents: item.preco_venda_cents,
        desconto_maximo_pct: item.desconto_maximo_pct,
        aplicacao: item.aplicacao,
        referencias: item.referencias,
        oferece_junto: item.oferece_junto,
        etiquetas: item.etiquetas,
        similares: Array.isArray(item.similares) ? item.similares : item.similares === null ? null : undefined,
      });

      const saida: RegistroTraduzidoHub[] = [{ entidade: 'produto', registro: produtoRegistro }];
      if (Array.isArray(item.unidades)) {
        for (const uBruta of item.unidades) {
          if (!uBruta || typeof uBruta !== 'object' || Array.isArray(uBruta)) continue;
          const u = uBruta as Record<string, unknown>;
          const uUnidade = textoLimpo(u.unidade);
          const uExtId = textoLimpo(u.external_id) ?? textoLimpo(u.id) ?? (uUnidade ? `${externalId}:${uUnidade.toUpperCase()}` : null);
          if (!uExtId || !uUnidade) continue;
          const uExcluida = u.deleted_at !== undefined && u.deleted_at !== null;
          saida.push({
            entidade: 'produto_unidade',
            registro: removerIndefinidos({
              external_id: uExtId,
              ativo: excluido || uExcluida ? false : u.ativo !== false,
              alterado_em: isoOuPadrao(u.updated_at ?? u.alterado_em, alteradoEm),
              produto_external_id: externalId,
              unidade: uUnidade.toUpperCase(),
              fator: numOuNull(u.fator),
              ean: normalizarEanErp(u.ean),
              padrao: u.padrao === true,
            }),
          });
        }
      }
      return saida;
    }

    case 'precos':
      return [
        {
          entidade: 'preco',
          registro: removerIndefinidos({
            ...base,
            tabela_external_id: item.tabela_external_id ?? item.tabela_id,
            tabela_nome: item.tabela_nome ?? 'Tabela Padrão',
            vigencia_inicio: item.vigencia_inicio,
            vigencia_fim: item.vigencia_fim,
            produto_external_id: item.produto_external_id ?? item.produto_id,
            preco_cents: numOuNull(item.preco_cents),
            unidade: item.unidade,
            filial_external_id: item.filial_external_id ?? item.filial_id,
          }),
        },
      ];

    case 'estoque': {
      const filial = textoLimpo(item.filial_external_id) ?? textoLimpo(item.filial_id);
      const ocQtdEscala4 =
        item.oc_quantidade_escala4 !== undefined
          ? numOuNull(item.oc_quantidade_escala4)
          : item.oc_quantidade !== undefined && item.oc_quantidade !== null
            ? Math.round(Number(item.oc_quantidade) * 10_000)
            : undefined;
      return [
        {
          entidade: 'estoque',
          registro: removerIndefinidos({
            ...base,
            deposito_external_id: textoLimpo(item.deposito_external_id) ?? textoLimpo(item.deposito_id) ?? filial,
            deposito_nome: item.deposito_nome,
            produto_external_id: item.produto_external_id ?? item.produto_id,
            saldo: numOuNull(item.saldo),
            filial_external_id: filial,
            previsao_chegada_em: item.previsao_chegada_em,
            oc_numero: item.oc_numero,
            oc_quantidade_escala4: ocQtdEscala4,
          }),
        },
      ];
    }

    case 'clientes': {
      const listaEnderecos = Array.isArray(item.enderecos) ? item.enderecos : [];
      const normalizarEnd = (raw: unknown) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
        const e = raw as Record<string, unknown>;
        return removerIndefinidos({
          logradouro: e.logradouro,
          numero: e.numero,
          complemento: e.complemento,
          bairro: e.bairro,
          cidade: e.cidade ?? e.municipio ?? e.municipio_nome,
          uf: e.uf,
          codigo_uf: e.codigo_uf ?? e.uf_ibge,
          codigo_municipio: e.codigo_municipio ?? e.municipio_ibge,
          cep: e.cep,
        });
      };
      const acharPorTipo = (tipo: string) =>
        listaEnderecos.find(
          (e) => e && typeof e === 'object' && !Array.isArray(e) && textoLimpo((e as Record<string, unknown>).tipo)?.toLowerCase() === tipo,
        );
      const enderecoPrincipal = normalizarEnd(item.endereco_principal ?? acharPorTipo('principal'));
      const enderecoCobranca = normalizarEnd(item.endereco_cobranca ?? acharPorTipo('cobranca'));
      const enderecoEntrega = normalizarEnd(item.endereco_entrega ?? acharPorTipo('entrega'));
      return [
        {
          entidade: 'cliente',
          registro: removerIndefinidos({
            ...base,
            razao_social: item.razao_social,
            nome_fantasia: item.nome_fantasia,
            documento: item.documento ?? item.cnpj_cpf,
            vendedor_external_id: item.vendedor_external_id ?? item.vendedor_id,
            endereco: item.endereco ?? enderecoPrincipal,
            endereco_principal: enderecoPrincipal,
            endereco_cobranca: enderecoCobranca,
            endereco_entrega: enderecoEntrega,
            latitude: item.latitude,
            longitude: item.longitude,
            telefone: item.telefone,
            email: item.email,
            limite_credito_cents: item.limite_credito_cents,
            credito_disponivel_cents: item.credito_disponivel_cents,
            credito_devolucao_cents: item.credito_devolucao_cents,
            inscricao_estadual: item.inscricao_estadual,
            ind_ie_dest: item.ind_ie_dest,
            observacao: item.observacao,
            bloqueado: item.bloqueado === true,
            canal: item.canal,
            contatos: Array.isArray(item.contatos) ? item.contatos : [],
            prazo_medio_max_dias: item.prazo_medio_max_dias,
            formas_pagamento: item.formas_pagamento,
            tabela_preco_external_id: item.tabela_preco_external_id ?? item.tabela_preco_id,
            filial_external_id: item.filial_external_id ?? item.filial_id,
          }),
        },
      ];
    }

    case 'titulos': {
      const situacaoBruta = textoLimpo(item.situacao ?? item.status)?.toLowerCase() ?? 'aberto';
      const situacao =
        situacaoBruta === 'baixado' || situacaoBruta === 'pago' || situacaoBruta === 'liquidado'
          ? 'baixado'
          : situacaoBruta === 'cancelado'
            ? 'cancelado'
            : 'aberto';
      return [
        {
          entidade: 'titulo',
          registro: removerIndefinidos({
            ...base,
            cliente_external_id: item.cliente_external_id ?? item.cliente_id,
            numero: item.numero,
            parcela: item.parcela,
            emissao: item.emissao,
            vencimento: item.vencimento,
            valor_cents: numOuNull(item.valor_cents),
            saldo_cents: numOuNull(item.saldo_cents),
            situacao,
            baixado_em: item.baixado_em,
            nf_numero: item.nf_numero,
            nf_serie: item.nf_serie,
            forma_pagamento: item.forma_pagamento,
          }),
        },
      ];
    }

    case 'notas-fiscais': {
      // ADR 0089 §3.2 / RN-INF-19: ignora notas de homologação sem `conta_como_real === true`
      const ambiente = textoLimpo(item.ambiente)
        ?.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (ambiente === 'homologacao' && item.conta_como_real !== true) {
        return [];
      }
      const pedidoOrigem = Uuid.safeParse(item.pedido_external_id);
      const statusNota = textoLimpo(item.status)?.toLowerCase();
      if (statusNota && statusNota !== 'autorizada' && statusNota !== 'cancelada') return [];
      const cancelada = item.cancelada === true || statusNota === 'cancelada';
      const itensBrutos = Array.isArray(item.itens) ? item.itens : Array.isArray(item.nota_itens) ? item.nota_itens : undefined;
      const itensNormalizados = itensBrutos
        ?.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x)))
        .map((it, idx) =>
          removerIndefinidos({
            sequencia: numOuNull(it.sequencia) ?? idx + 1,
            produto_external_id: textoLimpo(it.produto_external_id ?? it.produto_id),
            produto_codigo: textoLimpo(it.produto_codigo ?? it.codigo ?? it.sku) ?? '',
            produto_nome: textoLimpo(it.produto_nome ?? it.descricao ?? it.nome) ?? '',
            unidade: textoLimpo(it.unidade),
            fator: numOuNull(it.fator),
            quantidade: it.quantidade_escala4 != null ? (numOuNull(it.quantidade_escala4) ?? 0) / 10_000 : numOuNull(it.quantidade) ?? 0,
            preco_unitario_cents: numOuNull(it.preco_unitario_cents ?? it.valor_unitario_cents) ?? 0,
            total_cents: numOuNull(it.total_cents ?? it.valor_total_cents) ?? 0,
            external_id: textoLimpo(it.external_id ?? it.id),
          }),
        );
      return [
        {
          entidade: 'nota',
          registro: removerIndefinidos({
            ...base,
            cliente_external_id: item.cliente_external_id ?? item.cliente_id,
            vendedor_external_id: item.vendedor_external_id ?? item.vendedor_id,
            tipo: item.tipo === 'devolucao' ? 'devolucao' : 'faturamento',
            numero: item.numero !== undefined && item.numero !== null ? String(item.numero) : undefined,
            serie: item.serie !== undefined && item.serie !== null ? String(item.serie) : null,
            emitida_em: isoOuPadrao(item.emitida_em ?? item.autorizada_em, alteradoEm),
            total_cents: numOuNull(item.total_cents ?? item.valor_total_cents),
            quantidade_itens: item.quantidade_itens ?? (itensNormalizados ? itensNormalizados.length : undefined),
            pedido_uuid: 'pedido_uuid' in item ? item.pedido_uuid : pedidoOrigem.success ? pedidoOrigem.data : undefined,
            cancelada,
            forma_pagamento: item.forma_pagamento,
            nf_origem_numero: item.nf_origem_numero,
            nf_origem_serie: item.nf_origem_serie,
            itens: itensNormalizados,
          }),
        },
      ];
    }

    default:
      return [];
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Envio ativo FDV → Macuxi ERP e tradução de retornos (RN-INT-31)
// ---------------------------------------------------------------------------------------------------------------------

/** `Idempotency-Key` determinística para envio de pedido aprovado ao ERP (`RN-INT-31`). */
export function montarIdempotencyKeyPedidoErp(pedidoUuid: string): string {
  return `pedido:${pedidoUuid.trim().toLowerCase()}`;
}

/** `Idempotency-Key` determinística para solicitação de cancelamento de pedido no ERP (`RN-INT-31`). */
export function montarIdempotencyKeyCancelarPedidoErp(pedidoUuid: string): string {
  return `pedido-cancelar:${pedidoUuid.trim().toLowerCase()}`;
}

/** `Idempotency-Key` determinística por revisão para envio de pré-cadastro ao ERP (`RN-INT-31`, ADR 0069). */
export function montarIdempotencyKeyPreCadastroErp(clienteUuid: string, revisao: number): string {
  return `pre-cadastro:${clienteUuid.trim().toLowerCase()}:r${Math.max(1, Math.trunc(revisao))}`;
}

/**
 * Monta a requisição de envio de pedido aprovado ao Macuxi ERP (`POST /v1/pedidos`, `RN-INT-31`).
 */
export function montarRequisicaoEnvioPedidoErp(pedido: PedidoParaErp): {
  readonly metodo: 'POST';
  readonly caminho: '/v1/pedidos';
  readonly idempotencyKey: string;
  readonly corpo: Record<string, unknown>;
} {
  return {
    metodo: 'POST',
    caminho: '/v1/pedidos',
    idempotencyKey: montarIdempotencyKeyPedidoErp(pedido.pedido_uuid),
    corpo: removerIndefinidos({
      external_id: pedido.pedido_uuid,
      pedido_uuid: pedido.pedido_uuid,
      cliente_external_id: pedido.cliente_external_id,
      vendedor_external_id: pedido.vendedor_external_id,
      condicao_pagamento_erp: pedido.condicao_pagamento_erp,
      criado_em: pedido.criado_em,
      aprovado_em: pedido.aprovado_em,
      observacao: pedido.observacao,
      desconto_total_cents: pedido.desconto_total_cents,
      total_cents: pedido.total_cents,
      desconto_pct: pedido.desconto_pct,
      acrescimo_pct: pedido.acrescimo_pct,
      acrescimo_total_cents: pedido.acrescimo_total_cents,
      frete: pedido.frete,
      endereco_entrega: pedido.endereco_entrega,
      pagamento: pedido.pagamento,
      filial: pedido.filial,
      itens: pedido.itens,
    }),
  };
}

/**
 * Monta a requisição de envio de pré-cadastro ao Macuxi ERP (`RN-INT-31`, ADR 0069):
 * Cada revisão é criada por POST. O ERP reserva um external_id por linha,
 * e o cliente_uuid continua identificando o mesmo pré-cadastro ao longo do histórico.
 */
export function externalIdPreCadastroErp(clienteUuid: string, revisao: number): string {
  return revisao > 1 ? `${clienteUuid}:r${revisao}` : clienteUuid;
}

export function montarRequisicaoEnvioPreCadastroErp(
  cliente: ClienteParaErp,
  revisao: number,
): {
  readonly metodo: 'POST';
  readonly caminho: '/v1/pre-cadastros';
  readonly idempotencyKey: string;
  readonly corpo: Record<string, unknown>;
} {
  const rev = Math.max(1, Math.trunc(revisao));
  return {
    metodo: 'POST',
    caminho: '/v1/pre-cadastros',
    idempotencyKey: montarIdempotencyKeyPreCadastroErp(cliente.cliente_uuid, rev),
    corpo: removerIndefinidos({
      external_id: externalIdPreCadastroErp(cliente.cliente_uuid, rev),
      cliente_uuid: cliente.cliente_uuid,
      recebido_em: cliente.recebido_em,
      razao_social: cliente.razao_social,
      nome_fantasia: cliente.nome_fantasia,
      documento: cliente.documento,
      inscricao_estadual: cliente.inscricao_estadual,
      telefone: cliente.telefone,
      email: cliente.email,
      logradouro: cliente.logradouro,
      numero: cliente.numero,
      complemento: cliente.complemento,
      bairro: cliente.bairro,
      cidade: cliente.cidade,
      uf: cliente.uf,
      cep: cliente.cep,
      latitude: cliente.latitude,
      longitude: cliente.longitude,
      filial_external_id: cliente.filial_external_id,
      vendedor_external_id: cliente.vendedor_external_id,
      codigo_fdv: cliente.codigo_fdv,
      revisao: rev,
    }),
  };
}

/**
 * Traduz a resposta de `GET /v1/pedidos/ext:<uuid>/retorno` ou `GET /v1/pedidos/:id` do Macuxi ERP para `RetornoErp`
 * do pipeline interno (`aplicarRetornoPedido`), preservando imutabilidade de `numero_erp` (`RN-INT-31`, `RN-INT-08`).
 * Retorna `null` se o pedido ainda estiver em status intermediário sem retorno definitivo/faturamento.
 */
export function traduzirRetornoPedidoRestParaHub(
  pedidoUuid: string,
  respostaErp: Readonly<Record<string, unknown>>,
  agoraIso: string,
): RetornoErp | null {
  const statusBruto = textoLimpo(respostaErp.status)?.toLowerCase();
  if (!statusBruto) return null;

  let status: RetornoErp['status'] | null = null;
  if (statusBruto === 'integrado' || statusBruto === 'recebido' || statusBruto === 'aprovado' || statusBruto === 'aberto' || statusBruto === 'em_separacao') {
    status = 'integrado';
  } else if (statusBruto === 'rejeitado_erp' || statusBruto === 'recusado' || statusBruto === 'rejeitado') {
    status = 'rejeitado_erp';
  } else if (statusBruto === 'faturado_parcial') {
    status = 'faturado_parcial';
  } else if (statusBruto === 'faturado_total' || statusBruto === 'faturado') {
    status = 'faturado_total';
  } else if (statusBruto === 'faturamento_estornado') {
    status = 'faturamento_estornado';
  } else if (statusBruto === 'cancelado') {
    status = 'cancelado';
  } else if (statusBruto === 'cancelamento_recusado') {
    status = 'cancelamento_recusado';
  }

  if (!status) return null;

  const numeroErp = textoLimpo(respostaErp.numero_erp ?? respostaErp.numero);
  const motivoInformado = textoLimpo(respostaErp.motivo ?? respostaErp.motivo_codigo);
  const motivo =
    (status === 'rejeitado_erp' || status === 'cancelamento_recusado') && !motivoInformado
      ? 'Recusado pelo Macuxi ERP.'
      : motivoInformado;
  const ocorridoEm = isoOuPadrao(respostaErp.ocorrido_em ?? respostaErp.updated_at, agoraIso);

  const notaBruta = respostaErp.nota && typeof respostaErp.nota === 'object' && !Array.isArray(respostaErp.nota)
    ? (respostaErp.nota as Record<string, unknown>)
    : null;
  const notaNumero = notaBruta ? textoLimpo(notaBruta.numero) : null;
  const notaChave = notaBruta ? textoLimpo(notaBruta.chave_acesso ?? notaBruta.chave) : null;
  const nota = notaBruta && notaNumero
    ? {
        numero: notaNumero,
        serie: textoLimpo(notaBruta.serie),
        emitida_em: isoOuPadrao(notaBruta.emitida_em, ocorridoEm),
        total_cents: numOuNull(notaBruta.total_cents) ?? 0,
        ...(notaChave ? { chave_acesso: notaChave } : {}),
      }
    : undefined;

  const itensFaturados = Array.isArray(respostaErp.itens_faturados) ? respostaErp.itens_faturados : undefined;
  const posicaoOperacional = textoLimpo(respostaErp.posicao_operacional) ?? undefined;
  const criticas = Array.isArray(respostaErp.criticas) ? respostaErp.criticas : undefined;
  const itensCortados = Array.isArray(respostaErp.itens_cortados) ? respostaErp.itens_cortados : undefined;

  const candidato = removerIndefinidos({
    versao_contrato: VERSAO_CONTRATO,
    pedido_uuid: pedidoUuid,
    status,
    numero_erp: numeroErp,
    motivo,
    nota,
    estorno_nota: respostaErp.estorno_nota,
    itens_faturados: itensFaturados,
    posicao_operacional: posicaoOperacional,
    criticas,
    itens_cortados: itensCortados,
    ocorrido_em: ocorridoEm,
  });

  const validado = RetornoErp.safeParse(candidato);
  return validado.success ? validado.data : null;
}

/**
 * Traduz a resposta de `GET /v1/pre-cadastros/ext:<uuid>` do Macuxi ERP para `RetornoCliente`
 * do pipeline interno (`aplicarRetornoCliente`, `RN-INT-31`, `RN-INT-22`).
 * Retorna `null` se o pré-cadastro ainda estiver `pendente` ou fora do contrato `RetornoCliente`.
 */
export function traduzirRetornoPreCadastroRestParaHub(
  clienteUuid: string,
  respostaErp: Readonly<Record<string, unknown>>,
  agoraIso: string,
): RetornoCliente | null {
  const statusBruto = textoLimpo(respostaErp.status)?.toLowerCase();
  if (!statusBruto || statusBruto === 'pendente' || statusBruto === 'recebido' || statusBruto === 'reenviado') {
    return null;
  }

  const ocorridoEm = isoOuPadrao(respostaErp.decidido_em ?? respostaErp.ocorrido_em ?? respostaErp.updated_at, agoraIso);
  const revisao = numOuNull(respostaErp.revisao);

  let candidato: Record<string, unknown> | null = null;
  if (statusBruto === 'vinculado' || statusBruto === 'aprovado' || statusBruto === 'aceito') {
    // 2B-04: prioriza sempre `cliente_external_id` (código externo canônico do cliente no ERP) para alinhar com o
    // delta seguinte de `/v1/clientes` e evitar duplicação; só cai em `cliente_id` (UUID) quando ausente/vazio.
    const extId =
      textoLimpo(respostaErp.cliente_external_id) ??
      textoLimpo(respostaErp.external_id_erp) ??
      textoLimpo(respostaErp.cliente_id);
    if (!extId) return null;
    candidato = removerIndefinidos({
      versao_contrato: VERSAO_CONTRATO,
      cliente_uuid: clienteUuid,
      status: 'vinculado',
      external_id: extId,
      revisao: revisao !== null && revisao >= 1 ? Math.trunc(revisao) : undefined,
      ocorrido_em: ocorridoEm,
    });
  } else if (statusBruto === 'recusado' || statusBruto === 'rejeitado' || statusBruto === 'rejeitado_erp') {
    const motivo = textoLimpo(respostaErp.motivo ?? respostaErp.motivo_codigo) ?? 'Pré-cadastro recusado pelo Macuxi ERP.';
    const erros = Array.isArray(respostaErp.erros) && respostaErp.erros.length > 0 ? respostaErp.erros : undefined;
    candidato = removerIndefinidos({
      versao_contrato: VERSAO_CONTRATO,
      cliente_uuid: clienteUuid,
      status: 'rejeitado_erp',
      motivo,
      revisao: revisao !== null && revisao >= 1 ? Math.trunc(revisao) : undefined,
      erros,
      ocorrido_em: ocorridoEm,
    });
  }

  if (!candidato) return null;
  const validado = RetornoCliente.safeParse(candidato);
  return validado.success ? validado.data : null;
}
