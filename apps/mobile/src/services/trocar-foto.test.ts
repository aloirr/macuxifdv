/**
 * T-0200 (desenho fotos-cliente §8.2, RN-CORE-81): o ⋮ "Trocar foto" do visor chama o `trocarFotoPdv` do Core com o motor e o
 * item do cliente; o Core abre a folha de foto do PDV do shell (câmera ou galeria), como no "Adicionar" da ficha. Aqui o Core é
 * simulado pelo caminho que ele usa: a captura do shell pede a origem à folha (`pedirOrigemFotoPdv`).
 */
import type { MotorSync } from '@macuxi/platform-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assinarFolhaFotoPdv, pedirOrigemFotoPdv, responderFolhaFotoPdv, type PedidoFolhaFotoPdv } from '@/lib/folha-foto-pdv';

const sim = vi.hoisted(() => ({
  core: {} as Record<string, unknown>,
}));

// o Core simulado: `trocarFotoPdv` ausente (`undefined`) até o teste o pôr
vi.mock('@macuxi/core/app', () => ({
  get trocarFotoPdv() {
    return sim.core.trocarFotoPdv;
  },
}));

import { MSG_FALHA_TROCA, trocaDoCore, trocarFotoDoVisor } from './trocar-foto';

const MOTOR = { nome: 'motor-falso' } as unknown as MotorSync;
const TROCA = { cliente_id: '00000000-0000-4000-8000-000000000002', foto_tipo_id: '00000000-0000-4000-8000-000000000003', nome_cliente: 'Cliente Teste' };

let pedidosDaFolha: (PedidoFolhaFotoPdv | null)[] = [];
let desassinar: () => void = () => undefined;

beforeEach(() => {
  sim.core = {};
  pedidosDaFolha = [];
  desassinar = assinarFolhaFotoPdv((p) => pedidosDaFolha.push(p));
});
afterEach(() => desassinar());

describe('trocarFotoDoVisor', () => {
  it('sem `trocarFotoPdv` exportado pelo Core: sem troca (o visor fica sem o ⋮)', async () => {
    expect(trocaDoCore()).toBeNull();
    expect(await trocarFotoDoVisor(MOTOR, TROCA)).toEqual({ kind: 'erro', mensagem: MSG_FALHA_TROCA });
  });

  it('Trocar abre a folha de foto do PDV; a câmera escolhida segue para o envio do Core', async () => {
    const chamadas: unknown[] = [];
    sim.core.trocarFotoPdv = async (c: unknown, t: unknown) => {
      chamadas.push([c, t]);
      const origem = await pedirOrigemFotoPdv({ titulo: 'Foto da fachada' });
      return origem ? { kind: 'enviada' } : { kind: 'cancelada' };
    };
    const resultado = trocarFotoDoVisor(MOTOR, TROCA);
    await Promise.resolve();
    expect(pedidosDaFolha.at(-1)).toEqual({ titulo: 'Foto da fachada' });
    responderFolhaFotoPdv('camera');
    expect(await resultado).toEqual({ kind: 'enviada' });
    expect(chamadas).toEqual([[{ motor: MOTOR }, TROCA]]);
    expect(pedidosDaFolha.at(-1)).toBeNull();
  });

  it('Cancelar na folha: cancelada, o visor segue aberto sem mensagem', async () => {
    sim.core.trocarFotoPdv = async () => ((await pedirOrigemFotoPdv({ titulo: 'Foto da fachada' })) ? { kind: 'enviada' } : { kind: 'cancelada' });
    const resultado = trocarFotoDoVisor(MOTOR, TROCA);
    await Promise.resolve();
    responderFolhaFotoPdv(null);
    expect(await resultado).toEqual({ kind: 'cancelada' });
  });

  it('erro do Core passa adiante; exceção vira a mensagem padrão', async () => {
    sim.core.trocarFotoPdv = async () => ({ kind: 'erro', mensagem: 'Sem câmera' });
    expect(await trocarFotoDoVisor(MOTOR, TROCA)).toEqual({ kind: 'erro', mensagem: 'Sem câmera' });
    sim.core.trocarFotoPdv = async () => {
      throw new Error('falhou');
    };
    expect(await trocarFotoDoVisor(MOTOR, TROCA)).toEqual({ kind: 'erro', mensagem: MSG_FALHA_TROCA });
  });
});
