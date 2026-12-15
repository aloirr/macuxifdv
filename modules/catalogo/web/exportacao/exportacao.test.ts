import { describe, expect, it } from 'vitest';
import { protegerFormula } from '@macuxi/comum/csv';
import { csvDoCatalogo } from './excel';
import { DADOS_EXEMPLO } from './exemplo';
import { DadosExportacao, ProdutoExportacao, type DadosExportacao as Dados } from './formato';
import { caminhoDoProduto, COLUNAS, escopoDoNivel, montarCatalogo, rotuloDoEscopo, sistemasDisponiveis, sumario } from './layout';
import { htmlDoCatalogo, nomeArquivoCatalogo } from './pdf';
import { podeExportarCatalogo } from './permissao';

const base = DADOS_EXEMPLO.produtos[1]!;
const com = (p: Partial<typeof base>): Dados => ({ marcas: DADOS_EXEMPLO.marcas, truncado: false, produtos: [{ ...base, ...p }] });

describe('RF-CAT-09: layout do catálogo', () => {
  it('RF-CAT-09: colunas Código · Aplicação · Oferece junto · Equivale a', () => {
    expect([...COLUNAS]).toEqual(['Código', 'Aplicação', 'Oferece junto', 'Equivale a']);
  });
  it('RF-CAT-09: agrupa por sistema › grupo › linha em ordem pt-BR, sem hierarquia no fim, itens por código', () => {
    const c = montarCatalogo(DADOS_EXEMPLO);
    expect(c.map((s) => `${s.sistema}>${s.grupo}>${s.linha}`)).toEqual(['Elétrico>Ignição>Linha Pesada', 'Freios>Discos>Linha Leve', 'Sem sistema>Sem grupo>Sem linha']);
    expect(c[1]!.itens.map((i) => i.codigo)).toEqual(['AB 1000', 'CB 3401']);
  });
  it('RF-CAT-09: oferece junto resolve ids, ignora desconhecido e o próprio; equivale a usa a marca ou só o código', () => {
    const i = montarCatalogo(DADOS_EXEMPLO)[1]!.itens[1]!;
    expect(i.oferece_junto).toEqual(['AB 1000']);
    expect(i.equivale_a).toEqual(['Marca Alfa A-100', 'Z-9']);
    expect(i.aplicacao).toBe('Dianteiro\nLado esquerdo');
  });
  it('RN-CAT-09: marca fora da lista de ativas usa o retrato marca_nome da referência', () => {
    const i = montarCatalogo(com({ referencias: [{ marca_id: 'inativa', marca_nome: 'Marca Gama', codigo: 'G-1' }, { marca_id: 'm2', marca_nome: 'Nome antigo', codigo: 'B-2' }] }))[0]!.itens[0]!;
    expect(i.equivale_a).toEqual(['Marca Gama G-1', 'Marca Beta B-2']);
  });
  it('RN-CAT-09: o código sem marca aparece sozinho na planilha e no PDF', () => {
    const dados = DadosExportacao.parse(com({ referencias: [{ marca_id: null, marca_nome: null, codigo: 'R-100' }] }));
    const catalogo = montarCatalogo(dados);
    expect(catalogo[0]?.itens[0]?.equivale_a).toEqual(['R-100']);
    expect(csvDoCatalogo(catalogo)).toContain('R-100');
    expect(htmlDoCatalogo(catalogo, { empresa: 'Teste', tz: 'UTC', gerado_em: '2026-12-01T12:00:00Z' })).toContain('<td>R-100</td>');
  });
  it('RN-CAT-11: aplicação nula vira vazio e texto acima de 20.000 é cortado', () => {
    expect(montarCatalogo(com({ aplicacao: null }))[0]!.itens[0]!.aplicacao).toBe('');
    expect(montarCatalogo(com({ aplicacao: 'a'.repeat(20_001) }))[0]!.itens[0]!.aplicacao).toHaveLength(20_000);
  });
  it('RN-CAT-09: no máximo 32 referências e 5 oferece junto na saída', () => {
    const ids = Array.from({ length: 8 }, (_, n) => ({ ...base, id: `c${n}`, codigo: `C${n}` }));
    const dados: Dados = {
      marcas: DADOS_EXEMPLO.marcas,
      truncado: false,
      produtos: [{ ...base, id: 'x', codigo: 'X', oferece_junto: ids.map((p) => p.id), referencias: Array.from({ length: 33 }, (_, n) => ({ marca_id: 'm1', marca_nome: null, codigo: `R${n}` })) }, ...ids],
    };
    const i = montarCatalogo(dados)[0]!.itens.find((it) => it.codigo === 'X')!;
    expect(i.oferece_junto).toHaveLength(5);
    expect(i.equivale_a).toHaveLength(32);
  });
  it('RN-CAT-09 e RN-CAT-11: o CSV e o HTML de impressão preservam o fim da aplicação e a última referência', () => {
    const aplicacao = 'Á'.repeat(19_995) + '🛠 FIM';
    const referencias = Array.from({ length: 32 }, (_, i) => ({ marca_id: 'm1', marca_nome: null, codigo: `REF-${i + 1}` }));
    const secoes = montarCatalogo(com({ aplicacao, referencias }));
    for (const texto of [csvDoCatalogo(secoes), htmlDoCatalogo(secoes, { empresa: 'Teste', tz: 'UTC', gerado_em: '2026-11-07T02:30:00Z' })]) {
      expect(texto).toContain(aplicacao);
      expect(texto).toContain('REF-32');
    }
  });
  it('T-0223: sistemas em ordem alfabética pt-BR (acento e maiúscula não mudam a ordem) com "Sem sistema" no fim', () => {
    const nomes = ['Suspensão', 'água', 'Arrefecimento', 'Zênite', null];
    const dados: Dados = { ...DADOS_EXEMPLO, produtos: nomes.map((sistema) => ({ ...base, hierarquia: { ...base.hierarquia, sistema } })) };
    expect(sistemasDisponiveis(dados)).toEqual(['água', 'Arrefecimento', 'Suspensão', 'Zênite', 'Sem sistema']);
  });
  it('RF-CAT-09: filtra por sistema e lista os sistemas disponíveis', () => {
    expect(sistemasDisponiveis(DADOS_EXEMPLO)).toEqual(['Elétrico', 'Freios', 'Sem sistema']);
    expect(montarCatalogo(DADOS_EXEMPLO, { sistema: 'Freios' })).toHaveLength(1);
  });
  it('RF-CAT-09: sumário conta itens por linha e o total', () => {
    expect(sumario(montarCatalogo(DADOS_EXEMPLO))).toEqual({
      linhas: [
        { sistema: 'Elétrico', grupo: 'Ignição', linha: 'Linha Pesada', itens: 1 },
        { sistema: 'Freios', grupo: 'Discos', linha: 'Linha Leve', itens: 2 },
        { sistema: 'Sem sistema', grupo: 'Sem grupo', linha: 'Sem linha', itens: 1 },
      ],
      total: 4,
    });
  });
});

describe('RF-CAT-09: PDF', () => {
  const opc = { empresa: 'Empresa <X>', tz: 'America/Manaus', gerado_em: '2026-11-07T02:30:00Z' };
  const html = htmlDoCatalogo(montarCatalogo(DADOS_EXEMPLO), opc);
  it('RF-CAT-09: tem sumário com total, 4 colunas e título por linha', () => {
    expect(html).toContain('Sumário');
    expect(html).toContain('<strong>4</strong>');
    for (const c of COLUNAS) expect(html).toContain(`<th>${c}</th>`);
    expect(html).toContain('Freios › Discos › Linha Leve');
    expect(html).toContain('size:A4');
  });
  it('RF-CAT-09: aplicação inteira, com quebras de linha preservadas', () => {
    expect(html).toContain('Dianteiro\nLado esquerdo');
    expect(html).toContain('white-space:pre-wrap');
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).toContain('Marca Alfa A-100<br>Z-9');
  });
  it('RF-CAT-09: escapa HTML do cadastro', () => {
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Empresa &lt;X&gt;');
  });
  it('RF-CAT-09: data e hora no fuso do tenant a partir de UTC', () => {
    expect(html).toContain('06/11/2026 22:30');
    expect(nomeArquivoCatalogo({ tz: opc.tz, gerado_em: opc.gerado_em })).toBe('catalogo-completo-2026-11-06');
    expect(nomeArquivoCatalogo({ escopo: 'Elétrico Pesado', tz: 'UTC', gerado_em: opc.gerado_em })).toBe('catalogo-eletrico-pesado-2026-11-07');
  });
});

describe('RF-CAT-09: Excel (CSV)', () => {
  const csv = csvDoCatalogo(montarCatalogo(DADOS_EXEMPLO));
  it('RF-CAT-09: BOM, cabeçalho, CRLF e ponto e vírgula', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const linhas = csv.slice(1).split('\r\n');
    expect(linhas[0]).toBe('"Sistema";"Grupo";"Linha";"Código";"Aplicação";"Oferece junto";"Equivale a"');
    expect(linhas).toHaveLength(6);
    expect(linhas[5]).toBe('');
  });
  it('RF-CAT-09: aspas duplicadas e quebra de linha ficam dentro da célula', () => {
    const c = csvDoCatalogo(montarCatalogo(com({ aplicacao: 'diz "oi"\nlinha 2' })));
    expect(c).toContain('"diz ""oi""\nlinha 2"');
  });
  it.each(['=1+1', '+1', '-1', '@soma', '\tx', '\rx'])('RF-CAT-09: protege fórmula que começa com %j', (v) => {
    expect(protegerFormula(v)).toBe(`'${v}`);
    expect(csvDoCatalogo(montarCatalogo(com({ aplicacao: v })))).toContain(`"'${v}"`);
  });
  it('RF-CAT-09: texto comum não é alterado', () => {
    expect(protegerFormula('Freio')).toBe('Freio');
  });
});

describe('RF-CAT-09: permissão da exportação', () => {
  const mods = ['core', 'catalogo'];
  it.each(['analista', 'admin'])('%s exporta', (perfil) => expect(podeExportarCatalogo({ perfil, modulosAtivos: mods })).toBe(true));
  it.each(['vendedor', 'promotor', 'supervisor', 'gerente', 'assistente'])('%s não exporta', (perfil) => expect(podeExportarCatalogo({ perfil, modulosAtivos: mods })).toBe(false));
  it('sem licença do catálogo ou sem perfil não exporta', () => {
    expect(podeExportarCatalogo({ perfil: 'admin', modulosAtivos: ['core'] })).toBe(false);
    expect(podeExportarCatalogo({ perfil: null, modulosAtivos: mods })).toBe(false);
  });
});

describe('RN-CAT-09: contrato da rota (RespostaExportacao)', () => {
  it('truncado ausente na resposta vira false', () => {
    const { truncado: _t, ...semTruncado } = DADOS_EXEMPLO;
    expect(DadosExportacao.parse(semTruncado).truncado).toBe(false);
    expect(DadosExportacao.parse({ ...DADOS_EXEMPLO, truncado: true }).truncado).toBe(true);
  });
  it('aceita os dados de exemplo', () => expect(DadosExportacao.safeParse(DADOS_EXEMPLO).success).toBe(true));
  it('rejeita 33 referências', () => {
    const r = Array.from({ length: 33 }, (_, n) => ({ marca_id: 'm1', marca_nome: null, codigo: `R${n}` }));
    expect(ProdutoExportacao.safeParse({ ...base, referencias: r }).success).toBe(false);
  });
  it('rejeita 6 oferece junto', () => {
    expect(ProdutoExportacao.safeParse({ ...base, oferece_junto: ['a', 'b', 'c', 'd', 'e', 'f'] }).success).toBe(false);
  });
  it('rejeita código de referência com 31 caracteres e aceita 30', () => {
    expect(ProdutoExportacao.safeParse({ ...base, referencias: [{ marca_id: 'm1', marca_nome: null, codigo: 'a'.repeat(31) }] }).success).toBe(false);
    expect(ProdutoExportacao.safeParse({ ...base, referencias: [{ marca_id: 'm1', marca_nome: null, codigo: 'a'.repeat(30) }] }).success).toBe(true);
  });
});

describe('RF-CAT-09: exportação segue o nível aberto e a busca mostra o caminho', () => {
  it('RF-CAT-09: na raiz exporta o catálogo inteiro; com sistema, grupo ou linha aberto, só esse recorte', () => {
    expect(escopoDoNivel(undefined)).toEqual({});
    expect(escopoDoNivel({ trilha: [], no: null })).toEqual({});
    expect(montarCatalogo(DADOS_EXEMPLO, escopoDoNivel({ trilha: [], no: null }))).toHaveLength(3);
    const sistema = escopoDoNivel({ trilha: [{ nome: 'Freios' }], no: 'x' });
    expect(montarCatalogo(DADOS_EXEMPLO, sistema).map((s) => s.sistema)).toEqual(['Freios']);
    const linha = escopoDoNivel({ trilha: [{ nome: 'Freios' }, { nome: 'Discos' }, { nome: 'Linha Leve' }], no: 'y' });
    expect(linha).toEqual({ sistema: 'Freios', grupo: 'Discos', linha: 'Linha Leve' });
    expect(montarCatalogo(DADOS_EXEMPLO, linha)[0]?.itens.map((i) => i.codigo)).toEqual(['AB 1000', 'CB 3401']);
    expect(montarCatalogo(DADOS_EXEMPLO, { sistema: 'Freios', grupo: 'Outro' })).toEqual([]);
    expect(rotuloDoEscopo(linha)).toBe('Freios › Discos › Linha Leve');
    expect(rotuloDoEscopo({})).toBeNull();
  });
  it('RF-CAT-09: "Sem classificação" exporta os produtos sem sistema', () => {
    const c = montarCatalogo(DADOS_EXEMPLO, escopoDoNivel({ trilha: [], no: 'sem-linha' }));
    expect(c.map((s) => s.sistema)).toEqual(['Sem sistema']);
  });
  it('RF-CAT-09: a coluna Caminho da busca mostra Sistema › Grupo › Linha, só com o que existe', () => {
    expect(caminhoDoProduto({ sistema: 'Freios', grupo: 'Discos', linha: 'Linha Leve' })).toBe('Freios › Discos › Linha Leve');
    expect(caminhoDoProduto({ sistema: 'Freios', grupo: null, linha: ' ' })).toBe('Freios');
    expect(caminhoDoProduto({ sistema: null, grupo: null, linha: null })).toBe('Sem classificação');
    expect(caminhoDoProduto(undefined)).toBe('Sem classificação');
  });
});
