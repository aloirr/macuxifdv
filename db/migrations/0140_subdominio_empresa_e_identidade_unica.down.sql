-- 0140_subdominio_empresa_e_identidade_unica (down) — T-0250

drop function if exists plataforma.sa_conta_obter_hash_por_email(uuid, text);
drop function if exists plataforma.sa_conta_fdv_atualizar_acesso(uuid, text, boolean, text, text[]);
drop function if exists plataforma.sa_contas_unificadas_listar(uuid);
drop function if exists plataforma.identidade_sincronizar_local(text, text, boolean, text);
drop function if exists plataforma.identidade_liberar_acesso(uuid, text, text, text, text);
drop function if exists plataforma.identidade_consultar_por_email(text);
drop function if exists plataforma.sa_definir_subdominio_empresa(uuid, uuid, text);
drop function if exists plataforma.tenant_subdominio_da_sessao();

-- Restaura dados_da_empresa_atual da 0126 (sem slug_subdominio)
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

drop trigger if exists tenant_preencher_slug_subdominio on plataforma.tenant;
drop function if exists plataforma.preencher_slug_subdominio_tenant();
drop index if exists plataforma.tenant_slug_subdominio_uk;
alter table plataforma.tenant drop constraint if exists tenant_slug_subdominio_formato;
alter table plataforma.tenant drop column if exists slug_subdominio;
drop function if exists plataforma.normalizar_slug_subdominio(text);
