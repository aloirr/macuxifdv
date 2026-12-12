'use client';

import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Badge, Button, ErrorBlock, formatDataHoraCurta, JanelaCadastro, LoadingBlock, MenuAcoes, Notice, PageHeader, Panel, RodapeFixo, SelectField } from '@macuxi/ui/web';
import { EnviarNotificacaoRespostaSchema, HierarquiaEquipeSchema, NotificacaoSyncSchema, RecadoDoDiaDesmarcadoSchema, RecadoDoDiaMarcadoSchema, RecadosEnviadosRespostaSchema, type NotificacaoSync } from '../../../contracts';
import { useMe } from '../../lib/queries';
import { ACAO_RECADO_DO_DIA, agruparPorEnvio, mensagemDoRecadoDoDia, podeMarcarRecadoDoDia } from '../../lib/recado-do-dia';
import { CLASSE_CAMPO_BKO } from '../../lib/classes';
import { compararPtBr } from '@macuxi/comum/ordem';
import { BotaoAtualizar } from '../botao-atualizar';

/**
 * Tela "Recados" do BKO (RF-CORE-09): envia um recado a pessoas do seu escopo (ação `notificacao.enviar`; a API
 * revalida o escopo e responde 403 FORA_DO_ESCOPO) e mostra a caixa do próprio usuário do BKO. O `id` do envio é gerado
 * ao abrir o formulário e só muda depois de enviar: clicar duas vezes não duplica. testIDs: docs/modulos/core/test-ids.md.
 */
export function RecadosPage() {
  const pode = usePode('notificacao.enviar');
  const podeRecadoDoDia = usePode(ACAO_RECADO_DO_DIA);
  const fuso = useMe().data.tenant.timezone;
  const [aberto, setAberto] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [corpo, setCorpo] = useState('');
  const [prioridade, setPrioridade] = useState<'normal' | 'alta'>('normal');
  const [escolhidos, setEscolhidos] = useState<ReadonlySet<string>>(new Set());
  const [aviso, setAviso] = useState<{ tom: 'success' | 'danger'; texto: string } | null>(null);
  const envioId = useRef<string>(crypto.randomUUID());

  const equipe = useQuery({
    queryKey: ['core', 'equipe-hierarquia'],
    enabled: pode,
    queryFn: async () => HierarquiaEquipeSchema.parse(await api('/core/equipe/hierarquia')).membros.filter((m) => m.ativo),
  });
  const caixa = useQuery({
    queryKey: ['core', 'notificacoes'],
    queryFn: async () => ((await api<{ itens: unknown[] }>('/core/notificacoes?limite=50')).itens.map((i) => NotificacaoSyncSchema.parse(i))) as NotificacaoSync[],
  });

  const enviados = useQuery({
    queryKey: ['core', 'recados-enviados'],
    enabled: pode,
    queryFn: async () => RecadosEnviadosRespostaSchema.parse(await api('/core/notificacoes/enviadas?limite=100')).itens,
  });

  const fechar = () => {
    setAberto(false);
    setTitulo('');
    setCorpo('');
    setPrioridade('normal');
    setEscolhidos(new Set());
    envioId.current = crypto.randomUUID();
  };
  const valido = titulo.trim().length > 0 && corpo.trim().length > 0 && escolhidos.size > 0;
  const enviar = useMutation({
    mutationFn: async () =>
      EnviarNotificacaoRespostaSchema.parse(
        await api('/core/notificacoes', { method: 'POST', body: { id: envioId.current, usuario_ids: [...escolhidos], titulo: titulo.trim(), corpo: corpo.trim(), prioridade } }),
      ),
    onSuccess: (r) => {
      setAviso({ tom: 'success', texto: r.criadas > 0 ? `Recado enviado para ${r.criadas} pessoa${r.criadas === 1 ? '' : 's'}.` : 'Este recado já tinha sido enviado.' });
      fechar();
      void enviados.refetch();
    },
    onError: (e) => setAviso({ tom: 'danger', texto: errorMessage(e) }),
  });

  // RN-CORE-26: marcar/tirar o recado do dia por envio. O servidor decide o dia (hoje no fuso do tenant); o corpo é vazio.
  const marcar = useMutation({
    mutationFn: async (v: { envioId: string; marcar: boolean }) => {
      const caminho = `/core/notificacoes/envios/${v.envioId}/recado-do-dia`;
      if (v.marcar) return RecadoDoDiaMarcadoSchema.parse(await api(caminho, { method: 'PUT', body: {} }));
      return RecadoDoDiaDesmarcadoSchema.parse(await api(caminho, { method: 'DELETE' }));
    },
    onSuccess: (_r, v) => {
      setAviso({ tom: 'success', texto: v.marcar ? 'Este é o recado do dia no Início do app.' : 'Recado do dia retirado.' });
      void enviados.refetch();
    },
    onError: (e) => setAviso({ tom: 'danger', texto: mensagemDoRecadoDoDia(e, errorMessage(e)) }),
  });
  const envios = useMemo(() => agruparPorEnvio(enviados.data ?? [], new Date(), fuso), [enviados.data, fuso]);

  const alternar = (id: string) =>
    setEscolhidos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  const destinatarios = useMemo(() => (equipe.data ?? []).slice().sort((a, b) => compararPtBr(a.nome, b.nome)), [equipe.data]);
  const atualizandoRecados = caixa.isFetching || (pode && (enviados.isFetching || equipe.isFetching));
  const atualizarRecados = () => Promise.all([caixa.refetch(), ...(pode ? [enviados.refetch(), equipe.refetch()] : [])]);

  return (
    <>
    <div className="flex w-full flex-col gap-5" data-testid="recados.tela">
      <PageHeader title="Recados" />
      {!aberto && aviso && (
        <Notice tone={aviso.tom} onClose={() => setAviso(null)}>
          {aviso.texto}
        </Notice>
      )}
      {pode && (
        <JanelaCadastro
          open={aberto}
          titulo="Novo recado"
          tamanho="media"
          testId="recados.janela"
          onClose={() => { fechar(); setAviso(null); }}
          aoSalvar={() => enviar.mutate()}
          acaoSalvar={{ rotulo: 'Enviar recado', executando: 'Enviando…', testId: 'recados.enviar' }}
          salvando={enviar.isPending}
          salvarDesligado={!valido}
          alterado={!!titulo || !!corpo || prioridade !== 'normal' || escolhidos.size > 0}
        >
          {aviso && <Notice tone={aviso.tom} onClose={() => setAviso(null)}>{aviso.texto}</Notice>}
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (valido && !enviar.isPending) enviar.mutate();
            }}
          >
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Título
              <input value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} data-testid="recados.titulo" className={CLASSE_CAMPO_BKO} />
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
              Mensagem
              <textarea value={corpo} maxLength={1000} rows={4} onChange={(e) => setCorpo(e.target.value)} data-testid="recados.corpo" className="rounded-md border border-field bg-surface px-3 py-2 text-[15px]" />
            </label>
            <SelectField label="Prioridade" value={prioridade} onChange={(e) => setPrioridade(e.target.value as 'normal' | 'alta')} data-testid="recados.prioridade">
              <option value="normal">Normal</option>
              <option value="alta">Importante</option>
            </SelectField>
            <fieldset className="flex flex-col gap-1 border-0 p-0">
              <legend className="text-[13px] font-semibold text-ink">Para quem ({escolhidos.size} escolhido{escolhidos.size === 1 ? '' : 's'})</legend>
              {equipe.isPending && <LoadingBlock label="Carregando a equipe…" />}
              {equipe.isError && <ErrorBlock message={errorMessage(equipe.error)} onRetry={() => void equipe.refetch()} />}
              {equipe.data && destinatarios.length === 0 && <p className="m-0 text-[13px]">Você não tem ninguém na equipe para receber recados.</p>}
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {destinatarios.map((m) => (
                  <label key={m.id} className="flex min-h-[44px] items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={escolhidos.has(m.id)} onChange={() => alternar(m.id)} data-testid={`recados.destino.${m.id}`} className="h-5 w-5" />
                    {m.nome} <span className="text-ink-2">({m.perfil})</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </form>
        </JanelaCadastro>
      )}

      {pode && (
        <Panel title="Enviados e leitura">
          {enviados.isPending && <LoadingBlock label="Carregando…" />}
          {enviados.isError && <ErrorBlock message={errorMessage(enviados.error)} onRetry={() => void enviados.refetch()} />}
          {enviados.data && enviados.data.length === 0 && <p className="m-0 text-[13px]">Nenhum recado enviado ainda.</p>}
          {envios.length > 0 && (
            <table className="mb-4 w-full border-collapse text-[13px]" data-testid="recados.envios">
              <thead>
                <tr className="text-left text-ink-2">
                  <th className="py-1 pr-2">Envio</th>
                  <th className="py-1 pr-2">Pessoas</th>
                  <th className="py-1 pr-2">Enviado em</th>
                  <th className="py-1 pr-2">Lidas</th>
                  {podeRecadoDoDia && <th className="py-1">Recado do dia</th>}
                </tr>
              </thead>
              <tbody>
                {envios.map((e) => (
                  <tr key={e.envio_id} className="border-t border-line" data-testid={`recados.envio.${e.envio_id}`}>
                    <td className="py-1 pr-2">
                      {e.titulo}{' '}
                      {e.recado_do_dia_hoje && (
                        <span data-testid={`recados.chip-recado-do-dia.${e.envio_id}`}>
                          <Badge tone="pending">Recado do dia · hoje</Badge>
                        </span>
                      )}
                    </td>
                    <td className="py-1 pr-2">{e.destinatarios}</td>
                    <td className="py-1 pr-2">{formatDataHoraCurta(e.enviada_em, fuso)}</td>
                    <td className="py-1 pr-2">
                      {e.lidas} de {e.destinatarios}
                    </td>
                    {podeRecadoDoDia && (
                      <td className="w-[1%] py-1 text-right whitespace-nowrap">
                        {podeMarcarRecadoDoDia(podeRecadoDoDia, e) && (
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${e.titulo}`}
                            testId={`recados.acoes.${e.envio_id}`}
                            acoes={[
                              {
                                id: 'recado-do-dia',
                                rotulo: e.recado_do_dia_hoje ? 'Tirar recado do dia' : 'Marcar como recado do dia',
                                desligada: marcar.isPending,
                                aoEscolher: () => marcar.mutate({ envioId: e.envio_id, marcar: !e.recado_do_dia_hoje }),
                                testId: `recados.recado-do-dia.${e.envio_id}`,
                              },
                            ]}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {enviados.data && enviados.data.length > 0 && (
            <table className="w-full border-collapse text-[13px]" data-testid="recados.enviados">
              <thead>
                <tr className="text-left text-ink-2">
                  <th className="py-1 pr-2">Recado</th>
                  <th className="py-1 pr-2">Para</th>
                  <th className="py-1 pr-2">Enviado em</th>
                  <th className="py-1">Leitura</th>
                </tr>
              </thead>
              <tbody>
                {enviados.data.map((r) => (
                  <tr key={r.id} className="border-t border-line" data-testid={`recados.enviado.${r.id}`}>
                    <td className="py-1 pr-2">{r.titulo}</td>
                    <td className="py-1 pr-2">{r.destinatario_nome}</td>
                    <td className="py-1 pr-2">{formatDataHoraCurta(r.enviada_em, fuso)}</td>
                    <td className="py-1">{r.lida_em ? `Lida em ${formatDataHoraCurta(r.lida_em, fuso)}` : <span className="font-semibold text-accent-ink">Não lida</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      <Panel title="Minha caixa">
        {caixa.isPending && <LoadingBlock label="Carregando…" />}
        {caixa.isError && <ErrorBlock message={errorMessage(caixa.error)} onRetry={() => void caixa.refetch()} />}
        {caixa.data && caixa.data.length === 0 && <p className="m-0 text-[13px]">Nenhum aviso por enquanto.</p>}
        <ul className="m-0 flex list-none flex-col divide-y divide-line p-0" data-testid="recados.caixa">
          {(caixa.data ?? []).map((n) => (
            <li key={n.id} className="py-2.5 text-[13px] first:pt-0 last:pb-0" data-testid={`recados.item.${n.id}`}>
              <strong>{n.titulo}</strong> {n.lida_em ? <span className="text-ink-2">· lida</span> : <span className="font-semibold text-accent-ink">· não lida</span>}
              <div>{n.corpo}</div>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
    <RodapeFixo testId="recados.rodape" rotulo="Ações de recados">
      {pode && (
        <Button variant="primary" data-testid="recados.novo" onClick={() => { setAviso(null); setAberto(true); }}>+ Novo</Button>
      )}
      <BotaoAtualizar atualizando={atualizandoRecados} aoAtualizar={atualizarRecados} ariaLabel="Atualizar os recados" testId="recados.atualizar" />
    </RodapeFixo>
    </>
  );
}
