/**
 * Galeria de fotos do produto (RN-CAT-23, T-0205): funções puras. A 1ª foto é a principal; até 99 fotos; remover sobe as
 * seguintes; reordenar e "tornar principal" é mandar a lista completa na ordem nova. Ordens com buraco vindas do lote
 * (RN-CAT-14) são válidas na leitura; toda gravação do BKO fecha o buraco (1..n).
 */
import { FOTOS_PRODUTO_MAX } from '../contracts';

export interface FotoNaGaleria {
  midia_id: string;
  ordem: number;
}
/** A ordem final de uma foto tem o mesmo formato da foto na galeria. */
export type OrdemFinal = FotoNaGaleria;

const naOrdem = (vivas: readonly FotoNaGaleria[]) => [...vivas].sort((a, b) => a.ordem - b.ordem || (a.midia_id < b.midia_id ? -1 : 1));

/**
 * RN-CAT-23: ordem da foto nova (fim da fila) ou `null` se o produto já está no teto. Depois da maior ordem; se ela já é a do
 * teto (buraco do lote), usa o primeiro buraco livre.
 */
export function ordemDaNovaFoto(vivas: readonly FotoNaGaleria[], max: number = FOTOS_PRODUTO_MAX): number | null {
  if (vivas.length >= max) return null;
  const maior = vivas.reduce((m, v) => Math.max(m, v.ordem), 0);
  if (maior < max) return maior + 1;
  const usadas = new Set(vivas.map((v) => v.ordem));
  for (let o = 1; o <= max; o++) if (!usadas.has(o)) return o;
  return null;
}

/**
 * RN-CAT-23: ordens finais (1..n, a 1ª é a principal) a partir da lista pedida; `null` se não for exatamente o conjunto vivo
 * (faltando, sobrando ou repetida). `mudou = false` quando a lista pedida já é a atual com as ordens 1..n.
 */
export function ordenarGaleria(vivas: readonly FotoNaGaleria[], pedida: readonly string[]): { ordens: OrdemFinal[]; mudou: boolean } | null {
  if (pedida.length !== vivas.length) return null;
  const atuais = new Map(vivas.map((v) => [v.midia_id, v.ordem]));
  if (atuais.size !== vivas.length) return null;
  const vistas = new Set<string>();
  for (const id of pedida) {
    if (!atuais.has(id) || vistas.has(id)) return null;
    vistas.add(id);
  }
  const ordens = pedida.map((midia_id, i) => ({ midia_id, ordem: i + 1 }));
  const mudou = ordens.some((o) => atuais.get(o.midia_id) !== o.ordem);
  return { ordens, mudou };
}

/** RN-CAT-23: depois de remover `midiaId`, as seguintes sobem (1..n-1). Remover a que não existe = `removida: false`. */
export function renumerarAposRemocao(vivas: readonly FotoNaGaleria[], midiaId: string): { ordens: OrdemFinal[]; removida: boolean } {
  const restantes = naOrdem(vivas).filter((v) => v.midia_id !== midiaId);
  return { ordens: restantes.map((v, i) => ({ midia_id: v.midia_id, ordem: i + 1 })), removida: restantes.length !== vivas.length };
}
