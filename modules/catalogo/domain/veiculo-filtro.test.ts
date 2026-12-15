import { describe, expect, it } from 'vitest';
import { construirIndiceVeiculos, construirIndiceVeiculosEmLotes, segmentosDeVeiculo, indiceTemVeiculo, restringirIndice } from './veiculo-indice';
import { compatibilidadeDoProduto, contarChipsFiltrar, filtrarPorVeiculo, leveTambemDoVeiculo, navegarCascata, produtosDoModelo, rotulosDoVeiculo, saidaDaCascata, SEM_VEICULO } from './veiculo-filtro';
import { nomesDeVeiculo } from './veiculos';
import { veiculoDaEscolha, type VeiculoEscolhido } from '../contracts';

const VEICULOS = new Set(['gol', 'polo', 'civic', 'fit', 'highline', 'trendline', 'ecosport', 'fox', 'volkswagen', 'honda', 'ford']);
const OPC = { anoAtual: 2026, veiculos: VEICULOS };

const APLICACOES: Record<string, string> = {
  amortecedor: 'VW Gol 2017–2019 1.0/1.6 Highline',
  pastilha: 'VW Gol',
  bucha: 'Polo Classic 2005–2008',
  fluido: '',
  filtro: 'Civic 07–11 · Fit 2003>',
  coxim: 'Volkswagen Gol 2018 1.0 Highline · Gol 2018 1.0 Trendline',
  correia: 'Ford EcoSport 2012–2016 1.6',
  vela: 'Gol 2016–2020 1.0',
  bomba: 'Gol 2020>',
  motor: 'Vedação do cabeçote universal',
};
const indice = () => construirIndiceVeiculos(Object.entries(APLICACOES).map(([id, aplicacao]) => ({ id, aplicacao })), OPC);
const GOL_2018: VeiculoEscolhido = { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: null, versao: null };

describe('RN-CAT-22: índice de veículos', () => {
  it('RN-CAT-22: a barra entre modelos preserva a montadora, as versões, as datas e as cilindradas de cada trecho', () => {
    const trecho = 'VW Gol G5 / G6 1,0 / 1.6 01 / 2013–06/2015';
    const polo = 'Polo Highline / Trendline 1.4 2017';
    const texto = trecho + ' / ' + polo + ' / Honda Fit 1.5 2019';
    const itens = segmentosDeVeiculo(texto, OPC);
    expect(itens.map((s) => texto.slice(s.inicio, s.fim))).toEqual([trecho, polo, 'Honda Fit 1.5 2019']);
    expect(itens).toMatchObject([
      { montadora: 'volkswagen', modelo: 'gol', versoes: ['g5', 'g6'], motores: ['1.0', '1.6'], anos: [2013, 2014, 2015] },
      { montadora: 'volkswagen', modelo: 'polo', versoes: ['highline', 'trendline'], motores: ['1.4'], anos: [2017] },
      { montadora: 'honda', modelo: 'fit', motores: ['1.5'], anos: [2019] },
    ]);
  });
  it('RN-CAT-22: preserva a faixa única no fim de uma lista e os dados antes de uma medida', () => {
    const trecho = 'VW Gol 1.6 / Polo 1.6 2007–2013';
    const medida = 'Honda Fit 1.5 2018 / 15 mm';
    const texto = trecho + ' · ' + medida;
    const itens = segmentosDeVeiculo(texto, OPC);
    expect(itens.map((s) => texto.slice(s.inicio, s.fim))).toEqual([trecho, medida]);
    expect(itens[0]?.anos).toContain(2011);
  });
  it('RN-CAT-22: não transfere as cilindradas do Ka ao EcoSport nem os anos do EcoSport ao Ka', () => {
    const texto = 'Ford EcoSport 4x2 2003–2012 / Ka 1.0/1.6 08/2013';
    expect(segmentosDeVeiculo(texto, OPC)).toMatchObject([
      { modelo: 'ecosport', motores: [], anos: expect.arrayContaining([2003, 2012]) },
      { montadora: 'ford', modelo: 'ka', motores: ['1.0', '1.6'], anos: [2013] },
    ]);
  });
  it('RN-CAT-22: separa modelos com motor sem inventar veículos na lista de motores', () => {
    expect(segmentosDeVeiculo('Gol 1.0 / Polo 1.6', OPC)).toMatchObject([
      { modelo: 'gol', motores: ['1.0'] },
      { modelo: 'polo', motores: ['1.6'] },
    ]);
    const motores = '1.0 Firefly / Fire, 1.3 Firefly / Fire, 1.4 Fire Evo';
    const itens = segmentosDeVeiculo(motores, { ...OPC, veiculos: new Set(['firefly', 'fire']) });
    expect(itens.map((s) => motores.slice(s.inicio, s.fim))).toEqual([motores]);
  });
  it('RN-CAT-22: o segmento tem montadora, modelo, anos, motores e versões, e o "·" separa trechos (RN-CAT-16)', () => {
    const [s] = segmentosDeVeiculo('VW Gol 2017–2019 1.0/1.6 Highline', OPC);
    expect(s).toMatchObject({ montadora: 'volkswagen', modelo: 'gol', anos: [2017, 2018, 2019], motores: ['1.0', '1.6'], versoes: ['highline'] });
    expect(segmentosDeVeiculo('Civic 07–11 · Fit 2003>', OPC).map((x) => x.modelo)).toEqual(['civic', 'fit']);
    expect(segmentosDeVeiculo('Civic 07–11 · Fit 2003>', OPC)[0]!.anos).toContain(2009);
  });
  it('RN-CAT-22: aplicação vazia ou sem nome de veículo não tem segmento (universal)', () => {
    expect(segmentosDeVeiculo('', OPC)).toEqual([]);
    expect(segmentosDeVeiculo('Vedação do cabeçote universal', OPC)).toEqual([]);
  });
  it('RN-CAT-22: modelo sem montadora escrita recebe a mais frequente do mesmo modelo; a grafia de exibição é a mais frequente', () => {
    const i = indice();
    const gol = i.entradas.find((e) => e.produto === 'vela')!;
    expect(gol.montadora).toBe('volkswagen');
    expect(i.nomes.get('gol')).toBe('Gol');
    expect(i.nomes.get('volkswagen')).toBe('Volkswagen');
    expect(indiceTemVeiculo(i)).toBe(true);
    expect(indiceTemVeiculo(construirIndiceVeiculos([{ id: 'a', aplicacao: 'universal' }], OPC))).toBe(false);
  });
  it('RN-CAT-19/20: o modelo sai dos nomes de veículo da base (e o derivado inteiro, CrossFox)', () => {
    const fontes = Array.from({ length: 6 }, (_, k) => ({ nomeEDescricao: `Peça ${k}`, aplicacao: k % 2 ? 'Gol 2012 CrossFox 2010' : 'Gol 2014 Polo 2016' }));
    const veic = nomesDeVeiculo(fontes);
    const [s] = segmentosDeVeiculo('Gol CrossFox 2010', { anoAtual: 2026, veiculos: veic });
    expect(s?.modelo).toBe('gol');
    expect(s?.versoes).toEqual(['crossfox']);
  });
});

describe('RN-CAT-22: índice montado em pedaços (a tela não trava)', () => {
  it('RN-CAT-22: o índice em lotes é igual ao de uma passada e cede o laço entre os pedaços', async () => {
    const fontes = Object.entries(APLICACOES).map(([id, aplicacao]) => ({ id, aplicacao }));
    let cedeu = 0;
    const emLotes = await construirIndiceVeiculosEmLotes(fontes, OPC, { lote: 3, ceder: async () => void cedeu++ });
    const direto = construirIndiceVeiculos(fontes, OPC);
    expect(cedeu).toBe(Math.floor(fontes.length / 3));
    expect(emLotes.entradas).toEqual(direto.entradas);
    expect([...emLotes.doModelo.keys()]).toEqual([...direto.doModelo.keys()]);
    expect([...emLotes.modelosDaMontadora]).toEqual([...direto.modelosDaMontadora]);
  });
});

describe('RN-CAT-22: cascata', () => {
  it('RN-CAT-22: só mostra montadoras e modelos que existem nas aplicações, em ordem alfabética', () => {
    const i = indice();
    const r = navegarCascata(i, {});
    expect(r.nivel).toBe('montadora');
    expect(r.opcoes.map((o) => o.valor)).toEqual(['Ford', 'Volkswagen']);
    const vw = navegarCascata(i, { montadora: 'Volkswagen' });
    expect(vw.trilha.map((p) => [p.nivel, p.automatico])).toEqual([['montadora', false], ['modelo', true]]);
    expect(vw.nivel).toBe('ano');
  });
  it('RN-CAT-22: nível com uma opção só se preenche sozinho e vai na trilha como automático (Ford só tem o EcoSport)', () => {
    const r = navegarCascata(indice(), { montadora: 'Ford' });
    expect(r.trilha).toEqual([
      { nivel: 'montadora', valor: 'Ford', rotulo: 'Ford', automatico: false },
      { nivel: 'modelo', valor: 'EcoSport', rotulo: 'EcoSport', automatico: true },
    ]);
    expect(r.nivel).toBe('ano');
    expect(r.opcoes.map((o) => o.valor)).toEqual(['2016', '2015', '2014', '2013', '2012']);
  });
  it('RN-CAT-22: o ano vem do mais novo ao mais velho; motor e versão só do que existe, e nível sem opção é pulado', () => {
    const i = indice();
    const ano = navegarCascata(i, { montadora: 'Volkswagen', modelo: 'Gol' });
    expect(ano.nivel).toBe('ano');
    expect(ano.opcoes[0]!.valor).toBe('2027');
    expect(navegarCascata(i, { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018 }).opcoes.map((o) => o.valor)).toEqual(['1.0', '1.6']);
    const v = navegarCascata(i, { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: '1.0' });
    expect(v.nivel).toBe('versao');
    expect(v.opcoes.map((o) => o.valor)).toEqual(['Highline', 'Trendline']);
    expect(v.ultimo).toBe(true);
    // EcoSport 2014 não tem versão: nada a escolher depois do motor automático (que vai na trilha, mas não na escolha)
    const eco = navegarCascata(i, { montadora: 'Ford', modelo: 'EcoSport', ano: 2014 });
    expect(eco.nivel).toBeNull();
    expect(eco.trilha.find((p) => p.nivel === 'motor')).toMatchObject({ valor: '1.6', automatico: true });
    expect(eco.escolha).toMatchObject({ motor: null, versao: null });
    expect(eco.rotulos?.curto).toBe('EcoSport 2014');
  });
  it('RN-CAT-15: a busca da folha acha Volkswagen por "vw" e Gol por "gol", sem passar pela montadora', () => {
    const i = indice();
    const apelidos = new Map([['vw', 'Volkswagen']]);
    expect(navegarCascata(i, {}, 'vw', apelidos).busca).toEqual([{ valor: 'Volkswagen', rotulo: 'Volkswagen', apoio: null, nivel: 'montadora' }]);
    expect(navegarCascata(i, {}, 'gol').busca).toEqual([{ valor: 'Gol', rotulo: 'Gol', apoio: 'Volkswagen', nivel: 'modelo' }]);
    expect(navegarCascata(i, {}, 'xyz').busca).toEqual([]);
    expect(navegarCascata(i, {}).busca).toBeNull();
  });
  it('RN-CAT-22: rótulos curto (etiqueta, sem a montadora) e completo (leitor de tela)', () => {
    expect(rotulosDoVeiculo({ montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: '1.0', versao: 'Trendline' })).toEqual({ curto: 'Gol 2018 1.0 Trendline', completo: 'Volkswagen Gol 2018 1.0 Trendline' });
    expect(rotulosDoVeiculo({ montadora: 'Volkswagen' })).toBeNull();
  });
});

describe('RN-CAT-22 (D4): o filtro só restringe pelo que o vendedor escolheu', () => {
  const i = indice();
  const situacao = (id: string, v = GOL_2018) => compatibilidadeDoProduto(i, id, v).situacao;
  const ids = (v: VeiculoEscolhido) => filtrarPorVeiculo(Object.keys(APLICACOES).map((produto_id) => ({ produto_id })), i, v).map((x) => x.produto_id);
  it('RN-CAT-22: com ano escolhido, só entram as peças com um trecho do modelo que inclui o ano (Gol 2018)', () => {
    expect(ids(GOL_2018)).toEqual(['amortecedor', 'coxim', 'vela']);
    expect(situacao('amortecedor', { ...GOL_2018, ano: 2020 })).toBe('nao_serve');
  });
  it('RN-CAT-22: com ano escolhido, a peça só com "VW Gol", sem ano, NÃO aparece', () => {
    expect(situacao('pastilha')).toBe('nao_serve');
    expect(ids(GOL_2018)).not.toContain('pastilha');
  });
  it('RN-CAT-22: sem ano escolhido, aparecem TODAS as peças do modelo, inclusive a sem ano', () => {
    expect(ids({ ...GOL_2018, ano: null })).toEqual(['amortecedor', 'pastilha', 'coxim', 'vela', 'bomba']);
    expect(situacao('pastilha', { ...GOL_2018, ano: null })).toBe('compativel');
  });
  it('RN-CAT-22: versão não escolhida não filtra ("Gol 2017–2019 Highline" aparece em Gol 2018)', () => {
    expect(situacao('amortecedor')).toBe('compativel');
    expect(situacao('coxim', { ...GOL_2018, motor: '1.0' })).toBe('compativel');
  });
  it('RN-CAT-22: versão escolhida: só as peças com aquela versão no trecho; sem versão no trecho, fora', () => {
    expect(ids({ ...GOL_2018, versao: 'Highline' })).toEqual(['amortecedor', 'coxim']);
    expect(situacao('amortecedor', { ...GOL_2018, versao: 'Trendline' })).toBe('nao_serve');
    expect(situacao('vela', { ...GOL_2018, versao: 'Highline' })).toBe('nao_serve');
    expect(ids({ ...GOL_2018, ano: null, versao: 'Trendline' })).toEqual(['coxim']);
  });
  it('RN-CAT-22: motor não escolhido não filtra; motor escolhido exige o motor no trecho (peça sem motor fora)', () => {
    expect(ids({ ...GOL_2018, motor: '1.0' })).toEqual(['amortecedor', 'coxim', 'vela']);
    expect(ids({ ...GOL_2018, motor: '1.6' })).toEqual(['amortecedor']);
    expect(ids({ ...GOL_2018, ano: 2020, motor: '1.0' })).toEqual(['vela']);
    expect(ids({ ...GOL_2018, ano: 2020 })).toEqual(['vela', 'bomba']);
    expect(situacao('correia', { montadora: 'Ford', modelo: 'EcoSport', ano: 2014, motor: '1.0', versao: null })).toBe('nao_serve');
  });
  it('RN-CAT-22: aplicação vazia ou sem veículo é universal e fica fora da lista filtrada', () => {
    expect(situacao('fluido')).toBe('universal');
    expect(situacao('motor')).toBe('universal');
    expect(ids(GOL_2018)).not.toContain('fluido');
  });
  it('RN-CAT-16: "Civic 07–11 · Fit 2003>" com Civic 2015 está fora e com Civic 2009 serve; o outro trecho não vaza', () => {
    const civic: VeiculoEscolhido = { montadora: null, modelo: 'Civic', ano: 2015, motor: null, versao: null };
    expect(situacao('filtro', civic)).toBe('nao_serve');
    expect(situacao('filtro', { ...civic, ano: 2009 })).toBe('compativel');
    expect(situacao('filtro', { montadora: null, modelo: 'Fit', ano: 2020, motor: null, versao: null })).toBe('compativel');
  });
  it('RN-CAT-22: a montadora escolhida diferente da escrita tira o produto', () => {
    expect(situacao('amortecedor', { ...GOL_2018, montadora: 'Ford' })).toBe('nao_serve');
  });
  it('RN-CAT-22: a ordem da lista é a que veio (sem grupos)', () => {
    const r = filtrarPorVeiculo(['vela', 'coxim', 'amortecedor'].map((produto_id) => ({ produto_id })), i, GOL_2018);
    expect(r).toEqual([{ produto_id: 'vela' }, { produto_id: 'coxim' }, { produto_id: 'amortecedor' }]);
  });
  it('RN-CAT-22: o conjunto de partida da lista sem texto são os produtos que citam o modelo', () => {
    expect([...produtosDoModelo(i, { modelo: 'Gol' })].sort()).toEqual(['amortecedor', 'bomba', 'coxim', 'pastilha', 'vela']);
  });
  it('RN-CAT-22 (D3): "Leve também" sem veículo é a lista de hoje; com veículo, só as que passam no filtro e as universais', () => {
    const junto = ['bucha', 'fluido', 'vela', 'amortecedor', 'pastilha'].map((produto_id) => ({ produto_id }));
    expect(leveTambemDoVeiculo(junto, i, null)).toHaveLength(5);
    expect(leveTambemDoVeiculo(junto, i, GOL_2018).map((x) => x.produto_id)).toEqual(['fluido', 'vela', 'amortecedor']);
    expect(leveTambemDoVeiculo(junto, i, { ...GOL_2018, ano: null }).map((x) => x.produto_id)).toEqual(['fluido', 'vela', 'amortecedor', 'pastilha']);
  });
});

describe('RN-CAT-22: as opções de um nível só levam a peças que passam no filtro', () => {
  const base = { 'a': 'VW Gol 2018 1.0', 'b': 'VW Gol 1.6', 'c': 'VW Gol' };
  const i = construirIndiceVeiculos(Object.entries(base).map(([id, aplicacao]) => ({ id, aplicacao })), OPC);
  const gol2018 = { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018 };
  it('RN-CAT-22: com Gol 2018, o Motor oferece só 1.0 (o trecho "Gol 1.6" não tem ano e não passa no filtro)', () => {
    const r = navegarCascata(i, gol2018);
    expect(r.opcoes.map((o) => o.valor).concat(r.trilha.filter((p) => p.nivel === 'motor').map((p) => p.valor))).toEqual(['1.0']);
    const lista = (v: VeiculoEscolhido) => filtrarPorVeiculo(Object.keys(base).map((produto_id) => ({ produto_id })), i, v).map((x) => x.produto_id);
    expect(lista({ ...gol2018, motor: '1.0', versao: null })).toEqual(['a']);
    expect(lista({ ...gol2018, motor: '1.6', versao: null })).toEqual([]); // a opção 1.6 não é mais oferecida: a lista nunca fica vazia por ela
  });
  it('RN-CAT-22: toda opção oferecida em qualquer nível leva a pelo menos uma peça', () => {
    const ids = Object.keys(base).map((produto_id) => ({ produto_id }));
    for (const ano of [null, 2018, 2020]) {
      const r = navegarCascata(i, { montadora: 'Volkswagen', modelo: 'Gol', ...(ano ? { ano } : {}) });
      if (!r.nivel || r.nivel === 'ano') continue;
      for (const o of r.opcoes) {
        const v = veiculoDaEscolha({ ...r.escolha, [r.nivel]: o.valor })!;
        expect(filtrarPorVeiculo(ids, i, v).length).toBeGreaterThan(0);
      }
    }
  });
});

describe('RN-CAT-22: o nível que a cascata preenche sozinha não conta como escolhido (R-20261121-211200)', () => {
  const um = construirIndiceVeiculos(['VW Gol 2018', 'VW Gol', 'VW Gol 2018 1.0'].map((aplicacao, k) => ({ id: `p${k}`, aplicacao })), OPC);
  it('RN-CAT-22: com um ano só na base, "só Gol" mostra todas as peças do Gol (o ano automático não filtra), e o ano fica na trilha', () => {
    const r = navegarCascata(um, { montadora: 'Volkswagen', modelo: 'Gol' });
    expect(r.trilha.find((p) => p.nivel === 'ano')).toMatchObject({ valor: '2018', automatico: true });
    expect(r.escolha.ano).toBeNull();
    const v = veiculoDaEscolha(r.escolha)!;
    expect(filtrarPorVeiculo(['p0', 'p1', 'p2'].map((produto_id) => ({ produto_id })), um, v).map((x) => x.produto_id)).toEqual(['p0', 'p1', 'p2']);
  });
  it('RN-CAT-22: navegarCascata → nível automático → filtrarPorVeiculo: o escolhido pelo vendedor filtra e o automático não', () => {
    const ids = ['p0', 'p1', 'p2'].map((produto_id) => ({ produto_id }));
    const montado = navegarCascata(um, { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018 });
    expect(montado.trilha.find((p) => p.nivel === 'ano')).toMatchObject({ automatico: false });
    expect(filtrarPorVeiculo(ids, um, veiculoDaEscolha(montado.escolha)!).map((x) => x.produto_id)).toEqual(['p0', 'p2']);
    // modelo e montadora automáticos (só há o Gol) seguem na escolha: são o veículo, não um filtro a mais
    const raiz = navegarCascata(um, {});
    expect(raiz.escolha).toMatchObject({ montadora: 'Volkswagen', modelo: 'Gol', ano: null });
  });
});

describe('RN-CAT-22: saidaDaCascata', () => {
  it('RN-CAT-22: sem veículo no índice devolve SEM_VEICULO; com veículo, a cascata e os Recentes', () => {
    expect(saidaDaCascata(construirIndiceVeiculos([{ id: 'a', aplicacao: 'universal' }], OPC), {}, [])).toBe(SEM_VEICULO);
    const r = saidaDaCascata(indice(), { escolha: { montadora: 'Ford' } }, []);
    expect(r).toMatchObject({ disponivel: true, nivel: 'ano', recentes: [] });
  });
});

describe('RN-CAT-22 (D1): chips da Filtrar com contagem', () => {
  const grupos = [
    { grupo: 'sistema' as const, rotulo: 'Sistema', opcoes: [{ id: 's1', nome: 'Suspensão', produtos: new Set(['a', 'b', 'c']) }, { id: 's2', nome: 'Freio', produtos: new Set(['d']) }, { id: 's3', nome: 'Elétrica', produtos: new Set(['z']) }] },
    { grupo: 'linha' as const, rotulo: 'Linha', opcoes: [{ id: 'l1', nome: 'Leve', produtos: new Set(['a', 'b', 'c', 'd']) }] },
    { grupo: 'categoria' as const, rotulo: 'Categoria', opcoes: [{ id: 'c1', nome: 'Amortecedor', produtos: new Set(['a', 'b']) }, { id: 'c2', nome: 'Bucha', produtos: new Set(['c', 'd']) }] },
  ];
  it('RN-CAT-22: a contagem é a da lista de agora; chip com 0 sai e grupo de uma opção só sai', () => {
    const r = contarChipsFiltrar(['a', 'b', 'c', 'd'], grupos, {});
    expect(r.map((g) => g.grupo)).toEqual(['sistema', 'categoria']);
    expect(r[0]!.chips.map((c) => [c.nome, c.contagem])).toEqual([['Suspensão', 3], ['Freio', 1]]);
  });
  it('RN-CAT-22: o chip marcado fica mesmo com 0, e a contagem de um grupo respeita os outros grupos marcados', () => {
    const r = contarChipsFiltrar(['a', 'b', 'c', 'd'], grupos, { sistema: 's3', categoria: 'c1' });
    expect(r.find((g) => g.grupo === 'sistema')!.chips.find((c) => c.id === 's3')).toMatchObject({ contagem: 0, marcado: true });
    const so = contarChipsFiltrar(['a', 'b', 'c', 'd'], grupos, { sistema: 's1' });
    expect(so.find((g) => g.grupo === 'categoria')!.chips.map((c) => [c.nome, c.contagem])).toEqual([['Amortecedor', 2], ['Bucha', 1]]);
  });
  it('RN-CAT-22: em cascata (cruzar: false) o marcado mais fundo não zera os irmãos dos grupos de cima', () => {
    const cascata = [
      { grupo: 'sistema' as const, rotulo: 'Sistema', opcoes: [{ id: 's1', nome: 'Suspensão', produtos: new Set(['a', 'b']) }, { id: 's2', nome: 'Freio', produtos: new Set(['c']) }] },
      { grupo: 'familia' as const, rotulo: 'Grupo', opcoes: [{ id: 'f1', nome: 'Dianteira', produtos: new Set(['a']) }, { id: 'f2', nome: 'Traseira', produtos: new Set(['b']) }] },
    ];
    const marcados = { sistema: 's1', familia: 'f1' };
    expect(contarChipsFiltrar(['a', 'b', 'c'], cascata, marcados).map((g) => g.grupo)).toEqual(['familia']);
    const r = contarChipsFiltrar(['a', 'b', 'c'], cascata, marcados, { cruzar: false });
    expect(r.map((g) => g.grupo)).toEqual(['sistema', 'familia']);
    expect(r[0]!.chips.map((c) => [c.nome, c.contagem, c.marcado])).toEqual([['Suspensão', 2, true], ['Freio', 1, false]]);
    expect(r[1]!.chips.map((c) => [c.nome, c.contagem, c.marcado])).toEqual([['Dianteira', 1, true], ['Traseira', 1, false]]);
  });
});

describe('RN-CAT-22: escopo do cliente (só o que se pode vender a ele)', () => {
  const dentro = new Set(['amortecedor', 'correia']); // Gol Highline e EcoSport
  it('RN-CAT-22: a cascata só mostra o que existe nos produtos do escopo', () => {
    expect(navegarCascata(restringirIndice(indice(), dentro), {}).opcoes.map((o) => o.valor).sort()).toEqual(['Ford', 'Volkswagen']);
    const sem = navegarCascata(restringirIndice(indice(), new Set(['correia'])), {});
    expect(sem.trilha.map((p) => [p.nivel, p.valor, p.automatico])).toEqual([['montadora', 'Ford', true], ['modelo', 'EcoSport', true]]);
    expect(navegarCascata(restringirIndice(indice(), new Set(['amortecedor'])), {}).trilha[0]).toMatchObject({ valor: 'Volkswagen', automatico: true });
  });
  it('RN-CAT-22: a busca da folha só acha modelo que tem produto no escopo', () => {
    const r = restringirIndice(indice(), dentro);
    expect(navegarCascata(r, {}, 'civic').busca).toEqual([]);
    expect(navegarCascata(r, {}, 'gol').busca!.map((o) => o.rotulo)).toEqual(['Gol']);
    expect(navegarCascata(indice(), {}, 'civic').busca!.length).toBeGreaterThan(0);
  });
  it('RN-CAT-22: disponivel só conta o escopo (escopo sem nenhum produto com veículo = sem o botão)', () => {
    expect(indiceTemVeiculo(restringirIndice(indice(), dentro))).toBe(true);
    expect(indiceTemVeiculo(restringirIndice(indice(), new Set(['fluido', 'motor'])))).toBe(false);
    expect(indiceTemVeiculo(restringirIndice(indice(), new Set()))).toBe(false);
  });
  it('RN-CAT-22: produtosDoModelo e a compatibilidade ignoram o que está fora do escopo', () => {
    const r = restringirIndice(indice(), new Set(['amortecedor', 'vela']));
    expect([...produtosDoModelo(r, { modelo: 'Gol' })].sort()).toEqual(['amortecedor', 'vela']);
    expect(produtosDoModelo(indice(), { modelo: 'Gol' }).size).toBeGreaterThan(2);
  });
  it('RN-CAT-22: o índice original não muda e os nomes de exibição são os mesmos', () => {
    const i = indice();
    const antes = i.entradas.length;
    const r = restringirIndice(i, dentro);
    expect(i.entradas).toHaveLength(antes);
    expect(r.nomes).toBe(i.nomes);
    expect(r.entradas.every((e) => dentro.has(e.produto))).toBe(true);
  });
});
