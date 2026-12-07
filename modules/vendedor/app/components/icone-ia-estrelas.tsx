/**
 * Ícone vetorial oficial de IA (estrelas brilhando / Sparkles) e botão padrão do kit mobile
 * para todas as ações de IA do módulo Vendedor (sem emoji; pedido literal do Alexandre).
 */
import { ALTURA, colors, estiloDoNivel, folgaDeToque, fonte, Pressionavel, type NivelBotao } from '@macuxi/ui/mobile';
import { ActivityIndicator, Platform, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const ocultoLeitorDeTela =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as object)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as object);

/**
 * Estrelas brilhando (Sparkles — 3 estrelas vetoriais de 4 pontas).
 * Sem emoji; usa `react-native-svg` igual ao `Icon` de `@macuxi/ui/mobile`.
 */
export function IconeIaEstrelas({ size = 18, color = colors.accentInk }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...ocultoLeitorDeTela}>
      {/* Estrela principal brilhando (4 pontas) */}
      <Path
        d="M9.75 2.5L11.45 7.55L16.5 9.25L11.45 10.95L9.75 16L8.05 10.95L3 9.25L8.05 7.55L9.75 2.5Z"
        fill={color}
      />
      {/* Estrela média superior direita */}
      <Path
        d="M18.25 3.25L19.15 5.85L21.75 6.75L19.15 7.65L18.25 10.25L17.35 7.65L14.75 6.75L17.35 5.85L18.25 3.25Z"
        fill={color}
      />
      {/* Estrela menor inferior direita */}
      <Path
        d="M17.25 14L17.95 16.05L20 16.75L17.95 17.45L17.25 19.5L16.55 17.45L14.5 16.75L16.55 16.05L17.25 14Z"
        fill={color}
      />
    </Svg>
  );
}

/**
 * Botão no visual exato do `Botao` de `@macuxi/ui/mobile`, exibindo sempre o ícone vetorial
 * de estrelas brilhando (`IconeIaEstrelas`) antes do rótulo.
 */
export function BotaoIaEstrelas({
  rotulo,
  onPress,
  nivel = 'secundario',
  alto,
  desligado,
  ocupado,
  rotuloAcessivel,
  style,
  testID,
}: {
  rotulo: string;
  onPress?: () => void;
  nivel?: NivelBotao;
  alto?: boolean;
  desligado?: boolean;
  ocupado?: boolean;
  rotuloAcessivel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const off = Boolean(desligado || ocupado);
  const v = estiloDoNivel(nivel, { alto, desabilitado: Boolean(desligado) });
  return (
    <Pressionavel
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={rotuloAcessivel ?? rotulo}
      accessibilityState={{ disabled: off, busy: Boolean(ocupado) }}
      disabled={off}
      onPress={onPress}
      vibrar={nivel === 'principal'}
      hitSlop={v.altura < ALTURA.toque ? { top: folgaDeToque(v.altura), bottom: folgaDeToque(v.altura) } : undefined}
      style={[
        s.botao,
        {
          height: v.altura,
          borderRadius: v.raio,
          backgroundColor: v.fundo,
          borderWidth: v.larguraBorda,
          borderColor: v.borda ?? 'transparent',
        },
        style,
      ]}
    >
      {ocupado ? (
        <ActivityIndicator color={v.texto} size="small" />
      ) : (
        <IconeIaEstrelas size={v.tamanhoFonte + 3} color={v.texto} />
      )}
      <Text style={[s.texto, { color: v.texto, fontSize: v.tamanhoFonte }]} numberOfLines={1}>
        {rotulo}
      </Text>
    </Pressionavel>
  );
}

const s = StyleSheet.create({
  botao: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  texto: {
    ...fonte.semibold,
  },
});
