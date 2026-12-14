/**
 * RD-0951: `CampoTexto`, o campo de texto com rótulo do app (Campo e Gestão), e `RotuloCampo`, o rótulo de campo único.
 * O `CampoSenha` usa o mesmo rótulo e a mesma entrada (`ESTILO_CAMPO`), então "Código da empresa", "E-mail" e "Senha" saem
 * no mesmo peso e no mesmo tamanho (manual da marca §5.2: mesmo papel, mesmo peso).
 *
 *   Código da empresa          ← rótulo de campo 14/600
 *   [ acme                   ] ← 52 dp, texto 16/400
 *   Informe o código.          ← erro 12, vermelho (só quando há)
 *
 * v1.0.28 (pré-cadastro, docs/design/telas/campo-cliente-pre-cadastro.md §3):
 * - `mascara` ('documento' | 'cep' | 'telefone'): pontuação ao digitar e teclado numérico (`../comum/campo-mascara.ts`); `aoMudar`
 *   recebe o texto formatado (o módulo guarda `somenteDigitos`).
 * - `opcional`: "Complemento (opcional)" no rótulo.
 * - `obrigatorio`: fundo `#FFF8EB`, borda `#A47838` (1,5 dp) e asterisco `*` em `danger` (Manual da Marca §3, ACH-3B-15).
 * - `falta`: a marca do formulário do Campo (T-0166: borda `danger` de 2 dp + `TextoDaFalta`); use com `faltaVisivel`.
 */
import type { Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { aplicarMascara, leituraDoRotulo, propsDeTecladoDaMascara, SUFIXO_OPCIONAL, type MascaraCampo } from '../comum/campo-mascara';
import { leituraDaFalta, leituraDoCampoComFalta, MARCA_DA_FALTA } from './falta';
import { TextoDaFalta } from './falta-rn';
import { colors, fonte, radius } from './theme';

/** Altura do campo (dp): a mesma do botão principal e do `CampoSenha`. */
export const ALTURA_CAMPO = 52;

/** Rótulo, entrada e erro de todo campo de texto do kit (`CampoTexto`, `CampoSenha`). */
export const ESTILO_CAMPO = StyleSheet.create({
  caixa: { gap: 4 },
  rotulo: { ...fonte.semibold, fontSize: 14, color: colors.ink },
  entrada: {
    minHeight: ALTURA_CAMPO,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    ...fonte.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  /** Destaque oficial de campo obrigatório (Manual da Marca §3, ACH-3B-15). */
  entradaObrigatoria: {
    backgroundColor: colors.campoObrigatorioBg,
    borderColor: colors.campoObrigatorioBorda,
    borderWidth: 1.5,
  },
  entradaComErro: { borderColor: colors.danger },
  /** A mesma marca do `bordaDaFalta` (T-0166), tipada para o TextInput. */
  entradaComFalta: { borderColor: MARCA_DA_FALTA.cor, borderWidth: MARCA_DA_FALTA.larguraBorda },
  erro: { ...fonte.body, fontSize: 12, color: colors.danger },
  opcional: { ...fonte.body, color: colors.ink3 },
  obrigatorio: { ...fonte.bold, color: colors.danger },
  /** `CampoLeitura`: a mesma caixa, no fundo `ground` e com a borda fraca (`line`), sem cursor (ADR 0072). */
  leitura: { justifyContent: 'center', backgroundColor: colors.ground, borderColor: colors.line },
  valorLeitura: { ...fonte.body, fontSize: 16, color: colors.ink },
});

/**
 * Campo só leitura (ADR 0072: "Parcelas" do prazo do ERP, "30/60/90 dias" ou "À vista"): o mesmo `RotuloCampo` e a mesma
 * altura do `CampoTexto`, fundo `ground`, sem borda forte, sem toque e sem cursor; o TalkBack lê "rótulo, valor" como desligado.
 * `testID` (opcional) vai na caixa do valor, como o do `CampoTexto` vai na entrada (o teste lê o valor por ele).
 */
export function CampoLeitura({ rotulo, valor, testID }: { rotulo: string; valor: string; testID?: string }) {
  return (
    <View style={ESTILO_CAMPO.caixa}>
      <RotuloCampo somenteVisual>{rotulo}</RotuloCampo>
      <View
        testID={testID}
        accessible
        accessibilityLabel={`${rotulo}, ${valor}`}
        accessibilityState={{ disabled: true }}
        style={[ESTILO_CAMPO.entrada, ESTILO_CAMPO.leitura]}
      >
        <Text style={ESTILO_CAMPO.valorLeitura} numberOfLines={2}>
          {valor}
        </Text>
      </View>
    </View>
  );
}

/**
 * Rótulo de campo (acima ou ao lado da entrada), o único do kit (RD-0953). Use quando o controle não é um `CampoTexto`
 * (ex.: `ListaSuspensa`, `Desconto`, data). `numberOfLines`: com fonte grande, quebra em até N linhas.
 */
export function RotuloCampo({
  children,
  nativeID,
  numberOfLines,
  opcional,
  obrigatorio,
  somenteVisual = false,
}: {
  children: string;
  nativeID?: string;
  numberOfLines?: number;
  /** O próprio controle já anuncia o rótulo, sua condição e o valor. */
  somenteVisual?: boolean;
  /** Campo que a empresa deixou opcional: " (opcional)" em `ink3`. */
  opcional?: boolean;
  /** Campo obrigatório: exibe `*` em `colors.danger` (Manual da Marca §3, ACH-3B-15). */
  obrigatorio?: boolean;
}) {
  const mostrarObrigatorio = Boolean(obrigatorio) && !opcional;
  return (
    <Text
      style={ESTILO_CAMPO.rotulo}
      nativeID={nativeID}
      numberOfLines={numberOfLines}
      accessible={!somenteVisual}
      accessibilityElementsHidden={somenteVisual}
      importantForAccessibility={somenteVisual ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={somenteVisual ? undefined : leituraDoRotulo(children, opcional, obrigatorio)}>
      {children}
      {opcional ? <Text style={ESTILO_CAMPO.opcional}>{` ${SUFIXO_OPCIONAL}`}</Text> : null}
      {mostrarObrigatorio ? <Text style={ESTILO_CAMPO.obrigatorio}>*</Text> : null}
    </Text>
  );
}

export type CampoTextoProps = Omit<TextInputProps, 'value' | 'onChangeText' | 'style' | 'accessibilityLabel'> & {
  /** Rótulo acima do campo e nome falado do campo ("Código da empresa", "E-mail"). */
  rotulo: string;
  valor: string;
  aoMudar: (texto: string) => void;
  /** Texto do erro, embaixo do campo; a borda fica vermelha. `true` = só a borda (o texto fica na área de alertas). */
  erro?: string | boolean | undefined;
  inputRef?: Ref<TextInput>;
  /** Pontuação ao digitar e teclado numérico; `aoMudar` recebe o texto já formatado. */
  mascara?: MascaraCampo;
  /** " (opcional)" no rótulo. */
  opcional?: boolean;
  /** Campo obrigatório: aplica fundo `#FFF8EB`, borda `#A47838` e `*` vermelho no rótulo (ACH-3B-15). */
  obrigatorio?: boolean;
  /** Falta já visível (`faltaVisivel`): borda `danger` de 2 dp e o texto embaixo, com ícone (padrão do formulário, T-0166). */
  falta?: string | null;
};

export function CampoTexto({ rotulo, valor, aoMudar, erro, inputRef, mascara, opcional, obrigatorio, falta, ...resto }: CampoTextoProps) {
  const teclado = mascara ? propsDeTecladoDaMascara(mascara) : null;
  const destacarObrigatorio = Boolean(obrigatorio) && !opcional;
  const leitura = leituraDoCampoComFalta(leituraDoRotulo(rotulo, opcional, obrigatorio), null, leituraDaFalta(falta, destacarObrigatorio));
  const titulo = (
    <RotuloCampo somenteVisual opcional={opcional} obrigatorio={destacarObrigatorio}>
      {rotulo}
    </RotuloCampo>
  );
  return (
    <View style={ESTILO_CAMPO.caixa}>
      {/* Na folha, o roteiro toca no rótulo para recolher o teclado. Só a entrada deve anunciá-lo. */}
      {resto.testID ? (
        <View testID={`${resto.testID}-rotulo`} collapsable={false} accessible={false}>
          {titulo}
        </View>
      ) : titulo}
      <TextInput
        autoCorrect={false}
        placeholderTextColor={colors.ink3}
        {...teclado}
        {...resto}
        ref={inputRef}
        value={mascara ? aplicarMascara(mascara, valor) : valor}
        onChangeText={mascara ? (texto) => aoMudar(aplicarMascara(mascara, texto)) : aoMudar}
        accessibilityLabel={leitura}
        style={[
          ESTILO_CAMPO.entrada,
          destacarObrigatorio ? ESTILO_CAMPO.entradaObrigatoria : null,
          erro ? ESTILO_CAMPO.entradaComErro : null,
          falta ? ESTILO_CAMPO.entradaComFalta : null,
        ]}
      />
      {typeof erro === 'string' && erro ? <Text style={ESTILO_CAMPO.erro}>{erro}</Text> : null}
      <TextoDaFalta texto={falta} />
    </View>
  );
}
