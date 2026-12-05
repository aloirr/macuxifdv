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
import { Notice } from '@macuxi/ui/web';

import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { retirarEmpresaCriada, TEXTOS_NOVA_EMPRESA } from '@/lib/portal-nova-empresa';

import { CartaoAdmins } from './cartao-admins';
import { CartaoDadosCadastrais } from './cartao-dados-cadastrais';
import { TelaLicencasPortal, type EmpresaParaLicencas } from './tela-licencas-portal';

export interface PropsEmpresaLicencas {
  tenant: string;
  /** Módulos da empresa (lista de empresas), usados na empresa sem plano. */
  modulos: EmpresaResumo['modulos'];
  /** Dados da empresa (contexto `Nome · CÓDIGO` e gravação de módulos em empresa sem plano). */
  empresa?: EmpresaParaLicencas;
  /** Falso para o admin do cliente: somente leitura (RN-CORE-33). */
  timeMacuxi?: boolean;
  /** Chamado após gravar novos módulos na empresa sem plano para atualizar a lista de empresas. */
  aoAtualizarEmpresa?: () => void;
}

export function EmpresaLicencas({ tenant, modulos, empresa, timeMacuxi = true, aoAtualizarEmpresa }: PropsEmpresaLicencas) {
  return (
    <TelaLicencasPortal
      tenant={tenant}
      modulos={modulos}
      empresa={empresa}
      timeMacuxi={timeMacuxi}
      aoAtualizarEmpresa={aoAtualizarEmpresa}
    />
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
    <div data-testid="empresa-pagina.dados" className="flex min-w-0 flex-1 flex-col gap-4">
      <CartaoDadosCadastrais
        tenant={tenant}
        fuso={fuso}
        podeEditarNomeFantasia={timeMacuxi}
        marca={marca}
        administradores={timeMacuxi ? <CartaoAdmins tenant={tenant} fuso={fuso} /> : undefined}
      />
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
