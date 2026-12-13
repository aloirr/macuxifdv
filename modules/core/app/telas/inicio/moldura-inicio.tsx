/** Início do Campo e do Gestão. Só o conteúdo do meio rola, entre o painel e o rodapé fixos. */
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { ALVO_TOQUE, BotaoSincronizar, colors, fonte, initials, layout, layoutCabecalho, Pressionavel, radius, Screen, space, type as t, useAtualizacaoAutomatica } from '@macuxi/ui/mobile';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCore } from '../../lib/usar-core';
import { type EscalaInicio, escalaInicio } from './escala-inicio';
import { textoUltimaSincronizacao } from './inicio-campo';
import { useFotoInicio } from './usar-inicio-campo';

const FONTES_DO_KIT = { saudacao: t.saudacao.fontSize, h2: t.h2.fontSize, label: t.label.fontSize, sub: t.sub.fontSize, ultima: t.small.fontSize };

export interface PropsMolduraInicio {
  nome: string;
  saudacao: string;
  data: string;
  detalhe?: string | null;
  citacao?: boolean;
  /** Se o chamador já leu a foto, reutiliza a URI ou null (iniciais). */
  foto?: string | null;
  sino: ReactNode;
  onPerfil: () => void;
  avisoDados?: string | null;
  children: ReactNode | ((escala: EscalaInicio) => ReactNode);
}

export function MolduraInicio(v: PropsMolduraInicio) {
  const { onPerfil, children } = v;
  const { estado } = useMotorSync();
  const core = useCore();
  const auto = useAtualizacaoAutomatica({ tz: core.tz });
  const foto = useFotoInicio(v.foto);
  const insets = useSafeAreaInsets();
  const sinoDoPainel = v.sino;
  const janela = useWindowDimensions();
  const frase = v.detalhe ?? undefined;
  const esc = useMemo(
    () => escalaInicio({ largura: janela.width, altura: janela.height, fontScale: janela.fontScale, topo: insets.top, base: insets.bottom, frase, saudacao: v.saudacao, kit: FONTES_DO_KIT }),
    [janela.width, janela.height, janela.fontScale, insets.top, insets.bottom, frase, v.saudacao],
  );
  const s = useMemo(() => estilos(esc), [esc]);
  const sincronizacao = {
    avisoDados: v.avisoDados ?? null,
    compacto: {
      altura: esc.rodape.botao,
      fonte: esc.fonte.ultima,
      ultima: textoUltimaSincronizacao(estado.sincronizado_em, core.tz),
    },
  };
  return (
    <View style={s.raiz}>
      <View style={[layoutCabecalho(insets.top), s.painel]}>
        <View style={s.linhaTopo}>
          <Pressionavel testID="abrir-perfil" accessibilityRole="button" accessibilityLabel={[v.saudacao, v.data, v.detalhe, 'Abrir perfil'].filter(Boolean).join('. ')} onPress={onPerfil} style={s.perfil}>
            <View style={s.avatar} testID="inicio.avatar" accessibilityLabel={`Foto de ${v.nome}`}>
              {foto ? <Image source={{ uri: foto }} resizeMode="cover" style={s.foto} testID="inicio.foto" /> : <Text style={s.iniciais}>{initials(v.nome)}</Text>}
            </View>
          </Pressionavel>
          <View style={s.textos}>
            <View style={s.linhaSaudacao}>
              <Pressionavel accessible={false} importantForAccessibility="no-hide-descendants" onPress={onPerfil} style={s.saudacaoBox}>
                <Text style={s.saudacao} testID="inicio.saudacao" numberOfLines={2} ellipsizeMode="tail" adjustsFontSizeToFit minimumFontScale={0.75}>
                  {v.saudacao}
                </Text>
              </Pressionavel>
              <View style={s.sinoBox}>{sinoDoPainel}</View>
            </View>
            <Pressionavel accessible={false} importantForAccessibility="no-hide-descendants" onPress={onPerfil} style={s.dataEFrase}>
              <Text style={s.data} testID="inicio.data" numberOfLines={2}>
                {v.data}
              </Text>
              {v.detalhe ? (
                <Text style={[s.frase, v.citacao && s.citacao]} testID={v.citacao ? 'inicio.frase' : 'inicio.visitas'} numberOfLines={2}>
                  {v.detalhe}
                </Text>
              ) : null}
            </Pressionavel>
          </View>
        </View>
      </View>

      <Screen testID="inicio" top={0} gap={esc.meio.gap} refreshing={auto.puxando} onRefresh={auto.puxar} contentStyle={s.meio}>
        {typeof children === 'function' ? children(esc) : children}
      </Screen>

      <View style={s.linhaSinc} testID="inicio.rodape">
        <BotaoSincronizar testID="inicio-sincronizar" {...sincronizacao} />
      </View>
    </View>
  );
}

function estilos(e: EscalaInicio) {
  const f = e.fonte;
  return StyleSheet.create({
    raiz: { flex: 1, backgroundColor: colors.ground },
    // Painel fixo, de ponta a ponta (quadro 8 de docs/marca/propostas/2026-11-12-entrada-sync): a faixa Azul noite do `CabecalhoTela`;
    // a área segura e o respiro de cima vêm só do `layoutCabecalho`
    painel: { paddingBottom: e.painel.paddingBottom, gap: e.painel.gap },
    // Variação C (docs/design/telas/inicio-cabecalho.md): foto à esquerda, textos à direita; o sino fica na linha da saudação
    linhaTopo: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    perfil: { minHeight: e.painel.avatar, minWidth: ALVO_TOQUE, justifyContent: 'center' },
    textos: { flex: 1, minWidth: 0, gap: e.painel.gap },
    // O sino (alvo de 48) sobe 10 e avança 12 no respiro do painel: só a saudação divide a linha com ele
    linhaSaudacao: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginRight: -space.md },
    saudacaoBox: { flex: 1, minWidth: 0 },
    sinoBox: { marginVertical: -10 },
    dataEFrase: { gap: e.painel.gap },
    data: { ...fonte.body, fontSize: f.data, color: colors.faixaSub },
    saudacao: { ...fonte.bold, fontSize: f.saudacao, color: colors.faixaTitulo },
    frase: { ...fonte.body, fontSize: f.frase, color: colors.faixaSub },
    avatar: { width: e.painel.avatar, height: e.painel.avatar, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.neutralBg, alignItems: 'center', justifyContent: 'center' },
    foto: { width: e.painel.avatar, height: e.painel.avatar },
    iniciais: { ...fonte.bold, fontSize: f.iniciais, color: colors.accentInk },
    meio: { paddingTop: e.meio.paddingTop, paddingBottom: e.meio.paddingBottom, flexGrow: 1 },
    citacao: { ...t.fraseInicio, fontSize: f.frase },
    linhaSinc: { paddingHorizontal: layout.telaLateral, paddingTop: e.rodape.paddingTop, paddingBottom: e.rodape.paddingBottom, backgroundColor: colors.ground },
  });
}
