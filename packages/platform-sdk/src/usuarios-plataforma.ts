/**
 * Contratos de Usuários da plataforma (`/config/usuarios`, T-0161):
 * gestão dos operadores do time Macuxi (Master, Administrador e Analista) no Superadmin,
 * em paridade com `/plataforma/acesso` do ERP e respaldado pela migração 0137.
 */
import { z } from 'zod';
import { PERFIS_PLATAFORMA, PERFIS_PLATAFORMA_EDITAVEIS } from './perfis-plataforma';

export const ROTA_PORTAL_USUARIOS = '/v1/plataforma/usuarios';

const EmailPlataformaSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(5, 'Informe um e-mail válido.')
  .max(254, 'E-mail muito longo.')
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Informe um e-mail válido.');

const NomePlataformaSchema = z
  .string()
  .trim()
  .min(2, 'Informe o nome completo.')
  .max(200, 'Nome muito longo.');

const SenhaPlataformaSchema = z
  .string()
  .min(8, 'A senha precisa ter pelo menos 8 caracteres.')
  .max(128, 'A senha pode ter no máximo 128 caracteres.');

export const UsuarioPlataformaSchema = z
  .object({
    id: z.string().uuid(),
    nome: z.string(),
    email: z.string(),
    perfil: z.enum(PERFIS_PLATAFORMA),
    ativo: z.boolean(),
    ultimo_acesso_em: z.string().nullable(),
    created_at: z.string(),
  })
  .strict();
export type UsuarioPlataforma = z.output<typeof UsuarioPlataformaSchema>;

export const ListaUsuariosPlataformaSchema = z
  .object({
    ator_id: z.string().uuid(),
    ator_perfil: z.enum(PERFIS_PLATAFORMA),
    usuarios: z.array(UsuarioPlataformaSchema),
  })
  .strict();
export type ListaUsuariosPlataforma = z.output<typeof ListaUsuariosPlataformaSchema>;

export const CriarUsuarioPlataformaEntradaSchema = z
  .object({
    nome: NomePlataformaSchema,
    email: EmailPlataformaSchema,
    perfil: z.enum(PERFIS_PLATAFORMA_EDITAVEIS),
    senha: SenhaPlataformaSchema,
  })
  .strict();
export type CriarUsuarioPlataformaEntrada = z.output<typeof CriarUsuarioPlataformaEntradaSchema>;

export const EditarUsuarioPlataformaEntradaSchema = z
  .object({
    nome: NomePlataformaSchema.optional(),
    email: EmailPlataformaSchema.optional(),
    perfil: z.enum(PERFIS_PLATAFORMA_EDITAVEIS).optional(),
  })
  .strict()
  .refine((v) => v.nome !== undefined || v.email !== undefined || v.perfil !== undefined, {
    message: 'Informe ao menos um campo para atualizar.',
  });
export type EditarUsuarioPlataformaEntrada = z.output<typeof EditarUsuarioPlataformaEntradaSchema>;

export const SituacaoUsuarioPlataformaEntradaSchema = z
  .object({
    ativo: z.boolean(),
  })
  .strict();
export type SituacaoUsuarioPlataformaEntrada = z.output<typeof SituacaoUsuarioPlataformaEntradaSchema>;

export const RedefinirSenhaUsuarioPlataformaEntradaSchema = z
  .object({
    senha: SenhaPlataformaSchema,
  })
  .strict();
export type RedefinirSenhaUsuarioPlataformaEntrada = z.output<typeof RedefinirSenhaUsuarioPlataformaEntradaSchema>;

export const RedefinirSenhaUsuarioPlataformaRespostaSchema = z
  .object({
    ok: z.literal(true),
    id: z.string().uuid(),
  })
  .strict();
export type RedefinirSenhaUsuarioPlataformaResposta = z.output<typeof RedefinirSenhaUsuarioPlataformaRespostaSchema>;
