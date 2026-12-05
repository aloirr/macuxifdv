/**
 * Contrato da tela "Meu perfil" do usuário autenticado (T-0229):
 * - `GET /v1/core/eu/perfil`: dados da conta (nome, e-mail, perfil, último acesso), empresa ativa,
 *   avatar atual (`core.usuario_avatar`) e filiais vinculadas (`core.usuario_filial` + `core.filial`).
 * - `PUT /v1/core/eu/avatar`: grava ou remove a foto de perfil do próprio usuário (RN-CORE-42).
 */
import { z } from 'zod';
import { AVATARES, TIPOS_AVATAR } from './avatar';

export const AvatarMeuPerfilSchema = z
  .object({
    tipo: z.enum(TIPOS_AVATAR),
    avatar_codigo: z.enum(AVATARES).nullable(),
    arquivo_id: z.string().uuid().nullable(),
  })
  .strict();
export type AvatarMeuPerfil = z.infer<typeof AvatarMeuPerfilSchema>;

export const FilialVinculadaPerfilSchema = z
  .object({
    id: z.string().uuid(),
    codigo: z.string(),
    nome: z.string(),
    cnpj: z.string().nullable(),
    cidade: z.string().nullable(),
    uf: z.string().nullable(),
    /** Vínculo do usuário nesta filial (ex.: "Principal" para filial de cadastro, "Venda" para demais). */
    papel: z.string(),
  })
  .strict();
export type FilialVinculadaPerfil = z.infer<typeof FilialVinculadaPerfilSchema>;

export const MeuPerfilRespostaSchema = z
  .object({
    id: z.string().uuid(),
    nome: z.string(),
    email: z.string(),
    perfil: z.string(),
    perfil_nome: z.string().nullable(),
    ultimo_acesso_em: z.string().nullable(),
    empresa: z
      .object({
        id: z.string().uuid(),
        nome: z.string(),
        codigo: z.string().nullable(),
      })
      .strict(),
    avatar: AvatarMeuPerfilSchema,
    filiais: z.array(FilialVinculadaPerfilSchema),
  })
  .strict();
export type MeuPerfilResposta = z.infer<typeof MeuPerfilRespostaSchema>;

export const TrocarMeuAvatarRespostaSchema = z
  .object({
    id: z.string().uuid(),
    usuario_id: z.string().uuid(),
    tipo: z.enum(TIPOS_AVATAR),
    avatar_codigo: z.enum(AVATARES).nullable(),
    arquivo_id: z.string().uuid().nullable(),
    resultado: z.enum(['aplicada', 'superada', 'ja_existia']),
  })
  .strict();
export type TrocarMeuAvatarResposta = z.infer<typeof TrocarMeuAvatarRespostaSchema>;
