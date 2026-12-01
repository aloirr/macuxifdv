'use client';

/**
 * Linha "Apps Macuxi" do Início do BKO (T-0218; RN-CORE-64), logo depois de "Precisa de você": os dois ícones, "Apps Macuxi · versão X disponível"
 * e "Ver e baixar" (leva a `/apps`). Não é alerta. Sem versão vigente ou com falha de leitura, a linha não aparece.
 * testIDs: `inicio-bko.apps` · `inicio-bko.apps.ver`.
 */
import Link from 'next/link';
import { classesDoBotao, cx } from '@macuxi/ui/web';
import type { NovidadesAppsResposta } from '../../../contracts';
import { CAMINHO_APPS, ICONE_APP, versaoParaInicio } from '../../lib/apps-macuxi';
import { useNovidadesApps } from './apps-macuxi-page';

export function LinhaAppsView({ apps }: { apps: NovidadesAppsResposta['apps'] }) {
  const versao = versaoParaInicio(apps);
  if (!versao) return null;
  return (
    <section
      aria-label="Apps Macuxi"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4"
      data-testid="inicio-bko.apps"
    >
      <span className="flex shrink-0 gap-2" aria-hidden>
        <img src={ICONE_APP.campo} alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
        <img src={ICONE_APP.gestao} alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
      </span>
      <span className="min-w-0 flex-1 text-[15px] text-ink">
        <strong>Apps Macuxi</strong> · versão {versao} disponível
      </span>
      <Link
        href={CAMINHO_APPS}
        data-testid="inicio-bko.apps.ver"
        className={cx(
          classesDoBotao('secondary', 'sm'),
          'min-h-11 basis-full justify-center no-underline sm:basis-auto',
        )}
      >
        Ver e baixar
      </Link>
    </section>
  );
}

export function LinhaAppsInicio() {
  const q = useNovidadesApps();
  return q.data ? <LinhaAppsView apps={q.data.apps} /> : null;
}
