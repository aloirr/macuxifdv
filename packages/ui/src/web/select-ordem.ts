/**
 * T-0223: as `<option>` do `SelectField` em ordem alfabética do pt-BR (`compararPtBr`), mesmo vindas fora de ordem.
 * Sentinelas vazias, grupos e filhos opacos mantêm sua posição e delimitam os blocos ordenáveis.
 * `ordem="recebida"` preserva a lista inteira (períodos, níveis).
 */
import { Children, isValidElement, type ReactNode } from 'react';
import { ordenarPorRotulo, type OrdemDasOpcoes } from '../comum/ordem';

type PropsDaOpcao = { value?: unknown; label?: string; children?: ReactNode };

/** Texto simples da `<option>` (string, número, vazio/booleano ignorados ou lista deles); null quando o filho é outro elemento. */
function textoDaOpcao(filhos: ReactNode): string | null {
  if (filhos === null || filhos === undefined || typeof filhos === 'boolean') return '';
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
  const resultado: ReactNode[] = [];
  let bloco: Array<{ no: ReactNode; rotulo: string }> = [];

  function fecharBloco() {
    for (const { no } of ordenarPorRotulo(bloco, (o) => o.rotulo)) resultado.push(no);
    bloco = [];
  }

  for (const no of itens) {
    if (isValidElement<PropsDaOpcao>(no) && no.type === 'option') {
      const texto = textoDaOpcao(no.props.children);
      // Sem value, o HTML usa o texto da opção e ignora espaços ASCII nas extremidades.
      const valor = no.props.value ?? texto?.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
      const rotulo = no.props.label || texto;
      if (texto !== null && rotulo !== null && valor !== '') {
        bloco.push({ no, rotulo });
        continue;
      }
    }
    fecharBloco();
    resultado.push(no);
  }
  fecharBloco();
  return resultado;
}
