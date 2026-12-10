/**
 * Spec docs/design/telas/portal-config-enxuto.md §8 e §11.4 — cartão "Plano {nome}" e a aba Empresa, renderizados com
 * `react-dom/server` e os dados já no cache do React Query (Distribuidora Uma, PME em teste, Promotor 3 e Pesquisa 10):
 * - time da Macuxi: "Trocar de plano" ao lado do título; valor e teste logo abaixo; blocos "{em uso} de {contratadas}"; "no limite"
 *   só com o selo; Licenças com Plano (o link "Baixar os apps" só para o admin do cliente, T-0218); Dados cadastrais com Dados da empresa, Administradores e a marca (T-0214);
 * - admin do cliente (cartão sozinho): sem "Trocar de plano";
 * - diálogo: os planos com "Atual", adicionais com um cabeçalho só, ciclo e o rodapé com Total, "Cancelar" e o principal;
 * - empresa sem plano (ficha 404 `SEM_ASSINATURA`, caso AM2808) e servidor sem planos (404 de rota, `MACUXI_PLANOS` desligado):
 *   "Módulos licenciados", sem "Trocar de plano"; a Nova empresa sem catálogo segue pelo passo antigo.
 */
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ErroPortal } from '@/lib/portal-api';
import { fichaExemplo, PLANOS_EXEMPLO } from '@/lib/portal-planos.fixture';

import { CartaoPlano, chaveDaFicha, DialogoEscolherPlano, DialogoTrocarPlano } from './cartao-plano';
import { NovaEmpresa } from './passo-empresa';
import { CHAVE_PLANOS } from './seletor-plano';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const ficha = fichaExemplo({ tenant_id: TENANT });

/** Query já em erro no cache (sem nova busca na montagem). */
function comErro(qc: QueryClient, chave: QueryKey, erro: Error) {
  qc.getQueryCache().build(qc, { queryKey: chave }).setState({ status: 'error', error: erro, fetchStatus: 'idle' });
}

const ROTA_AUSENTE = new ErroPortal(404, 'NAO_ENCONTRADO', 'Rota não encontrada.');

function renderizar(no: ReactNode, { erroFicha, erroPlanos }: { erroFicha?: Error; erroPlanos?: Error } = {}): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  if (erroFicha) comErro(qc, chaveDaFicha(TENANT), erroFicha);
  else qc.setQueryData(chaveDaFicha(TENANT), ficha);
  if (erroPlanos) comErro(qc, CHAVE_PLANOS, erroPlanos);
  else qc.setQueryData(CHAVE_PLANOS, PLANOS_EXEMPLO);
  qc.setQueryData(['portal', TENANT, 'admins'], []);
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{no}</QueryClientProvider>);
}

const bloco = (html: string, item: string) => {
  const inicio = html.indexOf(`data-testid="empresa-plano.uso-${item}"`);
  if (inicio < 0) throw new Error(`sem o bloco ${item}`);
  return html.slice(inicio, html.indexOf('</li>', inicio));
};

describe('cartão Plano da aba Empresa (§11.4)', () => {
  it('time da Macuxi: "Plano PME", "Trocar de plano", valor e teste; blocos "{em uso} de {contratadas}"', () => {
    const html = renderizar(<CartaoPlano tenant={TENANT} podeTrocar />);
    expect(html).toContain('>Plano PME<');
    expect(html).toContain('data-testid="empresa-plano.trocar"');
    expect(html).toContain('R$ 1.537,00/mês');
    expect(html).toContain('Teste até 27/11/2026');
    expect(html).not.toMatch(/Contratadas|Em uso|Mensal/);
    expect(bloco(html, 'vendedor')).toContain('>14<');
    expect(bloco(html, 'vendedor')).toContain('de 20');
    expect(bloco(html, 'vendedor')).not.toContain('no limite');
    // no limite: só o selo; o número segue igual aos demais (RD-a)
    expect(bloco(html, 'gestor')).toContain('no limite');
    expect(bloco(html, 'promotor')).toContain('Promotor Avulso');
    expect(html).not.toContain('empresa-plano.uso-treinamento');
    expect(html).not.toContain('empresa-plano.dialogo');
  });

  it('admin do cliente: só vê, sem "Trocar de plano"', () => {
    const html = renderizar(<CartaoPlano tenant={TENANT} podeTrocar={false} />);
    expect(html).toContain('>Plano PME<');
    expect(html).toContain('R$ 1.537,00/mês');
    expect(html).not.toContain('empresa-plano.trocar');
  });
});

describe('Nova empresa sem planos', () => {
  it('catálogo 404 (MACUXI_PLANOS desligado): o passo antigo, módulo por módulo', () => {
    const html = renderizar(<NovaEmpresa />, { erroPlanos: ROTA_AUSENTE });
    expect(html).not.toContain('empresa.plano-');
    expect(html).not.toContain('empresa.cnpj-estado');
    expect(html).toContain('data-testid="empresa.modulo-vendedor"');
    // empresa nova: Empresa, Administrador (o bloco comum, RD-2620), módulos sem os nativos e o "Conferir sem gravar"
    for (const t of ['empresa.razao-social', 'empresa.admin', 'empresa.admin-senha', 'empresa.conferir']) expect(html).toContain(`data-testid="${t}"`);
    // só Core e Integração ficam fora; o Catálogo é opcional e vem desmarcado (RD-2617)
    for (const m of ['core', 'integracao']) expect(html).not.toContain(`data-testid="empresa.modulo-${m}"`);
    expect(html).toMatch(/<input type="checkbox" data-testid="empresa\.modulo-catalogo"(?![^>]*checked)/);
    expect(html).toContain('>Criar empresa<');
  });
  it('com o catálogo: Plano, Adicionais e Ciclo na etapa 2 do assistente', () => {
    const html = renderizar(<NovaEmpresa estadoInicial={{ etapa: 2 }} />);
    expect(html).toContain('data-testid="empresa.plano-pme"');
    expect(html).not.toContain('data-testid="empresa.modulo-vendedor"');
  });
});

describe('diálogo "Escolher plano" (empresa sem plano, v1.0.27)', () => {
  it('o seletor da Nova empresa (Plano, Adicionais, Ciclo e o teste) e o principal desabilitado sem plano', () => {
    const html = renderizar(<DialogoEscolherPlano tenant={TENANT} aoFechar={() => undefined} />);
    expect(html).toContain('data-testid="empresa-plano.escolher-dialogo"');
    for (const c of ['light', 'pme', 'enterprise', 'corporate']) expect(html).toContain(`data-testid="empresa.plano-${c}"`);
    expect(html).toContain('data-testid="empresa.modo-inicio"');
    expect(html).not.toContain('>Atual<');
    // sem plano escolhido: nem o "Escolha o plano." de erro, nem o Total
    expect(html).not.toContain('empresa.plano-erro');
    expect(html).not.toContain('empresa-plano.total');
    const confirmar = html.slice(html.indexOf('data-testid="empresa-plano.escolher-confirmar"'));
    expect(confirmar.slice(0, confirmar.indexOf('</button>'))).toMatch(/disabled=""[^>]*>Escolher plano$/);
  });
});

describe('diálogo "Trocar de plano" (§11.4)', () => {
  it('planos com "Atual" no de hoje, adicionais marcados, ciclo e o principal desabilitado sem mudança', () => {
    const html = renderizar(<DialogoTrocarPlano tenant={TENANT} ficha={ficha} aoFechar={() => undefined} aoTrocar={() => undefined} />);
    expect(html).toContain('data-testid="empresa-plano.dialogo"');
    for (const c of ['light', 'pme', 'enterprise', 'corporate']) expect(html).toContain(`data-testid="empresa.plano-${c}"`);
    expect(html.match(/>Atual</g)).toHaveLength(1);
    expect(html).toContain('30 vendedores');
    expect(html).toContain('3 gestores · 5 retaguarda');
    expect(html).not.toContain('BKO');
    expect(html.match(/>Quantidade</g)).toHaveLength(1);
    expect(html).toContain('aria-label="Quantidade de Promotor Avulso"');
    expect(html).toContain('R$ 80,00 por licença/mês');
    expect(html).not.toMatch(/avulsa/);
    expect(html).toContain('2 meses grátis');
    expect(html).not.toContain('dias de teste');
    expect(html).toContain('Total: R$ 1.537,00/mês');
    const confirmar = html.slice(html.indexOf('data-testid="empresa-plano.confirmar"'));
    expect(confirmar.slice(0, confirmar.indexOf('</button>'))).toMatch(/disabled=""[^>]*>Trocar de plano$/);
  });

  it('os 4 planos numa linha a partir de 768 px (RD-2616), sem "!" no principal', () => {
    const html = renderizar(<DialogoTrocarPlano tenant={TENANT} ficha={ficha} aoFechar={() => undefined} aoTrocar={() => undefined} />);
    expect(html).toContain('md:grid-cols-4');
    const confirmar = html.slice(html.lastIndexOf('<button', html.indexOf('data-testid="empresa-plano.confirmar"')));
    expect(confirmar.slice(0, confirmar.indexOf('>'))).not.toContain('!');
  });
});
