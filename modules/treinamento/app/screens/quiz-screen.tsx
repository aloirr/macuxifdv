/**
 * Quiz da lição (RN-TRE-02): marcar alternativas (múltipla quando houver várias corretas), enviar e ver na hora a
 * correção do domain por questão, a nota e se passou. A tentativa vai para a fila do aparelho; se aprovada, a conclusão
 * da lição vai junto, logo atrás (o servidor aplica na ordem e recorrige, RN-TRE-04).
 */
import {
  ALTURA,
  BARRA_DE_ACOES,
  BarraDeAcoes,
  Botao,
  CABECALHO,
  CabecalhoTela,
  Cartao,
  ChipEstado,
  colors,
  EstadoVazio,
  Loading,
  Folha,
  Icon,
  Screen,
  space,
  type AcaoDaBarra,
  type as t,
} from '@macuxi/ui/mobile';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import type { CorrecaoQuiz } from '../../domain';
import { Celebracao, conquistasDe, type Conquistas } from '../components/celebracao';
import { licaoNaTela, marcarAlternativa, questoesDaTela } from '../lib/telas';
import { avancarParaLicao, contextoDaEtapa, hrefTreinar, voltarParaTrilha } from '../rotas';
import { useTreinamento } from '../state/use-treinamento';

interface Retorno {
  correcao: CorrecaoQuiz;
  aprovada: boolean;
  licao_concluida: boolean;
  conquistas: Conquistas;
  aviso: string | null;
}

function placarDoQuiz({ aprovada, correcao }: Retorno) {
  const { nota_pct, acertos, total } = correcao;
  return {
    situacao: aprovada ? 'Aprovado' : 'Não passou',
    nota: `Nota ${nota_pct}%`,
    certas: `${acertos} de ${total} ${total === 1 ? 'certa' : 'certas'}.`,
  };
}

export default function QuizScreen() {
  const { licao: licaoId, tempo, origem } = useLocalSearchParams<{
    licao?: string; tempo?: string; origem?: string;
  }>();
  const tr = useTreinamento();
  const tela = useMemo(
    () => (licaoId ? licaoNaTela(tr.trilhas, licaoId, tr.estado, tr.params) : null),
    [licaoId, tr.trilhas, tr.estado, tr.params],
  );
  const questoes = useMemo(() => (tela ? questoesDaTela(tela.licao) : []), [tela]);
  const [marcadas, setMarcadas] = useState<Record<string, string[]>>({});
  const [retorno, setRetorno] = useState<Retorno | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const [posicaoRetorno, setPosicaoRetorno] = useState<number | null>(null);
  const alternativasBloqueadas = enviando || retorno !== null;
  // A Folha já reserva suas laterais e a área segura.
  const larguraUtil = Math.max(0, Math.min(width, 560) - 2 * space.lg);
  const acaoDaFolha = {
    flexBasis: '40%', flexGrow: 1,
    minWidth: Math.min(2 * BARRA_DE_ACOES.alturaNoCelular * fontScale + 2 * space.lg, larguraUtil),
  } as const;
  const [altura, setAltura] = useState(0);
  const [topo, setTopo] = useState(0);
  const [rodape, setRodape] = useState(0);
  const pagina = useRef<ScrollView>(null);
  const corpo = useRef<ScrollView>(null);
  // A barra e o cabeçalho permanecem visíveis enquanto sobram pelo menos duas linhas de toque.
  const rolarTudo = !topo || !rodape || altura < topo + rodape + ALTURA.toque * Math.max(2, fontScale);
  const revelarRetorno = (e: LayoutChangeEvent) => setPosicaoRetorno(e.nativeEvent.layout.y);
  // O resultado pode ser medido antes de a nova altura do rodapé trocar a rolagem ativa.
  useEffect(() => {
    if (posicaoRetorno === null) return;
    const y = Math.max(0, posicaoRetorno + (rolarTudo ? topo : 0) - CABECALHO.respiroCorpo);
    (rolarTudo ? pagina : corpo).current?.scrollTo({ y, animated: false });
  }, [posicaoRetorno, rolarTudo, topo]);

  // Anunciar uma vez por resultado, independentemente das medições e da rolagem.
  const placar = retorno && placarDoQuiz(retorno);
  const anuncio = placar && `${placar.situacao}. ${placar.nota}. ${placar.certas}`;
  useEffect(() => {
    if (anuncio) AccessibilityInfo.announceForAccessibility(anuncio);
  }, [anuncio]);

  if (!tela || !tela.licao.quiz) {
    return (
      <Screen testID="treinar-quiz" cabecalho={{ titulo: 'Quiz', voltar: { label: 'Treinar', fallback: hrefTreinar() } }}>
        {tr.carregado ? (
          <EstadoVazio icone="clipboard" titulo="Quiz não encontrado" texto="Volte e puxe para atualizar." />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }
  const { licao, trilha } = tela;
  const etapa = contextoDaEtapa(trilha, origem);
  const quiz = licao.quiz!;
  const respondidas = questoes.filter((q) => (marcadas[q.id] ?? []).length > 0).length;
  const proxima = tr.listaDeTrilhas.find((x) => x.trilha_id === trilha.id)?.proxima_licao_id ?? null;
  const acertou = (questaoId: string) =>
    retorno?.correcao.por_questao.find((p) => p.questao_id === questaoId)?.correta ?? null;

  const enviar = async () => {
    setConfirmando(false);
    setPosicaoRetorno(null);
    setErro(null);
    setEnviando(true);
    try {
      const agora = tr.agora();
      const respostas = questoes.map((q) => ({ questao_id: q.id, alternativa_ids: marcadas[q.id] ?? [] }));
      const r = await tr.registrar(
        [
          { tipo: 'quiz', id: tr.novoId(), quiz_id: quiz.id, realizada_em: agora, respostas },
          {
            tipo: 'licao',
            id: tr.novoId(),
            trilha_id: trilha.id,
            licao_id: licao.id,
            tempo_gasto_seg: Math.max(0, Number(tempo) || 0),
            concluida_em: agora,
          },
        ],
        { ultimaOpcional: true },
      );
      if (!r.ok) return setErro(r.mensagem);
      const q = r.resultados[0]!.resultado;
      if (q.status !== 'aceito' || !q.correcao || !q.tentativa)
        return setErro('Não foi possível corrigir o quiz. Atualize o app e tente de novo.');
      const rl = r.resultados[1]?.resultado;
      const licaoOk = Boolean(rl && rl.status !== 'rejeitado');
      setRetorno({
        correcao: q.correcao,
        aprovada: q.tentativa.aprovada,
        licao_concluida: licaoOk,
        conquistas: conquistasDe(r.resultados),
        aviso: q.tentativa.aprovada && !licaoOk ? r.mensagem : null,
      });
    } finally {
      setEnviando(false);
    }
  };

  const acoes: AcaoDaBarra[] = [];
  if (!retorno) {
    acoes.push({
      id: 'enviar',
      testID: 'treinar-quiz-enviar',
      rotulo: respondidas < questoes.length ? `Enviar (${respondidas} de ${questoes.length})` : 'Enviar respostas',
      papel: 'principal',
      desabilitada: respondidas === 0,
      carregando: enviando,
      aoAcionar: () => (respondidas < questoes.length ? setConfirmando(true) : void enviar()),
    });
  } else if (!retorno.aprovada) {
    acoes.push({
      id: 'repetir',
      testID: 'treinar-quiz-de-novo',
      rotulo: 'Tentar de novo',
      papel: 'principal',
      aoAcionar: () => {
        setRetorno(null);
        setMarcadas({});
        setPosicaoRetorno(null);
        (rolarTudo ? pagina : corpo).current?.scrollTo({ y: 0, animated: false });
      },
    });
  } else if (proxima) {
    acoes.push({
      id: 'proxima',
      testID: 'treinar-proxima-licao',
      rotulo: proxima === licao.id ? 'Voltar à lição' : 'Próxima lição',
      papel: 'principal',
      aoAcionar: () => avancarParaLicao(proxima, etapa.origem),
    });
  }
  acoes.push({
    id: 'trilha',
    testID: 'treinar-voltar-trilha',
    rotulo: 'Voltar à trilha',
    papel: acoes.length ? 'secundaria' : 'principal',
    aoAcionar: () => voltarParaTrilha(trilha.id),
  });

  return (
    <ScrollView
      ref={pagina}
      testID="treinar-quiz-rolagem"
      style={styles.raiz}
      contentContainerStyle={rolarTudo ? undefined : styles.raiz}
      scrollEnabled={rolarTudo}
      onLayout={(e) => setAltura(e.nativeEvent.layout.height)}
    >
      <View testID="treinar-quiz-topo" onLayout={(e) => setTopo(e.nativeEvent.layout.height)}>
        <CabecalhoTela
          titulo={licao.titulo}
          subtitulo={`Quiz · nota mínima ${tr.params.nota_minima_pct}%`}
          posicaoSubtitulo="acima"
          voltar={etapa.voltar}
        />
      </View>
      <Screen
        testID="treinar-quiz"
        compacta
        rolagemRef={corpo}
        rolagemExterna={rolarTudo}
        contentStyle={{ paddingTop: CABECALHO.respiroCorpo }}
        rodape={
          <View testID="treinar-quiz-acoes" onLayout={(e) => setRodape(e.nativeEvent.layout.height)}>
            <BarraDeAcoes acoes={acoes} />
          </View>
        }
      >
        {questoes.map((q, qi) => {
          const certo = acertou(q.id);
          return (
            <Cartao
              key={q.id}
              testID={`treinar-questao-${q.id}`}
              gap={8}
              style={[
                certo === true && { borderColor: colors.success },
                certo === false && { borderColor: colors.danger },
              ]}
            >
              <View style={styles.linha}>
                <Text style={[t.bodyStrong, styles.enunciado]}>
                  {qi + 1}. {q.enunciado}
                </Text>
                {certo === null ? null : (
                  <ChipEstado
                    texto={certo ? 'Certa' : 'Errada'}
                    tom={certo ? 'sucesso' : 'erro'}
                    icone={certo ? 'check' : 'alert'}
                    pequeno
                    style={styles.seloPequeno}
                  />
                )}
              </View>
              {q.multipla && !retorno ? <Text style={t.small}>Marque todas as certas.</Text> : null}
              {q.alternativas.map((a) => {
                const marcada = (marcadas[q.id] ?? []).includes(a.id);
                return (
                  <Pressable
                    key={a.id}
                    testID={`treinar-alternativa-${a.id}`}
                    accessibilityRole={q.multipla ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: marcada, disabled: alternativasBloqueadas }}
                    disabled={alternativasBloqueadas}
                    onPress={() => {
                      if (!alternativasBloqueadas) setMarcadas((m) => marcarAlternativa(m, q, a.id));
                    }}
                    style={({ pressed }) => [
                      styles.alternativa,
                      marcada && styles.marcada,
                      (enviando || pressed) && { opacity: 0.8 },
                    ]}
                  >
                    <Icon
                      name={marcada ? 'check' : q.multipla ? 'minus' : 'chevron'}
                      size={16}
                      color={marcada ? colors.accentInk : colors.ink3}
                    />
                    <Text style={[t.body, { flex: 1 }]}>{a.texto}</Text>
                  </Pressable>
                );
              })}
            </Cartao>
          );
        })}

        {retorno && placar ? (
          <View testID="treinar-resultado-area" style={{ gap: 10 }} onLayout={revelarRetorno}>
            <Cartao testID="treinar-quiz-resultado" tom={retorno.aprovada ? 'sucesso' : 'padrao'} gap={6}>
              <ChipEstado
                style={styles.selo}
                texto={placar.situacao}
                tom={retorno.aprovada ? 'sucesso' : 'erro'}
                icone={retorno.aprovada ? 'check' : 'alert'}
              />
              <Text style={t.h2}>{placar.nota}</Text>
              <Text style={t.body}>
                {placar.certas}{' '}
                {retorno.aprovada ? (retorno.licao_concluida ? 'Lição concluída.' : '') : 'Revise a lição.'}
              </Text>
              {retorno.aviso ? <Text style={[t.small, { color: colors.warning }]}>{retorno.aviso}</Text> : null}
            </Cartao>
            <Celebracao c={retorno.conquistas} />
          </View>
        ) : erro ? (
          <Text style={[t.small, { color: colors.danger }]} accessibilityLiveRegion="polite" testID="treinar-quiz-erro" onLayout={revelarRetorno}>
            {erro}
          </Text>
        ) : null}
        <Folha
          visivel={confirmando}
          onFechar={() => setConfirmando(false)}
          rotuloFechar="Fechar e voltar ao quiz"
          titulo="Enviar com questões em branco?"
          rolavel
          rodapeFixo={
            <View style={styles.acoesDaFolha}>
              <Botao
                testID="treinar-quiz-enviar-assim"
                rotulo="Enviar assim"
                nivel="principal"
                quebrarLinha
                style={acaoDaFolha}
                ocupado={enviando}
                onPress={() => void enviar()}
              />
              <Botao
                testID="treinar-quiz-revisar"
                rotulo="Voltar ao quiz"
                nivel="secundario"
                alto
                quebrarLinha
                style={acaoDaFolha}
                onPress={() => setConfirmando(false)}
              />
            </View>
          }
        >
          <Text style={t.body}>
            {questoes.length - respondidas === 1
              ? '1 em branco conta como errada'
              : `${questoes.length - respondidas} em branco contam como erradas`}.{' '}
            O quiz incompleto não conta para a sequência de dias. Concluir a lição conta.
          </Text>
        </Folha>
      </Screen>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: colors.ground },
  acoesDaFolha: { flexDirection: 'row', flexWrap: 'wrap', gap: BARRA_DE_ACOES.respiro.entre },
  selo: { height: 'auto', minHeight: ALTURA.chipEstado },
  seloPequeno: { height: 'auto', minHeight: ALTURA.chipEstadoPequeno },
  enunciado: { flexBasis: '50%', flexGrow: 1 },
  linha: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  alternativa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
  },
  marcada: { borderColor: colors.accent, backgroundColor: colors.accentTint },
});
