/**
 * ADR 0076 D6: aplica a trava da quantidade fracionária nas rotas do Hub (lote e retorno). Fração inválida (mais de 4 casas) é
 * sempre 422 `quantidade_fracionaria_invalida`; fração válida com a trava fechada é 422 `quantidade_fracionaria_bloqueada`.
 * "Fechada" também vale quando a rota não tem `ctx.versaoApp` (porta ainda não injetada no contexto do Conector).
 */
import { type ContextoConector, ErroConector, fracaoLiberadaNaPorta } from '@macuxi/platform-sdk';
import type { ResultadoFracao } from '../domain';

type ContextoComVersao = Pick<ContextoConector, 'agora' | 'versaoApp'>;

export async function avaliarFracaoComPorta(
  ctx: ContextoComVersao,
  avaliar: (liberada: boolean) => ResultadoFracao,
): Promise<ResultadoFracao> {
  // só consulta as versões publicadas quando há fração válida de verdade (o caminho comum, sem fração, não paga a consulta)
  const aberta = avaliar(true);
  if (!aberta.ok) return aberta;
  const fechada = avaliar(false);
  if (fechada.ok) return fechada;
  if (await fracaoLiberadaNaPorta(ctx.versaoApp, ctx.agora())) return aberta;
  return fechada;
}

export async function exigirFracaoLiberada(ctx: ContextoComVersao, avaliar: (liberada: boolean) => ResultadoFracao): Promise<void> {
  const r = await avaliarFracaoComPorta(ctx, avaliar);
  if (!r.ok) throw new ErroConector(422, { codigo: r.codigo, mensagem: r.mensagem, erros: r.erros });
}
