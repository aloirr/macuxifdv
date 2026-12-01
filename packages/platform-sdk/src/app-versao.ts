/**
 * "Verificar atualização" do app (item 19 do teste de campo do Campo v1.0.16; desenho `docs/desenho/v1017-campo-versao-e-marca.md`
 * §2). A API diz qual é a última versão publicada de cada variante (pública, sem sessão e sem dado de tenant):
 *   GET /v1/app/versao?variante=campo|gestao&contrato=3   AppVersaoPublicadaV3 (apps a partir da v1.0.36): V2 + `fracao_liberada`
 *   GET /v1/app/versao?variante=campo|gestao&contrato=2   AppVersaoPublicadaV2 (apps a partir da v1.0.19), sem `apk_url`
 *   GET /v1/app/versao?variante=campo|gestao              AppVersaoPublicada (apps v1.0.17 e v1.0.18, que não mudam)
 * Desde a T-0219 (ADR 0086, RN-CORE-67) cada app tem um link fixo e permanente, `GET /v1/apps/baixar/<variante>` na API
 * (`linkFixoDoApp`): a rota pública do Core responde 302 para o APK assinado da versão vigente (porta `ServicoPacotes`) ou para a
 * página da app na Play Store (`PACOTE_ANDROID_APP`). No contrato antigo o `apk_url` passa a ser esse link fixo.
 * Puro TypeScript: o app compara a própria versão com `haVersaoNova`.
 */
import { z } from 'zod';

export const VARIANTES_APP = ['campo', 'gestao'] as const;
export type VarianteApp = (typeof VARIANTES_APP)[number];
/** Nome do app por variante, para textos a pessoas (página de orientação da API, portal). */
export const NOME_APP_VARIANTE: Readonly<Record<VarianteApp, string>> = { campo: 'Macuxi Campo', gestao: 'Macuxi Gestão' };

/**
 * T-0219 (ADR 0086, RN-CORE-67, PS3): pacote Android de cada app, o `id=` da página da loja
 * (`https://play.google.com/store/apps/details?id=<pacote>`). O `apps/mobile/app.config.ts` mantém o literal dele, e um teste do
 * `apps/mobile` confere que os dois batem.
 */
export const PACOTE_ANDROID_APP: Readonly<Record<VarianteApp, string>> = Object.freeze({
  campo: 'br.com.macuxi.campo',
  gestao: 'br.com.macuxi.gestao',
});

/** Base pública da API quando `MACUXI_API_URL_PUBLICA` falta ou é inválida (produção). Contexto falso de teste usa esta. */
export const URL_API_PUBLICA_PADRAO = 'https://api.macuxifdv.com.br';

/** T-0219 (ADR 0086): prefixo do link fixo do app; a rota pública do Core é `GET /v1/apps/baixar/:variante`. */
export const ROTA_LINK_FIXO_APP = '/v1/apps/baixar';

/**
 * T-0219 (ADR 0086, RN-CORE-67): link fixo e permanente do app, `<urlApiPublica>/v1/apps/baixar/<variante>`. Não muda com a
 * versão nem com o destino (APK ou loja) e não leva tenant. `urlApiPublica` é `https://<host>` sem barra final
 * (`ctx.urlApiPublica ?? URL_API_PUBLICA_PADRAO`); uma barra final é tirada. Variante fora de `VARIANTES_APP` ou base que não
 * é `https://` = erro de programação.
 */
export function linkFixoDoApp(urlApiPublica: string, variante: VarianteApp): string {
  if (!(VARIANTES_APP as readonly string[]).includes(variante)) throw new Error(`variante de app inválida: ${JSON.stringify(variante)}`);
  const base = urlApiPublica.replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/?#@]+$/.test(base)) throw new Error('urlApiPublica deve ser https://<host>, sem caminho');
  return `${base}${ROTA_LINK_FIXO_APP}/${variante}`;
}

export const ROTA_APP_VERSAO = '/v1/app/versao';
/** Versão do contrato que o app novo pede na query (`contrato=2`): sem ela a API responde o contrato antigo. */
export const CONTRATO_APP_VERSAO_V2 = '2';
/**
 * Contrato V3 (`contrato=3`, ADR 0076 D6): V2 + `fracao_liberada`. Versão nova porque o V2 é `.strict()` e os apps da v1.0.19 à
 * v1.0.35 recusariam a chave a mais (deixariam de ver a versão nova); eles seguem pedindo o V2, que não muda.
 */
export const CONTRATO_APP_VERSAO_V3 = '3';
export type ContratoAppVersao = typeof CONTRATO_APP_VERSAO_V2 | typeof CONTRATO_APP_VERSAO_V3;
/** Rota do app: contrato V2 por padrão (a partir da v1.0.19, T-0190); V3 a partir da v1.0.36 (ADR 0076). */
export const rotaAppVersao = (variante: VarianteApp, contrato: ContratoAppVersao = CONTRATO_APP_VERSAO_V2): string =>
  `${ROTA_APP_VERSAO}?variante=${variante}&contrato=${contrato}`;

/**
 * @deprecated T-0219 (ADR 0086): a página de orientação sai junto com `GET /v1/app/atualizar` no passo 2b da T-0219 (`apps/api`);
 * o `apk_url` do contrato antigo passa a ser `linkFixoDoApp`. Não use em código novo.
 */
export const ROTA_APP_ATUALIZAR = '/v1/app/atualizar';

/** 404 da rota: o servidor não tem versão publicada para a variante. */
export const CODIGO_SEM_VERSAO = 'SEM_VERSAO';

/** Versão `X.Y.Z` numérica, sem zero à esquerda, sem prefixo nem sufixo. */
const SEMVER_APP_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const VersaoAppSchema = z.string().regex(SEMVER_APP_RE);

/** A versão está no formato do contrato (`X.Y.Z`, sem espaço)? Usada pela API para descartar manifesto fora do contrato. */
export const versaoAppValida = (v: string): boolean => SEMVER_APP_RE.test(v);

const ApkUrlSchema = z
  .string()
  .url()
  .refine((u) => u.startsWith('https://'), 'Use um endereço https.');

/**
 * @deprecated Contrato dos apps v1.0.17 e v1.0.18 (`apk_url` obrigatório; o botão "Atualizar para X.Y.Z" abre o endereço).
 * A API ainda responde nele quando a query vem sem `contrato`, com `apk_url` = link fixo da variante (ADR 0086, `linkFixoDoApp`).
 * App novo usa `AppVersaoPublicadaV2Schema`. Sai quando nenhum app instalado for anterior à v1.0.19 (ADR 0065).
 */
export const AppVersaoPublicadaSchema = z
  .object({
    variante: z.enum(VARIANTES_APP),
    versao: VersaoAppSchema,
    apk_url: ApkUrlSchema,
    publicada_em: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
/** @deprecated Use `AppVersaoPublicadaV2`. */
export type AppVersaoPublicada = z.output<typeof AppVersaoPublicadaSchema>;

/**
 * Resposta de `GET /v1/app/versao?contrato=2` (T-0190, ADR 0065). A API não manda `apk_url`; o campo fica opcional só para o
 * app ler, sem quebrar, um servidor que ainda o mande (https). O app que acha versão nova pede o link ao administrador.
 */
export const AppVersaoPublicadaV2Schema = AppVersaoPublicadaSchema.extend({ apk_url: ApkUrlSchema.optional() }).strict();
export type AppVersaoPublicadaV2 = z.output<typeof AppVersaoPublicadaV2Schema>;

/**
 * Resposta de `GET /v1/app/versao?contrato=3` (ADR 0076 D6, RN-VEN-02 v3): V2 + `fracao_liberada`, calculado no servidor por
 * `fracaoLiberada` com as versões publicadas do Campo e do Gestão (o app só conhece a da própria variante). `true` = a API já aceita
 * quantidade e fator com casas decimais; o app só abre a digitação fracionária com `true`.
 */
export const AppVersaoPublicadaV3Schema = AppVersaoPublicadaV2Schema.extend({ fracao_liberada: z.boolean() }).strict();
export type AppVersaoPublicadaV3 = z.output<typeof AppVersaoPublicadaV3Schema>;

/** Query da rota: sem `contrato` = contrato antigo (apps v1.0.17 e v1.0.18); `contrato=2` = V2; `contrato=3` = V3. */
export const ConsultaAppVersaoSchema = z
  .object({ variante: z.enum(VARIANTES_APP), contrato: z.enum([CONTRATO_APP_VERSAO_V2, CONTRATO_APP_VERSAO_V3]).optional() })
  .strict();

/** @deprecated Query da página de orientação; sai com `ROTA_APP_ATUALIZAR` no passo 2b da T-0219 (ADR 0086). */
export const ConsultaAppAtualizarSchema = z.object({ variante: z.enum(VARIANTES_APP) }).strict();

const partes = (v: string): [number, number, number] | null => {
  const m = SEMVER_APP_RE.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

/** `true` só se `publicada` for maior que `atual` (comparação numérica X, Y, Z). Qualquer uma inválida = `false`. */
export function haVersaoNova(atual: string, publicada: string): boolean {
  const a = partes(atual);
  const p = partes(publicada);
  if (!a || !p) return false;
  for (let i = 0; i < 3; i++) if (p[i] !== a[i]) return p[i]! > a[i]!;
  return false;
}

// ---------- T-0195 (ADR 0070, RN-CORE-80): atualização obrigatória do APK ----------
// APK novo publicado: nas primeiras 24 h o app antigo segue e recebe um aviso no sininho; depois delas o app antigo mostra só
// a tela de reinstalar e a API recusa as chamadas dele (426 `APP_DESATUALIZADO`), menos as rotas de
// `ROTAS_LIBERADAS_APP_DESATUALIZADO` (ADR 0070 §D4). A hora de referência é o `publicado_em` do manifesto `ultimo.json`.

/**
 * Cabeçalho que o cliente manda em toda chamada à API: `<variante>/<X.Y.Z>` (ex.: `campo/1.0.33`, `web/1.0.35`). Sem ele (portal,
 * apps até a v1.0.32) a API não bloqueia nada e as regras por versão do cliente (ex.: RN-VEN-25) ficam no comportamento antigo.
 */
export const CABECALHO_APP = 'x-macuxi-app';

/**
 * v1.0.35 (RN-VEN-25 no BKO e no Gestor web): o shell web (Next.js) também se identifica, com a variante `web`. Não é variante de
 * APK (fica fora de `VARIANTES_APP`): não tem versão publicada, não recebe o 426 nem o aviso de atualização; serve só para as
 * regras que dependem da versão do cliente (`ctx.versaoApp.doCliente.versao`).
 */
export const VARIANTE_WEB = 'web';
/** Quem chama a API com o `CABECALHO_APP`: uma variante de APK ou o shell web. */
export type VarianteCliente = VarianteApp | typeof VARIANTE_WEB;

/**
 * Versão de recursos do shell web no `CABECALHO_APP`. O web sai junto com a API (mesmo deploy), sem versão própria de build
 * (`apps/web/package.json` fica em 0.1.0): esta constante diz até que versão do sistema o web já segue as regras por versão do
 * cliente. Sobe (no SDK, pelo engenheiro-software) quando o web passa a cumprir uma regra nova condicionada à versão; nunca desce.
 * v1.0.35: o web aplica o teto de prazo médio do cliente (RN-VEN-25, a partir da 1.0.34).
 */
export const VERSAO_WEB = '1.0.35';

/** O app que chamou, lido do `CABECALHO_APP`. `variante: 'web'` = BKO / Gestor web (use `ehAppAndroid` antes de olhar o APK). */
export interface AppDoCabecalho {
  variante: VarianteCliente;
  versao: string;
}

/** O cabeçalho é de um APK (`campo`/`gestao`)? Só os APKs têm versão publicada, 426 e aviso de atualização. */
export const ehAppAndroid = (c: AppDoCabecalho): c is AppDoCabecalho & { variante: VarianteApp } => c.variante !== VARIANTE_WEB;

const CABECALHO_APP_RE = /^(campo|gestao|web)\/((?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3}))$/;

/** Valor do `CABECALHO_APP`. Versão fora de X.Y.Z = erro de programação (o shell lê a versão do próprio build). */
export function valorCabecalhoApp(variante: VarianteCliente, versao: string): string {
  const valor = `${variante}/${versao}`;
  if (!CABECALHO_APP_RE.test(valor)) throw new Error(`versão do app fora de X.Y.Z: ${JSON.stringify(versao)}`);
  return valor;
}

/** Valor do `CABECALHO_APP` do shell web: `web/<VERSAO_WEB>` (ex.: `web/1.0.35`). O web manda em toda chamada à API. */
export const valorCabecalhoWeb = (): string => valorCabecalhoApp(VARIANTE_WEB, VERSAO_WEB);

/** Lê o `CABECALHO_APP` (string do Fastify ou do `fetch`). Ausente, repetido ou fora do formato = `null` (não bloqueia). */
export function lerCabecalhoApp(valor: unknown): AppDoCabecalho | null {
  if (typeof valor !== 'string' || valor.length > 32) return null;
  const m = CABECALHO_APP_RE.exec(valor.trim());
  return m ? { variante: m[1] as VarianteCliente, versao: m[2]! } : null;
}

/** Prazo de convivência depois da publicação: 24 h exatas. Às 24h00 o app antigo já fica bloqueado. */
export const PRAZO_ATUALIZACAO_APP_MS = 24 * 60 * 60 * 1000;

export const SITUACOES_VERSAO_APP = ['atual', 'aviso', 'bloqueada'] as const;
/** `atual`: nada a fazer · `aviso`: há versão nova, ainda no prazo (sininho) · `bloqueada`: prazo vencido (tela de reinstalar). */
export type SituacaoVersaoApp = (typeof SITUACOES_VERSAO_APP)[number];

export interface EntradaSituacaoVersao {
  /** Versão do app instalado (X.Y.Z). */
  atual: string;
  /** Última publicada da variante (X.Y.Z); `null` = nenhuma conhecida. */
  publicada: string | null;
  /** ISO da publicação (`publicado_em` do manifesto, `publicada_em` da rota); `null` = desconhecida. */
  publicadaEm: string | null;
  agora: Date;
}

export interface SituacaoDaVersao {
  situacao: SituacaoVersaoApp;
  /** ISO UTC do fim do prazo (publicação + 24 h); `null` quando a situação é `atual` ou a hora da publicação é desconhecida. */
  prazoAte: string | null;
}

const ISO_DATA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * RN-CORE-80 (T-0195, ADR 0070): situação do app instalado diante da última versão publicada. Função pura, a MESMA no app (tela
 * de entrada, inclusive offline com a última resposta guardada de `GET /v1/app/versao`), na API (o 426) e no Core (o sininho).
 * - versão inválida (qualquer uma), nenhuma publicada ou a instalada não é menor que a publicada → `atual`;
 * - menor que a publicada, com a hora da publicação desconhecida ou inválida → `aviso` sem prazo (nunca bloqueia sem a hora);
 * - menor, antes de publicação + 24 h → `aviso`; a partir de publicação + 24 h (inclusive) → `bloqueada`.
 * Publicação "no futuro" (relógio do aparelho atrasado) conta como `aviso`.
 */
export function situacaoDaVersao(e: EntradaSituacaoVersao): SituacaoDaVersao {
  if (e.publicada === null || !haVersaoNova(e.atual, e.publicada)) return { situacao: 'atual', prazoAte: null };
  const publicadaMs = e.publicadaEm !== null && ISO_DATA_RE.test(e.publicadaEm) ? Date.parse(e.publicadaEm) : Number.NaN;
  const agoraMs = e.agora.getTime();
  if (!Number.isFinite(publicadaMs) || !Number.isFinite(agoraMs)) return { situacao: 'aviso', prazoAte: null };
  const prazoMs = publicadaMs + PRAZO_ATUALIZACAO_APP_MS;
  return { situacao: agoraMs >= prazoMs ? 'bloqueada' : 'aviso', prazoAte: new Date(prazoMs).toISOString() };
}

/** Recusa da API ao app bloqueado (RN-CORE-80). O app mostra a mesma tela de reinstalar. */
export const STATUS_APP_DESATUALIZADO = 426;
export const CODIGO_APP_DESATUALIZADO = 'APP_DESATUALIZADO';
/** Texto do dono do produto (T-0195) na `mensagem` do 426. A tela do app usa os textos do designer-ux. */
export const MENSAGEM_APP_DESATUALIZADO = 'Versão desatualizada, reinstale para continuar.';

/** Corpo do 426 (`ErroApiSchema` com `detalhes` fixos). */
export const ErroAppDesatualizadoSchema = z
  .object({
    codigo: z.literal(CODIGO_APP_DESATUALIZADO),
    mensagem: z.string(),
    detalhes: z
      .object({
        variante: z.enum(VARIANTES_APP),
        versao_publicada: VersaoAppSchema,
        publicada_em: z.string().datetime({ offset: true }),
        prazo_ate: z.string().datetime(),
      })
      .strict(),
  })
  .strict();
export type ErroAppDesatualizado = z.output<typeof ErroAppDesatualizadoSchema>;

/**
 * Última versão publicada de uma variante, como a API a conhece (manifesto `ultimo.json` ou ambiente).
 * `publicada_em`: ISO UTC; `null` = hora desconhecida (não bloqueia).
 */
export type VersaoPublicadaApp = Pick<AppVersaoPublicadaV2, 'versao' | 'publicada_em'>;

/**
 * Porta `ctx.versaoApp` das rotas de módulo (ADR 0070 §D7): o app que chamou e a última versão publicada de cada variante, a
 * MESMA fonte do 426 e de `GET /v1/app/versao` (cache de até 5 min). `publicada` nunca lança: falha do armazenamento = `null`.
 * A API sempre preenche; é opcional só para os contextos falsos dos testes dos módulos.
 */
export interface PortaVersaoApp {
  /** `CABECALHO_APP` desta requisição; `null` = sem cabeçalho (portal, app antigo). */
  doCliente: AppDoCabecalho | null;
  /** Última publicada do APK; `web` = sempre `null` (o web não tem versão publicada). */
  publicada(variante: VarianteCliente): Promise<VersaoPublicadaApp | null>;
}

// ---------- ADR 0076 (RN-VEN-02 v3): trava da quantidade fracionária ----------

/** Primeira versão dos apps que lê e grava quantidade e fator com casas decimais. */
export const VERSAO_APP_FRACAO = '1.0.36';

/** A variante já obriga a `VERSAO_APP_FRACAO`: publicada maior, ou igual e com as 24 h de convivência vencidas. */
function varianteObrigaFracao(v: VersaoPublicadaApp | null, agora: Date): boolean {
  if (v === null || !versaoAppValida(v.versao)) return false;
  if (haVersaoNova(VERSAO_APP_FRACAO, v.versao)) return true;
  if (v.versao !== VERSAO_APP_FRACAO) return false;
  const publicadaMs = v.publicada_em !== null && ISO_DATA_RE.test(v.publicada_em) ? Date.parse(v.publicada_em) : Number.NaN;
  const agoraMs = agora.getTime();
  return Number.isFinite(publicadaMs) && Number.isFinite(agoraMs) && agoraMs >= publicadaMs + PRAZO_ATUALIZACAO_APP_MS;
}

/**
 * ADR 0076 D6: a fração está liberada para a plataforma (API e app) só quando o Campo e o Gestão já obrigam a 1.0.36
 * (`varianteObrigaFracao`). Sem versão, sem hora, versão menor ou inválida = fechada. Publicar uma versão maior não fecha de novo.
 */
export function fracaoLiberada({
  campo,
  gestao,
  agora,
}: {
  campo: VersaoPublicadaApp | null;
  gestao: VersaoPublicadaApp | null;
  agora: Date;
}): boolean {
  return varianteObrigaFracao(campo, agora) && varianteObrigaFracao(gestao, agora);
}

/** ADR 0076 D6 (pull filtrado): o app que chamou lê fração? Só com o `CABECALHO_APP` e versão ≥ `VERSAO_APP_FRACAO`. */
export function clienteAceitaFracao(app: AppDoCabecalho | null): boolean {
  return app !== null && versaoAppValida(app.versao) && !haVersaoNova(app.versao, VERSAO_APP_FRACAO);
}

/** Porta fixa para os testes de módulo. */
export function criarPortaVersaoAppMemoria(
  publicadas: Partial<Record<VarianteApp, VersaoPublicadaApp>>,
  doCliente: AppDoCabecalho | null = null,
): PortaVersaoApp {
  return { doCliente, publicada: (v) => Promise.resolve((v === VARIANTE_WEB ? undefined : publicadas[v]) ?? null) };
}

/**
 * Rotas do Core da T-0195 (ADR 0070 §D6 e §D7; o `modulo-core` implementa e põe os schemas em `modules/core/contracts`):
 * - `POST /v1/core/app/apk` — link temporário do APK da PRÓPRIA variante do usuário logado no app (`varianteDoPerfil`), pela
 *   porta `ctx.pacotes`; a API a libera mesmo com o app bloqueado.
 * - `POST /v1/core/app/aviso-versao` — o app chama ao abrir e ao voltar ao primeiro plano; o Core cria a notificação do sininho
 *   (uma por usuário, variante e versão) só na situação `aviso`.
 */
export const ROTA_CORE_APP_APK = '/v1/core/app/apk';
export const ROTA_CORE_APP_AVISO_VERSAO = '/v1/core/app/aviso-versao';
