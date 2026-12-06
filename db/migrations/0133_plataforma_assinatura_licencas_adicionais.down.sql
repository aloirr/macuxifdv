-- 0133_plataforma_assinatura_licencas_adicionais (down) — desfaz a 0133 e restaura as funções da 0086.

drop function if exists plataforma.atualizar_assinatura_bko(uuid, jsonb, text);
drop function if exists plataforma.planos_ativos_bko();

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
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('plano', 'ciclo', 'adicionais', 'pedido_id', 'modulos')) then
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
  select a.id, a.plano_id, a.ciclo, a.adicionais into v_atual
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
    from plataforma.situacao_das_licencas(v_novo, p -> 'adicionais', p_tenant) l
   where l.contratadas is not null and l.em_uso > l.contratadas;
  if v_problemas is not null then
    raise exception 'sa_trocar_plano: o plano fica abaixo do uso (%)', v_problemas using errcode = '22023', hint = 'PLANO_ABAIXO_DO_USO';
  end if;

  update plataforma.assinatura
     set plano_id = v_novo.id, ciclo = v_ciclo, adicionais = p -> 'adicionais'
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

  insert into plataforma.assinatura_historico (tenant_id, assinatura_id, pedido_id, plano_anterior_id, plano_id, ciclo_anterior,
                                               ciclo, adicionais_anteriores, adicionais, modulos_ligados, super_admin_id)
  values (p_tenant, v_atual.id, v_pedido, v_atual.plano_id, v_novo.id, v_atual.ciclo, v_ciclo, v_atual.adicionais,
          p -> 'adicionais', v_ligados, v_sa);

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_tenant, 'sa.assinatura.trocar',
    jsonb_build_object('plano', v_codigo, 'plano_anterior', v_anterior, 'ciclo', v_ciclo, 'resultado', 'trocada',
                       'modulos_ligados', to_jsonb(v_ligados)));
  return jsonb_build_object('resultado', 'trocada', 'modulos_ligados', to_jsonb(v_ligados));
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

  select a.tenant_id, a.plano_id, a.ciclo, a.adicionais, a.teste_ate, a.paga, a.created_at, a.updated_at into v_a
    from plataforma.assinatura a
    join plataforma.tenant t on t.id = a.tenant_id and t.deleted_at is null
   where a.tenant_id = p_tenant and a.deleted_at is null;
  if not found then
    raise exception 'sa_assinatura_da_empresa: a empresa não tem assinatura' using errcode = 'P0002';
  end if;
  select pl.* into v_pl from plataforma.plano pl where pl.id = v_a.plano_id;

  select jsonb_agg(jsonb_build_object('item', l.item, 'contratadas', l.contratadas, 'em_uso', l.em_uso) order by l.n)
    into v_lic
    from plataforma.situacao_das_licencas(v_pl, v_a.adicionais, p_tenant) l;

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

create or replace function plataforma.licencas_do_tenant()
  returns table (item text, contratadas integer, em_uso integer, teste_ate text, paga boolean)
  language plpgsql volatile security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_a record;
begin
  select a.id, a.tenant_id, a.plano_id, a.adicionais, a.teste_ate, a.paga into v_a
    from plataforma.assinatura a
   where a.tenant_id = plataforma.tenant_atual() and a.deleted_at is null
   for no key update;
  if not found then
    return;
  end if;
  return query
    select l.item, l.contratadas, l.em_uso, to_char(v_a.teste_ate, 'YYYY-MM-DD'), v_a.paga
      from plataforma.plano pl
      cross join lateral plataforma.situacao_das_licencas(pl, v_a.adicionais, v_a.tenant_id) l
     where pl.id = v_a.plano_id
     order by l.n;
end
$$;

drop function if exists plataforma.situacao_das_licencas(plataforma.plano, jsonb, uuid, jsonb);
drop function if exists plataforma.contratadas_do_plano(plataforma.plano, jsonb, jsonb);

alter table plataforma.assinatura_historico
  drop constraint if exists assinatura_historico_licencas_adicionais_valido,
  drop column if exists licencas_adicionais_anteriores,
  drop column if exists licencas_adicionais;

alter table plataforma.assinatura
  drop constraint if exists assinatura_licencas_adicionais_valido,
  drop column if exists licencas_adicionais;

drop function if exists plataforma.licencas_adicionais_validas(jsonb);
