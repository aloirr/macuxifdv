import type { ReactNode } from 'react';
import { Panel } from '@macuxi/ui/web';

export interface AreaIntegracaoEmpresaProps {
  conectores: ReactNode;
  /** @deprecated Substituído por `guiaConector`; mantido opcional para transição retrocompatível entre PRs. */
  baixarConector?: ReactNode;
  gerarCredencialConector: ReactNode;
  gerarCredencialApi: ReactNode;
  guiaConector?: ReactNode;
  guia: ReactNode;
  credenciais: ReactNode;
  dialogos: ReactNode;
}

/**
 * Nova tela Integração (T-0235): grade simétrica 2 colunas × 4 linhas alinhadas em desktop (`md:`),
 * sem card solto no topo e sem passos numerados redundantes:
 * - Linha 1: Integração via Conector | Integração via API
 * - Linha 2: tabela Conectores       | tabela Credenciais
 * - Linha 3: Gerar a credencial      | Gerar a credencial (alturas igualadas)
 * - Linha 4: Guia do Conector        | Guia da API (alturas igualadas)
 * No mobile (`< md`), a ordem natural do DOM empilha todo o bloco Conector, uma divisória horizontal e todo o bloco API.
 */
export function AreaIntegracaoEmpresa({
  conectores,
  baixarConector,
  gerarCredencialConector,
  gerarCredencialApi,
  guiaConector,
  guia,
  credenciais,
  dialogos,
}: AreaIntegracaoEmpresaProps) {
  const blocoGuiaConector =
    guiaConector ??
    (baixarConector ? (
      <Panel title="Guia" className="h-full flex-1">
        {baixarConector}
      </Panel>
    ) : null);

  return (
    <div data-testid="integracao.aba" className="grid grid-cols-1 md:grid-cols-2">
      {/* Coluna 1 — Integração via Conector (no mobile, vem primeiro na ordem natural do DOM) */}
      <div className="min-w-0 pb-4 md:col-start-1 md:row-start-1 md:border-r md:border-line md:pr-6">
        <h2 id="integracao-conector" className="m-0 text-[20px] font-bold text-accent-ink">
          Integração via Conector
        </h2>
      </div>

      <div
        data-testid="integracao.coluna-conector.conectores"
        className="flex min-w-0 flex-col pb-4 md:col-start-1 md:row-start-2 md:border-r md:border-line md:pr-6"
      >
        {conectores}
      </div>

      <div
        data-testid="integracao.coluna-conector.gerar"
        className="flex min-w-0 flex-col pb-4 md:col-start-1 md:row-start-3 md:border-r md:border-line md:pr-6"
      >
        <Panel title="Gerar a credencial" className="h-full flex-1">
          {gerarCredencialConector}
        </Panel>
      </div>

      <div
        data-testid="integracao.coluna-conector.guia"
        className="flex min-w-0 flex-col pb-6 md:col-start-1 md:row-start-4 md:border-r md:border-line md:pr-6 md:pb-0"
      >
        {blocoGuiaConector}
      </div>

      {/* Divisória horizontal no mobile entre Conector e API */}
      <hr aria-hidden="true" className="my-0 border-0 border-t border-line md:hidden" />

      {/* Coluna 2 — Integração via API (alinhada linha a linha com a Coluna 1 em desktop) */}
      <div className="min-w-0 pt-6 pb-4 md:col-start-2 md:row-start-1 md:pt-0 md:pl-6">
        <h2 id="integracao-api" className="m-0 text-[20px] font-bold text-accent-ink">
          Integração via API
        </h2>
      </div>

      <div
        data-testid="integracao.coluna-api.credenciais"
        className="flex min-w-0 flex-col pb-4 md:col-start-2 md:row-start-2 md:pl-6"
      >
        {credenciais}
      </div>

      <div
        data-testid="integracao.coluna-api.gerar"
        className="flex min-w-0 flex-col pb-4 md:col-start-2 md:row-start-3 md:pl-6"
      >
        <Panel title="Gerar a credencial" className="h-full flex-1">
          {gerarCredencialApi}
        </Panel>
      </div>

      <div data-testid="integracao.coluna-api.guia" className="flex min-w-0 flex-col md:col-start-2 md:row-start-4 md:pl-6">
        {guia}
      </div>

      {dialogos}
    </div>
  );
}
