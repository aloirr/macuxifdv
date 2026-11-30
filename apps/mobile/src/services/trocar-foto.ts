/**
 * ⋮ "Trocar foto" do visor (T-0200, desenho fotos-cliente §8.2, RN-CORE-81): trocar no app = enviar uma foto nova do mesmo
 * tipo (a anterior segue no BKO). Quem envia é o Core (`trocarFotoPdv`, de `@macuxi/core/app`), pelo mesmo caminho do
 * "Adicionar" da ficha: a folha de foto do PDV do shell (câmera ou galeria), depois a fila de itens e a de arquivos, offline.
 * Sem a função exportada pelo Core, o visor fica sem o ⋮.
 */
import * as appCore from '@macuxi/core/app';
import type { MotorSync } from '@macuxi/platform-sdk';

import type { TrocaDeFoto } from '@/lib/visor-foto';

export type ResultadoTrocaDeFoto = { kind: 'enviada' } | { kind: 'cancelada' } | { kind: 'erro'; mensagem: string };

/** Formato que o Core exporta (o mesmo resultado do `enviarFotoPdv`). */
export type TrocarFotoPdv = (c: { motor: MotorSync }, t: TrocaDeFoto) => Promise<ResultadoTrocaDeFoto>;

export const MSG_FALHA_TROCA = 'Não foi possível trocar a foto. Tente de novo.';

/** A função do Core, ou `null` enquanto o Core não a exporta. */
export function trocaDoCore(): TrocarFotoPdv | null {
  const f = (appCore as unknown as { trocarFotoPdv?: unknown }).trocarFotoPdv;
  return typeof f === 'function' ? (f as TrocarFotoPdv) : null;
}

/** Abre a folha (pelo Core) e envia. Nunca lança: falha inesperada vira a mensagem de erro. */
export async function trocarFotoDoVisor(motor: MotorSync, troca: TrocaDeFoto): Promise<ResultadoTrocaDeFoto> {
  const trocar = trocaDoCore();
  if (!trocar) return { kind: 'erro', mensagem: MSG_FALHA_TROCA };
  try {
    return await trocar({ motor }, troca);
  } catch {
    return { kind: 'erro', mensagem: MSG_FALHA_TROCA };
  }
}
