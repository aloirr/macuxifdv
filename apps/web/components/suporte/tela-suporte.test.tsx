import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TelaSuporteFdv } from './tela-suporte';

vi.mock('next/navigation', () => ({
  usePathname: () => '/suporte',
}));

describe('T-0251: TelaSuporteFdv (MENOS É MAIS + Paridade 1:1 + rodapé fixo)', () => {
  it('renderiza dados cadastrais pré-preenchidos, h1 Suporte técnico, h2 Solicitante sem redundância e 100% largura sem max-w-[1280px]', () => {
    const html = renderToStaticMarkup(
      <TelaSuporteFdv
        emCasca
        usuarioNome="Carlos Vendedor"
        usuarioEmail="carlos@thathyany.macuxifdv.com.br"
        empresaNome="Thathyany Distribuidora"
        perfil="Vendedor"
      />,
    );

    expect(html).toContain('Suporte técnico');
    expect(html).toContain('>Solicitante<');
    expect(html).not.toContain('preenchido automaticamente');
    expect(html).not.toContain('max-w-[1280px]');
    expect(html).toContain('Carlos Vendedor');
    expect(html).toContain('carlos@thathyany.macuxifdv.com.br');
    expect(html).toContain('Thathyany Distribuidora');
    expect(html).toContain('Vendedor');
    expect(html).toContain('suporte@macuxifdv.com.br');
    expect(html).toContain('Enviar chamado');
    expect(html).toContain('Biblioteca de Conhecimento');
    expect(html).toContain('sm:ml-auto');
    expect(html).not.toContain('Código da empresa');
    expect(html).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS/i);
  });
});
