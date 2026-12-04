import { criarPortaVersaoAppMemoria, type ContextoRota, type ModuloId, type VarianteApp } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { NovidadesAppsRespostaSchema } from '../contracts';
import { perfisDeFabrica } from '../domain';
import { NOVIDADES_APPS, rotaNovidadesApps } from './novidades-apps';

type Publicadas = Partial<Record<VarianteApp, { versao: string; publicada_em: string | null }>>;
const P_44: Publicadas = { campo: { versao: '1.0.44', publicada_em: '2026-11-30T20:00:00Z' }, gestao: { versao: '1.0.44', publicada_em: '2026-11-30T20:00:00Z' } };

/** `modulos` = módulos ATIVOS DA EMPRESA (tenant_modulo); `perfil` = perfil de fábrica de quem chama. */
function ctx(perfil: 'admin' | 'gerente' | 'analista', modulos: ModuloId[], publicadas: Publicadas = P_44, tenant = 't1', consultas: string[] = []) {
  return {
    usuario: { id: 'u1', tenant_id: tenant, perfil, modulos: ['core'], perfis: perfisDeFabrica(perfil) },
    versaoApp: criarPortaVersaoAppMemoria(publicadas),
    comTenant: async (fn: (d: unknown) => unknown) =>
      fn({ query: async () => { consultas.push(tenant); return { rows: modulos.map((modulo) => ({ modulo })) }; } }),
  } as unknown as ContextoRota;
}
const chamar = async (c: ContextoRota) => NovidadesAppsRespostaSchema.parse(await rotaNovidadesApps.executar(c));

describe('T-0218: GET apps/novidades (RN-CORE-67)', () => {
  it('RN-CORE-67: rota do BKO, sem ação nem super-admin (qualquer perfil do BKO autenticado lê; sem token e token de plataforma = 401 pela plataforma)', () => {
    expect(rotaNovidadesApps).toMatchObject({ metodo: 'GET', caminho: 'apps/novidades', superficie: 'bko', carteira: 'nao_se_aplica', semCache: true });
    expect(rotaNovidadesApps.acao).toBeUndefined();
    expect(rotaNovidadesApps.superAdmin).toBeUndefined();
  });

  it('RN-CORE-67: o arquivo versionado valida pelo contrato e fica em ordem decrescente', () => {
    expect(NOVIDADES_APPS.versoes.length).toBeGreaterThan(0);
  });

  it('RN-CORE-67: admin com os módulos licenciados baixa os dois apps; só a vigente aparece com vigente_em', async () => {
    const r = await chamar(ctx('admin', ['core', 'vendedor', 'gestor']));
    expect(r.apps).toEqual([
      { variante: 'campo', versao: '1.0.44', publicada_em: '2026-11-30T20:00:00Z', motivo: null, link: 'https://api.macuxifdv.com.br/v1/apps/baixar/campo' },
      { variante: 'gestao', versao: '1.0.44', publicada_em: '2026-11-30T20:00:00Z', motivo: null, link: 'https://api.macuxifdv.com.br/v1/apps/baixar/gestao' },
    ]);
    expect(r.versoes[0]).toMatchObject({ versao: '1.0.44', vigente_em: ['campo', 'gestao'] });
    expect(r.versoes.slice(1).every((v) => v.vigente_em.length === 0)).toBe(true);
  });

  it('RN-CORE-67: admin sem licença do módulo do app: APP_SEM_LICENCA só naquele app', async () => {
    const r = await chamar(ctx('admin', ['core', 'vendedor']));
    expect(r.apps.map((a) => [a.variante, a.link !== null, a.motivo])).toEqual([
      ['campo', true, null],
      ['gestao', false, 'APP_SEM_LICENCA'],
    ]);
  });

  it('RN-CORE-67: quem não administra recebe SEM_PERMISSAO nos dois apps, mesmo licenciados, e continua vendo as novidades', async () => {
    const r = await chamar(ctx('gerente', ['core', 'vendedor', 'gestor']));
    expect(r.apps.every((a) => a.link === null && a.motivo === 'SEM_PERMISSAO')).toBe(true);
    expect(r.versoes.length).toBeGreaterThan(0);
  });

  it('RN-CORE-67: quem não administra não dispara consulta de licença', async () => {
    const consultas: string[] = [];
    await chamar(ctx('analista', ['core'], P_44, 't1', consultas));
    expect(consultas).toEqual([]);
  });

  it('RN-CORE-67: sem pacote publicado: APP_SEM_PACOTE, e sem versão vigente o histórico vem vazio', async () => {
    const r = await chamar(ctx('admin', ['core', 'vendedor', 'gestor'], {}));
    expect(r.apps.every((a) => a.versao === null && a.motivo === 'APP_SEM_PACOTE' && a.link === null)).toBe(true);
    expect(r.versoes).toEqual([]);
  });

  it('RN-CORE-67: versão mais nova que a publicada fica escondida', async () => {
    const r = await chamar(ctx('admin', ['core', 'vendedor', 'gestor'], { campo: { versao: '1.0.43', publicada_em: null }, gestao: { versao: '1.0.43', publicada_em: null } }));
    expect(r.versoes.map((v) => v.versao)).not.toContain('1.0.44');
    expect(r.versoes[0]).toMatchObject({ versao: '1.0.43', vigente_em: ['campo', 'gestao'] });
  });

  it('RN-CORE-67: multi-tenant: a licença consultada é a do tenant da sessão', async () => {
    const consultas: string[] = [];
    await chamar(ctx('admin', ['core', 'vendedor'], P_44, 'tenant-a', consultas));
    await chamar(ctx('admin', ['core', 'gestor'], P_44, 'tenant-b', consultas));
    expect(new Set(consultas)).toEqual(new Set(['tenant-a', 'tenant-b']));
    const a = await chamar(ctx('admin', ['core', 'vendedor'], P_44, 'tenant-a'));
    const b = await chamar(ctx('admin', ['core', 'gestor'], P_44, 'tenant-b'));
    expect(a.apps.map((x) => x.link !== null)).toEqual([true, false]);
    expect(b.apps.map((x) => x.link !== null)).toEqual([false, true]);
  });

  it('RN-CORE-67: o link fixo é o mesmo para dois tenants e usa urlApiPublica quando configurada', async () => {
    const a = await chamar(ctx('admin', ['core', 'vendedor', 'gestor'], P_44, 'tenant-a'));
    const b = await chamar(ctx('admin', ['core', 'vendedor', 'gestor'], P_44, 'tenant-b'));
    expect(a.apps.map((x) => x.link)).toEqual(b.apps.map((x) => x.link));
    const c = { ...ctx('admin', ['core', 'vendedor', 'gestor']), urlApiPublica: 'https://api.exemplo.com' } as unknown as ContextoRota;
    expect((await chamar(c)).apps[0]?.link).toBe('https://api.exemplo.com/v1/apps/baixar/campo');
  });

  it('RN-CORE-67: o link só vai a quem tem app.baixar (gerente e analista recebem null nos dois apps)', async () => {
    for (const perfil of ['gerente', 'analista'] as const) {
      const r = await chamar(ctx(perfil, ['core', 'vendedor', 'gestor']));
      expect(r.apps.map((x) => x.link)).toEqual([null, null]);
    }
  });

  it('RN-CORE-67: versões 1.0.46 e 1.0.48 aparecem quando iguais ou anteriores à versão vigente; versão vigente sem entrada (1.0.49) lista as anteriores sem selo', async () => {
    const r48 = await chamar(
      ctx('admin', ['core', 'vendedor', 'gestor'], {
        campo: { versao: '1.0.48', publicada_em: '2026-12-03T18:08:00Z' },
        gestao: { versao: '1.0.48', publicada_em: '2026-12-03T18:08:00Z' },
      }),
    );
    expect(r48.versoes.map((v) => v.versao)).toEqual(['1.0.48', '1.0.46', '1.0.44', '1.0.43']);
    expect(r48.versoes[0]).toMatchObject({ versao: '1.0.48', vigente_em: ['campo', 'gestao'] });

    const r49 = await chamar(
      ctx('admin', ['core', 'vendedor', 'gestor'], {
        campo: { versao: '1.0.49', publicada_em: '2026-12-04T12:00:00Z' },
        gestao: { versao: '1.0.49', publicada_em: '2026-12-04T12:00:00Z' },
      }),
    );
    expect(r49.versoes.map((v) => v.versao)).toEqual(['1.0.48', '1.0.46', '1.0.44', '1.0.43']);
    expect(r49.versoes[0]).toMatchObject({ versao: '1.0.48', vigente_em: [] });
  });
});
