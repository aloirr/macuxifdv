/**
 * T-0221, critério 8 (RN-CORE-13, "T2 sim"): aviso em destaque da localização em segundo plano, antes da janela do Android.
 * No padrão da tela "Permissões" (`tela-permissoes.tsx`, `docs/design/loja-play/ficha.md` §4.2): faixa Azul noite com o
 * título, cartão branco com o texto, quem vê, o link da Política de privacidade (navegador do sistema, logo depois do quem vê,
 * revisão de UX L1) e o passo seguinte e,
 * no pé, "Continuar" (abre a janela do Android) e "Agora não" (adia). O Voltar do Android também adia.
 * Textos e regra de quando aparece em `lib/aviso-localizacao.ts`.
 */
import { Button, CABECALHO, CabecalhoTela, Card, colors, estiloBarraDeStatus, fonte, LinkTexto } from '@macuxi/ui/mobile';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AccessibilityInfo, BackHandler, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TEXTOS_AVISO_LOCALIZACAO, URL_POLITICA_PRIVACIDADE } from '@/lib/aviso-localizacao';
import type { Variante } from '@/lib/variante-tipo';

export function TelaAvisoLocalizacao({
  variante,
  onResponder,
}: {
  variante: Variante;
  /** `true` = "Continuar"; `false` = "Agora não" ou Voltar. */
  onResponder: (continuar: boolean) => void;
}) {
  const t = TEXTOS_AVISO_LOCALIZACAO[variante];
  const insets = useSafeAreaInsets();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(t.titulo);
  }, [t.titulo]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onResponder(false);
      return true;
    });
    return () => sub.remove();
  }, [onResponder]);
  return (
    <View testID="tela-aviso-localizacao" style={[StyleSheet.absoluteFill, styles.root]} accessibilityViewIsModal>
      <StatusBar style={estiloBarraDeStatus(true)} />
      <CabecalhoTela titulo={t.titulo} />
      <ScrollView contentContainerStyle={styles.conteudo}>
        <Card style={styles.cartao}>
          <Text style={styles.texto} testID="aviso-localizacao-texto">
            {t.texto}
          </Text>
          <Text style={styles.apoio} testID="aviso-localizacao-quem-ve">
            {t.quemVe}
          </Text>
          <View style={styles.link}>
            <LinkTexto
              testID="aviso-localizacao-privacidade"
              rotulo={t.link}
              onPress={() => void Linking.openURL(URL_POLITICA_PRIVACIDADE).catch(() => undefined)}
            />
          </View>
          <Text style={styles.apoio} testID="aviso-localizacao-passo">
            {t.passoSeguinte}
          </Text>
        </Card>
      </ScrollView>
      <View style={[styles.pe, { paddingBottom: Math.max(16, insets.bottom + 12) }]}>
        <Button testID="aviso-localizacao-continuar" label={t.continuar} variant="accent" height={52} onPress={() => onResponder(true)} />
        <Button testID="aviso-localizacao-agora-nao" label={t.agoraNao} variant="ghost" height={44} onPress={() => onResponder(false)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: colors.ground, zIndex: 12 },
  conteudo: { flexGrow: 1, paddingHorizontal: 20, gap: 12, paddingTop: CABECALHO.respiroCorpo, paddingBottom: 24 },
  cartao: { gap: 12, padding: 16 },
  texto: { ...fonte.body, fontSize: 16, lineHeight: 24, color: colors.ink },
  apoio: { ...fonte.body, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  link: { alignItems: 'flex-start' },
  pe: { paddingHorizontal: 20, paddingTop: 8, gap: 4 },
});
