/**
 * Faixa do login (T-0172; quadro 3 de docs/marca/propostas/2026-11-12-entrada-sync/entrada-sync.png; manual da marca:
 * "Login, splash e portal: o logo negativo fica na faixa Azul noite, e o formulário fica no Pérola"). Faixa Azul noite
 * de largura total no topo, cobrindo também a barra de status (`useCorDaFaixa`), com o logo horizontal negativo à
 * esquerda. O formulário segue embaixo, no fundo Pérola do app.
 * T-0209 (docs/design/v1044-entrada-sem-empresa.md §1): depois do logo, um divisor e o nome da área ("Campo" ou "Gestão"),
 * como a `MarcaNaFaixa` do BKO; área de proteção do manual §2.3 (logo até 44 dp, 28 dp até o divisor, 14 dp até o nome).
 */
import { colors, fonte, TEMAS_ENTRADA } from '@macuxi/ui/mobile';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { useCorDaFaixa } from '@/components/area-segura';
import { LOGO_HORIZONTAL_NEGATIVO, PROPORCAO_LOGO_HORIZONTAL, svgParaDesenho } from '@/lib/logo-marca';

/** Altura máxima do logo na faixa (dp); a largura sai da proporção do viewBox. */
const ALTURA_LOGO = 44;

export function FaixaDoLogin({ area }: { area: string }) {
  useCorDaFaixa(colors.accent);
  return (
    <View style={styles.faixa}>
      <StatusBar style="light" />
      <View testID="login.faixa" accessible accessibilityRole="header" accessibilityLabel={`Macuxi Força de Vendas, ${area}`} style={styles.linha}>
        {/* A marca cede espaço ao nome da área, mesmo com fonte ampliada ou em janela estreita. */}
        <View style={styles.marca}>
          <SvgXml xml={svgParaDesenho(LOGO_HORIZONTAL_NEGATIVO)} width="100%" height="100%" preserveAspectRatio="xMinYMid meet" />
        </View>
        <View style={styles.divisor} />
        <Text style={styles.area} numberOfLines={1}>
          {area}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  faixa: { alignSelf: 'stretch', backgroundColor: colors.accent, paddingHorizontal: 24, paddingVertical: 28, alignItems: 'flex-start' },
  linha: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  marca: { width: Math.round(ALTURA_LOGO * PROPORCAO_LOGO_HORIZONTAL), height: ALTURA_LOGO, flexShrink: 1 },
  divisor: { width: 1, height: 28, marginLeft: 28, marginRight: 14, backgroundColor: TEMAS_ENTRADA.faixa.textoClaro, opacity: 0.4 },
  area: { ...fonte.bold, fontSize: 18, color: TEMAS_ENTRADA.faixa.textoClaro, flexShrink: 0 },
});
