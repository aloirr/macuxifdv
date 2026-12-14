/**
 * Leitura integral de recados no app mobile (Campo e Gestão):
 * - `<Folha rolavel>` com `rodapeFixo` (acima da barra de 3 botões do Android), texto completo sem `numberOfLines`
 *   e botões `Fechar` (sem link) ou `Abrir` + `Fechar` (com link interno);
 * - reserva de 72 dp no Android e 32 dp nas demais plataformas no fim da tela ou após as ações da tarefa;
 * - `BalaoRecadosETarefas` navega para a central (`onVerTodos()`) quando o recado não tem destino interno.
 */
import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sim = vi.hoisted(() => ({
  folhaProps: null as null | Record<string, unknown>,
  textosProps: [] as Array<Record<string, unknown>>,
  botoesProps: [] as Array<Record<string, unknown>>,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: <T,>(o: T) => o },
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => createElement('div', { 'data-testid': testID }, children),
  Text: ({ children, ...props }: Record<string, unknown> & { children?: ReactNode }) => {
    sim.textosProps.push(props);
    return createElement('span', { 'data-testid': String(props.testID ?? '') }, children);
  },
}));

vi.mock('@macuxi/ui/mobile', () => ({
  colors: { ink: '#111', ink2: '#555' },
  fonte: { body: {} },
  space: { xs: 4, sm: 8, md: 12 },
  type: { sub: {} },
  Folha: ({ children, rodapeFixo, ...props }: Record<string, unknown> & { children?: ReactNode; rodapeFixo?: ReactNode }) => {
    sim.folhaProps = { ...props, temRodapeFixo: Boolean(rodapeFixo) };
    return createElement('section', { 'data-testid': String(props.testID ?? 'folha') }, children, createElement('footer', null, rodapeFixo));
  },
  Botao: (props: Record<string, unknown>) => {
    sim.botoesProps.push(props);
    return createElement('button', { 'data-testid': String(props.testID ?? '') }, String(props.rotulo ?? ''));
  },
}));

import { metadadosDoRecado } from './linhas-recados-e-tarefas';

const { FolhaLeituraRecado } = await import('./folha-recado');

const ler = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('metadadosDoRecado', () => {
  it('monta remetente + data/hora no fuso da empresa e omite remetente quando ausente', () => {
    expect(
      metadadosDoRecado({ autor_nome: 'Sueli', updated_at: '2026-11-12T18:30:00Z' }, { hoje: '2026-11-12', fuso: 'America/Manaus' }),
    ).toBe('Sueli · hoje, 14:30');
    expect(
      metadadosDoRecado({ autor_nome: null, updated_at: '2026-11-11T15:05:00Z' }, { hoje: '2026-11-12', fuso: 'America/Manaus' }),
    ).toBe('ontem, 11:05');
    expect(
      metadadosDoRecado({ autor_nome: '   ', updated_at: '2026-11-08T14:00:00Z' }, { hoje: '2026-11-12', fuso: 'America/Manaus' }),
    ).toBe('08/11, 10:00');
  });
});

describe('FolhaLeituraRecado', () => {
  beforeEach(() => {
    sim.folhaProps = null;
    sim.textosProps.length = 0;
    sim.botoesProps.length = 0;
  });

  it('abre <Folha rolavel> com texto integral sem numberOfLines e botão único Fechar no rodapeFixo quando não há link', () => {
    const corpoLongo =
      'Atenção equipe comercial: a campanha de freios entra em vigor amanhã às 08h com condição especial para toda a carteira ativa.\n\nConfira a tabela atualizada antes de fechar os pedidos da semana e alinhe o prazo de entrega com a supervisão.';
    const onFechar = vi.fn();

    const html = renderToStaticMarkup(
      createElement(FolhaLeituraRecado, {
        recado: {
          id: 'r1',
          titulo: 'Campanha de freios da semana',
          corpo: corpoLongo,
          updated_at: '2026-11-12T18:30:00Z',
          autor_nome: 'Sueli',
          destino: null,
        },
        hoje: '2026-11-12',
        fuso: 'America/Manaus',
        onFechar,
        testID: 'recados-folha',
      }),
    );

    expect(sim.folhaProps).toMatchObject({
      visivel: true,
      rolavel: true,
      titulo: 'Campanha de freios da semana',
      rotuloFechar: 'Fechar recado',
      temRodapeFixo: true,
      testID: 'recados-folha',
    });

    const textoCorpo = sim.textosProps.find((p) => p.testID === 'recados-folha-corpo');
    expect(textoCorpo).toBeDefined();
    expect(textoCorpo?.numberOfLines).toBeUndefined();
    expect(html).toContain('Sueli · hoje, 14:30');
    expect(html).toContain('Confira a tabela atualizada antes de fechar os pedidos da semana');

    expect(sim.botoesProps).toHaveLength(1);
    expect(sim.botoesProps[0]).toMatchObject({ testID: 'recados-folha-fechar', rotulo: 'Fechar', nivel: 'principal' });
  });

  it('exibe Abrir + Fechar no rodapeFixo quando há link interno e fecha antes de navegar', () => {
    const onFechar = vi.fn();
    const onAbrirDestino = vi.fn();

    renderToStaticMarkup(
      createElement(FolhaLeituraRecado, {
        recado: {
          id: 'r2',
          titulo: 'Rota atualizada',
          corpo: 'Sua rota de hoje recebeu um novo cliente prioritário.',
          updated_at: '2026-11-12T16:00:00Z',
          autor_nome: 'Carlos',
          destino: '/m/rota',
        },
        hoje: '2026-11-12',
        fuso: 'America/Manaus',
        onFechar,
        onAbrirDestino,
        testID: 'recados-folha',
      }),
    );

    expect(sim.botoesProps).toHaveLength(2);
    expect(sim.botoesProps[0]).toMatchObject({ testID: 'recados-folha-abrir', rotulo: 'Abrir', nivel: 'principal' });
    expect(sim.botoesProps[1]).toMatchObject({ testID: 'recados-folha-fechar', rotulo: 'Fechar', nivel: 'neutro', alto: true });

    (sim.botoesProps[0]?.onPress as () => void)();
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(onAbrirDestino).toHaveBeenCalledWith('/m/rota');
  });

  it('mantém a folha fechada quando nenhum recado está selecionado', () => {
    renderToStaticMarkup(
      createElement(FolhaLeituraRecado, {
        recado: null,
        hoje: '2026-11-12',
        fuso: 'America/Manaus',
        onFechar: vi.fn(),
      }),
    );
    expect(sim.folhaProps?.visivel).toBe(false);
  });
});

describe('TelaTarefa', () => {
  it('TelaTarefa identifica a observação sem repetir a indicação de campo opcional', () => {
    const campo = ler('./tela-tarefa.tsx').match(/<TextInput\s+testID="tarefa-observacao"[^>]*\/>/)?.[0];
    expect(campo).toContain('placeholder="Observação"');
    expect(campo).toContain('accessibilityLabel="Observação"');
    expect(campo).not.toMatch(/opcional/i);
    expect(ler('./tela-tarefa.tsx')).toMatch(/observacao: \{[^}]*borderColor: colors\.lineStrong,/);
  });
});

describe('proteção contra barra de 3 botões do Android nas telas de recados e tarefas', () => {
  it('TelaRecadosETarefas, TelaNotificacoes e TelaTarefa respeitam a área inferior mínima de 72 dp no Android e 32 dp fora dele', () => {
    for (const rel of ['./tela-recados-e-tarefas.tsx', '../notificacoes.tsx']) {
      const src = ler(rel);
      expect(src, rel).toContain("contentStyle={{ paddingBottom: Platform.OS === 'android' ? 72 : 32 }}");
    }
    const tarefa = ler('./tela-tarefa.tsx');
    expect(tarefa).toContain("Math.max(bottom, Platform.OS === 'android' ? 72 : 32)");
    expect(tarefa).toContain('paddingBottom: acoes ? space.md : reserva');
    expect(tarefa).toContain('s.acoes, { paddingBottom: reserva }');
  });

  it('TelaRecadosETarefas e TelaNotificacoes abrem FolhaLeituraRecado ao tocar em recado sem link interno', () => {
    for (const rel of ['./tela-recados-e-tarefas.tsx', '../notificacoes.tsx']) {
      const src = ler(rel);
      expect(src, rel).toContain('<FolhaLeituraRecado');
      expect(src, rel).toContain('setRecadoAberto(');
    }
  });

  it('BalaoRecadosETarefas abre a central (onVerTodos) quando o recado não tem destino interno', () => {
    const src = ler('./balao-recados-e-tarefas.tsx');
    expect(src).toMatch(/if \(destino\) router\.navigate\(destino as never\);\s*else onVerTodos\(\);/);
  });
});
