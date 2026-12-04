-- 0121_sa_ultima_empresa_funcoes (up) — Paridade ERP ↔ FDV (PR1b): funções SECURITY DEFINER do portal (`macuxi_portal`)
-- para leitura e persistência segura de `plataforma.super_admin.ultima_empresa_id` (criada na 0120).
--
-- Como `plataforma.super_admin` está em TABELAS_SO_POR_FUNCAO (0035/0038), `macuxi_portal`, `macuxi_app` e `macuxi_worker`
-- recebem 42501 em SELECT/UPDATE direto na tabela. Ambas as funções recebem `p_sid uuid` (sessão do portal), validam a
-- sessão via `plataforma.sa_sessao_valida(p_sid)`, exigem `super_admin` ativo e conferem empresa existente/ativa.
-- Caminho de volta: 0121_sa_ultima_empresa_funcoes.down.sql.

create function plataforma.sa_ultima_empresa_super_admin(p_sid uuid)
  returns uuid
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_empresa uuid;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ultima_empresa_super_admin: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ultima_empresa_super_admin: só o super-admin' using errcode = '42501';
  end if;
  select case when t.id is not null and t.status = 'ativo' and t.deleted_at is null then s.ultima_empresa_id else null end
    into v_empresa
    from plataforma.super_admin s
    left join plataforma.tenant t on t.id = s.ultima_empresa_id
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  return v_empresa;
end
$$;
revoke all on function plataforma.sa_ultima_empresa_super_admin(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_ultima_empresa_super_admin(uuid) to macuxi_portal;

create function plataforma.sa_definir_ultima_empresa(p_sid uuid, p_empresa_id uuid)
  returns uuid
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_gravada uuid;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_definir_ultima_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_definir_ultima_empresa: só o super-admin' using errcode = '42501';
  end if;
  if p_empresa_id is null then
    raise exception 'sa_definir_ultima_empresa: empresa obrigatória' using errcode = '22023';
  end if;
  if not exists (
    select 1 from plataforma.tenant t
     where t.id = p_empresa_id and t.status = 'ativo' and t.deleted_at is null
  ) then
    raise exception 'sa_definir_ultima_empresa: empresa não encontrada ou inativa' using errcode = 'P0002', hint = 'TENANT_NAO_ENCONTRADO';
  end if;
  update plataforma.super_admin s
     set ultima_empresa_id = p_empresa_id
   where s.id = v_sa and s.deleted_at is null and s.ativo
  returning s.ultima_empresa_id into v_gravada;
  if v_gravada is null then
    raise exception 'sa_definir_ultima_empresa: super-admin inativo' using errcode = '28000';
  end if;
  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_empresa_id, 'sa.empresa.ultima', '{}'::jsonb);
  return v_gravada;
end
$$;
revoke all on function plataforma.sa_definir_ultima_empresa(uuid, uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_definir_ultima_empresa(uuid, uuid) to macuxi_portal;
