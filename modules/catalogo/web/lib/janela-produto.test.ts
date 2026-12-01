import { describe, expect, it } from 'vitest';
import { abasDoProduto, acoesDoProduto, acoesDoSinonimo, formAlterado, janelaProdutoAlterada, retratoDoForm } from './janela-produto';

describe('janela do produto no BKO (T-0213)', () => {
  it('RN-CAT-04: quem edita o conteúdo vê Ficha, Aplicação, Referências e Oferece junto; os demais, sem a Ficha', () => {
    expect(abasDoProduto(true).map((a) => a.id)).toEqual(['ficha', 'aplicacao', 'referencias', 'oferece-junto']);
    expect(abasDoProduto(false).map((a) => a.id)).toEqual(['aplicacao', 'referencias', 'oferece-junto']);
    expect(abasDoProduto(true).map((a) => a.rotulo)).toEqual(['Ficha', 'Aplicação', 'Referências', 'Oferece junto']);
  });
  it('RN-CAT-04: ações da linha — Editar ou Ver; Destacar ou Tirar destaque só com destaque.gerenciar; nunca Duplicar nem Excluir', () => {
    expect(acoesDoProduto({ is_campaign: false }, { podeConteudo: true, podeDestaque: true })).toEqual({ principal: 'editar', extras: ['destacar'] });
    expect(acoesDoProduto({ is_campaign: true }, { podeConteudo: true, podeDestaque: true })).toEqual({ principal: 'editar', extras: ['tirar-destaque'] });
    expect(acoesDoProduto({ is_campaign: true }, { podeConteudo: false, podeDestaque: false })).toEqual({ principal: 'ver', extras: [] });
  });
  it('T-0213: Sinônimos — Editar e Excluir (perigo, por último)', () => {
    expect(acoesDoSinonimo()).toEqual({ principal: 'editar', extras: ['excluir'] });
  });
  it('T-0213: só há alteração não salva quando o formulário difere do retrato de quando carregou', () => {
    const base = { aplicacao: 'Uno 1.0', etiquetas: '' };
    const retrato = retratoDoForm(base);
    expect(formAlterado(null, base)).toBe(false);
    expect(formAlterado(retrato, { ...base })).toBe(false);
    expect(formAlterado(retrato, { ...base, aplicacao: 'Uno 1.4' })).toBe(true);
    expect(janelaProdutoAlterada({ ficha: false, cadastro: false })).toBe(false);
    expect(janelaProdutoAlterada({ ficha: false, cadastro: true })).toBe(true);
  });
});
