/**
 * T-0221 (Play Store): canal do build. `apk` = distribuição direta (o portão pede o link temporário em `POST /v1/core/app/apk`
 * e o abre no navegador); `loja` = AAB da Play Store, que não pode baixar APK fora da loja: o botão do portão abre a página
 * do app na Play Store (`market://`, e a página web se o aparelho não abrir o `market://`), sem chamar a API.
 * O canal vem de `EXPO_PUBLIC_CANAL` no build (`app.config.ts`, `extra.canal`). Puro: roda em Node nos testes.
 */
import PACOTES_ANDROID from './pacotes-android.json';
import type { Variante } from './variante-tipo';

export type CanalBuild = 'apk' | 'loja';

/**
 * Pacote Android de cada variante, para quando a config do build não trouxer o pacote. Fonte única:
 * `pacotes-android.json`, o mesmo que o `app.config.ts` lê (RD-4013).
 */
const PACOTE_DA_VARIANTE: Record<Variante, string> = PACOTES_ANDROID;

/** O canal gravado em `extra.canal`; ausente ou desconhecido = `apk` (o app.config já recusa valor inválido no build). */
export function canalDaConfig(extra: unknown): CanalBuild {
  const c = (extra as { canal?: unknown } | null | undefined)?.canal;
  return c === 'loja' ? 'loja' : 'apk';
}

/** O pacote do build (`android.package`) ou, sem ele, o da variante. */
export function pacoteDoApp(pacoteDaConfig: string | null | undefined, variante: Variante): string {
  return pacoteDaConfig && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(pacoteDaConfig) ? pacoteDaConfig : PACOTE_DA_VARIANTE[variante];
}

/** Os endereços da página do app na Play Store, na ordem de tentativa: o app da loja e, se falhar, a página web. */
export function enderecosDaLoja(pacote: string): readonly [string, string] {
  const id = encodeURIComponent(pacote);
  return [`market://details?id=${id}`, `https://play.google.com/store/apps/details?id=${id}`];
}

type ResultadoLink = { tipo: 'ok'; url: string } | { tipo: 'sem_sinal' } | { tipo: 'erro' };

interface DownloadDoPortao {
  pedirLink(): Promise<ResultadoLink>;
  abrirNoNavegador(url: string): Promise<void>;
}

/**
 * As duas dependências de download do portão (`criarPortaoAtualizacao`) conforme o canal. No `apk`, as do shell sem mudança.
 * Na `loja`, o "link" é a página do app na Play Store (nada de `POST /v1/core/app/apk`) e, se o `market://` falhar, abre a
 * página web; se as duas falharem, o erro sobe e o portão mostra o erro do download.
 */
export function downloadDoCanal(
  canal: CanalBuild,
  pacote: string,
  dep: { pedirLinkApk(): Promise<ResultadoLink>; abrirUrl(url: string): Promise<void> },
): DownloadDoPortao {
  if (canal === 'apk') return { pedirLink: () => dep.pedirLinkApk(), abrirNoNavegador: (url) => dep.abrirUrl(url) };
  const [loja, web] = enderecosDaLoja(pacote);
  return {
    pedirLink: async () => ({ tipo: 'ok', url: loja }),
    async abrirNoNavegador(url) {
      try {
        await dep.abrirUrl(url);
      } catch (e) {
        if (url === web) throw e;
        await dep.abrirUrl(web);
      }
    },
  };
}
