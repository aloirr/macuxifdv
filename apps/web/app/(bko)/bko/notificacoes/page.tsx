import type { Metadata } from 'next';
import { PaginaNotificacoesBko } from '@/components/notificacoes-bko';

export const metadata: Metadata = { title: 'Notificações' };

/** T-0217: "Ver todas" do sino do BKO (desenho docs/desenho/T-0217.md §7), lista paginada dos comunicados. */
export default function NotificacoesPage() {
  return <PaginaNotificacoesBko />;
}
