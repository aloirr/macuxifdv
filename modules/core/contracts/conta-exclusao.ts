/**
 * Exclusão da conta pedida pelo próprio usuário (RN-CORE-97; T-0221, ADR 0088, desenho `docs/desenho/T-0221.md` §3; LGPD art. 18, VI;
 * política "Account deletion" da Play Store).
 * - Pedir: `POST /v1/core/conta/exclusao` (BKO logado) e push `conta_exclusao` (app, offline, UUID do aparelho). O usuário é sempre o do
 *   token; a página pública (e-mail e senha) é do `apps/api` e chama o serviço `registrarPedidoDeExclusao` do Core.
 * - Decidir (só o `admin` do tenant): `GET /v1/core/conta/exclusao/pedidos`, `POST .../pedidos/:id/executar` e `.../recusar`.
 * - Eventos sem dado pessoal: `core.usuario.exclusao_pedida@1` e `core.usuario.anonimizado@1`.
 */
import { z } from 'zod';
import { definirEntidadeSync, definirEvento } from '@macuxi/platform-sdk';

export const ORIGENS_CONTA_EXCLUSAO = ['app', 'web'] as const;
export type OrigemContaExclusao = (typeof ORIGENS_CONTA_EXCLUSAO)[number];
export const SITUACOES_CONTA_EXCLUSAO = ['pedida', 'executada', 'recusada'] as const;
export type SituacaoContaExclusao = (typeof SITUACOES_CONTA_EXCLUSAO)[number];

/** Motivo da recusa (CHECK conta_exclusao_pedido_motivo_recusa): 10 a 500 caracteres depois do `btrim`. */
export const MOTIVO_RECUSA_MIN = 10;
export const MOTIVO_RECUSA_MAX = 500;
/** Texto único do motivo da recusa (contrato, domain e BKO). */
export const MENSAGEM_MOTIVO_CURTO = `Escreva o motivo com pelo menos ${MOTIVO_RECUSA_MIN} letras.`;
export const MENSAGEM_MOTIVO_LONGO = `Escreva o motivo com até ${MOTIVO_RECUSA_MAX} letras.`;

/** Ações do manifesto (RN-CORE-97). */
export const ACAO_CONTA_EXCLUSAO_PEDIR = 'conta_exclusao.pedir';
export const ACAO_CONTA_EXCLUSAO_DECIDIR = 'conta_exclusao.decidir';

/** Entidade de sync (só envio) do app. */
export const ENTIDADE_CONTA_EXCLUSAO = 'conta_exclusao';

const Uuid = z.string().uuid();

/** Corpo do `POST /v1/core/conta/exclusao` e payload do push `conta_exclusao`: só o UUID do pedido (o usuário vem do token). */
export const PedirExclusaoContaSchema = z.object({ id: Uuid }).strict();
export type PedirExclusaoConta = z.infer<typeof PedirExclusaoContaSchema>;

/** Entidade de sync só de envio (comando; a primeira vale): a API e o app registram a mesma definição. */
export const ENTIDADE_SYNC_CONTA_EXCLUSAO = definirEntidadeSync({ nome: ENTIDADE_CONTA_EXCLUSAO, modulo: 'core', direcao: 'push', conflito: 'somente_insercao', schema: PedirExclusaoContaSchema });

/** Resposta do pedido (criado agora ou já aberto). */
export const PedidoExclusaoContaSchema = z.object({ id: Uuid, situacao: z.enum(SITUACOES_CONTA_EXCLUSAO), pedida_em: z.string().datetime() }).strict();
export type PedidoExclusaoConta = z.infer<typeof PedidoExclusaoContaSchema>;

export const ListaPedidosExclusaoQuerySchema = z.object({ situacao: z.enum(SITUACOES_CONTA_EXCLUSAO).default('pedida') }).strict();
export type ListaPedidosExclusaoQuery = z.infer<typeof ListaPedidosExclusaoQuerySchema>;

/** Linha da lista do admin (BKO › Usuários › Pedidos de exclusão de conta). */
export const PedidoExclusaoItemSchema = z
  .object({
    id: Uuid,
    usuario_id: Uuid,
    nome: z.string(),
    email: z.string(),
    perfil: z.string(),
    origem: z.enum(ORIGENS_CONTA_EXCLUSAO),
    situacao: z.enum(SITUACOES_CONTA_EXCLUSAO),
    pedida_em: z.string().datetime(),
    decidida_em: z.string().datetime().nullable(),
    motivo_recusa: z.string().nullable(),
  })
  .strict();
export type PedidoExclusaoItem = z.infer<typeof PedidoExclusaoItemSchema>;
export const ListaPedidosExclusaoRespostaSchema = z.object({ itens: z.array(PedidoExclusaoItemSchema) }).strict();
export type ListaPedidosExclusaoResposta = z.infer<typeof ListaPedidosExclusaoRespostaSchema>;

export const ExecutarExclusaoContaSchema = z.object({}).strict();
export const RecusarExclusaoContaSchema = z
  .object({
    motivo: z
      .string()
      .trim()
      .min(MOTIVO_RECUSA_MIN, MENSAGEM_MOTIVO_CURTO)
      .max(MOTIVO_RECUSA_MAX, MENSAGEM_MOTIVO_LONGO),
  })
  .strict();
export type RecusarExclusaoConta = z.infer<typeof RecusarExclusaoContaSchema>;

/** Resposta da decisão. */
export const DecisaoExclusaoContaSchema = z.object({ id: Uuid, situacao: z.enum(['executada', 'recusada']), decidida_em: z.string().datetime() }).strict();
export type DecisaoExclusaoConta = z.infer<typeof DecisaoExclusaoContaSchema>;

/** Código do 422 de regra (decisão única, único administrador, usuário anonimizado). */
export const CODIGO_RN_CORE_97 = 'RN-CORE-97';

/**
 * Textos únicos da exclusão de conta (app, BKO e página pública `/excluir-conta`, que importa daqui). Ordem na tela: título,
 * `apagado`, `guardaLegal`, (e-mail e senha na página), botão. Redação do designer-ux (`docs/design/loja-play/revisao-ux-T-0221.md` §1).
 */
export const TEXTOS_EXCLUSAO_CONTA = {
  menu: 'Excluir minha conta',
  apagado: 'Seu acesso é desativado e seus dados pessoais são apagados: nome, e-mail, telefone, documento, endereços, foto e localização.',
  guardaLegal: 'Pedidos, visitas, documentos fiscais e o registro de auditoria ficam guardados por 5 anos, por obrigação legal, sem identificar você.',
  confirmar: 'Pedir exclusão da conta',
  /** Só no app: o pedido está no aparelho e ainda não chegou ao servidor. */
  naFila: 'Pedido na fila. Sai quando houver sinal.',
  enviado: 'Pedido enviado ao administrador da sua empresa.',
  unicoAdmin: 'Antes de excluir sua conta, defina outro administrador.',
} as const;

// ---------- Eventos (sem dado pessoal: só ids e instantes)

export const ExclusaoPedidaSchema = z
  .object({ pedido_id: Uuid, usuario_id: Uuid, origem: z.enum(ORIGENS_CONTA_EXCLUSAO), pedida_em: z.string().datetime() })
  .strict();
export const EVENTO_USUARIO_EXCLUSAO_PEDIDA = definirEvento('core.usuario.exclusao_pedida@1', ExclusaoPedidaSchema);

export const UsuarioAnonimizadoSchema = z.object({ usuario_id: Uuid, anonimizado_em: z.string().datetime() }).strict();
export const EVENTO_USUARIO_ANONIMIZADO = definirEvento('core.usuario.anonimizado@1', UsuarioAnonimizadoSchema);
