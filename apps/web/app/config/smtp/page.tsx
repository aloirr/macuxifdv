import type { Metadata } from 'next';
import { TelaSmtp } from '@/components/portal/tela-smtp';

export const metadata: Metadata = { title: 'E-mail (SMTP)' };

/** Painel E-mail transacional (SMTP) no portal Plataforma (exclusivo Master). */
export default function PaginaSmtpPlataforma() {
  return <TelaSmtp modo="plataforma" />;
}
