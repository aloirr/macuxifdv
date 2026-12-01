/**
 * Galeria da ficha do produto no aparelho (RN-CAT-23, T-0205). Puro (sem react-native). Lê as fotos do `produto_conteudo` já
 * sincronizado (offline-first), na ordem (a 1ª é a principal). APK ou servidor antigo (sem `fotos`) com `miniatura` = uma foto só,
 * sem foto inteira. Cada foto tem a própria chave de cache (`midia_id@versao`, ver `chaveMiniatura`): reordenar não baixa de novo.
 */
import { BYTES_MAX_FOTO_PRODUTO, FotoGaleriaSyncSchema, type MiniaturaProduto, type ProdutoConteudoSync } from '../../contracts';
import type { LeitorLocal } from './local';
import { miniaturaNoTeto } from './miniatura';

export interface FotoDaFicha {
  /** `midia_id` (galeria) ou `produto_id` (miniatura única do servidor antigo): é o id do cache de miniatura. */
  chave: string;
  ordem: number;
  miniatura: MiniaturaProduto;
  /** Foto inteira (baixada ao chegar nela ou abrir o visor); `null` = só a miniatura existe. */
  inteira: MiniaturaProduto | null;
}

/** RN-CAT-23: as fotos da linha, na ordem; foto inválida some; sem `fotos` usa a `miniatura` da principal. Sem nenhuma = lista vazia. */
export function fotosDaLinha(produtoId: string, linha: Pick<ProdutoConteudoSync, 'fotos' | 'miniatura' | 'deleted_at'> | undefined | null): FotoDaFicha[] {
  if (!linha || linha.deleted_at) return [];
  const fotos = (linha.fotos ?? []).flatMap((f) => {
    const ok = FotoGaleriaSyncSchema.safeParse(f);
    if (!ok.success || !miniaturaNoTeto(ok.data.miniatura)) return [];
    const { midia_id, ordem, miniatura, url, bytes_max, versao } = ok.data;
    const inteira: MiniaturaProduto = { arquivo_id: miniatura.arquivo_id, url, largura: miniatura.largura, altura: miniatura.altura, bytes_max: Math.min(bytes_max, BYTES_MAX_FOTO_PRODUTO), versao };
    return [{ chave: midia_id, ordem, miniatura, inteira } satisfies FotoDaFicha];
  });
  if (fotos.length > 0) return fotos.sort((a, b) => a.ordem - b.ordem || (a.chave < b.chave ? -1 : 1));
  return miniaturaNoTeto(linha.miniatura) ? [{ chave: produtoId, ordem: 1, miniatura: linha.miniatura, inteira: null }] : [];
}

/** Fotos do produto lidas do aparelho (só a linha do produto, por índice `produto_id`). Sem leitor = sem galeria. */
export async function galeriaLocal(leitor: Pick<LeitorLocal, 'linhasPorCampo'>, produtoId: string): Promise<FotoDaFicha[]> {
  if (!leitor.linhasPorCampo) return [];
  const linhas = await leitor.linhasPorCampo<ProdutoConteudoSync>('produto_conteudo', 'produto_id', [produtoId]);
  return fotosDaLinha(produtoId, linhas.find((l) => l.produto_id === produtoId && !l.deleted_at));
}

/** Pílula "n de N": só com 2 fotos ou mais (simulação aprovada). */
export function pilulaDaGaleria(indice: number, total: number): string | null {
  if (total < 2) return null;
  return `${Math.min(Math.max(indice, 0), total - 1) + 1} de ${total}`;
}

/** Foto que está na tela depois de deslizar (deslocamento horizontal ÷ largura), dentro da lista. */
export function indiceDoDeslize(deslocamentoX: number, largura: number, total: number): number {
  if (!(largura > 0) || total < 1) return 0;
  return Math.min(Math.max(Math.round(deslocamentoX / largura), 0), total - 1);
}

/** Fotos que carregam agora: a da tela e as vizinhas (nunca as 99 de uma vez). */
export const quemCarrega = (indice: number, i: number): boolean => Math.abs(i - indice) <= 1;

/**
 * Pedido ao visor do shell a partir dos endereços já resolvidos (`null` = não veio). A foto tocada precisa de endereço (senão
 * `null`: quem chama cai no `arquivo_id`). Fotos sem endereço saem da passagem; só vai `galeria` com 2+ fotos, sem título nem subtítulo.
 */
export function pedidoDoVisor(enderecos: ReadonlyArray<string | null>, tocada: number): { uri: string; galeria?: { uris: string[]; indice: number } } | null {
  const uri = enderecos[tocada];
  if (!uri) return null;
  const uris: string[] = [];
  let indice = 0;
  enderecos.forEach((e, i) => {
    if (!e) return;
    if (i === tocada) indice = uris.length;
    uris.push(e);
  });
  return uris.length >= 2 ? { uri, galeria: { uris, indice } } : { uri };
}

/**
 * Endereços para o visor ao tocar (RN-CAT-23; desenho §6.2, nunca em lote): só a foto TOCADA passa pelo `resolver` (a que pode
 * baixar, `file://` do cache). As outras entram sem baixar nada, com a melhor uri da foto INTEIRA: https existente, senão a relativa
 * `/v1/arquivos/<id>` (o visor do shell baixa sob demanda com a sessão). Nunca a `/miniatura`. Nada sai da passagem quando a foto
 * tem foto inteira; só a miniatura do servidor antigo (sem inteira) fica `null`.
 */
export async function enderecosParaVisor(fotos: readonly FotoDaFicha[], tocada: number, resolver: (f: FotoDaFicha) => Promise<string | null>): Promise<Array<string | null>> {
  const semBaixar = (f: FotoDaFicha): string | null => f.inteira?.url || null;
  const aTocada = fotos[tocada] ? await resolver(fotos[tocada]) : null;
  return fotos.map((f, i) => (i === tocada ? aTocada : semBaixar(f)));
}
