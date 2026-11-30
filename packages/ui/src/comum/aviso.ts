/**
 * T-0209 (ADR 0078 D6; docs/design/v1044-entrada-sem-empresa.md §4): aviso sem prefixo. O texto do `Banner` (mobile) e do
 * `Notice` (web) nunca começa por "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso." (nem com dois-pontos): o tom vem
 * da cor e do ícone, e o papel `alert`/`status` já diz a natureza ao leitor de tela. Em desenvolvimento o componente acusa
 * no console; em produção não faz nada.
 */

export const PREFIXOS_DE_AVISO = ['Erro', 'Aviso', 'Atenção', 'Pronto', 'Sucesso'] as const;

/** Sem acento e em minúsculas: "Atenção" e "Atencao" contam igual. */
const semAcento = (texto: string): string => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Montada da lista acima (RD-3815: uma fonte só). */
const PREFIXO = new RegExp(`^\\s*(${PREFIXOS_DE_AVISO.map(semAcento).join('|')})\\s*[.:!]`);

/** O texto começa por um prefixo de aviso ("Erro.", "Atenção:", "Sucesso!" …)? */
export function temPrefixoDeAviso(texto: string): boolean {
  return PREFIXO.test(semAcento(texto));
}

/** O texto do começo do aviso (string, número ou lista deles; para no primeiro elemento React). */
export function textoInicialDoAviso(conteudo: unknown): string {
  if (typeof conteudo === 'string' || typeof conteudo === 'number') return String(conteudo);
  if (!Array.isArray(conteudo)) return '';
  let texto = '';
  for (const c of conteudo) {
    if (typeof c === 'string' || typeof c === 'number') texto += String(c);
    else if (c === null || c === undefined || typeof c === 'boolean') continue;
    else break;
  }
  return texto;
}

/** Em desenvolvimento? `__DEV__` do React Native; fora dele, `NODE_ENV` definido e diferente de `production`. */
export function emDesenvolvimento(): boolean {
  const g = globalThis as { __DEV__?: unknown; process?: { env?: { NODE_ENV?: string } } };
  if (typeof g.__DEV__ === 'boolean') return g.__DEV__;
  const env = g.process?.env?.NODE_ENV;
  return env !== undefined && env !== 'production';
}

/**
 * Acusa no console (só em desenvolvimento) o aviso que começa por prefixo. Devolve `true` quando acusou.
 * `componente`: "Banner" ou "Notice", para achar a tela.
 */
export function acusarPrefixoDeAviso(conteudo: unknown, componente: string, dev: boolean = emDesenvolvimento()): boolean {
  if (!dev) return false;
  const texto = textoInicialDoAviso(conteudo);
  if (!temPrefixoDeAviso(texto)) return false;
  console.error(`${componente}: aviso com prefixo (ADR 0078 D6). Tire o prefixo do começo de "${texto}"; o tom vem da cor e do ícone.`);
  return true;
}
