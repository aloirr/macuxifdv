/**
 * Testes da tela `/config › Banco de Dados` (ADR 0091; simulações 05, 06 e 02 aprovadas em 05/12/2026):
 * - Aba Monitoramento: 4 KPIs (`MENOS É MAIS`), `vector 0.8.0`, `macuxi-backup.timer`, Tabela Modelo 1 de Maiores tabelas
 *   e Tabela Modelo 1 de Papéis com RLS, botão `Atualizar` no `RodapeFixo`, ZERO badge verde;
 * - Aba Configurar e trocar servidor: sem aviso interno de bastidores, formulário 12 colunas zero presets, painel 4 etapas da cópia +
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
import type { ProgressoOperacaoBanco, StatusBancoResposta, TestarBancoResposta } from '@macuxi/platform-sdk';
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

const { CHAVE_BANCO_STATUS, ConteudoBancoDados, ModalConfirmacaoBanco, PainelCopiaBanco, TelaBancoDados } = await import(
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

const TESTE_MULTIBANCO: TestarBancoResposta = {
  ok: true,
  operacao_id: '22222222-2222-4222-8222-222222222222',
  expira_em_utc: '2026-12-05T22:32:00.000Z',
  destino: {
    host: '10.42.0.45',
    porta: 5432,
    banco: 'macuxi_fdv',
    volume_gib: 40,
    tls_modo: 'verify-full',
  },
  diagnostico: {
    versao_pg: '16.4',
    tls: true,
    tls_verificado: true,
    latencia_ms: 4,
    createdb: true,
    createrole: true,
    rota_dev: 'eth1',
    banco_existe: true,
    banco_tem_dados: true,
    tabelas_existentes: 68,
    espaco_livre_bytes: 30 * 1024 * 1024 * 1024,
    tamanho_atual_bytes: 512 * 1024 * 1024,
    vector_versao: '0.8.0',
  },
  bancos_destino: [
    {
      nome: 'macuxi_fdv',
      tamanho_bytes: 512 * 1024 * 1024,
      tabelas_qtd: 68,
      ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade',
      rls_violacoes: 0,
      situacao: 'preparado',
    },
    {
      nome: 'macuxi_novo',
      tamanho_bytes: 8 * 1024 * 1024,
      tabelas_qtd: 0,
      ultima_migracao: null,
      rls_violacoes: null,
      situacao: 'vazio',
    },
  ],
  bancos_origem: ['macuxi', 'macuxi_staging'],
  tabelas: [
    { schema: 'catalogo', tabela: 'produto', tamanho_bytes: 120 * 1024 * 1024, linhas_estimadas: 45_000 },
  ],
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

  it('renderiza Aba Configurar e trocar servidor com formulário 12 colunas compacto, Tabelas 1 e 2 multibanco, 4 etapas e rodapé curto', () => {
    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
          testeInicial={TESTE_MULTIBANCO}
          progressoInicial={PROGRESSO_CONCLUIDO}
          consulta={{ data: STATUS_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(html).not.toContain('prevalece sobre os Secrets');
    expect(html).toContain('Novo servidor PostgreSQL');
    expect(html).toContain('Host / IP privado');
    expect(html).toContain('Usuário admin do PostgreSQL');
    expect(html).toContain('Senha admin do PostgreSQL');
    expect(html).toContain('Certificado CA PEM');
    // CampoSenha compacto (34 px) e textarea CA PEM compacto (34 px)
    expect(html).toContain('h-[34px] min-h-[34px] resize-y');
    // Tabela 1 clicável e Tabela 2 de tabelas internas
    expect(html).toContain('Bancos em 10.42.0.45:5432');
    expect(html).toContain('Clique em um banco para consultar');
    expect(html).toContain('data-testid="banco.tabela.bancos"');
    expect(html).toContain('data-testid="banco.radio.macuxi_fdv"');
    expect(html).toContain('Preparado');
    expect(html).toContain('Vazio');
    expect(html).toContain('Tabelas em macuxi_fdv');
    expect(html).toContain('data-testid="banco.tabela.tabelas-destino"');
    // Painel de cópia + conferência
    expect(html).toContain('Concluída em 2m 18s · pronto para ativar');
    expect(html).toContain('Conferência pós-cópia (Origem × Destino)');
    expect(html).toContain('catalogo.produto');
    // Zero badge verde
    expect(html).not.toContain('bg-success-soft');
    // Rodapé único com rótulos curtos
    const rodapeTrocar = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraTrocar = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeTrocar).toContain('>Testar conexão</button>');
    expect(rodapeTrocar).toContain('>Preparar banco</button>');
    expect(rodapeTrocar).toContain('>Copiar banco</button>');
    expect(rodapeTrocar).toContain('>Ativar banco</button>');
    expect(rodapeTrocar).toContain('data-testid="banco.btn.atualizar"');
    expect(rodapeTrocar).toContain('>Reverter</button>');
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

  it('renderiza bloqueio 403 exclusivo do Master e modais Confirmar preparo e Confirmar cópia sem redundância (cada IP 1 única vez)', () => {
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

    const htmlPreparar = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="preparar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_novo' }}
        bancosDestino={TESTE_MULTIBANCO.bancos_destino}
        exigirTotp={false}
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlPreparar).toContain('Confirmar preparo');
    expect(htmlPreparar).toContain('Banco a preparar · 10.42.0.45');
    expect(htmlPreparar).toContain('data-testid="banco.modal.banco-preparar"');
    expect(htmlPreparar).toContain('Senha de login do Master (Macuxi FDV)');
    expect(htmlPreparar).toContain('Não é a senha do PostgreSQL.');
    expect(htmlPreparar).not.toContain('10.42.0.45:5432');
    expect([...htmlPreparar.matchAll(/10\.42\.0\.45/g)]).toHaveLength(1);
    expect(htmlPreparar).not.toContain('banco.modal.checkbox-sobrescrita');

    const htmlPrepararComDados = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="preparar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_fdv' }}
        bancosDestino={TESTE_MULTIBANCO.bancos_destino}
        exigirTotp={false}
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlPrepararComDados).toContain('O banco selecionado já possui dados e será sobrescrito.');
    expect(htmlPrepararComDados).toContain('Confirmo sobrescrever o banco.');
    expect([...htmlPrepararComDados.matchAll(/10\.42\.0\.45/g)]).toHaveLength(1);

    const htmlCopiar = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="copiar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_fdv' }}
        bancosDestino={TESTE_MULTIBANCO.bancos_destino}
        opcoesOrigem={TESTE_MULTIBANCO.bancos_origem}
        exigirTotp
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlCopiar).toContain('>Confirmar cópia<');
    expect(htmlCopiar).not.toContain('Confirmar cópia / migração');
    expect(htmlCopiar).not.toContain('10.42.0.18:5432');
    expect(htmlCopiar).not.toContain('10.42.0.45:5432');
    expect(htmlCopiar).toContain('Origem · 10.42.0.18');
    expect(htmlCopiar).toContain('Destino · 10.42.0.45');
    expect(htmlCopiar).toContain('data-testid="banco.modal.banco-origem"');
    expect(htmlCopiar).toContain('data-testid="banco.modal.banco-destino"');
    // (atual) aparece somente no banco ativo da origem
    expect(htmlCopiar).toContain('>macuxi (atual)<');
    expect(htmlCopiar).toContain('>macuxi_staging<');
    expect(htmlCopiar).not.toContain('macuxi_staging (atual)');
    expect(htmlCopiar).not.toContain('macuxi_fdv (atual)');
    // Regra estrita "uma informação, um lugar": cada IP aparece 1 única vez
    expect([...htmlCopiar.matchAll(/10\.42\.0\.18/g)]).toHaveLength(1);
    expect([...htmlCopiar.matchAll(/10\.42\.0\.45/g)]).toHaveLength(1);
    // Caixa amarela de sobrescrita enxuta, sem repetir IP nem nome do banco
    expect(htmlCopiar).toContain('O destino já possui dados e será sobrescrito.');
    expect(htmlCopiar).toContain('Confirmo sobrescrever o destino.');
    expect(htmlCopiar).toContain('banco.modal.checkbox-sobrescrita');
    expect(htmlCopiar).toContain('Senha de login do Master (Macuxi FDV)');
    expect(htmlCopiar).toContain('Não é a senha do PostgreSQL.');
    expect(htmlCopiar).toContain('Código 2FA (6 dígitos)');
  });

  it('PainelCopiaBanco exibe spinner no topo, cronômetro mm:ss, barra de progresso animada e spinner na etapa ativa com detalhe vivo', () => {
    const progressoVivo: ProgressoOperacaoBanco = {
      operacao_id: '33333333-3333-4333-8333-333333333333',
      tipo: 'copiar',
      status: 'em_andamento',
      etapa_atual: 3,
      progresso_pct: 55,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:00Z', concluida_em_utc: '2026-12-05T22:00:05Z', detalhe: 'PG 16.4, vector 0.8.0, TLS ativo' },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar worker', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:05Z', concluida_em_utc: '2026-12-05T22:00:08Z', detalhe: 'Worker pausado com segurança' },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Preparar extensão, papéis SCRAM e copiar banco', status: 'em_andamento', iniciada_em_utc: '2026-12-05T22:00:08Z', concluida_em_utc: null, detalhe: 'Passo 2/4 · Gerando backup da origem (pg_dump)…' },
        { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
      ],
      conferencia_pos_copia: null,
      pronto_para_ativar: false,
      worker_retomado: false,
      erro_codigo: null,
      erro_mensagem: null,
      iniciada_em_utc: '2026-12-05T22:00:00Z',
      atualizada_em_utc: '2026-12-05T22:00:42Z',
      concluida_em_utc: null,
    };

    const htmlVivo = renderToStaticMarkup(<PainelCopiaBanco progresso={progressoVivo} />);
    expect(htmlVivo).toContain('data-testid="banco.copia.spinner"');
    expect(htmlVivo).toContain('animate-spin');
    expect(htmlVivo).toContain('Em andamento · 55% · 00:42');
    expect(htmlVivo).toContain('data-testid="banco.copia.barra"');
    expect(htmlVivo).toContain('animate-pulse');
    expect(htmlVivo).toContain('width:55%');
    expect(htmlVivo).toContain('data-testid="banco.copia.etapa.3.spinner"');
    expect(htmlVivo).toContain('Passo 2/4 · Gerando backup da origem (pg_dump)…');
    expect(htmlVivo).toContain('font-medium text-accent-ink');
  });

  it('BD-04: PainelCopiaBanco exibe ambas as falhas (erro_mensagem e erro_worker) quando falha dupla ocorre, sem badge verde', () => {
    const progressoFalhaDupla: ProgressoOperacaoBanco = {
      operacao_id: '44444444-4444-4444-8444-444444444444',
      tipo: 'copiar',
      status: 'falhou',
      etapa_atual: 3,
      progresso_pct: 68,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:00Z', concluida_em_utc: '2026-12-07T10:00:02Z', detalhe: 'PG 16.4, vector 0.8.0, TLS ativo' },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar worker', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:02Z', concluida_em_utc: '2026-12-07T10:00:04Z', detalhe: 'Worker pausado' },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Preparar e copiar', status: 'falhou', iniciada_em_utc: '2026-12-07T10:00:04Z', concluida_em_utc: '2026-12-07T10:00:15Z', detalhe: 'pg_restore interrompido no staging' },
        { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
      ],
      conferencia_pos_copia: null,
      pronto_para_ativar: false,
      worker_retomado: false,
      erro_codigo: 'ERRO_POSTGRESQL',
      erro_mensagem: 'pg_restore interrompido no staging',
      erro_worker: 'O serviço worker não retornou ao estado running após a tentativa de retomada.',
      iniciada_em_utc: '2026-12-07T10:00:00Z',
      atualizada_em_utc: '2026-12-07T10:00:15Z',
      concluida_em_utc: '2026-12-07T10:00:15Z',
    };

    const htmlDupla = renderToStaticMarkup(<PainelCopiaBanco progresso={progressoFalhaDupla} />);
    expect(htmlDupla).toContain('Falhou · worker não retomado');
    expect(htmlDupla).toContain('data-testid="banco.copia.erro"');
    expect(htmlDupla).toContain('pg_restore interrompido no staging');
    expect(htmlDupla).toContain('data-testid="banco.copia.erro-worker"');
    expect(htmlDupla).toContain('Worker não retomado: O serviço worker não retornou ao estado running após a tentativa de retomada.');
    expect(htmlDupla).not.toContain('bg-success');
  });

  it('BD-05: tabela de bancos exibe incompleto e historico_ilegivel com Badge tone="danger" mantendo zero badge verde', () => {
    const testeComExcecoes: TestarBancoResposta = {
      ...TESTE_MULTIBANCO,
      bancos_destino: [
        ...TESTE_MULTIBANCO.bancos_destino!,
        {
          nome: 'macuxi_incompleto',
          tamanho_bytes: 8 * 1024 * 1024,
          tabelas_qtd: 1,
          ultima_migracao: '0139_parcial',
          rls_violacoes: 0,
          situacao: 'incompleto',
        },
        {
          nome: 'macuxi_ilegivel',
          tamanho_bytes: 8 * 1024 * 1024,
          tabelas_qtd: 1,
          ultima_migracao: null,
          rls_violacoes: null,
          situacao: 'historico_ilegivel',
        },
      ],
    };

    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
          testeInicial={testeComExcecoes}
          consulta={{ data: STATUS_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('data-testid="banco.linha.macuxi_incompleto"');
    expect(html).toContain('data-testid="banco.linha.macuxi_ilegivel"');
    expect(html).toContain('Incompleto');
    expect(html).toContain('Histórico ilegível');
    // Selo de exceção (danger) aplicado nas situações anômalas e zero badge verde
    expect(html).toContain('bg-danger-soft');
    expect(html).not.toContain('bg-success');
  });

  it('cumpre regras de design-de-marca: zero cor literal, zero Badge verde e delega casca ao AppShell (sem MolduraPlataforma duplicada)', () => {
    const fonte = readFileSync(join(__dirname, 'tela-banco-dados.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toContain('tone="success"');
    expect(fonte).not.toContain('MolduraPlataforma');
    expect(fonte).toContain('<RodapeFixo>');
    expect(fonte).toContain('timer-permitido: cronômetro visual de 1 s somente enquanto cópia está em_andamento');
  });
});

