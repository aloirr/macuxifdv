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
import type { EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { fichaExemplo, PLANOS_EXEMPLO } from '@/lib/portal-planos.fixture';

import { EmpresaDados, EmpresaLicencas } from './aba-empresa';
import { CartaoPlano, chaveDaFicha, DialogoEscolherPlano, DialogoTrocarPlano } from './cartao-plano';
import { NovaEmpresa } from './passo-empresa';
import { PassoEmpresa } from './passo-empresa-legado';
import { CHAVE_PLANOS } from './seletor-plano';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const ficha = fichaExemplo({ tenant_id: TENANT });

const MODULOS: EmpresaResumo['modulos'] = [
  { modulo: 'core', licencas: null },
  { modulo: 'vendedor', licencas: 12 },
];

/** Query já em erro no cache (sem nova busca na montagem). */
function comErro(qc: QueryClient, chave: QueryKey, erro: Error) {
  qc.getQueryCache().build(qc, { queryKey: chave }).setState({ status: 'error', error: erro, fetchStatus: 'idle' });
}

const CADASTRO = {
  tenant_id: TENANT,
  cnpj: '11222333000181',
  razao_social: 'Distribuidora Uma Ltda',
  nome_fantasia: null,
  logradouro: null,
  numero: null,
  complemento: null,
  bairro: null,
  municipio: null,
  uf: null,
  cep: null,
  telefone: null,
  email: null,
  inscricao_estadual: null,
  atualizado_em: '2026-11-01T12:00:00.000Z',
};

const SEM_ASSINATURA = new ErroPortal(404, 'SEM_ASSINATURA', 'Esta empresa ainda não tem plano.');
const ROTA_AUSENTE = new ErroPortal(404, 'NAO_ENCONTRADO', 'Rota não encontrada.');

function renderizar(no: ReactNode, { erroFicha, erroPlanos }: { erroFicha?: Error; erroPlanos?: Error } = {}): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
  if (erroFicha) comErro(qc, chaveDaFicha(TENANT), erroFicha);
  else qc.setQueryData(chaveDaFicha(TENANT), ficha);
  if (erroPlanos) comErro(qc, CHAVE_PLANOS, erroPlanos);
  else qc.setQueryData(CHAVE_PLANOS, PLANOS_EXEMPLO);
  qc.setQueryData(['portal', TENANT, 'admins'], []);
  qc.setQueryData(['portal', TENANT, 'cadastro'], CADASTRO);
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

describe('Empresa › Licenças e Dados cadastrais do portal (T-0214)', () => {
  /** Os testIDs estão todos no HTML, nesta ordem. */
  const naOrdem = (html: string, ...ids: string[]) => {
    const pos = ids.map((id) => html.indexOf(`data-testid="${id}"`));
    return pos.every((p, i) => p > (i === 0 ? -1 : (pos[i - 1] ?? Infinity)));
  };

  it('Licenças: Plano com "Trocar de plano", sem o link Baixar os apps (T-0218); sem Dados da empresa', () => {
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} semPlano={() => <p data-testid="so-sem-plano" />} />);
    expect(html).toContain('md:grid-cols-[1.25fr_1fr]');
    expect(naOrdem(html, 'empresa-pagina.licencas', 'empresa-plano.cartao')).toBe(true);
    expect(html).not.toContain('empresa-pagina.apps');
    expect(html).toContain('data-testid="empresa-plano.trocar"');
    expect(html).not.toContain('empresa-pagina.modulos');
    expect(html).not.toContain('so-sem-plano');
    expect(html).not.toContain('data-testid="empresa-cadastro"');
  });
  it('Dados cadastrais (T-0236): formulário editável direto em 12 colunas com Logo ao lado de Contato e Administradores abaixo; sem Plano nem Apps', () => {
    const html = renderizar(<EmpresaDados tenant={TENANT} fuso="America/Manaus" marca={<p data-testid="extra">extra</p>} />);
    expect(naOrdem(html, 'empresa-pagina.dados', 'empresa-cadastro', 'extra', 'empresa-admins', 'empresa-cadastro.rodape')).toBe(true);
    expect(html).toContain('data-testid="empresa-cadastro.formulario"');
    expect(html).toContain('data-testid="empresa-cadastro.buscar-cep"');
    expect(html).not.toContain('data-testid="empresa-cadastro.editar"');
    expect(html).not.toContain('empresa-plano.cartao');
    expect(html).not.toContain('empresa-pagina.apps');
  });
  it('admin do cliente (sem a página no BKO, fica no portal): Licenças e Dados cadastrais só para ver', () => {
    const lic = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} timeMacuxi={false} semPlano={() => <p data-testid="so-sem-plano" />} />);
    expect(naOrdem(lic, 'empresa-pagina.licencas', 'empresa-plano.cartao', 'empresa-pagina.apps')).toBe(true);
    expect(lic).toMatch(/<a data-testid="empresa-pagina.apps" href="\/apps"[^>]*>.*Baixar os apps<\/a>/);
    expect(lic).not.toContain('empresa-pagina.baixar-');
    expect(lic).not.toContain('empresa-plano.trocar');
    const sem = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} timeMacuxi={false} semPlano={() => <p data-testid="so-sem-plano" />} />, { erroFicha: SEM_ASSINATURA });
    expect(sem).toContain('Módulos licenciados');
    expect(sem).not.toContain('empresa-plano.escolher');
    expect(sem).not.toContain('so-sem-plano');
    const dados = renderizar(<EmpresaDados tenant={TENANT} fuso="America/Manaus" timeMacuxi={false} />);
    expect(dados).toContain('data-testid="empresa-cadastro"');
    expect(dados).not.toContain('empresa-admins');
  });
  it('empresa sem plano (GET assinatura 404 SEM_ASSINATURA): "Módulos licenciados", sem "Trocar de plano"', () => {
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} semPlano={() => <p data-testid="so-sem-plano" />} />, {
      erroFicha: SEM_ASSINATURA,
    });
    expect(html).toContain('Módulos licenciados');
    expect(html).toContain('data-testid="empresa-pagina.modulos"');
    expect(html).toContain('Vendedor · 12 licenças');
    expect(html).not.toContain('empresa-plano.trocar');
    expect(html).not.toContain('empresa-plano.cartao');
    // o "Acrescentar módulos" fica dentro do cartão "Módulos licenciados" (RD-2613)
    expect(html.indexOf('data-testid="so-sem-plano"')).toBeGreaterThan(html.indexOf('data-testid="empresa-pagina.modulos"'));
    // nome do mapa único do kit, sem Core e Integração (RD-2617)
    expect(html).not.toContain('>Core<');
    expect(html).not.toContain('Integração com o ERP');
  });
  it('empresa sem plano, passo antigo: só as caixas dos módulos não licenciados e "Acrescentar módulos" (RD-2613)', () => {
    const existente = { id: TENANT, codigo: 'am2808', razao_social: 'Distribuidora Dois', cnpj: '11222333000181', fuso: 'America/Manaus', modulos: [...MODULOS, { modulo: 'catalogo' as const, licencas: null }] };
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={existente.modulos} semPlano={(comEscolher) => <PassoEmpresa existente={existente} secundario={comEscolher} />} />, { erroFicha: SEM_ASSINATURA });
    for (const m of ['gestor', 'pesquisa', 'promotor', 'treinamento']) expect(html).toContain(`data-testid="empresa.modulo-${m}"`);
    // o Catálogo já licenciado aparece no cartão e não se acrescenta de novo; Core e Integração nunca aparecem (RD-2617)
    for (const m of ['vendedor', 'core', 'catalogo', 'integracao']) expect(html).not.toContain(`data-testid="empresa.modulo-${m}"`);
    expect(html).toContain('>Catálogo<');
    for (const t of ['empresa.razao-social', 'empresa.cnpj', 'empresa.codigo', 'empresa.fuso', 'empresa.admin', 'empresa.conferir']) expect(html).not.toContain(`data-testid="${t}"`);
    expect(html).not.toMatch(/Módulos e licenças|Administrador da empresa|Conferir sem gravar/);
    expect(html).toContain('>Acrescentar módulos<');
    expect(html.match(/>Vendedor/g)).toHaveLength(1);
  });
  it('com "Escolher plano" no cartão, "Acrescentar módulos" é secundário: um principal por cartão (marca)', () => {
    const existente = { id: TENANT, codigo: 'am2808', razao_social: 'Distribuidora Dois', cnpj: null, fuso: 'America/Manaus', modulos: MODULOS };
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} semPlano={(comEscolher) => <PassoEmpresa existente={existente} secundario={comEscolher} />} />, { erroFicha: SEM_ASSINATURA });
    expect(html).toContain('data-testid="empresa-plano.escolher"');
    expect(html.match(/<button[^>]*bg-accent text-white/g)).toHaveLength(1);
    expect(html.match(/<button[^>]*data-testid="empresa\.gravar"[^>]*>/)?.[0]).toContain('border-field');
  });
  it('empresa sem plano e sem o Catálogo: o Catálogo entra no "Acrescentar módulos", desmarcado (RD-2617)', () => {
    const existente = { id: TENANT, codigo: 'am2808', razao_social: 'Distribuidora Dois', cnpj: '11222333000181', fuso: 'America/Manaus', modulos: MODULOS };
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} semPlano={(comEscolher) => <PassoEmpresa existente={existente} secundario={comEscolher} />} />, { erroFicha: SEM_ASSINATURA });
    expect(html).toMatch(/<input type="checkbox" data-testid="empresa\.modulo-catalogo"(?![^>]*checked)/);
    for (const m of ['core', 'integracao']) expect(html).not.toContain(`data-testid="empresa.modulo-${m}"`);
  });
  it('empresa sem plano com tudo licenciado: só os selos, sem o formulário', () => {
    const todos = (['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'] as const).map((modulo) => ({ modulo, licencas: null }));
    const existente = { id: TENANT, codigo: 'am2808', razao_social: 'Distribuidora Dois', cnpj: null, fuso: 'America/Manaus', modulos: todos };
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={todos} semPlano={(comEscolher) => <PassoEmpresa existente={existente} secundario={comEscolher} />} />, { erroFicha: SEM_ASSINATURA });
    expect(html).not.toContain('empresa.form');
    expect(html).toContain('>Treinamento<');
    expect(html).toContain('>Catálogo<');
    expect(html).not.toContain('>Core<');
  });
  it('empresa sem plano com tudo licenciado (caso thathyany, v1.0.27 c): o time da Macuxi ainda tem uma ação, "Escolher plano"', () => {
    const todos = (['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'] as const).map((modulo) => ({ modulo, licencas: null }));
    const existente = { id: TENANT, codigo: 'thathyany', razao_social: 'Distribuidora Três', cnpj: null, fuso: 'America/Manaus', modulos: todos };
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={todos} semPlano={(comEscolher) => <PassoEmpresa existente={existente} secundario={comEscolher} />} />, { erroFicha: SEM_ASSINATURA });
    expect(html).toContain('data-testid="empresa-plano.escolher"');
    expect(html).toContain('>Escolher plano<');
    // no cabeçalho do cartão "Módulos licenciados", antes dos selos
    expect(html.indexOf('empresa-plano.escolher')).toBeLessThan(html.indexOf('data-testid="empresa-pagina.modulos"'));
  });
  it('"Escolher plano" só com os planos ligados', () => {
    const semPlanos = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} />, { erroFicha: ROTA_AUSENTE });
    expect(semPlanos).not.toContain('empresa-plano.escolher');
  });
  it('servidor sem planos (MACUXI_PLANOS desligado, 404 de rota): o cartão "Módulos licenciados"', () => {
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} />, { erroFicha: ROTA_AUSENTE });
    expect(html).toContain('Módulos licenciados');
    expect(html).not.toContain('empresa-plano.trocar');
    expect(html).not.toContain('Ainda não disponível');
  });
  it('outro erro da ficha: o erro com "Tentar de novo", não os Módulos licenciados', () => {
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} />, { erroFicha: new ErroPortal(500, 'ERRO', 'Falhou.') });
    expect(html).not.toContain('empresa-pagina.modulos');
    expect(html).toContain('empresa-plano.cartao');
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
  it('com o catálogo: Plano, Adicionais e Ciclo', () => {
    const html = renderizar(<NovaEmpresa />);
    expect(html).toContain('data-testid="empresa.plano-pme"');
    expect(html).not.toContain('data-testid="empresa.modulo-vendedor"');
  });
});

describe('diálogo "Escolher plano" (empresa sem plano, v1.0.27)', () => {
  it('o seletor da Nova empresa (Plano, Adicionais, Ciclo e o teste) e o principal desabilitado sem plano', () => {
    const html = renderizar(<DialogoEscolherPlano tenant={TENANT} aoFechar={() => undefined} />);
    expect(html).toContain('data-testid="empresa-plano.escolher-dialogo"');
    for (const c of ['light', 'pme', 'enterprise', 'corporate']) expect(html).toContain(`data-testid="empresa.plano-${c}"`);
    expect(html).toContain('data-testid="empresa.teste"');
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
    expect(html).toContain('3 gestores · 5 BKO');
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
