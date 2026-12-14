/**
 * Detalhe da tarefa (T-0170; desenho `docs/desenho/tarefas-consultor.md` §7.2; RN-CORE-TAR-04, 05, 06 e 11). Offline.
 * - simples: "Marcar como feita"; foto: "Tirar foto" (até 5) e "Concluir com n fotos"; pesquisa: "Responder pesquisa" (a tela da
 *   Pesquisa conclui a tarefa pela resposta, RN-CORE-TAR-03);
 * - observação opcional; "Desmarcar" só enquanto a conclusão não subiu (D4);
 * - o cliente abre o Cliente 360 só se estiver na carteira (RN-CORE-TAR-04).
 * A rota é do shell; ele passa `tarefaId` e, quando houver, `responderPesquisa` (consulta da Pesquisa, N-H).
 */
import { ALTURA, Botao, CABECALHO, CabecalhoTela, Cartao, colors, EstadoVazio, fonte, Icon, Pressionavel, radius, Screen, space, type as t } from '@macuxi/ui/mobile';
import { useMemo, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAREFA_FOTOS_MAX, TAREFA_OBSERVACAO_MAX } from '../../../contracts/tarefa';
import { capturarFotoFachada } from '../../lib/foto-fachada';
import { abrirCliente } from '../../lib/navegacao';
import { useCore } from '../../lib/usar-core';
import { detalheDaTarefa, rotuloConcluirComFotos, type ItemDaTela } from './linhas-recados-e-tarefas';
import { useRecadosETarefas } from './usar-recados-e-tarefas';

export interface PropsTelaTarefa {
  tarefaId: string;
  /** Abre a resposta da Pesquisa com o questionário e o cliente da tarefa; sem ela, o botão fica desligado. */
  responderPesquisa?: (p: { questionarioId: string; clienteId: string | null; tarefaId: string }) => void;
  /** Câmera do shell (padrão: a mesma captura registrada para o Core); devolve o id da foto ou null. */
  tirarFoto?: () => Promise<string | null>;
  /** Rota da lista "Recados e tarefas" (o voltar sem histórico), definida pelo shell. */
  rotaDaLista?: string;
}

const ALTURA_OBSERVACAO = 80;

function MolduraTarefa({ titulo, rotaDaLista, children, acoes }: {
  titulo: string;
  rotaDaLista: string;
  children: ReactNode;
  acoes?: ReactNode;
}) {
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [altura, setAltura] = useState(0);
  const [alturaCabecalho, setAlturaCabecalho] = useState(0);
  const [alturaAcoes, setAlturaAcoes] = useState(0);
  const reserva = Math.max(bottom, Platform.OS === 'android' ? 72 : 32);
  const minimoCorpo = Math.max(ALTURA_OBSERVACAO, Math.ceil(ALTURA.toque * fontScale));
  // Medimos o topo com a quebra real de Voltar e o rodapé com a reserva inferior. Só uma rolagem fica ativa.
  const rolarTudo = !alturaCabecalho || Boolean(acoes && !alturaAcoes) || altura < alturaCabecalho + minimoCorpo + (acoes ? alturaAcoes : 0);

  return (
    <KeyboardAvoidingView
      style={s.raiz}
      behavior="padding"
      keyboardVerticalOffset={Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0}
    >
      <ScrollView
        testID="tarefa-rolagem"
        style={s.raiz}
        contentContainerStyle={rolarTudo ? undefined : s.raiz}
        onLayout={(e) => setAltura(e.nativeEvent.layout.height)}
        scrollEnabled={rolarTudo}
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical={false}
      >
        <View testID="tarefa-cabecalho" onLayout={(e) => setAlturaCabecalho(e.nativeEvent.layout.height)}>
          <CabecalhoTela titulo={titulo} voltar={{ label: 'Recados e tarefas', fallback: rotaDaLista, testID: 'tarefa-voltar' }} />
        </View>
        <Screen
          testID="tarefa.tela"
          compacta
          rolagemExterna={rolarTudo}
          contentStyle={{ paddingTop: CABECALHO.respiroCorpo, paddingBottom: acoes ? space.md : reserva }}
          rodape={acoes ? (
            <View testID="tarefa-acoes" style={[s.acoes, { paddingBottom: reserva }]} onLayout={(e) => setAlturaAcoes(e.nativeEvent.layout.height)}>
              {acoes}
            </View>
          ) : undefined}
        >
          {children}
        </Screen>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function TelaTarefa({ tarefaId, responderPesquisa, tirarFoto = capturarFotoFachada, rotaDaLista = '/' }: PropsTelaTarefa) {
  const r = useRecadosETarefas();
  const core = useCore();
  const [fotos, setFotos] = useState<string[]>([]);
  const [observacao, setObservacao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const item = r.itens.find((i): i is Extract<ItemDaTela, { tipo: 'tarefa' }> => i.tipo === 'tarefa' && i.id === tarefaId) ?? null;
  const carteira = useMemo(() => new Set(core.estado.clientes.map((c) => c.id)), [core.estado.clientes]);
  const d = item ? detalheDaTarefa(item, { ...r.contexto, naCarteira: (id) => carteira.has(id), fotosMax: TAREFA_FOTOS_MAX }) : null;

  if (!item || !d) {
    return (
      <MolduraTarefa titulo="Tarefa" rotaDaLista={rotaDaLista}>
        {r.carregado ? <EstadoVazio testID="tarefa-nao-encontrada" icone="inbox" titulo="Tarefa não encontrada" /> : null}
      </MolduraTarefa>
    );
  }

  const agir = async (fn: () => Promise<unknown>) => {
    setOcupado(true);
    try {
      await fn();
    } finally {
      setOcupado(false);
    }
  };
  const concluir = () => agir(() => r.concluir(item.id, { fotoIds: fotos, observacao }));
  const foto = () =>
    agir(async () => {
      const id = await tirarFoto();
      if (id) setFotos((f) => (f.length < d.fotosMax ? [...f, id] : f));
    });
  const corApoio = d.tomDoApoio === 'atrasada' ? colors.danger : d.tomDoApoio === 'apagado' ? colors.ink3 : colors.ink2;

  const acoes = d.acao || d.podeDesmarcar ? (
    <>
      {d.acao?.tipo === 'marcar' ? (
        <Botao testID="tarefa-marcar" alto quebrarLinha nivel="principal" rotulo={d.acao.rotulo} icone="check" ocupado={ocupado} onPress={() => void concluir()} />
      ) : null}
      {d.acao?.tipo === 'foto' ? (
        <>
          {fotos.length > 0 ? (
            <Botao testID="tarefa-concluir-fotos" alto quebrarLinha nivel="principal" rotulo={rotuloConcluirComFotos(fotos.length)} ocupado={ocupado} onPress={() => void concluir()} />
          ) : null}
          <Botao
            testID="tarefa-foto"
            alto
            quebrarLinha
            nivel={fotos.length > 0 ? 'secundario' : 'principal'}
            rotulo={d.acao.rotulo}
            icone="camera"
            desligado={fotos.length >= d.fotosMax || ocupado}
            onPress={() => void foto()}
          />
        </>
      ) : null}
      {d.acao?.tipo === 'pesquisa' ? (
        <Botao
          testID="tarefa-pesquisa"
          nivel="principal"
          alto
          quebrarLinha
          rotulo={d.acao.rotulo}
          desligado={!responderPesquisa || !item.tarefa.questionario_id}
          onPress={() => responderPesquisa?.({ questionarioId: item.tarefa.questionario_id!, clienteId: item.tarefa.cliente_id, tarefaId: item.id })}
        />
      ) : null}
      {d.podeDesmarcar ? (
        <Botao testID="tarefa-desmarcar" alto quebrarLinha nivel="neutro" rotulo="Desmarcar" ocupado={ocupado} onPress={() => void agir(() => r.desmarcar(item.id))} />
      ) : null}
    </>
  ) : null;

  return (
    <MolduraTarefa titulo={d.titulo} rotaDaLista={rotaDaLista} acoes={acoes}>
      <Text style={[t.body, { color: corApoio }]} testID="tarefa-apoio">
        {d.apoio}
      </Text>

      {d.descricao || d.cliente ? (
        <Cartao gap={space.md}>
          {d.descricao ? <Text style={t.body}>{d.descricao}</Text> : null}
          {d.cliente ? (
            d.cliente.abre ? (
              <Pressionavel testID="tarefa-cliente" accessibilityRole="link" accessibilityLabel={`Abrir ${d.cliente.nome}`} onPress={() => abrirCliente(d.cliente!.id, 'tarefa')} style={s.cliente}>
                <Icon name="users" size={18} color={colors.ink2} />
                <Text style={[t.bodyStrong, { flex: 1 }]}>{d.cliente.nome}</Text>
                <Icon name="chevron" size={18} color={colors.ink} />
              </Pressionavel>
            ) : (
              <View style={s.cliente} testID="tarefa-cliente">
                <Icon name="users" size={18} color={colors.ink2} />
                <Text style={[t.bodyStrong, { flex: 1 }]}>{d.cliente.nome}</Text>
              </View>
            )
          ) : null}
        </Cartao>
      ) : null}

      {d.acao?.tipo === 'foto' && fotos.length > 0 ? (
        <Text style={t.sub} testID="tarefa-fotos">
          {fotos.length === 1 ? '1 foto' : `${fotos.length} fotos`} de até {d.fotosMax}
        </Text>
      ) : null}

      {d.acao && d.acao.tipo !== 'pesquisa' ? (
        <TextInput
          testID="tarefa-observacao"
          value={observacao}
          onChangeText={setObservacao}
          placeholder="Observação"
          placeholderTextColor={colors.ink3}
          maxLength={TAREFA_OBSERVACAO_MAX}
          multiline
          accessibilityLabel="Observação"
          style={s.observacao}
        />
      ) : null}

    </MolduraTarefa>
  );
}

const s = StyleSheet.create({
  raiz: { flex: 1 },
  acoes: { flexShrink: 0, gap: space.sm, paddingHorizontal: CABECALHO.lateral },
  cliente: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  observacao: {
    minHeight: ALTURA_OBSERVACAO,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    ...fonte.body,
    fontSize: 16,
    color: colors.ink,
    textAlignVertical: 'top',
  },
});
