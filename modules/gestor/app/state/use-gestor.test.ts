import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { DADOS_VAZIOS } from '../lib/cache';
import { useGestor } from './use-gestor';

const requisitar = vi.fn();
const sincronizar = vi.fn();
const ler = vi.fn();
const gravar = vi.fn();
const setDados = vi.fn();
vi.mock('@macuxi/platform-sdk/react', () => ({
  useAmbiente: () => ({ online: () => true, usuario: () => null, http: { requisitar } }),
  useMotorSync: () => ({ estado: {}, motor: { armazenamentoDoModulo: () => ({ ler, gravar }), sincronizar } }),
}));
vi.mock('@macuxi/ui/mobile', () => ({ useAtualizacaoAutomatica: () => ({}) }));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (inicial: unknown) => [inicial, inicial === DADOS_VAZIOS ? setDados : vi.fn()],
}));

const fila = {
  itens: [{ pedido_id: 'pedido-teste', aprovacoes: [{ motivo: 'credito', pode_decidir: true }] }],
  resumo: { total: 1, para_mim: 1, vencidos: 0, vencendo: 0 },
};
let decidir: ReturnType<typeof useGestor>['decidirAprovacao'];
function Tela() {
  decidir = useGestor().decidirAprovacao;
  return null;
}

beforeEach(() => {
  vi.resetAllMocks();
  requisitar.mockResolvedValue({});
  sincronizar.mockResolvedValue(undefined);
  ler.mockResolvedValue(fila);
  gravar.mockResolvedValue(undefined);
  renderToStaticMarkup(createElement(Tela));
});

it.each(['leitura', 'gravação', 'recarga'])('RN-GES-08 · decisão aceita não é reenviada se falhar a %s local', async (etapa) => {
  const erro = new Error('Armazenamento indisponível');
  if (etapa === 'leitura') ler.mockRejectedValueOnce(erro);
  if (etapa === 'gravação') gravar.mockRejectedValueOnce(erro);
  if (etapa === 'recarga') ler.mockResolvedValueOnce(fila).mockRejectedValue(erro);
  await expect(decidir('pedido-teste', 'aprovar', 'credito', '')).resolves.toEqual({ ok: true });
  expect(requisitar).toHaveBeenCalledExactlyOnceWith('POST', '/vendedor/pedidos/pedido-teste/aprovar', { body: { motivo_aprovacao: 'credito' } });
  const atualizar = setDados.mock.calls[0]![0];
  expect(atualizar({ ...DADOS_VAZIOS, fila }).fila).toMatchObject({ itens: [], resumo: { total: 0, para_mim: 0 } });
  expect(sincronizar).toHaveBeenCalledTimes(1);
});

it('a recusa do servidor mantém a fila local intacta', async () => {
  requisitar.mockRejectedValueOnce(new Error('Decisão recusada'));
  await expect(decidir('pedido-teste', 'aprovar', 'credito', '')).resolves.toMatchObject({ ok: false });
  expect(ler).not.toHaveBeenCalled();
  expect(gravar).not.toHaveBeenCalled();
  expect(setDados).not.toHaveBeenCalled();
  expect(sincronizar).not.toHaveBeenCalled();
});
