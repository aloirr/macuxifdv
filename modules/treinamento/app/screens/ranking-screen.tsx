/**
 * Ranking (RF-TRE-04, RN-TRE-03): calculado no servidor, visível só dentro do tenant. Online busca e guarda no
 * armazenamento do módulo; sem sinal mostra o último guardado com o horário (ou pede conexão).
 */
import { useHttp } from '@macuxi/platform-sdk/react';
import {
  Cartao,
  Chip,
  ChipEstado,
  colors,
  EstadoVazio,
  fonte,
  formatHHMM,
  LinhaChips,
  Screen,
  type as t,
} from '@macuxi/ui/mobile';
import { useEffect, useReducer, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ROTAS_TREINAMENTO, type LinhaRankingContrato } from '../../contracts';
import { armazenamentoRanking, consultarRanking, type ResultadoRanking } from '../lib/ranking';
import { hrefTreinar } from '../rotas';
import { useTreinamento } from '../state/use-treinamento';

const PERIODOS = [
  { id: 'semanal', rotulo: 'Semana' },
  { id: 'mensal', rotulo: 'Mês' },
  { id: 'acumulado', rotulo: 'Geral' },
] as const;
const ESCOPOS = [
  { id: 'geral', rotulo: 'Empresa' },
  { id: 'equipe', rotulo: 'Minha equipe' },
  { id: 'regional', rotulo: 'Minha regional' },
] as const;

type Periodo = (typeof PERIODOS)[number]['id'];
type Escopo = (typeof ESCOPOS)[number]['id'];

export default function RankingScreen() {
  const tr = useTreinamento();
  const http = useHttp();
  const arm = armazenamentoRanking(tr.motor);
  const [periodo, setPeriodo] = useState<Periodo>('semanal');
  const [escopo, setEscopo] = useState<Escopo>('geral');
  const [resultado, setResultado] = useState<ResultadoRanking | null>(null);
  const [revisao, atualizar] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    // Uma resposta atrasada da Empresa não pode substituir o aviso da regional.
    let atual = true;
    setResultado(null);
    const filtro = { periodo, escopo };
    const buscar = () => http.get(ROTAS_TREINAMENTO.ranking, filtro);
    void consultarRanking(arm, filtro, buscar, () => atual).then(
      (resposta) => { if (atual) setResultado(resposta); },
      () => { if (atual) setResultado({ dados: null, aviso: 'Não foi possível acessar o ranking no aparelho.' }); },
    );
    return () => { atual = false; };
  }, [arm, http, periodo, escopo, revisao]);

  return (
    <Screen
      testID="treinar-ranking"
      refreshing={!resultado}
      onRefresh={atualizar}
      cabecalho={{ titulo: 'Ranking', voltar: { label: 'Treinar', fallback: hrefTreinar() } }}>
      <LinhaChips quebrarLinhas>
        {PERIODOS.map((p) => (
          <Chip
            key={p.id}
            testID={`ranking-periodo-${p.id}`}
            label={p.rotulo}
            active={periodo === p.id}
            onPress={() => setPeriodo(p.id)}
          />
        ))}
      </LinhaChips>
      <LinhaChips quebrarLinhas>
        {ESCOPOS.map((x) => (
          <Chip
            key={x.id}
            testID={`ranking-escopo-${x.id}`}
            label={x.rotulo}
            active={escopo === x.id}
            onPress={() => setEscopo(x.id)}
          />
        ))}
      </LinhaChips>
      {resultado ? <ConteudoRanking resultado={resultado} tz={tr.tz} /> : null}
    </Screen>
  );
}

export function ConteudoRanking({ resultado, tz }: { resultado: ResultadoRanking; tz: string }) {
  const { dados, aviso } = resultado;
  const mensagem = aviso ? (
    <Text style={[t.small, { color: colors.warning }]} testID="ranking-aviso">{aviso}</Text>
  ) : null;
  if (!dados) return mensagem;
  return (
    <>
      {mensagem}
      <Cartao preenchimento={0} style={{ overflow: 'hidden' }}>
        {dados.linhas.length === 0 ? (
          <EstadoVazio icone="target" titulo="Ninguém pontuou ainda" texto="Conclua uma lição para entrar." />
        ) : null}
        {dados.linhas.map((l, i) => (
          <Linha key={l.usuario_id} l={l} ultima={i === dados.linhas.length - 1} />
        ))}
      </Cartao>
      <Text style={[t.small, { textAlign: 'center' }]}>
        Atualizado às {formatHHMM(dados.calculado_em, tz)}{dados.linhas.length > 1 ? ' · empate: quem chegou primeiro ao XP' : ''}
      </Text>
    </>
  );
}

function Linha({ l, ultima }: { l: LinhaRankingContrato; ultima: boolean }) {
  return (
    <View
      testID={`ranking-linha-${l.posicao}`}
      style={[styles.linha, !ultima && styles.divisor, l.eu && { backgroundColor: colors.accentTint }]}
    >
      <Text style={[styles.posicao, l.posicao <= 3 && { color: colors.accentInk }]}>{l.posicao}º</Text>
      <View style={{ flex: 1 }}>
        <Text style={t.bodyStrong} numberOfLines={1}>
          {l.nome}
        </Text>
        <Text style={t.small}>
          {l.trilhas_concluidas === 1 ? '1 trilha concluída' : `${l.trilhas_concluidas} trilhas concluídas`}
        </Text>
      </View>
      {l.eu ? <ChipEstado testID="ranking-minha-posicao" texto="Você" tom="destaque" pequeno /> : null}
      <Text style={t.bodyStrong}>{l.pontos} XP</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 56,
  },
  divisor: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
  posicao: { width: 36, ...fonte.bold, fontSize: 16, color: colors.ink2 },
});
