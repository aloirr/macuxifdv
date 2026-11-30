'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  CampoFormulario,
  CLASSE_CAMPO,
  ConfirmarExclusao,
  ErrorBlock,
  JanelaCadastro,
  ListaCadastro,
  LoadingBlock,
  Notice,
  rotuloComContagem,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';
import { FilialCriarSchema, FilialEditarSchema, FiliaisListaSchema, type FilialListaItem } from '../../../contracts';
import { UFS_BRASIL, cepValido, formatarCep } from '@macuxi/comum/endereco';
import { cnpjValido, formatarDocumento } from '@macuxi/comum/documento';
import { novoId } from '../../lib/visitas';
import {
  acoesDaFilial,
  corpoDaFilial,
  errosVisiveisDaFilial,
  filialAlterada,
  filtrarFiliais,
  janelaDaFilialNaUrl,
  rascunhoDaFilial,
  rascunhoVazio,
  TEXTO_FILIAL_SALVA,
  type FilialRascunho,
} from '../../lib/filial-cadastro';

type Pendente = { f: FilialListaItem; acao: 'Excluir' | 'Inativar' };

/**
 * Cadastro de filiais (RN-CORE-39; T-0149; padrão de cadastro T-0213): lista com busca, "Editar" e "Ações ▾" na linha, "+ Novo" no
 * rodapé fixo e a janela média para editar e criar (`?editar=<id>`, `?novo=1`). A empresa nasce com a filial padrão. Só analista e
 * admin editam (`filial.editar`); os demais perfis consultam. A API revalida e audita. Com a carga `filial` do ERP ligada, a filial
 * com chave do ERP fica com código e nome só leitura.
 */
function FiliaisConteudo() {
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const pode = usePode('filial.editar');
  const [busca, setBusca] = useState('');
  const [edicao, setEdicao] = useState<{ rascunho: FilialRascunho; original: FilialRascunho } | null>(null);
  const rascunho = edicao?.rascunho ?? null;
  const [tentou, setTentou] = useState(false);
  const [erroDaJanela, setErroDaJanela] = useState<string | null>(null);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const lista = useQuery({
    queryKey: ['core', 'filiais'],
    queryFn: async () => FiliaisListaSchema.parse(await api<unknown>('/core/filiais')).itens,
  });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['core', 'filiais'] });
  const itens = useMemo(() => lista.data ?? [], [lista.data]);
  const visiveis = useMemo(() => filtrarFiliais(itens, busca), [itens, busca]);

  const limparUrl = () => router.replace(pathname, { scroll: false });
  // Fechou a janela de uma URL: o refetch da lista não pode reabri-la enquanto a URL ainda não limpou.
  const fechou = useRef<string | null>(null);
  const fechar = () => {
    fechou.current = `${params.get('editar')}|${params.get('novo')}`;
    setEdicao(null);
    setTentou(false);
    setErroDaJanela(null);
    limparUrl();
  };
  const irPara = (query: string) => router.replace(`${pathname}?${query}`, { scroll: false });

  // F11: a URL manda. `?editar=<id>` e `?novo=1` abrem a janela; id inexistente ou sem permissão, só um aviso curto.
  const editarNaUrl = params.get('editar');
  const novoNaUrl = params.get('novo');
  const avisado = useRef('');
  useEffect(() => {
    if (!lista.data) return;
    const chave = `${editarNaUrl}|${novoNaUrl}`;
    const j = janelaDaFilialNaUrl({ editar: editarNaUrl, novo: novoNaUrl }, lista.data, pode);
    if (j.tipo === 'nenhuma') {
      avisado.current = '';
      fechou.current = null;
      return;
    }
    if (fechou.current === chave) return;
    if (j.tipo === 'aviso') {
      if (avisado.current !== chave) {
        avisado.current = chave;
        toast('warning', j.texto);
      }
      limparUrl();
      return;
    }
    const f = j.tipo === 'editar' ? lista.data.find((x) => x.id === j.id) : undefined;
    setEdicao((atual) => {
      if (j.tipo === 'novo') {
        if (atual && !atual.rascunho.existente) return atual;
      } else if (!f || atual?.rascunho.id === f.id) return atual;
      const r = f ? rascunhoDaFilial(f) : rascunhoVazio(novoId());
      return { rascunho: r, original: r };
    });
  }, [editarNaUrl, novoNaUrl, lista.data, pode]);

  const salvar = useMutation({
    mutationFn: (r: FilialRascunho) => {
      const corpo = corpoDaFilial(r);
      return r.existente ? api(`/core/filiais/${r.id}`, { method: 'PUT', body: FilialEditarSchema.parse(corpo) }) : api('/core/filiais', { method: 'POST', body: FilialCriarSchema.parse(corpo) });
    },
    onSuccess: async () => {
      fechar();
      toast('success', TEXTO_FILIAL_SALVA);
      await atualizar();
    },
    onError: (e) => setErroDaJanela(errorMessage(e)),
  });
  const mudar = useMutation({
    mutationFn: ({ id, corpo }: { id: string; corpo: { padrao: true } | { ativo: boolean } }) => api(`/core/filiais/${id}`, { method: 'PUT', body: corpo }),
    onSuccess: async (_r, v) => {
      setPendente(null);
      toast('success', 'padrao' in v.corpo ? 'Filial padrão trocada' : v.corpo.ativo ? 'Filial reativada' : 'Filial inativada');
      await atualizar();
    },
    onError: (e) => {
      setPendente(null);
      toast('danger', errorMessage(e));
    },
  });
  const excluir = useMutation({
    mutationFn: (id: string) => api(`/core/filiais/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setPendente(null);
      toast('success', 'Filial excluída');
      await atualizar();
    },
    onError: (e) => {
      setPendente(null);
      toast('danger', errorMessage(e));
    },
  });

  const confirmarSalvar = () => {
    if (!rascunho) return;
    setTentou(true);
    setErroDaJanela(null);
    if (Object.keys(errosVisiveisDaFilial(rascunho, true)).length > 0) return;
    salvar.mutate(rascunho);
  };

  const colunas: ColunaDaTabela<FilialListaItem>[] = [
    { id: 'codigo', titulo: 'Código', celula: (f) => <span className="font-mono">{f.codigo}</span>, texto: (f) => f.codigo, prioridade: 2, naoQuebra: true },
    {
      id: 'nome',
      titulo: 'Nome',
      celula: (f) => (
        <>
          <span className="font-semibold">{f.nome}</span> {selos(f)}
          {f.external_id ? <span className="block text-[12px] font-normal text-ink-2">do ERP</span> : null}
        </>
      ),
      texto: (f) => f.nome,
    },
    { id: 'cidade', titulo: 'Cidade/UF', celula: (f) => (f.cidade ? `${f.cidade}/${f.uf ?? ''}` : '—'), texto: (f) => (f.cidade ? `${f.cidade}/${f.uf ?? ''}` : ''), prioridade: 3 },
    { id: 'cnpj', titulo: 'CNPJ', celula: (f) => <span className="tabular-nums">{f.cnpj ? formatarDocumento(f.cnpj) : '—'}</span>, texto: (f) => (f.cnpj ? formatarDocumento(f.cnpj) : ''), prioridade: 3, naoQuebra: true },
    { id: 'clientes', titulo: 'Clientes', celula: (f) => f.clientes_ativos, numero: true, prioridade: 2 },
  ];

  const acoesExtras = (f: FilialListaItem): AcaoDoMenu[] =>
    acoesDaFilial(f, pode).extras.map((a): AcaoDoMenu => {
      if (a === 'tornar_padrao') return { id: a, rotulo: 'Tornar padrão', desligada: mudar.isPending, aoEscolher: () => mudar.mutate({ id: f.id, corpo: { padrao: true } }), testId: `filiais.padrao.${f.codigo}` };
      if (a === 'reativar') return { id: a, rotulo: 'Reativar', desligada: mudar.isPending, aoEscolher: () => mudar.mutate({ id: f.id, corpo: { ativo: true } }), testId: `filiais.reativar.${f.codigo}` };
      const acao = a === 'excluir' ? 'Excluir' : 'Inativar';
      return { id: a, rotulo: acao, perigo: true, aoEscolher: () => setPendente({ f, acao }), testId: `filiais.${a}.${f.codigo}` };
    });

  const set = (patch: Partial<FilialRascunho>) => setEdicao((e) => (e ? { ...e, rascunho: { ...e.rascunho, ...patch } } : e));
  const erros = rascunho ? errosVisiveisDaFilial(rascunho, tentou) : {};

  return (
    <div className="w-full max-w-[1180px]">
      <ListaCadastro<FilialListaItem>
        testId="filiais.tela"
        titulo={lista.data ? rotuloComContagem('Filiais', itens.length) : 'Filiais'}
        topo={
          <>
            {!pode && <Notice tone="info">Só analista e administrador editam filiais. Você pode consultar.</Notice>}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar filial, código ou CNPJ', valor: busca, aoMudar: setBusca, testId: 'filiais.busca' }}
        carregando={lista.isPending}
        tabela={{
          rotulo: 'Filiais',
          colunas,
          linhas: visiveis,
          chave: (f) => f.id,
          testId: 'filiais.tabela',
          linhaTestId: (f) => `filiais.linha.${f.codigo}`,
          esmaecida: (f) => !f.ativo,
          acaoPrincipal: (f) => (acoesDaFilial(f, pode).editar ? { id: 'editar', rotulo: 'Editar', aoEscolher: () => irPara(`editar=${f.id}`), testId: `filiais.editar.${f.codigo}` } : null),
          acoesExtras,
          resumo: (f) => (
            <>
              <span className="font-mono">{f.codigo}</span>
              <span>
                {f.clientes_ativos} {f.clientes_ativos === 1 ? 'cliente' : 'clientes'}
              </span>
            </>
          ),
        }}
        vazio="Nenhuma filial cadastrada"
        vazioComFiltro="Nenhuma filial com essa busca."
        filtrado={busca.trim() !== ''}
        rodape={pode ? { novo: { aoClicar: () => irPara('novo=1'), testId: 'filiais.nova' } } : undefined}
      />

      {rascunho && pode && (
        <JanelaCadastro
          open
          titulo={rascunho.existente ? 'Editar filial' : 'Nova filial'}
          tamanho="media"
          alterado={edicao ? filialAlterada(edicao.rascunho, edicao.original) : false}
          salvando={salvar.isPending}
          aoSalvar={confirmarSalvar}
          onClose={fechar}
          testId="filiais.janela"
        >
          <div className="flex flex-col gap-4" data-testid="filiais.form">
            {erroDaJanela && <Notice tone="danger">{erroDaJanela}</Notice>}
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="Código" erro={erros.codigo}>
                <input value={rascunho.codigo} maxLength={20} disabled={rascunho.doErp} aria-invalid={!!erros.codigo} onChange={(e) => set({ codigo: e.target.value })} data-testid="filiais.codigo" className={CLASSE_CAMPO} />
              </CampoFormulario>
              <CampoFormulario rotulo="Nome" erro={erros.nome}>
                <input value={rascunho.nome} maxLength={80} disabled={rascunho.doErp} aria-invalid={!!erros.nome} onChange={(e) => set({ nome: e.target.value })} data-testid="filiais.nome" className={CLASSE_CAMPO} />
              </CampoFormulario>
            </div>
            <CampoFormulario rotulo="CNPJ" erro={erros.cnpj}>
              <input
                value={rascunho.cnpj}
                inputMode="numeric"
                maxLength={18}
                aria-invalid={!!erros.cnpj}
                onChange={(e) => set({ cnpj: e.target.value })}
                onBlur={() => set(cnpjValido(rascunho.cnpj) ? { cnpj: formatarDocumento(rascunho.cnpj) } : {})}
                data-testid="filiais.cnpj"
                className={CLASSE_CAMPO}
              />
            </CampoFormulario>
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="Cidade" erro={erros.cidade}>
                <input value={rascunho.cidade} maxLength={80} aria-invalid={!!erros.cidade} onChange={(e) => set({ cidade: e.target.value })} data-testid="filiais.cidade" className={CLASSE_CAMPO} />
              </CampoFormulario>
              <CampoFormulario rotulo="UF" erro={erros.uf}>
                <select value={rascunho.uf} aria-invalid={!!erros.uf} onChange={(e) => set({ uf: e.target.value })} data-testid="filiais.uf" className={CLASSE_CAMPO}>
                  <option value="">Escolha</option>
                  {UFS_BRASIL.map((uf) => (
                    <option key={uf} value={uf}>
                      {uf}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
            </div>
            <CampoFormulario rotulo="Logradouro" erro={erros.logradouro}>
              <input value={rascunho.logradouro} maxLength={160} aria-invalid={!!erros.logradouro} onChange={(e) => set({ logradouro: e.target.value })} data-testid="filiais.logradouro" className={CLASSE_CAMPO} />
            </CampoFormulario>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="Número" erro={erros.numero}>
                <input value={rascunho.numero} maxLength={20} aria-invalid={!!erros.numero} onChange={(e) => set({ numero: e.target.value })} data-testid="filiais.numero" className={CLASSE_CAMPO} />
              </CampoFormulario>
              <CampoFormulario rotulo="Complemento" opcional>
                <input value={rascunho.complemento} maxLength={80} onChange={(e) => set({ complemento: e.target.value })} data-testid="filiais.complemento" className={CLASSE_CAMPO} />
              </CampoFormulario>
            </div>
            <CampoFormulario rotulo="Bairro" erro={erros.bairro}>
              <input value={rascunho.bairro} maxLength={80} aria-invalid={!!erros.bairro} onChange={(e) => set({ bairro: e.target.value })} data-testid="filiais.bairro" className={CLASSE_CAMPO} />
            </CampoFormulario>
            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="CEP" erro={erros.cep}>
                <input
                  value={rascunho.cep}
                  inputMode="numeric"
                  maxLength={9}
                  aria-invalid={!!erros.cep}
                  onChange={(e) => set({ cep: e.target.value })}
                  onBlur={() => set(cepValido(rascunho.cep) ? { cep: formatarCep(rascunho.cep) } : {})}
                  data-testid="filiais.cep"
                  className={CLASSE_CAMPO}
                />
              </CampoFormulario>
              <CampoFormulario rotulo="Telefone" opcional>
                <input value={rascunho.telefone} inputMode="tel" maxLength={30} onChange={(e) => set({ telefone: e.target.value })} data-testid="filiais.telefone" className={CLASSE_CAMPO} />
              </CampoFormulario>
            </div>
          </div>
        </JanelaCadastro>
      )}

      <ConfirmarExclusao
        open={pendente !== null}
        acao={pendente?.acao ?? 'Excluir'}
        objeto="a filial"
        nome={pendente?.f.nome ?? ''}
        executando={mudar.isPending || excluir.isPending}
        aoConfirmar={() => {
          if (!pendente) return;
          if (pendente.acao === 'Excluir') excluir.mutate(pendente.f.id);
          else mudar.mutate({ id: pendente.f.id, corpo: { ativo: false } });
        }}
        onClose={() => setPendente(null)}
        testId="filiais.confirmar"
      />
    </div>
  );
}

/** Selo só na exceção: a padrão, a de cadastro incompleto e a inativa. */
function selos(f: FilialListaItem) {
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {f.padrao ? <Badge tone="success">Padrão</Badge> : null}
      {f.incompleta ? <Badge tone="warning">Incompleta</Badge> : null}
      {!f.ativo ? <Badge tone="neutral">Inativa</Badge> : null}
    </span>
  );
}

export function FiliaisPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando as filiais…" />}>
      <FiliaisConteudo />
    </Suspense>
  );
}
