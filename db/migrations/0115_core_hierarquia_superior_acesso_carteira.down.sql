-- 0115_core_hierarquia_superior_acesso_carteira (down) — volta ao modelo da 0069/0109 (T-0214, ADR 0081).
-- Apaga os gatilhos e as funções da projeção e da tradução; volta usuario_conferir_promotor e conferir_promotores (0069) e usuario_conferir_acesso
-- (0041 com a função da 0109); licencas_em_uso, usuario_admin_com_gestao e usuario_conferir_acesso aos textos da 0109 e
-- usuario_entra_no_portal ao da 0046; a view core.v_usuario_hierarquia ao texto da 0069 (drop + create: a 0069 não tem as 2
-- colunas do fim). PERDA DOCUMENTADA: core.carteira_movimento sai com o histórico (o que a API gravou depois da 0115 não volta;
-- anote antes com "select * from core.carteira_movimento where operacao <> 'migracao'"), a tabela de conferência sai, as
-- colunas de fotografia da meta e as 2 colunas de core.usuario saem (o superior gravado e o "acessa o sistema": quem estava
-- sem acesso volta a contar licença e a entrar, se tiver senha). core.equipe e equipe_id ficam como estão (a projeção os
-- manteve coerentes). carteira.editar (item 8 do up): a concessão dos perfis de cargo supervisor e gerente sai com soft delete
-- (PERDA DOCUMENTADA: a marcada pelo admin num perfil desses cargos também sai) e as 2 linhas da v2 do modelo são apagadas.
-- Idempotente. Volte antes o código do Core que lê ou grava as colunas novas.

set constraints all immediate;

-- 0. carteira.editar nos cargos supervisor e gerente (item 8 do up)
update plataforma.perfil_concessao c set deleted_at = now()
  from plataforma.perfil p
 where p.tenant_id = c.tenant_id and p.id = c.perfil_id and p.cargo in ('supervisor', 'gerente')
   and c.chave = 'carteira.editar' and c.deleted_at is null;
delete from plataforma.modelo_permissao
 where id in (plataforma.uuid_de_chave('plataforma.modelo_permissao:2:supervisor:carteira.editar'),
              plataforma.uuid_de_chave('plataforma.modelo_permissao:2:gerente:carteira.editar'));

-- 1. Gatilhos da projeção e da tradução
drop trigger if exists usuario_projetar_hierarquia on core.usuario;
drop trigger if exists usuario_perfil_projetar_hierarquia on plataforma.usuario_perfil;
drop trigger if exists perfil_projetar_hierarquia on plataforma.perfil;
drop trigger if exists usuario_hierarquia_legado on core.usuario;
drop trigger if exists equipe_hierarquia_legado on core.equipe;

-- 2. Promotor (0069) e último admin (0041) com as colunas de antes
drop trigger if exists usuario_conferir_promotor on core.usuario;
create constraint trigger usuario_conferir_promotor after insert or update of perfil, equipe_id, ativo, deleted_at on core.usuario
  deferrable initially deferred
  for each row execute function core.promotor_conferir();
drop trigger if exists usuario_conferir_acesso on core.usuario;
create constraint trigger usuario_conferir_acesso after insert or update of perfil, ativo, deleted_at on core.usuario
  deferrable initially deferred
  for each row execute function plataforma.usuario_conferir_acesso();

-- 3. Conferência do promotor ao texto da 0069; funções da plataforma aos textos da 0109 e da 0046
create or replace function core.conferir_promotores(p_tenant uuid, p_usuarios uuid[], p_equipes uuid[]) returns void
  language plpgsql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
declare
  v record;
begin
  if not exists (select 1 from plataforma.tenant t where t.id = p_tenant) then
    return;
  end if;
  for v in
    with eq as (
      select e.id from core.equipe e
       where e.tenant_id = p_tenant
         and (e.id = any(coalesce(p_equipes, '{}')) or e.responsavel_id = any(coalesce(p_usuarios, '{}')))
    ), alvo as (
      select e.id from core.equipe e
       where e.tenant_id = p_tenant
         and (e.id in (select eq.id from eq) or e.equipe_pai_id in (select eq.id from eq)
              or e.responsavel_id in (select m.id from core.usuario m where m.tenant_id = p_tenant and m.equipe_id in (select eq.id from eq)))
    )
    select h.usuario_id, h.supervisor_id, h.gerente_id,
           exists (select 1 from core.v_usuario_hierarquia g
                    where g.tenant_id = h.tenant_id and g.usuario_id = h.gerente_id and g.cargo = 'gerente') as com_gerente,
           exists (select 1 from core.v_usuario_hierarquia s
                    where s.tenant_id = h.tenant_id and s.usuario_id = h.supervisor_id and s.gerente_id = h.gerente_id) as gerente_do_supervisor
      from core.v_usuario_hierarquia h
      join core.usuario u on u.tenant_id = h.tenant_id and u.id = h.usuario_id
     where h.tenant_id = p_tenant and h.cargo = 'promotor' and u.ativo and u.equipe_id is not null
       and (u.id = any(coalesce(p_usuarios, '{}')) or u.equipe_id in (select alvo.id from alvo))
  loop
    if not v.com_gerente then
      raise exception 'promotor sem gerente: a equipe dele precisa ser a de um supervisor (com gerente na equipe-pai) ou a de um gerente'
        using errcode = '23514', constraint = 'promotor_sem_gerente', detail = 'usuario_id=' || v.usuario_id::text,
              hint = 'RN-CORE-56';
    end if;
    if v.supervisor_id is not null and not v.gerente_do_supervisor then
      raise exception 'o gerente do promotor precisa ser o gerente do supervisor dele'
        using errcode = '23514', constraint = 'promotor_gerente_do_supervisor', detail = 'usuario_id=' || v.usuario_id::text,
              hint = 'RN-CORE-56';
    end if;
  end loop;
end
$$;

create or replace function plataforma.licencas_em_uso(p_tenant uuid)
  returns table (item text, em_uso integer)
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with ativos as (
      select u.id as usuario_id, pf.base, pf.codigo, pf.cargo
        from core.usuario u
        join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
        join plataforma.perfil pf on pf.tenant_id = up.tenant_id and pf.id = up.perfil_id and pf.deleted_at is null and pf.ativo
       where u.tenant_id = p_tenant and u.ativo and u.deleted_at is null
    ),
    ocupa (usuario_id, item) as (
      select a.usuario_id,
             case when plataforma.leitura_de_perfis(p_tenant) = 'concessao' then
               case a.cargo when 'vendedor' then 'vendedor' when 'promotor' then 'promotor'
                            when 'supervisor' then 'gestor' when 'gerente' then 'gestor' when 'administrativo' then 'bko' end
             else
               case a.base when 'vendedor' then 'vendedor' when 'promotor' then 'promotor'
                           when 'supervisor' then 'gestor' when 'gerente' then 'gestor'
                           when 'analista' then 'bko' when 'assistente' then 'bko' when 'admin' then 'bko' end
             end
        from ativos a
      union
      select a.usuario_id, pm.modulo
        from ativos a
        join plataforma.perfil_modulo pm on pm.tenant_id = p_tenant and pm.perfil = a.codigo and pm.deleted_at is null
                                        and pm.modulo in ('pesquisa', 'treinamento')
       where exists (select 1 from plataforma.tenant_modulo tm
                      where tm.tenant_id = p_tenant and tm.modulo = pm.modulo and tm.ativo and tm.deleted_at is null)
         and not exists (select 1 from plataforma.usuario_modulo um
                          where um.tenant_id = p_tenant and um.usuario_id = a.usuario_id and um.modulo = pm.modulo
                            and um.efeito = 'remover' and um.deleted_at is null)
    )
    select i.item, (select count(distinct o.usuario_id) from ocupa o where o.item = i.item)::integer
      from unnest(array['vendedor', 'gestor', 'bko', 'promotor', 'pesquisa', 'treinamento']) with ordinality as i (item, n)
     order by i.n
  $$;

create or replace function plataforma.usuario_admin_com_gestao(p_tenant uuid, p_usuario uuid) returns boolean
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select case when plataforma.leitura_de_perfis(p_tenant) = 'concessao' then
      exists (
        select 1
          from core.usuario u
          join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
          join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
         where u.tenant_id = p_tenant and u.id = p_usuario and u.ativo and u.deleted_at is null
           and plataforma.tem_gestao_do_acesso(plataforma.concessoes_do_perfil(p.id)))
    else (
    with perfis as (
      select p.id, p.base
        from core.usuario u
        join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
        join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
       where u.tenant_id = p_tenant and u.id = p_usuario and u.ativo and u.deleted_at is null
    )
    select exists (select 1 from perfis f where f.base = 'admin')
       and not exists (select 1 from perfis f where f.base in ('vendedor', 'promotor', 'supervisor'))
       and not exists (
         select 1
           from unnest(array['acesso.bko', 'perfil.gerir', 'usuario.criar', 'usuario.editar', 'usuario.desativar']) as k (chave)
          where not exists (
            select 1 from perfis f
             where coalesce(
                     (select pp.concedida from plataforma.perfil_permissao pp
                       where pp.tenant_id = p_tenant and pp.perfil_id = f.id and pp.chave = k.chave and pp.deleted_at is null),
                     case when k.chave = 'acesso.bko' then f.base in ('gerente', 'analista', 'assistente', 'admin')
                          else f.base = 'admin' end))))
    end
  $$;

create or replace function plataforma.usuario_conferir_acesso() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
begin
  if not exists (select 1 from plataforma.tenant t where t.id = new.tenant_id) then
    return null;
  end if;
  perform plataforma.conferir_perfis_do_usuario(new.tenant_id, new.id);
  -- desativou ou apagou quem tem perfil de base admin ou, no tenant 'concessao', perfil com a gestão do acesso
  if tg_op = 'UPDATE' and old.ativo and old.deleted_at is null
     and exists (select 1 from plataforma.usuario_perfil up
                   join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
                  where up.tenant_id = new.tenant_id and up.usuario_id = new.id and up.deleted_at is null
                    and (p.base = 'admin'
                         or (plataforma.leitura_de_perfis(new.tenant_id) = 'concessao'
                             and plataforma.perfil_com_gestao_na_transacao(p.tenant_id, p.id)))) then
    perform plataforma.conferir_ultimo_admin(new.tenant_id);
  end if;
  return null;
end
$$;
revoke all on function plataforma.usuario_conferir_acesso() from public;

create or replace function plataforma.usuario_entra_no_portal(p_tenant uuid, p_usuario uuid) returns boolean
  language sql stable security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with perfis as (
      select p.id, p.base
        from plataforma.usuario_perfil up
        join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
       where up.tenant_id = p_tenant and up.usuario_id = p_usuario and up.deleted_at is null
    )
    select exists (select 1 from perfis)
       and not exists (select 1 from perfis f where f.base <> 'admin')
       and exists (
         select 1 from perfis f
          where coalesce(
                  (select pp.concedida from plataforma.perfil_permissao pp
                    where pp.tenant_id = p_tenant and pp.perfil_id = f.id and pp.chave = 'acesso.portal' and pp.deleted_at is null),
                  f.base = 'admin'))
  $$;

-- 4. View da 0069
drop view if exists core.v_usuario_hierarquia;
create view core.v_usuario_hierarquia with (security_invoker = true) as
select u.tenant_id,
       u.id as usuario_id,
       p.id as perfil_id,
       p.cargo,
       e.id as equipe_id,
       e.nome as equipe_nome,
       case when p.cargo = 'vendedor' and e.responsavel_id is distinct from u.id then e.responsavel_id
            when p.cargo = 'promotor' and r.cargo = 'supervisor' then e.responsavel_id end as supervisor_id,
       case when p.cargo in ('vendedor', 'supervisor') then ep.responsavel_id
            when p.cargo = 'promotor' and r.cargo = 'gerente' then e.responsavel_id
            when p.cargo = 'promotor' and r.cargo = 'supervisor' then ep.responsavel_id end as gerente_id,
       greatest(u.updated_at, up.updated_at, p.updated_at, e.updated_at, ep.updated_at, r.updated_at) as updated_at
  from core.usuario u
  left join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
  left join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
  left join core.equipe e on e.tenant_id = u.tenant_id and e.id = u.equipe_id and e.deleted_at is null
  left join core.equipe ep on ep.tenant_id = e.tenant_id and ep.id = e.equipe_pai_id and ep.deleted_at is null
  -- promotor: o cargo do responsável da equipe dele diz se ela é a do supervisor (gerente na equipe-pai) ou a do gerente
  left join lateral (
    select rp.cargo, greatest(rup.updated_at, rp.updated_at) as updated_at
      from plataforma.usuario_perfil rup
      join plataforma.perfil rp on rp.tenant_id = rup.tenant_id and rp.id = rup.perfil_id
     where p.cargo = 'promotor' and rup.tenant_id = e.tenant_id and rup.usuario_id = e.responsavel_id and rup.deleted_at is null
     order by rup.id
     limit 1
  ) r on true
 where u.deleted_at is null;
comment on view core.v_usuario_hierarquia is
  'Cargo e hierarquia do usuário (0069, R-20261114-153500, R-20261114-153800 e R-20261114-154000): cargo do perfil único; equipe e nome da equipe; supervisor_id (vendedor: responsável da equipe dele; promotor: idem, quando ele tem cargo supervisor); gerente_id (vendedor e supervisor: responsável da equipe-pai; promotor: o responsável da equipe-pai quando a equipe é de um supervisor, ou o da própria equipe quando ela é de um gerente). Nada gravado no usuário: deriva de core.equipe. security_invoker: RLS das 4 tabelas.';
grant select on core.v_usuario_hierarquia to macuxi_app;

-- 5. Funções novas
drop function if exists core.hierarquia_projetar();
drop function if exists core.projetar_hierarquia(uuid, uuid[]);
drop function if exists core.usuario_hierarquia_legado();
drop function if exists core.equipe_hierarquia_legado();
drop function if exists core.fotografia_da_hierarquia(uuid, uuid);
drop function if exists core.cadeia_de_superiores(uuid, uuid);
drop function if exists core.situacao_da_cadeia(uuid, uuid);
drop function if exists core.superior_pela_equipe(uuid, uuid, uuid);
drop function if exists core.responsavel_acima(uuid, uuid, uuid);
drop function if exists core.equipe_chefiada_por(uuid, uuid);
drop function if exists core.cargo_do_usuario(uuid, uuid);

-- 6. Tabelas novas e colunas
drop table if exists core.carteira_movimento;
drop table if exists public.hierarquia_conferencia_0115;
drop index if exists core.meta_supervisor_ix;
drop index if exists core.meta_gerente_ix;
alter table core.meta drop column if exists supervisor_id;
alter table core.meta drop column if exists gerente_id;
drop index if exists core.usuario_superior_ix;
alter table core.usuario drop column if exists superior_id;
alter table core.usuario drop column if exists acessa_sistema;
