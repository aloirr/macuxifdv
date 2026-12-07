/**
 * Especificação OpenAPI 3.1 da API REST do Macuxi FDV (ADR 0089, T-0227 Fase 2B; RN-INT-24, RN-INT-25, RN-INT-26, RN-INT-30).
 *
 * Gerada 100% programaticamente a partir de `METADADOS_RECURSOS_REST_FDV`, `ESCOPOS_API_REST_FDV_VALIDOS`,
 * `PRESETS_ESCOPOS_REST_FDV`, `MODOS_INTEGRACAO_EMPRESA` e dos contratos Zod em `@macuxi/platform-sdk` e `contracts/`.
 * - `gerarOpenApiRestFdv()` / `documentoOpenApiRestFdv()`: documento OpenAPI 3.1.0 completo dos recursos REST + webhooks ERP;
 * - `resumoExtensaoRestFdv()`: extensão `x-macuxi-api-rest-v1` incorporada no `GET /integracao/v1/openapi.json` sem quebrar
 *   as 9 rotas clássicas do Conector.
 *
 * Sem dado de empresa ou segredo (zero `tenant_id`, zero chave real).
 */
import {
  CABECALHOS_API_REST_FDV,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  ESCOPO_LEGADO_CONECTOR,
  ESCOPOS_API_REST_FDV_VALIDOS,
  JANELA_ANTI_REPLAY_WEBHOOK_S,
  JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
  LIMITE_LISTA_DELTA_MAX,
  LIMITE_LISTA_DELTA_MIN,
  LIMITE_LISTA_DELTA_PADRAO,
  METADADOS_RECURSOS_REST_FDV,
  MODO_INTEGRACAO_PADRAO,
  MODOS_INTEGRACAO_EMPRESA,
  ORDEM_DELTA_RECURSOS_ERP,
  PREFIXO_API_REST_ALIAS,
  PREFIXO_API_REST_CANONICO,
  PRESETS_ESCOPOS_REST_FDV,
  RECURSOS_API_REST_FDV,
  type AcaoEscopoRestFdv,
  type MetadadosRecursoRestFdv,
} from '@macuxi/platform-sdk';
import * as apiRest from '../../contracts/api-rest';
import * as base from '../../contracts/base';
import * as clienteErp from '../../contracts/cliente-erp';
import * as conector from '../../contracts/conector';
import * as entidades from '../../contracts/entidades';
import * as hub from '../../contracts/hub';
import * as lote from '../../contracts/lote';
import * as pedido from '../../contracts/pedido';
import {
  CABECALHO_CONECTOR_ID,
  CABECALHO_CONECTOR_VERSAO,
  CABECALHO_IDEMPOTENCIA,
  CODIGOS_BLOQUEIO_HUB_MODO,
  ErroHub,
  LoteAceito,
  LoteResultado,
  RecusaBloqueioHubModo,
  REGEX_CHAVE_IDEMPOTENCIA,
  RespostaSinal,
  RetornoAceito,
  RetornoCliente,
  RetornoClienteAceito,
  RetornoErp,
  SCHEMA_REGISTRO,
  SinalConector,
  VERSAO_CONTRATO,
} from '../../contracts';
import { RETENCAO_IDEMPOTENCIA_API_HORAS } from '../../domain';
import type { DocumentoOpenApi } from './gerar';
import { ConversorZod, type JsonSchema } from './zod-json-schema';

const cabecalhoTitleCase = (nome: string): string =>
  nome
    .split('-')
    .map((parte) => (parte.length > 0 ? parte[0]!.toUpperCase() + parte.slice(1) : parte))
    .join('-');

const PADRAO_IDEMPOTENCIA = REGEX_CHAVE_IDEMPOTENCIA.source;
const CABECALHO_REQUEST_ID = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.requestId);
const CABECALHO_REPLAY_REST = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.idempotenciaReplayed);
const CABECALHO_CONFIRMAR_INATIVACAO = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.confirmarInativacao);
const CABECALHO_WEBHOOK_ID = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.webhookId);
const CABECALHO_WEBHOOK_EVENT = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.webhookEvent);
const CABECALHO_WEBHOOK_TIMESTAMP = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.webhookTimestamp);
const CABECALHO_WEBHOOK_SIGNATURE = cabecalhoTitleCase(CABECALHOS_API_REST_FDV.webhookSignature);

const CABECALHOS_PADRAO_RESP = { [CABECALHO_REQUEST_ID]: { $ref: '#/components/headers/XRequestId' } };
const CABECALHOS_ESCRITA_RESP = {
  ...CABECALHOS_PADRAO_RESP,
  [CABECALHO_REPLAY_REST]: { $ref: '#/components/headers/IdempotencyReplayed' },
};

const refParam = (nome: string) => ({ $ref: `#/components/parameters/${nome}` });
const refResp = (nome: string) => ({ $ref: `#/components/responses/${nome}` });
const refSchema = (nome: string) => ({ $ref: `#/components/schemas/${nome}` });

const jsonMedia = (schema: JsonSchema) => ({ 'application/json': { schema } });

const PARAMETROS_CONECTOR = [refParam('ConectorId'), refParam('ConectorVersao')];
const PARAMETROS_CONECTOR_ESCRITA = [...PARAMETROS_CONECTOR, refParam('IdempotencyKey')];
const PARAMETROS_DELTA = [...PARAMETROS_CONECTOR, refParam('CursorDelta'), refParam('AlteradoDesde'), refParam('IncluirInativos'), refParam('LimiteDelta')];

function respostasComuns(inclui409Modo: boolean, inclui409Idempotencia: boolean, inclui404 = false): Record<string, unknown> {
  const resp: Record<string, unknown> = {
    '400': refResp('RequisicaoInvalida'),
    '401': refResp('NaoAutenticado'),
    '403': refResp('AcessoNegado'),
    '422': refResp('ErroValidacao'),
    '429': refResp('LimiteDeTaxa'),
    '500': refResp('ErroInterno'),
    '503': refResp('ServicoIndisponivel'),
  };
  if (inclui404) resp['404'] = refResp('NaoEncontrado');
  if (inclui409Modo) {
    resp['409'] = refResp('BloqueioModoConsumidorErp');
  } else if (inclui409Idempotencia) {
    resp['409'] = refResp('ConflitoIdempotencia');
  }
  return resp;
}

/** Recursos REST expostos no OpenAPI 3.1 (árvore do catálogo embutida em `produtos.arvore_catalogo`; sem recurso separado `catalogo`). */
const RECURSOS_REST_EXPOSTOS = RECURSOS_API_REST_FDV.filter((r) => (r as string) !== 'catalogo');
const ORDEM_DELTA_EXPOSTA = ORDEM_DELTA_RECURSOS_ERP.filter((r) => (r as string) !== 'catalogo');
const ESCOPOS_REST_EXPOSTOS = ESCOPOS_API_REST_FDV_VALIDOS.filter((e) => !e.startsWith('catalogo:'));

/** Recursos REST obrigatórios para operar no Dia 1 (MVP — T-0243). Os demais são recursos avançados/opcionais. */
export const RECURSOS_MVP_DIA_1 = new Set<string>([
  'filiais',
  'vendedores',
  'formas-pagamento',
  'prazos-pagamento',
  'produtos',
  'precos',
  'estoque',
  'clientes',
  'pedidos',
]);

/** Entidades legadas do Hub `/integracao/v1/lotes` obrigatórias no Dia 1 (MVP — T-0243). */
export const ENTIDADES_MVP_DIA_1 = new Set<string>([
  'filial',
  'vendedor',
  'forma_pagamento',
  'prazo_pagamento',
  'produto',
  'preco',
  'estoque',
  'cliente',
]);

/** Rotas do Hub `/integracao/v1` obrigatórias no Dia 1 (MVP — T-0243). */
export const ROTAS_HUB_MVP_DIA_1 = new Set<string>([
  'enviar_lote',
  'consultar_lote',
  'consultar_cursor',
  'pedidos_pendentes',
  'retorno_pedido',
  'sinal',
]);

export function ehRecursoObrigatorioMvp(recurso: string): boolean {
  return RECURSOS_MVP_DIA_1.has(recurso);
}

/** Guia estruturado "Integração Mínima (Dia 1)" incorporado como `x-macuxi-integracao-minima-dia-1` no OpenAPI 3.1 (T-0243). */
export function resumoIntegracaoMinimaDia1(): Record<string, unknown> {
  return {
    titulo: 'Integração Mínima (Dia 1) — MVP vs Recursos Avançados',
    resumo:
      'Para entrar em produção no Dia 1 basta integrar os 9 recursos/entidades marcados com `x-macuxi-obrigatorio-mvp: true` ' +
      '(cadastros base, preço, estoque, clientes e fila/retorno de pedidos). Recursos avançados podem ser ativados gradualmente sem alterar o contrato v1.',
    compressao_http: {
      entrada_suportada: ['gzip', 'br'],
      saida_suportada: ['br', 'gzip'],
      teto_pos_descompressao_bytes: 8 * 1024 * 1024,
      observacao: 'Envie lotes com Content-Encoding: gzip e negocie resposta com Accept-Encoding: gzip, br. Corpos acima de 8 MiB após descompressão retornam HTTP 413.',
    },
    recursos_dia_1: RECURSOS_REST_EXPOSTOS.filter((r) => RECURSOS_MVP_DIA_1.has(r)),
    recursos_avancados: RECURSOS_REST_EXPOSTOS.filter((r) => !RECURSOS_MVP_DIA_1.has(r)),
    entidades_hub_dia_1: [...ENTIDADES_MVP_DIA_1],
    rotas_hub_dia_1: [...ROTAS_HUB_MVP_DIA_1],
    campos_minimos_vs_avancados: {
      cliente: {
        dia_1: ['external_id', 'alterado_em', 'razao_social', 'documento', 'vendedor_external_id', 'limite_credito_cents', 'bloqueado'],
        avancados: ['credito_disponivel_cents', 'credito_devolucao_cents', 'endereco_principal', 'endereco_cobranca', 'endereco_entrega', 'contatos', 'tabela_preco_external_id', 'prazo_medio_max_dias', 'formas_pagamento', 'canal'],
      },
      produto: {
        dia_1: ['external_id', 'alterado_em', 'sku', 'nome', 'unidade'],
        avancados: ['ean', 'marca', 'marca_codigo', 'categoria', 'arvore_catalogo', 'embalagem_medida', 'embalagem_quantidade', 'caixa_master_unidade', 'caixa_master_quantidade', 'desconto_maximo_pct', 'aplicacao', 'referencias', 'oferece_junto', 'etiquetas'],
      },
      retorno_pedido: {
        dia_1: ['versao_contrato', 'pedido_uuid', 'status', 'numero_erp', 'motivo', 'nota', 'ocorrido_em'],
        avancados: ['itens_faturados', 'posicao_operacional', 'criticas', 'itens_cortados'],
      },
    },
  };
}

function tagDoRecurso(meta: MetadadosRecursoRestFdv): string {
  if (meta.origem === 'exclusivo_fdv') return 'Recursos Exclusivos FDV';
  if (meta.recurso === 'pedidos' || meta.recurso === 'pre-cadastros') return 'Fila FDV → ERP';
  return 'Recursos Alinhados ADR 0027';
}

function schemaItemDoRecurso(conversor: ConversorZod, meta: MetadadosRecursoRestFdv): JsonSchema {
  if (meta.entidadeLegada) {
    return conversor.ref(SCHEMA_REGISTRO[meta.entidadeLegada], 'entrada');
  }
  if (meta.recurso === 'pedidos') return refSchema('PedidoParaErp');
  return refSchema('ClienteParaErp');
}

function montarOperacoesRecurso(
  conversor: ConversorZod,
  meta: MetadadosRecursoRestFdv,
  paths: Record<string, Record<string, unknown>>,
): void {
  const tag = tagDoRecurso(meta);
  const itemSchema = schemaItemDoRecurso(conversor, meta);
  const alinhadoErp = meta.origem === 'alinhado_adr_0027';
  const ehFila = meta.recurso === 'pedidos' || meta.recurso === 'pre-cadastros';
  const obrigatorioMvp = ehRecursoObrigatorioMvp(meta.recurso);
  const basePath = `/${meta.recurso}`;
  const itemPath = `/${meta.recurso}/{id}`;
  const extensao = (acao: AcaoEscopoRestFdv) => ({
    'x-macuxi-recurso': meta.recurso,
    'x-macuxi-escopo': `${meta.recurso}:${acao}`,
    'x-macuxi-escopo-legado': ESCOPO_LEGADO_CONECTOR,
    'x-macuxi-origem': meta.origem,
    'x-macuxi-modulo': meta.modulo,
    'x-macuxi-alias-v1': meta.caminhoAliasV1,
    'x-macuxi-obrigatorio-mvp': obrigatorioMvp,
    ...(meta.entidadeLegada ? { 'x-macuxi-entidade-legada': meta.entidadeLegada } : {}),
  });

  const envelopeLista: JsonSchema = {
    type: 'object',
    required: ['itens', 'proximo_cursor', 'tem_mais', 'servidor_em'],
    properties: {
      itens: { type: 'array', items: itemSchema },
      proximo_cursor: { type: ['string', 'null'], description: 'Cursor opaco base64url para a próxima página.' },
      tem_mais: { type: 'boolean' },
      servidor_em: { type: 'string', format: 'date-time' },
    },
  };

  // GET /{recurso} — listagem / delta por cursor opaco
  paths[basePath] = {
    get: {
      operationId: `rest_listar_${meta.recurso.replaceAll('-', '_')}`,
      summary: `Lista ou consulta delta de ${meta.recurso} por cursor opaco.`,
      description: `Paginação determinística ordenada por updated_at ASC, id ASC (nunca OFFSET). Alias curto: ${meta.caminhoAliasV1}.`,
      tags: [tag],
      parameters: PARAMETROS_DELTA,
      responses: {
        '200': {
          description: `Página delta de ${meta.recurso}.`,
          headers: CABECALHOS_PADRAO_RESP,
          content: jsonMedia(envelopeLista),
        },
        ...respostasComuns(false, false),
      },
      ...extensao('ler'),
    },
  };

  // GET /{recurso}/{id} — UUID ou ext:<external_id>
  paths[itemPath] = {
    get: {
      operationId: `rest_obter_${meta.recurso.replaceAll('-', '_')}`,
      summary: `Obtém um registro de ${meta.recurso} por UUID ou ext:<external_id>.`,
      description: 'Resolução determinística: UUID consulta a chave primária; prefixo ext: consulta external_id sem fallback silencioso.',
      tags: [tag],
      parameters: [...PARAMETROS_CONECTOR, refParam('IdentificadorRest')],
      responses: {
        '200': {
          description: `Registro encontrado em ${meta.recurso}.`,
          headers: CABECALHOS_PADRAO_RESP,
          content: jsonMedia(itemSchema),
        },
        ...respostasComuns(false, false, true),
      },
      ...extensao('ler'),
    },
  };

  if (ehFila) {
    const retornoCorpo = meta.recurso === 'pedidos' ? conversor.ref(RetornoErp, 'entrada') : conversor.ref(RetornoCliente, 'entrada');
    const retornoResp = meta.recurso === 'pedidos' ? conversor.ref(RetornoAceito, 'saida') : conversor.ref(RetornoClienteAceito, 'saida');
    const retornoPath = `${itemPath}/retorno`;
    const opRetorno = (metodo: 'post' | 'patch') => ({
      operationId: `rest_${metodo}_retorno_${meta.recurso.replaceAll('-', '_')}`,
      summary: `Registra o retorno do ERP para ${meta.recurso}.`,
      description: 'Idempotente via Idempotency-Key (24 h). Bloqueado com HTTP 409 quando a empresa está em em_virada_validacao ou consumidor_erp_rest (RN-INT-24).',
      tags: [tag],
      parameters: [...PARAMETROS_CONECTOR_ESCRITA, refParam('IdentificadorRest')],
      requestBody: { required: true, content: jsonMedia(retornoCorpo) },
      responses: {
        '200': { description: 'Retorno aplicado ou repetido.', headers: CABECALHOS_ESCRITA_RESP, content: jsonMedia(retornoResp) },
        ...respostasComuns(alinhadoErp, true, true),
      },
      ...extensao('escrever'),
    });
    paths[retornoPath] = {
      post: opRetorno('post'),
      patch: opRetorno('patch'),
    };
    return;
  }

  // POST /{recurso} — criação unitária
  paths[basePath]!.post = {
    operationId: `rest_criar_${meta.recurso.replaceAll('-', '_')}`,
    summary: `Cria registro unitário em ${meta.recurso} (idempotente via Idempotency-Key 24 h).`,
    description: alinhadoErp
      ? 'Recusado com HTTP 409 (EM_VIRADA_VALIDACAO / MODO_CONSUMIDOR_ERP_ATIVO) quando a empresa está fora de hub_proprio (RN-INT-24).'
      : 'Recurso exclusivo do Macuxi FDV (permanece editável independentemente do modo consumidor ERP).',
    tags: [tag],
    parameters: PARAMETROS_CONECTOR_ESCRITA,
    requestBody: { required: true, content: jsonMedia(itemSchema) },
    responses: {
      '201': { description: 'Registro criado.', headers: CABECALHOS_ESCRITA_RESP, content: jsonMedia(itemSchema) },
      ...respostasComuns(alinhadoErp, true),
    },
    ...extensao('escrever'),
  };

  // PUT /{recurso}/{id} — upsert / reativação
  paths[itemPath]!.put = {
    operationId: `rest_substituir_${meta.recurso.replaceAll('-', '_')}`,
    summary: `Substitui ou reativa um registro em ${meta.recurso} por UUID ou ext:<external_id>.`,
    description: 'Idempotente via Idempotency-Key (24 h). Suporta reativação por ext:<external_id> com ativo: true.',
    tags: [tag],
    parameters: [...PARAMETROS_CONECTOR_ESCRITA, refParam('IdentificadorRest')],
    requestBody: { required: true, content: jsonMedia(itemSchema) },
    responses: {
      '200': { description: 'Registro atualizado ou reativado.', headers: CABECALHOS_ESCRITA_RESP, content: jsonMedia(itemSchema) },
      ...respostasComuns(alinhadoErp, true, true),
    },
    ...extensao('escrever'),
  };

  // PATCH /{recurso}/{id} — ADR 0089 §2.2: notas-fiscais não aceita PATCH (405)
  if (meta.recurso !== 'notas-fiscais') {
    paths[itemPath]!.patch = {
      operationId: `rest_atualizar_parcial_${meta.recurso.replaceAll('-', '_')}`,
      summary: `Atualiza parcialmente um registro em ${meta.recurso}.`,
      description: 'Idempotente via Idempotency-Key (24 h).',
      tags: [tag],
      parameters: [...PARAMETROS_CONECTOR_ESCRITA, refParam('IdentificadorRest')],
      requestBody: { required: true, content: jsonMedia({ type: 'object', additionalProperties: true }) },
      responses: {
        '200': { description: 'Registro atualizado parcialmente.', headers: CABECALHOS_ESCRITA_RESP, content: jsonMedia(itemSchema) },
        ...respostasComuns(alinhadoErp, true, true),
      },
      ...extensao('escrever'),
    };
  }

  // DELETE /{recurso}/{id} — exclusão lógica
  paths[itemPath]!.delete = {
    operationId: `rest_inativar_${meta.recurso.replaceAll('-', '_')}`,
    summary: `Exclusão lógica de registro em ${meta.recurso} (ativo=false, deleted_at=now()).`,
    description: 'Propagada nos deltas quando incluir_inativos=true; reativável via PUT /ext:<external_id>.',
    tags: [tag],
    parameters: [...PARAMETROS_CONECTOR_ESCRITA, refParam('IdentificadorRest')],
    responses: {
      '200': {
        description: 'Registro inativado logicamente.',
        headers: CABECALHOS_ESCRITA_RESP,
        content: jsonMedia({ type: 'object', required: ['ativo'], properties: { ativo: { type: 'boolean', const: false } } }),
      },
      ...respostasComuns(alinhadoErp, true, true),
    },
    ...extensao('escrever'),
  };

  // POST /{recurso}/lotes — lote assíncrono (até 5.000 registros / 8 MiB / trava 30%)
  paths[`${basePath}/lotes`] = {
    post: {
      operationId: `rest_lote_${meta.recurso.replaceAll('-', '_')}`,
      summary: `Envia lote assíncrono de ${meta.recurso} (até 5.000 registros / 8 MiB).`,
      description: 'Trava de inativação em massa de 30% (RN-INT-06). Idempotente via Idempotency-Key (24 h).',
      tags: [tag],
      parameters: [...PARAMETROS_CONECTOR_ESCRITA, refParam('ConfirmarInativacao')],
      requestBody: {
        required: true,
        content: jsonMedia({
          type: 'object',
          required: ['modo', 'registros'],
          properties: {
            modo: { type: 'string', enum: ['completo', 'delta'] },
            registros: { type: 'array', maxItems: 5000, items: itemSchema },
          },
        }),
      },
      responses: {
        '202': {
          description: 'Lote aceito para processamento assíncrono.',
          headers: CABECALHOS_ESCRITA_RESP,
          content: jsonMedia(conversor.ref(LoteAceito, 'saida')),
        },
        ...respostasComuns(alinhadoErp, true),
      },
      ...extensao('lote'),
    },
  };
}

/**
 * Resumo estruturado incorporado como extensão OpenAPI 3.1 `x-macuxi-api-rest-v1` no `GET /integracao/v1/openapi.json`
 * (ADR 0089, RN-INT-24/25/26/30). Determinístico e sem nenhum identificador ou dado de empresa.
 */
export function resumoExtensaoRestFdv(): Record<string, unknown> {
  return {
    adr: '0089',
    versao: VERSAO_CONTRATO,
    prefixo_canonico: PREFIXO_API_REST_CANONICO,
    prefixo_alias_v1: PREFIXO_API_REST_ALIAS,
    autenticacao: {
      esquema: 'Bearer',
      cabecalho_conector: CABECALHO_CONECTOR_ID,
      escopo_legado_compativel: ESCOPO_LEGADO_CONECTOR,
      formato_escopo: '<recurso>:<acao>',
    },
    idempotencia: {
      cabecalho: CABECALHO_IDEMPOTENCIA,
      cabecalho_replay: CABECALHO_REPLAY_REST,
      padrao: PADRAO_IDEMPOTENCIA,
      retencao_horas: RETENCAO_IDEMPOTENCIA_API_HORAS,
    },
    paginacao_delta: {
      parametros: ['cursor', 'alterado_desde', 'incluir_inativos', 'limite'],
      limite_min: LIMITE_LISTA_DELTA_MIN,
      limite_padrao: LIMITE_LISTA_DELTA_PADRAO,
      limite_max: LIMITE_LISTA_DELTA_MAX,
      ordem_delta_erp: [...ORDEM_DELTA_EXPOSTA],
    },
    modos_integracao: {
      estados: [...MODOS_INTEGRACAO_EMPRESA],
      padrao: MODO_INTEGRACAO_PADRAO,
      bloqueio_escrita_hub_status: 409,
      bloqueio_escrita_hub_codigos: [...CODIGOS_BLOQUEIO_HUB_MODO],
    },
    recursos: RECURSOS_REST_EXPOSTOS.map((r) => {
      const m = METADADOS_RECURSOS_REST_FDV[r];
      return {
        recurso: m.recurso,
        caminho_canonico: m.caminhoCanonico,
        caminho_alias_v1: m.caminhoAliasV1,
        origem: m.origem,
        modulo: m.modulo,
        obrigatorio_mvp: ehRecursoObrigatorioMvp(m.recurso),
        acoes_permitidas: [...m.acoesPermitidas],
        ...(m.entidadeLegada ? { entidade_legada: m.entidadeLegada } : {}),
      };
    }),
    escopos_validos: [...ESCOPOS_REST_EXPOSTOS],
    presets_escopos: Object.values(PRESETS_ESCOPOS_REST_FDV).map((p) => ({
      id: p.id,
      rotulo: p.rotulo,
      descricao: p.descricao,
      total_escopos: p.escopos.filter((e) => !e.startsWith('catalogo:')).length,
    })),
    webhooks_macuxi_erp: {
      caminho_receptor: `${PREFIXO_API_REST_CANONICO}/webhooks/erp/{codigo_empresa}`,
      caminho_receptor_legado: `${PREFIXO_API_REST_CANONICO}/webhooks/macuxi-erp/{codigo_empresa}`,
      algoritmo: 'HMAC-SHA256',
      janela_anti_replay_s: JANELA_ANTI_REPLAY_WEBHOOK_S,
      rotacao_dupla_h: JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
      cadencia_delta_min_minutos: CADENCIA_DELTA_MIN_MINUTOS,
      cadencias_padrao_minutos: { ...CADENCIA_DELTA_PADRAO_MINUTOS },
      cabecalhos: [
        CABECALHO_WEBHOOK_ID,
        CABECALHO_WEBHOOK_EVENT,
        CABECALHO_WEBHOOK_TIMESTAMP,
        CABECALHO_WEBHOOK_SIGNATURE,
      ],
    },
  };
}

/**
 * Gera a especificação OpenAPI 3.1.0 completa da API REST do Macuxi FDV (escopos granulares,
 * `Idempotency-Key` 24 h, trava 409, segurança Bearer + `X-Macuxi-Conector-Id` e receptor de webhooks da API do ERP).
 */
export function gerarOpenApiRestFdv(): DocumentoOpenApi {
  const conversor = new ConversorZod();
  for (const modulo of [base, entidades, lote, pedido, clienteErp, conector, hub, apiRest]) {
    conversor.registrar(modulo);
  }
  // Garante presença dos schemas de item usados por referência direta
  conversor.ref(pedido.PedidoParaErp, 'saida');
  conversor.ref(clienteErp.ClienteParaErp, 'saida');

  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of RECURSOS_REST_EXPOSTOS) {
    montarOperacoesRecurso(conversor, METADADOS_RECURSOS_REST_FDV[r], paths);
  }

  // Operações transversais (lotes, cursores, sinal e receptor de webhooks HMAC de API do ERP)
  paths['/lotes/{id}'] = {
    get: {
      operationId: 'rest_consultar_lote',
      summary: 'Consulta o resultado e os erros por linha de um lote assíncrono.',
      tags: ['Operação e Webhooks'],
      parameters: [
        ...PARAMETROS_CONECTOR,
        { name: 'id', in: 'path', required: true, description: 'UUID do lote.', schema: { type: 'string', format: 'uuid' } },
      ],
      responses: {
        '200': { description: 'Resultado do lote.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(conversor.ref(LoteResultado, 'saida')) },
        ...respostasComuns(false, false, true),
      },
      'x-macuxi-obrigatorio-mvp': true,
    },
  };

  paths['/sinal'] = {
    post: {
      operationId: 'rest_sinal_conector',
      summary: 'Sinal de vida do Conector on-premise (liberado mesmo em modo consumidor ERP e abaixo da versão mínima).',
      tags: ['Operação e Webhooks'],
      parameters: PARAMETROS_CONECTOR,
      requestBody: { required: true, content: jsonMedia(conversor.ref(SinalConector, 'entrada')) },
      responses: {
        '200': { description: 'Política de versão vigente.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(conversor.ref(RespostaSinal, 'saida')) },
        ...respostasComuns(false, false),
      },
      'x-macuxi-obrigatorio-mvp': true,
    },
  };

  const operacaoWebhookErp = {
    summary: 'Receptor de Webhooks assinados (HMAC-SHA256) emitidos pela API do ERP (RN-INT-30).',
    description:
      `Valida janela anti-replay ±${JANELA_ANTI_REPLAY_WEBHOOK_S}s, assinatura HMAC-SHA256 em tempo constante (com janela dupla de rotação de ${JANELA_ROTACAO_SEGREDO_WEBHOOK_H} h) e deduplica por X-Macuxi-Webhook-Id.`,
    tags: ['Operação e Webhooks'],
    security: [{ webhookHmacErp: [] }],
    parameters: [
      { name: 'codigo_empresa', in: 'path', required: true, description: 'Código da empresa no Macuxi FDV.', schema: { type: 'string', minLength: 1, maxLength: 64 } },
      refParam('WebhookId'),
      refParam('WebhookEvent'),
      refParam('WebhookTimestamp'),
    ],
    requestBody: {
      required: true,
      content: jsonMedia({
        type: 'object',
        additionalProperties: true,
        description: 'Payload JSON do evento emitido pela API do ERP (assinado sobre o corpo bruto UTF-8).',
      }),
    },
    responses: {
      '200': {
        description: 'Webhook recebido e enfileirado (ou duplicata já processada).',
        headers: CABECALHOS_PADRAO_RESP,
        content: jsonMedia({
          type: 'object',
          required: ['recebido', 'duplicado'],
          properties: {
            recebido: { type: 'boolean', const: true },
            duplicado: { type: 'boolean' },
          },
        }),
      },
      '401': refResp('NaoAutenticado'),
      '429': refResp('LimiteDeTaxa'),
      '500': refResp('ErroInterno'),
    },
    'x-macuxi-obrigatorio-mvp': true,
  };

  paths['/webhooks/erp/{codigo_empresa}'] = {
    post: {
      operationId: 'rest_receber_webhook_erp',
      ...operacaoWebhookErp,
    },
  };

  paths['/webhooks/macuxi-erp/{codigo_empresa}'] = {
    post: {
      operationId: 'rest_receber_webhook_macuxi_erp',
      deprecated: true,
      ...operacaoWebhookErp,
    },
  };

  const erroSchema = conversor.converter(ErroHub, 'saida');
  const bloqueioSchema = conversor.converter(RecusaBloqueioHubModo, 'saida');

  const respostas: Record<string, unknown> = {
    RequisicaoInvalida: { description: 'Requisição fora do contrato ou Idempotency-Key inválida.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    NaoAutenticado: { description: 'Credencial ausente, inválida, expirada, revogada ou assinatura HMAC do webhook inválida/expirada.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    AcessoNegado: { description: 'Escopo insuficiente (`ESCOPO_INSUFICIENTE`), Conector inativo, IP não permitido ou módulo não licenciado.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    NaoEncontrado: { description: 'Recurso não encontrado para a empresa autenticada.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    ConflitoIdempotencia: { description: 'Idempotency-Key reutilizada nas últimas 24 h com requisição ou corpo diferente (`CONFLITO`).', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    BloqueioModoConsumidorErp: {
      description: 'Trava anti-duplicidade (RN-INT-24): escrita recusada com `EM_VIRADA_VALIDACAO` ou `MODO_CONSUMIDOR_ERP_ATIVO`, ou conflito de `Idempotency-Key`.',
      headers: CABECALHOS_PADRAO_RESP,
      content: jsonMedia({ anyOf: [bloqueioSchema, erroSchema] }),
    },
    ErroValidacao: { description: 'Recusa por regra de negócio ou payload inválido.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    LimiteDeTaxa: { description: 'Limite de taxa atingido; respeite Retry-After.', headers: { ...CABECALHOS_PADRAO_RESP, 'Retry-After': { $ref: '#/components/headers/RetryAfter' } }, content: jsonMedia(erroSchema) },
    ErroInterno: { description: 'Erro interno inesperado.', headers: CABECALHOS_PADRAO_RESP, content: jsonMedia(erroSchema) },
    ServicoIndisponivel: { description: 'Serviço temporariamente indisponível.', headers: { ...CABECALHOS_PADRAO_RESP, 'Retry-After': { $ref: '#/components/headers/RetryAfter' } }, content: jsonMedia(erroSchema) },
  };

  const parametros: Record<string, unknown> = {
    ConectorId: {
      name: CABECALHO_CONECTOR_ID,
      in: 'header',
      required: true,
      description: 'Identificador da integração / Conector cadastrado na empresa.',
      schema: { type: 'string', minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9._-]+$' },
    },
    ConectorVersao: {
      name: CABECALHO_CONECTOR_VERSAO,
      in: 'header',
      required: false,
      description: 'Versão semver do Conector on-premise (opcional para integradores REST).',
      schema: { type: 'string', maxLength: 40 },
    },
    IdempotencyKey: {
      name: CABECALHO_IDEMPOTENCIA,
      in: 'header',
      required: true,
      description: `Chave de idempotência (16 a 128 caracteres, retenção ${RETENCAO_IDEMPOTENCIA_API_HORAS} h, RN-INT-25).`,
      schema: { type: 'string', pattern: PADRAO_IDEMPOTENCIA },
    },
    ConfirmarInativacao: {
      name: CABECALHO_CONFIRMAR_INATIVACAO,
      in: 'header',
      required: false,
      description: 'Quando aplicável, sinaliza confirmação explícita para cargas com inativação em massa.',
      schema: { type: 'boolean' },
    },
    IdentificadorRest: {
      name: 'id',
      in: 'path',
      required: true,
      description: 'UUID do registro ou `ext:<external_id_url_encoded>` (1..200 chars, sem fallback silencioso).',
      schema: { type: 'string', minLength: 1, maxLength: 220 },
    },
    CursorDelta: {
      name: 'cursor',
      in: 'query',
      required: false,
      description: 'Cursor opaco base64url retornado em `proximo_cursor` da página anterior.',
      schema: { type: 'string', minLength: 1, maxLength: 512 },
    },
    AlteradoDesde: {
      name: 'alterado_desde',
      in: 'query',
      required: false,
      description: 'Filtro de delta por instante ISO-8601 UTC terminado em Z.',
      schema: { type: 'string', format: 'date-time' },
    },
    IncluirInativos: {
      name: 'incluir_inativos',
      in: 'query',
      required: false,
      description: 'Inclui registros com exclusão lógica (deleted_at / ativo=false). Padrão: false.',
      schema: { type: 'boolean', default: false },
    },
    LimiteDelta: {
      name: 'limite',
      in: 'query',
      required: false,
      description: `Tamanho da página delta (${LIMITE_LISTA_DELTA_MIN}..${LIMITE_LISTA_DELTA_MAX}, padrão ${LIMITE_LISTA_DELTA_PADRAO}).`,
      schema: { type: 'integer', minimum: LIMITE_LISTA_DELTA_MIN, maximum: LIMITE_LISTA_DELTA_MAX, default: LIMITE_LISTA_DELTA_PADRAO },
    },
    WebhookId: {
      name: CABECALHO_WEBHOOK_ID,
      in: 'header',
      required: true,
      description: 'Identificador único do evento de webhook para deduplicação idempotente (RN-INT-30).',
      schema: { type: 'string', minLength: 1, maxLength: 128 },
    },
    WebhookEvent: {
      name: CABECALHO_WEBHOOK_EVENT,
      in: 'header',
      required: true,
      description: 'Nome canônico do evento de webhook emitido pelo Macuxi ERP.',
      schema: { type: 'string', minLength: 1, maxLength: 120 },
    },
    WebhookTimestamp: {
      name: CABECALHO_WEBHOOK_TIMESTAMP,
      in: 'header',
      required: true,
      description: `Carimbo Unix em segundos (janela anti-replay ±${JANELA_ANTI_REPLAY_WEBHOOK_S}s).`,
      schema: { type: 'string', pattern: '^\\d{1,12}$' },
    },
  };

  const { documento, schemas } = conversor.finalizar({ paths, respostas, parametros });

  return {
    openapi: '3.1.0',
    info: {
      title: 'Macuxi FDV — API REST de Integração (ADR 0089)',
      version: VERSAO_CONTRATO,
      summary: `Especificação oficial OpenAPI 3.1 da API REST do Macuxi FDV (${RECURSOS_REST_EXPOSTOS.length} recursos, escopos granulares, Idempotency-Key 24 h e Webhooks do Macuxi ERP).`,
      description:
        'API REST unificada do Macuxi FDV alinhada à ADR 0027 do Macuxi ERP (ADR 0089). ' +
        'Autenticação de máquina via Authorization: Bearer <chave> + X-Macuxi-Conector-Id com matriz de escopos <recurso>:<acao> e compatibilidade 100% com chaves legadas integracao.v1. ' +
        'Dinheiro em centavos inteiros (*_cents); instantes em ISO-8601 UTC com Z; exclusão lógica propagada em deltas.',
    },
    servers: [
      {
        url: `https://{servidor}${PREFIXO_API_REST_CANONICO}`,
        description: `Prefixo canônico completo da API REST do Macuxi FDV (todos os ${RECURSOS_REST_EXPOSTOS.length} recursos).`,
        variables: { servidor: { default: 'api.macuxifdv.com.br', description: 'Servidor da API do Macuxi FDV.' } },
      },
      {
        url: `https://{servidor}${PREFIXO_API_REST_ALIAS}`,
        description: 'Alias REST curto sem colisão.',
        variables: { servidor: { default: 'api.macuxifdv.com.br', description: 'Servidor da API do Macuxi FDV.' } },
      },
    ],
    tags: [
      { name: 'Recursos Alinhados ADR 0027', description: 'Recursos alinhados 1:1 ao contrato central do Macuxi ERP (protegidos por trava 409 em modo consumidor ERP).' },
      { name: 'Fila FDV → ERP', description: 'Pedidos aprovados e pré-cadastros originados no Macuxi FDV com retorno do ERP.' },
      { name: 'Recursos Exclusivos FDV', description: 'Transportadoras, tabelas escalonadas e rotas (exclusivos do Macuxi FDV).' },
      { name: 'Operação e Webhooks', description: 'Consulta de lotes, sinal de vida do Conector e receptor de Webhooks HMAC-SHA256 do Macuxi ERP.' },
    ],
    security: [{ chaveApiFdv: [] }],
    paths: documento.paths,
    components: {
      securitySchemes: {
        chaveApiFdv: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'Chave de API do Macuxi FDV (mxc_...)',
          description:
            `Envie Authorization: Bearer <chave> e ${CABECALHO_CONECTOR_ID}. Suporta escopos granulares <recurso>:<acao> (${ESCOPOS_REST_EXPOSTOS.length} escopos) e chaves legadas ${ESCOPO_LEGADO_CONECTOR}.`,
        },
        webhookHmacErp: {
          type: 'apiKey',
          in: 'header',
          name: CABECALHO_WEBHOOK_SIGNATURE,
          description:
            `Assinatura HMAC-SHA256 no formato t=<ts>,v1=<hex>[,v1=<hex_anterior>] sobre "\${ts}.\${raw_body_utf8}" (janela ±${JANELA_ANTI_REPLAY_WEBHOOK_S}s, rotação dupla ${JANELA_ROTACAO_SEGREDO_WEBHOOK_H} h).`,
        },
      },
      parameters: documento.parametros,
      headers: {
        XRequestId: { description: 'Identificador de rastreio da requisição.', schema: { type: 'string' } },
        RetryAfter: { description: 'Segundos de espera antes da próxima tentativa.', schema: { type: 'integer', minimum: 1 } },
        IdempotencyReplayed: {
          description: `\`true\` quando a resposta foi reproduzida da retenção de ${RETENCAO_IDEMPOTENCIA_API_HORAS} h pela Idempotency-Key (${CABECALHOS_API_REST_FDV.idempotenciaReplayed}).`,
          schema: { type: 'string', enum: ['true'] },
        },
      },
      responses: documento.respostas,
      schemas,
    },
    ...({
      'x-macuxi-api-rest-v1': resumoExtensaoRestFdv(),
      'x-macuxi-integracao-minima-dia-1': resumoIntegracaoMinimaDia1(),
    } as Record<string, unknown>),
  };
}

let memoRest: DocumentoOpenApi | undefined;
let memoRestJson: string | undefined;

/** Documento OpenAPI 3.1 completo da API REST do FDV gerado uma vez por processo. */
export function openApiRestFdv(): DocumentoOpenApi {
  memoRest ??= gerarOpenApiRestFdv();
  return memoRest;
}

/** JSON formatado do OpenAPI 3.1 da API REST do FDV (pronto para servir em `/v1/openapi.json`). */
export function documentoOpenApiRestFdv(): string {
  memoRestJson ??= `${JSON.stringify(openApiRestFdv(), null, 2)}\n`;
  return memoRestJson;
}
