'use client';

import { type CSSProperties, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import { MenuAcoes, nomeLegivel, SeloSituacao } from '@macuxi/ui/web';
import type { NoticeTone } from '@macuxi/ui/web';
import type { Order } from '../../../contracts';
import { type AcaoDoPendente, acoesDoPedido, colunasVisiveis, type ColunaPedido, motivoDoPedido, SEM_VALOR, textoOuTraco } from '../../lib/tabela-pedidos';
import { DialogoDeRejeicao, useDecidir } from './decisao';
import { seloDoPedido } from './status';

const OCULTA_ESTREITA = 'hidden min-[1500px]:table-cell';

/** Posição das colunas fixas (`position: sticky`): soma das larguras entre a borda e a coluna. */
function estiloDaColuna(c: ColunaPedido, colunas: readonly ColunaPedido[]): CSSProperties | undefined {
  const i = colunas.indexOf(c);
  if (c.fixa === 'esquerda') return { position: 'sticky', left: colunas.slice(0, i).reduce((s, x) => s + x.largura, 0), zIndex: 1 };
  if (c.fixa === 'direita') return { position: 'sticky', right: colunas.slice(i + 1).reduce((s, x) => s + x.largura, 0), zIndex: 1 };
  return undefined;
}

/** Sombra só na borda das fixas que encostam nas colunas que rolam (a última da esquerda e a primeira da direita). */
function sombraDaColuna(c: ColunaPedido): string {
  if (c.id === 'cliente') return 'shadow-[8px_0_8px_-8px_rgba(22,32,42,0.25)]';
  if (c.id === 'situacao') return 'shadow-[-8px_0_8px_-8px_rgba(22,32,42,0.25)]';
  return '';
}

const classeBaixa = (c: ColunaPedido) => (c.baixa ? ` ${OCULTA_ESTREITA}` : '');

function Vazio({ texto }: { texto: string }) {
  return texto === SEM_VALOR ? <span className="text-ink-2">{SEM_VALOR}</span> : <>{texto}</>;
}

/** Menu "Ações ▾" da linha (Aprovar, Rejeitar, Devolver ao vendedor); só no pedido aguardando aprovação. Usa o `MenuAcoes` do pacote de UI. */
function AcoesDoPendente({ pedido, onFeito }: { pedido: Order; onFeito: (tom: NoticeTone, texto: string) => void }) {
  const { aprovar, rejeitar } = useDecidir(onFeito);
  const [pedindoMotivo, setPedindoMotivo] = useState<'devolver' | 'recusar' | null>(null);
  const acoes = acoesDoPedido(pedido);
  const ocupado = aprovar.isPending || rejeitar.isPending;
  if (acoes.length === 0) return null;
  const escolher = (a: AcaoDoPendente) => {
    if (a.decisao === 'aprovar') aprovar.mutate(pedido);
    else setPedindoMotivo(a.decisao);
  };
  return (
    <div className="flex items-center justify-end">
      <MenuAcoes
        variante="acoes"
        rotulo={`Ações do pedido ${pedido.number}`}
        testId={`pedido.acao.${pedido.number}`}
        acoes={acoes.map((a) => ({ id: a.id, rotulo: a.rotulo, desligada: ocupado, aoEscolher: () => escolher(a), testId: `pedido.acao.${pedido.number}.${a.id}` }))}
      />
      <DialogoDeRejeicao
        aberto={pedindoMotivo !== null}
        pedido={pedido}
        titulo={pedindoMotivo === 'recusar' ? `Rejeitar pedido ${pedido.number}` : `Devolver pedido ${pedido.number} ao vendedor`}
        rotuloConfirmar={pedindoMotivo === 'recusar' ? 'Rejeitar pedido' : 'Devolver ao vendedor'}
        pendente={rejeitar.isPending}
        onFechar={() => setPedindoMotivo(null)}
        onConfirmar={(motivo) => rejeitar.mutate({ p: pedido, motivo, decisao: pedindoMotivo ?? 'devolver' }, { onSettled: () => setPedindoMotivo(null) })}
      />
    </div>
  );
}

/**
 * Tabela simples de Pedidos (prancha 04): até 13 colunas (Motivo e Observação só em tela larga, Ações só com ação, num botão "Ações ▾"), rolagem horizontal só em tela estreita com Código e Cliente fixos à
 * esquerda e Ações e Situação fixas à direita. Nada com reticências: cliente e observação quebram a linha.
 */
export function TabelaPedidos({ pedidos, tz, dataCurta, onAbrir, onFeito }: { pedidos: Order[]; tz: string; dataCurta: (iso: string, tz: string) => string; onAbrir: (o: Order) => void; onFeito: (tom: NoticeTone, texto: string) => void }) {
  const celula = (id: string, o: Order) => {
    switch (id) {
      case 'codigo': return <span className="tabular-nums">{textoOuTraco(o.customer_code)}</span>;
      case 'cliente': return nomeLegivel(o.customer_name);
      case 'uf': return <Vazio texto={textoOuTraco(o.customer_uf)} />;
      case 'cidade': return <Vazio texto={textoOuTraco(o.customer_city)} />;
      case 'numero': return <span className="tabular-nums">{o.number || SEM_VALOR}</span>;
      case 'vendedor': return o.seller_name;
      case 'supervisor': return <Vazio texto={textoOuTraco(o.supervisor_name)} />;
      case 'recebido': return <span className="tabular-nums">{dataCurta(o.received_at, tz)}</span>;
      case 'valor': return <span className="whitespace-nowrap tabular-nums">{formatBRL(o.total_cents)}</span>;
      case 'motivo': return <Vazio texto={motivoDoPedido(o)} />;
      case 'observacao': return <Vazio texto={textoOuTraco(o.order_note)} />;
      case 'acoes': return <AcoesDoPendente pedido={o} onFeito={onFeito} />;
      default: return <SeloSituacao selos={[seloDoPedido(o.status, o.situacao_orcamento)]} />;
    }
  };
  const colunas = colunasVisiveis(pedidos);
  const larguraMinima = colunas.filter((c) => !c.baixa).reduce((t, c) => t + c.largura, 0);
  return (
    <div className="overflow-x-auto" data-testid="pedidos.rolagem">
      <table className="table-fixed border-separate border-spacing-0 text-[15px]" style={{ width: '100%', minWidth: larguraMinima }} data-testid="pedidos.tabela">
        <caption className="sr-only">Pedidos</caption>
        <colgroup>
          {colunas.map((c) => (
            <col key={c.id} style={{ width: c.largura }} className={c.baixa ? OCULTA_ESTREITA : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c.id} scope="col" style={estiloDaColuna(c, colunas)} className={`border-b border-line bg-surface px-2 py-2.5 align-bottom text-[12px] leading-4 font-semibold text-ink-2 ${c.numero || c.id === 'acoes' ? 'text-right' : 'text-left'} ${sombraDaColuna(c)}${classeBaixa(c)}`}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pedidos.map((o) => (
            <tr key={o.id} data-testid={`pedido.linha.${o.number}`} className="cursor-pointer hover:[&>td]:bg-ground" onClick={() => onAbrir(o)}>
              {colunas.map((c) => (
                <td
                  key={c.id}
                  style={estiloDaColuna(c, colunas)}
                  className={`h-14 border-b border-line-2 bg-surface p-2 leading-5 ${c.numero ? 'text-right' : ''} ${sombraDaColuna(c)}${classeBaixa(c)}`}
                  onClick={c.id === 'acoes' ? (e) => e.stopPropagation() : undefined}
                >
                  {celula(c.id, o)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
