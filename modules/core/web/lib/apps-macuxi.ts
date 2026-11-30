/**
 * Página "Apps Macuxi" do BKO (T-0218; RN-CORE-67; desenho docs/desenho/T-0218.md §3). Puro (roda em Node): caminhos, ícones, textos do
 * botão por motivo, mapa de falhas do link e formatação. O link nunca é guardado: cada clique gera outro.
 */
import { NOME_APP_VARIANTE, type VarianteApp } from '@macuxi/platform-sdk';
import { ApiRequestError } from '@macuxi/platform-sdk/web';
import { CODIGO_APP_SEM_LICENCA, type MotivoAppNaoBaixavel, type NovidadeDoApp, type VersaoComVigencia } from '../../contracts';

export const CAMINHO_APPS = '/apps';
export const API_NOVIDADES_APPS = '/core/apps/novidades';
export const API_DOWNLOAD_APP = '/core/apps/download';

/** Ícones oficiais (128 px) servidos pelo shell; decorativos (`alt=""`), o nome do app já está ao lado. */
export const ICONE_APP: Readonly<Record<VarianteApp, string>> = { campo: '/marca/icone-campo-128.png', gestao: '/marca/icone-gestao-128.png' };
export const nomeDoApp = (v: VarianteApp): string => NOME_APP_VARIANTE[v];
export const DESCRICAO_APP: Readonly<Record<VarianteApp, string>> = { campo: 'Vendedor e promotor', gestao: 'Supervisor e gerente' };

export const TEXTO_SEM_PERMISSAO = 'Peça o link a quem administra a empresa';
export const TEXTO_EM_BREVE = 'Em breve';
export const TEXTO_SEM_LICENCA = 'Sem licença para este app. Peça ao suporte para ativar o módulo.';

/** O que o cartão mostra no lugar do botão "Gerar link de download", ou `null` se o botão vale. */
export function textoDoMotivo(motivo: MotivoAppNaoBaixavel | null): { tipo: 'em-breve' | 'sem-licenca' | 'sem-permissao'; texto: string } | null {
  if (motivo === 'APP_SEM_PACOTE') return { tipo: 'em-breve', texto: TEXTO_EM_BREVE };
  if (motivo === 'APP_SEM_LICENCA') return { tipo: 'sem-licenca', texto: TEXTO_SEM_LICENCA };
  if (motivo === 'SEM_PERMISSAO') return { tipo: 'sem-permissao', texto: TEXTO_SEM_PERMISSAO };
  return null;
}

/** Quem não administra vê o aviso uma vez só, no lugar dos botões (só se todos os apps vêm com `SEM_PERMISSAO`). */
export const semPermissaoNosDois = (apps: readonly NovidadeDoApp[]): boolean => apps.length > 0 && apps.every((a) => a.motivo === 'SEM_PERMISSAO');

/** `2026-11-30` -> `30/11/2026` (data de calendário, sem fuso). */
export function dataDaVersao(data: string): string {
  const [a, m, d] = data.split('-');
  return `${d}/${m}/${a}`;
}
/** `2026-11-30` -> `30/11`. */
export const dataCurtaDaVersao = (data: string): string => dataDaVersao(data).slice(0, 5);

/** A maior versão vigente (a primeira da lista, que já vem decrescente e sem o que ainda não foi publicado). */
export const versaoMaisNova = (versoes: readonly VersaoComVigencia[]): VersaoComVigencia | null => versoes[0] ?? null;

/** Versão disponível para o Início: a maior vigente entre os apps (sem nenhuma, a linha não aparece). */
export function versaoParaInicio(apps: readonly NovidadeDoApp[]): string | null {
  const v = apps.map((a) => a.versao).filter((x): x is string => x !== null);
  return v.length === 0 ? null : v.reduce((a, b) => (a.localeCompare(b, undefined, { numeric: true }) >= 0 ? a : b));
}

/** "12,3 MB" / "850 KB". */
export function tamanhoLegivel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`;
}

export type FalhaDoLink = { tipo: 'em-breve' | 'sem-licenca' | 'aviso' | 'erro'; texto: string };

export const TEXTO_ESPERA = 'Muitos links seguidos. Espere um minuto e tente de novo.';
export const TEXTO_SEM_ACESSO = 'Só quem administra a empresa gera o link dos apps.';
export const TEXTO_ERRO_LINK = 'Não foi possível gerar o link. Feche e tente de novo.';
export const TEXTO_LINK_INVALIDO = 'O link recebido não é seguro. Feche e gere outro.';
export const TEXTO_NAO_COPIOU = 'Não deu para copiar: use o botão Baixar ou selecione o endereço.';

/** Mapa de falhas do `POST /v1/core/apps/download`: 404/501/503 "em breve", 403 `APP_SEM_LICENCA` o motivo, 429 espera, outro 403 sem acesso. */
export function falhaDoLink(e: unknown): FalhaDoLink {
  if (e instanceof ApiRequestError) {
    if (e.status === 404 || e.status === 501 || e.status === 503) return { tipo: 'em-breve', texto: TEXTO_EM_BREVE };
    if (e.status === 429) return { tipo: 'aviso', texto: TEXTO_ESPERA };
    if (e.status === 403 && e.code === CODIGO_APP_SEM_LICENCA) return { tipo: 'sem-licenca', texto: TEXTO_SEM_LICENCA };
    if (e.status === 403) return { tipo: 'erro', texto: TEXTO_SEM_ACESSO };
  }
  return { tipo: 'erro', texto: TEXTO_ERRO_LINK };
}

/** Copia o texto; devolve se deu certo. */
export async function copiarTexto(texto: string, area: Pick<Clipboard, 'writeText'> | undefined = typeof navigator === 'undefined' ? undefined : navigator.clipboard): Promise<boolean> {
  try {
    if (!area) return false;
    await area.writeText(texto);
    return true;
  } catch {
    return false;
  }
}
