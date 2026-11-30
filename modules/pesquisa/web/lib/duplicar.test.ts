import { describe, expect, it } from 'vitest';
import { CriarQuestionarioRequest, SalvarRascunhoRequest, type QuestionarioDetalhe } from '../../contracts';
import { publicada, QUEST, regra, TENANT, u, unica, sim_nao, versao } from '../../domain/util-teste';
import { copiarQuestionario, tituloDaCopia } from './duplicar';

const origem = (extra: Partial<QuestionarioDetalhe> = {}): QuestionarioDetalhe => ({
  questionario: { id: QUEST, tenant_id: TENANT, criado_em: '2026-10-01T00:00:00Z', arquivado_em: null },
  versoes: [
    publicada({
      numero: 1,
      titulo: 'Gôndola do mês',
      descricao: 'Pesquisa mensal',
      modo: 'checkout_obrigatoria',
      frequencia: 'mensal',
      publico_alvo: { perfis: ['promotor'], equipes: [u(21)], segmentos: ['Varejo'], regioes: [], canais: [], clientes: [] },
      perguntas: [sim_nao(1), unica(2)],
      regras: [regra(50, 2, 1, 'igual', true)],
    }),
    versao({ id: u(702), numero: 2, titulo: 'Em edição (v2)', perguntas: [sim_nao(1)] }),
  ],
  validacao_rascunho: null,
  respostas: 128,
  ...extra,
});

describe('T-0213 (F5): Duplicar cria um questionário novo em rascunho', () => {
  it('F5: o nome da cópia é "Cópia de <nome>" e cabe no limite de 200 caracteres', () => {
    expect(tituloDaCopia('Gôndola do mês')).toBe('Cópia de Gôndola do mês');
    expect(tituloDaCopia('x'.repeat(300))).toHaveLength(200);
    expect(tituloDaCopia('  Preço  ')).toBe('Cópia de Preço');
  });

  it('F5: copia perguntas, regras, público, modo e frequência da versão publicada mais nova, com id novo', () => {
    const c = copiarQuestionario(origem(), u(900));
    expect(c.criar).toEqual({ id: u(900), titulo: 'Cópia de Gôndola do mês', descricao: 'Pesquisa mensal', modo: 'checkout_obrigatoria' });
    expect(c.rascunho.perguntas?.map((p) => p.id)).toEqual([u(1), u(2)]);
    expect(c.rascunho.regras).toHaveLength(1);
    expect(c.rascunho.publico_alvo).toMatchObject({ perfis: ['promotor'], equipes: [u(21)], segmentos: ['Varejo'] });
    expect(c.rascunho.frequencia).toBe('mensal');
    expect(CriarQuestionarioRequest.safeParse(c.criar).success).toBe(true);
    expect(SalvarRascunhoRequest.safeParse(c.rascunho).success).toBe(true);
  });

  it('F5: não leva respostas, histórico de versões nem vigência (a vigência vem em branco do rascunho novo)', () => {
    const c = copiarQuestionario(origem(), u(900));
    expect(c.rascunho).not.toHaveProperty('vigencia');
    expect(JSON.stringify(c)).not.toContain(QUEST);
    expect(Object.keys(c.criar)).not.toContain('respostas');
  });

  it('F5: a cópia é independente do original (alterar a cópia não muda a origem)', () => {
    const o = origem();
    const c = copiarQuestionario(o, u(900));
    c.rascunho.perguntas![0]!.enunciado = 'Mudou';
    expect(o.versoes[0]!.perguntas[0]!.enunciado).not.toBe('Mudou');
  });

  it('F5: sem versão publicada (rascunho), copia a versão mais nova', () => {
    const o = origem({ versoes: [versao({ titulo: 'Só rascunho', perguntas: [sim_nao(7)] })] });
    const c = copiarQuestionario(o, u(901));
    expect(c.criar.titulo).toBe('Cópia de Só rascunho');
    expect(c.rascunho.perguntas?.map((p) => p.id)).toEqual([u(7)]);
  });

  it('F5: inativo também duplica (a cópia nasce ativa, em rascunho)', () => {
    const o = origem({ questionario: { id: QUEST, tenant_id: TENANT, criado_em: '2026-10-01T00:00:00Z', arquivado_em: '2026-10-20T00:00:00Z' } });
    expect(copiarQuestionario(o, u(902)).criar.id).toBe(u(902));
  });
});
