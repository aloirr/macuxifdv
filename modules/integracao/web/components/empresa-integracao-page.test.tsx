import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
import { CODIGO_CONECTOR_SEM_PACOTE, type ConectorResumo, type ConexaoErpRestResposta, type EmpresaModoResumo } from '../../contracts';
import { manifest } from '../../manifest';
import { moduloWeb } from '../index';
import { ControlesIntegracaoEmpresa } from './controles-integracao-empresa';
import {
  baixarGuiaConectorEmpresa,
  BotaoGuiaConectorEmpresa,
  EmpresaIntegracaoPage,
  resolverAcoesPlataformaIntegracao,
  resolverConteudoEntidadesIntegracao,
  resolverEscopoIntegracaoEmpresa,
  type EmpresaIntegracaoPageProps,
} from './empresa-integracao-page';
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
  webhook_url: '/integracao/v1/webhooks/erp/norte-ap',
  conexao: {
    id: '7b3e302a-b5ad-4b2c-9478-e6f33fd8c3aa',
    url_base: 'https://api.erp-cliente.com.br',
    conector_id: 'erp-principal',
    chave_api_prefixo: 'tok_erp_',
    chave_api_mascarada: 'tok_erp_••••••••',
    tem_chave_api: true,
    webhook_segredo_prefixo: 'whsec_ab',
    webhook_segredo_mascarado: 'whsec_ab••••••••',
    tem_webhook_segredo: true,
    webhook_rotacao_ativa: false,
    webhook_rotacao_expira_em: null,
    webhook_url: '/integracao/v1/webhooks/erp/norte-ap',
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
    conexaoErp = { conexao: null, webhook_url: '/integracao/v1/webhooks/erp/norte-ap' },
    staleTime = 60_000,
  }: {
    tenantId?: string;
    perfis?: readonly PerfilDaRequisicao[];
    conectores?: readonly ConectorResumo[];
    modo?: EmpresaModoResumo;
    conexaoErp?: ConexaoErpRestResposta;
    staleTime?: number;
  } = {},
) {
  vi.mocked(useSession).mockReturnValue({ status: 'authenticated', token, user: { id, tenant_id: tenantId, perfil } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });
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

describe('página de Integração da empresa no BKO (4 abas padrão e 100% agnóstica)', () => {
  it('registra empresa/integracao com acao monitor.ver (admin e analista) sem duplicar o monitor legado', () => {
    const paginas = moduloWeb.paginas ?? [];
    expect(paginas.find((p) => p.caminho === 'empresa/integracao')).toMatchObject({
      grupo: 'empresa',
      acao: 'monitor.ver',
      componente: EmpresaIntegracaoPage,
    });
    expect(paginas.find((p) => p.caminho === 'integracao')).toBeUndefined();
  });

  it('renderiza as 4 abas padrão (API do FDV, API do ERP, Conector local, Compatibilidade ERP legado), tabela Modelo 1, selo só na exceção e zero Macuxi ERP/maxPedido', () => {
    const html = tela('admin');
    // 100% agnóstico — zero menção a Macuxi ERP ou marca de concorrente
    expect(html).not.toMatch(/Macuxi ERP/i);
    expect(html).not.toMatch(/Plug-and-Play/i);
    expect(html.replace(/<[^>]+>/g, ' ')).not.toMatch(/maxpedido/i);
    expect(html).toContain('data-testid="integracao.abas-modo"');
    expect(html).toContain('API do FDV');
    expect(html).toContain('API do ERP');
    expect(html).toContain('Conector local');
    expect(html).toContain('Compatibilidade ERP legado');
    expect(html).toContain('2 integrações');
    expect(html).toContain('data-testid="integracao.aba-api"');
    expect(html).toContain('data-testid="integracao.aba-api-erp"');

    // Tabela Padrão Modelo 1 (7 colunas puras)
    expect(html).toContain('data-testid="integracao.tabela"');
    for (const col of ['Sistema', 'Tipo', 'Código', 'Chave', 'Último contato', 'Situação da chave', 'Ações']) {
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

    // Uma única entrada por linha, como no ERP. Os itens só aparecem ao abrir o menu.
    expect(html).not.toContain('integracao.endpoints.erp-conector-matriz');
    expect(html).not.toContain('integracao.endpoints.bi-comercial');
    expect(html).toContain('integracao.acoes.erp-conector-matriz');
    expect(html).toContain('integracao.acoes.bi-comercial');
    expect(html).not.toContain('lista-integracoes-mobile');
    expect(html).not.toContain('integracao.cartao.');
    expect(html).not.toContain('integracao.editar.erp-conector-matriz');
    expect(html).not.toContain('integracao.trocar-chave.erp-conector-matriz');
    expect(html).not.toContain('integracao.revogar.erp-conector-matriz');

    // Barra inferior na aba API do FDV (RodapeFixo): + Novo, Baixar Conector e Atualizar
    expect(html).toContain('data-testid="integracao.rodape-pagina"');
    expect(html).toContain('integracao.nova-chave');
    expect(html).toContain('+ Novo');
    expect(html).toContain('integracao.abrir-baixar-conector');
    expect(html).toContain('Baixar Conector');
    expect(html).toContain('data-testid="empresa-integracao.atualizar"');
    expect(html).toContain('>Atualizar<');
    expect(html.match(/Atualizar/g)).toHaveLength(1);
    expect(html).not.toContain('Documentação (OpenAPI 3.1)');
    expect(html).not.toContain('integracao.openapi');
    expect(html).not.toContain('Baixar o guia (PDF)');
    expect(html).not.toContain('Base REST:');

    // Entidades/monitor ficam dentro do modal Endpoints, nunca soltos na página principal do admin
    expect(html).not.toContain('empresa-integracao.monitor');
    expect(html).not.toContain('pagina-integracao-monitor-conteudo');
    expect(html).not.toContain('Monitor de sincronização');
    expect(html).not.toMatch(/Último sinal|Zerar dados|Escolher empresa/);

    // Durante fetch ativo, o botão Atualizar no RodapeFixo fica desabilitado com rótulo Atualizando…
    const htmlBuscando = tela('admin', { staleTime: 0 });
    expect(htmlBuscando).toContain('data-testid="empresa-integracao.atualizar"');
    expect(htmlBuscando).toContain('disabled=""');
    expect(htmlBuscando).toContain('>Atualizando…<');
  });

  it('aba API do ERP: religa PainelConexaoErpFdv 100% agnóstico, oculta rodapé + Nova integração e tem ZERO menção a Macuxi ERP', () => {
    const operacoesStub = {
      listar: vi.fn(async () => []),
      lerModo: vi.fn(async () => modoEmVirada),
      lerConexaoErp: vi.fn(async () => conexaoErpExemplo),
      salvarConexaoErp: vi.fn(),
      testarConexaoErp: vi.fn(),
      rotacionarWebhookErp: vi.fn(),
      desativarConexaoErp: vi.fn(),
      alterarModo: vi.fn(),
    } as never;

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['integracao', 'escopo-erp', 'conectores'], []);
    qc.setQueryData(['integracao', 'escopo-erp', 'modo'], modoEmVirada);
    qc.setQueryData(['integracao', 'escopo-erp', 'conexao-erp'], conexaoErpExemplo);

    const htmlConfigurada = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <ControlesIntegracaoEmpresa
            escopo="escopo-erp"
            operacoes={operacoesStub}
            monitor={{ escopo: 'escopo-erp' } as never}
            podeCopiar={false}
            aoCopiar={async () => ({ recusa: 'indisponivel' })}
            mensagemDoErro={mensagemDaIntegracao}
            abaInicial="api_erp"
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(htmlConfigurada).toContain('data-testid="integracao.painel-modo-erp"');
    expect(htmlConfigurada).toContain('Conexão com API do ERP');
    expect(htmlConfigurada).toContain('Concluir virada para API do ERP');
    expect(htmlConfigurada).toContain('https://api.erp-cliente.com.br');
    expect(htmlConfigurada).toContain('https://api.macuxifdv.com.br/integracao/v1/webhooks/erp/norte-ap');
    expect(htmlConfigurada).toContain('Testar conexão');
    expect(htmlConfigurada).toContain('Editar');
    expect(htmlConfigurada).toContain('Rotacionar segredo');
    expect(htmlConfigurada).toContain('Desativar conexão');
    // Oculta o rodapé + Novo na aba API do ERP
    expect(htmlConfigurada).not.toContain('data-testid="integracao.rodape-pagina"');
    expect(htmlConfigurada).not.toContain('data-testid="integracao.nova-chave"');
    expect(htmlConfigurada).not.toContain('+ Novo');
    // Zero menção a Macuxi ERP
    expect(htmlConfigurada).not.toMatch(/Macuxi ERP/i);

    // Estado vazio (sem conexão cadastrada ainda)
    const qcVazio = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qcVazio.setQueryData(['integracao', 'escopo-erp-vazio', 'conectores'], []);
    qcVazio.setQueryData(['integracao', 'escopo-erp-vazio', 'modo'], modoHubProprio);
    qcVazio.setQueryData(['integracao', 'escopo-erp-vazio', 'conexao-erp'], {
      conexao: null,
      webhook_url: '/integracao/v1/webhooks/erp/norte-ap',
    });

    const htmlVazio = renderToStaticMarkup(
      <QueryClientProvider client={qcVazio}>
        <ToastProvider>
          <ControlesIntegracaoEmpresa
            escopo="escopo-erp-vazio"
            operacoes={operacoesStub}
            monitor={{ escopo: 'escopo-erp-vazio' } as never}
            podeCopiar={false}
            aoCopiar={async () => ({ recusa: 'indisponivel' })}
            mensagemDoErro={mensagemDaIntegracao}
            abaInicial="api_erp"
          />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(htmlVazio).toContain('Configurar conexão');
    expect(htmlVazio).toContain('https://api.macuxifdv.com.br/integracao/v1/webhooks/erp/norte-ap');
    expect(htmlVazio).not.toContain('data-testid="integracao.nova-chave"');
    expect(htmlVazio).not.toMatch(/Macuxi ERP/i);
  });

  it('renderiza os modais Nova integração, Endpoints, Chave gerada e Configurar conexão com API do ERP (100% agnósticos)', () => {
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
    expect(htmlNovaChave).toContain('Recursos e permissões (15 recursos)');
    expect(htmlNovaChave).not.toContain('/integracao/v1/enderecos');
    expect(htmlNovaChave).not.toContain('/integracao/v1/catalogo');
    expect(htmlNovaChave).toContain('/integracao/v1/transportadoras');
    expect(htmlNovaChave).toContain('/integracao/v1/tabelas-escalonadas');
    expect(htmlNovaChave).toContain('/integracao/v1/rotas');
    expect(htmlNovaChave).not.toContain('integracao.preset-');
    expect(htmlNovaChave).not.toContain('checked=""');
    expect(htmlNovaChave).not.toContain('Sentido');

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
    expect(htmlEndpoints).toContain('Baixar Guia da API (PDF)');
    expect(htmlEndpoints).toContain('Entidades e cargas');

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

    // Geração inicial de segredo webhook (sem rotacaoExpiraEm) NÃO menciona janela dupla 24 h nem Macuxi ERP
    const htmlWebhookInicial = renderToStaticMarkup(
      <ModalChaveGeradaFdv
        dados={{
          tipo: 'webhook_segredo',
          software: 'API do ERP',
          codigo: 'erp-principal',
          chave: 'whsec_inicial_exemplo_1234567890',
          urlWebhook: '/integracao/v1/webhooks/erp/norte-ap',
        }}
        fuso="America/Manaus"
        aoFechar={() => undefined}
      />,
    );
    expect(htmlWebhookInicial).toContain('Ele não será exibido novamente.');
    expect(htmlWebhookInicial).not.toContain('janela dupla');
    expect(htmlWebhookInicial).not.toContain('24 h');
    expect(htmlWebhookInicial).not.toMatch(/Macuxi ERP/i);

    // Rotação de segredo webhook (com rotacaoExpiraEm) exibe janela dupla 24 h e data/hora formatada no fuso
    const htmlWebhookRotacao = renderToStaticMarkup(
      <ModalChaveGeradaFdv
        dados={{
          tipo: 'webhook_segredo',
          software: 'API do ERP',
          codigo: 'erp-principal',
          chave: 'whsec_rotacionado_exemplo_1234567890',
          urlWebhook: '/integracao/v1/webhooks/erp/norte-ap',
          rotacaoExpiraEm: '2026-12-05T15:30:00.000Z',
        }}
        fuso="America/Manaus"
        aoFechar={() => undefined}
      />,
    );
    expect(htmlWebhookRotacao).toContain('janela dupla');
    expect(htmlWebhookRotacao).toContain('05/12/2026 11:30');
    expect(htmlWebhookRotacao).not.toMatch(/Macuxi ERP/i);

    // Modal Configurar conexão com API do ERP (criação): inicia URL vazia, sem seletor Produção/Homologação, sem mk_live_, sem Macuxi ERP
    const htmlModalErp = renderToStaticMarkup(
      <ModalConexaoErpFdv
        conexaoInicial={null}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        mensagemDoErro={mensagemDaIntegracao}
        aoSalvar={async () => undefined}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlModalErp).toContain('Configurar conexão com API do ERP');
    expect(htmlModalErp).toContain('URL base da API do ERP *');
    expect(htmlModalErp).toContain('placeholder="Ex.: https://api.seudominio.com.br"');
    expect(htmlModalErp).toContain('Identificador da integração *');
    expect(htmlModalErp).toContain('placeholder="Ex.: erp-principal"');
    expect(htmlModalErp).toContain('Chave / Token de API do ERP *');
    expect(htmlModalErp).toContain('type="password"');
    expect(htmlModalErp).toContain('A cada 15 min (padrão)');
    expect(htmlModalErp).toContain('https://api.macuxifdv.com.br/integracao/v1/webhooks/erp/norte-ap');
    expect(htmlModalErp).toContain('integracao.erp-modal-copiar-webhook');
    expect(htmlModalErp).toContain('Segredo de assinatura HMAC</span>');
    expect(htmlModalErp).not.toContain('(opcional)');
    expect(htmlModalErp).not.toContain('integracao.erp-ambiente');
    expect(htmlModalErp).not.toContain('erp.macuxifdv.com.br');
    expect(htmlModalErp).not.toContain('mk_live_');
    expect(htmlModalErp).not.toMatch(/Macuxi ERP/i);

    // Cadência personalizada fora de [15, 30, 60, 120, 240] entra no <select>
    const htmlModalErpCadenciaCustom = renderToStaticMarkup(
      <ModalConexaoErpFdv
        conexaoInicial={{ ...conexaoErpExemplo.conexao!, cadencia_delta_min: 45 }}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        mensagemDoErro={mensagemDaIntegracao}
        aoSalvar={async () => undefined}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlModalErpCadenciaCustom).toContain('A cada 45 min');
    expect(htmlModalErpCadenciaCustom).not.toMatch(/Macuxi ERP/i);
  });

  it('exibe resultado 200 e alerta claro de 403 ESCOPO_INSUFICIENTE no PainelConexaoErpFdv sem mencionar Macuxi ERP', () => {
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
          mensagem: 'Conexão com a API do ERP validada com sucesso.',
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
    expect(html200).toContain('API do ERP respondeu 200 (102 ms).');
    expect(html200).not.toMatch(/Macuxi ERP/i);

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
    expect(html403).toContain('escopos necessários');
    expect(html403).not.toContain('preset');
    expect(html403).not.toMatch(/Macuxi ERP/i);
  });

  it('respeita usePode (ADR 0073, R5, T-0236): analista vê só o monitor; com concessão explícita de conector.gerenciar vê controles (com monitor dentro do modal Endpoints, não solto); vendedor é recusado', () => {
    const analista = tela('analista');
    expect(analista).toContain('empresa-integracao.monitor');
    expect(analista).toContain('Monitor de sincronização');
    expect(analista).toContain('data-testid="empresa-integracao.rodape"');
    expect(analista).toContain('data-testid="empresa-integracao.atualizar"');
    expect(analista).toContain('>Atualizar<');
    expect(analista.match(/Atualizar/g)).toHaveLength(1);
    expect(analista).not.toContain('secao-monitor-origem-fdv');
    const idxRodapeAnalista = analista.indexOf('data-testid="empresa-integracao.rodape"');
    const antesRodapeAnalista = analista.slice(0, analista.lastIndexOf('<footer', idxRodapeAnalista));
    expect(antesRodapeAnalista).not.toContain('Atualizar');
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

  it('modo super_admin (Fase FDV-2C): opera sem sessão JWT do BKO, identifica empresa via props ou serviço da empresa e recusa sem tenant', () => {
    const renderizarSuperAdmin = (
      props: EmpresaIntegracaoPageProps,
      {
        perfilShell = 'vendedor',
        empresaDadosCache,
      }: {
        perfilShell?: Perfil;
        empresaDadosCache?: { razao_social: string; codigo: string; fuso: string };
      } = {},
    ) => {
      vi.mocked(useSession).mockReturnValue({ status: 'anonymous', token: null, user: null });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
      const escopoEsperado = props.escopo ?? (props.tenantId ? `portal:${props.tenantId}` : null);
      if (escopoEsperado) {
        qc.setQueryData(['integracao', escopoEsperado, 'conectores'], [conectorAtivo]);
        qc.setQueryData(['integracao', escopoEsperado, 'modo'], modoHubProprio);
        qc.setQueryData(['integracao', escopoEsperado, 'conexao-erp'], {
          conexao: null,
          webhook_url: '/integracao/v1/webhooks/erp/am2290',
        });
        if (empresaDadosCache) {
          qc.setQueryData(['integracao', escopoEsperado, 'empresa-dados'], empresaDadosCache);
        }
      }
      const resolvidos = [resolverPerfil(perfilDeFabrica(perfilShell), matriz)];
      const visao: VisaoShell<unknown> = {
        app: 'web',
        perfil: perfilShell,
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
              <EmpresaIntegracaoPage {...props} />
            </ToastProvider>
          </ShellProvider>
        </QueryClientProvider>,
      );
    };

    // 1. Com empresaNome e empresaCodigo via props (useSession anônimo e perfil do shell sem conector.gerenciar)
    const htmlComProps = renderizarSuperAdmin({
      superAdmin: true,
      tenantId: tenant,
      empresaNome: 'Mercantil Rio Branco Ltda',
      empresaCodigo: 'AM2290',
      fuso: 'America/Manaus',
    });
    expect(htmlComProps).not.toContain('requer acesso à integração');
    expect(htmlComProps).toContain('data-testid="integracao.aba"');
    expect(htmlComProps).toContain('data-testid="integracao.tabela"');
    expect(htmlComProps).toContain('ERP Conector Matriz');
    expect(htmlComProps).toContain('data-testid="integracao.contexto-empresa"');
    expect(htmlComProps).toContain('Mercantil Rio Branco Ltda');
    expect(htmlComProps).toContain('AM2290');

    // 2. Sem empresaNome/empresaCodigo nas props: lê do serviço da empresa (`GET /v1/core/empresa/dados`)
    const htmlDoServico = renderizarSuperAdmin(
      { superAdmin: true, tenantId: tenant },
      { empresaDadosCache: { razao_social: 'Distribuidora Norte Ltda', codigo: 'RR1040', fuso: 'America/Boa_Vista' } },
    );
    expect(htmlDoServico).toContain('data-testid="integracao.contexto-empresa"');
    expect(htmlDoServico).toContain('Distribuidora Norte Ltda');
    expect(htmlDoServico).toContain('RR1040');

    // 3. Sem tenantId, sem escopo e sem sessão BKO: recusa com segurança
    const htmlSemTenant = renderizarSuperAdmin({ superAdmin: true });
    expect(htmlSemTenant).toContain('requer acesso à integração');
    expect(htmlSemTenant).not.toContain('data-testid="integracao.aba"');

    // 4. Resolução de escopo isola BKO de plataforma e aceita escopo explícito
    expect(
      resolverEscopoIntegracaoEmpresa({
        ehSuperAdmin: true,
        tenantId: tenant,
        statusSessao: 'anonymous',
        usuario: null,
        token: null,
      }),
    ).toBe(`portal:${tenant}`);
    expect(
      resolverEscopoIntegracaoEmpresa({
        ehSuperAdmin: true,
        escopoProp: 'portal:custom',
        tenantId: tenant,
        statusSessao: 'anonymous',
        usuario: null,
        token: null,
      }),
    ).toBe('portal:custom');
    expect(
      resolverEscopoIntegracaoEmpresa({
        ehSuperAdmin: false,
        tenantId: tenant,
        statusSessao: 'anonymous',
        usuario: null,
        token: null,
      }),
    ).toBeNull();
  });

  it('slots opcionais de plataforma (slotAcoesPlataforma e slotAbaDadosPlataforma): renderizam apenas para super_admin e ficam ausentes para usuário comum do BKO', () => {
    const botaoZerarPlataforma = (
      <button type="button" data-testid="plataforma.zerar-dados">
        Zerar dados
      </button>
    );
    const abaDadosPlataforma = (
      <div data-testid="plataforma.aba-dados">
        <span>Dados por entidade</span>
        <button type="button">Zerar dados</button>
      </div>
    );

    // 1. Modo super_admin: slotAcoesPlataforma entra no rodapé fixo; slotAbaDadosPlataforma NÃO vaza solto na página
    vi.mocked(useSession).mockReturnValue({ status: 'anonymous', token: null, user: null });
    const qcSuper = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    const escopoSuper = `portal:${tenant}`;
    qcSuper.setQueryData(['integracao', escopoSuper, 'conectores'], [conectorAtivo]);
    qcSuper.setQueryData(['integracao', escopoSuper, 'modo'], modoHubProprio);
    qcSuper.setQueryData(['integracao', escopoSuper, 'conexao-erp'], {
      conexao: null,
      webhook_url: '/integracao/v1/webhooks/erp/am2290',
    });

    const visaoAdmin: VisaoShell<unknown> = {
      app: 'web',
      perfil: 'admin',
      modulosAtivos: ['integracao'],
      navegacao: [],
      pagina: () => null,
      pode: (acao: string) => pode([resolverPerfil(perfilDeFabrica('admin'), matriz)], acao),
      extensoes: () => [],
    };

    const htmlSuper = renderToStaticMarkup(
      <QueryClientProvider client={qcSuper}>
        <ShellProvider visao={visaoAdmin}>
          <ToastProvider>
            <EmpresaIntegracaoPage
              superAdmin
              tenantId={tenant}
              empresaNome="Mercantil Rio Branco Ltda"
              empresaCodigo="AM2290"
              slotAcoesPlataforma={botaoZerarPlataforma}
              slotAbaDadosPlataforma={abaDadosPlataforma}
            />
          </ToastProvider>
        </ShellProvider>
      </QueryClientProvider>,
    );

    const idxRodapeSuper = htmlSuper.indexOf('data-testid="integracao.rodape-pagina"');
    expect(idxRodapeSuper).toBeGreaterThan(-1);
    expect(htmlSuper.slice(idxRodapeSuper)).toContain('data-testid="plataforma.zerar-dados"');
    expect(htmlSuper.slice(0, idxRodapeSuper)).not.toContain('data-testid="plataforma.zerar-dados"');
    // Entidades de plataforma nunca ficam soltas na página principal (vão dentro do modal Endpoints)
    expect(htmlSuper).not.toContain('data-testid="plataforma.aba-dados"');

    // Na aba API do ERP também preserva slotAcoesPlataforma no rodapé fixo do super_admin
    const htmlSuperErp = renderToStaticMarkup(
      <QueryClientProvider client={qcSuper}>
        <ShellProvider visao={visaoAdmin}>
          <ToastProvider>
            <EmpresaIntegracaoPage
              superAdmin
              tenantId={tenant}
              empresaNome="Mercantil Rio Branco Ltda"
              empresaCodigo="AM2290"
              abaInicial="api_erp"
              slotAcoesPlataforma={botaoZerarPlataforma}
            />
          </ToastProvider>
        </ShellProvider>
      </QueryClientProvider>,
    );
    expect(htmlSuperErp).toContain('data-testid="empresa-integracao.rodape"');
    expect(htmlSuperErp).toContain('data-testid="plataforma.zerar-dados"');

    // Dentro do modal Endpoints do super_admin, resolverConteudoEntidadesIntegracao injeta slotAbaDadosPlataforma
    const monitorFallback = <div data-testid="monitor-bko">Monitor BKO</div>;
    const conteudoSuper = resolverConteudoEntidadesIntegracao({
      ehSuperAdmin: true,
      slotAbaDadosPlataforma: abaDadosPlataforma,
      secaoMonitor: monitorFallback,
    });
    const htmlModalEndpointsSuper = renderToStaticMarkup(
      <ModalChaveApiFdv
        modo="endpoints"
        conectorInicial={conectorAtivo}
        entidadesLivres={['filial', 'produto', 'cliente']}
        conteudoEntidades={conteudoSuper}
        mensagemDoErro={mensagemDaIntegracao}
        aoFechar={() => undefined}
      />,
    );
    expect(htmlModalEndpointsSuper).toContain('data-testid="integracao.modal-chave-entidades"');
    expect(htmlModalEndpointsSuper).toContain('data-testid="plataforma.aba-dados"');
    expect(htmlModalEndpointsSuper).toContain('Zerar dados');
    expect(htmlModalEndpointsSuper).not.toContain('data-testid="monitor-bko"');

    // 2. Usuário comum do BKO (admin e analista): mesmo se os slots forem passados, nunca renderizam
    vi.mocked(useSession).mockReturnValue({ status: 'authenticated', token, user: { id, tenant_id: tenant, perfil: 'admin' } });
    const qcBko = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    const escopoBko = escopoDaEmpresa({ id }, token)!;
    qcBko.setQueryData(['integracao', escopoBko, 'conectores'], [conectorAtivo]);
    qcBko.setQueryData(['integracao', escopoBko, 'modo'], modoHubProprio);
    qcBko.setQueryData(['integracao', escopoBko, 'conexao-erp'], {
      conexao: null,
      webhook_url: '/integracao/v1/webhooks/erp/norte-ap',
    });

    const htmlBkoComum = renderToStaticMarkup(
      <QueryClientProvider client={qcBko}>
        <ShellProvider visao={visaoAdmin}>
          <ToastProvider>
            <EmpresaIntegracaoPage
              slotAcoesPlataforma={botaoZerarPlataforma}
              slotAbaDadosPlataforma={abaDadosPlataforma}
            />
          </ToastProvider>
        </ShellProvider>
      </QueryClientProvider>,
    );
    expect(htmlBkoComum).toContain('data-testid="integracao.rodape-pagina"');
    expect(htmlBkoComum).not.toContain('data-testid="plataforma.zerar-dados"');
    expect(htmlBkoComum).not.toContain('Zerar dados');
    expect(htmlBkoComum).not.toContain('data-testid="plataforma.aba-dados"');

    expect(
      resolverAcoesPlataformaIntegracao({ ehSuperAdmin: false, slotAcoesPlataforma: botaoZerarPlataforma }),
    ).toBeUndefined();
    expect(
      resolverConteudoEntidadesIntegracao({
        ehSuperAdmin: false,
        slotAbaDadosPlataforma: abaDadosPlataforma,
        secaoMonitor: monitorFallback,
      }),
    ).toBe(monitorFallback);
  });

  it('botão Guia do Conector (PDF) funciona tanto no BKO quanto para super_admin (com link presign, sem pacote 404/503 e propagando 429)', async () => {
    const htmlBotao = renderToStaticMarkup(
      <ToastProvider>
        <BotaoGuiaConectorEmpresa
          operacoes={{ baixarConector: vi.fn() }}
          fuso="America/Manaus"
          mensagemDoErro={mensagemDaIntegracao}
        />
      </ToastProvider>,
    );
    expect(htmlBotao).toContain('data-testid="integracao.guia-conector"');
    expect(htmlBotao).toContain('Baixar Guia do Conector (PDF)');

    // Com link temporário real retornado pela API (BKO ou super_admin)
    const baixados: Array<{ nome: string; bytes: Uint8Array }> = [];
    const aoBaixar = (blob: Blob, nome: string) => {
      void blob.arrayBuffer().then((buf) => baixados.push({ nome, bytes: new Uint8Array(buf) }));
    };
    const rComLink = await baixarGuiaConectorEmpresa(
      {
        baixarConector: async () => ({
          url: 'https://downloads.macuxifdv.com.br/conector/macuxi-conector-1.4.0.zip?sig=ok',
          expira_em: '2026-12-07T15:00:00.000Z',
          arquivo: 'macuxi-conector-1.4.0.zip',
          tamanho_bytes: 12_345_678,
          sha256: 'a'.repeat(64),
        }),
      },
      'America/Manaus',
      aoBaixar,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(rComLink).toEqual({ comLink: true });
    expect(baixados[0]?.nome).toBe('macuxi-guia-conector-v1.pdf');
    expect(new TextDecoder().decode(baixados[0]?.bytes.slice(0, 8))).toBe('%PDF-1.4');

    // Sem pacote publicado (404 CONECTOR_SEM_PACOTE ou 503): ainda entrega o PDF do guia sem erro
    let nomeSemPacote = '';
    const rSemPacote = await baixarGuiaConectorEmpresa(
      {
        baixarConector: async () => {
          throw new ApiRequestError(404, CODIGO_CONECTOR_SEM_PACOTE, 'Pacote indisponível.');
        },
      },
      'America/Manaus',
      (_blob, nome) => {
        nomeSemPacote = nome;
      },
    );
    expect(rSemPacote).toEqual({ comLink: false });
    expect(nomeSemPacote).toBe('macuxi-guia-conector-v1.pdf');

    // Limite de requisições (429): propaga o erro para a tela avisar o operador
    await expect(
      baixarGuiaConectorEmpresa(
        {
          baixarConector: async () => {
            throw new ApiRequestError(429, 'LIMITE', 'Muitas tentativas.');
          },
        },
        'America/Manaus',
        () => undefined,
      ),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('CICLO-02/03: PainelConexaoErpFdv separa Transporte HTTP vs Aplicação dos dados e exibe registros afetados sem botões fora do rodapé', () => {
    const htmlComRejeicoes = renderToStaticMarkup(
      <PainelConexaoErpFdv
        modoInfo={modoConsumidorErp}
        conexao={{
          ...conexaoErpExemplo.conexao!,
          ultimo_status: 'transporte_ok_com_rejeicoes',
          transporte_http: {
            status: 'ok',
            recursos_com_falha: 0,
            tentativas_falha_total: 0,
            ultimo_erro_codigo: null,
          },
          aplicacao_dados: {
            status: 'com_rejeicoes',
            lotes_com_erro: 3,
            linhas_rejeitadas: 3,
            registros_afetados: [
              {
                entidade: 'filial',
                external_id: 'FIL-CONFLITO',
                campo: 'codigo',
                codigo: 'regra_invalida',
                mensagem: "Filial 'FIL-CONFLITO' recusada: o código '0002' já pertence a outra filial.",
                ocorrido_em: '2026-12-07T15:00:00.000Z',
              },
              {
                entidade: 'vendedor',
                external_id: 'VEN-01',
                campo: 'filial_external_id',
                codigo: 'referencia_ausente',
                mensagem: 'Filial FIL-CONFLITO não encontrada.',
                ocorrido_em: '2026-12-07T15:00:01.000Z',
              },
              {
                entidade: 'cliente',
                external_id: 'CLI-01',
                campo: 'filial_external_id',
                codigo: 'referencia_ausente',
                mensagem: 'Filial FIL-CONFLITO não encontrada.',
                ocorrido_em: '2026-12-07T15:00:02.000Z',
              },
            ],
          },
        }}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        fuso="America/Manaus"
        resultadoTeste={null}
        agindo={false}
        aoAbrirConfigurar={() => undefined}
        aoTestar={async () => undefined}
        aoRotacionarWebhook={async () => undefined}
        aoDesativar={async () => undefined}
        aoAlterarModo={async () => undefined}
      />,
    );

    expect(htmlComRejeicoes).toContain('Transporte HTTP');
    expect(htmlComRejeicoes).toContain('data-testid="integracao.erp-transporte-http">Ok (0 falhas HTTP)<');
    expect(htmlComRejeicoes).toContain('Aplicação dos dados');
    expect(htmlComRejeicoes).toContain('data-testid="integracao.erp-aplicacao-dados">3 lote(s) · 3 linha(s) rejeitada(s)<');
    expect(htmlComRejeicoes).toContain('Transporte ok (com rejeições)');
    expect(htmlComRejeicoes).toContain('data-testid="integracao.erp-registros-afetados"');
    expect(htmlComRejeicoes).toContain('FIL-CONFLITO');
    expect(htmlComRejeicoes).toContain('VEN-01');
    expect(htmlComRejeicoes).toContain('CLI-01');
    expect(htmlComRejeicoes).toContain('filial_external_id');
    expect(htmlComRejeicoes).not.toMatch(/Macuxi ERP/i);

    const htmlLimpo = renderToStaticMarkup(
      <PainelConexaoErpFdv
        modoInfo={modoConsumidorErp}
        conexao={{
          ...conexaoErpExemplo.conexao!,
          ultimo_status: 'ok',
          transporte_http: {
            status: 'ok',
            recursos_com_falha: 0,
            tentativas_falha_total: 0,
            ultimo_erro_codigo: null,
          },
          aplicacao_dados: {
            status: 'ok',
            lotes_com_erro: 0,
            linhas_rejeitadas: 0,
            registros_afetados: [],
          },
        }}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        fuso="America/Manaus"
        resultadoTeste={null}
        agindo={false}
        aoAbrirConfigurar={() => undefined}
        aoTestar={async () => undefined}
        aoRotacionarWebhook={async () => undefined}
        aoDesativar={async () => undefined}
        aoAlterarModo={async () => undefined}
      />,
    );
    expect(htmlLimpo).toContain('Ok (0 falhas HTTP)');
    expect(htmlLimpo).toContain('Sem rejeições');
    expect(htmlLimpo).not.toContain('data-testid="integracao.erp-registros-afetados"');

    const htmlFalhaHttp = renderToStaticMarkup(
      <PainelConexaoErpFdv
        modoInfo={modoConsumidorErp}
        conexao={{
          ...conexaoErpExemplo.conexao!,
          transporte_http: {
            status: 'com_falha',
            recursos_com_falha: 2,
            tentativas_falha_total: 5,
            ultimo_erro_codigo: 'SERVICO_INDISPONIVEL',
          },
          aplicacao_dados: {
            status: 'sem_lotes',
            lotes_com_erro: 0,
            linhas_rejeitadas: 0,
            registros_afetados: [],
          },
        }}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        fuso="America/Manaus"
        resultadoTeste={null}
        agindo={false}
        aoAbrirConfigurar={() => undefined}
        aoTestar={async () => undefined}
        aoRotacionarWebhook={async () => undefined}
        aoDesativar={async () => undefined}
        aoAlterarModo={async () => undefined}
      />,
    );
    expect(htmlFalhaHttp).toContain('2 recurso(s) com falha HTTP · SERVICO_INDISPONIVEL');
    expect(htmlFalhaHttp).toContain('Sem lotes aplicados');
  });

  it('define todas as larguras .col-rest-* usadas nos modais de API (incluindo .col-rest-8 da URL HTTPS do ERP e colapso mobile)', () => {
    const css = readFileSync(join(__dirname, 'integracoes-rest.css'), 'utf8');
    const htmlConexao = renderToStaticMarkup(
      <ModalConexaoErpFdv
        conexaoInicial={conexaoErpExemplo.conexao}
        webhookUrlCaminho="/integracao/v1/webhooks/erp/norte-ap"
        aoFechar={() => undefined}
        aoSalvar={async () => undefined}
      />,
    );
    expect(htmlConexao).toContain('col-rest-8');
    expect(htmlConexao).toContain('col-rest-4');
    expect(htmlConexao).toContain('col-rest-12');
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      expect(css).toMatch(new RegExp(`\\.col-rest-${n}\\s*\\{\\s*grid-column:\\s*span ${n};`));
    }
    expect(css).toMatch(/\.campo-rest input\.mono-rest\s*\{[^}]*font-family:\s*var\(--mx-fonte-codigo\);[^}]*font-size:\s*var\(--mx-tamanho-pequeno\);/s);
  });
});


