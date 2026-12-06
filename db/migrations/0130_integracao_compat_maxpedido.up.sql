-- 0130_integracao_compat_maxpedido (up) — Frente F (ADR 0092, RN-INT-34 a RN-INT-41):
-- Fundação de banco 100% ADITIVA (expand) para o Modo 3 (Compatibilidade Plug-and-Play maxPedido):
--   1. integracao.empresa_modo — evolui CHECK `empresa_modo_valido` adicionando `'compatibilidade_maxpedido'`;
--   2. integracao.compat_credencial — login/senha Argon2id exclusivo do Modo 3 (SEM macuxi_leitura — TABELAS_SEM_LEITURA);
--   3. integracao.compat_endpoint_metrica — telemetria sem PII dos 111 endpoints para o Monitor de Compatibilidade;
--   4. integracao.compat_sequencia — contador atômico por (tenant_id, tipo) sem sequência global;
--   5. integracao.compat_pedido_mapa — mapa BIGINT <-> UUID de pedidos por tenant;
--   6. integracao.compat_cliente_mapa — mapa BIGINT <-> UUID de pré-cadastros de clientes por tenant;
--   7. integracao.compat_staging — staging de resolução (preço, IBGE/endereços, embalagens/Caixa Master, hierarquia, pagamentos;
--      SEM macuxi_leitura — TABELAS_SEM_LEITURA);
--   8. integracao.autenticar_compat_login(p_login text) — SECURITY DEFINER exclusiva para /compat/maxpedido/Login.
--
-- Fronteira (Regra 1): FKs apenas para plataforma.tenant; nenhuma FK para outro módulo.
-- Regra 5 + RLS: todas as tabelas têm id, tenant_id, created_at, updated_at, deleted_at, external_id, RLS ligado e forçado,
-- políticas isolamento_tenant (macuxi_app) e manutencao (macuxi_manutencao), todas fora do sync (TABELAS_FORA_DO_SYNC).
-- Caminho de volta: 0130_integracao_compat_maxpedido.down.sql (100% reversível e idempotente).

-- =============================================================================================
-- 1. Evolução aditiva do CHECK em integracao.empresa_modo (RN-INT-35)
-- =============================================================================================
alter table integracao.empresa_modo drop constraint if exists empresa_modo_valido;
alter table integracao.empresa_modo
  add constraint empresa_modo_valido
  check (modo in ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido'));

-- =============================================================================================
-- 2. integracao.compat_credencial — login/senha Argon2id exclusivo (SEM macuxi_leitura)
-- =============================================================================================
create table integracao.compat_credencial (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references plataforma.tenant (id),
  login               text not null,
  senha_hash          text,
  versao_senha        integer not null default 1,
  versao_pepper       smallint not null default 1,
  ativo               boolean not null default true,
  ultimo_login_em     timestamptz,
  revogada_em         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  external_id         text,
  constraint compat_credencial_tenant_id_uk unique (tenant_id, id),
  constraint compat_credencial_login_formato check (login ~ '^[a-z0-9._-]{4,64}$'),
  constraint compat_credencial_versao_positiva check (versao_senha >= 1 and versao_pepper >= 1),
  constraint compat_credencial_hash_so_ativa check ((ativo and deleted_at is null and revogada_em is null) or senha_hash is null)
);
create unique index compat_credencial_login_uk on integracao.compat_credencial (lower(login)) where deleted_at is null;
create unique index compat_credencial_tenant_ativa_uk on integracao.compat_credencial (tenant_id) where ativo and deleted_at is null;

create or replace function integracao.compat_credencial_limpar_hash() returns trigger
  language plpgsql
  set search_path = pg_catalog, pg_temp
  as $$
begin
  if not new.ativo or new.deleted_at is not null or new.revogada_em is not null then
    new.senha_hash := null;
  end if;
  return new;
end
$$;
revoke all on function integracao.compat_credencial_limpar_hash() from public;

drop trigger if exists compat_credencial_limpar_hash on integracao.compat_credencial;
create trigger compat_credencial_limpar_hash before insert or update on integracao.compat_credencial
  for each row execute function integracao.compat_credencial_limpar_hash();

create trigger compat_credencial_updated_at before update on integracao.compat_credencial
  for each row execute function plataforma.definir_updated_at();

alter table integracao.compat_credencial enable row level security;
alter table integracao.compat_credencial force row level security;
create policy isolamento_tenant on integracao.compat_credencial for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_credencial for all to macuxi_manutencao using (true) with check (true);
revoke all on integracao.compat_credencial from public;
grant select, insert, update on integracao.compat_credencial to macuxi_app;

-- =============================================================================================
-- 3. integracao.compat_endpoint_metrica — telemetria sem PII (Monitor de Compatibilidade)
-- =============================================================================================
create table integracao.compat_endpoint_metrica (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references plataforma.tenant (id),
  endpoint               text not null,
  modo_tratamento        text not null,
  direcao                text not null default 'entrada',
  ultima_chamada_em      timestamptz not null default now(),
  total_chamadas         bigint not null default 0,
  total_registros        bigint not null default 0,
  ultimo_lote_registros  integer not null default 0,
  ultimo_status_http     smallint not null default 200,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  deleted_at             timestamptz,
  external_id            text,
  constraint compat_metrica_tenant_id_uk unique (tenant_id, id),
  constraint compat_metrica_endpoint_tamanho check (char_length(endpoint) between 1 and 80),
  constraint compat_metrica_modo_valido check (modo_tratamento in ('ativo', 'passivo')),
  constraint compat_metrica_direcao_valida check (direcao in ('entrada', 'saida_retorno')),
  constraint compat_metrica_contadores_nao_negativos check (total_chamadas >= 0 and total_registros >= 0 and ultimo_lote_registros >= 0),
  constraint compat_metrica_status_faixa check (ultimo_status_http between 100 and 599)
);
create unique index compat_metrica_tenant_endpoint_uk on integracao.compat_endpoint_metrica (tenant_id, lower(endpoint)) where deleted_at is null;
create trigger compat_endpoint_metrica_updated_at before update on integracao.compat_endpoint_metrica
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_endpoint_metrica enable row level security;
alter table integracao.compat_endpoint_metrica force row level security;
create policy isolamento_tenant on integracao.compat_endpoint_metrica for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_endpoint_metrica for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.compat_endpoint_metrica to macuxi_app;
grant select on integracao.compat_endpoint_metrica to macuxi_leitura;
create policy leitura on integracao.compat_endpoint_metrica for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 4. integracao.compat_sequencia — contador monotônico por (tenant_id, tipo)
-- =============================================================================================
create table integracao.compat_sequencia (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  tipo           text not null,
  ultimo_numero  bigint not null default 100000,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint compat_sequencia_tenant_id_uk unique (tenant_id, id),
  constraint compat_sequencia_tipo_valido check (tipo in ('pedido', 'cliente')),
  constraint compat_sequencia_positiva check (ultimo_numero >= 1)
);
create unique index compat_sequencia_tenant_tipo_uk on integracao.compat_sequencia (tenant_id, tipo) where deleted_at is null;
create trigger compat_sequencia_updated_at before update on integracao.compat_sequencia
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_sequencia enable row level security;
alter table integracao.compat_sequencia force row level security;
create policy isolamento_tenant on integracao.compat_sequencia for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_sequencia for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.compat_sequencia to macuxi_app;
grant select on integracao.compat_sequencia to macuxi_leitura;
create policy leitura on integracao.compat_sequencia for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 5. integracao.compat_pedido_mapa — BIGINT <-> UUID de pedidos por tenant
-- =============================================================================================
create table integracao.compat_pedido_mapa (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references plataforma.tenant (id),
  id_pedido    bigint not null,
  pedido_uuid  uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  external_id  text,
  constraint compat_pedido_mapa_tenant_id_uk unique (tenant_id, id),
  constraint compat_pedido_mapa_num_uk unique (tenant_id, id_pedido),
  constraint compat_pedido_mapa_uuid_uk unique (tenant_id, pedido_uuid),
  constraint compat_pedido_mapa_positivo check (id_pedido >= 1)
);
create trigger compat_pedido_mapa_updated_at before update on integracao.compat_pedido_mapa
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_pedido_mapa enable row level security;
alter table integracao.compat_pedido_mapa force row level security;
create policy isolamento_tenant on integracao.compat_pedido_mapa for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_pedido_mapa for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.compat_pedido_mapa to macuxi_app;
grant select on integracao.compat_pedido_mapa to macuxi_leitura;
create policy leitura on integracao.compat_pedido_mapa for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 6. integracao.compat_cliente_mapa — BIGINT <-> UUID de pré-cadastros de clientes por tenant
-- =============================================================================================
create table integracao.compat_cliente_mapa (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references plataforma.tenant (id),
  id_cliente         bigint not null,
  pre_cadastro_uuid  uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  external_id        text,
  constraint compat_cliente_mapa_tenant_id_uk unique (tenant_id, id),
  constraint compat_cliente_mapa_num_uk unique (tenant_id, id_cliente),
  constraint compat_cliente_mapa_uuid_uk unique (tenant_id, pre_cadastro_uuid),
  constraint compat_cliente_mapa_positivo check (id_cliente >= 1)
);
create trigger compat_cliente_mapa_updated_at before update on integracao.compat_cliente_mapa
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_cliente_mapa enable row level security;
alter table integracao.compat_cliente_mapa force row level security;
create policy isolamento_tenant on integracao.compat_cliente_mapa for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_cliente_mapa for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.compat_cliente_mapa to macuxi_app;
grant select on integracao.compat_cliente_mapa to macuxi_leitura;
create policy leitura on integracao.compat_cliente_mapa for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 7. integracao.compat_staging — staging de resolução (SEM macuxi_leitura)
-- =============================================================================================
create table integracao.compat_staging (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references plataforma.tenant (id),
  tipo_origem   text not null,
  chave_origem  text not null,
  chave_pai     text,
  dados         jsonb not null,
  hash_dados    text not null,
  ativo         boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  external_id   text,
  constraint compat_staging_tenant_id_uk unique (tenant_id, id),
  constraint compat_staging_tipo_valido check (tipo_origem in (
    'supervisor', 'gerente', 'marca', 'embalagem', 'produto_filial', 'agregado', 'similar',
    'praca', 'regiao', 'tabela_preco', 'tabela_preco_cliente', 'desconto', 'promocao',
    'plano_cliente', 'cobranca_cliente', 'cobranca_plano', 'cliente_base', 'cliente_endereco',
    'cliente_vendedor', 'cliente_credito', 'contato', 'cidade_ibge'
  )),
  constraint compat_staging_hash_formato check (hash_dados ~ '^[0-9a-f]{64}$')
);
create unique index compat_staging_chave_uk on integracao.compat_staging (tenant_id, tipo_origem, chave_origem) where deleted_at is null;
create index compat_staging_pai_ix on integracao.compat_staging (tenant_id, tipo_origem, chave_pai) where deleted_at is null and chave_pai is not null;
create trigger compat_staging_updated_at before update on integracao.compat_staging
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_staging enable row level security;
alter table integracao.compat_staging force row level security;
create policy isolamento_tenant on integracao.compat_staging for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_staging for all to macuxi_manutencao using (true) with check (true);
revoke all on integracao.compat_staging from public;
grant select, insert, update, delete on integracao.compat_staging to macuxi_app;

-- =============================================================================================
-- 8. integracao.autenticar_compat_login — SECURITY DEFINER exclusiva para /compat/maxpedido/Login
-- =============================================================================================
drop function if exists integracao.autenticar_compat_login(text);
create function integracao.autenticar_compat_login(p_login text)
  returns table (
    credencial_id  uuid,
    tenant_id      uuid,
    tenant_codigo  text,
    tenant_fuso    text,
    login          text,
    senha_hash     text,
    versao_senha   integer,
    versao_pepper  smallint
  )
  language sql stable security definer
  set search_path = pg_catalog, pg_temp
  as $$
    select c.id, t.id, t.codigo, t.fuso, c.login, c.senha_hash, c.versao_senha, c.versao_pepper
      from integracao.compat_credencial c
      join plataforma.tenant t
        on t.id = c.tenant_id
       and t.status = 'ativo'
       and t.deleted_at is null
      join integracao.empresa_modo m
        on m.tenant_id = t.id
       and m.modo = 'compatibilidade_maxpedido'
       and m.deleted_at is null
     where p_login is not null
       and btrim(p_login) <> ''
       and lower(c.login) = lower(btrim(p_login))
       and c.ativo
       and c.revogada_em is null
       and c.deleted_at is null
       and c.senha_hash is not null
     limit 1
  $$;
revoke all on function integracao.autenticar_compat_login(text) from public;
grant execute on function integracao.autenticar_compat_login(text) to macuxi_app;
