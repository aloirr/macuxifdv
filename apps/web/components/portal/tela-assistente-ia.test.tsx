/**
 * Testes da tela `/config › Assistente IA` (ADR 0090, RF-IA-01..05, RN-IA-01..05, RN-IA-07, RN-IA-12):
 * - Aba Provedores e Travas: 3 cards enxutos (Nome, prefixo mascarado / Sem chave, último teste), 1 único campo `Chave de API`,
 *   lista Claude com `claude-haiku-5-5` e `claude-sonnet-5-5` + ID customizado, travas financeiras sem frases de ajuda óbvias,
 *   valores objetivos (`R$ 2.900,00`, `US$ 218,40 / US$ 500,00 (43,7%)`) e 4 botões juntos no `RodapeFixo`;
 * - Aba Consumo e Pesquisas: 4 períodos autorizados (`Hoje`, `7 dias`, `Mês atual`, `Mês anterior`), 6 KPIs, Tabela Modelo 1
 *   por empresa e por usuário com coluna `Situação` unificada (sem coluna vazia `EXCEÇÃO`; selo só na exceção; zero badge verde),
 *   Pesquisas e intenções, Resumo executivo do período e rodapé mantendo apenas `Gerar resumo executivo do período` (sem `Exportar CSV`);
 * - Modais de revogação (senha), configuração de empresa e cota de usuário;
 * - Conformidade estática: zero cor literal (`#...` / `rgb(`), zero `tone="success"`, zero textos cortados pela ata de enxugamento,
 *   uso de `Abas` (sublinhado Azul Noite), `RodapeFixo` e `MolduraPlataforma` (preserva `Baixar app oficial`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonitoramentoIaResposta, PainelConfigIaResposta } from '@macuxi/platform-sdk';

const sessaoSim = vi.hoisted(() => ({ timeMacuxi: true as boolean | null }));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso</div>,
  };
});

vi.mock('@/components/portal/moldura-plataforma', () => ({
  MolduraPlataforma: ({ children }: { children: React.ReactNode }) => <div data-testid="moldura">{children}</div>,
}));

const {
  CHAVE_IA_CONFIG,
  ConteudoAssistenteIa,
  ModalConfigurarEmpresaIa,
  ModalCotaUsuarioIa,
  ModalRevogarChaveIa,
  TelaAssistenteIa,
} = await import('@/components/portal/tela-assistente-ia');

const CONFIG_OK: PainelConfigIaResposta = {
  provedores: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      provedor: 'claude',
      ativo: true,
      modelo_padrao: 'claude-haiku-5-5',
      modelo_complexo: 'claude-sonnet-5-5',
      modelo_customizado_id: null,
      chave_configurada: true,
      chave_prefixo: 'sk-ant-a...',
      ultimo_teste_em: '2026-12-05T22:00:00.000Z',
      ultimo_teste_ok: true,
      ultimo_teste_latencia_ms: 420,
      ultimo_teste_erro_codigo: null,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      provedor: 'chatgpt',
      ativo: false,
      modelo_padrao: 'gpt-4.1-mini',
      modelo_complexo: 'gpt-5-mini',
      modelo_customizado_id: null,
      chave_configurada: false,
      chave_prefixo: null,
      ultimo_teste_em: null,
      ultimo_teste_ok: null,
      ultimo_teste_latencia_ms: null,
      ultimo_teste_erro_codigo: null,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      provedor: 'gemini',
      ativo: false,
      modelo_padrao: 'gemini-2.5-flash-lite',
      modelo_complexo: 'gemini-2.5-flash',
      modelo_customizado_id: null,
      chave_configurada: false,
      chave_prefixo: null,
      ultimo_teste_em: null,
      ultimo_teste_ok: null,
      ultimo_teste_latencia_ms: null,
      ultimo_teste_erro_codigo: null,
    },
  ],
  travas: {
    teto_mensal_usd_cents: 50000,
    cambio_usd_brl_milesimos: 5800,
    alerta_percentual: 80,
    pausar_automaticamente_100: true,
    cota_mensal_usuario_padrao: 300,
    gasto_mes_micro_usd: 218_400_000,
  },
};

const MON_OK: MonitoramentoIaResposta = {
  periodo: 'mes_atual',
  kpis: {
    orcamentos_gerados: 1240,
    empresas_ativas: 4,
    usuarios_ativos: 38,
    tokens_entrada: 950_000,
    tokens_cache_leitura: 420_000,
    tokens_saida: 280_000,
    custo_estimado_usd_cents: 21840,
    custo_estimado_brl_cents: 126672,
    percentual_teto_global: 43.7,
    taxa_conversao_pct: 64.5,
  },
  por_empresa: [
    {
      tenant_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      empresa_nome: 'BAP Autoparts',
      habilitado: true,
      pausada: false,
      orcamentos_gerados: 740,
      usuarios_ativos: 22,
      cota_mensal_empresa: 2000,
      cota_mensal_usuario_padrao: 300,
      custo_estimado_usd_cents: 13250,
      taxa_conversao_pct: 68.2,
      excecao: null,
    },
    {
      tenant_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      empresa_nome: 'Distribuidora Norte',
      habilitado: true,
      pausada: false,
      orcamentos_gerados: 500,
      usuarios_ativos: 16,
      cota_mensal_empresa: 580,
      cota_mensal_usuario_padrao: 300,
      custo_estimado_usd_cents: 8590,
      taxa_conversao_pct: 59.0,
      excecao: 'alerta_80',
    },
  ],
  por_usuario: [
    {
      tenant_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      empresa_nome: 'BAP Autoparts',
      usuario_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      usuario_nome: 'Ana Souza',
      perfil_rotulo: 'Vendedor',
      canal_predominante: 'voz',
      uso_periodo: 92,
      cota_mensal: 300,
      taxa_conversao_pct: 71.5,
      excecao: null,
    },
    {
      tenant_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      empresa_nome: 'Distribuidora Norte',
      usuario_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      usuario_nome: 'Carlos Lima',
      perfil_rotulo: 'Vendedor',
      canal_predominante: 'texto',
      uso_periodo: 300,
      cota_mensal: 300,
      taxa_conversao_pct: 54.0,
      excecao: 'cota_atingida',
    },
  ],
  pesquisas_lgpd: {
    intencoes: [
      { codigo: 'busca_veiculo_peca', rotulo: 'Busca por veículo/peça', quantidade: 610, participacao_pct: 49.2 },
    ],
    termos_tecnicos: [
      { termo: 'pastilha', ocorrencias: 245 },
    ],
    motivos_atrito: [
      { codigo: 'sem_estoque_filial', rotulo: 'Sem estoque na filial', ocorrencias: 48 },
    ],
  },
  ultimo_resumo_executivo: {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    periodo_codigo: 'mes_atual',
    provedor: 'claude',
    modelo: 'claude-sonnet-5-5',
    resumo_markdown: '- Conversão média de 64,5% nos orçamentos assistidos.',
    created_at: '2026-12-05T22:02:00.000Z',
  },
};

describe('Frente C: TelaAssistenteIa (/config › Assistente IA)', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
  });

  it('renderiza Aba Provedores e Travas enxuta: 3 cards, 1 campo Chave de API, Claude 5.5, valores objetivos e RodapeFixo', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    qc.setQueryData(CHAVE_IA_CONFIG, CONFIG_OK);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaAssistenteIa />
      </QueryClientProvider>,
    );
    expect(html).toContain('Assistente IA');
    expect(html).toContain('Provedores e Travas');
    expect(html).toContain('Consumo e Pesquisas');
    expect(html).toContain('Claude · Anthropic');
    expect(html).toContain('ChatGPT · OpenAI');
    expect(html).toContain('Gemini · Google');
    expect(html).toContain('sk-ant-a...');
    expect(html).toContain('Sem chave');
    expect(html).toContain('Último teste: OK · 420 ms');
    expect(html).toContain('claude-haiku-5-5');
    expect(html).toContain('claude-sonnet-5-5');
    expect(html).toContain('Chave de API');
    expect(html).toContain('R$ 2.900,00');
    expect(html).toContain('US$ 218,40 / US$ 500,00 (43,7%)');
    expect(html).toContain('Salvar provedor');
    expect(html).toContain('Testar conexão');
    expect(html).toContain('Salvar travas');
    expect(html).toContain('data-testid="ia.btn.atualizar"');
    expect(html).toContain('Revogar chave');
    // Atualizar exclusivamente dentro de rodape-fixo, antes de Revogar chave e sem duplicação
    const rodapeProv = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraProv = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeProv).toContain('data-testid="ia.btn.atualizar"');
    expect(rodapeProv.indexOf('ia.btn.salvar-travas')).toBeLessThan(rodapeProv.indexOf('ia.btn.atualizar'));
    expect(rodapeProv.indexOf('ia.btn.atualizar')).toBeLessThan(rodapeProv.indexOf('ia.btn.revogar'));
    expect([...rodapeProv.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraProv.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
    // Apenas 1 campo de chave (nunca Chave atual no cofre + Trocar chave de API)
    expect(html).not.toContain('Chave atual no cofre');
    expect(html).not.toContain('Trocar chave de API');
    // Zero badge verde
    expect(html).not.toContain('bg-success-soft');
  });

  it('renderiza Aba Consumo e Pesquisas com 4 períodos, 6 KPIs, Situação unificada (sem coluna EXCEÇÃO), Atualizar no RodapeFixo preservando filtros e sem Exportar CSV', () => {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoAssistenteIa
          abaInicial="consumo"
          periodo="7d"
          onMudarPeriodo={() => undefined}
          tenantFiltro="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
          onMudarTenantFiltro={() => undefined}
          consultaConfig={{ data: CONFIG_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
          consultaMon={{ data: MON_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('Hoje');
    expect(html).toContain('7 dias');
    expect(html).toContain('Mês atual');
    expect(html).toContain('Mês anterior');
    expect(html).toContain('1.240');
    expect(html).toContain('US$ 218,40');
    expect(html).toContain('R$ 1.266,72');
    expect(html).toContain('BAP Autoparts');
    expect(html).toContain('Distribuidora Norte');
    expect(html).toContain('Ativa');
    expect(html).toContain('Alerta 80%');
    expect(html).toContain('Ana Souza');
    expect(html).toContain('Normal');
    expect(html).toContain('Cota atingida');
    expect(html).toContain('pastilha');
    expect(html).toContain('Sem estoque na filial');
    expect(html).toContain('Resumo executivo do período');
    expect(html).toContain('Gerar resumo executivo do período');
    // Atualizar junto com Gerar resumo no rodape-fixo, sem duplicação
    const rodapeConsumo = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraConsumo = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeConsumo).toContain('data-testid="ia.btn.gerar-resumo"');
    expect(rodapeConsumo).toContain('data-testid="ia.btn.atualizar"');
    expect(rodapeConsumo.indexOf('ia.btn.gerar-resumo')).toBeLessThan(rodapeConsumo.indexOf('ia.btn.atualizar'));
    expect([...rodapeConsumo.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraConsumo.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
    // Enquanto busca (isFetching=true), exibe Atualizando… desabilitado e preserva filtros Período + Empresa
    const htmlFetching = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoAssistenteIa
          abaInicial="consumo"
          periodo="7d"
          onMudarPeriodo={() => undefined}
          tenantFiltro="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
          onMudarTenantFiltro={() => undefined}
          consultaConfig={{ data: CONFIG_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
          consultaMon={{ data: MON_OK, isPending: false, isFetching: true, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(htmlFetching).toMatch(/data-testid="ia\.btn\.atualizar"[^>]*disabled=""|disabled=""[^>]*data-testid="ia\.btn\.atualizar"/);
    expect(htmlFetching).toContain('>Atualizando…</button>');
    expect(htmlFetching).toContain('option value="7d" selected=""');
    expect(htmlFetching).toContain('option value="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" selected=""');
    // Cortes obrigatórios do parecer de enxugamento
    expect(html).not.toContain('EXCEÇÃO');
    expect(html).not.toContain('Exportar CSV');
    expect(html).not.toContain('bg-success-soft');
  });

  it('renderiza os modais de revogação de chave, configuração de empresa e cota de usuário', () => {
    const htmlRevogar = renderToStaticMarkup(
      <ModalRevogarChaveIa provedor="claude" nomeProvedor="Claude" onClose={() => undefined} onConfirmar={async () => undefined} />,
    );
    expect(htmlRevogar).toContain('Revogar chave · Claude');
    expect(htmlRevogar).toContain('Senha atual');

    const htmlEmpresa = renderToStaticMarkup(
      <ModalConfigurarEmpresaIa empresa={MON_OK.por_empresa[0]!} onClose={() => undefined} onSalvar={async () => undefined} />,
    );
    expect(htmlEmpresa).toContain('BAP Autoparts');
    expect(htmlEmpresa).toContain('Assistente IA habilitado para esta empresa');

    const htmlUsuario = renderToStaticMarkup(
      <ModalCotaUsuarioIa usuario={MON_OK.por_usuario[0]!} onClose={() => undefined} onSalvar={async () => undefined} />,
    );
    expect(htmlUsuario).toContain('Ana Souza');
    expect(htmlUsuario).toContain('Cota mensal do usuário');
  });

  it('cumpre 100% dos cortes do parecer de enxugamento, design-de-marca e preservação do Baixar app oficial', () => {
    const fonte = readFileSync(join(__dirname, 'tela-assistente-ia.tsx'), 'utf8');
    // Zero cor literal e zero badge verde
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toContain('tone="success"');
    // Estrutura obrigatória
    expect(fonte).toContain('<MolduraPlataforma>');
    expect(fonte).toContain('<RodapeFixo>');
    expect(fonte).toContain('<Abas');
    // Proibições explícitas da ata de enxugamento
    const proibidos = [
      'Orçamento assistido multi-provedor',
      'nunca retornado em claro',
      'Apenas prefixo mascarado exibido',
      'substituída atomicamente',
      'Somente um provedor fica ativo por vez',
      'Tool Calling determinístico',
      'Resposta estruturada',
      'Janela longa de catálogo',
      'Cadastre e teste antes de ativar',
      'Chave atual no cofre',
      'Trocar chave de API',
      'Usado para exibição em R$',
      'Selo de alerta aos',
      'sobrescrevível',
      'Bloqueia novas gerações',
      'Ordem alfabética · selo somente em exceção',
      'Zero prompt bruto',
      'Exportar CSV',
    ];
    for (const frase of proibidos) {
      expect(fonte).not.toContain(frase);
    }
  });
});
