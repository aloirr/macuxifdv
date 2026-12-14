/**
 * Folha "Gerar orçamento com IA" nos apps Android Macuxi Campo e Gestão › Pedidos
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
import { useEffect, useRef, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import type { CustomerSummary } from '@macuxi/core/contracts';
import type { AtalhoRapidoIa, RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import { ALVO_TOQUE, Botao, ESTILO_CAMPO, Folha, RotuloCampo, colors, fonte, leituraDoRotulo, radius, type as t } from '@macuxi/ui/mobile';
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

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

const ROTULO_DESCRICAO = 'Descreva o orçamento';

// RN-IA-12: o domínio define os códigos e a ordem. A folha usa textos curtos também no campo editável.
const ATALHOS_MOBILE = ATALHOS_RAPIDOS_ORCAMENTO_IA.map(({ codigo }) => {
  switch (codigo) {
    case 'cross_sell_ultima_compra':
      return {
        codigo,
        rotulo: 'Complementar última compra',
        modeloPrompt: 'Sugira itens compatíveis em estoque para complementar a última compra do cliente.',
      };
    case 'mix_valor_alvo':
      return { codigo, rotulo: 'Por valor', modeloPrompt: 'Sugira produtos para atingir o total de R$ ' };
    case 'veiculo_peca':
      return { codigo, rotulo: 'Por veículo ou peça', modeloPrompt: 'Monte um orçamento para ' };
  }
});

type AtalhoMobile = (typeof ATALHOS_MOBILE)[number];

/** A intenção do atalho só vale enquanto o seu texto estiver em uso. Ao apagar o complemento, aguarde outro. */
function complementoDoModelo(modelo: AtalhoMobile, texto: string): string | null {
  const prefixo = modelo.modeloPrompt.trim().toLowerCase();
  const entrada = texto.trim().toLowerCase().replace(/\s+/g, ' ');
  if (entrada.startsWith(prefixo)) return entrada.slice(prefixo.length);
  return entrada && prefixo.startsWith(entrada) ? '' : null;
}

function complementoPendente(modelo: AtalhoMobile | undefined, texto: string): string | null {
  if (!modelo || modelo.codigo === 'cross_sell_ultima_compra') return null;
  const complemento = complementoDoModelo(modelo, texto);
  if (complemento === null) return null;
  if (modelo.codigo === 'mix_valor_alvo') return /\d/.test(complemento) ? null : 'Informe o valor em reais';
  return /[0-9a-zà-öø-ÿ]/.test(complemento) ? null : 'Informe o veículo ou a peça';
}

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
  const [atalho, setAtalho] = useState<AtalhoMobile | undefined>(undefined);
  const [canal, setCanal] = useState<'texto' | 'voz'>('texto');
  const [gerando, setGerando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoOrcamentoIaResposta | null>(null);
  const [cotaAtual, setCotaAtual] = useState({ usado: usadoMes, limite: limiteMes });
  const [tecladoAberto, setTecladoAberto] = useState(false);
  const campoDescricao = useRef<TextInput>(null);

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
  const texto = solicitacao.trim();
  const pendencia = complementoPendente(atalho, texto);
  const rotuloDescricao = pendencia ?? ROTULO_DESCRICAO;
  const descricaoIncompleta = texto.length < 3 || pendencia !== null;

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
    if (descricaoIncompleta) {
      if (pendencia) campoDescricao.current?.focus();
      else setErro('Descreva os itens, o veículo ou o valor do orçamento.');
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
        ...(atalho ? { atalho_rapido: atalho.codigo } : {}),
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
            quebrarLinha
            rotulo={salvando ? 'Abrindo…' : 'Abrir para revisão'}
            ocupado={salvando}
            desligado={salvando}
            onPress={() => void abrirRevisao()}
          />
          <View style={styles.linhaSecundarios}>
            <Botao
              testID="ia-orcamento-mobile-refazer"
              alto
              quebrarLinha
              style={styles.secundario}
              rotulo="Ajustar"
              desligado={salvando}
              onPress={() => setRascunho(null)}
            />
            <Botao
              testID="ia-orcamento-mobile-fechar"
              nivel="perigo"
              alto
              quebrarLinha
              style={styles.secundario}
              rotulo="Descartar"
              desligado={salvando}
              onPress={limparEFechar}
            />
          </View>
        </>
      ) : (
        <View style={styles.linhaSecundarios}>
          <BotaoIaEstrelas
            testID="ia-orcamento-mobile-gerar"
            nivel="principal"
            alto
            quebrarLinha
            style={styles.principal}
            rotulo={gerando ? 'Montando…' : 'Gerar orçamento'}
            ocupado={gerando}
            desligado={offline || gerando || !selecaoInicialCompleta || descricaoIncompleta}
            onPress={() => void gerar()}
          />
          <Botao
            testID="ia-orcamento-mobile-cancelar"
            rotulo="Fechar"
            alto
            quebrarLinha
            style={styles.secundario}
            desligado={gerando}
            onPress={limparEFechar}
          />
        </View>
      )}
    </View>
  );

  const renderAtalhos = () => {
    const botoes = ATALHOS_MOBILE.map((a) => {
      const ativo = atalho?.codigo === a.codigo;
      return (
        <Pressable
          key={a.codigo}
          testID={`ia-orcamento-mobile-atalho-${a.codigo}`}
          accessibilityRole="button"
          accessibilityState={{ selected: ativo }}
          onPress={() => {
            setErro(null);
            setAtalho(a);
            setSolicitacao(a.modeloPrompt);
            setCanal('texto');
            campoDescricao.current?.focus();
          }}
          style={[styles.atalho, ativo && styles.atalhoAtivo]}
        >
          <Text style={[styles.atalhoTexto, ativo && styles.atalhoTextoAtivo]}>
            {a.rotulo}
          </Text>
        </Pressable>
      );
    });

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
              <RotuloCampo somenteVisual obrigatorio>{rotuloDescricao}</RotuloCampo>
              <Pressable
                testID="ia-orcamento-mobile-voz"
                accessibilityRole="button"
                style={styles.voz}
                onPress={() => {
                  setCanal('voz');
                  setErro('Use o microfone do teclado do aparelho para ditar o pedido no campo abaixo.');
                }}
              >
                <Text style={styles.linkVoz}>{canal === 'voz' ? 'Ditado ativo' : 'Ditar por voz'}</Text>
              </Pressable>
            </View>
            <TextInput
              ref={campoDescricao}
              testID="ia-orcamento-mobile-campo"
              multiline
              numberOfLines={tecladoAberto ? 3 : 4}
              maxLength={1500}
              value={solicitacao}
              onChangeText={(txt) => {
                setErro(null);
                if (atalho && complementoDoModelo(atalho, txt) === null) setAtalho(undefined);
                setSolicitacao(txt);
              }}
              placeholder="Ex.: 2 caixas de filtro de óleo Hilux e 4 jogos de pastilha Corolla"
              placeholderTextColor={colors.ink3}
              style={[ESTILO_CAMPO.entrada, ESTILO_CAMPO.entradaObrigatoria, styles.input, tecladoAberto && styles.inputCompacto]}
              textAlignVertical="top"
              accessibilityLabel={leituraDoRotulo(rotuloDescricao, false, true)}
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
                <View style={styles.dadosItem}>
                  <Text style={t.bodyStrong}>{it.nome}</Text>
                  <Text style={t.small}>
                    {it.sku} · {it.quantidade} × {it.embalagem_rotulo} · {formatBRL(it.preco_embalagem_cents)}
                  </Text>
                </View>
                <Text style={[t.bodyStrong, styles.valor]}>
                  {formatBRL(it.subtotal_cents)}
                </Text>
              </View>
            ))}
            <View style={styles.linhaTotal}>
              <Text style={t.bodyStrong}>Total</Text>
              <Text style={[t.bodyStrong, styles.valor]} testID="ia-orcamento-mobile-total">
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
  atalho: {
    minHeight: ALVO_TOQUE,
    minWidth: ALVO_TOQUE,
    maxWidth: '100%',
    flexGrow: 1,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  atalhoAtivo: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  atalhoTexto: { ...t.sub, ...fonte.medium, color: colors.ink, textAlign: 'center' },
  atalhoTextoAtivo: { color: colors.onAccent },
  blocoCampo: { gap: 6 },
  linhaLabel: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, alignItems: 'center' },
  voz: { minHeight: ALVO_TOQUE, minWidth: ALVO_TOQUE, maxWidth: '100%', marginLeft: 'auto', justifyContent: 'center' },
  linkVoz: { ...t.sub, ...fonte.semibold, color: colors.accentInk },
  input: { minHeight: 88, paddingVertical: 10 },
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
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  dadosItem: { minWidth: '50%', flexBasis: 0, flexGrow: 1, flexShrink: 1 },
  valor: { maxWidth: '100%', marginLeft: 'auto', textAlign: 'right', fontVariant: ['tabular-nums'] },
  linhaTotal: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.ground,
  },
  rodapeBotoes: { gap: 8 },
  linhaSecundarios: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  principal: { flexGrow: 2, flexShrink: 1 },
  secundario: { flexGrow: 1, flexShrink: 1 },
});
