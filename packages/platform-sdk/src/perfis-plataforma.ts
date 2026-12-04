/**
 * Contratos de Perfis da plataforma (P1, P1P2-SIM aprovado 03/12/2026; prints 01..03, 07):
 * - 3 perfis fixos do time Macuxi (`superadmin` = Master, `administrador` = Administrador, `consulta_equipe` = Analista);
 * - matriz de 6 assuntos × 4 verbos editável pelo Master (mais a linha "Perfis [Só o Master]" na tela);
 * - trava D3 no Analista: `usuarios_plataforma.{criar,editar,inativar}` sempre fixos em falso;
 * - rotas `/v1/plataforma/perfis` (GET) e `/v1/plataforma/perfis/:perfil` (PUT), backed por 0122.
 */
import { z } from 'zod';

export const ROTA_PORTAL_PERFIS = '/v1/plataforma/perfis';

export const PERFIS_PLATAFORMA = ['superadmin', 'administrador', 'consulta_equipe'] as const;
export type PerfilPlataforma = (typeof PERFIS_PLATAFORMA)[number];

export const PERFIS_PLATAFORMA_EDITAVEIS = ['administrador', 'consulta_equipe'] as const;
export type PerfilPlataformaEditavel = (typeof PERFIS_PLATAFORMA_EDITAVEIS)[number];

export const ROTULO_PERFIL_PLATAFORMA: Readonly<Record<PerfilPlataforma, string>> = {
  superadmin: 'Master',
  administrador: 'Administrador',
  consulta_equipe: 'Analista',
};

export const RESUMO_PERFIL_PLATAFORMA: Readonly<Record<PerfilPlataforma, string>> = {
  superadmin: 'Tudo, sempre',
  administrador: 'Gere a plataforma, menos perfis',
  consulta_equipe: 'Consulta; cuida dos usuários dos clientes',
};

export const ASSUNTOS_PLATAFORMA = [
  'auditoria',
  'empresas',
  'integracao',
  'notificacoes',
  'usuarios_plataforma',
  'usuarios_clientes',
] as const;
export type AssuntoPlataforma = (typeof ASSUNTOS_PLATAFORMA)[number];

export const VERBOS_PLATAFORMA = ['ver', 'criar', 'editar', 'inativar'] as const;
export type VerboPlataforma = (typeof VERBOS_PLATAFORMA)[number];

export const ROTULO_ASSUNTO_PLATAFORMA: Readonly<Record<AssuntoPlataforma, string>> = {
  auditoria: 'Auditoria',
  empresas: 'Empresas',
  integracao: 'Integração',
  notificacoes: 'Notificações',
  usuarios_plataforma: 'Usuários da plataforma',
  usuarios_clientes: 'Usuários dos clientes',
};

export const ROTULO_VERBO_PLATAFORMA: Readonly<Record<VerboPlataforma, string>> = {
  ver: 'Ver',
  criar: 'Criar',
  editar: 'Editar',
  inativar: 'Inativar',
};

/** Verbos que não se aplicam a certos assuntos (exibidos como "—" na matriz, prints 02 e 07). */
export const VERBOS_NAO_APLICAVEIS_PLATAFORMA: Readonly<Partial<Record<AssuntoPlataforma, readonly VerboPlataforma[]>>> = {
  auditoria: ['criar', 'editar', 'inativar'],
  integracao: ['criar', 'inativar'],
  notificacoes: ['inativar'],
};

export function verboPlataformaSeAplica(assunto: AssuntoPlataforma, verbo: VerboPlataforma): boolean {
  const nao = VERBOS_NAO_APLICAVEIS_PLATAFORMA[assunto];
  return !nao || !nao.includes(verbo);
}

export const VerbosPlataformaSchema = z
  .object({
    ver: z.boolean(),
    criar: z.boolean(),
    editar: z.boolean(),
    inativar: z.boolean(),
  })
  .strict();
export type VerbosPlataforma = z.output<typeof VerbosPlataformaSchema>;

export const MatrizPerfisPlataformaSchema = z
  .object({
    auditoria: VerbosPlataformaSchema,
    empresas: VerbosPlataformaSchema,
    integracao: VerbosPlataformaSchema,
    notificacoes: VerbosPlataformaSchema,
    usuarios_plataforma: VerbosPlataformaSchema,
    usuarios_clientes: VerbosPlataformaSchema,
  })
  .strict();
export type MatrizPerfisPlataforma = z.output<typeof MatrizPerfisPlataformaSchema>;

export const PerfilPlataformaSessaoSchema = z
  .object({
    perfil: z.enum(PERFIS_PLATAFORMA),
    matriz: MatrizPerfisPlataformaSchema,
  })
  .strict();
export type PerfilPlataformaSessao = z.output<typeof PerfilPlataformaSessaoSchema>;

export const PerfilPlataformaEditavelItemSchema = z
  .object({
    perfil: z.enum(PERFIS_PLATAFORMA_EDITAVEIS),
    permissoes: MatrizPerfisPlataformaSchema,
    travados: z.array(z.string()),
  })
  .strict();
export type PerfilPlataformaEditavelItem = z.output<typeof PerfilPlataformaEditavelItemSchema>;

export const ContagensPerfisPlataformaSchema = z
  .object({
    superadmin: z.number().int().nonnegative(),
    administrador: z.number().int().nonnegative(),
    consulta_equipe: z.number().int().nonnegative(),
  })
  .strict();

export const ListaPerfisPlataformaSchema = z
  .object({
    contagens: ContagensPerfisPlataformaSchema,
    perfis: z.array(PerfilPlataformaEditavelItemSchema),
  })
  .strict();
export type ListaPerfisPlataforma = z.output<typeof ListaPerfisPlataformaSchema>;

const VerbosParciaisSchema = z
  .object({
    ver: z.boolean().optional(),
    criar: z.boolean().optional(),
    editar: z.boolean().optional(),
    inativar: z.boolean().optional(),
  })
  .strict();

export const EditarPerfilPlataformaEntradaSchema = z
  .object({
    permissoes: z
      .object({
        auditoria: VerbosParciaisSchema.optional(),
        empresas: VerbosParciaisSchema.optional(),
        integracao: VerbosParciaisSchema.optional(),
        notificacoes: VerbosParciaisSchema.optional(),
        usuarios_plataforma: VerbosParciaisSchema.optional(),
        usuarios_clientes: VerbosParciaisSchema.optional(),
      })
      .strict(),
  })
  .strict();
export type EditarPerfilPlataformaEntrada = z.output<typeof EditarPerfilPlataformaEntradaSchema>;

export const EditarPerfilPlataformaRespostaSchema = z
  .object({
    perfil: z.enum(PERFIS_PLATAFORMA_EDITAVEIS),
    permissoes: MatrizPerfisPlataformaSchema,
  })
  .strict();
export type EditarPerfilPlataformaResposta = z.output<typeof EditarPerfilPlataformaRespostaSchema>;
