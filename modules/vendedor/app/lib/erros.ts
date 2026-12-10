const NOMES_ERRO_TECNICO = new Set([
  'ZodError',
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'URIError',
  'EvalError',
]);

const PADRAO_ERRO_ARMAZENAMENTO =
  /(SQLITE_[A-Z_]+|SQLiteException|android\.database\.sqlite|expo\.modules\.sqlite|\b(?:NativeDatabase|NativeStatement)\b|\b(?:prepare|exec|run|getAll|getFirst)Async\b|shared object that was already released|database is locked|database disk image is malformed|no such (?:table|column)|(?:UNIQUE|FOREIGN KEY|NOT NULL|CHECK) constraint failed)/i;

const PADRAO_ERRO_TECNICO =
  /(Call to function|Caused by:|\b(?:java|javax|android|kotlin|org\.json|expo\.modules)\.[a-z0-9_.]+|shared object|TypeError|ReferenceError|SyntaxError|RangeError|ZodError|Cannot read propert|Cannot use |undefined is not|null is not|\bat\s+\S+\s*\(|^\s*[[{]|-->|\u2192)/i;

export const MENSAGEM_ERRO_PADRAO = 'Algo deu errado. Tente de novo.';
export const MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL = 'Não foi possível salvar no aparelho agora. Tente de novo.';

/** Mensagem legível de um erro (nunca expõe erro técnico cru de SQLite/Java/JS/Zod na tela do vendedor). */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    const msg = e.message?.trim() ?? '';
    const ehZod = e.name === 'ZodError' || Array.isArray((e as { issues?: unknown }).issues);
    if (ehZod || NOMES_ERRO_TECNICO.has(e.name)) {
      console.error(e);
      return PADRAO_ERRO_ARMAZENAMENTO.test(msg) ? MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL : MENSAGEM_ERRO_PADRAO;
    }
    if (!msg) return MENSAGEM_ERRO_PADRAO;
    if (PADRAO_ERRO_ARMAZENAMENTO.test(msg)) {
      console.error(e);
      return MENSAGEM_ERRO_ARMAZENAMENTO_LOCAL;
    }
    if (PADRAO_ERRO_TECNICO.test(msg)) {
      console.error(e);
      return MENSAGEM_ERRO_PADRAO;
    }
    return msg;
  }
  return MENSAGEM_ERRO_PADRAO;
}
