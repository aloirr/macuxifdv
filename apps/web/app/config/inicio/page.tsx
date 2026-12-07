import { redirect } from 'next/navigation';

import { INICIO_DO_BKO } from '@/lib/portal';

/** `/config/inicio` redireciona para a Tela de Início única em `/bko`. */
export default function InicioPortalPage(): never {
  redirect(INICIO_DO_BKO);
}
