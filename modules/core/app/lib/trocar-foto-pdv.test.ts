import { afterEach, describe, expect, it, vi } from 'vitest';
import { definirCapturaFotoPdv } from './foto-fachada';
import { MSG_LEITURA_FOTO_PDV, MSG_TIPO_FOTO_AUSENTE, trocarFotoPdv } from './trocar-foto-pdv';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TIPO = { id: U(3), nome: 'Fachada', sensivel: false, fachada: true };

function motorFalso(tipos: unknown[]) {
  const enfileirar = vi.fn(async (_i: unknown) => ({}));
  const motor = { linhas: async () => tipos, enfileirar, enfileirarArquivo: async () => ({}), enviar: async () => undefined, ambiente: { novoId: () => U(100) } } as never;
  return { motor, enfileirar };
}
afterEach(() => definirCapturaFotoPdv(null));

describe('RN-CORE-81: trocar a foto do visor envia uma nova do mesmo tipo', () => {
  it('RN-CORE-81: acha o tipo no aparelho e enfileira a foto nova do cliente', async () => {
    definirCapturaFotoPdv({ escolher: async () => ({ id: U(7), origem: 'camera', largura_px: 1600, altura_px: 1200 }), camera: async () => null, galeria: async () => null });
    const m = motorFalso([TIPO]);
    expect(await trocarFotoPdv({ motor: m.motor }, { cliente_id: U(2), foto_tipo_id: U(3), nome_cliente: 'Cliente Teste' })).toEqual({ kind: 'enviada' });
    expect(m.enfileirar.mock.calls[0]![0]).toMatchObject({ entidade: 'cliente_foto', detalhe: 'Cliente Teste', payload: { cliente_id: U(2), foto_tipo_id: U(3) } });
  });
  it('RN-CORE-81: tipo que não está no aparelho é erro e não grava nada', async () => {
    const m = motorFalso([]);
    expect(await trocarFotoPdv({ motor: m.motor }, { cliente_id: U(2), foto_tipo_id: U(3), nome_cliente: 'Cliente Teste' })).toEqual({ kind: 'erro', mensagem: MSG_TIPO_FOTO_AUSENTE });
    expect(m.enfileirar).not.toHaveBeenCalled();
  });
  it('RN-CORE-81: falha ao ler o tipo mostra a mensagem da leitura, não a de espaço', async () => {
    const m = motorFalso([]);
    (m.motor as { linhas: () => Promise<never> }).linhas = async () => {
      throw new Error('falhou');
    };
    expect(await trocarFotoPdv({ motor: m.motor }, { cliente_id: U(2), foto_tipo_id: U(3), nome_cliente: 'Cliente Teste' })).toEqual({ kind: 'erro', mensagem: MSG_LEITURA_FOTO_PDV });
    expect(MSG_LEITURA_FOTO_PDV).not.toMatch(/espaço/i);
  });
});
