/**
 * Contratos do painel `/config › Banco de Dados` no Superadmin do Macuxi FDV (ADR 0091, paridade 1:1 com a ADR 0028 do Macuxi ERP).
 *
 * Puro TypeScript + Zod (roda na API, na web e no app). Regras cobertas:
 * - RN-BD-01: acesso exclusivo ao perfil Master (`superadmin`).
 * - RN-BD-05: validação estrita de destino (host/porta/banco/admin_usuario/volume_gib/ca_pem) e bloqueio SSRF/loopback/metadata.
 * - RN-BD-06: TLS obrigatório (`verify-full` com CA PEM; `require`/`no-verify` sem CA; nunca `disable`).
 * - RN-BD-07: PostgreSQL 16 + `CREATEDB`/`CREATEROLE` + extensão `vector >= 0.8`.
 * - RN-BD-08: amarração por `operacao_id` e hash SHA-256 canônico dos parâmetros (validade 30 min).
 * - RN-BD-13: zero vazamento de senhas, strings de conexão (`postgres://...`) ou chaves privadas (Regra 8).
 * - RN-BD-14 / RN-BD-15 / RN-BD-16: confirmação forte (senha + 2FA quando ativo), cópia assíncrona em 4 etapas com detecção de sobrescrita,
 *   trava pré-ativação, rollback automático ≤ 30 s e reversão para banco anterior.
 */
import { z } from 'zod';
import { sha256Hex } from './sha256';

/** Prefixo e caminhos oficiais das rotas de Banco de Dados na API do Macuxi FDV. */
export const ROTAS_BANCO_DADOS = {
  status: '/v1/plataforma/banco/status',
  testar: '/v1/plataforma/banco/testar',
  inspecionar: '/v1/plataforma/banco/inspecionar',
  preparar: '/v1/plataforma/banco/preparar',
  copiar: '/v1/plataforma/banco/copiar',
  operacao: '/v1/plataforma/banco/operacoes/:id',
  ativar: '/v1/plataforma/banco/ativar',
  reverter: '/v1/plataforma/banco/reverter',
} as const;

/** Códigos de erro padronizados das operações de Banco de Dados. */
export const CODIGOS_BANCO_DADOS = {
  perfilSemAcesso: 'PERFIL_SEM_ACESSO',
  reautenticacaoFalhou: 'REAUTENTICACAO_FALHOU',
  totpObrigatorio: 'TOTP_OBRIGATORIO',
  totpInvalido: 'TOTP_INVALIDO',
  preValidacaoObrigatoria: 'PRE_VALIDACAO_OBRIGATORIA',
  operacaoNaoEncontrada: 'OPERACAO_NAO_ENCONTRADA',
  operacaoExpirada: 'OPERACAO_EXPIRADA',
  operacaoDivergente: 'OPERACAO_DIVERGENTE',
  sobrescritaNaoConfirmada: 'SOBRESCRITA_NAO_CONFIRMADA',
  operacaoEmAndamento: 'OPERACAO_EM_ANDAMENTO',
  controladorIndisponivel: 'CONTROLADOR_INDISPONIVEL',
  rollbackExecutado: 'ROLLBACK_EXECUTADO',
  bancoAnteriorIndisponivel: 'BANCO_ANTERIOR_INDISPONIVEL',
  hostBloqueado: 'HOST_BLOQUEADO',
  tlsObrigatorio: 'TLS_OBRIGATORIO',
  pgVersaoIncompativel: 'PG_VERSAO_INCOMPATIVEL',
  vectorIndisponivel: 'VECTOR_INDISPONIVEL',
  privilegiosInsuficientes: 'PRIVILEGIOS_INSUFICIENTES',
  espacoInsuficiente: 'ESPACO_INSUFICIENTE',
  rateLimitExcedido: 'LIMITE_REQUISICOES',
} as const;

export type CodigoErroBancoDados = (typeof CODIGOS_BANCO_DADOS)[keyof typeof CODIGOS_BANCO_DADOS];

/** Papéis oficiais verificados no monitoramento do Macuxi FDV (RF-BD-04 / ADR 0024). */
export const PAPEIS_OFICIAIS_FDV = ['macuxi_app', 'macuxi_worker', 'macuxi_portal', 'macuxi_manutencao'] as const;
export type PapelOficialFdv = (typeof PAPEIS_OFICIAIS_FDV)[number];

/** Limites de validação (RN-BD-05). */
export const LIMITES_BANCO_DADOS = {
  portaMin: 1024,
  portaMax: 65535,
  portaPadrao: 5432,
  volumeGibMin: 5,
  volumeGibMax: 65536,
  caPemMaxBytes: 65_536,
  validadeOperacaoMin: 30,
  rollbackTimeoutSegundos: 30,
  maxTabelasMonitoramento: 15,
} as const;

const RE_IDENTIFICADOR_PG = /^[a-z_][a-z0-9_]{0,62}$/;
const RE_HOST_FQDN_OU_IPV4 = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const RE_IPV6 = /^[0-9a-fA-F:]+$/;
const RE_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const RE_TOTP = /^\d{6}$/;
const RE_CERT_PEM = /^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/;
const RE_CHAVE_PRIVADA = /-----\s*BEGIN\s+[A-Z0-9 ]*PRIVATE KEY\s*-----/i;

/**
 * Valida o host do banco destino contra SSRF, loopback, metadata cloud e caracteres inválidos (RN-BD-05).
 * Devolve `null` se válido, ou mensagem clara de recusa.
 */
export function validarHostBancoDestino(hostBruto: string): string | null {
  const host = hostBruto.trim();
  if (!host) return 'Informe o host ou IP privado do servidor PostgreSQL.';
  if (/\s|[/@?#\\]/.test(host)) return 'O host deve conter apenas IP ou nome DNS, sem protocolo, porta ou caminho.';
  const limpo = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    limpo === 'localhost' ||
    limpo.endsWith('.localhost') ||
    limpo === '::1' ||
    limpo === '0:0:0:0:0:0:0:1' ||
    limpo === '0.0.0.0' ||
    limpo === '::' ||
    limpo.startsWith('fe80:') ||
    limpo.startsWith('::ffff:127.') ||
    limpo.startsWith('::ffff:169.254.') ||
    limpo === 'metadata.google.internal' ||
    limpo === 'metadata'
  ) {
    return 'Endereço de loopback ou metadata de nuvem não é permitido como destino de banco.';
  }
  const m4 = RE_IPV4.exec(limpo);
  if (m4) {
    const octetos = [Number(m4[1]), Number(m4[2]), Number(m4[3]), Number(m4[4])];
    if (octetos.some((n) => n < 0 || n > 255)) return 'Endereço IPv4 inválido.';
    const [a, b] = octetos;
    if (a === 127 || a === 0) return 'Endereço de loopback ou indefinido não é permitido.';
    if (a === 169 && b === 254) return 'Endereço link-local / metadata cloud (169.254.0.0/16) não é permitido.';
    return null;
  }
  if (limpo.includes(':')) {
    if (!RE_IPV6.test(limpo) || limpo.length > 45) return 'Endereço IPv6 inválido.';
    return null;
  }
  if (!RE_HOST_FQDN_OU_IPV4.test(host) || host.includes('..')) {
    return 'Host DNS inválido.';
  }
  return null;
}

/**
 * Valida o certificado CA PEM opcional (RN-BD-05):
 * - apenas blocos `-----BEGIN CERTIFICATE-----`, máximo 64 KiB;
 * - recusa qualquer bloco de chave privada (`PRIVATE KEY`).
 */
export function validarCaPem(caBruto: string): string | null {
  const ca = caBruto.trim();
  if (!ca) return null;
  if (ca.length > LIMITES_BANCO_DADOS.caPemMaxBytes) {
    return 'O certificado CA PEM ultrapassa o limite de 64 KiB.';
  }
  if (RE_CHAVE_PRIVADA.test(ca)) {
    return 'Chave privada não é aceita neste campo. Informe apenas o certificado público da CA.';
  }
  if (!RE_CERT_PEM.test(ca)) {
    return 'Certificado CA inválido. Use o formato PEM (-----BEGIN CERTIFICATE----- ... -----END CERTIFICATE-----).';
  }
  return null;
}

/**
 * Redige qualquer segredo de banco em mensagens de erro ou texto técnico antes de responder ou auditar (RN-BD-13 / Regra 8).
 */
export function redigirSegredosBanco(texto: string, segredosExtras: readonly (string | undefined | null)[] = []): string {
  let saida = texto
    .replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, 'postgresql://[REDIGIDO]')
    .replace(/\b(PGPASSWORD|MACUXI_PG_[A-Z0-9_]*SENHA|admin_senha|senha_superadmin|password|passwd)\s*=\s*[^\s;,&'"]+/gi, '$1=[REDIGIDO]')
    .replace(/-----\s*BEGIN\s+[A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)\s*-----[\s\S]*?-----\s*END\s+[A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)\s*-----/gi, '[PEM_REDIGIDO]');
  for (const segredo of segredosExtras) {
    if (segredo && segredo.length >= 4) {
      saida = saida.split(segredo).join('[REDIGIDO]');
    }
  }
  return saida;
}

/** Destino de banco de dados (RN-BD-05). A senha e a CA nunca saem em resposta ou auditoria. */
export const DestinoBancoSchema = z
  .object({
    host: z
      .string()
      .trim()
      .min(1, 'Informe o host do servidor PostgreSQL.')
      .max(253)
      .superRefine((v, ctx) => {
        const erro = validarHostBancoDestino(v);
        if (erro) ctx.addIssue({ code: z.ZodIssueCode.custom, message: erro });
      }),
    porta: z.coerce
      .number()
      .int('A porta deve ser um número inteiro.')
      .min(LIMITES_BANCO_DADOS.portaMin, `A porta deve estar entre ${LIMITES_BANCO_DADOS.portaMin} e ${LIMITES_BANCO_DADOS.portaMax}.`)
      .max(LIMITES_BANCO_DADOS.portaMax, `A porta deve estar entre ${LIMITES_BANCO_DADOS.portaMin} e ${LIMITES_BANCO_DADOS.portaMax}.`)
      .default(LIMITES_BANCO_DADOS.portaPadrao),
    banco: z
      .string()
      .trim()
      .regex(RE_IDENTIFICADOR_PG, 'Nome do banco inválido: use letras minúsculas, números e sublinhado (iniciando por letra ou _).'),
    volume_gib: z.coerce
      .number()
      .int('O volume contratado deve ser um número inteiro em GiB.')
      .min(LIMITES_BANCO_DADOS.volumeGibMin, `O volume mínimo é ${LIMITES_BANCO_DADOS.volumeGibMin} GiB.`)
      .max(LIMITES_BANCO_DADOS.volumeGibMax, `O volume máximo é ${LIMITES_BANCO_DADOS.volumeGibMax} GiB.`)
      .default(50),
    admin_usuario: z
      .string()
      .trim()
      .regex(RE_IDENTIFICADOR_PG, 'Usuário admin inválido: use apenas identificador PostgreSQL (minúsculas, números e _).'),
    admin_senha: z.string().min(1, 'Informe a senha do usuário admin do PostgreSQL.').max(512),
    ca_pem: z
      .string()
      .max(LIMITES_BANCO_DADOS.caPemMaxBytes)
      .optional()
      .nullable()
      .superRefine((v, ctx) => {
        if (!v || !v.trim()) return;
        const erro = validarCaPem(v);
        if (erro) ctx.addIssue({ code: z.ZodIssueCode.custom, message: erro });
      }),
  })
  .strict();

export type DestinoBanco = z.infer<typeof DestinoBancoSchema>;

/** Resumo não-sensível do destino para auditoria e respostas (RN-BD-13). */
export interface DestinoBancoResumo {
  host: string;
  porta: number;
  banco: string;
  volume_gib: number;
  admin_usuario: string;
  tls_modo: 'verify-full' | 'require';
  ca_sha256: string | null;
}

export function resumirDestinoSeguro(destino: Pick<DestinoBanco, 'host' | 'porta' | 'banco' | 'volume_gib' | 'admin_usuario' | 'ca_pem'>): DestinoBancoResumo {
  const caLimpo = destino.ca_pem?.trim() || null;
  return {
    host: destino.host.trim().toLowerCase(),
    porta: destino.porta,
    banco: destino.banco.trim(),
    volume_gib: destino.volume_gib,
    admin_usuario: destino.admin_usuario.trim(),
    tls_modo: caLimpo ? 'verify-full' : 'require',
    ca_sha256: caLimpo ? sha256Hex(caLimpo) : null,
  };
}

/**
 * Hash SHA-256 canônico dos parâmetros do destino (RN-BD-08) para garantir que `preparar`, `copiar` e `ativar`
 * operem exatamente sobre os mesmos parâmetros validados em `testar`.
 */
export function calcularHashParametrosDestino(destino: Pick<DestinoBanco, 'host' | 'porta' | 'banco' | 'volume_gib' | 'admin_usuario' | 'ca_pem'>): string {
  const r = resumirDestinoSeguro(destino);
  return sha256Hex(JSON.stringify([r.host, r.porta, r.banco, r.volume_gib, r.admin_usuario, r.ca_sha256 ?? '']));
}

/** Confirmação forte de identidade do Master (RN-BD-14): senha obrigatória + TOTP (6 dígitos) quando ativo na conta. */
export const ConfirmacaoForteBancoSchema = z
  .object({
    senha_superadmin: z.string().min(1, 'Informe a senha atual da sua conta Master.').max(256),
    codigo_totp: z
      .string()
      .trim()
      .regex(RE_TOTP, 'O código 2FA deve ter exatamente 6 dígitos numéricos.')
      .optional()
      .nullable(),
  })
  .strict();

export type ConfirmacaoForteBanco = z.infer<typeof ConfirmacaoForteBancoSchema>;

// ---------- Monitoramento / Status (`GET /v1/plataforma/banco/status`) ----------

export const OrigemConfigBancoSchema = z.enum(['superadmin', 'secrets_github']);
export const TlsModoBancoSchema = z.enum(['verify-full', 'require', 'no-verify']);
export const SituacaoBackupTimerSchema = z.enum(['ok', 'atrasado', 'erro', 'desconhecido', 'inativo']);

export const MaiorTabelaBancoSchema = z.object({
  schema: z.string(),
  tabela: z.string(),
  tamanho_bytes: z.number().int().nonnegative(),
  linhas_estimadas: z.number().int().nonnegative(),
});

export const PapelBancoStatusSchema = z.object({
  nome: z.string(),
  ativo: z.boolean(),
  login: z.boolean(),
  superuser: z.boolean(),
  bypassrls: z.boolean(),
  createdb: z.boolean(),
  createrole: z.boolean(),
  membro_manutencao: z.boolean(),
  grants_tabela: z.number().int().nonnegative(),
  conforme: z.boolean(),
  motivo_desvio: z.string().nullable(),
});

export const UltimoBackupTimerSchema = z.object({
  timer_ativo: z.boolean(),
  ultimo_em_utc: z.string().nullable(),
  proximo_em_utc: z.string().nullable(),
  situacao: SituacaoBackupTimerSchema,
  detalhe: z.string().nullable(),
});

export const BancoAnteriorResumoSchema = z.object({
  host: z.string(),
  porta: z.number().int(),
  banco: z.string(),
  tls_modo: TlsModoBancoSchema,
  guardado_em_utc: z.string(),
});

export const UltimaViradaBancoSchema = z.object({
  tipo: z.enum(['ativar', 'reverter']),
  resultado: z.enum(['ok', 'rollback_executado', 'falhou']),
  host: z.string(),
  porta: z.number().int(),
  banco: z.string(),
  motivo: z.string().nullable(),
  concluida_em_utc: z.string(),
});

export type UltimaViradaBanco = z.infer<typeof UltimaViradaBancoSchema>;

export const StatusBancoRespostaSchema = z.object({
  conectado: z.boolean(),
  latencia_ms: z.number().int().nonnegative().nullable(),
  origem: OrigemConfigBancoSchema,
  controlador_disponivel: z.boolean(),
  servidor: z.object({
    host: z.string(),
    porta: z.number().int(),
    banco: z.string(),
    admin_usuario: z.string().min(1).optional(),
    versao_pg: z.string().nullable(),
    tls_ativo: z.boolean(),
    tls_modo: TlsModoBancoSchema,
    tls_versao: z.string().nullable(),
    vector_versao: z.string().nullable(),
  }),
  vector_versao: z.string().nullable(),
  recursos: z.object({
    uso_bytes: z.number().int().nonnegative(),
    volume_gib: z.number().int().positive().nullable(),
    uso_pct: z.number().min(0).max(100).nullable(),
    conexoes_ativas: z.number().int().nonnegative(),
    conexoes_totais: z.number().int().nonnegative(),
    conexoes_max: z.number().int().positive(),
  }),
  migracoes: z.object({
    ultima_migracao: z.string().nullable(),
    total_aplicadas: z.number().int().nonnegative(),
  }),
  rls_violacoes: z.number().int().nonnegative(),
  tabelas_protegidas_rls: z.number().int().nonnegative(),
  ultimo_backup_timer: UltimoBackupTimerSchema,
  maiores_tabelas: z.array(MaiorTabelaBancoSchema),
  papeis: z.array(PapelBancoStatusSchema),
  pode_reverter: z.boolean(),
  banco_anterior: BancoAnteriorResumoSchema.nullable(),
  totp_ativo_conta: z.boolean(),
  operacao_vm_em_andamento: z.boolean().optional(),
  ultima_virada: UltimaViradaBancoSchema.nullable().optional(),
  atualizado_em_utc: z.string(),
});

export type StatusBancoResposta = z.infer<typeof StatusBancoRespostaSchema>;
export type MaiorTabelaBanco = z.infer<typeof MaiorTabelaBancoSchema>;
export type PapelBancoStatus = z.infer<typeof PapelBancoStatusSchema>;

// ---------- Testar (`POST /v1/plataforma/banco/testar`) ----------

export const ModoPreparoBancoSchema = z.enum(['superadmin', 'completo', 'primeira_instalacao']);
export type ModoPreparoBanco = z.infer<typeof ModoPreparoBancoSchema>;

export const TestarBancoEntradaSchema = z
  .object({
    destino: DestinoBancoSchema,
    modo_preparo: ModoPreparoBancoSchema.default('completo'),
  })
  .strict();

export type TestarBancoEntrada = z.infer<typeof TestarBancoEntradaSchema>;

export const DiagnosticoTesteBancoSchema = z.object({
  versao_pg: z.string(),
  tls: z.boolean(),
  tls_verificado: z.boolean(),
  latencia_ms: z.number().int().nonnegative(),
  createdb: z.boolean(),
  createrole: z.boolean(),
  rota_dev: z.string().nullable(),
  banco_existe: z.boolean(),
  banco_tem_dados: z.boolean(),
  tabelas_existentes: z.number().int().nonnegative(),
  espaco_livre_bytes: z.number().int().nonnegative().nullable(),
  tamanho_atual_bytes: z.number().int().nonnegative().nullable(),
  vector_versao: z.string().nullable(),
  vector_aviso: z.string().nullable().optional(),
});

export const SituacaoBancoServidorSchema = z.enum([
  'preparado',
  'outro_sistema',
  'vazio',
  'com_dados',
  'incompleto',
  'historico_ilegivel',
]);
export type SituacaoBancoServidor = z.infer<typeof SituacaoBancoServidorSchema>;

export const ResumoBancoServidorSchema = z.object({
  nome: z.string(),
  tamanho_bytes: z.number().int().nonnegative(),
  tabelas_qtd: z.number().int().nonnegative(),
  ultima_migracao: z.string().nullable(),
  rls_violacoes: z.number().int().nonnegative().nullable(),
  situacao: SituacaoBancoServidorSchema,
});
export type ResumoBancoServidor = z.infer<typeof ResumoBancoServidorSchema>;

export const TestarBancoRespostaSchema = z.object({
  ok: z.literal(true),
  operacao_id: z.string().uuid(),
  expira_em_utc: z.string(),
  destino: z.object({
    host: z.string(),
    porta: z.number().int(),
    banco: z.string(),
    volume_gib: z.number().int(),
    tls_modo: z.enum(['verify-full', 'require']),
  }),
  diagnostico: DiagnosticoTesteBancoSchema,
  bancos_destino: z.array(ResumoBancoServidorSchema).optional(),
  bancos_origem: z.array(z.string()).optional(),
  tabelas: z.array(MaiorTabelaBancoSchema).optional(),
});

export type TestarBancoResposta = z.infer<typeof TestarBancoRespostaSchema>;

// ---------- Inspecionar (`POST /v1/plataforma/banco/inspecionar`) ----------

export const InspecionarBancoEntradaSchema = z
  .object({
    destino: DestinoBancoSchema,
  })
  .strict();

export type InspecionarBancoEntrada = z.infer<typeof InspecionarBancoEntradaSchema>;

export const InspecionarBancoRespostaSchema = z.object({
  ok: z.literal(true),
  banco_selecionado: z.string(),
  bancos_destino: z.array(ResumoBancoServidorSchema),
  bancos_origem: z.array(z.string()),
  tabelas: z.array(MaiorTabelaBancoSchema),
  atualizado_em_utc: z.string(),
});

export type InspecionarBancoResposta = z.infer<typeof InspecionarBancoRespostaSchema>;

// ---------- Preparar (`POST /v1/plataforma/banco/preparar`) ----------

export const PrepararBancoEntradaSchema = z
  .object({
    operacao_id: z.string().uuid('Identificador de operação inválido. Execute o teste de conexão primeiro.'),
    destino: DestinoBancoSchema,
    modo_preparo: ModoPreparoBancoSchema.default('superadmin'),
    confirmar_sobrescrita: z.boolean().optional().default(false),
    senha_superadmin: z.string().min(1).max(256).optional(),
    codigo_totp: z.string().trim().regex(RE_TOTP, 'O código 2FA deve ter exatamente 6 dígitos numéricos.').optional().nullable(),
  })
  .strict();

export type PrepararBancoEntrada = z.infer<typeof PrepararBancoEntradaSchema>;

export const PrepararBancoRespostaSchema = z.object({
  ok: z.literal(true),
  operacao_id: z.string().uuid(),
  preparo_ok: z.literal(true),
  resumo: z.object({
    banco_criado: z.boolean(),
    ultima_migracao: z.string().nullable(),
    papeis_ok: z.boolean(),
    rls_violacoes: z.number().int().nonnegative(),
    vector_versao: z.string().nullable(),
    vector_aviso: z.string().nullable().optional(),
    modo_preparo: ModoPreparoBancoSchema,
    tabelas_copiadas: z.number().int().nonnegative().nullable(),
    duracao_ms: z.number().int().nonnegative(),
  }),
});

export type PrepararBancoResposta = z.infer<typeof PrepararBancoRespostaSchema>;

// ---------- Copiar (`POST /v1/plataforma/banco/copiar` e `GET /v1/plataforma/banco/operacoes/:id`) ----------

export const StatusEtapaOperacaoSchema = z.enum(['pendente', 'em_andamento', 'concluida', 'falhou']);
export const StatusOperacaoBancoSchema = z.enum(['pendente', 'em_andamento', 'concluida', 'falhou']);
export const TipoOperacaoBancoSchema = z.enum(['copiar', 'preparar', 'ativar', 'reverter']);

export const CodigoEtapaCopiaSchema = z.enum([
  'validar_destino',
  'pausar_worker',
  'preparar_e_copiar',
  'conferencia_pos_copia',
]);

export const EtapaOperacaoBancoSchema = z.object({
  numero: z.number().int().min(1).max(4),
  codigo: CodigoEtapaCopiaSchema,
  titulo: z.string(),
  status: StatusEtapaOperacaoSchema,
  iniciada_em_utc: z.string().nullable(),
  concluida_em_utc: z.string().nullable(),
  detalhe: z.string().nullable(),
});

export const ConferenciaTabelaCopiaSchema = z.object({
  tabela: z.string(),
  origem: z.number().int().nonnegative(),
  destino: z.number().int().nonnegative(),
  igual: z.boolean(),
});

export const ConferenciaPosCopiaSchema = z.object({
  tabelas_conferidas: z.array(ConferenciaTabelaCopiaSchema),
  divergencias: z.number().int().nonnegative(),
  divergencias_por_tenant: z.number().int().nonnegative().optional(),
  tabelas_ausentes: z.array(z.string()).optional(),
  checksums_ok: z.boolean().optional(),
  grants_verificados: z.boolean().optional(),
  rls_isolamento_ok: z.boolean().optional(),
  ultima_migracao_origem: z.string().nullable(),
  ultima_migracao_destino: z.string().nullable(),
  migracoes_iguais: z.boolean(),
  papeis_ok: z.boolean(),
  rls_violacoes: z.number().int().nonnegative(),
  vector_versao: z.string().nullable(),
});

export const ProgressoOperacaoBancoSchema = z.object({
  operacao_id: z.string().uuid(),
  tipo: TipoOperacaoBancoSchema,
  status: StatusOperacaoBancoSchema,
  etapa_atual: z.number().int().min(0).max(4),
  progresso_pct: z.number().int().min(0).max(100),
  etapas: z.array(EtapaOperacaoBancoSchema),
  conferencia_pos_copia: ConferenciaPosCopiaSchema.nullable(),
  pronto_para_ativar: z.boolean(),
  worker_retomado: z.boolean(),
  erro_codigo: z.string().nullable(),
  erro_mensagem: z.string().nullable(),
  erro_worker: z.string().nullable().optional(),
  iniciada_em_utc: z.string(),
  atualizada_em_utc: z.string(),
  concluida_em_utc: z.string().nullable(),
});

export type EtapaOperacaoBanco = z.infer<typeof EtapaOperacaoBancoSchema>;
export type ConferenciaPosCopia = z.infer<typeof ConferenciaPosCopiaSchema>;
export type ProgressoOperacaoBanco = z.infer<typeof ProgressoOperacaoBancoSchema>;

export const CopiarBancoEntradaSchema = z
  .object({
    operacao_id: z.string().uuid('Execute o teste de conexão antes de copiar o banco.').optional(),
    destino: DestinoBancoSchema,
    banco_origem: z
      .string()
      .trim()
      .regex(RE_IDENTIFICADOR_PG, 'Nome do banco de origem inválido: use letras minúsculas, números e sublinhado (iniciando por letra ou _).')
      .optional(),
    confirmar_sobrescrita: z.boolean().optional().default(false),
    senha_superadmin: z.string().min(1, 'Informe a senha atual da sua conta Master.').max(256),
    codigo_totp: z.string().trim().regex(RE_TOTP, 'O código 2FA deve ter exatamente 6 dígitos numéricos.').optional().nullable(),
  })
  .strict();

export type CopiarBancoEntrada = z.infer<typeof CopiarBancoEntradaSchema>;

export const CopiarBancoRespostaSchema = z.object({
  ok: z.literal(true),
  operacao_id: z.string().uuid(),
  operacao: ProgressoOperacaoBancoSchema,
});

export type CopiarBancoResposta = z.infer<typeof CopiarBancoRespostaSchema>;

// ---------- Ativar (`POST /v1/plataforma/banco/ativar`) ----------

export const AtivarBancoEntradaSchema = z
  .object({
    operacao_id: z.string().uuid('Execute o teste ou a cópia do banco antes de ativar.'),
    destino: DestinoBancoSchema,
    senha_superadmin: z.string().min(1, 'Informe a senha atual da sua conta Master.').max(256),
    codigo_totp: z.string().trim().regex(RE_TOTP, 'O código 2FA deve ter exatamente 6 dígitos numéricos.').optional().nullable(),
  })
  .strict();

export type AtivarBancoEntrada = z.infer<typeof AtivarBancoEntradaSchema>;

export const AtivarBancoRespostaSchema = z.object({
  ok: z.literal(true),
  ativado_em_utc: z.string(),
  rollback_executado: z.literal(false),
  versao_saude: z.string().nullable(),
  host: z.string(),
  porta: z.number().int(),
  banco: z.string(),
  tls_modo: z.enum(['verify-full', 'require']),
});

export type AtivarBancoResposta = z.infer<typeof AtivarBancoRespostaSchema>;

// ---------- Reverter (`POST /v1/plataforma/banco/reverter`) ----------

export const ReverterBancoEntradaSchema = z
  .object({
    senha_superadmin: z.string().min(1, 'Informe a senha atual da sua conta Master.').max(256),
    codigo_totp: z.string().trim().regex(RE_TOTP, 'O código 2FA deve ter exatamente 6 dígitos numéricos.').optional().nullable(),
    motivo: z.string().trim().max(300).optional(),
  })
  .strict();

export type ReverterBancoEntrada = z.infer<typeof ReverterBancoEntradaSchema>;

export const ReverterBancoRespostaSchema = z.object({
  ok: z.literal(true),
  revertido_em_utc: z.string(),
  host: z.string(),
  porta: z.number().int(),
  banco: z.string(),
  tls_modo: TlsModoBancoSchema,
  versao_saude: z.string().nullable(),
});

export type ReverterBancoResposta = z.infer<typeof ReverterBancoRespostaSchema>;
