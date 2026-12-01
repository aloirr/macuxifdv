/**
 * Erro principal do lote e catálogo fixo código → Falha + Ação sugerida da "Situação por cadastro" (RF-INT-04, RN-INT-03;
 * reprocessar só quando resolve: RN-INT-15). Funções puras; os textos nunca levam valor de linha (pode ser dado pessoal).
 */
import { CODIGOS_ERRO_LINHA, type CodigoErroLinha, type ErroPrincipal } from '../contracts';
import { ehReprocessavel } from './erros';

/** Substantivo da Falha por código, depois de "N linha(s)" (já no plural/singular). */
const FALHA: Record<CodigoErroLinha, readonly [singular: string, plural: string]> = {
  registro_invalido: ['com registro fora do formato', 'com registro fora do formato'],
  external_id_invalido: ['sem chave do ERP válida', 'sem chave do ERP válida'],
  campo_obrigatorio: ['sem campo obrigatório', 'sem campo obrigatório'],
  tipo_invalido: ['com tipo de dado errado', 'com tipo de dado errado'],
  formato_invalido: ['com formato inválido', 'com formato inválido'],
  valor_fora_da_faixa: ['com valor fora da faixa', 'com valor fora da faixa'],
  valor_nao_permitido: ['com valor não permitido', 'com valor não permitido'],
  campo_desconhecido: ['com campo que o contrato não conhece', 'com campo que o contrato não conhece'],
  regra_invalida: ['que quebra uma regra do contrato', 'que quebram uma regra do contrato'],
  referencia_ausente: ['que depende de cadastro ainda não recebido', 'que dependem de cadastro ainda não recebido'],
  falha_processamento: ['que falhou ao processar', 'que falharam ao processar'],
  VENDEDOR_EMAIL_EM_OUTRA_EMPRESA: ['de vendedor com e-mail de outra empresa', 'de vendedor com e-mail de outra empresa'],
};

/** O que fazer, sem repetir a Falha. Reprocessável manda reprocessar; o resto, corrigir no ERP e reenviar. */
const ACAO: Record<CodigoErroLinha, string> = {
  registro_invalido: 'Corrigir a exportação do ERP e reenviar a carga.',
  external_id_invalido: 'Preencher a chave de cada registro no ERP e reenviar.',
  campo_obrigatorio: 'Preencher o campo no ERP e reenviar a carga.',
  tipo_invalido: 'Ajustar o tipo do campo na view do ERP e reenviar.',
  formato_invalido: 'Ajustar o formato do campo na view do ERP e reenviar.',
  valor_fora_da_faixa: 'Conferir o valor no ERP e reenviar a carga.',
  valor_nao_permitido: 'Usar um dos valores aceitos pelo contrato e reenviar.',
  campo_desconhecido: 'Tirar o campo extra da view do ERP e reenviar.',
  regra_invalida: 'Conferir a regra no contrato, corrigir no ERP e reenviar.',
  referencia_ausente: 'Reprocessar depois que o cadastro de origem for recebido.',
  falha_processamento: 'Reprocessar o lote; se repetir, chamar o suporte.',
  VENDEDOR_EMAIL_EM_OUTRA_EMPRESA: 'Trocar o e-mail do vendedor no ERP e reenviar.',
};

const formatar = (n: number) => n.toLocaleString('pt-BR');

/**
 * Código com mais linhas; no empate, o reprocessável primeiro (é o que a tela resolve) e depois a ordem do catálogo.
 * Nulo sem linha com erro.
 */
export function erroPrincipalDoLote(contagens: ReadonlyArray<{ codigo: CodigoErroLinha; linhas: number }>): ErroPrincipal | null {
  const ordem = (c: CodigoErroLinha) => CODIGOS_ERRO_LINHA.indexOf(c);
  const [primeiro] = contagens
    .filter((c) => c.linhas > 0)
    .sort((a, b) => b.linhas - a.linhas || Number(ehReprocessavel(b.codigo)) - Number(ehReprocessavel(a.codigo)) || ordem(a.codigo) - ordem(b.codigo));
  return primeiro ? { codigo: primeiro.codigo, linhas: primeiro.linhas } : null;
}

/** Coluna "Falha": "12 linhas sem campo obrigatório". Sem erro de linha (lote que não concluiu): "Lote não concluído". */
export function textoFalha(erro: ErroPrincipal | null): string {
  if (!erro) return 'Lote não concluído';
  const [singular, plural] = FALHA[erro.codigo];
  return erro.linhas === 1 ? `1 linha ${singular}` : `${formatar(erro.linhas)} linhas ${plural}`;
}

/** Coluna "Ação sugerida": só o que fazer. */
export function acaoSugerida(codigo: CodigoErroLinha | null): string {
  return codigo ? ACAO[codigo] : 'Abrir o log do lote para ver a causa.';
}
