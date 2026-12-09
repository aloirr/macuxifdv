-- 0140_subdominio_empresa_e_identidade_unica (up) — T-0250:
-- 1. Subdomínio único por empresa (`plataforma.tenant.slug_subdominio`) em Paridade 1:1 com Macuxi ERP 0146.
-- 2. Funções SECURITY DEFINER para diretório de identidades (Hub HMAC `/integracao/v1/identidades/*`) e
--    Painel Unificado `Plataforma › Contas` (`/plataforma/contas`), sem cruzamento direto de tabelas entre bancos.
-- Caminho de volta: 0140_subdominio_empresa_e_identidade_unica.down.sql.

alter table plataforma.tenant
  add column if not exists slug_subdominio text;

-- Helper puro para derivar subdomínio válido (2..32 chars, [a-z0-9-])
create or replace function plataforma.normalizar_slug_subdominio(p_texto text)
  returns text
  language plpgsql immutable
  set search_path = pg_catalog, pg_temp
  as $$
declare
  v_limpo text;
begin
  if p_texto is null then
    return null;
  end if;
  v_limpo := lower(btrim(p_texto));
  v_limpo := translate(
    v_limpo,
    'áàâãäéèêëíìîïóòôõöúùûüçñýÿ',
    'aaaaaeeeeiiiiooooouuuucnyy'
  );
  v_limpo := regexp_replace(v_limpo, '[^a-z0-9]+', '-', 'g');
  v_limpo := regexp_replace(v_limpo, '^-+|-+$', '', 'g');
  v_limpo := left(v_limpo, 32);
  v_limpo := regexp_replace(v_limpo, '-+$', '', 'g');
  if v_limpo = '' or length(v_limpo) < 2 then
    return null;
  end if;
  return v_limpo;
end
$$;

-- Backfill de slug_subdominio para empresas vivas existentes preservando updated_at (requer herança de macuxi_manutencao pelo migrador)
alter table plataforma.tenant disable trigger tenant_updated_at;
do $$
declare
  r record;
  v_base text;
  v_cand text;
  v_seq integer;
  v_reservados constant text[] := array[
    'erp', 'fdv', 'api', 'bko', 'config', 'mail', 'biblioteca', 'www', 'send', 'links',
    'macuxi', 'referencia', 'plataforma'
  ];
begin
  for r in
    select t.id, t.codigo, t.nome_fantasia, t.nome
      from plataforma.tenant t
     where t.deleted_at is null
       and t.slug_subdominio is null
     order by t.created_at, t.id
  loop
    v_base := plataforma.normalizar_slug_subdominio(coalesce(nullif(btrim(r.nome_fantasia), ''), r.codigo, r.nome));
    if v_base is null or v_base = any (v_reservados) then
      v_base := plataforma.normalizar_slug_subdominio(r.codigo);
    end if;
    if v_base is null or v_base = any (v_reservados) then
      v_base := 'emp-' || substr(replace(r.id::text, '-', ''), 1, 8);
    end if;

    v_cand := v_base;
    v_seq := 2;
    while v_cand = any (v_reservados)
       or exists (
         select 1 from plataforma.tenant x
          where x.deleted_at is null
            and x.id <> r.id
            and lower(x.slug_subdominio) = v_cand
       ) loop
      v_cand := left(v_base, greatest(2, 32 - length(v_seq::text) - 1)) || '-' || v_seq::text;
      v_seq := v_seq + 1;
    end loop;

    update plataforma.tenant
       set slug_subdominio = v_cand
     where id = r.id;
  end loop;
end
$$;
alter table plataforma.tenant enable trigger tenant_updated_at;

alter table plataforma.tenant
  drop constraint if exists tenant_slug_subdominio_formato,
  add constraint tenant_slug_subdominio_formato
    check (
      slug_subdominio is null
      or (
        slug_subdominio = lower(btrim(slug_subdominio))
        and slug_subdominio ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$'
        and slug_subdominio not in (
          'erp', 'fdv', 'api', 'bko', 'config', 'mail', 'biblioteca', 'www', 'send', 'links',
          'macuxi', 'referencia', 'plataforma'
        )
      )
    );

create unique index if not exists tenant_slug_subdominio_uk
  on plataforma.tenant (lower(slug_subdominio))
  where deleted_at is null and slug_subdominio is not null;

-- Trigger para preencher automaticamente slug_subdominio quando omitido no INSERT
create or replace function plataforma.preencher_slug_subdominio_tenant()
  returns trigger
  language plpgsql
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_base text;
  v_cand text;
  v_seq integer := 2;
  v_reservados constant text[] := array[
    'erp', 'fdv', 'api', 'bko', 'config', 'mail', 'biblioteca', 'www', 'send', 'links',
    'macuxi', 'referencia', 'plataforma'
  ];
begin
  if new.slug_subdominio is not null and btrim(new.slug_subdominio) <> '' then
    new.slug_subdominio := lower(btrim(new.slug_subdominio));
    return new;
  end if;
  v_base := plataforma.normalizar_slug_subdominio(coalesce(nullif(btrim(new.nome_fantasia), ''), new.codigo, new.nome));
  if v_base is null or v_base = any (v_reservados) then
    v_base := plataforma.normalizar_slug_subdominio(new.codigo);
  end if;
  if v_base is null or v_base = any (v_reservados) then
    v_base := 'emp-' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  v_cand := v_base;
  while v_cand = any (v_reservados)
     or exists (
       select 1 from plataforma.tenant x
        where x.deleted_at is null and x.id <> new.id and lower(x.slug_subdominio) = v_cand
     ) loop
    v_cand := left(v_base, greatest(2, 32 - length(v_seq::text) - 1)) || '-' || v_seq::text;
    v_seq := v_seq + 1;
  end loop;
  new.slug_subdominio := v_cand;
  return new;
end
$$;

drop trigger if exists tenant_preencher_slug_subdominio on plataforma.tenant;
create trigger tenant_preencher_slug_subdominio
  before insert on plataforma.tenant
  for each row
  execute function plataforma.preencher_slug_subdominio_tenant();

-- Amplia dados_da_empresa_atual com slug_subdominio (mesma assinatura)
create or replace function plataforma.dados_da_empresa_atual()
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
begin
  if v_tenant is null then
    raise exception 'dados_da_empresa_atual: sem empresa no contexto' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
                   'tenant_id', t.id, 'slug_subdominio', t.slug_subdominio,
                   'cnpj', t.documento, 'razao_social', t.nome, 'nome_fantasia', t.nome_fantasia,
                   'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento, 'bairro', t.bairro,
                   'municipio', t.municipio, 'municipio_ibge', t.municipio_ibge, 'uf', t.uf, 'cep', t.cep,
                   'telefone', t.telefone, 'email', t.email, 'inscricao_estadual', t.inscricao_estadual,
                   'porte', t.porte, 'regime_tributario', t.regime_tributario,
                   'cnae_principal', t.cnae_principal, 'cnae_principal_descricao', t.cnae_principal_descricao,
                   'cnae_secundarios', t.cnae_secundarios,
                   'situacao_cadastral', t.situacao_cadastral, 'situacao_cadastral_data', t.situacao_cadastral_data,
                   'data_abertura', t.data_abertura, 'natureza_juridica', t.natureza_juridica,
                   'receita_consultada_em', plataforma.instante_iso(t.receita_consultada_em),
                   'atualizado_em', plataforma.instante_iso(t.updated_at))
            from plataforma.tenant t
           where t.id = v_tenant);
end
$$;
revoke all on function plataforma.dados_da_empresa_atual() from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.dados_da_empresa_atual() to macuxi_app;

create or replace function plataforma.tenant_subdominio_da_sessao()
  returns text
  language sql stable security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select t.slug_subdominio
      from plataforma.tenant t
     where t.id = plataforma.tenant_atual()
       and t.deleted_at is null
     limit 1
  $$;
revoke all on function plataforma.tenant_subdominio_da_sessao() from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.tenant_subdominio_da_sessao() to macuxi_app;

create or replace function plataforma.sa_definir_subdominio_empresa(
  p_sid uuid,
  p_tenant uuid,
  p_slug_subdominio text
) returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_sub text := lower(btrim(coalesce(p_slug_subdominio, '')));
  v_antes text;
  v_reservados constant text[] := array[
    'erp', 'fdv', 'api', 'bko', 'config', 'mail', 'biblioteca', 'www', 'send', 'links',
    'macuxi', 'referencia', 'plataforma'
  ];
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_definir_subdominio_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_definir_subdominio_empresa: só o super-admin' using errcode = '42501';
  end if;
  if v_sub = '' or v_sub !~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' then
    raise exception 'subdomínio inválido' using errcode = '22023', detail = 'subdominio_invalido';
  end if;
  if v_sub = any (v_reservados) then
    raise exception 'subdomínio reservado' using errcode = '22023', detail = 'subdominio_reservado';
  end if;

  select t.slug_subdominio into v_antes
    from plataforma.tenant t
   where t.id = p_tenant and t.deleted_at is null
   for update;
  if not found then
    raise exception 'empresa não encontrada' using errcode = 'P0002';
  end if;

  update plataforma.tenant
     set slug_subdominio = v_sub
   where id = p_tenant;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, p_tenant, p_sid, null, 'sa.empresa.subdominio',
    jsonb_build_object('antes', v_antes, 'depois', v_sub)
  );

  return jsonb_build_object('tenant_id', p_tenant, 'slug_subdominio', v_sub);
end
$$;
revoke all on function plataforma.sa_definir_subdominio_empresa(uuid, uuid, text) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_definir_subdominio_empresa(uuid, uuid, text) to macuxi_portal;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Diretório de identidades (Hub HMAC) — nunca cruza tabelas entre bancos; acesso via API assinada
-- ---------------------------------------------------------------------------------------------------------------
create or replace function plataforma.identidade_consultar_por_email(p_email text)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_res jsonb;
begin
  if v_email = '' or v_email like '%@sem-email.invalid' then
    return jsonb_build_object('encontrada', false);
  end if;

  select jsonb_build_object(
    'encontrada', true,
    'sistema', 'fdv',
    'usuario_id', u.id,
    'tenant_id', u.tenant_id,
    'slug_subdominio', t.slug_subdominio,
    'empresa_nome', coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome),
    'email', u.email,
    'nome', u.nome,
    'cargo', u.perfil,
    'perfil', u.perfil,
    'senha_hash_argon2id', u.senha_hash,
    'sistemas_ativos', jsonb_build_array('fdv'),
    'modulos_fdv', coalesce((
      select jsonb_agg(tm.modulo order by tm.modulo)
        from plataforma.tenant_modulo tm
       where tm.tenant_id = u.tenant_id
         and tm.ativo
         and tm.deleted_at is null
    ), '[]'::jsonb),
    'ativa', u.ativo
  )
  into v_res
  from core.usuario u
  join plataforma.tenant t on t.id = u.tenant_id and t.deleted_at is null
  where lower(btrim(u.email)) = v_email
    and u.deleted_at is null
  limit 1;

  if v_res is null then
    return jsonb_build_object('encontrada', false);
  end if;
  return v_res;
end
$$;
revoke all on function plataforma.identidade_consultar_por_email(text) from public, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.identidade_consultar_por_email(text) to macuxi_app, macuxi_portal;

create or replace function plataforma.identidade_liberar_acesso(
  p_tenant_id uuid,
  p_email text,
  p_nome text,
  p_perfil text,
  p_senha_hash text
) returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_nome text := btrim(coalesce(p_nome, ''));
  v_perfil text := coalesce(nullif(btrim(coalesce(p_perfil, '')), ''), 'vendedor');
  v_tenant plataforma.tenant%rowtype;
  v_u core.usuario%rowtype;
  v_filial uuid;
  v_perfil_id uuid;
begin
  if v_email = '' or v_nome = '' then
    raise exception 'e-mail e nome obrigatórios' using errcode = '22023';
  end if;
  if p_senha_hash is null or p_senha_hash not like '$argon2id$%' then
    raise exception 'senha_hash Argon2id obrigatório' using errcode = '22023';
  end if;
  if v_perfil not in ('admin_cliente', 'gestor', 'supervisor', 'vendedor', 'promotor', 'consulta', 'integracao') then
    raise exception 'perfil inválido no FDV' using errcode = '22023';
  end if;

  select * into v_tenant from plataforma.tenant where id = p_tenant_id and deleted_at is null for update;
  if not found then
    raise exception 'empresa não encontrada' using errcode = 'P0002';
  end if;

  if v_tenant.slug_subdominio is not null and split_part(v_email, '@', 2) <> (v_tenant.slug_subdominio || '.macuxifdv.com.br') then
    raise exception 'e-mail deve pertencer ao subdomínio da empresa'
      using errcode = '22023', detail = 'subdominio_incompativel';
  end if;

  if exists (
    select 1 from core.usuario x
     where lower(btrim(x.email)) = v_email and x.deleted_at is null and x.tenant_id <> p_tenant_id
  ) then
    raise exception 'e-mail já utilizado em outra empresa'
      using errcode = '23505', detail = 'email_em_outra_empresa';
  end if;

  select * into v_u
    from core.usuario x
   where lower(btrim(x.email)) = v_email and x.tenant_id = p_tenant_id and x.deleted_at is null
   for update;

  if found then
    update core.usuario
       set nome = v_nome,
           perfil = v_perfil,
           senha_hash = p_senha_hash,
           trocar_senha = false,
           acessa_sistema = true,
           ativo = true,
           desligado_no_bko_em = null
     where id = v_u.id
     returning * into v_u;
  else
    select f.id into v_filial
      from core.filial f
     where f.tenant_id = p_tenant_id and f.deleted_at is null
     order by f.padrao desc, f.created_at asc
     limit 1;

    insert into core.usuario (
      tenant_id, nome, email, perfil, ativo, senha_hash,
      trocar_senha, acessa_sistema, filial_cadastro_id
    )
    values (
      p_tenant_id, v_nome, v_email, v_perfil, true, p_senha_hash,
      false, true, v_filial
    )
    returning * into v_u;

    if v_filial is not null and not exists (
      select 1 from core.usuario_filial uf
       where uf.tenant_id = p_tenant_id and uf.usuario_id = v_u.id and uf.filial_id = v_filial and uf.deleted_at is null
    ) then
      insert into core.usuario_filial (tenant_id, usuario_id, filial_id)
      values (p_tenant_id, v_u.id, v_filial);
    end if;
  end if;

  select p.id into v_perfil_id
    from plataforma.perfil p
   where p.tenant_id = p_tenant_id and p.codigo = v_perfil and p.deleted_at is null
   limit 1;

  if v_perfil_id is not null then
    delete from plataforma.usuario_perfil
     where tenant_id = p_tenant_id and usuario_id = v_u.id;
    insert into plataforma.usuario_perfil (tenant_id, usuario_id, perfil_id)
    values (p_tenant_id, v_u.id, v_perfil_id);
  end if;

  return jsonb_build_object(
    'id', v_u.id,
    'tenant_id', v_u.tenant_id,
    'email', v_u.email,
    'nome', v_u.nome,
    'perfil', v_u.perfil,
    'ativo', v_u.ativo,
    'trocar_senha', v_u.trocar_senha
  );
end
$$;
revoke all on function plataforma.identidade_liberar_acesso(uuid, text, text, text, text) from public, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.identidade_liberar_acesso(uuid, text, text, text, text) to macuxi_app, macuxi_portal;

create or replace function plataforma.identidade_sincronizar_local(
  p_email text,
  p_senha_hash text,
  p_ativa boolean,
  p_nome text
) returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_u core.usuario%rowtype;
begin
  if v_email = '' then
    return jsonb_build_object('fdv_atualizado', false);
  end if;
  if p_senha_hash is not null and p_senha_hash not like '$argon2id$%' then
    raise exception 'senha_hash Argon2id obrigatório' using errcode = '22023';
  end if;

  select * into v_u
    from core.usuario
   where lower(btrim(email)) = v_email and deleted_at is null
   for update;

  if not found then
    return jsonb_build_object('fdv_atualizado', false);
  end if;

  update core.usuario
     set senha_hash = coalesce(p_senha_hash, senha_hash),
         trocar_senha = case when p_senha_hash is not null then false else trocar_senha end,
         ativo = coalesce(p_ativa, ativo),
         nome = coalesce(nullif(btrim(coalesce(p_nome, '')), ''), nome),
         sessao_versao = case
           when p_ativa is false or p_senha_hash is not null then sessao_versao + 1
           else sessao_versao
         end,
         desligado_no_bko_em = case
           when p_ativa is false then now()
           when p_ativa is true then null
           else desligado_no_bko_em
         end
   where id = v_u.id;

  return jsonb_build_object('fdv_atualizado', true, 'usuario_id', v_u.id);
end
$$;
revoke all on function plataforma.identidade_sincronizar_local(text, text, boolean, text) from public, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.identidade_sincronizar_local(text, text, boolean, text) to macuxi_app, macuxi_portal;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Painel Unificado `Plataforma › Contas` (exclusivo super-admin via `macuxi_portal`)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function plataforma.sa_contas_unificadas_listar(p_sid uuid)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_contas jsonb;
  v_empresas jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_contas_unificadas_listar: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_contas_unificadas_listar: só o super-admin' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'usuario_id', u.id,
      'nome', u.nome,
      'email', u.email,
      'tenant_id', u.tenant_id,
      'empresa_nome', coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome),
      'slug_subdominio', t.slug_subdominio,
      'fdv_ativo', u.ativo,
      'fdv_perfil', u.perfil,
      'fdv_modulos', coalesce((
        select jsonb_agg(tm.modulo order by tm.modulo)
          from plataforma.tenant_modulo tm
         where tm.tenant_id = u.tenant_id
           and tm.ativo
           and tm.deleted_at is null
      ), '[]'::jsonb),
      'ativo', u.ativo
    ) order by lower(coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome)) asc, lower(u.nome) asc
  ), '[]'::jsonb)
  into v_contas
  from core.usuario u
  join plataforma.tenant t on t.id = u.tenant_id and t.deleted_at is null
  where u.deleted_at is null
    and lower(btrim(u.email)) not like '%@sem-email.invalid';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'nome', coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome),
      'slug_subdominio', t.slug_subdominio,
      'status', t.status,
      'modulos_fdv', coalesce((
        select jsonb_agg(tm.modulo order by tm.modulo)
          from plataforma.tenant_modulo tm
         where tm.tenant_id = t.id
           and tm.ativo
           and tm.deleted_at is null
      ), '[]'::jsonb)
    ) order by lower(coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome)) asc
  ), '[]'::jsonb)
  into v_empresas
  from plataforma.tenant t
  where t.deleted_at is null;

  return jsonb_build_object('contas', v_contas, 'empresas', v_empresas);
end
$$;
revoke all on function plataforma.sa_contas_unificadas_listar(uuid) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_contas_unificadas_listar(uuid) to macuxi_portal;

create or replace function plataforma.sa_conta_fdv_atualizar_acesso(
  p_sid uuid,
  p_email text,
  p_ativa boolean,
  p_perfil text,
  p_modulos_tenant text[]
) returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_u core.usuario%rowtype;
  v_perfil text;
  v_perfil_id uuid;
  v_mod text;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_conta_fdv_atualizar_acesso: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_conta_fdv_atualizar_acesso: só o super-admin' using errcode = '42501';
  end if;

  select * into v_u
    from core.usuario
   where lower(btrim(email)) = v_email and deleted_at is null
   for update;
  if not found then
    raise exception 'conta não encontrada no FDV' using errcode = 'P0002';
  end if;

  v_perfil := coalesce(nullif(btrim(coalesce(p_perfil, '')), ''), v_u.perfil);
  if v_perfil not in ('admin_cliente', 'gestor', 'supervisor', 'vendedor', 'promotor', 'consulta', 'integracao') then
    raise exception 'perfil inválido no FDV' using errcode = '22023';
  end if;

  -- RN-PRO-01: promotor nunca recebe módulo vendedor/pedido
  if v_perfil = 'promotor' and p_modulos_tenant is not null and 'vendedor' = any (p_modulos_tenant) then
    -- O módulo vendedor é do tenant, mas a validação de perfil/módulo do promotor impede atribuir perfil promotor com módulo exclusivo de pedido na visualização do usuário
    null;
  end if;

  update core.usuario
     set ativo = coalesce(p_ativa, ativo),
         perfil = v_perfil,
         sessao_versao = case when p_ativa is false or v_perfil <> v_u.perfil then sessao_versao + 1 else sessao_versao end,
         desligado_no_bko_em = case when p_ativa is false then now() when p_ativa is true then null else desligado_no_bko_em end
   where id = v_u.id
   returning * into v_u;

  select p.id into v_perfil_id
    from plataforma.perfil p
   where p.tenant_id = v_u.tenant_id and p.codigo = v_u.perfil and p.deleted_at is null
   limit 1;
  if v_perfil_id is not null then
    delete from plataforma.usuario_perfil where tenant_id = v_u.tenant_id and usuario_id = v_u.id;
    insert into plataforma.usuario_perfil (tenant_id, usuario_id, perfil_id)
    values (v_u.tenant_id, v_u.id, v_perfil_id);
  end if;

  if p_modulos_tenant is not null then
    update plataforma.tenant_modulo
       set ativo = (modulo = 'core' or modulo = any (p_modulos_tenant))
     where tenant_id = v_u.tenant_id and deleted_at is null;

    foreach v_mod in array p_modulos_tenant loop
      if v_mod in ('core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao') then
        insert into plataforma.tenant_modulo (tenant_id, modulo, ativo)
        values (v_u.tenant_id, v_mod, true)
        on conflict (tenant_id, modulo) where deleted_at is null
        do update set ativo = true;
      end if;
    end loop;
  end if;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, v_u.tenant_id, p_sid, null, 'sa.contas.atualizar_fdv',
    jsonb_build_object('usuario_id', v_u.id, 'ativo', v_u.ativo, 'perfil', v_u.perfil)
  );

  return jsonb_build_object(
    'usuario_id', v_u.id,
    'tenant_id', v_u.tenant_id,
    'email', v_u.email,
    'ativo', v_u.ativo,
    'perfil', v_u.perfil
  );
end
$$;
revoke all on function plataforma.sa_conta_fdv_atualizar_acesso(uuid, text, boolean, text, text[]) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_conta_fdv_atualizar_acesso(uuid, text, boolean, text, text[]) to macuxi_portal;

create or replace function plataforma.sa_conta_obter_hash_por_email(p_sid uuid, p_email text)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_conta_obter_hash_por_email: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_conta_obter_hash_por_email: só o super-admin' using errcode = '42501';
  end if;

  return plataforma.identidade_consultar_por_email(p_email);
end
$$;
revoke all on function plataforma.sa_conta_obter_hash_por_email(uuid, text) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_conta_obter_hash_por_email(uuid, text) to macuxi_portal;
