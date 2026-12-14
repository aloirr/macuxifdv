import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// as telas importam react-native e não rodam no Node: confere no fonte (mesmo padrão de telas-t0101.test.ts)
const fonte = (arquivo: string) => readFileSync(join(__dirname, arquivo), 'utf8');

describe('T-0141: correções da revisão de UX e do engenheiro', () => {
  it('regra 7 (RN-PRO-01): a linha "Rascunhos (n)" fica dentro do SePode de pedido.criar, o promotor não a vê', () => {
    const s = fonte('orders-screen.tsx');
    expect(s).toMatch(/<SePode acao="pedido\.criar">\s*<LinhaAtalho\s+testID="orders-rascunhos"/);
  });
  it('D: o vazio da aba Itens é o EstadoVazio da spec ("Nenhum item ainda", ícone search)', () => {
    const s = fonte('new-order-screen.tsx');
    expect(s).toContain('icone="search" titulo="Nenhum item ainda"');
    expect(s).not.toContain('Busque pelo código, descrição ou veículo.');
    expect(s).toContain('Sincronize com sinal para baixar os preços.');
  });
  it('C e G: as folhas de endereço e de "Preços de hoje" usam o ✕ do kit (prop fechar), sem cabeçalho próprio', () => {
    const e = fonte('../components/endereco-pedido.tsx');
    expect(e.match(/fechar=\{\{ rotulo: 'Fechar'/g)).toHaveLength(2);
    expect(e).not.toContain('CabecalhoDaFolha');
    expect(fonte('order-detail-screen.tsx')).toContain("fechar={{ rotulo: 'Fechar', testID: 'precos-fechar' }}");
  });
  it('C.2/C.3: traço entre as opções, CEP em meia largura e borda de foco accent 2', () => {
    const e = fonte('../components/endereco-pedido.tsx');
    expect(e).toContain('i > 0 ? s.opcaoTraco : null');
    expect(e).toMatch(/width: '50%'/);
    expect(e).toMatch(/campoFoco: \{ borderColor: colors\.accent, borderWidth: 2 \}/);
    expect(e).toMatch(/foco === c \? s\.campoFoco : null, erros\[c\] \? s\.campoErro : null/);
  });
  it('C.4 (RN-VEN-42): o selo "Editado neste pedido" vai no Endereço da tabela Entrega do Resumo', () => {
    expect(fonte('../components/novo-pedido-abas.tsx')).toContain('r.endereco_entrega_editado ? `(${TEXTOS_ENDERECO.editadoNestePedido})` : \'\'');
  });
});

describe('MC-1801 e MC-1802: larguras da ficha de pedido', () => {
  it('MC-1801: a coluna do lápis da tabela de itens tem 32 (tamanho tabela do BotaoEditar)', () => {
    expect(fonte('../components/tabelas-pedido.tsx')).toContain("{ id: 'editar', titulo: '', largura: 32 }");
  });
  it('MC-1802: os totais da folha de preços usam rótulo de 200 ("Orçamento (preço de 09/11)")', () => {
    expect(fonte('order-detail-screen.tsx')).toMatch(/testID="precos-totais" larguraRotulo=\{200\}/);
  });
});
