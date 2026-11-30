import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cifrarChave, decifrarChave, lerSegredosCifra } from './chave-cifra';

const seg = () => randomBytes(32).toString('base64');
const TENANT = '11111111-1111-4111-8111-111111111111';
const OUTRO = '22222222-2222-4222-8222-222222222222';
const CRED = '33333333-3333-4333-8333-333333333333';
const CHAVE = 'mxc_chave-ficticia-so-de-teste-0123456789abcdef';

describe('RN-INT-23: cifra da chave de API (AES-256-GCM, ADR 0080)', () => {
  it('RN-INT-23: cifra e decifra de volta com o nonce de 12 bytes e a versão maior', () => {
    const s = lerSegredosCifra(`1:${seg()},2:${seg()}`)!;
    const c = cifrarChave(s, TENANT, CRED, CHAVE);
    expect(c.versao).toBe(2);
    expect(c.nonce).toHaveLength(12);
    expect(c.cifrada.toString('utf8')).not.toContain(CHAVE);
    expect(decifrarChave(s, TENANT, CRED, c)).toBe(CHAVE);
  });

  it('RN-INT-23: nunca reaproveita o nonce entre registros', () => {
    const s = lerSegredosCifra(`1:${seg()}`)!;
    expect(cifrarChave(s, TENANT, CRED, CHAVE).nonce.equals(cifrarChave(s, TENANT, CRED, CHAVE).nonce)).toBe(false);
  });

  it('RN-INT-23: a AAD trocada (outro tenant ou outra credencial) não abre a cifra', () => {
    const s = lerSegredosCifra(`1:${seg()}`)!;
    const c = cifrarChave(s, TENANT, CRED, CHAVE);
    expect(decifrarChave(s, OUTRO, CRED, c)).toBeNull();
    expect(decifrarChave(s, TENANT, OUTRO, c)).toBeNull();
  });

  it('RN-INT-23: texto alterado, segredo errado e versão ausente não abrem', () => {
    const s = lerSegredosCifra(`1:${seg()}`)!;
    const c = cifrarChave(s, TENANT, CRED, CHAVE);
    const adulterada = Buffer.from(c.cifrada);
    adulterada[0] = (adulterada[0] as number) ^ 1;
    expect(decifrarChave(s, TENANT, CRED, { ...c, cifrada: adulterada })).toBeNull();
    expect(decifrarChave(lerSegredosCifra(`1:${seg()}`)!, TENANT, CRED, c)).toBeNull();
    expect(decifrarChave(lerSegredosCifra(`2:${seg()}`)!, TENANT, CRED, c)).toBeNull();
  });

  it('RN-INT-23: na rotação, a versão antiga ainda decifra o que cifrou', () => {
    const k1 = seg();
    const velha = cifrarChave(lerSegredosCifra(`1:${k1}`)!, TENANT, CRED, CHAVE);
    expect(decifrarChave(lerSegredosCifra(`2:${seg()},1:${k1}`)!, TENANT, CRED, velha)).toBe(CHAVE);
  });

  it('RN-INT-23: segredo ausente, vazio ou inválido (formato, tamanho, versão repetida) vira null', () => {
    expect(lerSegredosCifra(undefined)).toBeNull();
    expect(lerSegredosCifra('  ')).toBeNull();
    expect(lerSegredosCifra(seg())).toBeNull();
    expect(lerSegredosCifra(`1:${randomBytes(16).toString('base64')}`)).toBeNull();
    expect(lerSegredosCifra(`0:${seg()}`)).toBeNull();
    expect(lerSegredosCifra(`1:${seg()},1:${seg()}`)).toBeNull();
    expect(lerSegredosCifra(`1:${seg()},lixo`)).toBeNull();
  });
});
