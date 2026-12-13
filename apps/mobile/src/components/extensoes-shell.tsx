/**
 * Slots de extensão que o SHELL renderiza (os demais — `cliente.abas`, `cliente.acoes`,
 * `visita.etapas_checkout` — são renderizados pelas telas do Core). Contrato dos payloads em
 * `modules/core/contracts/extensoes.ts` (`CardInicio`, `ItemMenu`). O shell já recebe só os itens de módulos
 * efetivos, do perfil e com a ação permitida (ADR 0004); módulo desativado = item some, sem erro (RN-CORE-03).
 */
import type { CardInicio, ItemMenu } from '@macuxi/core/contracts';
import { useExtensoes } from '@macuxi/platform-sdk/react';
import { Card, colors, Icon, SectionHeader, type as t } from '@macuxi/ui/mobile';
import { router } from 'expo-router';
import type { ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { AbasDoShell } from '@/lib/abas';
import { ordenarCards } from '@/lib/inicio';

/**
 * Slot `inicio.cards`: cards dos módulos no Início, em largura total, por `ordem` (menor primeiro; ausente = 100; empate =
 * ordem do registro). Cards lado a lado (Orçamentos | A faturar) são desenhados pelo próprio módulo dentro de um card.
 * O shell só monta: os itens já vêm filtrados por módulo efetivo, perfil e ação (ADR 0004). Sem Vendedor, sem Orçamentos
 * e A faturar; sem Gestor, sem "Pedidos para aprovar"; o promotor não recebe card de pedido (RN-PRO-01).
 */
export function CardsDoInicio() {
  const cards = ordenarCards(useExtensoes<CardInicio<ComponentType>>('inicio.cards'));
  if (cards.length === 0) return null;
  return (
    <View style={{ gap: 12 }} testID="inicio-cards">
      {cards.map(({ modulo, id, payload }) => {
        const Componente = payload.componente;
        return (
          <View key={`${modulo}:${id}`} testID={payload.testID}>
            <Componente />
          </View>
        );
      })}
    </View>
  );
}

/**
 * O shell já filtra os atalhos por licença, perfil e ação. Uma página que já tem aba não ganha um
 * segundo acesso na mesma lista. Sem aba Mais, os atalhos restantes ficam acessíveis no Perfil.
 */
export function ItensDoMenu({ abas }: { abas: AbasDoShell }) {
  const destinos = new Set([...abas.barra, ...abas.mais].map((aba) => aba.href));
  const itens = useExtensoes<ItemMenu>('menu.itens').filter(({ payload }) => {
    const destino = `/m/${payload.caminho.replace(/^\/+/, '')}`;
    if (destinos.has(destino)) return false;
    destinos.add(destino);
    return true;
  });
  if (itens.length === 0) return null;
  return (
    <View style={{ gap: 8 }} testID="menu-itens">
      <SectionHeader title="Atalhos" />
      <Card>
        {itens.map(({ modulo, id, payload }) => (
          <Pressable
            key={`${modulo}:${id}`}
            testID={payload.testID}
            accessibilityRole="button"
            onPress={() => router.navigate(`/m/${payload.caminho.replace(/^\/+/, '')}` as never)}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 14 }}>
            <Text style={t.bodyStrong}>{payload.rotulo}</Text>
            <Icon name="chevron" size={16} color={colors.ink2} />
          </Pressable>
        ))}
      </Card>
    </View>
  );
}
