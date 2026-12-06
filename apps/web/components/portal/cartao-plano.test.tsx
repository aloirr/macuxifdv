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

const EMPRESA_EXEMPLO = {
  id: TENANT,
  codigo: 'EX0104',
  razao_social: 'Distribuidora Uma Ltda',
  cnpj: '11222333000181',
  fuso: 'America/Manaus',
  modulos: MODULOS,
};

describe('Empresa › Licenças (Tela Nova) e Dados cadastrais do portal (T-0214)', () => {
  /** Os testIDs estão todos no HTML, nesta ordem. */
  const naOrdem = (html: string, ...ids: string[]) => {
    const pos = ids.map((id) => html.indexOf(`data-testid="${id}"`));
    return pos.every((p, i) => p > (i === 0 ? -1 : (pos[i - 1] ?? Infinity)));
  };

  const linhaTabela = (html: string, item: string) => {
    const inicio = html.indexOf(`data-testid="empresa-licencas.linha-${item}"`);
    if (inicio < 0) throw new Error(`sem a linha ${item}`);
    return html.slice(inicio, html.indexOf('</tr>', inicio));
  };

  it('Licenças com plano: PageHeader (h1 + pílula plano/valor + contexto), Tabela Modelo 1 com 8 colunas, steppers em TODAS as 6 linhas, 4 KPIs horizontais, selo só na exceção e RodapeFixo (Salvar alterações · Trocar plano · + Adicionar módulo)', () => {
    const html = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} />);
    expect(html).toContain('<h1');
    expect(html).toContain('>Licenças<');
    expect(html).toContain('Plano PME · R$ 1.197,00/mês');
    expect(html).toContain('Teste até 27/11/2026');
    expect(html).toContain('Distribuidora Uma Ltda');
    expect(html).toContain('EX0104');
    expect(html).toContain('data-testid="empresa-licencas.tabela"');
    expect(html).toContain('bg-accent');
    expect(html).toContain('text-[12px]');
    expect(html).not.toContain('empresa-plano.cartao');
    expect(html).not.toContain('empresa-pagina.apps');
    expect(html).not.toContain('data-testid="empresa-cadastro"');
    expect(html).not.toContain('Macuxi ERP');

    // 8 colunas oficiais da simulação aprovada
    for (const col of ['Módulo / Licença', 'Em uso', 'Contratadas', 'Adicionais', 'Unit. adicional', 'Subtotal', 'Situação', 'Ações']) {
      expect(html).toContain(`>${col}<`);
    }

    // Stepper − / + em TODAS as 6 linhas (inclusive Vendedor, Gestor e BKO!)
    for (const item of ['vendedor', 'gestor', 'bko', 'promotor', 'pesquisa', 'treinamento']) {
      expect(html).toContain(`data-testid="empresa-licencas.menos-${item}"`);
      expect(html).toContain(`data-testid="empresa-licencas.mais-${item}"`);
      expect(html).toContain(`data-testid="empresa-licencas.contratadas-${item}"`);
    }

    // Selo só na exceção: Regular em texto limpo (ZERO badge verde); No limite (warning) e Inativa (neutral) com selo
    const linVendedor = linhaTabela(html, 'vendedor');
    expect(linVendedor).toContain('No plano: 20 un · R$ 47,50/un');
    expect(linVendedor).toContain('R$ 54,63');
    expect(linVendedor).toContain('Incluso no plano');
    expect(linVendedor).toContain('>14<');
    expect(linVendedor).toContain('>20<');
    expect(linVendedor).toContain('<span class="text-ink-2">Regular</span>');
    expect(linVendedor).not.toContain('bg-success-soft');
    expect(linVendedor).toContain('empresa-licencas.acoes.vendedor');

    const linGestor = linhaTabela(html, 'gestor');
    expect(linGestor).toContain('No plano: 2 un · R$ 66,50/un');
    expect(linGestor).toContain('R$ 76,48');
    expect(linGestor).toContain('No limite');
    expect(linGestor).toContain('bg-warning-soft');

    const linPromotor = linhaTabela(html, 'promotor');
    expect(linPromotor).toContain('Promotor Avulso');
    expect(linPromotor).toContain('Módulo avulso · por licença');
    expect(linPromotor).toContain('R$ 80,00');
    expect(linPromotor).toContain('R$ 240,00');
    expect(linPromotor).toContain('No limite');

    const linTreinamento = linhaTabela(html, 'treinamento');
    expect(linTreinamento).toContain('Inativa');
    expect(linTreinamento).toContain('bg-neutral-soft');

    // Bloco de 4 KPIs horizontais (Plano atual, Licenças adicionais +15%, Módulos avulsos, Total mensal)
    expect(html).toContain('data-testid="empresa-licencas.kpis"');
    expect(html).toContain('data-testid="empresa-licencas.kpi-plano"');
    expect(html).toContain('data-testid="empresa-licencas.kpi-adicionais"');
    expect(html).toContain('data-testid="empresa-licencas.kpi-avulsos"');
    expect(html).toContain('data-testid="empresa-licencas.kpi-total"');
    expect(html).toContain('R$ 1.197,00/mês');
    expect(html).toContain('R$ 340,00/mês');
    expect(html).toContain('R$ 1.537,00/mês');

    // Rodapé único com Salvar alterações (desabilitado sem alterações), Trocar plano e + Adicionar módulo (Treinamento inativo)
    expect(naOrdem(html, 'empresa-pagina.licencas', 'empresa-licencas.tabela', 'empresa-licencas.kpis', 'empresa-licencas.rodape')).toBe(true);
    expect(html).toMatch(/data-testid="empresa-licencas\.salvar"[^>]*disabled/);
    expect(html).toContain('>Salvar alterações<');
    expect(html).toContain('data-testid="empresa-plano.trocar"');
    expect(html).toContain('>Trocar plano<');
    expect(html).toContain('data-testid="empresa-licencas.adicionar-modulo"');
    expect(html).toContain('>+ Adicionar módulo<');
    const rodapeLic = html.slice(html.indexOf('data-testid="empresa-licencas.rodape"'));
    const foraLic = html.slice(0, html.indexOf('data-testid="empresa-licencas.rodape"'));
    expect(rodapeLic).toContain('data-testid="empresa-licencas.atualizar"');
    expect([...rodapeLic.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(1);
    expect([...foraLic.matchAll(/>(?:Atualizar|Atualizando…)<\/button>/g)]).toHaveLength(0);
  });

  it('Licenças com plano excedido e adicionais (+15%): exibe bloco LICENCA_EXCEDIDA, selo danger e totais exatos', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } } });
    qc.setQueryData(
      chaveDaFicha(TENANT),
      fichaExemplo({
        tenant_id: TENANT,
        adicionais: [
          { adicional: 'promotor', quantidade: 2 },
          { adicional: 'pesquisa', quantidade: 3 },
        ],
        licencasAdicionais: { vendedor: 2, gestor: 1 },
        emUso: { vendedor: 21, gestor: 3, bko: 2, promotor: 1, pesquisa: 4, treinamento: 0 },
      }),
    );
    qc.setQueryData(CHAVE_PLANOS, PLANOS_EXEMPLO);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} />
      </QueryClientProvider>,
    );
    expect(html).toContain('data-testid="empresa-licencas.excecoes"');
    expect(html).toContain('LICENCA_EXCEDIDA');
    expect(html).toContain('Ajuste necessário antes de salvar (1)');
    expect(html).toContain('Inative 1 usuário em Ações ▾ → Gerenciar usuários.');
    expect(linhaTabela(html, 'pesquisa')).toContain('Excedida');
    expect(linhaTabela(html, 'pesquisa')).toContain('bg-danger-soft');
    expect(linhaTabela(html, 'vendedor')).toContain('+2');
    expect(linhaTabela(html, 'vendedor')).toContain('R$ 109,26');
    expect(linhaTabela(html, 'vendedor')).toContain('<span class="text-ink-2">Regular</span>');
    expect(html).toContain('R$ 185,74/mês');
    expect(html).toContain('R$ 190,00/mês');
    expect(html).toContain('R$ 1.572,74/mês');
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

  it('admin do cliente (somente leitura no portal): Licenças sem steppers/Salvar/Trocar/Escolher e com link Baixar os apps; Dados cadastrais sem Administradores', () => {
    const lic = renderizar(<EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} timeMacuxi={false} />);
    expect(naOrdem(lic, 'empresa-pagina.licencas', 'empresa-licencas.tabela', 'empresa-pagina.apps')).toBe(true);
    expect(lic).toMatch(/<a data-testid="empresa-pagina.apps" href="\/apps"[^>]*>.*Baixar os apps<\/a>/);
    expect(lic).not.toContain('empresa-licencas.salvar');
    expect(lic).not.toContain('empresa-plano.trocar');
    expect(lic).not.toContain('empresa-licencas.menos-promotor');
    expect(lic).not.toContain('empresa-licencas.acoes.vendedor');

    const sem = renderizar(
      <EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} timeMacuxi={false} />,
      { erroFicha: SEM_ASSINATURA },
    );
    expect(sem).toContain('data-testid="empresa-licencas.tabela"');
    expect(sem).not.toContain('empresa-plano.escolher');
    expect(sem).not.toContain('empresa-licencas.salvar');

    const dados = renderizar(<EmpresaDados tenant={TENANT} fuso="America/Manaus" timeMacuxi={false} />);
    expect(dados).toContain('data-testid="empresa-cadastro"');
    expect(dados).not.toContain('empresa-admins');
  });

  it('empresa sem plano (GET assinatura 404 SEM_ASSINATURA): Tabela Modelo 1 com módulos do portal (sem Core/Integração), Escolher plano e + Adicionar módulo no RodapeFixo', () => {
    const html = renderizar(
      <EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} />,
      { erroFicha: SEM_ASSINATURA },
    );
    expect(html).toContain('data-sem-plano="sim"');
    expect(html).toContain('data-testid="empresa-licencas.tabela"');
    expect(linhaTabela(html, 'vendedor')).toContain('>12<');
    expect(linhaTabela(html, 'vendedor')).toContain('<span class="text-ink-2">Regular</span>');
    expect(linhaTabela(html, 'gestor')).toContain('>0<');
    expect(linhaTabela(html, 'gestor')).toContain('Inativa');
    expect(html).not.toContain('empresa-licencas.linha-core');
    expect(html).not.toContain('empresa-licencas.linha-integracao');
    expect(html).not.toContain('empresa-plano.trocar');
    expect(html).toContain('data-testid="empresa-licencas.salvar"');
    expect(html).toContain('data-testid="empresa-plano.escolher"');
    expect(html).toContain('data-testid="empresa-licencas.adicionar-modulo"');
  });

  it('empresa sem plano com tudo licenciado: Escolher plano como único botão primário no rodapé, sem Salvar nem + Adicionar módulo', () => {
    const todos = (['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'] as const).map((modulo) => ({ modulo, licencas: null }));
    const empresaTodos = { ...EMPRESA_EXEMPLO, modulos: todos };
    const html = renderizar(
      <EmpresaLicencas tenant={TENANT} modulos={todos} empresa={empresaTodos} />,
      { erroFicha: SEM_ASSINATURA },
    );
    expect(html).toContain('data-testid="empresa-plano.escolher"');
    expect(html).toContain('>Escolher plano<');
    expect(html).not.toContain('data-testid="empresa-licencas.salvar"');
    expect(html).not.toContain('data-testid="empresa-licencas.adicionar-modulo"');
    expect(html).toContain('>Treinamento<');
    expect(html).toContain('>Catálogo<');
    expect(html).not.toContain('empresa-licencas.linha-core');
  });

  it('"Escolher plano" só com os planos ligados (MACUXI_PLANOS desligado = 404 de rota sem botão Escolher plano)', () => {
    const html = renderizar(
      <EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} />,
      { erroFicha: ROTA_AUSENTE },
    );
    expect(html).toContain('data-testid="empresa-licencas.tabela"');
    expect(html).not.toContain('empresa-plano.escolher');
    expect(html).not.toContain('empresa-plano.trocar');
    expect(html).not.toContain('Ainda não disponível');
  });

  it('outro erro da ficha (500): exibe ErrorBlock com Tentar de novo, não a tabela sem plano', () => {
    const html = renderizar(
      <EmpresaLicencas tenant={TENANT} modulos={MODULOS} empresa={EMPRESA_EXEMPLO} />,
      { erroFicha: new ErroPortal(500, 'ERRO', 'Falhou.') },
    );
    expect(html).not.toContain('data-testid="empresa-licencas.tabela"');
    expect(html).toContain('Falhou.');
    expect(html).toContain('Tentar de novo');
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
