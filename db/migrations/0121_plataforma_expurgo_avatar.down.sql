-- 0121_plataforma_expurgo_avatar (down) — volta da 0121 (T-0221, RN-CORE-97 e): as 2 funções do worker voltam ao corpo da
-- 0110 (só a foto do cliente); CREATE OR REPLACE mantém a ACL. As fotos do perfil já marcadas com bytes_removidos_em ficam
-- marcadas; as descartadas ainda na fila deixam de sair (bytes órfãos na guarda). Idempotente. Volte antes o worker que conta com o avatar na fila.

create or replace function plataforma.arquivos_descartados(p_limite integer)
  returns table (id uuid, tenant_id uuid, chave text)
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
begin
  if p_limite is null or p_limite < 1 or p_limite > 1000 then
    raise exception 'arquivos_descartados: p_limite entre 1 e 1000' using errcode = '22023';
  end if;
  return query
  select a.id, a.tenant_id, a.chave_armazenamento
    from plataforma.arquivo a
   where a.descartado_em is not null
     and a.bytes_removidos_em is null
     and a.chave_armazenamento is not null
     and a.modulo = 'core' and a.finalidade = 'pdv' and a.entidade = 'cliente_foto'
   order by a.descartado_em, a.id
   limit p_limite;
end
$$;

create or replace function plataforma.marcar_bytes_removidos(p_ids uuid[])
  returns integer
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_n integer;
begin
  if p_ids is null or cardinality(p_ids) > 1000 then
    raise exception 'marcar_bytes_removidos: p_ids obrigatório, até 1000 ids' using errcode = '22023';
  end if;
  update plataforma.arquivo a
     set bytes_removidos_em = now()
   where a.id = any(p_ids)
     and a.descartado_em is not null
     and a.bytes_removidos_em is null
     and a.chave_armazenamento is not null
     and a.modulo = 'core' and a.finalidade = 'pdv' and a.entidade = 'cliente_foto';
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
