/**
 * T-0204 (v1.0.44): `RodapeLegal`, a linha do pé da tela de Entrar do app (Campo e Gestão). Spec:
 * docs/design/v1044-entrada-sem-empresa.md §2. "© <ano> Macuxi" em ink2; os links em accentInk, semibold, sublinhados,
 * com alvo de 44 de altura; o separador "·" em ink3. Os links abrem no navegador do sistema; link sem endereço não aparece.
 * Partes e textos em `../comum/rodape-legal` (pura).
 */
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { partesDoRodapeLegal, RODAPE_LEGAL } from '../comum/rodape-legal';
import { colors, fonte } from './theme';

export function RodapeLegal({
  ano,
  termosUrl,
  privacidadeUrl,
  testID = 'login.rodape-legal',
}: {
  /** Ano mostrado; sem ele, o ano corrente do relógio (a prop serve ao teste). */
  ano?: number;
  /** Endereço da página de Termos de uso; sem ele, o link não aparece. */
  termosUrl?: string;
  /** Endereço da página de Política de privacidade; sem ele, o link não aparece. */
  privacidadeUrl?: string;
  testID?: string;
}) {
  const partes = partesDoRodapeLegal({ ano, termosUrl, privacidadeUrl });
  return (
    <View testID={testID} style={styles.linha}>
      {partes.map((p, i) => {
        if (p.tipo === 'link') {
          return (
            <Pressable
              key={`${p.chave}`}
              testID={`${testID}.${p.chave}`}
              accessibilityRole="link"
              accessibilityLabel={p.texto}
              onPress={() => void Linking.openURL(p.url)}
              style={styles.alvo}
            >
              <Text style={styles.link}>{p.texto}</Text>
            </Pressable>
          );
        }
        return (
          <Text key={`${p.tipo}-${i}`} style={p.tipo === 'marca' || p.tipo === 'produto' ? styles.marca : styles.separador} accessibilityElementsHidden={p.tipo === 'separador'} importantForAccessibility={p.tipo === 'separador' ? 'no' : 'auto'}>
            {p.texto}
          </Text>
        );
      })}
    </View>
  );
}

const texto = { fontSize: RODAPE_LEGAL.fonte, lineHeight: RODAPE_LEGAL.linha } as const;

const styles = StyleSheet.create({
  linha: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 6 },
  marca: { ...fonte.body, ...texto, color: colors.ink2 },
  separador: { ...fonte.body, ...texto, color: colors.ink3 },
  alvo: { minHeight: RODAPE_LEGAL.alvoMinimo, justifyContent: 'center' },
  link: { ...fonte.semibold, ...texto, color: colors.accentInk, textDecorationLine: 'underline' },
});
