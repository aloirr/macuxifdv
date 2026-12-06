'use client';

import { useState } from 'react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, ApiRequestError, getToken, useSession } from '@macuxi/platform-sdk/web';
import { Button, ErrorBlock, LoadingBlock, PageHeader, RodapeFixo, type ResultadoDaCopia } from '@macuxi/ui/web';
import { useClienteDoBko } from '../lib/cliente';
import { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { qk, useSessaoDoBko } from '../lib/queries';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import { mensagemDaIntegracao } from './downloads-empresa';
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
 * Área Empresa › Integração unificada no BKO (R5, T-0226, T-0236, Simulação Enxuta v4):
 * - quem tem `conector.gerenciar` (admin ou concessão explícita) vê a tela limpa e agnóstica em Tabela Modelo 1;
 *   o Monitor de sincronização / entidades vai dentro do modal Endpoints (`conteudoEntidades`), sem ficar solto embaixo;
 * - quem tem `monitor.ver` sem `conector.gerenciar` (analista) preserva o acesso somente leitura ao Monitor de sincronização
 *   com o botão padrão "Atualizar" consolidado no `RodapeFixo`.
 */
export function EmpresaIntegracaoPage() {
  const s = useSession<{
    id: string;
    tenant_id?: string;
    fuso?: string;
    empresa_nome?: string | null;
    empresa_codigo?: string | null;
    tenant_nome?: string | null;
    tenant_codigo?: string | null;
  }>();
  const sessao = useSessaoDoBko();
  const cliente = useClienteDoBko();
  const qc = useQueryClient();
  const podeGerenciar = usePode('conector.gerenciar');
  const podeMonitor = usePode('monitor.ver');
  const escopo = s.status === 'authenticated' ? escopoDaEmpresa(s.user, s.token) : null;
  const [atualizandoMonitor, setAtualizandoMonitor] = useState(false);
  const buscandoMonitor = useIsFetching({ queryKey: qk.monitor(escopo || '') }) > 0;
  if (s.status === 'loading') return <LoadingBlock />;
  if (!escopo || (!podeGerenciar && !podeMonitor)) {
    return <ErrorBlock message="A integração da empresa requer acesso à integração na sessão da empresa." />;
  }
  const operacoes = servicoIntegracaoDaEmpresa(api, () => escopoDaEmpresa(s.user, getToken() ?? '') === escopo);
  const empresaNome = s.user?.empresa_nome ?? s.user?.tenant_nome ?? null;
  const empresaCodigo = s.user?.empresa_codigo ?? s.user?.tenant_codigo ?? null;
  const monitorCarregando = atualizandoMonitor || buscandoMonitor;

  const atualizarMonitor = () => {
    setAtualizandoMonitor(true);
    void qc.refetchQueries({ queryKey: qk.monitor(escopo), type: 'active' }).finally(() => setAtualizandoMonitor(false));
  };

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
          empresaNome={empresaNome}
          empresaCodigo={empresaCodigo}
          podeCopiar
          aoCopiar={(id, senha) => copiar(operacoes, id, senha)}
          mensagemDoErro={mensagemDaIntegracao}
          conteudoEntidades={secaoMonitor}
        />
      ) : (
        <>
          {secaoMonitor}
          <RodapeFixo testId="empresa-integracao.rodape" rotulo="Ações da integração">
            <Button
              variant="secondary"
              disabled={monitorCarregando}
              data-testid="empresa-integracao.atualizar"
              onClick={atualizarMonitor}
            >
              {monitorCarregando ? 'Atualizando…' : 'Atualizar'}
            </Button>
          </RodapeFixo>
        </>
      )}
    </div>
  );
}
