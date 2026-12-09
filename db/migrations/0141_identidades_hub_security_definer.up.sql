-- ===============================================================================================================
-- 0141 — Funções SECURITY DEFINER para Hub de Identidades FDV ↔ ERP sob RLS (T-0250)
--
-- O papel `macuxi_app` (usado pelo Hub HMAC `/integracao/v1/identidades/*`) tem RLS ativo em `plataforma.tenant`
-- e `core.usuario`. Estas duas funções SECURITY DEFINER permitem:
-- 1) resolver `tenant_id` pelo `slug_subdominio` normalizado;
-- 2) listar contas e empresas do FDV para consolidação no Painel Unificado `Plataforma › Contas` do ERP.
-- ===============================================================================================================

create or replace function plataforma.identidade_tenant_por_subdominio(p_slug_subdominio text)
  returns uuid
  language sql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
  select t.id
    from plataforma.tenant t
   where lower(t.slug_subdominio) = lower(btrim(coalesce(p_slug_subdominio, '')))
     and t.deleted_at is null
   limit 1
$$;
revoke all on function plataforma.identidade_tenant_por_subdominio(text) from public, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.identidade_tenant_por_subdominio(text) to macuxi_app, macuxi_portal;

create or replace function plataforma.identidade_listar_contas_hub()
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_contas jsonb;
  v_empresas jsonb;
begin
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
    ) order by lower(coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome)), lower(u.nome)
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
    ) order by lower(coalesce(nullif(btrim(t.nome_fantasia), ''), t.nome))
  ), '[]'::jsonb)
  into v_empresas
  from plataforma.tenant t
  where t.deleted_at is null;

  return jsonb_build_object('contas', v_contas, 'empresas', v_empresas);
end
$$;
revoke all on function plataforma.identidade_listar_contas_hub() from public, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.identidade_listar_contas_hub() to macuxi_app, macuxi_portal;
