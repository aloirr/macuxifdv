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
});
