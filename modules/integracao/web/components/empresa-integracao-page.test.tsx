import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  matrizDeFabrica,
  perfilDeFabrica,
  pode,
  PROXY_BASE,
  resolverPerfil,
  type Perfil,
  type PerfilDaRequisicao,
  type VisaoShell,
} from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { ApiRequestError, useSession } from '@macuxi/platform-sdk/web';
import { ToastProvider } from '@macuxi/ui/web';
import type { ConectorResumo, ConexaoErpRestResposta, EmpresaModoResumo } from '../../contracts';
import { manifest } from '../../manifest';
import { moduloWeb } from '../index';
import { EmpresaIntegracaoPage } from './empresa-integracao-page';
import { BaixarConectorEmpresa, mensagemDaIntegracao } from './downloads-empresa';
import { ModalChaveApiFdv } from './modal-chave-api-fdv';
import { ModalChaveGeradaFdv } from './modal-chave-gerada-fdv';
import { ModalConexaoErpFdv } from './modal-conexao-erp-fdv';
import { PainelConexaoErpFdv } from './painel-conexao-erp-fdv';
import { CAMINHO_GUIA_PDF_FDV, CAMINHO_OPENAPI_FDV } from '../lib/api-rest-fdv';
import { situacaoDoConector } from '../lib/apresentacao-conectores';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { qk } from '../lib/queries';

vi.mock('@macuxi/platform-sdk/web', async (original) => ({
  ...(await original<typeof import('@macuxi/platform-sdk/web')>()),
  useSession: vi.fn(),
}));

const id = 'f1f72096-7594-4fe4-94c4-ece5494d0131';
const tenant = 'ba671944-8576-447d-a78a-ba904e629339';
const token = 's.' + btoa(JSON.stringify({ sub: id, tid: tenant })) + '.s';
const matriz = matrizDeFabrica([manifest]);

const conectorAtivo: ConectorResumo = {
  id: '2f295d62-9756-4849-8383-10283344a001',
  conector_id: 'erp-conector-matriz',
  nome: 'ERP Conector Matriz',
  tipo: 'conector',
  ativo: true,
  recebe_pedidos: true,
  aceita_cancelamento: false,
  entidades: ['filial', 'produto', 'cliente'],
  ips_permitidos: [],
  versao_conector: '1.2.0',
  situacao_versao: 'em_dia',
  ultimo_sinal_em: '2026-12-04T10:18:00.000Z',
  saude: 'ok',
  chave: {
    prefixo: 'mxf_live',
    nome: 'ERP Conector Matriz',
    escopos: ['filiais:ler', 'produtos:ler', 'produtos:escrever', 'produtos:lote', 'clientes:ler'],
    criada_em: '2026-12-01T10:00:00.000Z',
    anterior_prefixo: null,
    anterior_valida_ate: null,
    expira_em: null,
  },
  chave_copiavel: true,
  criado_em: '2026-12-01T10:00:00.000Z',
};

const conectorInativo: ConectorResumo = {
  ...conectorAtivo,
  id: '2f295d62-9756-4849-8383-10283344a002',
  conector_id: 'bi-comercial',
  nome: 'BI Comercial',
  tipo: 'nuvem',
  ativo: false,
  chave: {
    ...conectorAtivo.chave!,
    prefixo: 'mxf_bi01',
    nome: 'BI Comercial',
    escopos: ['produtos:ler', 'clientes:ler'],
  },
  chave_copiavel: false,
};

const modoHubProprio: EmpresaModoResumo = {
  modo: 'hub_proprio',
  origem: 'padrao',
  alterado_em: null,
  alterado_por_usuario_id: null,
  motivo: null,
  virada_iniciada_em: null,
  virada_concluida_em: null,
  ultima_reconciliacao_em: null,
  reconciliacao_ok: false,
  transicoes_permitidas: ['em_virada_validacao'],
};

const modoEmVirada: EmpresaModoResumo = {
  ...modoHubProprio,
  modo: 'em_virada_validacao',
  origem: 'configurado',
  alterado_em: '2026-12-04T10:00:00.000Z',
  virada_iniciada_em: '2026-12-04T10:00:00.000Z',
  transicoes_permitidas: ['consumidor_erp_rest', 'hub_proprio'],
};

const modoConsumidorErp: EmpresaModoResumo = {
  ...modoEmVirada,
  modo: 'consumidor_erp_rest',
  reconciliacao_ok: true,
  virada_concluida_em: '2026-12-04T10:30:00.000Z',
  transicoes_permitidas: ['hub_proprio'],
};

const conexaoErpExemplo: ConexaoErpRestResposta = {
  webhook_url: '/integracao/v1/webhooks/macuxi-erp/norte-ap',
  conexao: {
    id: '7b3e302a-b5ad-4b2c-9478-e6f33fd8c3aa',
    url_base: 'https://erp.macuxifdv.com.br',
    conector_id: 'macuxi-fdv-norte',
    chave_api_prefixo: 'mk_live_',
    chave_api_mascarada: 'mk_live_••••••••',
    tem_chave_api: true,
    webhook_segredo_prefixo: 'whsec_ab',
    webhook_segredo_mascarado: 'whsec_ab••••••••',
    tem_webhook_segredo: true,
    webhook_rotacao_ativa: false,
    webhook_rotacao_expira_em: null,
    webhook_url: '/integracao/v1/webhooks/macuxi-erp/norte-ap',
    cadencia_delta_min: 15,
    webhook_ativo: true,
    ultimo_sincronismo_em: '2026-12-04T10:30:00.000Z',
    ultimo_status: 'teste_ok',
    ultimo_teste_em: '2026-12-04T10:30:00.000Z',
    ultimo_teste_ok: true,
    pausado_em: null,
    motivo_pausa: null,
    ativo: true,
    atualizado_em: '2026-12-04T10:30:00.000Z',
  },
};

function tela(
  perfil: Perfil,
  {
    tenantId = tenant,
    perfis,
    conectores = [conectorAtivo, conectorInativo],
    modo = modoHubProprio,
    conexaoErp = { conexao: null, webhook_url: '/integracao/v1/webhooks/macuxi-erp/norte-ap' },
  }: {
    tenantId?: string;
    perfis?: readonly PerfilDaRequisicao[];
    conectores?: readonly ConectorResumo[];
    modo?: EmpresaModoResumo;
    conexaoErp?: ConexaoErpRestResposta;
  } = {},
) {
  vi.mocked(useSession).mockReturnValue({ status: 'authenticated', token, user: { id, tenant_id: tenantId, perfil } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const escopo = escopoDaEmpresa({ id }, token);
  if (escopo) {
    qc.setQueryData(['integracao', escopo, 'conectores'], conectores);
    qc.setQueryData(['integracao', escopo, 'modo'], modo);
    qc.setQueryData(['integracao', escopo, 'conexao-erp'], conexaoErp);
    qc.setQueryData(qk.monitor(escopo), {
      conectores: [],
      lotes_recentes: [],
      reconciliacoes_pendentes: [],
      fila_pedidos_erp: { pendentes: 0, entregues: 0, confirmados: 0, falhas: 0 },
    });
  }
  const resolvidos = perfis ?? [resolverPerfil(perfilDeFabrica(perfil), matriz)];
  const visao: VisaoShell<unknown> = {
    app: 'web',
    perfil,
    modulosAtivos: ['integracao'],
    navegacao: [],
    pagina: () => null,
    pode: (acao: string) => pode(resolvidos, acao),
    extensoes: () => [],
  };
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <ShellProvider visao={visao}>
        <ToastProvider>
          <EmpresaIntegracaoPage />
        </ToastProvider>
      </ShellProvider>
    </QueryClientProvider>,
  );
}

describe('página de Integração da empresa no BKO (T-0227 Fase 4 — paridade ERP ↔ FDV)', () => {
  it('registra empresa/integracao com acao monitor.ver (admin e analista) sem duplicar o monitor legado', () => {
    const paginas = moduloWeb.paginas ?? [];
    expect(paginas.find((p) => p.caminho === 'empresa/integracao')).toMatchObject({
      grupo: 'empresa',
      acao: 'monitor.ver',
      componente: EmpresaIntegracaoPage,
    });
    expect(paginas.find((p) => p.caminho === 'integracao')).toBeUndefined();
  });

  it('Simulação Enxuta v4: tela limpa e agnóstica (zero Macuxi ERP, zero OpenAPI, zero Guia PDF solto), tabela Modelo 1, selo só na exceção e Ações ▾', () => {
    const html = tela('admin');
    // 100% sem vínculo visual com Macuxi ERP
    expect(html).not.toContain('Macuxi ERP');
    expect(html).not.toContain('integracao.seletor-modo');
    expect(html).not.toContain('integracao.modo-api');
    expect(html).not.toContain('integracao.modo-erp');
    expect(html).not.toContain('integracao.aviso-hub-bloqueado');
    expect(html).not.toContain('ERP conectado');

    // Tabela Padrão Modelo 1 (7 colunas puras)
    expect(html).toContain('data-testid="integracao.tabela"');
    for (const col of ['Sistema', 'Tipo', 'Código', 'Chave', 'Último contato', 'Situação', 'Ações']) {
      expect(html).toContain(`>${col}<`);
    }
    expect(html).toContain('ERP Conector Matriz');
    expect(html).toContain('Conector local');
    expect(html).toContain('erp-conector-matriz');
    expect(html).toContain('mxf_live••••••••');
    expect(html).toContain('BI Comercial');
    expect(html).toContain('Somente leitura');
    // Selo vermelho só na exceção; linha ativa em texto limpo "Ativa"
    expect(html).toContain('situacao-ativa-texto">Ativa<');
    expect(html).toContain('selo-rest selo-perigo">Inativa<');
    expect(html).not.toContain('Sentido');

    // Coluna Ações: botão secundário Endpoints à vista + MenuAcoes (Ações ▾ com Trocar chave e Revogar, sem Editar redundante)
    expect(html).toContain('integracao.endpoints.erp-conector-matriz');
    expect(html).toContain('integracao.endpoints.bi-comercial');
    expect(html).toContain('integracao.acoes.erp-conector-matriz');
    expect(html).toContain('integracao.acoes.bi-comercial');
    expect(html).not.toContain('lista-integracoes-mobile');
    expect(html).not.toContain('integracao.cartao.');
    expect(html).not.toContain('integracao.editar.erp-conector-matriz');
    expect(html).not.toContain('integracao.trocar-chave.erp-conector-matriz');
    expect(html).not.toContain('integracao.revogar.erp-conector-matriz');

    // Barra inferior enxuta: apenas + Nova integração e Baixar Conector (zero OpenAPI, zero Guia PDF solto, zero Base REST solta)
    expect(html).toContain('class="rodape-pagina-fdv"');
    expect(html).toContain('data-barra-fixa=""');
    expect(html).toContain('integracao.nova-chave');
    expect(html).toContain('+ Nova integração');
    expect(html).toContain('integracao.abrir-baixar-conector');
    expect(html).toContain('Baixar Conector');
    expect(html).not.toContain('Documentação (OpenAPI 3.1)');
    expect(html).not.toContain('integracao.openapi');
    expect(html).not.toContain('Baixar o guia (PDF)');
    expect(html).not.toContain('Base REST:');

    // Entidades/monitor ficam dentro do modal Endpoints, nunca soltos na página principal do admin
    expect(html).not.toContain('empresa-integracao.monitor');
    expect(html).not.toContain('pagina-integracao-monitor-conteudo');
    expect(html).not.toContain('Monitor de sincronização');
    expect(html).not.toMatch(/Último sinal|Zerar dados|Escolher empresa/);
  });

  it('mantém visão única agnóstica mesmo quando a empresa tem modo legado em_virada_validacao ou consumidor_erp_rest no servidor', () => {
    for (const modo of [modoEmVirada, modoConsumidorErp]) {
      const html = tela('admin', { modo, conexaoErp: conexaoErpExemplo });
      expect(html).toContain('data-testid="integracao.tabela"');
      expect(html).not.toContain('Macuxi ERP');
      expect(html).not.toContain('integracao.bloco-virada');
      expect(html).not.toContain('integracao.painel-modo-erp');
    }
  });

  it('renderiza os modais Nova integração (16 recursos, sem Sentido), Endpoints unificado (com Nome do software editável, URL base + Copiar, Salvar, Baixar Guia da API (PDF) e Entidades), e Chave gerada', () => {
    const htmlNovaChave = renderToStaticMarkup(
      <ModalChaveApiFdv
        modo="criar"
        entidadesLivres={['filial', 'produto', 'cliente']}
        conteudoEntidades={<div data-testid="entidades-teste">Tabela entidades</div>}
        mensagemDoErro={mensagemDaIntegracao}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlNovaChave).toContain('Nova integração');
    expect(htmlNovaChave).toContain('Nome do software *');
    expect(htmlNovaChave).toContain('Código identificador *');
    expect(htmlNovaChave).toContain('Recursos e permissões (16 recursos)');
    expect(htmlNovaChave).not.toContain('/integracao/v1/enderecos');
    expect(htmlNovaChave).toContain('/integracao/v1/transportadoras');
    expect(htmlNovaChave).toContain('/integracao/v1/tabelas-escalonadas');
    expect(htmlNovaChave).toContain('/integracao/v1/rotas');
    expect(htmlNovaChave).not.toContain('Conector / ERP local');
    expect(htmlNovaChave).not.toContain('ERP Nuvem (REST)');
    expect(htmlNovaChave).not.toContain('BI somente leitura');
    expect(htmlNovaChave).not.toContain('integracao.preset-');
    expect(htmlNovaChave).not.toContain('atalhos-selecao');
    expect(htmlNovaChave).not.toContain('checked=""');
    expect(htmlNovaChave).not.toContain('Sentido');
    expect(htmlNovaChave).not.toContain('Envia os pedidos aprovados ao ERP');
    expect(htmlNovaChave).not.toContain('integracao.modal-chave-entidades');

    const htmlEndpoints = renderToStaticMarkup(
      <ModalChaveApiFdv
        modo="endpoints"
        conectorInicial={conectorAtivo}
        entidadesLivres={['filial', 'produto', 'cliente']}
        conteudoEntidades={<div data-testid="entidades-teste">Tabela entidades</div>}
        aoCopiarChave={() => undefined}
        mensagemDoErro={mensagemDaIntegracao}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlEndpoints).toContain('Endpoints · ERP Conector Matriz');
    expect(htmlEndpoints).toContain('Nome do software *');
    expect(htmlEndpoints).toContain('data-testid="integracao.modal-chave-nome"');
    expect(htmlEndpoints).toContain('value="ERP Conector Matriz"');
    expect(htmlEndpoints).not.toContain('data-testid="integracao.modal-chave-codigo"');
    expect(htmlEndpoints).toContain('URL base');
    expect(htmlEndpoints).toContain('https://api.macuxifdv.com.br/integracao/v1');
    expect(htmlEndpoints).toContain('integracao.endpoints-copiar-url');
    expect(htmlEndpoints).toContain('>Salvar<');
    expect(htmlEndpoints).not.toContain('Salvar permissões');
    expect(htmlEndpoints).toContain('Baixar Guia da API (PDF)');
    expect(htmlEndpoints).toContain('integracao.guia');
    expect(htmlEndpoints).toContain('integracao.copiar-chave.erp-conector-matriz');
    expect(htmlEndpoints).toContain('Copiar chave');
    expect(htmlEndpoints).toContain('Fechar');
    expect(htmlEndpoints).toContain('integracao.modal-chave-entidades');
    expect(htmlEndpoints).toContain('Entidades e cargas');
    expect(htmlEndpoints).toContain('data-testid="entidades-teste"');

    const htmlChaveGerada = renderToStaticMarkup(
      <ModalChaveGeradaFdv
        dados={{
          tipo: 'chave_criada',
          software: 'WinThor Matriz',
          codigo: 'winthor-matriz',
          chave: 'mxf_live_exemplo_unico_1234567890abcdef',
          escopos: ['produtos:ler', 'clientes:ler'],
        }}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlChaveGerada).toContain('Chave gerada — exibida uma única vez');
    expect(htmlChaveGerada).toContain('Copiar chave');
    expect(htmlChaveGerada).toContain('mxf_live_exemplo_unico_1234567890abcdef');
    expect(htmlChaveGerada).toContain('X-Macuxi-Conector-Id: winthor-matriz');

    // Eng 4: geração inicial de segredo webhook (sem rotacaoExpiraEm) NÃO menciona janela dupla 24 h
    const htmlWebhookInicial = renderToStaticMarkup(
      <ModalChaveGeradaFdv
        dados={{
          tipo: 'webhook_segredo',
          software: 'Macuxi ERP',
          codigo: 'macuxi-fdv-norte',
          chave: 'whsec_inicial_exemplo_1234567890',
          urlWebhook: '/integracao/v1/webhooks/macuxi-erp/norte-ap',
        }}
        fuso="America/Manaus"
        aoFechar={() => undefined}
      />,
    );
    expect(htmlWebhookInicial).toContain('Ele não será exibido novamente.');
    expect(htmlWebhookInicial).not.toContain('janela dupla');
    expect(htmlWebhookInicial).not.toContain('24 h');

    // Eng 4: rotação de segredo webhook (com rotacaoExpiraEm) exibe janela dupla 24 h e data/hora formatada no fuso
    const htmlWebhookRotacao = renderToStaticMarkup(
      <ModalChaveGeradaFdv
        dados={{
          tipo: 'webhook_segredo',
          software: 'Macuxi ERP',
          codigo: 'macuxi-fdv-norte',
          chave: 'whsec_rotacionado_exemplo_1234567890',
          urlWebhook: '/integracao/v1/webhooks/macuxi-erp/norte-ap',
          rotacaoExpiraEm: '2026-12-05T15:30:00.000Z',
        }}
        fuso="America/Manaus"
        aoFechar={() => undefined}
      />,
    );
    expect(htmlWebhookRotacao).toContain('janela dupla');
    expect(htmlWebhookRotacao).toContain('05/12/2026 11:30');

    const htmlModalErp = renderToStaticMarkup(
      <ModalConexaoErpFdv
        conexaoInicial={null}
        webhookUrlCaminho="/integracao/v1/webhooks/macuxi-erp/norte-ap"
        mensagemDoErro={mensagemDaIntegracao}
        aoSalvar={async () => undefined}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlModalErp).toContain('Configurar conexão com o Macuxi ERP');
    expect(htmlModalErp).toContain('type="password"');
    expect(htmlModalErp).toContain('A cada 15 min (padrão)');
    expect(htmlModalErp).toContain('https://api.macuxifdv.com.br/integracao/v1/webhooks/macuxi-erp/norte-ap');
    expect(htmlModalErp).toContain('integracao.erp-modal-copiar-webhook');

    // Eng 3: cadência personalizada fora de [15, 30, 60, 120, 240] entra no <select>
    const htmlModalErpCadenciaCustom = renderToStaticMarkup(
      <ModalConexaoErpFdv
        conexaoInicial={{ ...conexaoErpExemplo.conexao!, cadencia_delta_min: 45 }}
        webhookUrlCaminho="/integracao/v1/webhooks/macuxi-erp/norte-ap"
        mensagemDoErro={mensagemDaIntegracao}
        aoSalvar={async () => undefined}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlModalErpCadenciaCustom).toContain('A cada 45 min');
  });

  it('exibe resultado 200 e alerta claro de 403 ESCOPO_INSUFICIENTE no PainelConexaoErpFdv', () => {
    const html200 = renderToStaticMarkup(
      <PainelConexaoErpFdv
        modoInfo={modoConsumidorErp}
        conexao={conexaoErpExemplo.conexao}
        webhookUrlCaminho={conexaoErpExemplo.webhook_url ?? null}
        fuso="America/Manaus"
        resultadoTeste={{
          ok: true,
          status_http: 200,
          codigo_erro: null,
          mensagem: 'Conexão com o Macuxi ERP validada com sucesso.',
          latencia_ms: 102,
          testado_em: '2026-12-04T15:00:00.000Z',
          escopo_insuficiente: false,
        }}
        agindo={false}
        aoAbrirConfigurar={() => undefined}
        aoTestar={async () => undefined}
        aoRotacionarWebhook={async () => undefined}
        aoDesativar={async () => undefined}
        aoAlterarModo={async () => undefined}
      />,
    );
    expect(html200).toContain('integracao.erp-resultado-teste');
    expect(html200).toContain('Macuxi ERP respondeu 200 (102 ms).');

    const html403 = renderToStaticMarkup(
      <PainelConexaoErpFdv
        modoInfo={modoConsumidorErp}
        conexao={conexaoErpExemplo.conexao}
        webhookUrlCaminho={conexaoErpExemplo.webhook_url ?? null}
        fuso="America/Manaus"
        resultadoTeste={{
          ok: false,
          status_http: 403,
          codigo_erro: 'ESCOPO_INSUFICIENTE',
          mensagem: 'A chave não possui o escopo filiais:ler.',
          latencia_ms: 115,
          testado_em: '2026-12-04T15:01:00.000Z',
          escopo_insuficiente: true,
        }}
        agindo={false}
        aoAbrirConfigurar={() => undefined}
        aoTestar={async () => undefined}
        aoRotacionarWebhook={async () => undefined}
        aoDesativar={async () => undefined}
        aoAlterarModo={async () => undefined}
      />,
    );
    expect(html403).toContain('integracao.erp-alerta-escopo-insuficiente');
    expect(html403).toContain('403');
    expect(html403).toContain('ESCOPO_INSUFICIENTE');
    expect(html403).toContain('marque as permissões necessárias');
    expect(html403).not.toContain('preset');
  });

  it('respeita usePode (ADR 0073, R5, T-0236): analista vê só o monitor; com concessão explícita de conector.gerenciar vê controles (com monitor dentro do modal Endpoints, não solto); vendedor é recusado', () => {
    const analista = tela('analista');
    expect(analista).toContain('empresa-integracao.monitor');
    expect(analista).toContain('Monitor de sincronização');
    expect(analista).not.toContain('integracao.aba');
    expect(analista).not.toContain('requer acesso à integração');

    const comConcessao = tela('analista', {
      perfis: [{ codigo: 'analista-integracao', base: 'analista', permissoes: { 'conector.gerenciar': {}, 'monitor.ver': {} } }],
    });
    expect(comConcessao).toContain('integracao.aba');
    expect(comConcessao).not.toContain('empresa-integracao.monitor');

    const semPermissao = tela('vendedor');
    expect(semPermissao).toContain('requer acesso à integração');
    expect(semPermissao).not.toContain('integracao.aba');
    expect(semPermissao).not.toContain('empresa-integracao.monitor');
  });

  it('recusa usuário local que diverge da empresa da sessão', () => {
    const html = tela('admin', { tenantId: id });
    expect(html).toContain('requer acesso à integração');
    expect(html).not.toContain('integracao.aba');
    expect(html).not.toContain('empresa-integracao.monitor');
  });

  it('unifica o selo de situação e reutiliza errorMessage e PROXY_BASE nos downloads e caminhos públicos', () => {
    expect(situacaoDoConector({ tipo: 'nuvem', ativo: true, saude: 'sem_sinal' })).toEqual({ rotulo: 'Ativo', tom: 'success' });
    expect(situacaoDoConector({ tipo: 'nuvem', ativo: false, saude: 'ok' })).toEqual({ rotulo: 'Desativado', tom: 'neutral' });
    expect(situacaoDoConector({ tipo: 'conector', ativo: true, saude: 'ok' })).toEqual({ rotulo: 'Em dia', tom: 'success' });
    expect(situacaoDoConector({ tipo: 'conector', ativo: false, saude: 'ok' })).toEqual({ rotulo: 'Desativado', tom: 'neutral' });

    expect(mensagemDaIntegracao(new ApiRequestError(404, 'NAO_ENCONTRADO', 'Not found'))).toBe('Ainda não disponível neste servidor.');
    expect(mensagemDaIntegracao(new ApiRequestError(422, 'VALIDACAO', '{"erro":1}'))).toBe('Algo deu errado. Tente de novo.');
    expect(mensagemDaIntegracao(new ApiRequestError(409, 'topologia_conflitante', 'Base ocupada.'))).toBe('Base ocupada.');

    expect(PROXY_BASE).toBe('/api-proxy');
    expect(CAMINHO_OPENAPI_FDV).toBe(`${PROXY_BASE}/_publico/integracao/v1/openapi.json`);
    expect(CAMINHO_GUIA_PDF_FDV).toBe(`${PROXY_BASE}/_publico/integracao/v1/guia.pdf`);
    const baixar = renderToStaticMarkup(<ToastProvider><BaixarConectorEmpresa baixar={async () => { throw new Error('x'); }} /></ToastProvider>);
    expect(baixar).toContain('integracao.baixar-conector-gerar');
  });
});
