// Entrada do print: a página REAL de Trilhas do BKO (TrilhasPage + TrilhaJanela) com dados fictícios. Só o platform-sdk é trocado por stubs.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@macuxi/ui/web';
import { createRoot } from 'react-dom/client';
import { TrilhasPage } from '../../../../../../modules/treinamento/web/pages/trilhas-page';
import { respostas } from './sdk-web';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const iso = (d: string) => `${d}:00Z`;
const resumo = (n: number, titulo: string, status: 'rascunho' | 'publicada' | 'arquivada', extra: Record<string, unknown> = {}) => ({
  id: uuid(n), titulo, status, obrigatoria: false, prazo: null, modulos: 2, licoes: 6, quizzes: 2, publico_perfis: ['vendedor', 'promotor'], publico_equipes: 0, publicada_em: null, updated_at: iso('2026-11-27T14:20'), ...extra,
});
const itens = [
  resumo(1, 'Boas-vindas ao Macuxi Campo', 'publicada', { publico_perfis: [] }),
  resumo(2, 'Técnicas de negociação', 'publicada', { licoes: 8, quizzes: 3, publico_perfis: ['vendedor'], updated_at: iso('2026-11-21T19:00') }),
  resumo(3, 'Mix obrigatório 2027', 'rascunho', { obrigatoria: true, prazo: '2027-01-31', licoes: 4, quizzes: 1, updated_at: iso('2026-11-29T21:45') }),
  resumo(4, 'Segurança na rota', 'publicada', { licoes: 3, quizzes: 1, publico_perfis: ['vendedor', 'promotor', 'supervisor'], updated_at: iso('2026-11-10T12:30') }),
  resumo(5, 'Campanha de Páscoa 2026', 'arquivada', { licoes: 5, publico_perfis: ['promotor'], updated_at: iso('2026-04-15T13:00') }),
];
const licao = (n: number, ordem: number, titulo: string, tipo: string, quiz: unknown = null) => ({
  id: uuid(n), ordem, titulo, tipo, texto: tipo === 'texto' ? 'Os itens do mix de 2027 e como apresentar cada um na gôndola.' : null, midia_url: tipo === 'video' ? 'https://exemplo.com/mix.mp4' : null, duracao_estimada_seg: 120, pre_requisitos: [], quiz,
});
const detalhe = (id: string) => {
  const r = itens.find((i) => i.id === id)!;
  return {
    id, tenant_id: uuid(900), titulo: r.titulo, descricao: 'Os itens do mix de 2027 e como apresentar cada um.', obrigatoria: r.obrigatoria, sequencial: true, prazo: r.prazo,
    publico_alvo: { perfis: r.publico_perfis, equipes: [] }, status: r.status, publicada_em: null, arquivada_em: null, created_at: iso('2026-11-01T12:00'), updated_at: r.updated_at,
    problemas_para_publicar: r.status === 'rascunho' ? ['Falta uma questão com alternativa correta na Lição 2.'] : [],
    modulos: [
      { id: uuid(10), ordem: 1, titulo: 'Conhecendo o mix', pre_requisitos: [], licoes: [licao(20, 1, 'Visão geral do mix', 'texto'), licao(21, 2, 'Como expor na gôndola', 'video', { id: uuid(30), questoes: [{ id: uuid(40), ordem: 1, enunciado: 'Onde fica o item de maior giro?', alternativas: [{ id: uuid(50), texto: 'Na altura dos olhos', correta: true }, { id: uuid(51), texto: 'No fundo da gôndola', correta: false }] }] })] },
      { id: uuid(11), ordem: 2, titulo: 'Vendendo o mix', pre_requisitos: [], licoes: [licao(22, 1, 'Argumentos de venda', 'texto')] },
    ],
  };
};
respostas.chamar = async (caminho, opcoes) => {
  if (caminho === '/treinamento/bko/trilhas') {
    const status = opcoes?.query?.status;
    return { itens: status ? itens.filter((i) => i.status === status) : itens };
  }
  const m = /^\/treinamento\/bko\/trilhas\/([0-9a-f-]{36})$/.exec(caminho);
  if (m) return detalhe(m[1]!);
  return {};
};

createRoot(document.getElementById('raiz')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <div style={{ padding: 24 }}>
        <TrilhasPage />
      </div>
    </ToastProvider>
  </QueryClientProvider>,
);
