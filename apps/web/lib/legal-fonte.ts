/**
 * Leitura do texto das páginas legais (T-0220) em `docs/legal/` da raiz do repositório, a fonte única: nada do texto é copiado
 * para o código. Só no servidor e no build (as páginas são estáticas); o `next build` e o vitest rodam na pasta `apps/web`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lerMarkdownLegal, PAGINAS_LEGAIS, type DocumentoLegal, type PaginaLegal } from './legal';

/**
 * Pasta dos textos legais a partir de `apps/web` (declarada nos inputs do turbo.json para o web; um literal só, pela regra R4 do
 * grafo-turbo). As páginas são `force-static` e o texto fica no HTML do build: tirar o `force-static` quebra a imagem standalone,
 * que não leva `docs/`.
 */
export const PASTA_LEGAL = join(process.cwd(), '..', '..', 'docs/legal');

export function documentoLegal(pagina: PaginaLegal): DocumentoLegal {
  return lerMarkdownLegal(readFileSync(join(PASTA_LEGAL, PAGINAS_LEGAIS[pagina].arquivo), 'utf8'));
}
