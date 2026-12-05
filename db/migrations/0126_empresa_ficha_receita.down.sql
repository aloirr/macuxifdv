-- 0126_empresa_ficha_receita (down) — restaura as 4 funções da 0125 e remove as colunas da ficha da Receita
-- de plataforma.tenant.

create or replace function plataforma.sa_dados_da_empresa(p_sid uuid, p_tenant uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
begin
  select v.tipo into v_tipo from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_dados_da_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if p_tenant is null then
    raise exception 'sa_dados_da_empresa: tenant obrigatório' using errcode = '22023';
  end if;
  if not plataforma.sa_tenant_ativo(p_sid, p_tenant) then
    raise exception 'sa_dados_da_empresa: só o super-admin (empresa ativa) ou o admin da própria empresa' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
                   'tenant_id', t.id, 'cnpj', t.documento, 'razao_social', t.nome, 'nome_fantasia', t.nome_fantasia,
                   'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento, 'bairro', t.bairro,
                   'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
                   'inscricao_estadual', t.inscricao_estadual, 'porte', t.porte, 'atualizado_em', plataforma.instante_iso(t.updated_at))
            from plataforma.tenant t
           where t.id = p_tenant);
end
$$;
revoke all on function plataforma.sa_dados_da_empresa(uuid, uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_dados_da_empresa(uuid, uuid) to macuxi_portal;

create or replace function plataforma.sa_gravar_dados_da_empresa(p_sid uuid, p_tenant uuid, p jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_usuario uuid;
  v_chaves_base constant text[] := array['razao_social', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep',
                                         'telefone', 'email', 'inscricao_estadual'];
  v_chaves text[];
  v_tem_porte boolean := false;
  v_novo jsonb := '{}'::jsonb;
  v_antes jsonb;
  v_campos text[];
  k text;
begin
  select v.tipo, v.super_admin_id, v.usuario_id into v_tipo, v_sa, v_usuario from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_gravar_dados_da_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if p_tenant is null then
    raise exception 'sa_gravar_dados_da_empresa: tenant obrigatório' using errcode = '22023';
  end if;
  if not plataforma.sa_tenant_ativo(p_sid, p_tenant) then
    raise exception 'sa_gravar_dados_da_empresa: só o super-admin (empresa ativa) ou o admin da própria empresa' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'sa_gravar_dados_da_empresa: p deve ser objeto jsonb' using errcode = '22023';
  end if;
  v_tem_porte := p ? 'porte';
  v_chaves := case when v_tem_porte then array_append(v_chaves_base, 'porte') else v_chaves_base end;
  if (select array_agg(c order by c) from jsonb_object_keys(p) c) is distinct from (select array_agg(c order by c) from unnest(v_chaves) c) then
    raise exception 'sa_gravar_dados_da_empresa: p deve ter exatamente as chaves %', array_to_string(v_chaves, ', ') using errcode = '22023';
  end if;
  foreach k in array v_chaves loop
    if jsonb_typeof(p -> k) not in ('string', 'null') then
      raise exception 'sa_gravar_dados_da_empresa: % deve ser texto ou null', k using errcode = '22023';
    end if;
    -- btrim; vazio vira null
    v_novo := v_novo || jsonb_build_object(k, nullif(btrim(p ->> k), ''));
  end loop;
  if v_novo ->> 'razao_social' is null then
    raise exception 'sa_gravar_dados_da_empresa: razao_social obrigatória' using errcode = '22023';
  end if;
  if char_length(v_novo ->> 'razao_social') not between 2 and 200 then
    raise exception 'sa_gravar_dados_da_empresa: razao_social com 2 a 200 caracteres' using errcode = '23514';
  end if;

  select jsonb_build_object(
           'razao_social', t.nome, 'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento,
           'bairro', t.bairro, 'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
           'inscricao_estadual', t.inscricao_estadual, 'porte', t.porte)
    into v_antes
    from plataforma.tenant t
   where t.id = p_tenant
     for update;
  select coalesce(array_agg(c order by c), '{}') into v_campos
    from unnest(v_chaves) c
   where (v_antes -> c) is distinct from (v_novo -> c);
  if cardinality(v_campos) = 0 then
    return plataforma.sa_dados_da_empresa(p_sid, p_tenant);
  end if;

  update plataforma.tenant
     set nome = v_novo ->> 'razao_social',
         logradouro = v_novo ->> 'logradouro',
         numero = v_novo ->> 'numero',
         complemento = v_novo ->> 'complemento',
         bairro = v_novo ->> 'bairro',
         municipio = v_novo ->> 'municipio',
         uf = v_novo ->> 'uf',
         cep = v_novo ->> 'cep',
         telefone = v_novo ->> 'telefone',
         email = v_novo ->> 'email',
         inscricao_estadual = v_novo ->> 'inscricao_estadual',
         porte = case when v_tem_porte then v_novo ->> 'porte' else porte end
   where id = p_tenant;
  -- só os nomes dos campos alterados, nunca os valores
  perform plataforma.sa_registrar_auditoria(v_tipo, v_sa, v_usuario, p_sid, p_tenant, 'sa.empresa.cadastro',
    jsonb_build_object('campos', to_jsonb(v_campos)));
  return plataforma.sa_dados_da_empresa(p_sid, p_tenant);
end
$$;
revoke all on function plataforma.sa_gravar_dados_da_empresa(uuid, uuid, jsonb) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_gravar_dados_da_empresa(uuid, uuid, jsonb) to macuxi_portal;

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
                   'tenant_id', t.id, 'cnpj', t.documento, 'razao_social', t.nome, 'nome_fantasia', t.nome_fantasia,
                   'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento, 'bairro', t.bairro,
                   'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
                   'inscricao_estadual', t.inscricao_estadual, 'porte', t.porte, 'atualizado_em', plataforma.instante_iso(t.updated_at))
            from plataforma.tenant t
           where t.id = v_tenant);
end
$$;
revoke all on function plataforma.dados_da_empresa_atual() from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.dados_da_empresa_atual() to macuxi_app;

create or replace function plataforma.gravar_dados_da_empresa_atual(p jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_chaves_base constant text[] := array['razao_social', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep',
                                         'telefone', 'email', 'inscricao_estadual'];
  v_chaves text[];
  v_tem_porte boolean := false;
  v_novo jsonb := '{}'::jsonb;
  v_antes jsonb;
  v_campos text[];
  k text;
begin
  if v_tenant is null then
    raise exception 'gravar_dados_da_empresa_atual: sem empresa no contexto' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'gravar_dados_da_empresa_atual: p deve ser objeto jsonb' using errcode = '22023';
  end if;
  v_tem_porte := p ? 'porte';
  v_chaves := case when v_tem_porte then array_append(v_chaves_base, 'porte') else v_chaves_base end;
  if (select array_agg(c order by c) from jsonb_object_keys(p) c) is distinct from (select array_agg(c order by c) from unnest(v_chaves) c) then
    raise exception 'gravar_dados_da_empresa_atual: p deve ter exatamente as chaves %', array_to_string(v_chaves, ', ') using errcode = '22023';
  end if;
  foreach k in array v_chaves loop
    if jsonb_typeof(p -> k) not in ('string', 'null') then
      raise exception 'gravar_dados_da_empresa_atual: % deve ser texto ou null', k using errcode = '22023';
    end if;
    -- btrim; vazio vira null
    v_novo := v_novo || jsonb_build_object(k, nullif(btrim(p ->> k), ''));
  end loop;
  if v_novo ->> 'razao_social' is null then
    raise exception 'gravar_dados_da_empresa_atual: razao_social obrigatória' using errcode = '22023';
  end if;
  if char_length(v_novo ->> 'razao_social') not between 2 and 200 then
    raise exception 'gravar_dados_da_empresa_atual: razao_social com 2 a 200 caracteres' using errcode = '23514';
  end if;

  select jsonb_build_object(
           'razao_social', t.nome, 'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento,
           'bairro', t.bairro, 'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
           'inscricao_estadual', t.inscricao_estadual, 'porte', t.porte)
    into v_antes
    from plataforma.tenant t
   where t.id = v_tenant
     for update;
  if v_antes is null then
    raise exception 'gravar_dados_da_empresa_atual: empresa do contexto inexistente' using errcode = '42501';
  end if;
  select coalesce(array_agg(c order by c), '{}') into v_campos
    from unnest(v_chaves) c
   where (v_antes -> c) is distinct from (v_novo -> c);
  if cardinality(v_campos) > 0 then
    update plataforma.tenant
       set nome = v_novo ->> 'razao_social',
           logradouro = v_novo ->> 'logradouro',
           numero = v_novo ->> 'numero',
           complemento = v_novo ->> 'complemento',
           bairro = v_novo ->> 'bairro',
           municipio = v_novo ->> 'municipio',
           uf = v_novo ->> 'uf',
           cep = v_novo ->> 'cep',
           telefone = v_novo ->> 'telefone',
           email = v_novo ->> 'email',
           inscricao_estadual = v_novo ->> 'inscricao_estadual',
           porte = case when v_tem_porte then v_novo ->> 'porte' else porte end
     where id = v_tenant;
  end if;
  -- só os nomes dos campos alterados, nunca os valores (a API audita)
  return plataforma.dados_da_empresa_atual() || jsonb_build_object('campos_alterados', to_jsonb(v_campos));
end
$$;
revoke all on function plataforma.gravar_dados_da_empresa_atual(jsonb) from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.gravar_dados_da_empresa_atual(jsonb) to macuxi_app;

alter table plataforma.tenant drop column if exists receita_consultada_em;
alter table plataforma.tenant drop column if exists natureza_juridica;
alter table plataforma.tenant drop column if exists data_abertura;
alter table plataforma.tenant drop column if exists situacao_cadastral_data;
alter table plataforma.tenant drop column if exists situacao_cadastral;
alter table plataforma.tenant drop column if exists cnae_secundarios;
alter table plataforma.tenant drop column if exists cnae_principal_descricao;
alter table plataforma.tenant drop column if exists cnae_principal;
alter table plataforma.tenant drop column if exists municipio_ibge;
alter table plataforma.tenant drop column if exists regime_tributario;
