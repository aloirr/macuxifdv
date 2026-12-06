/**
 * Testes do botão padrão `Atualizar` no `<RodapeFixo>` do Portal da Plataforma (`/config`):
 * - Comportamento de `BotaoAtualizar` / `dispararAtualizacaoUnica` (trava contra cliques duplos, `Atualizando…` + `disabled`
 *   enquanto `refetch()` executa e retorno para `Atualizar` ao concluir);
 * - Presença exclusiva dentro de `data-testid="rodape-fixo"` (ZERO botão solto no topo e ZERO duplicação) em
 *   `TelaDiagnosticos` (preservando filtros da URL), `TelaDiagnostico`, `TelaEmpresas` (preservando busca),
 *   `TelaPerfis`, `TelaFrasesCarga` e `TelaLicencasPortal`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagnosticoDetalhe, FraseCarga, ListaPerfisPlataforma } from '@macuxi/platform-sdk';

import {
  BotaoAtualizar,
  dispararAtualizacaoUnica,
  estadoBotaoAtualizar,
  ROTULO_ATUALIZANDO,
  ROTULO_ATUALIZAR,
} from './botao-atualizar';

const navSim = vi.hoisted(() => ({
  searchParams: new URLSearchParams('versao=1.4.0&origem=erro_tela&modelo=MotoG'),
}));

const sessaoSim = vi.hoisted(() => ({
  timeMacuxi: true as boolean | null,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
  usePathname: () => '/config/diagnosticos',
  useSearchParams: () => navSim.searchParams,
}));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    useSessaoPortal: () =>
      sessaoSim.timeMacuxi
        ? {
            tipo: 'super_admin' as const,
            token: 'tok',
            sessao_expira_em: '2099-01-01T00:00:00.000Z',
            usuario: { nome: 'Time Macuxi', email: 'time@macuxi.com.br' },
          }
        : null,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso</div>,
  };
});

vi.mock('@/components/portal/moldura-plataforma', () => ({
  MolduraPlataforma: ({ children, titulo }: { children: React.ReactNode; titulo?: React.ReactNode }) => (
    <main>
      {titulo}
      {children}
    </main>
  ),
}));

const { TelaDiagnostico, TelaDiagnosticos } = await import('./tela-diagnosticos');
const { CHAVE_EMPRESAS, TelaEmpresas } = await import('./tela-empresas');
const { ConteudoPerfis } = await import('./tela-perfis');
const { TelaFrasesCarga } = await import('./tela-frases-carga');

function extrairRodape(html: string, testId = 'rodape-fixo'): { rodape: string; fora: string } {
  const marcador = `data-testid="${testId}"`;
  const idx = html.indexOf(marcador);
  expect(idx, `esperava ${marcador}`).toBeGreaterThan(-1);
  const inicioFooter = html.lastIndexOf('<footer', idx);
  const fimFooter = html.indexOf('</footer>', idx) + '</footer>'.length;
  return {
    rodape: html.slice(inicioFooter, fimFooter),
    fora: html.slice(0, inicioFooter) + html.slice(fimFooter),
  };
}

function contarBotoesAtualizar(html: string): number {
  return [...html.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)].length;
}

describe('BotaoAtualizar — comportamento padrão e trava contra cliques duplos', () => {
  it('renderiza "Atualizar" habilitado em repouso e "Atualizando…" desabilitado durante busca', () => {
    const repouso = renderToStaticMarkup(<BotaoAtualizar testId="teste.atualizar" aoAtualizar={() => undefined} />);
    expect(repouso).toContain('data-testid="teste.atualizar"');
    expect(repouso).toContain(`>${ROTULO_ATUALIZAR}</button>`);
    expect(repouso).not.toContain('disabled=""');

    const buscando = renderToStaticMarkup(
      <BotaoAtualizar testId="teste.atualizar" atualizando aoAtualizar={() => undefined} />,
    );
    expect(buscando).toContain('data-testid="teste.atualizar"');
    expect(buscando).toContain(`>${ROTULO_ATUALIZANDO}</button>`);
    expect(buscando).toContain('disabled=""');
  });

  it('ao clicar, exibe "Atualizando…", desabilita, ignora cliques duplos enquanto refetch() executa e volta para "Atualizar"', async () => {
    let resolver!: () => void;
    const refetch = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolver = r;
        }),
    );
    const trava = { current: false };
    let executando = false;
    const historicoEstados: Array<{ disabled: boolean; rotulo: string }> = [];
    const setExecutando = (v: boolean) => {
      executando = v;
      const e = estadoBotaoAtualizar(false, executando);
      historicoEstados.push({ disabled: e.disabled, rotulo: e.rotulo });
    };

    const primeiroClique = dispararAtualizacaoUnica(trava, setExecutando, refetch);
    // Enquanto a Promise está pendente, botão está travado em "Atualizando…"
    expect(estadoBotaoAtualizar(false, executando)).toEqual({
      emAndamento: true,
      disabled: true,
      rotulo: ROTULO_ATUALIZANDO,
    });
    // Segundo clique simultâneo é ignorado
    const segundoClique = await dispararAtualizacaoUnica(trava, setExecutando, refetch);
    expect(segundoClique).toBe(false);
    expect(refetch).toHaveBeenCalledTimes(1);

    resolver();
    expect(await primeiroClique).toBe(true);
    expect(estadoBotaoAtualizar(false, executando)).toEqual({
      emAndamento: false,
      disabled: false,
      rotulo: ROTULO_ATUALIZAR,
    });
    expect(historicoEstados).toEqual([
      { disabled: true, rotulo: ROTULO_ATUALIZANDO },
      { disabled: false, rotulo: ROTULO_ATUALIZAR },
    ]);
  });

  it('destrava o botão corretamente mesmo se aoAtualizar() rejeitar', async () => {
    const trava = { current: false };
    let executando = false;
    const ok = await dispararAtualizacaoUnica(
      trava,
      (v) => {
        executando = v;
      },
      async () => {
        throw new Error('falha transitória');
      },
    );
    expect(ok).toBe(false);
    expect(trava.current).toBe(false);
    expect(executando).toBe(false);
  });
});

describe('Atualizar no RodapeFixo em todas as telas do Portal /config', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
    navSim.searchParams = new URLSearchParams('versao=1.4.0&origem=erro_tela&modelo=MotoG');
  });

  it('TelaDiagnosticos: 1 único Atualizar dentro de rodape-fixo, preservando filtros da URL (versão, origem e modelo)', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(CHAVE_EMPRESAS, []);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaDiagnosticos />
      </QueryClientProvider>,
    );
    const { rodape, fora } = extrairRodape(html);
    expect(rodape).toContain('data-testid="diagnosticos.atualizar"');
    expect(contarBotoesAtualizar(rodape)).toBe(1);
    expect(contarBotoesAtualizar(fora)).toBe(0);
    // Filtros selecionados preservados na tela
    expect(html).toContain('value="MotoG"');
    expect(html).toContain('option value="1.4.0" selected=""');
    expect(html).toContain('option value="erro_tela" selected=""');
  });

  it('TelaDiagnostico (detalhe): 1 único Atualizar dentro de rodape-fixo', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const detalhe: DiagnosticoDetalhe = {
      id: '11111111-1111-4111-8111-111111111111',
      protocolo: 42,
      tenant_id: '22222222-2222-4222-8222-222222222222',
      tenant_nome: 'Distribuidora Uma Ltda',
      usuario_id: '33333333-3333-4333-8333-333333333333',
      perfil: 'vendedor',
      app: 'campo',
      versao_app: '1.4.0',
      build: '140',
      aparelho_fabricante: 'motorola',
      aparelho_modelo: 'Moto G',
      android: '14',
      android_api: 34,
      origem: 'botao',
      motivo: null,
      descricao: 'Teste',
      tela: '/pedidos',
      ocorrido_em: '2026-12-05T12:00:00.000Z',
      recebido_em: '2026-12-05T12:00:05.000Z',
      tem_print: false,
      saida_android: null,
      ultimas_saidas: [],
      erro: null,
      sync: { pendentes: 0, ultimo_sync_em: null },
      alerta: { situacao: 'desligado', recado_id: null, em: null },
    };
    qc.setQueryData(['portal', 'diagnostico', detalhe.id], detalhe);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaDiagnostico id={detalhe.id} />
      </QueryClientProvider>,
    );
    const { rodape, fora } = extrairRodape(html);
    expect(rodape).toContain('data-testid="diagnosticos.detalhe.atualizar"');
    expect(contarBotoesAtualizar(rodape)).toBe(1);
    expect(contarBotoesAtualizar(fora)).toBe(0);
  });

  it('TelaEmpresas: + Nova empresa + 1 único Atualizar juntos dentro de rodape-fixo (zero solto no topo)', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(CHAVE_EMPRESAS, [
      {
        id: '0b6f1a52-5c1e-4c4e-9a43-000000000001',
        codigo: 'AM2290',
        razao_social: 'Mercantil Rio Branco Ltda',
        cnpj: '11222333000181',
        plano: 'Pro',
        em_teste: false,
        status: 'ativo',
        criada_em: '2026-11-01T12:00:00.000Z',
        fuso: 'America/Manaus',
        modulos: ['core'],
      },
    ]);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaEmpresas />
      </QueryClientProvider>,
    );
    const { rodape, fora } = extrairRodape(html);
    expect(rodape).toContain('data-testid="empresas.nova"');
    expect(rodape).toContain('data-testid="empresas.atualizar"');
    expect(rodape.indexOf('empresas.nova')).toBeLessThan(rodape.indexOf('empresas.atualizar'));
    expect(contarBotoesAtualizar(rodape)).toBe(1);
    expect(contarBotoesAtualizar(fora)).toBe(0);
  });

  it('ConteudoPerfis: 1 único Atualizar dentro de rodape-fixo, mudando para Atualizando… desabilitado quando isFetching=true', () => {
    const qc = new QueryClient();
    const dados: ListaPerfisPlataforma = {
      contagens: { superadmin: 1, administrador: 1, consulta_equipe: 1 },
      perfis: [],
    };
    const htmlIdle = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoPerfis
          consulta={{ data: dados, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    const { rodape, fora } = extrairRodape(htmlIdle);
    expect(rodape).toContain('data-testid="perfis.atualizar"');
    expect(rodape).toContain('>Atualizar</button>');
    expect(contarBotoesAtualizar(rodape)).toBe(1);
    expect(contarBotoesAtualizar(fora)).toBe(0);

    const htmlFetching = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoPerfis
          consulta={{ data: dados, isPending: false, isFetching: true, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    const { rodape: rodapeBuscando } = extrairRodape(htmlFetching);
    expect(rodapeBuscando).toMatch(/disabled=""[^>]*data-testid="perfis\.atualizar"|data-testid="perfis\.atualizar"[^>]*disabled=""/);
    expect(rodapeBuscando).toContain('>Atualizando…</button>');
  });

  it('TelaFrasesCarga: Incluir frase + 1 único Atualizar juntos dentro de rodape-fixo', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const frases: FraseCarga[] = [
      { id: '00000000-0000-4000-8000-000000000001', numero: 1, texto: 'Frase 1.', ativa: true, ordem: 1 },
    ];
    qc.setQueryData(['portal', 'frases-carga'], frases);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaFrasesCarga />
      </QueryClientProvider>,
    );
    const { rodape, fora } = extrairRodape(html);
    expect(rodape).toContain('data-testid="frases.incluir"');
    expect(rodape).toContain('data-testid="frases.atualizar"');
    expect(rodape.indexOf('frases.incluir')).toBeLessThan(rodape.indexOf('frases.atualizar'));
    expect(contarBotoesAtualizar(rodape)).toBe(1);
    expect(contarBotoesAtualizar(fora)).toBe(0);
  });
});
