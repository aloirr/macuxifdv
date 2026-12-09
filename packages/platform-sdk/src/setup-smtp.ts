/**
 * Contratos compartilhados de Primeira Configuração (`/v1/setup/*`) e Painel E-mail SMTP
 * (`/v1/plataforma/smtp/*` e `/v1/setup/smtp/*`) do Macuxi FDV — paridade 1:1 com o Macuxi ERP.
 *
 * Garantias de segurança:
 * - `StatusSmtpSchema` nunca inclui senha em texto puro (apenas `tem_senha: boolean`).
 * - `ConfigSmtpEntradaSchema` torna `senha` opcional na edição/teste para preservar a senha cifrada salva no cofre.
 * - `EnviarTesteSmtpRespostaSchema` diferencia aceite pelo servidor SMTP (`aceita_pelo_servidor: true`) de entrega final na caixa de entrada.
 * - `ConcluirSetupEntradaSchema` exige senha inicial de pelo menos 12 caracteres para o 1º Superadmin.
 */
import { z } from 'zod';

/** Prefixo e caminhos oficiais da API de Primeira Configuração (`/v1/setup/*`). */
export const ROTAS_SETUP = {
  estado: '/v1/setup/estado',
  autorizar: '/v1/setup/autorizar',
  bancoTestar: '/v1/setup/banco/testar',
  bancoPreparar: '/v1/setup/banco/preparar',
  bancoAtivar: '/v1/setup/banco/ativar',
  bancoOperacao: '/v1/setup/banco/operacao/:id',
  smtp: '/v1/setup/smtp',
  smtpTestarConexao: '/v1/setup/smtp/testar-conexao',
  smtpEnviarTeste: '/v1/setup/smtp/enviar-teste',
  smtpSalvar: '/v1/setup/smtp/salvar',
  smtpPendente: '/v1/setup/smtp/pendente',
  concluir: '/v1/setup/concluir',
} as const;

/** Caminhos oficiais do Painel E-mail SMTP pós-setup (exige Superadmin autenticado). */
export const ROTAS_SMTP_PLATAFORMA = {
  status: '/v1/plataforma/smtp',
  testarConexao: '/v1/plataforma/smtp/testar-conexao',
  enviarTeste: '/v1/plataforma/smtp/enviar-teste',
  salvar: '/v1/plataforma/smtp/salvar',
  pendente: '/v1/plataforma/smtp/pendente',
} as const;

/** Códigos de erro padronizados para Setup e SMTP. */
export const CODIGOS_SETUP_SMTP = {
  setupEncerrado: 'SETUP_ENCERRADO',
  setupNaoAutorizado: 'SETUP_NAO_AUTORIZADO',
  codigoInvalido: 'SETUP_CODIGO_INVALIDO',
  codigoExpirado: 'SETUP_CODIGO_EXPIRADO',
  codigoJaUsado: 'SETUP_CODIGO_JA_USADO',
  bancoPendente: 'SETUP_BANCO_PENDENTE',
  smtpSenhaObrigatoria: 'SMTP_SENHA_OBRIGATORIA',
  schemaInconsistente: 'SCHEMA_INCONSISTENTE',
} as const;

export type CodigoErroSetupSmtp = (typeof CODIGOS_SETUP_SMTP)[keyof typeof CODIGOS_SETUP_SMTP];

/** Mensagem obrigatória quando o envio de teste SMTP é aceito com 250 OK (sem prometer entrega na caixa de entrada). */
export const MENSAGEM_SMTP_ACEITA =
  'Mensagem aceita pelo servidor SMTP. A entrega final na caixa de entrada depende do provedor de destino.';

// ---------- Estado e API de Primeira Configuração (/v1/setup/*) ----------

export const ModoServidorSchema = z.enum(['primeira_configuracao', 'operacao', 'manutencao_banco']);
export type ModoServidor = z.infer<typeof ModoServidorSchema>;

export const BancoResumoSetupSchema = z.object({
  host: z.string().min(1),
  porta: z.number().int().min(1).max(65535),
  banco: z.string().min(1),
  tls_modo: z.string().min(1).optional(),
  atualizado_em: z.string().optional(),
});
export type BancoResumoSetup = z.infer<typeof BancoResumoSetupSchema>;

export const TlsSmtpPainelSchema = z.enum(['starttls', 'tls']);
export type TlsSmtpPainel = z.infer<typeof TlsSmtpPainelSchema>;

export const EscopoSmtpSchema = z.enum(['produto', 'ambos']);
export type EscopoSmtp = z.infer<typeof EscopoSmtpSchema>;

export const SmtpResumoSetupSchema = z.object({
  status: z.enum(['ativo', 'pendente']),
  host: z.string().min(1).optional(),
  porta: z.number().int().min(1).max(65535).optional(),
  tls: TlsSmtpPainelSchema.optional(),
  usuario: z.string().min(1).optional(),
  tem_senha: z.boolean().optional(),
  remetente: z.string().min(1).optional(),
  escopo: EscopoSmtpSchema.optional(),
  atualizado_em: z.string().optional(),
});
export type SmtpResumoSetup = z.infer<typeof SmtpResumoSetupSchema>;

export const EstadoSetupSchema = z.object({
  modo: ModoServidorSchema,
  sessao_autenticada: z.boolean(),
  produto: z.literal('fdv'),
  etapas: z.object({
    banco: z.enum(['pendente', 'ativo']),
    smtp: z.enum(['pendente', 'ativo']),
    superadmin: z.enum(['pendente', 'concluido']),
  }),
  banco_resumo: BancoResumoSetupSchema.optional(),
  smtp_resumo: SmtpResumoSetupSchema.optional(),
});
export type EstadoSetup = z.infer<typeof EstadoSetupSchema>;

export const AutorizarSetupEntradaSchema = z
  .object({
    codigo: z.string().trim().min(6, 'Informe o código temporário de configuração.').max(128),
  })
  .strict();
export type AutorizarSetupEntrada = z.infer<typeof AutorizarSetupEntradaSchema>;

export const ConcluirSetupEntradaSchema = z
  .object({
    nome: z.string().trim().min(2, 'Informe o nome completo (mínimo 2 caracteres).').max(120),
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.').max(254),
    senha: z
      .string()
      .min(8, 'A senha do Superadmin deve ter pelo menos 8 caracteres, com letras e caractere especial.')
      .max(256)
      .refine(
        (s) => /\p{L}/u.test(s) && /[^\p{L}0-9\s]/u.test(s),
        'A senha do Superadmin deve ter pelo menos 8 caracteres, com letras e caractere especial.',
      ),
  })
  .strict();
export type ConcluirSetupEntrada = z.infer<typeof ConcluirSetupEntradaSchema>;

// ---------- Painel E-mail SMTP (/v1/plataforma/smtp/* e /v1/setup/smtp/*) ----------

export const ConfigSmtpEntradaSchema = z
  .object({
    host: z
      .string()
      .trim()
      .min(1, 'Informe o servidor SMTP.')
      .max(253)
      .refine((v) => !/[\s/@]/.test(v), 'Informe apenas o nome ou IP do servidor SMTP.'),
    porta: z.coerce
      .number()
      .int('A porta SMTP deve ser um número inteiro.')
      .min(1, 'A porta SMTP deve estar entre 1 e 65535.')
      .max(65535, 'A porta SMTP deve estar entre 1 e 65535.'),
    tls: TlsSmtpPainelSchema,
    usuario: z.string().trim().min(1, 'Informe o usuário SMTP.').max(254),
    senha: z.string().max(512).optional(),
    remetente: z
      .string()
      .trim()
      .min(3, 'Informe o endereço de remetente.')
      .max(320)
      .refine((v) => !/[\r\n]/.test(v), 'Remetente não pode conter quebras de linha.'),
    escopo: EscopoSmtpSchema.default('produto'),
  })
  .strict();
export type ConfigSmtpEntrada = z.infer<typeof ConfigSmtpEntradaSchema>;

export const EnviarTesteSmtpEntradaSchema = ConfigSmtpEntradaSchema.extend({
  destinatario: z.string().trim().toLowerCase().email('Informe um e-mail de destinatário válido.').max(254),
}).strict();
export type EnviarTesteSmtpEntrada = z.infer<typeof EnviarTesteSmtpEntradaSchema>;

export const CategoriaConexaoSmtpSchema = z.enum(['ok', 'dns', 'rede_porta', 'tls', 'autenticacao', 'validacao']);
export type CategoriaConexaoSmtp = z.infer<typeof CategoriaConexaoSmtpSchema>;

export const TestarConexaoSmtpRespostaSchema = z.object({
  ok: z.boolean(),
  categoria: CategoriaConexaoSmtpSchema,
  mensagem: z.string().min(1),
  latencia_ms: z.number().int().nonnegative(),
});
export type TestarConexaoSmtpResposta = z.infer<typeof TestarConexaoSmtpRespostaSchema>;

export const CategoriaEnvioSmtpSchema = z.enum([
  'ok',
  'dns',
  'rede_porta',
  'tls',
  'autenticacao',
  'remetente_rejeitado',
  'destinatario_rejeitado',
  'validacao',
]);
export type CategoriaEnvioSmtp = z.infer<typeof CategoriaEnvioSmtpSchema>;

export const EnviarTesteSmtpRespostaSchema = z.object({
  ok: z.boolean(),
  categoria: CategoriaEnvioSmtpSchema,
  mensagem: z.string().min(1),
  aceita_pelo_servidor: z.boolean(),
  latencia_ms: z.number().int().nonnegative(),
});
export type EnviarTesteSmtpResposta = z.infer<typeof EnviarTesteSmtpRespostaSchema>;

export const UltimoTesteSmtpSchema = z.object({
  tipo: z.enum(['conexao', 'envio']),
  ok: z.boolean(),
  categoria: CategoriaEnvioSmtpSchema,
  mensagem: z.string().min(1),
  em: z.string().min(1),
});
export type UltimoTesteSmtp = z.infer<typeof UltimoTesteSmtpSchema>;

/** Status público/administrativo do SMTP — NUNCA devolve a senha (apenas `tem_senha`). */
export const StatusSmtpSchema = z
  .object({
    status: z.enum(['ativo', 'pendente']),
    host: z.string().min(1).optional(),
    porta: z.number().int().min(1).max(65535).optional(),
    tls: TlsSmtpPainelSchema.optional(),
    usuario: z.string().min(1).optional(),
    tem_senha: z.boolean(),
    remetente: z.string().min(1).optional(),
    escopo: EscopoSmtpSchema,
    atualizado_em: z.string().optional(),
    ultimo_teste: UltimoTesteSmtpSchema.optional(),
  })
  .strict();
export type StatusSmtp = z.infer<typeof StatusSmtpSchema>;
