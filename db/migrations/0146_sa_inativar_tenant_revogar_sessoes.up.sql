-- 0146_sa_inativar_tenant_revogar_sessoes.up.sql (2A-01)
-- Corrige plataforma.sa_inativar_tenant para que, na mesma transação ao suspender uma empresa:
--   1) revogue todas as sessões vivas de app/BKO em core.sessao do tenant (revogado_em = v_agora);
--   2) incremente sessao_versao de todos os usuários vivos do tenant em core.usuario (derruba JWTs ativos);
--   3) revogue todas as sessões vivas de admin_cliente no portal vinculadas ao tenant em plataforma.portal_sessao.
-- Preserva assinatura, SECURITY DEFINER, search_path, validações, idempotência, auditoria, evento e privilégios da 0072.
-- Dono: banco-dados.

create or replace function plataforma.sa_inativar_tenant(p_sid uuid, p_tenant uuid, p_motivo text)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_t record;
  v_agora timestamptz := now();
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_inativar_tenant: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_inativar_tenant: só o super-admin' using errcode = '42501';
  end if;
  if p_tenant is null then
    raise exception 'sa_inativar_tenant: tenant obrigatório' using errcode = '22023';
  end if;
  if p_motivo is not null
     and p_motivo not in ('inadimplencia', 'pedido_do_cliente', 'fim_do_contrato', 'implantacao_cancelada', 'outro') then
    raise exception 'sa_inativar_tenant: motivo fora da lista (opcional: nulo = sem motivo)' using errcode = '22023';
  end if;
  select t.status, t.inativada_em, t.motivo_inativacao into v_t
    from plataforma.tenant t where t.id = p_tenant and t.deleted_at is null for update;
  if not found then
    raise exception 'sa_inativar_tenant: empresa não encontrada' using errcode = 'P0002', hint = 'TENANT_NAO_ENCONTRADO';
  end if;
  if v_t.status = 'encerrado'
     or exists (select 1 from plataforma.exclusao_empresa x where x.empresa_id = p_tenant and x.situacao = 'em_andamento') then
    raise exception 'sa_inativar_tenant: há exclusão em andamento' using errcode = '55000', hint = 'EXCLUSAO_EM_ANDAMENTO';
  end if;
  if v_t.status = 'suspenso' then
    return jsonb_build_object('tenant_id', p_tenant, 'status', 'suspenso', 'inativada_em', plataforma.instante_iso(v_t.inativada_em),
                              'motivo', v_t.motivo_inativacao, 'resultado', 'sem_mudanca');
  end if;
  update plataforma.tenant set status = 'suspenso', inativada_em = v_agora, motivo_inativacao = p_motivo where id = p_tenant;
  update core.sessao s
     set revogado_em = v_agora
   where s.tenant_id = p_tenant
     and s.revogado_em is null;
  update core.usuario u
     set sessao_versao = u.sessao_versao + 1
   where u.tenant_id = p_tenant
     and u.deleted_at is null;
  update plataforma.portal_sessao x
     set revogada_em = v_agora
   where x.tipo = 'admin_cliente'
     and x.revogada_em is null
     and exists (select 1 from plataforma.portal_sessao_empresa e
                  where e.sessao_id = x.id
                    and e.tenant_alvo_id = p_tenant
                    and e.deleted_at is null);
  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_tenant, 'tenant.inativado',
    jsonb_build_object('motivo', p_motivo, 'antes', v_t.status, 'depois', 'suspenso'));
  insert into plataforma.evento (tenant_id, nome, modulo, agregado_id, payload, ocorrido_em)
  values (p_tenant, 'plataforma.tenant.inativado@1', 'plataforma', p_tenant,
          jsonb_build_object('tenant_id', p_tenant, 'motivo', p_motivo, 'inativada_em', plataforma.instante_iso(v_agora)), v_agora);
  return jsonb_build_object('tenant_id', p_tenant, 'status', 'suspenso', 'inativada_em', plataforma.instante_iso(v_agora),
                            'motivo', p_motivo, 'resultado', 'alterado');
end
$$;
revoke all on function plataforma.sa_inativar_tenant(uuid, uuid, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_inativar_tenant(uuid, uuid, text) to macuxi_portal;
