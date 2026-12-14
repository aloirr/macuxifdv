import { z } from 'zod';

/** Regra global do portal. A senha é validada como digitada, inclusive em Unicode. */
export function senhaOperador(maximo: number) {
  return z.string()
    .max(maximo, `A senha pode ter no máximo ${maximo} caracteres.`)
    .refine((s) => s === s.trim(), 'A senha não pode ter espaço no começo nem no fim.')
    .refine(
      (s) => [...s.replace(/\s+/g, '')].length >= 8 && /\p{L}/u.test(s) && /[^\p{L}\p{N}\s]/u.test(s),
      'A senha precisa ter pelo menos 8 caracteres, com letras e caractere especial.',
    );
}
