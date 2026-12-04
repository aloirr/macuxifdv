import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConteudoModalAppsAndroid } from './modal-apps-android';

describe('ModalAppsAndroid (03_fdv_modal_apps_1366.png)', () => {
  it('renderiza os 2 cartões (Macuxi Campo e Macuxi Gestão) com ícones, Baixar APK e Copiar link para URLs HTTPS válidas', () => {
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid
        apps={[
          { variante: 'campo', versao: '1.0.48', link: 'https://releases.macuxifdv.com.br/campo-v1.0.48.apk', motivo: null },
          { variante: 'gestao', versao: '1.0.48', link: 'https://releases.macuxifdv.com.br/gestao-v1.0.48.apk', motivo: null },
        ]}
        copiado="campo"
        onCopiar={vi.fn()}
      />,
    );
    expect(html).toContain('Macuxi Campo');
    expect(html).toContain('Vendedor e promotor · Android');
    expect(html).toContain('/marca/icone-campo-128.png');
    expect(html).toContain('Macuxi Gestão');
    expect(html).toContain('Supervisor e gerente · Android');
    expect(html).toContain('/marca/icone-gestao-128.png');
    expect(html).toContain('Baixar APK');
    expect(html).toContain('Link copiado');
    expect(html).toContain('Copiar link');
  });

  it('recusa link inseguro (javascript:/http:) e exibe motivo amigável sem quebrar', () => {
    const html = renderToStaticMarkup(
      <ConteudoModalAppsAndroid
        apps={[
          { variante: 'campo', versao: '1.0.48', link: 'javascript:alert(1)', motivo: null },
          { variante: 'gestao', versao: null, link: null, motivo: 'SEM_PERMISSAO' },
        ]}
        copiado={null}
        onCopiar={vi.fn()}
      />,
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Baixar APK');
    expect(html).toContain('Peça o link de instalação ao administrador da empresa.');
  });
});
