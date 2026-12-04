import { describe, expect, it } from 'vitest';
import {
  hmacSha256Bytes,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
  timingSafeEqualBytes,
  utf8Bytes,
} from './sha256';

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function repetirByte(valor: number, tamanho: number): Uint8Array {
  return new Uint8Array(tamanho).fill(valor);
}

describe('SHA-256 puro da plataforma (vetores do NIST; RN-INT-02 e RN-CORE-77)', () => {
  it('RN-INT-02: string vazia', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('RN-INT-02: "abc"', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('RN-INT-02: mensagem de 448 bits (padding em dois blocos)', () => {
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });
  it('RN-INT-02: UTF-8 e mensagem longa (1.000 "a")', () => {
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
    expect(sha256Hex('Café ☕')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('RN-INT-02: UTF-8 de vários bytes (acentos, símbolo e emoji) (vetores fixos)', () => {
    const vetores: Array<[string, string]> = [
      ['Café ☕', '0c3eecb944c2e450fd5306f55518b2c6bc0bd710732cf11c2baf282f95d594d4'],
      ['ação — título «ç»', '684da7be49ba132f28d760c325c8c6b3a9f5422de13ce19bf6ce336705194034'],
      ['日本語 🚀', '2eda23e777ab3214a7e7354613ac6cbf775d6b41f985949a21cec88e78124d20'],
    ];
    for (const [t, esperado] of vetores) expect(sha256Hex(t)).toBe(esperado);
  });

  it('RN-INT-02: sha256Bytes retorna 32 bytes coerentes com sha256Hex e aceita bytes crus arbitrários', () => {
    const vazio = sha256Bytes(new Uint8Array(0));
    expect(vazio).toBeInstanceOf(Uint8Array);
    expect(vazio).toHaveLength(32);
    expect(hex(vazio)).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

    const abc = sha256Bytes(utf8Bytes('abc'));
    expect(hex(abc)).toBe(sha256Hex('abc'));

    // Bytes crus não-UTF-8 (0x00, 0xff)
    const crus = sha256Bytes(new Uint8Array([0x00, 0xff]));
    expect(crus).toHaveLength(32);
    expect(hex(crus)).toBe('06eb7d6a69ee19e5fbdf749018d3d2abfa04bcbd1365db312eb86dc7169389b8');
  });
});

describe('HMAC-SHA256 puro e comparação em tempo constante (RFC 4231; RN-INT-30)', () => {
  it('RN-INT-30: vetores oficiais RFC 4231 (casos 1, 2, 3, 4, 6 e 7)', () => {
    // Caso 1: chave 20 bytes 0x0b, dado "Hi There"
    expect(hex(hmacSha256Bytes(repetirByte(0x0b, 20), utf8Bytes('Hi There')))).toBe(
      'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    );

    // Caso 2: chave "Jefe", dado "what do ya want for nothing?"
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    expect(hex(hmacSha256Bytes(utf8Bytes('Jefe'), utf8Bytes('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );

    // Caso 3: chave 20 bytes 0xaa, dado 50 bytes 0xdd
    expect(hex(hmacSha256Bytes(repetirByte(0xaa, 20), repetirByte(0xdd, 50)))).toBe(
      '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe',
    );

    // Caso 4: chave 0x0102...0x19 (25 bytes), dado 50 bytes 0xcd
    const chaveCaso4 = Uint8Array.from({ length: 25 }, (_, i) => i + 1);
    expect(hex(hmacSha256Bytes(chaveCaso4, repetirByte(0xcd, 50)))).toBe(
      '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b',
    );

    // Caso 6: chave maior que o bloco (131 bytes 0xaa) — exige SHA-256 prévio da chave
    expect(
      hex(
        hmacSha256Bytes(
          repetirByte(0xaa, 131),
          utf8Bytes('Test Using Larger Than Block-Size Key - Hash Key First'),
        ),
      ),
    ).toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54');

    // Caso 7: chave (131 bytes 0xaa) e mensagem maiores que o bloco
    expect(
      hex(
        hmacSha256Bytes(
          repetirByte(0xaa, 131),
          utf8Bytes(
            'This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.',
          ),
        ),
      ),
    ).toBe('9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2');
  });

  it('RN-INT-30: timingSafeEqualBytes compara buffers idênticos, diferenças de 1 bit e tamanhos distintos', () => {
    const base = new Uint8Array([0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]);
    const copia = new Uint8Array(base);
    expect(timingSafeEqualBytes(base, copia)).toBe(true);
    expect(timingSafeEqualBytes(new Uint8Array(0), new Uint8Array(0))).toBe(true);

    // Diferença de 1 bit no primeiro, meio e último byte
    const diffInicio = new Uint8Array(base);
    diffInicio[0] = base[0]! ^ 0x01;
    expect(timingSafeEqualBytes(base, diffInicio)).toBe(false);

    const diffMeio = new Uint8Array(base);
    diffMeio[3] = base[3]! ^ 0x80;
    expect(timingSafeEqualBytes(base, diffMeio)).toBe(false);

    const diffFim = new Uint8Array(base);
    diffFim[7] = base[7]! ^ 0x01;
    expect(timingSafeEqualBytes(base, diffFim)).toBe(false);

    // Tamanhos diferentes
    expect(timingSafeEqualBytes(base, base.slice(0, 7))).toBe(false);
    expect(timingSafeEqualBytes(base, new Uint8Array(0))).toBe(false);
  });
});
