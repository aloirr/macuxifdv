/**
 * Página mínima que monta o kit do cadastro do BKO (T-0213; docs/design/componentes.md §5.7) fora do shell, para o
 * `kit-cadastro.spec.ts` medir no Chrome a 1366 e a 390 px: `ListaCadastro` (40 linhas, "Editar" + "Ações ▾"; `?abrir=1` liga o `aoAbrir`),
 * `RodapeCadastro` ("+ Novo" e ações da página), `JanelaCadastro` (média ou grande, com abas), `ConfirmarExclusao` e o
 * aviso de salvo do `ToastProvider`. Montada por `montar.ts` (esbuild + Tailwind do `apps/web`). Sem JSX: o
 * `tests/tsconfig.json` só checa `*.ts`.
 */
import { createElement as h, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ConfirmarExclusao,
  JanelaCadastro,
  ListaCadastro,
  PainelAba,
  TextField,
  ToastProvider,
  textoDeSalvo,
  useToast,
  type AcaoDoMenu,
  type TamanhoDaJanela,
} from '../../../packages/ui/src/web/index';

interface Linha {
  id: string;
  nome: string;
  cnpj: string;
  cidade: string;
  /** Outras ações além do "Editar": 0 = "Editar" escrito sozinho, sem menu; 1 = Excluir; 2 = Duplicar e Excluir. */
  extras: 0 | 1 | 2;
  /** Sem "Editar": só o "Ações ▾" (com `?abrir=1`, o kit cria o "Abrir"). */
  semEditar?: boolean;
}

const LINHAS: Linha[] = Array.from({ length: 40 }, (_, i) => ({
  id: `t${i + 1}`,
  nome: i === 0 ? 'Rodoviária Norte Cargas e Encomendas da Amazônia Ocidental' : `Transportadora ${i + 1}`,
  cnpj: `12.345.678/0001-${String(i).padStart(2, '0')}`,
  cidade: i % 2 ? 'Manaus' : 'Boa Vista',
  extras: i === 1 ? 1 : i === 4 ? 0 : 2,
  semEditar: i === 2,
}));

type Aba = 'dados' | 'frete';

function Tela() {
  const avisar = useToast();
  const parametros = new URLSearchParams(location.search);
  const tamanho = (parametros.get('tamanho') ?? 'media') as TamanhoDaJanela;
  const comAoAbrir = parametros.get('abrir') === '1';
  const [aberta, setAberta] = useState<null | { titulo: string }>(null);
  const [aba, setAba] = useState<Aba>('dados');
  const [alterado, setAlterado] = useState(false);
  const [excluir, setExcluir] = useState<Linha | null>(null);
  const [busca, setBusca] = useState('');

  const abrir = (titulo: string) => {
    setAba('dados');
    setAlterado(false);
    setAberta({ titulo });
  };
  const extras = (l: Linha): AcaoDoMenu[] => {
    const duplicar: AcaoDoMenu = { id: 'duplicar', rotulo: 'Duplicar', aoEscolher: () => abrir('Nova transportadora'), testId: `duplicar.${l.id}` };
    const exc: AcaoDoMenu = { id: 'excluir', rotulo: 'Excluir', perigo: true, aoEscolher: () => setExcluir(l), testId: `excluir.${l.id}` };
    return l.extras === 0 ? [] : l.extras === 1 ? [exc] : [duplicar, exc];
  };
  const campo = (label: string, testId: string): ReactNode => h(TextField, { label, 'data-testid': testId, onChange: () => setAlterado(true) } as Parameters<typeof TextField>[0]);

  return h(
    'div',
    { className: 'min-h-screen bg-ground md:pl-[240px]' },
    h('aside', { className: 'fixed inset-y-0 left-0 hidden w-[240px] bg-ink md:block', 'aria-hidden': 'true' }),
    h(
      'main',
      { className: 'px-4 py-4 md:px-8' },
      h(ListaCadastro<Linha>, {
        titulo: 'Transportadoras',
        busca: { rotulo: 'Buscar transportadora', valor: busca, aoMudar: setBusca },
        vazio: 'Nenhuma transportadora cadastrada',
        tabela: {
          colunas: [
            { id: 'nome', titulo: 'Nome', celula: (l) => l.nome, texto: (l) => l.nome },
            { id: 'cnpj', titulo: 'CNPJ', celula: (l) => l.cnpj, naoQuebra: true },
            { id: 'cidade', titulo: 'Cidade', celula: (l) => l.cidade, prioridade: 2 },
          ],
          linhas: LINHAS,
          chave: (l) => l.id,
          rotulo: 'Transportadoras',
          testId: 'tabela',
          linhaTestId: (l: Linha) => `linha.${l.id}`,
          acaoPrincipal: (l) => (l.semEditar ? null : { id: 'editar', rotulo: 'Editar', aoEscolher: () => abrir('Editar transportadora'), testId: `editar.${l.id}` }),
          acoesExtras: extras,
          ...(comAoAbrir ? { aoAbrir: () => abrir('Editar transportadora') } : {}),
          resumo: (l) => l.cnpj,
        },
        rodape: {
          acoes: [
            { id: 'csv', rotulo: 'Exportar CSV', aoEscolher: () => avisar('info', 'CSV') },
            { id: 'importar', rotulo: 'Importar', aoEscolher: () => avisar('info', 'Importar') },
          ],
          novo: { aoClicar: () => abrir('Nova transportadora') },
        },
      }),
    ),
    h(JanelaCadastro<Aba>, {
      open: !!aberta,
      titulo: aberta?.titulo ?? '',
      subtitulo: 'CNPJ 12.345.678/0001-90',
      tamanho,
      alterado,
      abas: { itens: [{ id: 'dados', rotulo: 'Dados' }, { id: 'frete', rotulo: 'Frete' }], valor: aba, onChange: setAba, rotulo: 'Partes do cadastro', idBase: 'jan' },
      onClose: () => setAberta(null),
      aoSalvar: () => {
        setAberta(null);
        avisar('success', textoDeSalvo('Transportadora', 'f'));
      },
      children: [
        h(
          PainelAba,
          { key: 'dados', idBase: 'jan', id: 'dados', ativo: aba === 'dados' },
          h('div', { className: 'flex flex-col gap-3' }, campo('Nome', 'campo.nome'), campo('CNPJ', 'campo.cnpj'), campo('Telefone', 'campo.fone')),
        ),
        h(PainelAba, { key: 'frete', idBase: 'jan', id: 'frete', ativo: aba === 'frete' }, h('div', { className: 'flex flex-col gap-3' }, campo('Modalidade', 'campo.modalidade'))),
      ],
    }),
    h(ConfirmarExclusao, {
      open: !!excluir,
      acao: 'Excluir',
      objeto: 'a transportadora',
      nome: excluir?.nome ?? '',
      aoConfirmar: () => setExcluir(null),
      onClose: () => setExcluir(null),
    }),
  );
}

const raiz = document.getElementById('raiz');
if (raiz) createRoot(raiz).render(h(ToastProvider, null, h(Tela)));
