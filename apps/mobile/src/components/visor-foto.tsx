/**
 * Visor de foto comum do shell (RD-0088; imagem aprovada da foto do PDV, docs/design/telas/T-0147-fotos-pdv.png, quadro 3):
 * fundo escuro, fechar (X) com título e subtítulo no topo, a foto inteira no meio, zoom por pinça (até 4x), arraste com a
 * foto aproximada e toque duplo (aproxima / volta). Em caso de erro, o retorno fica no rodapé.
 * Só desenha: a fonte e o estado vêm da rota (`app/foto.tsx`); regras puras em `@/lib/visor-foto`. O visor de PDF
 * (`app/pdf.tsx`) usa o mesmo topo e os mesmos estados, trocando a foto pelas páginas (`conteudo`).
 * T-0200 (simulação 03, docs/design/fotos-cliente-v1039/03-app-so-a-ultima.png): uma foto só, sem contador nem setas. Com
 * `aoTrocar`, o ⋮ "Mais opções" no topo à direita abre o menu com "Trocar foto"; sem ele, nada de ⋮.
 * T-0205 (docs/design/galeria-produto-v1045.md, 02-app-ampliar.png): com `galeria`, o topo é só o ✕ e "n de N" à direita
 * (sem título nem subtítulo) e deslizar um dedo na foto inteira troca a foto; sem setas. O leitor de tela passa a foto pelo
 * contador ("ajustável": Foto anterior / Próxima foto).
 */
import { BarraDeAcoes, colors, fonte, Icon, radius, shadow, TOUCH } from '@macuxi/ui/mobile';
import { folgaDeToque } from '@macuxi/ui/mobile/puro';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, BackHandler, Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ROTULO_FECHAR_FOTO } from '@/lib/foto-pdv';
import {
  ARRASTE_MIN_PX,
  distancia,
  ehToqueDuplo,
  escalaDaPinca,
  escalaDoToqueDuplo,
  ESCALA_MIN,
  indiceDoDeslize,
  indiceVizinho,
  limitarDeslocamento,
  ROTULO_FOTO_ANTERIOR,
  ROTULO_IMAGEM_FOTO,
  ROTULO_PROXIMA_FOTO,
  ROTULO_MAIS_OPCOES,
  ROTULO_TROCAR_FOTO,
  textoContador,
  type Area,
  type EstadoVisor,
  type Ponto,
  type Toque,
} from '@/lib/visor-foto';

const TAMANHO_FECHAR = 22;

export interface PropsVisorDeFoto {
  titulo?: string;
  subtitulo?: string;
  estado: EstadoVisor;
  aoFechar: () => void;
  /** A imagem não abriu (endereço de rede caiu, arquivo sumiu): a rota troca o estado pela mensagem. */
  aoFalharImagem?: () => void;
  /** No lugar da foto com zoom (visor de PDF: as páginas do arquivo). */
  conteudo?: (uri: string) => ReactNode;
  /** T-0200: o ⋮ "Trocar foto" (foto do cliente); ausente = sem ⋮. */
  aoTrocar?: () => void;
  /** Falha da troca (mensagem do Core), logo abaixo do topo. */
  aviso?: string | null;
  /** T-0205: a foto `indice` de `total`; deslizar (ou a ação do leitor de tela) chama `aoMudar` com o índice novo. */
  galeria?: { indice: number; total: number; aoMudar: (indice: number) => void };
}

export function VisorDeFoto({ titulo, subtitulo, estado, aoFechar, aoFalharImagem, conteudo, aoTrocar, aviso, galeria }: PropsVisorDeFoto) {
  const insets = useSafeAreaInsets();
  const aoDeslizar = galeria
    ? (d: Ponto, largura: number) => {
        const novo = indiceDoDeslize(galeria.indice, galeria.total, d, largura);
        if (novo !== galeria.indice) galeria.aoMudar(novo);
      }
    : undefined;
  const [menuAberto, setMenuAberto] = useState(false);
  const [alturaTopo, setAlturaTopo] = useState(0);
  const comErro = estado.tipo === 'erro';
  return (
    <View style={[s.tela, !comErro && { paddingBottom: insets.bottom }]} testID="visor-foto">
      {!comErro || titulo || subtitulo || galeria || aoTrocar ? (
        <View style={s.topo} onLayout={(e: LayoutChangeEvent) => setAlturaTopo(e.nativeEvent.layout.height)} testID="visor-foto-topo">
          {!comErro ? (
            <Pressable onPress={aoFechar} hitSlop={folgaDeToque(TAMANHO_FECHAR)} style={({ pressed }) => (pressed ? s.fecharPressionado : null)} accessibilityRole="button" accessibilityLabel={ROTULO_FECHAR_FOTO} testID="visor-foto-fechar">
              <Icon name="close" size={TAMANHO_FECHAR} color={colors.surface} />
            </Pressable>
          ) : null}
          <View style={s.titulos}>
            {titulo && !galeria ? <Text style={s.titulo} numberOfLines={1}>{titulo}</Text> : null}
            {subtitulo && !galeria ? <Text style={s.subtitulo} numberOfLines={1}>{subtitulo}</Text> : null}
          </View>
          {galeria ? <Contador {...galeria} /> : null}
          {aoTrocar ? <BotaoMaisOpcoes aberto={menuAberto} aoAlternar={() => setMenuAberto((a) => !a)} /> : null}
        </View>
      ) : null}
      {aviso ? <Text style={s.aviso} testID="visor-foto-aviso" accessibilityLiveRegion="polite">{aviso}</Text> : null}
      <View style={s.corpo}>
        {estado.tipo === 'carregando' ? (
          <AreaDeslizavel aoDeslizar={aoDeslizar}>
            <ActivityIndicator color={colors.surface} testID="visor-foto-carregando" />
          </AreaDeslizavel>
        ) : estado.tipo === 'ok' && conteudo ? (
          conteudo(estado.uri)
        ) : estado.tipo === 'ok' ? (
          <FotoComZoom key={estado.uri} uri={estado.uri} rotulo={ROTULO_IMAGEM_FOTO} aoFalhar={aoFalharImagem} aoDeslizar={aoDeslizar} />
        ) : (
          <AreaDeslizavel aoDeslizar={aoDeslizar}>
            <ScrollView style={s.rolagemErro} contentContainerStyle={s.mensagem}>
              <Text style={s.erro} testID="visor-foto-erro" accessibilityLiveRegion="polite">{estado.mensagem}</Text>
            </ScrollView>
          </AreaDeslizavel>
        )}
      </View>
      {comErro ? (
        <BarraDeAcoes acoes={[{ id: 'voltar', rotulo: 'Voltar', papel: 'secundaria', aoAcionar: aoFechar, testID: 'visor-foto-fechar' }]} />
      ) : null}
      {aoTrocar && menuAberto ? <MenuDoVisor topo={topoDoMenu(alturaTopo)} aoFechar={() => setMenuAberto(false)} aoTrocar={aoTrocar} /> : null}
    </View>
  );
}

/** T-0205: "n de N" à direita do topo; para o leitor de tela é ajustável (Foto anterior / Próxima foto). */
export function Contador({ indice, total, aoMudar }: { indice: number; total: number; aoMudar: (indice: number) => void }) {
  const ir = (passo: number) => {
    const novo = indiceVizinho(indice, total, passo);
    if (novo !== indice) aoMudar(novo);
  };
  return (
    <Text
      style={s.contador}
      accessibilityRole="adjustable"
      accessibilityLiveRegion="polite"
      accessibilityActions={[
        { name: 'increment', label: ROTULO_PROXIMA_FOTO },
        { name: 'decrement', label: ROTULO_FOTO_ANTERIOR },
      ]}
      onAccessibilityAction={(e) => ir(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      testID="visor-foto-contador">
      {textoContador(indice, total)}
    </Text>
  );
}

/** T-0205: sem a foto (carregando, "Sem internet"), deslizar um dedo ainda troca a foto da galeria; sem galeria, só o conteúdo. */
function AreaDeslizavel({ aoDeslizar, children }: { aoDeslizar?: ((d: Ponto, largura: number) => void) | undefined; children: ReactNode }) {
  const z = useRef({ largura: 0, inicio: { x: 0, y: 0 } as Ponto }).current;
  const respondedor = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: (e) => {
          z.inicio = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          return false;
        },
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dx) > Math.max(ARRASTE_MIN_PX, Math.abs(dy)),
        onPanResponderRelease: (e) => aoDeslizar?.({ x: e.nativeEvent.pageX - z.inicio.x, y: e.nativeEvent.pageY - z.inicio.y }, z.largura),
      }),
    [aoDeslizar, z],
  );
  if (!aoDeslizar) return <>{children}</>;
  return (
    <View style={[s.area, s.centro]} onLayout={(e: LayoutChangeEvent) => (z.largura = e.nativeEvent.layout.width)} {...respondedor.panHandlers} testID="visor-foto-deslizavel">
      {children}
    </View>
  );
}

/** O ⋮ do topo (claro sobre o fundo escuro; 32 + folga de 8 de cada lado = alvo de 48 dp, sem crescer o topo). */
export function BotaoMaisOpcoes({ aberto, aoAlternar }: { aberto: boolean; aoAlternar: () => void }) {
  return (
    <Pressable onPress={aoAlternar} hitSlop={8} style={({ pressed }) => [s.mais, pressed ? s.fecharPressionado : null]} accessibilityRole="button" accessibilityLabel={ROTULO_MAIS_OPCOES} accessibilityState={{ expanded: aberto }} testID="visor-foto-mais">
      <Icon name="mais" size={22} color={colors.surface} strokeWidth={2.4} />
    </Pressable>
  );
}

/** Onde o menu abre: logo abaixo do topo medido (fonte grande cresce o topo); antes da medida, a altura padrão. */
export function topoDoMenu(alturaMedida: number): number {
  return alturaMedida > 0 ? alturaMedida : ALTURA_TOPO_PADRAO;
}

/** Voltar do Android com o menu aberto: fecha só o menu (o visor continua). Devolve o que desliga a escuta. */
export function escutarVoltarDoMenu(aoFechar: () => void): () => void {
  const sub = BackHandler.addEventListener('hardwareBackPress', () => {
    aoFechar();
    return true;
  });
  return () => sub.remove();
}

/** Menu do ⋮, ancorado embaixo do topo: só "Trocar foto". O toque fora e o voltar do Android fecham. */
export function MenuDoVisor({ topo, aoFechar, aoTrocar }: { topo: number; aoFechar: () => void; aoTrocar: () => void }) {
  useEffect(() => escutarVoltarDoMenu(aoFechar), [aoFechar]);
  return (
    <>
      <Pressable style={s.foraDoMenu} onPress={aoFechar} accessibilityRole="button" accessibilityLabel="Fechar menu" testID="visor-foto-menu-fora" />
      <View style={[s.menu, { top: topo }]} testID="visor-foto-menu">
        <Pressable
          onPress={() => {
            aoFechar();
            aoTrocar();
          }}
          style={({ pressed }) => [s.opcao, pressed ? s.opcaoPressionada : null]}
          accessibilityRole="button"
          testID="visor-foto-trocar">
          <Icon name="camera" size={20} color={colors.ink} />
          <Text style={s.opcaoTexto}>{ROTULO_TROCAR_FOTO}</Text>
        </Pressable>
      </View>
    </>
  );
}

function pontos(e: GestureResponderEvent): Ponto[] {
  return e.nativeEvent.touches.map((t) => ({ x: t.pageX, y: t.pageY }));
}

/**
 * A foto com pinça, arraste e toque duplo. A chave (`uri`) zera o zoom quando a foto muda. T-0205: com `aoDeslizar`
 * (galeria), um dedo na foto inteira arrasta a foto na horizontal e, ao soltar, passa o deslize para a troca de foto.
 */
function FotoComZoom({ uri, rotulo, aoFalhar, aoDeslizar }: { uri: string; rotulo: string; aoFalhar?: (() => void) | undefined; aoDeslizar?: ((d: Ponto, largura: number) => void) | undefined }) {
  const [carregada, setCarregada] = useState(false);
  const escala = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const z = useRef({
    escala: 1,
    x: 0,
    y: 0,
    area: { largura: 0, altura: 0 } as Area,
    inicio: { n: 0, escala: 1, x: 0, y: 0, dist: 1, toque: { x: 0, y: 0 } as Ponto },
    moveu: false,
    /** O gesto atual teve dois dedos (pinça): ao soltar não conta como deslize. */
    pinca: false,
    ultimo: null as Toque | null,
  }).current;
  const deslizar = useRef(aoDeslizar);
  deslizar.current = aoDeslizar;

  const respondedor = useMemo(() => {
    const aplicar = (s: number, d: Ponto) => {
      z.escala = s;
      z.x = d.x;
      z.y = d.y;
      escala.setValue(s);
      tx.setValue(d.x);
      ty.setValue(d.y);
    };
    const iniciar = (p: Ponto[]) => {
      z.inicio = { n: p.length, escala: z.escala, x: z.x, y: z.y, dist: p.length >= 2 ? distancia(p[0]!, p[1]!) : 1, toque: p[0] ?? { x: 0, y: 0 } };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        z.moveu = false;
        z.pinca = false;
        iniciar(pontos(e));
      },
      onPanResponderMove: (e) => {
        const p = pontos(e);
        if (p.length === 0) return;
        if (p.length !== z.inicio.n) iniciar(p); // entrou ou saiu um dedo: nova base, sem pulo
        if (p.length >= 2) {
          z.moveu = true;
          z.pinca = true;
          const s = escalaDaPinca(z.inicio.escala, z.inicio.dist, distancia(p[0]!, p[1]!));
          aplicar(s, limitarDeslocamento({ x: z.inicio.x, y: z.inicio.y }, s, z.area));
          return;
        }
        const dx = p[0]!.x - z.inicio.toque.x;
        const dy = p[0]!.y - z.inicio.toque.y;
        if (Math.abs(dx) > ARRASTE_MIN_PX || Math.abs(dy) > ARRASTE_MIN_PX) z.moveu = true;
        if (z.escala > ESCALA_MIN) aplicar(z.escala, limitarDeslocamento({ x: z.inicio.x + dx, y: z.inicio.y + dy }, z.escala, z.area));
        else if (deslizar.current && !z.pinca) tx.setValue(dx); // galeria: a foto acompanha o dedo
      },
      onPanResponderRelease: (e) => {
        if (!z.moveu) {
          const toque: Toque = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() };
          if (ehToqueDuplo(z.ultimo, toque)) {
            z.ultimo = null;
            const s = escalaDoToqueDuplo(z.escala);
            aplicar(s, limitarDeslocamento({ x: z.x, y: z.y }, s, z.area));
            return;
          }
          z.ultimo = toque;
        } else {
          z.ultimo = null;
        }
        if (z.escala <= ESCALA_MIN + 0.01) {
          aplicar(ESCALA_MIN, { x: 0, y: 0 });
          if (z.moveu && !z.pinca && deslizar.current && z.inicio.n === 1) {
            deslizar.current({ x: e.nativeEvent.pageX - z.inicio.toque.x, y: e.nativeEvent.pageY - z.inicio.toque.y }, z.area.largura);
          }
        }
      },
      onPanResponderTerminationRequest: () => false,
    });
  }, [escala, tx, ty, z]);

  const medir = (e: LayoutChangeEvent) => {
    z.area = { largura: e.nativeEvent.layout.width, altura: e.nativeEvent.layout.height };
  };

  return (
    <View style={s.area} onLayout={medir} {...respondedor.panHandlers} testID="visor-foto-area">
      <Animated.View
        collapsable={false}
        testID={carregada ? 'visor-foto-carregada' : undefined}
        style={[s.area, { transform: [{ translateX: tx }, { translateY: ty }, { scale: escala }] }]}>
        <Image
          source={{ uri }}
          style={s.imagem}
          resizeMode="contain"
          accessibilityLabel={rotulo}
          onLoadStart={() => setCarregada(false)}
          onLoad={() => setCarregada(true)}
          onError={() => { setCarregada(false); aoFalhar?.(); }}
          testID="visor-foto-imagem"
        />
      </Animated.View>
    </View>
  );
}

/** Topo do visor antes da medida (respiro de 14 + título e subtítulo, fonte padrão). */
const ALTURA_TOPO_PADRAO = 64;

const s = StyleSheet.create({
  tela: { flex: 1, backgroundColor: colors.ink },
  fecharPressionado: { opacity: 0.5 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 14 },
  titulos: { flex: 1, minWidth: 0 },
  contador: { ...fonte.semibold, fontSize: 16, color: colors.surface },
  centro: { alignItems: 'center', justifyContent: 'center' },
  mais: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  aviso: { ...fonte.body, fontSize: 14, color: colors.surface, paddingHorizontal: 20, paddingBottom: 8 },
  foraDoMenu: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  menu: { position: 'absolute', right: 12, minWidth: 200, backgroundColor: colors.surface, borderRadius: radius.md, paddingVertical: 4, ...shadow.aviso },
  opcao: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH, paddingHorizontal: 16 },
  opcaoPressionada: { backgroundColor: colors.line },
  opcaoTexto: { ...fonte.semibold, fontSize: 16, color: colors.ink },
  titulo: { ...fonte.semibold, fontSize: 16, color: colors.surface },
  subtitulo: { ...fonte.body, fontSize: 12, color: colors.darkMuted, marginTop: 2 },
  corpo: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, overflow: 'hidden' },
  area: { width: '100%', height: '100%' },
  imagem: { width: '100%', height: '100%' },
  rolagemErro: { width: '100%' },
  mensagem: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  erro: { ...fonte.semibold, fontSize: 16, color: colors.surface, textAlign: 'center' },
});
