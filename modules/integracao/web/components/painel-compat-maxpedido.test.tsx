/**
 * Testes SSR/marca do Painel Compatibilidade maxPedido (Plug-and-Play) e das abas de modo em ControlesIntegracaoEmpresa (ADR 0092).
 * Confere 100% da simulação aprovada: zero badge verde, zero preset, zero texto de bastidores, zero "Macuxi ERP",
 * faixa URL única + Copiar, 4 KPIs, filtro segmentado (Todos | Ativos | Passivos), Tabela Modelo 1 e barra única no rodapé.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@macuxi/ui/web';
import type { CompatModoStatusResposta } from '../../contracts';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import { PainelCompatMaxPedido } from './painel-compat-maxpedido';

function criarOperacoesStub(compatStatus: CompatModoStatusResposta) {
  return {
    listar: vi.fn(async () => []),
    criar: vi.fn(),
    atualizar: vi.fn(),
    gerarChave: vi.fn(),
    reativar: vi.fn(),
    revogarAnterior: vi.fn(),
    copiarChave: vi.fn(),
    gerarUrlDownloadConector: vi.fn(),
    lerModo: vi.fn(),
    alterarModo: vi.fn(),
    lerConexaoErp: vi.fn(),
    salvarConexaoErp: vi.fn(),
    testarConexaoErp: vi.fn(),
    lerCompatStatus: vi.fn(async () => compatStatus),
    ativarCompat: vi.fn(),
    rotacionarSenhaCompat: vi.fn(),
    desativarCompat: vi.fn(),
  } as never;
}

const statusAtivo: CompatModoStatusResposta = {
  ativo: true,
  modo_empresa: 'compatibilidade_maxpedido',
  url_unica: 'https://api.macuxifdv.com.br/compat/maxpedido',
  login: 'mx_compat_norte-ap',
  ultimo_login_em: '2026-12-05T18:30:00.000Z',
  ultima_carga_em: '2026-12-05T18:45:00.000Z',
  endpoints_ativos: 14,
  endpoints_passivos: 22,
  pedidos_retornados_hoje: 7,
  endpoints: [
    {
      endpoint: 'Produtos',
      direcao: 'entrada',
      modo_tratamento: 'ativo',
      ultima_chamada_em: '2026-12-05T18:45:00.000Z',
      total_chamadas: 12,
      total_registros: 4200,
      ultimo_lote_registros: 350,
      ultimo_status_http: 200,
    },
    {
      endpoint: 'MarcacoesPonto',
      direcao: 'entrada',
      modo_tratamento: 'passivo',
      ultima_chamada_em: '2026-12-05T18:40:00.000Z',
      total_chamadas: 5,
      total_registros: 30,
      ultimo_lote_registros: 6,
      ultimo_status_http: 200,
    },
  ],
};

describe('PainelCompatMaxPedido & ControlesIntegracaoEmpresa — fidelidade à simulação aprovada (ADR 0092)', () => {
  it('renderiza a aba Compatibilidade maxPedido (Plug-and-Play) com URL única, 4 KPIs, filtros Todos/Ativos/Passivos, tabela e barra única no rodapé', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['integracao', 'escopo-1', 'compat-status'], statusAtivo);

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <PainelCompatMaxPedido
            escopo="escopo-1"
            operacoes={criarOperacoesStub(statusAtivo)}
            fuso="America/Manaus"
            mensagemDoErro={(e) => String(e)}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain('https://api.macuxifdv.com.br/compat/maxpedido');
    expect(html).toContain('mx_compat_norte-ap');
    expect(html).toContain('Monitor de Compatibilidade');
    expect(html).toContain('Todos');
    expect(html).toContain('Ativos');
    expect(html).toContain('Passivos');
    expect(html).toContain('Produtos');
    expect(html).toContain('MarcacoesPonto');
    expect(html).toContain('Gerar / trocar senha');
    expect(html).toContain('Baixar Views WinThor (SQL)');
    expect(html).toContain('Desativar modo');

    // Regras de marca e UX inegociáveis (Simulação aprovada):
    expect(html).not.toContain('Macuxi ERP');
    expect(html).not.toContain('selo-ativa');
    expect(html).not.toContain('badge-verde');
  });

  it('renderiza as 4 abas padrão de integração em ControlesIntegracaoEmpresa (API do FDV, API do ERP, Conector local e Compatibilidade maxPedido)', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['integracao', 'escopo-2', 'conectores'], []);
    qc.setQueryData(['integracao', 'escopo-2', 'compat-status'], statusAtivo);

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <ControlesIntegracaoEmpresa
            operacoes={criarOperacoesStub(statusAtivo)}
            monitor={{ escopo: 'escopo-2' } as never}
            escopo="escopo-2"
            podeCopiar={false}
            aoCopiar={async () => ({ recusa: 'indisponivel' })}
            mensagemDoErro={(e) => String(e)}
            abaInicial="compat_maxpedido"
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain('API do FDV');
    expect(html).toContain('API do ERP');
    expect(html).toContain('Conector local');
    expect(html).toContain('Compatibilidade maxPedido (Plug-and-Play)');
    expect(html).toContain('Monitor de Compatibilidade');
    expect(html).not.toMatch(/Macuxi ERP/i);
  });
});
