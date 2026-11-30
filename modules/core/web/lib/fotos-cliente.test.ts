/** RN-CORE-81 (T-0200): regras de tela das fotos do cliente no BKO (legenda, contador, setas, teclado, cartões). */
import { describe, expect, it, vi } from 'vitest';
import type { ResumoFotosCliente } from '../../contracts';
import { acaoDaTecla, cartoesVisiveis, contadorDoAmpliar, legendaDaFoto, ligarTecladoDoAmpliar, ligarUrlDoBlob, prenderTabNoAmpliar, setasDoAmpliar } from './fotos-cliente';

const ID = '11111111-1111-4111-8111-111111111111';
const item = (nome: string, pode_abrir: boolean): ResumoFotosCliente['itens'][number] => ({ tipo_id: ID, nome, obrigatorio: false, sensivel: !pode_abrir, fachada: false, situacao: 'falta', pode_abrir, fotos: [] });

describe('RN-CORE-81: fotos do cliente no BKO', () => {
  it('RN-CORE-81: legenda "data hora · Nome"; sem autor, só data e hora, sem traço', () => {
    expect(legendaDaFoto({ tirada_em: '2026-11-26T18:32:00Z', enviado_por_nome: 'Fulano Teste' }, 'America/Manaus')).toBe('26/11/2026 14:32 · Fulano Teste');
    expect(legendaDaFoto({ tirada_em: '2026-11-26T18:32:00Z', enviado_por_nome: null }, 'America/Manaus')).toBe('26/11/2026 14:32');
  });
  it('RN-CORE-81: "n de 3" só com 2 ou mais fotos', () => {
    expect(contadorDoAmpliar(0, 1)).toBeNull();
    expect(contadorDoAmpliar(1, 3)).toBe('2 de 3');
  });
  it('RN-CORE-81: setas somem nas pontas e com 1 foto', () => {
    expect(setasDoAmpliar(0, 1)).toEqual({ anterior: false, proxima: false });
    expect(setasDoAmpliar(0, 3)).toEqual({ anterior: false, proxima: true });
    expect(setasDoAmpliar(1, 3)).toEqual({ anterior: true, proxima: true });
    expect(setasDoAmpliar(2, 3)).toEqual({ anterior: true, proxima: false });
  });
  it('RN-CORE-81: ← → trocam, param nas pontas, Esc fecha', () => {
    expect(acaoDaTecla('ArrowRight', 0, 3)).toEqual({ tipo: 'ir', indice: 1 });
    expect(acaoDaTecla('ArrowLeft', 2, 3)).toEqual({ tipo: 'ir', indice: 1 });
    expect(acaoDaTecla('ArrowLeft', 0, 3)).toBeNull();
    expect(acaoDaTecla('ArrowRight', 2, 3)).toBeNull();
    expect(acaoDaTecla('Escape', 1, 3)).toEqual({ tipo: 'fechar' });
    expect(acaoDaTecla('a', 1, 3)).toBeNull();
  });
  it('RN-CORE-38: o cartão do tipo que o perfil não abre fica escondido', () => {
    const r: ResumoFotosCliente = { itens: [item('Fachada', true), item('CNH', false)], faltam_obrigatorias: 0 };
    expect(cartoesVisiveis(r).map((c) => c.nome)).toEqual(['Fachada']);
  });
  it('RN-CORE-81: o teclado liga na captura (Esc não fecha a gaveta de trás) e, ao fechar, o foco volta ao gatilho', () => {
    const alvo = new EventTarget();
    const adicionar = vi.spyOn(alvo, 'addEventListener');
    const gatilho = { focus: vi.fn() };
    const aoFechar = vi.fn();
    const aoIr = vi.fn();
    let indice = 1;
    const ponte = { addEventListener: (t: 'keydown', f: (e: never) => void, o: { capture: boolean }) => alvo.addEventListener(t, f as EventListener, o), removeEventListener: (t: 'keydown', f: (e: never) => void, o: { capture: boolean }) => alvo.removeEventListener(t, f as EventListener, o) };
    const desligar = ligarTecladoDoAmpliar(ponte as never, { ler: () => ({ indice, total: 3 }), aoFechar, aoIr, gatilho });
    expect(adicionar.mock.calls[0]?.[2]).toEqual({ capture: true });
    const tecla = (key: string) => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key });
      alvo.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(tecla('ArrowRight')).toBe(true);
    expect(aoIr).toHaveBeenLastCalledWith(2);
    indice = 2;
    expect(tecla('ArrowRight')).toBe(false);
    expect(tecla('Escape')).toBe(true);
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(gatilho.focus).not.toHaveBeenCalled();
    desligar();
    expect(gatilho.focus).toHaveBeenCalledTimes(1);
    tecla('Escape');
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
});

describe('RN-CORE-81: Tab preso no diálogo de ampliar', () => {
  const botao = () => ({ focus: vi.fn() });
  const tab = (shiftKey: boolean, key = 'Tab') => ({ key, shiftKey, preventDefault: vi.fn() });
  it('RN-CORE-81: Tab no último volta ao primeiro; Shift+Tab no primeiro vai ao último; no meio segue o navegador', () => {
    const [a, b, c] = [botao(), botao(), botao()];
    const lista = [a, b, c];
    const e1 = tab(false);
    expect(prenderTabNoAmpliar(e1, lista, c)).toBe(true);
    expect(e1.preventDefault).toHaveBeenCalled();
    expect(a.focus).toHaveBeenCalledTimes(1);
    expect(prenderTabNoAmpliar(tab(true), lista, a)).toBe(true);
    expect(c.focus).toHaveBeenCalledTimes(1);
    const e2 = tab(false);
    expect(prenderTabNoAmpliar(e2, lista, a)).toBe(false);
    expect(e2.preventDefault).not.toHaveBeenCalled();
  });
  it('RN-CORE-81: foco fora do diálogo entra pelo primeiro (Tab) ou pelo último (Shift+Tab); outras teclas passam', () => {
    const [a, b] = [botao(), botao()];
    expect(prenderTabNoAmpliar(tab(false), [a, b], null)).toBe(true);
    expect(a.focus).toHaveBeenCalled();
    expect(prenderTabNoAmpliar(tab(true), [a, b], null)).toBe(true);
    expect(b.focus).toHaveBeenCalled();
    expect(prenderTabNoAmpliar(tab(false, 'Enter'), [a, b], b)).toBe(false);
  });
  it('RN-CORE-81: o endereço local da foto é liberado quando a imagem sai da tela', () => {
    const u = { createObjectURL: vi.fn(() => 'blob:abc'), revokeObjectURL: vi.fn() };
    const aoPronto = vi.fn();
    const desligar = ligarUrlDoBlob(new Blob(['x']), u, aoPronto);
    expect(aoPronto).toHaveBeenLastCalledWith('blob:abc');
    expect(u.revokeObjectURL).not.toHaveBeenCalled();
    desligar();
    expect(u.revokeObjectURL).toHaveBeenCalledWith('blob:abc');
    expect(aoPronto).toHaveBeenLastCalledWith(null);
  });
});
