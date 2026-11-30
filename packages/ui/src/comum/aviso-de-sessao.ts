/**
 * T-0211 (v1.0.44, ADR 0079, RN-CORE-82): parte PURA do aviso "Sua sessão vai expirar" do BKO e do portal. Spec:
 * docs/design/v1044-sessao-inatividade.md. Textos sem prefixo (ADR 0078 D6). O app calcula o aviso com o `avisoDeExpiracao`
 * do SDK (a cada segundo) e passa `motivo`, `continuar` e `restanteMs`; aqui só se monta o que a tela mostra. Sem React.
 */

export const TEXTOS_AVISO_DE_SESSAO = Object.freeze({
  titulo: 'Sua sessão vai expirar',
  /** Inatividade: "Ela termina em 1:59 por falta de uso." */
  inatividade: (relogio: string) => `Ela termina em ${relogio} por falta de uso.`,
  /** Teto: sem "Continuar" (não adiantaria). */
  teto: (relogio: string) => `Ela termina em ${relogio} pelo limite de tempo. Salve o que estiver fazendo.`,
  continuar: 'Continuar',
  continuando: 'Continuando…',
  entendi: 'Entendi',
});

/** Relógio do que falta, "m:ss", arredondado para cima (1 ms → "0:01"; nunca mostra "0:00" antes do fim). */
export function relogioDoRestante(restanteMs: number): string {
  const s = Math.max(0, Math.ceil(restanteMs / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Leitura para o leitor de tela, uma vez ao abrir ("2 minutos", "1 minuto e 5 segundos", "40 segundos"). */
export function leituraDoRestante(restanteMs: number): string {
  const s = Math.max(0, Math.ceil(restanteMs / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const min = m === 1 ? '1 minuto' : `${m} minutos`;
  const seg = r === 1 ? '1 segundo' : `${r} segundos`;
  if (m === 0) return seg;
  return r === 0 ? min : `${min} e ${seg}`;
}

export interface EntradaDoAvisoDeSessao {
  motivo: 'inatividade' | 'teto';
  /** `true` só quando a menor expiração é a de inatividade (SDK). */
  continuar: boolean;
  restanteMs: number;
}

export interface ConteudoDoAvisoDeSessao {
  titulo: string;
  texto: string;
  /** Texto lido ao abrir (o relógio na tela não é anunciado a cada segundo). */
  leitura: string;
  /** Único botão: "Continuar" (conta como uso) ou "Entendi" (fecha; a sessão acaba no teto). */
  botao: { rotulo: string; acao: 'continuar' | 'fechar' };
}

export function conteudoDoAvisoDeSessao(e: EntradaDoAvisoDeSessao): ConteudoDoAvisoDeSessao {
  const relogio = relogioDoRestante(e.restanteMs);
  const teto = e.motivo === 'teto' || !e.continuar;
  const texto = teto ? TEXTOS_AVISO_DE_SESSAO.teto(relogio) : TEXTOS_AVISO_DE_SESSAO.inatividade(relogio);
  const leitura = (teto ? TEXTOS_AVISO_DE_SESSAO.teto : TEXTOS_AVISO_DE_SESSAO.inatividade)(leituraDoRestante(e.restanteMs));
  return {
    titulo: TEXTOS_AVISO_DE_SESSAO.titulo,
    texto,
    leitura,
    botao: teto ? { rotulo: TEXTOS_AVISO_DE_SESSAO.entendi, acao: 'fechar' } : { rotulo: TEXTOS_AVISO_DE_SESSAO.continuar, acao: 'continuar' },
  };
}
