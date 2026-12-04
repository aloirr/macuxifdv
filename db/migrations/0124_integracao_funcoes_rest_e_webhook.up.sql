-- 0124_integracao_funcoes_rest_e_webhook (up) — T-0227 Fase 2A (ADR 0089 §3.3.2, §4.2, RN-INT-25, RN-INT-26, RN-INT-30):
-- Funções de banco para a API REST própria do FDV, o receptor de webhooks do Macuxi ERP e o expurgo de retenção:
--   1. integracao.autenticar_chave(p_hash text) — evolução retrocompatível (drop + create com mesma assinatura de entrada
--      e mesma entrada em DEFINER_REVISADAS): acrescenta `escopos text[]` e `nome text` ao final do RETURNS TABLE, mantendo
--      todas as 18 colunas legadas e continuando sem expor `hash_chave`, `chave_cifrada`, `chave_nonce` ou `versao_cifra`;
--      `search_path = pg_catalog, integracao, pg_temp`, `EXECUTE` apenas para `macuxi_app`.
--   2. integracao.autenticar_webhook_erp(p_tenant_codigo text) — nova SECURITY DEFINER (ADR 0089 §3.3.2 / §4.2, RN-INT-30)
--      com `search_path = pg_catalog, pg_temp`, `REVOKE ALL FROM PUBLIC` e `GRANT EXECUTE` apenas para `macuxi_app`.
--      Resolve `plataforma.tenant` ativo e vivo pelo código (case-insensitive, btrim), exige modo da empresa em
--      `('em_virada_validacao', 'consumidor_erp_rest')` (trava de modo / rollback < 3 min, RN-INT-24/33) e conexão
--      `integracao.conexao_erp_rest` ativa, viva, com `webhook_ativo = true` e segredo cifrado preenchido; devolve apenas
--      os campos necessários para montar o AAD (`tenant_id`, `conexao_id`), checar `modo`/`pausado_em` e validar HMAC-SHA256
--      com janela dupla de rotação (`webhook_segredo_*`, `webhook_segredo_anterior_*`, `webhook_chave_versao`). Nunca expõe
--      `chave_api_*`, `url_base` ou `conector_id`.
--   3. integracao.expurgar_retencao(p_agora timestamptz, p_limite integer) — `create or replace` (preserva assinatura,
--      SECURITY DEFINER, `search_path = pg_catalog, integracao, pg_temp` e `GRANT EXECUTE` exclusivo para `macuxi_worker`):
--      adiciona limpeza de `integracao.idempotencia_api` vencidas (`expira_em < p_agora`, retenção 24 h, RN-INT-25) e
--      anulação de `integracao.webhook_recebido.payload` de webhooks já finalizados (`concluido` ou `falhou`) há > 30 dias
--      (preservando a linha para idempotência `UNIQUE (tenant_id, webhook_id)` e preservando payloads de `recebido`/`processando`).
--
-- Fronteira (Regra 1): lê `plataforma.tenant` (schema da plataforma) e tabelas próprias de `integracao`; nenhuma tabela de
-- outro módulo.
-- Caminho de volta: 0124_integracao_funcoes_rest_e_webhook.down.sql (100% reversível e idempotente, volta ao catálogo da 0123).

-- =============================================================================================
-- 1. integracao.autenticar_chave — estende retorno com escopos text[] e nome text (RN-INT-26)
-- =============================================================================================
drop function if exists integracao.autenticar_chave(text);
create function integracao.autenticar_chave(p_hash text)
  returns table (
    credencial_id uuid, tenant_id uuid, conector_id uuid, prefixo text, escopo text, papel text, versao_pepper smallint,
    criada_em timestamptz, expira_em timestamptz, anterior_valida_ate timestamptz, revogada_em timestamptz, ultimo_uso_em timestamptz,
    conector_identificador text, conector_tipo text, conector_ativo boolean, ips_permitidos inet[], recebe_pedidos boolean, entidades text[],
    escopos text[], nome text
  )
  language sql stable security definer
  set search_path = pg_catalog, integracao, pg_temp
  as $$
    select k.id, k.tenant_id, k.conector_id, k.prefixo, k.escopo, k.papel, k.versao_pepper,
           k.created_at, k.expira_em, k.anterior_valida_ate, k.revogada_em, k.ultimo_uso_em,
           c.identificador, c.tipo, c.ativo, c.ips_permitidos, c.recebe_pedidos, c.entidades,
           k.escopos, k.nome
      from integracao.credencial k
      join integracao.conector c on c.tenant_id = k.tenant_id and c.id = k.conector_id
     where k.hash_chave = p_hash and k.deleted_at is null and c.deleted_at is null
     limit 1
  $$;
revoke all on function integracao.autenticar_chave(text) from public;
grant execute on function integracao.autenticar_chave(text) to macuxi_app;

-- =============================================================================================
-- 2. integracao.autenticar_webhook_erp — receptor de webhooks do Macuxi ERP (ADR 0089 §3.3.2)
-- =============================================================================================
drop function if exists integracao.autenticar_webhook_erp(text);
create function integracao.autenticar_webhook_erp(p_tenant_codigo text)
  returns table (
    tenant_id                          uuid,
    conexao_id                         uuid,
    modo                               text,
    pausado_em                         timestamptz,
    webhook_segredo_cifrado            bytea,
    webhook_segredo_iv                 bytea,
    webhook_segredo_tag                bytea,
    webhook_segredo_anterior_cifrado   bytea,
    webhook_segredo_anterior_iv        bytea,
    webhook_segredo_anterior_tag       bytea,
    webhook_segredo_anterior_expira_em timestamptz,
    webhook_chave_versao               smallint
  )
  language sql stable security definer
  set search_path = pg_catalog, pg_temp
  as $$
    select t.id as tenant_id,
           c.id as conexao_id,
           m.modo,
           c.pausado_em,
           c.webhook_segredo_cifrado,
           c.webhook_segredo_iv,
           c.webhook_segredo_tag,
           c.webhook_segredo_anterior_cifrado,
           c.webhook_segredo_anterior_iv,
           c.webhook_segredo_anterior_tag,
           c.webhook_segredo_anterior_expira_em,
           c.webhook_chave_versao
      from plataforma.tenant t
      join integracao.empresa_modo m
        on m.tenant_id = t.id
       and m.deleted_at is null
       and m.modo in ('em_virada_validacao', 'consumidor_erp_rest')
      join integracao.conexao_erp_rest c
        on c.tenant_id = t.id
       and c.ativo
       and c.deleted_at is null
       and c.webhook_ativo
       and c.webhook_segredo_cifrado is not null
     where p_tenant_codigo is not null
       and btrim(p_tenant_codigo) <> ''
       and lower(t.codigo) = lower(btrim(p_tenant_codigo))
       and t.status = 'ativo'
       and t.deleted_at is null
     limit 1
  $$;
revoke all on function integracao.autenticar_webhook_erp(text) from public;
grant execute on function integracao.autenticar_webhook_erp(text) to macuxi_app;

-- =============================================================================================
-- 3. integracao.expurgar_retencao — adiciona idempotencia_api vencida e webhook_recebido.payload
-- =============================================================================================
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

  -- 0124 (RN-INT-25): chaves de idempotência das rotas REST vencidas (retenção 24 h)
  delete from integracao.idempotencia_api i
   where i.id in (select x.id from integracao.idempotencia_api x
                   where x.expira_em < p_agora
                   order by x.expira_em limit p_limite);
  get diagnostics n = row_count;
  item := 'idempotencia_api'; quantidade := n; return next;

  -- 0124 (RN-INT-30): anula payload de webhooks já finalizados há > 30 dias mantendo a linha para deduplicação
  update integracao.webhook_recebido w set payload = null
   where w.id in (select x.id from integracao.webhook_recebido x
                   where x.payload is not null
                     and x.status in ('concluido', 'falhou')
                     and coalesce(x.processado_em, x.recebido_em) < p_agora - interval '30 days'
                   order by coalesce(x.processado_em, x.recebido_em) limit p_limite);
  get diagnostics n = row_count;
  item := 'webhook_recebido.payload'; quantidade := n; return next;
end
$$;

-- =============================================================================================
-- Conferência pelo catálogo: EXECUTE estritamente nos papéis previstos (sem PUBLIC)
-- =============================================================================================
do $$
begin
  if not has_function_privilege('macuxi_app', 'integracao.autenticar_chave(text)', 'EXECUTE')
     or has_function_privilege('public', 'integracao.autenticar_chave(text)', 'EXECUTE')
     or has_function_privilege('macuxi_leitura', 'integracao.autenticar_chave(text)', 'EXECUTE')
     or has_function_privilege('macuxi_worker', 'integracao.autenticar_chave(text)', 'EXECUTE')
     or has_function_privilege('macuxi_portal', 'integracao.autenticar_chave(text)', 'EXECUTE') then
    raise exception '0124: privilégio fora do desenho em integracao.autenticar_chave(text)' using errcode = '42501';
  end if;

  if not has_function_privilege('macuxi_app', 'integracao.autenticar_webhook_erp(text)', 'EXECUTE')
     or has_function_privilege('public', 'integracao.autenticar_webhook_erp(text)', 'EXECUTE')
     or has_function_privilege('macuxi_leitura', 'integracao.autenticar_webhook_erp(text)', 'EXECUTE')
     or has_function_privilege('macuxi_worker', 'integracao.autenticar_webhook_erp(text)', 'EXECUTE')
     or has_function_privilege('macuxi_portal', 'integracao.autenticar_webhook_erp(text)', 'EXECUTE') then
    raise exception '0124: privilégio fora do desenho em integracao.autenticar_webhook_erp(text)' using errcode = '42501';
  end if;

  if not has_function_privilege('macuxi_worker', 'integracao.expurgar_retencao(timestamptz, integer)', 'EXECUTE')
     or has_function_privilege('public', 'integracao.expurgar_retencao(timestamptz, integer)', 'EXECUTE')
     or has_function_privilege('macuxi_app', 'integracao.expurgar_retencao(timestamptz, integer)', 'EXECUTE')
     or has_function_privilege('macuxi_leitura', 'integracao.expurgar_retencao(timestamptz, integer)', 'EXECUTE')
     or has_function_privilege('macuxi_portal', 'integracao.expurgar_retencao(timestamptz, integer)', 'EXECUTE') then
    raise exception '0124: privilégio fora do desenho em integracao.expurgar_retencao(timestamptz, integer)' using errcode = '42501';
  end if;
end
$$;
