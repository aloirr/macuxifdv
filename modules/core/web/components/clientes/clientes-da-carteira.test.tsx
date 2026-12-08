import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Cliente360 } from '../../../contracts';
import { mesmasFormasPagamento, resumoPagamentoCliente } from '../cliente360/pagamento-cliente';
import { novoQueryClient, renderizar } from '../tarefas/api-simulada';
import { JanelaDoCliente } from './clientes-da-carteira';

const ID = '11111111-1111-4111-8111-111111111111';
const ESCOPO = 'sessao-teste';
const FILIAL_1 = '22222222-2222-4222-8222-222222222221';
const FILIAL_2 = '22222222-2222-4222-8222-222222222222';

const FILIAIS = [
  { id: FILIAL_1, codigo: '0001', nome: 'Matriz Manaus', cnpj: null, cidade: 'Manaus', uf: 'AM', padrao: true, ativo: true, external_id: null },
  { id: FILIAL_2, codigo: '0002', nome: 'Filial Boa Vista', cnpj: null, cidade: 'Boa Vista', uf: 'RR', padrao: false, ativo: true, external_id: null },
];

const FORMAS = {
  formas: [
    { codigo: 'BOL', nome: 'Boleto' },
    { codigo: 'PIX', nome: 'Pix' },
  ],
};

function criarDetalhe(overrides: Partial<Cliente360['cliente']> = {}): Cliente360 {
  return {
    cliente: {
      id: ID,
      external_id: null,
      codigo_fdv: 'FDV-10',
      documento: '11222333000181',
      razao_social: 'Auto Peças Norte Ltda',
      nome_fantasia: 'Auto Norte',
      segmento: null,
      telefone: '92999990000',
      email: 'contato@autonorte.com.br',
      logradouro: 'Av. Brasil',
      numero: '100',
      bairro: 'Centro',
      cidade: 'Manaus',
      uf: 'AM',
      cep: '69000000',
      latitude: null,
      longitude: null,
      ativo: true,
      filial_id: FILIAL_1,
      prazo_medio_max_dias: 30,
      formas_pagamento: ['BOL'],
      observacao: null,
      cadastro_incompleto: false,
      cadastro_campos_faltantes: [],
      ...overrides,
    },
    contatos: [],
    enderecos: [],
    financeiro: null,
    resumo_financeiro: null,
    titulos: [],
    historico: [],
    resumo_compras: { ultima_compra_em: null, dias_sem_compra: null, ticket_medio_cents: 0, total_12m_cents: 0, frequencia_media_dias: null },
    ultimas_visitas: [],
  } as unknown as Cliente360;
}

function montarCache(clienteOverrides: Partial<Cliente360['cliente']> = {}) {
  const qc = novoQueryClient();
  qc.setQueryData(['core', 'clientes', 'janela', ESCOPO, ID], criarDetalhe(clienteOverrides));
  qc.setQueryData(['core', 'filiais'], FILIAIS);
  qc.setQueryData(['core', 'formas-pagamento'], FORMAS);
  return qc;
}

describe('FDV-UI-05 e FDV-UI-06: edição interna de Filial e Pagamento na JanelaDoCliente', () => {
  it('substitui links de saída #filial-cliente/#pagamento-cliente por abas internas e mantém Abrir ficha completa', () => {
    const html = renderizar(
      <JanelaDoCliente id={ID} escopo={ESCOPO} fechar={vi.fn()} />,
      ['cliente.filial_editar', 'cliente.pagamento_editar'],
      montarCache(),
    );
    expect(html).toContain('data-testid="clientes.integrado.janela"');
    expect(html).toContain('data-testid="clientes.janela.aba.resumo"');
    expect(html).toContain('data-testid="clientes.janela.aba.filial"');
    expect(html).toContain('data-testid="clientes.janela.aba.pagamento"');
    expect(html).toContain(`href="/cliente?id=${ID}"`);
    expect(html).toContain('Abrir ficha completa');
    expect(html).not.toContain('#filial-cliente');
    expect(html).not.toContain('#pagamento-cliente');
    expect(html).toContain('data-testid="clientes.janela.resumo.filial"');
    expect(html).toContain('30 dias');
    expect(html).toContain('Boleto');
    // ordem F12: Salvar à esquerda, Cancelar ao lado
    expect(html.indexOf('data-testid="clientes.integrado.janela.salvar"')).toBeLessThan(html.indexOf('data-testid="clientes.integrado.janela.cancelar"'));
  });

  it('FDV-UI-05: cliente local COM cliente.filial_editar exibe select editável; cliente do ERP (RN-CORE-39) bloqueia edição', () => {
    const htmlLocal = renderizar(
      <JanelaDoCliente id={ID} escopo={ESCOPO} fechar={vi.fn()} abaInicial="filial" />,
      ['cliente.filial_editar'],
      montarCache({ external_id: null }),
    );
    expect(htmlLocal).toContain('Cadastro do cliente');
    expect(htmlLocal).toContain('data-testid="clientes.janela.filial.escolha"');
    expect(htmlLocal).toContain('0002');
    expect(htmlLocal).toContain('data-testid="clientes.integrado.janela.salvar"');

    const htmlErp = renderizar(
      <JanelaDoCliente id={ID} escopo={ESCOPO} fechar={vi.fn()} abaInicial="filial" />,
      ['cliente.filial_editar'],
      montarCache({ external_id: 'ERP-900' }),
    );
    expect(htmlErp).toContain('Consultar cliente');
    expect(htmlErp).not.toContain('data-testid="clientes.janela.filial.escolha"');
    expect(htmlErp).toContain('data-testid="clientes.janela.filial.texto"');
    expect(htmlErp).toContain('vem do ERP');
    expect(htmlErp).not.toContain('data-testid="clientes.integrado.janela.salvar"');
    expect(htmlErp).toContain('>Fechar<');
  });

  it('FDV-UI-06: perfil COM cliente.pagamento_editar exibe controles editáveis; perfil SEM permissão mantém controles bloqueados/ocultos', () => {
    const htmlComPermissao = renderizar(
      <JanelaDoCliente id={ID} escopo={ESCOPO} fechar={vi.fn()} abaInicial="pagamento" />,
      ['cliente.pagamento_editar'],
      montarCache({ external_id: 'ERP-900' }),
    );
    expect(htmlComPermissao).toContain('Cadastro do cliente');
    expect(htmlComPermissao).toContain('data-testid="clientes.janela.pagamento.prazo"');
    expect(htmlComPermissao).toContain('data-testid="clientes.janela.pagamento.formas"');
    expect(htmlComPermissao).toContain('data-testid="clientes.integrado.janela.salvar"');

    // Perfil que consulta o cliente SEM cliente.pagamento_editar (e sem poder editar filial): controles ocultos/bloqueados
    const htmlSemPermissao = renderizar(
      <JanelaDoCliente id={ID} escopo={ESCOPO} fechar={vi.fn()} abaInicial="pagamento" />,
      [],
      montarCache({ external_id: 'ERP-900' }),
    );
    expect(htmlSemPermissao).toContain('Consultar cliente');
    expect(htmlSemPermissao).toContain('data-testid="clientes.janela.pagamento.leitura"');
    expect(htmlSemPermissao).not.toContain('data-testid="clientes.janela.pagamento.prazo"');
    expect(htmlSemPermissao).not.toContain('type="checkbox"');
    expect(htmlSemPermissao).not.toContain('data-testid="clientes.integrado.janela.salvar"');
    expect(htmlSemPermissao).toContain('>Fechar<');
  });

  it('helpers compartilhados comparam formas e resumem pagamento corretamente e fonte invalida cliente + carteira sem colidir com ?novo=1/?editar=', () => {
    expect(mesmasFormasPagamento(['BOL', 'PIX'], ['PIX', 'BOL'])).toBe(true);
    expect(mesmasFormasPagamento(['BOL'], ['BOL', 'PIX'])).toBe(false);
    expect(resumoPagamentoCliente(null, [], FORMAS.formas)).toEqual({ prazoTexto: 'Sem teto', formasTexto: 'Todas' });
    expect(resumoPagamentoCliente(1, ['BOL', 'PIX'], FORMAS.formas)).toEqual({ prazoTexto: '1 dia', formasTexto: 'Boleto, Pix' });

    const fonte = readFileSync(new URL('./clientes-da-carteira.tsx', import.meta.url), 'utf8');
    expect(fonte).toContain("api(`/core/clientes/${id}/filial`");
    expect(fonte).toContain("api(`/core/clientes/${id}/pagamento`");
    expect(fonte).toContain("qc.invalidateQueries({ queryKey: ['core', 'clientes', 'janela', escopo, id] })");
    expect(fonte).toContain("qc.invalidateQueries({ queryKey: ['core', 'cliente360', id] })");
    expect(fonte).toContain("qc.invalidateQueries({ queryKey: ['core', 'clientes', 'cadastro', escopo] })");
    expect(fonte).toContain('alterado={alterado}');
    // não mexe nos parâmetros ?novo=1/?editar= de JanelaPreCadastro
    expect(fonte).not.toContain("params.get('novo')");
    expect(fonte).not.toContain("params.get('editar')");
  });
});
