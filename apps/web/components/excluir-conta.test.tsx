/**
 * T-0221 (RN-CORE-97): a página pública `/excluir-conta`, renderizada com `react-dom/server`.
 * - formulário: título, e-mail, senha, "Pedir exclusão", a guarda legal de 5 anos, "Esqueci a senha" e a Política de privacidade;
 * - depois da resposta 202: a mesma mensagem, sem os campos;
 * - falha do envio: o erro e o botão "Tentar de novo".
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ExcluirContaTela, ExcluirContaVista } from './excluir-conta';
import { TEXTOS_EXCLUIR_CONTA as T } from '@/lib/excluir-conta';

const campos = { email: 'ana@empresa.com.br', senha: '' };

describe('RN-CORE-97: página "Excluir minha conta"', () => {
  it('formulário: campos, botão, guarda legal e links', () => {
    const html = renderToStaticMarkup(<ExcluirContaVista estado="formulario" campos={campos} />);
    expect(html).toContain('<h1 class="m-0 text-[24px] font-bold">Excluir minha conta</h1>');
    expect(html).toContain('data-testid="excluir-conta.email"');
    expect(html).toContain('data-testid="excluir-conta.senha"');
    expect(html).toMatch(/data-testid="excluir-conta\.pedir"[^>]*>Pedir exclusão</);
    expect(html).toContain(T.guardaLegal);
    expect(html).toMatch(/href="\/login\?etapa=esqueci"[^>]*>Esqueci a senha</);
    expect(html).toMatch(/href="\/privacidade"[^>]*>Política de privacidade</);
    expect(html).not.toContain('excluir-conta.erro');
    expect(html).not.toContain(T.enviado);
  });

  it('antes da hidratação: campos só leitura e botão desligado (sem envio nativo)', () => {
    const html = renderToStaticMarkup(<ExcluirContaTela enviar={async () => undefined} />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="excluir-conta\.pedir"|<button[^>]*data-testid="excluir-conta\.pedir"[^>]*disabled=""/);
    for (const t of ['excluir-conta.email', 'excluir-conta.senha']) expect(html).toMatch(new RegExp(`<input[^>]*(data-testid="${t}"[^>]*readOnly=""|readOnly=""[^>]*data-testid="${t}")`));
  });

  it('depois da resposta 202: a mesma mensagem para todos, sem campos nem botão', () => {
    const html = renderToStaticMarkup(<ExcluirContaVista estado="enviado" campos={{ email: '', senha: '' }} />);
    expect(html).toContain('data-testid="excluir-conta.enviado"');
    expect(html).toContain('Se os dados conferirem, o pedido foi enviado ao administrador da sua empresa.');
    expect(html).toContain(T.guardaLegal);
    expect(html).not.toContain('excluir-conta.email');
    expect(html).not.toContain('excluir-conta.pedir');
    expect(html).toContain('href="/privacidade"');
  });

  it('falha do envio: o erro no topo e o botão "Tentar de novo"', () => {
    const html = renderToStaticMarkup(<ExcluirContaVista estado="erro" campos={campos} erroDoEnvio="Sem conexão com o servidor." />);
    expect(html).toContain('data-testid="excluir-conta.erro"');
    expect(html).toContain('Sem conexão com o servidor.');
    expect(html).toMatch(/data-testid="excluir-conta\.pedir"[^>]*>Tentar de novo</);
    expect(html).not.toContain(T.enviado);
  });
});
