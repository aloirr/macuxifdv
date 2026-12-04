/**
 * Helpers internos de higienização textual para as regras puras do consumidor e dos webhooks do Macuxi ERP.
 * Interno ao `domain/` (não re-exportado no barril público `domain/index.ts`).
 */

/** Retorna a string aparada quando não vazia, ou `null` para qualquer outro tipo/vazio. */
export function textoLimpo(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

/** Verifica se a string contém algum caractere de controle ASCII (`0x00..0x1F` ou `0x7F`). */
export function temControleAscii(texto: string): boolean {
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** Remove caracteres de controle ASCII substituindo quebras de linha e tabulações por espaço simples. */
export function limparControlesAscii(texto: string): string {
  let out = '';
  let ultimoEspaco = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c === 0x09 || c === 0x0a || c === 0x0d) {
      if (!ultimoEspaco) {
        out += ' ';
        ultimoEspaco = true;
      }
    } else if (c >= 0x20 && c !== 0x7f) {
      out += texto[i];
      ultimoEspaco = texto[i] === ' ';
    }
  }
  return out.trim();
}
