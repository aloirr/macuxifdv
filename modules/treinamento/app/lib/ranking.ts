import { codigoDoErroHttp, ehSemConexao, type ArmazenamentoSync } from '@macuxi/platform-sdk';
import { RankingResposta, type RankingQuery } from '../../contracts';
import { PERIODOS_RANKING } from '../../domain';
import { chaveDoRanking } from './estado';

export type ResultadoRanking =
  | { dados: RankingResposta; aviso: string | null }
  | { dados: null; aviso: string };

// O SDK devolve uma nova visão do mesmo armazenamento a cada chamada. Reutilize-a ao reabrir a tela.
type Motor = { armazenamentoDoModulo(modulo: 'treinamento'): ArmazenamentoSync };
const porMotor = new WeakMap<Motor, ArmazenamentoSync>();
export function armazenamentoRanking(motor: Motor | null | undefined): ArmazenamentoSync | null {
  if (!motor) return null;
  const existente = porMotor.get(motor);
  if (existente) return existente;
  const arm = motor.armazenamentoDoModulo('treinamento');
  porMotor.set(motor, arm);
  return arm;
}

type Controle = { geracao: number; fila: Promise<void>; bloqueado: boolean };
const porAparelho = new WeakMap<ArmazenamentoSync, Map<RankingQuery['escopo'], Controle>>();
function controleDoRanking(arm: ArmazenamentoSync | null, escopo: RankingQuery['escopo']): Controle {
  const escopos = arm && porAparelho.get(arm);
  const atual = escopos?.get(escopo);
  if (atual) return atual;
  const novo = { geracao: 0, fila: Promise.resolve(), bloqueado: false };
  if (escopos) escopos.set(escopo, novo);
  else if (arm) porAparelho.set(arm, new Map([[escopo, novo]]));
  return novo;
}

/** Só a falta de conexão autoriza consultar a cópia local. A ausência de vínculo vale para todos os períodos. */
export async function consultarRanking(
  arm: ArmazenamentoSync | null,
  { periodo, escopo }: RankingQuery,
  buscar: () => Promise<unknown>,
  atual: () => boolean = () => true,
): Promise<ResultadoRanking> {
  const chave = chaveDoRanking(periodo, escopo);
  const controle = controleDoRanking(arm, escopo);
  const geracao = controle.geracao;
  const semVinculo = { dados: null, aviso: `Você não está em uma ${escopo}. Escolha Empresa.` };
  const corresponde = (r: RankingResposta) => r.periodo === periodo && r.escopo === escopo;
  const indisponivel = 'Não foi possível carregar o ranking. Puxe para tentar de novo.';
  let dados: RankingResposta;
  try {
    dados = RankingResposta.parse(await buscar());
  } catch (erro) {
    const { codigo } = codigoDoErroHttp(erro);
    if ((escopo === 'regional' && codigo === 'SEM_REGIONAL') || (escopo === 'equipe' && codigo === 'SEM_EQUIPE')) {
      // A recusa vale mesmo após trocar de aba. Descarte só depois de concluir gravações em voo.
      if (arm) {
        const revogacao = ++controle.geracao;
        controle.bloqueado = true;
        controle.fila = controle.fila.then(async () => {
          const baixas = await Promise.allSettled(PERIODOS_RANKING.map(async (p) => arm.remover(chaveDoRanking(p, escopo))));
          // Uma falha parcial no disco não pode reabrir a consulta offline.
          if (controle.geracao === revogacao && baixas.every((r) => r.status === 'fulfilled')) controle.bloqueado = false;
        });
        await controle.fila;
      }
      return semVinculo;
    }
    if (ehSemConexao(erro)) {
      await controle.fila;
      if (controle.bloqueado || geracao !== controle.geracao) return semVinculo;
      const local = RankingResposta.safeParse(await arm?.ler(chave));
      if (geracao !== controle.geracao) return semVinculo;
      if (local.success && corresponde(local.data)) return { dados: local.data, aviso: 'Sem sinal.' };
      return { dados: null, aviso: 'Conecte-se à internet e puxe para atualizar o ranking.' };
    }
    return { dados: null, aviso: indisponivel };
  }
  if (!corresponde(dados)) return { dados: null, aviso: indisponivel };
  // Uma consulta anterior à perda de vínculo não pode repor a cópia descartada.
  if (arm && atual() && geracao === controle.geracao) {
    const escrita = controle.fila.then(async () => {
      if (atual() && geracao === controle.geracao) await arm.gravar(chave, dados);
    });
    controle.fila = escrita.catch(() => undefined);
    try {
      await escrita;
    } catch {
      if (geracao !== controle.geracao) return semVinculo;
      return { dados, aviso: 'Não foi possível guardar o ranking neste aparelho.' };
    }
  }
  if (geracao !== controle.geracao) return semVinculo;
  return { dados, aviso: null };
}
