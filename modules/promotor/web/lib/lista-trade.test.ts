import { describe, expect, it } from 'vitest';
import { contagemDasEtapas, corpoDoForm, errosDoForm, etapasDoChecklist, formDaLinha } from './cadastros';
import { acoesDaLinha, CADASTROS_QUE_DUPLICAM, duplica, estaInativa, etapasDaLinha, filtrarLinhas, formDuplicado, nomeDaCopia, nomeDaLinha, resumoDaLinha, seloDeInativo, type ApoioDaLista } from './lista-trade';

const CAT = '00000000-0000-4000-8000-0000000000e1';
const CONC = '00000000-0000-4000-8000-0000000000c1';
let n = 0;
const novoId = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
const apoio: ApoioDaLista = { categorias: new Map([[CAT, 'Massas']]), concorrentes: new Map([[CONC, 'Rival']]) };

const item = (id: string, rotulo: string, obrigatoria: boolean, ordem: number) => ({ id, rotulo, tipo: 'foto', obrigatoria, ordem, categoria_gondola_id: null });
const checklist = {
  id: 'ck1',
  nome: 'Checklist de Natal',
  cliente_id: null,
  segmento: 'Atacado',
  vigencia_inicio: '2026-12-01',
  vigencia_fim: '2026-12-31',
  // fora de ordem de propósito: a lista e a janela mostram na ordem da etapa
  itens: [item('i2', 'Vitrine montada', true, 2), item('i1', 'Foto da fachada', true, 1), item('i3', 'Preço do panetone', false, 3)],
  deleted_at: null,
  updated_at: '2026-11-30T00:00:00Z',
};
const meta = { id: 'm1', categoria_gondola_id: CAT, meta_pct: 40.5, cliente_id: null, segmento: null, vigencia_inicio: '2026-11-01', vigencia_fim: null, deleted_at: null };
const categoria = { id: 'c1', nome: 'Massas', ordem: 2, ativo: true, deleted_at: null };

describe('Checklists: lista e janela mostram as mesmas etapas e obrigatórias (T-0213, RN-PRO-06)', () => {
  it('a janela (formDaLinha) e a lista (etapasDaLinha) saem da mesma função: mesmos nomes, mesma ordem, mesmas obrigatórias', () => {
    const janela = formDaLinha(checklist).etapas;
    expect(janela).toEqual(etapasDoChecklist(checklist));
    expect(janela.map((e) => [e.rotulo, e.obrigatoria])).toEqual([['Foto da fachada', true], ['Vitrine montada', true], ['Preço do panetone', false]]);
    expect(etapasDaLinha(checklist)).toEqual(contagemDasEtapas(janela));
    expect(etapasDaLinha(checklist)).toEqual({ total: 3, obrigatorias: 2 });
  });
  it('o resumo da linha usa a mesma contagem, com o singular quando é 1', () => {
    expect(resumoDaLinha('checklist_loja', checklist, apoio)).toBe('Segmento Atacado · 3 etapas · 2 obrigatórias');
    expect(resumoDaLinha('checklist_loja', { ...checklist, itens: [item('a', 'Foto', true, 1)] }, apoio)).toBe('Segmento Atacado · 1 etapa · 1 obrigatória');
  });
});

describe('selo só na exceção e nome da linha (F4)', () => {
  it('registro ativo fica sem selo; desativado ou ativo=false é Inativo/Inativa conforme o gênero', () => {
    expect(seloDeInativo('checklist_loja', checklist)).toBeNull();
    expect(seloDeInativo('checklist_loja', { ...checklist, deleted_at: '2026-11-30T00:00:00Z' })).toBe('Inativo');
    expect(seloDeInativo('categoria_gondola', { ...categoria, ativo: false })).toBe('Inativa');
    expect(seloDeInativo('meta_share', { ...meta, deleted_at: 'x' })).toBe('Inativa');
    expect(estaInativa(categoria)).toBe(false);
  });
  it('o nome da meta é o da categoria; o do mix é o produto; o resto, o nome', () => {
    expect(nomeDaLinha('meta_share', meta, apoio)).toBe('Massas');
    expect(nomeDaLinha('mix_obrigatorio', { produto_id: 'P-9' }, apoio)).toBe('P-9');
    expect(nomeDaLinha('produto_concorrente', { nome: 'Macarrão X', concorrente_id: CONC }, apoio)).toBe('Macarrão X');
    expect(resumoDaLinha('produto_concorrente', { nome: 'Macarrão X', concorrente_id: CONC }, apoio)).toBe('Rival');
    expect(resumoDaLinha('meta_share', meta, apoio)).toBe('Meta 40,5% · Todas as lojas · desde 01/11/2026');
  });
});

describe('ações da linha (F4, F10)', () => {
  it('F10: checklist e meta ativos = Editar · Duplicar · Inativar (menu); os demais = Editar · Inativar (uma escrita)', () => {
    expect(acoesDaLinha('checklist_loja', checklist, true)).toEqual({ principal: 'editar', extras: ['duplicar', 'inativar'] });
    expect(acoesDaLinha('meta_share', meta, true)).toEqual({ principal: 'editar', extras: ['duplicar', 'inativar'] });
    for (const c of ['categoria_gondola', 'mix_obrigatorio', 'produto_concorrente'] as const) expect(acoesDaLinha(c, categoria, true)).toEqual({ principal: 'editar', extras: ['inativar'] });
  });
  it('F5: só Checklists e Metas de share duplicam', () => {
    expect(CADASTROS_QUE_DUPLICAM).toEqual(['checklist_loja', 'meta_share']);
    expect(duplica('categoria_gondola')).toBe(false);
    expect(formDuplicado('categoria_gondola', categoria, novoId)).toBeNull();
    expect(formDuplicado('mix_obrigatorio', { produto_id: 'P' }, novoId)).toBeNull();
  });
  it('inativo: não se edita (a API recusa) e só duplica onde duplica; ativo=false volta com Reativar', () => {
    expect(acoesDaLinha('checklist_loja', { ...checklist, deleted_at: 'x' }, true)).toEqual({ principal: null, extras: ['duplicar'] });
    expect(acoesDaLinha('mix_obrigatorio', { deleted_at: 'x' }, true)).toEqual({ principal: null, extras: [] });
    expect(acoesDaLinha('categoria_gondola', { ...categoria, ativo: false }, true)).toEqual({ principal: 'editar', extras: ['reativar'] });
  });
  it('RN-PRO-01 e permissão: sem escrita (supervisor e gerente), nenhuma ação; nada de pedido na tela', () => {
    expect(acoesDaLinha('checklist_loja', checklist, false)).toEqual({ principal: null, extras: [] });
  });
});

describe('Duplicar novo (F5)', () => {
  it('F5: checklist copia etapas com identificadores novos, nome "Cópia de" e vigência em branco', () => {
    const f = formDuplicado('checklist_loja', checklist, novoId)!;
    expect(f.nome).toBe('Cópia de Checklist de Natal');
    expect(f).toMatchObject({ vigencia_inicio: '', vigencia_fim: '', alvo_tipo: 'segmento', alvo_valor: 'Atacado' });
    expect(f.etapas.map((e) => [e.rotulo, e.obrigatoria])).toEqual([['Foto da fachada', true], ['Vitrine montada', true], ['Preço do panetone', false]]);
    const antigos = new Set(['i1', 'i2', 'i3']);
    expect(f.etapas.every((e) => !antigos.has(e.id))).toBe(true);
    expect(contagemDasEtapas(f.etapas)).toEqual(etapasDaLinha(checklist));
  });
  it('F5: sem preencher a vigência não salva (campo em branco obrigatório); preenchida, passa no contrato como registro novo', () => {
    const f = formDuplicado('checklist_loja', checklist, novoId)!;
    const id = novoId();
    expect(errosDoForm('checklist_loja', f, id).campos.vigencia_inicio).toBeTruthy();
    const ok = { ...f, vigencia_inicio: '2027-01-01' };
    expect(errosDoForm('checklist_loja', ok, id)).toEqual({ campos: {}, gerais: [] });
    expect(corpoDoForm('checklist_loja', ok, id)).toMatchObject({ id, nome: 'Cópia de Checklist de Natal' });
  });
  it('F5: meta copia a meta e o "Vale para"; categoria e vigência ficam em branco', () => {
    const f = formDuplicado('meta_share', { ...meta, segmento: 'Atacado' }, novoId)!;
    expect(f).toMatchObject({ meta_pct: '40,5', alvo_tipo: 'segmento', alvo_valor: 'Atacado', categoria_gondola_id: '', vigencia_inicio: '', vigencia_fim: '' });
    const e = errosDoForm('meta_share', f, novoId());
    expect(e.campos.categoria_gondola_id).toBeTruthy();
    expect(e.campos.vigencia_inicio).toBeTruthy();
  });
  it('o nome da cópia respeita o limite do campo', () => {
    expect(nomeDaCopia('  Rotina  ')).toBe('Cópia de Rotina');
    expect(nomeDaCopia('x'.repeat(200)).length).toBe(120);
  });
});

describe('busca da lista', () => {
  it('acha por trecho do nome, sem acento nem caixa, e por categoria ou concorrente; vazio devolve tudo', () => {
    const linhas = [checklist, { ...checklist, id: 'ck2', nome: 'Abertura de loja' }];
    expect(filtrarLinhas('checklist_loja', linhas, 'NATAL', apoio).map((l) => l.id)).toEqual(['ck1']);
    expect(filtrarLinhas('checklist_loja', linhas, 'abertúra', apoio)).toHaveLength(1);
    expect(filtrarLinhas('checklist_loja', linhas, 'abertura', apoio).map((l) => l.id)).toEqual(['ck2']);
    expect(filtrarLinhas('checklist_loja', linhas, '  ', apoio)).toHaveLength(2);
    expect(filtrarLinhas('meta_share', [meta], 'massas', apoio)).toHaveLength(1);
    expect(filtrarLinhas('produto_concorrente', [{ id: 'p', nome: 'Macarrão', concorrente_id: CONC }], 'rival', apoio)).toHaveLength(1);
  });
});
