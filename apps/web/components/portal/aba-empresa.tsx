'use client';

/**
 * Empresa › Dados cadastrais e Empresa › Licenças do portal Plataforma (T-0214; spec docs/design/T-0214/README.md §4 e §7), da
 * empresa do seletor. Antes eram as duas colunas da aba "Empresa" da ficha (planos-assinatura 03 e 04; portal-config-enxuto §8 e
 * §11.4); os cartões são os mesmos. "Trocar de plano", "Escolher plano", Administradores e o nome fantasia são só do time Macuxi
 * (`timeMacuxi`, padrão); o admin do cliente, enquanto a página dele não existe no BKO, só vê (RN-CORE-33).
 * - `EmpresaLicencas`: o cartão "Plano {nome}" e, abaixo dele, só para o admin do cliente, o link "Baixar os apps" para a página
 *   `/apps` do BKO (T-0218: o download dos apps fica só lá; o time Macuxi não tem sessão do BKO na empresa e não vê o link).
 *   Empresa sem plano (a ficha dá 404: `SEM_ASSINATURA` ou servidor com `MACUXI_PLANOS` desligado): o cartão "Módulos
 *   licenciados" de antes, com "Escolher plano" no título quando os planos estão ligados (v1.0.27) e `semPlano` dentro dele (o
 *   "Acrescentar módulos" do passo antigo, RD-2613).
 * - `EmpresaDados`: "Dados da empresa" (ADR 0075) e "Administradores" à esquerda; `marca` (o cartão "Logo") à direita.
 * `AvisoEmpresaCriada`: o aviso de sucesso da Nova empresa (§4), uma vez, no topo de Dados cadastrais da empresa recém-criada.
 * testIDs: empresa-pagina.licencas, empresa-pagina.apps, empresa-pagina.dados, empresa-pagina.criada.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { classesDoBotao, cx, IconDownload, Notice } from '@macuxi/ui/web';

import { ehRotaAusente } from '@/lib/portal-api';
import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { retirarEmpresaCriada, TEXTOS_NOVA_EMPRESA } from '@/lib/portal-nova-empresa';
import { fichaSemPlano } from '@/lib/portal-planos';

import { CartaoAdmins } from './cartao-admins';
import { CartaoDadosCadastrais } from './cartao-dados-cadastrais';
import { CartaoModulosLicenciados } from './cartao-modulos-licenciados';
import { CartaoPlano, EscolherPlano, useFicha } from './cartao-plano';

/** Página "Apps Macuxi" do BKO (T-0218, `modules/core/web`): novidades e download do Campo e do Gestão, com a sessão do BKO. */
export const PAGINA_APPS_MACUXI = '/apps';

export interface PropsEmpresaLicencas {
  tenant: string;
  /** Módulos da empresa (lista de empresas), para o cartão "Módulos licenciados" da empresa sem plano. */
  modulos: EmpresaResumo['modulos'];
  /** Só na empresa sem plano: dentro do cartão "Módulos licenciados" (RD-2613); com "Escolher plano" no cartão, a ação dele é secundária. */
  semPlano?: (comEscolher: boolean) => ReactNode;
  /** Falso para o admin do cliente: só vê (sem "Trocar de plano", "Escolher plano" nem `semPlano`). */
  timeMacuxi?: boolean;
}

export function EmpresaLicencas({ tenant, modulos, semPlano, timeMacuxi = true }: PropsEmpresaLicencas) {
  const ficha = useFicha(tenant);
  const sem = ficha.isError && fichaSemPlano(ficha.error);
  // "Escolher plano" só com os planos ligados: o 404 de rota (`MACUXI_PLANOS` desligado) não tem catálogo
  const podeEscolher = sem && timeMacuxi && !ehRotaAusente(ficha.error);
  const principal = sem ? (
    <CartaoModulosLicenciados modulos={modulos} acao={podeEscolher ? <EscolherPlano tenant={tenant} /> : undefined}>
      {timeMacuxi && semPlano?.(podeEscolher)}
    </CartaoModulosLicenciados>
  ) : (
    <CartaoPlano tenant={tenant} podeTrocar={timeMacuxi} />
  );
  return (
    <div data-testid="empresa-pagina.licencas" data-sem-plano={sem ? 'sim' : undefined} className="grid items-start gap-4 md:grid-cols-[1.25fr_1fr]">
      <div className="flex min-w-0 flex-col gap-4">
        {principal}
        {!timeMacuxi && (
          <a data-testid="empresa-pagina.apps" href={PAGINA_APPS_MACUXI} className={cx(classesDoBotao('secondary'), 'min-h-11 self-start no-underline')}>
            <IconDownload size={16} /> Baixar os apps
          </a>
        )}
      </div>
    </div>
  );
}

export function EmpresaDados({
  tenant,
  fuso,
  marca,
  timeMacuxi = true,
}: {
  tenant: string;
  fuso: string;
  marca?: ReactNode;
  /** Falso para o admin do cliente: sem Administradores e sem editar o nome fantasia (RN-CORE-33). */
  timeMacuxi?: boolean;
}) {
  return (
    <div data-testid="empresa-pagina.dados" className="grid items-start gap-4 md:grid-cols-[1.25fr_1fr]">
      <div className="flex min-w-0 flex-col gap-4">
        <CartaoDadosCadastrais tenant={tenant} podeEditarNomeFantasia={timeMacuxi} />
        {timeMacuxi && <CartaoAdmins tenant={tenant} fuso={fuso} />}
      </div>
      <div className="flex min-w-0 flex-col gap-4">{marca}</div>
    </div>
  );
}

/** "Empresa criada." (§4; o código já está no cabeçalho, RD-2614): uma vez, fechável, só logo depois do "Criar empresa" nesta aba do navegador. */
export function AvisoEmpresaCriada({ tenant }: { tenant: string }) {
  const [codigo, setCodigo] = useState<string | null>(null);
  useEffect(() => {
    const c = retirarEmpresaCriada(tenant);
    if (c) setCodigo(c);
  }, [tenant]);
  if (!codigo) return null;
  return (
    <div data-testid="empresa-pagina.criada" aria-live="polite">
      <Notice tone="success" onClose={() => setCodigo(null)}>
        {TEXTOS_NOVA_EMPRESA.criada}
      </Notice>
    </div>
  );
}
