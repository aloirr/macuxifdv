/**
 * T-0236: Superadmin `Empresa › Integração` em paridade 1:1 com o Macuxi ERP:
 * - Usa `ControlesIntegracaoEmpresa` (busca + filtro + cartões de integração com Código, Último contato, Chave, Escopos
 *   e barra de botões Endpoints, Editar, Trocar chave, Revogar; rodapé com + Nova chave de API, Baixar Conector,
 *   Baixar o guia (PDF) e Documentação (OpenAPI 3.1));
 * - Entidades (`AbaDados`) NÃO ficam soltas embaixo na página (vão dentro do modal Endpoints via `conteudoEntidades`);
 * - Adaptador `servicoIntegracaoDoPortal` e `copiarChaveNoPortal` encaminham chamadas com `tenant` e mapeiam erros.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ConectorResumo } from '@macuxi/integracao/contracts';
import { ToastProvider } from '@macuxi/ui/web';

import { ErroPortal } from '@/lib/portal-api';
import {
  copiarChaveNoPortal,
  mensagemErroIntegracaoPortal,
  servicoIntegracaoDoPortal,
} from '@/lib/portal-integracao-servico';
import { escopoDoPortal } from '@/lib/portal-monitor';
import { IntegracaoDoPortal } from './integracao-portal';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const EMPRESA = {
  id: TENANT,
  codigo: 'AM2290',
  razao_social: 'Mercantil Rio Branco Ltda',
  fuso: 'America/Manaus',
};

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

describe('IntegracaoDoPortal (T-0236 — Superadmin paridade 1:1 com ERP)', () => {
  it('renderiza ControlesIntegracaoEmpresa com cartões, busca, filtro e rodapé — e ZERO AbaDados solta embaixo na página', () => {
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
      webhook_url: '/integracao/v1/webhooks/macuxi-erp/am2290',
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <IntegracaoDoPortal empresa={EMPRESA} timeMacuxi />
        </ToastProvider>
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
    expect(html).toContain('data-testid="integracao.endpoints.erp-matriz"');
    expect(html).toContain('data-testid="integracao.acoes.erp-matriz"');
    expect(html).not.toContain('data-testid="integracao.editar.erp-matriz"');
    expect(html).not.toContain('data-testid="integracao.trocar-chave.erp-matriz"');
    expect(html).not.toContain('data-testid="integracao.revogar.erp-matriz"');
    expect(html).toContain('data-testid="integracao.nova-chave"');
    expect(html).toContain('+ Nova integração');
    expect(html).toContain('data-testid="integracao.abrir-baixar-conector"');
    expect(html).toContain('Baixar Conector');
    expect(html).not.toContain('Macuxi ERP');
    expect(html).not.toContain('Documentação (OpenAPI 3.1)');
    expect(html).not.toContain('data-testid="integracao.openapi"');
    expect(html).not.toContain('Baixar o guia (PDF)');
    expect(html).not.toContain('Base REST:');

    // Entidades NÃO podem aparecer soltas na página principal (ficam dentro do modal Endpoints)
    expect(html).not.toContain('data-testid="dados.aba"');
    expect(html).not.toContain('data-testid="dados.entidades"');
    expect(html).not.toContain('Envia os pedidos aprovados ao ERP');
  });

  it('adaptador servicoIntegracaoDoPortal envia tenant em todas as chamadas e mapeia erros de cópia de chave', async () => {
    const chamar = vi.fn(async (caminho: string, op?: { metodo?: string; corpo?: unknown; tenant?: string }) => {
      if (caminho === '/integracao/conectores') return { itens: [CONECTOR_ATIVO] };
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

  it('ADR 0092: renderiza as 3 abas de modo (API REST, Conector local, Compatibilidade maxPedido) e encaminha chamadas compat com tenant', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const escopo = escopoDoPortal(TENANT);
    qc.setQueryData(['integracao', escopo, 'conectores'], []);

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <IntegracaoDoPortal empresa={EMPRESA} timeMacuxi />
        </ToastProvider>
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="integracao.abas-modo"');
    expect(html).toContain('API REST');
    expect(html).toContain('Conector local');
    expect(html).toContain('Compatibilidade maxPedido (Plug-and-Play)');
    expect(html).not.toContain('Macuxi ERP');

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
