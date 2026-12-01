/**
 * Galeria de fotos do produto na janela "Editar produto" do BKO (RN-CAT-23, RF-CAT-07, T-0205). Funções puras: mexer na lista
 * (adicionar, remover, tornar principal, ordem por arrastar e por Alt+setas), conferir o arquivo, textos e o plano de gravação.
 * Tudo o que se muda fica na tela e só grava no Salvar da janela; o Cancelar desfaz. A regra do teto e da ordem é do domain
 * (`galeria.ts`) e a API revalida.
 */
import { BYTES_MAX_ENVIO_FOTO_PRODUTO, FOTOS_PRODUTO_MAX } from '../../contracts';
import { textoMotivoItem } from '../../domain';

/** Foto na tela: a já guardada (`novo: false`, com a miniatura do servidor) ou a escolhida agora (`novo: true`, ainda sem gravar). */
export interface FotoDaTela {
  /** `midia_id` (UUID gerado no navegador para a foto nova). */
  id: string;
  novo: boolean;
}

export const ROTULO_FOTOS = { secao: 'Fotos', principal: 'Principal', adicionar: 'Adicionar', remover: 'Remover', tornarPrincipal: 'Tornar principal', fechar: 'Fechar', anterior: 'Foto anterior', proxima: 'Próxima foto' } as const;

/** "n de N" (ampliar e leitura de tela). */
export const textoNDeN = (indice: number, total: number): string => `${indice + 1} de ${total}`;
/** Rótulo de acessibilidade da foto na grade; a arrastada diz "arrastando". */
export const rotuloDaFoto = (indice: number, total: number, arrastando = false): string => `Foto ${textoNDeN(indice, total)}${arrastando ? ', arrastando' : ''}`;
/** Anúncio ao leitor de tela depois de mexer na lista. */
export const anuncioDaFoto = (acao: 'moveu' | 'removeu' | 'principal', posicao: number, total: number): string =>
  acao === 'removeu' ? `Foto removida. ${total} ${total === 1 ? 'foto' : 'fotos'}.` : acao === 'principal' ? `Foto ${textoNDeN(0, total)}, principal.` : `Foto ${textoNDeN(posicao, total)}.`;

/** Mesmo texto do 422 da API (RN-CAT-23). */
export const TEXTO_LIMITE_FOTOS = `Este produto já tem ${FOTOS_PRODUTO_MAX} fotos. Remova uma para adicionar outra.`;
/** O envio do BKO é só JPEG (`PUT /v1/arquivos/:id`, `TIPOS_ENVIO_APARELHO`). */
export const TIPO_ENVIO_FOTO = 'image/jpeg';

/** Move a foto de `de` para `para` (posições a partir de 0); fora da lista ou igual = a mesma lista. */
export function moverFoto<T>(lista: readonly T[], de: number, para: number): T[] {
  if (de === para || de < 0 || para < 0 || de >= lista.length || para >= lista.length) return [...lista];
  const r = [...lista];
  const [x] = r.splice(de, 1);
  r.splice(para, 0, x as T);
  return r;
}
export const removerFoto = <T extends { id: string }>(lista: readonly T[], id: string): T[] => lista.filter((f) => f.id !== id);
/** A principal é sempre a 1ª: tornar principal leva a foto para a posição 0 e as outras descem. */
export const tornarPrincipal = <T extends { id: string }>(lista: readonly T[], id: string): T[] => moverFoto(lista, lista.findIndex((f) => f.id === id), 0);

/** Teclado da foto na grade (como no "Oferece junto"): Alt com setas move, Alt+Home/End levam ao começo/fim. `null` = tecla não tratada. */
export function acaoTecladoFoto(tecla: { key: string; altKey?: boolean }, indice: number, total: number): { tipo: 'mover'; para: number } | null {
  if (!tecla.altKey) return null;
  const alvo = tecla.key === 'ArrowLeft' || tecla.key === 'ArrowUp' ? indice - 1 : tecla.key === 'ArrowRight' || tecla.key === 'ArrowDown' ? indice + 1 : tecla.key === 'Home' ? 0 : tecla.key === 'End' ? total - 1 : null;
  if (alvo === null || alvo < 0 || alvo >= total || alvo === indice) return null;
  return { tipo: 'mover', para: alvo };
}

/** Teclado do ampliar: ← e → trocam de foto (Esc fecha na caixa de diálogo). Só dentro da lista. */
export function indiceNoAmpliar(tecla: string, indice: number, total: number): number | null {
  const alvo = tecla === 'ArrowLeft' ? indice - 1 : tecla === 'ArrowRight' ? indice + 1 : null;
  return alvo === null || alvo < 0 || alvo >= total ? null : alvo;
}

/** Quais botões o ampliar mostra: setas só com 2+ fotos (e nas pontas só a que leva a algum lugar); "Tornar principal" não aparece na foto 1; sem `produto.enriquecer`, nada de ação. */
export function controlesDoAmpliar(indice: number, total: number, podeEditar: boolean) {
  return { anterior: total >= 2 && indice > 0, proxima: total >= 2 && indice < total - 1, remover: podeEditar, tornarPrincipal: podeEditar && indice > 0 };
}

/** Depois de remover a foto `indice`, qual fica aberta no ampliar (a seguinte; a última se era a última); `null` = fecha (não sobrou nenhuma). */
export function indiceAposRemover(indice: number, totalDepois: number): number | null {
  return totalDepois === 0 ? null : Math.min(indice, totalDepois - 1);
}

/** Confere o arquivo escolhido; `null` = pode entrar. Os textos são os do lote por ZIP (RN-CAT-14), com o nome do arquivo. */
export function erroDoArquivoFoto(a: { name: string; type: string; size: number }): string | null {
  if (a.type !== TIPO_ENVIO_FOTO) return `${a.name}: Não é JPEG`;
  if (a.size <= 0) return `${a.name}: Arquivo vazio`;
  if (a.size > BYTES_MAX_ENVIO_FOTO_PRODUTO) return `${a.name}: ${textoMotivoItem({ situacao: 'recusado', motivo: 'foto_grande', codigos_candidatos: null }, { bytesEntradaMax: BYTES_MAX_ENVIO_FOTO_PRODUTO })}`;
  return null;
}

/** Separa o que entra do que fica de fora: arquivo inválido gera um erro por arquivo; o que passa do teto de 99 gera o texto do limite (uma vez). */
export function conferirEscolha(escolhidos: readonly { name: string; type: string; size: number }[], jaNaTela: number): { aceitos: number[]; erros: string[] } {
  const aceitos: number[] = [];
  const erros: string[] = [];
  let limite = false;
  escolhidos.forEach((a, i) => {
    const e = erroDoArquivoFoto(a);
    if (e) return void erros.push(e);
    if (jaNaTela + aceitos.length >= FOTOS_PRODUTO_MAX) {
      limite = true;
      return;
    }
    aceitos.push(i);
  });
  if (limite) erros.push(TEXTO_LIMITE_FOTOS);
  return { aceitos, erros };
}

export interface PlanoDeFotos {
  /** `DELETE` das que saíram. */
  remover: string[];
  /** `POST` + bytes das novas, na ordem em que aparecem. */
  adicionar: string[];
  /** `PUT .../ordem` com a lista completa final; `null` quando a ordem que o servidor já terá é a pedida. */
  ordem: string[] | null;
}

/**
 * O que gravar no Salvar. `guardadas` = as fotos do servidor na ordem em que a janela abriu; `naTela` = a lista final. O
 * servidor, depois de remover e adicionar, fica com as guardadas que sobraram seguidas das novas (RN-CAT-23: fim da fila);
 * só se a ordem da tela difere disso é que se manda a ordem completa. Sem mudança = plano vazio.
 */
export function planoDeFotos(guardadas: readonly string[], naTela: readonly FotoDaTela[]): PlanoDeFotos {
  const finais = new Set(naTela.map((f) => f.id));
  const remover = guardadas.filter((id) => !finais.has(id));
  const adicionar = naTela.filter((f) => f.novo).map((f) => f.id);
  const ficam = guardadas.filter((id) => finais.has(id));
  const esperada = [...ficam, ...adicionar];
  const final = naTela.map((f) => f.id);
  const igual = esperada.length === final.length && esperada.every((id, i) => id === final[i]);
  return { remover, adicionar, ordem: igual || final.length === 0 ? null : final };
}

export const planoVazio = (p: PlanoDeFotos): boolean => p.remover.length === 0 && p.adicionar.length === 0 && p.ordem === null;

/** A janela tem alteração não salva na galeria? (ordem, adições ou remoções em relação ao que abriu). */
export function galeriaAlterada(guardadas: readonly string[], naTela: readonly FotoDaTela[]): boolean {
  return naTela.length !== guardadas.length || naTela.some((f, i) => f.novo || f.id !== guardadas[i]);
}

/** Endereço da API sem o `/v1` (o cliente web já o põe): `/v1/arquivos/<id>/miniatura` → `/arquivos/<id>/miniatura`. */
export const semV1 = (url: string): string => url.replace(/^\/v1(?=\/)/, '');

/**
 * Foto nova no Salvar (RN-CAT-23): cria a mídia e envia os bytes. Se o envio dos bytes falha depois de criada, apaga a mídia recém-criada
 * (não fica foto viva sem imagem se a pessoa cancelar) e repassa o erro original; falha ao apagar não esconde o erro do envio.
 */
export async function enviarFotoNova(portas: { criar: () => Promise<unknown>; enviarBytes: () => Promise<void>; apagar: () => Promise<unknown> }): Promise<void> {
  await portas.criar();
  try {
    await portas.enviarBytes();
  } catch (e) {
    await portas.apagar().catch(() => undefined);
    throw e;
  }
}
