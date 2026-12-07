import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import {
  carregarAppsPublicos,
  ConteudoModalAppsAndroid,
  formatarDataPublicacaoApp,
  ModalAppsAndroid,
  motivoLegivel,
  resolverUrlApiPublica,
} from './modal-apps-android';
import { RodapeLegalDasPaginas } from './rodape-legal-paginas';

describe('ModalAppsAndroid (03_fdv_modal_apps_1366.png)', () => {
  it('renderiza os 2 cartões (Macuxi Campo e Macuxi Gestão) com ícones, versão/data, aria-labels únicos, Baixar APK e Copiar link', () => {
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid
        apps={[
          {
            variante: 'campo',
            versao: '1.0.48',
            publicada_em: '2026-12-06T18:00:00Z',
            link: 'https://api.macuxifdv.com.br/v1/apps/baixar/campo',
            motivo: null,
          },
          {
            variante: 'gestao',
            versao: '1.0.48',
            publicada_em: '2026-12-06T18:00:00Z',
            link: 'https://api.macuxifdv.com.br/v1/apps/baixar/gestao',
            motivo: null,
          },
        ]}
        copiado="campo"
        avisoCopia="Link do Macuxi Campo copiado."
        onCopiar={vi.fn()}
      />,
    );
    expect(html).toContain('Macuxi Campo');
    expect(html).toContain('Vendedor e promotor · Android');
    expect(html).toContain('v1.0.48 · 06/12/2026');
    expect(html).toContain('/marca/icone-campo-128.png');
    expect(html).toContain('aria-label="Baixar APK do Macuxi Campo"');
    expect(html).toContain('aria-label="Copiar link do Macuxi Campo"');
    expect(html).toContain('Macuxi Gestão');
    expect(html).toContain('Supervisor e gerente · Android');
    expect(html).toContain('/marca/icone-gestao-128.png');
    expect(html).toContain('aria-label="Baixar APK do Macuxi Gestão"');
    expect(html).toContain('aria-label="Copiar link do Macuxi Gestão"');
    expect(html).toContain('Link copiado');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('Link do Macuxi Campo copiado.');
  });

  it('abre a partir de /config (SEM token de BKO / sem Authorization), consulta rotas públicas V3 e renderiza ambos os cards sem erro 401', async () => {
    const chamadas: { url: string; init?: RequestInit }[] = [];
    const fetchPublico = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      chamadas.push({ url, init });
      const variante = url.includes('variante=gestao') ? 'gestao' : 'campo';
      return new Response(
        JSON.stringify({
          variante,
          versao: '1.0.51',
          publicada_em: '2026-12-06T20:00:00Z',
          fracao_liberada: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const apps = await carregarAppsPublicos(fetchPublico, 'https://api.macuxifdv.com.br', '/api-proxy');

    expect(chamadas).toHaveLength(2);
    expect(chamadas.map((c) => c.url)).toEqual([
      '/api-proxy/app/versao?variante=campo&contrato=3',
      '/api-proxy/app/versao?variante=gestao&contrato=3',
    ]);
    for (const c of chamadas) {
      expect(c.init?.cache).toBe('no-store');
      const headers = new Headers(c.init?.headers);
      expect(headers.get('authorization')).toBeNull();
    }

    expect(apps).toEqual([
      {
        variante: 'campo',
        versao: '1.0.51',
        publicada_em: '2026-12-06T20:00:00Z',
        link: 'https://api.macuxifdv.com.br/v1/apps/baixar/campo',
        motivo: null,
      },
      {
        variante: 'gestao',
        versao: '1.0.51',
        publicada_em: '2026-12-06T20:00:00Z',
        link: 'https://api.macuxifdv.com.br/v1/apps/baixar/gestao',
        motivo: null,
      },
    ]);

    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid apps={apps} copiado={null} onCopiar={vi.fn()} />,
    );
    expect(html).toContain('Macuxi Campo');
    expect(html).toContain('Macuxi Gestão');
    expect(html).toContain('href="https://api.macuxifdv.com.br/v1/apps/baixar/campo"');
    expect(html).toContain('href="https://api.macuxifdv.com.br/v1/apps/baixar/gestao"');
    expect(html).toContain('Baixar APK');
    expect(html).toContain('Copiar link');
    expect(html).not.toContain('401');
    expect(html).not.toContain('Faça login');
  });

  it('trata graciosamente 404 em uma variante sem quebrar a outra nem disparar erro', async () => {
    const fetchParcial = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('variante=gestao')) {
        return new Response(JSON.stringify({ codigo: 'SEM_VERSAO', mensagem: 'Nenhuma versão publicada.' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          variante: 'campo',
          versao: '1.0.51',
          publicada_em: '2026-12-06T20:00:00Z',
          fracao_liberada: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const apps = await carregarAppsPublicos(fetchParcial, 'https://api.macuxifdv.com.br', '/api-proxy');
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid apps={apps} copiado={null} onCopiar={vi.fn()} />,
    );
    expect(html).toContain('href="https://api.macuxifdv.com.br/v1/apps/baixar/campo"');
    expect(html).toContain('Nenhuma versão oficial publicada no momento.');
  });

  it('resolve corretamente urlApiPublica em produção Docker, dev local e homologação HTTPS', () => {
    expect(resolverUrlApiPublica('http://api:8100/v1')).toBe('https://api.macuxifdv.com.br');
    expect(resolverUrlApiPublica('http://localhost:8100/v1')).toBe('https://api.macuxifdv.com.br');
    expect(resolverUrlApiPublica(undefined)).toBe('https://api.macuxifdv.com.br');
    expect(resolverUrlApiPublica('https://api-homolog.macuxifdv.com.br/v1/')).toBe('https://api-homolog.macuxifdv.com.br');
    expect(formatarDataPublicacaoApp('2026-12-07T02:00:00Z')).toBe('06/12/2026');
    expect(formatarDataPublicacaoApp(null)).toBeNull();
  });

  it('recusa link inseguro (javascript:) e mapeia os 3 motivos reais da API (SEM_PERMISSAO, APP_SEM_LICENCA, APP_SEM_PACOTE)', () => {
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid
        apps={[
          { variante: 'campo', versao: '1.0.48', link: 'javascript:alert(1)', motivo: 'APP_SEM_PACOTE' },
          { variante: 'gestao', versao: null, link: null, motivo: 'APP_SEM_LICENCA' },
        ]}
        copiado={null}
        onCopiar={vi.fn()}
      />,
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Baixar APK');
    expect(html).toContain('Nenhuma versão oficial publicada no momento.');
    expect(html).toContain('Módulo não contratado nesta empresa.');
    expect(motivoLegivel('SEM_PERMISSAO')).toBe('Peça o link de instalação ao administrador da empresa.');
  });

  it('não renderiza diálogo quando fechado, usa largura larga quando aberto e habilita Baixar app oficial no rodapé sem login', () => {
    expect(renderToStaticMarkup(<ModalAppsAndroid aberto={false} onFechar={vi.fn()} />)).toBe('');
    const aberto = renderToStaticMarkup(<ModalAppsAndroid aberto onFechar={vi.fn()} />);
    expect(aberto).toContain('Apps Macuxi (Android)');
    expect(aberto).toContain('sm:max-w-[720px]');
    expect(aberto).toContain('modal-apps-android.fechar');

    const rodapePublico = renderToStaticMarkup(<RodapeLegalDasPaginas />);
    expect(rodapePublico).toContain('data-testid="rodape-legal-baixar-app"');
    expect(rodapePublico).toContain('Baixar app oficial');

    const fonte = readFileSync(join(__dirname, 'modal-apps-android.tsx'), 'utf8');
    expect(fonte).not.toContain('/core/apps/novidades');
  });

  it('ROTAS_PORTAL.sessao e empresaAtual não duplicam prefixo /v1 (relativos ao proxy)', () => {
    expect(ROTAS_PORTAL.sessao).toBe('/plataforma/sessao');
    expect(ROTAS_PORTAL.empresaAtual).toBe('/plataforma/empresa-atual');
  });
});
