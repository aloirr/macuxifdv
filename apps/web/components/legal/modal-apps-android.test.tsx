import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { ConteudoModalAppsAndroid, ModalAppsAndroid, motivoLegivel } from './modal-apps-android';

describe('ModalAppsAndroid (03_fdv_modal_apps_1366.png)', () => {
  it('renderiza os 2 cartões (Macuxi Campo e Macuxi Gestão) com ícones, aria-labels únicos, Baixar APK e Copiar link', () => {
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid
        apps={[
          { variante: 'campo', versao: '1.0.48', link: 'https://releases.macuxifdv.com.br/campo-v1.0.48.apk', motivo: null },
          { variante: 'gestao', versao: '1.0.48', link: 'https://releases.macuxifdv.com.br/gestao-v1.0.48.apk', motivo: null },
        ]}
        copiado="campo"
        avisoCopia="Link do Macuxi Campo copiado."
        onCopiar={vi.fn()}
      />,
    );
    expect(html).toContain('Macuxi Campo');
    expect(html).toContain('Vendedor e promotor · Android');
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

  it('não renderiza diálogo quando fechado e usa largura larga quando aberto', () => {
    expect(renderToStaticMarkup(<ModalAppsAndroid aberto={false} onFechar={vi.fn()} />)).toBe('');
    const aberto = renderToStaticMarkup(<ModalAppsAndroid aberto onFechar={vi.fn()} />);
    expect(aberto).toContain('Apps Macuxi (Android)');
    expect(aberto).toContain('sm:max-w-[720px]');
    expect(aberto).toContain('modal-apps-android.fechar');
  });

  it('ROTAS_PORTAL.sessao e empresaAtual não duplicam prefixo /v1 (relativos ao proxy)', () => {
    expect(ROTAS_PORTAL.sessao).toBe('/plataforma/sessao');
    expect(ROTAS_PORTAL.empresaAtual).toBe('/plataforma/empresa-atual');
  });
});
