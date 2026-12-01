/**
 * Duplicar questionário (T-0213, F5): função pura que monta, a partir do detalhe de um questionário, os dois corpos que a
 * API já aceita — `POST /questionarios` (id novo gerado no cliente, idempotente) e `PUT /questionarios/:id/rascunho`. A
 * cópia é um questionário NOVO em rascunho: leva perguntas, regras, público, modo e frequência; não leva respostas, histórico
 * de versões nem vigência (o "vale a partir de" volta ao do rascunho novo).
 */
import type { CriarQuestionarioRequest, QuestionarioDetalhe, QuestionarioVersao, SalvarRascunhoRequest } from '../../contracts';

const LIMITE_TITULO = 200;

/** "Cópia de <nome>", cortado em 200 caracteres (limite do título no contrato). */
export function tituloDaCopia(titulo: string): string {
  return `Cópia de ${titulo.trim()}`.slice(0, LIMITE_TITULO).trim();
}

/** Versão que serve de modelo: a publicada de maior número; sem publicada, a mais nova. */
function versaoModelo(versoes: readonly QuestionarioVersao[]): QuestionarioVersao | null {
  const por = (lista: readonly QuestionarioVersao[]) => lista.reduce<QuestionarioVersao | null>((a, v) => (a === null || v.numero > a.numero ? v : a), null);
  return por(versoes.filter((v) => v.status === 'publicada')) ?? por(versoes);
}

export function copiarQuestionario(origem: Pick<QuestionarioDetalhe, 'versoes'>, novoId: string): { criar: CriarQuestionarioRequest; rascunho: SalvarRascunhoRequest } {
  const v = versaoModelo(origem.versoes);
  if (!v) throw new RangeError('Questionário sem versão para duplicar.');
  const m = structuredClone(v);
  return {
    criar: { id: novoId, titulo: tituloDaCopia(m.titulo), ...(m.descricao ? { descricao: m.descricao } : {}), modo: m.modo },
    rascunho: { frequencia: m.frequencia, publico_alvo: m.publico_alvo, perguntas: m.perguntas, regras: m.regras },
  };
}
