/**
 * Acesso a dados do portal (T-0093; ADR 0031; desenho docs/desenho/T-0093.md §3 e §4). Interface + implementação SQL pelas
 * funções `plataforma.sa_*` da migração 0039 (SECURITY DEFINER, EXECUTE só ao papel `macuxi_portal`; as tabelas não têm
 * política para ele: 0 linhas direto). Cada chamada é uma transação curta (`semTenant`); a atomicidade (contagem de falhas,
 * troca de empresa) é das funções. Nada daqui entra em log: e-mail, hash.
 */
import type { AcessoBanco, UsuarioDoPortal } from '@macuxi/platform-sdk';

/** Conta achada para o e-mail (`sa_contas_para_login`): super-admin ativo ou `admin` ativo de empresa ativa. */
export interface ContaParaLogin {
  tipo: 'super_admin' | 'admin_cliente';
  /** `super_admin.id` ou `core.usuario.id` da empresa. */
  conta_id: string;
  tenant_id: string | null;
  tenant_codigo: string | null;
  tenant_nome: string | null;
  senha_hash: string;
  /** T-0094 (0040): a conta do admin ainda tem senha temporária; o hash temporário do "Esqueci" nunca chega aqui. */
  trocar_senha?: boolean;
  senha_expira_em?: Date | null;
  sessao_versao?: number;
}

export interface EstadoTentativa {
  falhas: number;
  bloqueado_ate: Date | null;
}

export interface SessaoViva {
  tipo: 'super_admin' | 'admin_cliente';
  super_admin_id: string | null;
  /** Empresa atual (admin do cliente); `null` = ainda não escolheu. */
  tenant_id: string | null;
  usuario_id: string | null;
  /** Teto da sessão (8 h). */
  expira_em: Date;
  /** ADR 0079 D4 (0113): início da sessão e último uso; a inatividade (60 min) e o teto (8 h) contam daqui. */
  criada_em: Date;
  ultimo_uso_em: Date;
  /** RN-CORE-39 (ADR 0056): `filial_cadastro_id is null` do admin da empresa atual; lido pelo banco na própria `sa_sessao_valida`. Ausente = não informado. */
  sem_filial?: boolean;
}

export interface EmpresaDaSessao {
  id: string;
  codigo: string;
  nome: string;
}

/** Entrada de `sa_abrir_sessao_portal(p jsonb)`: super-admin OU a lista das empresas em que a senha conferiu. */
export type EntradaAbrirSessao =
  | { tipo: 'super_admin'; super_admin_id: string }
  | { tipo: 'admin_cliente'; empresas: { tenant_id: string; usuario_id: string; sessao_versao?: number }[] };

export interface LinhaAuditoriaAuth {
  super_admin_id: string | null;
  sessao_id: string | null;
  ator_tipo: 'super_admin' | 'admin_cliente' | null;
  usuario_id: string | null;
  acao: string;
  metodo: string;
  rota: string;
  status: number;
  request_id: string;
  ip_prefixo: string | null;
  /** Só contagens e códigos de motivo; nunca e-mail, senha, token ou hash. */
  detalhes?: Record<string, string | number | boolean | null>;
}

export interface RepositorioSuperAdmin {
  /** `sa_tentativa_estado(chave)`: chave sem registro = 0 falhas, sem bloqueio. */
  tentativaEstado(chave: string): Promise<EstadoTentativa>;
  /** `sa_tentativa_falha(chave)`: bloqueio vivo não conta nem estende; a 5ª falha seguida bloqueia 15 min. */
  tentativaFalha(chave: string): Promise<EstadoTentativa>;
  tentativaSucesso(chave: string): Promise<void>;
  /** Até 20 contas, admin ordenado pelo nome da empresa; grava `sa.login.consulta` (contagem, sem e-mail) pelo próprio banco. */
  contasParaLogin(email: string): Promise<ContaParaLogin[]>;
  /** Reconfere cada conta no banco; `null` se nenhuma continua qualificada. Com uma empresa só, ela já fica escolhida. */
  abrirSessao(entrada: EntradaAbrirSessao): Promise<{ sessao_id: string; expira_em: Date } | null>;
  /** Só `admin_cliente`, só tenant da lista da sessão, reconferindo admin ativo e empresa ativa; `null` = recusado. */
  escolherEmpresa(sid: string, tenantId: string): Promise<{ tenant_id: string; usuario_id: string; codigo: string; nome: string } | null>;
  /** `null`: inexistente, revogada, vencida, ou (admin do cliente) deixou de ser admin ativo / a empresa saiu de ativo. */
  sessaoValida(sid: string): Promise<SessaoViva | null>;
  /** ADR 0079 D4 (0113): `sa_marcar_uso_portal(sid)` grava o último uso agora e devolve o valor gravado; erro SQL 28000 = sessão inválida. */
  marcarUso(sid: string): Promise<Date>;
  /** Super-admin: todas as empresas; admin do cliente: só as da sessão. */
  listarEmpresas(sid: string): Promise<EmpresaDaSessao[]>;
  revogarSessao(sid: string): Promise<void>;
  /** `sa_quem_sou(sid)` (0102): nome, perfil e cargo para o topo do portal; `null` = 0 linhas (admin sem empresa escolhida). Nunca vai a log. */
  quemSou(sid: string): Promise<UsuarioDoPortal | null>;
  /** `sa_reautenticar(sid)` (0072): conta e hash do super-admin da sessão; `null` = conta inativa. Só super-admin (admin do cliente = erro 42501). */
  reautenticar(sid: string): Promise<{ super_admin_id: string; email: string; senha_hash: string } | null>;
  /** `sa_gravar_senha_super_admin` (0102): grava só se o hash ainda é o atual; `false` = mudou no meio (409). Revoga todas as sessões dele. */
  gravarSenhaSuperAdmin(sid: string, hashAtual: string, hashNovo: string): Promise<boolean>;
  /** `sa_reautenticar_admin(sid)` (0103): conta, hash e bloqueio (RN-CORE-01) do admin do cliente com empresa escolhida; `null` = conta inativa. Erro SQL 28000 = sessão inválida, 42501 = não é admin com empresa. */
  reautenticarAdmin(sid: string): Promise<ContaAdminReautenticada | null>;
  /** `sa_falha_senha_admin(sid)` (0103): conta a falha na conta (mesmo contador do login); bloqueio vivo não conta nem estende. */
  falhaSenhaAdmin(sid: string): Promise<EstadoTentativa>;
  /** `sa_gravar_senha_admin` (0103): grava só se o hash ainda é o atual; `false` = mudou no meio (409). Revoga as sessões dele. */
  gravarSenhaAdmin(sid: string, hashAtual: string, hashNovo: string): Promise<boolean>;
  /** 0149: consulta estado de recuperação do super_admin (`sa_recuperacao_consultar`). */
  recuperacaoConsultar?(email: string): Promise<ContaSuperAdminRecuperacao | null>;
  /** 0149: emite senha temporária de 72h e opcionalmente grava e-mail de recuperação (`sa_recuperacao_emitir_temporaria`). */
  recuperacaoEmitirTemporaria?(id: string, senhaHash: string, expiraEm: Date, emailRecuperacao: string | null): Promise<boolean>;
  /** 0149: contabiliza falha na validação de recuperação (5 falhas = 15 min) (`sa_recuperacao_registrar_falha`). */
  recuperacaoRegistrarFalha?(id: string): Promise<EstadoTentativa>;
  /** 0149: lê hash temporário e flags de troca do super_admin (`sa_super_admin_temporaria_para_login`). */
  superAdminTemporariaParaLogin?(email: string): Promise<SuperAdminTemporariaLogin | null>;
  /** 0149: consome temporária e grava nova senha do super_admin revogando sessões (`sa_consumir_temporaria_e_trocar_senha`). */
  consumirTemporariaETrocarSenha?(id: string, novaSenhaHash: string): Promise<boolean>;
  auditar(linha: LinhaAuditoriaAuth): Promise<void>;
}

export interface ContaSuperAdminRecuperacao {
  id: string;
  nome: string;
  email: string;
  ativo: boolean;
  data_nascimento: string | null;
  email_recuperacao: string | null;
  recuperacao_falhas: number;
  recuperacao_bloqueado_ate: Date | null;
  senha_temporaria_criada_em: Date | null;
  permanente: boolean;
}

export interface SuperAdminTemporariaLogin {
  conta_id: string;
  senha_temporaria_hash: string | null;
  senha_temporaria_expira_em: Date | null;
  trocar_senha: boolean;
  senha_expira_em: Date | null;
}

export interface ContaAdminReautenticada {
  tenant_id: string;
  usuario_id: string;
  email: string;
  senha_hash: string;
  falhas: number;
  bloqueado_ate: Date | null;
}

export type FabricaSuperAdmin = (banco: Pick<AcessoBanco, 'semTenant'>) => RepositorioSuperAdmin;

const dt = (v: unknown): Date | null => (v === null || v === undefined ? null : new Date(v as string));

export const fabricaSuperAdminSql: FabricaSuperAdmin = (banco) => {
  const um = async <T>(sql: string, params: unknown[] = []): Promise<T | undefined> =>
    banco.semTenant(async (db) => (await db.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]?.r);
  /** Funções que devolvem `table (...)`. */
  const linhasDe = async <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
    banco.semTenant(async (db) => (await db.query<T & Record<string, unknown>>(`select * from ${sql}`, params)).rows as T[]);
  const estado = (r: { falhas?: unknown; bloqueado_ate?: unknown } | undefined): EstadoTentativa => ({ falhas: Number(r?.falhas ?? 0), bloqueado_ate: dt(r?.bloqueado_ate) });
  return {
    async tentativaEstado(chave) {
      return estado((await linhasDe<{ falhas: number; bloqueado_ate: string | null }>('plataforma.sa_tentativa_estado($1)', [chave]))[0]);
    },
    async tentativaFalha(chave) {
      return estado((await linhasDe<{ falhas: number; bloqueado_ate: string | null }>('plataforma.sa_tentativa_falha($1)', [chave]))[0]);
    },
    async tentativaSucesso(chave) {
      await um('plataforma.sa_tentativa_sucesso($1)', [chave]);
    },
    async contasParaLogin(email) {
      const linhas = await linhasDe<Record<string, unknown>>('plataforma.sa_contas_para_login($1)', [email]);
      return linhas.map((r) => ({
        tipo: r.tipo === 'super_admin' ? 'super_admin' : 'admin_cliente',
        conta_id: String(r.conta_id),
        tenant_id: r.tenant_id ? String(r.tenant_id) : null,
        tenant_codigo: r.tenant_codigo ? String(r.tenant_codigo) : null,
        tenant_nome: r.tenant_nome ? String(r.tenant_nome) : null,
        senha_hash: String(r.senha_hash),
        trocar_senha: r.trocar_senha === true,
        senha_expira_em: dt(r.senha_expira_em),
        sessao_versao: Number(r.sessao_versao ?? 0),
      }));
    },
    async abrirSessao(entrada) {
      const r = (await linhasDe<{ sessao_id: string; expira_em: string }>('plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify(entrada)]))[0];
      return r ? { sessao_id: r.sessao_id, expira_em: new Date(r.expira_em) } : null;
    },
    async escolherEmpresa(sid, tenantId) {
      const r = (await linhasDe<{ tenant_id: string; usuario_id: string; codigo: string; nome: string }>('plataforma.sa_escolher_empresa($1, $2)', [sid, tenantId]))[0];
      return r ? { tenant_id: r.tenant_id, usuario_id: r.usuario_id, codigo: r.codigo, nome: r.nome } : null;
    },
    async sessaoValida(sid) {
      const r = (await linhasDe<Record<string, unknown>>('plataforma.sa_sessao_valida($1)', [sid]))[0];
      return r
        ? {
            tipo: r.tipo === 'super_admin' ? 'super_admin' : 'admin_cliente',
            super_admin_id: r.super_admin_id ? String(r.super_admin_id) : null,
            tenant_id: r.tenant_id ? String(r.tenant_id) : null,
            usuario_id: r.usuario_id ? String(r.usuario_id) : null,
            expira_em: new Date(r.expira_em as string),
            criada_em: new Date(r.criada_em as string),
            ultimo_uso_em: new Date(r.ultimo_uso_em as string),
            sem_filial: r.sem_filial === true,
          }
        : null;
    },
    async marcarUso(sid) {
      const r = await um<string | Date>('plataforma.sa_marcar_uso_portal($1)', [sid]);
      return new Date(r as string);
    },
    async listarEmpresas(sid) {
      const r = await um<{ itens?: { id: string; codigo: string; razao_social: string }[] }>('plataforma.sa_listar_tenants($1)', [sid]);
      // a função devolve ListaEmpresasSchema: o nome da empresa é `razao_social` (R-20261107-165858)
      return (r?.itens ?? []).map((e) => ({ id: e.id, codigo: e.codigo, nome: e.razao_social }));
    },
    async revogarSessao(sid) {
      await um('plataforma.sa_revogar($1)', [sid]);
    },
    async quemSou(sid) {
      const r = (await linhasDe<{ nome: string | null; perfil: string | null; cargo: string | null }>('plataforma.sa_quem_sou($1)', [sid]))[0];
      return r?.nome ? { nome: r.nome, perfil: r.perfil ?? null, cargo: r.cargo ?? null } : null;
    },
    async reautenticar(sid) {
      const r = (await linhasDe<{ super_admin_id: string; email: string; senha_hash: string }>('plataforma.sa_reautenticar($1)', [sid]))[0];
      return r ? { super_admin_id: String(r.super_admin_id), email: String(r.email), senha_hash: String(r.senha_hash) } : null;
    },
    async gravarSenhaSuperAdmin(sid, hashAtual, hashNovo) {
      return (await um<boolean>('plataforma.sa_gravar_senha_super_admin($1, $2, $3)', [sid, hashAtual, hashNovo])) === true;
    },
    async reautenticarAdmin(sid) {
      const r = (await linhasDe<Record<string, unknown>>('plataforma.sa_reautenticar_admin($1)', [sid]))[0];
      return r
        ? { tenant_id: String(r.tenant_id), usuario_id: String(r.usuario_id), email: String(r.email), senha_hash: String(r.senha_hash), falhas: Number(r.falhas ?? 0), bloqueado_ate: dt(r.bloqueado_ate) }
        : null;
    },
    async falhaSenhaAdmin(sid) {
      return estado((await linhasDe<{ falhas: number; bloqueado_ate: string | null }>('plataforma.sa_falha_senha_admin($1)', [sid]))[0]);
    },
    async gravarSenhaAdmin(sid, hashAtual, hashNovo) {
      return (await um<boolean>('plataforma.sa_gravar_senha_admin($1, $2, $3)', [sid, hashAtual, hashNovo])) === true;
    },
    async recuperacaoConsultar(email) {
      const r = (await linhasDe<Record<string, unknown>>('plataforma.sa_recuperacao_consultar($1)', [email]))[0];
      if (!r) return null;
      const nasc = r.data_nascimento;
      const dataNascimento =
        typeof nasc === 'string' && nasc.trim() !== ''
          ? nasc.trim().slice(0, 10)
          : null;
      return {
        id: String(r.id),
        nome: String(r.nome),
        email: String(r.email),
        ativo: Boolean(r.ativo),
        data_nascimento: dataNascimento,
        email_recuperacao: r.email_recuperacao ? String(r.email_recuperacao) : null,
        recuperacao_falhas: Number(r.recuperacao_falhas ?? 0),
        recuperacao_bloqueado_ate: dt(r.recuperacao_bloqueado_ate),
        senha_temporaria_criada_em: dt(r.senha_temporaria_criada_em),
        permanente: Boolean(r.permanente),
      };
    },
    async recuperacaoEmitirTemporaria(id, senhaHash, expiraEm, emailRecuperacao) {
      return (await um<boolean>('plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4)', [id, senhaHash, expiraEm, emailRecuperacao])) === true;
    },
    async recuperacaoRegistrarFalha(id) {
      return estado((await linhasDe<{ falhas: number; bloqueado_ate: string | null }>('plataforma.sa_recuperacao_registrar_falha($1)', [id]))[0]);
    },
    async superAdminTemporariaParaLogin(email) {
      const r = (await linhasDe<Record<string, unknown>>('plataforma.sa_super_admin_temporaria_para_login($1)', [email]))[0];
      if (!r) return null;
      return {
        conta_id: String(r.conta_id),
        senha_temporaria_hash: r.senha_temporaria_hash ? String(r.senha_temporaria_hash) : null,
        senha_temporaria_expira_em: dt(r.senha_temporaria_expira_em),
        trocar_senha: r.trocar_senha === true,
        senha_expira_em: dt(r.senha_expira_em),
      };
    },
    async consumirTemporariaETrocarSenha(id, novaSenhaHash) {
      return (await um<boolean>('plataforma.sa_consumir_temporaria_e_trocar_senha($1, $2)', [id, novaSenhaHash])) === true;
    },
    async auditar(l) {
      await um('plataforma.sa_auditar($1::jsonb)', [JSON.stringify({ ...l, tenant_id: null })]);
    },
  };
};
