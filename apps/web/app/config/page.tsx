import { redirect } from 'next/navigation';

import { INICIO_DO_BKO } from '@/lib/portal';

/** Raiz `/config` redireciona para a entrada única `/bko`. */
export default function PortalPage(): never {
  redirect(INICIO_DO_BKO);
}
