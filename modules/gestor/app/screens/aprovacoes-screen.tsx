/**
 * Aba Aprovações do Macuxi Gestão (RF-GES-04, T-0184 P3 B): um cartão por motivo (`Nº 000021 · Crédito disponível R$ 1.880,00`),
 * cada um com o seu Decidir e só os motivos que quem olha pode decidir. Decidir abre Aprovar (2 toques), Devolver e Rejeitar
 * (com motivo, RN-GES-08); as ações chamam as rotas do Vendedor, que revalida a alçada (ADR 0011, RN-VEN-10). Prazo em dias
 * úteis (RN-GES-03). Offline: a fila vem do cache; decidir exige internet.
 */
import { formatBRL } from '@macuxi/comum';
import { Banner, BARRA_DE_ACOES, Botao, Cartao, CampoTexto, ChipEstado, colors, EstadoVazio, Folha, Loading, Screen, type as t } from '@macuxi/ui/mobile';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SeloFaixa } from '../components/selo-faixa';
import { linhaDoCartao, rotuloDoPrazo, TOM_PARA_CHIP } from '../lib/apresentacao';
import { avisoDaDecisao, cartoesDaFila, erroDoMotivo, tituloDoCliente, type AcaoDeDecisao, type CartaoDaFila, type FalhaDaDecisao } from '../lib/decisao';
import { contagem, pct } from '../lib/formato';
import { useGestor } from '../state/use-gestor';

export default function AprovacoesScreen() {
  const g = useGestor();
  const [aberto, setAberto] = useState<CartaoDaFila | null>(null);
  if (!g.carregado) return <Loading />;
  const fila = g.fila;
  const cartoes = cartoesDaFila(fila?.itens ?? []);
  return (
    <Screen
      testID="gestor-aprovacoes"
      cabecalho={{ titulo: 'Aprovações', direita: <SeloFaixa g={g} /> }}
      refreshing={g.auto.puxando}
      onRefresh={g.auto.puxar}>
      {g.erro ? <Banner tone="danger">{g.erro}</Banner> : null}
      {fila && cartoes.length > 0 ? (
        <Text style={t.sub} testID="gestor-fila-resumo">
          {fila.resumo.para_mim} para você · {contagem(fila.resumo.vencidos, 'vencido', 'vencidos')} · {fila.resumo.vencendo} vencendo
        </Text>
      ) : null}
      <Cartao preenchimento={0} style={{ overflow: 'hidden' }}>
        {!fila || cartoes.length === 0 ? (
          fila ? (
            <EstadoVazio testID="gestor-fila-resumo" icone="check" titulo="Nada aguardando aprovação" />
          ) : (
            <EstadoVazio icone="check" titulo="Sem dados no aparelho ainda" texto="Puxe para baixo para sincronizar." />
          )
        ) : null}
        {cartoes.map((c, n) => (
          <CartaoDoMotivo key={c.chave} c={c} ultimo={n === cartoes.length - 1} aoDecidir={() => setAberto(c)} />
        ))}
      </Cartao>
      <FolhaDecidir cartao={aberto} aoFechar={() => setAberto(null)} decidir={g.decidirAprovacao} />
    </Screen>
  );
}

function CartaoDoMotivo({ c, ultimo, aoDecidir }: { c: CartaoDaFila; ultimo: boolean; aoDecidir: () => void }) {
  const { item: i, aprovacao } = c;
  const nome = tituloDoCliente(i);
  const prazo = rotuloDoPrazo(i);
  const linha = linhaDoCartao(i, aprovacao.motivo, pct, formatBRL);
  return (
    <Pressable
      testID={`gestor-aprovacao-${i.pedido_id}-${aprovacao.motivo}`}
      accessibilityRole="button"
      accessibilityLabel={`${nome}, ${formatBRL(i.total_cents)}, ${linha}, ${prazo.label}`}
      disabled={!aprovacao.pode_decidir}
      onPress={aoDecidir}
      style={({ pressed }) => [styles.item, !ultimo && styles.divisor, pressed && { backgroundColor: colors.ground }]}>
      <View style={styles.linha}>
        <Text style={[t.bodyStrong, { flex: 1 }]} numberOfLines={1}>
          {nome}
        </Text>
        <Text style={[t.bodyStrong, styles.valor]}>{formatBRL(i.total_cents)}</Text>
      </View>
      <Text style={t.sub} numberOfLines={2}>
        {linha}
      </Text>
      <View style={styles.linha}>
        <ChipEstado texto={prazo.label} tom={TOM_PARA_CHIP[prazo.tom]} pequeno />
        {aprovacao.pode_decidir ? <Text style={[t.label, { color: colors.accentInk }]}>Decidir</Text> : null}
      </View>
    </Pressable>
  );
}

/** Aprovar em 2 toques (Decidir, Aprovar); Devolver e Rejeitar pedem o motivo (RN-GES-08) e confirmam com o mesmo rótulo. */
function FolhaDecidir({ cartao, aoFechar, decidir }: { cartao: CartaoDaFila | null; aoFechar: () => void; decidir: ReturnType<typeof useGestor>['decidirAprovacao'] }) {
  const [acao, setAcao] = useState<Exclude<AcaoDeDecisao, 'aprovar'> | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  // O segundo toque e o Voltar do Android podem chegar antes de o botão ficar desabilitado.
  const enviando = useRef(false);
  const [falha, setFalha] = useState<FalhaDaDecisao>(null);
  const aviso = avisoDaDecisao(falha, acao, texto);
  const voltar = () => {
    if (enviando.current) return;
    setAcao(null);
    setTexto('');
    setFalha(null);
  };
  const fechar = () => {
    if (enviando.current) return;
    voltar();
    aoFechar();
  };
  const confirmar = async (a: AcaoDeDecisao) => {
    if (!cartao || enviando.current) return;
    const justificativa = a === 'aprovar' ? '' : texto;
    if (erroDoMotivo(a, justificativa)) return setFalha('motivo');
    enviando.current = true;
    setFalha(null);
    setOcupado(true);
    let r;
    try {
      r = await decidir(cartao.item.pedido_id, a, cartao.aprovacao.motivo, justificativa);
    } catch {
      setFalha({ mensagem: 'Sincronize a fila para conferir a decisão.' });
      return;
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
    if (r.ok) fechar();
    else setFalha(r);
  };
  const titulo = cartao ? linhaDoCartao(cartao.item, cartao.aprovacao.motivo, pct, formatBRL) : 'Decidir';
  const voltarAoMenu = (
    <Botao testID="gestor-folha-decidir-rodape" rotulo="Voltar" alto style={styles.botao} desligado={ocupado} onPress={voltar} />
  );
  const rodapeDecisao = acao ? (
    <View style={styles.acoes}>
      {acao === 'recusar' ? voltarAoMenu : null}
      <Botao
        testID="gestor-decidir-confirmar"
        nivel={acao === 'recusar' ? 'perigo' : 'principal'}
        rotulo={acao === 'devolver' ? 'Devolver' : 'Rejeitar'}
        alto
        quebrarLinha
        style={styles.botao}
        desligado={ocupado}
        ocupado={ocupado}
        onPress={() => void confirmar(acao)}
      />
      {acao === 'devolver' ? voltarAoMenu : null}
    </View>
  ) : null;
  return (
    <Folha
      visivel={cartao !== null}
      onFechar={fechar}
      rotuloFechar="Fechar"
      titulo={titulo}
      evitarTeclado
      testID="gestor-folha-decidir"
      rodapeFixo={rodapeDecisao}
      rodape={acao || ocupado ? undefined : { rotulo: 'Fechar', onPress: fechar }}>
      <View style={styles.folha}>
        {falha && falha !== 'motivo' ? <Banner tone="danger" icon="alert">{aviso}</Banner> : null}
        {acao === null ? (
          <>
            <Botao testID="gestor-decidir-aprovar" nivel="principal" icone="check" rotulo="Aprovar" desligado={ocupado} ocupado={ocupado} onPress={() => void confirmar('aprovar')} />
            <Botao testID="gestor-decidir-devolver" rotulo="Devolver" desligado={ocupado} onPress={() => setAcao('devolver')} />
            <Botao testID="gestor-decidir-rejeitar" nivel="perigo" rotulo="Rejeitar" desligado={ocupado} onPress={() => setAcao('recusar')} />
          </>
        ) : (
          <>
            <CampoTexto
              rotulo="Motivo"
              obrigatorio
              valor={texto}
              aoMudar={setTexto}
              editable={!ocupado}
              erro={falha === 'motivo' && aviso ? aviso : undefined}
              multiline
              maxLength={500}
              testID="gestor-decidir-motivo"
            />
            {!falha && aviso ? (
              <Text testID="gestor-motivo-aviso" style={t.sub} accessible>
                {aviso}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </Folha>
  );
}

const styles = StyleSheet.create({
  item: { gap: 4, minHeight: 56, paddingVertical: 11, paddingHorizontal: 14 },
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  valor: { fontVariant: ['tabular-nums'] },
  folha: { gap: 10 },
  acoes: { flexDirection: 'row', gap: BARRA_DE_ACOES.respiro.entre },
  botao: { flex: 1 },
  divisor: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
});
