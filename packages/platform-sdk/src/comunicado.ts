/**
 * T-0217 (desenho docs/desenho/T-0217.md; ADR 0084): sino de notificações do BKO. O sino lista só COMUNICADOS do time Macuxi
 * (lançamento de app, versão nova do ERP ou do FDV, aviso do sistema), para todas as empresas ou para uma só (RN-CORE-93).
 * Pendência operacional (integração) não é comunicado e nunca entra no sino (RN-CORE-96).
 *
 * Painel do BKO (rotas do Core, ação `notificacao.ler`, superfície `bko`, licença do Core):
 *   GET  /v1/core/notificacoes/bko?cursor&limite   página `PaginaNotificacoes`, mais novos primeiro
 *   POST /v1/core/notificacoes/bko/:id/lida        marca uma como lida para o usuário da sessão (RN-CORE-94)
 *   POST /v1/core/notificacoes/bko/lidas           marca todas como lidas para o usuário da sessão (RN-CORE-94)
 * Portal `config.` (só super-admin, RN-CORE-95):
 *   GET    /v1/plataforma/comunicados        lista do portal (vivos, mais novos primeiro)
 *   POST   /v1/plataforma/comunicados        publica (idempotente pelo `id`)
 *   PATCH  /v1/plataforma/comunicados/:id    corrige título, resumo ou link
 *   DELETE /v1/plataforma/comunicados/:id    retira do sino (soft delete)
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
export const COMUNICADO_RESUMO_MAX = 160;
export const COMUNICADO_LINK_MAX = 300;
export const NOTIFICACOES_BKO_LIMITE_PADRAO = 20;
export const NOTIFICACOES_BKO_LIMITE_MAX = 50;

/** Caracteres como o Postgres conta (ponto de código). */
const tamanho = (t: string): number => Array.from(t).length;
const texto = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((t) => tamanho(t) <= max, { message: `máximo de ${max} caracteres` });

/** Rota interna do produto (`/bko/...`, começa com uma barra só, sem espaço) ou URL `https://` sem usuário e senha. */
export function linkComunicadoValido(link: string): boolean {
  if (tamanho(link) > COMUNICADO_LINK_MAX) return false;
  if (/^\/(?!\/)[^\s\\]*$/.test(link)) return true;
  if (!link.startsWith('https://')) return false;
  try {
    const u = new URL(link);
    return u.protocol === 'https:' && u.username === '' && u.password === '' && u.hostname !== '';
  } catch {
    return false;
  }
}
const Link = z.string().trim().refine(linkComunicadoValido, { message: 'use uma rota interna (/...) ou um endereço https://' });

/** Item do painel do sino (FDV e ERP). `publicado_em` em ISO UTC; `lida` é do usuário da sessão (RN-CORE-94). */
export const ItemNotificacaoSchema = z
  .object({
    id: z.string().uuid(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: texto(COMUNICADO_TITULO_MAX),
    resumo: texto(COMUNICADO_RESUMO_MAX).nullable(),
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

/** Comunicado como o portal vê. `tenant_alvo_id` nulo = todas as empresas (RN-CORE-93). */
export const ComunicadoPortalSchema = z
  .object({
    id: z.string().uuid(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: texto(COMUNICADO_TITULO_MAX),
    resumo: texto(COMUNICADO_RESUMO_MAX).nullable(),
    link: Link.nullable(),
    tenant_alvo_id: z.string().uuid().nullable(),
    publicado_em: z.string().datetime(),
  })
  .strict();
export type ComunicadoPortal = z.infer<typeof ComunicadoPortalSchema>;
export const ComunicadosPortalListaSchema = z.object({ itens: z.array(ComunicadoPortalSchema) }).strict();

/** `POST /v1/plataforma/comunicados`. O `id` (opcional) torna o reenvio idempotente; sem ele, a API gera. Publica na hora. */
export const ComunicadoEntradaSchema = z
  .object({
    id: z.string().uuid().optional(),
    tipo: z.enum(TIPOS_COMUNICADO),
    titulo: texto(COMUNICADO_TITULO_MAX),
    resumo: texto(COMUNICADO_RESUMO_MAX).nullable().optional(),
    link: Link.nullable().optional(),
    tenant_alvo_id: z.string().uuid().nullable().optional(),
  })
  .strict();
export type ComunicadoEntrada = z.infer<typeof ComunicadoEntradaSchema>;

/** `PATCH /v1/plataforma/comunicados/:id`: corrige o texto; tipo, destino e hora da publicação não mudam. `null` apaga. */
export const ComunicadoAlteracaoSchema = z
  .object({
    titulo: texto(COMUNICADO_TITULO_MAX).optional(),
    resumo: texto(COMUNICADO_RESUMO_MAX).nullable().optional(),
    link: Link.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'informe pelo menos um campo' });
export type ComunicadoAlteracao = z.infer<typeof ComunicadoAlteracaoSchema>;
