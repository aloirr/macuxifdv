import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Backoffice Macuxi', template: '%s · Backoffice Macuxi' },
  description: 'Backoffice Macuxi FDV: shell que monta as páginas dos módulos efetivos do usuário.',
};

/**
 * T-0213: com o teclado do celular aberto, a área da página encolhe (`interactive-widget=resizes-content`); o `dvh` da janela de
 * cadastro do kit acompanha, e o Salvar e o Cancelar ficam à vista acima do teclado.
 */
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1E3350', interactiveWidget: 'resizes-content' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
