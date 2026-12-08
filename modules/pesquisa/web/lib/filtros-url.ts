/**
 * Filtros e janela das páginas da Pesquisa no BKO, na URL (padrão do BKO: compartilhável e sobrevive ao F5).
 * Lista: `?situacao=&q=&novo=1` ou `?situacao=&q=&editar=<uuid>`. Rota legada: `/pesquisa?id=<uuid>`.
 * Resultados: `?id=&de=&ate=&versao=&equipes=a,b`. Valor inválido é ignorado (não quebra a tela).
 */
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITUACOES = ['rascunho', 'publicada', 'arquivado'] as const;

export interface FiltrosLista {
  situacao?: (typeof SITUACOES)[number];
  q?: string;
}

/** Alvo de abertura da janela do construtor a partir da URL da lista (`?novo=1` ou `?editar=<uuid>`). */
export type AlvoDaUrlPesquisa = { tipo: 'novo' } | { tipo: 'editar'; id: string };

/** Todos os modos de abertura do construtor na janela (`duplicar` nasce só em memória ao clicar no menu da linha). */
export type AlvoJanelaPesquisa = AlvoDaUrlPesquisa | { tipo: 'duplicar'; id: string };

export interface FiltrosResultado {
  id?: string;
  de?: string;
  ate?: string;
  versao?: string;
  equipes?: string[];
}

export function lerFiltrosLista(busca: string): FiltrosLista {
  const p = new URLSearchParams(busca);
  const s = p.get('situacao');
  const q = p.get('q')?.trim();
  return { ...(s && (SITUACOES as readonly string[]).includes(s) ? { situacao: s as FiltrosLista['situacao'] } : {}), ...(q ? { q: q.slice(0, 100) } : {}) };
}

/** Lê `?editar=<uuid>` ou `?novo=1` na URL da lista `/pesquisas` (valores inválidos são ignorados). */
export function lerAlvoJanela(busca: string): AlvoDaUrlPesquisa | null {
  const p = new URLSearchParams(busca);
  const editar = p.get('editar');
  if (editar && UUID.test(editar)) return { tipo: 'editar', id: editar };
  return p.get('novo') === '1' ? { tipo: 'novo' } : null;
}

/** Lê `?id=<uuid>`, `?editar=<uuid>` ou `?novo=1` na rota legada `/pesquisa` (favoritos antigos). */
export function lerAlvoRotaAntiga(busca: string): AlvoDaUrlPesquisa | null {
  const p = new URLSearchParams(busca);
  const id = p.get('id') ?? p.get('editar');
  if (id && UUID.test(id)) return { tipo: 'editar', id };
  return p.get('novo') === '1' ? { tipo: 'novo' } : null;
}

/** Monta a query da lista preservando filtros (`situacao`, `q`) e o estado da janela (`novo=1` ou `editar=<id>`). */
export function buscaComJanela(filtros: FiltrosLista, alvo: AlvoDaUrlPesquisa | null): string {
  return paraBusca({
    situacao: filtros.situacao,
    q: filtros.q,
    novo: alvo?.tipo === 'novo' ? '1' : undefined,
    editar: alvo?.tipo === 'editar' ? alvo.id : undefined,
  });
}

export function lerFiltrosResultado(busca: string): FiltrosResultado {
  const p = new URLSearchParams(busca);
  const f: FiltrosResultado = {};
  const id = p.get('id');
  if (id && UUID.test(id)) f.id = id;
  const de = p.get('de');
  const ate = p.get('ate');
  if (de && DATA.test(de)) f.de = de;
  if (ate && DATA.test(ate)) f.ate = ate;
  if (f.de && f.ate && f.de > f.ate) delete f.ate;
  const versao = p.get('versao');
  if (versao && UUID.test(versao)) f.versao = versao;
  const equipes = (p.get('equipes') ?? '').split(',').map((x) => x.trim()).filter((x) => UUID.test(x));
  if (equipes.length) f.equipes = equipes;
  return f;
}

/** Monta `?a=b&...` só com os preenchidos (ordem estável). */
export function paraBusca(f: Record<string, string | string[] | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Query da API de resultados a partir dos filtros (sem o id, que vai no caminho). */
export function queryDoResultado(f: FiltrosResultado): Record<string, string | undefined> {
  return { de: f.de, ate: f.ate, versao: f.versao, equipes: f.equipes?.join(',') };
}
