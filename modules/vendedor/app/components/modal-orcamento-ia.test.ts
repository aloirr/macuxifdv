/**
 * Testes estruturais de responsividade mobile do `ModalOrcamentoIaMobile` e `order-sheets.tsx`
 * (ADR 0090, Regra "MENOS É MAIS" e "Botões sempre embaixo e juntos").
 *
 * Prova:
 * - `ModalOrcamentoIaMobile` usa `Folha` de `@macuxi/ui/mobile` com `evitarTeclado` e `rodapeFixo` (nunca `BottomSheet` cru);
 * - Zero `maxHeight: 340` fixo e zero botão `✕` duplicado no topo;
 * - Os atalhos respeitam a largura da folha mesmo com o teclado aberto;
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
  it('a prévia exibe os avisos e opções antes da lista, sem duplicar nem truncar a prova', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    expect(src).toContain('avisosDoRascunhoIa(rascunho)');
    expect(src.match(/avisos\.map\(/g)).toHaveLength(1);
    expect(src.indexOf('avisos.map(')).toBeLessThan(src.indexOf('rascunho.itens.map('));
    expect(src).toContain('it.justificativa_curta');
  });
  it('RN-IA-06: as cinco ações aceitam texto ampliado e as duplas quebram pela largura dos rótulos', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    const botoes = [...src.matchAll(/<Botao(?:IaEstrelas)?\s+testID="ia-orcamento-mobile-([\w-]+)"([\s\S]*?)\/>/g)];
    expect(botoes.map(([, id]) => id)).toEqual(['abrir-revisao', 'refazer', 'fechar', 'gerar', 'cancelar']);
    for (const [, id, props] of botoes) expect(props, id).toMatch(/\bquebrarLinha\b/);
    expect(src).toMatch(/linhaSecundarios: \{ flexDirection: 'row', flexWrap: 'wrap'/);
    expect(src.slice(src.indexOf('const rodapeBotoes'), src.indexOf('const renderAtalhos'))).not.toContain('flex: 1');
  });

  it('a descrição informa que é obrigatória uma vez e o comando de voz conserva o alvo de toque', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    expect(src).toContain('<RotuloCampo somenteVisual obrigatorio>{rotuloDescricao}</RotuloCampo>');
    expect(src).toContain("accessibilityLabel={cotaEsgotada ? 'Descrição do orçamento' : leituraDoRotulo(rotuloDescricao, false, true)}");
    expect(src).toContain('editable={!cotaEsgotada}');
    expect(src).toContain('ESTILO_CAMPO.entrada, ESTILO_CAMPO.entradaObrigatoria');
    expect(src).toMatch(/linhaLabel: \{ flexDirection: 'row', flexWrap: 'wrap'/);
    expect(src).toContain('style={styles.voz}');
    expect(src).toMatch(/voz: \{ minHeight: ALVO_TOQUE, minWidth: ALVO_TOQUE/);
    expect(src).toContain('const texto = solicitacao.trim()');
    expect(src).toContain('texto.length < 3 || pendencia !== null');
  });

  it('a prévia preserva o nome do produto e acomoda os valores na linha seguinte quando necessário', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    const previa = src.slice(src.indexOf('<View style={styles.listaItens}>'), src.indexOf('</Folha>'));
    expect(previa).not.toContain('numberOfLines');
    expect(previa).toContain('style={styles.dadosItem}');
    expect(previa.match(/styles\.valor/g)).toHaveLength(2);
    expect(src).toMatch(/dadosItem: \{ minWidth: '50%', flexBasis: 0, flexGrow: 1/);
    expect(src).toMatch(/valor: \{ maxWidth: '100%', marginLeft: 'auto'/);
    for (const linha of ['linhaItem', 'linhaTotal']) {
      const estilo = src.slice(src.indexOf(`${linha}: {`)).split('}')[0];
      expect(estilo).toContain("flexWrap: 'wrap'");
    }
  });

  it('RN-IA-12: os atalhos quebram dentro da folha e mantêm alvos de 48 dp com e sem teclado', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    const atalhos = src.slice(src.indexOf('const renderAtalhos'), src.indexOf('<Folha'));
    expect(atalhos).toContain('styles.atalho,');
    expect(atalhos).toContain('<View style={styles.atalhos} testID="ia-orcamento-mobile-atalhos">');
    expect(atalhos).not.toMatch(/ScrollView|tecladoAberto|numberOfLines|ellipsizeMode/);
    expect(src).toMatch(/atalhos: \{ flexDirection: 'row', flexWrap: 'wrap'/);
    expect(src).toMatch(/atalho: \{\s*minHeight: ALVO_TOQUE,\s*minWidth: ALVO_TOQUE/);
    const estilo = src.slice(src.indexOf('atalho: {')).split('}')[0];
    expect(estilo).toContain("maxWidth: '100%'");
    expect(estilo).toContain('flexGrow: 1');
    expect(src).toMatch(/atalhoTexto: \{ \.\.\.t\.sub/);
  });

  it('ModalOrcamentoIaMobile usa Folha com evitarTeclado + rodapeFixo, sem maxHeight fixo e sem ✕ no topo', () => {
    const src = ler('./modal-orcamento-ia.tsx');
    expect(src).toContain("from '@macuxi/ui/mobile'");
    expect(src).toContain('<Folha');
    expect(src).toContain('evitarTeclado');
    expect(src).toContain('rodapeFixo={rodapeBotoes}');
    expect(src).not.toContain('maxHeight: 340');
    expect(src).not.toContain('<BottomSheet');
    expect(src).not.toMatch(/\bfechar=\{\{/);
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
    expect(icone).toContain('<Botao {...props} desenharIcone=');
    expect(icone).not.toMatch(/<Pressionavel|estiloDoNivel\(|fonte\.semibold/);
    expect(icone).toContain('<IconeIaEstrelas size={tamanho + 1} color={cor} />');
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

  it('Issue #1478: mantém busca+filtro em direita e Novo pedido + Gerar orçamento com IA em abaixo na faixa clara, sem rodapé fixo', () => {
    const orders = ler('../screens/orders-screen.tsx');
    expect(orders).toContain('podeExibirNovoPedido');
    expect(orders).toContain('podeExibirBotaoOrcamentoIa');
    expect(orders.match(/testID="orders-rodape"/g)).toHaveLength(1);
    expect(orders).not.toContain('barraRodape');
    const cab = orders.indexOf('<CabecalhoTela');
    const inicioDireita = orders.indexOf('direita={', cab);
    const inicioAbaixo = orders.indexOf('abaixo={', inicioDireita);
    const idxBusca = orders.indexOf('testID="orders-busca"');
    const idxFiltro = orders.indexOf('testID="orders-filtro"');
    const idxNovo = orders.indexOf('testID="orders-novo-pedido"');
    const idxIa = orders.indexOf('testID="orders-gerar-ia"');
    expect(inicioDireita).toBeGreaterThan(cab);
    expect(idxBusca).toBeGreaterThan(inicioDireita);
    expect(idxFiltro).toBeGreaterThan(idxBusca);
    expect(inicioAbaixo).toBeGreaterThan(idxFiltro);
    expect(idxNovo).toBeGreaterThan(inicioAbaixo);
    expect(idxIa).toBeGreaterThan(idxNovo);
    expect(idxIa).toBeLessThan(orders.indexOf('<FlatList'));
    expect(orders.match(/testID="orders-busca"/g)).toHaveLength(1);
    expect(orders).toContain('rotulo="Novo pedido"');
    expect(orders).toContain('rotuloAcessivel="Gerar orçamento com IA"');
    expect(orders).toContain('rotuloAcessivel="Novo pedido"');
    expect(orders).toContain('apresentacaoDaIa(width, fontScale)');
    expect(orders).toContain('const empilharCriacao = mostrarBotaoIa && !ia.naLinha');
    expect(orders).toContain('statusIa.usado_mes < statusIa.limite_mes');
    expect(orders).toContain('acessoIa && (mostrarBotaoIa || iaAberta)');
    expect(orders).toContain('reservarMenu={algumaLinhaTemAcoes}');
    expect(orders.match(/testID="orders-selo-sync"/g)).toHaveLength(1);
    expect(orders.indexOf('<FolhaPeriodo')).toBeGreaterThan(orders.indexOf('ListHeaderComponent='));
    expect(orders).toMatch(/mostrarNovoPedido \? \(\s*<View[\s\S]*?testID="orders-novo-pedido"[\s\S]*?setNovoPedidoAberto\(true\)/);
    expect(orders).toMatch(/mostrarBotaoIa \? \(\s*<BotaoIaEstrelas\s+testID="orders-gerar-ia"[\s\S]*?setIaAberta\(true\)/);
    expect(orders).toContain('<FolhaNovoPedidoInicial');
    expect(orders).toContain('app.prepararNovoPedidoInicial');
  });

  it('RN-VEN-48: opções acessíveis junto à linha, sem botão Ações embaixo do pedido', () => {
    const orders = ler('../screens/orders-screen.tsx');
    expect(orders).not.toContain('ROTULO_DO_BOTAO_ACOES');
    expect(orders).toMatch(/linhaCartao: \{\s*flexDirection: 'row'/);
    expect(orders).toMatch(/\{temAcoes \? \(\s*<Pressionavel\s+testID=\{`order-acoes-\$\{o.number \|\| o.id\}`\}[\s\S]*?accessibilityLabel=\{rotuloAcessivelDoBotaoAcoes\(o\)\}[\s\S]*?onAcoes\(o\)[\s\S]*?<Icon name="mais"/);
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
