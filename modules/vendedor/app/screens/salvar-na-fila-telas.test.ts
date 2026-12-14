import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// as telas e o hook importam react-native/React e não rodam no Node: confere no fonte (mesmo padrão de telas-t0101.test.ts)
const fonte = (arquivo: string) => readFileSync(join(__dirname, arquivo), 'utf8').replace(/\r\n/g, '\n');

describe('T-0130 (RN-VEN-30, RF-VEN-04, RN-CORE-23 item 2, RN-VEN-33): salvar pela fila', () => {
  const hook = fonte('../state/use-vendedor.ts');
  const tela = fonte('new-order-screen.tsx');
  const bloco = hook.slice(hook.indexOf('const enviarPedido = useCallback('), hook.indexOf('const unidadesTransportadoras'));

  it('RN-VEN-30: salvar grava na fila com o UUID do aparelho e devolve na hora, sem esperar o envio (com ou sem sinal)', () => {
    expect(bloco).toContain('const id = idDoPedidoNoEnvio(chave, cliente.id, ambiente.novoId())');
    expect(bloco).toContain("motor.enfileirar({ id, entidade: 'pedido'");
    expect(bloco).not.toContain('await motor.enviar()');
    expect(bloco).toContain('return { kind: \'queued\', id }');
  });

  it('RN-CORE-23 item 2: com sinal o envio sobe sozinho, em segundo plano, pela fila comum do motor', () => {
    expect(bloco).toContain('if (!aguardarEnvio && ambiente.online()) void seguirEnvioEmSegundoPlano(id)');
    expect(hook).toContain('(await motor.enviar()).find((x) => x.id === id)');
  });

  it('D-S9-1 (RN-VEN-48): o Enviar do pedido salvo espera o servidor e devolve "sent"; sem sinal ou recusa, "queued"', () => {
    expect(bloco).toContain('aguardarEnvio && ambiente.online() && (await seguirEnvioEmSegundoPlano(id))');
    expect(bloco).toContain("return { kind: 'sent', order: det }");
    expect(hook).toContain('return await enviarPedido(r, cliente, catalogo, chave, true, preparado)');
  });

  it('RN-VEN-30: a recusa da API não descarta o pedido: ele fica na fila como não aceito, para corrigir', () => {
    const fundo = hook.slice(hook.indexOf('const seguirEnvioEmSegundoPlano'), hook.indexOf('const enviarPedido = useCallback('));
    expect(fundo).not.toContain('motor.descartar');
  });

  it('RN-VEN-33: o reenvio usa o mesmo id da fila (o servidor e o motor não duplicam)', () => {
    expect(bloco.match(/ambiente\.novoId\(\)/g)).toHaveLength(1);
    expect(hook).toContain("motor.enviar({ incluirFalhos: true })");
  });

  it('RN-VEN-30: orçamento com ID fecha antes de setSent e tem Pedidos como destino padrão, com ou sem check-in', () => {
    const inicio = tela.indexOf('const irParaPedidosAposSalvar =');
    const salvar = tela.indexOf('const send = async', inicio);
    const fim = tela.indexOf('\n  };', salvar);
    expect(inicio).toBeGreaterThanOrEqual(0);
    expect(salvar).toBeGreaterThan(inicio);
    expect(fim).toBeGreaterThan(salvar);
    const envio = tela.slice(inicio, fim);
    expect(envio).not.toContain('hrefPedido(');
    expect(envio).not.toContain('hrefFichaDoCliente');
    expect(envio).toContain('router.replace(hrefPedidos()');
    expect(envio).toContain("const destino = res.kind === 'sent' ? res.order.id : (res.id ?? null)");
    expect(envio).toMatch(/if \(destino\) \{[^{}]*irParaPedidosAposSalvar\(\);\s*return true;\s*\}/);
    expect(envio.indexOf('irParaPedidosAposSalvar()')).toBeLessThan(envio.indexOf('setSent('));
  });

  it('RF-VEN-04: o detalhe na fila é só de leitura (faixa "Pedido salvo · enviando", sem Editar); o recusado mostra "Corrigir pedido"', () => {
    const d = fonte('order-detail-screen.tsx');
    expect(d).toContain('estadoNaFila(');
    // T-0138: quem decide é acoesDoDetalhe (detalhe-pedido.ts): na fila só PDF; o recusado volta com "Corrigir pedido"
    expect(d).toContain('acoesDoDetalhe({');
    expect(d).toContain('recusado: Boolean(queued?.failed)');
  });

  it('RN-VEN-30 / RN-VEN-39 (T-0141 F.1): a lista Pedidos mostra "Não aceito" e os rascunhos saíram dela (ficam na tela Rascunhos)', () => {
    const l = fonte('orders-screen.tsx');
    expect(l).toContain('statusBadgeDaLinha(o)');
    expect(l).not.toContain('clienteDoRascunho');
    expect(hook).not.toContain('rascunhosSalvosComoPedidos');
    expect(hook).toContain('rascunhosDaLista');
  });
});

describe('T-0130: um componente só para o desconto do item e do pedido', () => {
  it('RN-VEN-02: o item usa o DescontoCompacto do kit, não o CampoAjuste', () => {
    const itens = fonte('../components/novo-pedido-itens.tsx');
    expect(itens).toContain('<DescontoCompacto');
    expect(itens).not.toContain('<CampoAjuste');
  });
});
