/**
 * Testes da tela unificada `Plataforma › E-mail` (`/config/email`, T-0254):
 * - 4 abas oficiais em Paridade 1:1 com o Macuxi ERP:
 *   `Contas e caixas` · `Domínio e DNS` · `Servidor SMTP` · `Entregas`;
 * - Suporte a `?aba=smtp` e redirecionamento da rota legada `/config/smtp` → `/config/email?aba=smtp`;
 * - Bloqueio para perfis fora do Time Macuxi;
 * - Conformidade visual estática: zero cor literal (`#...` / `rgb(`) e zero marca de terceiros.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatusSmtp } from '@macuxi/platform-sdk';

const { redirecionar, sessaoSim } = vi.hoisted(() => ({
  redirecionar: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  sessaoSim: { timeMacuxi: true as boolean | null },
}));

vi.mock('next/navigation', () => ({
  redirect: redirecionar,
}));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso</div>,
  };
});

import PaginaSmtpLegada from '@/app/config/smtp/page';
import {
  ABAS_EMAIL_PLATAFORMA,
  ConteudoEmailPlataforma,
  resolverAbaEmail,
  TelaEmailPlataforma,
} from '@/components/portal/tela-email-plataforma';

const STATUS_SMTP_TESTE: StatusSmtp = {
  status: 'ativo',
  host: 'smtp.provedor.invalid',
  porta: 587,
  tls: 'starttls',
  usuario: 'postmaster@provedor.invalid',
  tem_senha: true,
  remetente: 'Macuxi <nao-responda@provedor.invalid>',
  escopo: 'ambos',
};

function renderizar(el: React.ReactElement): string {
  const qc = new QueryClient();
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}

beforeEach(() => {
  redirecionar.mockClear();
  sessaoSim.timeMacuxi = true;
});

describe('Plataforma › E-mail unificado (/config/email, T-0254)', () => {
  it('renderiza as 4 abas oficiais em Paridade 1:1 e embute o painel Servidor SMTP sem título duplicado', () => {
    expect(ABAS_EMAIL_PLATAFORMA.map((a) => a.rotulo)).toEqual([
      'Contas e caixas',
      'Domínio e DNS',
      'Servidor SMTP',
      'Entregas',
    ]);

    const html = renderizar(
      <ConteudoEmailPlataforma abaInicial="smtp" statusSmtpInicial={STATUS_SMTP_TESTE} />,
    );

    expect(html).toContain('data-testid="portal-email"');
    expect(html).toContain('Contas e caixas');
    expect(html).toContain('Domínio e DNS');
    expect(html).toContain('Servidor SMTP');
    expect(html).toContain('Entregas');
    expect(html).toContain('Parâmetros de envio');
    expect(html).toContain('Status do envio');
    expect(html).toContain('Último teste');
    // Não repete PageHeader "E-mail (SMTP)" quando embutido na aba
    expect(html).not.toContain('E-mail (SMTP)');
    // Zero marca de terceiros
    expect(html).not.toMatch(/Resend|Cloudflare|SendGrid|Mailgun|Postmark|Gmail/i);
  });

  it('resolve corretamente o parâmetro ?aba= da URL e abre a aba solicitada', () => {
    expect(resolverAbaEmail('contas')).toBe('contas');
    expect(resolverAbaEmail('dominio')).toBe('dominio');
    expect(resolverAbaEmail('smtp')).toBe('smtp');
    expect(resolverAbaEmail('entregas')).toBe('entregas');
    expect(resolverAbaEmail('invalida')).toBe('smtp');
    expect(resolverAbaEmail(undefined)).toBe('smtp');

    const htmlContas = renderizar(
      <ConteudoEmailPlataforma abaInicial="contas" statusSmtpInicial={STATUS_SMTP_TESTE} />,
    );
    expect(htmlContas).toContain('data-testid="email.painel.contas"');
    expect(htmlContas).toContain('Abrir no painel central');
    expect(htmlContas).toContain('Abrir Webmail');
  });

  it('bloqueia acesso de quem não pertence ao Time Macuxi', () => {
    sessaoSim.timeMacuxi = false;
    const html = renderizar(<TelaEmailPlataforma />);
    expect(html).toContain('data-testid="email.sem-acesso"');
  });

  it('redireciona a rota legada /config/smtp para /config/email?aba=smtp', () => {
    expect(() => PaginaSmtpLegada()).toThrow('REDIRECT:/config/email?aba=smtp');
  });

  it('ACH-3B-07 / ACH-REV-04: proxy.ts centraliza o HTTP 307 de /config/smtp com noindex e no-store sem interceptação prévia em next.config.ts', async () => {
    const nextConfig = (await import('@/next.config')).default;
    const redirects = (await nextConfig.redirects?.()) ?? [];
    expect(redirects.some((r) => r.source === '/config/smtp')).toBe(false);

    const { NextRequest } = await import('next/server');
    const { proxy } = await import('@/proxy');
    for (const [host, origemEsperada] of [
      ['fdv.macuxifdv.com.br', 'https://fdv.macuxifdv.com.br'],
      ['fdv.localhost', 'http://fdv.localhost:3100'],
      ['localhost', 'http://bko:3100'],
    ] as const) {
      for (const caminho of ['/config/smtp', '/config/smtp/']) {
        const req = new NextRequest(`http://bko:3100${caminho}`, {
          headers: { host: 'bko:3100', 'x-forwarded-host': host },
        });
        const res = proxy(req);
        expect(res.status, `${host}${caminho}`).toBe(307);
        expect(res.headers.get('location'), `${host}${caminho}`).toBe(`${origemEsperada}/config/email?aba=smtp`);
        expect(res.headers.get('x-robots-tag'), `${host}${caminho}`).toBe('noindex, nofollow');
        expect(res.headers.get('cache-control'), `${host}${caminho}`).toBe('no-store');
      }
    }
  });

  it('ACH-3B-07: monta apenas o conteúdo e o RodapeFixo da aba ativa e usa timeout explícito na leitura SMTP', () => {
    const htmlSmtp = renderizar(
      <ConteudoEmailPlataforma abaInicial="smtp" statusSmtpInicial={STATUS_SMTP_TESTE} />,
    );
    expect(htmlSmtp).toContain('data-testid="smtp.rodape"');
    expect(htmlSmtp).not.toContain('data-testid="email.painel.contas.rodape"');
    expect(htmlSmtp).not.toContain('data-testid="email.painel.dominio.rodape"');
    expect(htmlSmtp).not.toContain('data-testid="email.painel.entregas.rodape"');

    const fonteSmtp = readFileSync(join(__dirname, 'tela-smtp.tsx'), 'utf8');
    expect(fonteSmtp).toContain('const STATUS_SMTP_PADRAO: StatusSmtp');
    expect(fonteSmtp).toContain('status={q.data ?? STATUS_SMTP_PADRAO}');

    const fonteLib = readFileSync(join(__dirname, '../../lib/portal-smtp.ts'), 'utf8');
    expect(fonteLib).toContain('TIMEOUT_SMTP_LEITURA_MS');
  });

  it('cumpre regras de design-de-marca: zero cor literal e zero <button> fora do <Button> canônico', () => {
    const fonte = readFileSync(join(__dirname, 'tela-email-plataforma.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toMatch(/<button\b/);
    expect(fonte).toContain('<Abas');
  });
});
