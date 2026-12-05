-- 0126_empresa_ficha_receita (up) — Paridade absoluta de Dados cadastrais FDV = Macuxi ERP:
-- adiciona a ficha completa da Receita em plataforma.tenant (regime_tributario, municipio_ibge,
-- cnae_principal, cnae_principal_descricao, cnae_secundarios, situacao_cadastral,
-- situacao_cadastral_data, data_abertura, natureza_juridica, receita_consultada_em)
-- e atualiza as 4 funções de leitura e gravação dos dados da empresa (portal e BKO),
-- mantendo 100% de retrocompatibilidade com payloads de 11 ou 12 chaves.
--
-- Compatível com DBaaS sem superusuário; idempotente (`add column if not exists`).
-- Caminho de volta: 0126_empresa_ficha_receita.down.sql.

-- =============================================================================================
-- 1. Colunas da Ficha da Receita em plataforma.tenant
-- =============================================================================================
alter table plataforma.tenant add column if not exists regime_tributario text;
alter table plataforma.tenant drop constraint if exists tenant_regime_tributario_formato;
alter table plataforma.tenant add constraint tenant_regime_tributario_formato check (
  regime_tributario is null or regime_tributario in ('mei', 'simples', 'normal'));

alter table plataforma.tenant add column if not exists municipio_ibge text;
alter table plataforma.tenant drop constraint if exists tenant_municipio_ibge_formato;
alter table plataforma.tenant add constraint tenant_municipio_ibge_formato check (
  municipio_ibge is null or municipio_ibge ~ '^[0-9]{7}$');

alter table plataforma.tenant add column if not exists cnae_principal text;
alter table plataforma.tenant drop constraint if exists tenant_cnae_principal_formato;
alter table plataforma.tenant add constraint tenant_cnae_principal_formato check (
  cnae_principal is null or cnae_principal ~ '^[0-9]{7}$');

alter table plataforma.tenant add column if not exists cnae_principal_descricao text;
alter table plataforma.tenant drop constraint if exists tenant_cnae_principal_descricao_formato;
alter table plataforma.tenant add constraint tenant_cnae_principal_descricao_formato check (
  cnae_principal_descricao is null or (btrim(cnae_principal_descricao) <> '' and char_length(cnae_principal_descricao) <= 300));

alter table plataforma.tenant add column if not exists cnae_secundarios text;
alter table plataforma.tenant drop constraint if exists tenant_cnae_secundarios_formato;
alter table plataforma.tenant add constraint tenant_cnae_secundarios_formato check (
  cnae_secundarios is null or (btrim(cnae_secundarios) <> '' and char_length(cnae_secundarios) <= 2000));

alter table plataforma.tenant add column if not exists situacao_cadastral text;
alter table plataforma.tenant drop constraint if exists tenant_situacao_cadastral_formato;
alter table plataforma.tenant add constraint tenant_situacao_cadastral_formato check (
  situacao_cadastral is null or (btrim(situacao_cadastral) <> '' and char_length(situacao_cadastral) <= 60));

alter table plataforma.tenant add column if not exists situacao_cadastral_data text;
alter table plataforma.tenant drop constraint if exists tenant_situacao_cadastral_data_formato;
alter table plataforma.tenant add constraint tenant_situacao_cadastral_data_formato check (
  situacao_cadastral_data is null or situacao_cadastral_data ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

alter table plataforma.tenant add column if not exists data_abertura text;
alter table plataforma.tenant drop constraint if exists tenant_data_abertura_formato;
alter table plataforma.tenant add constraint tenant_data_abertura_formato check (
  data_abertura is null or data_abertura ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

alter table plataforma.tenant add column if not exists natureza_juridica text;
alter table plataforma.tenant drop constraint if exists tenant_natureza_juridica_formato;
alter table plataforma.tenant add constraint tenant_natureza_juridica_formato check (
  natureza_juridica is null or (btrim(natureza_juridica) <> '' and char_length(natureza_juridica) <= 200));

alter table plataforma.tenant add column if not exists receita_consultada_em timestamp with time zone;

grant select (
  regime_tributario, municipio_ibge, cnae_principal, cnae_principal_descricao, cnae_secundarios,
  situacao_cadastral, situacao_cadastral_data, data_abertura, natureza_juridica, receita_consultada_em
) on plataforma.tenant to macuxi_leitura;

-- =============================================================================================
-- 2. Portal: leitura e gravação do cadastro da empresa (com ficha completa da Receita)
-- =============================================================================================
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
  v_chaves_opcionais constant text[] := array['porte', 'regime_tributario', 'municipio_ibge', 'cnae_principal',
                                              'cnae_principal_descricao', 'cnae_secundarios', 'situacao_cadastral',
                                              'situacao_cadastral_data', 'data_abertura', 'natureza_juridica',
                                              'receita_consultada_em'];
  v_chaves_permitidas constant text[] := v_chaves_base || v_chaves_opcionais;
  v_chaves text[];
  v_novo jsonb := '{}'::jsonb;
  v_antes jsonb;
  v_campos text[];
  v_receita_ts timestamp with time zone;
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
  if exists (select 1 from unnest(v_chaves_base) b where not (p ? b))
     or exists (select 1 from jsonb_object_keys(p) c where not (c = any(v_chaves_permitidas))) then
    raise exception 'sa_gravar_dados_da_empresa: chaves inválidas em p' using errcode = '22023';
  end if;
  select array_agg(c order by c) into v_chaves from jsonb_object_keys(p) c;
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
  if p ? 'receita_consultada_em' and v_novo ->> 'receita_consultada_em' is not null then
    begin
      v_receita_ts := (v_novo ->> 'receita_consultada_em')::timestamp with time zone;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'sa_gravar_dados_da_empresa: receita_consultada_em inválida' using errcode = '22023';
    end;
    v_novo := v_novo || jsonb_build_object('receita_consultada_em', plataforma.instante_iso(v_receita_ts));
  end if;

  select jsonb_build_object(
           'razao_social', t.nome, 'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento,
           'bairro', t.bairro, 'municipio', t.municipio, 'municipio_ibge', t.municipio_ibge, 'uf', t.uf, 'cep', t.cep,
           'telefone', t.telefone, 'email', t.email, 'inscricao_estadual', t.inscricao_estadual,
           'porte', t.porte, 'regime_tributario', t.regime_tributario,
           'cnae_principal', t.cnae_principal, 'cnae_principal_descricao', t.cnae_principal_descricao,
           'cnae_secundarios', t.cnae_secundarios,
           'situacao_cadastral', t.situacao_cadastral, 'situacao_cadastral_data', t.situacao_cadastral_data,
           'data_abertura', t.data_abertura, 'natureza_juridica', t.natureza_juridica,
           'receita_consultada_em', plataforma.instante_iso(t.receita_consultada_em))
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
         municipio_ibge = case when p ? 'municipio_ibge' then v_novo ->> 'municipio_ibge' else municipio_ibge end,
         uf = v_novo ->> 'uf',
         cep = v_novo ->> 'cep',
         telefone = v_novo ->> 'telefone',
         email = v_novo ->> 'email',
         inscricao_estadual = v_novo ->> 'inscricao_estadual',
         porte = case when p ? 'porte' then v_novo ->> 'porte' else porte end,
         regime_tributario = case when p ? 'regime_tributario' then v_novo ->> 'regime_tributario' else regime_tributario end,
         cnae_principal = case when p ? 'cnae_principal' then v_novo ->> 'cnae_principal' else cnae_principal end,
         cnae_principal_descricao = case when p ? 'cnae_principal_descricao' then v_novo ->> 'cnae_principal_descricao' else cnae_principal_descricao end,
         cnae_secundarios = case when p ? 'cnae_secundarios' then v_novo ->> 'cnae_secundarios' else cnae_secundarios end,
         situacao_cadastral = case when p ? 'situacao_cadastral' then v_novo ->> 'situacao_cadastral' else situacao_cadastral end,
         situacao_cadastral_data = case when p ? 'situacao_cadastral_data' then v_novo ->> 'situacao_cadastral_data' else situacao_cadastral_data end,
         data_abertura = case when p ? 'data_abertura' then v_novo ->> 'data_abertura' else data_abertura end,
         natureza_juridica = case when p ? 'natureza_juridica' then v_novo ->> 'natureza_juridica' else natureza_juridica end,
         receita_consultada_em = case when p ? 'receita_consultada_em' then v_receita_ts else receita_consultada_em end
   where id = p_tenant;
  -- só os nomes dos campos alterados, nunca os valores
  perform plataforma.sa_registrar_auditoria(v_tipo, v_sa, v_usuario, p_sid, p_tenant, 'sa.empresa.cadastro',
    jsonb_build_object('campos', to_jsonb(v_campos)));
  return plataforma.sa_dados_da_empresa(p_sid, p_tenant);
end
$$;
revoke all on function plataforma.sa_gravar_dados_da_empresa(uuid, uuid, jsonb) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_gravar_dados_da_empresa(uuid, uuid, jsonb) to macuxi_portal;

-- =============================================================================================
-- 3. BKO: leitura e gravação do cadastro da empresa do contexto (com ficha completa da Receita)
-- =============================================================================================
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

create or replace function plataforma.gravar_dados_da_empresa_atual(p jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_chaves_base constant text[] := array['razao_social', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep',
                                         'telefone', 'email', 'inscricao_estadual'];
  v_chaves_opcionais constant text[] := array['porte', 'regime_tributario', 'municipio_ibge', 'cnae_principal',
                                              'cnae_principal_descricao', 'cnae_secundarios', 'situacao_cadastral',
                                              'situacao_cadastral_data', 'data_abertura', 'natureza_juridica',
                                              'receita_consultada_em'];
  v_chaves_permitidas constant text[] := v_chaves_base || v_chaves_opcionais;
  v_chaves text[];
  v_novo jsonb := '{}'::jsonb;
  v_antes jsonb;
  v_campos text[];
  v_receita_ts timestamp with time zone;
  k text;
begin
  if v_tenant is null then
    raise exception 'gravar_dados_da_empresa_atual: sem empresa no contexto' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'gravar_dados_da_empresa_atual: p deve ser objeto jsonb' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_chaves_base) b where not (p ? b))
     or exists (select 1 from jsonb_object_keys(p) c where not (c = any(v_chaves_permitidas))) then
    raise exception 'gravar_dados_da_empresa_atual: chaves inválidas em p' using errcode = '22023';
  end if;
  select array_agg(c order by c) into v_chaves from jsonb_object_keys(p) c;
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
  if p ? 'receita_consultada_em' and v_novo ->> 'receita_consultada_em' is not null then
    begin
      v_receita_ts := (v_novo ->> 'receita_consultada_em')::timestamp with time zone;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'gravar_dados_da_empresa_atual: receita_consultada_em inválida' using errcode = '22023';
    end;
    v_novo := v_novo || jsonb_build_object('receita_consultada_em', plataforma.instante_iso(v_receita_ts));
  end if;

  select jsonb_build_object(
           'razao_social', t.nome, 'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento,
           'bairro', t.bairro, 'municipio', t.municipio, 'municipio_ibge', t.municipio_ibge, 'uf', t.uf, 'cep', t.cep,
           'telefone', t.telefone, 'email', t.email, 'inscricao_estadual', t.inscricao_estadual,
           'porte', t.porte, 'regime_tributario', t.regime_tributario,
           'cnae_principal', t.cnae_principal, 'cnae_principal_descricao', t.cnae_principal_descricao,
           'cnae_secundarios', t.cnae_secundarios,
           'situacao_cadastral', t.situacao_cadastral, 'situacao_cadastral_data', t.situacao_cadastral_data,
           'data_abertura', t.data_abertura, 'natureza_juridica', t.natureza_juridica,
           'receita_consultada_em', plataforma.instante_iso(t.receita_consultada_em))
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
           municipio_ibge = case when p ? 'municipio_ibge' then v_novo ->> 'municipio_ibge' else municipio_ibge end,
           uf = v_novo ->> 'uf',
           cep = v_novo ->> 'cep',
           telefone = v_novo ->> 'telefone',
           email = v_novo ->> 'email',
           inscricao_estadual = v_novo ->> 'inscricao_estadual',
           porte = case when p ? 'porte' then v_novo ->> 'porte' else porte end,
           regime_tributario = case when p ? 'regime_tributario' then v_novo ->> 'regime_tributario' else regime_tributario end,
           cnae_principal = case when p ? 'cnae_principal' then v_novo ->> 'cnae_principal' else cnae_principal end,
           cnae_principal_descricao = case when p ? 'cnae_principal_descricao' then v_novo ->> 'cnae_principal_descricao' else cnae_principal_descricao end,
           cnae_secundarios = case when p ? 'cnae_secundarios' then v_novo ->> 'cnae_secundarios' else cnae_secundarios end,
           situacao_cadastral = case when p ? 'situacao_cadastral' then v_novo ->> 'situacao_cadastral' else situacao_cadastral end,
           situacao_cadastral_data = case when p ? 'situacao_cadastral_data' then v_novo ->> 'situacao_cadastral_data' else situacao_cadastral_data end,
           data_abertura = case when p ? 'data_abertura' then v_novo ->> 'data_abertura' else data_abertura end,
           natureza_juridica = case when p ? 'natureza_juridica' then v_novo ->> 'natureza_juridica' else natureza_juridica end,
           receita_consultada_em = case when p ? 'receita_consultada_em' then v_receita_ts else receita_consultada_em end
     where id = v_tenant;
  end if;
  -- só os nomes dos campos alterados, nunca os valores (a API audita)
  return plataforma.dados_da_empresa_atual() || jsonb_build_object('campos_alterados', to_jsonb(v_campos));
end
$$;
revoke all on function plataforma.gravar_dados_da_empresa_atual(jsonb) from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.gravar_dados_da_empresa_atual(jsonb) to macuxi_app;
