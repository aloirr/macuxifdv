import { criarRelogio } from '@macuxi/comum/relogio';
import {
  ambienteIndisponivel, criarArmazenamentoEmMemoria, criarMotorSync, criarRegistroSync, criarServidorSyncSimulado,
  defineModule, definirEntidadeSync, type MotorSync,
} from '@macuxi/platform-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useLoja } from './use-loja';

// O hook roda no Node sem câmera ou dispositivo. Mantém o estado e repete o efeito apenas se uma dependência mudar.
type Slot = { deps: readonly unknown[]; valor: unknown };
let slots: Slot[];
let posicao: number;
let atual: MotorSync;
vi.mock('react', () => {
  function memo<T>(calcular: () => T, deps: readonly unknown[]) {
    const i = posicao++;
    const anterior = slots[i];
    if (anterior && deps.length === anterior.deps.length && deps.every((d, j) => Object.is(d, anterior.deps[j]))) return anterior.valor as T;
    const valor = calcular();
    slots[i] = { deps, valor };
    return valor;
  }
  return {
    useMemo: memo,
    useCallback: (fn: unknown, deps: unknown[]) => memo(() => fn, deps),
    useRef: (inicial: unknown) => memo(() => ({ current: inicial }), []),
    useState: (inicial: unknown) => {
      const ref = memo(() => ({ valor: inicial }), []);
      return [ref.valor, (v: unknown) => { ref.valor = v; }];
    },
    useEffect: (efeito: () => void | (() => void), deps: unknown[]) => {
      const anterior = slots[posicao]?.valor as (() => void) | undefined;
      memo(() => { anterior?.(); return efeito(); }, deps);
    },
  };
});
vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({ motor: atual, estado: atual.estado() }),
  useAmbiente: () => atual.ambiente,
}));
beforeEach(() => { slots = []; });

function render() {
  posicao = 0;
  return useLoja();
}
async function carregar() {
  render();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return render();
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const relogio = criarRelogio({ agora: '2026-11-03T14:00:00Z' });
const entrada = (n: number) => ({
  id: id(n), entidade: 'visita', rotulo: 'Check-in',
  payload: { id: id(n), cliente_id: id(n + 10), checkin_em: relogio.agora().toISOString(), extra: false },
});

async function entrar(usuarioId = id(1)) {
  const registro = criarRegistroSync([
    defineModule({ id: 'core', versao: '1.0.0', perfis: ['promotor'], sync: ['visita', 'visita_checkout'] }),
    defineModule({ id: 'promotor', versao: '1.0.0', depende: ['core'], perfis: ['promotor'], sync: ['visita_loja'] }),
  ]);
  for (const nome of ['visita', 'visita_checkout', 'visita_loja']) {
    registro.registrar(definirEntidadeSync({
      nome, modulo: nome === 'visita_loja' ? 'promotor' : 'core', direcao: nome === 'visita' ? 'ambos' : 'push',
      conflito: 'servidor_vence', schema: z.object({}).passthrough(),
    }));
  }
  const usuario = { id: usuarioId, nome: 'Promotor de teste', perfil: 'promotor' as const };
  const servidor = criarServidorSyncSimulado(registro, { modulosAtivos: ['core', 'promotor'] });
  let segundos = 0;
  const agora = () => relogio.relativo({ segundos });
  servidor.relogio = agora;
  const motor = criarMotorSync({
    registro, armazenamento: criarArmazenamentoEmMemoria(), transporte: servidor, agora,
    ambiente: { ...ambienteIndisponivel(), online: () => true, usuario: () => usuario, novoId: () => id(90) },
  });
  await motor.aplicarModulosAtivos(['core', 'promotor']);
  atual = motor;
  async function ler(encerrada = false) {
    const visita = {
      ...entrada(3).payload, usuario_id: usuarioId, checkout_em: encerrada ? agora().toISOString() : null,
      updated_at: agora().toISOString(), deleted_at: null,
    };
    servidor.linhas.visita = [visita];
    segundos += 4;
    expect(await motor.sincronizar()).toBe(true);
  }
  return { motor, ler };
}

describe('RN-PRO-02 · Loja acompanha a visita do Core', () => {
  it('mantém a visita pendente, aceita antes da leitura e confirmada pela leitura', async () => {
    const { motor, ler } = await entrar();
    await motor.enfileirar(entrada(3));
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
    await motor.enviar();
    expect(motor.estado().fila).toHaveLength(0);
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
    await ler();
    expect(motor.estado().aceitos).toHaveLength(0);
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
  });

  it('permite iniciar coletas ao abrir a aba depois do aceite e antes da leitura', async () => {
    const { motor } = await entrar();
    await motor.enfileirar(entrada(3));
    await motor.enviar();
    const loja = await carregar();
    expect(loja.loja?.id).toBe(id(13));
    expect(await loja.iniciar()).toBeNull();
    expect((await carregar()).visita?.visita_id).toBe(id(3));
  });

  it('reage ao aceite mesmo com fila vazia e sem mudança de sincronizado_em', async () => {
    const { motor } = await entrar();
    const fila = motor.estado().fila;
    expect((await carregar()).checkin).toBeNull();
    await motor.enfileirar(entrada(3));
    await motor.enviar();
    // Isola a mudança em aceitos no snapshot da tela. A fila vazia conserva a mesma referência.
    vi.spyOn(motor, 'estado').mockReturnValue({ ...motor.estado(), fila });
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
  });

  it('acompanha a substituição do item da fila mantendo a quantidade', async () => {
    const { motor } = await entrar();
    await motor.enfileirar(entrada(3));
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
    await motor.descartar(id(3));
    await motor.enfileirar(entrada(5));
    expect((await carregar()).checkin?.visita_id).toBe(id(5));
  });

  it('uma leitura antiga vazia não apaga a visita que a sincronização acabou de trazer', async () => {
    const { motor, ler } = await entrar();
    let liberar!: () => void;
    const atraso = new Promise<void>((resolve) => { liberar = resolve; });
    const loja = await carregar();
    vi.spyOn(motor, 'linhas').mockImplementationOnce(async () => { await atraso; return []; });
    const anterior = loja.recarregar();
    await ler();
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
    liberar();
    await anterior;
    expect(render().checkin?.visita_id).toBe(id(3));
  });

  it('o checkout pendente, aceito e lido mantém encerrada a visita já recebida', async () => {
    const { motor, ler } = await entrar();
    await ler();
    expect((await carregar()).checkin?.visita_id).toBe(id(3));
    await motor.enfileirar({ id: id(4), entidade: 'visita_checkout', rotulo: 'Checkout', payload: { visita_id: id(3) } });
    expect((await carregar()).checkin).toBeNull();
    await motor.enviar();
    expect(motor.estado().aceitos[0]?.entidade).toBe('visita_checkout');
    expect((await carregar()).checkin).toBeNull();
    await ler(true);
    expect(motor.estado().aceitos).toHaveLength(0);
    expect((await carregar()).checkin).toBeNull();
  });

  it('trocar o motor do usuário esconde a loja anterior mesmo durante a nova leitura', async () => {
    const { motor } = await entrar();
    await motor.enfileirar(entrada(3));
    const antiga = await carregar();
    expect(antiga.loja?.id).toBe(id(13));
    const outra = await entrar(id(2));
    await outra.motor.enfileirar(entrada(5));
    expect(render()).toMatchObject({ carregado: false, checkin: null, loja: null });
    expect((await carregar()).loja?.id).toBe(id(15));
    await antiga.recarregar();
    expect(render().loja?.id).toBe(id(15));
  });
});
