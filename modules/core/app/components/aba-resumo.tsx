/**
 * Aba Resumo da ficha (T-0186, spec §3), igual no Campo e no Gestão. Ordem: Dados cadastrais · crédito (Limite, Saldo disponível e Prazo
 * médio) · Endereços · Contatos · Carteira (apenas Gestão) · Performance · Últimos itens comprados · seções dos módulos · Observações.
 * A Carteira consulta o servidor. Os demais dados do Core vêm do aparelho. Sem alerta financeiro na ficha (R-20261119-0440).
 */
import { Badge, BotaoCelula, CelulaTexto, colors, ObservacoesCliente, SectionHeader, TabelaDados, TabelaRotuloValor, type as t, type LinhaTabela } from '@macuxi/ui/mobile';
import { formatarQuantidade } from '@macuxi/comum/quantidade';
import { useState, type ReactNode } from 'react';
import { Linking, Pressable, Text, useWindowDimensions, View } from 'react-native';

import type { CartaoCredito } from '../../contracts';
import { observacaoComCadastro, type PerformanceCalculada } from '../../domain';
import type { Cliente360Local } from '../lib/cliente360-local';
import { colunasDasCompras, dataCurta, linhasCartaoCredito, linhasDadosCadastrais, linhasPerformance, valorSemMoeda } from '../lib/ficha-v2';
import { useCarteiraDoCliente } from '../lib/usar-ficha-online';
import { mapsUrl } from '../lib/route';
import { ErroOnline } from './erro-online';

export interface ItemCompradoLinha {
  produto_id: string;
  nome: string;
  quantidade: number;
  unidade: string | null;
  data_local: string;
  total_cents: number;
  /** SKU do produto (2ª linha do Produto). */
  codigo: string | null;
}

/** RN-CORE-50: os 3 últimos e "Ver os 20 itens ›". */
const ITENS_NO_INICIO = 3;

/** Só no Gestão (spec §6): Vendedora · Ligar · WhatsApp, vindos do servidor. Sem internet: "Sem internet" e "Tentar de novo". */
function CarteiraDoCliente({ clienteId, ligado }: { clienteId: string; ligado: boolean }) {
  const q = useCarteiraDoCliente(clienteId, ligado);
  if (q.estado === 'ocioso' || q.estado === 'carregando') return null;
  return (
    <View style={{ gap: 8 }} testID="cliente-carteira">
      <SectionHeader title="Carteira" />
      {q.estado === 'erro' || !q.resposta ? (
        <ErroOnline falha={q.falha} titulo="Carteira" onTentar={q.recarregar} testID="cliente-carteira-erro" />
      ) : q.resposta.itens.length === 0 ? (
        <Text style={t.sub}>Ninguém vinculado.</Text>
      ) : (
        <TabelaDados
          colunas={[
            { id: 'pessoa', titulo: q.resposta.rotulo_coluna },
            { id: 'ligar', titulo: 'Ligar', largura: 48, alinhar: 'centro' },
            { id: 'zap', titulo: 'WhatsApp', largura: 60, alinhar: 'centro' },
          ]}
          linhas={q.resposta.itens.map<LinhaTabela>((p) => ({
            tipo: 'linha',
            key: p.usuario_id,
            celulas: [
              <CelulaTexto key="n" principal={p.nome} />,
              <BotaoCelula key="t" icone="phone" rotulo={p.tel ? `Ligar para ${p.nome}` : `Ligar indisponível: ${p.nome} sem número`} desligado={!p.tel} onPress={() => p.tel && void Linking.openURL(p.tel)} testID={`carteira-ligar-${p.usuario_id}`} />,
              <BotaoCelula key="w" icone="chat" rotulo={p.whatsapp ? `WhatsApp de ${p.nome}` : `WhatsApp indisponível: ${p.nome} sem número`} desligado={!p.whatsapp} onPress={() => p.whatsapp && void Linking.openURL(p.whatsapp)} testID={`carteira-whatsapp-${p.usuario_id}`} />,
            ],
          }))}
        />
      )}
    </View>
  );
}

export function AbaResumo({
  ficha,
  cartao,
  performance,
  gestao,
  clienteDesde,
  itens,
  secoes,
  atendimento,
}: {
  ficha: Cliente360Local;
  cartao: CartaoCredito | null;
  performance: PerformanceCalculada;
  gestao: boolean;
  clienteDesde: string | null;
  itens: readonly ItemCompradoLinha[];
  /** Seções de outros módulos (`cliente.abas`), cada uma com o cabeçalho. */
  secoes?: ReactNode;
  /** "Em atendimento · desde 09:41" (aviso que não é financeiro). */
  atendimento?: string | null;
}) {
  const { fontScale } = useWindowDimensions();
  const [largura, setLargura] = useState(0);
  const colunas = colunasDasCompras(largura, fontScale);
  const [todos, setTodos] = useState(false);
  const c = ficha.cliente;
  const credito = linhasCartaoCredito(cartao);
  const perf = linhasPerformance(performance, { gestao });
  const visiveis = todos ? itens : itens.slice(0, ITENS_NO_INICIO);
  return (
    <View style={{ gap: 14 }} testID="cliente-resumo">
      {!c.ativo || atendimento ? (
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }} testID="cliente-tags">
          {!c.ativo ? <Badge label="Inativo" tone="warning" /> : null}
          {atendimento ? <Badge label={atendimento} tone="accent" /> : null}
        </View>
      ) : null}

      <View style={{ gap: 8 }} testID="cliente-cadastro">
        <SectionHeader title="Dados cadastrais" />
        <TabelaRotuloValor linhas={linhasDadosCadastrais(c, ficha.filial_rotulo, clienteDesde)} larguraRotulo={104} />
      </View>

      {credito ? <TabelaRotuloValor linhas={credito} testID="cliente-credito" /> : null}

      <View style={{ gap: 8 }} testID="cliente-enderecos">
        <SectionHeader title="Endereços" />
        {ficha.enderecos.length === 0 ? (
          <Text style={t.sub}>Nenhum endereço cadastrado.</Text>
        ) : (
          <TabelaDados
            colunas={[
              { id: 'local', titulo: 'Local' },
              { id: 'endereco', titulo: 'Endereço' },
              { id: 'mapa', titulo: 'Mapa', largura: 48, alinhar: 'centro' },
            ]}
            linhas={ficha.enderecos.map<LinhaTabela>((e) => {
              const destino = mapsUrl(e.latitude, e.longitude);
              return {
                tipo: 'linha',
                key: e.id,
                testID: e.padrao ? 'cliente-endereco-padrao' : 'cliente-endereco',
                celulas: [
                  <CelulaTexto key="l" principal={e.descricao || (e.tipo === 'cobranca' ? 'Cobrança' : 'Entrega')} segunda={e.padrao ? 'Padrão' : null} />,
                  <CelulaTexto key="e" principal={e.resumo} mudo />,
                  <BotaoCelula key="m" icone="navigate" rotulo={destino ? `Abrir no mapa: ${e.resumo}` : 'Localização pendente'} desligado={!destino} onPress={destino ? () => void Linking.openURL(destino) : undefined} />,
                ],
              };
            })}
          />
        )}
      </View>

      <View style={{ gap: 8 }} testID="cliente-contatos">
        <SectionHeader title="Contatos" />
        {ficha.contatos.length === 0 ? (
          <Text style={t.sub} testID="cliente-contatos-vazio">Nenhum contato cadastrado.</Text>
        ) : (
          <TabelaDados
            colunas={[
              { id: 'nome', titulo: 'Nome' },
              { id: 'cargo', titulo: 'Cargo' },
              { id: 'ligar', titulo: 'Ligar', largura: 48, alinhar: 'centro' },
              { id: 'zap', titulo: 'WhatsApp', largura: 60, alinhar: 'centro' },
            ]}
            linhas={ficha.contatos.map<LinhaTabela>((ct, i) => ({
              tipo: 'linha',
              key: ct.id,
              testID: i === ficha.contatos.length - 1 ? 'cliente-contatos-ultimo' : undefined,
              celulas: [
                <CelulaTexto key="n" principal={ct.nome} segunda={ct.principal ? 'Principal' : null} />,
                <CelulaTexto key="c" principal={ct.cargo ?? '—'} mudo />,
                <BotaoCelula key="t" icone="phone" rotulo={ct.tel ? `Ligar para ${ct.nome}` : `Ligar indisponível: ${ct.nome} sem número`} desligado={!ct.tel} onPress={() => ct.tel && void Linking.openURL(ct.tel)} testID={`cliente-ligar-${ct.id}`} />,
                <BotaoCelula key="w" icone="chat" rotulo={ct.whatsapp_url ? `WhatsApp de ${ct.nome}` : `WhatsApp indisponível: ${ct.nome} sem número`} desligado={!ct.whatsapp_url} onPress={() => ct.whatsapp_url && void Linking.openURL(ct.whatsapp_url)} testID={`cliente-whatsapp-${ct.id}`} />,
              ],
            }))}
          />
        )}
      </View>

      <CarteiraDoCliente clienteId={c.id} ligado={gestao} />

      <View style={{ gap: 8 }} testID="cliente-performance">
        <SectionHeader title={perf.titulo} />
        <TabelaRotuloValor linhas={perf.linhas} testID="cliente-indicadores" />
        {perf.semCompras ? (
          <Text style={t.sub} testID="cliente-sem-compras">
            Sem compras em 12 meses
          </Text>
        ) : null}
      </View>

      {itens.length > 0 ? (
        <View style={{ gap: 8 }} testID="cliente-ultimos-itens" onLayout={(e) => setLargura(e.nativeEvent.layout.width)}>
          <SectionHeader title="Últimos itens comprados" />
          <TabelaDados
            colunas={colunas}
            linhas={visiveis.map<LinhaTabela>((i) => {
              const produto = <CelulaTexto key="p" principal={i.nome} segunda={i.codigo} segundaCodigo />;
              const qtd = <CelulaTexto key="q" principal={formatarQuantidade(i.quantidade, i.unidade ?? null)} dir />;
              const data = <CelulaTexto key="d" principal={dataCurta(i.data_local)} mudo encolher numerica />;
              const total = <CelulaTexto key="t" principal={valorSemMoeda(i.total_cents)} dir />;
              return {
                tipo: 'linha',
                key: i.produto_id,
                celulas: colunas.length === 2 ? [
                  <View key="produto-data" style={{ gap: 4, maxWidth: '100%' }}>{produto}{data}</View>,
                  <View key="qtd-total" style={{ gap: 4, maxWidth: '100%', alignItems: 'flex-end' }}>{qtd}{total}</View>,
                ] : [produto, qtd, data, total],
              };
            })}
          />
          {!todos && itens.length > ITENS_NO_INICIO ? (
            <Pressable accessibilityRole="button" onPress={() => setTodos(true)} style={{ minHeight: 48, justifyContent: 'center' }} testID="cliente-ver-itens">
              <Text style={[t.bodyStrong, { color: colors.accentInk }]}>{`Ver os ${itens.length} itens ›`}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {secoes}

      {/* RN-CORE-17: linha automática de cadastro incompleto no topo, texto do ERP intacto abaixo (montada aqui, nunca gravada) */}
      <ObservacoesCliente automatica={observacaoComCadastro(null, c.cadastro_campos_faltantes ?? [])} texto={c.observacao ?? null} />
    </View>
  );
}
