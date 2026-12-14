import { criarArmazenamentoEmMemoria, ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import type { RankingResposta } from '../../contracts';
import { PERIODOS_RANKING } from '../../domain';
import { chaveDoRanking } from './estado';
import { armazenamentoRanking, consultarRanking } from './ranking';

const consulta = { periodo: 'semanal', escopo: 'geral' } as const;
const vazio: RankingResposta = {
  ...consulta, data_ref: '2026-12-14', inicio: '2026-12-14', fim: '2026-12-20',
  calculado_em: '2026-12-14T10:00:00Z', linhas: [], minha_linha: null,
};
const semSinal = async () => { throw new ErroSemConexao(); };

describe('Ranking do Treinar', () => {
  it.each([['equipe', 'SEM_EQUIPE'], ['regional', 'SEM_REGIONAL']] as const)(
    'sem vínculo de %s, o aviso prevalece sobre a cópia guardada e o estado sem pontos',
    async (escopo, codigo) => {
      const arm = criarArmazenamentoEmMemoria();
      const geral = chaveDoRanking('semanal', 'geral');
      await arm.gravar(geral, vazio);
      for (const periodo of PERIODOS_RANKING) {
        await arm.gravar(chaveDoRanking(periodo, escopo), { ...vazio, periodo, escopo });
      }
      const resultado = await consultarRanking(arm, { ...consulta, escopo }, async () => {
        throw new ErroHttp(422, codigo, 'Vínculo ausente.');
      });
      expect(resultado).toEqual({ dados: null, aviso: `Você não está em uma ${escopo}. Escolha Empresa.` });
      expect(arm.conteudo()).toEqual({ [geral]: vazio });
      const offline = await consultarRanking(arm, { ...consulta, escopo, periodo: 'mensal' }, semSinal);
      expect(offline.dados).toBeNull();
    },
  );

  it('uma resposta antiga não repõe a cópia depois que o aluno saiu da regional', async () => {
    const arm = criarArmazenamentoEmMemoria();
    const filtro = { ...consulta, escopo: 'regional' } as const;
    let atual = true;
    let concluir!: (dados: RankingResposta) => void;
    const antiga = consultarRanking(arm, filtro, () => new Promise<RankingResposta>((resolve) => { concluir = resolve; }), () => atual);
    atual = false;
    const semVinculo = await consultarRanking(arm, filtro, async () => { throw new ErroHttp(422, 'SEM_REGIONAL', ''); });
    expect(semVinculo.dados).toBeNull();
    concluir({ ...vazio, ...filtro });
    await antiga;
    expect((await consultarRanking(arm, filtro, semSinal)).dados).toBeNull();
  });

  it.each([['equipe', 'SEM_EQUIPE'], ['regional', 'SEM_REGIONAL']] as const)(
    '422 de %s depois da troca para Empresa invalida todos os períodos, inclusive consultas em voo',
    async (escopo, codigo) => {
      const arm = criarArmazenamentoEmMemoria();
      const filtro = { ...consulta, escopo };
      for (const periodo of PERIODOS_RANKING) {
        await arm.gravar(chaveDoRanking(periodo, escopo), { ...vazio, periodo, escopo });
      }
      let recusar!: (e: ErroHttp) => void;
      let emFoco = true;
      const vinculo = consultarRanking(arm, filtro, () => new Promise((_, reject) => { recusar = reject; }), () => emFoco);
      emFoco = false;
      await consultarRanking(arm, consulta, async () => vazio);
      // O usuário voltou à aba antes de receber a recusa da primeira consulta.
      let concluir!: (r: RankingResposta) => void;
      const antiga = consultarRanking(arm, filtro, () => new Promise((resolve) => { concluir = resolve; }));
      recusar(new ErroHttp(422, codigo, ''));
      await vinculo;
      expect(arm.conteudo()).toEqual({ [chaveDoRanking('semanal', 'geral')]: vazio });
      concluir({ ...vazio, escopo });
      expect((await antiga).dados).toBeNull();
      expect((await consultarRanking(arm, filtro, semSinal)).dados).toBeNull();
      await consultarRanking(arm, filtro, async () => ({ ...vazio, escopo }));
      expect((await consultarRanking(arm, filtro, semSinal)).dados).toEqual({ ...vazio, escopo });
    },
  );

  it('o descarte espera a gravação já iniciada e bloqueia leituras offline antigas', async () => {
    const arm = criarArmazenamentoEmMemoria();
    const filtro = { ...consulta, escopo: 'regional' } as const;
    const gravar = arm.gravar;
    let liberar!: () => void;
    let iniciou!: () => void;
    const inicio = new Promise<void>((resolve) => { iniciou = resolve; });
    const espera = new Promise<void>((resolve) => { liberar = resolve; });
    arm.gravar = async (chave, dados) => { iniciou(); await espera; await gravar(chave, dados); };
    const antiga = consultarRanking(arm, filtro, async () => ({ ...vazio, ...filtro }));
    await inicio;
    const recusa = consultarRanking(arm, filtro, async () => { throw new ErroHttp(422, 'SEM_REGIONAL', ''); });
    const offline = consultarRanking(arm, filtro, semSinal);
    liberar();
    const resultados = await Promise.all([antiga, recusa, offline]);
    expect(resultados.every((r) => !r.dados)).toBe(true);
    expect(arm.conteudo()).toEqual({});
  });

  it('ao reabrir a tela, uma falha de remoção continua bloqueada só no motor de origem', async () => {
    const filtro = { ...consulta, escopo: 'equipe' } as const;
    const copia = { [chaveDoRanking('semanal', 'equipe')]: { ...vazio, ...filtro } };
    const armazenamentoDoModulo = () => criarArmazenamentoEmMemoria(copia);
    const motor = { armazenamentoDoModulo };
    const arm = armazenamentoRanking(motor)!;
    arm.remover = async () => { throw new Error('Falha no disco'); };
    await consultarRanking(arm, filtro, async () => { throw new ErroHttp(422, 'SEM_EQUIPE', ''); });
    expect((await consultarRanking(armazenamentoRanking(motor), filtro, semSinal)).dados).toBeNull();
    const outro = armazenamentoRanking({ armazenamentoDoModulo });
    expect((await consultarRanking(outro, filtro, semSinal)).dados).toEqual({ ...vazio, ...filtro });
  });

  it('mantém o resultado atual quando o aparelho não consegue guardar a cópia', async () => {
    const arm = criarArmazenamentoEmMemoria();
    arm.gravar = async () => { throw new Error('Disco cheio'); };
    const resultado = await consultarRanking(arm, consulta, async () => vazio);
    expect(resultado.dados).toEqual(vazio);
    expect(resultado.aviso).toContain('guardar');
  });

  it('só reconhece a lista vazia quando há dados e preserva a última consulta sem sinal', async () => {
    const arm = criarArmazenamentoEmMemoria();
    expect((await consultarRanking(arm, consulta, semSinal)).dados).toBeNull();
    expect(await consultarRanking(arm, consulta, async () => vazio)).toEqual({ dados: vazio, aviso: null });
    expect(await consultarRanking(arm, consulta, semSinal)).toEqual({ dados: vazio, aviso: 'Sem sinal.' });
  });

  it('rejeita outra combinação de filtros e não substitui falha da API pelo ranking local', async () => {
    const arm = criarArmazenamentoEmMemoria({ [chaveDoRanking('semanal', 'geral')]: vazio });
    const outra = { ...vazio, escopo: 'regional' };
    expect((await consultarRanking(arm, consulta, async () => outra)).dados).toBeNull();
    expect((await consultarRanking(arm, consulta, async () => { throw new ErroHttp(403, 'PROIBIDO', ''); })).dados).toBeNull();
    await arm.gravar(chaveDoRanking('semanal', 'geral'), outra);
    expect((await consultarRanking(arm, consulta, semSinal)).dados).toBeNull();
  });
});
