import { describe, expect, it } from 'vitest';
import type { EntradaNovidadeApp } from '../contracts';
import { divisaoDasVersoes, lancamentosDeApps, maiorVigente, motivoDoApp, versoesVisiveis } from './novidades-apps';

const e = (versao: string, extra: Partial<EntradaNovidadeApp> = {}): EntradaNovidadeApp => ({ versao, data: '2026-11-30', apps: ['campo', 'gestao'], novidades: [], correcoes: [], ...extra });
const ARQ = [e('1.0.46'), e('1.0.44', { destaque: { titulo: 'Entrar só com e-mail', texto: 'Sem o código da empresa.' } }), e('1.0.43')];

describe('RN-CORE-67: motivo de o app não ser baixável', () => {
  it('RN-CORE-67: sem a ação app.baixar o motivo é SEM_PERMISSAO, antes de licença e pacote', () => {
    expect(motivoDoApp({ podeBaixar: false, licenciado: false, versao: null })).toBe('SEM_PERMISSAO');
  });
  it('RN-CORE-67: admin sem licença do módulo do app: APP_SEM_LICENCA, antes de pacote', () => {
    expect(motivoDoApp({ podeBaixar: true, licenciado: false, versao: null })).toBe('APP_SEM_LICENCA');
  });
  it('RN-CORE-67: admin licenciado sem pacote publicado: APP_SEM_PACOTE', () => {
    expect(motivoDoApp({ podeBaixar: true, licenciado: true, versao: null })).toBe('APP_SEM_PACOTE');
  });
  it('RN-CORE-67: admin licenciado com pacote: sem motivo (baixável)', () => {
    expect(motivoDoApp({ podeBaixar: true, licenciado: true, versao: '1.0.44' })).toBeNull();
  });
});

describe('RN-CORE-67: versões visíveis', () => {
  it('RN-CORE-67: esconde a versão mais nova que a maior publicada e marca só a vigente como vigente_em', () => {
    const r = versoesVisiveis(ARQ, { campo: '1.0.44', gestao: '1.0.43' });
    expect(r.map((v) => v.versao)).toEqual(['1.0.44', '1.0.43']);
    expect(r[0]!.vigente_em).toEqual(['campo']);
    expect(r[1]!.vigente_em).toEqual(['gestao']);
  });
  it('RN-CORE-67: anterior à vigente é só leitura (vigente_em vazio)', () => {
    const r = versoesVisiveis(ARQ, { campo: '1.0.44', gestao: '1.0.44' });
    expect(r.find((v) => v.versao === '1.0.43')!.vigente_em).toEqual([]);
    expect(r[0]!.vigente_em).toEqual(['campo', 'gestao']);
  });
  it('RN-CORE-67: sem nenhuma vigente a lista volta vazia (falha fechada)', () => {
    expect(versoesVisiveis(ARQ, { campo: null, gestao: null })).toEqual([]);
    expect(versoesVisiveis(ARQ, {})).toEqual([]);
  });
  it('RN-CORE-67: vigente sem entrada no arquivo não quebra e as notas existentes aparecem', () => {
    const r = versoesVisiveis(ARQ, { campo: '1.0.45', gestao: '1.0.45' });
    expect(r.map((v) => v.versao)).toEqual(['1.0.44', '1.0.43']);
    expect(r.every((v) => v.vigente_em.length === 0)).toBe(true);
  });
});

describe('RN-CORE-67: lançamentos para o sino (T-0217)', () => {
  it('RN-CORE-67: id estável apps.lancamento.<versao>, só o que está publicado, mais nova primeiro', () => {
    const r = lancamentosDeApps(ARQ, { campo: '1.0.44', gestao: '1.0.44' });
    expect(r).toEqual([
      { id: 'apps.lancamento.1.0.44', versao: '1.0.44', data: '2026-11-30', apps: ['campo', 'gestao'], titulo: 'Entrar só com e-mail', texto: 'Sem o código da empresa.', caminho: '/apps' },
      { id: 'apps.lancamento.1.0.43', versao: '1.0.43', data: '2026-11-30', apps: ['campo', 'gestao'], titulo: 'Apps Macuxi 1.0.43', texto: null, caminho: '/apps' },
    ]);
  });
  it('RN-CORE-67: sem versão publicada não há lançamento', () => {
    expect(lancamentosDeApps(ARQ, {})).toEqual([]);
  });
});

describe('RN-CORE-67: destaque da maior vigente e versões anteriores', () => {
  const arq = [e('1.0.44'), e('1.0.43')];
  it('RN-CORE-67: maior vigente entre os apps; sem pacote, null', () => {
    expect(maiorVigente({ campo: '1.0.9', gestao: '1.0.45' })).toBe('1.0.45');
    expect(maiorVigente({ campo: null })).toBeNull();
  });
  it('RN-CORE-67: vigente 1.0.45 sem entrada no arquivo: sem destaque de notas e a 1.0.44 fica em anteriores', () => {
    const d = divisaoDasVersoes(arq, '1.0.45');
    expect(d.atual).toBeNull();
    expect(d.anteriores.map((v) => v.versao)).toEqual(['1.0.44', '1.0.43']);
  });
  it('RN-CORE-67: vigente com entrada: ela é o destaque e só as menores são anteriores', () => {
    const d = divisaoDasVersoes(arq, '1.0.44');
    expect(d.atual?.versao).toBe('1.0.44');
    expect(d.anteriores.map((v) => v.versao)).toEqual(['1.0.43']);
  });
});
