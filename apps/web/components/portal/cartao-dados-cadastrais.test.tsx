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
  it('renderiza formulário editável direto na página (sem botão Editar nem gaveta), com Identificação, Endereço + Buscar CEP, Contato + Logo, Administradores e RodapeFixo', () => {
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
    expect(html).toContain('Contato');
    expect(html).toContain('data-testid="empresa-cadastro.formulario"');
    expect(html).not.toContain('empresa-cadastro.editar');
    expect(html).toContain('data-testid="empresa-cadastro.buscar-cep"');
    expect(html).toContain('>Buscar CEP<');
    expect(html).toContain('data-testid="slot-logo"');
    expect(html).toContain('data-testid="slot-admins"');
    expect(html).toContain('data-testid="empresa-cadastro.rodape"');
    expect(html).toMatch(/data-testid="empresa-cadastro\.salvar"[^>]*disabled/);
    expect(html).toContain('data-testid="empresa-cadastro.receita"');
    expect(html).toContain('Atualizar pela Receita');
    expect(html).toContain('data-testid="empresa-cadastro.alterados"');
    // sem alteração inicial, Descartar não aparece
    expect(html).not.toContain('empresa-cadastro.descartar');
  });

  it('carregando: exibe indicador de carregamento sem o formulário nem o rodapé', () => {
    const html = renderizar(<CartaoDadosCadastrais tenant={TENANT} podeEditarNomeFantasia />, null);
    expect(html).not.toContain('empresa-cadastro.formulario');
    expect(html).not.toContain('empresa-cadastro.salvar');
  });

  it('admin do cliente: CNPJ e nome fantasia desabilitados; as 12 chaves editáveis (com IE Isento e Porte); Buscar CEP; Receita; zero (opcional) e sem font-mono no CNPJ', () => {
    const html = renderizar(<FormularioDoCadastro tenant={TENANT} dados={DADOS} podeEditarNomeFantasia={false} />);
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-cnpj"[^>]*disabled/);
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('font-mono');
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-nome_fantasia"[^>]*disabled/);
    for (const c of CAMPOS_CADASTRO) expect(html).toContain(`data-testid="empresa-cadastro.campo-${c}"`);
    expect(html).toContain('data-testid="empresa-cadastro.campo-inscricao_estadual_isento"');
    expect(html).toContain('Isento');
    expect(html).toContain('>Porte<');
    expect(html).not.toContain('Veio da Receita');
    expect(html).not.toContain('(opcional)');
    expect(html).toContain('MEI — Microempreendedor Individual');
    expect(html).toContain('Demais (Médio / Grande porte)');
    expect(html).toContain('Buscar CEP');
    expect(html).toContain('Atualizar pela Receita');
    expect(html).toMatch(/data-testid="empresa-cadastro\.salvar"[^>]*disabled/);
  });

  it('Simulação Enxuta v4: quando IE é ISENTO e porte está salvo, checkbox inicia marcado, input IE desabilitado exibindo — (sem repetir ISENTO) e porte selecionado', () => {
    const html = renderizar(
      <FormularioDoCadastro
        tenant={TENANT}
        dados={{ ...DADOS, inscricao_estadual: 'ISENTO', porte: 'MEI' }}
        podeEditarNomeFantasia
      />,
    );
    const inputIe = html.match(/<input[^>]*data-testid="empresa-cadastro\.campo-inscricao_estadual"[^>]*>/)?.[0] ?? '';
    expect(inputIe).toContain('disabled');
    expect(inputIe).toContain('value="—"');
    expect(html).not.toContain('value="ISENTO"');
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-inscricao_estadual_isento"[^>]*checked/);
    expect(html).toMatch(/<option[^>]*value="MEI"[^>]*selected/);
  });

  it('time da Macuxi: nome fantasia editável, com o valor salvo; CNPJ segue só leitura; sem (opcional) repetido', () => {
    const html = renderizar(<FormularioDoCadastro tenant={TENANT} dados={DADOS} podeEditarNomeFantasia />);
    const campo = html.match(/<input[^>]*data-testid="empresa-cadastro\.campo-nome_fantasia"[^>]*>/)?.[0] ?? '';
    expect(campo).toContain('value="Uma"');
    expect(campo).not.toMatch(/\sdisabled(=""|\s|>|\/)/);
    expect(html).toMatch(/data-testid="empresa-cadastro\.campo-cnpj"[^>]*disabled/);
    expect(html).not.toContain('(opcional)');
  });

  it('empresa sem CNPJ: sem o botão Atualizar pela Receita', () => {
    const html = renderizar(
      <FormularioDoCadastro tenant={TENANT} dados={{ ...DADOS, cnpj: null }} podeEditarNomeFantasia={false} />,
    );
    expect(html).not.toContain('Atualizar pela Receita');
  });
});
