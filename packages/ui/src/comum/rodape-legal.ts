/**
 * T-0204 (v1.0.44): rodapé legal da tela de Entrar (Campo, Gestão, BKO, portal). Spec: docs/design/v1044-entrada-sem-empresa.md §2.
 * Uma linha centralizada: "© <ano> Macuxi · Termos de uso · Política de privacidade". O ano vem do relógio. Os endereços de
 * Termos e Privacidade ainda não existem (premissa da v1.0.44): link sem endereço não aparece, nem o separador dele.
 * Parte pura, sem React: a mesma no kit web e no mobile.
 */

export type ChaveLinkLegal = 'termos' | 'privacidade';

export type ParteDoRodapeLegal =
  | { tipo: 'marca'; texto: string }
  | { tipo: 'separador'; texto: string }
  | { tipo: 'link'; chave: ChaveLinkLegal; texto: string; url: string }
  | { tipo: 'produto'; texto: string };

export const TEXTOS_RODAPE_LEGAL = {
  marca: 'Macuxi',
  termos: 'Termos de uso',
  privacidade: 'Política de privacidade',
  baixarApp: 'Baixar app oficial',
  separador: '·',
} as const;

/** Medidas do rodapé: texto 12/16; alvo de toque do link com pelo menos 44 de altura. */
export const RODAPE_LEGAL = { fonte: 12, linha: 16, alvoMinimo: 44 } as const;

/** O ano corrente do relógio do aparelho ou do navegador. */
export function anoDoRodapeLegal(agora: Date = new Date()): number {
  return agora.getFullYear();
}

function urlPreenchida(url: string | null | undefined): string | null {
  const u = url?.trim();
  return u ? u : null;
}

function textoDoProduto(produto: string | null | undefined, versao: string | null | undefined): string | null {
  const p = produto?.trim();
  const v = versao?.trim().replace(/^v/i, '');
  if (!p && !v) return null;
  if (p && v) return `${p} v${v}`;
  return p ? p : `v${v}`;
}

/**
 * Partes do rodapé, na ordem da tela:
 * - Sem `produto` (ou quando `produto` não contém "Macuxi"): "© <ano> Macuxi · Termos de uso · Política de privacidade"
 * - Com `produto` contendo "Macuxi" (ex.: "Macuxi FDV"): "© <ano> · Termos de uso · Política de privacidade · Macuxi FDV v<versão>" (evita repetir "Macuxi").
 * Link sem endereço ou produto/versão ausentes não aparecem (nem o separador deles).
 */
export function partesDoRodapeLegal({
  ano = anoDoRodapeLegal(),
  termosUrl,
  privacidadeUrl,
  produto,
  versao,
}: {
  ano?: number;
  termosUrl?: string | null;
  privacidadeUrl?: string | null;
  produto?: string | null;
  versao?: string | null;
} = {}): ParteDoRodapeLegal[] {
  const prod = textoDoProduto(produto, versao);
  const prodContemMarca = Boolean(prod && prod.toLocaleLowerCase('pt-BR').includes(TEXTOS_RODAPE_LEGAL.marca.toLocaleLowerCase('pt-BR')));
  const textoMarca = prodContemMarca ? `© ${ano}` : `© ${ano} ${TEXTOS_RODAPE_LEGAL.marca}`;
  const partes: ParteDoRodapeLegal[] = [{ tipo: 'marca', texto: textoMarca }];
  const links: Array<{ chave: ChaveLinkLegal; url: string | null }> = [
    { chave: 'termos', url: urlPreenchida(termosUrl) },
    { chave: 'privacidade', url: urlPreenchida(privacidadeUrl) },
  ];
  for (const { chave, url } of links) {
    if (!url) continue;
    partes.push({ tipo: 'separador', texto: TEXTOS_RODAPE_LEGAL.separador });
    partes.push({ tipo: 'link', chave, texto: TEXTOS_RODAPE_LEGAL[chave], url });
  }
  if (prod) {
    partes.push({ tipo: 'separador', texto: TEXTOS_RODAPE_LEGAL.separador });
    partes.push({ tipo: 'produto', texto: prod });
  }
  return partes;
}

/** O texto corrido do rodapé, como se lê na tela. */
export function textoDoRodapeLegal(partes: readonly ParteDoRodapeLegal[]): string {
  return partes.map((p) => p.texto).join(' ');
}
