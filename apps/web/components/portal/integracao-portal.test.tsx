/**
 * T-0236: Superadmin `Empresa › Integração` em paridade 1:1 com o Macuxi ERP:
 * - Integração da empresa com busca, filtro, dados da chave e menu da linha.
 * - Acesso único a Endpoints. As entidades ficam dentro do modal.
 * - Adaptador `servicoIntegracaoDoPortal` e `copiarChaveNoPortal` encaminham chamadas com `tenant` e mapeiam erros.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ConectorResumo } from '@macuxi/integracao/contracts';
import type { VisaoShell } from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { MenuAcoes, ToastProvider } from '@macuxi/ui/web';

import { SHELL_WEB } from '@/lib/modulos';
import { ErroPortal } from '@/lib/portal-api';
import {
  copiarChaveNoPortal,
  mensagemErroIntegracaoPortal,
  servicoIntegracaoDoPortal,
} from '@/lib/portal-integracao-servico';
import { escopoDoPortal } from '@/lib/portal-monitor';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const EMPRESA = {
  id: TENANT,
  codigo: 'AM2290',
  razao_social: 'Mercantil Rio Branco Ltda',
  fuso: 'America/Manaus',
};
const VISAO_SUPER_ADMIN = SHELL_WEB.montar({
  perfil: 'admin',
  modulosAtivos: ['core', 'integracao'],
  menuParametros: true,
}) as VisaoShell<unknown>;

// Mantém a renderização real e observa também as ações que só aparecem quando o menu abre.
vi.mock('@macuxi/ui/web', async (original) => {
  const ui = await original<typeof import('@macuxi/ui/web')>();
  return { ...ui, MenuAcoes: vi.fn(ui.MenuAcoes) };
});
vi.mock('@/lib/session', () => ({
  useSessao: () => ({ status: 'anonymous', token: null, user: null }),
}));
vi.mock('@/components/portal/base', () => ({
  useSessaoPortal: () => ({
    tipo: 'super_admin' as const,
    token: 't'.repeat(40),
    expira_em: '2099-01-01T00:00:00.000Z',
    sessao_expira_em: '2099-01-01T08:00:00.000Z',
    empresa: null,
    empresas: [],
  }),
}));
vi.mock('@/components/portal/seletor-empresa', () => ({
  useEmpresaDoPortal: () => ({
    empresas: { isPending: false, isError: false, data: [EMPRESA], refetch: vi.fn() },
    empresa: EMPRESA,
    timeMacuxi: true,
  }),
}));

const { EmpresaIntegracaoUnificada } = await import('../empresa-unificada');

const CONECTOR_ATIVO: ConectorResumo = {
  id: '2f295d62-9756-4849-8383-10283344a001',
  conector_id: 'erp-matriz',
  nome: 'ERP Matriz',
  tipo: 'conector',
  ativo: true,
  recebe_pedidos: true,
  aceita_cancelamento: false,
  entidades: ['filial', 'produto', 'cliente'],
  ips_permitidos: [],
  versao_conector: '1.4.0',
  situacao_versao: 'em_dia',
  ultimo_sinal_em: '2026-12-04T10:18:00.000Z',
  saude: 'ok',
  chave: {
    prefixo: 'mxf_live',
    nome: 'ERP Matriz',
    escopos: ['filiais:ler', 'produtos:ler', 'clientes:ler'],
    criada_em: '2026-12-01T10:00:00.000Z',
    anterior_prefixo: null,
    anterior_valida_ate: null,
    expira_em: null,
  },
  chave_copiavel: true,
  criado_em: '2026-12-01T10:00:00.000Z',
};

describe('EmpresaIntegracaoUnificada (Superadmin na tela canônica do BKO)', () => {
  it('renderiza EmpresaIntegracaoPage com ControlesIntegracaoEmpresa, busca, filtro e rodapé — e ZERO AbaDados solta embaixo na página', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const escopo = escopoDoPortal(TENANT);
    qc.setQueryData(['integracao', escopo, 'conectores'], [CONECTOR_ATIVO]);
    qc.setQueryData(['integracao', escopo, 'modo'], {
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
    });
    qc.setQueryData(['integracao', escopo, 'conexao-erp'], {
      conexao: null,
      webhook_url: '/integracao/v1/webhooks/erp/am2290',
    });

    vi.mocked(MenuAcoes).mockClear();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ShellProvider visao={VISAO_SUPER_ADMIN}>
          <ToastProvider>
            <EmpresaIntegracaoUnificada />
          </ToastProvider>
        </ShellProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="integracao.aba"');
    expect(html).toContain('data-testid="integracao.busca"');
    expect(html).toContain('data-testid="integracao.filtro-situacao"');
    expect(html).toContain('data-testid="integracao.tabela"');
    expect(html).toContain('ERP Matriz');
    expect(html).toContain('Conector local');
    expect(html).toContain('erp-matriz');
    expect(html).toContain('mxf_live••••••••');
    expect(html).toContain('situacao-ativa-texto">Ativa<');
    expect(html).toContain('data-testid="integracao.contexto-empresa"');
    expect(html).toContain('Mercantil Rio Branco Ltda');
    expect(html).toContain('AM2290');
    const menus = vi.mocked(MenuAcoes).mock.calls.filter(([props]) => props.testId === 'integracao.acoes.erp-matriz');
    expect(menus).toHaveLength(1);
    const acoes = menus[0]![0].acoes;
    const endpoints = acoes.filter((acao) => acao.id === 'endpoints');
    const diretos = html.match(/data-testid="integracao\.endpoints\.erp-matriz"/g) ?? [];
    expect(diretos.length + endpoints.length).toBe(1);
    if (endpoints.length) {
      expect(endpoints[0]).toMatchObject({ rotulo: 'Endpoints', desligada: false, aoEscolher: expect.any(Function) });
      expect(acoes.filter((acao) => acao.id === 'copiar-chave')).toEqual([
        expect.objectContaining({ rotulo: 'Copiar chave', desligada: false, aoEscolher: expect.any(Function) }),
      ]);
    }
    expect(html).not.toContain('data-testid="integracao.copiar-chave-linha.erp-matriz"');
    expect(html.match(/data-testid="integracao\.acoes\.erp-matriz"/g)).toHaveLength(1);
    expect(html).not.toContain('data-testid="integracao.editar.erp-matriz"');
    expect(html).not.toContain('data-testid="integracao.trocar-chave.erp-matriz"');
    expect(html).not.toContain('data-testid="integracao.revogar.erp-matriz"');
    expect(html).toContain('data-testid="integracao.nova-chave"');
    expect(html).toMatch(/\+\s*Nov(o|a integração)/i);
    expect(html).toContain('data-testid="integracao.abrir-baixar-conector"');
    expect(html).toContain('Baixar Conector');
    expect(html).not.toMatch(/Macuxi ERP/i);
    expect(html).not.toContain('Documentação (OpenAPI 3.1)');
    expect(html).not.toContain('data-testid="integracao.openapi"');
    expect(html).not.toContain('Baixar o guia (PDF)');
    expect(html).not.toContain('Base REST:');

    // Entidades NÃO podem aparecer soltas na página principal (ficam dentro do modal Endpoints)
    expect(html).not.toContain('data-testid="dados.aba"');
    expect(html).not.toContain('data-testid="dados.entidades"');
    expect(html).not.toContain('Envia os pedidos aprovados ao ERP');

    // 1 único RodapeFixo com 1 único Atualizar vindo de ControlesIntegracaoEmpresa, sem duplicação
    expect([...html.matchAll(/data-testid="integracao\.rodape-pagina"/g)]).toHaveLength(1);
    expect([...html.matchAll(/data-testid="rodape-fixo"/g)]).toHaveLength(0);
    const idxRodape = html.indexOf('data-testid="integracao.rodape-pagina"');
    expect(idxRodape).toBeGreaterThan(-1);
    const rodape = html.slice(idxRodape);
    const fora = html.slice(0, idxRodape);
    expect([...rodape.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...fora.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
  });

  it('adaptador servicoIntegracaoDoPortal envia tenant em todas as chamadas (incluindo API do ERP) e mapeia erros de cópia de chave', async () => {
    const chamar = vi.fn(async (caminho: string, op?: { metodo?: string; corpo?: unknown; tenant?: string }) => {
      if (caminho === '/integracao/conectores') return { itens: [CONECTOR_ATIVO] };
      if (caminho === '/integracao/modo') {
        return {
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
      }
      if (caminho === '/integracao/conexao-erp' && op?.metodo === 'GET') {
        return { conexao: null, webhook_url: '/integracao/v1/webhooks/erp/am2290' };
      }
      if (caminho === '/integracao/conexao-erp' && op?.metodo === 'PUT') {
        return {
          conexao: {
            id: '7b3e302a-b5ad-4b2c-9478-e6f33fd8c3aa',
            url_base: 'https://api.seudominio.com.br',
            conector_id: 'erp-principal',
            chave_api_prefixo: 'tok_erp_',
            chave_api_mascarada: 'tok_erp_••••••••',
            tem_chave_api: true,
            webhook_segredo_prefixo: 'whsec_ab',
            webhook_segredo_mascarado: 'whsec_ab••••••••',
            tem_webhook_segredo: true,
            webhook_rotacao_ativa: false,
            webhook_rotacao_expira_em: null,
            webhook_url: '/integracao/v1/webhooks/erp/am2290',
            cadencia_delta_min: 15,
            webhook_ativo: true,
            ultimo_sincronismo_em: null,
            ultimo_status: null,
            ultimo_teste_em: null,
            ultimo_teste_ok: null,
            pausado_em: null,
            motivo_pausa: null,
            ativo: true,
            atualizado_em: '2026-12-06T20:00:00.000Z',
          },
        };
      }
      if (caminho === '/integracao/conexao-erp/testar') {
        return {
          ok: true,
          status_http: 200,
          codigo_erro: null,
          mensagem: 'Conexão com a API do ERP validada com sucesso.',
          latencia_ms: 85,
          testado_em: '2026-12-06T20:00:01.000Z',
          escopo_insuficiente: false,
        };
      }
      if (caminho.endsWith('/chave/copia')) {
        const senha = (op?.corpo as { senha?: string })?.senha;
        if (senha === 'errada') throw new ErroPortal(422, 'SENHA_INVALIDA', 'Senha incorreta.');
        if (senha === 'bloqueada') throw new ErroPortal(429, 'BLOQUEADO', 'Muitas tentativas.');
        if (senha === 'antiga') throw new ErroPortal(409, 'SEM_CIFRA', 'Não copiável.');
        return { chave: 'mxf_live_segredo_valido_1234567890abcdef', prefixo: 'mxf_live' };
      }
      throw new ErroPortal(404, 'NAO_ENCONTRADO', 'Não encontrado');
    });

    const servico = servicoIntegracaoDoPortal(TENANT, chamar as unknown as Parameters<typeof servicoIntegracaoDoPortal>[1]);
    const lista = await servico.listar();
    expect(lista).toHaveLength(1);
    expect(chamar).toHaveBeenCalledWith('/integracao/conectores', {
      metodo: 'GET',
      corpo: undefined,
      tenant: TENANT,
    });

    const conexaoAtual = await servico.lerConexaoErp();
    expect(conexaoAtual.webhook_url).toBe('/integracao/v1/webhooks/erp/am2290');
    expect(chamar).toHaveBeenCalledWith('/integracao/conexao-erp', {
      metodo: 'GET',
      corpo: undefined,
      tenant: TENANT,
    });

    const salva = await servico.salvarConexaoErp({
      url_base: 'https://api.seudominio.com.br',
      conector_id: 'erp-principal',
      chave_api: 'tok_erp_chave_qualquer_1234567890',
      cadencia_delta_min: 15,
      webhook_ativo: true,
      ativo: true,
    });
    expect(salva.conexao.url_base).toBe('https://api.seudominio.com.br');

    const teste = await servico.testarConexaoErp();
    expect(teste.ok).toBe(true);
    expect(chamar).toHaveBeenCalledWith('/integracao/conexao-erp/testar', {
      metodo: 'POST',
      corpo: {},
      tenant: TENANT,
    });

    expect(await copiarChaveNoPortal(servico, CONECTOR_ATIVO.id, 'certa')).toEqual({
      chave: 'mxf_live_segredo_valido_1234567890abcdef',
    });
    expect(await copiarChaveNoPortal(servico, CONECTOR_ATIVO.id, 'errada')).toEqual({ recusa: 'senha_incorreta' });
    expect(await copiarChaveNoPortal(servico, CONECTOR_ATIVO.id, 'bloqueada')).toEqual({ recusa: 'bloqueado' });
    expect(await copiarChaveNoPortal(servico, CONECTOR_ATIVO.id, 'antiga')).toEqual({ recusa: 'nao_copiavel' });
    expect(mensagemErroIntegracaoPortal(new ErroPortal(404, 'NAO_ENCONTRADO', 'Not found'))).toBe(
      'Ainda não disponível neste servidor.',
    );
  });

  it('renderiza as 4 abas padrão (API do FDV, API do ERP, Conector local, Compatibilidade maxPedido) sem Macuxi ERP e encaminha chamadas compat com tenant', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const escopo = escopoDoPortal(TENANT);
    qc.setQueryData(['integracao', escopo, 'conectores'], []);

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ShellProvider visao={VISAO_SUPER_ADMIN}>
          <ToastProvider>
            <EmpresaIntegracaoUnificada />
          </ToastProvider>
        </ShellProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="integracao.abas-modo"');
    expect(html).toContain('API do FDV');
    expect(html).toContain('API do ERP');
    expect(html).toContain('Conector local');
    expect(html).toMatch(/Compatibilidade (ERP legado|maxPedido)/i);
    expect(html).not.toMatch(/Macuxi ERP/i);

    const chamar = vi.fn(async (caminho: string) => {
      if (caminho === '/integracao/compat/status') {
        return {
          ativo: true,
          modo_empresa: 'compatibilidade_maxpedido',
          url_unica: 'https://api.macuxifdv.com.br/compat/maxpedido',
          login: 'mx_compat_am2290',
          ultimo_login_em: null,
          ultima_carga_em: null,
          endpoints_ativos: 0,
          endpoints_passivos: 0,
          pedidos_retornados_hoje: 0,
          endpoints: [],
        };
      }
      if (caminho === '/integracao/compat/ativar' || caminho === '/integracao/compat/rotacionar-senha') {
        return {
          url_unica: 'https://api.macuxifdv.com.br/compat/maxpedido',
          login: 'mx_compat_am2290',
          senha: 'segredo-exibicao-unica-ok',
          versao_senha: caminho.endsWith('rotacionar-senha') ? 2 : 1,
        };
      }
      if (caminho === '/integracao/compat/desativar') {
        return { ok: true, modo_empresa: 'hub_proprio', revogadas: 1 };
      }
      throw new ErroPortal(404, 'NAO_ENCONTRADO', 'Não encontrado');
    });

    const servico = servicoIntegracaoDoPortal(TENANT, chamar as unknown as Parameters<typeof servicoIntegracaoDoPortal>[1]);
    const st = await servico.lerCompatStatus();
    expect(st.ativo).toBe(true);
    const cred = await servico.ativarCompat();
    expect(cred.versao_senha).toBe(1);
    const rot = await servico.rotacionarSenhaCompat();
    expect(rot.versao_senha).toBe(2);
    const des = await servico.desativarCompat();
    expect(des.modo_empresa).toBe('hub_proprio');
  });
});
