import { describe, expect, it } from 'vitest';
import { acoesDaFaixa, formAlterado, formDuplicado, janelaDaUrl, nomeDaFaixa, tituloDaJanela } from './tabelas-preco-cadastro';
import { buscaDosFiltrosTabelas, FORM_FAIXA_VAZIO, formDaFaixa, lerFiltrosTabelas, type FiltrosTabelas } from './tabelas-preco';

const P1 = '0b000000-0000-4000-8000-000000000001';
const faixa = {
  id: '0c000000-0000-4000-8000-000000000001',
  produto_id: P1,
  sku: '100231',
  nome: 'Arroz Tipo 1',
  medida: 'FD',
  quantidade_minima: 10,
  preco_unidade_cents: 2790,
  vigencia_inicio: '2026-11-01',
  vigencia_fim: '2026-12-31',
  tabela_preco_id: '0d000000-0000-4000-8000-000000000001',
  tabela_preco_nome: 'Varejo',
  ativo: true,
  origem: 'manual' as const,
  mais_cara_que_a_tabela: false,
  vigente: true,
};
const doErp = { ...faixa, id: '0c000000-0000-4000-8000-000000000002', origem: 'erp' as const };
const filtros = (p: Partial<FiltrosTabelas> = {}): FiltrosTabelas => ({ aba: 'escalonada', tabela: '', filial: '', q: '', vigente: false, editar: '', novo: false, de: '', ...p });

describe('Tabelas de preço (Escalonada): padrão de cadastro do BKO (T-0213, RN-VEN-23)', () => {
  it('RN-VEN-23: faixa cadastrada aqui tem Editar e, no menu, Duplicar e Excluir (Excluir por último, em perigo)', () => {
    const a = acoesDaFaixa(faixa);
    expect(a.principal).toBe('editar');
    expect(a.extras).toEqual([{ id: 'duplicar', rotulo: 'Duplicar', perigo: false }, { id: 'excluir', rotulo: 'Excluir', perigo: true }]);
  });

  it('RN-VEN-23: faixa do ERP é só leitura (a API recusa Editar e Excluir com FAIXA_DO_ERP): só Duplicar, escrito no lugar do menu', () => {
    const a = acoesDaFaixa(doErp);
    expect(a.principal).toBeNull();
    expect(a.extras.map((x) => x.id)).toEqual(['duplicar']);
  });

  it('F4: a ação de excluir se chama Excluir (saem Remover e Apagar)', () => {
    const rotulos = acoesDaFaixa(faixa).extras.map((x) => x.rotulo);
    expect(rotulos).toContain('Excluir');
    expect(rotulos).not.toContain('Remover');
  });

  it('RN-VEN-23: Duplicar copia os campos e deixa a quantidade mínima em branco (a chave da faixa é produto, medida, quantidade, tabela e início)', () => {
    const f = formDuplicado(faixa);
    expect(f).toEqual({ ...formDaFaixa(faixa), quantidade_minima: '' });
    expect(f.produto_id).toBe(P1);
    expect(f.preco).toBe('27,90');
    expect(f.tabela_preco_id).toBe(faixa.tabela_preco_id);
  });

  it('Duplicar de faixa do ERP vira faixa cadastrada aqui: nasce ativa, com a quantidade em branco', () => {
    expect(formDuplicado({ ...doErp, ativo: false })).toMatchObject({ quantidade_minima: '', ativo: true });
  });

  it('janela só abre com alteração para descartar: o formulário igual ao inicial não é alterado', () => {
    const base = formDaFaixa(faixa);
    expect(formAlterado(base, base)).toBe(false);
    expect(formAlterado({ ...base }, base)).toBe(false);
    expect(formAlterado({ ...base, preco: '28,00' }, base)).toBe(true);
    expect(formAlterado({ ...FORM_FAIXA_VAZIO, ativo: true }, FORM_FAIXA_VAZIO)).toBe(false);
  });

  it('rotas: ?editar=<id> abre a edição, ?novo=1 o novo e ?novo=1&de=<id> o Duplicar; a URL faz ida e volta e só vale na Escalonada', () => {
    expect(lerFiltrosTabelas('?aba=escalonada&editar=abc')).toMatchObject({ editar: 'abc', novo: false, de: '' });
    expect(lerFiltrosTabelas('?aba=escalonada&novo=1&de=abc')).toMatchObject({ editar: '', novo: true, de: 'abc' });
    expect(buscaDosFiltrosTabelas(filtros({ editar: 'abc' }))).toBe('?aba=escalonada&editar=abc');
    expect(buscaDosFiltrosTabelas(filtros({ novo: true, de: 'abc' }))).toBe('?aba=escalonada&novo=1&de=abc');
    expect(buscaDosFiltrosTabelas(filtros({ novo: true, q: 'arroz' }))).toBe('?aba=escalonada&q=arroz&novo=1');
    expect(buscaDosFiltrosTabelas(filtros({ aba: 'precos', editar: 'abc', novo: true }))).toBe('');
    expect(buscaDosFiltrosTabelas(filtros())).toBe('?aba=escalonada');
  });

  it('rotas: link direto com o id de uma faixa abre a janela de edição; sem o id, sem janela', () => {
    expect(janelaDaUrl(filtros(), [faixa], true)).toEqual({ tipo: 'nenhuma' });
    expect(janelaDaUrl(filtros({ editar: faixa.id }), [faixa], true)).toEqual({ tipo: 'editar', faixa });
    expect(janelaDaUrl(filtros({ novo: true }), [], true)).toEqual({ tipo: 'novo' });
    expect(janelaDaUrl(filtros({ novo: true, de: faixa.id }), [faixa], true)).toEqual({ tipo: 'duplicar', faixa });
  });

  it('rotas: id inexistente ou faixa do ERP no ?editar= não abre janela e dá um aviso curto; a lista ainda carregando espera', () => {
    expect(janelaDaUrl(filtros({ editar: 'nao-existe' }), [faixa], true)).toEqual({ tipo: 'aviso', texto: 'Faixa não encontrada.' });
    expect(janelaDaUrl(filtros({ editar: doErp.id }), [doErp], true)).toEqual({ tipo: 'aviso', texto: 'Faixa do ERP: alterada só no ERP.' });
    expect(janelaDaUrl(filtros({ novo: true, de: 'nao-existe' }), [faixa], true)).toEqual({ tipo: 'aviso', texto: 'Faixa não encontrada.' });
    expect(janelaDaUrl(filtros({ editar: faixa.id }), [], false)).toEqual({ tipo: 'nenhuma' });
    expect(janelaDaUrl(filtros({ novo: true }), [], false)).toEqual({ tipo: 'novo' });
  });

  it('rotas: a aba Preço da UN nunca abre janela', () => {
    expect(janelaDaUrl(filtros({ aba: 'precos', editar: faixa.id, novo: true }), [faixa], true)).toEqual({ tipo: 'nenhuma' });
  });

  it('títulos da janela e nome da faixa para o diálogo de Excluir', () => {
    expect(tituloDaJanela('novo')).toBe('Nova faixa');
    expect(tituloDaJanela('editar')).toBe('Editar faixa');
    expect(tituloDaJanela('duplicar')).toBe('Duplicar faixa');
    expect(nomeDaFaixa(faixa)).toBe('de 10 FD de Arroz Tipo 1');
    expect(nomeDaFaixa({ ...faixa, medida: null })).toBe('de 10 UN de Arroz Tipo 1');
  });
});
