'use client';

import { useState } from 'react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  Dialog,
  formatDataHoraCurta,
  useToast,
  type ColunaDaTabela,
  TabelaDados,
} from '@macuxi/ui/web';
import type { LoteListagemItem } from '../../contracts';
import { podeCancelarLote } from '../../domain';
import { ROTULO_ENTIDADE, rotuloDoLote, tomDoLote } from '../lib/apresentacao';
import { falhouEm, horaDaFalha, textoComErro, textoLinhas, type LinhaEntidade } from '../lib/entidades';
import { useCancelarLote } from '../lib/queries';

/**
 * Larguras fixas das colunas (T-0215; medidas no navegador: 15 px, tabular-nums, célula com 10 px de respiro de cada lado). O diálogo é
 * `extra-larga` (880 px, quadro de 840 px) e a Situação fica com o que sobra (~268 px, cabe "Concluído com avisos"):
 * - data (`dd/mm hh:mm`, 91 px de texto) 116; vale para Recebido e Falhou, que vira `dd/mm hh:mm` se falhou em outro dia;
 * - Linhas ("12.500 de 12.500", 131 px) 156; Com erro (cabeçalho "Com erro", 54 px, e "12.500", 53 px) 92;
 * - ações ("Ver erros" e "Cancelar", 72 px cada) 92.
 */
const LARGURA_DATA = '116px';
const LARGURA_LINHAS = '156px';
const LARGURA_COM_ERRO = '92px';
const LARGURA_ACOES = '92px';

/**
 * Log da entidade, "Visualizar log" (RF-INT-04, T-0215): o histórico dos lotes recentes dela, "Ver erros" abre os erros do lote e "Reprocessar os n lotes" refaz os que
 * podem ser refeitos (RN-INT-15). Lote em andamento leva "Cancelar", com confirmação.
 */
export function HistoricoDialog({
  linha,
  oculto,
  tz,
  reprocessando,
  onReprocessar,
  onVerErros,
  onClose,
}: {
  linha: LinhaEntidade | null;
  /** Gaveta de erros aberta por cima: o log some e volta ao fechá-la. */
  oculto: boolean;
  tz: string;
  reprocessando: boolean;
  onReprocessar: (loteIds: readonly string[]) => void;
  onVerErros: (loteId: string) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const cancelar = useCancelarLote();
  const [cancelando, setCancelando] = useState<LoteListagemItem | null>(null);

  const colunas: ReadonlyArray<ColunaDaTabela<LoteListagemItem>> = [
    {
      id: 'recebido',
      titulo: 'Recebido',
      // largura fixa: "30/11 14:48" em 15 px com algarismos de mesma largura cabe inteira, no diálogo de 880 px e na folha de 390 px
      largura: LARGURA_DATA,
      celula: (l) => <span className="tabular-nums whitespace-nowrap">{formatDataHoraCurta(l.recebido_em, tz)}</span>,
    },
    {
      id: 'falhou',
      titulo: 'Falhou',
      prioridade: 2,
      largura: LARGURA_DATA,
      celula: (l) => {
        const f = falhouEm(l);
        return f ? <span className="tabular-nums whitespace-nowrap">{horaDaFalha(f, l.recebido_em, tz)}</span> : '';
      },
    },
    {
      id: 'situacao',
      titulo: 'Situação',
      celula: (l) => <Badge tone={tomDoLote(l.status)}>{rotuloDoLote(l.status)}</Badge>,
    },
    {
      id: 'linhas',
      titulo: 'Linhas',
      numero: true,
      prioridade: 2,
      largura: LARGURA_LINHAS,
      celula: (l) => textoLinhas(l.status, l.recebidas, l.com_erro),
    },
    {
      id: 'comerro',
      titulo: 'Com erro',
      numero: true,
      prioridade: 2,
      largura: LARGURA_COM_ERRO,
      celula: (l) => textoComErro(l.status, l.com_erro),
    },
    {
      id: 'acoes',
      titulo: '',
      largura: LARGURA_ACOES,
      celula: (l) => (
        <span className="flex justify-end gap-3">
          {podeCancelarLote(l.status) && (
            <Button
              variant="link"
              onClick={() => setCancelando(l)}
              data-testid={`integracao.lote.cancelar.${l.lote_id}`}
            >
              Cancelar
            </Button>
          )}
          {(l.status === 'falhou' || l.com_erro > 0) && (
            <Button
              variant="link"
              onClick={() => onVerErros(l.lote_id)}
              data-testid={`integracao.lote.ver-erros.${l.lote_id}`}
            >
              Ver erros
            </Button>
          )}
        </span>
      ),
    },
  ];

  const aRefazer = linha?.reprocessaveis ?? [];

  return (
    <>
      <Dialog
        open={linha !== null && cancelando === null && !oculto}
        title={linha ? `Log — ${ROTULO_ENTIDADE[linha.entidade]}` : ''}
        largura="extra-larga"
        subtitle={linha?.lotes[0]?.conector_id}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Fechar</Button>
            {aRefazer.length > 0 && (
              <Button
                variant="primary"
                disabled={reprocessando}
                onClick={() => onReprocessar(aRefazer)}
                data-testid="integracao.historico.reprocessar"
              >
                {aRefazer.length === 1 ? 'Reprocessar o lote' : `Reprocessar os ${aRefazer.length} lotes`}
              </Button>
            )}
          </>
        }
      >
        {linha && (
          <div className="flex flex-col gap-3" data-testid="integracao.historico">
            <TabelaDados
              colunas={colunas}
              linhas={linha.lotes}
              chave={(l) => l.lote_id}
              rotulo="Lotes da entidade"
              testId="integracao.historico.lotes"
            />
          </div>
        )}
      </Dialog>

      <Dialog
        open={cancelando !== null}
        title="Cancelar este lote?"
        onClose={() => setCancelando(null)}
        footer={
          <>
            <Button onClick={() => setCancelando(null)}>Voltar</Button>
            <Button
              variant="danger"
              disabled={cancelar.isPending}
              data-testid="integracao.cancelar.confirmar"
              onClick={() =>
                cancelando &&
                cancelar.mutate(cancelando.lote_id, {
                  onSuccess: () => {
                    toast('success', 'Lote cancelado.');
                    setCancelando(null);
                  },
                  onError: (e) => {
                    toast('danger', errorMessage(e));
                    setCancelando(null);
                  },
                })
              }
            >
              Cancelar lote
            </Button>
          </>
        }
      >
        {cancelando && (
          <p className="m-0 text-[15px]">
            {ROTULO_ENTIDADE[cancelando.entidade]} · lote {cancelando.lote_id.slice(0, 8)}
          </p>
        )}
      </Dialog>
    </>
  );
}
