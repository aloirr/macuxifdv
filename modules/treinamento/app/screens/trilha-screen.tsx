/**
 * Mapa da trilha (RF-TRE-01/02): módulos → lições com o status do domain (concluída, liberada, bloqueada).
 * Toque na lição liberada (ou concluída, para rever) abre a lição.
 */
import {
  ALTURA,
  Cartao,
  ChipEstado,
  colors,
  EstadoVazio,
  fonte,
  radius,
  TONS_ESTADO,
  Loading,
  IconTile,
  ProgressBar,
  Screen,
  type as t,
} from '@macuxi/ui/mobile';
import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { rotuloDoPrazo } from '../lib/estado';
import { mapaDaTrilha, type LicaoNoMapa, type ModuloNoMapa } from '../lib/telas';
import { hrefTreinar, irParaLicao } from '../rotas';
import { useTreinamento } from '../state/use-treinamento';

const TIPO: Record<LicaoNoMapa['tipo'], string> = {
  texto: 'Leitura',
  video: 'Vídeo',
  pdf: 'PDF',
  link: 'Link',
};

function EstadoDoModulo({ modulo, igualAoResumo }: { modulo: ModuloNoMapa; igualAoResumo: boolean }) {
  const unica = modulo.licoes.length === 1 ? modulo.licoes[0] : null;
  const andamento = modulo.status === 'liberado' && modulo.licoes.some((l) => l.status === 'concluida');
  if (modulo.status === 'concluido') {
    return igualAoResumo || unica?.status === 'concluida' ? null : <ChipEstado texto="Concluído" tom="sucesso" pequeno style={styles.selo} />;
  }
  if (modulo.status === 'bloqueado') {
    return unica?.status === 'bloqueada' ? null : <ChipEstado texto="Bloqueado" tom="neutro" pequeno style={styles.selo} />;
  }
  if (andamento) {
    return igualAoResumo ? null : <ChipEstado texto="Em andamento" tom="aviso" pequeno style={styles.selo} />;
  }
  return unica?.status === 'liberada' ? null : <ChipEstado texto="Liberado" tom="destaque" pequeno style={styles.selo} />;
}

export default function TrilhaScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const tr = useTreinamento();
  const trilha = tr.trilhas.find((x) => x.id === id) ?? null;
  const resumo = tr.listaDeTrilhas.find((x) => x.trilha_id === id) ?? null;
  const mapa = useMemo(() => (trilha ? mapaDaTrilha(trilha, tr.estado) : []), [trilha, tr.estado]);

  if (!trilha) {
    return (
      <Screen testID="treinar-trilha" cabecalho={{ titulo: 'Trilha', voltar: { label: 'Treinar', fallback: hrefTreinar() } }}>
        {tr.carregado ? (
          <EstadoVazio icone="file" titulo="Trilha não encontrada" texto="Volte e puxe para atualizar." />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }
  const prazo = resumo ? rotuloDoPrazo(resumo) : null;
  const corPrazo = resumo?.atrasada ? TONS_ESTADO.erro : TONS_ESTADO.destaque;
  const resumoConcluido = resumo?.concluida && trilha.status !== 'arquivada';
  const resumoEmAndamento = Boolean(resumo && !resumo.concluida && !trilha.obrigatoria && trilha.status !== 'arquivada' && resumo.licoes_concluidas > 0);
  // Se a trilha inteira é uma lição, o resumo já diz que ela foi concluída.
  const conclusaoUnica = resumoConcluido && mapa.length === 1 && mapa[0]?.licoes.length === 1;

  return (
    <Screen
      testID="treinar-trilha"
      cabecalho={{
        titulo: trilha.titulo,
        ...(trilha.descricao ? { subtitulo: trilha.descricao } : {}),
        voltar: { label: 'Treinar', fallback: hrefTreinar() },
      }}>
      {resumo ? (
        <Cartao gap={8}>
          <View style={styles.linha}>
            <Text style={t.bodyStrong}>
              {resumo.licoes_concluidas} de {resumo.licoes_total}{' '}
              {resumo.licoes_total === 1 ? 'lição' : 'lições'}
            </Text>
            {trilha.status === 'arquivada' ? (
              <ChipEstado texto="Arquivada" tom="neutro" pequeno style={styles.selo} />
            ) : resumo.concluida ? (
              <ChipEstado texto="Concluída" tom="sucesso" pequeno style={styles.selo} />
            ) : trilha.obrigatoria && prazo && Math.abs(resumo.dias_para_prazo ?? 0) > 1 ? (
              <Text testID="treinar-prazo" style={[styles.prazo, { color: corPrazo.fg, backgroundColor: corPrazo.bg }]}>{prazo}</Text>
            ) : trilha.obrigatoria ? (
              <ChipEstado
                texto={prazo ?? (resumo.atrasada ? 'Atrasada' : 'Obrigatória')}
                tom={resumo.atrasada ? 'erro' : 'destaque'}
                pequeno style={styles.selo}
              />
            ) : resumoEmAndamento ? (
              <ChipEstado texto="Em andamento" tom="aviso" pequeno style={styles.selo} />
            ) : null}
          </View>
          <ProgressBar pct={resumo.progresso_pct} />
        </Cartao>
      ) : null}

      {mapa.map((m, mi) => (
        <View key={m.id} style={{ gap: 8 }} testID={`treinar-modulo-${m.id}`}>
          <View style={styles.linha}>
            <Text style={t.h2}>
              {mi + 1}. {m.titulo}
            </Text>
            <EstadoDoModulo
              modulo={m}
              igualAoResumo={mapa.length === 1 && (m.status === 'concluido' ? Boolean(resumoConcluido) : resumoEmAndamento)}
            />
          </View>
          <Cartao preenchimento={0} style={{ overflow: 'hidden' }}>
            {m.licoes.map((l, li) => {
              const bloqueada = l.status === 'bloqueada';
              const seloConclusao = l.status === 'concluida' && !conclusaoUnica;
              return (
                <Pressable
                  key={l.id}
                  testID={`treinar-licao-${l.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: bloqueada }}
                  accessibilityLabel={
                    bloqueada ? `${l.titulo}, bloqueada: conclua as anteriores` : `Abrir a lição ${l.titulo}${l.status === 'concluida' ? ', concluída' : ''}`
                  }
                  disabled={bloqueada}
                  onPress={() => irParaLicao(l.id)}
                  style={({ pressed }) => [
                    styles.licao,
                    li < m.licoes.length - 1 && styles.divisor,
                    pressed && { backgroundColor: colors.ground },
                  ]}
                >
                  <IconTile
                    icon={seloConclusao ? 'check' : bloqueada ? 'lock' : 'file'}
                    tone={seloConclusao ? 'success' : bloqueada ? 'neutral' : 'accent'}
                  />
                  <View style={styles.descricao}>
                    <Text style={[t.bodyStrong, bloqueada && { color: colors.ink3 }]}>
                      {l.titulo}
                    </Text>
                    <Text style={t.small}>
                      {TIPO[l.tipo]}
                      {l.tem_quiz ? ' com quiz' : ''}
                    </Text>
                  </View>
                  {conclusaoUnica && l.status === 'concluida' ? null : (
                    <ChipEstado
                      texto={l.status === 'concluida' ? 'Concluída' : bloqueada ? 'Bloqueada' : 'Liberada'}
                      tom={l.status === 'concluida' ? 'sucesso' : bloqueada ? 'neutro' : 'destaque'}
                      pequeno style={styles.selo}
                    />
                  )}
                </Pressable>
              );
            })}
            {m.licoes.length === 0 ? <EstadoVazio titulo="Módulo sem lições" /> : null}
          </Cartao>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  linha: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  selo: { height: 'auto', minHeight: ALTURA.chipEstadoPequeno, maxWidth: '100%' },
  prazo: { ...fonte.semibold, fontSize: 12, maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.sm },
  descricao: { flexBasis: '50%', flexGrow: 1, gap: 2 },
  licao: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 56,
  },
  divisor: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
});
