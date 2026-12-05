'use client';

import type { Perfil } from '@macuxi/platform-sdk';
import { Badge, EstadoVazio, Panel, TabelaDados, type ColunaDaTabela } from '@macuxi/ui/web';
import type { LoteListagemItem } from '../../contracts';
import { ROTULO_ENTIDADE } from '../lib/apresentacao';
import { agruparPorEntidade, menuDaEntidade, textoLinhas, textoUltimaCarga, type LinhaEntidade } from '../lib/entidades';
import type { FiltrosMonitor } from '../lib/filtros-url';
import { AutorizarReprocessamento } from './autorizar-reprocessamento';
import { HistoricoDialog } from './historico-dialog';
import { useReprocessoDeLotes } from './use-reprocesso';

/**
 * Integração ERP (RF-INT-04): uma linha por entidade, agregando os lotes recentes. "Reprocessar" só aparece com falha reprocessável
 * (RN-INT-15) e, sem `lote.reprocessar`, pede a senha de quem autoriza (RN-INT-16); "Visualizar log" abre o histórico de lotes da entidade. As duas
 * ações ficam no menu "⋯" da linha; no quadro estreito ficam Entidade, Situação e "⋯" (R2-3). A API revalida licença, perfil e tenant.
 */
export function EntidadesPanel({
  lotes,
  filtros,
  mudar,
  tz,
  perfil,
}: {
  lotes: readonly LoteListagemItem[];
  filtros: FiltrosMonitor;
  mudar: (patch: Partial<FiltrosMonitor>) => void;
  tz: string;
  perfil: Perfil | null;
}) {
  const reprocesso = useReprocessoDeLotes(lotes, tz, perfil);
  const linhas = agruparPorEntidade(lotes);
  const aberta = linhas.find((l) => l.entidade === filtros.historico) ?? null;

  const colunas: ReadonlyArray<ColunaDaTabela<LinhaEntidade>> = [
    { id: 'entidade', titulo: 'Entidade', celula: (l) => ROTULO_ENTIDADE[l.entidade], texto: (l) => ROTULO_ENTIDADE[l.entidade] },
    { id: 'ultima', titulo: 'Última carga', naoQuebra: true, prioridade: 3, celula: (l) => textoUltimaCarga(l, tz), texto: (l) => textoUltimaCarga(l, tz) },
    { id: 'situacao', titulo: 'Situação', naoQuebra: true, celula: (l) => (l.comFalha ? <Badge tone="danger">Com falha</Badge> : <span className="text-ink">Em dia</span>) },
    { id: 'linhas', titulo: 'Linhas integradas', numero: true, naoQuebra: true, prioridade: 2, celula: (l) => textoLinhas(l.lotes[0]!.status, l.lotes[0]!.recebidas, l.lotes[0]!.com_erro) },
  ];

  return (
    <>
      <Panel label="Entidades">
        <TabelaDados
          colunas={colunas}
          linhas={linhas}
          chave={(l) => l.entidade}
          rotulo="Entidades"
          acoes={(l) =>
            menuDaEntidade(l, {
              reprocessando: reprocesso.reprocessando,
              aoReprocessar: reprocesso.iniciar,
              aoAbrirHistorico: () => mudar({ historico: l.entidade }),
            })
          }
          testId="integracao.entidades"
          linhaTestId={(l) => `integracao.entidade.${l.entidade}`}
          vazio={<EstadoVazio semBorda titulo="Nenhum lote recebido ainda." testId="integracao.entidades.vazio" />}
        />
      </Panel>

      <HistoricoDialog
        linha={aberta}
        oculto={filtros.lote !== ''}
        tz={tz}
        reprocessando={reprocesso.reprocessando}
        onReprocessar={(ids) => {
          mudar({ historico: '' });
          reprocesso.iniciar(ids);
        }}
        onVerErros={(loteId) => mudar({ lote: loteId })}
        onClose={() => mudar({ historico: '' })}
      />

      <AutorizarReprocessamento {...reprocesso.autorizacao} />
    </>
  );
}
