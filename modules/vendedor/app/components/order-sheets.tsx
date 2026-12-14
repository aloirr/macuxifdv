/**
 * Folhas das ações do pedido (detalhe do pedido):
 * - Cancelar pedido ou orçamento com motivo opcional. Só o rascunho salvo localmente é excluído.
 * - Exportar PDF: para o cliente (sem desconto) ou para o escritório (tabela, desconto, alçada, histórico).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Botao, BotaoFolha, Folha, Icon, LinhaOpcaoFolha, colors, fonte, radius, type as t } from '@macuxi/ui/mobile';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { OrderPdfView } from '../lib/order-pdf';
import { textoCancelarDocumento } from '../lib/textos-pedido';

/** Folha inferior sobre o componente oficial `Folha` do kit `@macuxi/ui/mobile` (teclado + barra Android 3 botões). */
export function BottomSheet({
  visible,
  onClose,
  label,
  testID,
  evitarTeclado = true,
  rodapeFixo,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  label: string;
  testID: string;
  evitarTeclado?: boolean;
  rodapeFixo?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Folha
      visivel={visible}
      onFechar={onClose}
      rotuloFechar="Fechar"
      rotuloAcessivel={label}
      testID={testID}
      evitarTeclado={evitarTeclado}
      rolavel
      rodapeFixo={rodapeFixo}
    >
      {children}
    </Folha>
  );
}

export function DeleteOrderSheet({
  visible,
  title,
  queued,
  rascunhoSalvo = false,
  ehOrcamento = false,
  solicitaAoErp = false,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  queued: boolean;
  rascunhoSalvo?: boolean;
  ehOrcamento?: boolean;
  /** RN-VEN-31 (T-0114): pedido já enviado com o aceite do conector: o texto diz que o cancelamento é pedido ao ERP */
  solicitaAoErp?: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (visible) setReason('');
  }, [visible]);
  const x = textoCancelarDocumento({ ehOrcamento, naFila: queued, titulo: title, solicitaAoErp, rascunhoSalvo });
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      label={x.rotuloAcessivel}
      testID="delete-sheet"
      evitarTeclado={!queued}
      rodapeFixo={
        <View style={styles.rodapeBotoes}>
          <Botao nivel="perigo" alto quebrarLinha testID="delete-confirm" rotulo={busy ? x.ocupado : x.confirmar} desligado={busy} onPress={() => onConfirm(reason)} />
          <BotaoFolha tom="contorno" testID="delete-cancel" rotulo="Voltar" onPress={onClose} />
        </View>
      }
    >
      <View style={[styles.tile, { backgroundColor: colors.dangerBg }]}>
        <Icon name={rascunhoSalvo ? 'trash' : 'close'} size={22} color={colors.danger} />
      </View>
      <Text style={styles.title}>{x.titulo}</Text>
      <Text style={styles.para}>{x.descricao}</Text>
      {!queued ? (
        <View style={{ gap: 4 }}>
          <Text style={t.label}>Motivo (opcional)</Text>
          <TextInput
            testID="delete-reason"
            value={reason}
            onChangeText={setReason}
            placeholder="Ex.: cliente desistiu"
            placeholderTextColor={colors.ink3}
            maxLength={500}
            style={styles.input}
            accessibilityLabel="Motivo do cancelamento"
          />
        </View>
      ) : null}
      {error ? (
        <Text style={[t.small, { color: colors.danger }]} testID="delete-error">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

/** Rejeitar pedido (RN-GES-08): o motivo é obrigatório (3+ caracteres) e o vendedor o vê no app. */
export function DecisionSheet({
  visible,
  title,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  useEffect(() => {
    if (visible) setMotivo('');
  }, [visible]);
  const ok = motivo.trim().length >= 3;
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      label="Rejeitar pedido"
      testID="reject-sheet"
      evitarTeclado
      rodapeFixo={
        <View style={styles.rodapeBotoes}>
          <BotaoFolha tom="perigo" testID="reject-confirm" rotulo={busy ? 'Rejeitando…' : 'Rejeitar pedido'} desligado={busy || !ok} onPress={() => onConfirm(motivo)} />
          <BotaoFolha tom="contorno" testID="reject-cancel" rotulo="Voltar" onPress={onClose} />
        </View>
      }
    >
      <View style={[styles.tile, { backgroundColor: colors.dangerBg }]}>
        <Icon name="close" size={22} color={colors.danger} />
      </View>
      <Text style={styles.title}>Rejeitar {title.toLowerCase()}?</Text>
      <Text style={styles.para}>O vendedor vê o motivo no aplicativo. Escreva o que ele precisa ajustar.</Text>
      <View style={{ gap: 4 }}>
        <Text style={t.label}>Motivo (obrigatório)</Text>
        <TextInput
          testID="reject-reason"
          value={motivo}
          onChangeText={setMotivo}
          placeholder="Ex.: desconto acima da política para este cliente"
          placeholderTextColor={colors.ink3}
          maxLength={500}
          style={styles.input}
          accessibilityLabel="Motivo da rejeição"
        />
        {motivo.length > 0 && !ok ? <Text style={[t.small, { color: colors.danger }]}>Escreva ao menos 3 caracteres.</Text> : null}
      </View>
      {error ? (
        <Text style={[t.small, { color: colors.danger }]} testID="reject-error">
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}

export function PdfSheet({ visible, busy, error, onClose, onPick }: { visible: boolean; busy: OrderPdfView | null; error: string | null; onClose: () => void; onPick: (view: OrderPdfView) => void }) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      label="Exportar PDF"
      testID="pdf-sheet"
      evitarTeclado={false}
      rodapeFixo={
        <Pressable testID="pdf-close" accessibilityRole="button" onPress={onClose} style={styles.textBtn}>
          <Text style={styles.textBtnLabel}>Fechar</Text>
        </Pressable>
      }
    >
      <View style={{ gap: 2 }}>
        <Text style={styles.overline}>EXPORTAR PDF</Text>
        <Text style={styles.title}>Para quem é o PDF?</Text>
      </View>
      <LinhaOpcaoFolha
        testID="pdf-customer"
        titulo={busy === 'customer' ? 'Gerando…' : 'Para o cliente'}
        texto="Preço final por item e total. Sem percentual de desconto."
        desligado={busy !== null}
        onPress={() => onPick('customer')}
      />
      <LinhaOpcaoFolha
        testID="pdf-bko"
        titulo={busy === 'bko' ? 'Gerando…' : 'Para o escritório'}
        texto="Preço de tabela, desconto, líquido, alçada, status e histórico."
        desligado={busy !== null}
        onPress={() => onPick('bko')}
      />
      {error ? <Text style={[t.small, { color: colors.danger }]}>{error}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  tile: { width: 44, height: 44, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  title: t.h1Small,
  overline: t.rotulo,
  para: { ...fonte.body, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  input: { height: 46, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.md, paddingHorizontal: 12, ...fonte.body, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  rodapeBotoes: { gap: 8 },
  textBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  textBtnLabel: { ...fonte.semibold, fontSize: 14, color: colors.ink2 },
});
