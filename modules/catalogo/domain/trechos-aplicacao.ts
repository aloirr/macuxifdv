/** RN-CAT-12/22: o índice de veículos, o ranking e a linha "Serve em" usam os mesmos limites de aplicação. */
import { APELIDOS_MONTADORA, MONTADORAS } from './montadoras';
import { normalizarTexto } from './texto';

export const SEPARADOR_SEGMENTO = /[;|•·\r\n]/;
export const SEGMENTO_RE = new RegExp(`${SEPARADOR_SEGMENTO.source.replace(/^\[/, '[^')}+`, 'g');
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

const ANO_OU_FAIXA = /\b(?:(?:19|20)\d\d|\d\d\s*[-–/]\s*\d\d)\b/g;
// Modelo seguido de data ou cilindrada, com até duas palavras de versão, ou de uma lista de versões.
const BARRA_ANTES_DE_MODELO = /(?<=\s)\/(?=\s+([\p{L}][\p{L}\p{N}]*)(?:(?:\s+\p{L}[\p{L}\p{N}-]*){0,2}[\s:(–-]+(?:\d[.,]\d|\d\d[-–/]|(?:19|20)\d\d)|\s+\p{L}+\s+\/))/gu;
const VARIANTE = /^(?:ii|iii|iv|vi|vii|viii|highline|trendline|comfortline|adventure|weekend|hatch|sedan|manual|automatico|esq|dir|esquerdo|direito)$/;

export function separarAplicacoes(texto: string, conhecido?: (nome: string) => boolean): string {
  // Substitui um caractere por vez para preservar as posições do texto original.
  const partes = !texto.includes(',') ? texto : texto.replace(/,(?=\s*([\p{L}][\p{L}\p{N}]*)(?:[\s,]+(?:[\p{L}][\p{L}\p{N}-]{1,23}\s+){0,2}(g\d{1,2}|\d[.,]\d|(?:19|20)\d\d)\b)?)/giu, (virgula, palavra: string, sinal?: string) => {
    const nome = normalizarTexto(palavra);
    return modeloMisto(nome) || apelidosDeMontadora().has(nome) ||
      ((sinal || conhecido?.(nome)) && nomeDeModelo(nome)) ? ';' : virgula;
  });
  if (!/\s\/\s/.test(partes)) return partes;
  return partes.replace(SEGMENTO_RE, (trecho) => {
    if (!/\s\/\s/.test(trecho)) return trecho;
    // Só separa entre datas próprias ou, sem datas, entre motores. Uma faixa no fim da lista é compartilhada.
    const anos = [...trecho.matchAll(ANO_OU_FAIXA)];
    if (!anos.length && !/^\s*\p{L}/u.test(trecho)) return trecho;
    const dados = anos.length ? anos : [...trecho.matchAll(/\b\d[.,]\d\b/g)];
    if (dados.length < 2) return trecho;
    return trecho.replace(BARRA_ANTES_DE_MODELO, (barra, palavra: string, i: number) => {
      if (i <= dados[0]!.index! || i >= dados[dados.length - 1]!.index!) return barra;
      const nome = normalizarTexto(palavra);
      return modeloMisto(nome) || apelidosDeMontadora().has(nome) || (nomeDeModelo(nome) && !VARIANTE.test(nome)) ? ';' : barra;
    });
  });
}
