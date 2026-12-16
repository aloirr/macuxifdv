/**
 * Acesso a dados da autenticação do Core. Interface + implementação SQL (Postgres, dentro de `comTenant`: RLS).
 * Tabelas: `core.usuario` (+ `tentativas_falhas`, `bloqueio_ate`), `core.sessao` e `core.dispositivo`
 * (migração pedida ao banco-dados no recado da T-0003 Fase 2). Os testes do Core usam a implementação em memória
 * (`teste/memoria.ts`); este SQL é conferido com o banco quando a migração existir.
 * Nada daqui entra em log (e-mail e hash são dado pessoal/segredo).
 */
import { ErroHttpModulo, SESSAO_WEB, type AcessoBanco, type ClienteBanco, type Perfil } from '@macuxi/platform-sdk';
import { tetoDaSessaoWebHoras } from '../domain/sessao-inatividade';

/** Aparelho que pertence a outro tenant/usuário (FK 23503, unicidade 23505, RLS 42501): erro de cliente, não 500. */
const CODIGOS_APARELHO_INVALIDO = new Set(['23503', '23505', '42501']);
const aparelhoInvalido = (): ErroHttpModulo => new ErroHttpModulo(403, 'DISPOSITIVO_INVALIDO', 'Este aparelho não pode ser usado com este acesso. Fale com o administrador da sua empresa.');
async function comAparelho(consulta: Promise<unknown>): Promise<void> {
  try {
    await consulta;
  } catch (e) {
    if (CODIGOS_APARELHO_INVALIDO.has(String((e as { code?: unknown } | null)?.code))) throw aparelhoInvalido();
    throw e;
  }
}

export interface UsuarioLogin {
  id: string;
  nome: string;
  nome_curto: string | null;
  email: string;
  perfil: Perfil;
  senha_hash: string | null;
  ativo: boolean;
  bloqueado_em: Date | null;
  bloqueio_ate: Date | null;
  tentativas_falhas: number;
  ultimo_login_em: Date | null;
  /** T-0094 (0040): a senha atual é temporária; `senha_expira_em` nulo = não vence. */
  trocar_senha: boolean;
  senha_expira_em: Date | null;
  /** Senha do "Esqueci a senha", paralela à atual (P6). */
  senha_temporaria_hash: string | null;
  senha_temporaria_expira_em: Date | null;
  senha_temporaria_criada_em: Date | null;
  sessao_versao: number;
  /** T-0214 (RN-CORE-85): sem acesso = recusado como o inativo. Ausente (dublê antigo) = com acesso. */
  acessa_sistema?: boolean;
  /** 0149: recuperação unificada (opcionais para compatibilidade com dublês de teste). */
  data_nascimento?: string | null;
  email_recuperacao?: string | null;
  recuperacao_falhas?: number;
  recuperacao_bloqueado_ate?: Date | null;
}

export interface UsuarioAtual {
  id: string;
  perfil: Perfil;
  ativo: boolean;
  /** T-0214 (RN-CORE-85): ausente = com acesso. */
  acessa_sistema?: boolean;
  bloqueado_em: Date | null;
  /** T-0094: o token só vale com esta versão (claim `sv`). */
  sessao_versao: number;
  /** ADR 0056 / RN-CORE-39: sem filial de cadastro (qualquer perfil); ausente = não informado (livre). */
  sem_filial?: boolean;
}

export interface SessaoRefresh {
  id: string;
  usuario_id: string;
  familia_id: string;
  dispositivo_id: string | null;
  expira_em: Date;
  usado_em: Date | null;
  revogado_em: Date | null;
  /** ADR 0079 (0113): `web` = BKO (expira por inatividade); `app` = Campo e Gestão (não expira). */
  canal: CanalDaSessao;
  iniciada_em: Date | null;
  ultimo_uso_em: Date | null;
}

export type CanalDaSessao = 'app' | 'web';

/** Início e último uso da família web (ADR 0079 D3); a linha viva é a última da família. */
export interface SessaoWebDaFamilia {
  canal: 'web';
  iniciada_em: Date;
  ultimo_uso_em: Date;
}

/** Linha viva (não usada, não revogada) da família da sessão em qualquer canal (`web` ou `app`). */
export type FamiliaSessao = SessaoWebDaFamilia | { canal: 'app' };

export interface NovaSessao {
  id: string;
  usuario_id: string;
  familia_id: string;
  token_hash: string;
  dispositivo_id: string | null;
  expira_em: Date;
  /** Canal `web`: `iniciada_em` e `ultimo_uso_em` obrigatórios (check 0113). Ausente = `app`. */
  canal?: CanalDaSessao;
  iniciada_em?: Date | null;
  ultimo_uso_em?: Date | null;
}

export interface TenantLogin {
  id: string;
  status: string;
}

export interface TenantExibicao {
  id: string;
  codigo: string;
  nome: string;
  fuso: string;
}

/** Operações dentro da transação do tenant. */
export interface RepositorioTenant {
  /** `travar`: `select ... for update` — a linha do usuário fica bloqueada até o fim da transação (decisões que leem e gravam, como o "Esqueci a senha"). */
  usuarioPorEmail(email: string, opcoes?: { travar?: boolean }): Promise<UsuarioLogin | null>;
  usuarioAtual(id: string): Promise<UsuarioAtual | null>;
  gravarTentativas(usuarioId: string, falhas: number, bloqueioAte: Date | null): Promise<void>;
  registrarLoginOk(usuarioId: string, agora: Date): Promise<void>;
  /** `bloqueado` = aparelho bloqueado remotamente (RF-CORE-01). */
  /** RN-CORE-15: o bloqueio vale para o tenant inteiro (o RLS isola o tenant) — qualquer usuário no aparelho bloqueado é recusado. */
  dispositivoBloqueado(dispositivoId: string): Promise<boolean>;
  upsertDispositivo(usuarioId: string, dispositivoId: string, nome: string | null, agora: Date): Promise<void>;
  criarSessao(s: NovaSessao): Promise<void>;
  sessaoPorHash(hash: string): Promise<SessaoRefresh | null>;
  marcarSessaoUsada(id: string, agora: Date): Promise<void>;
  revogarFamilia(familiaId: string, agora: Date): Promise<void>;
  /** 2A-07: mantém no máximo `maxManter` famílias ativas mais recentes do usuário e revoga as excedentes mais antigas. */
  revogarSessoesExcedentes(usuarioId: string, maxManter: number, agora: Date): Promise<void>;
  /** ADR 0079 D3: a linha viva (não usada, não revogada) da família web; `null` = sem linha viva ou canal `app`. */
  sessaoWebDaFamilia(familiaId: string): Promise<SessaoWebDaFamilia | null>;
  /** RF-CORE-01 / ADR 0079: linha viva (não usada, não revogada) da família em qualquer canal (`web` ou `app`). */
  sessaoDaFamilia(familiaId: string, usuarioId?: string): Promise<FamiliaSessao | null>;
  /** ADR 0079 D3: grava o último uso em todas as linhas web não revogadas da família (nunca antes do início). */
  marcarUsoDaFamilia(familiaId: string, agora: Date): Promise<void>;
  /** RN-PLA-07 / RN-CORE-32: `true` somente se o tenant da sessão (RLS) existir, não estiver excluído e estiver `ativo`. */
  tenantAtivo(): Promise<boolean>;
  /** Nome e fuso do tenant DA SESSÃO (RLS), pela transação corrente — sem pedir 2ª conexão ao pool (troca de senha, RN-CORE-34). */
  tenantDaSessao(): Promise<TenantExibicao | null>;
  /** T-0094: senha definitiva nova — limpa a temporária e o prazo, zera tentativas, sobe a `sessao_versao` e revoga TODOS os refresh do usuário. Devolve a versão nova. */
  trocarSenha(usuarioId: string, senhaHash: string, agora: Date): Promise<number>;
  /** T-0094 (P6): grava a senha temporária paralela do "Esqueci a senha"; a senha atual e as sessões não mudam. */
  gravarSenhaTemporaria(usuarioId: string, hash: string, criadaEm: Date, expiraEm: Date): Promise<void>;
  /** T-0094: o usuário entrou com a senha atual — a temporária paralela deixa de existir. */
  descartarSenhaTemporaria(usuarioId: string): Promise<void>;
  /** 0149: incrementa falhas e aplica bloqueio de 15 min atomicamente no SQL usando now() (5 falhas = bloqueio 15 min). */
  registrarFalhaRecuperacao?(usuarioId: string, agora?: Date): Promise<{ falhas: number; bloqueado_ate: Date | null }>;
  /** 0149: grava senha temporária, zera falhas de recuperação e opcionalmente salva e-mail de recuperação sem sobrescrever existente. */
  gravarEmailRecuperacaoESenhaTemporaria?(usuarioId: string, hash: string, criadaEm: Date, expiraEm: Date, emailRecuperacao: string | null): Promise<void>;
}

/** Operações fora de tenant (só funções SECURITY DEFINER). */
export interface RepositorioPublico {
  /** ADR 0078, D2: `plataforma.tenant_por_email(lower(trim(email)))`: 0 ou 1 linha (id e status da empresa); nunca o usuário. */
  tenantPorEmail(email: string): Promise<TenantLogin | null>;
  tenantParaExibicao(tenantId: string): Promise<TenantExibicao | null>;
}

const data = (v: unknown): Date | null => (v === null || v === undefined ? null : v instanceof Date ? v : new Date(String(v)));

export function repositorioTenantSql(db: ClienteBanco): RepositorioTenant {
  return {
    async usuarioPorEmail(email, opcoes) {
      const r = await db.query<Record<string, unknown>>(
        `select id, nome, nome_curto, email, perfil, senha_hash, ativo, bloqueado_em, bloqueio_ate, tentativas_falhas, ultimo_login_em,
                trocar_senha, senha_expira_em, senha_temporaria_hash, senha_temporaria_expira_em, senha_temporaria_criada_em, sessao_versao, acessa_sistema,
                to_char(data_nascimento, 'YYYY-MM-DD') as data_nascimento, email_recuperacao, recuperacao_falhas, recuperacao_bloqueado_ate
           from core.usuario
          where lower(email) = lower($1) and deleted_at is null${opcoes?.travar ? '\n            for update' : ''}`,
        [email],
      );
      const l = r.rows[0];
      if (!l) return null;
      return {
        id: String(l.id),
        nome: String(l.nome),
        nome_curto: (l.nome_curto as string | null) ?? null,
        email: String(l.email),
        perfil: l.perfil as Perfil,
        senha_hash: (l.senha_hash as string | null) ?? null,
        ativo: Boolean(l.ativo),
        bloqueado_em: data(l.bloqueado_em),
        bloqueio_ate: data(l.bloqueio_ate),
        tentativas_falhas: Number(l.tentativas_falhas ?? 0),
        ultimo_login_em: data(l.ultimo_login_em),
        trocar_senha: Boolean(l.trocar_senha),
        senha_expira_em: data(l.senha_expira_em),
        senha_temporaria_hash: (l.senha_temporaria_hash as string | null) ?? null,
        senha_temporaria_expira_em: data(l.senha_temporaria_expira_em),
        senha_temporaria_criada_em: data(l.senha_temporaria_criada_em),
        sessao_versao: Number(l.sessao_versao ?? 0),
        acessa_sistema: l.acessa_sistema !== false,
        data_nascimento: (l.data_nascimento as string | null) ?? null,
        email_recuperacao: (l.email_recuperacao as string | null) ?? null,
        recuperacao_falhas: Number(l.recuperacao_falhas ?? 0),
        recuperacao_bloqueado_ate: data(l.recuperacao_bloqueado_ate),
      };
    },
    async usuarioAtual(id) {
      const r = await db.query<Record<string, unknown>>('select id, perfil, ativo, acessa_sistema, bloqueado_em, sessao_versao, (filial_cadastro_id is null) as sem_filial from core.usuario where id = $1 and deleted_at is null', [id]);
      const l = r.rows[0];
      return l ? { id: String(l.id), perfil: l.perfil as Perfil, ativo: Boolean(l.ativo), acessa_sistema: l.acessa_sistema !== false, bloqueado_em: data(l.bloqueado_em), sessao_versao: Number(l.sessao_versao ?? 0), sem_filial: l.sem_filial === true } : null;
    },
    async gravarTentativas(usuarioId, falhas, bloqueioAte) {
      await db.query('update core.usuario set tentativas_falhas = $2, bloqueio_ate = $3 where id = $1', [usuarioId, falhas, bloqueioAte]);
    },
    async tenantAtivo() {
      const r = await db.query("select 1 from plataforma.tenant where id = plataforma.tenant_atual() and status = 'ativo' and deleted_at is null");
      return r.rows.length > 0;
    },
    async tenantDaSessao() {
      const r = await db.query<{ id: string; codigo: string; nome: string; fuso: string }>('select id, codigo, nome, fuso from plataforma.tenant_da_sessao()');
      const l = r.rows[0];
      return l ? { id: l.id, codigo: l.codigo, nome: l.nome, fuso: l.fuso } : null;
    },
    async registrarLoginOk(usuarioId, agora) {
      await db.query('update core.usuario set tentativas_falhas = 0, bloqueio_ate = null, ultimo_login_em = $2 where id = $1', [usuarioId, agora]);
    },
    async dispositivoBloqueado(dispositivoId) {
      const r = await db.query('select 1 from core.dispositivo where id = $1 and bloqueado_em is not null and deleted_at is null', [dispositivoId]);
      return r.rows.length > 0;
    },
    async upsertDispositivo(usuarioId, dispositivoId, nome, agora) {
      await comAparelho(db.query(
        `insert into core.dispositivo (id, tenant_id, usuario_id, nome, ultimo_acesso_em)
         values ($1, plataforma.tenant_atual(), $2, $3, $4)
         on conflict (id) do update set ultimo_acesso_em = excluded.ultimo_acesso_em, nome = coalesce(excluded.nome, core.dispositivo.nome),
           push_token = case when core.dispositivo.usuario_id = excluded.usuario_id then core.dispositivo.push_token end,
           push_plataforma = case when core.dispositivo.usuario_id = excluded.usuario_id then core.dispositivo.push_plataforma end,
           usuario_id = excluded.usuario_id
         where core.dispositivo.bloqueado_em is null`,
        [dispositivoId, usuarioId, nome, agora],
      ));
    },
    async criarSessao(s) {
      await comAparelho(db.query(
        `insert into core.sessao (id, tenant_id, usuario_id, familia_id, token_hash, dispositivo_id, expira_em, canal, iniciada_em, ultimo_uso_em)
         values ($1, plataforma.tenant_atual(), $2, $3, $4, $5, $6, $7, $8, $9)`,
        [s.id, s.usuario_id, s.familia_id, s.token_hash, s.dispositivo_id, s.expira_em, s.canal ?? 'app', s.iniciada_em ?? null, s.ultimo_uso_em ?? null],
      ));
    },
    async sessaoPorHash(hash) {
      const r = await db.query<Record<string, unknown>>(
        'select id, usuario_id, familia_id, dispositivo_id, expira_em, usado_em, revogado_em, canal, iniciada_em, ultimo_uso_em from core.sessao where token_hash = $1 and deleted_at is null',
        [hash],
      );
      const l = r.rows[0];
      if (!l) return null;
      return {
        id: String(l.id),
        usuario_id: String(l.usuario_id),
        familia_id: String(l.familia_id),
        dispositivo_id: (l.dispositivo_id as string | null) ?? null,
        expira_em: data(l.expira_em) as Date,
        usado_em: data(l.usado_em),
        revogado_em: data(l.revogado_em),
        canal: l.canal === 'web' ? 'web' : 'app',
        iniciada_em: data(l.iniciada_em),
        ultimo_uso_em: data(l.ultimo_uso_em),
      };
    },
    // T-0211 (🟡1): o último uso é o MAIOR da família (a marca do "Continuar" fica também na linha já rotacionada por uma corrida)
    async sessaoWebDaFamilia(familiaId) {
      const r = await db.query<Record<string, unknown>>(
        `select canal, iniciada_em,
                (select max(m.ultimo_uso_em) from core.sessao m
                  where m.familia_id = $1 and m.canal = 'web' and m.revogado_em is null and m.deleted_at is null) as ultimo_uso_em
           from core.sessao
          where familia_id = $1 and canal = 'web' and usado_em is null and revogado_em is null and deleted_at is null
          order by created_at desc limit 1`,
        [familiaId],
      );
      const l = r.rows[0];
      return l ? { canal: 'web', iniciada_em: data(l.iniciada_em) as Date, ultimo_uso_em: data(l.ultimo_uso_em) as Date } : null;
    },
    async sessaoDaFamilia(familiaId, usuarioId) {
      const filtroUsuario = usuarioId ? ' and usuario_id = $2' : '';
      const params = usuarioId ? [familiaId, usuarioId] : [familiaId];
      const r = await db.query<Record<string, unknown>>(
        `select canal, iniciada_em,
                case when canal = 'web' then
                  (select max(m.ultimo_uso_em) from core.sessao m
                    where m.familia_id = $1 and m.canal = 'web' and m.revogado_em is null and m.deleted_at is null)
                end as ultimo_uso_em
           from core.sessao
          where familia_id = $1${filtroUsuario} and usado_em is null and revogado_em is null and deleted_at is null
          order by created_at desc limit 1`,
        params,
      );
      const l = r.rows[0];
      if (!l) return null;
      if (l.canal === 'web') {
        return { canal: 'web', iniciada_em: data(l.iniciada_em) as Date, ultimo_uso_em: data(l.ultimo_uso_em) as Date };
      }
      return { canal: 'app' };
    },
    async marcarUsoDaFamilia(familiaId, agora) {
      await db.query(
        `update core.sessao set ultimo_uso_em = greatest($2::timestamptz, iniciada_em, ultimo_uso_em)
          where familia_id = $1 and canal = 'web' and revogado_em is null and deleted_at is null`,
        [familiaId, agora],
      );
    },
    async marcarSessaoUsada(id, agora) {
      await db.query('update core.sessao set usado_em = $2 where id = $1', [id, agora]);
    },
    async revogarFamilia(familiaId, agora) {
      await db.query('update core.sessao set revogado_em = $2 where familia_id = $1 and revogado_em is null', [familiaId, agora]);
    },
    async revogarSessoesExcedentes(usuarioId, maxManter, agora) {
      await db.query(
        `with familias_vivas as (
           select s.familia_id
             from core.sessao s
            where s.usuario_id = $1
              and s.usado_em is null
              and s.revogado_em is null
              and s.deleted_at is null
              and s.expira_em > $3
              and (
                s.canal <> 'web'
                or (
                  s.iniciada_em is not null
                  and s.iniciada_em + make_interval(hours => $4::int) > $3
                  and (
                    select max(m.ultimo_uso_em)
                      from core.sessao m
                     where m.familia_id = s.familia_id
                       and m.canal = 'web'
                       and m.revogado_em is null
                       and m.deleted_at is null
                  ) + make_interval(mins => $5::int) >= $3
                )
              )
            group by s.familia_id
            order by max(s.created_at) desc, s.familia_id desc
            offset $2
         )
         update core.sessao
            set revogado_em = $3
          where usuario_id = $1
            and revogado_em is null
            and familia_id in (select familia_id from familias_vivas)`,
        [usuarioId, Math.max(0, maxManter), agora, tetoDaSessaoWebHoras('bko'), SESSAO_WEB.inatividadeMin],
      );
    },
    async trocarSenha(usuarioId, senhaHash, agora) {
      const r = await db.query<{ sessao_versao: number }>(
        `update core.usuario
            set senha_hash = $2, trocar_senha = false, senha_expira_em = null,
                senha_temporaria_hash = null, senha_temporaria_expira_em = null, senha_temporaria_criada_em = null,
                tentativas_falhas = 0, bloqueio_ate = null, sessao_versao = sessao_versao + 1
          where id = $1
        returning sessao_versao`,
        [usuarioId, senhaHash],
      );
      await db.query('update core.sessao set revogado_em = $2 where usuario_id = $1 and revogado_em is null', [usuarioId, agora]);
      return Number(r.rows[0]?.sessao_versao ?? 0);
    },
    async gravarSenhaTemporaria(usuarioId, hash, criadaEm, expiraEm) {
      await db.query('update core.usuario set senha_temporaria_hash = $2, senha_temporaria_criada_em = $3, senha_temporaria_expira_em = $4 where id = $1', [usuarioId, hash, criadaEm, expiraEm]);
    },
    async descartarSenhaTemporaria(usuarioId) {
      await db.query('update core.usuario set senha_temporaria_hash = null, senha_temporaria_criada_em = null, senha_temporaria_expira_em = null where id = $1 and senha_temporaria_hash is not null', [usuarioId]);
    },
    async registrarFalhaRecuperacao(usuarioId) {
      const r = await db.query<{ recuperacao_falhas: number; recuperacao_bloqueado_ate: Date | string | null }>(
        `update core.usuario
            set recuperacao_falhas = case
                  when recuperacao_bloqueado_ate is not null and recuperacao_bloqueado_ate > now() then recuperacao_falhas
                  when (case when recuperacao_bloqueado_ate is not null then 1 else recuperacao_falhas + 1 end) >= 5 then 0
                  else (case when recuperacao_bloqueado_ate is not null then 1 else recuperacao_falhas + 1 end)
                end,
                recuperacao_bloqueado_ate = case
                  when recuperacao_bloqueado_ate is not null and recuperacao_bloqueado_ate > now() then recuperacao_bloqueado_ate
                  when (case when recuperacao_bloqueado_ate is not null then 1 else recuperacao_falhas + 1 end) >= 5 then now() + interval '15 minutes'
                  else null
                end
          where id = $1
            and deleted_at is null
        returning recuperacao_falhas, recuperacao_bloqueado_ate`,
        [usuarioId],
      );
      const l = r.rows[0];
      return {
        falhas: Number(l?.recuperacao_falhas ?? 0),
        bloqueado_ate: data(l?.recuperacao_bloqueado_ate),
      };
    },
    async gravarEmailRecuperacaoESenhaTemporaria(usuarioId, hash, criadaEm, expiraEm, emailRecuperacao) {
      await db.query(
        `update core.usuario
            set senha_temporaria_hash = $2,
                senha_temporaria_criada_em = $3,
                senha_temporaria_expira_em = $4,
                recuperacao_falhas = 0,
                recuperacao_bloqueado_ate = null,
                email_recuperacao = coalesce(email_recuperacao, $5)
          where id = $1`,
        [usuarioId, hash, criadaEm, expiraEm, emailRecuperacao],
      );
    },
  };
}

export function repositorioPublicoSql(banco: AcessoBanco): RepositorioPublico {
  return {
    async tenantPorEmail(email) {
      // só id e status: nome, fuso e o próprio usuário NÃO são lidos antes de a senha ser validada
      const r = await banco.semTenant((db) => db.query<{ tenant_id: string; status: string }>('select tenant_id, status from plataforma.tenant_por_email($1)', [email]));
      const l = r.rows[0];
      return l ? { id: l.tenant_id, status: l.status } : null;
    },
    async tenantParaExibicao(tenantId) {
      // 0052 (T-0122 N5): depois da senha validada, código, nome e fuso vêm do tenant DA SESSÃO (RLS)
      const r = await banco.comTenant(tenantId, (db) => db.query<{ id: string; codigo: string; nome: string; fuso: string }>('select id, codigo, nome, fuso from plataforma.tenant_da_sessao()'));
      const l = r.rows[0];
      return l ? { id: l.id, codigo: l.codigo, nome: l.nome, fuso: l.fuso } : null;
    },
  };
}

/** Fábricas injetáveis: nos testes entram versões em memória. */
export interface FabricaRepositorios {
  doTenant(db: ClienteBanco): RepositorioTenant;
  publico(banco: AcessoBanco): RepositorioPublico;
}

export const fabricaSql: FabricaRepositorios = { doTenant: repositorioTenantSql, publico: repositorioPublicoSql };
