-- 0137_plataforma_usuarios (up) — T-0161:
-- Gestão dos operadores da plataforma (/config/usuarios) no Superadmin do FDV,
-- em paridade com /plataforma/acesso do ERP e a matriz de 0122_plataforma_perfis.
-- 5 funções SECURITY DEFINER executáveis apenas por `macuxi_portal`:
--   - plataforma.sa_usuarios_listar(uuid)
--   - plataforma.sa_usuario_criar(uuid, text, text, text, text)
--   - plataforma.sa_usuario_editar(uuid, uuid, text, text, text)
--   - plataforma.sa_usuario_situacao(uuid, uuid, boolean)
--   - plataforma.sa_usuario_redefinir_senha(uuid, uuid, text)
-- Caminho de volta: 0137_plataforma_usuarios.down.sql.

create function plataforma.sa_usuarios_listar(p_sid uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_permitido boolean;
  v_itens jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_usuarios_listar: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_usuarios_listar: só o super-admin' using errcode = '42501';
  end if;

  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is null then
    raise exception 'sa_usuarios_listar: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil_ator <> 'superadmin' then
    select pp.permitido into v_permitido
      from plataforma.super_admin_perfil_permissao pp
     where pp.perfil_plataforma = v_perfil_ator
       and pp.assunto = 'usuarios_plataforma'
       and pp.verbo = 'ver'
       and pp.deleted_at is null;
    if coalesce(v_permitido, false) is false then
      raise exception 'sa_usuarios_listar: sem permissão para ver usuários da plataforma' using errcode = '42501';
    end if;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'nome', s.nome,
      'email', s.email,
      'perfil', s.perfil_plataforma,
      'ativo', s.ativo,
      'ultimo_acesso_em', (
        select to_char(max(ps.ultimo_uso_em) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
          from plataforma.portal_sessao ps
         where ps.super_admin_id = s.id and ps.deleted_at is null
      ),
      'created_at', to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    )
    order by
      case s.perfil_plataforma when 'superadmin' then 1 when 'administrador' then 2 else 3 end,
      lower(s.nome),
      s.id
  ), '[]'::jsonb)
    into v_itens
    from plataforma.super_admin s
   where s.deleted_at is null;

  return jsonb_build_object('ator_id', v_sa, 'ator_perfil', v_perfil_ator, 'usuarios', v_itens);
end
$$;
revoke all on function plataforma.sa_usuarios_listar(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuarios_listar(uuid) to macuxi_portal;

create function plataforma.sa_usuario_criar(
  p_sid uuid,
  p_nome text,
  p_email text,
  p_perfil text,
  p_senha_hash text
)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_permitido boolean;
  v_nome text;
  v_email text;
  v_novo plataforma.super_admin%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_usuario_criar: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_usuario_criar: só o super-admin' using errcode = '42501';
  end if;

  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is null then
    raise exception 'sa_usuario_criar: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil_ator = 'consulta_equipe' then
    raise exception 'sa_usuario_criar: perfil sem permissão para criar usuário' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' then
    select pp.permitido into v_permitido
      from plataforma.super_admin_perfil_permissao pp
     where pp.perfil_plataforma = v_perfil_ator
       and pp.assunto = 'usuarios_plataforma'
       and pp.verbo = 'criar'
       and pp.deleted_at is null;
    if coalesce(v_permitido, false) is false then
      raise exception 'sa_usuario_criar: sem permissão para criar usuário' using errcode = '42501';
    end if;
  end if;

  if p_perfil is null or p_perfil not in ('administrador', 'consulta_equipe') then
    raise exception 'sa_usuario_criar: perfil inválido' using errcode = '22023';
  end if;
  if v_perfil_ator <> 'superadmin' and p_perfil = 'administrador' then
    raise exception 'sa_usuario_criar: só o Master cria administrador' using errcode = '42501';
  end if;

  v_nome := btrim(coalesce(p_nome, ''));
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_nome = '' or char_length(v_nome) > 200 then
    raise exception 'sa_usuario_criar: nome inválido' using errcode = '22023';
  end if;
  if v_email = '' or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'sa_usuario_criar: e-mail inválido' using errcode = '22023';
  end if;
  if p_senha_hash is null or p_senha_hash not like '$argon2id$%' then
    raise exception 'sa_usuario_criar: senha_hash inválido' using errcode = '22023';
  end if;

  insert into plataforma.super_admin (nome, email, perfil_plataforma, senha_hash, ativo)
  values (v_nome, v_email, p_perfil, p_senha_hash, true)
  returning * into v_novo;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.usuario.criar',
    jsonb_build_object('alvo_id', v_novo.id, 'perfil', v_novo.perfil_plataforma, 'ativo', v_novo.ativo)
  );

  return jsonb_build_object(
    'id', v_novo.id,
    'nome', v_novo.nome,
    'email', v_novo.email,
    'perfil', v_novo.perfil_plataforma,
    'ativo', v_novo.ativo,
    'ultimo_acesso_em', null,
    'created_at', to_char(v_novo.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;
revoke all on function plataforma.sa_usuario_criar(uuid, text, text, text, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_criar(uuid, text, text, text, text) to macuxi_portal;

create function plataforma.sa_usuario_editar(
  p_sid uuid,
  p_alvo_id uuid,
  p_nome text,
  p_email text,
  p_perfil text
)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_permitido boolean;
  v_alvo plataforma.super_admin%rowtype;
  v_nome text;
  v_email text;
  v_perfil text;
  v_trocou_email boolean;
  v_atualizado plataforma.super_admin%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_usuario_editar: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_usuario_editar: só o super-admin' using errcode = '42501';
  end if;

  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is null then
    raise exception 'sa_usuario_editar: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil_ator = 'consulta_equipe' then
    raise exception 'sa_usuario_editar: perfil sem permissão para editar usuário' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' then
    select pp.permitido into v_permitido
      from plataforma.super_admin_perfil_permissao pp
     where pp.perfil_plataforma = v_perfil_ator
       and pp.assunto = 'usuarios_plataforma'
       and pp.verbo = 'editar'
       and pp.deleted_at is null;
    if coalesce(v_permitido, false) is false then
      raise exception 'sa_usuario_editar: sem permissão para editar usuário' using errcode = '42501';
    end if;
  end if;

  if p_alvo_id is null then
    raise exception 'sa_usuario_editar: alvo obrigatório' using errcode = '22023';
  end if;
  if p_alvo_id = v_sa then
    raise exception 'sa_usuario_editar: não é permitido editar a própria conta aqui' using errcode = '42501';
  end if;

  select * into v_alvo
    from plataforma.super_admin s
   where s.id = p_alvo_id and s.deleted_at is null
   for update;
  if not found then
    raise exception 'sa_usuario_editar: usuário não encontrado' using errcode = 'P0002';
  end if;

  if v_alvo.perfil_plataforma = 'superadmin' then
    raise exception 'sa_usuario_editar: conta Master não pode ser editada' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' and v_alvo.perfil_plataforma = 'administrador' then
    raise exception 'sa_usuario_editar: só o Master edita administrador' using errcode = '42501';
  end if;

  v_nome := case when p_nome is null then v_alvo.nome else btrim(p_nome) end;
  v_email := case when p_email is null then v_alvo.email else lower(btrim(p_email)) end;
  v_perfil := coalesce(p_perfil, v_alvo.perfil_plataforma);

  if v_nome = '' or char_length(v_nome) > 200 then
    raise exception 'sa_usuario_editar: nome inválido' using errcode = '22023';
  end if;
  if v_email = '' or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'sa_usuario_editar: e-mail inválido' using errcode = '22023';
  end if;
  if v_perfil not in ('administrador', 'consulta_equipe') then
    raise exception 'sa_usuario_editar: perfil inválido' using errcode = '22023';
  end if;
  if v_perfil_ator <> 'superadmin' and v_perfil = 'administrador' then
    raise exception 'sa_usuario_editar: só o Master promove a administrador' using errcode = '42501';
  end if;

  v_trocou_email := lower(v_alvo.email) is distinct from v_email;

  update plataforma.super_admin s
     set nome = v_nome,
         email = v_email,
         perfil_plataforma = v_perfil
   where s.id = p_alvo_id
   returning * into v_atualizado;

  if v_trocou_email or v_alvo.perfil_plataforma is distinct from v_perfil then
    update plataforma.portal_sessao ps
       set revogada_em = now()
     where ps.super_admin_id = p_alvo_id and ps.revogada_em is null;
  end if;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.usuario.editar',
    jsonb_build_object(
      'alvo_id', p_alvo_id,
      'perfil_antes', v_alvo.perfil_plataforma,
      'perfil_depois', v_atualizado.perfil_plataforma,
      'trocou_email', v_trocou_email
    )
  );

  return jsonb_build_object(
    'id', v_atualizado.id,
    'nome', v_atualizado.nome,
    'email', v_atualizado.email,
    'perfil', v_atualizado.perfil_plataforma,
    'ativo', v_atualizado.ativo,
    'ultimo_acesso_em', (
      select to_char(max(ps.ultimo_uso_em) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from plataforma.portal_sessao ps
       where ps.super_admin_id = v_atualizado.id and ps.deleted_at is null
    ),
    'created_at', to_char(v_atualizado.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;
revoke all on function plataforma.sa_usuario_editar(uuid, uuid, text, text, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_editar(uuid, uuid, text, text, text) to macuxi_portal;

create function plataforma.sa_usuario_situacao(
  p_sid uuid,
  p_alvo_id uuid,
  p_ativo boolean
)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_permitido boolean;
  v_alvo plataforma.super_admin%rowtype;
  v_atualizado plataforma.super_admin%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_usuario_situacao: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_usuario_situacao: só o super-admin' using errcode = '42501';
  end if;

  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is null then
    raise exception 'sa_usuario_situacao: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil_ator = 'consulta_equipe' then
    raise exception 'sa_usuario_situacao: perfil sem permissão' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' then
    select pp.permitido into v_permitido
      from plataforma.super_admin_perfil_permissao pp
     where pp.perfil_plataforma = v_perfil_ator
       and pp.assunto = 'usuarios_plataforma'
       and pp.verbo = 'inativar'
       and pp.deleted_at is null;
    if coalesce(v_permitido, false) is false then
      raise exception 'sa_usuario_situacao: sem permissão para alterar situação' using errcode = '42501';
    end if;
  end if;

  if p_alvo_id is null or p_ativo is null then
    raise exception 'sa_usuario_situacao: parâmetros obrigatórios' using errcode = '22023';
  end if;
  if p_alvo_id = v_sa then
    raise exception 'sa_usuario_situacao: não é permitido alterar a própria situação' using errcode = '42501';
  end if;

  select * into v_alvo
    from plataforma.super_admin s
   where s.id = p_alvo_id and s.deleted_at is null
   for update;
  if not found then
    raise exception 'sa_usuario_situacao: usuário não encontrado' using errcode = 'P0002';
  end if;

  if v_alvo.perfil_plataforma = 'superadmin' then
    raise exception 'sa_usuario_situacao: conta Master não pode ser alterada' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' and v_alvo.perfil_plataforma = 'administrador' then
    raise exception 'sa_usuario_situacao: só o Master altera administrador' using errcode = '42501';
  end if;

  update plataforma.super_admin s
     set ativo = p_ativo,
         falhas = case when p_ativo then 0 else s.falhas end,
         bloqueado_ate = case when p_ativo then null else s.bloqueado_ate end
   where s.id = p_alvo_id
   returning * into v_atualizado;

  if not p_ativo then
    update plataforma.portal_sessao ps
       set revogada_em = now()
     where ps.super_admin_id = p_alvo_id and ps.revogada_em is null;
  end if;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.usuario.situacao',
    jsonb_build_object('alvo_id', p_alvo_id, 'ativo_antes', v_alvo.ativo, 'ativo_depois', v_atualizado.ativo)
  );

  return jsonb_build_object(
    'id', v_atualizado.id,
    'nome', v_atualizado.nome,
    'email', v_atualizado.email,
    'perfil', v_atualizado.perfil_plataforma,
    'ativo', v_atualizado.ativo,
    'ultimo_acesso_em', (
      select to_char(max(ps.ultimo_uso_em) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from plataforma.portal_sessao ps
       where ps.super_admin_id = v_atualizado.id and ps.deleted_at is null
    ),
    'created_at', to_char(v_atualizado.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;
revoke all on function plataforma.sa_usuario_situacao(uuid, uuid, boolean) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_situacao(uuid, uuid, boolean) to macuxi_portal;

create function plataforma.sa_usuario_redefinir_senha(
  p_sid uuid,
  p_alvo_id uuid,
  p_senha_hash text
)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_perfil_ator text;
  v_permitido boolean;
  v_alvo plataforma.super_admin%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_usuario_redefinir_senha: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_usuario_redefinir_senha: só o super-admin' using errcode = '42501';
  end if;

  select s.perfil_plataforma into v_perfil_ator
    from plataforma.super_admin s
   where s.id = v_sa and s.deleted_at is null and s.ativo;
  if v_perfil_ator is null then
    raise exception 'sa_usuario_redefinir_senha: super-admin inativo' using errcode = '28000';
  end if;

  if v_perfil_ator = 'consulta_equipe' then
    raise exception 'sa_usuario_redefinir_senha: perfil sem permissão' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' then
    select pp.permitido into v_permitido
      from plataforma.super_admin_perfil_permissao pp
     where pp.perfil_plataforma = v_perfil_ator
       and pp.assunto = 'usuarios_plataforma'
       and pp.verbo = 'editar'
       and pp.deleted_at is null;
    if coalesce(v_permitido, false) is false then
      raise exception 'sa_usuario_redefinir_senha: sem permissão para redefinir senha' using errcode = '42501';
    end if;
  end if;

  if p_alvo_id is null or p_senha_hash is null or p_senha_hash not like '$argon2id$%' then
    raise exception 'sa_usuario_redefinir_senha: parâmetros inválidos' using errcode = '22023';
  end if;
  if p_alvo_id = v_sa then
    raise exception 'sa_usuario_redefinir_senha: use Trocar senha no menu do usuário' using errcode = '42501';
  end if;

  select * into v_alvo
    from plataforma.super_admin s
   where s.id = p_alvo_id and s.deleted_at is null
   for update;
  if not found then
    raise exception 'sa_usuario_redefinir_senha: usuário não encontrado' using errcode = 'P0002';
  end if;

  if v_alvo.perfil_plataforma = 'superadmin' then
    raise exception 'sa_usuario_redefinir_senha: conta Master não pode ser redefinida aqui' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' and v_alvo.perfil_plataforma = 'administrador' then
    raise exception 'sa_usuario_redefinir_senha: só o Master redefine senha de administrador' using errcode = '42501';
  end if;

  update plataforma.super_admin s
     set senha_hash = p_senha_hash,
         falhas = 0,
         bloqueado_ate = null
   where s.id = p_alvo_id;

  update plataforma.portal_sessao ps
     set revogada_em = now()
   where ps.super_admin_id = p_alvo_id and ps.revogada_em is null;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.usuario.redefinir_senha',
    jsonb_build_object('alvo_id', p_alvo_id, 'perfil', v_alvo.perfil_plataforma)
  );

  return jsonb_build_object('ok', true, 'id', p_alvo_id);
end
$$;
revoke all on function plataforma.sa_usuario_redefinir_senha(uuid, uuid, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_redefinir_senha(uuid, uuid, text) to macuxi_portal;
