/**
 * "Excluir minha conta" (RN-CORE-97; T-0221, ADR 0088). Abre pelo menu do usuário (slot `menu.itens`), nos dois apps e nos dois
 * canais de instalação. Offline-first: o pedido vai para a fila (entidade `conta_exclusao`) e segue quando houver sinal. A sessão só
 * cai quando o administrador executa. Textos em `TEXTOS_EXCLUSAO_CONTA` (contracts), para o designer-ux e o corretor.
 * testIDs: `excluir-conta.*`. Alvos de toque >= 48 dp (Botao do kit).
 */
import { useMotorSync } from '@macuxi/platform-sdk/react';
import { Banner, Botao, Screen, type as t } from '@macuxi/ui/mobile';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';

import { TEXTOS_EXCLUSAO_CONTA } from '../../contracts';
import { CHAVE_PEDIDO_EXCLUSAO, estadoDoPedido, itemDoPedidoDeExclusao, podePedirExclusao, podeTentarDeNovo, textoDoPedido, type PedidoGuardado } from '../lib/conta-exclusao';

export function TelaExcluirConta() {
  const { motor, estado } = useMotorSync();
  const armazem = useMemo(() => motor?.armazenamentoDoModulo('core') ?? null, [motor]);
  const [guardado, setGuardado] = useState<PedidoGuardado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vivo = true;
    void armazem?.ler<PedidoGuardado>(CHAVE_PEDIDO_EXCLUSAO).then((g) => {
      if (vivo) setGuardado(g);
    });
    return () => {
      vivo = false;
    };
  }, [armazem]);

  const situacao = estadoDoPedido(estado.fila, guardado);

  const pedir = useCallback(async () => {
    if (!motor || !armazem) return;
    setErro(null);
    setEnviando(true);
    try {
      const id = motor.ambiente.novoId();
      const pedido: PedidoGuardado = { id, pedido_em: new Date().toISOString() };
      await motor.enfileirar(itemDoPedidoDeExclusao(id));
      await armazem.gravar(CHAVE_PEDIDO_EXCLUSAO, pedido);
      setGuardado(pedido);
      void motor.sincronizar();
    } catch {
      setErro('Não foi possível guardar o pedido neste aparelho. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }, [motor, armazem]);

  return (
    <Screen testID="excluir-conta.tela" cabecalho={{ titulo: TEXTOS_EXCLUSAO_CONTA.menu, voltar: { label: 'Perfil', fallback: '/profile' } }}>
      {podePedirExclusao(situacao) ? (
        <>
          <Text style={t.body} testID="excluir-conta.apagado">
            {TEXTOS_EXCLUSAO_CONTA.apagado}
          </Text>
          <Text style={t.body} testID="excluir-conta.guarda-legal">
            {TEXTOS_EXCLUSAO_CONTA.guardaLegal}
          </Text>
        </>
      ) : null}

      {erro ? (
        <Banner tone="danger" testID="excluir-conta.erro">
          {erro}
        </Banner>
      ) : null}

      {situacao.tipo === 'recusado' ? (
        <>
          <Banner tone="danger" testID="excluir-conta.recusado">
            {situacao.mensagem}
          </Banner>
          {podeTentarDeNovo(situacao) ? <Botao testID="excluir-conta.tentar-de-novo" nivel="secundario" alto rotulo="Tentar de novo" onPress={() => void motor?.sincronizar()} /> : null}
        </>
      ) : null}

      {textoDoPedido(situacao) ? <Banner testID="excluir-conta.enviado">{textoDoPedido(situacao)}</Banner> : null}

      {podePedirExclusao(situacao) ? (
        <Botao testID="excluir-conta.confirmar" nivel="perigo" alto rotulo={TEXTOS_EXCLUSAO_CONTA.confirmar} ocupado={enviando} onPress={() => void pedir()} />
      ) : null}
    </Screen>
  );
}
