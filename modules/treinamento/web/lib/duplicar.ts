/**
 * Duplicar trilha (T-0213, F5): nova trilha em rascunho a partir de uma existente. Função pura e imutável (testada): copia
 * módulos, lições, quiz e público; não leva progresso, medalhas nem XP (esses vivem nas tabelas de progresso, que a cópia
 * não toca). Todo id é novo (gerado no cliente, idempotente no POST de criação) e os pré-requisitos seguem os ids novos.
 */
import type { EditorTrilha, GerarId } from './editor';

/** Limite do título no contrato (`TrilhaEdicao`). */
export const TITULO_MAXIMO = 200;
const PREFIXO_DA_COPIA = 'Cópia de ';

export const tituloDaCopia = (titulo: string): string => `${PREFIXO_DA_COPIA}${titulo}`.slice(0, TITULO_MAXIMO);

/** A cópia pronta para a janela "Nova trilha": título "Cópia de <título>", prazo em branco, ids novos. */
export function duplicarTrilha(origem: EditorTrilha, gerarId: GerarId): EditorTrilha {
  const idsDosModulos = new Map(origem.modulos.map((m) => [m.id, gerarId()] as const));
  const idsDasLicoes = new Map(origem.modulos.flatMap((m) => m.licoes.map((l) => [l.id, gerarId()] as const)));
  const seguir = (ids: readonly string[], novos: ReadonlyMap<string, string>): string[] => ids.flatMap((p) => (novos.has(p) ? [novos.get(p)!] : []));
  return {
    id: gerarId(),
    titulo: tituloDaCopia(origem.titulo),
    descricao: origem.descricao,
    obrigatoria: origem.obrigatoria,
    sequencial: origem.sequencial,
    prazo: '',
    perfis: [...origem.perfis],
    equipes: origem.equipes,
    modulos: origem.modulos.map((m) => ({
      id: idsDosModulos.get(m.id)!,
      titulo: m.titulo,
      pre_requisitos: seguir(m.pre_requisitos, idsDosModulos),
      licoes: m.licoes.map((l) => ({
        id: idsDasLicoes.get(l.id)!,
        titulo: l.titulo,
        tipo: l.tipo,
        texto: l.texto,
        midia_url: l.midia_url,
        duracao_min: l.duracao_min,
        pre_requisitos: seguir(l.pre_requisitos, idsDasLicoes),
        quiz: l.quiz
          ? { id: gerarId(), questoes: l.quiz.questoes.map((q) => ({ id: gerarId(), enunciado: q.enunciado, alternativas: q.alternativas.map((a) => ({ id: gerarId(), texto: a.texto, correta: a.correta })) })) }
          : null,
      })),
    })),
  };
}
