/**
 * T-0236 (ADR 0075; paridade 1:1 com o Macuxi ERP): Superadmin `Empresa › Dados cadastrais` em formulário editável
 * direto na tela em grade de 12 colunas (`Identificação`, `Endereço` com botão `Buscar CEP`, `Contato` + `Logo` lado
 * a lado, `Administradores` na largura toda abaixo) e barra fixa `RodapeFixo` (`Salvar`, `Descartar`, `Atualizar pela Receita`).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DadosCadastraisEmpresa } from '@macuxi/platform-sdk';

import { CAMPOS_CADASTRO } from '@/lib/portal-cadastro';

import { CartaoDadosCadastrais, chaveDoCadastro, FormularioDoCadastro } from './cartao-dados-cadastrais';

const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
const DADOS: DadosCadastraisEmpresa = {
  tenant_id: TENANT,
  cnpj: '11222333000181',
  razao_social: 'Distribuidora Uma Ltda',
  nome_fantasia: 'Uma',
  logradouro: null,
  numero: null,
  complemento: null,
  bairro: null,
  municipio: null,
  uf: null,
  cep: null,
  telefone: '9236330000',
  email: 'financeiro@uma.com.br',
  inscricao_estadual: null,
  atualizado_em: '2026-11-01T12:00:00.000Z',
};

function renderizar(no: ReactNode, dados: DadosCadastraisEmpresa | null = DADOS): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (dados) qc.setQueryData(chaveDoCadastro(TENANT), dados);
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{no}</QueryClientProvider>);
}

describe('CartaoDadosCadastrais (T-0236 — formulário direto em 12 colunas)', () => {
  it('renderiza formulário editável direto na página (sem botão Editar nem gaveta), com Identificação, Endereço + IBGE, Atividades (CNAE), Contato + Logo, Dados da Receita, Administradores e RodapeFixo na ordem ERP', () => {
    const html = renderizar(
      <CartaoDadosCadastrais
        tenant={TENANT}
        podeEditarNomeFantasia
        marca={<div data-testid="slot-logo">Cartão Logo</div>}
        administradores={<div data-testid="slot-admins">Cartão Admins</div>}
      />,
    );
    expect(html).toContain('Identificação');
    expect(html).toContain('Endereço');
    expect(html).toContain('Atividades (CNAE)');
    expect(html).toContain('Contato');
    expect(html).toContain('Dados da Receita');
    expect(html).toContain('data-testid="empresa-cadastro.formulario"');
    expect(html).not.toContain('empresa-cadastro.editar');
    expect(html).toContain('data-testid="empresa-cadastro.buscar-cep"');
    expect(html).toContain('>Buscar CEP<');
    expect(html).toContain('data-testid="slot-logo"');
    expect(html).toContain('data-testid="slot-admins"');
    expect(html).toContain('data-testid="empresa-cadastro.receita-leitura"');
    expect(html).toContain('data-testid="empresa-cadastro.rodape"');
    expect(html).toMatch(/data-testid="empresa-cadastro\.salvar"[^>]*disabled/);
    expect(html).toContain('data-testid="empresa-cadastro.receita"');
    expect(html).toMatch(/data-testid="empresa-cadastro\.descartar"[^>]*disabled/);
    expect(html.indexOf('data-testid="empresa-cadastro.salvar"')).toBeLessThan(html.indexOf('data-testid="empresa-cadastro.receita"'));
    expect(html.indexOf('data-testid="empresa-cadastro.receita"')).toBeLessThan(html.indexOf('data-testid="empresa-cadastro.descartar"'));
    expect(html).toContain('Atualizar pela Receita');
    expect(html).toContain('data-testid="empresa-cadastro.alterados"');
  });

  it('carregando: exibe indicador de carregamento sem o formulário nem o rodapé', () => {
    const html = renderizar(<CartaoDadosCadastrais tenant={TENANT} podeEditarNomeFantasia />, null);
    expect(html).not.toContain('empresa-cadastro.formulario');
    expect(html).not.toContain('empresa-cadastro.salvar');
  });

  it('admin do cliente: CNPJ em texto puro de leitura (<p>), caixa Isento, Porte + Regime tributário, IBGE, CNAE e Dados da Receita', () => {
    const html = renderizar(<FormularioDoCadastro tenant={TENANT} dados={DADOS} podeEditarNomeFantasia={false} />);
    expect(html).toMatch(/<p[^>]*data-testid="empresa-cadastro\.campo-cnpj"[^>]*>11\.222\.333\/0001-81<\/p>/);
    expect(html).not.toMatch(/<input[^>]*data-testid="empresa-cadastro\.campo-cnpj"/);
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('font-mono');
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-nome_fantasia"[^>]*disabled/);
    const editaveisVisiveis = CAMPOS_CADASTRO.filter(
      (c) =>
        ![
          'cnae_principal_descricao',
          'situacao_cadastral',
          'situacao_cadastral_data',
          'data_abertura',
          'natureza_juridica',
          'receita_consultada_em',
        ].includes(c),
    );
    for (const c of editaveisVisiveis) expect(html).toContain(`data-testid="empresa-cadastro.campo-${c}"`);
    expect(html).toContain('data-testid="empresa-cadastro.campo-inscricao_estadual_isento"');
    expect(html).toContain('border-field bg-ground');
    expect(html).toContain('Isento');
    expect(html).toContain('>Porte<');
    expect(html).toContain('>Regime tributário<');
    expect(html).not.toContain('Veio da Receita');
    expect(html).not.toContain('(opcional)');
    expect(html).toContain('MEI — Microempreendedor Individual');
    expect(html).toContain('Demais (Médio / Grande porte)');
    expect(html).toContain('Buscar CEP');
    expect(html).toContain('Atualizar pela Receita');
    expect(html).toMatch(/data-testid="empresa-cadastro\.salvar"[^>]*disabled/);
  });

  it('Paridade ERP: IE ISENTO exibe placeholder — na entrada desabilitada e Porte MEI trava Regime tributário em SIMEI', () => {
    const html = renderizar(
      <FormularioDoCadastro
        tenant={TENANT}
        dados={{ ...DADOS, inscricao_estadual: 'ISENTO', porte: 'MEI', data_abertura: '2019-06-10', situacao_cadastral: 'Ativa' }}
        podeEditarNomeFantasia
      />,
    );
    const inputIe = html.match(/<input[^>]*data-testid="empresa-cadastro\.campo-inscricao_estadual"[^>]*>/)?.[0] ?? '';
    expect(inputIe).toContain('disabled');
    expect(inputIe).toContain('placeholder="—"');
    expect(html).not.toContain('value="ISENTO"');
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-inscricao_estadual_isento"[^>]*checked/);
    expect(html).toMatch(/<option[^>]*value="MEI"[^>]*selected/);
    expect(html).toMatch(/<select[^>]*data-testid="empresa-cadastro\.campo-regime_tributario"[^>]*disabled/);
    expect(html).toMatch(/<option[^>]*value="mei"[^>]*selected/);
    expect(html).toContain('10/06/2019');
    expect(html).toContain('Ativa');
  });

  it('time da Macuxi: nome fantasia editável, com o valor salvo; CNPJ segue texto puro de leitura; sem (opcional) repetido', () => {
    const html = renderizar(<FormularioDoCadastro tenant={TENANT} dados={DADOS} podeEditarNomeFantasia />);
    const campo = html.match(/<input[^>]*data-testid="empresa-cadastro\.campo-nome_fantasia"[^>]*>/)?.[0] ?? '';
    expect(campo).toContain('value="Uma"');
    expect(campo).not.toMatch(/\sdisabled(=""|\s|>|\/)/);
    const campoNumero = html.match(/<input[^>]*data-testid="empresa-cadastro\.campo-numero"[^>]*>/)?.[0] ?? '';
    expect(campoNumero).toContain('required');
    expect(html).toMatch(/<p[^>]*data-testid="empresa-cadastro\.campo-cnpj"[^>]*>11\.222\.333\/0001-81<\/p>/);
    expect(html).not.toContain('(opcional)');
  });

  it('empresa sem CNPJ: sem o botão Atualizar pela Receita', () => {
    const html = renderizar(
      <FormularioDoCadastro tenant={TENANT} dados={{ ...DADOS, cnpj: null }} podeEditarNomeFantasia={false} />,
    );
    expect(html).not.toContain('Atualizar pela Receita');
  });
});
