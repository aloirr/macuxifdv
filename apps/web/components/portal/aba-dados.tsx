'use client';

/**
 * Aba "Dados" da empresa no portal `config.` (R-20261124-090510; desenho docs/desenho/empresa-zerar.md §6.4): uma tabela só, uma linha
 * por entidade do Hub (`MonitorDetalhes`), com a situação e a hora da última carga, os registros, a última alteração no ERP e o que
 * corrigir no ERP. O "⋯" da linha leva, nesta ordem, "Visualizar log" (só com lote recebido; T-0215, RF-INT-04: o histórico de lotes
 * da entidade e o "Ver erros" de cada lote, no `LogDaEntidade` do módulo, a mesma peça do monitor do BKO; nenhuma outra tabela de lotes
 * na aba), "Reprocessar" (só com lote a reprocessar, RN-INT-15; o super-admin age como `admin`, direto) e "Zerar dados" (perigo; só com
 * dados no Hub; ADR 0068, RN-PLA-12). Só o time da Macuxi vê a aba (a API recusa os detalhes ao cliente).
 * Depois de fechar o log, reprocessar ou zerar, o cache do monitor desta empresa é invalidado.
 */
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ROTULO_ENTIDADE, type Entidade, type EntidadeDetalhe } from '@macuxi/integracao/contracts';
import {
  chaveDoCacheIntegracao,
  LogDaEntidade,
  reprocessarEntidadeNoPortal,
  useMonitorDetalhes,
} from '@macuxi/integracao/web';
import type { EntidadeZerar } from '@macuxi/platform-sdk';
import {
  Badge,
  ErrorBlock,
  LoadingBlock,
  Panel,
  RodapeFixo,
  TabelaDados,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';

import { mensagemDoErro } from '@/lib/portal-api';
import { TEXTOS_ZERAR } from '@/lib/portal-empresa-zerar';
import {
  celulasDaEntidade,
  clienteDoPortal,
  ehEntidadeZerar,
  situacaoDaEntidade,
  temDadosNoHub,
} from '@/lib/portal-monitor';

import { BotaoAtualizar } from './botao-atualizar';
import { DialogoZerar } from './dialogo-zerar';

/**
 * Ações do "⋯" da entidade, nesta ordem: "Visualizar log" com lote recebido (T-0215); "Reprocessar" com lote a reprocessar (RN-INT-15);
 * "Zerar dados" com dados no Hub (ADR 0068). Sem nenhuma, a lista vazia esconde o menu.
 */
export function acoesDaEntidade(x: EntidadeDetalhe): Array<'log' | 'reprocessar' | 'zerar'> {
  const ids: Array<'log' | 'reprocessar' | 'zerar'> = [];
  if (x.ultimo_lote) ids.push('log');
  if (x.lotes_reprocessaveis.length > 0) ids.push('reprocessar');
  if (temDadosNoHub(x) && ehEntidadeZerar(x.entidade)) ids.push('zerar');
  return ids;
}

export function AbaDados({
  empresa,
  semPainel = false,
}: {
  empresa: { id: string; codigo: string; razao_social: string; fuso: string };
  /** Quando exibida dentro do modal Endpoints da API, evita borda de Panel duplicada. */
  semPainel?: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const cliente = useMemo(() => clienteDoPortal(empresa.id, true), [empresa.id]);
  const detalhes = useMonitorDetalhes(cliente);
  const [zerar, setZerar] = useState<EntidadeZerar | null>(null);
  const [log, setLog] = useState<Entidade | null>(null);
  const [reprocessando, setReprocessando] = useState(false);
  const tz = empresa.fuso;
  const atualizar = () => void qc.invalidateQueries({ queryKey: chaveDoCacheIntegracao(cliente.escopo) });

  const reprocessar = async (ids: readonly string[]) => {
    setReprocessando(true);
    try {
      const a = await reprocessarEntidadeNoPortal(cliente, ids, (e) => mensagemDoErro(e));
      toast(a.tom, a.texto);
    } finally {
      setReprocessando(false);
      atualizar();
    }
  };

  const colunas: ReadonlyArray<ColunaDaTabela<EntidadeDetalhe>> = [
    {
      id: 'entidade',
      titulo: 'Entidade',
      largura: '20%',
      celula: (d) => ROTULO_ENTIDADE[d.entidade],
      texto: (d) => ROTULO_ENTIDADE[d.entidade],
    },
    {
      id: 'situacao',
      titulo: 'Situação',
      largura: '12%',
      celula: (d) => {
        const s = situacaoDaEntidade(d);
        if (!s) return null;
        return s.tom ? <Badge tone={s.tom}>{s.rotulo}</Badge> : <span className="text-ink">{s.rotulo}</span>;
      },
    },
    {
      id: 'carga',
      titulo: 'Última carga',
      largura: '15%',
      numero: true,
      prioridade: 2,
      celula: (d) => celulasDaEntidade(d, tz).carga,
    },
    {
      id: 'registros',
      titulo: 'Registros',
      largura: '22%',
      numero: true,
      prioridade: 2,
      celula: (d) => celulasDaEntidade(d, tz).registros,
    },
    {
      id: 'cursor',
      titulo: 'Última alteração',
      largura: '14%',
      numero: true,
      prioridade: 3,
      celula: (d) => celulasDaEntidade(d, tz).cursor,
    },
    {
      id: 'corrigir',
      titulo: 'Corrigir no ERP',
      largura: '17%',
      prioridade: 2,
      celula: (d) => celulasDaEntidade(d, tz).corrigir,
      texto: (d) => celulasDaEntidade(d, tz).corrigir,
    },
  ];
  const acoesDaLinha = (x: EntidadeDetalhe): AcaoDoMenu[] => {
    const e = x.entidade;
    return acoesDaEntidade(x).map((id): AcaoDoMenu => {
      if (id === 'log')
        return {
          id,
          rotulo: 'Visualizar log',
          aoEscolher: () => setLog(e),
          testId: `dados.entidade.log.${e}`,
        };
      if (id === 'reprocessar')
        return {
          id,
          rotulo: 'Reprocessar',
          desligada: reprocessando,
          aoEscolher: () => void reprocessar(x.lotes_reprocessaveis),
          testId: `dados.entidade.reprocessar.${e}`,
        };
      return {
        id,
        rotulo: TEXTOS_ZERAR.zerar,
        perigo: true,
        aoEscolher: () => {
          if (ehEntidadeZerar(e)) setZerar(e);
        },
        testId: `dados.entidade.zerar.${e}`,
      };
    });
  };

  const d = detalhes.data;
  return (
    <>
      <div data-testid="dados.aba" className="flex min-w-0 flex-col gap-4">
        {detalhes.isPending && <LoadingBlock />}
        {detalhes.isError && (
          <ErrorBlock message={mensagemDoErro(detalhes.error)} onRetry={() => void detalhes.refetch()} />
        )}
        {d &&
          (semPainel ? (
            <TabelaDados
              comMoldura
              colunas={colunas}
              linhas={d.entidades}
              chave={(x) => x.entidade}
              rotulo="Dados por entidade"
              acoes={acoesDaLinha}
              vazio="Nenhuma entidade no Hub."
              testId="dados.entidades"
              linhaTestId={(x) => `dados.entidade.${x.entidade}`}
            />
          ) : (
            <Panel label="Dados por entidade">
              <TabelaDados
                colunas={colunas}
                linhas={d.entidades}
                chave={(x) => x.entidade}
                rotulo="Dados por entidade"
                acoes={acoesDaLinha}
                vazio="Nenhuma entidade no Hub."
                testId="dados.entidades"
                linhaTestId={(x) => `dados.entidade.${x.entidade}`}
              />
            </Panel>
          ))}
        {log && (
          <LogDaEntidade
            cliente={cliente}
            entidade={log}
            tz={tz}
            perfil="admin"
            aoFechar={() => {
              setLog(null);
              atualizar();
            }}
          />
        )}
        {zerar && (
          <DialogoZerar
            empresa={empresa}
            entidades={[zerar]}
            aoFechar={() => setZerar(null)}
            aoTerminar={atualizar}
          />
        )}
      </div>
      {!semPainel && (
        <RodapeFixo>
          <BotaoAtualizar
            testId="dados.atualizar"
            atualizando={detalhes.isFetching}
            aoAtualizar={() => detalhes.refetch()}
          />
        </RodapeFixo>
      )}
    </>
  );
}
