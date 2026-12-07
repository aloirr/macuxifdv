import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(__dirname, '..', '..');
const ler = (caminho: string) => readFileSync(join(RAIZ, caminho), 'utf8');

describe('FDV-2D: casca única AppShell/CascaBko e aposentadoria da MolduraPlataforma e telas duplicadas', () => {
  it('MolduraPlataforma e telas duplicadas foram removidas e app/config/layout.tsx delega ao AppShell modoPlataforma', () => {
    expect(existsSync(join(RAIZ, 'components/portal/moldura-plataforma.tsx'))).toBe(false);
    expect(existsSync(join(RAIZ, 'components/portal/tela-licencas-portal.tsx'))).toBe(false);
    expect(existsSync(join(RAIZ, 'components/portal/integracao-portal.tsx'))).toBe(false);
    expect(existsSync(join(RAIZ, 'components/portal/aba-empresa.tsx'))).toBe(false);
    expect(existsSync(join(RAIZ, 'components/portal/tela-empresa-plataforma.tsx'))).toBe(false);

    const layout = ler('app/config/layout.tsx');
    expect(layout).toContain('Plataforma — Macuxi FDV');
    expect(layout).toContain('<AppShell modoPlataforma>');

    const casca = ler('components/casca-bko.tsx');
    expect(casca).toContain('<CabecalhoBko');
    expect(casca).toContain('<TrilhaBko niveis={trilha} />');
    expect(casca).toContain('<RodapeLegalDasPaginas comBaixarApp />');
    expect(casca).toContain('<GavetaMenuMovel');
    expect(casca).toContain('has-[footer]:pb-0');
    expect(casca).toContain('seletorEmpresa');
    expect(casca).toContain('selo');
  });

  it('Empresas, Comunicados e Frases da carga colocam a ação principal no RodapeFixo e não duplicam MolduraPlataforma', () => {
    const empresas = ler('components/portal/tela-empresas.tsx');
    expect(empresas).toContain('<RodapeFixo>');
    expect(empresas).toContain('data-testid="empresas.busca"');
    expect(empresas).toContain('table-auto');
    expect(empresas).not.toContain('MolduraPlataforma');
    expect(empresas).not.toContain('actions={');

    const comunicados = ler('components/portal/tela-comunicados.tsx');
    expect(comunicados).toContain('<RodapeFixo>');
    expect(comunicados).not.toContain('MolduraPlataforma');
    expect(comunicados).not.toContain('actions={');

    const frases = ler('components/portal/tela-frases-carga.tsx');
    expect(frases).toContain('<RodapeFixo>');
    expect(frases).not.toContain('MolduraPlataforma');
    expect(frases).not.toContain('actions={');
  });

  it('/config e /config/inicio redirecionam para a entrada única /bko', () => {
    const raiz = ler('app/config/page.tsx');
    expect(raiz).toContain('redirect(INICIO_DO_BKO)');
    const inicio = ler('app/config/inicio/page.tsx');
    expect(inicio).toContain('redirect(INICIO_DO_BKO)');
  });
});
