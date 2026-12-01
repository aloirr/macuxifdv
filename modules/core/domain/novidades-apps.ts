/**
 * T-0218 (RN-CORE-67): regras puras da página "Apps Macuxi": por que um app não é baixável, quais versões do changelog aparecem e os
 * lançamentos que a T-0217 mostra no sino. Só a versão vigente (a do `ultimo.json` publicado) é baixável; as anteriores são só leitura.
 */
import { VARIANTES_APP, type VarianteApp } from '@macuxi/platform-sdk';
import {
  comparaVersaoApp,
  type EntradaNovidadeApp,
  type MotivoAppNaoBaixavel,
  type VersaoComVigencia,
} from '../contracts/novidades-apps';

/** Versão vigente por app; `null` ou ausente = nada publicado. */
export type VigentesDosApps = Partial<Record<VarianteApp, string | null>>;

/** Precedência: permissão, licença da empresa, pacote publicado. Quem não administra não fica sabendo de licença. */
export function motivoDoApp(e: {
  podeBaixar: boolean;
  licenciado: boolean;
  versao: string | null;
}): MotivoAppNaoBaixavel | null {
  if (!e.podeBaixar) return 'SEM_PERMISSAO';
  if (!e.licenciado) return 'APP_SEM_LICENCA';
  if (e.versao === null) return 'APP_SEM_PACOTE';
  return null;
}

/** Entradas com versão menor ou igual à maior vigente (esconde a ainda não publicada), com os apps em que cada uma é a vigente. */
export function versoesVisiveis(
  versoes: readonly EntradaNovidadeApp[],
  vigentes: VigentesDosApps,
): VersaoComVigencia[] {
  const maior = maiorVigente(vigentes);
  if (maior === null) return [];
  return versoes
    .filter((v) => comparaVersaoApp(v.versao, maior) <= 0)
    .sort((a, b) => comparaVersaoApp(b.versao, a.versao))
    .map((v) => ({ ...v, vigente_em: VARIANTES_APP.filter((app) => vigentes[app] === v.versao) }));
}

export interface LancamentoDeApps {
  id: string;
  versao: string;
  data: string;
  apps: EntradaNovidadeApp['apps'];
  titulo: string;
  texto: string | null;
  caminho: '/apps';
}

/** Para a T-0217: um lançamento por entrada visível, mais nova primeiro; o `id` é a chave de "lida" do sino. */
export function lancamentosDeApps(
  versoes: readonly EntradaNovidadeApp[],
  vigentes: VigentesDosApps,
): LancamentoDeApps[] {
  return versoesVisiveis(versoes, vigentes).map((v) => ({
    id: `apps.lancamento.${v.versao}`,
    versao: v.versao,
    data: v.data,
    apps: v.apps,
    titulo: v.destaque?.titulo ?? `Apps Macuxi ${v.versao}`,
    texto: v.destaque?.texto ?? null,
    caminho: '/apps',
  }));
}

/** A maior versão vigente entre os apps (a publicada); `null` se nenhum app tem pacote. */
export function maiorVigente(vigentes: VigentesDosApps): string | null {
  const publicadas = VARIANTES_APP.map((v) => vigentes[v] ?? null).filter((v): v is string => v !== null);
  return publicadas.length === 0
    ? null
    : publicadas.reduce((a, b) => (comparaVersaoApp(a, b) >= 0 ? a : b));
}

/**
 * Destaque e "Versões anteriores" a partir da maior vigente: `atual` é a entrada do arquivo com essa versão (ou `null` se a publicada ainda
 * não tem entrada, e então o destaque mostra só a versão); `anteriores` são todas as entradas abaixo da vigente, mais nova primeiro.
 */
export function divisaoDasVersoes<T extends { versao: string }>(
  versoes: readonly T[],
  vigente: string | null,
): { vigente: string | null; atual: T | null; anteriores: T[] } {
  if (vigente === null) return { vigente, atual: null, anteriores: [] };
  return {
    vigente,
    atual: versoes.find((v) => comparaVersaoApp(v.versao, vigente) === 0) ?? null,
    anteriores: versoes
      .filter((v) => comparaVersaoApp(v.versao, vigente) < 0)
      .sort((a, b) => comparaVersaoApp(b.versao, a.versao)),
  };
}
