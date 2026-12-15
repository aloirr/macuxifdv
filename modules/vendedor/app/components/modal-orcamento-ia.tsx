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
import { formatarQuantidade } from '@macuxi/comum/quantidade';
import type { CustomerSummary } from '@macuxi/core/contracts';
import type { AtalhoRapidoIa, RascunhoOrcamentoIaResposta } from '@macuxi/platform-sdk';
import { ALVO_TOQUE, Botao, Dialogo, ESTILO_CAMPO, Folha, RotuloCampo, colors, fonte, leituraDoRotulo, radius, type as t } from '@macuxi/ui/mobile';
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ATALHOS_MOBILE,
  avisoOfflineAssistenteIa,
  avisosDoRascunhoIa,
  correspondeASelecaoIa,
  complementoDoModelo,
  complementoPendente,
  EXEMPLO_ORCAMENTO_IA,
  motivoDaLinhaIa,
  opcoesDoRascunhoIa,
  ORIENTACAO_OPCOES_IA,
  rotuloCotaMesIa,
} from '../../domain/assistente-ia';
import { validarPagamento, type FormaDePagamento, type PrazoDePagamento } from '../../domain/pagamento';
import { errorMessage } from '../lib/erros';
import type { LimitesDoCliente } from '../lib/pagamento-pedido';
import { BotaoIaEstrelas } from './icone-ia-estrelas';
import { SeletorClientePagamento } from './seletor-cliente-pagamento';

const ROTULO_DESCRICAO = 'Descreva o orçamento';

type AtalhoMobile = (typeof ATALHOS_MOBILE)[number];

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
  const [ajudaVoz, setAjudaVoz] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoOrcamentoIaResposta | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [anterior, setAnterior] = useState<{
    previa: RascunhoOrcamentoIaResposta;
    solicitacao: string;
    atalho?: AtalhoMobile;
    canal: 'texto' | 'voz';
  } | null>(null);
  const [opcoes, setOpcoes] = useState<string[]>([]);
  const foraDoTotal = rascunho ? opcoesDoRascunhoIa(rascunho.nao_encontrados) : opcoes;
  const avisos = rascunho ? avisosDoRascunhoIa(rascunho).filter((a) => !foraDoTotal.includes(a)) : [];
  const versao = useRef(0);
  const emCurso = useRef(false);
  const invalidar = (manterOpcoes = false) => {
    versao.current += 1;
    if (!manterOpcoes) setOpcoes([]);
    setAjudaVoz(false);
    setRascunho(null);
    setErro(null);
  };

  useEffect(() => {
    if (!visivel) {
      setAnterior(null);
      setConfirmarDescarte(false);
      setOpcoes([]);
      setRascunho(null);
      setErro(null);
    }
    return () => {
      versao.current += 1;
    };
  }, [visivel]);

  const ajustar = () => {
    if (!rascunho || emCurso.current) return;
    setAnterior({ previa: rascunho, solicitacao, atalho, canal });
    setOpcoes(foraDoTotal);
    invalidar(true);
  };
  const voltarAPrevia = () => {
    if (!anterior || emCurso.current) return;
    Keyboard.dismiss();
    invalidar();
    setClienteId(anterior.previa.cliente.id);
    setFormaPagamentoId(anterior.previa.forma_pagamento_id);
    setPrazoPagamentoId(anterior.previa.prazo_pagamento_id);
    setSolicitacao(anterior.solicitacao);
    setAtalho(anterior.atalho);
    setCanal(anterior.canal);
    setRascunho(anterior.previa);
    setAnterior(null);
  };
  const [cotaAtual, setCotaAtual] = useState({ usado: usadoMes, limite: limiteMes });
  const [tecladoAberto, setTecladoAberto] = useState(false);
  const campoDescricao = useRef<TextInput>(null);

  const cotaEsgotada = cotaAtual.usado >= cotaAtual.limite;
  const selecaoInicialCompleta = Boolean(clienteId && clientes.some((c) => c.id === clienteId) &&
    validarPagamento({
      cliente: limitesDe(clienteId),
      forma: formas.find((f) => f.id === formaPagamentoId),
      prazo: prazos.find((p) => p.id === prazoPagamentoId),
    }).ok);

  useEffect(() => {
    setCotaAtual({ usado: usadoMes, limite: limiteMes });
  }, [usadoMes, limiteMes]);

  useEffect(() => {
    // A folha recém-aberta pode capturar o foco inicial antes de o campo estar na janela.
    if (!visivel || !anterior || cotaEsgotada || typeof requestAnimationFrame !== 'function') return;
    const quadro = requestAnimationFrame(() => campoDescricao.current?.focus());
    return () => cancelAnimationFrame(quadro);
  }, [visivel, anterior, cotaEsgotada]);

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
    invalidar();
    setAnterior(null);
    setConfirmarDescarte(false);
    Keyboard.dismiss();
    setClienteId(null);
    setFormaPagamentoId(null);
    setPrazoPagamentoId(null);
    setSolicitacao('');
    setAtalho(undefined);
    setCanal('texto');
    onFechar();
  };

  const pedirSaida = () => {
    if (emCurso.current) return;
    if (rascunho || anterior) setConfirmarDescarte(true);
    else limparEFechar();
  };

  const gerar = async () => {
    if (emCurso.current || offline || cotaEsgotada) return;
    if (!clienteId) {
      setErro('Selecione um cliente da carteira antes de gerar o orçamento.');
      return;
    }
    if (!selecaoInicialCompleta) {
      setErro('Escolha a forma de pagamento e o prazo permitidos para este cliente.');
      return;
    }
    if (descricaoIncompleta) {
      if (pendencia) campoDescricao.current?.focus();
      else setErro('Descreva os itens, o veículo ou o valor do orçamento.');
      return;
    }
    Keyboard.dismiss();
    const atual = ++versao.current;
    emCurso.current = true;
    setGerando(true);
    setAjudaVoz(false);
    setOpcoes([]);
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
      setCotaAtual({ usado: res.cota_usuario.usado_mes, limite: res.cota_usuario.limite_mes });
      if (versao.current !== atual) return;
      if (!correspondeASelecaoIa(res, clienteId, formaPagamentoId, prazoPagamentoId)) {
        setErro('Confira o cliente e o pagamento antes de gerar novamente.');
        return;
      }
      setAnterior(null);
      setRascunho(res);
    } catch (e) {
      if (versao.current === atual) setErro(errorMessage(e));
    } finally {
      // Editar invalida a resposta. O envio só é liberado quando o anterior terminar.
      emCurso.current = false;
      setGerando(false);
    }
  };

  const abrirRevisao = async () => {
    if (!rascunho || emCurso.current) return;
    if (!selecaoInicialCompleta) {
      setErro('Em Ajustar, confira o cliente e o pagamento.');
      return;
    }
    emCurso.current = true;
    setErro(null);
    setSalvando(true);
    try {
      await onAbrirRevisao(rascunho);
      limparEFechar();
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      emCurso.current = false;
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
              onPress={ajustar}
            />
            <Botao
              testID="ia-orcamento-mobile-fechar"
              nivel="perigo"
              alto
              quebrarLinha
              style={styles.secundario}
              rotulo="Descartar"
              desligado={salvando}
              onPress={pedirSaida}
            />
          </View>
        </>
      ) : (
        <View style={styles.linhaSecundarios}>
          {!cotaEsgotada && <BotaoIaEstrelas
            testID="ia-orcamento-mobile-gerar"
            nivel="principal"
            alto
            quebrarLinha
            style={styles.principal}
            rotulo={gerando ? 'Montando…' : 'Gerar orçamento'}
            ocupado={gerando}
            desligado={offline || gerando || !selecaoInicialCompleta || descricaoIncompleta}
            onPress={() => void gerar()}
          />}
          <Botao
            testID="ia-orcamento-mobile-cancelar"
            rotulo={anterior ? 'Voltar à prévia' : 'Fechar'}
            alto
            quebrarLinha
            style={styles.secundario}
            desligado={gerando}
            onPress={anterior ? voltarAPrevia : pedirSaida}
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
            invalidar();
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

  const alternativas = foraDoTotal.length > 0 ? (
    <View testID="ia-orcamento-mobile-alternativas">
      <Text style={t.label}>{ORIENTACAO_OPCOES_IA}</Text>
      {foraDoTotal.map((opcao) => <Text key={opcao} style={styles.textoAviso}>{opcao}</Text>)}
    </View>
  ) : null;

  return (
    <>
    <Folha
      key={rascunho ? 'previa' : 'descricao'}
      visivel={visivel}
      onFechar={pedirSaida}
      rotuloFechar="Fechar assistente de orçamento com IA"
      titulo={rascunho ? 'Prévia do orçamento' : 'Orçamento com IA'}
      evitarTeclado
      rodapeFixo={rodapeBotoes}
      testID="ia-orcamento-mobile-sheet"
    >
      <View style={styles.linhaCota}>
        <Text style={t.small} testID="ia-orcamento-mobile-cota">
          {cotaEsgotada && !rascunho ? 'Cota mensal esgotada' : rotuloCotaMesIa(cotaAtual.usado, cotaAtual.limite, true)}
        </Text>
      </View>

      {/* Parecer item 4: aviso de internet exibido SOMENTE quando offline */}
      {avisoOffline && !rascunho && !cotaEsgotada ? (
        <View style={styles.caixaAviso} testID="ia-orcamento-mobile-offline">
          <Text style={styles.textoAviso}>{avisoOffline}</Text>
        </View>
      ) : null}

      {erro && erro !== avisoOffline ? (
        <View style={styles.caixaErro} testID="ia-orcamento-mobile-erro" accessibilityLiveRegion="polite">
          <Text style={styles.textoErro}>{erro}</Text>
        </View>
      ) : null}

      {rascunho && (avisos.length > 0 || alternativas) ? (
        <View style={styles.caixaAviso} testID="ia-orcamento-mobile-alertas" accessibilityLiveRegion="polite">
          <Text style={t.bodyStrong}>Alertas</Text>
          {avisos.map((aviso) => <Text key={aviso} style={styles.textoAviso}>{aviso}</Text>)}
          {alternativas}
        </View>
      ) : null}

      {!rascunho ? (
        <View style={styles.corpoConteudo}>
          {!cotaEsgotada && <SeletorClientePagamento
            exigirPagamento
            clientes={clientes}
            formas={formas}
            prazos={prazos}
            limitesDe={limitesDe}
            clienteId={clienteId}
            formaPagamentoId={formaPagamentoId}
            prazoPagamentoId={prazoPagamentoId}
            onMudarCliente={(c, padrao) => {
              invalidar();
              setClienteId(c?.id ?? null);
              setFormaPagamentoId(padrao.formaId);
              setPrazoPagamentoId(padrao.prazoId);
            }}
            onMudarForma={(fId, pId) => {
              invalidar();
              setFormaPagamentoId(fId);
              setPrazoPagamentoId(pId);
            }}
            onMudarPrazo={(pId) => {
              invalidar();
              setPrazoPagamentoId(pId);
            }}
            prefixoTestID="ia-orcamento-mobile"
            compacto={tecladoAberto}
          />}

          {!cotaEsgotada && renderAtalhos()}

          <View style={styles.blocoCampo}>
            {alternativas && <View style={styles.caixaAviso}>{alternativas}</View>}
            {!cotaEsgotada && <View style={styles.linhaLabel}>
              <RotuloCampo somenteVisual obrigatorio>{rotuloDescricao}</RotuloCampo>
              <Pressable
                testID="ia-orcamento-mobile-voz"
                accessibilityRole="button"
                disabled={gerando}
                style={styles.voz}
                onPress={() => {
                  setErro(null);
                  setAjudaVoz(true);
                  if (!tecladoAberto && campoDescricao.current?.isFocused?.()) campoDescricao.current.blur();
                  campoDescricao.current?.focus();
                }}
              >
                <Text style={styles.linkVoz}>Ditar por voz</Text>
              </Pressable>
            </View>}
            {ajudaVoz && !cotaEsgotada && <Text accessibilityLiveRegion="polite" style={t.sub}>Toque no microfone do teclado para ditar.</Text>}
            <TextInput
              ref={campoDescricao}
              autoFocus={Boolean(anterior) && !cotaEsgotada}
              editable={!cotaEsgotada}
              testID="ia-orcamento-mobile-campo"
              multiline
              numberOfLines={tecladoAberto ? 3 : 4}
              maxLength={1500}
              value={solicitacao}
              onChangeText={(txt) => {
                invalidar(true);
                if (ajudaVoz) setCanal('voz');
                if (!txt.trim()) setCanal('texto');
                if (atalho && complementoDoModelo(atalho, txt) === null) setAtalho(undefined);
                setSolicitacao(txt);
              }}
              placeholder={cotaEsgotada ? undefined : EXEMPLO_ORCAMENTO_IA}
              placeholderTextColor={colors.ink3}
              style={cotaEsgotada ? [ESTILO_CAMPO.entrada, styles.input] :
                [ESTILO_CAMPO.entrada, ESTILO_CAMPO.entradaObrigatoria, styles.input, tecladoAberto && styles.inputCompacto]}
              textAlignVertical="top"
              accessibilityLabel={cotaEsgotada ? 'Descrição do orçamento' : leituraDoRotulo(rotuloDescricao, false, true)}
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
              {rascunho.prazo_pagamento_nome ? ` (${rascunho.prazo_pagamento_nome})` : ''}
            </Text>
          </View>

          {/* RN-VEN-42: alertas exclusivamente na barra Alertas:, nunca repetidos na linha */}
          <View style={styles.listaItens}>
            {rascunho.itens.map((it) => {
              const motivo = motivoDaLinhaIa(it.justificativa_curta, it.sku);
              return (
              <View key={`${it.product_id}-${it.unidade}`} style={styles.linhaItem} testID={`ia-orcamento-mobile-item-${it.sku}`}>
                <View style={styles.dadosItem}>
                  <Text style={t.bodyStrong}>{it.nome}</Text>
                  <Text style={t.small}>
                    <Text style={fonte.mono}>{it.sku}</Text> · {formatarQuantidade(it.quantidade, it.unidade, { semSigla: true })} × {it.embalagem_rotulo} · {formatBRL(it.preco_embalagem_cents)}
                  </Text>
                  {motivo ? <Text style={t.small}>{motivo}</Text> : null}
                </View>
                <Text style={[t.bodyStrong, styles.valor]}>
                  {formatBRL(it.subtotal_cents)}
                </Text>
              </View>
            );})}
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
    {confirmarDescarte && (
      <Dialogo
        visivel
        perigo
        testID="ia-orcamento-mobile-descarte"
        titulo="Descartar a prévia do orçamento?"
        cancelar={{ rotulo: 'Voltar', onPress: () => setConfirmarDescarte(false) }}
        confirmar={{ rotulo: 'Descartar', onPress: limparEFechar }}
      />
    )}
    </>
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
  textoAviso: { ...t.sub, color: colors.warning },
  caixaErro: {
    backgroundColor: colors.dangerBg,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  textoErro: { ...t.sub, color: colors.danger },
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
