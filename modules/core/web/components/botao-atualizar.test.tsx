import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BotaoAtualizar } from './botao-atualizar';
import { CHAVE_CONSULTORES, CHAVE_EQUIPES, chaveLista, criarApiTarefas } from './tarefas/api';
import { criarApiSimulada, novoQueryClient, renderizar } from './tarefas/api-simulada';
import { TarefasPage } from './tarefas/tarefas-page';

const ler = (rel: string) => readFileSync(join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n');

const TELAS_COM_BOTAO_PADRAO = [
  { arquivo: 'inicio/inicio-bko-page.tsx', rodape: 'inicio-bko.rodape', botao: 'inicio-bko.atualizar' },
  { arquivo: 'farol/farol-page.tsx', rodape: 'farol.rodape', botao: 'farol.atualizar' },
  { arquivo: 'indicadores/indicadores-page.tsx', rodape: 'indicadores.rodape', botao: 'indicadores.atualizar' },
  { arquivo: 'visitas/visitas-page.tsx', rodape: 'visitas.rodape', botao: 'visitas.atualizar' },
  { arquivo: 'coordenadas/coordenadas-page.tsx', rodape: 'coordenadas.rodape', botao: 'coordenadas.atualizar' },
  { arquivo: 'fotos-pdv/fotos-pdv-page.tsx', rodape: 'fotos-pdv.rodape', botao: 'fotos-pdv.atualizar' },
  { arquivo: 'aparelhos/aparelhos-page.tsx', rodape: 'aparelhos.rodape', botao: 'aparelhos.atualizar' },
  { arquivo: 'recados/recados-page.tsx', rodape: 'recados.rodape', botao: 'recados.atualizar' },
  { arquivo: 'tarefas/tarefas-page.tsx', rodape: 'tarefas.rodape', botao: 'tarefas.atualizar' },
  { arquivo: 'metas/metas-page.tsx', rodape: 'metas.rodape', botao: 'metas.atualizar' },
] as const;

describe('BotaoAtualizar (componente padrão do RodapeFixo)', () => {
  it('renderiza habilitado com rótulo "Atualizar" quando não está buscando', () => {
    const aoAtualizar = vi.fn();
    const html = renderToStaticMarkup(
      createElement(BotaoAtualizar, {
        atualizando: false,
        aoAtualizar,
        ariaLabel: 'Atualizar os indicadores',
        testId: 'teste.atualizar',
      }),
    );
    expect(html).toContain('data-testid="teste.atualizar"');
    expect(html).toContain('aria-label="Atualizar os indicadores"');
    expect(html).toContain('>Atualizar</button>');
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('Atualizando…');
  });

  it('fica desabilitado com rótulo "Atualizando…" enquanto busca', () => {
    const html = renderToStaticMarkup(
      createElement(BotaoAtualizar, {
        atualizando: true,
        aoAtualizar: vi.fn(),
        ariaLabel: 'Atualizar os indicadores',
        testId: 'teste.atualizar',
      }),
    );
    expect(html).toContain('data-testid="teste.atualizar"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('>Atualizando…</button>');
  });

  it('dispara aoAtualizar no onClick real do botão', () => {
    const aoAtualizar = vi.fn();
    const el = BotaoAtualizar({ atualizando: false, aoAtualizar, testId: 'teste.atualizar' });
    el.props.onClick();
    expect(aoAtualizar).toHaveBeenCalledTimes(1);
  });
});

describe('Auditoria estrutural: Atualizar sempre no RodapeFixo e nunca solto/duplicado', () => {
  for (const tela of TELAS_COM_BOTAO_PADRAO) {
    it(`${tela.arquivo}: possui exatamente um BotaoAtualizar (${tela.botao}) no RodapeFixo (${tela.rodape}) e nenhum botão no PageHeader`, () => {
      const fonte = ler(tela.arquivo);
      expect(fonte).toContain(`testId="${tela.rodape}"`);
      expect(fonte).toContain(`testId="${tela.botao}"`);
      expect(fonte).toContain('<RodapeFixo');
      expect(fonte).not.toMatch(/<PageHeader[^>]*actions=/);
      // Zero duplicação: exatamente 1 BotaoAtualizar e nenhuma outra ação Atualizar duplicada
      expect(fonte.match(/<BotaoAtualizar\b/g)).toHaveLength(1);
      expect(fonte).not.toMatch(/id:\s*['"]atualizar['"]/);
      expect(fonte).not.toMatch(/>\s*Atualizar\s*<\/Button>/);
    });
  }

  it('routes-page.tsx: botão Atualizar no RodapeCadastro usa rótulo "Atualizando…" durante busca', () => {
    const fonte = ler('routes/routes-page.tsx');
    expect(fonte).toContain("rotulo: q.isFetching ? 'Atualizando…' : 'Atualizar'");
    expect(fonte).toContain('desligada: q.isFetching');
    expect(fonte).toContain('aoEscolher: () => void q.refetch()');
  });
});

describe('TarefasPage (renderização real com QueryClient): RodapeFixo sempre com Atualizar', () => {
  const sim = criarApiSimulada({
    'GET /core/tarefas': { itens: [] },
    'GET /core/equipe/hierarquia': { membros: [] },
    'GET /core/equipes': { itens: [] },
  });
  const apiTarefas = criarApiTarefas(sim.chamar);

  async function cacheVazio() {
    const qc = novoQueryClient();
    await qc.prefetchQuery({ queryKey: chaveLista({}), queryFn: () => apiTarefas.listar({}) });
    await qc.prefetchQuery({ queryKey: CHAVE_CONSULTORES, queryFn: apiTarefas.consultores });
    await qc.prefetchQuery({ queryKey: CHAVE_EQUIPES, queryFn: apiTarefas.equipes });
    return qc;
  }

  it('exibe Nova tarefa + Atualizar juntos no RodapeFixo com tarefa.criar e mantém Atualizar mesmo sem tarefa.criar', async () => {
    const qc = await cacheVazio();
    const comCriar = renderizar(createElement(TarefasPage, { cliente: apiTarefas }), ['tarefa.acompanhar', 'tarefa.criar'], qc);
    const rodapeComCriar = comCriar.slice(comCriar.indexOf('data-testid="tarefas.rodape"'));
    expect(rodapeComCriar).toContain('data-testid="tarefas.nova"');
    expect(rodapeComCriar).toContain('data-testid="tarefas.atualizar"');
    expect(rodapeComCriar).toContain('>Atualizar</button>');
    expect(rodapeComCriar.indexOf('tarefas.nova')).toBeLessThan(rodapeComCriar.indexOf('tarefas.atualizar'));

    const semCriar = renderizar(createElement(TarefasPage, { cliente: apiTarefas }), ['tarefa.acompanhar'], qc);
    const rodapeSemCriar = semCriar.slice(semCriar.indexOf('data-testid="tarefas.rodape"'));
    expect(rodapeSemCriar).not.toContain('data-testid="tarefas.nova"');
    expect(rodapeSemCriar).toContain('data-testid="tarefas.atualizar"');
    expect(rodapeSemCriar).toContain('>Atualizar</button>');
  });
});
