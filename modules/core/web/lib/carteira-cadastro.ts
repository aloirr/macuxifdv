/**
 * Carteira no padrão de cadastro do BKO (RF-CORE-02; RN-CORE-04; T-0213, F6): funções puras da lista (busca, ações da linha),
 * do vínculo (corpo da API) e da URL (`?novo=1`). Sem React e sem rede; a API revalida o escopo e audita.
 * A linha não tem "Editar": frequência e dia da visita se editam na própria linha e a única ação escrita é "Desvincular".
 */
import { textoDeSalvo } from '@macuxi/ui/web';
import type { CarteiraItemPut } from '../../contracts';
import { clienteCasaBusca, normalizarBusca } from '../../domain';
import type { ClienteDaCarteira } from './rotas-api';

/** F7: o aviso depois de salvar o vínculo. */
export const TEXTO_VINCULO_SALVO = textoDeSalvo('Vínculo', 'm');
export const TEXTO_CLIENTE_DESVINCULADO = 'Cliente desvinculado';

/** Busca da lista: nome, razão social, código ERP ou FDV, documento ou cidade, sem distinguir caixa nem acento (todas as palavras). */
export function filtrarCarteira<T extends Pick<ClienteDaCarteira, 'nome' | 'razao_social' | 'external_id' | 'codigo_fdv' | 'documento' | 'cidade'>>(itens: readonly T[], busca: string): T[] {
  if (!busca.trim()) return [...itens];
  return itens.filter((c) => clienteCasaBusca(busca, { razao_social: c.razao_social, nome_fantasia: c.nome, external_id: c.external_id, codigo_fdv: c.codigo_fdv, documento: c.documento }) || normalizarBusca(c.cidade).includes(normalizarBusca(busca)));
}

/** F6 e RN-CORE-04: sem `carteira.editar` a linha é só leitura; "Desvincular" precisa do vínculo (`carteira_id`). */
export function acoesDaCarteira(c: Pick<ClienteDaCarteira, 'carteira_id'>, pode: boolean): { desvincular: boolean; editarNaLinha: boolean } {
  return { desvincular: pode && Boolean(c.carteira_id), editarNaLinha: pode };
}

/** Corpo do `PUT /core/carteira`: sem frequência, sem dia; com frequência e sem dia, segunda-feira. */
export function corpoDoVinculo(v: { cliente_id: string; usuario_id: string; papel: 'vendedor' | 'promotor'; frequencia: 1 | 2 | 4 | null; dia: number | null }): CarteiraItemPut {
  return { cliente_id: v.cliente_id, usuario_id: v.usuario_id, papel: v.papel, frequencia_semanas: v.frequencia, dia_semana: v.frequencia ? (v.dia ?? 1) : null };
}

/** A janela "Vincular cliente" só salva com o cliente escolhido e o vendedor ou promotor da carteira. */
export const podeSalvarVinculo = (v: { cliente_id: string | null; usuario_id: string }): boolean => Boolean(v.cliente_id) && v.usuario_id !== '';

export type JanelaDaUrlDaCarteira = { tipo: 'nenhuma' } | { tipo: 'novo' } | { tipo: 'aviso'; texto: string };

/** F11: `?novo=1` abre o "Vincular cliente" da carteira escolhida em `?usuario=`; sem permissão ou sem usuário, sem janela e um aviso curto. */
export function janelaDaCarteiraNaUrl(q: { novo: string | null; usuario: string }, pode: boolean): JanelaDaUrlDaCarteira {
  if (q.novo !== '1') return { tipo: 'nenhuma' };
  if (!pode) return { tipo: 'aviso', texto: 'Você não tem permissão para alterar a carteira.' };
  if (!q.usuario) return { tipo: 'aviso', texto: 'Escolha um vendedor ou promotor para vincular.' };
  return { tipo: 'novo' };
}
