/**
 * T-0209 (ADR 0078 D4): a abertura do app apaga a chave antiga do código da empresa e a sessão aberta continua valendo.
 */
import { describe, expect, it } from 'vitest';

import { CHAVE_SESSAO_GUARDADA } from './aparelho-bloqueado';
import { apagarChaveLegadaDoCodigo, CHAVE_LEGADA_CODIGO_EMPRESA } from './codigo-empresa-legado';

function disco(inicial: Record<string, string>) {
  const dados = new Map(Object.entries(inicial));
  return { dados, remover: async (k: string) => void dados.delete(k) };
}

describe('apagarChaveLegadaDoCodigo', () => {
  it('apaga só a chave do código; a sessão guardada, o aparelho e as configurações ficam', async () => {
    const d = disco({
      [CHAVE_LEGADA_CODIGO_EMPRESA]: JSON.stringify('AM4821'),
      [CHAVE_SESSAO_GUARDADA]: JSON.stringify({ user: { id: 'u1' }, tenant: { id: 't1', codigo: 'AM4821' }, modo: 'v1' }),
      'fv:dispositivo': JSON.stringify('d1'),
      'fv:settings': JSON.stringify({}),
    });
    await apagarChaveLegadaDoCodigo(d.remover);
    expect([...d.dados.keys()].sort()).toEqual(['fv:dispositivo', CHAVE_SESSAO_GUARDADA, 'fv:settings'].sort());
    // a sessão aberta segue igual (inclusive o tenant.codigo da resposta, que não é tela de entrada)
    expect(JSON.parse(d.dados.get(CHAVE_SESSAO_GUARDADA) ?? 'null')).toMatchObject({ tenant: { id: 't1' }, modo: 'v1' });
  });

  it('sem a chave (aparelho novo) não faz nada', async () => {
    const d = disco({ [CHAVE_SESSAO_GUARDADA]: '{}' });
    await apagarChaveLegadaDoCodigo(d.remover);
    expect([...d.dados.keys()]).toEqual([CHAVE_SESSAO_GUARDADA]);
  });

  it('falha do disco não derruba a abertura', async () => {
    await expect(apagarChaveLegadaDoCodigo(async () => Promise.reject(new Error('disco')))).resolves.toBeUndefined();
  });
});
