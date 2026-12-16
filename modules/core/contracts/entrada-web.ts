import { z } from 'zod';
import { LoginSenhaRequestSchema, SessaoWebRespostaSchema } from './auth';
import { SessaoPortalSchema } from './plataforma';

export const EntrarRequestSchema = LoginSenhaRequestSchema.pick({ email: true, senha: true })
  .extend({ app: z.literal('web').default('web') }).strict();

export const EntrarRespostaSchema = z.discriminatedUnion('destino', [
  z.object({ destino: z.literal('plataforma'), sessao: SessaoPortalSchema.refine(s => s.tipo === 'super_admin') }).strict(),
  z.object({ destino: z.literal('bko'), sessao: SessaoWebRespostaSchema, portal: SessaoPortalSchema.refine(s => s.tipo === 'admin_cliente').optional() }).strict(),
]);
export type EntrarResposta = z.infer<typeof EntrarRespostaSchema>;

export const TrocarSenhaPlataformaRespostaSchema = z
  .object({
    destino: z.literal('plataforma'),
    sessao: SessaoPortalSchema.refine((s) => s.tipo === 'super_admin'),
  })
  .strict();

export const TrocarSenhaWebRespostaSchema = z.union([SessaoWebRespostaSchema, TrocarSenhaPlataformaRespostaSchema]);
export type TrocarSenhaWebResposta = z.infer<typeof TrocarSenhaWebRespostaSchema>;
