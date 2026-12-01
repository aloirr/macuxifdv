/**
 * Página "Apps Macuxi" do BKO (T-0218; RN-CORE-67; desenho docs/desenho/T-0218.md §3). Puro (roda em Node): caminhos, ícones, textos por
 * motivo, copiar e formatação. O link fixo (T-0219) vem da API em `GET /core/apps/novidades`; não há geração nem validade.
 */
import { NOME_APP_VARIANTE, type VarianteApp } from '@macuxi/platform-sdk';
import type { MotivoAppNaoBaixavel, NovidadeDoApp } from '../../contracts';
import { maiorVigente } from '../../domain/novidades-apps';

export const CAMINHO_APPS = '/apps';
export const API_NOVIDADES_APPS = '/core/apps/novidades';

/** Ícones oficiais (128 px) servidos pelo shell; decorativos (`alt=""`), o nome do app já está ao lado. */
export const ICONE_APP: Readonly<Record<VarianteApp, string>> = {
  campo: '/marca/icone-campo-128.png',
  gestao: '/marca/icone-gestao-128.png',
};
export const nomeDoApp = (v: VarianteApp): string => NOME_APP_VARIANTE[v];
export const DESCRICAO_APP: Readonly<Record<VarianteApp, string>> = {
  campo: 'Vendedor e promotor',
  gestao: 'Supervisor e gerente',
};

export const TEXTO_SEM_PERMISSAO = 'Peça o link a quem administra a empresa';
export const TEXTO_EM_BREVE = 'Em breve';
export const TEXTO_SEM_LICENCA = 'Sem licença para este app. Peça ao suporte para ativar o módulo.';

/** O que o cartão mostra no lugar do link fixo, ou `null` se o link vale. */
export function textoDoMotivo(
  motivo: MotivoAppNaoBaixavel | null,
): { tipo: 'em-breve' | 'sem-licenca' | 'sem-permissao'; texto: string } | null {
  if (motivo === 'APP_SEM_PACOTE') return { tipo: 'em-breve', texto: TEXTO_EM_BREVE };
  if (motivo === 'APP_SEM_LICENCA') return { tipo: 'sem-licenca', texto: TEXTO_SEM_LICENCA };
  if (motivo === 'SEM_PERMISSAO') return { tipo: 'sem-permissao', texto: TEXTO_SEM_PERMISSAO };
  return null;
}

/** Quem não administra vê o aviso uma vez só, no lugar dos botões (só se todos os apps vêm com `SEM_PERMISSAO`). */
export const semPermissaoNosDois = (apps: readonly NovidadeDoApp[]): boolean =>
  apps.length > 0 && apps.every((a) => a.motivo === 'SEM_PERMISSAO');

/** `2026-11-30` -> `30/11/2026` (data de calendário, sem fuso). */
export function dataDaVersao(data: string): string {
  const [a, m, d] = data.split('-');
  return `${d}/${m}/${a}`;
}
/** `2026-11-30` -> `30/11`. */
export const dataCurtaDaVersao = (data: string): string => dataDaVersao(data).slice(0, 5);

/** Versão disponível para o Início: a maior vigente entre os apps (sem nenhuma, a linha não aparece). */
export function versaoParaInicio(apps: readonly NovidadeDoApp[]): string | null {
  return maiorVigente({ campo: apps.find((a) => a.variante === 'campo')?.versao, gestao: apps.find((a) => a.variante === 'gestao')?.versao });
}

export const TEXTO_LINK_INVALIDO = 'O link recebido não é seguro. Recarregue a página.';
export const TEXTO_NAO_COPIOU = 'Não deu para copiar. Selecione o endereço e copie.';

/** Copia o texto; devolve se deu certo. */
export async function copiarTexto(
  texto: string,
  area: Pick<Clipboard, 'writeText'> | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator.clipboard,
): Promise<boolean> {
  try {
    if (!area) return false;
    await area.writeText(texto);
    return true;
  } catch {
    return false;
  }
}
