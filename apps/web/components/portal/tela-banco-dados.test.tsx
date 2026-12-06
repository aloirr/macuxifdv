/**
 * Testes da tela `/config › Banco de Dados` (ADR 0091; simulações 05, 06 e 02 aprovadas em 05/12/2026):
 * - Aba Monitoramento: 4 KPIs (`MENOS É MAIS`), `vector 0.8.0`, `macuxi-backup.timer`, Tabela Modelo 1 de Maiores tabelas
 *   e Tabela Modelo 1 de Papéis com RLS, botão `Atualizar` no `RodapeFixo`, ZERO badge verde;
 * - Aba Configurar e trocar servidor: aviso de prevalência, formulário 12 colunas zero presets, painel 4 etapas da cópia +
 *   mini-tabela Conferência pós-cópia (Origem × Destino), os 5 botões juntos no `RodapeFixo` (`Ativar` desabilitado antes
 *   de validar e `Reverter` habilitado quando `pode_reverter = true`);
 * - Modal de confirmação forte: Senha do Master + campo 2FA quando `totp_ativo_conta = true` + checkbox de sobrescrita;
 * - Conformidade visual estática: zero cor literal (`#...` / `rgb(`), zero `tone="success"` em `Badge`, preservação de
 *   `MolduraPlataforma` (que mantém `Baixar app oficial` no rodapé legal azul).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressoOperacaoBanco, StatusBancoResposta } from '@macuxi/platform-sdk';
import { ErroPortal } from '@/lib/portal-api';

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

const { CHAVE_BANCO_STATUS, ConteudoBancoDados, ModalConfirmacaoBanco, TelaBancoDados } = await import(
  '@/components/portal/tela-banco-dados'
);

const STATUS_OK: StatusBancoResposta = {
  conectado: true,
  latencia_ms: 3,
  origem: 'secrets_github',
  controlador_disponivel: true,
  servidor: {
    host: '10.42.0.18',
    porta: 5432,
    banco: 'macuxi',
    versao_pg: '16.4',
    tls_ativo: true,
    tls_modo: 'verify-full',
    tls_versao: 'TLSv1.3',
    vector_versao: '0.8.0',
  },
  vector_versao: '0.8.0',
  recursos: {
    uso_bytes: Math.round(8.9 * 1024 * 1024 * 1024),
    volume_gib: 20,
    uso_pct: 45,
    conexoes_ativas: 6,
    conexoes_totais: 22,
    conexoes_max: 100,
  },
  migracoes: { ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade', total_aplicadas: 127 },
  rls_violacoes: 0,
  tabelas_protegidas_rls: 68,
  ultimo_backup_timer: {
    timer_ativo: true,
    ultimo_em_utc: '2026-12-05T06:15:00.000Z',
    proximo_em_utc: '2026-12-06T06:15:00.000Z',
    situacao: 'ok',
    detalhe: 'macuxi-backup.timer ativo',
  },
  maiores_tabelas: [
    { schema: 'vendedor', tabela: 'pedido_item', tamanho_bytes: Math.round(2.64 * 1024 * 1024 * 1024), linhas_estimadas: 3_120_840 },
    { schema: 'catalogo', tabela: 'produto_vetor', tamanho_bytes: Math.round(2.05 * 1024 * 1024 * 1024), linhas_estimadas: 498_210 },
  ],
  papeis: [
    { nome: 'macuxi_app', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_worker', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_portal', ativo: true, login: true, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
    { nome: 'macuxi_manutencao', ativo: true, login: false, superuser: false, bypassrls: false, createdb: false, createrole: false, membro_manutencao: false, grants_tabela: 0, conforme: true, motivo_desvio: null },
  ],
  pode_reverter: true,
  banco_anterior: {
    host: '10.42.0.10',
    porta: 5432,
    banco: 'macuxi',
    tls_modo: 'verify-full',
    guardado_em_utc: '2026-12-05T20:00:00.000Z',
  },
  totp_ativo_conta: true,
  atualizado_em_utc: '2026-12-05T22:02:00.000Z',
};

const PROGRESSO_CONCLUIDO: ProgressoOperacaoBanco = {
  operacao_id: '11111111-1111-4111-8111-111111111111',
  tipo: 'copiar',
  status: 'concluida',
  etapa_atual: 4,
  progresso_pct: 100,
  etapas: [
    { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:00Z', concluida_em_utc: '2026-12-05T22:00:10Z', detalhe: 'TLS · PG 16.4 · 40 GiB livres' },
    { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar workers', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:10Z', concluida_em_utc: '2026-12-05T22:00:12Z', detalhe: 'Escrita pausada com segurança' },
    { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Papéis, vector e cópia', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:12Z', concluida_em_utc: '2026-12-05T22:02:05Z', detalhe: 'vector 0.8.0 · 100% copiado' },
    { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia', status: 'concluida', iniciada_em_utc: '2026-12-05T22:02:05Z', concluida_em_utc: '2026-12-05T22:02:18Z', detalhe: 'Origem × Destino idênticos · RLS ok' },
  ],
  conferencia_pos_copia: {
    tabelas_conferidas: [
      { tabela: 'plataforma.tenant', origem: 4, destino: 4, igual: true },
      { tabela: 'catalogo.produto', origem: 45_000, destino: 45_000, igual: true },
    ],
    divergencias: 0,
    ultima_migracao_origem: '0127_ibge_enderecos_caixa_master_preco_unidade',
    ultima_migracao_destino: '0127_ibge_enderecos_caixa_master_preco_unidade',
    migracoes_iguais: true,
    papeis_ok: true,
    rls_violacoes: 0,
    vector_versao: '0.8.0',
  },
  pronto_para_ativar: true,
  worker_retomado: true,
  erro_codigo: null,
  erro_mensagem: null,
  iniciada_em_utc: '2026-12-05T22:00:00Z',
  atualizada_em_utc: '2026-12-05T22:02:18Z',
  concluida_em_utc: '2026-12-05T22:02:18Z',
};

describe('Frente D: TelaBancoDados (/config › Banco de Dados)', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
  });

  it('renderiza Aba Monitoramento com 4 KPIs, vector 0.8.0, macuxi-backup.timer, 2 Tabelas Modelo 1, botão Atualizar e ZERO badge verde', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    qc.setQueryData(CHAVE_BANCO_STATUS, STATUS_OK);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaBancoDados />
      </QueryClientProvider>,
    );
    expect(html).toContain('Banco de Dados');
    expect(html).toContain('Atualizado em 05/12/2026 às 18:02 (Manaus)');
    expect(html).toContain('Conectado · 3 ms');
    expect(html).toContain('10.42.0.18:5432');
    expect(html).toContain('vector 0.8.0');
    expect(html).toContain('macuxi-backup.timer · 05/12 às 02:15');
    expect(html).toContain('Maiores tabelas / schemas');
    expect(html).toContain('pedido_item');
    expect(html).toContain('Papéis do PostgreSQL');
    expect(html).toContain('macuxi_portal');
    expect(html).toContain('Sem grant em tabelas');
    expect(html).toContain('68 tabelas · 0 violações');
    expect(html).toContain('Atualizar');
    const rodapeMon = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraMon = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeMon).toContain('data-testid="banco.btn.atualizar"');
    expect([...rodapeMon.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraMon.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
    // Selo só na exceção: zero badge verde no estado saudável
    expect(html).not.toContain('bg-success-soft');
  });

  it('renderiza Aba Configurar e trocar servidor com formulário 12 colunas, 4 etapas da cópia, Conferência Origem × Destino e botões + Atualizar no rodapé', () => {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
          progressoInicial={PROGRESSO_CONCLUIDO}
          consulta={{ data: STATUS_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('A configuração salva na VM prevalece sobre os Secrets do GitHub em deploys futuros.');
    expect(html).toContain('Novo servidor PostgreSQL');
    expect(html).toContain('Host / IP privado');
    expect(html).toContain('Certificado CA PEM');
    expect(html).toContain('Concluída em 2m 18s · pronto para ativar');
    expect(html).toContain('Conferência pós-cópia (Origem × Destino)');
    expect(html).toContain('catalogo.produto');
    expect(html).toContain('Testar conexão');
    expect(html).toContain('Preparar novo banco');
    expect(html).toContain('Copiar banco atual → novo banco');
    expect(html).toContain('Ativar novo banco');
    expect(html).toContain('Reverter para banco anterior');
    const rodapeTrocar = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraTrocar = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeTrocar).toContain('data-testid="banco.btn.atualizar"');
    expect(rodapeTrocar.indexOf('banco.btn.ativar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.atualizar'));
    expect(rodapeTrocar.indexOf('banco.btn.atualizar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.reverter'));
    expect([...rodapeTrocar.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraTrocar.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
    // Ativar inicia desabilitado até testar/copiar para o hash atual
    expect(html).toMatch(/data-testid="banco\.btn\.ativar"[^>]*disabled/);

    // Enquanto refetch() executa, exibe Atualizando… e desabilita o botão
    const htmlBuscando = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="monitoramento"
          consulta={{ data: STATUS_OK, isPending: false, isFetching: true, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(htmlBuscando).toMatch(/data-testid="banco\.btn\.atualizar"[^>]*disabled=""|disabled=""[^>]*data-testid="banco\.btn\.atualizar"/);
    expect(htmlBuscando).toContain('>Atualizando…</button>');
  });

  it('renderiza bloqueio 403 exclusivo do Master e modal com Senha + 2FA + checkbox de sobrescrita', () => {
    const qc = new QueryClient();
    const html403 = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: undefined,
            isPending: false,
            isError: true,
            error: new ErroPortal(403, 'PERFIL_SEM_ACESSO', 'Só Master'),
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(html403).toContain('banco.so-master');

    const htmlModal = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="copiar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi' }}
        exigirSobrescrita
        exigirTotp
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlModal).toContain('Senha atual do Master');
    expect(htmlModal).toContain('Código 2FA (6 dígitos)');
    expect(htmlModal).toContain('banco.modal.checkbox-sobrescrita');
  });

  it('cumpre regras de design-de-marca: zero cor literal, zero Badge verde e usa MolduraPlataforma (que preserva Baixar app oficial)', () => {
    const fonte = readFileSync(join(__dirname, 'tela-banco-dados.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toContain('tone="success"');
    expect(fonte).toContain('<MolduraPlataforma>');
    expect(fonte).toContain('<RodapeFixo>');
  });
});
