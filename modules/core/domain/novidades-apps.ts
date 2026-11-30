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
  const publicadas = VARIANTES_APP.map((v) => vigentes[v] ?? null).filter((v): v is string => v !== null);
  if (publicadas.length === 0) return [];
  const maior = publicadas.reduce((a, b) => (comparaVersaoApp(a, b) >= 0 ? a : b));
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
