/**
 * Carteira no padrão de cadastro do BKO (RF-CORE-02; RN-CORE-04; T-0213, F6): funções puras da lista (busca, ações da linha),
 * do vínculo (corpo da API) e da URL (`?novo=1`). Sem React e sem rede; a API revalida o escopo e audita.
 * A linha não tem "Editar": frequência e dia da visita se editam na própria linha e a única ação escrita é "Retirar".
 */
import { textoDeSalvo } from '@macuxi/ui/web';
import type { CarteiraItemPut, ClienteListaItem } from '../../contracts';
import { clienteCasaBusca, normalizarBusca } from '../../domain';
import type { ClienteDaCarteira } from './rotas-api';

/** F7: o aviso depois de salvar o vínculo. */
export const TEXTO_VINCULO_SALVO = textoDeSalvo('Vínculo', 'm');

/** Busca da lista: nome, razão social, código ERP ou FDV, documento ou cidade, sem distinguir caixa nem acento (todas as palavras). */
export function filtrarCarteira<T extends Pick<ClienteDaCarteira, 'nome' | 'razao_social' | 'external_id' | 'codigo_fdv' | 'documento' | 'cidade'>>(itens: readonly T[], busca: string): T[] {
  if (!busca.trim()) return [...itens];
  return itens.filter((c) => clienteCasaBusca(busca, { razao_social: c.razao_social, nome_fantasia: c.nome, external_id: c.external_id, codigo_fdv: c.codigo_fdv, documento: c.documento }) || normalizarBusca(c.cidade).includes(normalizarBusca(busca)));
}

/** F6 e RN-CORE-04: sem `carteira.editar` a linha é só leitura; "Retirar" precisa do vínculo (`carteira_id`). */
export function acoesDaCarteira(c: Pick<ClienteDaCarteira, 'carteira_id'>, pode: boolean): { retirar: boolean; editarNaLinha: boolean } {
  return { retirar: pode && Boolean(c.carteira_id), editarNaLinha: pode };
}

/** Corpo do `PUT /core/carteira`: sem frequência, sem dia; com frequência e sem dia, segunda-feira. */
export function corpoDoVinculo(v: { cliente_id: string; usuario_id: string; papel: 'vendedor' | 'promotor'; frequencia: 1 | 2 | 4 | null; dia: number | null }): CarteiraItemPut {
  return { cliente_id: v.cliente_id, usuario_id: v.usuario_id, papel: v.papel, frequencia_semanas: v.frequencia, dia_semana: v.frequencia ? (v.dia ?? 1) : null };
}

/** Valor do filtro "Vendedor ou promotor" (`?usuario=`) para os clientes sem vendedor (spec §6). */
export const FILTRO_SEM_VENDEDOR = 'sem-vendedor';

/** Linha de "Sem vendedor": o cliente da lista geral (`GET /core/clientes?sem_vendedor=true`) com o nome que a tela mostra. */
export interface LinhaSemVendedor {
  id: string;
  nome: string;
  razao_social: string;
  cidade: string | null;
  external_id: string | null;
  codigo_fdv: string | null;
  documento: string | null;
}

export const linhaSemVendedor = (c: ClienteListaItem): LinhaSemVendedor => ({
  id: c.id,
  nome: c.nome_fantasia || c.razao_social,
  razao_social: c.razao_social,
  cidade: c.cidade,
  external_id: c.external_id ?? null,
  codigo_fdv: c.codigo_fdv ?? null,
  documento: c.documento,
});
