/**
 * Fotos do cliente no BKO (RN-CORE-81, T-0200; simulação docs/design/fotos-cliente-v1039.md): cliente da rota
 * `GET /v1/core/clientes/:id/fotos` e as regras de tela em funções puras (cartões, legenda, "n de 3", navegação do ampliar).
 */
import { api } from '@macuxi/platform-sdk/web';
import { alvoDoTab, formatDateTimeFull } from '@macuxi/ui/web';
import { ResumoFotosClienteSchema, type FotoDoItem, type ResumoFotosCliente } from '../../contracts';

export const TEXTOS_FOTOS = {
  titulo: 'Fotos',
  maisRecente: 'Mais recente',
  semFoto: 'Sem foto',
  ampliar: 'Ampliar',
  fechar: 'Fechar',
  anterior: 'Foto anterior',
  proxima: 'Próxima foto',
  indisponivel: 'Foto indisponível',
  tentarDeNovo: 'Tentar de novo',
} as const;

export const chaveFotosDoCliente = (clienteId: string) => ['core', 'cliente-fotos', clienteId] as const;

export async function buscarFotosDoCliente(clienteId: string): Promise<ResumoFotosCliente> {
  return ResumoFotosClienteSchema.parse(await api<unknown>(`/core/clientes/${clienteId}/fotos`));
}

export type CartaoDeFotos = ResumoFotosCliente['itens'][number];

/** O perfil sem acesso ao tipo (CNH, contrato) não vê o cartão; a ordem é a da API (Cadastros › Fotos do PDV). */
export function cartoesVisiveis(resumo: ResumoFotosCliente): CartaoDeFotos[] {
  return resumo.itens.filter((i) => i.pode_abrir);
}

/** `dd/mm/aaaa hh:mm · Nome`; sem o autor (foto antiga ou do ERP), só a data e a hora, sem traço. */
export function legendaDaFoto(foto: Pick<FotoDoItem, 'tirada_em' | 'enviado_por_nome'>, fuso: string): string {
  const quando = formatDateTimeFull(foto.tirada_em, fuso);
  return foto.enviado_por_nome ? `${quando} · ${foto.enviado_por_nome}` : quando;
}

/** Cria o endereço local do arquivo e devolve a função que o libera (`revokeObjectURL`), para o cleanup do efeito. */
export function ligarUrlDoBlob(blob: Blob, u: { createObjectURL: (b: Blob) => string; revokeObjectURL: (url: string) => void }, aoPronto: (url: string | null) => void): () => void {
  const url = u.createObjectURL(blob);
  aoPronto(url);
  return () => {
    aoPronto(null);
    u.revokeObjectURL(url);
  };
}

/** "n de 3": só com 2 ou mais fotos (`indice` começa em 0). */
export function contadorDoAmpliar(indice: number, total: number): string | null {
  return total >= 2 ? `${indice + 1} de ${total}` : null;
}

/** Setas só com 2 ou mais fotos e somem nas pontas. */
export function setasDoAmpliar(indice: number, total: number): { anterior: boolean; proxima: boolean } {
  return { anterior: total >= 2 && indice > 0, proxima: total >= 2 && indice < total - 1 };
}

export type AcaoDoTeclado = { tipo: 'fechar' } | { tipo: 'ir'; indice: number } | null;

/** ← → trocam de foto (parados nas pontas) e Esc fecha. */
export function acaoDaTecla(tecla: string, indice: number, total: number): AcaoDoTeclado {
  if (tecla === 'Escape') return { tipo: 'fechar' };
  const setas = setasDoAmpliar(indice, total);
  if (tecla === 'ArrowLeft' && setas.anterior) return { tipo: 'ir', indice: indice - 1 };
  if (tecla === 'ArrowRight' && setas.proxima) return { tipo: 'ir', indice: indice + 1 };
  return null;
}

interface EventoDeTecla {
  key: string;
  preventDefault: () => void;
  stopPropagation: () => void;
}

interface AlvoDeTeclas {
  addEventListener(tipo: 'keydown', f: (e: EventoDeTecla) => void, captura: { capture: boolean }): void;
  removeEventListener(tipo: 'keydown', f: (e: EventoDeTecla) => void, captura: { capture: boolean }): void;
}

/**
 * Liga o teclado do ampliar (← → e Esc), na captura para o Esc não fechar também a gaveta de trás. Devolve a função que desliga e
 * devolve o foco ao gatilho (o botão que abriu).
 */
export function ligarTecladoDoAmpliar(alvo: AlvoDeTeclas, o: { ler: () => { indice: number; total: number }; aoFechar: () => void; aoIr: (indice: number) => void; gatilho: { focus: () => void } | null }): () => void {
  const aoTeclar = (e: EventoDeTecla) => {
    const { indice, total } = o.ler();
    const a = acaoDaTecla(e.key, indice, total);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a.tipo === 'fechar') o.aoFechar();
    else o.aoIr(a.indice);
  };
  alvo.addEventListener('keydown', aoTeclar, { capture: true });
  return () => {
    alvo.removeEventListener('keydown', aoTeclar, { capture: true });
    o.gatilho?.focus();
  };
}

/**
 * Prende o Tab dentro do ampliar (diálogo modal): do último focável volta ao primeiro e, com Shift, do primeiro ao último.
 * `focaveis` na ordem do documento; devolve true quando tratou a tecla.
 */
export function prenderTabNoAmpliar(e: { key: string; shiftKey: boolean; preventDefault: () => void }, focaveis: readonly { focus: () => void }[], ativo: unknown): boolean {
  if (e.key !== 'Tab') return false;
  const alvo = alvoDoTab(focaveis.length, focaveis.findIndex((el) => el === ativo), e.shiftKey);
  if (alvo === null) return false;
  e.preventDefault();
  focaveis[alvo]?.focus();
  return true;
}
