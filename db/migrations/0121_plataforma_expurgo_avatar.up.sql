-- 0121_plataforma_expurgo_avatar (up) — T-0221 (RN-CORE-97 e, LGPD: a foto do perfil do usuário anonimizado sai da guarda).
-- Migração em cima da 0120 (provisória). Dicionário: docs/banco/plataforma.md ("0121"). Teste:
-- db/testes/expurgo-avatar.db.test.ts (estático sempre; banco e up/down com o Postgres local).
--
-- A anonimização do Core (anonimizarUsuario) descarta o arquivo da foto do perfil (deleted_at e descartado_em) em
-- plataforma.arquivo, mas as funções do worker da 0110 só enxergavam a foto do cliente. As duas passam a enxergar também a
-- foto do perfil: modulo = 'core', finalidade = 'avatar', entidade = 'usuario_avatar' (tx.registrarArquivo do Core,
-- modules/core/api/avatar.ts). Mesma assinatura, mesmo retorno, mesmo SECURITY DEFINER e search_path; CREATE OR REPLACE
-- mantém o dono e a ACL da 0110 (EXECUTE só ao macuxi_worker, conferido no fim; nenhum grant novo). Nenhuma tabela, coluna,
-- índice, política ou grant muda. Não mexe nas sa_* nem no kit do Conector. Nenhum contrato muda de versão. A troca de foto do perfil (só deleted_at) continua fora da fila.
--
-- Caminho de volta: 0121_plataforma_expurgo_avatar.down.sql devolve as 2 funções da 0110 (só a foto do cliente). As fotos do
-- perfil já marcadas com bytes_removidos_em ficam marcadas; as descartadas ainda na fila deixam de sair (bytes órfãos na
-- guarda até subir a 0121 de novo). Volte antes o worker que conta com o avatar na fila.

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
     and a.modulo = 'core'
     and ((a.finalidade = 'pdv' and a.entidade = 'cliente_foto') or (a.finalidade = 'avatar' and a.entidade = 'usuario_avatar'))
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
     and a.modulo = 'core'
     and ((a.finalidade = 'pdv' and a.entidade = 'cliente_foto') or (a.finalidade = 'avatar' and a.entidade = 'usuario_avatar'));
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- Conferência pelo catálogo (aborta com 42501 e nada muda)
do $$
declare
  v_f text;
  v_p text;
begin
  foreach v_f in array array['plataforma.arquivos_descartados(integer)', 'plataforma.marcar_bytes_removidos(uuid[])'] loop
    if not has_function_privilege('macuxi_worker', v_f, 'execute') then
      raise exception '0121: % sem EXECUTE para o macuxi_worker', v_f using errcode = '42501';
    end if;
    foreach v_p in array array['macuxi_app', 'macuxi_portal', 'macuxi_leitura'] loop
      if has_function_privilege(v_p, v_f, 'execute') then
        raise exception '0121: % executável pelo %', v_f, v_p using errcode = '42501';
      end if;
    end loop;
  end loop;
end
$$;
