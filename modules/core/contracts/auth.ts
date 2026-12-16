/**
 * Login real do Core (RF-CORE-01; T-0003 Fase 2; ADR 0078): só e-mail + senha (a empresa vem do usuário). Substitui o login fake
 * da Fase M (`LoginRequest { user_id }`, que segue no index só para o mock-api).
 *
 * - Rotas públicas (sem token): `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout`.
 * - Nenhum dado do tenant (nome, fuso) sai antes da senha validada; e-mail inexistente, senha errada ou empresa encerrada dão a MESMA
 *   resposta (401 `CREDENCIAIS_INVALIDAS`), para não revelar quais empresas e e-mails existem.
 * - O JWT de acesso (15 min) leva só `sub`, `tid`, `perfil`, `iat`, `exp`; licenças e módulos NUNCA vão no token
 *   (RN-CORE-01: calculados a cada requisição — use `GET /v1/me/modulos`).
 * - Refresh: opaco, rotativo (cada um vale uma vez), 30 dias; formato `<tenant_id>.<segredo>`.
 */
import { UFS_BRASIL } from '@macuxi/comum/endereco';
import {
  APPS_COM_LOGIN,
  CODIGO_PERFIL_FORA_DO_APP,
  CODIGO_SESSAO_INATIVA,
  CODIGO_SESSAO_TETO,
  ExpiracoesSessaoSchema,
  MENSAGEM_SESSAO_INATIVA,
  MENSAGEM_SESSAO_TETO,
  PERFIS,
} from '@macuxi/platform-sdk';
import { z } from 'zod';

export const PerfilSchema = z.enum(PERFIS);

export const ROTA_LOGIN = '/v1/auth/login';
export const ROTA_REFRESH = '/v1/auth/refresh';
export const ROTA_LOGOUT = '/v1/auth/logout';
/** T-0094 (ADR 0032): troca obrigatória ("Crie sua senha") e "Esqueci a senha"; públicas, sem token. */
export const ROTA_TROCAR_SENHA = '/v1/auth/senha/trocar';
export const ROTA_ESQUECI_SENHA = '/v1/auth/senha/esqueci';
export const ROTA_ESQUECI_SENHA_CONSULTAR = '/v1/auth/senha/esqueci/consultar';

/** Código da empresa = código da licença (migração 0068): sigla da UF + 4 dígitos, ex.: AM4821. Sem diferenciar maiúsculas (índice `lower(codigo)`). */
export const CODIGO_EMPRESA_TAMANHO = 6;
export const CODIGO_EMPRESA_REGEX = new RegExp(`^(${UFS_BRASIL.join('|')})[0-9]{4}$`, 'i');
/** Legado (APK até a v1.0.43 e BKO em cache): aceito e IGNORADO, sem validar o formato. A empresa vem do e-mail (ADR 0078, D4). Remoção: tarefa própria, no mínimo na v1.0.46. */
export const CodigoEmpresaLegadoSchema = z.string().max(40).optional();

export const LoginSenhaRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(3).max(254),
    senha: z.string().min(1).max(200),
    /** UUID gerado no aparelho (bloqueio remoto de aparelho, RF-CORE-01). Opcional no BKO. */
    dispositivo_id: z.string().uuid().optional(),
    dispositivo_nome: z.string().trim().max(80).optional(),
    /** RN-CORE-33: app que está pedindo o login. A API recusa (403 ) o perfil que não usa este app. Ausente = não confere (APK antigo). */
    app: z.enum(APPS_COM_LOGIN).optional(),
    codigo_empresa: CodigoEmpresaLegadoSchema,
  })
  .strict();
export type LoginSenhaRequest = z.infer<typeof LoginSenhaRequestSchema>;

/** Gestor imediato (superior direto, RN-CORE-04) para o Perfil do app; `null` = sem gestor; ausente = emissor antigo. */
export const GestorImediatoSchema = z.object({ id: z.string().uuid(), nome: z.string() }).strict();
export type GestorImediato = z.infer<typeof GestorImediatoSchema>;

/** T-0176, RN-CORE-39: `filial_cadastro_id` (nula = bloqueado), `filial_venda_ids` (inclui a de cadastro) e `sem_filial` (qualquer perfil; o app abre só a tela de bloqueio). Ausentes = emissor antigo. */
export const UsuarioSessaoSchema = z
  .object({ id: z.string().uuid(), nome: z.string(), nome_curto: z.string().nullable(), email: z.string(), perfil: PerfilSchema, filial_cadastro_id: z.string().uuid().nullable().optional(), filial_venda_ids: z.array(z.string().uuid()).optional(), sem_filial: z.boolean().optional(), gestor_imediato: GestorImediatoSchema.nullable().optional() })
  .strict();
export type UsuarioSessao = z.infer<typeof UsuarioSessaoSchema>;

/** Só devolvido DEPOIS de validar a senha. */
export const TenantSessaoSchema = z.object({ id: z.string().uuid(), codigo: z.string(), nome: z.string(), fuso: z.string() }).strict();

export const SessaoRespostaSchema = z
  .object({
    access_token: z.string().min(1),
    token_type: z.literal('Bearer'),
    /** Segundos até o acesso expirar. */
    expires_in: z.number().int().positive(),
    refresh_token: z.string().min(1),
    usuario: UsuarioSessaoSchema,
    tenant: TenantSessaoSchema,
    /** ADR 0079 D5 (aditivo; só no canal `web`, ausente no app): quando a sessão acaba sem uso e o teto de 12 h (ISO UTC). */
    expira_inatividade_em: ExpiracoesSessaoSchema.shape.expira_inatividade_em.optional(),
    expira_teto_em: ExpiracoesSessaoSchema.shape.expira_teto_em.optional(),
  })
  .strict();
export type SessaoResposta = z.infer<typeof SessaoRespostaSchema>;

/** BKO (T-0117, ADR 0038): em modo cookie o token de renovação viaja em cookie httpOnly, nunca no corpo. */
export const SessaoWebRespostaSchema = SessaoRespostaSchema.omit({ refresh_token: true });
export type SessaoWebResposta = z.infer<typeof SessaoWebRespostaSchema>;

export const RefreshRequestSchema = z.object({ refresh_token: z.string().min(10).max(200), dispositivo_id: z.string().uuid().optional() }).strict();
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

/** Refresh devolve novo par de tokens (o antigo deixa de valer). Sem dados do tenant: o app já os guardou no login. */
export const RefreshRespostaSchema = z
  .object({
    access_token: z.string().min(1),
    token_type: z.literal('Bearer'),
    expires_in: z.number().int().positive(),
    refresh_token: z.string().min(1),
    /** ADR 0079 D5 (aditivo, só no canal `web`; ausente no app). O `refresh` não conta como uso: as datas são as da sessão como estava. */
    expira_inatividade_em: ExpiracoesSessaoSchema.shape.expira_inatividade_em.optional(),
    expira_teto_em: ExpiracoesSessaoSchema.shape.expira_teto_em.optional(),
  })
  .strict();
export type RefreshResposta = z.infer<typeof RefreshRespostaSchema>;
export const RefreshWebRespostaSchema = RefreshRespostaSchema.omit({ refresh_token: true });
export type RefreshWebResposta = z.infer<typeof RefreshWebRespostaSchema>;

export const LogoutRequestSchema = z.object({ refresh_token: z.string().min(10).max(200).optional() }).strict();

export const CODIGOS_AUTH = {
  /** 401 — e-mail inexistente, senha errada ou empresa encerrada (mesma resposta e mesmo tempo). */
  credenciais: 'CREDENCIAIS_INVALIDAS',
  /** 423 — só depois de senha certa: usuário inativo, bloqueado pelo administrador ou bloqueio TEMPORÁRIO por tentativas (RN-CORE-01; este traz `detalhes.minutos_restantes` e não manda falar com o administrador). O aparelho bloqueado tem código próprio. */
  bloqueado: 'USUARIO_BLOQUEADO',
  /** 401 — refresh inválido, expirado, já usado (reuso derruba a família) ou revogado: entrar de novo. */
  sessao: 'SESSAO_INVALIDA',
  /** 429 — limite de falhas por IP + e-mail (`detalhes.retry_after_s`; também o limite do "Esqueci a senha"). */
  muitasTentativas: 'MUITAS_TENTATIVAS',
  /** 403 — só depois de senha certa (T-0094): a senha é temporária; sem sessão. Siga para "Crie sua senha" (POST /v1/auth/senha/trocar). */
  senhaATrocar: 'SENHA_A_TROCAR',
  /** 410 — só depois de senha certa: a senha temporária passou de 72 h. Use "Esqueci a senha" ou fale com o administrador. */
  senhaVencida: 'SENHA_TEMPORARIA_VENCIDA',
  /** 403 — só depois de senha certa (RN-CORE-33): o perfil não usa o app que pediu o login. A mensagem da API diz onde entrar. */
  perfilForaDoApp: CODIGO_PERFIL_FORA_DO_APP,
  /** 403 — só depois de senha certa (ADR 0078, D3): a empresa está suspensa; sem sessão e sem `ultimo_login_em`. */
  empresaSuspensa: 'EMPRESA_SUSPENSA',
  /** 401 (RN-CORE-82, ADR 0079): BKO sem uso por mais de 60 min; a família da sessão foi encerrada. Sem renovar: voltar ao Entrar. */
  sessaoInativa: CODIGO_SESSAO_INATIVA,
  /** 401 (RN-CORE-82, ADR 0079): BKO no teto de 12 h desde o login (no portal, 8 h; o mesmo código). Sem "Continuar". */
  sessaoTeto: CODIGO_SESSAO_TETO,
} as const;

export { MENSAGEM_SESSAO_INATIVA, MENSAGEM_SESSAO_TETO };

/** Rota "Continuar" do aviso "Sua sessão vai expirar" (BKO): conta como uso na hora e devolve as duas expirações. Pública no sentido do roteador: lê o Bearer do acesso. */
export const ROTA_CONTINUAR_SESSAO = '/v1/auth/continuar';
/** Resposta de `POST /v1/auth/continuar` (ADR 0079 D5). */
export const SessaoAtividadeSchema = ExpiracoesSessaoSchema.strict();
export type SessaoAtividade = z.infer<typeof SessaoAtividadeSchema>;

export const MENSAGEM_EMPRESA_SUSPENSA = 'Sua empresa está suspensa. Fale com o administrador da Macuxi.';

/** RN-CORE-01: bloqueio pelo administrador (ou usuário inativo): a ação é falar com o administrador. */
export const MENSAGEM_BLOQUEADO_ADMIN = 'Seu acesso está bloqueado. Fale com o administrador da sua empresa.';
/** `v` (em unidades de `divisor` por minuto) → "em 1 minuto" / "em 3 minutos" (mínimo 1); valor ausente ou inválido usa `padrao` minutos. */
export function textoEmMinutos(v: unknown, padrao: number, divisor: number): string {
  const n = typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.max(1, Math.ceil(v / divisor)) : padrao;
  return n === 1 ? 'em 1 minuto' : `em ${n} minutos`;
}
/** RN-CORE-01: 5 senhas erradas bloqueiam por 15 min; `minutos` vem de `detalhes.minutos_restantes` (sem ele, 15). */
export const mensagemBloqueioPorTentativas = (minutos?: unknown): string => `Muitas tentativas. Tente de novo ${textoEmMinutos(minutos, 15, 1)}.`;
/** Limite de falhas por IP (429): o tempo vem de `detalhes.retry_after_s` (segundos; sem ele, 5 min). */
export const mensagemMuitasTentativas = (retryAfterS?: unknown): string => `Muitas tentativas. Tente de novo ${textoEmMinutos(retryAfterS, 5, 60)}.`;
export const MENSAGEM_SESSAO = 'Sua sessão expirou. Entre de novo com o e-mail e a senha.';

export const MENSAGEM_CREDENCIAIS = 'E-mail ou senha inválidos.';

export const MENSAGEM_SENHA_VENCIDA = 'Esta senha temporária venceu. Peça outra em "Esqueci a senha" ou fale com o administrador da sua empresa.';
/** Só o APK antigo mostra esta frase (o app novo navega para "Crie sua senha" pelo código). */
export const MENSAGEM_SENHA_A_TROCAR = 'Você precisa criar uma senha nova. Atualize o app para continuar.';

/** `detalhes` do 403 SENHA_A_TROCAR (T-0094; RN-CORE-34). `expira_em` nulo = a senha não vence (master do admin inicial, P5). */
export const DetalhesSenhaATrocarSchema = z
  .object({
    motivo: z.enum(['primeiro_acesso', 'senha_temporaria']),
    expira_em: z.string().datetime().nullable(),
    email: z.string().optional(),
    destino: z.enum(['bko', 'plataforma']).optional(),
  })
  .strict();
export type DetalhesSenhaATrocar = z.infer<typeof DetalhesSenhaATrocarSchema>;

/**
 * "Crie sua senha" (T-0094; RN-CORE-32/34): a senha atual (a temporária) só existe na memória da tela. Responde SessaoResposta:
 * a pessoa entra direto, com todas as sessões antigas encerradas. Mesmos erros do login mais 422 RN-CORE-32 (detalhes.faltas) e
 * 422 RN-CORE-34 (repetiu a senha usada para entrar). Vale também como troca voluntária com a senha atual.
 */
export const TrocarSenhaRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(3).max(254),
    senha_atual: z.string().min(1).max(200),
    senha_nova: z.string().min(1).max(200),
    app: z.enum(APPS_COM_LOGIN).optional(),
    dispositivo_id: z.string().uuid().optional(),
    dispositivo_nome: z.string().trim().max(80).optional(),
    codigo_empresa: CodigoEmpresaLegadoSchema,
  })
  .strict();
export type TrocarSenhaRequest = z.infer<typeof TrocarSenhaRequestSchema>;

/** Passo 1 da recuperação unificada: consulta se a conta já tem e-mail de recuperação cadastrado (anti-enumeração). */
export const ConsultarEsqueciSenhaRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(3).max(254),
  })
  .strict();
export type ConsultarEsqueciSenhaRequest = z.infer<typeof ConsultarEsqueciSenhaRequestSchema>;

export const ConsultarEsqueciSenhaRespostaSchema = z
  .object({
    modo: z.enum(['confirmar_email', 'cadastrar_recuperacao']),
    email_mascarado: z.string().nullable().optional(),
    possui_data_nascimento: z.boolean().optional(),
  })
  .strict();
export type ConsultarEsqueciSenhaResposta = z.infer<typeof ConsultarEsqueciSenhaRespostaSchema>;

export const DataNascimentoIsoSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de nascimento inválida.')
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

/**
 * "Esqueci a senha" (T-0094 + recuperação unificada 0149):
 * - Fluxo novo (Cenário A): `{ email, email_recuperacao }`
 * - Fluxo novo (Cenário B): `{ email, data_nascimento, email_recuperacao }`
 * - Compatibilidade legada: `{ email }` sem os campos novos preserva o comportamento anterior para usuário de tenant.
 */
export const EsqueciSenhaRequestSchema = z
  .object({
    email: z.string().trim().toLowerCase().min(3).max(254),
    codigo_empresa: CodigoEmpresaLegadoSchema,
    email_recuperacao: z.string().trim().toLowerCase().min(3).max(180).optional(),
    data_nascimento: DataNascimentoIsoSchema.optional(),
  })
  .strict()
  .refine((v) => v.data_nascimento === undefined || v.email_recuperacao !== undefined, {
    message: 'Informe o e-mail pessoal de recuperação.',
    path: ['email_recuperacao'],
  });
export type EsqueciSenhaRequest = z.infer<typeof EsqueciSenhaRequestSchema>;

export const MENSAGEM_ESQUECI_SENHA = 'Se o e-mail estiver cadastrado, enviamos as instruções.';
