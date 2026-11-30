'use client';

import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CampoBusca, CampoFormulario, CLASSE_CAMPO, Dialog, LoadingBlock, Notice, useToast } from '@macuxi/ui/web';
import { CarteiraDoUsuarioRespostaSchema, ClienteListaRespostaSchema, ResultadoOperacaoCarteiraSchema, type PapelCarteira } from '../../../contracts';
import { MINIMO_BUSCA_CLIENTE_BKO } from '../../../domain';
import { avisoDoResultado, botaoDesligado, corpoDaOperacao, linhasDaPrevia, OPERACOES, opcoesDoPara, rotuloDeTodos, rotuloDoBotao, type TipoDeOperacao } from '../../lib/carteira-operacoes';
import { usePapeisDeCampo, useSellersDeCampo } from '../../lib/queries';
import { BotoesDeEscolha } from '../botoes-de-escolha';

export interface PropsTransferirCarteira {
  /** Dono da carteira (a linha de identificação mostra só o nome). */
  origem: { id: string; nome: string };
  /** Operação aberta primeiro (padrão: Transferir). */
  operacaoInicial?: TipoDeOperacao;
  onClose: () => void;
}

interface ClienteMarcavel {
  id: string;
  nome: string;
  cidade: string | null;
  /** Vendedor atual (só no Acrescentar); nulo = cliente sem vendedor. */
  vendedor?: string | null;
}

/**
 * "Transferir carteira" (T-0214, §5; RN-CORE-86 e 90): uma janela média com as três operações, Transferir, Acrescentar e Retirar. O botão
 * principal já diz o que vai acontecer e com quantos clientes, sem segundo diálogo; fica desligado enquanto falta escolha (fundo #ECEEF1 e
 * texto #5B6673 pelo kit). O "Para" lista só o nome, só do mesmo papel e só quem a API deixa quem está logado mover (a tela não conta nem
 * avisa o que ficou de fora). A prévia só aparece quando algum cliente não vai mudar.
 */
export function TransferirCarteiraJanela({ origem, operacaoInicial = 'transferir', onClose }: PropsTransferirCarteira) {
  const qc = useQueryClient();
  const toast = useToast();
  const [op, setOp] = useState<TipoDeOperacao>(operacaoInicial);
  const [paraId, setParaId] = useState('');
  const [modo, setModo] = useState<'todos' | 'escolher'>('todos');
  const [marcados, setMarcados] = useState<ReadonlyMap<string, ClienteMarcavel>>(new Map());
  const [busca, setBusca] = useState('');
  const [semVendedor, setSemVendedor] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const equipe = useSellersDeCampo();
  const papeis = usePapeisDeCampo();
  const papel: PapelCarteira = papeis.data?.[origem.id] ?? 'vendedor';

  const carteira = useQuery({
    queryKey: ['core', 'carteira-do-usuario', origem.id],
    queryFn: async () => CarteiraDoUsuarioRespostaSchema.parse(await api<unknown>(`/core/usuarios/${origem.id}/clientes`)).itens,
  });
  const daCarteira: ClienteMarcavel[] = useMemo(() => (carteira.data ?? []).map((c) => ({ id: c.id, nome: c.nome, cidade: c.cidade })), [carteira.data]);
  const termo = busca.trim();
  // Acrescentar: o cliente vem da busca geral (a API recorta o que quem está logado pode mexer, RN-CORE-90)
  const achados = useQuery({
    queryKey: ['core', 'clientes-busca', termo, semVendedor],
    queryFn: async () =>
      ClienteListaRespostaSchema.parse(await api<unknown>('/core/clientes', { query: { q: termo || undefined, limite: 20, sem_vendedor: semVendedor ? 'true' : undefined } })).itens,
    enabled: op === 'acrescentar' && (semVendedor || termo.length >= MINIMO_BUSCA_CLIENTE_BKO),
  });
  const opcoesPara = useMemo(() => opcoesDoPara(equipe.data ?? [], papeis.data ?? {}, origem.id, papel), [equipe.data, papeis.data, origem.id, papel]);
  const paraNome = opcoesPara.find((p) => p.id === paraId)?.name ?? '';

  // Acrescentar e "Escolher" levam a lista marcada; Transferir e Retirar com "Todos" levam a carteira inteira
  const escolhendo = op === 'acrescentar' || modo === 'escolher';
  const clientes = escolhendo ? marcados.size : daCarteira.length;
  const desligado = botaoDesligado({ op, clientes, paraId, gravando: false });
  const corpoSemId = () => ({ op, papel, origemId: origem.id, paraId, clienteIds: escolhendo ? [...marcados.keys()] : null });
  // O mesmo corpo reenviado usa o mesmo `id` (idempotente); corpo novo, `id` novo
  const memoria = useRef<{ chave: string; id: string } | null>(null);
  const corpo = () => {
    const base = corpoSemId();
    const chave = JSON.stringify(base);
    if (memoria.current?.chave !== chave) memoria.current = { chave, id: crypto.randomUUID() };
    return corpoDaOperacao({ id: memoria.current.id, ...base });
  };

  const previa = useQuery({
    queryKey: ['core', 'carteira-previa', JSON.stringify(corpoSemId())],
    queryFn: async () => ResultadoOperacaoCarteiraSchema.parse(await api<unknown>('/core/carteira/movimentos/previa', { method: 'POST', body: corpo() })),
    enabled: !desligado && !(op === 'transferir' && !paraId),
  });
  const linhasPrevia = linhasDaPrevia(previa.data);

  const gravar = useMutation({
    mutationFn: async () => ResultadoOperacaoCarteiraSchema.parse(await api<unknown>('/core/carteira/movimentos', { method: 'POST', body: corpo() })),
    onSuccess: async (r) => {
      toast('success', avisoDoResultado(op, r.afetados, paraNome));
      await Promise.all([qc.invalidateQueries({ queryKey: ['core', 'carteira-do-usuario'] }), qc.invalidateQueries({ queryKey: ['core', 'carteira-historico'] }), qc.invalidateQueries({ queryKey: ['core', 'usuarios'] })]);
      onClose();
    },
    onError: (e) => setErro(errorMessage(e)),
  });

  const alternar = (c: ClienteMarcavel) =>
    setMarcados((atual) => {
      const novo = new Map(atual);
      if (novo.has(c.id)) novo.delete(c.id);
      else novo.set(c.id, c);
      return novo;
    });
  const trocarOperacao = (nova: TipoDeOperacao) => {
    setOp(nova);
    setMarcados(new Map());
    setBusca('');
    setSemVendedor(false);
    setErro(null);
  };

  const lista: ClienteMarcavel[] =
    op === 'acrescentar'
      ? [...marcados.values(), ...(achados.data ?? []).filter((c) => !marcados.has(c.id)).map((c) => ({ id: c.id, nome: c.nome_fantasia || c.razao_social, cidade: c.cidade, vendedor: c.vendedor_nome ?? null }))]
      : daCarteira.filter((c) => !termo || c.nome.toLowerCase().includes(termo.toLowerCase()));

  return (
    <Dialog
      open
      title="Transferir carteira"
      subtitle={origem.nome}
      largura="janela-media"
      onClose={onClose}
      footer={
        <>
          <Button variant={op === 'retirar' ? 'danger' : 'primary'} disabled={desligado || gravar.isPending} onClick={() => gravar.mutate()} data-testid="transferir.confirmar" className="max-sm:h-11">
            {gravar.isPending ? 'Gravando…' : rotuloDoBotao(op, clientes)}
          </Button>
          <Button onClick={onClose} data-testid="transferir.cancelar" className="max-sm:h-11">
            Cancelar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="transferir.janela">
        {erro && (
          <Notice tone="danger">
            <span data-testid="transferir.erro">{erro}</span>
          </Notice>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-ink">O que fazer</span>
          <BotoesDeEscolha rotulo="O que fazer" opcoes={OPERACOES} valor={op} onChange={trocarOperacao} testId="transferir.operacao" />
        </div>

        {op === 'transferir' && (
          <CampoFormulario rotulo="Para">
            <select value={paraId} onChange={(e) => setParaId(e.target.value)} className={CLASSE_CAMPO} data-testid="transferir.para">
              <option value="">Escolha…</option>
              {opcoesPara.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </CampoFormulario>
        )}

        {op !== 'acrescentar' && (
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold text-ink">Clientes</span>
            <BotoesDeEscolha
              rotulo="Clientes"
              opcoes={[
                { id: 'todos', rotulo: rotuloDeTodos(daCarteira.length) },
                { id: 'escolher', rotulo: 'Escolher' },
              ]}
              valor={modo}
              onChange={(m) => {
                setModo(m);
                setMarcados(new Map());
              }}
              testId="transferir.clientes"
            />
          </div>
        )}

        {escolhendo && (
          <div className="flex flex-col gap-2">
            <CampoBusca rotulo="Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} data-testid="transferir.busca" />
            {op === 'acrescentar' && (
              <label className="flex min-h-[48px] items-center gap-3 text-[15px] text-ink">
                <input type="checkbox" className="h-5 w-5 accent-accent" checked={semVendedor} onChange={(e) => setSemVendedor(e.target.checked)} data-testid="transferir.sem-vendedor" />
                Sem vendedor
              </label>
            )}
            {carteira.isPending && op !== 'acrescentar' ? (
              <LoadingBlock label="Buscando a carteira…" />
            ) : (
              <ul className="m-0 flex max-h-[260px] list-none flex-col gap-1 overflow-y-auto p-0" aria-label="Clientes" data-testid="transferir.lista">
                {lista.map((c) => (
                  <li key={c.id}>
                    <label className="flex min-h-[48px] items-center gap-3 rounded-xl border border-line bg-surface px-3 text-[15px] text-ink">
                      <input type="checkbox" className="h-5 w-5 accent-accent" checked={marcados.has(c.id)} onChange={() => alternar(c)} data-testid={`transferir.cliente.${c.id}`} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{c.nome}</span>
                      {op === 'acrescentar' ? (
                        <span className="shrink-0 text-[13px] text-ink-2" data-testid={`transferir.vendedor.${c.id}`}>
                          {c.vendedor ?? (semVendedor ? '' : 'Sem vendedor')}
                        </span>
                      ) : (
                        c.cidade && <span className="shrink-0 text-[13px] text-ink-2">{c.cidade}</span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {linhasPrevia.length > 0 && (
          <Notice tone="warning">
            <span className="flex flex-col gap-1" data-testid="transferir.previa">
              {linhasPrevia.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </span>
          </Notice>
        )}
      </div>
    </Dialog>
  );
}
