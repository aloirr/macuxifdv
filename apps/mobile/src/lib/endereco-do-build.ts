import { ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';

export type PerfilBuild = 'desenvolvimento' | 'homologacao' | 'producao';

export const MENSAGEM_SERVIDOR_INDISPONIVEL = 'Servidor indisponível — tente mais tarde';

/** Código do erro do shell quando o servidor do build não passou na verificação. */
export const CODIGO_SERVIDOR_INDISPONIVEL = 'SERVIDOR_INDISPONIVEL';

export function lerPerfilBuild(env: { EXPO_PUBLIC_PERFIL_BUILD?: string | undefined }, bundleDeDesenvolvimento: boolean): PerfilBuild {
  const v = env.EXPO_PUBLIC_PERFIL_BUILD?.trim().toLowerCase();
  if (v === 'desenvolvimento' || v === 'homologacao' || v === 'producao') return v;
  return bundleDeDesenvolvimento ? 'desenvolvimento' : 'producao';
}

export function erroDaVerificacao(): ErroHttp {
  return new ErroHttp(503, CODIGO_SERVIDOR_INDISPONIVEL, MENSAGEM_SERVIDOR_INDISPONIVEL);
}

/** Falhas de credencial continuam com a tela do Core. */
export function avisoDeServidorNoLogin(erro: unknown): string | null {
  if (erro instanceof ErroSemConexao) return MENSAGEM_SERVIDOR_INDISPONIVEL;
  if (erro instanceof ErroHttp && erro.codigo === CODIGO_SERVIDOR_INDISPONIVEL) return MENSAGEM_SERVIDOR_INDISPONIVEL;
  return null;
}

/** Mensagens gravadas por versões anteriores podem conter a URL completa, inclusive no diagnóstico. */
export function semEndereco(mensagem: string | null | undefined): string {
  return mensagem?.replace(/https?:\/\/\S+/gi, 'servidor') ?? '';
}
