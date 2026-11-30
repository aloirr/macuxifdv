/**
 * Operações e histórico da carteira (T-0214, ADR 0081; RN-CORE-86, RN-CORE-87, RN-CORE-90). Arquivo novo; a ligação ao `index.ts`
 * e às rotas é da etapa B. `core.carteira` segue como estado atual (sync sem mudança); o histórico não vai ao sync.
 */
import { z } from 'zod';
import { definirEvento } from '@macuxi/platform-sdk';

const Uuid = z.string().uuid();
const Data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const LIMITE_CLIENTES_OPERACAO = 5000;
export const PAPEIS_CARTEIRA = ['vendedor', 'promotor'] as const;
export const PapelCarteiraSchema = z.enum(PAPEIS_CARTEIRA);
export type PapelCarteira = z.infer<typeof PapelCarteiraSchema>;

const ListaIds = z.object({ ids: z.array(Uuid).min(1).max(LIMITE_CLIENTES_OPERACAO) }).strict();
const ClientesSchema = z.union([z.object({ todos: z.literal(true) }).strict(), ListaIds]);
const Motivo = z.string().trim().min(1).max(200).optional();

/** POST /v1/core/carteira/movimentos e /previa. `id` gerado no BKO (reenvio devolve o mesmo resultado). */
export const OperacaoCarteiraSchema = z.discriminatedUnion('tipo', [
  z.object({ id: Uuid, tipo: z.literal('transferir'), papel: PapelCarteiraSchema, de_usuario_id: Uuid, para_usuario_id: Uuid, clientes: ClientesSchema, motivo: Motivo }).strict(),
  z.object({ id: Uuid, tipo: z.literal('acrescentar'), papel: PapelCarteiraSchema, para_usuario_id: Uuid, clientes: ListaIds, motivo: Motivo }).strict(),
  z.object({ id: Uuid, tipo: z.literal('retirar'), papel: PapelCarteiraSchema, de_usuario_id: Uuid, clientes: ClientesSchema, motivo: Motivo }).strict(),
]);
export type OperacaoCarteira = z.infer<typeof OperacaoCarteiraSchema>;

export const MOTIVOS_IGNORADO = ['ja_na_carteira', 'fora_da_carteira', 'carteira_do_erp', 'fora_do_escopo'] as const;
export const MotivoIgnoradoSchema = z.enum(MOTIVOS_IGNORADO);
export type MotivoIgnorado = z.infer<typeof MotivoIgnoradoSchema>;

export const MENSAGENS_IGNORADO: Readonly<Record<MotivoIgnorado, string>> = {
  ja_na_carteira: 'O cliente já está na carteira de destino.',
  fora_da_carteira: 'O cliente não está na carteira de origem.',
  carteira_do_erp: 'O vendedor deste cliente vem do ERP. Troque no ERP.',
  fora_do_escopo: 'Cliente fora da sua carteira.',
};

export const ResultadoOperacaoCarteiraSchema = z
  .object({ id: Uuid, afetados: z.number().int().nonnegative(), ignorados: z.array(z.object({ cliente_id: Uuid, motivo: MotivoIgnoradoSchema }).strict()) })
  .strict();
export type ResultadoOperacaoCarteira = z.infer<typeof ResultadoOperacaoCarteiraSchema>;

/** Códigos 422 da operação (`codigo` = RN-CORE-86; os de escopo = RN-CORE-90). */
export const CODIGOS_OPERACAO_CARTEIRA = ['OPERACAO_INVALIDA', 'OPERACAO_GRANDE_DEMAIS', 'PAPEL_INCOMPATIVEL', 'USUARIO_INVALIDO', 'CARTEIRA_FORA_DA_EQUIPE', 'CARTEIRA_SEM_PERMISSAO'] as const;
export const CodigoOperacaoCarteiraSchema = z.enum(CODIGOS_OPERACAO_CARTEIRA);
export type CodigoOperacaoCarteira = z.infer<typeof CodigoOperacaoCarteiraSchema>;

export const MENSAGENS_OPERACAO_CARTEIRA: Readonly<Record<CodigoOperacaoCarteira, string>> = {
  OPERACAO_INVALIDA: 'Origem e destino precisam ser pessoas diferentes.',
  OPERACAO_GRANDE_DEMAIS: `Escolha no máximo ${LIMITE_CLIENTES_OPERACAO} clientes por operação.`,
  PAPEL_INCOMPATIVEL: 'O papel da carteira não combina com o cargo da pessoa escolhida.',
  USUARIO_INVALIDO: 'Escolha pessoas ativas da lista.',
  CARTEIRA_FORA_DA_EQUIPE: 'Você só mexe na carteira de quem está na sua equipe.',
  CARTEIRA_SEM_PERMISSAO: 'Seu perfil não mexe em carteira.',
};

export const HistoricoCarteiraQuerySchema = z
  .object({ usuario_id: Uuid.optional(), cliente_id: Uuid.optional(), de: Data.optional(), ate: Data.optional(), cursor: z.string().optional(), limite: z.coerce.number().int().min(1).max(200).default(50) })
  .strict();
export type HistoricoCarteiraQuery = z.infer<typeof HistoricoCarteiraQuerySchema>;

export const OPERACOES_MOVIMENTO = ['transferir', 'acrescentar', 'retirar', 'vincular', 'desvincular', 'erp', 'csv', 'migracao'] as const;
export const ORIGENS_MOVIMENTO = ['bko', 'erp', 'csv', 'sistema'] as const;
export const HistoricoCarteiraItemSchema = z
  .object({
    id: Uuid,
    operacao_id: Uuid,
    operacao: z.enum(OPERACOES_MOVIMENTO),
    origem: z.enum(ORIGENS_MOVIMENTO),
    ocorrido_em: z.string().datetime(),
    cliente_id: Uuid,
    cliente_nome: z.string().nullable(),
    papel: PapelCarteiraSchema,
    usuario_id: Uuid,
    usuario_nome: z.string().nullable(),
    efeito: z.enum(['entrou', 'saiu']),
    autor_id: Uuid.nullable(),
    autor_nome: z.string().nullable(),
    motivo: z.string().nullable(),
    /** T-0214 (RN-CORE-87): a outra ponta da mesma operação para o mesmo cliente (quem saiu, numa linha "entrou", e vice-versa); nulo sem contraparte. */
    outro_usuario_id: Uuid.nullish(),
    outro_usuario_nome: z.string().nullish(),
  })
  .strict();
export type HistoricoCarteiraItem = z.infer<typeof HistoricoCarteiraItemSchema>;
export const HistoricoCarteiraRespostaSchema = z.object({ itens: z.array(HistoricoCarteiraItemSchema), proximo_cursor: z.string().nullable() }).strict();
export type HistoricoCarteiraResposta = z.infer<typeof HistoricoCarteiraRespostaSchema>;

/** Evento: uma vez por operação (RN-CORE-86). Consumidor: o próprio Core (aviso a quem perdeu e a quem ganhou carteira). */
export const CarteiraTransferidaSchema = z
  .object({
    operacao_id: Uuid,
    tipo: z.enum(['transferir', 'acrescentar', 'retirar']),
    papel: PapelCarteiraSchema,
    de_usuario_id: Uuid.nullable(),
    para_usuario_id: Uuid.nullable(),
    cliente_ids: z.array(Uuid).max(LIMITE_CLIENTES_OPERACAO),
    origem: z.literal('bko'),
    ocorrida_em: z.string().datetime(),
  })
  .strict();
export type CarteiraTransferida = z.infer<typeof CarteiraTransferidaSchema>;
export const EVENTO_CARTEIRA_TRANSFERIDA = definirEvento('core.carteira.transferida@1', CarteiraTransferidaSchema);
