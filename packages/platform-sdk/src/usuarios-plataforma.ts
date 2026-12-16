/**
 * Contratos de Usuários da plataforma (`/config/usuarios`, T-0161):
 * gestão dos operadores do time Macuxi (Master, Administrador e Analista) no Superadmin,
 * em paridade com `/plataforma/acesso` do ERP e respaldado pela migração 0137.
 */
import { z } from 'zod';
import { senhaOperador } from './senha-operador';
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

const SenhaPlataformaSchema = senhaOperador(128);

const DataNascimentoPlataformaSchema = z
  .string()
  .trim()
  .refine((v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return false;
    const ano = Number(m[1]);
    const mes = Number(m[2]);
    const dia = Number(m[3]);
    if (ano < 1900 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
    const dt = new Date(Date.UTC(ano, mes - 1, dia));
    if (dt.getUTCFullYear() !== ano || dt.getUTCMonth() !== mes - 1 || dt.getUTCDate() !== dia) return false;
    const agora = new Date();
    const hojeUtc = Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate());
    return dt.getTime() <= hojeUtc;
  }, 'Data de nascimento inválida.');

const EmailRecuperacaoPlataformaSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(5, 'Informe um e-mail de recuperação válido.')
  .max(180, 'E-mail de recuperação muito longo.')
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Informe um e-mail de recuperação válido.');

export const UsuarioPlataformaSchema = z
  .object({
    id: z.string().uuid(),
    nome: z.string(),
    email: z.string(),
    perfil: z.enum(PERFIS_PLATAFORMA),
    ativo: z.boolean(),
    permanente: z.boolean().optional(),
    data_nascimento: z.string().nullable().optional(),
    email_recuperacao: z.string().nullable().optional(),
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
    data_nascimento: DataNascimentoPlataformaSchema.nullable().optional(),
    email_recuperacao: EmailRecuperacaoPlataformaSchema.nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.email_recuperacao && v.email_recuperacao === v.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email_recuperacao'],
        message: 'O e-mail de recuperação deve ser diferente do e-mail de acesso.',
      });
    }
  });
export type CriarUsuarioPlataformaEntrada = z.output<typeof CriarUsuarioPlataformaEntradaSchema>;

export const EditarUsuarioPlataformaEntradaSchema = z
  .object({
    nome: NomePlataformaSchema.optional(),
    email: EmailPlataformaSchema.optional(),
    perfil: z.enum(PERFIS_PLATAFORMA_EDITAVEIS).optional(),
    data_nascimento: DataNascimentoPlataformaSchema.nullable().optional(),
    email_recuperacao: EmailRecuperacaoPlataformaSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.nome !== undefined ||
      v.email !== undefined ||
      v.perfil !== undefined ||
      v.data_nascimento !== undefined ||
      v.email_recuperacao !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar.',
    },
  )
  .superRefine((v, ctx) => {
    if (v.email_recuperacao && v.email && v.email_recuperacao === v.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email_recuperacao'],
        message: 'O e-mail de recuperação deve ser diferente do e-mail de acesso.',
      });
    }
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
