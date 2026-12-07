/**
 * Lógica pura da tela `Empresa › Integração` (T-0227 Fase 4 — API REST do Macuxi FDV e Conexão ao Macuxi ERP, ADR 0089).
 *
 * 100% browser-safe (sem `node:*`), em paridade 1:1 com `apps/web/src/lib/config/api-rest.ts` do Macuxi ERP:
 * - Matriz canônica dos 15 recursos REST do FDV (8 Cadastros + 4 Operacionais + 3 Exclusivos FDV), sem sugestões ou presets prontos;
 * - Validações de formulário para chaves REST (Nome do software obrigatório, zero campo "Sentido") e Conexão Macuxi ERP;
 * - Diagnóstico seguro de `POST /v1/integracao/conexao-erp/testar`, com tratamento explícito de `403 ESCOPO_INSUFICIENTE`;
 * - Máquina de estados de exibição para `hub_proprio`, `em_virada_validacao` e `consumidor_erp_rest`.
 */
import {
  CADENCIA_DELTA_MIN_MINUTOS,
  ESCOPOS_API_REST_FDV_VALIDOS,
  ESCOPO_LEGADO_CONECTOR,
  METADADOS_RECURSOS_REST_FDV,
  PROXY_BASE,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_EXCLUSIVOS_FDV,
  expandirEscopoLegadoConector,
  mascararPrefixoSegredo,
  montarEscopoRestFdv,
  type AcaoEscopoRestFdv,
  type EscopoApiRestFdv,
  type ModoIntegracaoEmpresa,
  type RecursoApiRestFdv,
} from '@macuxi/platform-sdk';
import {
  ConexaoErpRestEntrada,
  ConectorIdentificador,
  ENTIDADES,
  NomeCredencialFdv,
  UrlBaseErpRestSchema,
  type ConectorResumo,
  type ConexaoErpRestTesteResultado,
  type Entidade,
} from '../../contracts';

/** URL base canônica da API REST própria do Macuxi FDV (ADR 0089 §2.2, sem colisão). */
export const URL_BASE_API_REST_FDV = 'https://api.macuxifdv.com.br/integracao/v1' as const;
/** Origem canônica da API do Macuxi FDV para compor a URL completa do receptor de webhooks. */
const ORIGEM_API_FDV = 'https://api.macuxifdv.com.br' as const;
/** Caminhos públicos same-origin (proxy Next.js) para OpenAPI 3.1 e Guia PDF do FDV. */
export const CAMINHO_OPENAPI_FDV = `${PROXY_BASE}/_publico/integracao/v1/openapi.json` as const;
export const CAMINHO_GUIA_PDF_FDV = `${PROXY_BASE}/_publico/integracao/v1/guia.pdf` as const;
export const CAMINHO_GUIA_CONECTOR_PDF_FDV = `${PROXY_BASE}/_publico/integracao/v1/guia-conector.pdf` as const;

export const URL_ERP_PRODUCAO = 'https://erp.macuxifdv.com.br' as const;
export const URL_ERP_HOMOLOGACAO = 'https://homolog-erp.macuxifdv.com.br' as const;

export const PLACEHOLDER_NOME_SOFTWARE_FDV = 'Ex.: WinThor, Protheus, Sankhya, Conector' as const;
export const PLACEHOLDER_CODIGO_CONECTOR_FDV = 'Ex.: erp-conector-matriz' as const;

const ACOES_MATRIZ_FDV: readonly AcaoEscopoRestFdv[] = Object.freeze(['ler', 'escrever', 'lote', 'webhook']);

export const ROTULO_ACAO_ESCOPO_FDV: Readonly<Record<AcaoEscopoRestFdv, string>> = Object.freeze({
  ler: 'Ler',
  escrever: 'Escrever',
  lote: 'Lote',
  webhook: 'Webhook',
});

const ROTULO_RECURSO_FDV: Readonly<Partial<Record<RecursoApiRestFdv, string>>> = Object.freeze({
  filiais: 'Filiais',
  vendedores: 'Vendedores',
  'formas-pagamento': 'Formas de pagamento',
  'prazos-pagamento': 'Prazos de pagamento',
  produtos: 'Produtos',
  precos: 'Tabelas de preço',
  estoque: 'Estoque por filial',
  clientes: 'Clientes',
  pedidos: 'Pedidos',
  'pre-cadastros': 'Pré-cadastros',
  titulos: 'Títulos',
  'notas-fiscais': 'Notas fiscais',
  transportadoras: 'Transportadoras',
  'tabelas-escalonadas': 'Tabelas escalonadas',
  rotas: 'Rotas',
});

const ehRecursoRestVisivel = (recurso: string): boolean => recurso !== 'enderecos' && recurso !== 'catalogo';
const ehEscopoRestVisivel = (escopo: string): boolean => !escopo.startsWith('catalogo:');

type GrupoRecursoFdv = 'cadastros' | 'operacionais' | 'exclusivos_fdv';

export interface ItemMatrizRecursoFdv {
  readonly recurso: RecursoApiRestFdv;
  readonly rota: `/integracao/v1/${RecursoApiRestFdv}`;
  readonly nome: string;
  readonly grupo: GrupoRecursoFdv;
  readonly podeLer: boolean;
  readonly podeEscrever: boolean;
  readonly podeLote: boolean;
  readonly podeWebhook: boolean;
}

const RECURSOS_OPERACIONAIS_FDV: readonly RecursoApiRestFdv[] = Object.freeze([
  'pedidos',
  'pre-cadastros',
  'titulos',
  'notas-fiscais',
]);

const CONJUNTO_OPERACIONAIS_FDV = new Set<string>(RECURSOS_OPERACIONAIS_FDV);

const RECURSOS_CADASTROS_FDV: readonly RecursoApiRestFdv[] = Object.freeze(
  RECURSOS_ALINHADOS_ADR_0027.filter((r) => !CONJUNTO_OPERACIONAIS_FDV.has(r) && ehRecursoRestVisivel(r)),
);

function montarItemMatrizFdv(recurso: RecursoApiRestFdv, grupo: GrupoRecursoFdv): ItemMatrizRecursoFdv {
  const meta = METADADOS_RECURSOS_REST_FDV[recurso];
  return Object.freeze({
    recurso,
    rota: `/integracao/v1/${recurso}` as const,
    nome: ROTULO_RECURSO_FDV[recurso] ?? recurso,
    grupo,
    podeLer: meta.acoesPermitidas.includes('ler'),
    podeEscrever: meta.acoesPermitidas.includes('escrever'),
    podeLote: meta.acoesPermitidas.includes('lote'),
    podeWebhook: meta.acoesPermitidas.includes('webhook'),
  });
}

/** 8 recursos de Cadastros alinhados à ADR 0027 (endereços embutidos em clientes e árvore do catálogo/Caixa Master em produtos). */
export const RECURSOS_MATRIZ_CADASTROS_FDV: readonly ItemMatrizRecursoFdv[] = Object.freeze(
  RECURSOS_CADASTROS_FDV.map((r) => montarItemMatrizFdv(r, 'cadastros')),
);

/** 4 recursos Operacionais (no Modo 1 do FDV, títulos e notas fiscais aceitam Ler, Escrever, Lote e Webhook). */
export const RECURSOS_MATRIZ_OPERACIONAIS_FDV: readonly ItemMatrizRecursoFdv[] = Object.freeze(
  RECURSOS_OPERACIONAIS_FDV.map((r) => montarItemMatrizFdv(r, 'operacionais')),
);

/** 3 recursos exclusivos do Macuxi FDV (fora da ADR 0027). */
export const RECURSOS_MATRIZ_EXCLUSIVOS_FDV: readonly ItemMatrizRecursoFdv[] = Object.freeze(
  RECURSOS_EXCLUSIVOS_FDV.map((r) => montarItemMatrizFdv(r, 'exclusivos_fdv')),
);

/** Alterna `(recurso, acao)` mantendo a ordem canônica da matriz; ignora combinações proibidas (ex.: `pedidos:lote`). */
export function alternarEscopoMatrizFdv(
  escoposAtuais: readonly EscopoApiRestFdv[],
  recurso: RecursoApiRestFdv,
  acao: AcaoEscopoRestFdv,
  marcado: boolean,
): EscopoApiRestFdv[] {
  if (!ehRecursoRestVisivel(recurso)) return escoposAtuais.filter(ehEscopoRestVisivel);
  const alvo = montarEscopoRestFdv(recurso, acao);
  if (!alvo) return escoposAtuais.filter(ehEscopoRestVisivel);
  const conjunto = new Set<EscopoApiRestFdv>(escoposAtuais);
  if (marcado) conjunto.add(alvo);
  else conjunto.delete(alvo);
  return ESCOPOS_API_REST_FDV_VALIDOS.filter((e) => ehEscopoRestVisivel(e) && conjunto.has(e));
}

/** Lista todos os escopos válidos de uma linha da matriz do FDV. */
export function escoposDoRecursoMatrizFdv(recurso: RecursoApiRestFdv): EscopoApiRestFdv[] {
  if (!ehRecursoRestVisivel(recurso)) return [];
  const resultado: EscopoApiRestFdv[] = [];
  for (const acao of ACOES_MATRIZ_FDV) {
    const escopo = montarEscopoRestFdv(recurso, acao);
    if (escopo) resultado.push(escopo);
  }
  return resultado;
}

/** Todos os escopos válidos dos 15 recursos visíveis na matriz do FDV. */
export const TODOS_ESCOPOS_MATRIZ_FDV: readonly EscopoApiRestFdv[] = Object.freeze(
  [
    ...RECURSOS_MATRIZ_CADASTROS_FDV,
    ...RECURSOS_MATRIZ_OPERACIONAIS_FDV,
    ...RECURSOS_MATRIZ_EXCLUSIVOS_FDV,
  ].flatMap((item) => escoposDoRecursoMatrizFdv(item.recurso)),
);

/** Marca ou desmarca todos os escopos permitidos de um recurso (linha inteira da matriz do FDV). */
export function alternarLinhaMatrizFdv(
  escoposAtuais: readonly EscopoApiRestFdv[],
  recurso: RecursoApiRestFdv,
  marcado: boolean,
): EscopoApiRestFdv[] {
  const conjunto = new Set<EscopoApiRestFdv>(escoposAtuais);
  for (const escopo of escoposDoRecursoMatrizFdv(recurso)) {
    if (marcado) conjunto.add(escopo);
    else conjunto.delete(escopo);
  }
  return ESCOPOS_API_REST_FDV_VALIDOS.filter((e) => ehEscopoRestVisivel(e) && conjunto.has(e));
}

/** Marca ou desmarca todos os escopos válidos dos 15 recursos da matriz do FDV. */
export function alternarTodosEscoposMatrizFdv(marcado: boolean): EscopoApiRestFdv[] {
  return marcado ? [...TODOS_ESCOPOS_MATRIZ_FDV] : [];
}

/** Calcula o estado tri-state (todos / parcial) para checkboxes de linha ou da matriz inteira no FDV. */
export function estadoSelecaoEscoposFdv(
  selecionados: ReadonlySet<EscopoApiRestFdv>,
  alvo: readonly EscopoApiRestFdv[],
): { readonly todos: boolean; readonly parcial: boolean } {
  if (alvo.length === 0) return { todos: false, parcial: false };
  let marcados = 0;
  for (const escopo of alvo) {
    if (selecionados.has(escopo)) marcados += 1;
  }
  return {
    todos: marcados === alvo.length,
    parcial: marcados > 0 && marcados < alvo.length,
  };
}

/** Expande os escopos reais da credencial do Conector (convertendo o legado `integracao.v1` nos escopos granulares equivalentes). */
export function escoposEfetivosDaCredencial(
  conector: Pick<ConectorResumo, 'entidades' | 'recebe_pedidos' | 'chave'>,
): EscopoApiRestFdv[] {
  const brutos = conector.chave?.escopos;
  if (!brutos || brutos.length === 0 || brutos.includes(ESCOPO_LEGADO_CONECTOR)) {
    return expandirEscopoLegadoConector({
      entidades: conector.entidades,
      recebePedidos: conector.recebe_pedidos,
    }).filter(ehEscopoRestVisivel);
  }
  const conjunto = new Set<string>(brutos);
  return ESCOPOS_API_REST_FDV_VALIDOS.filter((e) => ehEscopoRestVisivel(e) && conjunto.has(e));
}

/** Extrai entidades legadas do Hub e `recebe_pedidos` a partir dos escopos granulares selecionados na matriz. */
export function mapearEscoposParaTopologiaHub(
  escopos: readonly EscopoApiRestFdv[],
  entidadesLivresDisponiveis?: readonly Entidade[],
): { readonly entidades: Entidade[]; readonly recebe_pedidos: boolean } {
  const entidadesSelecionadas = new Set<Entidade>();
  let recebePedidos = false;

  for (const escopo of escopos) {
    if (!ehEscopoRestVisivel(escopo)) continue;
    const sep = escopo.indexOf(':');
    if (sep <= 0) continue;
    const recurso = escopo.slice(0, sep) as RecursoApiRestFdv;
    if (recurso === 'pedidos' || recurso === 'pre-cadastros') {
      recebePedidos = true;
      continue;
    }
    const meta = METADADOS_RECURSOS_REST_FDV[recurso];
    if (meta?.entidadeLegada) {
      entidadesSelecionadas.add(meta.entidadeLegada as Entidade);
      if (recurso === 'produtos') {
        entidadesSelecionadas.add('produto_unidade');
      }
    }
  }

  const livresSet = entidadesLivresDisponiveis ? new Set<Entidade>(entidadesLivresDisponiveis) : null;
  let entidades = ENTIDADES.filter((e) => entidadesSelecionadas.has(e) && (!livresSet || livresSet.has(e)));

  if (entidades.length === 0 && entidadesLivresDisponiveis && entidadesLivresDisponiveis.length > 0) {
    entidades = [...entidadesLivresDisponiveis];
  }
  if (entidades.length === 0) {
    entidades = entidadesSelecionadas.size > 0
      ? ENTIDADES.filter((e) => entidadesSelecionadas.has(e))
      : [...ENTIDADES];
  }

  return { entidades, recebe_pedidos: recebePedidos };
}

/** Nome exibido no título do cartão (zero duplicação de "Nome" na ficha; nunca exibe campo "Sentido"). */
export function nomeSoftwareDaCredencial(conector: Pick<ConectorResumo, 'nome' | 'conector_id' | 'chave'>): string {
  const nomeChave = conector.chave?.nome?.trim();
  if (nomeChave) return nomeChave;
  const nomeConector = conector.nome.trim();
  return nomeConector || conector.conector_id;
}

/** Gera slug padrão de `conector_id` a partir do nome do software (igual à simulação r2). */
export function gerarSlugConectorFdv(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** Exibe somente o prefixo público mascarado (nunca a chave completa), delegando a `mascararPrefixoSegredo`. */
export function mascararChaveFdv(prefixo: string | null | undefined): string {
  return mascararPrefixoSegredo(prefixo ?? '') || 'Sem chave ativa';
}

type SituacaoChaveFdv = 'ativa' | 'em_rotacao' | 'sem_chave' | 'inativa' | 'erro';

interface InfoSituacaoChaveFdv {
  readonly codigo: SituacaoChaveFdv;
  readonly rotulo: string;
  /** Selo somente na exceção (manual §4.3 / Simulação Enxuta v4: linha ativa aparece limpa em texto "Ativa"). */
  readonly mostrarSelo: boolean;
  readonly classeSelo: 'selo-perigo' | 'selo-aviso' | null;
}

/** Calcula a situação real da integração (selo vermelho para Inativa / Sem chave / Com erro; aviso para Em rotação; texto limpo "Ativa"). */
export function situacaoChaveFdv(
  conector: Pick<ConectorResumo, 'ativo' | 'chave'> & { saude?: ConectorResumo['saude'] },
  agoraMs: number = Date.now(),
): InfoSituacaoChaveFdv {
  if (!conector.ativo) {
    return { codigo: 'inativa', rotulo: 'Inativa', mostrarSelo: true, classeSelo: 'selo-perigo' };
  }
  if (!conector.chave) {
    return { codigo: 'sem_chave', rotulo: 'Sem chave', mostrarSelo: true, classeSelo: 'selo-perigo' };
  }
  if (conector.saude === 'parado_por_versao') {
    return { codigo: 'erro', rotulo: 'Com erro', mostrarSelo: true, classeSelo: 'selo-perigo' };
  }
  if (conector.chave.anterior_valida_ate) {
    const expira = Date.parse(conector.chave.anterior_valida_ate);
    if (Number.isFinite(expira) && expira > agoraMs) {
      return { codigo: 'em_rotacao', rotulo: 'Em rotação', mostrarSelo: true, classeSelo: 'selo-aviso' };
    }
  }
  return { codigo: 'ativa', rotulo: 'Ativa', mostrarSelo: false, classeSelo: null };
}

/** Rótulo enxuto da coluna Tipo na tabela Modelo 1 (paridade com o Macuxi ERP). */
export function tipoIntegracaoFdv(
  conector: Pick<ConectorResumo, 'tipo' | 'entidades' | 'recebe_pedidos' | 'chave'>,
): string {
  if (conector.tipo === 'conector') return 'Conector local';
  const escopos = escoposEfetivosDaCredencial(conector);
  const temWebhook = escopos.some((e) => e.endsWith(':webhook'));
  const temEscrita = escopos.some((e) => e.endsWith(':escrever') || e.endsWith(':lote'));
  if (temWebhook) return 'REST + Webhook';
  if (escopos.length > 0 && !temEscrita) return 'Somente leitura';
  return 'API REST';
}

/** Resumo enxuto de escopos no cartão e no modal de chave gerada: ex. `"15 recursos · Ler, Escrever, Lote"`. */
export function resumirEscoposFdv(
  escopos: readonly string[],
  contextoLegado?: Pick<ConectorResumo, 'entidades' | 'recebe_pedidos'>,
): string {
  const efetivos = (
    escopos.length === 0 || escopos.includes(ESCOPO_LEGADO_CONECTOR)
      ? expandirEscopoLegadoConector(
          contextoLegado
            ? { entidades: contextoLegado.entidades, recebePedidos: contextoLegado.recebe_pedidos }
            : undefined,
        )
      : escopos
  ).filter(ehEscopoRestVisivel);

  const recursos = new Set<string>();
  const acoes = new Set<AcaoEscopoRestFdv>();
  for (const escopo of efetivos) {
    const sep = escopo.indexOf(':');
    if (sep <= 0) continue;
    const recurso = escopo.slice(0, sep);
    const acao = escopo.slice(sep + 1) as AcaoEscopoRestFdv;
    recursos.add(recurso);
    if ((ACOES_MATRIZ_FDV as readonly string[]).includes(acao)) acoes.add(acao);
  }
  if (recursos.size === 0) return 'Nenhum escopo selecionado';
  const rotulos = ACOES_MATRIZ_FDV.filter((a) => acoes.has(a)).map((a) => ROTULO_ACAO_ESCOPO_FDV[a]);
  return `${recursos.size} ${recursos.size === 1 ? 'recurso' : 'recursos'} · ${rotulos.join(', ')}`;
}

export type FiltroSituacaoFdv = 'todos' | 'ativa' | 'inativa';

/** Filtra integrações por busca (nome do software ou código) e situação. */
export function filtrarChavesFdv<T extends Pick<ConectorResumo, 'nome' | 'conector_id' | 'ativo' | 'chave'>>(
  itens: readonly T[],
  busca: string,
  situacao: FiltroSituacaoFdv,
): T[] {
  const termo = busca.trim().toLowerCase();
  return itens.filter((item) => {
    const ehAtiva = item.ativo;
    if (situacao === 'ativa' && !ehAtiva) return false;
    if (situacao === 'inativa' && ehAtiva) return false;
    if (!termo) return true;
    const nome = nomeSoftwareDaCredencial(item).toLowerCase();
    return nome.includes(termo) || item.conector_id.toLowerCase().includes(termo);
  });
}

/** Contador da barra de filtros: ex. `"3 chaves · 2 ativas"`. */
export function contarChavesFdvTexto(visiveis: readonly Pick<ConectorResumo, 'ativo'>[]): string {
  const total = visiveis.length;
  const ativas = visiveis.filter((c) => c.ativo).length;
  return `${total} ${total === 1 ? 'chave' : 'chaves'} · ${ativas} ${ativas === 1 ? 'ativa' : 'ativas'}`;
}

/** Contador enxuto da barra de filtros em paridade com o ERP: ex. `"3 integrações · 2 ativas"`. */
export function contarIntegracoesFdvTexto(visiveis: readonly Pick<ConectorResumo, 'ativo'>[]): string {
  const total = visiveis.length;
  const ativas = visiveis.filter((c) => c.ativo).length;
  return `${total} ${total === 1 ? 'integração' : 'integrações'} · ${ativas} ${ativas === 1 ? 'ativa' : 'ativas'}`;
}

type ValidacaoFormularioFdv<T> =
  | { readonly ok: true; readonly dados: T }
  | { readonly ok: false; readonly campos: Record<string, string> };

function validarNomeEEscoposChaveFdv(
  entrada: { nome: string; escopos: readonly EscopoApiRestFdv[] },
  campos: Record<string, string>,
): { nome: string; escopos: EscopoApiRestFdv[] } {
  const nome = entrada.nome.trim();
  if (!nome) campos.nome = 'Informe o nome do software.';
  else if (!NomeCredencialFdv.safeParse(nome).success) {
    campos.nome = 'Informe um nome válido (até 120 caracteres).';
  }
  if (entrada.escopos.length === 0) {
    campos.escopos = 'Selecione pelo menos uma permissão na matriz.';
  }
  return { nome, escopos: [...entrada.escopos] };
}

/** Valida criação de nova chave de API do FDV: Nome do software obrigatório, Código obrigatório e >= 1 escopo. */
export function validarNovaChaveFdv(entrada: {
  nome: string;
  conector_id: string;
  escopos: readonly EscopoApiRestFdv[];
}): ValidacaoFormularioFdv<{ nome: string; conector_id: string; escopos: EscopoApiRestFdv[] }> {
  const campos: Record<string, string> = {};
  const base = validarNomeEEscoposChaveFdv(entrada, campos);
  const conectorId = entrada.conector_id.trim();

  if (!conectorId) campos.conector_id = 'Informe o código identificador.';
  else if (!ConectorIdentificador.safeParse(conectorId).success) {
    campos.conector_id = 'Use letras, números, ponto, hífen ou sublinhado (até 100 caracteres).';
  }

  if (Object.keys(campos).length > 0) return { ok: false, campos };
  return { ok: true, dados: { nome: base.nome, conector_id: conectorId, escopos: base.escopos } };
}

/** Valida edição de nome e escopos de chave de API do FDV existente. */
export function validarEdicaoChaveFdv(entrada: {
  nome: string;
  escopos: readonly EscopoApiRestFdv[];
}): ValidacaoFormularioFdv<{ nome: string; escopos: EscopoApiRestFdv[] }> {
  const campos: Record<string, string> = {};
  const base = validarNomeEEscoposChaveFdv(entrada, campos);

  if (Object.keys(campos).length > 0) return { ok: false, campos };
  return { ok: true, dados: base };
}

/**
 * Valida a edição da chave/endpoints e recalcula a topologia legada do Hub (`entidades` e `recebe_pedidos`)
 * mantendo coerência 100% entre os escopos exibidos e os validados pelo Hub em `PATCH /v1/integracao/conectores/:id`.
 */
export function montarPayloadEdicaoChaveFdv(
  entrada: { nome: string; escopos: readonly EscopoApiRestFdv[] },
  entidadesLivresDisponiveis: readonly Entidade[],
): ValidacaoFormularioFdv<{
  nome: string;
  nome_credencial: string;
  escopos: EscopoApiRestFdv[];
  entidades: Entidade[];
  recebe_pedidos: boolean;
}> {
  const validado = validarEdicaoChaveFdv(entrada);
  if (!validado.ok) return validado;
  const topologia = mapearEscoposParaTopologiaHub(validado.dados.escopos, entidadesLivresDisponiveis);
  return {
    ok: true,
    dados: {
      nome: validado.dados.nome,
      nome_credencial: validado.dados.nome,
      escopos: validado.dados.escopos,
      entidades: topologia.entidades,
      recebe_pedidos: topologia.recebe_pedidos,
    },
  };
}

/** Valida configuração da conexão com API do ERP (`PUT /v1/integracao/conexao-erp`). */
export function validarConexaoErpRest(entrada: {
  url_base: string;
  conector_id: string;
  chave_api: string;
  webhook_segredo: string;
  cadencia_delta_min: number;
  webhook_ativo: boolean;
  edicao: boolean;
}): ValidacaoFormularioFdv<{
  url_base: string;
  conector_id: string;
  chave_api?: string;
  webhook_segredo?: string;
  cadencia_delta_min: number;
  webhook_ativo: boolean;
  ativo: boolean;
}> {
  const campos: Record<string, string> = {};
  const urlBase = entrada.url_base.trim().replace(/\/+$/, '');
  const conectorId = entrada.conector_id.trim();
  const chaveApi = entrada.chave_api.trim();
  const webhookSegredo = entrada.webhook_segredo.trim();
  const cadencia = Number(entrada.cadencia_delta_min);

  if (!UrlBaseErpRestSchema.safeParse(urlBase).success) {
    campos.url_base = 'Informe uma URL HTTPS válida (ex.: https://api.seudominio.com.br).';
  }
  if (!conectorId) {
    campos.conector_id = 'Informe o identificador da integração.';
  } else if (!ConectorIdentificador.safeParse(conectorId).success) {
    campos.conector_id = 'Use letras, números, ponto, hífen ou sublinhado (até 100 caracteres).';
  }
  if (!entrada.edicao && (chaveApi.length < 16 || chaveApi.length > 512)) {
    campos.chave_api = 'Informe a Chave / Token de API do ERP (16 a 512 caracteres).';
  } else if (entrada.edicao && chaveApi.length > 0 && (chaveApi.length < 16 || chaveApi.length > 512)) {
    campos.chave_api = 'A nova Chave / Token de API do ERP deve ter entre 16 e 512 caracteres (ou deixe em branco para manter a atual).';
  }
  if (webhookSegredo.length > 0 && webhookSegredo.length < 16) {
    campos.webhook_segredo = 'O segredo HMAC do webhook deve ter ao menos 16 caracteres (ou deixe em branco para manter/gerar).';
  }
  if (!Number.isInteger(cadencia) || cadencia < CADENCIA_DELTA_MIN_MINUTOS || cadencia > 1440) {
    campos.cadencia_delta_min = `A cadência delta deve ficar entre ${CADENCIA_DELTA_MIN_MINUTOS} e 1440 minutos (RN-INT-32).`;
  }

  if (Object.keys(campos).length > 0) return { ok: false, campos };

  const payload = {
    url_base: urlBase,
    conector_id: conectorId,
    ...(chaveApi ? { chave_api: chaveApi } : {}),
    ...(webhookSegredo ? { webhook_segredo: webhookSegredo } : {}),
    cadencia_delta_min: cadencia,
    webhook_ativo: entrada.webhook_ativo,
    ativo: true,
  };

  const parsed = ConexaoErpRestEntrada.safeParse(payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const chave = String(issue.path[0] ?? 'geral');
      if (!campos[chave]) campos[chave] = issue.message;
    }
    return { ok: false, campos };
  }

  return { ok: true, dados: payload };
}

/** Monta a URL completa do receptor de webhooks do FDV a partir do caminho retornado pela API. */
export function montarUrlCompletaWebhookFdv(
  caminhoOuUrl: string | null | undefined,
  origem: string = ORIGEM_API_FDV,
): string | null {
  const limpo = caminhoOuUrl?.trim();
  if (!limpo) return null;
  if (/^https?:\/\//i.test(limpo)) return limpo;
  const base = origem.replace(/\/+$/, '');
  const caminho = limpo.startsWith('/') ? limpo : `/${limpo}`;
  return `${base}${caminho}`;
}

interface DiagnosticoTesteErpFormatado {
  readonly tom: 'sucesso' | 'escopo_insuficiente' | 'erro';
  readonly titulo: string;
  readonly detalhe: string;
}

/** Formata o retorno de `POST /v1/integracao/conexao-erp/testar`, com alerta claro para `403 ESCOPO_INSUFICIENTE`. */
export function formatarResultadoTesteErp(resultado: ConexaoErpRestTesteResultado): DiagnosticoTesteErpFormatado {
  if (resultado.ok) {
    return {
      tom: 'sucesso',
      titulo: `API do ERP respondeu ${resultado.status_http ?? 200} (${resultado.latencia_ms} ms).`,
      detalhe: resultado.mensagem,
    };
  }
  if (resultado.escopo_insuficiente || resultado.codigo_erro === 'ESCOPO_INSUFICIENTE') {
    return {
      tom: 'escopo_insuficiente',
      titulo: `Permissão insuficiente na API do ERP (HTTP ${resultado.status_http ?? 403} · ESCOPO_INSUFICIENTE).`,
      detalhe:
        'A chave informada autenticou na API do ERP, mas faltam escopos obrigatórios para a sincronização. Revise as permissões da credencial na configuração da API do seu ERP e marque os escopos necessários.',
    };
  }
  const sufixoHttp = resultado.status_http ? ` (HTTP ${resultado.status_http}, ${resultado.latencia_ms} ms)` : ` (${resultado.latencia_ms} ms)`;
  return {
    tom: 'erro',
    titulo: `Não foi possível validar a conexão com a API do ERP${sufixoHttp}.`,
    detalhe: resultado.mensagem,
  };
}

/** Indica qual aba/modo principal do seletor de 2 opções corresponde ao estado do servidor. */
export function modoVisualDoSeletor(modo: ModoIntegracaoEmpresa): 'api' | 'erp' {
  return modo === 'hub_proprio' ? 'api' : 'erp';
}

const OPCOES_CADENCIA_PADRAO_MIN = [15, 30, 60, 120, 240] as const;

/** Monta as opções de cadência delta do `<select>`, incluindo `cadenciaAtual` se for válida e fora do conjunto padrão. */
export function opcoesCadenciaDeltaFdv(cadenciaAtual?: number | null): number[] {
  const lista: number[] = [...OPCOES_CADENCIA_PADRAO_MIN];
  if (
    typeof cadenciaAtual === 'number' &&
    Number.isInteger(cadenciaAtual) &&
    cadenciaAtual >= CADENCIA_DELTA_MIN_MINUTOS &&
    cadenciaAtual <= 1440 &&
    !lista.includes(cadenciaAtual)
  ) {
    lista.push(cadenciaAtual);
    lista.sort((a, b) => a - b);
  }
  return lista;
}

/** Copia texto para a área de transferência do navegador; devolve `false` quando indisponível ou recusado. */
export async function copiarTextoParaAreaTransferencia(texto: string): Promise<boolean> {
  if (!texto) return false;
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Exemplo de cabeçalhos REST para o modal pós-criação/rotação da chave do FDV. */
export function exemploCabecalhosFdv(conectorId: string): string {
  return `Authorization: Bearer <sua-chave-copiada>\nX-Macuxi-Conector-Id: ${conectorId}`;
}

/** Formata instante ISO-8601 no fuso da empresa (`dd/mm/aaaa hh:mm`) ou `"Nunca"`. */
export function formatarInstanteFdv(iso: string | null | undefined, fuso: string): string {
  if (!iso) return 'Nunca';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '—';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: fuso,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(data);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')}/${p('year')} ${p('hour')}:${p('minute')}`;
}
