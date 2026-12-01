import { describe, expect, it } from 'vitest';
import type { EditorTrilha } from './editor';
import { duplicarTrilha, TITULO_MAXIMO } from './duplicar';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const geradorDeIds = () => {
  let n = 500;
  return () => uuid(++n);
};

const origem: EditorTrilha = {
  id: uuid(1),
  titulo: 'Mix obrigatório 2027',
  descricao: 'Os itens do mix',
  obrigatoria: true,
  sequencial: true,
  prazo: '2027-01-31',
  perfis: ['vendedor', 'promotor'],
  equipes: uuid(80),
  modulos: [
    {
      id: uuid(10),
      titulo: 'Módulo 1',
      pre_requisitos: [],
      licoes: [
        { id: uuid(20), titulo: 'Lição 1', tipo: 'texto', texto: 'abc', midia_url: '', duracao_min: '2', pre_requisitos: [], quiz: null },
        {
          id: uuid(21),
          titulo: 'Lição 2',
          tipo: 'video',
          texto: '',
          midia_url: 'https://exemplo.com/v.mp4',
          duracao_min: '3',
          pre_requisitos: [uuid(20)],
          quiz: { id: uuid(30), questoes: [{ id: uuid(40), enunciado: 'Q?', alternativas: [{ id: uuid(50), texto: 'A', correta: true }, { id: uuid(51), texto: 'B', correta: false }] }] },
        },
      ],
    },
    { id: uuid(11), titulo: 'Módulo 2', pre_requisitos: [uuid(10)], licoes: [{ id: uuid(22), titulo: 'Lição 3', tipo: 'texto', texto: 'x', midia_url: '', duracao_min: '', pre_requisitos: [], quiz: null }] },
  ],
};

const todosOsIds = (e: EditorTrilha): string[] => [
  e.id,
  ...e.modulos.flatMap((m) => [m.id, ...m.licoes.flatMap((l) => [l.id, ...(l.quiz ? [l.quiz.id, ...l.quiz.questoes.flatMap((q) => [q.id, ...q.alternativas.map((a) => a.id)])] : [])])]),
];

describe('F5: duplicar trilha (nova trilha em rascunho a partir da existente)', () => {
  it('F5: título vira "Cópia de <título>" e o prazo (vigência) fica em branco', () => {
    const c = duplicarTrilha(origem, geradorDeIds());
    expect(c.titulo).toBe('Cópia de Mix obrigatório 2027');
    expect(c.prazo).toBe('');
  });

  it('F5: copia descrição, módulos, lições, quiz e público (perfis e equipes)', () => {
    const c = duplicarTrilha(origem, geradorDeIds());
    expect(c.descricao).toBe('Os itens do mix');
    expect(c.obrigatoria).toBe(true);
    expect(c.sequencial).toBe(true);
    expect(c.perfis).toEqual(['vendedor', 'promotor']);
    expect(c.equipes).toBe(uuid(80));
    expect(c.modulos.map((m) => m.titulo)).toEqual(['Módulo 1', 'Módulo 2']);
    expect(c.modulos[0]!.licoes.map((l) => l.titulo)).toEqual(['Lição 1', 'Lição 2']);
    expect(c.modulos[0]!.licoes[1]!.midia_url).toBe('https://exemplo.com/v.mp4');
    expect(c.modulos[0]!.licoes[1]!.quiz!.questoes[0]!.alternativas.map((a) => [a.texto, a.correta])).toEqual([['A', true], ['B', false]]);
  });

  it('F5: é um registro novo: todo id (trilha, módulo, lição, quiz, questão, alternativa) é novo e único', () => {
    const c = duplicarTrilha(origem, geradorDeIds());
    const novos = todosOsIds(c);
    const antigos = new Set(todosOsIds(origem));
    expect(novos.some((id) => antigos.has(id))).toBe(false);
    expect(new Set(novos).size).toBe(novos.length);
  });

  it('F5: pré-requisitos acompanham os ids novos (não apontam para a trilha original)', () => {
    const c = duplicarTrilha(origem, geradorDeIds());
    expect(c.modulos[0]!.licoes[1]!.pre_requisitos).toEqual([c.modulos[0]!.licoes[0]!.id]);
    expect(c.modulos[1]!.pre_requisitos).toEqual([c.modulos[0]!.id]);
  });

  it('F5: não altera a trilha original', () => {
    const antes = JSON.stringify(origem);
    duplicarTrilha(origem, geradorDeIds());
    expect(JSON.stringify(origem)).toBe(antes);
  });

  it('F5: o título da cópia cabe no limite do contrato (200)', () => {
    const c = duplicarTrilha({ ...origem, titulo: 'x'.repeat(TITULO_MAXIMO) }, geradorDeIds());
    expect(c.titulo.length).toBe(TITULO_MAXIMO);
    expect(c.titulo.startsWith('Cópia de ')).toBe(true);
  });
});
