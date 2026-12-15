/** RN-CAT-12/22: o índice de veículos, o ranking e a linha "Serve em" usam os mesmos limites de aplicação. */
import { APELIDOS_MONTADORA, MONTADORAS } from './montadoras';
import { normalizarTexto } from './texto';

export const SEPARADOR_SEGMENTO = /[;|•·\r\n]/;
/** Uma palavra do texto (letras e números; "1.0" e "2,5" ficam inteiros). Usada também pelo índice de veículos. */
export const PALAVRA_RE = /[\p{L}\p{N}]+(?:[.,][\p{N}]+)*/gu;

let montadorasPorChave: Map<string, string> | null = null;
/** chave normalizada (nome ou apelido, RN-CAT-15) → nome de exibição da montadora; a busca da folha e o índice usam. */
export function apelidosDeMontadora(): ReadonlyMap<string, string> {
  if (montadorasPorChave) return montadorasPorChave;
  const m = new Map<string, string>();
  const porNome = new Map(MONTADORAS.map((n) => [normalizarTexto(n), n]));
  for (const [chave, nome] of porNome) m.set(chave, nome);
  for (const a of APELIDOS_MONTADORA) {
    const nome = porNome.get(normalizarTexto(a.term));
    if (!nome) continue;
    for (const s of a.synonyms) m.set(normalizarTexto(s), nome);
  }
  montadorasPorChave = m;
  return m;
}

/** Forma alfanumérica após a montadora ou continuando uma lista de modelos com a mesma montadora. */
export const modeloMisto = (s: string) => !/^g\d{1,2}$/.test(s) && /^[a-z]{1,3}\d{1,3}(?: ?[a-z])?$/.test(s);
export const nomeDeModelo = (s: string) => /^[a-z]{2,20}$/.test(s) &&
  !/^(?:universal|todos|todas|motor|pecas|linha|modelos|veiculos|exceto|diesel|flex|com|sem|ano|anos|ate|de|para)$/.test(s);

export function separarAplicacoes(texto: string, conhecido?: (nome: string) => boolean): string {
  // Substitui apenas a vírgula que abre outra aplicação. Os offsets apontam para o original.
  // "1,6" é motor e "Gol, 2015" continua no trecho anterior.
  if (!texto.includes(',')) return texto;
  return texto.replace(/,(?=\s*([\p{L}][\p{L}\p{N}]*)(?:[\s,]+(?:[\p{L}][\p{L}\p{N}-]{1,23}\s+){0,2}(g\d{1,2}|\d[.,]\d|(?:19|20)\d\d)\b)?)/giu, (virgula, palavra: string, sinal?: string) => {
    const nome = normalizarTexto(palavra);
    return modeloMisto(nome) || apelidosDeMontadora().has(nome) ||
      ((sinal || conhecido?.(nome)) && nomeDeModelo(nome)) ? ';' : virgula;
  });
}
