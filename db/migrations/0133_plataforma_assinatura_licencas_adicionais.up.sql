-- 0133_plataforma_assinatura_licencas_adicionais (up) — licenças adicionais do pacote (+15% sem mudar o plano) e
-- persistência da Nova Tela de Licenças (Superadmin e BKO):
-- 1. plataforma.licencas_adicionais_validas(jsonb): valida objeto JSON com chaves em ('vendedor', 'gestor', 'bko') e
--    valores inteiros 0..100000 (IMMUTABLE, SECURITY INVOKER).
-- 2. plataforma.assinatura.licencas_adicionais e plataforma.assinatura_historico.(licencas_adicionais_anteriores,
--    licencas_adicionais): colunas aditivas jsonb not null default '{}'::jsonb com CHECK.
-- 3. Sobrecargas plataforma.contratadas_do_plano(plano, adicionais, licencas_adicionais) e
--    plataforma.situacao_das_licencas(plano, adicionais, tenant, licencas_adicionais), mantendo compatibilidade com as
--    assinaturas da 0086.
-- 4. licencas_do_tenant(), sa_assinatura_da_empresa() e sa_trocar_plano() passam a considerar licencas_adicionais
--    (trava RN-PLA-04, leitura da ficha e gravação no portal sem alterar o plano).
-- 5. plataforma.planos_ativos_bko() e plataforma.atualizar_assinatura_bko(usuario, payload, request_id) (SECURITY DEFINER,
--    EXECUTE só ao macuxi_app, sempre isoladas por plataforma.tenant_atual()): permitem ao BKO (/empresa/licencas)
--    alterar licenças adicionais, módulos avulsos e trocar plano respeitando RN-PLA-05 e gravando histórico e auditoria.
--
-- Caminho de volta: 0133_plataforma_assinatura_licencas_adicionais.down.sql.

-- 1. Validador imutável de licencas_adicionais -------------------------------------------------------------------------------
create function plataforma.licencas_adicionais_validas(p jsonb)
  returns boolean
  language sql immutable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select p is not null
       and jsonb_typeof(p) = 'object'
       and not exists (
         select 1
           from jsonb_each(p) e(k, v)
          where e.k not in ('vendedor', 'gestor', 'bko')
             or jsonb_typeof(e.v) <> 'number'
             or (e.v #>> '{}') !~ '^[0-9]{1,6}$'
             or (e.v #>> '{}')::integer not between 0 and 100000
       )
  $$;
revoke all on function plataforma.licencas_adicionais_validas(jsonb) from public;
grant execute on function plataforma.licencas_adicionais_validas(jsonb) to macuxi_app, macuxi_portal, macuxi_leitura;

-- 2. Colunas aditivas em assinatura e assinatura_historico -------------------------------------------------------------------
alter table plataforma.assinatura add column licencas_adicionais jsonb not null default '{}'::jsonb;
alter table plataforma.assinatura add constraint assinatura_licencas_adicionais_valido check (plataforma.licencas_adicionais_validas(licencas_adicionais));

alter table plataforma.assinatura_historico add column licencas_adicionais_anteriores jsonb not null default '{}'::jsonb;
alter table plataforma.assinatura_historico add column licencas_adicionais jsonb not null default '{}'::jsonb;
alter table plataforma.assinatura_historico add constraint assinatura_historico_licencas_adicionais_valido check (
  plataforma.licencas_adicionais_validas(licencas_adicionais_anteriores)
  and plataforma.licencas_adicionais_validas(licencas_adicionais)
);

-- 3. contratadas_do_plano e situacao_das_licencas com licencas_adicionais ----------------------------------------------------
create function plataforma.contratadas_do_plano(
  p_plano plataforma.plano,
  p_adicionais jsonb,
  p_licencas_adicionais jsonb
)
  returns table (item text, contratadas integer)
  language sql immutable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with pedidos as (
      select x.value ->> 'adicional' as adicional, sum((x.value ->> 'quantidade')::integer)::integer as quantidade
        from jsonb_array_elements(coalesce(p_adicionais, '[]'::jsonb)) x
       group by 1
    ),
    extras_pacote as (
      select e.k as item, (e.v #>> '{}')::integer as quantidade
        from jsonb_each(coalesce(p_licencas_adicionais, '{}'::jsonb)) e(k, v)
       where e.k in ('vendedor', 'gestor', 'bko')
    ),
    vendidos as (
      select x.value ->> 'adicional' as adicional,
             case when jsonb_typeof(x.value -> 'incluidos') = 'number' then (x.value ->> 'incluidos')::integer
                  when x.value ? 'incluidos' then null
                  else 0 end as incluidos
        from jsonb_array_elements(coalesce(p_plano.adicionais, '[]'::jsonb)) x
    ),
    por_usuario (adicional, limite) as (
      select m.adicional,
             case when exists (select 1 from vendidos v where v.adicional = m.adicional)
                    then (select v.incluidos from vendidos v where v.adicional = m.adicional limit 1)
                  when m.adicional = any (p_plano.modulos) then null
                  else 0 end
        from unnest(array['pesquisa', 'treinamento']) as m (adicional)
    ),
    base (n, item, limite) as (
      values (1, 'vendedor', p_plano.licenca_vendedor),
             (2, 'gestor', p_plano.licenca_gestor),
             (3, 'bko', p_plano.licenca_bko),
             (4, 'promotor', p_plano.licenca_promotor),
             (5, 'pesquisa', (select pu.limite from por_usuario pu where pu.adicional = 'pesquisa')),
             (6, 'treinamento', (select pu.limite from por_usuario pu where pu.adicional = 'treinamento'))
    )
    select b.item,
           (b.limite
            + case when b.n <= 3 then coalesce((select ep.quantidade from extras_pacote ep where ep.item = b.item), 0)
                   else coalesce((select pe.quantidade from pedidos pe where pe.adicional = b.item), 0) end)::integer
      from base b
     order by b.n
  $$;
revoke all on function plataforma.contratadas_do_plano(plataforma.plano, jsonb, jsonb) from public, macuxi_worker, macuxi_portal;
grant execute on function plataforma.contratadas_do_plano(plataforma.plano, jsonb, jsonb) to macuxi_app;

create function plataforma.situacao_das_licencas(
  p_plano plataforma.plano,
  p_adicionais jsonb,
  p_tenant uuid,
  p_licencas_adicionais jsonb
)
  returns table (item text, contratadas integer, em_uso integer, n bigint)
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select c.item, c.contratadas, u.em_uso, c.n
      from plataforma.contratadas_do_plano(p_plano, p_adicionais, p_licencas_adicionais) with ordinality as c (item, contratadas, n)
      join plataforma.licencas_em_uso(p_tenant) u on u.item = c.item
     order by c.n
  $$;
revoke all on function plataforma.situacao_das_licencas(plataforma.plano, jsonb, uuid, jsonb) from public, macuxi_worker, macuxi_portal;
grant execute on function plataforma.situacao_das_licencas(plataforma.plano, jsonb, uuid, jsonb) to macuxi_app;

-- 4. Atualiza licencas_do_tenant, sa_assinatura_da_empresa e sa_trocar_plano -------------------------------------------------
create or replace function plataforma.licencas_do_tenant()
  returns table (item text, contratadas integer, em_uso integer, teste_ate text, paga boolean)
  language plpgsql volatile security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_a record;
begin
  select a.id, a.tenant_id, a.plano_id, a.adicionais, a.licencas_adicionais, a.teste_ate, a.paga into v_a
    from plataforma.assinatura a
   where a.tenant_id = plataforma.tenant_atual() and a.deleted_at is null
   for no key update;
  if not found then
    return;
  end if;
  return query
    select l.item, l.contratadas, l.em_uso, to_char(v_a.teste_ate, 'YYYY-MM-DD'), v_a.paga
      from plataforma.plano pl
      cross join lateral plataforma.situacao_das_licencas(pl, v_a.adicionais, v_a.tenant_id, v_a.licencas_adicionais) l
     where pl.id = v_a.plano_id
     order by l.n;
end
$$;

create or replace function plataforma.sa_assinatura_da_empresa(p_sid uuid, p_tenant uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_t uuid;
  v_a record;
  v_pl plataforma.plano;
  v_lic jsonb;
begin
  select v.tipo, v.super_admin_id, v.tenant_id into v_tipo, v_sa, v_t from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_assinatura_da_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if p_tenant is null then
    raise exception 'sa_assinatura_da_empresa: tenant obrigatório' using errcode = '22023';
  end if;
  if not ((v_tipo = 'super_admin' and v_sa is not null) or (v_tipo = 'admin_cliente' and v_t is not null and v_t = p_tenant)) then
    raise exception 'sa_assinatura_da_empresa: só a empresa da sessão' using errcode = '42501';
  end if;

  select a.tenant_id, a.plano_id, a.ciclo, a.adicionais, a.licencas_adicionais, a.teste_ate, a.paga, a.created_at, a.updated_at into v_a
    from plataforma.assinatura a
    join plataforma.tenant t on t.id = a.tenant_id and t.deleted_at is null
   where a.tenant_id = p_tenant and a.deleted_at is null;
  if not found then
    raise exception 'sa_assinatura_da_empresa: a empresa não tem assinatura' using errcode = 'P0002';
  end if;
  select pl.* into v_pl from plataforma.plano pl where pl.id = v_a.plano_id;

  select jsonb_agg(jsonb_build_object('item', l.item, 'contratadas', l.contratadas, 'em_uso', l.em_uso) order by l.n)
    into v_lic
    from plataforma.situacao_das_licencas(v_pl, v_a.adicionais, p_tenant, v_a.licencas_adicionais) l;

  return jsonb_build_object(
    'tenant_id', p_tenant,
    'plano', plataforma.plano_json(v_pl),
    'ciclo', v_a.ciclo,
    'adicionais', v_a.adicionais,
    'teste_ate', to_char(v_a.teste_ate, 'YYYY-MM-DD'),
    'paga', v_a.paga,
    'desde', to_char(v_a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'atualizada_em', to_char(v_a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'licencas', v_lic
  );
end
$$;

create or replace function plataforma.sa_trocar_plano(p_sid uuid, p_tenant uuid, p jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_codigo text;
  v_ciclo text;
  v_pedido uuid;
  v_a jsonb;
  v_vistos text[] := '{}';
  v_pedidos_mod text[] := '{}';
  v_vendidos text[];
  v_lic_adic jsonb := '{}'::jsonb;
  v_atual record;
  v_novo plataforma.plano;
  v_anterior text;
  v_mods text[];
  v_m text;
  v_n int;
  v_ligados text[] := '{}';
  v_problemas text;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_trocar_plano: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_trocar_plano: só o super-admin' using errcode = '42501';
  end if;

  if p_tenant is null then
    raise exception 'sa_trocar_plano: tenant obrigatório' using errcode = '22023';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'sa_trocar_plano: a entrada deve ser um objeto JSON' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('plano', 'ciclo', 'adicionais', 'licencas_adicionais', 'pedido_id', 'modulos')) then
    raise exception 'sa_trocar_plano: chave fora do contrato' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'plano') is distinct from 'string' or (p ->> 'plano') !~ '^[a-z][a-z0-9_]{1,29}$' then
    raise exception 'sa_trocar_plano: plano inválido (código do plano)' using errcode = '22023';
  end if;
  v_codigo := p ->> 'plano';
  if jsonb_typeof(p -> 'ciclo') is distinct from 'string' or (p ->> 'ciclo') not in ('mensal', 'anual') then
    raise exception 'sa_trocar_plano: ciclo deve ser mensal ou anual' using errcode = '22023';
  end if;
  v_ciclo := p ->> 'ciclo';
  if jsonb_typeof(p -> 'pedido_id') is distinct from 'string'
     or (p ->> 'pedido_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'sa_trocar_plano: pedido_id deve ser UUID' using errcode = '22023';
  end if;
  v_pedido := (p ->> 'pedido_id')::uuid;
  if coalesce(jsonb_typeof(p -> 'adicionais'), 'null') <> 'array' or jsonb_array_length(p -> 'adicionais') > 3 then
    raise exception 'sa_trocar_plano: adicionais deve ser uma lista de até 3' using errcode = '22023';
  end if;
  for v_a in select x.value from jsonb_array_elements(p -> 'adicionais') x loop
    if jsonb_typeof(v_a) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_a) k where k not in ('adicional', 'quantidade'))
       or coalesce(v_a ->> 'adicional', '') not in ('promotor', 'pesquisa', 'treinamento')
       or jsonb_typeof(v_a -> 'quantidade') is distinct from 'number'
       or (v_a ->> 'quantidade') !~ '^[0-9]{1,6}$'
       or (v_a ->> 'quantidade')::integer not between 1 and 100000 then
      raise exception 'sa_trocar_plano: adicional inválido ({ adicional: promotor | pesquisa | treinamento, quantidade: 1..100000 })'
        using errcode = '22023';
    end if;
    if (v_a ->> 'adicional') = any (v_vistos) then
      raise exception 'sa_trocar_plano: adicional repetido: %', v_a ->> 'adicional' using errcode = '22023';
    end if;
    v_vistos := v_vistos || (v_a ->> 'adicional');
  end loop;
  if p ? 'licencas_adicionais' and jsonb_typeof(p -> 'licencas_adicionais') <> 'null' then
    if not plataforma.licencas_adicionais_validas(p -> 'licencas_adicionais') then
      raise exception 'sa_trocar_plano: licencas_adicionais inválidas ({ vendedor?, gestor?, bko?: 0..100000 })' using errcode = '22023';
    end if;
    select coalesce(jsonb_object_agg(e.k, (e.v #>> '{}')::integer), '{}'::jsonb) into v_lic_adic
      from jsonb_each(p -> 'licencas_adicionais') e(k, v)
     where (e.v #>> '{}')::integer > 0;
  end if;
  if coalesce(jsonb_typeof(p -> 'modulos'), 'null') <> 'array' or jsonb_array_length(p -> 'modulos') > 8 then
    raise exception 'sa_trocar_plano: modulos deve ser uma lista de até 8' using errcode = '22023';
  end if;
  for v_a in select x.value from jsonb_array_elements(p -> 'modulos') x loop
    if jsonb_typeof(v_a) <> 'string'
       or (v_a #>> '{}') not in ('core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao') then
      raise exception 'sa_trocar_plano: módulo fora do contrato' using errcode = '22023';
    end if;
    if (v_a #>> '{}') = any (v_pedidos_mod) then
      raise exception 'sa_trocar_plano: módulo repetido: %', v_a #>> '{}' using errcode = '22023';
    end if;
    v_pedidos_mod := v_pedidos_mod || (v_a #>> '{}');
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('plataforma.assinatura:' || p_tenant::text, 0));
  if not exists (select 1 from plataforma.tenant t where t.id = p_tenant and t.deleted_at is null) then
    raise exception 'sa_trocar_plano: empresa não encontrada' using errcode = 'P0002';
  end if;
  select a.id, a.plano_id, a.ciclo, a.adicionais, a.licencas_adicionais into v_atual
    from plataforma.assinatura a
   where a.tenant_id = p_tenant and a.deleted_at is null
   for update;
  if not found then
    raise exception 'sa_trocar_plano: a empresa não tem assinatura' using errcode = 'P0002';
  end if;
  select pl.codigo into v_anterior from plataforma.plano pl where pl.id = v_atual.plano_id;

  if exists (select 1 from plataforma.assinatura_historico h where h.tenant_id = p_tenant and h.pedido_id = v_pedido) then
    perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_tenant, 'sa.assinatura.trocar',
      jsonb_build_object('plano', v_codigo, 'plano_anterior', v_anterior, 'ciclo', v_ciclo, 'resultado', 'existente'));
    return jsonb_build_object('resultado', 'existente', 'modulos_ligados', '[]'::jsonb);
  end if;

  select pl.* into v_novo from plataforma.plano pl where pl.codigo = v_codigo and pl.deleted_at is null;
  if not found then
    raise exception 'sa_trocar_plano: plano não encontrado no catálogo' using errcode = '22023', hint = 'PLANO_DESCONHECIDO';
  end if;
  if not v_novo.ativo then
    raise exception 'sa_trocar_plano: o plano não está mais à venda' using errcode = '22023', hint = 'PLANO_INATIVO';
  end if;
  select coalesce(array_agg(x.value ->> 'adicional'), '{}') into v_vendidos from jsonb_array_elements(v_novo.adicionais) x;
  if not (v_vistos <@ v_vendidos) then
    raise exception 'sa_trocar_plano: o plano não vende um dos adicionais pedidos' using errcode = '22023', hint = 'ADICIONAL_FORA_DO_PLANO';
  end if;

  select coalesce(array_agg(m.modulo order by m.n), '{}') into v_mods
    from unnest(array['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'])
         with ordinality as m (modulo, n)
   where m.modulo in ('core', 'integracao') or m.modulo = any (v_novo.modulos) or m.modulo = any (v_vistos);
  if not (v_mods <@ v_pedidos_mod and v_pedidos_mod <@ v_mods) then
    raise exception 'sa_trocar_plano: os módulos pedidos não são os do plano e dos adicionais' using errcode = '22023', hint = 'MODULOS_FORA_DO_PLANO';
  end if;

  select string_agg(format('%s: %s em uso, %s contratadas', l.item, l.em_uso, l.contratadas), '; ' order by l.n)
    into v_problemas
    from plataforma.situacao_das_licencas(v_novo, p -> 'adicionais', p_tenant, v_lic_adic) l
   where l.contratadas is not null and l.em_uso > l.contratadas;
  if v_problemas is not null then
    raise exception 'sa_trocar_plano: o plano fica abaixo do uso (%)', v_problemas using errcode = '22023', hint = 'PLANO_ABAIXO_DO_USO';
  end if;

  update plataforma.assinatura
     set plano_id = v_novo.id,
         ciclo = v_ciclo,
         adicionais = p -> 'adicionais',
         licencas_adicionais = v_lic_adic
   where id = v_atual.id;

  foreach v_m in array v_mods loop
    insert into plataforma.tenant_modulo (tenant_id, modulo, ativo, licencas, ativado_em)
    values (p_tenant, v_m, true, null, now())
    on conflict (tenant_id, modulo) where deleted_at is null do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then
      update plataforma.tenant_modulo tm
         set ativo = true, ativado_em = now(), desativado_em = null
       where tm.tenant_id = p_tenant and tm.modulo = v_m and tm.deleted_at is null and not tm.ativo;
      get diagnostics v_n = row_count;
    end if;
    if v_n > 0 then
      v_ligados := v_ligados || v_m;
    end if;
  end loop;

  insert into plataforma.assinatura_historico (
    tenant_id, assinatura_id, pedido_id, plano_anterior_id, plano_id, ciclo_anterior, ciclo,
    adicionais_anteriores, adicionais, licencas_adicionais_anteriores, licencas_adicionais, modulos_ligados, super_admin_id
  )
  values (
    p_tenant, v_atual.id, v_pedido, v_atual.plano_id, v_novo.id, v_atual.ciclo, v_ciclo,
    v_atual.adicionais, p -> 'adicionais', v_atual.licencas_adicionais, v_lic_adic, v_ligados, v_sa
  );

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_tenant, 'sa.assinatura.trocar',
    jsonb_build_object('plano', v_codigo, 'plano_anterior', v_anterior, 'ciclo', v_ciclo,
                       'resultado', 'trocada', 'modulos_ligados', to_jsonb(v_ligados))
    || case when v_lic_adic <> '{}'::jsonb then jsonb_build_object('licencas_adicionais', v_lic_adic) else '{}'::jsonb end);
  return jsonb_build_object('resultado', 'trocada', 'modulos_ligados', to_jsonb(v_ligados));
end
$$;

-- 5. Funções do BKO (/empresa/licencas, macuxi_app sob tenant_atual()) -------------------------------------------------------
create function plataforma.planos_ativos_bko()
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
begin
  if v_tenant is null then
    raise exception 'planos_ativos_bko: contexto de empresa obrigatório' using errcode = '42501';
  end if;
  return jsonb_build_object('itens', coalesce((
    select jsonb_agg(plataforma.plano_json(pl) order by pl.ordem, pl.codigo)
      from plataforma.plano pl
     where pl.deleted_at is null
       and (pl.ativo or pl.id in (
         select a.plano_id from plataforma.assinatura a where a.tenant_id = v_tenant and a.deleted_at is null
       ))
  ), '[]'::jsonb));
end
$$;
revoke all on function plataforma.planos_ativos_bko() from public, macuxi_worker, macuxi_portal;
grant execute on function plataforma.planos_ativos_bko() to macuxi_app;

create function plataforma.atualizar_assinatura_bko(p_usuario uuid, p jsonb, p_request_id text default null)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_codigo text;
  v_ciclo text;
  v_pedido uuid;
  v_a jsonb;
  v_vistos text[] := '{}';
  v_pedidos_mod text[] := '{}';
  v_vendidos text[];
  v_lic_adic jsonb := '{}'::jsonb;
  v_atual record;
  v_novo plataforma.plano;
  v_anterior text;
  v_mods text[];
  v_m text;
  v_n int;
  v_ligados text[] := '{}';
  v_problemas text;
begin
  if v_tenant is null then
    raise exception 'atualizar_assinatura_bko: contexto de empresa obrigatório' using errcode = '42501';
  end if;
  if p_usuario is null then
    raise exception 'atualizar_assinatura_bko: usuário obrigatório' using errcode = '22023';
  end if;
  if not exists (
    select 1 from core.usuario u
     where u.id = p_usuario and u.tenant_id = v_tenant and u.ativo and u.deleted_at is null
  ) then
    raise exception 'atualizar_assinatura_bko: usuário não pertence à empresa' using errcode = '42501';
  end if;

  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'atualizar_assinatura_bko: a entrada deve ser um objeto JSON' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('plano', 'ciclo', 'adicionais', 'licencas_adicionais', 'pedido_id', 'modulos')) then
    raise exception 'atualizar_assinatura_bko: chave fora do contrato' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'plano') is distinct from 'string' or (p ->> 'plano') !~ '^[a-z][a-z0-9_]{1,29}$' then
    raise exception 'atualizar_assinatura_bko: plano inválido (código do plano)' using errcode = '22023';
  end if;
  v_codigo := p ->> 'plano';
  if jsonb_typeof(p -> 'ciclo') is distinct from 'string' or (p ->> 'ciclo') not in ('mensal', 'anual') then
    raise exception 'atualizar_assinatura_bko: ciclo deve ser mensal ou anual' using errcode = '22023';
  end if;
  v_ciclo := p ->> 'ciclo';
  if jsonb_typeof(p -> 'pedido_id') is distinct from 'string'
     or (p ->> 'pedido_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'atualizar_assinatura_bko: pedido_id deve ser UUID' using errcode = '22023';
  end if;
  v_pedido := (p ->> 'pedido_id')::uuid;
  if coalesce(jsonb_typeof(p -> 'adicionais'), 'null') <> 'array' or jsonb_array_length(p -> 'adicionais') > 3 then
    raise exception 'atualizar_assinatura_bko: adicionais deve ser uma lista de até 3' using errcode = '22023';
  end if;
  for v_a in select x.value from jsonb_array_elements(p -> 'adicionais') x loop
    if jsonb_typeof(v_a) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_a) k where k not in ('adicional', 'quantidade'))
       or coalesce(v_a ->> 'adicional', '') not in ('promotor', 'pesquisa', 'treinamento')
       or jsonb_typeof(v_a -> 'quantidade') is distinct from 'number'
       or (v_a ->> 'quantidade') !~ '^[0-9]{1,6}$'
       or (v_a ->> 'quantidade')::integer not between 1 and 100000 then
      raise exception 'atualizar_assinatura_bko: adicional inválido ({ adicional: promotor | pesquisa | treinamento, quantidade: 1..100000 })'
        using errcode = '22023';
    end if;
    if (v_a ->> 'adicional') = any (v_vistos) then
      raise exception 'atualizar_assinatura_bko: adicional repetido: %', v_a ->> 'adicional' using errcode = '22023';
    end if;
    v_vistos := v_vistos || (v_a ->> 'adicional');
  end loop;
  if p ? 'licencas_adicionais' and jsonb_typeof(p -> 'licencas_adicionais') <> 'null' then
    if not plataforma.licencas_adicionais_validas(p -> 'licencas_adicionais') then
      raise exception 'atualizar_assinatura_bko: licencas_adicionais inválidas ({ vendedor?, gestor?, bko?: 0..100000 })' using errcode = '22023';
    end if;
    select coalesce(jsonb_object_agg(e.k, (e.v #>> '{}')::integer), '{}'::jsonb) into v_lic_adic
      from jsonb_each(p -> 'licencas_adicionais') e(k, v)
     where (e.v #>> '{}')::integer > 0;
  end if;
  if coalesce(jsonb_typeof(p -> 'modulos'), 'null') <> 'array' or jsonb_array_length(p -> 'modulos') > 8 then
    raise exception 'atualizar_assinatura_bko: modulos deve ser uma lista de até 8' using errcode = '22023';
  end if;
  for v_a in select x.value from jsonb_array_elements(p -> 'modulos') x loop
    if jsonb_typeof(v_a) <> 'string'
       or (v_a #>> '{}') not in ('core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao') then
      raise exception 'atualizar_assinatura_bko: módulo fora do contrato' using errcode = '22023';
    end if;
    if (v_a #>> '{}') = any (v_pedidos_mod) then
      raise exception 'atualizar_assinatura_bko: módulo repetido: %', v_a #>> '{}' using errcode = '22023';
    end if;
    v_pedidos_mod := v_pedidos_mod || (v_a #>> '{}');
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('plataforma.assinatura:' || v_tenant::text, 0));
  select a.id, a.plano_id, a.ciclo, a.adicionais, a.licencas_adicionais into v_atual
    from plataforma.assinatura a
    join plataforma.tenant t on t.id = a.tenant_id and t.deleted_at is null
   where a.tenant_id = v_tenant and a.deleted_at is null
   for update of a;
  if not found then
    raise exception 'atualizar_assinatura_bko: a empresa não tem assinatura' using errcode = 'P0002';
  end if;
  select pl.codigo into v_anterior from plataforma.plano pl where pl.id = v_atual.plano_id;

  if exists (select 1 from plataforma.assinatura_historico h where h.tenant_id = v_tenant and h.pedido_id = v_pedido) then
    return jsonb_build_object('resultado', 'existente', 'modulos_ligados', '[]'::jsonb);
  end if;

  select pl.* into v_novo from plataforma.plano pl where pl.codigo = v_codigo and pl.deleted_at is null;
  if not found then
    raise exception 'atualizar_assinatura_bko: plano não encontrado no catálogo' using errcode = '22023', hint = 'PLANO_DESCONHECIDO';
  end if;
  if not v_novo.ativo and v_novo.id <> v_atual.plano_id then
    raise exception 'atualizar_assinatura_bko: o plano não está mais à venda' using errcode = '22023', hint = 'PLANO_INATIVO';
  end if;
  select coalesce(array_agg(x.value ->> 'adicional'), '{}') into v_vendidos from jsonb_array_elements(v_novo.adicionais) x;
  if not (v_vistos <@ v_vendidos) then
    raise exception 'atualizar_assinatura_bko: o plano não vende um dos adicionais pedidos' using errcode = '22023', hint = 'ADICIONAL_FORA_DO_PLANO';
  end if;

  select coalesce(array_agg(m.modulo order by m.n), '{}') into v_mods
    from unnest(array['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'])
         with ordinality as m (modulo, n)
   where m.modulo in ('core', 'integracao') or m.modulo = any (v_novo.modulos) or m.modulo = any (v_vistos);
  if not (v_mods <@ v_pedidos_mod and v_pedidos_mod <@ v_mods) then
    raise exception 'atualizar_assinatura_bko: os módulos pedidos não são os do plano e dos adicionais' using errcode = '22023', hint = 'MODULOS_FORA_DO_PLANO';
  end if;

  select string_agg(format('%s: %s em uso, %s contratadas', l.item, l.em_uso, l.contratadas), '; ' order by l.n)
    into v_problemas
    from plataforma.situacao_das_licencas(v_novo, p -> 'adicionais', v_tenant, v_lic_adic) l
   where l.contratadas is not null and l.em_uso > l.contratadas;
  if v_problemas is not null then
    raise exception 'atualizar_assinatura_bko: o plano fica abaixo do uso (%)', v_problemas using errcode = '22023', hint = 'PLANO_ABAIXO_DO_USO';
  end if;

  update plataforma.assinatura
     set plano_id = v_novo.id,
         ciclo = v_ciclo,
         adicionais = p -> 'adicionais',
         licencas_adicionais = v_lic_adic
   where id = v_atual.id;

  foreach v_m in array v_mods loop
    insert into plataforma.tenant_modulo (tenant_id, modulo, ativo, licencas, ativado_em)
    values (v_tenant, v_m, true, null, now())
    on conflict (tenant_id, modulo) where deleted_at is null do nothing;
    get diagnostics v_n = row_count;
    if v_n = 0 then
      update plataforma.tenant_modulo tm
         set ativo = true, ativado_em = now(), desativado_em = null
       where tm.tenant_id = v_tenant and tm.modulo = v_m and tm.deleted_at is null and not tm.ativo;
      get diagnostics v_n = row_count;
    end if;
    if v_n > 0 then
      v_ligados := v_ligados || v_m;
    end if;
  end loop;

  insert into plataforma.assinatura_historico (
    tenant_id, assinatura_id, pedido_id, plano_anterior_id, plano_id, ciclo_anterior, ciclo,
    adicionais_anteriores, adicionais, licencas_adicionais_anteriores, licencas_adicionais, modulos_ligados, super_admin_id
  )
  values (
    v_tenant, v_atual.id, v_pedido, v_atual.plano_id, v_novo.id, v_atual.ciclo, v_ciclo,
    v_atual.adicionais, p -> 'adicionais', v_atual.licencas_adicionais, v_lic_adic, v_ligados, null
  );

  insert into plataforma.auditoria (tenant_id, usuario_id, modulo, acao, entidade, entidade_id, antes, depois, request_id)
  values (
    v_tenant, p_usuario, 'core', 'assinatura.atualizar', 'assinatura', v_atual.id,
    jsonb_build_object('plano', v_anterior, 'ciclo', v_atual.ciclo, 'adicionais', v_atual.adicionais, 'licencas_adicionais', v_atual.licencas_adicionais),
    jsonb_build_object('plano', v_codigo, 'ciclo', v_ciclo, 'adicionais', p -> 'adicionais', 'licencas_adicionais', v_lic_adic, 'modulos_ligados', to_jsonb(v_ligados)),
    p_request_id
  );

  return jsonb_build_object('resultado', 'trocada', 'modulos_ligados', to_jsonb(v_ligados));
end
$$;
revoke all on function plataforma.atualizar_assinatura_bko(uuid, jsonb, text) from public, macuxi_worker, macuxi_portal;
grant execute on function plataforma.atualizar_assinatura_bko(uuid, jsonb, text) to macuxi_app;

-- 6. Conferência de privilégios ----------------------------------------------------------------------------------------------
do $$
declare
  v_f text;
begin
  select string_agg(f, ', ') into v_f
    from unnest(array[
      'plataforma.contratadas_do_plano(plataforma.plano, jsonb, jsonb)',
      'plataforma.situacao_das_licencas(plataforma.plano, jsonb, uuid, jsonb)',
      'plataforma.planos_ativos_bko()',
      'plataforma.atualizar_assinatura_bko(uuid, jsonb, text)'
    ]) f
   where not has_function_privilege('macuxi_app', f, 'execute')
      or has_function_privilege('macuxi_worker', f, 'execute')
      or has_function_privilege('macuxi_portal', f, 'execute')
      or exists (
        select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         where p.oid = f::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE'
      );
  if v_f is not null then
    raise exception '0133: EXECUTE fora do desenho em %', v_f using errcode = '42501';
  end if;
end
$$;
