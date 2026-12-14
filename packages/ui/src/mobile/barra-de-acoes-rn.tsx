/**
 * Regra 12 (30/11/2026): `BarraDeAcoes` do app (Campo e Gestão). Os botões da tela ficam juntos numa barra presa ao pé da
 * tela, fora da rolagem: principal à esquerda, secundárias depois, destrutivas por último. Spec:
 * docs/design/v1044-entrada-sem-empresa.md §6. Vai na prop `rodape` da `Screen`; com o teclado aberto, a barra sobe junto com
 * a tela (o `AcimaDoTeclado` do shell encolhe a área; a barra fica logo acima do teclado). Até 2 botões por linha, mesma
 * largura, com altura mínima de 52 dp. Ordem e conferência em `../comum/barra-de-acoes`.
 */
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { acusarBarraDeAcoes, BARRA_DE_ACOES, ordenarAcoesDaBarra, type PapelNaBarra } from '../comum/barra-de-acoes';
import { colors } from './theme';
import { Button } from './ui';

export interface AcaoDaBarra {
  id: string;
  rotulo: string;
  papel: PapelNaBarra;
  aoAcionar: () => void;
  desabilitada?: boolean;
  carregando?: boolean;
  testID?: string;
}

const VARIANTE = { principal: 'accent', secundaria: 'outlineDark', perigo: 'danger' } as const;

export function BarraDeAcoes({ acoes, testID = 'barra-de-acoes' }: { acoes: ReadonlyArray<AcaoDaBarra>; testID?: string }) {
  acusarBarraDeAcoes(acoes);
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const r = BARRA_DE_ACOES.respiro;
  // A partir de duas larguras de alvo para o texto, mais o respiro horizontal do botão.
  const largura = 2 * BARRA_DE_ACOES.alturaNoCelular * fontScale + 32;
  const limite = { minWidth: Math.min(largura, Math.max(0, width - 2 * r.lados)) };
  return (
    <View
      testID={testID}
      accessibilityLabel="Ações"
      style={[styles.barra, { paddingTop: r.topo, paddingHorizontal: r.lados, paddingBottom: Math.max(r.baixoMinimo, insets.bottom), gap: r.entre }]}
    >
      {ordenarAcoesDaBarra(acoes).map((a) => (
        <Button
          key={a.id}
          testID={a.testID}
          label={a.rotulo}
          variant={VARIANTE[a.papel]}
          height={BARRA_DE_ACOES.alturaNoCelular}
          quebrarLinha
          disabled={a.desabilitada}
          loading={a.carregando}
          onPress={a.aoAcionar}
          style={[styles.botao, limite]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  barra: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
  // 2 por linha: base de 40% e crescimento igual; o 3º desce para a linha de baixo e ocupa a largura
  botao: { flexBasis: '40%', flexGrow: 1 },
});
