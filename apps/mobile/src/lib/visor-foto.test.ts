/**
 * RD-0088: visor de foto comum do shell — o pedido do módulo (arquivo da plataforma OU endereço já resolvido), a ida e a
 * volta da rota, o estado sem sinal ("Sem internet") e a matemática do zoom (pinça, arraste, toque duplo).
 */
import { describe, expect, it, vi } from 'vitest';

import { TEXTO_SEM_SINAL_FOTO } from './foto-pdv';
import {
  arquivoDaUri,
  criarResolvedorDoVisor,
  distancia,
  ehToqueDuplo,
  escalaDaPinca,
  escalaDoToqueDuplo,
  ESCALA_MAX,
  ESCALA_TOQUE_DUPLO,
  estadoDoEndereco,
  galeriaValida,
  indiceDoDeslize,
  indiceVizinho,
  limitarDeslocamento,
  limitarEscala,
  MAX_TAMANHO_NOME,
  MAX_TAMANHO_URI,
  pedidoDoVisor,
  ROTA_VISOR_FOTO,
  rotaDoVisor,
  textoContador,
  TOQUE_DUPLO_MS,
  trocaValida,
  uriAceita,
} from './visor-foto';

const ID = '0b9f6c3e-6a7d-4c1e-9f0a-2b3c4d5e6f70';

const CLIENTE = '00000000-0000-4000-8000-000000000002';
const TIPO = '00000000-0000-4000-8000-000000000003';

describe('rota do visor', () => {
  it('T-0200: `trocar` (foto do cliente) vai e volta pela rota; ids em minúsculas', () => {
    const trocar = { cliente_id: CLIENTE.toUpperCase(), foto_tipo_id: TIPO, nome_cliente: 'Cliente Teste' };
    const rota = rotaDoVisor({ arquivo_id: ID, titulo: 'Cliente Teste', subtitulo: 'Fachada · 26/11/2026 14:32', trocar });
    expect(rota.params).toMatchObject({ trocar_cliente: CLIENTE, trocar_tipo: TIPO, trocar_nome: 'Cliente Teste' });
    expect(pedidoDoVisor(rota.params)).toEqual({
      arquivo_id: ID,
      titulo: 'Cliente Teste',
      subtitulo: 'Fachada · 26/11/2026 14:32',
      trocar: { cliente_id: CLIENTE, foto_tipo_id: TIPO, nome_cliente: 'Cliente Teste' },
    });
    const porEndereco = rotaDoVisor({ uri: 'file:///a.jpg', trocar });
    expect(pedidoDoVisor(porEndereco.params)?.trocar).toEqual({ cliente_id: CLIENTE, foto_tipo_id: TIPO, nome_cliente: 'Cliente Teste' });
  });

  it('T-0200: sem `trocar` ou com `trocar` inválido, o visor abre sem a troca', () => {
    expect(pedidoDoVisor(rotaDoVisor({ arquivo_id: ID }).params)).toEqual({ arquivo_id: ID });
    expect(rotaDoVisor({ arquivo_id: ID, trocar: { cliente_id: '../x', foto_tipo_id: TIPO, nome_cliente: 'Cliente Teste' } }).params).toEqual({ arquivo: ID });
    expect(trocaValida({ cliente_id: CLIENTE, foto_tipo_id: 'tipo', nome_cliente: 'Cliente Teste' })).toBeNull();
    expect(trocaValida({ cliente_id: CLIENTE, foto_tipo_id: TIPO, nome_cliente: '  ' })).toBeNull();
    expect(trocaValida({ cliente_id: CLIENTE, foto_tipo_id: TIPO, nome_cliente: 'x'.repeat(MAX_TAMANHO_NOME + 1) })).toBeNull();
    expect(pedidoDoVisor({ arquivo: ID, trocar_cliente: CLIENTE, trocar_tipo: TIPO })).toEqual({ arquivo_id: ID });
  });

  it('foto do PDV (arquivo): ida e volta com título e subtítulo; o id vai em minúsculas', () => {
    const rota = rotaDoVisor({ arquivo_id: ID.toUpperCase(), titulo: 'Atacadinho Cachoeirinha', subtitulo: 'Fachada · 08/11/2026' });
    expect(rota.pathname).toBe(ROTA_VISOR_FOTO);
    expect(pedidoDoVisor(rota.params)).toEqual({ arquivo_id: ID, titulo: 'Atacadinho Cachoeirinha', subtitulo: 'Fachada · 08/11/2026' });
  });

  it('foto do produto (endereço do cache): ida e volta sem mexer no endereço', () => {
    const uri = 'file:///data/user/0/br.com.macuxi.campo/cache/miniaturas/abc-v2.jpg';
    const rota = rotaDoVisor({ uri, titulo: 'Filtro de óleo PSL 55' });
    expect(rota.params).toEqual({ uri, titulo: 'Filtro de óleo PSL 55' });
    expect(pedidoDoVisor(rota.params)).toEqual({ uri, titulo: 'Filtro de óleo PSL 55' });
  });

  it('fonte inválida: a porta recusa e a rota não abre', () => {
    expect(() => rotaDoVisor({ arquivo_id: '../segredo' })).toThrow();
    expect(() => rotaDoVisor({ uri: 'javascript:alert(1)' })).toThrow();
    expect(() => rotaDoVisor({ uri: 'data:image/jpeg;base64,AAAA' })).toThrow();
    expect(pedidoDoVisor({ arquivo: '../segredo' })).toBeNull();
    expect(pedidoDoVisor({ uri: 'ftp://x/y.jpg' })).toBeNull();
    expect(pedidoDoVisor({})).toBeNull();
  });

  it('endereços aceitos: local e de rede; recusa espaços e o que passa do teto', () => {
    expect(uriAceita('file:///a.jpg')).toBe(true);
    expect(uriAceita('content://media/1')).toBe(true);
    expect(uriAceita('https://cdn.exemplo.com/a.jpg')).toBe(true);
    expect(uriAceita('file:///a b.jpg')).toBe(false);
    expect(uriAceita(`https://x/${'a'.repeat(MAX_TAMANHO_URI)}`)).toBe(false);
    expect(uriAceita('')).toBe(false);
  });
});

describe('estado do endereço', () => {
  it('local abre sem sinal; de rede sem sinal mostra a mensagem aprovada', () => {
    expect(estadoDoEndereco('file:///a.jpg', false)).toEqual({ tipo: 'ok', uri: 'file:///a.jpg' });
    expect(estadoDoEndereco('https://x/a.jpg', true)).toEqual({ tipo: 'ok', uri: 'https://x/a.jpg' });
    expect(estadoDoEndereco('https://x/a.jpg', false)).toEqual({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO });
    expect(TEXTO_SEM_SINAL_FOTO).toBe('Sem internet');
  });
});

describe('zoom', () => {
  it('escala entre 1 e 4; valor estranho volta à foto inteira', () => {
    expect(limitarEscala(0.3)).toBe(1);
    expect(limitarEscala(9)).toBe(ESCALA_MAX);
    expect(limitarEscala(2.2)).toBe(2.2);
    expect(limitarEscala(Number.NaN)).toBe(1);
  });

  it('pinça: dedos se afastando o dobro dobram a escala, nos limites', () => {
    expect(distancia({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(escalaDaPinca(1, 100, 200)).toBe(2);
    expect(escalaDaPinca(2, 100, 50)).toBe(1);
    expect(escalaDaPinca(3, 100, 400)).toBe(ESCALA_MAX);
    expect(escalaDaPinca(1, 0, 50)).toBe(ESCALA_MAX); // distância inicial nula não divide por zero
  });

  it('arraste: a borda da foto não passa da borda da área; na foto inteira não há arraste', () => {
    const area = { largura: 400, altura: 600 };
    expect(limitarDeslocamento({ x: 500, y: -900 }, 2, area)).toEqual({ x: 200, y: -300 });
    expect(limitarDeslocamento({ x: 50, y: 20 }, 2, area)).toEqual({ x: 50, y: 20 });
    expect(limitarDeslocamento({ x: 50, y: 20 }, 1, area)).toEqual({ x: 0, y: 0 });
  });

  it('toque duplo: perto no tempo e no lugar; aproxima a inteira e volta a aproximada', () => {
    const a = { x: 100, y: 100, t: 1000 };
    expect(ehToqueDuplo(null, a)).toBe(false);
    expect(ehToqueDuplo(a, { x: 110, y: 105, t: 1000 + TOQUE_DUPLO_MS })).toBe(true);
    expect(ehToqueDuplo(a, { x: 110, y: 105, t: 1001 + TOQUE_DUPLO_MS })).toBe(false);
    expect(ehToqueDuplo(a, { x: 200, y: 100, t: 1100 })).toBe(false);
    expect(escalaDoToqueDuplo(1)).toBe(ESCALA_TOQUE_DUPLO);
    expect(escalaDoToqueDuplo(3)).toBe(1);
  });
});

describe('T-0205: galeria no visor', () => {
  const uris = ['file:///cache/a.foto', 'https://exemplo.test/b.jpg', 'file:///cache/c.foto'];

  it('ida e volta pela rota: lista e índice; sem título nem subtítulo (topo só com ✕ e "n de N")', () => {
    const rota = rotaDoVisor({ uri: uris[1]!, titulo: 'Travex', subtitulo: 'PAF.1434', galeria: { uris, indice: 1 } });
    expect(rota.params).toEqual({ uri: uris[1], galeria: JSON.stringify(uris), indice: '1' });
    expect(pedidoDoVisor(rota.params)).toEqual({ uri: uris[1], galeria: { uris, indice: 1 } });
  });

  it('galeria inválida (regra do SDK ou endereço recusado pelo visor): abre só o `uri`, como hoje', () => {
    const so = { uri: uris[0]!, titulo: 'Travex' };
    expect(rotaDoVisor({ ...so, galeria: { uris, indice: 1 } }).params).toEqual({ uri: uris[0], titulo: 'Travex' }); // uri ≠ uris[indice]
    expect(rotaDoVisor({ ...so, galeria: { uris: [uris[0]!, 'ftp://x/y.jpg'], indice: 0 } }).params).toEqual({ uri: uris[0], titulo: 'Travex' });
    expect(rotaDoVisor({ ...so, galeria: { uris: [], indice: 0 } }).params).toEqual({ uri: uris[0], titulo: 'Travex' });
    expect(galeriaValida({ uri: uris[0]!, galeria: { uris: Array(100).fill(uris[0]!), indice: 0 } })).toBeNull();
    expect(galeriaValida({ uri: uris[0]!, galeria: { uris: Array(99).fill(uris[0]!), indice: 98 } })?.indice).toBe(98);
  });

  it('rota adulterada: JSON ruim, índice fora ou não numérico, item que não é texto → só o `uri`, com título', () => {
    const base = { uri: uris[0]!, titulo: 'Travex' };
    for (const extra of [
      { galeria: '[', indice: '0' },
      { galeria: JSON.stringify(uris), indice: '3' },
      { galeria: JSON.stringify(uris), indice: '-1' },
      { galeria: JSON.stringify(uris), indice: '0.5' },
      { galeria: JSON.stringify([uris[0], 1]), indice: '0' },
      { galeria: JSON.stringify({ uris }), indice: '0' },
      { galeria: JSON.stringify(uris) },
    ]) {
      expect(pedidoDoVisor({ ...base, ...extra })).toEqual(base);
    }
  });

  it('fonte arquivo ignora a galeria', () => {
    expect(rotaDoVisor({ arquivo_id: ID, galeria: { uris, indice: 0 } } as never).params).toEqual({ arquivo: ID });
  });

  it('contador "n de N" a partir de 1', () => {
    expect(textoContador(0, 5)).toBe('1 de 5');
    expect(textoContador(1, 5)).toBe('2 de 5');
  });

  it('índice vizinho para nas pontas', () => {
    expect(indiceVizinho(0, 3, -1)).toBe(0);
    expect(indiceVizinho(0, 3, 1)).toBe(1);
    expect(indiceVizinho(2, 3, 1)).toBe(2);
    expect(indiceVizinho(2, 3, -1)).toBe(1);
  });

  it('deslize: para a esquerda vai à próxima, para a direita à anterior; curto ou mais vertical não troca', () => {
    expect(indiceDoDeslize(1, 3, { x: -100, y: 10 }, 400)).toBe(2);
    expect(indiceDoDeslize(1, 3, { x: 100, y: 10 }, 400)).toBe(0);
    expect(indiceDoDeslize(1, 3, { x: -59, y: 0 }, 400)).toBe(1); // mínimo = 15% de 400 = 60
    expect(indiceDoDeslize(1, 3, { x: -60, y: 0 }, 400)).toBe(2);
    expect(indiceDoDeslize(1, 3, { x: -47, y: 0 }, 0)).toBe(1); // sem medida: mínimo de 48
    expect(indiceDoDeslize(1, 3, { x: -100, y: 120 }, 400)).toBe(1);
    expect(indiceDoDeslize(2, 3, { x: -200, y: 0 }, 400)).toBe(2);
  });
});

describe('T-0205: foto inteira relativa da plataforma na galeria (D3)', () => {
  const A = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const B = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const rel = (id: string) => `/v1/arquivos/${id}`;
  const uris = ['file:///cache/a.foto', rel(A), rel(B)];

  it('`/v1/arquivos/<uuid>` é aceito; outro caminho relativo, miniatura ou id que não é UUID, não', () => {
    expect(uriAceita(rel(A))).toBe(true);
    expect(arquivoDaUri(rel(A.toUpperCase()))).toBe(A);
    expect(uriAceita(`${rel(A)}/miniatura`)).toBe(false);
    expect(uriAceita('/v1/arquivos/123')).toBe(false);
    expect(uriAceita('/v1/orders/x')).toBe(false);
    expect(arquivoDaUri('https://x/v1/arquivos/' + A)).toBeNull();
  });

  it('galeria com uri relativa passa na rota do visor e volta igual', () => {
    const rota = rotaDoVisor({ uri: rel(A), galeria: { uris, indice: 1 } });
    expect(pedidoDoVisor(rota.params)).toEqual({ uri: rel(A), galeria: { uris, indice: 1 } });
  });

  it('chegar na foto relativa chama o carregador uma vez, só para ela; voltar a ela não baixa de novo', async () => {
    const carregar = vi.fn(async (id: string) => ({ tipo: 'ok' as const, uri: `data:image/jpeg;base64,${id}` }));
    const resolver = criarResolvedorDoVisor(carregar);
    expect(resolver(uris[0]!, true)).toEqual({ tipo: 'ok', uri: uris[0] });
    expect(carregar).not.toHaveBeenCalled();
    const p1 = resolver(rel(A), true);
    const p2 = resolver(rel(A), true); // mesmo download em andamento
    expect(await p1).toEqual({ tipo: 'ok', uri: `data:image/jpeg;base64,${A}` });
    expect(await p2).toEqual(await p1);
    expect(resolver(rel(A), false)).toEqual({ tipo: 'ok', uri: `data:image/jpeg;base64,${A}` });
    expect(carregar).toHaveBeenCalledTimes(1);
    expect(carregar).toHaveBeenCalledWith(A);
  });

  it('sem sinal: "Sem internet" sem chamar o carregador; falha não fica guardada', async () => {
    const carregar = vi.fn(async () => ({ tipo: 'erro' as const, mensagem: 'Foto indisponível' }));
    const resolver = criarResolvedorDoVisor(carregar);
    expect(resolver(rel(B), false)).toEqual({ tipo: 'erro', mensagem: TEXTO_SEM_SINAL_FOTO });
    expect(carregar).not.toHaveBeenCalled();
    await resolver(rel(B), true);
    await resolver(rel(B), true);
    expect(carregar).toHaveBeenCalledTimes(2);
  });
});
