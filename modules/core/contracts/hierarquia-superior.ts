/**
 * Hierarquia por superior imediato (T-0214, ADR 0081; RN-CORE-83 a RN-CORE-90). Arquivo novo, sem tocar `usuarios.ts` nem
 * `index.ts` (a ligação é da etapa B, depois do merge da v1.0.44). Nomes alinhados com o ERP (T-0151): `supervisor_external_id`
 * e `gerente_external_id` planos no Hub.
 * Premissa Q1 (dono do produto, a confirmar): o vendedor pode ter o gerente como superior direto (gerente herdado = o próprio
 * superior; supervisor vazio).
 */
import { z } from 'zod';
import { CargoSchema, definirConsulta, definirEvento } from '@macuxi/platform-sdk';

const Uuid = z.string().uuid();

/** Códigos 422 (`codigo` = a RN, `detalhes.erro` = o código). */
export const CODIGOS_SUPERIOR = ['SUPERIOR_INVALIDO', 'SUPERIOR_CARGO', 'SUPERIOR_CICLO', 'SUPERIOR_OBRIGATORIO', 'SUPERIOR_COM_SUBORDINADOS'] as const;
export const CodigoSuperiorSchema = z.enum(CODIGOS_SUPERIOR);
export type CodigoSuperior = z.infer<typeof CodigoSuperiorSchema>;

export const MENSAGENS_SUPERIOR: Readonly<Record<CodigoSuperior, string>> = {
  SUPERIOR_INVALIDO: 'Escolha um superior da lista, ativo e que não seja a própria pessoa.',
  SUPERIOR_CARGO: 'Esse cargo não pode ficar abaixo do superior escolhido. Escolha outro superior.',
  SUPERIOR_CICLO: 'Esse superior já está abaixo desta pessoa. Escolha outro superior.',
  SUPERIOR_OBRIGATORIO: 'Escolha o superior para liberar o acesso.',
  SUPERIOR_COM_SUBORDINADOS: 'Esta pessoa tem subordinados que não aceitam o novo cargo. Troque o superior deles antes.',
};

export const CODIGOS_ACESSO = ['ACESSO_SEM_EMAIL', 'USUARIO_INATIVO', 'ULTIMO_ADMIN', 'LICENCAS_ESGOTADAS', 'TESTE_VENCIDO', 'SUPERIOR_OBRIGATORIO'] as const;
export const CodigoAcessoSchema = z.enum(CODIGOS_ACESSO);
export type CodigoAcesso = z.infer<typeof CodigoAcessoSchema>;

export const MENSAGENS_ACESSO = {
  ACESSO_SEM_EMAIL: 'Informe o e-mail da pessoa para liberar o acesso.',
  USUARIO_INATIVO: 'Ative o usuário para liberar o acesso.',
  ULTIMO_ADMIN: 'Este é o último administrador. Defina outro antes de tirar o acesso.',
} as const;

/** GET /v1/core/usuarios/superiores-possiveis (sem o próprio e sem os subordinados dele: evita o ciclo na tela). */
export const SuperioresPossiveisQuerySchema = z.object({ cargo: CargoSchema, usuario_id: Uuid.optional() }).strict();
export type SuperioresPossiveisQuery = z.infer<typeof SuperioresPossiveisQuerySchema>;
export const SuperioresPossiveisRespostaSchema = z
  .object({
    itens: z.array(z.object({ id: Uuid, nome: z.string().min(1).max(200), cargo: CargoSchema, ativo: z.boolean(), acessa_sistema: z.boolean() }).strict()),
  })
  .strict();
export type SuperioresPossiveisResposta = z.infer<typeof SuperioresPossiveisRespostaSchema>;

/** PUT /v1/core/usuarios/:id/acesso (idempotente). */
export const AcessoDoUsuarioSchema = z.object({ acessa_sistema: z.boolean() }).strict();
export type AcessoDoUsuario = z.infer<typeof AcessoDoUsuarioSchema>;
export const AcessoDoUsuarioRespostaSchema = z.object({ id: Uuid, acessa_sistema: z.boolean(), sessoes_revogadas: z.boolean() }).strict();
export type AcessoDoUsuarioResposta = z.infer<typeof AcessoDoUsuarioRespostaSchema>;

/**
 * Campos que a etapa B acrescenta (opcionais, compatíveis) em `UsuarioItemSchema`, `CriarUsuarioSchema`, `EditarUsuarioSchema`
 * e `UsuarioListaQuerySchema`. Ficam aqui para a B só espalhar (`.extend`).
 */
export const UsuarioItemHierarquiaCampos = {
  acessa_sistema: z.boolean().optional(),
  gerente_nome: z.string().nullable().optional(),
  subordinados: z.number().int().nonnegative().optional(),
};
export const UsuarioEscritaHierarquiaCampos = {
  superior_id: Uuid.nullable().optional(),
  acessa_sistema: z.boolean().optional(),
};
export const UsuarioListaHierarquiaCampos = {
  acessa_sistema: z.enum(['true', 'false']).optional(),
  sem_superior: z.enum(['true']).optional(),
};

/** Consulta entre módulos (ADR 0012): Vendedor, na transação que grava o pedido novo. Usuário inexistente = tudo nulo. */
export const HierarquiaDoUsuarioEntradaSchema = z.object({ usuario_id: Uuid }).strict();
export const HierarquiaDoUsuarioSaidaSchema = z
  .object({
    usuario_id: Uuid,
    cargo: CargoSchema.nullable(),
    superior_id: Uuid.nullable(),
    supervisor_id: Uuid.nullable(),
    gerente_id: Uuid.nullable(),
  })
  .strict();
export type HierarquiaDoUsuarioSaida = z.infer<typeof HierarquiaDoUsuarioSaidaSchema>;
export const CONSULTA_HIERARQUIA_DO_USUARIO = definirConsulta({
  nome: 'core.hierarquia_do_usuario@1',
  entrada: HierarquiaDoUsuarioEntradaSchema,
  saida: HierarquiaDoUsuarioSaidaSchema,
});

/** Evento: por usuário cujo superior ou gerente herdado mudou (inclui os subordinados afetados). */
export const UsuarioHierarquiaAlteradaSchema = z
  .object({
    usuario_id: Uuid,
    superior_id: Uuid.nullable(),
    gerente_id: Uuid.nullable(),
    superior_anterior_id: Uuid.nullable(),
    gerente_anterior_id: Uuid.nullable(),
    origem: z.enum(['bko', 'erp', 'csv']),
    alterado_em: z.string().datetime(),
  })
  .strict();
export type UsuarioHierarquiaAlterada = z.infer<typeof UsuarioHierarquiaAlteradaSchema>;
export const EVENTO_USUARIO_HIERARQUIA_ALTERADA = definirEvento('core.usuario.hierarquia_alterada@1', UsuarioHierarquiaAlteradaSchema);

/**
 * Sync (§5.4). `UsuarioSyncSchema` é estrito: o APK v1.0.45 recusaria as colunas novas em `usuario`. Por isso superior e gerente
 * vão numa entidade nova de pull, `usuario_hierarquia` (mesmo `id` do usuário); o APK anterior não a conhece e a ignora.
 */
export const UsuarioHierarquiaSyncSchema = z
  .object({
    id: Uuid,
    updated_at: z.string(),
    deleted_at: z.string().nullable(),
    external_id: z.string().nullable(),
    superior_id: Uuid.nullable(),
    gerente_id: Uuid.nullable(),
  })
  .strict();
export type UsuarioHierarquiaSync = z.infer<typeof UsuarioHierarquiaSyncSchema>;
export const ENTIDADE_SYNC_USUARIO_HIERARQUIA = 'usuario_hierarquia';
