import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { matrizDeFabrica, perfilDeFabrica, pode, PROXY_BASE, resolverPerfil, type Perfil, type PerfilDaRequisicao, type VisaoShell } from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { ApiRequestError, useSession } from '@macuxi/platform-sdk/web';
import { ATRIBUTO_CAMPO_OBRIGATORIO, ToastProvider } from '@macuxi/ui/web';
import { manifest } from '../../manifest';
import { moduloWeb } from '../index';
import { EmpresaIntegracaoPage } from './empresa-integracao-page';
import { BaixarConectorEmpresa, GuiaEmpresa, mensagemDaIntegracao } from './downloads-empresa';
import { situacaoDoConector } from '../lib/apresentacao-conectores';
import { escopoDaEmpresa } from '../lib/escopo-empresa';

import { qk } from '../lib/queries';

vi.mock('@macuxi/platform-sdk/web', async (original) => ({
  ...(await original<typeof import('@macuxi/platform-sdk/web')>()), useSession: vi.fn(),
}));
const id = 'f1f72096-7594-4fe4-94c4-ece5494d0131';
const tenant = 'ba671944-8576-447d-a78a-ba904e629339';
const token = 's.' + btoa(JSON.stringify({ sub: id, tid: tenant })) + '.s';
const matriz = matrizDeFabrica([manifest]);

function tela(perfil: Perfil, { tenantId = tenant, perfis }: { tenantId?: string; perfis?: readonly PerfilDaRequisicao[] } = {}) {
  vi.mocked(useSession).mockReturnValue({ status: 'authenticated', token, user: { id, tenant_id: tenantId, perfil } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const escopo = escopoDaEmpresa({ id }, token);
  if (escopo) {
    qc.setQueryData(['integracao', escopo, 'conectores'], []);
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

describe('página de Integração da empresa no BKO (R5 unificada)', () => {
  it('registra empresa/integracao com acao monitor.ver (admin e analista) mantendo o monitor legado', () => {
    const paginas = moduloWeb.paginas ?? [];
    expect(paginas.find((p) => p.caminho === 'empresa/integracao')).toMatchObject({ grupo: 'empresa', acao: 'monitor.ver', componente: EmpresaIntegracaoPage });
    expect(paginas.find((p) => p.caminho === 'integracao')?.acao).toBe('monitor.ver');
  });

  it('mostra os controles aprovados e o monitor de cargas para o admin, sem seletor e sem comandos de plataforma', () => {
    const html = tela('admin');
    for (const tid of ['integracao.topo', 'integracao.baixar-conector-gerar', 'integracao.identificador', 'integracao.api-identificador', 'integracao.guia', 'integracao.openapi', 'empresa-integracao.monitor', 'pagina-integracao-monitor-conteudo', 'empresa-integracao.acoes']) {
      expect(html).toContain(tid);
    }
    expect(html).toContain(ATRIBUTO_CAMPO_OBRIGATORIO);
    expect(html).toContain('Nenhum Conector');
    expect(html).toContain('Monitor de cargas');
    expect(html).not.toMatch(/Último sinal|Zerar dados|Escolher empresa/);
  });

  it('respeita usePode (ADR 0073, R5): analista vê só o monitor; com concessão explícita de conector.gerenciar vê controles e monitor; vendedor é recusado', () => {
    const analista = tela('analista');
    expect(analista).toContain('empresa-integracao.monitor');
    expect(analista).toContain('Monitor de cargas');
    expect(analista).not.toContain('integracao.aba');
    expect(analista).not.toContain('requer acesso à integração');

    const comConcessao = tela('analista', {
      perfis: [{ codigo: 'analista-integracao', base: 'analista', permissoes: { 'conector.gerenciar': {}, 'monitor.ver': {} } }],
    });
    expect(comConcessao).toContain('integracao.aba');
    expect(comConcessao).toContain('empresa-integracao.monitor');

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

  it('unifica o selo de situação e reutiliza errorMessage e PROXY_BASE nos downloads', () => {
    expect(situacaoDoConector({ tipo: 'nuvem', ativo: true, saude: 'sem_sinal' })).toEqual({ rotulo: 'Ativo', tom: 'success' });
    expect(situacaoDoConector({ tipo: 'nuvem', ativo: false, saude: 'ok' })).toEqual({ rotulo: 'Desativado', tom: 'neutral' });
    expect(situacaoDoConector({ tipo: 'conector', ativo: true, saude: 'ok' })).toEqual({ rotulo: 'Em dia', tom: 'success' });
    expect(situacaoDoConector({ tipo: 'conector', ativo: false, saude: 'ok' })).toEqual({ rotulo: 'Desativado', tom: 'neutral' });

    expect(mensagemDaIntegracao(new ApiRequestError(404, 'NAO_ENCONTRADO', 'Not found'))).toBe('Ainda não disponível neste servidor.');
    expect(mensagemDaIntegracao(new ApiRequestError(422, 'VALIDACAO', '{"erro":1}'))).toBe('Algo deu errado. Tente de novo.');
    expect(mensagemDaIntegracao(new ApiRequestError(409, 'topologia_conflitante', 'Base ocupada.'))).toBe('Base ocupada.');

    const guia = renderToStaticMarkup(<ToastProvider><GuiaEmpresa /></ToastProvider>);
    expect(guia).toContain('Baixar o guia (PDF)');
    expect(PROXY_BASE).toBe('/api-proxy');
    const baixar = renderToStaticMarkup(<ToastProvider><BaixarConectorEmpresa baixar={async () => { throw new Error('x'); }} /></ToastProvider>);
    expect(baixar).toContain('integracao.baixar-conector-gerar');
  });
});
