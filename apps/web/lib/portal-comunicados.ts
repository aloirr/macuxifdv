/**
 * T-0217 (desenho docs/desenho/T-0217.md §7; RN-CORE-93 e RN-CORE-95): Portal › Comunicados, só o time Macuxi (super-admin).
 * Puro, para teste: textos, destino da linha, contadores, conferência do formulário antes de enviar e o corpo do `POST` e do
 * `PATCH`. A régua dos campos e a mensagem do link são as do SDK (`ComunicadoEntradaSchema`); a API e o banco revalidam.
 */
import {
  ComunicadoEntradaSchema,
  LIMITES_COMUNICADO,
  MENSAGEM_LINK_COMUNICADO,
  tamanhoComunicado,
  TIPOS_COMUNICADO,
  type ComunicadoAlteracao,
  type ComunicadoEntrada,
  type ComunicadoPortal,
  type TipoComunicado,
} from '@macuxi/platform-sdk';
import { ROTULO_DO_TIPO } from '@macuxi/ui/web';

import { noPortal } from './portal';

/** Página do portal, com o prefixo `/config` (`noPortal`). */
export const CAMINHO_COMUNICADOS = noPortal('/comunicados');

export const TEXTOS_PORTAL_COMUNICADOS = {
  titulo: 'Comunicados',
  publicar: 'Publicar comunicado',
  carregando: 'Buscando os comunicados…',
  vazio: 'Nenhum comunicado publicado.',
  editar: 'Editar',
  retirar: 'Retirar',
  tipo: 'Tipo',
  campoTitulo: 'Título',
  campoTexto: 'Texto',
  campoLink: 'Link',
  dicaLink: '/... ou https://',
  empresa: 'Empresa',
  todas: 'Todas',
  cancelar: 'Cancelar',
  enviar: 'Publicar',
  publicando: 'Publicando…',
  salvar: 'Salvar',
  salvando: 'Salvando…',
  retirando: 'Retirando…',
} as const;

/** Opções do tipo, na ordem do contrato, com o rótulo do chip do sino. */
export const OPCOES_TIPO: readonly { valor: TipoComunicado; rotulo: string }[] = TIPOS_COMUNICADO.map((t) => ({ valor: t, rotulo: ROTULO_DO_TIPO[t] }));

/** Corte e contador com a contagem do SDK (`tamanhoComunicado`, ponto de código, a mesma do Postgres). */
const cortar = (t: string, max: number): string => (tamanhoComunicado(t) > max ? Array.from(t).slice(0, max).join('') : t);

export const cortarTitulo = (t: string): string => cortar(t, LIMITES_COMUNICADO.titulo);
export const cortarTexto = (t: string): string => cortar(t, LIMITES_COMUNICADO.texto);
export const contadorDoTitulo = (t: string): string => `${tamanhoComunicado(t)} de ${LIMITES_COMUNICADO.titulo}`;
export const contadorDoTexto = (t: string): string => `${tamanhoComunicado(t)} de ${LIMITES_COMUNICADO.texto}`;

/** Destino da linha: "Todas · 3 empresas" (as que receberam) ou o nome da empresa escolhida. */
export function destinoDoComunicado(c: Pick<ComunicadoPortal, 'tenant_alvo_id' | 'empresas'>, nomes: ReadonlyMap<string, string>): string {
  if (c.tenant_alvo_id === null) return `${TEXTOS_PORTAL_COMUNICADOS.todas} · ${c.empresas} ${c.empresas === 1 ? 'empresa' : 'empresas'}`;
  return nomes.get(c.tenant_alvo_id) ?? c.tenant_alvo_id;
}

export interface FormularioComunicado {
  tipo: TipoComunicado;
  titulo: string;
  texto: string;
  link: string;
  /** `''` = todas as empresas ativas. */
  empresa: string;
}

export const FORMULARIO_VAZIO: FormularioComunicado = { tipo: 'aviso', titulo: '', texto: '', link: '', empresa: '' };

export type ErrosDoComunicado = Partial<Record<'titulo' | 'link', string>>;

/** Mensagem do link do SDK como frase da tela (inicial maiúscula e ponto final). */
const ERRO_DO_LINK = `${MENSAGEM_LINK_COMUNICADO.charAt(0).toUpperCase()}${MENSAGEM_LINK_COMUNICADO.slice(1)}.`;

/** Conferência antes de enviar, com a régua do SDK (o texto já para em 280 no campo); `{}` = pode enviar. */
export function errosDoFormulario(f: Pick<FormularioComunicado, 'titulo' | 'link'>): ErrosDoComunicado {
  const erros: ErrosDoComunicado = {};
  if (!ComunicadoEntradaSchema.shape.titulo.safeParse(f.titulo).success) erros.titulo = 'Escreva o título.';
  const link = f.link.trim();
  if (link !== '' && !ComunicadoEntradaSchema.shape.link.safeParse(link).success) erros.link = ERRO_DO_LINK;
  return erros;
}

/** Corpo do `POST` (o `id` gerado no navegador torna o reenvio idempotente). */
export function corpoDaPublicacao(f: FormularioComunicado, id: string): ComunicadoEntrada {
  const link = f.link.trim();
  return { id, tipo: f.tipo, titulo: f.titulo.trim(), texto: f.texto.trim(), link: link === '' ? null : link, tenant_alvo_id: f.empresa === '' ? null : f.empresa };
}

/** Corpo do `PATCH`: só o que mudou (título, texto, link); `null` = nada mudou. */
export function corpoDaAlteracao(original: Pick<ComunicadoPortal, 'titulo' | 'texto' | 'link'>, f: Pick<FormularioComunicado, 'titulo' | 'texto' | 'link'>): ComunicadoAlteracao | null {
  const mudancas: ComunicadoAlteracao = {};
  const titulo = f.titulo.trim();
  const texto = f.texto.trim();
  const link = f.link.trim() === '' ? null : f.link.trim();
  if (titulo !== original.titulo) mudancas.titulo = titulo;
  if (texto !== original.texto) mudancas.texto = texto;
  if (link !== original.link) mudancas.link = link;
  return Object.keys(mudancas).length > 0 ? mudancas : null;
}

/** Formulário a partir de um comunicado publicado (editar). */
export function formularioDe(c: ComunicadoPortal): FormularioComunicado {
  return { tipo: c.tipo, titulo: c.titulo, texto: c.texto, link: c.link ?? '', empresa: c.tenant_alvo_id ?? '' };
}

/** Pergunta da confirmação de retirar. */
export const perguntaRetirar = (titulo: string): string => `Retirar "${titulo}" do sino?`;
