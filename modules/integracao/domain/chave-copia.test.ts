import { describe, expect, it } from 'vitest';
import { avaliarCopiaChave, chaveCopiavel, MSG_CHAVE_NAO_COPIAVEL } from './chave-copia';

const base = { papel: 'atual' as const, revogada_em: null, tem_cifra: true };

describe('RN-INT-23: cópia da chave de API no portal', () => {
  it('RN-INT-23: a credencial atual, não revogada e com cifra pode ser copiada', () => {
    expect(avaliarCopiaChave(base)).toEqual({ ok: true });
    expect(chaveCopiavel(base)).toBe(true);
  });

  it('RN-INT-23: chave sem cifra (anterior à v1.0.44 ou gerada sem o segredo) não é copiável e a mensagem diz o que fazer', () => {
    expect(avaliarCopiaChave({ ...base, tem_cifra: false })).toEqual({ ok: false, codigo: 'chave_nao_copiavel', mensagem: MSG_CHAVE_NAO_COPIAVEL });
    expect(MSG_CHAVE_NAO_COPIAVEL).toContain('Gere uma vez para poder copiar depois');
  });

  it('RN-INT-23: a anterior (em convivência), a revogada e a ausente não são copiáveis', () => {
    expect(avaliarCopiaChave({ ...base, papel: 'anterior' }).ok).toBe(false);
    expect(avaliarCopiaChave({ ...base, revogada_em: '2026-11-30T10:00:00.000Z' }).ok).toBe(false);
    expect(avaliarCopiaChave(null).ok).toBe(false);
    expect(chaveCopiavel(null)).toBe(false);
  });
});
