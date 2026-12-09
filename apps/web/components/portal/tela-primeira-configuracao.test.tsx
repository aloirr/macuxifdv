/**
 * Testes da tela `Primeira configuração` (`/primeira-configuracao`):
 * - Acesso por código temporário local da VM (`sudo macuxi-setup codigo --produto fdv`);
 * - Painel de 3 etapas horizontais em qualquer ordem (SMTP antes ou depois do banco);
 * - Preparo do banco em 4 etapas (`core.produto + vector`) sem presets não autorizados;
 * - Liberação do 1º Superadmin SOMENTE após `etapas.banco === 'ativo'` (e validação de senha: mínimo 8 caracteres, letras e especial);
 * - Bloqueio quando `modo !== 'primeira_configuracao'`:
 *   - `operacao` → nunca mostra assistente (redireciona para login);
 *   - `manutencao_banco` → mostra apenas aviso limpo de manutenção sem assistente;
 * - Conformidade visual: zero cor literal, zero `<button>` fora do `<Button>` canônico, barra única F12.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { EstadoSetup } from '@macuxi/platform-sdk';

import {
  COMANDO_CODIGO_SETUP_FDV,
  FORMULARIO_BANCO_SETUP_INICIAL,
  montarDestinoBancoSetup,
  resumoProgressoSetup,
  validarSuperadminSetup,
} from '@/lib/setup-primeira-configuracao';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const { ConteudoPrimeiraConfiguracao, TelaPrimeiraConfiguracao } = await import(
  '@/components/portal/tela-primeira-configuracao'
);

const ESTADO_NAO_AUTENTICADO: EstadoSetup = {
  modo: 'primeira_configuracao',
  sessao_autenticada: false,
  produto: 'fdv',
  etapas: { banco: 'pendente', smtp: 'pendente', superadmin: 'pendente' },
};

const ESTADO_AUTENTICADO_INICIAL: EstadoSetup = {
  modo: 'primeira_configuracao',
  sessao_autenticada: true,
  produto: 'fdv',
  etapas: { banco: 'pendente', smtp: 'pendente', superadmin: 'pendente' },
};

const ESTADO_SMTP_ANTES_DO_BANCO: EstadoSetup = {
  modo: 'primeira_configuracao',
  sessao_autenticada: true,
  produto: 'fdv',
  etapas: { banco: 'pendente', smtp: 'ativo', superadmin: 'pendente' },
  smtp_resumo: {
    status: 'ativo',
    host: 'smtp.provedor.invalid',
    porta: 587,
    tls: 'starttls',
    usuario: 'envio@provedor.invalid',
    tem_senha: true,
    remetente: 'Macuxi <nao-responda@provedor.invalid>',
    escopo: 'produto',
  },
};

const ESTADO_BANCO_ATIVO: EstadoSetup = {
  modo: 'primeira_configuracao',
  sessao_autenticada: true,
  produto: 'fdv',
  etapas: { banco: 'ativo', smtp: 'pendente', superadmin: 'pendente' },
  banco_resumo: {
    host: '10.42.0.18',
    porta: 5432,
    banco: 'macuxi_fdv',
  },
};

function renderizar(el: React.ReactElement): string {
  const qc = new QueryClient();
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}

const callbacksNoop = {
  onAutorizado: async () => undefined,
  onEstadoAtualizado: () => undefined,
  onRecarregar: async () => undefined,
  onConcluido: () => undefined,
};

describe('Tela Primeira configuração — autorização temporária e painel de 3 etapas', () => {
  it('exibe tela de autorização temporária com comando da VM quando !sessao_autenticada', () => {
    const html = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_NAO_AUTENTICADO} {...callbacksNoop} />,
    );

    expect(html).toContain('data-testid="setup.tela.acesso"');
    expect(html).toContain('Autorização da instalação');
    expect(html).toContain(COMANDO_CODIGO_SETUP_FDV);
    expect(html).toContain('sudo macuxi-setup codigo --produto fdv');
    expect(html).toContain('2. Código temporário');
    expect(html).toContain('Validar código e continuar');
    // Sem caixa amarela fixa e sem expor painel antes de autorizar
    expect(html).not.toContain('Esta tela abre sem banco de dados');
    expect(html).not.toContain('data-testid="setup.tela.painel"');
  });

  it('exibe painel de 3 etapas horizontais enxuto e trava Superadmin enquanto banco estiver pendente', () => {
    const htmlInicial = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_AUTENTICADO_INICIAL} {...callbacksNoop} />,
    );

    expect(htmlInicial).toContain('data-testid="setup.tela.painel"');
    expect(htmlInicial).toContain('Primeira configuração do servidor');
    expect(htmlInicial).toContain('md:grid-cols-3');
    expect(htmlInicial).toContain('1. Banco de Dados');
    expect(htmlInicial).toContain('2. E-mail (SMTP)');
    expect(htmlInicial).toContain('3. 1º Superadmin');
    expect(htmlInicial).toContain('Aguardando banco');
    expect(htmlInicial).toContain('0 de 3 etapas prontas');
    // Régua de 4 etapas aparece apenas dentro da seção Banco (MENOS É MAIS)
    expect(htmlInicial).not.toContain('data-testid="setup.banco.etapas"');

    // Ordem F12 dos botões do rodapé único
    const idxBanco = htmlInicial.indexOf('data-testid="setup.btn.banco"');
    const idxSmtp = htmlInicial.indexOf('data-testid="setup.btn.smtp"');
    const idxConcluir = htmlInicial.indexOf('data-testid="setup.btn.concluir"');
    expect(idxBanco).toBeGreaterThan(-1);
    expect(idxSmtp).toBeGreaterThan(idxBanco);
    expect(idxConcluir).toBeGreaterThan(idxSmtp);
    // Botão concluir desabilitado enquanto banco está pendente
    expect(htmlInicial).toMatch(/data-testid="setup\.btn\.concluir"[^>]*disabled|disabled=""[^>]*data-testid="setup\.btn\.concluir"/);

    // Permite configurar SMTP antes do banco, mantendo Superadmin aguardando banco
    const htmlSmtpPrimeiro = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_SMTP_ANTES_DO_BANCO} {...callbacksNoop} />,
    );
    expect(htmlSmtpPrimeiro).toContain('1 de 3 etapas prontas');
    expect(htmlSmtpPrimeiro).toContain('smtp.provedor.invalid:587');
    expect(htmlSmtpPrimeiro).toContain('Aguardando banco');
    expect(resumoProgressoSetup(ESTADO_SMTP_ANTES_DO_BANCO).superadminLiberado).toBe(false);
  });

  it('libera criação do 1º Superadmin como ação principal assim que banco está ativo (mesmo com SMTP pendente)', () => {
    const prog = resumoProgressoSetup(ESTADO_BANCO_ATIVO);
    expect(prog.superadminLiberado).toBe(true);
    expect(prog.rotuloProgresso).toContain('1 de 3 etapas prontas (SMTP opcional)');

    const html = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_BANCO_ATIVO} {...callbacksNoop} />,
    );
    expect(html).toContain('macuxi_fdv');
    expect(html).toContain('10.42.0.18:5432');
    expect(html).toContain('Falta criar');
    expect(html).not.toMatch(/data-testid="setup\.btn\.concluir"[^>]*disabled/);
    // Com banco ativo, Criar Superadmin e encerrar é o primeiro botão (à esquerda)
    const idxConcluir = html.indexOf('data-testid="setup.btn.concluir"');
    const idxBanco = html.indexOf('data-testid="setup.btn.banco"');
    expect(idxConcluir).toBeGreaterThan(-1);
    expect(idxBanco).toBeGreaterThan(idxConcluir);
  });

  it('valida regras do 1º Superadmin (exige banco ativo e senha >= 8 caracteres com letras e especial) e formulário de banco sem presets', () => {
    // Formulário de banco inicia vazio (zero presets não autorizados)
    expect(FORMULARIO_BANCO_SETUP_INICIAL.host).toBe('');
    expect(FORMULARIO_BANCO_SETUP_INICIAL.porta).toBe('');
    expect(FORMULARIO_BANCO_SETUP_INICIAL.banco).toBe('');

    const bancoInvalido = montarDestinoBancoSetup(FORMULARIO_BANCO_SETUP_INICIAL);
    expect(bancoInvalido.ok).toBe(false);

    // Bloqueia conclusão se banco não está ativo
    const semBanco = validarSuperadminSetup(ESTADO_AUTENTICADO_INICIAL, {
      nome: 'Administrador Macuxi',
      email: 'admin@empresa.invalid',
      senha: 'Macuxi!@',
    });
    expect(semBanco.ok).toBe(false);

    // Exige senha >= 8 caracteres, com letras e caractere especial
    for (const invalida of ['curta', 'abcdefgh', '1234567!']) {
      const r = validarSuperadminSetup(ESTADO_BANCO_ATIVO, {
        nome: 'Administrador Macuxi',
        email: 'admin@empresa.invalid',
        senha: invalida,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.erro).toContain('8 caracteres');
      }
    }

    // Válido quando banco ativo e dados corretos (inclusive 8 chars com letras e especial)
    const valido = validarSuperadminSetup(ESTADO_BANCO_ATIVO, {
      nome: 'Administrador Macuxi',
      email: 'admin@empresa.invalid',
      senha: 'Macuxi!@',
    });
    expect(valido.ok).toBe(true);
  });

  it('reutiliza <PainelSmtp modo="setup" /> na seção SMTP e renderiza formulário de 4 etapas na seção Banco', () => {
    const htmlSmtp = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_AUTENTICADO_INICIAL} secaoInicial="smtp" {...callbacksNoop} />,
    );
    expect(htmlSmtp).toContain('data-testid="setup.secao.smtp"');
    expect(htmlSmtp).toContain('data-testid="smtp.tela"');
    expect(htmlSmtp).toContain('Testar conexão e autenticação');
    expect(htmlSmtp).toContain('Enviar e-mail de teste');
    expect(htmlSmtp).toContain('Voltar ao painel');

    const htmlBanco = renderizar(
      <ConteudoPrimeiraConfiguracao estado={ESTADO_AUTENTICADO_INICIAL} secaoInicial="banco" {...callbacksNoop} />,
    );
    expect(htmlBanco).toContain('data-testid="setup.secao.banco"');
    expect(htmlBanco).toContain('1. Conectar e testar');
    expect(htmlBanco).toContain('2. Criar e preparar banco');
    expect(htmlBanco).toContain('3. Validar tabelas (core.produto + vector)');
    expect(htmlBanco).toContain('4. Ativar banco');
  });

  it('nunca exibe assistente quando modo é operacao ou manutencao_banco', () => {
    const htmlOperacao = renderizar(<TelaPrimeiraConfiguracao resultadoInicial={{ tipo: 'operacao' }} />);
    expect(htmlOperacao).toContain('data-testid="setup.redirecionando"');
    expect(htmlOperacao).not.toContain('data-testid="setup.tela.acesso"');
    expect(htmlOperacao).not.toContain('data-testid="setup.tela.painel"');

    const htmlManutencao = renderizar(<TelaPrimeiraConfiguracao resultadoInicial={{ tipo: 'manutencao_banco' }} />);
    expect(htmlManutencao).toContain('data-testid="setup.manutencao-banco"');
    expect(htmlManutencao).toContain('Serviço em manutenção');
    expect(htmlManutencao).toContain('não é reaberto em queda do banco');
    expect(htmlManutencao).not.toContain('data-testid="setup.tela.acesso"');
    expect(htmlManutencao).not.toContain('data-testid="setup.tela.painel"');
    expect(htmlManutencao).not.toContain('sudo macuxi-setup');
  });

  it('cumpre regras de design-de-marca: zero cor literal e zero <button> fora do <Button> canônico', () => {
    const fonte = readFileSync(join(__dirname, 'tela-primeira-configuracao.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toMatch(/<button\b/);
    expect(fonte).toContain('<RodapeFixo');
  });
});
