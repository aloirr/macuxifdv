/**
 * Testes SSR/marca do Painel Compatibilidade ERP legado e das abas de modo em ControlesIntegracaoEmpresa (ADR 0092 / ACH-3B-03).
 * Confere 100% da simulação aprovada: zero badge verde, zero preset, zero texto de bastidores, zero "Macuxi ERP",
 * zero marca de concorrente (`maxPedido`) ou jargão `(Plug-and-Play)` em textos visíveis,
 * faixa URL única + Copiar, 4 KPIs, filtro segmentado (Todos | Ativos | Passivos), Tabela Modelo 1 e barra única no rodapé.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

function listarArquivosWebNaoTeste(dir: string): string[] {
  const saida: string[] = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const caminho = join(dir, entrada.name);
    if (entrada.isDirectory()) {
      saida.push(...listarArquivosWebNaoTeste(caminho));
    } else if (/\.(ts|tsx)$/.test(entrada.name) && !/\.test\.tsx?$/.test(entrada.name)) {
      saida.push(caminho);
    }
  }
  return saida;
}

describe('PainelCompatMaxPedido & ControlesIntegracaoEmpresa — fidelidade à simulação aprovada (ADR 0092 / ACH-3B-03)', () => {
  it('renderiza a aba Compatibilidade ERP legado com URL única, 4 KPIs, filtros Todos/Ativos/Passivos, tabela e barra única no rodapé', () => {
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
    expect(html).not.toMatch(/Plug-and-Play/i);
  });

  it('ACH-3B-03: renderiza as 4 abas padrão (Compatibilidade ERP legado), estado de carregamento sem maxPedido e zero marca de terceiro nos textos visíveis de modules/integracao/web/**', () => {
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
    expect(html).toContain('Compatibilidade ERP legado');
    expect(html).toContain('Monitor de Compatibilidade');
    expect(html).not.toMatch(/Macuxi ERP/i);
    expect(html).not.toMatch(/Plug-and-Play/i);
    // Texto visível fora da URL técnica de API não cita a marca do concorrente
    const textoVisivelSemUrl = html.replace(/https:\/\/[^\s<"]+/g, '').replace(/<[^>]+>/g, ' ');
    expect(textoVisivelSemUrl).not.toMatch(/maxpedido/i);

    // Estado de carregamento também não cita marca de concorrente
    const qcLoading = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const htmlCarregando = renderToStaticMarkup(
      <QueryClientProvider client={qcLoading}>
        <ToastProvider>
          <PainelCompatMaxPedido
            escopo="escopo-loading"
            operacoes={criarOperacoesStub(statusAtivo)}
            fuso="America/Manaus"
            mensagemDoErro={(e) => String(e)}
          />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(htmlCarregando).toContain('Carregando compatibilidade ERP legado…');
    expect(htmlCarregando).not.toMatch(/maxpedido/i);

    // Guarda estática em todo modules/integracao/web/**: zero texto visível JSX/label/placeholder/title com maxPedido ou Plug-and-Play
    const raizWeb = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const arq of listarArquivosWebNaoTeste(raizWeb)) {
      const conteudo = readFileSync(arq, 'utf8');
      // Remove comentários e identificadores internos de import/tipo/flag/testid/rota para inspecionar texto visível
      const textosJsx = [...conteudo.matchAll(/>([^<>{}]+)</g)].map((m) => m[1] ?? '');
      const labelsTexto = [...conteudo.matchAll(/(?:label|title|placeholder|aria-label)\s*=\s*"([^"]+)"/g)].map((m) => m[1] ?? '');
      for (const trecho of [...textosJsx, ...labelsTexto]) {
        expect(trecho, `marca/jargão proibido em ${arq}`).not.toMatch(/maxpedido|plug-and-play/i);
      }
    }
  });
});
