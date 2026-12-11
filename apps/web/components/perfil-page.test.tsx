/**
 * T-0228 / T-0229: tela "Meu perfil" (`/perfil`, aprovada pelo Alexandre em 04/12/2026) e versão viva no rodapé.
 * Confere: avatar 60 px (iniciais ou foto), zero redundâncias (sem "Conta ativa", sem chip "Ativo", nome uma única vez),
 * grade larga para o e-mail (2.2fr 1.2fr 1fr), tabela "Filiais vinculadas" e barra única de ações embaixo (RodapeFixo).
 */
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MeuPerfilResposta } from '@macuxi/core/contracts';

vi.mock('next/link', () => ({
  default: ({ children, href, ...resto }: { children: ReactNode; href: string } & Record<string, unknown>) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

import { formatarCidadeUfPerfil, formatarCnpjPerfil, MAX_UPLOAD_FOTO_BYTES, validarArquivoFotoPerfil } from '@/lib/perfil-eu';
import { normalizarVersaoRodape, versaoInicialDoRodape } from '@/lib/versao-rodape';
import { ConteudoMeuPerfil } from './perfil-page';

const DADOS: MeuPerfilResposta = {
  id: '00000000-0000-4000-8000-000000000001',
  nome: 'Alexandre Oliveira',
  email: 'alexandre.oliveira@distribuidorauma.com.br',
  perfil: 'admin',
  perfil_nome: 'Administrador',
  ultimo_acesso_em: '2026-12-04T20:15:00.000Z',
  empresa: {
    id: '00000000-0000-4000-8000-000000000010',
    nome: 'Distribuidora Uma Ltda',
    codigo: 'UMA01',
  },
  avatar: { tipo: 'iniciais', avatar_codigo: null, arquivo_id: null },
  filiais: [
    {
      id: '00000000-0000-4000-8000-000000000101',
      codigo: '01',
      nome: 'Matriz Manaus',
      cnpj: '12345678000199',
      cidade: 'Manaus',
      uf: 'AM',
      papel: 'Principal',
    },
    {
      id: '00000000-0000-4000-8000-000000000102',
      codigo: '02',
      nome: 'Filial Boa Vista',
      cnpj: null,
      cidade: 'Boa Vista',
      uf: 'RR',
      papel: 'Venda',
    },
  ],
};

const nada = () => undefined;

describe('tela Meu perfil (T-0229)', () => {
  it('avatar 60 px com iniciais, zero duplicidades (sem Perfil/Empresa/câmera/Início), tabela Filiais vinculadas e RodapeFixo', () => {
    const html = renderToStaticMarkup(
      <ConteudoMeuPerfil
        dados={DADOS}
        fuso="America/Manaus"
        fotoUrl={null}
        podeTrocarFoto
        salvandoFoto={false}
        erroFoto={null}
        onLimparErroFoto={nada}
        onEscolherArquivo={nada}
        onRemoverFoto={nada}
        onAbrirAlterarSenha={nada}
      />,
    );
    expect(html).toContain('data-testid="meu-perfil.avatar"');
    expect(html).toContain('h-[60px] w-[60px]');
    expect(html).toContain('>AO<');
    // nome aparece uma única vez (sem campo duplicado "Nome completo")
    expect(html.match(/Alexandre Oliveira/g)).toHaveLength(1);
    expect(html).not.toContain('Conta ativa');
    expect(html).not.toMatch(/>Ativo</);
    expect(html).not.toContain('meu-perfil.avatar-botao');
    expect(html).not.toContain('Perfil de acesso');
    expect(html).not.toContain('Empresa ativa');
    expect(html).not.toContain('meu-perfil.voltar-inicio');
    expect(html).toContain('E-mail de acesso');
    expect(html).toContain('alexandre.oliveira@distribuidorauma.com.br');
    expect(html).toContain('Último acesso');
    // tabela Filiais vinculadas
    expect(html).toContain('Filiais vinculadas · 2');
    expect(html).toContain('12.345.678/0001-99');
    expect(html).toContain('Manaus / AM');
    expect(html).toContain('Principal');
    expect(html).toContain('Boa Vista / RR');
    expect(html).toContain('Venda');
    // barra de ações embaixo (RodapeFixo sticky)
    expect(html).toContain('data-testid="meu-perfil.rodape"');
    expect(html).toContain('Alterar foto');
    expect(html).toContain('Alterar senha');
    // sem foto atual: botão Remover foto não aparece
    expect(html).not.toContain('meu-perfil.remover-foto');
  });

  it('com foto configurada: mostra <img> no avatar e o botão destrutivo "Remover foto" à direita', () => {
    const html = renderToStaticMarkup(
      <ConteudoMeuPerfil
        dados={{ ...DADOS, avatar: { tipo: 'foto', avatar_codigo: null, arquivo_id: '00000000-0000-4000-8000-000000000999' } }}
        fuso="America/Manaus"
        fotoUrl="blob:https://fdv.macuxifdv.com.br/avatar-1"
        podeTrocarFoto
        salvandoFoto={false}
        erroFoto={null}
        onLimparErroFoto={nada}
        onEscolherArquivo={nada}
        onRemoverFoto={nada}
        onAbrirAlterarSenha={nada}
      />,
    );
    expect(html).toContain('src="blob:https://fdv.macuxifdv.com.br/avatar-1"');
    expect(html).toContain('data-testid="meu-perfil.remover-foto"');
    expect(html).toContain('Remover foto');
  });
});

describe('helpers de Meu perfil e versão do rodapé', () => {
  it('validarArquivoFotoPerfil: aceita PNG/JPG até 2 MB e recusa tipo ou tamanho fora', () => {
    expect(validarArquivoFotoPerfil({ type: 'image/png', size: 120_000 })).toBeNull();
    expect(validarArquivoFotoPerfil({ type: 'image/jpeg', size: MAX_UPLOAD_FOTO_BYTES })).toBeNull();
    expect(validarArquivoFotoPerfil({ type: 'image/gif', size: 10_000 })).toBe('Escolha uma imagem PNG ou JPG.');
    expect(validarArquivoFotoPerfil({ type: 'image/jpeg', size: MAX_UPLOAD_FOTO_BYTES + 1 })).toContain('2 MB');
  });

  it('formatarCnpjPerfil e formatarCidadeUfPerfil', () => {
    expect(formatarCnpjPerfil('12345678000199')).toBe('12.345.678/0001-99');
    expect(formatarCnpjPerfil(null)).toBe('—');
    expect(formatarCidadeUfPerfil({ cidade: 'Manaus', uf: 'AM' })).toBe('Manaus / AM');
    expect(formatarCidadeUfPerfil({ cidade: null, uf: null })).toBe('—');
  });

  it('só mostra uma versão inicial quando ela foi declarada no build', () => {
    try {
      vi.stubEnv('NEXT_PUBLIC_VERSAO', '');
      expect(versaoInicialDoRodape()).toBeUndefined();
      vi.stubEnv('NEXT_PUBLIC_VERSAO', 'v2.3.4');
      expect(versaoInicialDoRodape()).toBe('2.3.4');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('normalizarVersaoRodape: retira o prefixo v e ignora valores inválidos', () => {
    expect(normalizarVersaoRodape('v1.0.50')).toBe('1.0.50');
    expect(normalizarVersaoRodape('1.0.51-rc.1')).toBe('1.0.51-rc.1');
    expect(normalizarVersaoRodape('')).toBeNull();
    expect(normalizarVersaoRodape(undefined)).toBeNull();
  });
});
