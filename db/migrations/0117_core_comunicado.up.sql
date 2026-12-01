-- 0117_core_comunicado (up) — T-0217 (sino de notificações do BKO; RN-CORE-93 a RN-CORE-96). Desenho docs/desenho/T-0217.md
-- §5 e ADR 0084 (uma linha por empresa, mesmo publicacao_id). Dicionário: docs/banco/core.md ("Comunicados do BKO (0117)") e
-- docs/banco/plataforma.md (as 4 sa_*). Teste: db/testes/t0217-comunicado.db.test.ts.
-- Número 0117 definido pelo gerente (o lerMigracoes recusa buraco; 0111 a 0114 da v1.0.44, 0115 e 0116 da T-0214): entra depois delas na v1.0.45.
--
-- Migração ADITIVA: 2 tabelas no Core, 1 função interna e 4 funções SECURITY DEFINER do portal. Nada existente muda.
--
-- core.comunicado (dono: Core): comunicado do time Macuxi no sino do BKO, UMA LINHA POR EMPRESA que o recebeu (RN-CORE-93).
--   publicacao_id: o mesmo em todas as empresas da publicação (vem da API: idempotência do POST do portal); único por tenant
--   (comunicado_publicacao_uk). para_todas: publicada para todas as empresas ativas (o portal mostra o destino por ela).
--   tipo lancamento|versao|aviso; titulo 1..80 depois do btrim; texto 0..280 (vazio permitido, nunca nulo); link nulo ou
--   rota interna (/...) ou https:// (<= 300; o SDK, linkComunicadoValido, é a régua: o CHECK só garante a forma).
--   publicado_em: hora do servidor, a mesma em todas as empresas. publicado_por: plataforma.super_admin.id SEM FK (tabela fora
--   dos tenants; o backup da empresa, ADR 0052, é restaurado sem ela), como plataforma.assinatura_historico.super_admin_id (0086).
--   Volume: dezenas de publicações por ano × empresas ativas. Consultas: página do sino por (publicado_em desc, id desc) e
--   contagem das não lidas (comunicado_pagina_ix); as sa_* pela publicação (comunicado_publicacao_ix).
-- core.comunicado_leitura (dono: Core): o lido por usuário (RN-CORE-94; semântica da ADR 0009: a primeira hora vale). Único
--   (tenant_id, usuario_id, comunicado_id), que também atende a contagem e o left join; FK composta para core.usuario e para
--   core.comunicado (on delete cascade). Volume: até usuários do BKO × comunicados.
-- Fora do sync (TABELAS_FORA_DO_SYNC): nenhuma das duas vai ao aparelho; o BKO lê online.
--
-- RLS: as 2 com enable + force + isolamento_tenant (macuxi_app, mesmo texto da core.tarefa, 0064) + manutencao (0031) +
-- leitura (macuxi_leitura, 0078). macuxi_app: SÓ SELECT em core.comunicado (RN-CORE-96: nenhuma rota, consumidor ou worker do
-- tenant grava comunicado) e SELECT + INSERT em core.comunicado_leitura (sem update nem delete). macuxi_worker e macuxi_portal:
-- sem acesso de tabela; o portal grava só pelas sa_* abaixo.
--
-- Funções (SECURITY DEFINER, search_path = pg_catalog, plataforma, core, pg_temp; padrão da 0081). EXECUTE só ao macuxi_portal.
-- Sessão inválida = 28000; quem não é super-admin = 42501 (RN-CORE-95); publicação não achada = P0002. Os CHECKs da tabela
-- decidem título, texto, tipo e link (23514; RD-0523: as funções não repetem os limites).
--   plataforma.sa_listar_comunicados(p_sid uuid) -> jsonb { itens: ComunicadoPortal[] }: uma entrada por publicacao_id com
--     linha viva, mais novas primeiro. Audita sa.comunicado.listar com a contagem.
--   plataforma.sa_publicar_comunicado(p_sid, p_publicacao_id, p_tipo, p_titulo, p_texto, p_link, p_tenant_alvo_id) -> jsonb
--     ComunicadoPortal: p_tenant_alvo_id nulo = uma linha em cada empresa ativa (status 'ativo' e não apagada, o critério da
--     plataforma.tenants_ativos(), 0027), para_todas = true; preenchido = só nela, que tem de estar ativa (senão 23503).
--     Idempotente pelo publicacao_id: se já há linha dele, não insere nada (nem na empresa criada depois) e devolve o gravado
--     quando o conteúdo é o mesmo; conteúdo diferente = 23505. Audita sa.comunicado.publicar sem os textos.
--   plataforma.sa_editar_comunicado(p_sid, p_publicacao_id, p_mudancas jsonb) -> jsonb ComunicadoPortal: só as chaves titulo,
--     texto e link, em todas as linhas vivas da publicação (texto '' esvazia, link null apaga). Chave fora delas, objeto vazio,
--     valor de tipo errado ou titulo/texto nulos = 22023; sem linha viva = P0002. Audita os nomes dos campos.
--   plataforma.sa_remover_comunicado(p_sid, p_publicacao_id) -> jsonb { id, removido: true }: deleted_at em todas as linhas da
--     publicação (RN-CORE-93: sai do sino de todas as empresas); idempotente; publicação inexistente = P0002. Audita.
--   plataforma.comunicado_portal_json(uuid): interna (SECURITY INVOKER, sem EXECUTE para ninguém além do dono) que monta o
--     ComunicadoPortal das 3 últimas, como a marca_da_empresa_json da 0083.
-- Não há função do app: o macuxi_app lê core.comunicado direto, dentro do comTenant, pela RLS.
--
-- Caminho de volta: 0117_core_comunicado.down.sql (APAGA os comunicados e as leituras; a auditoria em
-- plataforma.auditoria_plataforma fica). Volte antes a API que lê as tabelas e chama as funções (senão 42P01/42883).

-- =============================================================================================
-- core.comunicado — uma linha por empresa e publicação (desenho §5.1)
-- =============================================================================================
create table core.comunicado (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  publicacao_id  uuid not null,
  para_todas     boolean not null,
  tipo           text not null,
  titulo         text not null,
  texto          text not null default '',
  link           text,
  publicado_em   timestamptz not null default now(),
  publicado_por  uuid not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint comunicado_tenant_id_uk unique (tenant_id, id),
  constraint comunicado_publicacao_uk unique (tenant_id, publicacao_id),
  constraint comunicado_tipo_valido check (tipo in ('lancamento', 'versao', 'aviso')),
  constraint comunicado_titulo_tamanho check (char_length(btrim(titulo)) between 1 and 80),
  constraint comunicado_texto_tamanho check (char_length(texto) <= 280),
  constraint comunicado_link_valido check (link is null or (char_length(link) <= 300
    and (link ~ '^/([^/[:space:]\\][^[:space:]\\]*)?$' or link ~ '^https://[^[:space:]/@]+(/[^[:space:]]*)?$')))
);
create index comunicado_pagina_ix on core.comunicado (tenant_id, publicado_em desc, id desc) where deleted_at is null;
create index comunicado_publicacao_ix on core.comunicado (publicacao_id);
create trigger comunicado_updated_at before update on core.comunicado
  for each row execute function plataforma.definir_updated_at();
alter table core.comunicado enable row level security;
alter table core.comunicado force row level security;
create policy isolamento_tenant on core.comunicado for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on core.comunicado for all to macuxi_manutencao using (true) with check (true);
grant select on core.comunicado to macuxi_app;
grant select on core.comunicado to macuxi_leitura;
create policy leitura on core.comunicado for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- core.comunicado_leitura — o lido por usuário (desenho §5.2)
-- =============================================================================================
create table core.comunicado_leitura (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  usuario_id     uuid not null,
  comunicado_id  uuid not null,
  lida_em        timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint comunicado_leitura_uk unique (tenant_id, usuario_id, comunicado_id),
  constraint comunicado_leitura_usuario_fk foreign key (tenant_id, usuario_id) references core.usuario (tenant_id, id),
  constraint comunicado_leitura_comunicado_fk foreign key (tenant_id, comunicado_id) references core.comunicado (tenant_id, id)
    on delete cascade
);
create trigger comunicado_leitura_updated_at before update on core.comunicado_leitura
  for each row execute function plataforma.definir_updated_at();
alter table core.comunicado_leitura enable row level security;
alter table core.comunicado_leitura force row level security;
create policy isolamento_tenant on core.comunicado_leitura for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on core.comunicado_leitura for all to macuxi_manutencao using (true) with check (true);
grant select, insert on core.comunicado_leitura to macuxi_app;
grant select on core.comunicado_leitura to macuxi_leitura;
create policy leitura on core.comunicado_leitura for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- Interna: ComunicadoPortal de uma publicação (id = publicacao_id; nulo se não há linha)
-- =============================================================================================
create function plataforma.comunicado_portal_json(p_publicacao_id uuid)
  returns jsonb
  language sql stable security invoker
  set search_path = pg_catalog, pg_temp
  as $$
    select jsonb_build_object('id', r.publicacao_id, 'tipo', r.tipo, 'titulo', r.titulo, 'texto', r.texto, 'link', r.link,
                              'tenant_alvo_id', case when r.para_todas then null else r.tenant_id end,
                              'empresas', (select count(*)::integer from core.comunicado v
                                            where v.publicacao_id = p_publicacao_id and v.deleted_at is null),
                              'publicado_em', plataforma.instante_iso(r.publicado_em))
      from (select c.publicacao_id, c.tipo, c.titulo, c.texto, c.link, c.para_todas, c.tenant_id, c.publicado_em
              from core.comunicado c
             where c.publicacao_id = p_publicacao_id
             order by c.deleted_at is null desc, c.id
             limit 1) r
  $$;
revoke all on function plataforma.comunicado_portal_json(uuid) from public;

-- =============================================================================================
-- Portal: lista (só super-admin)
-- =============================================================================================
create function plataforma.sa_listar_comunicados(p_sid uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_itens jsonb;
  v_total integer;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_listar_comunicados: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_listar_comunicados: só o super-admin' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(plataforma.comunicado_portal_json(p.publicacao_id) order by p.publicado_em desc, p.publicacao_id desc),
                  '[]'::jsonb),
         count(*)::integer
    into v_itens, v_total
    from (select c.publicacao_id, max(c.publicado_em) as publicado_em
            from core.comunicado c
           where c.deleted_at is null
           group by c.publicacao_id) p;

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, null, 'sa.comunicado.listar',
    jsonb_build_object('itens', v_total));
  return jsonb_build_object('itens', v_itens);
end
$$;
revoke all on function plataforma.sa_listar_comunicados(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_listar_comunicados(uuid) to macuxi_portal;

-- =============================================================================================
-- Portal: publicar (só super-admin; distribui na hora; idempotente pelo publicacao_id)
-- =============================================================================================
create function plataforma.sa_publicar_comunicado(p_sid uuid, p_publicacao_id uuid, p_tipo text, p_titulo text, p_texto text,
                                                  p_link text, p_tenant_alvo_id uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_pub uuid := coalesce(p_publicacao_id, gen_random_uuid());
  v_titulo text := btrim(p_titulo);
  v_texto text := btrim(coalesce(p_texto, ''));
  v_c record;
  v_empresas integer;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_publicar_comunicado: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_publicar_comunicado: só o super-admin' using errcode = '42501';
  end if;

  -- dois pedidos com o mesmo publicacao_id ao mesmo tempo: o segundo espera e cai no reenvio
  perform pg_advisory_xact_lock(hashtextextended('core.comunicado:' || v_pub::text, 0));
  select c.tipo, c.titulo, c.texto, c.link, c.para_todas, c.tenant_id into v_c
    from core.comunicado c
   where c.publicacao_id = v_pub
   order by c.id
   limit 1;
  if found then
    -- reenvio do mesmo pedido: devolve o já gravado; o mesmo id com outro conteúdo ou destino é conflito
    if v_c.tipo is not distinct from p_tipo and v_c.titulo is not distinct from v_titulo and v_c.texto is not distinct from v_texto
       and v_c.link is not distinct from p_link and v_c.para_todas = (p_tenant_alvo_id is null)
       and (p_tenant_alvo_id is null or v_c.tenant_id = p_tenant_alvo_id) then
      return plataforma.comunicado_portal_json(v_pub);
    end if;
    raise exception 'sa_publicar_comunicado: publicacao_id já usado por outro comunicado' using errcode = '23505';
  end if;

  if p_tenant_alvo_id is not null
     and not exists (select 1 from plataforma.tenant t where t.id = p_tenant_alvo_id and t.status = 'ativo' and t.deleted_at is null) then
    raise exception 'sa_publicar_comunicado: empresa inexistente ou não ativa' using errcode = '23503';
  end if;

  -- tipo, título, texto e link fora da regra: os CHECKs de core.comunicado recusam (23514). now() = a hora da transação, a
  -- mesma em todas as empresas.
  insert into core.comunicado (tenant_id, publicacao_id, para_todas, tipo, titulo, texto, link, publicado_em, publicado_por)
  select t.id, v_pub, p_tenant_alvo_id is null, p_tipo, v_titulo, v_texto, p_link, now(), v_sa
    from plataforma.tenant t
   where t.status = 'ativo' and t.deleted_at is null
     and (p_tenant_alvo_id is null or t.id = p_tenant_alvo_id);
  get diagnostics v_empresas = row_count;

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, p_tenant_alvo_id, 'sa.comunicado.publicar',
    jsonb_build_object('publicacao_id', v_pub, 'tipo', p_tipo, 'tenant_alvo_id', p_tenant_alvo_id, 'empresas', v_empresas));
  return coalesce(plataforma.comunicado_portal_json(v_pub),
    jsonb_build_object('id', v_pub, 'tipo', p_tipo, 'titulo', v_titulo, 'texto', v_texto, 'link', p_link,
                       'tenant_alvo_id', p_tenant_alvo_id, 'empresas', 0, 'publicado_em', plataforma.instante_iso(now())));
end
$$;
revoke all on function plataforma.sa_publicar_comunicado(uuid, uuid, text, text, text, text, uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_publicar_comunicado(uuid, uuid, text, text, text, text, uuid) to macuxi_portal;

-- =============================================================================================
-- Portal: editar título, texto e link (só super-admin; em todas as linhas vivas da publicação)
-- =============================================================================================
create function plataforma.sa_editar_comunicado(p_sid uuid, p_publicacao_id uuid, p_mudancas jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_campos text[];
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_editar_comunicado: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_editar_comunicado: só o super-admin' using errcode = '42501';
  end if;
  if jsonb_typeof(p_mudancas) is distinct from 'object' or p_mudancas = '{}'::jsonb
     or exists (select 1 from jsonb_object_keys(p_mudancas) k where k not in ('titulo', 'texto', 'link')) then
    raise exception 'sa_editar_comunicado: mudanças só em titulo, texto e link (pelo menos uma)' using errcode = '22023';
  end if;
  if (p_mudancas ? 'titulo' and jsonb_typeof(p_mudancas -> 'titulo') is distinct from 'string')
     or (p_mudancas ? 'texto' and jsonb_typeof(p_mudancas -> 'texto') is distinct from 'string')
     or (p_mudancas ? 'link' and jsonb_typeof(p_mudancas -> 'link') not in ('string', 'null')) then
    raise exception 'sa_editar_comunicado: titulo e texto são texto; link é texto ou null' using errcode = '22023';
  end if;
  select array_agg(k order by k) into v_campos from jsonb_object_keys(p_mudancas) k;

  perform 1 from core.comunicado c where c.publicacao_id = p_publicacao_id and c.deleted_at is null for update;
  if not found then
    raise exception 'sa_editar_comunicado: comunicado não encontrado' using errcode = 'P0002';
  end if;
  -- título, texto e link fora da regra: os CHECKs de core.comunicado recusam (23514)
  update core.comunicado c
     set titulo = case when p_mudancas ? 'titulo' then btrim(p_mudancas ->> 'titulo') else c.titulo end,
         texto  = case when p_mudancas ? 'texto' then btrim(p_mudancas ->> 'texto') else c.texto end,
         link   = case when p_mudancas ? 'link' then p_mudancas ->> 'link' else c.link end
   where c.publicacao_id = p_publicacao_id and c.deleted_at is null;

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, null, 'sa.comunicado.editar',
    jsonb_build_object('publicacao_id', p_publicacao_id, 'campos', to_jsonb(v_campos)));
  return plataforma.comunicado_portal_json(p_publicacao_id);
end
$$;
revoke all on function plataforma.sa_editar_comunicado(uuid, uuid, jsonb) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_editar_comunicado(uuid, uuid, jsonb) to macuxi_portal;

-- =============================================================================================
-- Portal: retirar (só super-admin; deleted_at em todas as linhas da publicação; idempotente)
-- =============================================================================================
create function plataforma.sa_remover_comunicado(p_sid uuid, p_publicacao_id uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, core, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_linhas integer;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_remover_comunicado: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_remover_comunicado: só o super-admin' using errcode = '42501';
  end if;
  if not exists (select 1 from core.comunicado c where c.publicacao_id = p_publicacao_id) then
    raise exception 'sa_remover_comunicado: comunicado não encontrado' using errcode = 'P0002';
  end if;

  update core.comunicado c set deleted_at = now() where c.publicacao_id = p_publicacao_id and c.deleted_at is null;
  get diagnostics v_linhas = row_count;

  perform plataforma.sa_registrar_auditoria('super_admin', v_sa, null, p_sid, null, 'sa.comunicado.remover',
    jsonb_build_object('publicacao_id', p_publicacao_id, 'linhas', v_linhas));
  return jsonb_build_object('id', p_publicacao_id, 'removido', true);
end
$$;
revoke all on function plataforma.sa_remover_comunicado(uuid, uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_remover_comunicado(uuid, uuid) to macuxi_portal;

-- =============================================================================================
-- Conferência pelo catálogo (aborta com 42501 e nada muda)
-- =============================================================================================
do $$
declare
  v_f text;
  v_n int;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into v_f
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'plataforma' and (p.proname like 'sa\_%' or p.proname in ('criar_super_admin', 'comunicado_portal_json'))
     and (has_function_privilege('macuxi_app', p.oid, 'execute') or has_function_privilege('macuxi_worker', p.oid, 'execute')
          or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  if v_f is not null then
    raise exception '0117: função executável pelo macuxi_app, macuxi_worker ou PUBLIC: %', v_f using errcode = '42501';
  end if;
  select count(*) into v_n
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'plataforma'
     and p.proname in ('sa_listar_comunicados', 'sa_publicar_comunicado', 'sa_editar_comunicado', 'sa_remover_comunicado')
     and has_function_privilege('macuxi_portal', p.oid, 'execute');
  if v_n <> 4 then
    raise exception '0117: esperadas as 4 sa_* dos comunicados executáveis pelo macuxi_portal, há %', v_n using errcode = '42501';
  end if;
  if has_table_privilege('macuxi_app', 'core.comunicado', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or not has_table_privilege('macuxi_app', 'core.comunicado', 'SELECT')
     or has_table_privilege('macuxi_app', 'core.comunicado_leitura', 'UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or not has_table_privilege('macuxi_app', 'core.comunicado_leitura', 'SELECT')
     or not has_table_privilege('macuxi_app', 'core.comunicado_leitura', 'INSERT') then
    raise exception '0117: privilégio do macuxi_app fora do desenho em core.comunicado ou core.comunicado_leitura' using errcode = '42501';
  end if;
  if has_table_privilege('macuxi_worker', 'core.comunicado', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_worker', 'core.comunicado_leitura', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_portal', 'core.comunicado', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_portal', 'core.comunicado_leitura', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
    raise exception '0117: privilégio de tabela do worker ou do portal em core.comunicado ou core.comunicado_leitura' using errcode = '42501';
  end if;
end
$$;
