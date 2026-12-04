'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, ApiRequestError, getToken, useSession } from '@macuxi/platform-sdk/web';
import { ErrorBlock, LoadingBlock, MenuAcoes, PageHeader, type ResultadoDaCopia } from '@macuxi/ui/web';
import { useClienteDoBko } from '../lib/cliente';
import { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { qk, useSessaoDoBko } from '../lib/queries';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import { BaixarConectorEmpresa, GuiaEmpresa, mensagemDaIntegracao } from './downloads-empresa';
import { MonitorPainel } from './monitor-painel';

async function copiar(operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>, id: string, senha: string): Promise<ResultadoDaCopia> {
  try {
    const { chave } = await operacoes.copiarChave(id, senha);
    return { chave };
  } catch (erro) {
    if (erro instanceof ApiRequestError) {
      if (erro.status === 422) return { recusa: 'senha_incorreta' };
      if (erro.status === 429) return { recusa: 'bloqueado' };
      if (erro.status === 409) return { recusa: 'nao_copiavel' };
    }
    return { recusa: 'indisponivel' };
  }
}

/**
 * Área Empresa › Integração unificada no BKO (R5, T-0226):
 * - quem tem `conector.gerenciar` (admin ou concessão explícita) vê os controles de Conector e API;
 * - quem tem `monitor.ver` (admin e analista) vê o monitor de cargas (`MonitorPainel`), preservando o acesso do analista.
 */
export function EmpresaIntegracaoPage() {
  const s = useSession<{ id: string; tenant_id?: string; fuso?: string }>();
  const sessao = useSessaoDoBko();
  const cliente = useClienteDoBko();
  const qc = useQueryClient();
  const podeGerenciar = usePode('conector.gerenciar');
  const podeMonitor = usePode('monitor.ver');
  if (s.status === 'loading') return <LoadingBlock />;
  const escopo = s.status === 'authenticated' && escopoDaEmpresa(s.user, s.token);
  if (!escopo || (!podeGerenciar && !podeMonitor)) {
    return <ErrorBlock message="A integração da empresa requer acesso à integração na sessão da empresa." />;
  }
  const operacoes = servicoIntegracaoDaEmpresa(api, () => escopoDaEmpresa(s.user, getToken() ?? '') === escopo);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Integração"
        actions={
          podeMonitor ? (
            <MenuAcoes
              variante="acoes"
              rotulo="Ações da integração"
              testId="empresa-integracao.acoes"
              acoes={[
                {
                  id: 'atualizar',
                  rotulo: 'Atualizar monitor',
                  aoEscolher: () => void qc.invalidateQueries({ queryKey: qk.monitor(escopo) }),
                  testId: 'empresa-integracao.atualizar',
                },
              ]}
            />
          ) : undefined
        }
      />
      {podeGerenciar ? (
        <ControlesIntegracaoEmpresa
          escopo={escopo} operacoes={operacoes} monitor={{ ...cliente, ativo: false, escopo }} fuso={s.user?.fuso}
          verDetalhesTecnicos={false} podeCopiar aoCopiar={(id, senha) => copiar(operacoes, id, senha)} mensagemDoErro={mensagemDaIntegracao}
          baixarConector={<BaixarConectorEmpresa baixar={operacoes.baixarConector} fuso={s.user?.fuso} />} guia={<GuiaEmpresa />}
        />
      ) : null}
      {podeMonitor ? (
        <section aria-labelledby="integracao-monitor" className="flex flex-col gap-3" data-testid="empresa-integracao.monitor">
          <h2 id="integracao-monitor" className="m-0 text-[20px] font-bold">Monitor de cargas</h2>
          <MonitorPainel cliente={{ ...cliente, ativo: true, escopo }} tz={sessao.fuso} perfil={sessao.perfil} />
        </section>
      ) : null}
    </div>
  );
}
