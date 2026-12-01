/**
 * Páginas legais (T-0220): Termos de uso e Política de privacidade do FDV, em `/termos` e `/privacidade`, sem login nem empresa.
 * O texto é o de `docs/legal/` (fonte única; `legal-fonte.ts` lê o arquivo no build) e este arquivo, puro, só o transforma em
 * blocos para a página. Markdown aceito: `#` (título), `##` (seção, entra no índice), `###`, parágrafo, lista com um nível de
 * sublista (`  - `), tabela, `**negrito**` e `[texto](endereço)`. A linha "**Versão ...**" vira a vigência abaixo do título, a
 * citação (`> Modelo de mercado...`) não aparece e o sufixo " — Macuxi FDV" sai do título. `[PREENCHER...]` fica como está,
 * destacado.
 */
import { ROTA_PRIVACIDADE, ROTA_TERMOS } from './portal';

export type Trecho =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'negrito'; filhos: Trecho[] }
  | { tipo: 'preencher'; texto: string }
  | { tipo: 'link'; texto: string; url: string };

export interface ItemDeLista {
  trechos: Trecho[];
  sub: Trecho[][];
}

export type Bloco =
  | { tipo: 'h2'; id: string; trechos: Trecho[] }
  | { tipo: 'h3'; trechos: Trecho[] }
  | { tipo: 'p'; trechos: Trecho[] }
  | { tipo: 'lista'; itens: ItemDeLista[] }
  | { tipo: 'tabela'; cabecalho: Trecho[][]; linhas: Trecho[][][] };

export interface DocumentoLegal {
  titulo: string;
  vigencia: Trecho[] | null;
  indice: Array<{ id: string; texto: string }>;
  blocos: Bloco[];
}

export type PaginaLegal = 'termos' | 'privacidade';

/** As duas páginas, na ordem do topo: arquivo em `docs/legal/`, endereço, rótulo do topo e título da aba. */
export const PAGINAS_LEGAIS: Record<PaginaLegal, { arquivo: string; rota: string; rotulo: string; tituloDaAba: string }> = {
  termos: { arquivo: 'fdv-termos-de-uso.md', rota: ROTA_TERMOS, rotulo: 'Termos de uso', tituloDaAba: 'Termos de uso — Macuxi FDV' },
  privacidade: {
    arquivo: 'fdv-politica-de-privacidade.md',
    rota: ROTA_PRIVACIDADE,
    rotulo: 'Privacidade',
    tituloDaAba: 'Política de privacidade — Macuxi FDV',
  },
};

const SUFIXO_DO_TITULO = / — Macuxi FDV$/;
const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|\[PREENCHER[^\]]*\]/g;

/** Âncora da seção: minúsculas, sem acento, só letras, números e hífen ("1. Quem somos" → "1-quem-somos"). */
export function ancora(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Endereço aceito no link: caminho do próprio site, âncora ou https. */
const urlSegura = (url: string): boolean => /^(\/(?!\/)|#|https:\/\/)/.test(url);

/** Negrito, link e [PREENCHER...] de uma linha. */
export function trechos(linha: string): Trecho[] {
  const saida: Trecho[] = [];
  let ultimo = 0;
  const texto = (t: string) => {
    if (t) saida.push({ tipo: 'texto', texto: t });
  };
  for (const m of linha.matchAll(INLINE)) {
    texto(linha.slice(ultimo, m.index));
    ultimo = m.index + m[0].length;
    if (m[1] !== undefined) {
      saida.push(/^\[PREENCHER[^\]]*\]$/.test(m[1]) ? { tipo: 'preencher', texto: m[1] } : { tipo: 'negrito', filhos: trechos(m[1]) });
    } else if (m[2] !== undefined && m[3] !== undefined) {
      saida.push(urlSegura(m[3]) ? { tipo: 'link', texto: m[2], url: m[3] } : { tipo: 'texto', texto: m[2] });
    } else {
      saida.push({ tipo: 'preencher', texto: m[0] });
    }
  }
  texto(linha.slice(ultimo));
  return saida;
}

/** Texto corrido, sem marcação (índice e âncoras). */
export function textoPuro(ts: readonly Trecho[]): string {
  return ts.map((t) => (t.tipo === 'negrito' ? textoPuro(t.filhos) : t.texto)).join('');
}

const celulas = (linha: string): string[] =>
  linha
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const ehItem = (l: string) => /^- /.test(l);
const ehSubitem = (l: string) => /^ {2,}- /.test(l);
const comecaBloco = (l: string) => /^(#|\||> |\s*- )/.test(l);

/** O markdown de `docs/legal/` em blocos para a página. */
export function lerMarkdownLegal(fonte: string): DocumentoLegal {
  const linhas = fonte.replace(/\r\n?/g, '\n').split('\n');
  const doc: DocumentoLegal = { titulo: '', vigencia: null, indice: [], blocos: [] };
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i] ?? '';
    if (l.trim() === '' || l.startsWith('> ') || l === '>') {
      i++;
    } else if (l.startsWith('# ')) {
      doc.titulo = l.slice(2).trim().replace(SUFIXO_DO_TITULO, '');
      i++;
    } else if (l.startsWith('**Versão') && doc.vigencia === null) {
      doc.vigencia = trechos(l.trim());
      i++;
    } else if (l.startsWith('## ')) {
      const ts = trechos(l.slice(3).trim());
      const texto = textoPuro(ts);
      const id = ancora(texto);
      doc.indice.push({ id, texto });
      doc.blocos.push({ tipo: 'h2', id, trechos: ts });
      i++;
    } else if (l.startsWith('### ')) {
      doc.blocos.push({ tipo: 'h3', trechos: trechos(l.slice(4).trim()) });
      i++;
    } else if (l.startsWith('|')) {
      const tab: string[] = [];
      while (i < linhas.length && (linhas[i] ?? '').startsWith('|')) tab.push(linhas[i++] ?? '');
      const [cab = '', , ...corpo] = tab;
      doc.blocos.push({ tipo: 'tabela', cabecalho: celulas(cab).map(trechos), linhas: corpo.map((r) => celulas(r).map(trechos)) });
    } else if (ehItem(l)) {
      const itens: ItemDeLista[] = [];
      while (i < linhas.length && ehItem(linhas[i] ?? '')) {
        const item: ItemDeLista = { trechos: trechos((linhas[i++] ?? '').slice(2).trim()), sub: [] };
        while (i < linhas.length && ehSubitem(linhas[i] ?? '')) item.sub.push(trechos((linhas[i++] ?? '').trim().slice(2).trim()));
        itens.push(item);
      }
      doc.blocos.push({ tipo: 'lista', itens });
    } else {
      let p = l.trim();
      i++;
      while (i < linhas.length && (linhas[i] ?? '').trim() !== '' && !comecaBloco(linhas[i] ?? '')) p += ` ${(linhas[i++] ?? '').trim()}`;
      doc.blocos.push({ tipo: 'p', trechos: trechos(p) });
    }
  }
  return doc;
}
