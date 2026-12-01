/**
 * Dados próprios para colunas (T-0224, item 4: sem " · " no meio do texto). Funções puras: cada parte vira uma coluna da tabela
 * e o resumo curto do celular monta o texto a partir delas.
 */
import type { ErrosLoteResposta, MapeamentoItem } from '../../contracts';
import { ROTULO_TIPO_MAPEAMENTO } from './apresentacao';

/** De-para: "Tipo" e "ERP código" em colunas separadas (antes "Tipo · ERP código"). */
export function dadosDoMapeamento(m: Pick<MapeamentoItem, 'tipo' | 'codigo_erp'>): { tipo: string; codigoErp: string } {
  return { tipo: ROTULO_TIPO_MAPEAMENTO[m.tipo], codigoErp: m.codigo_erp };
}

type ErroLinhaLote = ErrosLoteResposta['itens'][number];

/** Lote: "external_id", "Campo" e "Código" em colunas (antes "external_id · campo · código"); vazio quando não há. */
export function dadosDoErroDeLinha(e: Pick<ErroLinhaLote, 'external_id' | 'campo' | 'codigo' | 'origem'>): {
  externalId: string;
  campo: string;
  codigo: string;
  informadoPeloConector: boolean;
} {
  return { externalId: e.external_id ?? '', campo: e.campo ?? '', codigo: e.codigo, informadoPeloConector: e.origem === 'conector' };
}
