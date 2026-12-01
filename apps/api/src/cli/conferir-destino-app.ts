/**
 * T-0219 (ADR 0086, RN-CORE-67, PS3): confere o destino do link fixo de um app com a mesma regra da subida da API
 * (`conferirDestinoApp`, que usa o `destinoDoLinkFixo` do Core). O workflow que troca o destino roda antes de gravar:
 *
 *   pnpm --filter api conferir-destino-app campo apk
 *     →  apk
 *   pnpm --filter api conferir-destino-app gestao https://play.google.com/store/apps/details?id=br.com.macuxi.gestao
 *     →  https://play.google.com/store/apps/details?id=br.com.macuxi.gestao
 *
 * Imprime o destino normalizado (`apk` ou a URL canônica da loja). Saída 1: valor inválido (nada deve ser gravado); 2: uso errado.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANTES_APP, type VarianteApp } from '@macuxi/platform-sdk';
import { conferirDestinoApp } from '../app-versao';

export interface DepsConferirDestinoApp {
  saida(linha: string): void;
  erro(linha: string): void;
}

export function executarConferirDestinoApp(args: readonly string[], dep: DepsConferirDestinoApp): number {
  const [variante, valor] = args;
  if (args.length !== 2 || !(VARIANTES_APP as readonly string[]).includes(variante ?? '')) {
    dep.erro(`[conferir-destino-app] uso: pnpm --filter api conferir-destino-app <${VARIANTES_APP.join('|')}> <apk|URL da loja>`);
    return 2;
  }
  try {
    const destino = conferirDestinoApp(variante as VarianteApp, valor);
    dep.saida(destino.tipo === 'loja' ? destino.url : 'apk');
    return 0;
  } catch (e) {
    dep.erro(`[conferir-destino-app] ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

const ehExecucaoDireta = (): boolean =>
  !!process.argv[1] && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase();

if (ehExecucaoDireta()) {
  process.exitCode = executarConferirDestinoApp(process.argv.slice(2), {
    saida: (l) => process.stdout.write(`${l}\n`),
    erro: (l) => process.stderr.write(`${l}\n`),
  });
}
