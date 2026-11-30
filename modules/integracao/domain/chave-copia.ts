/**
 * Cópia da chave de API no portal (RN-INT-23, ADR 0080). Só a credencial `atual`, não revogada e com cifra guardada pode ser copiada;
 * chave anterior à v1.0.44, anterior (em convivência), revogada ou gerada sem o segredo do servidor não é recuperável.
 * O domain só decide; a API confere perfil, senha e limite.
 */
export interface CredencialParaCopia {
  papel: 'atual' | 'anterior';
  revogada_em: string | null;
  /** `true` = há `chave_cifrada` guardada. */
  tem_cifra: boolean;
}

export const MSG_CHAVE_NAO_COPIAVEL = 'Esta chave não pode ser copiada. Gere uma vez para poder copiar depois.';

/** RN-INT-23: 503 da cópia (sem segredo do servidor, senha não conferida ou cifra que não abre); a API e o modo falso do app usam esta frase. */
export const MSG_COPIA_INDISPONIVEL = 'Não deu para copiar a chave agora. Tente de novo em instantes ou avise o suporte do Macuxi.';

export type DecisaoCopiaChave = { ok: true } | { ok: false; codigo: 'chave_nao_copiavel'; mensagem: string };

/** RN-INT-23: ausente (`null`), anterior, revogada ou sem cifra = `chave_nao_copiavel`. */
export function avaliarCopiaChave(credencial: CredencialParaCopia | null): DecisaoCopiaChave {
  if (credencial === null || credencial.papel !== 'atual' || credencial.revogada_em !== null || !credencial.tem_cifra) {
    return { ok: false, codigo: 'chave_nao_copiavel', mensagem: MSG_CHAVE_NAO_COPIAVEL };
  }
  return { ok: true };
}

/** RN-INT-23: o campo `chave_copiavel` do resumo do Conector (só a atual não revogada com cifra). */
export function chaveCopiavel(credencial: CredencialParaCopia | null): boolean {
  return avaliarCopiaChave(credencial).ok;
}
