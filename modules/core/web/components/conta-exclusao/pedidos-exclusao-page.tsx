'use client';

import { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import { Badge, Button, Dialog, ErrorBlock, FilterBar, LoadingBlock, Notice, PageHeader, Panel, SelectField, td, th, TableScroll } from '@macuxi/ui/web';
import { ListaPedidosExclusaoRespostaSchema, MOTIVO_RECUSA_MAX, TEXTOS_EXCLUSAO_CONTA, type PedidoExclusaoItem } from '../../../contracts';
import { CLASSE_CAMPO_BKO } from '../../lib/classes';
import { useMe } from '../../lib/queries';
import { csvDePedidos, problemaDoMotivo, quandoEmPortugues, rotuloDoPerfilDoPedido, ROTULO_ORIGEM, ROTULO_SITUACAO, situacaoDaUrl } from '../../lib/pedidos-exclusao';

type Decisao = { pedido: PedidoExclusaoItem; acao: 'executar' | 'recusar' };

/**
 * Tela "Pedidos de exclusão" do BKO (RN-CORE-97; T-0221): o admin vê os pedidos de exclusão de conta do tenant e executa ou recusa,
 * uma única vez (a API revalida e audita; decisão repetida responde 422). Executar anonimiza o usuário e não tem volta.
 * Recusar pede o motivo (10 a 500 letras), que o usuário recebe. Filtro na URL. testIDs: `pedidos-exclusao.*`.
 */
function PedidosConteudo() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const pode = usePode('conta_exclusao.decidir');
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroDecisao, setErroDecisao] = useState<string | null>(null);
  const fuso = useMe().data.tenant.timezone;

  const situacao = situacaoDaUrl(params.get('situacao'));

  const lista = useQuery({
    queryKey: ['core', 'conta-exclusao', situacao],
    queryFn: async () => ListaPedidosExclusaoRespostaSchema.parse(await api(`/core/conta/exclusao/pedidos?situacao=${situacao}`)).itens,
  });

  const fechar = () => {
    setDecisao(null);
    setMotivo('');
    setErroDecisao(null);
  };

  const decidir = useMutation({
    mutationFn: async (d: Decisao) => api(`/core/conta/exclusao/pedidos/${d.pedido.id}/${d.acao}`, { method: 'POST', body: d.acao === 'recusar' ? { motivo: motivo.trim() } : {} }),
    onSuccess: async (_r, d) => {
      fechar();
      setAviso(d.acao === 'executar' ? 'Conta excluída.' : 'Pedido recusado.');
      await qc.invalidateQueries({ queryKey: ['core', 'conta-exclusao'] });
    },
    // o diálogo fica aberto com o erro dentro dele (o motivo digitado não se perde)
    onError: async (e) => {
      setErroDecisao(errorMessage(e));
      await qc.invalidateQueries({ queryKey: ['core', 'conta-exclusao'] });
    },
  });

  const filtrar = (valor: string) => {
    const next = new URLSearchParams(params.toString());
    if (valor === 'pedida') next.delete('situacao');
    else next.set('situacao', valor);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const itens = lista.data ?? [];
  const problema = decisao?.acao === 'recusar' && motivo.length > 0 ? problemaDoMotivo(motivo) : null;
  const confirmarDesligado = decidir.isPending || (decisao?.acao === 'recusar' && problemaDoMotivo(motivo) !== null);

  return (
    <div className="flex w-full max-w-[1180px] flex-col gap-5" data-testid="pedidos-exclusao.tela">
      <PageHeader
        title="Pedidos de exclusão de conta"
        actions={
          <Button onClick={() => downloadBlob(new Blob([csvDePedidos(itens, fuso)], { type: 'text/csv;charset=utf-8' }), 'pedidos-exclusao.csv')} disabled={itens.length === 0} data-testid="pedidos-exclusao.exportar-csv">
            Exportar CSV
          </Button>
        }
      />
      {!pode && <Notice tone="info">Só o administrador decide os pedidos. Você pode consultar.</Notice>}
      {aviso && (
        <Notice tone="info" onClose={() => setAviso(null)}>
          {aviso}
        </Notice>
      )}
      <FilterBar>
        <SelectField label="Situação" value={situacao} onChange={(e) => filtrar(e.target.value)} data-testid="pedidos-exclusao.filtro-situacao">
          <option value="pedida">Aguardando</option>
          <option value="executada">Excluídas</option>
          <option value="recusada">Recusadas</option>
        </SelectField>
      </FilterBar>

      {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
      {lista.isPending && <LoadingBlock label="Carregando os pedidos…" />}

      {lista.data && (
        <Panel title={`${itens.length} pedido${itens.length === 1 ? '' : 's'}`}>
          <TableScroll minWidth={820}>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  <th className={th}>Usuário</th>
                  <th className={th}>Perfil</th>
                  <th className={th}>Origem</th>
                  <th className={th}>Pedido em</th>
                  <th className={th}>Situação</th>
                  {situacao === 'pedida' && pode && <th className={th}>Ação</th>}
                </tr>
              </thead>
              <tbody>
                {itens.length === 0 && (
                  <tr>
                    <td className={td} colSpan={6}>
                      Nenhum pedido nesta situação.
                    </td>
                  </tr>
                )}
                {itens.map((p) => (
                  <tr key={p.id} data-testid={`pedidos-exclusao.linha.${p.id}`}>
                    <td className={td}>
                      {p.nome}
                      <div className="text-[12px] text-ink-2">{p.email}</div>
                    </td>
                    <td className={td}>{rotuloDoPerfilDoPedido(p.perfil)}</td>
                    <td className={td}>{ROTULO_ORIGEM[p.origem]}</td>
                    <td className={td}>{quandoEmPortugues(p.pedida_em, fuso)}</td>
                    <td className={td}>
                      <Badge tone={p.situacao === 'executada' ? 'danger' : p.situacao === 'recusada' ? 'neutral' : 'warning'}>{ROTULO_SITUACAO[p.situacao]}</Badge>
                      {p.motivo_recusa && <div className="text-[12px] text-ink-2">{p.motivo_recusa}</div>}
                    </td>
                    {situacao === 'pedida' && pode && (
                      <td className={td}>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            data-testid={`pedidos-exclusao.executar.${p.id}`}
                            onClick={() => {
                              setAviso(null);
                              setDecisao({ pedido: p, acao: 'executar' });
                            }}
                            className="h-[44px] min-w-[96px] rounded-xl border border-field bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-ground"
                          >
                            Excluir conta
                          </button>
                          <button
                            type="button"
                            data-testid={`pedidos-exclusao.recusar.${p.id}`}
                            onClick={() => {
                              setAviso(null);
                              setDecisao({ pedido: p, acao: 'recusar' });
                            }}
                            className="h-[44px] min-w-[96px] rounded-xl border border-field bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-ground"
                          >
                            Recusar
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Panel>
      )}

      <Dialog
        open={decisao !== null}
        title={decisao?.acao === 'executar' ? 'Excluir esta conta?' : 'Recusar o pedido?'}
        onClose={fechar}
        footer={
          <>
            <Button onClick={fechar} data-testid="pedidos-exclusao.cancelar">
              Cancelar
            </Button>
            <Button variant={decisao?.acao === 'executar' ? 'danger' : 'primary'} disabled={confirmarDesligado} onClick={() => decisao && decidir.mutate(decisao)} data-testid="pedidos-exclusao.confirmar">
              {decidir.isPending ? 'Salvando…' : decisao?.acao === 'executar' ? 'Excluir a conta' : 'Recusar'}
            </Button>
          </>
        }
      >
        {decisao?.acao === 'executar' && (
          <div className="flex flex-col gap-2">
            <p className="m-0">{decisao.pedido.nome} perde o acesso e os dados pessoais são apagados. Não tem volta.</p>
            <p className="m-0" data-testid="pedidos-exclusao.guarda-legal">
              {TEXTOS_EXCLUSAO_CONTA.guardaLegal}
            </p>
          </div>
        )}
        {erroDecisao && (
          <p role="alert" className="m-0 mt-2 text-[13px] text-danger" data-testid="pedidos-exclusao.erro">
            {erroDecisao}
          </p>
        )}
        {decisao?.acao === 'recusar' && (
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
            Motivo (o usuário recebe)
            <textarea
              value={motivo}
              rows={3}
              maxLength={MOTIVO_RECUSA_MAX + 40}
              onChange={(e) => setMotivo(e.target.value)}
              aria-invalid={problema ? true : undefined}
              data-testid="pedidos-exclusao.motivo"
              className={CLASSE_CAMPO_BKO}
            />
            {problema && <span className="text-[12px] font-normal text-danger">{problema}</span>}
          </label>
        )}
      </Dialog>
    </div>
  );
}

/** `useSearchParams` exige Suspense no Next. */
export function PedidosExclusaoPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando…" />}>
      <PedidosConteudo />
    </Suspense>
  );
}
