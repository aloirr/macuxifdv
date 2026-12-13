/**
 * Testes da tela única `/config › Banco de Dados` + Popup Único `Alterar servidor PostgreSQL`
 * (ADR 0091; paridade 1:1 com Macuxi ERP; simulação visual aprovada em 07/12/2026 16h35):
 * - Tela principal sem barra de abas: 4 cartões horizontais (`Conexão` com Pool app/worker, `Servidor atual` com host monoespaçado e PG curto sem sufixo SO,
 *   `Espaço e conexões` e `Migrações e backup` sem `.sql` com truncamento + `title`), 2 Tabelas Modelo 1 e rodapé fixo (`Alterar servidor`, `Atualizar` à esquerda e `Reverter` à direita);
 * - Popup único `Alterar servidor PostgreSQL` (`max-w-[780px]`, cabeçalho Azul Noite + `✕`, sem 2º popup e SEM listar bancos/tabelas do destino):
 *   Bloco 1 (`SERVIDOR ATUAL` somente leitura 1:1 com pílula verde), Bloco 2 (`NOVO SERVIDOR POSTGRESQL` 12 colunas com `Modo da cópia`, `Senha atual do Superadmin` e sobrescrita inline),
 *   Bloco 3 (`Andamento da cópia` 4 etapas + `BD-04` falha dupla do worker) e rodapé único (`Testar conexão`, `Copiar banco`/`Criar banco limpo`, `Ativar banco` e `Cancelar`);
 * - Polling resiliente ao reinício da API (`banco-virada.ts`) em `Ativar banco` e `Reverter`;
 * - Conformidade visual estática: zero cor literal (`#...` / `rgb(`), zero `<button>` fora do `<Button>` canônico, zero `<Abas>`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressoOperacaoBanco, StatusBancoResposta, TestarBancoResposta } from '@macuxi/platform-sdk';
import { ErroPortal, MENSAGEM_PADRAO, MENSAGEM_PORTAL_SEM_SEGREDOS, MENSAGEM_SEM_CONEXAO } from '@/lib/portal-api';
import {
  executarCopiaOuBancoLimpo,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  podeAtivarServidor,
} from '@/lib/portal-banco-dados';
import {
  ehQuedaReinicioApi,
  executarAcaoViradaBanco,
  iniciarPollingViradaBanco,
  INTERVALO_POLLING_VIRADA_MS,
  MENSAGEM_TIMEOUT_VIRADA,
  TIMEOUT_POLLING_VIRADA_MS,
  type ResultadoViradaBanco,
  type ViradaBancoEmAndamento,
} from '@/lib/banco-virada';

const sessaoSim = vi.hoisted(() => ({ timeMacuxi: true as boolean | null }));

vi.mock('@/components/portal/base', async (original) => {
  const real = await original<typeof import('@/components/portal/base')>();
  return {
    ...real,
    useTimeMacuxi: () => sessaoSim.timeMacuxi,
    SemAcessoTimeMacuxi: ({ testId }: { testId: string }) => <div data-testid={testId}>Sem acesso</div>,
  };
});

const {
  CHAVE_BANCO_STATUS,
  ConteudoBancoDados,
  ModalConfirmacaoReverter,
  PainelCopiaBanco,
  TelaBancoDados,
} = await import('@/components/portal/tela-banco-dados');

const STATUS_OK: StatusBancoResposta = {
  conectado: true,
  latencia_ms: 3,
  origem: 'secrets_github',
  controlador_disponivel: true,
  servidor: {
    host: '10.42.0.18',
    porta: 5432,
    banco: 'macuxi',
    versao_pg: '16.14 (Ubuntu 16.14-1.pgdg22.04+1)',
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
  migracoes: { ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade.sql', total_aplicadas: 127 },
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

const TESTE_VALIDADO: TestarBancoResposta = {
  ok: true,
  operacao_id: '22222222-2222-4222-8222-222222222222',
  expira_em_utc: '2026-12-05T22:32:00.000Z',
  destino: {
    host: '10.42.0.45',
    porta: 5432,
    banco: 'macuxi_fdv',
    volume_gib: 20,
    tls_modo: 'verify-full',
  },
  diagnostico: {
    versao_pg: '16.14 (Ubuntu 16.14-1.pgdg22.04+1)',
    tls: true,
    tls_verificado: true,
    latencia_ms: 4,
    createdb: true,
    createrole: true,
    rota_dev: 'eth1',
    banco_existe: true,
    banco_tem_dados: false,
    tabelas_existentes: 0,
    espaco_livre_bytes: 30 * 1024 * 1024 * 1024,
    tamanho_atual_bytes: 8 * 1024 * 1024,
    vector_versao: '0.8.0',
  },
  bancos_destino: [
    {
      nome: 'macuxierp',
      tamanho_bytes: 512 * 1024 * 1024,
      tabelas_qtd: 90,
      ultima_migracao: '0042_erp',
      rls_violacoes: 0,
      situacao: 'outro_sistema',
    },
    {
      nome: 'postgres',
      tamanho_bytes: 8 * 1024 * 1024,
      tabelas_qtd: 0,
      ultima_migracao: null,
      rls_violacoes: null,
      situacao: 'vazio',
    },
  ],
  bancos_origem: ['macuxi'],
  tabelas: [
    { schema: 'catalogo', tabela: 'produto', tamanho_bytes: 120 * 1024 * 1024, linhas_estimadas: 45_000 },
  ],
};

const PROGRESSO_CONCLUIDO: ProgressoOperacaoBanco = {
  operacao_id: '22222222-2222-4222-8222-222222222222',
  tipo: 'copiar',
  status: 'concluida',
  etapa_atual: 4,
  progresso_pct: 100,
  etapas: [
    { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:00Z', concluida_em_utc: '2026-12-05T22:00:10Z', detalhe: 'TLS · PG 16.14 · 20 GiB livres' },
    { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar escrita', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:10Z', concluida_em_utc: '2026-12-05T22:00:12Z', detalhe: 'Escrita pausada com segurança' },
    { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Papéis e cópia', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:12Z', concluida_em_utc: '2026-12-05T22:02:05Z', detalhe: 'vector 0.8.0 · 100% copiado' },
    { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia', status: 'concluida', iniciada_em_utc: '2026-12-05T22:02:05Z', concluida_em_utc: '2026-12-05T22:02:18Z', detalhe: 'Origem × Destino idênticos · RLS ok' },
  ],
  conferencia_pos_copia: {
    tabelas_conferidas: [
      { tabela: 'plataforma.tenant', origem: 4, destino: 4, igual: true },
      { tabela: 'core.produto', origem: 45_000, destino: 45_000, igual: true },
    ],
    divergencias: 0,
    ultima_migracao_origem: '0127_ibge_enderecos_caixa_master_preco_unidade.sql',
    ultima_migracao_destino: '0127_ibge_enderecos_caixa_master_preco_unidade.sql',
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

function botaoDesabilitado(html: string, testId: string): boolean {
  const esc = testId.replaceAll('.', '\\.');
  const match = html.match(new RegExp(`<button[^>]*data-testid="${esc}"[^>]*>`, 'i'));
  expect(match, `botão ${testId} não encontrado`).not.toBeNull();
  return /\bdisabled(?:=""|\s|>)/.test(match![0]);
}

describe('Frente D: Tela Única Banco de Dados (/config › Banco de Dados)', () => {
  beforeEach(() => {
    sessaoSim.timeMacuxi = true;
  });

  it('elimina barra de abas e renderiza monitoramento direto com 4 KPIs (PG 16.14 limpo, migração sem .sql, Pool app/worker), 2 tabelas e rodapé único fixo', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    qc.setQueryData(CHAVE_BANCO_STATUS, STATUS_OK);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <TelaBancoDados />
      </QueryClientProvider>,
    );

    // Sem barra de abas
    expect(html).not.toContain('data-testid="banco.abas"');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('Configurar e trocar servidor');

    // Cabeçalho
    expect(html).toContain('Banco de Dados');
    expect(html).toContain('Atualizado em 05/12/2026 às 18:02 (Manaus)');

    // KPI 1: Conexão + Pool app/worker
    expect(html).toContain('Conectado · 3 ms');
    expect(html).toContain('Pool app (10) · worker (2)');

    // KPI 2: Servidor atual monoespaçado + PG 16.14 limpo (sem sufixo Ubuntu/pgdg)
    expect(html).toContain('10.42.0.18:5432');
    expect(html).toContain('macuxi · PG 16.14 · TLS ativo');
    expect(html).not.toContain('Ubuntu');
    expect(html).not.toContain('pgdg');

    // KPI 3: Espaço e conexões
    expect(html).toContain('8,9 GB / 20 GiB (45%)');
    expect(html).toContain('22 / 100 conexões');

    // KPI 4: Migrações e backup sem `.sql`, monoespaçado proporcional com truncate e title completo
    expect(html).toContain('data-testid="banco.kpi.migracao"');
    expect(html).toContain('title="0127_ibge_enderecos_caixa_master_preco_unidade"');
    expect(html).toContain('>0127_ibge_enderecos_caixa_master_preco_unidade<');
    expect(html).not.toContain('0127_ibge_enderecos_caixa_master_preco_unidade.sql');
    expect(html).toContain('font-mono');
    expect(html).toContain('truncate');
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('Automático diário · 05/12 às 02:15');
    expect(html).not.toContain('macuxi-backup.timer');
    expect(html).toContain('id="bd-tabelas-wrap"');

    // Tabelas de monitoramento preservadas
    expect(html).toContain('Maiores tabelas / schemas');
    expect(html).toContain('pedido_item');
    expect(html).toContain('Papéis do PostgreSQL');
    expect(html).toContain('macuxi_portal');
    expect(html).toContain('Sem grant em tabelas');
    expect(html).toContain('68 tabelas · 0 violações');

    // Tela principal saudável: ZERO badge verde
    expect(html).not.toContain('bg-success-soft');

    // Rodapé único fixo: Alterar servidor + Atualizar à esquerda e Reverter à direita
    const rodape = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraRodape = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodape).toContain('data-testid="banco.btn.alterar"');
    expect(rodape).toContain('>Alterar servidor</button>');
    expect(rodape).toContain('data-testid="banco.btn.atualizar"');
    expect(rodape).toContain('data-testid="banco.btn.reverter"');
    expect(rodape).toContain('>Reverter</button>');
    expect(rodape.indexOf('banco.btn.alterar')).toBeLessThan(rodape.indexOf('banco.btn.atualizar'));
    expect(rodape.indexOf('banco.btn.atualizar')).toBeLessThan(rodape.indexOf('banco.btn.reverter'));
    expect([...rodape.matchAll(/<button\b[^>]*>/g)]).toHaveLength(3);
    expect([...foraRodape.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);

    // Todos os botões do rodapé usam <Button> canônico (altura 34px / 44px mobile)
    for (const m of rodape.matchAll(/<button\b[^>]*>/g)) {
      expect(m[0]).toContain('h-[34px]');
      expect(m[0]).toContain('max-sm:min-h-[44px]');
    }

    // Sem pode_reverter, Reverter não aparece na barra do rodapé
    const htmlSemReverter = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: { ...STATUS_OK, pode_reverter: false, banco_anterior: null },
            isPending: false,
            isFetching: false,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    const rodapeSemReverter = htmlSemReverter.slice(htmlSemReverter.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeSemReverter).not.toContain('banco.btn.reverter');
    expect([...rodapeSemReverter.matchAll(/<button\b[^>]*>/g)]).toHaveLength(2);

    // RD-3C-01: quando tls_ativo=false, "Sem TLS" aparece uma única vez (só no selo, nunca duplicado no texto) e sem macuxi-backup.timer
    const htmlSemTls = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: { ...STATUS_OK, servidor: { ...STATUS_OK.servidor, tls_ativo: false } },
            isPending: false,
            isFetching: false,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect([...htmlSemTls.matchAll(/Sem TLS/g)]).toHaveLength(1);
    expect(htmlSemTls).not.toContain('macuxi-backup.timer');
    expect(htmlSemTls).not.toContain('minWidth:560');

    // Enquanto refetch() executa, exibe Atualizando… e desabilita o botão
    const htmlBuscando = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: STATUS_OK,
            isPending: false,
            isFetching: true,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(botaoDesabilitado(htmlBuscando, 'banco.btn.atualizar')).toBe(true);
    expect(htmlBuscando).toContain('>Atualizando…</button>');
  });

  it('renderiza Popup Único Alterar servidor PostgreSQL (max-w-780, cabeçalho Azul Noite + X, Bloco 1 somente leitura, Bloco 2 editável 12 col, ZERO listagem de bancos/tabelas)', () => {
    const qc = new QueryClient();
    const statusComAdmin = {
      ...STATUS_OK,
      servidor: { ...STATUS_OK.servidor, admin_usuario: 'macuxiadmin' },
    } as StatusBancoResposta;

    // Estado inicial antes do teste de conexão
    const htmlInicial = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          popupAlterarInicial
          consulta={{
            data: statusComAdmin,
            isPending: false,
            isFetching: false,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );

    expect(htmlInicial).toContain('data-testid="banco.popup.alterar"');
    expect(htmlInicial).toContain('max-w-[780px]');
    expect(htmlInicial).toContain('bg-faixa');
    expect(htmlInicial).toContain('Alterar servidor PostgreSQL');
    expect(htmlInicial).toContain('data-testid="banco.popup.fechar"');

    // Bloco 1: Servidor atual (somente leitura)
    expect(htmlInicial).toContain('SERVIDOR ATUAL');
    expect(htmlInicial).toContain('Conectado · PG 16.14 · TLS ativo · 8,9 GB usados');
    expect(htmlInicial).toContain('data-testid="banco.atual.host"');
    expect(htmlInicial).toContain('value="10.42.0.18"');
    expect(htmlInicial).toContain('data-testid="banco.atual.admin-usuario"');
    expect(htmlInicial).toContain('value="macuxiadmin"');
    expect(htmlInicial).toContain('data-testid="banco.atual.admin-senha"');
    expect(htmlInicial).toContain('value="••••••••••••"');
    expect(htmlInicial).toContain('Certificado CA configurado (verify-full)');
    expect(htmlInicial).not.toContain('Ubuntu');

    // Bloco 2: Novo servidor PostgreSQL (grade 12 col 4+2+4+2, 3+4+5, 6+6)
    expect(htmlInicial).toContain('NOVO SERVIDOR POSTGRESQL');
    expect(htmlInicial).toContain('Preencha os dados e clique em Testar conexão');
    expect(htmlInicial).toContain('sm:col-span-4');
    expect(htmlInicial).toContain('sm:col-span-2');
    expect(htmlInicial).toContain('sm:col-span-3');
    expect(htmlInicial).toContain('sm:col-span-5');
    expect(htmlInicial).toContain('sm:col-span-6');
    expect(htmlInicial).toContain('data-testid="banco.campo.modo-copia"');
    expect(htmlInicial).toContain('Copiar banco completo (dados, estrutura e papéis)');
    expect(htmlInicial).toContain('Criar banco limpo (apenas estrutura e Superadmin)');
    expect(htmlInicial).toContain('Senha atual do Superadmin');
    expect(htmlInicial).toContain('data-testid="banco.campo.superadmin-senha"');
    expect(htmlInicial).toContain('h-[34px] min-h-[34px] resize-y');

    // Rodapé único do popup: Testar conexão · Copiar banco · Ativar banco (desabilitado) à esquerda e Cancelar à direita
    const rodapePopup = htmlInicial.slice(htmlInicial.indexOf('data-testid="banco.popup.rodape"'));
    expect(rodapePopup).toContain('>Testar conexão</button>');
    expect(rodapePopup).toContain('>Copiar banco</button>');
    expect(rodapePopup).toContain('>Ativar banco</button>');
    expect(rodapePopup).toContain('>Cancelar</button>');
    expect(rodapePopup.indexOf('banco.btn.testar')).toBeLessThan(rodapePopup.indexOf('banco.btn.copiar'));
    expect(rodapePopup.indexOf('banco.btn.copiar')).toBeLessThan(rodapePopup.indexOf('banco.btn.ativar'));
    expect(rodapePopup.indexOf('banco.btn.ativar')).toBeLessThan(rodapePopup.indexOf('banco.btn.cancelar'));
    expect(botaoDesabilitado(htmlInicial, 'banco.btn.ativar')).toBe(true);

    // Estado após Testar conexão + progresso concluído: pílula verde PG 16.14, Ativar habilitado, Bloco 3 visível e ZERO listagem de bancos/tabelas
    const htmlValidado = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          popupAlterarInicial
          testeInicial={TESTE_VALIDADO}
          progressoInicial={PROGRESSO_CONCLUIDO}
          consulta={{
            data: STATUS_OK,
            isPending: false,
            isFetching: false,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(htmlValidado).toContain('Conexão validada · PG 16.14 · TLS ativo · 4 ms');
    expect(htmlValidado).toContain('Configurado na VM');
    expect(botaoDesabilitado(htmlValidado, 'banco.btn.ativar')).toBe(false);
    // Bloco 3 dentro do popup
    expect(htmlValidado).toContain('Andamento da cópia');
    expect(htmlValidado).toContain('Concluída em 2m 18s · pronto para ativar');
    expect(htmlValidado).toContain('Conferência pós-cópia (Origem × Destino)');
    expect(htmlValidado).not.toContain('0127_ibge_enderecos_caixa_master_preco_unidade.sql');
    // ZERO listagem de bancos/tabelas do destino (mesmo que o payload traga bancos_destino/tabelas!)
    expect(htmlValidado).not.toContain('Bancos em 10.42.0.45');
    expect(htmlValidado).not.toContain('Tabelas em macuxi_fdv');
    expect(htmlValidado).not.toContain('banco.tabela.bancos');
    expect(htmlValidado).not.toContain('banco.tabela.tabelas-destino');
    expect(htmlValidado).not.toContain('macuxierp');
    expect(htmlValidado).not.toContain('banco.modal.banco-destino');
  });

  it('muda o rótulo para Criar banco limpo no modo limpo e exibe sobrescrita inline quando destino já tem dados', () => {
    const qc = new QueryClient();
    const testeComDados: TestarBancoResposta = {
      ...TESTE_VALIDADO,
      diagnostico: {
        ...TESTE_VALIDADO.diagnostico,
        banco_tem_dados: true,
        tabelas_existentes: 68,
      },
    };
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          popupAlterarInicial
          modoCopiaInicial="limpo"
          testeInicial={testeComDados}
          consulta={{
            data: { ...STATUS_OK, servidor: { ...STATUS_OK.servidor, tls_modo: 'require' } },
            isPending: false,
            isFetching: false,
            isError: false,
            error: null,
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );

    expect(html).toContain('TLS ativo (padrão do servidor)');
    expect(html).toContain('>Criar banco limpo</button>');
    expect(html).toContain('data-testid="banco.popup.sobrescrita"');
    expect(html).toContain('O destino já possui dados e será sobrescrito.');
    expect(html).toContain('Confirmo sobrescrever o destino.');
    expect(html).toContain('data-testid="banco.popup.checkbox-sobrescrita"');
    // Sem marcar a checkbox de sobrescrita, o botão fica desabilitado
    expect(botaoDesabilitado(html, 'banco.btn.copiar')).toBe(true);
  });

  it('executarCopiaOuBancoLimpo executa preparar (modo_preparo: superadmin) no modo limpo liberando Ativar banco, e copiar no modo completo', async () => {
    const destino = {
      host: '10.42.0.45',
      porta: 5432,
      banco: 'macuxi_novo',
      volume_gib: 20,
      admin_usuario: 'macuxi_admin',
      admin_senha: 'SenhaForte#2026',
    };
    const form = {
      ...FORMULARIO_SERVIDOR_INICIAL,
      host: destino.host,
      porta: String(destino.porta),
      banco: destino.banco,
      volume_gib: String(destino.volume_gib),
      admin_usuario: destino.admin_usuario,
      admin_senha: destino.admin_senha,
    };
    const hashDestino = hashCamposDestino(form);

    const testarMock = vi.fn().mockResolvedValue({
      ...TESTE_VALIDADO,
      operacao_id: '55555555-5555-4555-8555-555555555555',
      destino: { ...TESTE_VALIDADO.destino, banco: 'macuxi_novo' },
    });
    const prepararMock = vi.fn().mockResolvedValue({
      ok: true,
      operacao_id: '55555555-5555-4555-8555-555555555555',
      preparo_ok: true,
      resumo: {
        banco_criado: true,
        ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade.sql',
        papeis_ok: true,
        rls_violacoes: 0,
        vector_versao: '0.8.0',
        modo_preparo: 'superadmin',
        tabelas_copiadas: 0,
        duracao_ms: 3200,
      },
    });
    const copiarMock = vi.fn().mockResolvedValue({
      ok: true,
      operacao_id: '66666666-6666-4666-8666-666666666666',
      operacao: PROGRESSO_CONCLUIDO,
    });

    // 1) Modo 'limpo' → chama preparar com modo_preparo: 'superadmin' e libera Ativar banco
    const resLimpo = await executarCopiaOuBancoLimpo({
      modo: 'limpo',
      bancoOrigem: 'macuxi',
      destino,
      hashDestino,
      operacaoIdAtual: null,
      hashValidadoAtual: null,
      confirmarSobrescrita: false,
      senhaSuperadmin: 'Master#2026',
      codigoTotp: '123456',
      testar: testarMock,
      preparar: prepararMock,
      copiar: copiarMock,
    });

    expect(resLimpo.modo).toBe('limpo');
    expect(testarMock).toHaveBeenCalledTimes(1);
    expect(prepararMock).toHaveBeenCalledTimes(1);
    expect(prepararMock).toHaveBeenCalledWith({
      operacao_id: '55555555-5555-4555-8555-555555555555',
      destino,
      modo_preparo: 'superadmin',
      confirmar_sobrescrita: false,
      senha_superadmin: 'Master#2026',
      codigo_totp: '123456',
    });
    expect(copiarMock).not.toHaveBeenCalled();
    expect(
      podeAtivarServidor({
        hashAtual: hashDestino,
        hashValidado: resLimpo.hashValidado,
        operacaoId: resLimpo.operacaoId,
        copiaEmAndamento: false,
        copiaFalhou: false,
      }),
    ).toBe(true);

    // 2) Modo 'completo' → chama copiar com banco_origem, nunca preparar
    testarMock.mockClear();
    prepararMock.mockClear();
    copiarMock.mockClear();

    const resCopia = await executarCopiaOuBancoLimpo({
      modo: 'completo',
      bancoOrigem: 'macuxi',
      destino,
      hashDestino,
      operacaoIdAtual: '55555555-5555-4555-8555-555555555555',
      hashValidadoAtual: hashDestino,
      confirmarSobrescrita: true,
      senhaSuperadmin: 'Master#2026',
      codigoTotp: '123456',
      testar: testarMock,
      preparar: prepararMock,
      copiar: copiarMock,
    });

    expect(resCopia.modo).toBe('copia');
    expect(copiarMock).toHaveBeenCalledTimes(1);
    expect(copiarMock).toHaveBeenCalledWith({
      operacao_id: '55555555-5555-4555-8555-555555555555',
      destino,
      banco_origem: 'macuxi',
      confirmar_sobrescrita: true,
      senha_superadmin: 'Master#2026',
      codigo_totp: '123456',
    });
    expect(prepararMock).not.toHaveBeenCalled();
  });

  it('renderiza bloqueio 403 exclusivo do Master e diálogo enxuto de confirmação de Reverter', () => {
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

    const htmlReverter = renderToStaticMarkup(
      <ModalConfirmacaoReverter
        dados={STATUS_OK}
        exigirTotp
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlReverter).toContain('Confirmar reversão');
    expect(htmlReverter).toContain('10.42.0.10:5432/macuxi');
    expect(htmlReverter).toContain('Senha atual do Superadmin');
    expect(htmlReverter).toContain('Código 2FA (6 dígitos)');
    expect(htmlReverter).toContain('data-testid="banco.modal.confirmar"');
    expect(htmlReverter).toContain('data-testid="banco.modal.cancelar"');
  });

  it('PainelCopiaBanco exibe spinner no topo, cronômetro mm:ss, barra animada e spinner na etapa ativa com detalhe vivo', () => {
    const progressoVivo: ProgressoOperacaoBanco = {
      operacao_id: '33333333-3333-4333-8333-333333333333',
      tipo: 'copiar',
      status: 'em_andamento',
      etapa_atual: 3,
      progresso_pct: 55,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:00Z', concluida_em_utc: '2026-12-05T22:00:05Z', detalhe: 'PG 16.14, vector 0.8.0, TLS ativo' },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar escrita', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:05Z', concluida_em_utc: '2026-12-05T22:00:08Z', detalhe: 'Worker pausado com segurança' },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Papéis e cópia', status: 'em_andamento', iniciada_em_utc: '2026-12-05T22:00:08Z', concluida_em_utc: null, detalhe: 'Passo 2/4 · Gerando backup da origem (pg_dump)…' },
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
    expect(htmlVivo).toContain('Andamento da cópia');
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

  it('BD-04: PainelCopiaBanco exibe ambas as falhas (erro_mensagem e erro_worker) quando falha dupla ocorre', () => {
    const progressoFalhaDupla: ProgressoOperacaoBanco = {
      operacao_id: '44444444-4444-4444-8444-444444444444',
      tipo: 'copiar',
      status: 'falhou',
      etapa_atual: 3,
      progresso_pct: 68,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:00Z', concluida_em_utc: '2026-12-07T10:00:02Z', detalhe: 'PG 16.14, vector 0.8.0, TLS ativo' },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar escrita', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:02Z', concluida_em_utc: '2026-12-07T10:00:04Z', detalhe: 'Worker pausado' },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Papéis e cópia', status: 'falhou', iniciada_em_utc: '2026-12-07T10:00:04Z', concluida_em_utc: '2026-12-07T10:00:15Z', detalhe: 'pg_restore interrompido no staging' },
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

  it('cumpre regras de design-de-marca: zero cor literal, zero <button> fora do <Button> canônico, zero <Abas> e zero listagem de bancos/tabelas do destino', () => {
    const fonte = readFileSync(join(__dirname, 'tela-banco-dados.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toContain('MolduraPlataforma');
    expect(fonte).not.toMatch(/<button\b/);
    expect(fonte).not.toMatch(/<Abas\b/);
    expect(fonte).not.toContain('inspecionarServidorBanco');
    expect(fonte).not.toContain('banco.tabela.bancos');
    expect(fonte).not.toContain('banco.tabela.tabelas-destino');
    expect(fonte).toContain('<RodapeFixo');
    expect(fonte).toContain('timer-permitido: cronômetro visual de 1 s somente enquanto cópia está em_andamento');
  });
});

describe('Virada resiliente de banco (Ativar e Reverter durante reinício da API)', () => {
  it('ehQuedaReinicioApi distingue quedas esperadas de reinício (502/503/504/0/rede) de erros de negócio ou segredos', () => {
    expect(ehQuedaReinicioApi(new ErroPortal(0, 'sem_conexao', MENSAGEM_SEM_CONEXAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(503, 'http_503', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(504, 'http_504', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new TypeError('Failed to fetch'))).toBe(true);
    expect(ehQuedaReinicioApi(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))).toBe(true);

    expect(ehQuedaReinicioApi(new ErroPortal(503, 'PORTAL_SEM_SEGREDOS', 'Sem segredos'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(503, 'http_503', MENSAGEM_PORTAL_SEM_SEGREDOS))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(400, 'VALIDACAO', 'Dados inválidos'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(401, 'CREDENCIAIS_INVALIDAS', 'Senha incorreta'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(403, 'PERFIL_SEM_ACESSO', 'Só Master'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(404, 'NAO_ENCONTRADO', 'Não encontrado'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(409, 'OPERACAO_EM_ANDAMENTO', 'Conflito'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(422, 'UNPROCESSABLE', 'Inválido'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(500, 'ROLLBACK_EXECUTADO', 'Rollback executado'))).toBe(false);
  });

  it('nunca substitui tela já montada por <ErrorBlock> ("Algo deu errado") quando refetch falha com 502; mantém 403 e erro inicial sem data', () => {
    const qc = new QueryClient();

    const htmlComData = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: STATUS_OK,
            isPending: false,
            isError: true,
            error: new ErroPortal(502, 'http_502', MENSAGEM_PADRAO),
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(htmlComData).toContain('10.42.0.18:5432');
    expect(htmlComData).not.toContain('Algo deu errado');

    const htmlSemData = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: undefined,
            isPending: false,
            isError: true,
            error: new ErroPortal(502, 'http_502', MENSAGEM_PADRAO),
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(htmlSemData).toContain('Algo deu errado');

    const html403ComData = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          consulta={{
            data: STATUS_OK,
            isPending: false,
            isError: true,
            error: new ErroPortal(403, 'PERFIL_SEM_ACESSO', 'Só Master'),
            refetch: async () => undefined,
          }}
        />
      </QueryClientProvider>,
    );
    expect(html403ComData).toContain('banco.so-master');
  });

  it('Caso 1: ativarNovoBanco falha com 502 → fecha popup, exibe spinner vivo (nunca "Algo deu errado"), tolera 502 e operacao_vm_em_andamento: true, e confirma sucesso ao receber novo host', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T18:00:00.000Z'));
      const qc = new QueryClient();
      qc.setQueryData(CHAVE_BANCO_STATUS, STATUS_OK);

      const alvo = { host: '10.42.0.45', porta: 5432, banco: 'macuxi_fdv' };
      const ativarMock = vi.fn().mockRejectedValue(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO));

      const exec = await executarAcaoViradaBanco({
        tipo: 'ativar',
        alvo,
        executar: ativarMock,
      });
      expect(exec.status).toBe('aguardando_reinicio');
      if (exec.status !== 'aguardando_reinicio') throw new Error('esperava aguardando_reinicio');

      const htmlAguardando = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            viradaInicial={exec.virada}
            consulta={{
              data: STATUS_OK,
              isPending: false,
              isError: true,
              error: new ErroPortal(502, 'http_502', MENSAGEM_PADRAO),
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlAguardando).toContain('data-testid="banco.virada.andamento"');
      expect(htmlAguardando).toContain('data-testid="banco.virada.spinner"');
      expect(htmlAguardando).toContain('animate-spin');
      expect(htmlAguardando).toContain('Ativando 10.42.0.45:5432/macuxi_fdv e reiniciando a API… aguardando confirmação.');
      expect(htmlAguardando).not.toContain('Algo deu errado');
      expect(botaoDesabilitado(htmlAguardando, 'banco.btn.alterar')).toBe(true);
      expect(botaoDesabilitado(htmlAguardando, 'banco.btn.reverter')).toBe(true);

      const statusEmAndamento: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: true,
      };
      const statusNovoBanco: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: false,
        servidor: {
          ...STATUS_OK.servidor,
          host: '10.42.0.45',
          porta: 5432,
          banco: 'macuxi_fdv',
          tls_modo: 'verify-full',
        },
        ultima_virada: {
          tipo: 'ativar',
          resultado: 'ok',
          host: '10.42.0.45',
          porta: 5432,
          banco: 'macuxi_fdv',
          motivo: null,
          concluida_em_utc: '2026-12-07T18:00:08.000Z',
        },
      };

      const lerStatusMock = vi
        .fn<() => Promise<StatusBancoResposta>>()
        .mockRejectedValueOnce(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO))
        .mockResolvedValueOnce(statusEmAndamento)
        .mockResolvedValueOnce(statusNovoBanco);

      let resultadoFinal: ResultadoViradaBanco | null = null;
      const parar = iniciarPollingViradaBanco({
        virada: exec.virada,
        consultarStatus: lerStatusMock,
        aoAtualizarStatus: (st) => qc.setQueryData(CHAVE_BANCO_STATUS, st),
        aoConcluirVirada: (res) => {
          resultadoFinal = res;
        },
        aoConcluirVm: vi.fn(),
        aoExpirar: vi.fn(),
        aoErroFatal: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(1);
      expect(resultadoFinal).toBeNull();

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(2);
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.operacao_vm_em_andamento).toBe(true);
      expect(resultadoFinal).toBeNull();

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(3);
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.servidor.host).toBe('10.42.0.45');
      expect(resultadoFinal).toEqual({
        ok: true,
        mensagem: 'Banco ativado: 10.42.0.45:5432/macuxi_fdv (TLS verify-full).',
      });

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS * 2);
      expect(lerStatusMock).toHaveBeenCalledTimes(3);
      parar();

      const htmlConcluido = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            avisoOkInicial={(resultadoFinal as unknown as ResultadoViradaBanco).mensagem}
            consulta={{
              data: statusNovoBanco,
              isPending: false,
              isError: false,
              error: null,
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlConcluido).toContain('Banco ativado: 10.42.0.45:5432/macuxi_fdv (TLS verify-full).');
      expect(htmlConcluido).toContain('10.42.0.45:5432');
      expect(htmlConcluido).not.toContain('data-testid="banco.virada.andamento"');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Caso 2: ativarNovoBanco falha com 502 → status volta com host anterior e ultima_virada rollback_executado → exibe motivo real do rollback', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T18:10:00.000Z'));
      const qc = new QueryClient();
      const alvo = { host: '10.42.0.45', porta: 5432, banco: 'macuxi_fdv' };

      const exec = await executarAcaoViradaBanco({
        tipo: 'ativar',
        alvo,
        executar: async () => {
          throw new ErroPortal(502, 'http_502', MENSAGEM_PADRAO);
        },
      });
      expect(exec.status).toBe('aguardando_reinicio');
      if (exec.status !== 'aguardando_reinicio') throw new Error('esperava aguardando_reinicio');

      const statusRollback: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: false,
        ultima_virada: {
          tipo: 'ativar',
          resultado: 'rollback_executado',
          host: '10.42.0.45',
          porta: 5432,
          banco: 'macuxi_fdv',
          motivo: 'Falha no /v1/saude',
          concluida_em_utc: '2026-12-07T18:10:05.000Z',
        },
      };

      const lerStatusMock = vi.fn<() => Promise<StatusBancoResposta>>().mockResolvedValueOnce(statusRollback);
      let resultadoFinal: ResultadoViradaBanco | null = null;
      const parar = iniciarPollingViradaBanco({
        virada: exec.virada,
        consultarStatus: lerStatusMock,
        aoAtualizarStatus: (st) => qc.setQueryData(CHAVE_BANCO_STATUS, st),
        aoConcluirVirada: (res) => {
          resultadoFinal = res;
        },
        aoConcluirVm: vi.fn(),
        aoExpirar: vi.fn(),
        aoErroFatal: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      parar();

      expect(resultadoFinal).toEqual({
        ok: false,
        mensagem: 'Falha no /v1/saude',
      });

      const htmlRollback = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            erroAcaoInicial={(resultadoFinal as unknown as ResultadoViradaBanco).mensagem}
            consulta={{
              data: statusRollback,
              isPending: false,
              isError: false,
              error: null,
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlRollback).toContain('Falha no /v1/saude');
      expect(htmlRollback).not.toContain('Algo deu errado');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Caso 3: ativarNovoBanco falha com 401/409 de negócio → NÃO entra em polling e relança o erro', async () => {
    const erro401 = new ErroPortal(401, 'CREDENCIAIS_INVALIDAS', 'Senha incorreta');
    await expect(
      executarAcaoViradaBanco({
        tipo: 'ativar',
        alvo: { host: '10.42.0.45', porta: 5432, banco: 'macuxi_fdv' },
        executar: async () => {
          throw erro401;
        },
      }),
    ).rejects.toBe(erro401);

    const erro409 = new ErroPortal(409, 'OPERACAO_EM_ANDAMENTO', 'Já existe uma operação em andamento.');
    await expect(
      executarAcaoViradaBanco({
        tipo: 'ativar',
        alvo: { host: '10.42.0.45', porta: 5432, banco: 'macuxi_fdv' },
        executar: async () => {
          throw erro409;
        },
      }),
    ).rejects.toBe(erro409);
  });

  it('Caso 4: reverterParaBancoAnterior falha com 502 → polling confirma reversão para banco_anterior', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T18:20:00.000Z'));
      const qc = new QueryClient();
      const alvoAnterior = {
        host: STATUS_OK.banco_anterior!.host,
        porta: STATUS_OK.banco_anterior!.porta,
        banco: STATUS_OK.banco_anterior!.banco,
      };

      const exec = await executarAcaoViradaBanco({
        tipo: 'reverter',
        alvo: alvoAnterior,
        executar: async () => {
          throw new ErroPortal(502, 'http_502', MENSAGEM_PADRAO);
        },
      });
      expect(exec.status).toBe('aguardando_reinicio');
      if (exec.status !== 'aguardando_reinicio') throw new Error('esperava aguardando_reinicio');

      const htmlRevertendo = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            viradaInicial={exec.virada}
            consulta={{
              data: STATUS_OK,
              isPending: false,
              isError: false,
              error: null,
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlRevertendo).toContain('data-testid="banco.virada.spinner"');
      expect(htmlRevertendo).toContain('Revertendo para 10.42.0.10:5432/macuxi e reiniciando a API… aguardando confirmação.');
      expect(botaoDesabilitado(htmlRevertendo, 'banco.btn.reverter')).toBe(true);

      const statusRevertido: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: false,
        servidor: {
          ...STATUS_OK.servidor,
          host: '10.42.0.10',
          porta: 5432,
          banco: 'macuxi',
        },
        ultima_virada: {
          tipo: 'reverter',
          resultado: 'ok',
          host: '10.42.0.10',
          porta: 5432,
          banco: 'macuxi',
          motivo: null,
          concluida_em_utc: '2026-12-07T18:20:06.000Z',
        },
      };

      const lerStatusMock = vi
        .fn<() => Promise<StatusBancoResposta>>()
        .mockRejectedValueOnce(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO))
        .mockResolvedValueOnce(statusRevertido);

      let resultadoFinal: ResultadoViradaBanco | null = null;
      const parar = iniciarPollingViradaBanco({
        virada: exec.virada,
        consultarStatus: lerStatusMock,
        aoAtualizarStatus: (st) => qc.setQueryData(CHAVE_BANCO_STATUS, st),
        aoConcluirVirada: (res) => {
          resultadoFinal = res;
        },
        aoConcluirVm: vi.fn(),
        aoExpirar: vi.fn(),
        aoErroFatal: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(resultadoFinal).toBeNull();

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      parar();

      expect(resultadoFinal).toEqual({
        ok: true,
        mensagem: 'Banco revertido para 10.42.0.10:5432/macuxi.',
      });
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.servidor.host).toBe('10.42.0.10');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Caso 5: carregamento inicial com operacao_vm_em_andamento: true mostra aviso em andamento, bloqueia ações e libera ao concluir via polling', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T18:30:00.000Z'));
      const qc = new QueryClient();
      const statusVmOcupada: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: true,
      };
      const statusVmLivre: StatusBancoResposta = {
        ...STATUS_OK,
        operacao_vm_em_andamento: false,
      };

      const htmlOcupado = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            popupAlterarInicial
            testeInicial={TESTE_VALIDADO}
            consulta={{
              data: statusVmOcupada,
              isPending: false,
              isError: false,
              error: null,
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlOcupado).toContain('data-testid="banco.virada.andamento"');
      expect(htmlOcupado).toContain('data-testid="banco.virada.spinner"');
      expect(htmlOcupado).toContain('Operação de banco em andamento na VM… aguardando conclusão.');
      expect(botaoDesabilitado(htmlOcupado, 'banco.btn.alterar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupado, 'banco.btn.reverter')).toBe(true);
      expect(botaoDesabilitado(htmlOcupado, 'banco.btn.testar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupado, 'banco.btn.copiar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupado, 'banco.btn.ativar')).toBe(true);

      const lerStatusMock = vi
        .fn<() => Promise<StatusBancoResposta>>()
        .mockResolvedValueOnce(statusVmOcupada)
        .mockResolvedValueOnce(statusVmLivre);
      const aoConcluirVm = vi.fn();

      const parar = iniciarPollingViradaBanco({
        virada: null,
        consultarStatus: lerStatusMock,
        aoAtualizarStatus: (st) => qc.setQueryData(CHAVE_BANCO_STATUS, st),
        aoConcluirVirada: vi.fn(),
        aoConcluirVm,
        aoExpirar: vi.fn(),
        aoErroFatal: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(aoConcluirVm).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      parar();
      expect(aoConcluirVm).toHaveBeenCalledTimes(1);
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.operacao_vm_em_andamento).toBe(false);

      const htmlLiberado = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            consulta={{
              data: statusVmLivre,
              isPending: false,
              isError: false,
              error: null,
              refetch: async () => undefined,
            }}
          />
        </QueryClientProvider>,
      );
      expect(htmlLiberado).not.toContain('data-testid="banco.virada.andamento"');
      expect(botaoDesabilitado(htmlLiberado, 'banco.btn.alterar')).toBe(false);
      expect(botaoDesabilitado(htmlLiberado, 'banco.btn.reverter')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('encerra polling após 90 s sem conclusão e orienta recarregar o status', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-07T18:40:00.000Z'));
      const virada: ViradaBancoEmAndamento = {
        tipo: 'ativar',
        alvo: { host: '10.42.0.45', porta: 5432, banco: 'macuxi_fdv' },
        iniciadaEmMs: Date.now(),
      };
      const aoExpirar = vi.fn();
      const lerStatusMock = vi
        .fn<() => Promise<StatusBancoResposta>>()
        .mockRejectedValue(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO));

      const parar = iniciarPollingViradaBanco({
        virada,
        consultarStatus: lerStatusMock,
        aoAtualizarStatus: vi.fn(),
        aoConcluirVirada: vi.fn(),
        aoConcluirVm: vi.fn(),
        aoExpirar,
        aoErroFatal: vi.fn(),
      });

      await vi.advanceTimersByTimeAsync(TIMEOUT_POLLING_VIRADA_MS + INTERVALO_POLLING_VIRADA_MS);
      parar();

      expect(aoExpirar).toHaveBeenCalledTimes(1);
      expect(aoExpirar).toHaveBeenCalledWith(MENSAGEM_TIMEOUT_VIRADA);
    } finally {
      vi.useRealTimers();
    }
  });
});
