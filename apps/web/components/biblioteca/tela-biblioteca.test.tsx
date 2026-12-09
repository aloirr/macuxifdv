import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BibliotecaManualResumo } from '@macuxi/platform-sdk';
import { TelaBiblioteca } from './tela-biblioteca';
import { TelaEntrarBiblioteca } from './tela-entrar-biblioteca';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const MANUAIS_EXEMPLO: BibliotecaManualResumo[] = [
  {
    id: '1',
    slug: 'email-primeiros-passos',
    grupo: 'sistemas',
    categoria: 'E-mail',
    titulo: 'Primeiros passos no Webmail',
    resumo: 'Como acessar sua caixa corporativa com o e-mail da empresa.',
    ordem: 10,
  },
  {
    id: '2',
    slug: 'fdv-pedidos-campo',
    grupo: 'sistemas',
    categoria: 'FDV',
    titulo: 'Criar e acompanhar pedidos no Campo',
    resumo: 'Passo a passo do pedido no celular mesmo sem internet.',
    ordem: 20,
  },
  {
    id: '3',
    slug: 'tecnico-troca-vm',
    grupo: 'tecnico',
    categoria: 'Técnico',
    titulo: 'Troca de VM',
    resumo: 'Migração offline de servidor com restauro de cofres cifrados.',
    ordem: 60,
  },
];

describe('T-0251: TelaEntrarBiblioteca (/entrar)', () => {
  it('renderiza faixa Azul noite 100 px com Assinatura C negativa, sem Código da empresa e com rodapé único', () => {
    const html = renderToStaticMarkup(<TelaEntrarBiblioteca />);
    expect(html).toContain('h-[100px]');
    expect(html).toContain('bg-accent');
    expect(html).toContain('/marca/macuxi-logo-empilhado-negativo.svg');
    expect(html).toContain('E-mail');
    expect(html).toContain('Senha');
    expect(html).toContain('Mostrar');
    expect(html).toContain('min-h-11');
    expect(html).toContain('Entrar');
    expect(html).toContain('Esqueci a senha');
    expect(html).not.toContain('Código da empresa');
    expect(html).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS/i);
  });
});

describe('T-0251: TelaBiblioteca (/biblioteca) — RN-BIB-02, MENOS É MAIS e Popup F13', () => {
  it('vendedor (pode_tecnico=false) vê SISTEMAS em ordem alfabética, sem TÉCNICO e sem marcas de terceiros', () => {
    const html = renderToStaticMarkup(
      <TelaBiblioteca
        sessaoInicial={{
          token: 'tok-vendedor',
          usuario: {
            id: 'u-1',
            nome: 'João Vendedor',
            email: 'joao@thathyany.macuxifdv.com.br',
            perfil: 'vendedor',
            empresa_nome: 'Thathyany Distribuidora',
            pode_tecnico: false,
          },
        }}
        manuaisIniciais={MANUAIS_EXEMPLO.filter((m) => m.grupo === 'sistemas')}
      />,
    );

    expect(html).toContain('Biblioteca');
    expect(html).toContain('joao@thathyany.macuxifdv.com.br');
    expect(html).toContain('/marca/macuxi-logo-negativo-grafite.svg');
    expect(html).toContain('px-5 py-5');
    expect(html).toContain('SISTEMAS');
    expect(html).toContain('Todos');
    expect(html).toContain('E-mail');
    expect(html).toContain('ERP');
    expect(html).toContain('FDV');
    expect(html).not.toContain('data-testid="biblioteca-menu-tecnico"');
    expect(html).not.toContain('Troca de VM');
    expect(html).toContain('Pergunte em linguagem natural');
    expect(html).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS/i);
  });

  it('admin (pode_tecnico=true) vê grupo TÉCNICO em ordem alfabética e popup F13 <= 640 px com Copiar link | Fechar', () => {
    const html = renderToStaticMarkup(
      <TelaBiblioteca
        sessaoInicial={{
          token: 'tok-admin',
          usuario: {
            id: 'u-2',
            nome: 'Ana Admin',
            email: 'ana@macuxifdv.com.br',
            perfil: 'admin',
            empresa_nome: 'Plataforma Macuxi',
            pode_tecnico: true,
          },
        }}
        manuaisIniciais={MANUAIS_EXEMPLO}
        manualAbertoInicial={{
          ...MANUAIS_EXEMPLO[0]!,
          conteudo: 'Conteúdo completo do manual de exemplo.',
        }}
      />,
    );

    expect(html).toContain('data-testid="biblioteca-menu-tecnico"');
    expect(html).toContain('TÉCNICO');
    expect(html).toContain('Técnico · Restrito');
    expect(html).toContain('data-testid="biblioteca-popup-manual"');
    expect(html).toContain('min-[641px]:hidden');
    expect(html).toContain('← Voltar');
    expect(html).toContain('Copiar link');
    expect(html).toContain('Fechar');
  });
});
