/**
 * T-0217 (desenho docs/desenho/T-0217.md; ADR 0084): sino de notificações do BKO. O sino lista só COMUNICADOS do time Macuxi
 * (lançamento de app, versão nova do ERP ou do FDV, aviso do sistema), para todas as empresas ativas ou para uma só (RN-CORE-93).
 * Armazenamento (ADR 0084): uma linha por empresa em `core.comunicado`, todas com o mesmo `publicacao_id`; o `id` do item é o da
 * linha da empresa, e o `id` do portal é o `publicacao_id`.
 * Pendência operacional (integração) não é comunicado e nunca entra no sino (RN-CORE-96).
 *
 * Painel do BKO (rotas do Core, ação `notificacao.ler`, superfície `bko`, licença do Core):
 *   GET  /v1/core/notificacoes/bko?cursor&limite   página `PaginaNotificacoes`, mais novos primeiro
 *   POST /v1/core/notificacoes/bko/:id/lida        marca uma como lida para o usuário da sessão (RN-CORE-94)
 *   POST /v1/core/notificacoes/bko/lidas           marca todas como lidas para o usuário da sessão (RN-CORE-94)
 * Portal `config.` (só super-admin, RN-CORE-95):
 *   GET    /v1/plataforma/comunicados        lista do portal (vivos, mais novos primeiro)
 *   POST   /v1/plataforma/comunicados        publica (idempotente pelo `id`)
 *   PATCH  /v1/plataforma/comunicados/:id    corrige título, texto ou link em todas as empresas da publicação
 *   DELETE /v1/plataforma/comunicados/:id    retira do sino de todas as empresas da publicação (soft delete)
 *
 * `ItemNotificacaoSchema` e `PaginaNotificacoesSchema` são o contrato do painel, IGUAL no FDV e no ERP (T-0153 copia este
 * bloco): só Zod, sem dependência do resto do SDK.
 */
import { z } from 'zod';

export const ROTA_PORTAL_COMUNICADOS = '/v1/plataforma/comunicados';
/** Caminho da rota do Core (relativo a `/v1/core`). */
export const CAMINHO_NOTIFICACOES_BKO = 'notificacoes/bko';

/** Tipos do comunicado; o ícone e o rótulo de cada um são do kit (designer-ux). */
export const TIPOS_COMUNICADO = ['lancamento', 'versao', 'aviso'] as const;
export type TipoComunicado = (typeof TIPOS_COMUNICADO)[number];

export const COMUNICADO_TITULO_MAX = 80;
export const COMUNICADO_TEXTO_MAX = 280;
export const COMUNICADO_LINK_MAX = 300;
/** Limites de título e texto (caracteres por ponto de código), os mesmos no schema, na tela do portal e no banco. */
export const LIMITES_COMUNICADO = { titulo: COMUNICADO_TITULO_MAX, texto: COMUNICADO_TEXTO_MAX } as const;
export const NOTIFICACOES_BKO_LIMITE_PADRAO = 20;
export const NOTIFICACOES_BKO_LIMITE_MAX = 50;

/** Caracteres como o Postgres conta (ponto de código): é a contagem dos limites de título (1..80) e texto (0..280). */
export const tamanhoComunicado = (t: string): number => Array.from(t).length;
const limitado = (max: number) =>
  z
    .string()
    .trim()
    .refine((t) => tamanhoComunicado(t) <= max, { message: `máximo de ${max} caracteres` });
/** Título: obrigatório, 1..80. */
const Titulo = limitado(LIMITES_COMUNICADO.titulo).pipe(z.string().min(1));
/** Texto: string sempre presente (nunca null), vazio permitido, 0..280. */
const Texto = limitado(LIMITES_COMUNICADO.texto);

/** Rota interna do produto (`/bko/...`, começa com uma barra só, sem espaço) ou URL `https://` sem usuário e senha. */
export function linkComunicadoValido(link: string): boolean {
  if (tamanhoComunicado(link) > COMUNICADO_LINK_MAX) return false;
  if (/^\/(?!\/)[^\s\\]*$/.test(link)) return true;
  if (!link.startsWith('https://')) return false;
  try {
    const u = new URL(link);
    return u.protocol === 'https:' && u.username === '' && u.password === '' && u.hostname !== '';
  } catch {
    return false;
  }
}
/** Mensagem única de link inválido (schema e tela do portal). */
export const MENSAGEM_LINK_COMUNICADO = 'use uma rota interna (/...) ou um endereço https://';
const Link = z.string().trim().refine(linkComunicadoValido, { message: MENSAGEM_LINK_COMUNICADO });

/**
 * Item `notificacao@v1` do painel do sino, IGUAL no FDV e no ERP. `publicado_em` em ISO UTC; `lida` é do usuário da sessão
 * (RN-CORE-94); `texto` nunca é null (vazio quando não há); `link` é rota interna (`/...`), `https://` ou null.
 */
export const ItemNotificacaoSchema = z
  .object({
    id: z.string().uuid(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: Titulo,
    texto: Texto,
    link: Link.nullable(),
    publicado_em: z.string().datetime(),
    lida: z.boolean(),
  })
  .strict();
export type ItemNotificacao = z.infer<typeof ItemNotificacaoSchema>;

/**
 * Cursor da página: `<publicado_em ISO UTC>~<id>` do último item entregue (opaco para a tela: só se devolve como veio).
 * A próxima página traz os itens estritamente anteriores a ele em (`publicado_em` desc, `id` desc).
 */
const CURSOR_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z)~([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export const CursorNotificacoesSchema = z.string().regex(CURSOR_RE);

export const codificarCursorNotificacoes = (ultimo: { publicado_em: string; id: string }): string =>
  `${ultimo.publicado_em}~${ultimo.id.toLowerCase()}`;

export function decodificarCursorNotificacoes(cursor: string): { publicado_em: string; id: string } | null {
  const m = CURSOR_RE.exec(cursor);
  return m ? { publicado_em: m[1]!, id: m[2]! } : null;
}

/** Página do painel e da lista "Ver todas". `nao_lidas` conta TODAS as não lidas do usuário, não só as da página. */
export const PaginaNotificacoesSchema = z
  .object({
    itens: z.array(ItemNotificacaoSchema),
    nao_lidas: z.number().int().nonnegative(),
    proximo_cursor: CursorNotificacoesSchema.nullable(),
  })
  .strict();
export type PaginaNotificacoes = z.infer<typeof PaginaNotificacoesSchema>;

export const NotificacoesBkoQuerySchema = z
  .object({
    cursor: CursorNotificacoesSchema.optional(),
    limite: z.coerce.number().int().min(1).max(NOTIFICACOES_BKO_LIMITE_MAX).default(NOTIFICACOES_BKO_LIMITE_PADRAO),
  })
  .strict();
export type NotificacoesBkoQuery = z.infer<typeof NotificacoesBkoQuerySchema>;

/** `POST .../bko/:id/lida` (idempotente: ler de novo mantém a primeira hora). */
export const NotificacaoBkoLidaSchema = z.object({ id: z.string().uuid(), lida: z.literal(true) }).strict();
/** `POST .../bko/lidas`: quantas passaram a lidas agora; depois dela `nao_lidas` é 0. */
export const NotificacoesBkoTodasLidasSchema = z.object({ marcadas: z.number().int().nonnegative(), nao_lidas: z.literal(0) }).strict();

// ---------- Portal (super-admin) ----------

/**
 * Publicação como o portal vê: `id` é o `publicacao_id` (o mesmo em todas as linhas das empresas). `tenant_alvo_id` nulo =
 * publicada para todas as empresas ativas naquela hora (RN-CORE-93); `empresas` = quantas linhas vivas ela tem.
 */
export const ComunicadoPortalSchema = z
  .object({
    id: z.string().uuid(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: Titulo,
    texto: Texto,
    link: Link.nullable(),
    tenant_alvo_id: z.string().uuid().nullable(),
    empresas: z.number().int().nonnegative(),
    publicado_em: z.string().datetime(),
  })
  .strict();
export type ComunicadoPortal = z.infer<typeof ComunicadoPortalSchema>;
export const ComunicadosPortalListaSchema = z.object({ itens: z.array(ComunicadoPortalSchema) }).strict();

/**
 * `POST /v1/plataforma/comunicados`. O `id` (opcional) é o `publicacao_id` e torna o reenvio idempotente; sem ele, a API gera.
 * Publica na hora: uma linha por empresa ativa (ou só na `tenant_alvo_id`). `texto` ausente = vazio.
 */
export const ComunicadoEntradaSchema = z
  .object({
    id: z.string().uuid().optional(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: Titulo,
    texto: Texto.default(''),
    link: Link.nullable().optional(),
    tenant_alvo_id: z.string().uuid().nullable().optional(),
  })
  .strict();
export type ComunicadoEntrada = z.infer<typeof ComunicadoEntradaSchema>;

/**
 * `PATCH /v1/plataforma/comunicados/:id` (`publicacao_id`): corrige em todas as empresas da publicação; tipo, destino e hora
 * da publicação não mudam. `texto: ''` esvazia; `link: null` apaga.
 */
export const ComunicadoAlteracaoSchema = z
  .object({
    titulo: Titulo.optional(),
    texto: Texto.optional(),
    link: Link.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'informe pelo menos um campo' });
export type ComunicadoAlteracao = z.infer<typeof ComunicadoAlteracaoSchema>;
