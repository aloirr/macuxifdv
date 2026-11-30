/**
 * T-0223: as `<option>` do `SelectField` em ordem alfabética do pt-BR (`compararPtBr`), mesmo vindas fora de ordem.
 * Fica no topo, na ordem recebida, a opção de valor vazio ("Todas", "Escolha um usuário"); o que não é `<option>` com texto
 * simples (grupo, texto composto) também fica no lugar, antes das ordenadas. `ordem="recebida"` desliga (períodos, níveis).
 */
import { Children, isValidElement, type ReactNode } from 'react';
import { compararPtBr, type OrdemDasOpcoes } from '../comum/ordem';

type PropsDaOpcao = { value?: unknown; children?: ReactNode };

/** Texto simples da `<option>` (string, número ou lista deles); null quando o filho é outro elemento. */
function textoDaOpcao(filhos: ReactNode): string | null {
  if (typeof filhos === 'string' || typeof filhos === 'number') return String(filhos);
  if (Array.isArray(filhos)) {
    const partes = filhos.map((f: ReactNode) => textoDaOpcao(f));
    return partes.every((p) => p !== null) ? partes.join('') : null;
  }
  return null;
}

export function ordenarOpcoesDoSelect(filhos: ReactNode, ordem: OrdemDasOpcoes = 'alfabetica'): ReactNode[] {
  const itens = Children.toArray(filhos);
  if (ordem === 'recebida') return itens;
  const fixos: ReactNode[] = [];
  const ordenaveis: Array<{ no: ReactNode; texto: string; i: number }> = [];
  itens.forEach((no, i) => {
    if (isValidElement<PropsDaOpcao>(no) && no.type === 'option') {
      const texto = textoDaOpcao(no.props.children);
      const valor = no.props.value;
      if (texto !== null && valor !== undefined && valor !== '') {
        ordenaveis.push({ no, texto, i });
        return;
      }
    }
    fixos.push(no);
  });
  ordenaveis.sort((a, b) => compararPtBr(a.texto, b.texto) || a.i - b.i);
  return [...fixos, ...ordenaveis.map((o) => o.no)];
}
