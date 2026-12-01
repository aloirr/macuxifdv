import type { ClienteIntegracao } from './cliente';
import { paraAFila } from './queries';
import { reprocessarLote } from './reprocessar-lote';
import { avisoDoReprocesso, reprocessarLotes } from './reprocessar-lotes';

/**
 * "Reprocessar" de um cadastro no portal (T-0215, RN-INT-15): os lotes de `ids`, do mais antigo para o mais recente, um de cada vez, sem parar
 * no erro de um lote, com o mesmo aviso do "Reprocessar" do log (`avisoDoReprocesso`). O super-admin age como `admin`: vai direto, sem
 * autorizador (RN-INT-16); se a fila parar por outro motivo (limite, serviço fora), o aviso diz qual lote e o motivo. O portal só tem os ids
 * dos lotes, então o rótulo é o começo do id; `mensagem` traduz o erro para a tela.
 */
export async function reprocessarEntidadeNoPortal(
  cliente: Pick<ClienteIntegracao, 'chamar'>,
  ids: readonly string[],
  mensagem: (erro: unknown) => string,
): Promise<{ tom: 'success' | 'danger'; texto: string }> {
  const r = await reprocessarLotes(ids, (loteId) => reprocessarLote(cliente, loteId), paraAFila);
  return avisoDoReprocesso(r, ids.length, (loteId) => `o lote ${loteId.slice(0, 8)}`, mensagem);
}
