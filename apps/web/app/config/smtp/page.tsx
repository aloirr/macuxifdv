import { redirect } from 'next/navigation';

/**
 * Rota legada `/config/smtp` (T-0254):
 * Unificada na aba `Servidor SMTP` de `Plataforma › E-mail` (`/config/email?aba=smtp`).
 */
export default function PaginaSmtpPlataforma() {
  redirect('/config/email?aba=smtp');
}
