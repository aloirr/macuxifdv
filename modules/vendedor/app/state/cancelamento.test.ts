import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { avisoDeCancelamento } from '../lib/textos-pedido';
import { useVendedor } from './use-vendedor';

const sim = vi.hoisted(() => ({
  perfil: 'vendedor', tipo: 'pedido', status: 'approved' as string | null,
  post: vi.fn(), sincronizar: vi.fn(), online: true, falhaNaLeitura: false,
  naFila: false, descartar: vi.fn(), removerExibicao: vi.fn(),
}));

vi.mock('@macuxi/platform-sdk/react', () => ({
  useMotorSync: () => ({
    motor: { armazenamentoDoModulo: () => ({}), sincronizar: sim.sincronizar, descartar: sim.descartar },
    estado: {
      fila: sim.naFila ? [{ id: 'p1', modulo: 'vendedor', entidade: 'pedido', situacao: 'falhou', payload: { id: 'p1', items: [] } }] : [],
      aceitos: [],
    },
  }),
  useAmbiente: () => ({
    online: () => sim.online, parametros: () => ({}), http: { requisitar: sim.post },
    usuario: () => ({ id: 'u1', nome: 'Responsável', fuso: 'America/Manaus', perfil: sim.perfil }),
  }),
}));
vi.mock('../lib/migrar-salvos', () => ({ migrarSalvosGuardados: async () => [] }));
vi.mock('../lib/repositorio', async (importar) => {
  const original = await importar<typeof import('../lib/repositorio')>();
  return { ...original, criarRepositorio: () => ({ carregar: async () => original.DADOS_VAZIOS, removerExibicao: sim.removerExibicao }) };
});
vi.mock('../lib/pull', async (importar) => {
  const original = await importar<typeof import('../lib/pull')>();
  return {
    ...original,
    lerLinhas: async () => {
      if (sim.falhaNaLeitura) throw new Error('Falha na leitura local');
      return {
        ...original.LINHAS_VAZIAS,
        pedidos: sim.status ? [{ id: 'p1', status: sim.status, tipo: sim.tipo }] : [],
      };
    },
  };
});

async function abrir() {
  let app!: ReturnType<typeof useVendedor>;
  function Tela() {
    app = useVendedor();
    return null;
  }
  renderToStaticMarkup(createElement(Tela));
  await app.recarregar();
  return app;
}

describe('RN-VEN-31, RN-VEN-48: retorno da confirmação na lista e no detalhe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(sim, { naFila: false, perfil: 'vendedor', tipo: 'pedido', status: 'approved', online: true, falhaNaLeitura: false });
    sim.post.mockReset().mockResolvedValue({ id: 'p1', status: 'sent_to_erp', cancelamento_solicitado: true });
    sim.sincronizar.mockReset().mockResolvedValue(false);
  });

  it.each(['vendedor', 'supervisor', 'gerente'])('preserva a solicitação se o ERP recebeu o pedido entre a leitura e o toque, perfil %s', async (perfil) => {
    sim.perfil = perfil;
    const app = await abrir();
    sim.sincronizar.mockRejectedValueOnce(new Error('Atualização atrasada'));
    const resultado = await app.excluirPedido('p1', '  Motivo  ');
    expect(sim.post).toHaveBeenCalledWith('POST', '/vendedor/pedidos/p1/cancelar', { body: { motivo: 'Motivo' } });
    expect(sim.sincronizar).toHaveBeenCalledOnce();
    expect(resultado).toBe('solicitado_ao_erp');
    expect(avisoDeCancelamento({ resultado })).toBe('Cancelamento do pedido solicitado ao ERP');
    expect(avisoDeCancelamento({ resultado, numero: '000003' })).toBe('Cancelamento do pedido 000003 solicitado ao ERP');
  });

  it('o POST prevalece se o pedido sair da cópia do aparelho antes do retorno', async () => {
    const app = await abrir();
    sim.status = null;
    await expect(app.excluirPedido('p1', '')).resolves.toBe('solicitado_ao_erp');
  });

  it.each([
    { resposta: { id: 'p1', status: 'sent_to_erp', cancelamento_solicitado: true }, esperado: 'solicitado_ao_erp' },
    { resposta: { id: 'p1', status: 'cancelled' }, esperado: 'cancelado' },
  ])('mantém $esperado sem novo POST se a leitura após a confirmação falhar', async ({ resposta, esperado }) => {
    const app = await abrir();
    sim.post.mockResolvedValueOnce(resposta);
    sim.falhaNaLeitura = true;
    await expect(app.excluirPedido('p1', '')).resolves.toBe(esperado);
    expect(sim.post).toHaveBeenCalledOnce();
  });

  it('usa a confirmação definitiva quando a atualização já traz a resposta do ERP', async () => {
    const app = await abrir();
    sim.status = 'cancelled';
    await expect(app.excluirPedido('p1', '')).resolves.toBe('cancelado');
  });

  it.each(['pedido', 'orcamento'])('confirma o cancelamento imediato de %s mesmo com atualização atrasada', async (tipo) => {
    sim.tipo = tipo;
    sim.post.mockResolvedValueOnce({ id: 'p1', status: 'cancelled' });
    const app = await abrir();
    const resultado = await app.excluirPedido('p1', '');
    expect(sim.post).toHaveBeenCalledWith('POST', '/vendedor/' + (tipo === 'orcamento' ? 'orcamentos' : 'pedidos') + '/p1/cancelar', { body: {} });
    expect(resultado).toBe('cancelado');
    expect(avisoDeCancelamento({ resultado, ehOrcamento: tipo === 'orcamento' })).toBe(tipo === 'orcamento' ? 'Orçamento cancelado' : 'Pedido cancelado');
  });

  it('a remoção do recusado na fila continua local e não depende de conexão', async () => {
    Object.assign(sim, { online: false, naFila: true, status: null });
    const app = await abrir();
    const resultado = await app.excluirPedido('p1', '');
    expect(resultado).toBe('removido_da_fila');
    expect(sim.descartar).toHaveBeenCalledWith('p1');
    expect(sim.removerExibicao).toHaveBeenCalledWith('p1');
    expect(sim.post).not.toHaveBeenCalled();
    expect(sim.sincronizar).not.toHaveBeenCalled();
    expect(avisoDeCancelamento({ resultado })).toBe('Pedido removido da fila do aparelho');
  });

  it('mantém bloqueio sem rede e propaga a recusa do servidor sem anunciar sucesso', async () => {
    const app = await abrir();
    sim.online = false;
    await expect(app.excluirPedido('p1', '')).rejects.toThrow('Sem sinal para cancelar');
    expect(sim.post).not.toHaveBeenCalled();
    sim.online = true;
    sim.post.mockRejectedValueOnce(new Error('Não autorizado'));
    await expect(app.excluirPedido('p1', '')).rejects.toThrow('Não autorizado');
    expect(sim.sincronizar).not.toHaveBeenCalled();
  });
});
