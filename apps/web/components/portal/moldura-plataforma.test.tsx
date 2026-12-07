import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(__dirname, '..', '..');
const ler = (caminho: string) => readFileSync(join(RAIZ, caminho), 'utf8');

describe('T-0234: paridade da casca /config do superadmin com CascaBko e Macuxi ERP', () => {
  it('MolduraPlataforma usa CabecalhoBko, TrilhaBko, RodapeLegalDasPaginas, GavetaMenuMovel e MenuUsuario soPerfil', () => {
    const fonte = ler('components/portal/moldura-plataforma.tsx');
    expect(fonte).toContain('<CabecalhoBko');
    expect(fonte).toContain('<TrilhaBko niveis={trilha} />');
    expect(fonte).toContain('<RodapeLegalDasPaginas comBaixarApp />');
    expect(fonte).toContain('<GavetaMenuMovel');
    expect(fonte).toContain('soPerfil');
    expect(fonte).toContain('has-[footer]:pb-0');
    expect(fonte).not.toContain('rounded-xl bg-ink');
  });

  it('Empresas, Comunicados e Frases da carga colocam a ação principal no RodapeFixo (Botões sempre embaixo e juntos)', () => {
    const empresas = ler('components/portal/tela-empresas.tsx');
    expect(empresas).toContain('<RodapeFixo>');
    expect(empresas).toContain('data-testid="empresas.busca"');
    expect(empresas).toContain('table-auto');
    expect(empresas).not.toContain('actions={');

    const comunicados = ler('components/portal/tela-comunicados.tsx');
    expect(comunicados).toContain('<RodapeFixo>');
    expect(comunicados).not.toContain('actions={');

    const frases = ler('components/portal/tela-frases-carga.tsx');
    expect(frases).toContain('<RodapeFixo>');
    expect(frases).not.toContain('actions={');
  });

  it('app/config/layout.tsx usa "Plataforma — Macuxi FDV" em vez de "Portal de implantação"', () => {
    const layout = ler('app/config/layout.tsx');
    expect(layout).toContain('Plataforma — Macuxi FDV');
    expect(layout).not.toContain("default: 'Portal de implantação'");
  });

  it('MolduraPlataforma exibe item Início (/config/inicio) no topo do menu e TelaInicioPortal exibe logo oficial positiva + "Seja bem vindo!"', () => {
    const moldura = ler('components/portal/moldura-plataforma.tsx');
    expect(moldura).toContain('<ItemDoMenu item={ITEM_MENU_INICIO}');
    const inicio = ler('components/portal/tela-inicio-portal.tsx');
    expect(inicio).toContain('SRC_LOGO_POSITIVO_HORIZONTAL');
    expect(inicio).toContain('alt="Macuxi Força de Vendas"');
    expect(inicio).toContain('Seja bem vindo!');
    const rota = ler('app/config/inicio/page.tsx');
    expect(rota).toContain('<TelaInicioPortal />');
  });
});
