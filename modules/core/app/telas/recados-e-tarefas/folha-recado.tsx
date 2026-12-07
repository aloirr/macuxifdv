/**
 * Folha rolável para leitura integral de um recado/notificação (Campo e Gestão).
 * Usa `<Folha rolavel>` de `@macuxi/ui/mobile` (com `navigationBarTranslucent`, `SafeAreaProvider` e piso seguro de 48 dp
 * acima da barra de 3 botões do Android) e botões juntos no `rodapeFixo`: apenas `Fechar`, ou `Abrir` + `Fechar` quando há
 * link interno navegável.
 */
import { Botao, colors, Folha, fonte, space, type as t } from '@macuxi/ui/mobile';
import { StyleSheet, Text, View } from 'react-native';

import { metadadosDoRecado } from './linhas-recados-e-tarefas';

export interface RecadoParaLeitura {
  id: string;
  titulo: string;
  corpo: string;
  updated_at: string;
  autor_nome?: string | null;
  destino: string | null;
}

export function FolhaLeituraRecado({
  recado,
  hoje,
  fuso,
  onFechar,
  onAbrirDestino,
  testID = 'recado-folha',
}: {
  recado: RecadoParaLeitura | null;
  hoje: string;
  fuso: string;
  onFechar: () => void;
  onAbrirDestino?: (destino: string) => void;
  testID?: string;
}) {
  const corpo = recado?.corpo?.trim() ?? '';
  const destino = recado?.destino ?? null;
  const rodapeFixo =
    destino && onAbrirDestino ? (
      <View style={s.acoes}>
        <Botao
          testID={`${testID}-abrir`}
          nivel="principal"
          rotulo="Abrir"
          style={s.botao}
          onPress={() => {
            onFechar();
            onAbrirDestino(destino);
          }}
        />
        <Botao testID={`${testID}-fechar`} nivel="neutro" alto rotulo="Fechar" style={s.botao} onPress={onFechar} />
      </View>
    ) : (
      <Botao testID={`${testID}-fechar`} nivel="principal" rotulo="Fechar" onPress={onFechar} />
    );

  return (
    <Folha
      visivel={Boolean(recado)}
      onFechar={onFechar}
      rotuloFechar="Fechar recado"
      titulo={recado?.titulo}
      rolavel
      rodapeFixo={rodapeFixo}
      testID={testID}
    >
      {recado ? (
        <View style={s.conteudo}>
          <Text style={s.meta} testID={`${testID}-meta`}>
            {metadadosDoRecado(recado, { hoje, fuso })}
          </Text>
          {corpo ? (
            <Text style={s.corpo} testID={`${testID}-corpo`} selectable>
              {corpo}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Folha>
  );
}

const s = StyleSheet.create({
  conteudo: { gap: space.md, paddingBottom: space.xs },
  meta: { ...t.sub, color: colors.ink2 },
  corpo: { ...fonte.body, fontSize: 16, lineHeight: 24, color: colors.ink },
  acoes: { flexDirection: 'row', gap: space.sm },
  botao: { flex: 1 },
});
