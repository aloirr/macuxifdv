/**
 * Páginas do PDF no visor (T-0186, v1.0.16): o react-native-pdf desenha o temporário local (`fonteDoPdf`, sem o cache da
 * biblioteca), com rolagem e zoom dela. O topo, o carregando e as mensagens são os do visor de foto comum (`VisorDeFoto`);
 * o carregando da biblioteca troca o "0.00%" pelo mesmo indicador (MC-0159).
 */
import { colors } from '@macuxi/ui/mobile';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Pdf from 'react-native-pdf';

import { fonteDoPdf } from '@/lib/visor-pdf';

type Props = { uri: string; aoFalhar: () => void };

export function PaginasDoPdf(props: Props) {
  return <Documento key={props.uri} {...props} />;
}

function Documento({ uri, aoFalhar }: Props) {
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState({ atual: 0, total: 0 });
  // Os dois eventos podem chegar em qualquer ordem. O arquivo local por si só não confirma a página.
  const confirmada = Number.isSafeInteger(total) && pagina.total === total && pagina.atual <= total;
  const marcador = confirmada && (pagina.atual === 1 || pagina.atual === 2) ? `visor-pdf-pagina-${pagina.atual}` : undefined;

  // Alterar as props do leitor a cada página pode redesenhar o PDF no Android e perder o zoom.
  const leitor = useMemo(() => (
    <Pdf
      source={fonteDoPdf(uri)}
      trustAllCerts={false}
      renderActivityIndicator={() => <ActivityIndicator color={colors.surface} />}
      style={s.pdf}
      onLoadComplete={(paginas) => setTotal(paginas)}
      onPageChanged={(atual, paginas) => setPagina({ atual, total: paginas })}
      onError={() => {
        setTotal(0);
        setPagina({ atual: 0, total: 0 });
        aoFalhar();
      }}
    />
  ), [uri, aoFalhar]);
  return <View collapsable={false} style={s.pdf} testID={marcador}>{leitor}</View>;
}

const s = StyleSheet.create({
  pdf: { flex: 1, width: '100%', backgroundColor: colors.ink },
});
