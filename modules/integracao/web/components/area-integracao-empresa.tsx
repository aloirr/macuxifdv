import type { ReactNode } from 'react';
import { Panel } from '@macuxi/ui/web';

function Passo({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
      <span aria-hidden="true" className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-semibold text-white">
        {n}
      </span>
      {children}
    </span>
  );
}

export interface AreaIntegracaoEmpresaProps {
  conectores: ReactNode;
  baixarConector: ReactNode;
  gerarCredencialConector: ReactNode;
  gerarCredencialApi: ReactNode;
  guia: ReactNode;
  credenciais: ReactNode;
  dialogos: ReactNode;
}

/** Conteúdo da área Empresa aprovado na T-0215; a sessão de cada origem fornece os controles. */
export function AreaIntegracaoEmpresa({ conectores, baixarConector, gerarCredencialConector, gerarCredencialApi, guia, credenciais, dialogos }: AreaIntegracaoEmpresaProps) {
  return (
    <div data-testid="integracao.aba" className="grid md:grid-cols-2">
      {/* no topo (R-20261124-090510): ocupa as duas colunas e se separa dos dois lados pelo filete de 1 px */}
      <div data-testid="integracao.topo" className="mb-6 min-w-0 border-b border-line pb-6 md:col-span-2">
        {conectores}
      </div>
      {/* divisória: filete de 1 px (`line`) no meio, da altura do lado mais alto, 24 px de folga; abaixo de 768 px, horizontal */}
      <section aria-labelledby="integracao-conector" className="flex min-w-0 flex-col gap-4 border-b border-line pb-6 md:border-r md:border-b-0 md:pr-6 md:pb-0">
        <h2 id="integracao-conector" className="m-0 text-[20px] font-bold">
          Integração via Conector
        </h2>
        <Panel title={<Passo n={1}>Baixar o Conector</Passo>}>
          {baixarConector}
        </Panel>
        <Panel title={<Passo n={2}>Gerar a credencial</Passo>}>
          {gerarCredencialConector}
        </Panel>
        <Panel title={<Passo n={3}>Instalar o Conector</Passo>}>
          <ol className="m-0 list-decimal space-y-0.5 pl-5 text-[15px]">
            <li>Instale o Conector no servidor do ERP.</li>
            <li>Cole o identificador e a chave na configuração.</li>
            <li>Inicie o serviço.</li>
          </ol>
        </Panel>
      </section>

      <section aria-labelledby="integracao-api" className="flex min-w-0 flex-col gap-4 pt-6 md:pt-0 md:pl-6">
        <h2 id="integracao-api" className="m-0 text-[20px] font-bold">
          Integração via API
        </h2>
        <Panel title="Gerar a credencial">
          {gerarCredencialApi}
        </Panel>
        {guia}
        {credenciais}
      </section>

      {dialogos}
    </div>
  );
}
