/**
 * Galeria no topo da ficha do produto (RN-CAT-23, T-0205; simulação `docs/design/galeria-produto-v1045.md`). Largura toda, 4:3,
 * foto inteira (sem recorte), deslizar para o lado, pílula "n de N" só com 2+ fotos. Foto que ainda não veio = caixa neutra com o
 * ícone `galeria`, sem texto nem spinner. Tocar abre o visor do shell com a passagem entre fotos (sem título). Só a foto da tela e
 * as vizinhas carregam. Produto sem foto: não há galeria (a ficha começa pelo Preço).
 */
import { useAmbiente } from '@macuxi/platform-sdk/react';
import { colors, fonte, Icon } from '@macuxi/ui/mobile';
import { useCallback, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { enderecosParaVisor, indiceDoDeslize, pedidoDoVisor, pilulaDaGaleria, quemCarrega, type FotoDaFicha } from '../lib/galeria';
import { urlBaixavel } from '../lib/miniatura-resolvedor';
import { useFotoInteira, useMiniaturaDaMidia } from './miniatura';

function Slide({ foto, indice, atual, total, largura, aoTocar }: { foto: FotoDaFicha; indice: number; atual: number; total: number; largura: number; aoTocar: (i: number) => void }) {
  const quer = quemCarrega(atual, indice);
  const miniUri = useMiniaturaDaMidia(foto.chave, foto.miniatura, quer);
  const inteiraUri = useFotoInteira(foto.inteira, indice === atual);
  const uri = inteiraUri ?? miniUri;
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={total > 1 ? `Foto ${indice + 1} de ${total}` : 'Foto do produto'} onPress={() => aoTocar(indice)} style={[s.slide, { width: largura, height: Math.round((largura * 3) / 4) }]} testID={`galeria-foto-${indice + 1}`}>
      {uri ? <Image source={{ uri }} style={s.imagem} resizeMode="contain" accessible={false} fadeDuration={0} /> : <Icon name="galeria" size={40} color={colors.ink3} />}
    </Pressable>
  );
}

export function GaleriaDoProduto({ fotos }: { fotos: readonly FotoDaFicha[] }) {
  const ambiente = useAmbiente();
  const [largura, setLargura] = useState(0);
  const [atual, setAtual] = useState(0);
  const total = fotos.length;
  const aoMedir = useCallback((e: LayoutChangeEvent) => setLargura(Math.round(e.nativeEvent.layout.width)), []);
  const aoDeslizar = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => setAtual(indiceDoDeslize(e.nativeEvent.contentOffset.x, largura, total)), [largura, total]);

  const abrir = useCallback(
    async (tocada: number) => {
      const resolver = async (f: FotoDaFicha): Promise<string | null> => {
        try {
          return (f.inteira ? await urlBaixavel(f.inteira) : null) ?? (await urlBaixavel(f.miniatura));
        } catch {
          return null;
        }
      };
      const enderecos = await enderecosParaVisor(fotos, tocada, resolver);
      const pedido = pedidoDoVisor(enderecos, tocada);
      if (pedido) return void ambiente.abrirFoto?.(pedido);
      const id = fotos[tocada]?.miniatura.arquivo_id; // sem endereço local: o visor resolve e mostra "Sem internet" se for o caso
      if (id) ambiente.abrirFoto?.({ arquivo_id: id });
    },
    [ambiente, fotos],
  );

  if (total === 0) return null;
  const pilula = pilulaDaGaleria(atual, total);
  return (
    <View style={s.caixa} onLayout={aoMedir} testID="produto-galeria">
      {largura > 0 ? (
        <FlatList
          data={fotos}
          keyExtractor={(f) => f.chave}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={total > 1}
          style={{ width: largura, height: Math.round((largura * 3) / 4) }}
          getItemLayout={(_d, i) => ({ length: largura, offset: largura * i, index: i })}
          onMomentumScrollEnd={aoDeslizar}
          renderItem={({ item, index }) => <Slide foto={item} indice={index} atual={atual} total={total} largura={largura} aoTocar={(i) => void abrir(i)} />}
          initialNumToRender={2}
          windowSize={3}
        />
      ) : null}
      {pilula ? (
        <View style={s.pilula} pointerEvents="none" accessible accessibilityLabel={pilula} testID="produto-galeria-pilula">
          <Text style={s.pilulaTexto}>{pilula}</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  caixa: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, overflow: 'hidden' },
  slide: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutralBg },
  imagem: { width: '100%', height: '100%' },
  pilula: { position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 12, minHeight: 28, borderRadius: 14, justifyContent: 'center', backgroundColor: 'rgba(22,32,42,0.78)' },
  pilulaTexto: { ...fonte.semibold, fontSize: 14, color: '#FFFFFF' },
});
