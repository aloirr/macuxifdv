-- 0113_core_sessao_inatividade (down) — volta ao catálogo da migração anterior (T-0211, ADR 0079):
-- 1. Sai a plataforma.sa_marcar_uso_portal (com os grants).
-- 2. A plataforma.sa_sessao_valida volta ao texto da 0077 (drop + create, retorno sem criada_em e ultimo_uso_em; volta a gravar
--    ultimo_uso_em = now() a cada chamada), com os grants da 0077 (só o macuxi_portal).
-- 3. Saem os 3 checks e as 3 colunas de core.sessao (o SELECT por coluna do macuxi_leitura cai junto). Perda: o canal e os
--    tempos de início e último uso; reaplicar a 0113 refaz o preenchimento pelo created_at.
-- Antes: volte o código do Core que lê ou grava as colunas e que chama a sa_marcar_uso_portal.

drop function if exists plataforma.sa_marcar_uso_portal(uuid);

-- sa_sessao_valida: texto e grants da 0077
drop function if exists plataforma.sa_sessao_valida(uuid);
create function plataforma.sa_sessao_valida(p_sid uuid)
  returns table (tipo text, super_admin_id uuid, tenant_id uuid, usuario_id uuid, expira_em timestamptz, sem_filial boolean)
  language sql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    update plataforma.portal_sessao x
       set ultimo_uso_em = now()
     where x.id = p_sid and x.revogada_em is null and x.deleted_at is null and x.expira_em > now()
       and (
         (x.tipo = 'super_admin'
          and exists (select 1 from plataforma.super_admin s where s.id = x.super_admin_id and s.deleted_at is null and s.ativo))
         or (x.tipo = 'admin_cliente' and x.tenant_atual_id is null)
         or (x.tipo = 'admin_cliente'
             and exists (select 1 from core.usuario u join plataforma.tenant t on t.id = u.tenant_id
                          where u.tenant_id = x.tenant_atual_id and u.id = x.usuario_atual_id and u.perfil = 'admin' and u.ativo
                            and u.bloqueado_em is null and u.senha_hash is not null and u.deleted_at is null
                            and t.status = 'ativo' and t.deleted_at is null
                            -- 0046: cai na hora se a conta da empresa atual deixou de ser só admin com acesso.portal
                            and plataforma.usuario_entra_no_portal(u.tenant_id, u.id)))
       )
       -- 0040: admin do cliente cai na hora se a senha de QUALQUER conta conferida no login mudou (sessao_versao) ou ficou
       -- a trocar (RN-CORE-34): a sessão inteira nasceu do conhecimento daquela senha
       and (x.tipo <> 'admin_cliente'
            or not exists (select 1 from plataforma.portal_sessao_empresa e
                             join core.usuario u on u.tenant_id = e.tenant_alvo_id and u.id = e.usuario_id
                            where e.sessao_id = x.id and e.deleted_at is null
                              and (u.sessao_versao <> e.sessao_versao or u.trocar_senha)))
    returning x.tipo, x.super_admin_id, x.tenant_atual_id, x.usuario_atual_id, x.expira_em,
      -- 0077 (RN-CORE-39): admin do cliente sem filial de cadastro; super-admin e sessão sem empresa escolhida = false
      case when x.tipo = 'admin_cliente' and x.usuario_atual_id is not null
           then coalesce((select u.filial_cadastro_id is null from core.usuario u
                           where u.tenant_id = x.tenant_atual_id and u.id = x.usuario_atual_id), false)
           else false end
  $$;
revoke all on function plataforma.sa_sessao_valida(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_sessao_valida(uuid) to macuxi_portal;

alter table core.sessao drop constraint if exists sessao_uso_depois_do_inicio;
alter table core.sessao drop constraint if exists sessao_web_tempos;
alter table core.sessao drop constraint if exists sessao_canal_valido;
alter table core.sessao drop column if exists ultimo_uso_em;
alter table core.sessao drop column if exists iniciada_em;
alter table core.sessao drop column if exists canal;
