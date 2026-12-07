/**
 * Testes estruturais de responsividade mobile do `ModalOrcamentoIaMobile` e `order-sheets.tsx`
 * (ADR 0090, Regra "MENOS É MAIS" e "Botões sempre embaixo e juntos").
 *
 * Prova:
 * - `ModalOrcamentoIaMobile` usa `Folha` de `@macuxi/ui/mobile` com `evitarTeclado` e `rodapeFixo` (nunca `BottomSheet` cru);
 * - Zero `maxHeight: 340` fixo e zero botão `✕` duplicado no topo;
 * - Compacta os chips de atalho em `ScrollView horizontal` quando o teclado está aberto;
 * - `BottomSheet` em `order-sheets.tsx` (`DeleteOrderSheet`, `DecisionSheet`, `PdfSheet`) migrado para `Folha`;
 * - `orders-screen.tsx` usa `timeoutMs: 35_000` na chamada `POST /vendedor/orcamentos/gerar-ia`.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = dirname(fileURLToPath(import.meta.url));
const ler = (rel: string) => readFileSync(resolve(dir, rel), 'utf8');

describe('ModalOrcamentoIaMobile + order-sheets sobre Folha (@macuxi/ui/mobile)', () => {
  it('ModalOrcamentoIaMobile usa Folha com evitarTeclado + rodapeFixo, sem maxHeight fixo e sem ✕ no topo', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    expect(src).toContain("from '@macuxi/ui/mobile'");
    expect(src).toContain('<Folha');
    expect(src).toContain('evitarTeclado');
    expect(src).toContain('rodapeFixo={rodapeBotoes}');
    expect(src).not.toContain('maxHeight: 340');
    expect(src).not.toContain('<BottomSheet');
    expect(src).not.toMatch(/\bfechar=\{\{/);
    expect(src).toContain('horizontal');
    expect(src).toContain('tecladoAberto');
  });

  it('order-sheets.tsx migra BottomSheet para Folha com evitarTeclado e rodapeFixo sem Modal cru', () => {
    const src = ler('./order-sheets.tsx');
    expect(src).toContain('Folha');
    expect(src).toContain('<Folha');
    expect(src).toContain('evitarTeclado={evitarTeclado}');
    expect(src).toContain('rodapeFixo={rodapeFixo}');
    expect(src).not.toContain('<Modal');
  });

  it('orders-screen.tsx envia timeoutMs: 35_000 em POST /vendedor/orcamentos/gerar-ia (acima de 25 s da API)', () => {
    const src = ler('../screens/orders-screen.tsx');
    expect(src).toMatch(/\/vendedor\/orcamentos\/gerar-ia[\s\S]{0,160}timeoutMs:\s*35_000/);
  });

  it('Ícone vetorial oficial de IA (estrelas brilhando) usa react-native-svg sem emoji e está em todos os botões de IA mobile', () => {
    const icone = ler('./icone-ia-estrelas.tsx');
    expect(icone).toContain("from 'react-native-svg'");
    expect(icone).toContain('export function IconeIaEstrelas');
    expect(icone).toContain('export function BotaoIaEstrelas');
    expect(icone).not.toMatch(/[✨⭐🌟🤖]/u);

    const modal = ler('./modal-orcamento-ia.tsx');
    expect(modal).toContain('<BotaoIaEstrelas');
    expect(modal).toContain('testID="ia-orcamento-mobile-gerar"');

    const orders = ler('../screens/orders-screen.tsx');
    expect(orders).toContain('<BotaoIaEstrelas');
    expect(orders).toContain('testID="orders-gerar-ia"');

    const newOrder = ler('../screens/new-order-screen.tsx');
    expect(newOrder).toContain('<BotaoIaEstrelas');
    expect(newOrder).toContain('testID="itens-gerar-sugestao-ia"');
  });

  it('orders-screen.tsx exibe barra inferior única orders-rodape com Novo pedido ACIMA de Gerar orçamento com IA e bloqueia promotor', () => {
    const orders = ler('../screens/orders-screen.tsx');
    expect(orders).toContain('podeExibirNovoPedido');
    expect(orders).toContain('podeExibirBotaoOrcamentoIa');
    expect(orders).toContain('testID="orders-rodape"');
    const idxNovo = orders.indexOf('testID="orders-novo-pedido"');
    const idxIa = orders.indexOf('testID="orders-gerar-ia"');
    expect(idxNovo).toBeGreaterThan(-1);
    expect(idxIa).toBeGreaterThan(idxNovo);
    expect(orders).toContain('<FolhaNovoPedidoInicial');
    expect(orders).toContain('app.prepararNovoPedidoInicial');
  });

  it('ModalOrcamentoIaMobile exibe Cliente + Forma + Prazo ANTES do campo de linguagem natural e envia cliente_id/forma/prazo', () => {
    const modal = ler('./modal-orcamento-ia.tsx');
    const idxSeletor = modal.indexOf('<SeletorClientePagamento');
    const idxCampo = modal.indexOf('testID="ia-orcamento-mobile-campo"');
    expect(idxSeletor).toBeGreaterThan(-1);
    expect(idxCampo).toBeGreaterThan(idxSeletor);
    expect(modal).toContain('cliente_id: clienteId');
    expect(modal).toContain('forma_pagamento_id: formaPagamentoId');
    expect(modal).toContain('prazo_pagamento_id: prazoPagamentoId');
  });

  it('use-vendedor.ts grava aba: itens e prazo_percentual_ajuste em prepararNovoPedidoInicial e salvarRascunhoIa', () => {
    const hook = ler('../state/use-vendedor.ts');
    const blocoNovo = hook.slice(hook.indexOf('const prepararNovoPedidoInicial'), hook.indexOf('const salvarRascunhoIa'));
    expect(blocoNovo).toContain("aba: 'itens'");
    expect(blocoNovo).toContain('prazo_percentual_ajuste:');
    const blocoIa = hook.slice(hook.indexOf('const salvarRascunhoIa'), hook.indexOf('const salvarEdicao'));
    expect(blocoIa).toContain("aba: 'itens'");
    expect(blocoIa).toContain('prazo_percentual_ajuste:');
  });
});
