import { criarArmazenamentoEmMemoria, ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';
import React, { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, expect, it, vi } from 'vitest';
import type { RankingResposta } from '../../contracts';
import { consultarRanking, type ResultadoRanking } from '../lib/ranking';
import { ConteudoRanking } from './ranking-screen';

// O Vitest do módulo transforma JSX no modo clássico.
vi.stubGlobal('React', React);
afterAll(() => vi.unstubAllGlobals());

vi.mock('@macuxi/platform-sdk/react', () => ({}));
vi.mock('../rotas', () => ({}));
vi.mock('../state/use-treinamento', () => ({}));
vi.mock('react-native', () => {
  const conteudo = ({ children }: { children: ReactNode }) => children;
  return { Text: conteudo, View: conteudo, StyleSheet: { create: (valor: unknown) => valor } };
});
vi.mock('@macuxi/ui/mobile', () => ({
  colors: {}, type: {}, fonte: {}, formatHHMM: () => '06:10',
  Cartao: ({ children }: { children: ReactNode }) => children,
  EstadoVazio: ({ titulo, texto }: { titulo: string; texto: string }) => [titulo, texto].join(' '),
  ChipEstado: ({ texto, testID }: { texto: string; testID: string }) => createElement('span', { id: testID }, texto),
}));

const render = (resultado: ResultadoRanking) =>
  renderToStaticMarkup(createElement(ConteudoRanking, { resultado, tz: 'America/Manaus' }));
const vazio: RankingResposta = {
  periodo: 'semanal', escopo: 'geral', data_ref: '2026-12-14', inicio: '2026-12-14', fim: '2026-12-20',
  calculado_em: '2026-12-14T10:10:00Z', linhas: [], minha_linha: null,
};

it('reserva o convite para um ranking consultado e realmente vazio', () => {
  expect(render({ dados: vazio, aviso: null })).toContain('Ninguém pontuou ainda Conclua uma lição para entrar.');
});

it.each([['regional', 'SEM_REGIONAL'], ['equipe', 'SEM_EQUIPE']] as const)(
  'sem vínculo de %s mostra apenas a orientação para mudar o filtro',
  async (escopo, codigo) => {
    const resultado = await consultarRanking(null, { periodo: 'acumulado', escopo }, async () => {
      throw new ErroHttp(422, codigo, 'Vínculo ausente.');
    });
    expect(render(resultado)).toBe(`Você não está em uma ${escopo}. Escolha Empresa.`);
  },
);

it('sem sinal distingue o mês indisponível da semana salva e não duplica posição, XP ou horário', async () => {
  const aparelho = criarArmazenamentoEmMemoria();
  const semana = { periodo: 'semanal', escopo: 'equipe' } as const;
  const eu = {
    usuario_id: '00000000-0000-4000-8000-000000000001', nome: 'Aluno',
    posicao: 1, pontos: 37, trilhas_concluidas: 1, eu: true,
  };
  await consultarRanking(aparelho, semana, async () => ({ ...vazio, ...semana, linhas: [eu], minha_linha: eu }));
  const semSinal = async () => { throw new ErroSemConexao(); };
  const mes = await consultarRanking(aparelho, { ...semana, periodo: 'mensal' }, semSinal);
  expect(render(mes)).toBe('Conecte-se à internet e puxe para atualizar o ranking.');
  const html = render(await consultarRanking(aparelho, semana, semSinal));
  expect(html).toContain('id="ranking-minha-posicao">Você');
  expect(html).toContain('Atualizado às 06:10');
  for (const trecho of ['Sem sinal.', '1º', '37 XP', '06:10']) expect(html.split(trecho)).toHaveLength(2);
});
