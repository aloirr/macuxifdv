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
import { ErroPortal, MENSAGEM_PADRAO, MENSAGEM_PORTAL_SEM_SEGREDOS, MENSAGEM_SEM_CONEXAO } from '@/lib/portal-api';
import {
  executarCopiaOuBancoLimpo,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  ORIGEM_BANCO_LIMPO,
  podeAtivarServidor,
  resolverDestinoInicialModal,
  ROTULO_ORIGEM_BANCO_LIMPO,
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
    // Rodapé único sem Preparar banco: Testar conexão · Copiar banco · Ativar banco · Atualizar à esquerda e Reverter à direita
    const rodapeTrocar = html.slice(html.indexOf('data-testid="rodape-fixo"'));
    const foraTrocar = html.slice(0, html.indexOf('data-testid="rodape-fixo"'));
    expect(rodapeTrocar).not.toContain('Preparar banco');
    expect(rodapeTrocar).not.toContain('banco.btn.preparar');
    expect(rodapeTrocar).toContain('>Testar conexão</button>');
    expect(rodapeTrocar).toContain('>Copiar banco</button>');
    expect(rodapeTrocar).toContain('>Ativar banco</button>');
    expect(rodapeTrocar).toContain('data-testid="banco.btn.atualizar"');
    expect(rodapeTrocar).toContain('>Reverter</button>');
    expect(rodapeTrocar.indexOf('banco.btn.testar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.copiar'));
    expect(rodapeTrocar.indexOf('banco.btn.copiar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.ativar'));
    expect(rodapeTrocar.indexOf('banco.btn.ativar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.atualizar'));
    expect(rodapeTrocar.indexOf('banco.btn.atualizar')).toBeLessThan(rodapeTrocar.indexOf('banco.btn.reverter'));
    // Todos os botões da barra usam o <Button> canônico com mesma altura padrão (h-[34px] max-sm:min-h-[44px])
    const botoesRodape = [...rodapeTrocar.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
    expect(botoesRodape).toHaveLength(5);
    for (const tagBotao of botoesRodape) {
      expect(tagBotao).toContain('h-[34px]');
      expect(tagBotao).toContain('max-sm:min-h-[44px]');
    }
    expect([...rodapeTrocar.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraTrocar.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
    // Ativar inicia desabilitado até testar/copiar para o hash atual
    expect(html).toMatch(/data-testid="banco\.btn\.ativar"[^>]*disabled/);

    // Quando pode_reverter === false, o botão Reverter não aparece na barra do rodapé
    const htmlSemReverter = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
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
    expect(rodapeSemReverter).not.toContain('>Reverter</button>');
    expect([...rodapeSemReverter.matchAll(/<button\b[^>]*>/g)]).toHaveLength(4);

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

  it('renderiza bloqueio 403 exclusivo do Master e modal unificado Copiar banco (modo padrão × modo __limpo__) sem redundância', () => {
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

    // Modo padrão (Origem !== '__limpo__'): título Confirmar cópia, botão Confirmar cópia, 1ª opção (atual · cópia completa), última opção __limpo__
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
    expect(htmlCopiar).toMatch(/data-testid="banco\.modal\.confirmar"[^>]*>Confirmar cópia<\/button>/);
    expect(htmlCopiar).not.toContain('Confirmar e copiar');
    expect(htmlCopiar).not.toContain('Confirmar cópia / migração');
    expect(htmlCopiar).not.toContain('10.42.0.18:5432');
    expect(htmlCopiar).not.toContain('10.42.0.45:5432');
    expect(htmlCopiar).toContain('Origem · 10.42.0.18');
    expect(htmlCopiar).toContain('Destino · 10.42.0.45');
    expect(htmlCopiar).toContain('data-testid="banco.modal.banco-origem"');
    expect(htmlCopiar).toContain('data-testid="banco.modal.banco-destino"');
    // Ordem exata das opções de Origem: 1ª = atual (cópia completa), demais bancos, última = __limpo__
    const selectOrigem = htmlCopiar.match(/<select[^>]*data-testid="banco\.modal\.banco-origem"[^>]*>[\s\S]*?<\/select>/)?.[0] ?? '';
    const opcoesOrigem = [...selectOrigem.matchAll(/<option[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].map((m) => ({
      value: m[1],
      label: m[2],
    }));
    expect(opcoesOrigem).toEqual([
      { value: 'macuxi', label: 'macuxi (atual · cópia completa)' },
      { value: 'macuxi_staging', label: 'macuxi_staging' },
      { value: ORIGEM_BANCO_LIMPO, label: ROTULO_ORIGEM_BANCO_LIMPO },
    ]);
    expect(selectOrigem).toMatch(/<option value="macuxi" selected="">/);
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

    // Modo banco limpo (Origem === '__limpo__'): título Criar banco limpo, botão Confirmar banco limpo, zero campo extra
    const htmlLimpoVazio = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="copiar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_novo' }}
        bancosDestino={TESTE_MULTIBANCO.bancos_destino}
        opcoesOrigem={TESTE_MULTIBANCO.bancos_origem}
        origemInicial={ORIGEM_BANCO_LIMPO}
        exigirTotp={false}
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlLimpoVazio).toContain('>Criar banco limpo<');
    expect(htmlLimpoVazio).toMatch(/data-testid="banco\.modal\.confirmar"[^>]*>Confirmar banco limpo<\/button>/);
    expect(htmlLimpoVazio).toMatch(/<option value="__limpo__" selected="">Banco limpo \(só estrutura e Superadmin\)<\/option>/);
    expect(htmlLimpoVazio).not.toContain('banco.modal.checkbox-sobrescrita');
    expect([...htmlLimpoVazio.matchAll(/10\.42\.0\.18/g)]).toHaveLength(1);
    expect([...htmlLimpoVazio.matchAll(/10\.42\.0\.45/g)]).toHaveLength(1);

    // Modo banco limpo em destino que já tem dados exibe confirmação de sobrescrita
    const htmlLimpoComDados = renderToStaticMarkup(
      <ModalConfirmacaoBanco
        acao="copiar"
        dados={STATUS_OK}
        destinoResumo={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_fdv' }}
        bancosDestino={TESTE_MULTIBANCO.bancos_destino}
        opcoesOrigem={TESTE_MULTIBANCO.bancos_origem}
        origemInicial={ORIGEM_BANCO_LIMPO}
        exigirTotp={false}
        onPedirTotp={() => undefined}
        onClose={() => undefined}
        onConfirmar={async () => undefined}
      />,
    );
    expect(htmlLimpoComDados).toContain('>Criar banco limpo<');
    expect(htmlLimpoComDados).toContain('O destino já possui dados e será sobrescrito.');
    expect(htmlLimpoComDados).toContain('Confirmo sobrescrever o destino.');
    expect(htmlLimpoComDados).toContain('banco.modal.checkbox-sobrescrita');
  });

  it('modal unificado executa preparar (modo_preparo: superadmin) em __limpo__ liberando Ativar banco, e executa copiar no modo padrão', async () => {
    const destino = {
      host: '10.42.0.45',
      porta: 5432,
      banco: 'macuxi_novo',
      volume_gib: 40,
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
      ...TESTE_MULTIBANCO,
      operacao_id: '55555555-5555-4555-8555-555555555555',
      destino: { ...TESTE_MULTIBANCO.destino, banco: 'macuxi_novo' },
    });
    const prepararMock = vi.fn().mockResolvedValue({
      ok: true,
      operacao_id: '55555555-5555-4555-8555-555555555555',
      resumo: {
        banco: 'macuxi_novo',
        ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade',
        rls_violacoes: 0,
        vector_versao: '0.8.0',
        papeis_criados: ['macuxi_app', 'macuxi_worker', 'macuxi_portal', 'macuxi_manutencao'],
      },
    });
    const copiarMock = vi.fn().mockResolvedValue({
      ok: true,
      operacao_id: '66666666-6666-4666-8666-666666666666',
      operacao: PROGRESSO_CONCLUIDO,
    });

    // 1) Origem === '__limpo__' → chama preparar com modo_preparo: 'superadmin' e libera Ativar banco
    const resLimpo = await executarCopiaOuBancoLimpo({
      bancoOrigem: ORIGEM_BANCO_LIMPO,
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

    // 2) Origem !== '__limpo__' (padrão) → chama copiar com banco_origem, nunca preparar
    testarMock.mockClear();
    prepararMock.mockClear();
    copiarMock.mockClear();

    const resCopia = await executarCopiaOuBancoLimpo({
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

  it('pré-seleção segura de Destino prioriza form.banco.trim() || banco_atual e NUNCA pré-seleciona banco outro_sistema (ex.: macuxierp)', () => {
    const bancosComErp: NonNullable<TestarBancoResposta['bancos_destino']> = [
      {
        nome: 'macuxierp',
        tamanho_bytes: 256 * 1024 * 1024,
        tabelas_qtd: 90,
        ultima_migracao: '0042_erp',
        rls_violacoes: 0,
        situacao: 'outro_sistema',
      },
      ...TESTE_MULTIBANCO.bancos_destino!,
    ];

    // Regra pura: prioriza form.banco e ignora banco outro_sistema
    expect(
      resolverDestinoInicialModal({
        formBanco: '  macuxi_fdv  ',
        bancoAtual: 'macuxi',
        bancosDestino: bancosComErp,
      }),
    ).toBe('macuxi_fdv');

    expect(
      resolverDestinoInicialModal({
        formBanco: '   ',
        bancoAtual: 'macuxi',
        bancosDestino: bancosComErp,
      }),
    ).toBe('macuxi');

    // Mesmo se formBanco coincidir com um banco marcado como outro_sistema (ex.: macuxierp), cai para bancoAtual
    expect(
      resolverDestinoInicialModal({
        formBanco: 'macuxierp',
        bancoAtual: 'macuxi',
        bancosDestino: bancosComErp,
      }),
    ).toBe('macuxi');

    // No componente ConteudoBancoDados: mesmo clicando/inspecionando macuxierp (outro_sistema), o modal pré-seleciona form.banco (macuxi_fdv)
    const qc = new QueryClient();
    const htmlComInspecaoErp = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
          testeInicial={{ ...TESTE_MULTIBANCO, bancos_destino: bancosComErp }}
          formularioInicial={{ host: '10.42.0.45', porta: '5432', banco: 'macuxi_fdv' }}
          bancoInspecionadoInicial="macuxierp"
          modalInicial="copiar"
          consulta={{ data: STATUS_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    const selectDestinoComForm =
      htmlComInspecaoErp.match(/<select[^>]*data-testid="banco\.modal\.banco-destino"[^>]*>[\s\S]*?<\/select>/)?.[0] ?? '';
    expect(selectDestinoComForm).toMatch(/<option value="macuxi_fdv" selected="">macuxi_fdv<\/option>/);
    expect(selectDestinoComForm).not.toMatch(/<option value="macuxierp" selected="">/);

    // Quando form.banco está vazio e inspeção está em macuxierp (outro_sistema), pré-seleciona banco_atual (macuxi), NUNCA macuxierp
    const htmlFormVazio = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ConteudoBancoDados
          abaInicial="trocar"
          testeInicial={{ ...TESTE_MULTIBANCO, bancos_destino: bancosComErp }}
          formularioInicial={{ host: '10.42.0.45', porta: '5432', banco: '' }}
          bancoInspecionadoInicial="macuxierp"
          modalInicial="copiar"
          consulta={{ data: STATUS_OK, isPending: false, isFetching: false, isError: false, error: null, refetch: async () => undefined }}
        />
      </QueryClientProvider>,
    );
    const selectDestinoFormVazio =
      htmlFormVazio.match(/<select[^>]*data-testid="banco\.modal\.banco-destino"[^>]*>[\s\S]*?<\/select>/)?.[0] ?? '';
    expect(selectDestinoFormVazio).toMatch(/<option value="macuxi" selected="">macuxi<\/option>/);
    expect(selectDestinoFormVazio).not.toMatch(/<option value="macuxierp" selected="">/);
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

  it('cumpre regras de design-de-marca: zero cor literal, zero Badge verde, zero <button> fora do <Button> canônico e delega casca ao AppShell', () => {
    const fonte = readFileSync(join(__dirname, 'tela-banco-dados.tsx'), 'utf8');
    expect(fonte).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(fonte).not.toMatch(/\brgba?\(/i);
    expect(fonte).not.toContain('tone="success"');
    expect(fonte).not.toContain('MolduraPlataforma');
    expect(fonte).not.toMatch(/<button\b/);
    expect(fonte).toContain('<RodapeFixo>');
    expect(fonte).toContain('timer-permitido: cronômetro visual de 1 s somente enquanto cópia está em_andamento');
  });
});

function botaoDesabilitado(html: string, testId: string): boolean {
  const esc = testId.replaceAll('.', '\\.');
  const match = html.match(new RegExp(`<button[^>]*data-testid="${esc}"[^>]*>`, 'i'));
  expect(match, `botão ${testId} não encontrado`).not.toBeNull();
  return /\bdisabled(?:=""|\s|>)/.test(match![0]);
}

describe('Virada resiliente de banco (Ativar e Reverter durante reinício da API)', () => {
  it('ehQuedaReinicioApi distingue quedas esperadas de reinício (502/503/504/0/rede) de erros de negócio ou segredos', () => {
    expect(ehQuedaReinicioApi(new ErroPortal(0, 'sem_conexao', MENSAGEM_SEM_CONEXAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(502, 'http_502', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(503, 'http_503', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new ErroPortal(504, 'http_504', MENSAGEM_PADRAO))).toBe(true);
    expect(ehQuedaReinicioApi(new TypeError('Failed to fetch'))).toBe(true);
    expect(ehQuedaReinicioApi(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))).toBe(true);

    // PORTAL_SEM_SEGREDOS nunca é queda de reinício
    expect(ehQuedaReinicioApi(new ErroPortal(503, 'PORTAL_SEM_SEGREDOS', 'Sem segredos'))).toBe(false);
    expect(ehQuedaReinicioApi(new ErroPortal(503, 'http_503', MENSAGEM_PORTAL_SEM_SEGREDOS))).toBe(false);

    // Erros de negócio / autenticação / validação / rollback não são queda de reinício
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

    // Com data montada + erro 502: preserva a tela e NÃO exibe "Algo deu errado"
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

    // Sem data + erro 502: mostra ErrorBlock normalmente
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

    // Erro 403 continua bloqueando acesso mesmo se houver data anterior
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

  it('Caso 1: ativarNovoBanco falha com 502 → fecha modal, exibe spinner vivo (nunca "Algo deu errado"), tolera 502 e operacao_vm_em_andamento: true, e confirma sucesso ao receber novo host', async () => {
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

      // Enquanto reinicia a API: spinner vivo + texto exato + sem "Algo deu errado" + botões bloqueados
      const htmlAguardando = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            abaInicial="trocar"
            testeInicial={TESTE_MULTIBANCO}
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
      expect(htmlAguardando).not.toContain('banco.btn.preparar');
      expect(botaoDesabilitado(htmlAguardando, 'banco.btn.testar')).toBe(true);
      expect(botaoDesabilitado(htmlAguardando, 'banco.btn.copiar')).toBe(true);
      expect(botaoDesabilitado(htmlAguardando, 'banco.btn.ativar')).toBe(true);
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

      // 1º tick (2 s): 502 tolerado
      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(1);
      expect(resultadoFinal).toBeNull();

      // 2º tick (4 s): operacao_vm_em_andamento: true -> segue aguardando e atualiza cache
      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(2);
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.operacao_vm_em_andamento).toBe(true);
      expect(resultadoFinal).toBeNull();

      // 3º tick (6 s): novo host + operacao_vm_em_andamento: false -> conclui com sucesso
      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS);
      expect(lerStatusMock).toHaveBeenCalledTimes(3);
      expect(qc.getQueryData<StatusBancoResposta>(CHAVE_BANCO_STATUS)?.servidor.host).toBe('10.42.0.45');
      expect(resultadoFinal).toEqual({
        ok: true,
        mensagem: 'Banco ativado: 10.42.0.45:5432/macuxi_fdv (TLS verify-full).',
      });

      // Nenhum tick extra após conclusão
      await vi.advanceTimersByTimeAsync(INTERVALO_POLLING_VIRADA_MS * 2);
      expect(lerStatusMock).toHaveBeenCalledTimes(3);
      parar();

      // Renderização na aba monitoramento após conclusão exibe o avisoOk e o novo servidor
      const htmlConcluido = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            abaInicial="monitoramento"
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

  it('Caso 2: ativarNovoBanco falha com 502 → status volta com host anterior e ultima_virada rollback_executado → exibe o motivo real do rollback', async () => {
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
            abaInicial="trocar"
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

  it('Caso 3: ativarNovoBanco falha com 401 CREDENCIAIS_INVALIDAS → NÃO entra em polling e relança o erro para manter o modal aberto', async () => {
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

    // 409 de negócio também é relançado ao modal sem entrar em polling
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
            abaInicial="trocar"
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

  it('Caso 5: carregamento inicial com operacao_vm_em_andamento: true mostra aviso em andamento, desabilita Reverter e libera ao concluir via polling', async () => {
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

      const htmlOcupadoMonitoramento = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            abaInicial="monitoramento"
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
      expect(htmlOcupadoMonitoramento).toContain('data-testid="banco.virada.andamento"');
      expect(htmlOcupadoMonitoramento).toContain('data-testid="banco.virada.spinner"');
      expect(htmlOcupadoMonitoramento).toContain('Operação de banco em andamento na VM… aguardando conclusão.');

      const htmlOcupadoTrocar = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            abaInicial="trocar"
            testeInicial={TESTE_MULTIBANCO}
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
      expect(htmlOcupadoTrocar).toContain('Operação de banco em andamento na VM… aguardando conclusão.');
      expect(htmlOcupadoTrocar).not.toContain('banco.btn.preparar');
      expect(botaoDesabilitado(htmlOcupadoTrocar, 'banco.btn.testar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupadoTrocar, 'banco.btn.copiar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupadoTrocar, 'banco.btn.ativar')).toBe(true);
      expect(botaoDesabilitado(htmlOcupadoTrocar, 'banco.btn.reverter')).toBe(true);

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

      // Após liberar na VM, o aviso some e Reverter volta a ficar habilitado
      const htmlLiberado = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <ConteudoBancoDados
            abaInicial="trocar"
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


