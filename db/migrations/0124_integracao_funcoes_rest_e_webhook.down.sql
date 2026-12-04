-- 0124_integracao_funcoes_rest_e_webhook (down) — desfaz a 0124 de forma idempotente e volta ao catálogo da 0123.
-- Remove `integracao.autenticar_webhook_erp`, restaura `integracao.autenticar_chave` às 18 colunas da 0010 (com search_path
-- da 0012 e EXECUTE só ao macuxi_app) e restaura `integracao.expurgar_retencao` ao corpo da 0087.

drop function if exists integracao.autenticar_webhook_erp(text);

drop function if exists integracao.autenticar_chave(text);
create function integracao.autenticar_chave(p_hash text)
  returns table (
    credencial_id uuid, tenant_id uuid, conector_id uuid, prefixo text, escopo text, papel text, versao_pepper smallint,
    criada_em timestamptz, expira_em timestamptz, anterior_valida_ate timestamptz, revogada_em timestamptz, ultimo_uso_em timestamptz,
    conector_identificador text, conector_tipo text, conector_ativo boolean, ips_permitidos inet[], recebe_pedidos boolean, entidades text[]
  )
  language sql stable security definer
  set search_path = pg_catalog, integracao, pg_temp
  as $$
    select k.id, k.tenant_id, k.conector_id, k.prefixo, k.escopo, k.papel, k.versao_pepper,
           k.created_at, k.expira_em, k.anterior_valida_ate, k.revogada_em, k.ultimo_uso_em,
           c.identificador, c.tipo, c.ativo, c.ips_permitidos, c.recebe_pedidos, c.entidades
      from integracao.credencial k
      join integracao.conector c on c.tenant_id = k.tenant_id and c.id = k.conector_id
     where k.hash_chave = p_hash and k.deleted_at is null and c.deleted_at is null
     limit 1
  $$;
revoke all on function integracao.autenticar_chave(text) from public;
grant execute on function integracao.autenticar_chave(text) to macuxi_app;

create or replace function integracao.expurgar_retencao(p_agora timestamptz default now(), p_limite integer default 5000)
  returns table (item text, quantidade bigint)
  language plpgsql volatile security definer
  set search_path = pg_catalog, integracao, pg_temp
  as $$
#variable_conflict use_column
declare
  n bigint;
begin
  if p_agora is null or p_limite is null or p_limite < 1 then
    raise exception 'expurgar_retencao: p_agora obrigatório e p_limite >= 1';
  end if;

  delete from integracao.lote l
   where l.id in (select x.id from integracao.lote x
                   where x.status in ('concluido', 'concluido_com_erros', 'falhou', 'cancelado') and x.recebido_em < p_agora - interval '12 months'
                   order by x.recebido_em limit p_limite);
  get diagnostics n = row_count;
  item := 'lote'; quantidade := n; return next;

  delete from integracao.credencial k
   where k.id in (select x.id from integracao.credencial x
                   where x.revogada_em < p_agora - interval '12 months'
                   order by x.revogada_em limit p_limite);
  get diagnostics n = row_count;
  item := 'credencial'; quantidade := n; return next;

  update integracao.lote_linha_erro e set payload = null
   where e.id in (select x.id from integracao.lote_linha_erro x
                   where x.payload is not null and x.created_at < p_agora - interval '30 days'
                   limit p_limite);
  get diagnostics n = row_count;
  item := 'lote_linha_erro.payload'; quantidade := n; return next;

  update integracao.lote_staging s set corpo = null
   where s.id in (select x.id from integracao.lote_staging x
                    join integracao.lote l on l.tenant_id = x.tenant_id and l.id = x.lote_id
                   where x.corpo is not null
                     and ((l.status in ('concluido', 'concluido_com_erros', 'cancelado') and coalesce(l.concluido_em, l.recebido_em) < p_agora - interval '7 days')
                       or (l.status = 'falhou' and coalesce(l.concluido_em, l.recebido_em) < p_agora - interval '30 days'))
                   limit p_limite);
  get diagnostics n = row_count;
  item := 'lote_staging.corpo'; quantidade := n; return next;

  delete from integracao.sessao_carga_recebido r
   where r.id in (select x.id from integracao.sessao_carga_recebido x
                    join integracao.sessao_carga s on s.tenant_id = x.tenant_id and s.id = x.sessao_id
                   where s.situacao <> 'aberta' and coalesce(s.fechada_em, s.iniciada_em) < p_agora - interval '7 days'
                     and not exists (select 1 from integracao.pendencia_inativacao p
                                      where p.tenant_id = s.tenant_id and p.sessao_id = s.id
                                        and p.estado = 'aguardando' and p.expira_em > p_agora)
                   limit p_limite);
  get diagnostics n = row_count;
  item := 'sessao_carga_recebido'; quantidade := n; return next;

  update integracao.registro_atual r set payload = null
   where r.id in (select x.id from integracao.registro_atual x
                   where x.payload is not null and x.deleted_at < p_agora - interval '30 days'
                   limit p_limite);
  get diagnostics n = row_count;
  item := 'registro_atual.payload'; quantidade := n; return next;
end
$$;
