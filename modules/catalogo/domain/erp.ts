/**
 * Preço e estoque vindos do ERP (`integracao.preco|estoque.atualizado@1`; T-0066, RN-INT-02). Planos puros: o consumidor
 * da API só executa o plano. Inativação do ERP nunca apaga: o item sai da vitrine (soft delete) e volta se o ERP reativar.
 */

export interface EventoErpBase<R> {
  external_id: string;
  acao: 'criado' | 'atualizado' | 'inativado';
  registro?: (R & { ativo?: boolean | undefined }) | undefined;
}

export interface RegistroPrecoErp {
  tabela_external_id: string;
  tabela_nome: string;
  vigencia_inicio: string;
  vigencia_fim?: string | null | undefined;
  produto_external_id: string;
  preco_cents: number;
  /** Sigla da medida do preço; ausente = unidade base (RN-VEN-15 nova: só a base vira preço). */
  unidade?: string | null | undefined;
  /** RN-CORE-39 (T-0149): filial do item; ausente ou nulo = filial padrão. */
  filial_external_id?: string | null | undefined;
}
export interface RegistroEstoqueErp {
  deposito_external_id: string;
  deposito_nome?: string | null | undefined;
  produto_external_id: string;
  saldo: number;
  /** RN-CORE-39: filial do depósito; ausente em depósito novo = padrão, em depósito conhecido = não altera. */
  filial_external_id?: string | null | undefined;
}

export type PlanoPrecoErp =
  | { tipo: 'ignorar' }
  | { tipo: 'inativar'; external_id: string }
  | {
      tipo: 'upsert';
      linha: { external_id: string; tabela_external_id: string; tabela_nome: string; produto_external_id: string; preco_cents: number; vigencia_inicio: string; vigencia_fim: string | null; unidade?: string; filial_external_id: string | null };
    };

export function planejarPrecoDoErp(e: EventoErpBase<RegistroPrecoErp>): PlanoPrecoErp {
  if (e.acao === 'inativado') return { tipo: 'inativar', external_id: e.external_id };
  const r = e.registro;
  if (!r) return { tipo: 'ignorar' };
  // A tabela do Catálogo exige preço > 0: preço zerado no ERP = sem preço naquela tabela (RN-CAT-06).
  if (r.ativo === false || !(r.preco_cents > 0)) return { tipo: 'inativar', external_id: e.external_id };
  return {
    tipo: 'upsert',
    linha: {
      external_id: e.external_id,
      tabela_external_id: r.tabela_external_id,
      tabela_nome: r.tabela_nome.trim() || r.tabela_external_id,
      produto_external_id: r.produto_external_id,
      preco_cents: Math.round(r.preco_cents),
      vigencia_inicio: r.vigencia_inicio,
      vigencia_fim: r.vigencia_fim ?? null,
      ...(r.unidade?.trim() ? { unidade: r.unidade.trim() } : {}),
      // RN-CORE-39: ausente ou nulo = filial padrão (o consumidor resolve)
      filial_external_id: r.filial_external_id?.trim() || null,
    },
  };
}

/**
 * RN-VEN-15 (nova, T-0089): o preço do ERP só vira o preço da UN quando a unidade ausente ou igual à base do produto; preço de
 * outra medida (ex.: CX) o consumidor ignora com aviso no monitor, sem recusar a linha (a embalagem vale UN × quantidade).
 */
export function precoDoErpEhDaBase(unidade: string | null | undefined, unidadeBase: string | null): boolean {
  const u = unidade?.trim();
  if (!u) return true;
  return unidadeBase !== null && u.toUpperCase() === unidadeBase.trim().toUpperCase();
}

export interface RegistroEscalonadaErp {
  produto_external_id: string;
  medida?: string | null | undefined;
  quantidade_minima: number;
  preco_unidade_cents: number;
  vigencia_inicio: string;
  vigencia_fim?: string | null | undefined;
  tabela_external_id?: string | null | undefined;
  /** RN-CORE-39: ausente ou nulo = a faixa vale para todas as filiais. */
  filial_external_id?: string | null | undefined;
}
export type PlanoEscalonadaErp =
  | { tipo: 'ignorar' }
  | { tipo: 'inativar'; external_id: string }
  | {
      tipo: 'upsert';
      linha: {
        external_id: string;
        produto_external_id: string;
        medida: string | null;
        quantidade_minima: number;
        preco_unidade_cents: number;
        vigencia_inicio: string;
        vigencia_fim: string | null;
        tabela_external_id: string | null;
        filial_external_id: string | null;
      };
    };

/**
 * RN-VEN-23: `integracao.tabela_escalonada.atualizado@1` -> faixa do Catálogo. Inativação do ERP nunca apaga. Faixa que o
 * Catálogo não aceita (preço ou mínimo não positivo, fim antes do início) sai de cena em vez de gravar lixo.
 */
export function planejarEscalonadaDoErp(e: EventoErpBase<RegistroEscalonadaErp>): PlanoEscalonadaErp {
  if (e.acao === 'inativado') return { tipo: 'inativar', external_id: e.external_id };
  const r = e.registro;
  if (!r) return { tipo: 'ignorar' };
  const fim = r.vigencia_fim ?? null;
  if (r.ativo === false || !(r.preco_unidade_cents > 0) || !(r.quantidade_minima >= 1) || (fim !== null && fim < r.vigencia_inicio)) return { tipo: 'inativar', external_id: e.external_id };
  return {
    tipo: 'upsert',
    linha: {
      external_id: e.external_id,
      produto_external_id: r.produto_external_id,
      medida: r.medida?.trim() ? r.medida.trim().toUpperCase() : null,
      quantidade_minima: Math.round(r.quantidade_minima),
      preco_unidade_cents: Math.round(r.preco_unidade_cents),
      vigencia_inicio: r.vigencia_inicio,
      vigencia_fim: fim,
      tabela_external_id: r.tabela_external_id?.trim() ? r.tabela_external_id : null,
      filial_external_id: r.filial_external_id?.trim() || null,
    },
  };
}

export type PlanoEstoqueErp =
  | { tipo: 'ignorar' }
  | { tipo: 'inativar'; external_id: string }
  | {
      tipo: 'upsert';
      linha: {
        external_id: string;
        deposito_external_id: string;
        deposito_nome: string;
        produto_external_id: string;
        saldo: number;
        filial_external_id: string | null | undefined;
        previsao_chegada_em?: string | null;
        oc_numero?: string | null;
        oc_quantidade_escala4?: number | null;
      };
    };

export function planejarEstoqueDoErp(e: EventoErpBase<RegistroEstoqueErp>): PlanoEstoqueErp {
  if (e.acao === 'inativado') return { tipo: 'inativar', external_id: e.external_id };
  const r = e.registro;
  if (!r) return { tipo: 'ignorar' };
  if (r.ativo === false) return { tipo: 'inativar', external_id: e.external_id };
  const extras = r as RegistroEstoqueErp & {
    previsao_chegada_em?: string | null;
    oc_numero?: string | null;
    oc_quantidade_escala4?: number | null;
  };
  const previsao =
    extras.previsao_chegada_em === undefined
      ? undefined
      : extras.previsao_chegada_em && /^\d{4}-\d{2}-\d{2}$/.test(extras.previsao_chegada_em.trim())
        ? extras.previsao_chegada_em.trim()
        : null;
  const ocNumero =
    extras.oc_numero === undefined
      ? undefined
      : extras.oc_numero?.trim().slice(0, 60) || null;
  const ocQtd =
    extras.oc_quantidade_escala4 === undefined
      ? undefined
      : typeof extras.oc_quantidade_escala4 === 'number' && Number.isInteger(extras.oc_quantidade_escala4) && extras.oc_quantidade_escala4 >= 0
        ? extras.oc_quantidade_escala4
        : null;
  return {
    tipo: 'upsert',
    linha: {
      external_id: e.external_id,
      deposito_external_id: r.deposito_external_id,
      deposito_nome: r.deposito_nome?.trim() || r.deposito_external_id,
      produto_external_id: r.produto_external_id,
      saldo: r.saldo,
      // undefined = o evento não falou de filial (depósito conhecido não muda); null = padrão (RN-CORE-39)
      filial_external_id: r.filial_external_id === undefined ? undefined : r.filial_external_id?.trim() || null,
      ...(previsao !== undefined ? { previsao_chegada_em: previsao } : {}),
      ...(ocNumero !== undefined ? { oc_numero: ocNumero } : {}),
      ...(ocQtd !== undefined ? { oc_quantidade_escala4: ocQtd } : {}),
    },
  };
}

export interface RegistroNoErp {
  codigo: string;
  nome: string;
  pai_external_id?: string | null | undefined;
  nivel: number;
  ordem?: number | undefined;
}

export type PlanoNoErp =
  | { tipo: 'ignorar' }
  | { tipo: 'inativar'; external_id: string }
  | { tipo: 'upsert'; linha: { external_id: string; codigo: string; nome: string; pai_external_id: string | null; nivel: number; ordem: number } };

/** RF-CAT-04: nó da árvore do ERP. Raiz = nível 1 sem pai; filho = nível 2 ou mais (mesma regra do banco). */
export function planejarNoDoErp(e: EventoErpBase<RegistroNoErp>): PlanoNoErp {
  if (e.acao === 'inativado') return { tipo: 'inativar', external_id: e.external_id };
  const r = e.registro;
  if (!r) return { tipo: 'ignorar' };
  if (r.ativo === false) return { tipo: 'inativar', external_id: e.external_id };
  const codigo = r.codigo.trim();
  const nome = r.nome.trim();
  const pai = r.pai_external_id?.trim() || null;
  if (!codigo || !nome || !Number.isInteger(r.nivel) || r.nivel < 1 || r.nivel > 8) return { tipo: 'ignorar' };
  if ((pai === null) !== (r.nivel === 1)) return { tipo: 'ignorar' };
  return { tipo: 'upsert', linha: { external_id: e.external_id, codigo, nome, pai_external_id: pai, nivel: r.nivel, ordem: Math.trunc(r.ordem ?? 0) } };
}

export interface RegistroProdutoNoErp {
  catalogo_no_external_id?: string | null | undefined;
  /** Caminho hierárquico embutido no produto (até 8 níveis, cada nome 1..120 chars; RF-CAT-04). */
  arvore_catalogo?: readonly string[] | null | undefined;
}

export interface SegmentoArvoreCatalogo {
  nivel: number;
  nome: string;
  codigo: string;
  external_id: string;
}

const ARVORE_CATALOGO_MAX_NIVEIS = 8;
const ARVORE_CATALOGO_NOME_MAX = 120;
const ARVORE_CATALOGO_CODIGO_MAX = 60;
const ARVORE_CATALOGO_EXTERNAL_ID_MAX = 200;

/** Hash FNV-1a 32-bit em 8 dígitos hexadecimais maiúsculos; puro, determinístico e 100% idêntico ao Macuxi ERP (FDV-01). */
function fnv1a32Hex8(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

/**
 * FDV-01 / RF-CAT-04: código determinístico de segmento de `arvore_catalogo`, 100% idêntico ao algoritmo do Macuxi ERP.
 * Nomes com qualquer símbolo fora de `[A-Z0-9 ]` (ex.: `Suporte+` vs `Suporte-`) ou acima de 60 caracteres recebem sufixo
 * hash FNV-1a 32-bit de 8 hex dígitos para impedir colisão entre irmãos.
 */
export function codigoDoSegmentoArvore(nome: string): string {
  const semAcento = nome
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
  const hash8 = fnv1a32Hex8(semAcento);
  const temSimbolo = /[^A-Z0-9 ]/.test(semAcento);
  const slug = semAcento.replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!temSimbolo && slug.length > 0 && slug.length <= ARVORE_CATALOGO_CODIGO_MAX) return slug;
  if (!slug) return `NO-${hash8}`;
  const prefixo = slug.slice(0, ARVORE_CATALOGO_CODIGO_MAX - 9).replace(/-+$/, '');
  return prefixo ? `${prefixo}-${hash8}` : `NO-${hash8}`;
}

/**
 * FDV-01 / RN-CAT-18: desambigua o código de um nó do fluxo legado `catalogo_no` quando outro `external_id` vivo já
 * ocupa o mesmo `(pai_id, codigo)`, preservando o nó existente sem sobrescrevê-lo.
 */
export function codigoDesambiguadoNo(codigo: string, externalId: string): string {
  const hash8 = fnv1a32Hex8(externalId.trim());
  const base = codigo.trim();
  const prefixo = base.slice(0, ARVORE_CATALOGO_CODIGO_MAX - 9).replace(/-+$/, '');
  return prefixo ? `${prefixo}-${hash8}` : `NO-${hash8}`;
}

function externalIdDoCaminhoArvore(codigosAcumulados: readonly string[]): string {
  const bruto = `ARV:${codigosAcumulados.join('/')}`;
  if (bruto.length <= ARVORE_CATALOGO_EXTERNAL_ID_MAX) return bruto;
  const sufixo = fnv1a32Hex8(bruto);
  const limitePrefixo = ARVORE_CATALOGO_EXTERNAL_ID_MAX - 1 - sufixo.length;
  const prefixo = bruto.slice(0, limitePrefixo).replace(/[/-]+$/g, '');
  return `${prefixo}-${sufixo}`;
}

/**
 * RF-CAT-04: planeja os segmentos de `arvore_catalogo` embutida no produto (trim, descarta vazios, valida até 8 níveis e
 * nomes de 1..120 chars). Retorna `[]` se vazia após limpeza e `null` se violar limites. `codigo` e `external_id` são 100%
 * determinísticos para idempotência entre sincronizações repetidas.
 */
export function planejarSegmentosArvoreCatalogo(arvore: readonly string[]): SegmentoArvoreCatalogo[] | null {
  const nomes = arvore.map((s) => s.trim()).filter((s) => s.length > 0);
  if (nomes.length === 0) return [];
  if (nomes.length > ARVORE_CATALOGO_MAX_NIVEIS) return null;
  if (nomes.some((n) => n.length > ARVORE_CATALOGO_NOME_MAX)) return null;
  const segmentos: SegmentoArvoreCatalogo[] = [];
  const codigos: string[] = [];
  for (let i = 0; i < nomes.length; i++) {
    const nome = nomes[i]!;
    const codigo = codigoDoSegmentoArvore(nome);
    codigos.push(codigo);
    segmentos.push({
      nivel: i + 1,
      nome,
      codigo,
      external_id: externalIdDoCaminhoArvore(codigos),
    });
  }
  return segmentos;
}

export type PlanoProdutoNoErp =
  | { tipo: 'ignorar' }
  | { tipo: 'desvincular'; produto_external_id: string }
  | { tipo: 'vincular'; produto_external_id: string; no_external_id: string; external_id: string }
  | {
      tipo: 'vincular_arvore';
      produto_external_id: string;
      external_id: string;
      segmentos: readonly SegmentoArvoreCatalogo[];
      categoria_sugerida: string;
    };

/**
 * RF-CAT-04: o Catálogo lê do produto do ERP o caminho `arvore_catalogo` (prioridade 1) ou o legado `catalogo_no_external_id`
 * (prioridade 2, Conector on-premise e Modo 3). Um nó folha vivo por produto.
 */
export function planejarProdutoNoDoErp(e: EventoErpBase<RegistroProdutoNoErp>): PlanoProdutoNoErp {
  if (e.acao === 'inativado') return { tipo: 'desvincular', produto_external_id: e.external_id };
  const r = e.registro;
  if (!r) return { tipo: 'ignorar' };
  if (r.ativo === false) return { tipo: 'desvincular', produto_external_id: e.external_id };
  if (r.arvore_catalogo !== undefined) {
    if (r.arvore_catalogo === null) return { tipo: 'desvincular', produto_external_id: e.external_id };
    const segmentos = planejarSegmentosArvoreCatalogo(r.arvore_catalogo);
    if (segmentos === null) return { tipo: 'ignorar' };
    if (segmentos.length === 0) return { tipo: 'desvincular', produto_external_id: e.external_id };
    return {
      tipo: 'vincular_arvore',
      produto_external_id: e.external_id,
      external_id: e.external_id,
      segmentos,
      categoria_sugerida: segmentos[0]!.nome,
    };
  }
  const no = r.catalogo_no_external_id?.trim();
  if (!no) return { tipo: 'desvincular', produto_external_id: e.external_id };
  return { tipo: 'vincular', produto_external_id: e.external_id, no_external_id: no, external_id: e.external_id };
}

// ---------- cadastro do Catálogo vindo do ERP: aplicação, oferece junto e etiquetas (T-0084 C2, T-0085 K11) ----------
export interface RegistroCadastroCatalogoErp {
  aplicacao?: string | null | undefined;
  oferece_junto?: readonly string[] | null | undefined;
  etiquetas?: readonly string[] | null | undefined;
}

/** Cada campo ausente (`undefined`) = não altera; `null` ou lista vazia = limpa. */
export interface PlanoCadastroCatalogoErp {
  aplicacao?: string | null;
  /** `external_id` dos produtos de "Oferece junto" (até 5, sem repetir nem o próprio produto). */
  ofereceJunto?: string[];
  etiquetas?: string[];
}

const ETIQUETAS_MAX = 4;
const ETIQUETA_MAX = 20;
const OFERECE_JUNTO_MAX = 5;

/**
 * RN-CAT-11 / RN-CAT-09: o que o Catálogo grava do produto do ERP além do nó da árvore. A aplicação já chega limitada a 20.000
 * pelo Hub; se o tenant baixou `aplicacao_max_cadastro`, corta de novo (sem aviso). "Oferece junto" fica nos 5 primeiros e
 * etiquetas nas 4 primeiras (de até 20 caracteres), como o Hub (K11). Produto inativado do ERP não altera o cadastro.
 */
export function planejarCadastroCatalogoDoErp(e: EventoErpBase<RegistroCadastroCatalogoErp>, opcoes: { aplicacaoMax: number }): PlanoCadastroCatalogoErp {
  const r = e.registro;
  if (e.acao === 'inativado' || !r) return {};
  const plano: PlanoCadastroCatalogoErp = {};
  if (r.aplicacao !== undefined) {
    const t = r.aplicacao === null ? '' : r.aplicacao.trim();
    plano.aplicacao = !t ? null : t.length <= opcoes.aplicacaoMax ? t : Array.from(t).slice(0, opcoes.aplicacaoMax).join('').trimEnd();
  }
  if (r.oferece_junto !== undefined) {
    const ids = (r.oferece_junto ?? []).map((x) => x.trim()).filter((x) => x !== '' && x !== e.external_id);
    plano.ofereceJunto = [...new Set(ids)].slice(0, OFERECE_JUNTO_MAX);
  }
  if (r.etiquetas !== undefined) {
    const et = (r.etiquetas ?? []).map((x) => x.trim()).filter((x) => x !== '').map((x) => Array.from(x).slice(0, ETIQUETA_MAX).join(''));
    plano.etiquetas = [...new Set(et)].slice(0, ETIQUETAS_MAX);
  }
  return plano;
}

/**
 * RN-VEN-23: o que fazer quando a faixa do ERP bate na chave do índice único (produto, medida, mínimo, tabela, início) com OUTRA linha viva.
 * `adotar` = a linha é manual (sem external_id): vira a do ERP; `substituir` = é de outro registro do ERP: a antiga sai (soft delete) e vale
 * a nova, que é a última informação do ERP; `nenhuma` = a mesma linha (ou sem colisão). Nunca recusa, para a outbox não repetir sem fim.
 */
export function decidirColisaoEscalonada(outraExternalId: string | null | undefined, externalIdDoEvento: string, existe: boolean): 'nenhuma' | 'adotar' | 'substituir' {
  if (!existe) return 'nenhuma';
  if (outraExternalId === externalIdDoEvento) return 'nenhuma';
  return outraExternalId ? 'substituir' : 'adotar';
}

export interface RegistroClienteErp {
  tabela_preco_external_id?: string | null | undefined;
}
export type PlanoVinculoTabelaErp =
  | { tipo: 'ignorar' }
  | { tipo: 'desvincular'; cliente_external_id: string }
  | { tipo: 'vincular'; cliente_external_id: string; tabela_external_id: string };

/**
 * RN-CAT-06 (T-0120): `integracao.cliente.atualizado@1` com `tabela_preco_external_id` -> vínculo cliente x tabela. Ausente = não
 * altera; `null` = desvincula; texto = vincula. Cliente inativado no ERP não mexe no vínculo (a carteira e o cadastro são do Core).
 */
export function planejarVinculoTabelaDoErp(e: EventoErpBase<RegistroClienteErp>): PlanoVinculoTabelaErp {
  if (e.acao === 'inativado' || !e.registro) return { tipo: 'ignorar' };
  const t = e.registro.tabela_preco_external_id;
  if (t === undefined) return { tipo: 'ignorar' };
  if (t === null) return { tipo: 'desvincular', cliente_external_id: e.external_id };
  const chave = t.trim();
  return chave ? { tipo: 'vincular', cliente_external_id: e.external_id, tabela_external_id: chave } : { tipo: 'ignorar' };
}
