/**
 * Bloco reutilizável de seleção obrigatória de Cliente + Forma de pagamento + Prazo (RN-VEN-24/25),
 * compartilhado pelas folhas "Novo pedido" e "Gerar orçamento com IA" no mobile (App Campo/Gestão).
 * Respeita "MENOS É MAIS": forma e prazo lado a lado ocupando a largura útil.
 */
import type { CustomerSummary } from '@macuxi/core/contracts';
import { ROTULO_BUSCA_CLIENTE } from '@macuxi/core/contracts';
import { CampoBusca, colors, ESTILO_CAMPO, fonte, ListaSuspensa, radius, RotuloCampo, TrechosDosCodigos, type as t, VALOR_SEM_DADO } from '@macuxi/ui/mobile';
import { leituraDosCodigos, SEPARADOR_CODIGOS } from '@macuxi/ui/mobile/puro';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  formasDoCliente,
  pagamentoPadrao,
  prazosDaForma,
  type FormaDePagamento,
  type PrazoDePagamento,
} from '../../domain/pagamento';
import { filterCustomers } from '../lib/catalog';
import { opcoesDeForma, opcoesDePrazo, TEXTO_ESCOLHA_A_FORMA, type LimitesDoCliente } from '../lib/pagamento-pedido';

export interface EscolhaClientePagamento {
  cliente: CustomerSummary;
  formaPagamentoId: string | null;
  prazoPagamentoId: string | null;
  prazoPercentualAjuste: number;
  paymentTerms: string;
}

export interface PropsSeletorClientePagamento {
  clientes: CustomerSummary[];
  formas: readonly FormaDePagamento[];
  prazos: readonly PrazoDePagamento[];
  limitesDe: (clienteId: string) => LimitesDoCliente;
  clienteId: string | null;
  formaPagamentoId: string | null;
  prazoPagamentoId: string | null;
  onMudarCliente: (cliente: CustomerSummary | null, padrao: { formaId: string | null; prazoId: string | null }) => void;
  onMudarForma: (formaId: string, prazoId: string | null) => void;
  onMudarPrazo: (prazoId: string) => void;
  prefixoTestID: string;
  compacto?: boolean;
  /** A IA precisa das condições vigentes mesmo antes da primeira sincronização. */
  exigirPagamento?: boolean;
  /** Na abertura do pedido os campos encostam no rodapé fixo da folha. */
  preferirAcima?: boolean;
}

/** Calcula o rótulo e o percentual de ajuste da combinação forma + prazo escolhida. */
export function resolverResumoPagamento(
  formas: readonly FormaDePagamento[],
  prazos: readonly PrazoDePagamento[],
  formaPagamentoId: string | null,
  prazoPagamentoId: string | null,
): { paymentTerms: string; prazoPercentualAjuste: number } {
  const forma = formaPagamentoId ? formas.find((f) => f.id === formaPagamentoId) : undefined;
  const prazo = prazoPagamentoId ? prazos.find((p) => p.id === prazoPagamentoId) : undefined;
  const paymentTerms = [forma?.nome, prazo?.descricao].filter((x): x is string => Boolean(x && x.trim())).join(' · ');
  return { paymentTerms, prazoPercentualAjuste: prazo?.percentual_ajuste ?? 0 };
}

/** O cliente deste seletor traz só o código ERP. A cidade continua visível mesmo quando o código está vazio. */
function CodigoELocal({ cliente, comBairro }: { cliente: CustomerSummary; comBairro?: boolean }) {
  const codigos = { erp: cliente.erp_code?.trim() };
  const local = [cliente.city, comBairro && cliente.district].filter(Boolean).join(SEPARADOR_CODIGOS);
  if (!codigos.erp && !local) return null;
  return (
    <Text style={t.small} accessibilityLabel={leituraDosCodigos(codigos, local)}>
      <TrechosDosCodigos codigos={codigos} />
      {codigos.erp && local ? SEPARADOR_CODIGOS : null}
      {local}
    </Text>
  );
}

export function SeletorClientePagamento({
  clientes,
  formas,
  prazos,
  limitesDe,
  clienteId,
  formaPagamentoId,
  prazoPagamentoId,
  onMudarCliente,
  onMudarForma,
  onMudarPrazo,
  prefixoTestID,
  compacto = false,
  exigirPagamento = false,
  preferirAcima,
}: PropsSeletorClientePagamento) {
  const [buscaCliente, setBuscaCliente] = useState('');
  const clienteSelecionado = useMemo(
    () => (clienteId ? clientes.find((c) => c.id === clienteId) ?? null : null),
    [clientes, clienteId],
  );
  const resultados = useMemo(
    () => filterCustomers(clientes, buscaCliente, []).slice(0, compacto ? 4 : 6),
    [clientes, buscaCliente, compacto],
  );
  const limites = useMemo<LimitesDoCliente>(
    () => (clienteSelecionado ? limitesDe(clienteSelecionado.id) : { formas_pagamento: null, prazo_medio_max_dias: null }),
    [clienteSelecionado, limitesDe],
  );
  const semFormas = formas.length === 0;
  const opcoesForma = useMemo(() => opcoesDeForma(formas, limites), [formas, limites]);
  const formaAtual = clienteSelecionado && opcoesForma.some((o) => o.id === formaPagamentoId && !o.desabilitada)
    ? formaPagamentoId : null;
  const opcoesPrazo = useMemo(
    () => opcoesDePrazo(prazos, formaAtual, limites),
    [prazos, formaAtual, limites],
  );
  const semFormaPermitida = opcoesForma.every((o) => o.desabilitada);
  const semPrazo = formaAtual ? opcoesPrazo.length === 0 :
    !pagamentoPadrao(formasDoCliente(formas, limites.formas_pagamento), prazos, limites.prazo_medio_max_dias);
  const orientacao = !clienteSelecionado || !exigirPagamento ? null
    : semFormas ? 'Sincronize as formas de pagamento.'
    : semFormaPermitida ? 'Sem forma de pagamento disponível. Troque o cliente.'
    : semPrazo ? 'Sem prazo disponível. Troque a forma de pagamento ou o cliente.'
    : null;

  const selecionarCliente = (cliente: CustomerSummary) => {
    const lim = limitesDe(cliente.id);
    const padrao = pagamentoPadrao(formasDoCliente(formas, lim.formas_pagamento), prazos, lim.prazo_medio_max_dias);
    setBuscaCliente('');
    onMudarCliente(cliente, {
      formaId: padrao?.forma.id ?? null,
      prazoId: padrao?.prazo.id ?? null,
    });
  };

  const escolherForma = (id: string) => {
    const prazosDisponiveis = prazosDaForma(prazos, id, limites.prazo_medio_max_dias);
    const prazoMantido = prazosDisponiveis.find((p) => p.id === prazoPagamentoId);
    onMudarForma(id, prazoMantido?.id ?? prazosDisponiveis[0]?.id ?? null);
  };

  return (
    <View style={s.bloco} testID={`${prefixoTestID}-cliente-pagamento`}>
      <View style={s.secao}>
        {/* A escolha é obrigatória. A busca apenas filtra a carteira. */}
        <RotuloCampo obrigatorio={clientes.length > 0}>Cliente</RotuloCampo>
        {clienteSelecionado ? (
          <View style={[s.clienteSelecionado, ESTILO_CAMPO.entradaObrigatoria]} testID={`${prefixoTestID}-cliente-selecionado`}>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text style={t.bodyStrong} numberOfLines={1}>
                {clienteSelecionado.trade_name}
              </Text>
              <CodigoELocal cliente={clienteSelecionado} />
            </View>
            <Pressable
              testID={`${prefixoTestID}-trocar-cliente`}
              accessibilityRole="button"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              onPress={() => onMudarCliente(null, { formaId: null, prazoId: null })}
            >
              <Text style={s.linkTrocar}>Trocar</Text>
            </Pressable>
          </View>
        ) : (
          <View style={s.buscaBloco}>
            <CampoBusca
              testID={`${prefixoTestID}-busca-cliente`}
              valor={buscaCliente}
              onChange={setBuscaCliente}
              onLimpar={() => setBuscaCliente('')}
              rotuloLimpar="Limpar busca de cliente"
              placeholder={ROTULO_BUSCA_CLIENTE}
              rotuloAcessivel="Buscar cliente na carteira"
            />
            {resultados.length === 0 ? (
              <Text style={t.small} testID={`${prefixoTestID}-cliente-vazio`}>
                Nenhum cliente encontrado na carteira.
              </Text>
            ) : (
              <View style={[s.listaClientes, ESTILO_CAMPO.entradaObrigatoria]} testID={`${prefixoTestID}-lista-clientes`}>
                {resultados.map((c, idx) => (
                  <Pressable
                    key={c.id}
                    testID={`${prefixoTestID}-cliente-${c.id}`}
                    accessibilityRole="button"
                    onPress={() => selecionarCliente(c)}
                    style={({ pressed }) => [
                      s.linhaCliente,
                      idx > 0 && s.separador,
                      pressed && { backgroundColor: colors.ground },
                    ]}
                  >
                    <Text style={t.bodyStrong} numberOfLines={1}>
                      {c.trade_name}
                    </Text>
                    <CodigoELocal cliente={c} comBairro />
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </View>

      {!semFormas ? (
        semFormaPermitida && clienteSelecionado ? (
          <ListaSuspensa
            testID={`${prefixoTestID}-forma`}
            rotulo="Forma de pagamento"
            opcoes={opcoesForma}
            valor={null}
            desligado
            placeholder={VALOR_SEM_DADO}
            rotuloFechar="Fechar a lista"
            onChange={() => undefined}
          />
        ) : (
          <View style={s.linhaPagamento}>
            <ListaSuspensa
              testID={`${prefixoTestID}-forma`}
              obrigatorio
              preferirAcima={preferirAcima}
              style={{ flex: 1 }}
              rotulo="Forma de pagamento"
              opcoes={opcoesForma}
              valor={formaAtual}
              desligado={!clienteSelecionado}
              placeholder={clienteSelecionado ? 'Escolha' : 'Escolha o cliente'}
              rotuloFechar="Fechar a lista"
              onChange={escolherForma}
            />
            <ListaSuspensa
              testID={`${prefixoTestID}-prazo`}
              obrigatorio
              preferirAcima={preferirAcima}
              ordem="recebida"
              style={{ flex: 1 }}
              rotulo="Prazo"
              opcoes={opcoesPrazo.map((o) => ({
                id: o.id,
                rotulo: o.rotulo,
                desabilitada: o.desabilitada,
                motivo: o.motivo,
              }))}
              valor={opcoesPrazo.some((o) => o.id === prazoPagamentoId) ? prazoPagamentoId : null}
              desligado={!formaAtual || opcoesPrazo.length === 0}
              placeholder={formaAtual ? (semPrazo ? VALOR_SEM_DADO : 'Escolha') : TEXTO_ESCOLHA_A_FORMA}
              rotuloFechar="Fechar a lista"
              onChange={onMudarPrazo}
            />
          </View>
        )
      ) : null}
      {orientacao && <Text accessibilityLiveRegion="polite" style={t.sub}>{orientacao}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  bloco: { gap: 10 },
  secao: { gap: 6 },
  buscaBloco: { gap: 8 },
  clienteSelecionado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  linkTrocar: { ...t.sub, ...fonte.semibold, color: colors.accentInk },
  listaClientes: {
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  linhaCliente: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 1,
    minHeight: 48,
    justifyContent: 'center',
  },
  separador: {
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
  },
  linhaPagamento: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
});
