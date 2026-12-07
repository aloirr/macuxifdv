/**
 * Folha "Gerar orçamento com IA" no App Android Macuxi Campo › Pedidos
 * (ADR 0090, RF-IA-06..08, RN-IA-06..12, RN-VEN-15, RN-VEN-38/39, RN-VEN-42).
 *
 * Enxugamento obrigatório aplicado (Parecer 05/12/2026, item 4):
 * - Online: exibe SOMENTE a cota discreta (`X / Y no mês`), ZERO banner explicando que precisa de internet;
 * - Offline: exibe o aviso curto (`AVISO_OFFLINE_ASSISTENTE_IA`) e desabilita só o botão `Gerar orçamento`,
 *   sem afetar a criação manual offline;
 * - Apenas os 3 atalhos rápidos expressamente autorizados;
 * - Alertas exclusivamente na barra `Alertas:` no topo da prévia (`RN-VEN-42`), nunca duplicados na linha;
 * - Botões sempre embaixo e juntos em barra única no rodapé da folha.
 */
import { useEffect, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import type { CustomerSummary } from '@macuxi/core/contracts';
import type { AtalhoRapidoIa, RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import { Botao, Folha, colors, radius, type as t } from '@macuxi/ui/mobile';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  avisoOfflineAssistenteIa,
  rotuloCotaMesIa,
} from '../../domain/assistente-ia';
import type { FormaDePagamento, PrazoDePagamento } from '../../domain/pagamento';
import { errorMessage } from '../lib/erros';
import type { LimitesDoCliente } from '../lib/pagamento-pedido';
import { BotaoIaEstrelas } from './icone-ia-estrelas';
import { SeletorClientePagamento } from './seletor-cliente-pagamento';

export interface PropsModalOrcamentoIaMobile {
  visivel: boolean;
  offline: boolean;
  usadoMes: number;
  limiteMes: number;
  clientes: CustomerSummary[];
  formas: readonly FormaDePagamento[];
  prazos: readonly PrazoDePagamento[];
  limitesDe: (clienteId: string) => LimitesDoCliente;
  onFechar: () => void;
  onGerar: (entrada: {
    cliente_id: string;
    forma_pagamento_id?: string;
    prazo_pagamento_id?: string;
    solicitacao: string;
    canal: 'texto' | 'voz';
    atalho_rapido?: AtalhoRapidoIa;
  }) => Promise<RascunhoOrcamentoIaResposta>;
  onAbrirRevisao: (rascunho: RascunhoOrcamentoIaResposta) => Promise<void> | void;
}

export function ModalOrcamentoIaMobile({
  visivel,
  offline,
  usadoMes,
  limiteMes,
  clientes,
  formas,
  prazos,
  limitesDe,
  onFechar,
  onGerar,
  onAbrirRevisao,
}: PropsModalOrcamentoIaMobile) {
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [formaPagamentoId, setFormaPagamentoId] = useState<string | null>(null);
  const [prazoPagamentoId, setPrazoPagamentoId] = useState<string | null>(null);
  const [solicitacao, setSolicitacao] = useState('');
  const [atalho, setAtalho] = useState<AtalhoRapidoIa | undefined>(undefined);
  const [canal, setCanal] = useState<'texto' | 'voz'>('texto');
  const [gerando, setGerando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoOrcamentoIaResposta | null>(null);
  const [cotaAtual, setCotaAtual] = useState({ usado: usadoMes, limite: limiteMes });
  const [tecladoAberto, setTecladoAberto] = useState(false);

  const exigePagamento = formas.length > 0;
  const selecaoInicialCompleta = Boolean(
    clienteId && (!exigePagamento || (formaPagamentoId && prazoPagamentoId)),
  );

  useEffect(() => {
    setCotaAtual({ usado: usadoMes, limite: limiteMes });
  }, [usadoMes, limiteMes]);

  useEffect(() => {
    if (!visivel) {
      setTecladoAberto(false);
      return;
    }
    const evMostrar = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const evEsconder = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(evMostrar, () => setTecladoAberto(true));
    const s2 = Keyboard.addListener(evEsconder, () => setTecladoAberto(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, [visivel]);

  const avisoOffline = avisoOfflineAssistenteIa(offline);

  const limparEFechar = () => {
    Keyboard.dismiss();
    setClienteId(null);
    setFormaPagamentoId(null);
    setPrazoPagamentoId(null);
    setSolicitacao('');
    setAtalho(undefined);
    setCanal('texto');
    setErro(null);
    setRascunho(null);
    onFechar();
  };

  const gerar = async () => {
    if (offline) {
      setErro(avisoOffline);
      return;
    }
    if (!clienteId) {
      setErro('Selecione um cliente da carteira antes de gerar o orçamento.');
      return;
    }
    if (exigePagamento && (!formaPagamentoId || !prazoPagamentoId)) {
      setErro('Escolha a forma de pagamento e o prazo permitidos para este cliente.');
      return;
    }
    const texto = solicitacao.trim();
    if (texto.length < 3) {
      setErro('Descreva os itens, o veículo ou o valor alvo para montar o orçamento.');
      return;
    }
    Keyboard.dismiss();
    setGerando(true);
    setErro(null);
    try {
      const res = await onGerar({
        cliente_id: clienteId,
        ...(formaPagamentoId ? { forma_pagamento_id: formaPagamentoId } : {}),
        ...(prazoPagamentoId ? { prazo_pagamento_id: prazoPagamentoId } : {}),
        solicitacao: texto,
        canal,
        ...(atalho ? { atalho_rapido: atalho } : {}),
      });
      setRascunho(res);
      setCotaAtual({ usado: res.cota_usuario.usado_mes, limite: res.cota_usuario.limite_mes });
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setGerando(false);
    }
  };

  const abrirRevisao = async () => {
    if (!rascunho || salvando) return;
    setSalvando(true);
    try {
      await onAbrirRevisao(rascunho);
      limparEFechar();
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setSalvando(false);
    }
  };

  // Botões sempre embaixo e juntos em barra única no rodapé fixo (alvos >= 48 dp, sem ✕ duplicado no topo)
  const rodapeBotoes = (
    <View style={styles.rodapeBotoes} testID="ia-orcamento-mobile-rodape">
      {rascunho ? (
        <>
          <Botao
            testID="ia-orcamento-mobile-abrir-revisao"
            nivel="principal"
            alto
            rotulo={salvando ? 'Abrindo…' : 'Abrir para revisão'}
            ocupado={salvando}
            desligado={salvando}
            onPress={() => void abrirRevisao()}
          />
          <View style={styles.linhaSecundarios}>
            <View style={{ flex: 1 }}>
              <Botao
                testID="ia-orcamento-mobile-refazer"
                alto
                rotulo="Ajustar"
                desligado={salvando}
                onPress={() => setRascunho(null)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao
                testID="ia-orcamento-mobile-fechar"
                nivel="perigo"
                alto
                rotulo="Descartar"
                desligado={salvando}
                onPress={limparEFechar}
              />
            </View>
          </View>
        </>
      ) : (
        <View style={styles.linhaSecundarios}>
          <View style={{ flex: 1 }}>
            <BotaoIaEstrelas
              testID="ia-orcamento-mobile-gerar"
              nivel="principal"
              alto
              rotulo={gerando ? 'Montando…' : 'Gerar orçamento'}
              ocupado={gerando}
              desligado={offline || gerando || !selecaoInicialCompleta || solicitacao.trim().length < 3}
              onPress={() => void gerar()}
            />
          </View>
          <Botao
            testID="ia-orcamento-mobile-cancelar"
            rotulo="Fechar"
            alto
            desligado={gerando}
            onPress={limparEFechar}
          />
        </View>
      )}
    </View>
  );

  const renderAtalhos = () => {
    const botoes = ATALHOS_RAPIDOS_ORCAMENTO_IA.map((a) => {
      const ativo = atalho === a.codigo;
      return (
        <Pressable
          key={a.codigo}
          testID={`ia-orcamento-mobile-atalho-${a.codigo}`}
          accessibilityRole="button"
          onPress={() => {
            setAtalho(a.codigo);
            setSolicitacao(a.modeloPrompt);
            setCanal('texto');
          }}
          style={[styles.atalho, tecladoAberto && styles.atalhoCompacto, ativo && styles.atalhoAtivo]}
        >
          <Text style={[styles.atalhoTexto, ativo && styles.atalhoTextoAtivo]} numberOfLines={tecladoAberto ? 1 : 2}>
            {a.rotulo}
          </Text>
        </Pressable>
      );
    });

    if (tecladoAberto) {
      return (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.atalhosHorizontal}
          testID="ia-orcamento-mobile-atalhos"
        >
          {botoes}
        </ScrollView>
      );
    }

    return (
      <View style={styles.atalhos} testID="ia-orcamento-mobile-atalhos">
        {botoes}
      </View>
    );
  };

  return (
    <Folha
      visivel={visivel}
      onFechar={limparEFechar}
      rotuloFechar="Fechar assistente de orçamento com IA"
      titulo="Gerar orçamento com IA"
      evitarTeclado
      rodapeFixo={rodapeBotoes}
      testID="ia-orcamento-mobile-sheet"
    >
      <View style={styles.linhaCota}>
        <Text style={t.small} testID="ia-orcamento-mobile-cota">
          {rotuloCotaMesIa(cotaAtual.usado, cotaAtual.limite, true)}
        </Text>
      </View>

      {/* Parecer item 4: aviso de internet exibido SOMENTE quando offline */}
      {avisoOffline ? (
        <View style={styles.caixaAviso} testID="ia-orcamento-mobile-offline">
          <Text style={styles.textoAviso}>{avisoOffline}</Text>
        </View>
      ) : null}

      {erro ? (
        <View style={styles.caixaErro} testID="ia-orcamento-mobile-erro">
          <Text style={styles.textoErro}>{erro}</Text>
        </View>
      ) : null}

      {!rascunho ? (
        <View style={styles.corpoConteudo}>
          <SeletorClientePagamento
            clientes={clientes}
            formas={formas}
            prazos={prazos}
            limitesDe={limitesDe}
            clienteId={clienteId}
            formaPagamentoId={formaPagamentoId}
            prazoPagamentoId={prazoPagamentoId}
            onMudarCliente={(c, padrao) => {
              setClienteId(c?.id ?? null);
              setFormaPagamentoId(padrao.formaId);
              setPrazoPagamentoId(padrao.prazoId);
              setErro(null);
            }}
            onMudarForma={(fId, pId) => {
              setFormaPagamentoId(fId);
              setPrazoPagamentoId(pId);
              setErro(null);
            }}
            onMudarPrazo={(pId) => {
              setPrazoPagamentoId(pId);
              setErro(null);
            }}
            prefixoTestID="ia-orcamento-mobile"
            compacto={tecladoAberto}
          />

          {renderAtalhos()}

          <View style={styles.blocoCampo}>
            <View style={styles.linhaLabel}>
              <Text style={t.label}>Descreva o orçamento</Text>
              <Pressable
                testID="ia-orcamento-mobile-voz"
                accessibilityRole="button"
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                onPress={() => {
                  setCanal('voz');
                  setErro('Use o microfone do teclado do aparelho para ditar o pedido no campo abaixo.');
                }}
              >
                <Text style={styles.linkVoz}>{canal === 'voz' ? 'Ditado ativo' : 'Ditar por voz'}</Text>
              </Pressable>
            </View>
            <TextInput
              testID="ia-orcamento-mobile-campo"
              multiline
              numberOfLines={tecladoAberto ? 3 : 4}
              maxLength={1500}
              value={solicitacao}
              onChangeText={(txt) => setSolicitacao(txt)}
              placeholder="Ex.: 2 caixas de filtro de óleo Hilux e 4 jogos de pastilha Corolla"
              placeholderTextColor={colors.ink3}
              style={[styles.input, tecladoAberto && styles.inputCompacto]}
              textAlignVertical="top"
              accessibilityLabel="Descrição do orçamento para a IA"
            />
          </View>
        </View>
      ) : (
        <View style={styles.previa} testID="ia-orcamento-mobile-previa">
          <View style={styles.cabecalhoCliente}>
            <Text style={t.bodyStrong}>{rascunho.cliente.nome}</Text>
            <Text style={t.small}>
              {rascunho.cliente.tabela_preco_nome} · {rascunho.frete_tipo}
              {rascunho.forma_pagamento_nome ? ` · ${rascunho.forma_pagamento_nome}` : ''}
            </Text>
          </View>

          {/* RN-VEN-42: alertas exclusivamente na barra Alertas:, nunca repetidos na linha */}
          {rascunho.alertas.length > 0 ? (
            <View style={styles.caixaAviso} testID="ia-orcamento-mobile-alertas">
              <Text style={styles.textoAviso}>
                <Text style={{ fontWeight: '700' }}>Alertas: </Text>
                {rascunho.alertas.map((a) => a.mensagem).join(' · ')}
              </Text>
            </View>
          ) : null}

          <View style={styles.listaItens}>
            {rascunho.itens.map((it) => (
              <View key={`${it.product_id}-${it.unidade}`} style={styles.linhaItem} testID={`ia-orcamento-mobile-item-${it.sku}`}>
                <View style={{ flex: 1 }}>
                  <Text style={t.bodyStrong} numberOfLines={1}>
                    {it.nome}
                  </Text>
                  <Text style={t.small}>
                    {it.sku} · {it.quantidade} × {it.embalagem_rotulo} · {formatBRL(it.preco_embalagem_cents)}
                  </Text>
                </View>
                <Text style={[t.bodyStrong, { fontVariant: ['tabular-nums'] }]}>
                  {formatBRL(it.subtotal_cents)}
                </Text>
              </View>
            ))}
            <View style={styles.linhaTotal}>
              <Text style={t.bodyStrong}>Total</Text>
              <Text style={[t.bodyStrong, { fontVariant: ['tabular-nums'] }]} testID="ia-orcamento-mobile-total">
                {formatBRL(rascunho.total_cents)}
              </Text>
            </View>
          </View>
        </View>
      )}
    </Folha>
  );
}

const styles = StyleSheet.create({
  linhaCota: { flexDirection: 'row', justifyContent: 'flex-end' },
  corpoConteudo: { gap: 10 },
  atalhos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  atalhosHorizontal: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  atalho: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  atalhoCompacto: {
    paddingVertical: 5,
    paddingHorizontal: 9,
  },
  atalhoAtivo: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  atalhoTexto: { fontSize: 12, color: colors.ink, fontWeight: '500' },
  atalhoTextoAtivo: { color: '#FFFFFF' },
  blocoCampo: { gap: 6 },
  linhaLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  linkVoz: { fontSize: 12, fontWeight: '600', color: colors.accentInk },
  input: {
    minHeight: 88,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: 10,
    fontSize: 14,
    color: colors.ink,
  },
  inputCompacto: {
    minHeight: 68,
  },
  caixaAviso: {
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  textoAviso: { fontSize: 12, color: colors.warning },
  caixaErro: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  textoErro: { fontSize: 12, color: colors.danger },
  previa: { gap: 10 },
  cabecalhoCliente: {
    backgroundColor: colors.ground,
    borderRadius: radius.md,
    padding: 10,
    gap: 2,
  },
  listaItens: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.cartao,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  linhaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  linhaTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.ground,
  },
  rodapeBotoes: { gap: 8 },
  linhaSecundarios: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});
