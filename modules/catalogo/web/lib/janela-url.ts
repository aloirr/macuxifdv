/**
 * Janela de cadastro pela URL (T-0213; manual da marca §4.3): `?editar=<id>` abre a janela de edição, `?novo=1` a de cadastro novo
 * e `?novo=1&de=<id>` a de Duplicar (os campos do registro de origem). A janela abre pela URL e some ao fechar; os filtros e a
 * busca da lista ficam como estão. Funções puras; o hook que liga ao navegador está em `use-janela-url.ts`.
 */

export type JanelaUrl = { tipo: 'fechada' } | { tipo: 'editar'; id: string } | { tipo: 'novo'; de: string | null };

export const JANELA_FECHADA: JanelaUrl = { tipo: 'fechada' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PARAMETROS = ['editar', 'novo', 'de'] as const;

/** Lê a janela da busca da URL: `editar` com id inválido não abre; `editar` vale mais que `novo`; `de` só vale com `novo=1`. */
export function lerJanelaDaUrl(busca: string): JanelaUrl {
  const p = new URLSearchParams(busca);
  const editar = p.get('editar');
  if (editar && UUID.test(editar)) return { tipo: 'editar', id: editar };
  if (p.get('novo') === '1') {
    const de = p.get('de');
    return { tipo: 'novo', de: de && UUID.test(de) ? de : null };
  }
  return JANELA_FECHADA;
}

/** Põe a janela na busca dada (filtros e outros parâmetros ficam); janela fechada tira os três parâmetros. */
export function buscaComJanela(busca: string, janela: JanelaUrl): string {
  const p = new URLSearchParams(busca);
  for (const k of PARAMETROS) p.delete(k);
  if (janela.tipo === 'editar') p.set('editar', janela.id);
  if (janela.tipo === 'novo') {
    p.set('novo', '1');
    if (janela.de) p.set('de', janela.de);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Chave estável da janela (para o `key` do componente: outra janela, outro formulário). */
export function chaveDaJanela(janela: JanelaUrl): string {
  if (janela.tipo === 'editar') return `editar:${janela.id}`;
  if (janela.tipo === 'novo') return janela.de ? `novo:${janela.de}` : 'novo';
  return 'fechada';
}
