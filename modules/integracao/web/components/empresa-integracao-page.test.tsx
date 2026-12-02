import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@macuxi/ui/web';
import { useSession } from '@macuxi/platform-sdk/web';
import { moduloWeb } from '../index';
import { EmpresaIntegracaoPage } from './empresa-integracao-page';
import { escopoDaEmpresa } from '../lib/escopo-empresa';

vi.mock('@macuxi/platform-sdk/web', async (original) => ({
  ...(await original<typeof import('@macuxi/platform-sdk/web')>()), useSession: vi.fn(),
}));
const id = 'f1f72096-7594-4fe4-94c4-ece5494d0131';
const tenant = 'ba671944-8576-447d-a78a-ba904e629339';
const token = 's.' + btoa(JSON.stringify({ sub: id, tid: tenant })) + '.s';
function tela(perfil: string, tenantId = tenant) {
  vi.mocked(useSession).mockReturnValue({ status: 'authenticated', token, user: { id, tenant_id: tenantId, perfil } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['integracao', escopoDaEmpresa({ id }, token), 'conectores'], []);
  return renderToStaticMarkup(<QueryClientProvider client={qc}><ToastProvider><EmpresaIntegracaoPage /></ToastProvider></QueryClientProvider>);
}
describe('página de Integração da empresa no BKO', () => {
  it('registra uma página distinta do monitor, usando a permissão administrativa do manifesto', () => {
    const paginas = moduloWeb.paginas ?? [];
    expect(paginas.find(p => p.caminho === 'empresa/integracao')).toMatchObject({ grupo: 'empresa', acao: 'conector.gerenciar', componente: EmpresaIntegracaoPage });
    expect(paginas.find(p => p.caminho === 'integracao')?.acao).toBe('monitor.ver');
  });
  it('mostra os controles aprovados do admin na sua empresa, sem seletor e sem comandos de plataforma', () => {
    const html = tela('admin');
    for (const id of ['integracao.topo', 'integracao.baixar-conector-gerar', 'integracao.identificador', 'integracao.api-identificador', 'integracao.guia', 'integracao.openapi']) expect(html).toContain(id);
    expect(html).toContain('Nenhum Conector');
    expect(html).not.toMatch(/Último sinal|Zerar dados|Escolher empresa/);
  });
  it('recusa analista e usuário local que diverge da empresa da sessão', () => {
    for (const html of [tela('analista'), tela('admin', id)]) {
      expect(html).toContain('requer acesso de administrador');
      expect(html).not.toContain('integracao.aba');
    }
  });
});
