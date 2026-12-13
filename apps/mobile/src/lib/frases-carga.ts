/**
 * Mensagem amigável quando a sincronização para (Perfil); o detalhe técnico vai para o log e para o Diagnóstico. As
 * frases que se alternavam na tela de carga saíram na T-0172: a tela de entrada mostra só o nome da etapa e o percentual.
 */
export function mensagemDeErroDaCarga(erroDeRede: boolean): string {
  return erroDeRede
    ? 'Sem internet. Confira a conexão e tente de novo.'
    : 'Não conseguimos baixar seus dados. Confira o sinal e tente de novo.';
}
