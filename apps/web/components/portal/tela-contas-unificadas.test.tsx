import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PainelContasUnificadasResposta } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';

import { ConteudoContasUnificadas } from './tela-contas-unificadas';
import { ajustarModulosFdvPorPerfil, resumoErpConta, resumoFdvSemDuplicacao } from '@/lib/portal-contas';

const DADOS_MOCK: PainelContasUnificadasResposta = {
  empresas: [
    {
      nome: 'Thathyany Distribuidora',
      slug_subdominio: 'thathyany',
      modulos_erp: ['cadastros', 'pedido'],
      modulos_fdv: ['catalogo', 'vendedor', 'promotor'],
    },
  ],
  contas: [
    {
      email: 'alexandre.guerreiro@thathyany.macuxifdv.com.br',
      nome: 'Alexandre Guerreiro',
      empresa_nome: 'Thathyany Distribuidora',
      slug_subdominio: 'thathyany',
      erp_ativo: true,
      erp_perfil: 'admin',
      erp_modulos: ['cadastros', 'pedido'],
      fdv_ativo: true,
      fdv_perfil: 'vendedor',
      fdv_modulos: ['vendedor', 'catalogo'],
      email_corporativo_ativo: true,
      mail_conta_id: '00000000-0000-0000-0000-000000000001',
      mail_totp_status: 'ativo',
      mail_cargo: 'Diretor Comercial',
      mail_email_secundario: null,
      ativa: true,
    },
  ],
};

function renderSsr(ui: React.ReactElement): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('Plataforma › Contas (FDV — Paridade 1:1 com ERP)', () => {
  it('formata célula FDV sem palavra duplicada entre perfil e módulo', () => {
    const resumo = resumoFdvSemDuplicacao(DADOS_MOCK.contas[0]!);
    expect(resumo).toBe('Vendedor · Catálogo');
    expect(resumo).not.toContain('Vendedor · Vendedor');
    expect(resumoErpConta(DADOS_MOCK.contas[0]!)).toBe('Cadastros · Pedidos');
  });

  it('remove módulo vendedor quando perfil FDV muda para promotor (RN-PRO-01)', () => {
    expect(ajustarModulosFdvPorPerfil('promotor', ['catalogo', 'vendedor', 'promotor'])).toEqual([
      'catalogo',
      'promotor',
    ]);
  });

  it('renderiza grade 12 colunas MENOS É MAIS, tabela densa sem código da empresa e sem marcas de terceiros', () => {
    const html = renderSsr(<ConteudoContasUnificadas dados={DADOS_MOCK} />);

    expect(html).toContain('Contas');
    expect(html).toContain('min-[641px]:grid-cols-12');
    expect(html).toContain('min-[641px]:col-span-4');
    expect(html).toContain('min-[641px]:col-span-3');
    expect(html).toContain('min-[641px]:col-span-2');
    expect(html).toContain('alexandre.guerreiro@thathyany.macuxifdv.com.br');
    expect(html).toContain('Thathyany Distribuidora');
    expect(html).toContain('Vendedor · Catálogo');
    expect(html).toContain('Cadastros · Pedidos');
    expect(html).not.toMatch(/código da empresa/i);
    expect(html).not.toMatch(/resend|cloudflare/i);
  });

  it('cumpre regras de Popup sobre a origem (F13, folha <= 640px Azul noite + ← Voltar 44px, barra única rodapé, RN-PRO-01 e RN-CORE-33)', () => {
    const fonte = readFileSync(fileURLToPath(new URL('./tela-contas-unificadas.tsx', import.meta.url)), 'utf8');
    expect(fonte).toContain('← Voltar');
    expect(fonte).toContain('h-11');
    expect(fonte).toContain('bg-faixa');
    expect(fonte).toContain('min-[641px]:bg-surface');
    expect(fonte).toContain('min-[641px]:items-center min-[641px]:p-6');
    expect(fonte).toContain('min-[641px]:h-auto');
    expect(fonte).toContain('min-[641px]:hidden');
    expect(fonte).toContain("e.key === 'Escape'");
    expect(fonte).toContain('gatilhoRef.current');
    expect(fonte).toContain('modalRef.current?.focus');
    expect(fonte).toContain('alvoDoTab(');
    expect(fonte).toContain('RN-PRO-01');
    expect(fonte).toContain('RN-CORE-33');
    expect(fonte).not.toMatch(/\(RN-(?:PRO-01|CORE-33)\)\./);
    expect(fonte).toContain('max-[641px]:[&_button]:min-h-11');
    expect(fonte).toContain('Inativar conta');
    expect(fonte).not.toMatch(/Código da empresa|Resend|Cloudflare/);
  });
});
