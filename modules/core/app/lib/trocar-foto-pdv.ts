/**
 * "Trocar foto" do visor (RN-CORE-81, T-0200): trocar no app = enviar uma foto nova do mesmo tipo; a anterior segue no BKO.
 * Lê o tipo no aparelho (offline) e envia pelo mesmo caminho do "Adicionar" da ficha, que mostra "Na fila" ao voltar do visor.
 */
import type { MotorSync, PedidoAbrirFoto } from '@macuxi/platform-sdk';
import type { FotoTipoSync } from '../../contracts';
import { enviarFotoPdv, type ResultadoEnvioFotoPdv } from './enviar-foto-pdv';

export const MSG_LEITURA_FOTO_PDV = 'Não deu para abrir a câmera agora. Tente de novo.';
export const MSG_TIPO_FOTO_AUSENTE = 'Não encontramos o tipo desta foto neste aparelho. Sincronize e tente de novo.';

export async function trocarFotoPdv(
  c: { motor: MotorSync },
  t: NonNullable<PedidoAbrirFoto['trocar']>,
): Promise<ResultadoEnvioFotoPdv> {
  let tipo: FotoTipoSync | undefined;
  try {
    tipo = (await c.motor.linhas<FotoTipoSync>('foto_tipo')).find((x) => x.id === t.foto_tipo_id && !x.deleted_at);
  } catch {
    return { kind: 'erro', mensagem: MSG_LEITURA_FOTO_PDV };
  }
  if (!tipo) return { kind: 'erro', mensagem: MSG_TIPO_FOTO_AUSENTE };
  return enviarFotoPdv({ motor: c.motor }, { clienteId: t.cliente_id, nomeCliente: t.nome_cliente, tipo });
}
