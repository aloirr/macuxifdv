'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, ApiRequestError, getToken, useSession } from '@macuxi/platform-sdk/web';
import { ErrorBlock, LoadingBlock, PageHeader, type ResultadoDaCopia } from '@macuxi/ui/web';
import { useClienteDoBko } from '../lib/cliente';
import { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { qk, useSessaoDoBko } from '../lib/queries';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import { BaixarConectorEmpresa, mensagemDaIntegracao } from './downloads-empresa';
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
 * Área Empresa › Integração unificada no BKO (R5, T-0226, T-0227 Fase 4, T-0236):
 * - quem tem `conector.gerenciar` (admin ou concessão explícita) vê a tela de 2 modos
 *   (API REST do Macuxi FDV e Conectar ao Macuxi ERP) com paridade 1:1 com o Macuxi ERP;
 *   o Monitor de sincronização / entidades vai DENTRO do modal Endpoints (`conteudoEntidades`), sem ficar solto embaixo;
 * - quem tem `monitor.ver` sem `conector.gerenciar` (analista) preserva o acesso somente leitura ao Monitor de sincronização.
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

  const secaoMonitor = podeMonitor ? (
    <section
      aria-labelledby="integracao-monitor"
      className="secao-monitor-fdv"
      data-testid="empresa-integracao.monitor"
    >
      <div className="secao-monitor-cab-fdv">
        <h2 id="integracao-monitor" className="secao-monitor-titulo-fdv">
          Monitor de sincronização
        </h2>
        <div className="secao-monitor-origem-fdv">
          <button
            type="button"
            className="link-atalho"
            data-testid="empresa-integracao.atualizar"
            onClick={() => void qc.invalidateQueries({ queryKey: qk.monitor(escopo) })}
          >
            Atualizar
          </button>
        </div>
      </div>
      <MonitorPainel cliente={{ ...cliente, ativo: true, escopo }} tz={sessao.fuso} perfil={sessao.perfil} />
    </section>
  ) : null;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="Integração" />
      {podeGerenciar ? (
        <ControlesIntegracaoEmpresa
          escopo={escopo}
          operacoes={operacoes}
          monitor={{ ...cliente, ativo: false, escopo }}
          fuso={s.user?.fuso ?? sessao.fuso}
          podeCopiar
          aoCopiar={(id, senha) => copiar(operacoes, id, senha)}
          mensagemDoErro={mensagemDaIntegracao}
          baixarConector={<BaixarConectorEmpresa baixar={operacoes.baixarConector} fuso={s.user?.fuso ?? sessao.fuso} />}
          conteudoEntidades={secaoMonitor}
        />
      ) : (
        secaoMonitor
      )}
    </div>
  );
}
