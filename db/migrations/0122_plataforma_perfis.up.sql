-- 0122_plataforma_perfis (up) — P1 (P1P2-SIM aprovado 03/12/2026; prints 01..03, 07):
-- Perfis da plataforma no Macuxi FDV em paridade com o T-0165 do ERP:
--   - coluna `perfil_plataforma` em `plataforma.super_admin`: 'superadmin' (Master), 'administrador' ou 'consulta_equipe' (Analista);
--   - tabela `plataforma.super_admin_perfil_permissao` (TABELAS_SEM_TENANT_ID + TABELAS_SO_POR_FUNCAO, RLS forçado, trava D3);
--   - 3 funções SECURITY DEFINER só para `macuxi_portal`:
--       plataforma.sa_perfil_da_sessao(uuid)             → perfil + matriz vigente do ator
--       plataforma.sa_perfis_ler(uuid)                   → contagens + matrizes de administrador e consulta_equipe (só Master)
--       plataforma.sa_perfis_editar(uuid, text, jsonb)   → edita pares da matriz de administrador ou consulta_equipe (só Master)
-- Caminho de volta: 0122_plataforma_perfis.down.sql.

-- 1. Coluna perfil_plataforma em plataforma.super_admin (contas existentes seguem como 'superadmin' = Master)
alter table plataforma.super_admin add column if not exists perfil_plataforma text not null default 'superadmin';

alter table plataforma.super_admin
  drop constraint if exists super_admin_perfil_plataforma_ck,
  add constraint super_admin_perfil_plataforma_ck check (perfil_plataforma in ('superadmin', 'administrador', 'consulta_equipe'));

-- 2. Tabela de matriz de permissões dos perfis da plataforma (48 linhas: 2 perfis editáveis × 6 assuntos × 4 verbos)
create table plataforma.super_admin_perfil_permissao (
  id                uuid primary key default gen_random_uuid(),
  perfil_plataforma text not null check (perfil_plataforma in ('administrador', 'consulta_equipe')),
  assunto           text not null check (assunto in ('empresas', 'usuarios_plataforma', 'usuarios_clientes', 'integracao', 'auditoria', 'notificacoes')),
  verbo             text not null check (verbo in ('ver', 'criar', 'editar', 'inativar')),
  permitido         boolean not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  external_id       text,
  constraint sa_perfil_permissao_trava_d3 check (
    not (permitido and perfil_plataforma = 'consulta_equipe' and assunto = 'usuarios_plataforma' and verbo <> 'ver')
  )
);

create unique index sa_perfil_permissao_par_uk
  on plataforma.super_admin_perfil_permissao (perfil_plataforma, assunto, verbo)
  where deleted_at is null;

create trigger sa_perfil_permissao_updated_at
  before update on plataforma.super_admin_perfil_permissao
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.super_admin_perfil_permissao enable row level security;
alter table plataforma.super_admin_perfil_permissao force row level security;
create policy manutencao on plataforma.super_admin_perfil_permissao for all to macuxi_manutencao using (true) with check (true);
revoke all on plataforma.super_admin_perfil_permissao from public, macuxi_app, macuxi_worker;
revoke all on plataforma.super_admin_perfil_permissao from macuxi_portal;

-- Seed padrão (paridade T-0165 / prints 01..03, 07):
--   administrador: tudo ligado (6 assuntos × 4 verbos)
--   consulta_equipe (Analista): usuarios_clientes tudo ligado; demais apenas 'ver' (e integracao 'editar' conforme print 02)
insert into plataforma.super_admin_perfil_permissao (perfil_plataforma, assunto, verbo, permitido)
select p.perfil_plataforma, a.assunto, v.verbo,
  case
    when p.perfil_plataforma = 'administrador' then true
    when a.assunto = 'usuarios_clientes' then true
    when a.assunto = 'integracao' and v.verbo = 'editar' then true
    else v.verbo = 'ver'
  end
from (values ('administrador'), ('consulta_equipe')) p (perfil_plataforma)
cross join (values ('empresas'), ('usuarios_plataforma'), ('usuarios_clientes'), ('integracao'), ('auditoria'), ('notificacoes')) a (assunto)
cross join (values ('ver'), ('criar'), ('editar'), ('inativar')) v (verbo)
on conflict (perfil_plataforma, assunto, verbo) where deleted_at is null do nothing;

-- 3. Funções SECURITY DEFINER do portal (macuxi_portal)
create function plataforma.sa_perfil_da_sessao(p_sid uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil text;
  v_matriz jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_perfil_da_sessao: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_perfil_da_sessao: só o super-admin' using errcode = '42501';
  end if;
  select s.perfil_plataforma into v_perfil
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil is null then
    raise exception 'sa_perfil_da_sessao: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil = 'superadmin' then
    select jsonb_object_agg(a.assunto, jsonb_build_object('ver', true, 'criar', true, 'editar', true, 'inativar', true))
      into v_matriz
      from (values ('empresas'), ('usuarios_plataforma'), ('usuarios_clientes'), ('integracao'), ('auditoria'), ('notificacoes')) a (assunto);
  else
    select jsonb_object_agg(sub.assunto, sub.verbos)
      into v_matriz
      from (
        select pp.assunto, jsonb_object_agg(pp.verbo, pp.permitido) as verbos
          from plataforma.super_admin_perfil_permissao pp
         where pp.perfil_plataforma = v_perfil and pp.deleted_at is null
         group by pp.assunto
      ) sub;
  end if;

  return jsonb_build_object('perfil', v_perfil, 'matriz', coalesce(v_matriz, '{}'::jsonb));
end
$$;
revoke all on function plataforma.sa_perfil_da_sessao(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_perfil_da_sessao(uuid) to macuxi_portal;

create function plataforma.sa_perfis_ler(p_sid uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_contagens jsonb;
  v_perfis jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_perfis_ler: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_perfis_ler: só o super-admin' using errcode = '42501';
  end if;
  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is distinct from 'superadmin' then
    raise exception 'sa_perfis_ler: só o Master acessa Perfis' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'superadmin', count(*) filter (where s.perfil_plataforma = 'superadmin'),
    'administrador', count(*) filter (where s.perfil_plataforma = 'administrador'),
    'consulta_equipe', count(*) filter (where s.perfil_plataforma = 'consulta_equipe')
  )
    into v_contagens
    from plataforma.super_admin s
   where s.deleted_at is null and s.ativo;

  select jsonb_agg(
    jsonb_build_object(
      'perfil', p.perfil_plataforma,
      'permissoes', coalesce((
        select jsonb_object_agg(sub.assunto, sub.verbos)
          from (
            select pp.assunto, jsonb_object_agg(pp.verbo, pp.permitido) as verbos
              from plataforma.super_admin_perfil_permissao pp
             where pp.perfil_plataforma = p.perfil_plataforma and pp.deleted_at is null
             group by pp.assunto
          ) sub
      ), '{}'::jsonb),
      'travados', case
        when p.perfil_plataforma = 'consulta_equipe' then jsonb_build_array(
          'usuarios_plataforma.criar',
          'usuarios_plataforma.editar',
          'usuarios_plataforma.inativar'
        )
        else '[]'::jsonb
      end
    )
    order by case p.perfil_plataforma when 'administrador' then 1 else 2 end
  )
    into v_perfis
    from (values ('administrador'), ('consulta_equipe')) p (perfil_plataforma);

  return jsonb_build_object('contagens', v_contagens, 'perfis', v_perfis);
end
$$;
revoke all on function plataforma.sa_perfis_ler(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_perfis_ler(uuid) to macuxi_portal;

create function plataforma.sa_perfis_editar(p_sid uuid, p_perfil text, p_permissoes jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_assunto text;
  v_verbos jsonb;
  v_verbo text;
  v_val jsonb;
  v_bool boolean;
  v_atual boolean;
  v_antes jsonb := '{}'::jsonb;
  v_depois jsonb := '{}'::jsonb;
  v_matriz jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_perfis_editar: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_perfis_editar: só o super-admin' using errcode = '42501';
  end if;
  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is distinct from 'superadmin' then
    raise exception 'sa_perfis_editar: só o Master edita Perfis' using errcode = '42501';
  end if;
  if p_perfil is null or p_perfil not in ('administrador', 'consulta_equipe') then
    raise exception 'sa_perfis_editar: perfil inválido' using errcode = '22023';
  end if;
  if p_permissoes is null or jsonb_typeof(p_permissoes) <> 'object' then
    raise exception 'sa_perfis_editar: permissoes deve ser objeto' using errcode = '22023';
  end if;

  for v_assunto, v_verbos in select key, value from jsonb_each(p_permissoes) loop
    if v_assunto not in ('empresas', 'usuarios_plataforma', 'usuarios_clientes', 'integracao', 'auditoria', 'notificacoes') then
      raise exception 'sa_perfis_editar: assunto inválido' using errcode = '22023';
    end if;
    if jsonb_typeof(v_verbos) <> 'object' then
      raise exception 'sa_perfis_editar: verbos inválidos' using errcode = '22023';
    end if;
    for v_verbo, v_val in select key, value from jsonb_each(v_verbos) loop
      if v_verbo not in ('ver', 'criar', 'editar', 'inativar') or jsonb_typeof(v_val) <> 'boolean' then
        raise exception 'sa_perfis_editar: verbo ou valor inválido' using errcode = '22023';
      end if;
      v_bool := (v_val::text)::boolean;
      if v_bool and p_perfil = 'consulta_equipe' and v_assunto = 'usuarios_plataforma' and v_verbo <> 'ver' then
        raise exception 'sa_perfis_editar: par travado pela regra D3' using errcode = '23514', hint = 'PAR_TRAVADO';
      end if;
      select pp.permitido into v_atual
        from plataforma.super_admin_perfil_permissao pp
       where pp.perfil_plataforma = p_perfil and pp.assunto = v_assunto and pp.verbo = v_verbo and pp.deleted_at is null
       for update;
      if v_atual is distinct from v_bool then
        update plataforma.super_admin_perfil_permissao pp
           set permitido = v_bool
         where pp.perfil_plataforma = p_perfil and pp.assunto = v_assunto and pp.verbo = v_verbo and pp.deleted_at is null;
        v_antes := v_antes || jsonb_build_object(v_assunto || '.' || v_verbo, v_atual);
        v_depois := v_depois || jsonb_build_object(v_assunto || '.' || v_verbo, v_bool);
      end if;
    end loop;
  end loop;

  if v_depois <> '{}'::jsonb then
    perform plataforma.sa_registrar_auditoria(
      'super_admin', v_sa, null, p_sid, null, 'sa.perfil.editar',
      jsonb_build_object('perfil', p_perfil, 'antes', v_antes, 'depois', v_depois)
    );
  end if;

  select coalesce(jsonb_object_agg(sub.assunto, sub.verbos), '{}'::jsonb)
    into v_matriz
    from (
      select pp.assunto, jsonb_object_agg(pp.verbo, pp.permitido) as verbos
        from plataforma.super_admin_perfil_permissao pp
       where pp.perfil_plataforma = p_perfil and pp.deleted_at is null
       group by pp.assunto
    ) sub;

  return jsonb_build_object('perfil', p_perfil, 'permissoes', v_matriz);
end
$$;
revoke all on function plataforma.sa_perfis_editar(uuid, text, jsonb) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_perfis_editar(uuid, text, jsonb) to macuxi_portal;
