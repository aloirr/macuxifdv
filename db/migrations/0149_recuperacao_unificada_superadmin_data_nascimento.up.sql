-- 0149_recuperacao_unificada_superadmin_data_nascimento (up):
-- Recuperação unificada de senha (tenant + super_admin), data de nascimento, e-mail de recuperação
-- e proteção permanente da conta superadmin@macuxifdv.com.br.
-- Caminho de volta: 0149_recuperacao_unificada_superadmin_data_nascimento.down.sql.

-- 1. core.usuario: data_nascimento, email_recuperacao e controle de brute-force da recuperação
-- (sem GRANT SELECT para macuxi_leitura: LGPD)
alter table core.usuario add column data_nascimento date;
alter table core.usuario add column email_recuperacao text;
alter table core.usuario add column recuperacao_falhas smallint not null default 0;
alter table core.usuario add column recuperacao_bloqueado_ate timestamptz;

alter table core.usuario add constraint usuario_email_recuperacao_formato check (
  email_recuperacao is null or (
    email_recuperacao = lower(btrim(email_recuperacao))
    and char_length(email_recuperacao) <= 180
    and email_recuperacao ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and lower(btrim(email_recuperacao)) is distinct from lower(btrim(email))
  )
);
alter table core.usuario add constraint usuario_recuperacao_falhas_faixa check (recuperacao_falhas >= 0);

-- 2. plataforma.super_admin: data_nascimento, email_recuperacao, permanente e senha temporária
alter table plataforma.super_admin add column data_nascimento date;
alter table plataforma.super_admin add column email_recuperacao text;
alter table plataforma.super_admin add column permanente boolean not null default false;
alter table plataforma.super_admin add column trocar_senha boolean not null default false;
alter table plataforma.super_admin add column senha_expira_em timestamptz;
alter table plataforma.super_admin add column senha_temporaria_hash text;
alter table plataforma.super_admin add column senha_temporaria_expira_em timestamptz;
alter table plataforma.super_admin add column senha_temporaria_criada_em timestamptz;
alter table plataforma.super_admin add column recuperacao_falhas smallint not null default 0;
alter table plataforma.super_admin add column recuperacao_bloqueado_ate timestamptz;

alter table plataforma.super_admin add constraint super_admin_email_recuperacao_formato check (
  email_recuperacao is null or (
    email_recuperacao = lower(btrim(email_recuperacao))
    and char_length(email_recuperacao) <= 180
    and email_recuperacao ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and lower(btrim(email_recuperacao)) is distinct from lower(btrim(email))
  )
);
alter table plataforma.super_admin add constraint super_admin_senha_expira_so_trocar
  check (senha_expira_em is null or trocar_senha);
alter table plataforma.super_admin add constraint super_admin_senha_temporaria_completa check (
  (senha_temporaria_hash is null) = (senha_temporaria_expira_em is null)
  and (senha_temporaria_hash is null) = (senha_temporaria_criada_em is null)
);
alter table plataforma.super_admin add constraint super_admin_senha_temporaria_argon2id
  check (senha_temporaria_hash is null or senha_temporaria_hash like '$argon2id$%');
alter table plataforma.super_admin add constraint super_admin_recuperacao_falhas_faixa
  check (recuperacao_falhas >= 0);

-- 3. Marcação permanente idempotente e proteção de gatilho na conta superadmin@macuxifdv.com.br
update plataforma.super_admin
   set permanente = true
 where lower(email) = 'superadmin@macuxifdv.com.br'
   and deleted_at is null;

create function plataforma.super_admin_proteger_permanente()
  returns trigger
  language plpgsql volatile security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
begin
  if tg_op = 'DELETE' then
    if old.permanente then
      raise exception 'super_admin: conta permanente da plataforma não pode ser excluída' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.permanente then
    if not new.ativo then
      raise exception 'super_admin: conta permanente da plataforma não pode ser desativada' using errcode = '42501';
    end if;
    if new.deleted_at is not null then
      raise exception 'super_admin: conta permanente da plataforma não pode ser excluída' using errcode = '42501';
    end if;
    if lower(btrim(new.email)) is distinct from lower(btrim(old.email)) then
      raise exception 'super_admin: e-mail da conta permanente não pode ser alterado' using errcode = '42501';
    end if;
    if not new.permanente then
      raise exception 'super_admin: conta permanente não pode perder a marcação permanente' using errcode = '42501';
    end if;
    if new.perfil_plataforma is distinct from old.perfil_plataforma then
      raise exception 'super_admin: perfil da conta permanente não pode ser alterado' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;
revoke all on function plataforma.super_admin_proteger_permanente() from public;

create trigger super_admin_proteger_permanente_tg
  before update or delete on plataforma.super_admin
  for each row execute function plataforma.super_admin_proteger_permanente();

-- 4. Atualiza plataforma.criar_super_admin para proteger permanente e marcar superadmin@macuxifdv.com.br na criação
create or replace function plataforma.criar_super_admin(p jsonb)
  returns jsonb
  language plpgsql volatile security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  c_argon2id constant text := '^\$argon2id\$v=[0-9]+\$m=[0-9]+,t=[0-9]+,p=[0-9]+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$';
  v_acao text;
  v_email text;
  v_nome text;
  v_hash text;
  v_id uuid;
  v_ativo boolean;
  v_permanente boolean;
  v_res text;
  v_n integer := 0;
begin
  if current_setting('is_superuser') = 'on' then
    perform set_config('log_min_duration_statement', '-1', true), set_config('log_statement', 'none', true);
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'criar_super_admin: a entrada deve ser um objeto JSON' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('acao', 'email', 'nome', 'senha_hash')) then
    raise exception 'criar_super_admin: chave desconhecida (aceita acao, email, nome, senha_hash)' using errcode = '22023';
  end if;
  v_acao := p ->> 'acao';
  if v_acao is null or v_acao not in ('criar', 'redefinir', 'desativar') then
    raise exception 'criar_super_admin: acao deve ser criar, redefinir ou desativar' using errcode = '22023';
  end if;
  v_email := btrim(p ->> 'email');
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'criar_super_admin: e-mail inválido' using errcode = '22023';
  end if;
  if v_acao = 'desativar' then
    if p ? 'senha_hash' or p ? 'nome' then
      raise exception 'criar_super_admin: desativar não aceita senha_hash nem nome' using errcode = '22023';
    end if;
  else
    v_hash := p ->> 'senha_hash';
    if v_hash is null or v_hash !~ c_argon2id then
      raise exception 'criar_super_admin: senha_hash deve ser argon2id (formato PHC)' using errcode = '22023';
    end if;
  end if;
  if v_acao = 'criar' then
    v_nome := nullif(btrim(p ->> 'nome'), '');
    if v_nome is null or char_length(v_nome) > 200 then
      raise exception 'criar_super_admin: nome obrigatório (até 200 caracteres)' using errcode = '22023';
    end if;
  elsif v_acao = 'redefinir' and p ? 'nome' then
    raise exception 'criar_super_admin: redefinir não aceita nome' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('plataforma.criar_super_admin'));
  select s.id, s.ativo, s.permanente into v_id, v_ativo, v_permanente
    from plataforma.super_admin s
   where lower(s.email) = lower(v_email) and s.deleted_at is null
     for update;

  if v_acao = 'criar' then
    if v_id is not null then
      v_res := 'sem_mudanca';
    else
      insert into plataforma.super_admin (email, nome, senha_hash, permanente)
      values (v_email, v_nome, v_hash, lower(v_email) = 'superadmin@macuxifdv.com.br')
      returning id into v_id;
      v_res := 'criado';
    end if;
  elsif v_id is null then
    v_res := 'nao_encontrado';
  elsif v_acao = 'redefinir' then
    update plataforma.super_admin s
       set senha_hash = v_hash,
           falhas = 0,
           bloqueado_ate = null,
           trocar_senha = false,
           senha_expira_em = null,
           senha_temporaria_hash = null,
           senha_temporaria_expira_em = null,
           senha_temporaria_criada_em = null
     where s.id = v_id;
    v_res := 'redefinido';
  elsif coalesce(v_permanente, false) then
    raise exception 'criar_super_admin: conta permanente da plataforma não pode ser desativada' using errcode = '42501';
  elsif not v_ativo then
    v_res := 'sem_mudanca';
  else
    if not exists (select 1 from plataforma.super_admin s where s.ativo and s.deleted_at is null and s.id <> v_id) then
      raise exception 'criar_super_admin: não dá para desativar o último super-admin ativo' using errcode = '22023';
    end if;
    update plataforma.super_admin s set ativo = false where s.id = v_id;
    v_res := 'desativado';
  end if;

  if v_res in ('redefinido', 'desativado') then
    update plataforma.portal_sessao x set revogada_em = now()
     where x.super_admin_id = v_id and x.revogada_em is null and x.expira_em > now();
    get diagnostics v_n = row_count;
    update plataforma.super_admin_sessao x set revogada_em = now() where x.super_admin_id = v_id and x.revogada_em is null;
  end if;
  if v_res in ('criado', 'redefinido', 'desativado') then
    perform plataforma.sa_registrar_auditoria(null, v_id, null, null, null, 'sa.super_admin.' || v_acao,
      jsonb_build_object('resultado', v_res, 'sessoes_revogadas', v_n));
  end if;
  return jsonb_build_object('resultado', v_res, 'super_admin_id', v_id, 'sessoes_revogadas', v_n);
end
$$;

-- 5. Novas funções SECURITY DEFINER para recuperação unificada e senha temporária do super_admin (EXECUTE só macuxi_portal)
create function plataforma.sa_recuperacao_consultar(p_email text)
  returns table (
    id uuid,
    nome text,
    email text,
    ativo boolean,
    data_nascimento text,
    email_recuperacao text,
    recuperacao_falhas smallint,
    recuperacao_bloqueado_ate timestamptz,
    senha_temporaria_criada_em timestamptz,
    permanente boolean
  )
  language sql stable security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
  select s.id,
         s.nome,
         s.email,
         s.ativo,
         to_char(s.data_nascimento, 'YYYY-MM-DD') as data_nascimento,
         s.email_recuperacao,
         s.recuperacao_falhas,
         s.recuperacao_bloqueado_ate,
         s.senha_temporaria_criada_em,
         s.permanente
    from plataforma.super_admin s
   where lower(btrim(s.email)) = lower(btrim(coalesce(p_email, '')))
     and s.deleted_at is null
   limit 1;
$$;
revoke all on function plataforma.sa_recuperacao_consultar(text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_recuperacao_consultar(text) to macuxi_portal;

create function plataforma.sa_recuperacao_emitir_temporaria(
  p_id uuid,
  p_senha_hash text,
  p_expira_em timestamptz,
  p_email_recuperacao text default null
)
  returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_email_rec text;
  v_sa plataforma.super_admin%rowtype;
  v_atualizado integer;
begin
  if p_id is null or p_senha_hash is null or p_senha_hash not like '$argon2id$%' or p_expira_em is null then
    raise exception 'sa_recuperacao_emitir_temporaria: parâmetros inválidos' using errcode = '22023';
  end if;

  v_email_rec := nullif(lower(btrim(coalesce(p_email_recuperacao, ''))), '');

  select * into v_sa
    from plataforma.super_admin s
   where s.id = p_id
     and s.deleted_at is null
     and s.ativo
     for update;

  if not found then
    return false;
  end if;

  if v_sa.recuperacao_bloqueado_ate is not null and v_sa.recuperacao_bloqueado_ate > now() then
    return false;
  end if;
  if v_sa.senha_temporaria_criada_em is not null and v_sa.senha_temporaria_criada_em > now() - interval '15 minutes' then
    return false;
  end if;
  if v_email_rec is not null and v_sa.email_recuperacao is not null then
    return false;
  end if;

  update plataforma.super_admin s
     set senha_temporaria_hash = p_senha_hash,
         senha_temporaria_expira_em = p_expira_em,
         senha_temporaria_criada_em = now(),
         recuperacao_falhas = 0,
         recuperacao_bloqueado_ate = null,
         email_recuperacao = coalesce(s.email_recuperacao, v_email_rec)
   where s.id = p_id
     and s.deleted_at is null
     and s.ativo
     and (s.recuperacao_bloqueado_ate is null or s.recuperacao_bloqueado_ate <= now())
     and (s.senha_temporaria_criada_em is null or s.senha_temporaria_criada_em <= now() - interval '15 minutes')
     and (v_email_rec is null or s.email_recuperacao is null);

  get diagnostics v_atualizado = row_count;
  if v_atualizado > 0 then
    perform plataforma.sa_registrar_auditoria(
      'super_admin', p_id, null, null, null, 'sa.recuperacao.emitir_temporaria',
      jsonb_build_object('cadastrou_email_recuperacao', v_email_rec is not null)
    );
    return true;
  end if;
  return false;
end
$$;
revoke all on function plataforma.sa_recuperacao_emitir_temporaria(uuid, text, timestamptz, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_recuperacao_emitir_temporaria(uuid, text, timestamptz, text) to macuxi_portal;

create function plataforma.sa_recuperacao_registrar_falha(p_id uuid)
  returns table (falhas smallint, bloqueado_ate timestamptz)
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_falhas smallint;
  v_bloqueado timestamptz;
  v_agora timestamptz := now();
begin
  select s.recuperacao_falhas, s.recuperacao_bloqueado_ate
    into v_falhas, v_bloqueado
    from plataforma.super_admin s
   where s.id = p_id and s.deleted_at is null
     for update;

  if not found then
    return;
  end if;

  if v_bloqueado is not null and v_bloqueado > v_agora then
    return query select v_falhas, v_bloqueado;
    return;
  end if;

  if v_bloqueado is not null then
    v_falhas := 1;
    v_bloqueado := null;
  else
    v_falhas := v_falhas + 1;
  end if;

  if v_falhas >= 5 then
    v_falhas := 0;
    v_bloqueado := v_agora + interval '15 minutes';
  end if;

  update plataforma.super_admin s
     set recuperacao_falhas = v_falhas,
         recuperacao_bloqueado_ate = v_bloqueado
   where s.id = p_id;

  return query select v_falhas, v_bloqueado;
end
$$;
revoke all on function plataforma.sa_recuperacao_registrar_falha(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_recuperacao_registrar_falha(uuid) to macuxi_portal;

create function plataforma.sa_super_admin_temporaria_para_login(p_email text)
  returns table (
    conta_id uuid,
    senha_temporaria_hash text,
    senha_temporaria_expira_em timestamptz,
    trocar_senha boolean,
    senha_expira_em timestamptz
  )
  language sql stable security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
  select s.id as conta_id,
         s.senha_temporaria_hash,
         s.senha_temporaria_expira_em,
         s.trocar_senha,
         s.senha_expira_em
    from plataforma.super_admin s
   where lower(btrim(s.email)) = lower(btrim(coalesce(p_email, '')))
     and s.deleted_at is null
     and s.ativo
   limit 1;
$$;
revoke all on function plataforma.sa_super_admin_temporaria_para_login(text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_super_admin_temporaria_para_login(text) to macuxi_portal;

create function plataforma.sa_consumir_temporaria_e_trocar_senha(p_id uuid, p_nova_senha_hash text)
  returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_atualizado integer;
  v_n integer := 0;
begin
  if p_id is null or p_nova_senha_hash is null or p_nova_senha_hash not like '$argon2id$%' then
    raise exception 'sa_consumir_temporaria_e_trocar_senha: parâmetros inválidos' using errcode = '22023';
  end if;

  update plataforma.super_admin s
     set senha_hash = p_nova_senha_hash,
         trocar_senha = false,
         senha_expira_em = null,
         senha_temporaria_hash = null,
         senha_temporaria_expira_em = null,
         senha_temporaria_criada_em = null,
         falhas = 0,
         bloqueado_ate = null,
         recuperacao_falhas = 0,
         recuperacao_bloqueado_ate = null
   where s.id = p_id
     and s.deleted_at is null
     and s.ativo;

  get diagnostics v_atualizado = row_count;
  if v_atualizado = 0 then
    return false;
  end if;

  update plataforma.portal_sessao ps
     set revogada_em = now()
   where ps.super_admin_id = p_id
     and ps.revogada_em is null;
  get diagnostics v_n = row_count;

  update plataforma.super_admin_sessao ss
     set revogada_em = now()
   where ss.super_admin_id = p_id
     and ss.revogada_em is null;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', p_id, null, null, null, 'sa.senha.trocar_temporaria',
    jsonb_build_object('sessoes_revogadas', v_n)
  );
  return true;
end
$$;
revoke all on function plataforma.sa_consumir_temporaria_e_trocar_senha(uuid, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_consumir_temporaria_e_trocar_senha(uuid, text) to macuxi_portal;

-- 6. Atualiza funções da 0137 (sa_usuarios_listar, sa_usuario_criar, sa_usuario_editar, sa_usuario_situacao)
-- mantendo 100% de retrocompatibilidade nas assinaturas da 0137 e adicionando sobrecargas com data_nascimento e email_recuperacao
create or replace function plataforma.sa_usuarios_listar(p_sid uuid)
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
      'permanente', s.permanente,
      'data_nascimento', to_char(s.data_nascimento, 'YYYY-MM-DD'),
      'email_recuperacao', s.email_recuperacao,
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

create function plataforma.sa_usuario_criar(
  p_sid uuid,
  p_nome text,
  p_email text,
  p_perfil text,
  p_senha_hash text,
  p_data_nascimento date,
  p_email_recuperacao text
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
  v_email_rec text;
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
  v_email_rec := nullif(lower(btrim(coalesce(p_email_recuperacao, ''))), '');
  if v_nome = '' or char_length(v_nome) > 200 then
    raise exception 'sa_usuario_criar: nome inválido' using errcode = '22023';
  end if;
  if v_email = '' or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'sa_usuario_criar: e-mail inválido' using errcode = '22023';
  end if;
  if v_email_rec is not null and (char_length(v_email_rec) > 180 or v_email_rec !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or v_email_rec = v_email) then
    raise exception 'sa_usuario_criar: e-mail de recuperação inválido' using errcode = '22023';
  end if;
  if p_data_nascimento is not null and (p_data_nascimento < date '1900-01-01' or p_data_nascimento > current_date) then
    raise exception 'sa_usuario_criar: data de nascimento inválida' using errcode = '22023';
  end if;
  if p_senha_hash is null or p_senha_hash not like '$argon2id$%' then
    raise exception 'sa_usuario_criar: senha_hash inválido' using errcode = '22023';
  end if;

  insert into plataforma.super_admin (nome, email, perfil_plataforma, senha_hash, ativo, data_nascimento, email_recuperacao)
  values (v_nome, v_email, p_perfil, p_senha_hash, true, p_data_nascimento, v_email_rec)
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
    'permanente', v_novo.permanente,
    'data_nascimento', to_char(v_novo.data_nascimento, 'YYYY-MM-DD'),
    'email_recuperacao', v_novo.email_recuperacao,
    'ultimo_acesso_em', null,
    'created_at', to_char(v_novo.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;
revoke all on function plataforma.sa_usuario_criar(uuid, text, text, text, text, date, text) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_criar(uuid, text, text, text, text, date, text) to macuxi_portal;

create or replace function plataforma.sa_usuario_criar(
  p_sid uuid,
  p_nome text,
  p_email text,
  p_perfil text,
  p_senha_hash text
)
  returns jsonb
  language sql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
  select plataforma.sa_usuario_criar(p_sid, p_nome, p_email, p_perfil, p_senha_hash, null::date, null::text);
$$;

create function plataforma.sa_usuario_editar(
  p_sid uuid,
  p_alvo_id uuid,
  p_nome text,
  p_email text,
  p_perfil text,
  p_data_nascimento date,
  p_email_recuperacao text,
  p_atualizar_data_nascimento boolean,
  p_atualizar_email_recuperacao boolean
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
  v_data_nasc date;
  v_email_rec text;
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

  if v_alvo.perfil_plataforma = 'superadmin' or v_alvo.permanente then
    raise exception 'sa_usuario_editar: conta Master não pode ser editada' using errcode = '42501';
  end if;
  if v_perfil_ator <> 'superadmin' and v_alvo.perfil_plataforma = 'administrador' then
    raise exception 'sa_usuario_editar: só o Master edita administrador' using errcode = '42501';
  end if;

  v_nome := case when p_nome is null then v_alvo.nome else btrim(p_nome) end;
  v_email := case when p_email is null then v_alvo.email else lower(btrim(p_email)) end;
  v_perfil := coalesce(p_perfil, v_alvo.perfil_plataforma);
  v_data_nasc := case when coalesce(p_atualizar_data_nascimento, false) then p_data_nascimento else v_alvo.data_nascimento end;
  v_email_rec := case when coalesce(p_atualizar_email_recuperacao, false) then nullif(lower(btrim(coalesce(p_email_recuperacao, ''))), '') else v_alvo.email_recuperacao end;

  if v_nome = '' or char_length(v_nome) > 200 then
    raise exception 'sa_usuario_editar: nome inválido' using errcode = '22023';
  end if;
  if v_email = '' or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'sa_usuario_editar: e-mail inválido' using errcode = '22023';
  end if;
  if v_email_rec is not null and (char_length(v_email_rec) > 180 or v_email_rec !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or v_email_rec = v_email) then
    raise exception 'sa_usuario_editar: e-mail de recuperação inválido' using errcode = '22023';
  end if;
  if (p_data_nascimento is not null and (p_data_nascimento < date '1900-01-01' or p_data_nascimento > current_date))
     or (v_data_nasc is not null and (v_data_nasc < date '1900-01-01' or v_data_nasc > current_date)) then
    raise exception 'sa_usuario_editar: data de nascimento inválida' using errcode = '22023';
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
         perfil_plataforma = v_perfil,
         data_nascimento = v_data_nasc,
         email_recuperacao = v_email_rec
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
    'permanente', v_atualizado.permanente,
    'data_nascimento', to_char(v_atualizado.data_nascimento, 'YYYY-MM-DD'),
    'email_recuperacao', v_atualizado.email_recuperacao,
    'ultimo_acesso_em', (
      select to_char(max(ps.ultimo_uso_em) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from plataforma.portal_sessao ps
       where ps.super_admin_id = v_atualizado.id and ps.deleted_at is null
    ),
    'created_at', to_char(v_atualizado.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;
revoke all on function plataforma.sa_usuario_editar(uuid, uuid, text, text, text, date, text, boolean, boolean) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_usuario_editar(uuid, uuid, text, text, text, date, text, boolean, boolean) to macuxi_portal;

create or replace function plataforma.sa_usuario_editar(
  p_sid uuid,
  p_alvo_id uuid,
  p_nome text,
  p_email text,
  p_perfil text
)
  returns jsonb
  language sql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
  select plataforma.sa_usuario_editar(p_sid, p_alvo_id, p_nome, p_email, p_perfil, null::date, null::text, false, false);
$$;

create or replace function plataforma.sa_usuario_situacao(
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

  if v_alvo.perfil_plataforma = 'superadmin' or v_alvo.permanente then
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
    'permanente', v_atualizado.permanente,
    'data_nascimento', to_char(v_atualizado.data_nascimento, 'YYYY-MM-DD'),
    'email_recuperacao', v_atualizado.email_recuperacao,
    'ultimo_acesso_em', (
      select to_char(max(ps.ultimo_uso_em) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from plataforma.portal_sessao ps
       where ps.super_admin_id = v_atualizado.id and ps.deleted_at is null
    ),
    'created_at', to_char(v_atualizado.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  );
end
$$;

-- 7. Atualiza plataforma.sa_abrir_sessao_portal para descartar senha temporária pendente do super_admin ao entrar com a senha definitiva
create or replace function plataforma.sa_abrir_sessao_portal(p jsonb)
  returns table (sessao_id uuid, expira_em timestamptz)
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
#variable_conflict use_column
declare
  c_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_tipo text;
  v_sa uuid;
  v_sid uuid;
  v_expira timestamptz := now() + interval '8 hours';
  v_e jsonb;
  v_n integer;
  v_t uuid;
  v_u uuid;
  v_vistos uuid[] := '{}';
  v_usuarios uuid[] := '{}';
  v_versoes integer[] := '{}';
  v_versao integer;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'sa_abrir_sessao_portal: a entrada deve ser um objeto JSON' using errcode = '22023';
  end if;
  v_tipo := p ->> 'tipo';
  if v_tipo = 'super_admin' then
    if p ? 'empresas' or coalesce(jsonb_typeof(p -> 'super_admin_id'), 'null') <> 'string' or (p ->> 'super_admin_id') !~ c_uuid then
      raise exception 'sa_abrir_sessao_portal: super_admin exige super_admin_id (UUID) e não aceita empresas' using errcode = '22023';
    end if;
    v_sa := (p ->> 'super_admin_id')::uuid;
    if not exists (select 1 from plataforma.super_admin s where s.id = v_sa and s.deleted_at is null and s.ativo) then
      return;
    end if;
    -- 0149: entrou com a senha definitiva -> descarta eventual senha temporária pendente
    update plataforma.super_admin s
       set senha_temporaria_hash = null,
           senha_temporaria_expira_em = null,
           senha_temporaria_criada_em = null
     where s.id = v_sa
       and s.senha_temporaria_hash is not null;
    insert into plataforma.portal_sessao (tipo, super_admin_id, criada_em, ultimo_uso_em, expira_em)
    values ('super_admin', v_sa, now(), now(), v_expira)
    returning id into v_sid;
    perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, v_sid, null, 'sa.sessao.aberta', '{}'::jsonb);
  elsif v_tipo = 'admin_cliente' then
    if p ? 'super_admin_id' or coalesce(jsonb_typeof(p -> 'empresas'), 'null') <> 'array' then
      raise exception 'sa_abrir_sessao_portal: admin_cliente exige a lista empresas e não aceita super_admin_id' using errcode = '22023';
    end if;
    v_n := jsonb_array_length(p -> 'empresas');
    if v_n not between 1 and 20 then
      raise exception 'sa_abrir_sessao_portal: de 1 a 20 empresas' using errcode = '22023';
    end if;
    for v_e in select x.value from jsonb_array_elements(p -> 'empresas') x loop
      if jsonb_typeof(v_e) <> 'object' or coalesce(jsonb_typeof(v_e -> 'tenant_id'), 'null') <> 'string'
         or coalesce(jsonb_typeof(v_e -> 'usuario_id'), 'null') <> 'string'
         or (v_e ->> 'tenant_id') !~ c_uuid or (v_e ->> 'usuario_id') !~ c_uuid then
        raise exception 'sa_abrir_sessao_portal: cada empresa é { tenant_id, usuario_id } (UUID)' using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(v_e -> 'sessao_versao'), 'null') <> 'null'
         and (jsonb_typeof(v_e -> 'sessao_versao') <> 'number' or (v_e ->> 'sessao_versao') !~ '^[0-9]{1,9}$') then
        raise exception 'sa_abrir_sessao_portal: sessao_versao deve ser inteiro >= 0' using errcode = '22023';
      end if;
      v_t := (v_e ->> 'tenant_id')::uuid;
      v_u := (v_e ->> 'usuario_id')::uuid;
      if v_t = any (v_vistos) then
        raise exception 'sa_abrir_sessao_portal: empresa repetida' using errcode = '22023';
      end if;
      v_vistos := v_vistos || v_t;
      select u.sessao_versao into v_versao
        from core.usuario u join plataforma.tenant t on t.id = u.tenant_id
       where u.tenant_id = v_t and u.id = v_u and u.perfil = 'admin' and u.ativo and u.bloqueado_em is null
         and u.senha_hash is not null and not u.trocar_senha and u.deleted_at is null and t.status = 'ativo' and t.deleted_at is null
         and plataforma.usuario_entra_no_portal(u.tenant_id, u.id);
      if not found then
        return;
      end if;
      if coalesce(jsonb_typeof(v_e -> 'sessao_versao'), 'null') <> 'null' and (v_e ->> 'sessao_versao')::integer <> v_versao then
        return;
      end if;
      v_usuarios := v_usuarios || v_u;
      v_versoes := v_versoes || v_versao;
    end loop;
    insert into plataforma.portal_sessao (tipo, criada_em, ultimo_uso_em, expira_em)
    values ('admin_cliente', now(), now(), v_expira)
    returning id into v_sid;
    insert into plataforma.portal_sessao_empresa (sessao_id, tenant_alvo_id, usuario_id, sessao_versao)
    select v_sid, x.t, x.u, x.v
      from unnest(v_vistos, v_usuarios, v_versoes) as x (t, u, v);
    if v_n = 1 then
      update plataforma.portal_sessao x set tenant_atual_id = v_t, usuario_atual_id = v_u where x.id = v_sid;
    end if;
    perform plataforma.sa_registrar_auditoria('admin_cliente', null, case when v_n = 1 then v_u end, v_sid,
      case when v_n = 1 then v_t end, 'sa.sessao.aberta', jsonb_build_object('empresas', v_n));
  else
    raise exception 'sa_abrir_sessao_portal: tipo deve ser super_admin ou admin_cliente' using errcode = '22023';
  end if;
  sessao_id := v_sid;
  expira_em := v_expira;
  return next;
end
$$;
