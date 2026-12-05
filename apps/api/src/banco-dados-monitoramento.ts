/**
 * Coletor de telemetria SQL real para `/v1/plataforma/banco/status` (RF-BD-02/03/04, ADR 0091).
 *
 * Executa apenas leituras de catálogo (`pg_catalog`) pelo pool da API (`semTenant`), sem expor
 * credenciais, dados de tenant nem exigir privilégio `SUPERUSER`.
 */
import { LIMITES_BANCO_DADOS, PAPEIS_OFICIAIS_FDV, type AcessoBanco, type MaiorTabelaBanco, type PapelBancoStatus } from '@macuxi/platform-sdk';

export interface TelemetriaSqlBanco {
  conectado: boolean;
  latencia_ms: number | null;
  banco: string | null;
  versao_pg: string | null;
  tls_ativo: boolean;
  tls_versao: string | null;
  vector_versao: string | null;
  uso_bytes: number;
  conexoes_ativas: number;
  conexoes_totais: number;
  conexoes_max: number;
  ultima_migracao: string | null;
  total_migracoes: number;
  rls_violacoes: number;
  tabelas_protegidas_rls: number;
  maiores_tabelas: MaiorTabelaBanco[];
  papeis: PapelBancoStatus[];
}

function avaliarConformidadePapel(linha: {
  nome: string;
  login: boolean;
  superuser: boolean;
  bypassrls: boolean;
  createdb: boolean;
  createrole: boolean;
  membro_manutencao: boolean;
  grants_tabela: number;
}): { conforme: boolean; motivo_desvio: string | null } {
  const desvios: string[] = [];
  if (linha.superuser) desvios.push('SUPERUSER ativo');
  if (linha.bypassrls) desvios.push('BYPASSRLS ativo');
  if (linha.createdb) desvios.push('CREATEDB ativo');
  if (linha.createrole) desvios.push('CREATEROLE ativo');

  if (linha.nome === 'macuxi_manutencao') {
    if (linha.login) desvios.push('LOGIN deve ser falso');
  } else {
    if (!linha.login) desvios.push('sem LOGIN');
    if (linha.membro_manutencao) desvios.push('membro de macuxi_manutencao');
    if (linha.nome === 'macuxi_portal' && linha.grants_tabela > 0) {
      desvios.push(`${linha.grants_tabela} grant(s) em tabela`);
    }
  }
  return {
    conforme: desvios.length === 0,
    motivo_desvio: desvios.length > 0 ? desvios.join('; ') : null,
  };
}

/** Coleta métricas reais do PostgreSQL em tempo real (sem cache). */
export async function coletarTelemetriaSqlBanco(banco: AcessoBanco): Promise<TelemetriaSqlBanco> {
  const inicio = Date.now();
  try {
    return await banco.semTenant(async (db) => {
      await db.query('select 1 as ok');
      const latenciaMs = Math.max(0, Date.now() - inicio);

      const resumo = (
        await db.query<{
          banco: string;
          versao_pg: string;
          uso_bytes: string | number;
          conexoes_max: string | number;
          tls_ativo: boolean | null;
          tls_versao: string | null;
          vector_versao: string | null;
        }>(`
          select
            current_database() as banco,
            current_setting('server_version') as versao_pg,
            pg_database_size(current_database())::bigint as uso_bytes,
            current_setting('max_connections')::int as conexoes_max,
            coalesce((select s.ssl from pg_stat_ssl s where s.pid = pg_backend_pid()), false) as tls_ativo,
            (select s.version from pg_stat_ssl s where s.pid = pg_backend_pid()) as tls_versao,
            (select e.extversion from pg_extension e where e.extname = 'vector') as vector_versao
        `)
      ).rows[0];

      const conexoes = (
        await db.query<{ ativas: string | number; totais: string | number }>(`
          select
            count(*) filter (where state = 'active')::int as ativas,
            count(*)::int as totais
          from pg_stat_activity
          where datname = current_database()
        `)
      ).rows[0];

      const tabelasRows = (
        await db.query<{
          schema: string;
          tabela: string;
          tamanho_bytes: string | number;
          linhas_estimadas: string | number;
        }>(
          `
          select
            n.nspname as schema,
            c.relname as tabela,
            pg_total_relation_size(c.oid)::bigint as tamanho_bytes,
            greatest(coalesce(c.reltuples, 0), 0)::bigint as linhas_estimadas
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p')
            and n.nspname not in ('pg_catalog', 'information_schema', 'public')
            and n.nspname not like 'pg\\_%'
          order by pg_total_relation_size(c.oid) desc, n.nspname asc, c.relname asc
          limit $1
        `,
          [LIMITES_BANCO_DADOS.maxTabelasMonitoramento],
        )
      ).rows;

      const rlsRow = (
        await db.query<{ protegidas: string | number; violacoes: string | number }>(`
          with tabs as (
            select c.oid, c.relrowsecurity as rls, c.relforcerowsecurity as forcado
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where c.relkind in ('r', 'p')
              and n.nspname not in ('pg_catalog', 'information_schema', 'public')
              and n.nspname not like 'pg\\_%'
          )
          select
            count(*) filter (where rls and forcado and exists (select 1 from pg_policy p where p.polrelid = tabs.oid))::int as protegidas,
            count(*) filter (where not rls or not forcado or not exists (select 1 from pg_policy p where p.polrelid = tabs.oid))::int as violacoes
          from tabs
        `)
      ).rows[0];

      const papeisRows = (
        await db.query<{
          nome: string;
          login: boolean;
          superuser: boolean;
          bypassrls: boolean;
          createdb: boolean;
          createrole: boolean;
          membro_manutencao: boolean;
          grants_tabela: string | number;
        }>(
          `
          select
            r.rolname as nome,
            r.rolcanlogin as login,
            r.rolsuper as superuser,
            r.rolbypassrls as bypassrls,
            r.rolcreatedb as createdb,
            r.rolcreaterole as createrole,
            case
              when exists (select 1 from pg_roles m where m.rolname = 'macuxi_manutencao')
              then pg_has_role(r.oid, 'macuxi_manutencao', 'MEMBER')
              else false
            end as membro_manutencao,
            (
              select count(*)::int
              from pg_class c, aclexplode(c.relacl) a
              where c.relkind in ('r', 'p') and a.grantee = r.oid
            ) as grants_tabela
          from pg_roles r
          where r.rolname = any($1::text[])
          order by r.rolname asc
        `,
          [[...PAPEIS_OFICIAIS_FDV]],
        )
      ).rows;

      const porNome = new Map(papeisRows.map((p) => [p.nome, p]));
      const papeis: PapelBancoStatus[] = PAPEIS_OFICIAIS_FDV.map((nome) => {
        const encontrado = porNome.get(nome);
        if (!encontrado) {
          return {
            nome,
            ativo: false,
            login: false,
            superuser: false,
            bypassrls: false,
            createdb: false,
            createrole: false,
            membro_manutencao: false,
            grants_tabela: 0,
            conforme: false,
            motivo_desvio: 'Papel ausente no banco',
          };
        }
        const grantsTabela = Number(encontrado.grants_tabela ?? 0);
        const aval = avaliarConformidadePapel({
          nome,
          login: Boolean(encontrado.login),
          superuser: Boolean(encontrado.superuser),
          bypassrls: Boolean(encontrado.bypassrls),
          createdb: Boolean(encontrado.createdb),
          createrole: Boolean(encontrado.createrole),
          membro_manutencao: Boolean(encontrado.membro_manutencao),
          grants_tabela: grantsTabela,
        });
        return {
          nome,
          ativo: true,
          login: Boolean(encontrado.login),
          superuser: Boolean(encontrado.superuser),
          bypassrls: Boolean(encontrado.bypassrls),
          createdb: Boolean(encontrado.createdb),
          createrole: Boolean(encontrado.createrole),
          membro_manutencao: Boolean(encontrado.membro_manutencao),
          grants_tabela: grantsTabela,
          conforme: aval.conforme,
          motivo_desvio: aval.motivo_desvio,
        };
      });

      let ultimaMigracao: string | null = null;
      let totalMigracoes = 0;
      try {
        await db.query('savepoint sp_migracao');
        const mig = (
          await db.query<{ ultima: string | null; total: string | number }>(
            'select (select nome from public.macuxi_migracao order by aplicada_em desc, nome desc limit 1) as ultima, count(*)::int as total from public.macuxi_migracao',
          )
        ).rows[0];
        await db.query('release savepoint sp_migracao');
        ultimaMigracao = mig?.ultima ?? null;
        totalMigracoes = Number(mig?.total ?? 0);
      } catch {
        await db.query('rollback to savepoint sp_migracao').catch(() => undefined);
      }

      return {
        conectado: true,
        latencia_ms: latenciaMs,
        banco: resumo?.banco ?? null,
        versao_pg: resumo?.versao_pg ?? null,
        tls_ativo: Boolean(resumo?.tls_ativo),
        tls_versao: resumo?.tls_versao ?? null,
        vector_versao: resumo?.vector_versao ?? null,
        uso_bytes: Number(resumo?.uso_bytes ?? 0),
        conexoes_ativas: Number(conexoes?.ativas ?? 0),
        conexoes_totais: Number(conexoes?.totais ?? 0),
        conexoes_max: Math.max(1, Number(resumo?.conexoes_max ?? 100)),
        ultima_migracao: ultimaMigracao,
        total_migracoes: totalMigracoes,
        rls_violacoes: Number(rlsRow?.violacoes ?? 0),
        tabelas_protegidas_rls: Number(rlsRow?.protegidas ?? 0),
        maiores_tabelas: tabelasRows.map((t) => ({
          schema: t.schema,
          tabela: t.tabela,
          tamanho_bytes: Number(t.tamanho_bytes ?? 0),
          linhas_estimadas: Number(t.linhas_estimadas ?? 0),
        })),
        papeis,
      };
    });
  } catch {
    return {
      conectado: false,
      latencia_ms: null,
      banco: null,
      versao_pg: null,
      tls_ativo: false,
      tls_versao: null,
      vector_versao: null,
      uso_bytes: 0,
      conexoes_ativas: 0,
      conexoes_totais: 0,
      conexoes_max: 100,
      ultima_migracao: null,
      total_migracoes: 0,
      rls_violacoes: 0,
      tabelas_protegidas_rls: 0,
      maiores_tabelas: [],
      papeis: [],
    };
  }
}
