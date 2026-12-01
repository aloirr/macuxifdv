'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatarDocumento } from '@macuxi/comum';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import {
  type AcaoDoMenu,
  Button,
  CampoFormulario,
  CLASSE_CAMPO,
  CLASSE_RESERVA_DO_RODAPE,
  ConfirmarExclusao,
  type ColunaDaTabela,
  ErrorBlock,
  JanelaCadastro,
  ListaCadastro,
  nomeLegivel,
  Notice,
  Panel,
  rotuloComContagem,
  SelectField,
  SeloSituacao,
  TabelaDados,
  textoDeSalvo,
  useToast,
} from '@macuxi/ui/web';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { localIsoDate } from '@macuxi/comum/fuso';
import type { Transportadora } from '../../contracts';
import { useFreteParametros, useSessaoDoBko, useTransportadoras, useTransportadorasDigitadas, type Digitada } from '../lib/queries';
import {
  buscaDaTelaTransportadoras,
  corpoDoForm,
  FILTROS_TRANSP_VAZIOS,
  FORM_VAZIO,
  formAlterado,
  formDaTransportadora,
  lerFiltrosTransportadoras,
  lerJanelaTransportadoras,
  rascunhoDeDuplicar,
  subtituloDaJanela,
  transportadorasToCsv,
  validarForm,
  type FiltrosTransportadoras,
  type FormTransportadora,
  type JanelaTransportadora,
} from '../lib/transportadoras';

/**
 * Transportadoras e frete (RN-VEN-16, T-0061): lista do FOB com busca na URL e CSV, cadastro/edição/inativação (admin, analista,
 * gerente), transportadoras digitadas pelos vendedores para cadastrar e o padrão do frete do tenant (CIF, só leitura: a escrita de
 * parâmetros é do Core). Padrão de cadastro do BKO (T-0213, manual da marca §4): lista primeiro, "Editar" + ação escrita na linha,
 * "+ Novo" no rodapé fixo e a janela média para editar e cadastrar; a janela tem URL (`?editar=<id>`, `?novo=1`, `?novo=1&de=<id>`).
 * Sem Duplicar na linha (decisão 3 da simulação: o CNPJ é único) e sem Excluir (a API só inativa).
 * Botões refletem a permissão; a proteção real é na API.
 */
export function TransportadorasPage() {
  const sessao = useSessaoDoBko();
  const toast = useToast();
  const qc = useQueryClient();
  const podeGerenciar = usePode('transportadora.gerenciar');
  const [filtros, setFiltros] = useState<FiltrosTransportadoras>(() => lerFiltrosTransportadoras(typeof window === 'undefined' ? '' : window.location.search));
  const lista = useTransportadoras(filtros);
  const digitadas = useTransportadorasDigitadas();
  const frete = useFreteParametros();
  const [edicao, setEdicao] = useState<{ id: string | null; form: FormTransportadora; inicial: FormTransportadora } | null>(null);
  const [inativando, setInativando] = useState<Transportadora | null>(null);
  const [tentou, setTentou] = useState(false);
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [busca, setBusca] = useState(filtros.q);
  // janela pedida pela URL ao abrir a tela: abre quando a lista chega
  const daUrl = useRef<JanelaTransportadora>(lerJanelaTransportadoras(typeof window === 'undefined' ? '' : window.location.search));
  // busca ao digitar, com espera de 300 ms (§P4)
  useEffect(() => {
    if (busca === filtros.q) return;
    const t = setTimeout(() => mudar({ q: busca }), 300);
    return () => clearTimeout(t);
  }, [busca]);

  const gravarUrl = (f: FiltrosTransportadoras, janela: JanelaTransportadora) => window.history.replaceState(window.history.state, '', `${window.location.pathname}${buscaDaTelaTransportadoras(f, janela)}`);
  const mudar = (patch: Partial<FiltrosTransportadoras>) =>
    setFiltros((atual) => {
      const novo = { ...atual, ...patch };
      gravarUrl(novo, lerJanelaTransportadoras(window.location.search));
      return novo;
    });

  const atualizarTudo = () => qc.invalidateQueries({ queryKey: ['vendedor', 'transportadoras'] });
  const fechar = () => {
    setEdicao(null);
    setTentou(false);
    setErroForm(null);
    gravarUrl(filtros, null);
  };
  const abrir = (id: string | null, form: FormTransportadora) => {
    setErroForm(null);
    setTentou(false);
    setEdicao({ id, form, inicial: form });
    gravarUrl(filtros, id ? { tipo: 'editar', id } : { tipo: 'novo', de: '' });
  };
  const abrirEdicao = (t: Transportadora) => abrir(t.id, formDaTransportadora(t));
  const abrirNova = (d?: Digitada) => abrir(null, d ? { ...FORM_VAZIO, nome: d.nome, documento: d.documento, telefone: d.telefone ?? '' } : FORM_VAZIO);

  const itens = useMemo(() => lista.data ?? [], [lista.data]);
  useEffect(() => {
    const pedida = daUrl.current;
    if (!pedida || !lista.data || !podeGerenciar) return;
    daUrl.current = null;
    if (pedida.tipo === 'editar') {
      const t = itens.find((x) => x.id === pedida.id);
      if (t) abrirEdicao(t);
      else gravarUrl(filtros, null);
    } else {
      const origem = pedida.de ? itens.find((x) => x.id === pedida.de) : undefined;
      abrir(null, origem ? rascunhoDeDuplicar(origem) : FORM_VAZIO);
      gravarUrl(filtros, pedida);
    }
  }, [lista.data, podeGerenciar]);

  const salvar = useMutation({
    mutationFn: async (e: { id: string | null; form: FormTransportadora }) =>
      e.id ? api<Transportadora>(`/vendedor/transportadoras/${e.id}`, { method: 'PUT', body: corpoDoForm(e.form) }) : api<Transportadora>('/vendedor/transportadoras', { method: 'POST', body: corpoDoForm(e.form) }),
    onSuccess: async () => {
      fechar();
      await atualizarTudo();
      toast('success', textoDeSalvo('Transportadora', 'f'));
    },
    onError: (e) => setErroForm(errorMessage(e)),
  });
  const alternar = useMutation({
    mutationFn: async (t: Transportadora) => api<Transportadora>(`/vendedor/transportadoras/${t.id}`, { method: 'PUT', body: { ativo: !t.ativo } }),
    onSuccess: async (t) => {
      setInativando(null);
      await atualizarTudo();
      toast('success', t.ativo ? 'Transportadora reativada.' : 'Transportadora inativada.');
    },
    onError: (e) => {
      setInativando(null);
      toast('danger', errorMessage(e));
    },
  });
  const erros = edicao ? validarForm(edicao.form) : {};
  const exportar = () => {
    downloadBlob(new Blob([transportadorasToCsv(itens)], { type: 'text/csv;charset=utf-8' }), `transportadoras_${localIsoDate(new Date(), sessao.fuso)}.csv`);
    toast('success', `CSV com ${itens.length} transportadoras exportado.`);
  };
  const confirmar = () => {
    setTentou(true);
    if (!edicao || Object.keys(validarForm(edicao.form)).length > 0) return;
    salvar.mutate(edicao);
  };
  const set = (k: keyof FormTransportadora, v: string) => setEdicao((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));

  const temFiltro = Boolean(filtros.q || filtros.ativas);
  const acoesDaPagina: AcaoDoMenu[] = [{ id: 'csv', rotulo: 'Exportar CSV', aoEscolher: exportar, desligada: itens.length === 0, testId: 'transportadoras.exportar-csv' }];
  const colunas: ColunaDaTabela<Transportadora>[] = [
    { id: 'nome', titulo: 'Nome', celula: (t) => nomeLegivel(t.nome), texto: (t) => t.nome, largura: '38%' },
    { id: 'cnpj', titulo: 'CNPJ', celula: (t) => <span className="tabular-nums">{t.documento ? formatarDocumento(t.documento) : '—'}</span>, texto: (t) => (t.documento ? formatarDocumento(t.documento) : ''), prioridade: 2, naoQuebra: true },
    { id: 'telefone', titulo: 'Telefone', celula: (t) => t.telefone ?? '—', texto: (t) => t.telefone ?? '', prioridade: 3, naoQuebra: true },
    // selo só na exceção (simulação do cadastro): a transportadora ativa fica sem selo
    { id: 'situacao', titulo: 'Situação', celula: (t) => (t.ativo ? null : <SeloSituacao selos={[{ tom: 'neutral', texto: 'Inativa' }]} />), texto: (t) => (t.ativo ? 'Ativa' : 'Inativa') },
    { id: 'origem', titulo: 'Origem', celula: (t) => (t.external_id ? 'ERP' : 'BKO'), prioridade: 3 },
  ];
  const colunasDigitadas: ColunaDaTabela<Digitada>[] = [
    { id: 'nome', titulo: 'Nome', celula: (d) => nomeLegivel(d.nome), texto: (d) => d.nome, largura: '40%' },
    { id: 'cnpj', titulo: 'CNPJ', celula: (d) => <span className="tabular-nums">{formatarDocumento(d.documento)}</span>, texto: (d) => formatarDocumento(d.documento), prioridade: 2, naoQuebra: true },
    { id: 'telefone', titulo: 'Telefone', celula: (d) => d.telefone ?? '—', texto: (d) => d.telefone ?? '', prioridade: 3, naoQuebra: true },
    { id: 'pedidos', titulo: 'Pedidos', celula: (d) => d.pedidos, numero: true, largura: '90px' },
  ];

  return (
    <div className="flex w-full max-w-[1180px] flex-col gap-5" data-testid="transportadoras.tela">
      <ListaCadastro<Transportadora>
        testId="transportadoras.lista"
        titulo={lista.data ? rotuloComContagem('Transportadoras e frete', itens.length) : 'Transportadoras e frete'}
        subtitulo={frete.data ? <span data-testid="frete.padrao">Frete padrão: {frete.data.modalidade_padrao}</span> : undefined}
        topo={
          <>
            {frete.isError && <ErrorBlock message={errorMessage(frete.error)} onRetry={() => void frete.refetch()} />}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar nome ou CNPJ', valor: busca, aoMudar: setBusca, testId: 'transportadoras.filtro-busca' }}
        filtros={
          <>
            <SelectField label="Situação" value={filtros.ativas} onChange={(e) => mudar({ ativas: e.target.value === '1' ? '1' : '' })} data-testid="transportadoras.filtro-situacao">
              <option value="">Todas</option>
              <option value="1">Só ativas</option>
            </SelectField>
            {temFiltro && (
              <Button
                size="sm"
                onClick={() => {
                  setBusca('');
                  mudar(FILTROS_TRANSP_VAZIOS);
                }}
                data-testid="transportadoras.limpar-filtros"
              >
                Limpar filtros
              </Button>
            )}
          </>
        }
        carregando={lista.isPending}
        filtrado={temFiltro}
        vazio="Nenhuma transportadora cadastrada"
        vazioComFiltro="Nenhuma transportadora com esses filtros."
        tabela={{
          rotulo: 'Transportadoras',
          colunas,
          linhas: itens,
          chave: (t) => t.id,
          testId: 'transportadoras.tabela',
          esmaecida: (t) => !t.ativo,
          resumo: (t) => [t.documento ? formatarDocumento(t.documento) : null, t.ativo ? null : 'Inativa'].filter(Boolean).join(' · ') || null,
          acaoPrincipal: podeGerenciar ? (t) => ({ id: 'editar', rotulo: 'Editar', aoEscolher: () => abrirEdicao(t), testId: `transportadoras.editar-${t.id}` }) : undefined,
          // Sem Duplicar (CNPJ único) e sem Excluir (a API só inativa): com uma ação só, ela aparece escrita (F10).
          acoesExtras: podeGerenciar
            ? (t) => [
                t.ativo
                  ? { id: 'inativar', rotulo: 'Inativar', perigo: true, aoEscolher: () => setInativando(t), testId: `transportadoras.alternar-${t.id}` }
                  : { id: 'reativar', rotulo: 'Reativar', desligada: alternar.isPending, aoEscolher: () => alternar.mutate(t), testId: `transportadoras.alternar-${t.id}` },
              ]
            : undefined,
        }}
        rodape={{ acoes: acoesDaPagina, novo: podeGerenciar ? { aoClicar: () => abrirNova(), testId: 'transportadoras.nova' } : undefined }}
      />

      {(digitadas.data?.length ?? 0) > 0 && (
        <Panel label="Digitadas" title={rotuloComContagem('Digitadas pelos vendedores', digitadas.data!.length)}>
          <TabelaDados
            rotulo="Digitadas pelos vendedores"
            colunas={colunasDigitadas}
            linhas={digitadas.data!}
            chave={(d) => d.documento}
            testId="transportadoras.digitadas"
            acaoPrincipal={podeGerenciar ? (d) => ({ id: 'cadastrar', rotulo: 'Cadastrar', aoEscolher: () => abrirNova(d), testId: `transportadoras.cadastrar-${d.documento}` }) : undefined}
          />
        </Panel>
      )}
      {(digitadas.data?.length ?? 0) > 0 && <div aria-hidden="true" className={CLASSE_RESERVA_DO_RODAPE} />}

      <JanelaCadastro
        open={!!edicao && podeGerenciar}
        tamanho="media"
        titulo={edicao?.id ? 'Editar transportadora' : 'Nova transportadora'}
        subtitulo={edicao ? subtituloDaJanela(edicao.id, edicao.inicial) : undefined}
        aoSalvar={confirmar}
        onClose={fechar}
        alterado={!!edicao && formAlterado(edicao.inicial, edicao.form)}
        salvando={salvar.isPending}
        testId="transportadoras"
      >
        {edicao && (
          <div className="flex flex-col gap-4" data-testid="transportadoras.form">
            {erroForm && <Notice tone="danger">{erroForm}</Notice>}
            <CampoFormulario rotulo="Nome" erro={tentou ? erros.nome : undefined}>
              <input className={CLASSE_CAMPO} value={edicao.form.nome} maxLength={120} aria-invalid={tentou && !!erros.nome} onChange={(e) => set('nome', e.target.value)} data-testid="transportadoras.nome" />
            </CampoFormulario>
            <CampoFormulario rotulo="CNPJ" erro={tentou ? erros.documento : undefined}>
              <input className={CLASSE_CAMPO} value={edicao.form.documento} inputMode="numeric" maxLength={18} aria-invalid={tentou && !!erros.documento} onChange={(e) => set('documento', e.target.value)} data-testid="transportadoras.cnpj" />
            </CampoFormulario>
            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="Inscrição estadual" opcional erro={tentou ? erros.inscricao_estadual : undefined}>
                <input className={CLASSE_CAMPO} value={edicao.form.inscricao_estadual} maxLength={20} aria-invalid={tentou && !!erros.inscricao_estadual} onChange={(e) => set('inscricao_estadual', e.target.value)} data-testid="transportadoras.ie" />
              </CampoFormulario>
              <CampoFormulario rotulo="Telefone" opcional erro={tentou ? erros.telefone : undefined}>
                <input className={CLASSE_CAMPO} value={edicao.form.telefone} maxLength={30} aria-invalid={tentou && !!erros.telefone} onChange={(e) => set('telefone', e.target.value)} data-testid="transportadoras.telefone" />
              </CampoFormulario>
            </div>
          </div>
        )}
      </JanelaCadastro>

      <ConfirmarExclusao
        open={!!inativando && podeGerenciar}
        acao="Inativar"
        objeto="a transportadora"
        nome={inativando?.nome ?? ''}
        aoConfirmar={() => inativando && alternar.mutate(inativando)}
        onClose={() => !alternar.isPending && setInativando(null)}
        executando={alternar.isPending}
        testId="transportadoras.inativar"
      />
    </div>
  );
}
