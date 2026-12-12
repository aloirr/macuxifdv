'use client';

import { type CSSProperties, useState } from 'react';
import { MenuAcoes, nomeLegivel, SeloSituacao } from '@macuxi/ui/web';
import type { NoticeTone } from '@macuxi/ui/web';
import type { Order } from '../../../contracts';
import {
  type AcaoDoPendente,
  acoesDoPedido,
  colunasVisiveis,
  type ColunaPedido,
  condicaoDoPedido,
  formatarCentavosCelula,
  formatarPctCelula,
  SEM_VALOR,
  textoOuTraco,
  valoresFinanceirosDoPedido,
} from '../../lib/tabela-pedidos';
import { DialogoDeRejeicao, useDecidir } from './decisao';
import { seloDoPedido } from './status';

/** Posição das colunas fixas (`position: sticky`): soma das larguras entre a borda e a coluna. */
function estiloDaColuna(c: ColunaPedido, colunas: readonly ColunaPedido[]): CSSProperties | undefined {
  const i = colunas.indexOf(c);
  if (c.fixa === 'esquerda') return { position: 'sticky', left: colunas.slice(0, i).reduce((s, x) => s + x.largura, 0), zIndex: 1 };
  if (c.fixa === 'direita') return { position: 'sticky', right: colunas.slice(i + 1).reduce((s, x) => s + x.largura, 0), zIndex: 1 };
  return undefined;
}

/** Sombra só na borda das fixas que encostam nas colunas que rolam (Cliente à esquerda e Situação à direita). */
function sombraDaColuna(c: ColunaPedido): string {
  if (c.id === 'cliente') return 'shadow-[8px_0_8px_-8px_rgba(22,32,42,0.25)]';
  if (c.id === 'situacao') return 'shadow-[-8px_0_8px_-8px_rgba(22,32,42,0.25)]';
  return '';
}

function Vazio({ texto }: { texto: string }) {
  return texto === SEM_VALOR ? <span className="text-ink-2">{SEM_VALOR}</span> : <>{texto}</>;
}

/** Menu "Ações ▾" da linha: "Ver detalhes" sempre visível + ações de aprovação quando o pedido aguarda decisão do usuário. */
function AcoesDaLinha({ pedido, onAbrir, onFeito }: { pedido: Order; onAbrir: (o: Order) => void; onFeito: (tom: NoticeTone, texto: string) => void }) {
  const { aprovar, rejeitar } = useDecidir(onFeito);
  const [pedindoMotivo, setPedindoMotivo] = useState<'devolver' | 'recusar' | null>(null);
  const acoesPendente = acoesDoPedido(pedido);
  const ocupado = aprovar.isPending || rejeitar.isPending;
  const escolher = (a: AcaoDoPendente) => {
    if (a.decisao === 'aprovar') aprovar.mutate(pedido);
    else setPedindoMotivo(a.decisao);
  };
  const itensMenu = [
    {
      id: 'abrir',
      rotulo: 'Ver detalhes',
      desligada: ocupado,
      aoEscolher: () => onAbrir(pedido),
      testId: `pedido.acao.${pedido.number}.abrir`,
    },
    ...acoesPendente.map((a) => ({
      id: a.id,
      rotulo: a.rotulo,
      desligada: ocupado,
      aoEscolher: () => escolher(a),
      testId: `pedido.acao.${pedido.number}.${a.id}`,
    })),
  ];
  return (
    <div className="flex items-center justify-end">
      <MenuAcoes
        variante="acoes"
        rotulo={`Ações do pedido ${pedido.number}`}
        testId={`pedido.acao.${pedido.number}`}
        acoes={itensMenu}
      />
      {acoesPendente.length > 0 && (
        <DialogoDeRejeicao
          aberto={pedindoMotivo !== null}
          pedido={pedido}
          titulo={pedindoMotivo === 'recusar' ? `Rejeitar pedido ${pedido.number}` : `Devolver pedido ${pedido.number} ao vendedor`}
          rotuloConfirmar={pedindoMotivo === 'recusar' ? 'Rejeitar pedido' : 'Devolver ao vendedor'}
          pendente={rejeitar.isPending}
          onFechar={() => setPedindoMotivo(null)}
          onConfirmar={(motivo) => rejeitar.mutate({ p: pedido, motivo, decisao: pedindoMotivo ?? 'devolver' }, { onSettled: () => setPedindoMotivo(null) })}
        />
      )}
    </div>
  );
}

/**
 * Tabela de Pedidos do BKO em paridade com RN-PED-10 do ERP (T-0224 Item 9):
 * 18 colunas com Filial, Número e Cliente fixos à esquerda, Situação e Ações fixas à direita,
 * unidade ("%" / "R$") na 2ª linha do cabeçalho e menu explícito "Ações ▾" em toda linha.
 */
export function TabelaPedidos({ pedidos, tz, dataCurta, onAbrir, onFeito }: { pedidos: Order[]; tz: string; dataCurta: (iso: string, tz: string) => string; onAbrir: (o: Order) => void; onFeito: (tom: NoticeTone, texto: string) => void }) {
  const celula = (id: string, o: Order) => {
    const v = valoresFinanceirosDoPedido(o);
    switch (id) {
      case 'filial': return <Vazio texto={textoOuTraco(o.branch_name)} />;
      case 'numero': return <span className="tabular-nums font-medium">{o.number || SEM_VALOR}</span>;
      case 'data': return <span className="whitespace-nowrap tabular-nums">{dataCurta(o.received_at, tz)}</span>;
      case 'cod_cliente': return <span className="tabular-nums"><Vazio texto={textoOuTraco(o.customer_code)} /></span>;
      case 'cliente': return nomeLegivel(o.customer_name);
      case 'cod_vendedor': return <span className="tabular-nums"><Vazio texto={textoOuTraco(o.seller_code)} /></span>;
      case 'vendedor': return <Vazio texto={textoOuTraco(o.seller_name)} />;
      case 'valor_tabela': return <span className="whitespace-nowrap tabular-nums">{formatarCentavosCelula(v.valorTabelaCents, { sempreMostrar: true })}</span>;
      case 'financ_pct': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarPctCelula(v.financPct, { sinal: true })} /></span>;
      case 'financ_valor': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarCentavosCelula(v.financCents, { sinal: true })} /></span>;
      case 'desc_pct': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarPctCelula(v.descPct)} /></span>;
      case 'desc_valor': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarCentavosCelula(v.descCents)} /></span>;
      case 'acresc_pct': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarPctCelula(v.acrescPct)} /></span>;
      case 'acresc_valor': return <span className="whitespace-nowrap tabular-nums"><Vazio texto={formatarCentavosCelula(v.acrescCents)} /></span>;
      case 'total': return <span className="whitespace-nowrap tabular-nums font-semibold">{formatarCentavosCelula(v.totalCents, { sempreMostrar: true })}</span>;
      case 'condicao': return <Vazio texto={condicaoDoPedido(o)} />;
      case 'acoes': return <AcoesDaLinha pedido={o} onAbrir={onAbrir} onFeito={onFeito} />;
      default: return <SeloSituacao selos={[seloDoPedido(o.status, o.situacao_orcamento)]} />;
    }
  };
  const colunas = colunasVisiveis(pedidos);
  const larguraMinima = colunas.reduce((t, c) => t + c.largura, 0);
  return (
    <div className="overflow-x-auto" data-testid="pedidos.rolagem">
      <table className="table-fixed border-separate border-spacing-0 text-[14px]" style={{ width: '100%', minWidth: larguraMinima }} data-testid="pedidos.tabela">
        <caption className="sr-only">Pedidos</caption>
        <colgroup>
          {colunas.map((c) => (
            <col key={c.id} style={{ width: c.largura }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th
                key={c.id}
                scope="col"
                style={estiloDaColuna(c, colunas)}
                className={`border-b border-line bg-surface px-2 py-2 align-bottom text-[12px] leading-4 font-semibold uppercase tracking-[0.03em] text-ink-2 ${c.numero || c.id === 'acoes' ? 'text-right' : 'text-left'} ${sombraDaColuna(c)}`}
              >
                <span className="block">{c.titulo}</span>
                {c.unidade && <span className="block text-[12px] font-medium normal-case text-ink-2/80">{c.unidade}</span>}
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
                  className={`h-12 border-b border-line-2 bg-surface px-2 py-1.5 leading-5 ${c.numero ? 'text-right' : ''} ${sombraDaColuna(c)}`}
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
