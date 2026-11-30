/**
 * T-0209 (ADR 0078 D4, "Sessão aberta continua valendo"): até a v1.0.43 o app lembrava o código da empresa na chave
 * `fv:codigo_empresa`. A entrada passou a ser só e-mail e senha (a empresa vem do usuário), então a abertura apaga essa
 * chave. A sessão guardada (`fv:session`) e os tokens do armazenamento seguro não mudam: quem já estava dentro continua.
 * Puro (o disco é injetado por `state/plataforma.tsx`).
 */

export const CHAVE_LEGADA_CODIGO_EMPRESA = 'fv:codigo_empresa';

/** Apaga só a chave legada do código da empresa; nunca lança (falha do disco não derruba a abertura nem a sessão). */
export async function apagarChaveLegadaDoCodigo(remover: (chave: string) => Promise<void>): Promise<void> {
  try {
    await remover(CHAVE_LEGADA_CODIGO_EMPRESA);
  } catch {
    // a chave fica para a próxima abertura; a sessão segue
  }
}
