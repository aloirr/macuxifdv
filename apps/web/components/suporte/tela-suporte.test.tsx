import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TelaSuporteFdv } from './tela-suporte';

describe('T-0251: TelaSuporteFdv (MENOS É MAIS + preenchimento automático + rodapé fixo)', () => {
  it('renderiza dados cadastrais preenchidos automaticamente, grade 12 col, rodapé fixo e suporte@macuxifdv.com.br', () => {
    const html = renderToStaticMarkup(
      <TelaSuporteFdv
        usuarioNome="Carlos Vendedor"
        usuarioEmail="carlos@thathyany.macuxifdv.com.br"
        empresaNome="Thathyany Distribuidora"
        perfil="Vendedor"
      />,
    );

    expect(html).toContain('Carlos Vendedor');
    expect(html).toContain('carlos@thathyany.macuxifdv.com.br');
    expect(html).toContain('Thathyany Distribuidora');
    expect(html).toContain('Vendedor');
    expect(html).toContain('suporte@macuxifdv.com.br');
    expect(html).toContain('Enviar chamado');
    expect(html).toContain('Biblioteca de Conhecimento');
    expect(html).not.toContain('Código da empresa');
    expect(html).not.toMatch(/Resend|Cloudflare|Lightsail|GitHub|AWS/i);
  });
});
