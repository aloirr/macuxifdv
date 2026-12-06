import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const estado = {
  isFetching: false,
  params: new URLSearchParams(),
  routerReplace: vi.fn(),
  routerPush: vi.fn(),
  refetches: new Map<string, ReturnType<typeof vi.fn>>(),
  chamadasBotao: [] as Array<{ testId: string; atualizando: boolean; aoAtualizar: () => void | Promise<unknown> }>,
  dadosPorChave: new Map<string, unknown>(),
};

function chaveTexto(queryKey: readonly unknown[]): string {
  return queryKey.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(':');
}

function spyRefetch(chave: string) {
  let fn = estado.refetches.get(chave);
  if (!fn) {
    fn = vi.fn(() => Promise.resolve({}));
    estado.refetches.set(chave, fn);
  }
  return fn;
}

vi.mock('next/navigation', () => ({
  useSearchParams: () => estado.params,
  useRouter: () => ({ replace: estado.routerReplace, push: estado.routerPush }),
  usePathname: () => '/bko',
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  usePode: () => true,
  useVisaoShell: () => ({
    app: 'web',
    perfil: 'admin',
    modulosAtivos: ['core', 'integracao', 'gestor', 'vendedor'],
    navegacao: [],
    pagina: () => ({ id: 'ok' }),
    pode: () => true,
    extensoes: () => [],
  }),
}));

vi.mock('@tanstack/react-query', () => ({
  keepPreviousData: (v: unknown) => v,
  useQueryClient: () => ({
    invalidateQueries: vi.fn(() => Promise.resolve()),
    refetchQueries: vi.fn(() => Promise.resolve()),
  }),
  useIsFetching: () => (estado.isFetching ? 1 : 0),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQuery: (opts: { queryKey: readonly unknown[]; enabled?: boolean }) => {
    const chave = chaveTexto(opts.queryKey);
    const refetch = spyRefetch(chave);
    const data = estado.dadosPorChave.get(chave);
    return {
      data,
      isPending: false,
      isError: false,
      error: null,
      isFetching: opts.enabled === false ? false : estado.isFetching,
      refetch,
    };
  },
  useInfiniteQuery: (opts: { queryKey: readonly unknown[] }) => {
    const chave = chaveTexto(opts.queryKey);
    const refetch = spyRefetch(chave);
    const page = estado.dadosPorChave.get(chave);
    return {
      data: page ? { pages: [page], pageParams: [''] } : undefined,
      isPending: false,
      isError: false,
      error: null,
      isFetching: estado.isFetching,
      isFetchingNextPage: false,
      hasNextPage: false,
      fetchNextPage: vi.fn(),
      refetch,
    };
  },
}));

vi.mock('../lib/queries', () => ({
  useMe: () => ({ data: { tenant: { timezone: 'America/Manaus' } } }),
  useHojeDoTenant: () => () => '2026-11-15',
  useSellersDeCampo: () => ({ data: [{ id: 'u1', name: 'Ana Vendedora' }], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));

vi.mock('./apps-macuxi/linha-apps-inicio', () => ({
  LinhaAppsInicio: () => null,
}));

vi.mock('./botao-atualizar', async () => {
  const real = await vi.importActual<typeof import('./botao-atualizar')>('./botao-atualizar');
  return {
    BotaoAtualizar: (props: import('./botao-atualizar').PropsBotaoAtualizar) => {
      estado.chamadasBotao.push({ testId: props.testId, atualizando: props.atualizando, aoAtualizar: props.aoAtualizar });
      return real.BotaoAtualizar(props);
    },
  };
});

import { AparelhosPage } from './aparelhos/aparelhos-page';
import { CoordenadasPage } from './coordenadas/coordenadas-page';
import { FarolConteudo } from './farol/farol-page';
import { FotosPdvPage } from './fotos-pdv/fotos-pdv-page';
import { IndicadoresPage } from './indicadores/indicadores-page';
import { InicioBkoPage } from './inicio/inicio-bko-page';
import { MetasPage } from './metas/metas-page';
import { RecadosPage } from './recados/recados-page';
import { TarefasPage } from './tarefas/tarefas-page';
import { VisitasPage } from './visitas/visitas-page';

function extrairRodape(html: string, rodapeTestId: string): string {
  const marcador = `data-testid="${rodapeTestId}"`;
  const inicio = html.indexOf(marcador);
  expect(inicio, `esperava RodapeFixo ${rodapeTestId}`).toBeGreaterThan(-1);
  const fim = html.indexOf('</footer>', inicio);
  return html.slice(inicio, fim);
}

beforeEach(() => {
  estado.isFetching = false;
  estado.params = new URLSearchParams();
  estado.routerReplace.mockClear();
  estado.routerPush.mockClear();
  estado.refetches.clear();
  estado.chamadasBotao = [];
  estado.dadosPorChave.clear();
});

describe('Comportamento padrão do botão Atualizar no RodapeFixo nas 9 telas do Core (+ Metas)', () => {
  it('InicioBkoPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch em todas as consultas ativas', async () => {
    estado.dadosPorChave.set('core:inicio-bko', {
      saudacao: 'Bom dia',
      data_extenso: 'Domingo, 15 de novembro',
      agora: '2026-11-15T14:00:00Z',
      fuso: 'America/Manaus',
      carga: null,
      usuarios_senha_vencida: 0,
      cadastro_incompleto: 0,
      hoje: { vendas: null, pedidos: null, positivacao: null, visitas: { feitas: 2, planejadas: 5, na_rota: 1 } },
    });

    const htmlNormal = renderToStaticMarkup(createElement(InicioBkoPage));
    const rodape = extrairRodape(htmlNormal, 'inicio-bko.rodape');
    expect(rodape).toContain('data-testid="inicio-bko.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');
    expect(rodape).not.toContain('disabled=""');

    const chamada = estado.chamadasBotao.find((b) => b.testId === 'inicio-bko.atualizar');
    expect(chamada).toBeDefined();
    await chamada?.aoAtualizar();
    expect(estado.refetches.get('core:inicio-bko')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:inicio-bko:monitor')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:inicio-bko:aprovacoes')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:inicio-bko:alertas')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:inicio-bko:ranking')).toHaveBeenCalledTimes(1);

    estado.isFetching = true;
    const htmlBuscando = renderToStaticMarkup(createElement(InicioBkoPage));
    const rodapeBuscando = extrairRodape(htmlBuscando, 'inicio-bko.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('FarolConteudo: Atualizar no RodapeFixo, Atualizando… + disabled e refetch preservando todos os filtros', async () => {
    estado.params = new URLSearchParams('mes=2026-10&equipe=eq1&vendedor=u1&cor=vermelho&q=mercado');
    const htmlNormal = renderToStaticMarkup(createElement(FarolConteudo));
    const rodape = extrairRodape(htmlNormal, 'farol.rodape');
    expect(rodape).toContain('data-testid="farol.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');
    expect(rodape).not.toContain('disabled=""');
    expect(htmlNormal.match(/data-testid="farol\.atualizar"/g)).toHaveLength(1);

    const chamada = estado.chamadasBotao.find((b) => b.testId === 'farol.atualizar');
    await chamada?.aoAtualizar();
    const chaveFarol = [...estado.refetches.keys()].find((k) => k.startsWith('core:farol:'));
    expect(chaveFarol).toContain('"mes":"2026-10"');
    expect(chaveFarol).toContain('"equipe":"eq1"');
    expect(chaveFarol).toContain('"vendedor":"u1"');
    expect(chaveFarol).toContain('"cor":"vermelho"');
    expect(chaveFarol).toContain('"busca":"mercado"');
    expect(estado.refetches.get(chaveFarol!)).toHaveBeenCalledTimes(1);
    expect(estado.routerReplace).not.toHaveBeenCalled();

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(FarolConteudo)), 'farol.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('IndicadoresPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch preservando periodo e usuario', async () => {
    estado.params = new URLSearchParams('periodo=2026-10&usuario=u1');
    const htmlNormal = renderToStaticMarkup(createElement(IndicadoresPage));
    const rodape = extrairRodape(htmlNormal, 'indicadores.rodape');
    expect(rodape).toContain('data-testid="indicadores.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'indicadores.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:indicadores:2026-10:u1')).toHaveBeenCalledTimes(1);
    expect(estado.routerReplace).not.toHaveBeenCalled();

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(IndicadoresPage)), 'indicadores.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('VisitasPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch preservando datas, usuário, raio e etapas', async () => {
    estado.params = new URLSearchParams('de=2026-11-01&ate=2026-11-10&usuario=u1&fora=true&pendente=true');
    const htmlNormal = renderToStaticMarkup(createElement(VisitasPage));
    const rodape = extrairRodape(htmlNormal, 'visitas.rodape');
    expect(rodape).toContain('data-testid="visitas.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'visitas.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:visitas:2026-11-01:2026-11-10:u1:true')).toHaveBeenCalledTimes(1);
    expect(estado.routerReplace).not.toHaveBeenCalled();

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(VisitasPage)), 'visitas.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('CoordenadasPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch real', async () => {
    const htmlNormal = renderToStaticMarkup(createElement(CoordenadasPage));
    const rodape = extrairRodape(htmlNormal, 'coordenadas.rodape');
    expect(rodape).toContain('data-testid="coordenadas.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'coordenadas.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:coordenadas-sugeridas')).toHaveBeenCalledTimes(1);

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(CoordenadasPage)), 'coordenadas.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('FotosPdvPage: Novo tipo + Atualizar juntos no RodapeFixo, Atualizando… + disabled e refetch real', async () => {
    const htmlNormal = renderToStaticMarkup(createElement(FotosPdvPage));
    const rodape = extrairRodape(htmlNormal, 'fotos-pdv.rodape');
    expect(rodape).toContain('data-testid="fotos-pdv.novo"');
    expect(rodape).toContain('data-testid="fotos-pdv.atualizar"');
    expect(rodape.indexOf('fotos-pdv.novo')).toBeLessThan(rodape.indexOf('fotos-pdv.atualizar'));
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'fotos-pdv.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:fotos-tipos')).toHaveBeenCalledTimes(1);

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(FotosPdvPage)), 'fotos-pdv.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('AparelhosPage: Atualizar + Exportar CSV juntos no RodapeFixo, Atualizando… + disabled e refetch preservando filtros', async () => {
    estado.params = new URLSearchParams('situacao=bloqueado&q=samsung');
    const htmlNormal = renderToStaticMarkup(createElement(AparelhosPage));
    const rodape = extrairRodape(htmlNormal, 'aparelhos.rodape');
    expect(rodape).toContain('data-testid="aparelhos.atualizar"');
    expect(rodape).toContain('data-testid="aparelhos.exportar-csv"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'aparelhos.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:dispositivos:bloqueado:samsung')).toHaveBeenCalledTimes(1);
    expect(estado.routerReplace).not.toHaveBeenCalled();

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(AparelhosPage)), 'aparelhos.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('RecadosPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch de caixa, enviados e equipe', async () => {
    const htmlNormal = renderToStaticMarkup(createElement(RecadosPage));
    const rodape = extrairRodape(htmlNormal, 'recados.rodape');
    expect(rodape).toContain('data-testid="recados.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'recados.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:notificacoes')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:recados-enviados')).toHaveBeenCalledTimes(1);
    expect(estado.refetches.get('core:equipe-hierarquia')).toHaveBeenCalledTimes(1);

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(RecadosPage)), 'recados.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('TarefasPage: Nova tarefa + Atualizar no RodapeFixo, Atualizando… + disabled e refetch real', async () => {
    const htmlNormal = renderToStaticMarkup(createElement(TarefasPage));
    const rodape = extrairRodape(htmlNormal, 'tarefas.rodape');
    expect(rodape).toContain('data-testid="tarefas.nova"');
    expect(rodape).toContain('data-testid="tarefas.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'tarefas.atualizar')?.aoAtualizar();
    const chaveLista = [...estado.refetches.keys()].find((k) => k.includes('tarefas') && k.includes('lista'));
    expect(chaveLista).toBeDefined();
    expect(estado.refetches.get(chaveLista!)).toHaveBeenCalledTimes(1);

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(TarefasPage)), 'tarefas.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('MetasPage: Atualizar no RodapeFixo, Atualizando… + disabled e refetch preservando mes e equipe', async () => {
    estado.params = new URLSearchParams('mes=2026-10&equipe=eq1');
    const htmlNormal = renderToStaticMarkup(createElement(MetasPage));
    const rodape = extrairRodape(htmlNormal, 'metas.rodape');
    expect(rodape).toContain('data-testid="metas.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');

    await estado.chamadasBotao.find((b) => b.testId === 'metas.atualizar')?.aoAtualizar();
    expect(estado.refetches.get('core:metas-painel:2026-10:eq1')).toHaveBeenCalledTimes(1);
    expect(estado.routerReplace).not.toHaveBeenCalled();

    estado.isFetching = true;
    const rodapeBuscando = extrairRodape(renderToStaticMarkup(createElement(MetasPage)), 'metas.rodape');
    expect(rodapeBuscando).toContain('disabled=""');
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });
});
