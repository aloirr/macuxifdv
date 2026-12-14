/** O painel e a ação ficam fixos enquanto houver espaço para o conteúdo entre eles. */
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { ALVO_TOQUE, BotaoSincronizar, colors, fonte, initials, layout, layoutCabecalho, Pressionavel, radius, Screen, space, type as t, useAtualizacaoAutomatica, useSincronizacao } from '@macuxi/ui/mobile';
import type { ReactNode } from 'react';
import { cloneElement, isValidElement, useMemo, useState } from 'react';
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
  const completaVisivel = useSincronizacao()?.completaEmCurso;
  const foto = useFotoInicio(v.foto);
  const insets = useSafeAreaInsets();
  // O painel tem fundo claro mesmo se o shell anterior passar o sino da faixa azul.
  const sinoDoPainel = isValidElement<{ sobreFaixa?: boolean }>(v.sino) && v.sino.props.sobreFaixa === true
    ? cloneElement(v.sino, { sobreFaixa: false }) : v.sino;
  const janela = useWindowDimensions();
  const [alturaUtil, setAlturaUtil] = useState(0);
  const frase = v.detalhe ?? undefined;
  const esc = useMemo(
    () => escalaInicio({ largura: janela.width, altura: janela.height, alturaUtil, fontScale: janela.fontScale, topo: insets.top, base: insets.bottom, frase, saudacao: v.saudacao, kit: FONTES_DO_KIT }),
    [janela.width, janela.height, alturaUtil, janela.fontScale, insets.top, insets.bottom, frase, v.saudacao],
  );
  const s = useMemo(() => estilos(esc), [esc]);
  const detalhe = v.detalhe ? (
    <Text style={[s.frase, v.citacao && s.citacao]} testID={v.citacao ? 'inicio.frase' : 'inicio.visitas'}>
      {v.detalhe}
    </Text>
  ) : null;
  const sincronizacao = {
    avisoDados: v.avisoDados ?? null,
    compacto: {
      altura: esc.rodape.botao,
      fonte: esc.fonte.ultima,
      ultima: textoUltimaSincronizacao(estado.sincronizado_em, core.tz),
    },
  };
  const topo = (
    <>
      <View style={[layoutCabecalho(insets.top), s.faixa]}>
        <Text style={s.saudacao} testID="inicio.saudacao" accessibilityRole="header" numberOfLines={2} ellipsizeMode="tail">
          {v.saudacao}
        </Text>
      </View>
      <View style={s.painel}>
        <View style={s.linhaPerfil}>
          <Pressionavel testID="abrir-perfil" accessibilityRole="button" accessibilityLabel={[v.data, v.detalhe, 'Abrir perfil'].filter(Boolean).join('. ')} onPress={onPerfil} style={s.perfil}>
            <View style={s.avatar} testID="inicio.avatar" accessibilityLabel={`Foto de ${v.nome}`}>
              {foto ? <Image source={{ uri: foto }} resizeMode="cover" style={s.foto} testID="inicio.foto" /> : <Text style={s.iniciais}>{initials(v.nome)}</Text>}
            </View>
            <View style={s.textos} importantForAccessibility="no-hide-descendants">
              <Text style={s.data} testID="inicio.data">
                {v.data}
              </Text>
              {!esc.fraseAbaixo ? detalhe : null}
            </View>
          </Pressionavel>
          <View style={s.sinoBox}>{sinoDoPainel}</View>
        </View>
        {esc.fraseAbaixo ? (
          <Pressionavel accessible={false} importantForAccessibility="no-hide-descendants" onPress={onPerfil}>{detalhe}</Pressionavel>
        ) : null}
      </View>
    </>
  );
  const rodape = (
    <View style={s.linhaSinc} testID="inicio.rodape">
      <BotaoSincronizar testID="inicio-sincronizar" {...sincronizacao} />
    </View>
  );
  return (
    <View style={s.raiz} onLayout={(e) => setAlturaUtil(e.nativeEvent.layout.height)}>
      {!esc.rolarTudo ? topo : null}
      <Screen
        compacta
        testID="inicio"
        top={0}
        gap={0}
        refreshing={!completaVisivel && !estado.sincronizando && auto.puxando}
        onRefresh={auto.puxar}
        contentStyle={s.rolagem}>
        {esc.rolarTudo ? topo : null}
        <View style={s.meio}>{typeof children === 'function' ? children(esc) : children}</View>
        {esc.rolarTudo ? rodape : null}
      </Screen>
      {!esc.rolarTudo ? rodape : null}
    </View>
  );
}

function estilos(e: EscalaInicio) {
  const f = e.fonte;
  return StyleSheet.create({
    raiz: { flex: 1, backgroundColor: colors.ground },
    // A saudação fica sozinha no azul. A foto, o texto do dia e o sino ficam no painel claro.
    faixa: { paddingBottom: e.painel.paddingBottom },
    painel: { backgroundColor: colors.surface, gap: e.painel.gap, paddingHorizontal: layout.telaLateral, paddingVertical: e.meio.paddingTop },
    linhaPerfil: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    perfil: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md },
    textos: { flex: 1, minWidth: 0, gap: e.painel.gap },
    sinoBox: { minWidth: ALVO_TOQUE, minHeight: ALVO_TOQUE, alignItems: 'center', justifyContent: 'center' },
    data: { ...fonte.body, fontSize: f.data, color: colors.ink2 },
    saudacao: { ...fonte.bold, fontSize: f.saudacao, color: colors.faixaTitulo },
    frase: { ...fonte.body, fontSize: f.frase, color: colors.ink2 },
    avatar: { width: e.painel.avatar, height: e.painel.avatar, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.neutralBg, alignItems: 'center', justifyContent: 'center' },
    foto: { width: e.painel.avatar, height: e.painel.avatar },
    iniciais: { ...fonte.bold, fontSize: f.iniciais, color: colors.accentInk },
    rolagem: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
    meio: { gap: e.meio.gap, paddingHorizontal: layout.telaLateral, paddingTop: e.meio.paddingTop, paddingBottom: e.meio.paddingBottom },
    citacao: { ...t.fraseInicio, fontSize: f.frase, color: colors.accentInk },
    linhaSinc: { paddingHorizontal: layout.telaLateral, paddingTop: e.rodape.paddingTop, paddingBottom: e.rodape.paddingBottom, backgroundColor: colors.ground },
  });
}
