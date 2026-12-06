/**
 * Normalizadores puros da borda de compatibilidade maxPedido (ADR 0092 §2.2, RN-INT-34, RN-INT-38):
 * - Dinheiro em centavos via `BigInt` com arredondamento `HALF_UP` (NUNCA `Math.round(Number(x) * 100)`);
 * - Quantidades em decimal exato (até 4 casas);
 * - Datas civis `'YYYY-MM-DD'` e timestamps locais Oracle -> UTC ISO-8601 com fuso do tenant;
 * - Chaves JSON case-insensitive normalizadas para MAIÚSCULAS (1º e 2º nível);
 * - Sanitização de texto sem PII (CPF/CNPJ/e-mail/telefone) para críticas/motivos.
 */

const FUSO_PADRAO = 'America/Manaus';

/**
 * Converte um valor decimal do Oracle (`NUMBER(18,6)` em string ou number, aceitando ponto ou vírgula)
 * para centavos inteiros usando aritmética pura em `BigInt` com arredondamento `HALF_UP`.
 * Evita drift de IEEE-754 em casos como `19.995` -> `2000`, `1.005` -> `101`, `1489.50` -> `148950`.
 */
export function decimalOracleParaCentavos(valor: string | number | null | undefined): number | null {
  if (valor === null || valor === undefined) return null;
  let texto = typeof valor === 'number' ? (Number.isFinite(valor) ? String(valor) : '') : String(valor).trim();
  if (!texto) return null;

  // Normaliza notação brasileira "1.234,56" vs "1234.56" vs "1234,56"
  if (texto.includes(',') && texto.includes('.')) {
    if (texto.lastIndexOf(',') > texto.lastIndexOf('.')) {
      texto = texto.replace(/\./g, '').replace(',', '.');
    } else {
      texto = texto.replace(/,/g, '');
    }
  } else if (texto.includes(',')) {
    texto = texto.replace(',', '.');
  }

  // Expande notação científica se presente (ex.: "1.5e-2", "2.5e3")
  if (/[eE]/.test(texto)) {
    const mSci = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(texto);
    if (!mSci) return null;
    const sinal = mSci[1] === '-' ? '-' : '';
    const intP = mSci[2]!;
    const fracP = mSci[3] ?? '';
    const exp = Number.parseInt(mSci[4]!, 10);
    if (!Number.isFinite(exp) || Math.abs(exp) > 30) return null;
    const digitos = intP + fracP;
    const ponto = intP.length + exp;
    if (ponto <= 0) {
      texto = `${sinal}0.${'0'.repeat(-ponto)}${digitos}`;
    } else if (ponto >= digitos.length) {
      texto = `${sinal}${digitos}${'0'.repeat(ponto - digitos.length)}`;
    } else {
      texto = `${sinal}${digitos.slice(0, ponto)}.${digitos.slice(ponto)}`;
    }
  }

  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(texto);
  if (!m) return null;
  const negativo = m[1] === '-';
  const parteInteira = m[2]!;
  const parteFrac = m[3] ?? '';

  // Desloca 2 casas decimais: pega 3º dígito fracionário para HALF_UP
  const fracPad = (parteFrac + '000').slice(0, 3);
  const doisDigitos = fracPad.slice(0, 2);
  const terceiroDigito = Number(fracPad[2]!);
  let centavosAbs = BigInt(parteInteira) * 100n + BigInt(doisDigitos);
  if (terceiroDigito >= 5) {
    centavosAbs += 1n;
  }

  const resultado = negativo ? -centavosAbs : centavosAbs;
  if (resultado > BigInt(Number.MAX_SAFE_INTEGER) || resultado < BigInt(Number.MIN_SAFE_INTEGER)) {
    return null;
  }
  return Number(resultado);
}

/** Converte centavos inteiros para reais com 2 casas decimais exatas para serialização `Objeto_Json`. */
export function centavosParaDecimalReais(cents: number): number {
  const inteiro = Math.trunc(cents);
  return Number((inteiro / 100).toFixed(2));
}

/** Converte quantidade Oracle para número com no máximo 4 casas decimais via `BigInt` (`HALF_UP`). */
export function decimalOracleParaQuantidade(valor: string | number | null | undefined): number | null {
  if (valor === null || valor === undefined) return null;
  const texto = String(valor).trim().replace(',', '.');
  if (!texto) return null;
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(texto);
  if (!m) return null;
  const negativo = m[1] === '-';
  const intP = m[2]!;
  const fracP = (m[3] ?? '') + '00000';
  const quatro = fracP.slice(0, 4);
  const quinto = Number(fracP[4]!);
  let escalado = BigInt(intP) * 10_000n + BigInt(quatro);
  if (quinto >= 5) escalado += 1n;
  const signed = negativo ? -escalado : escalado;
  return Number(signed) / 10_000;
}

/** Normaliza data civil Oracle (`YYYY-MM-DD`, `DD/MM/YYYY`, ISO) para `'YYYY-MM-DD'`. */
export function dataOracleParaCivil(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  const s = String(valor).trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

function offsetFusoEmMs(instanteUtc: Date, fuso: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: fuso,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const partes = Object.fromEntries(dtf.formatToParts(instanteUtc).map((p) => [p.type, p.value]));
  const hora = partes.hour === '24' ? '00' : partes.hour!;
  const comoUtc = Date.UTC(
    Number(partes.year),
    Number(partes.month) - 1,
    Number(partes.day),
    Number(hora),
    Number(partes.minute),
    Number(partes.second),
  );
  return comoUtc - instanteUtc.getTime();
}

/**
 * Converte timestamp do Oracle (com ou sem offset) para ISO-8601 UTC com `Z`.
 * Quando vem sem offset (ex.: `"2026-12-05T14:04:12"` ou `"2026-12-05 14:04:12"`), interpreta no fuso
 * cadastrado do tenant (`America/Manaus` por padrão).
 */
export function timestampOracleParaUtc(
  valor: unknown,
  fusoTenant: string = FUSO_PADRAO,
  fallbackAgora: Date = new Date(),
): string {
  if (valor instanceof Date && Number.isFinite(valor.getTime())) {
    return valor.toISOString();
  }
  const s = typeof valor === 'string' ? valor.trim() : '';
  if (!s) return fallbackAgora.toISOString();

  // Já traz offset explícito (Z ou ±HH:MM)
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s);
    return Number.isFinite(d.getTime()) ? d.toISOString() : fallbackAgora.toISOString();
  }

  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(s);
  if (!m) {
    const d = new Date(s);
    return Number.isFinite(d.getTime()) ? d.toISOString() : fallbackAgora.toISOString();
  }
  const ano = Number(m[1]);
  const mes = Number(m[2]) - 1;
  const dia = Number(m[3]);
  const hh = Number(m[4] ?? '0');
  const mm = Number(m[5] ?? '0');
  const ss = Number(m[6] ?? '0');
  const ms = Number((m[7] ?? '0').padEnd(3, '0'));

  const fuso = fusoTenant.trim() || FUSO_PADRAO;
  const chuteUtc = new Date(Date.UTC(ano, mes, dia, hh, mm, ss, ms));
  try {
    const offset1 = offsetFusoEmMs(chuteUtc, fuso);
    const corrigido = new Date(chuteUtc.getTime() - offset1);
    return corrigido.toISOString();
  } catch {
    return chuteUtc.toISOString();
  }
}

/** Converte ISO-8601 UTC para hora local sem offset (`YYYY-MM-DDTHH:mm:ss`) no fuso do tenant (para `Dtpedido`). */
export function utcParaLocalSemOffset(isoUtc: string, fusoTenant: string = FUSO_PADRAO): string {
  const d = new Date(isoUtc);
  if (!Number.isFinite(d.getTime())) return isoUtc.slice(0, 19);
  const fuso = fusoTenant.trim() || FUSO_PADRAO;
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: fuso,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const p = Object.fromEntries(dtf.formatToParts(d).map((x) => [x.type, x.value]));
    const hh = p.hour === '24' ? '00' : p.hour!;
    return `${p.year}-${p.month}-${p.day}T${hh}:${p.minute}:${p.second}`;
  } catch {
    return d.toISOString().slice(0, 19);
  }
}

/** Normaliza recursivamente as chaves de objetos (até 2º nível) para MAIÚSCULAS. */
export function normalizarChavesMaiusculas(valor: unknown, profundidade = 2): unknown {
  if (Array.isArray(valor)) {
    return valor.map((item) => normalizarChavesMaiusculas(item, profundidade));
  }
  if (!valor || typeof valor !== 'object' || profundidade <= 0) {
    return valor;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    out[k.trim().toUpperCase()] = profundidade > 1 ? normalizarChavesMaiusculas(v, profundidade - 1) : v;
  }
  return out;
}

/** Extrai lista de registros normalizados em MAIÚSCULAS (aceita objeto único ou array). */
export function extrairListaRegistrosMaiusculos(corpo: unknown): Record<string, unknown>[] {
  if (Array.isArray(corpo)) {
    return corpo
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x))
      .map((x) => normalizarChavesMaiusculas(x, 2) as Record<string, unknown>);
  }
  if (corpo && typeof corpo === 'object') {
    const norm = normalizarChavesMaiusculas(corpo, 2) as Record<string, unknown>;
    // Alguns clientes embrulham em { Registros: [...] } ou { Dados: [...] }
    if (Array.isArray(norm.REGISTROS)) {
      return extrairListaRegistrosMaiusculos(norm.REGISTROS);
    }
    if (Array.isArray(norm.DADOS)) {
      return extrairListaRegistrosMaiusculos(norm.DADOS);
    }
    return [norm];
  }
  return [];
}

/** Normaliza sigla de unidade para 1..4 letras maiúsculas (RN-CORE-19). */
export function normalizarSiglaUnidade(valor: unknown, padrao = 'UN'): string {
  const letras = String(valor ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
  return letras.length >= 1 ? letras : padrao;
}

/** Mantém apenas dígitos ASCII 0-9. */
export function apenasDigitos(valor: unknown): string {
  return String(valor ?? '').replace(/\D+/g, '');
}

/** Valida EAN 8, 12, 13 ou 14 dígitos; devolve null se inválido. */
export function normalizarEan(valor: unknown): string | null {
  const d = apenasDigitos(valor);
  return /^(\d{8}|\d{12,14})$/.test(d) ? d : null;
}

/** Texto limpo e truncado ou null se vazio. */
export function textoLimpo(valor: unknown, maxLen: number): string | null {
  if (valor === null || valor === undefined) return null;
  const s = String(valor).trim();
  return s ? s.slice(0, maxLen) : null;
}

/** Remove eventual PII (CPF, CNPJ, e-mail, telefone) de mensagens de crítica/retorno antes de persistir. */
export function sanitizarTextoSemPii(texto: string, maxLen = 500): string {
  return texto
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[doc]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[doc]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}-?\d{4}\b/g, '[tel]')
    .trim()
    .slice(0, maxLen);
}
