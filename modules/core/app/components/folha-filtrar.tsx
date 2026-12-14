/**
 * Folha "Filtrar" do filtro padrão do Campo: título, ✕, grupos com rótulo e,
 * com vários grupos, o rodapé `Ver N …` (principal, 52 dp) + `Limpar` (neutro). Ver aplica e fecha. Limpar mantém a folha aberta. Composição sobre a `Folha` do kit
 * enquanto o `FolhaFiltro` do kit (designer-ux) não chega; quando chegar, as telas trocam este arquivo por ele.
 * O campo de Data que abre a `FolhaPeriodo` é o `CampoAbrir` do kit (RD-0509). Sem regra e sem texto fixo: tudo por props.
 */
import { Botao, Folha, type as t } from '@macuxi/ui/mobile';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

export function FolhaFiltrar({
  visivel,
  onFechar,
  titulo,
  rotuloFechar,
  limpar,
  ver,
  children,
  testID,
}: {
  visivel: boolean;
  onFechar: () => void;
  /** "Filtrar". */
  titulo: string;
  /** ✕ e toque fora ("Fechar o filtro"). */
  rotuloFechar: string;
  /** "Limpar": volta ao padrão; a folha fica aberta. */
  limpar: { rotulo: string; onPress: () => void; desligado?: boolean; testID?: string };
  /** "Ver 4 visitas": aplica e fecha. */
  ver: { rotulo: string; onPress: () => void; ocupado?: boolean; desligado?: boolean; testID?: string };
  children: ReactNode;
  testID: string;
}) {
  return (
    <Folha
      visivel={visivel}
      onFechar={onFechar}
      rotuloFechar={rotuloFechar}
      titulo={titulo}
      fechar={{ rotulo: rotuloFechar }}
      rolavel
      evitarTeclado
      testID={testID}
      rodapeFixo={
        <View style={s.rodape}>
          <Botao nivel="principal" quebrarLinha rotulo={ver.rotulo} onPress={ver.onPress} ocupado={ver.ocupado} desligado={ver.desligado} style={s.ver} testID={ver.testID ?? `${testID}-ver`} />
          <Botao nivel="neutro" alto quebrarLinha rotulo={limpar.rotulo} onPress={limpar.onPress} desligado={limpar.desligado} style={s.limpar} testID={limpar.testID ?? `${testID}-limpar`} />
        </View>
      }
    >
      <View style={s.grupos}>{children}</View>
    </Folha>
  );
}

/** Grupo da folha: rótulo (`t.label`, 12/600 `ink2`) e o conteúdo (busca, campo de escolha ou chips). */
export function GrupoFiltro({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <View style={s.grupo}>
      <Text style={t.label} accessibilityRole="header">
        {rotulo}
      </Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  grupos: { gap: 16 },
  grupo: { gap: 8 },
  rodape: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  limpar: { flexGrow: 2, flexShrink: 1 },
  ver: { flexGrow: 3, flexShrink: 1 },
});
