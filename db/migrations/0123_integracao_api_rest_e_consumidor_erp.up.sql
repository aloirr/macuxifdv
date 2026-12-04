-- 0123_integracao_api_rest_e_consumidor_erp (up) — T-0227 Fase 1C (ADR 0089, RN-INT-24 a RN-INT-33):
-- Fundação de banco 100% ADITIVA (expand) para:
--   1. integracao.empresa_modo — trava de exclusividade de modo por empresa (hub_proprio | em_virada_validacao |
--      consumidor_erp_rest), sem backfill obrigatório (ausência de linha = hub_proprio, 100% retrocompatível);
--   2. integracao.credencial — colunas aditivas escopos text[] (default array['integracao.v1']::text[], RN-INT-26) e nome text;
--   3. integracao.idempotencia_api — retenção 24 h para Idempotency-Key das rotas REST unitárias (RN-INT-25);
--   4. integracao.conexao_erp_rest — configuração e segredos cifrados (AES-256-GCM + HKDF, RN-INT-28) do modo consumidor do
--      Macuxi ERP, cadência >= 15 min (RN-INT-32), gatilho zerando cifras ao desativar/apagar e SEM acesso do macuxi_leitura
--      (TABELAS_SEM_LEITURA);
--   5. integracao.erp_cursor — cursor delta por (tenant_id, recurso) nos 14 recursos da ADR 0027 (RN-INT-32);
--   6. integracao.webhook_recebido — idempotência por (tenant_id, webhook_id) e fila de webhooks do Macuxi ERP (RN-INT-30);
--   7. integracao.registro_atual — índice delta (tenant_id, entidade, updated_at, id) para paginação por cursor (RN-INT-25).
--
-- Fronteira (Regra 1): nenhuma FK para outro schema de módulo; FKs apenas para plataforma.tenant e dentro de integracao.
-- Regra 5 + RLS: todas as tabelas novas têm id, tenant_id, created_at, updated_at, deleted_at, external_id, RLS ligado e
-- forçado, políticas isolamento_tenant (macuxi_app) e manutencao (macuxi_manutencao), e leitura (macuxi_leitura) exceto
-- integracao.conexao_erp_rest (TABELAS_SEM_LEITURA). Todas ficam fora do sync (TABELAS_FORA_DO_SYNC).
-- Caminho de volta: 0123_integracao_api_rest_e_consumidor_erp.down.sql (idempotente; remove índice, tabelas novas e colunas
-- aditivas de integracao.credencial sem afetar dados legados do Hub ou Conectores).

-- =============================================================================================
-- 1. integracao.empresa_modo — trava de modo de integração por empresa (RN-INT-24, RN-INT-33)
-- =============================================================================================
create table integracao.empresa_modo (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references plataforma.tenant (id),
  modo                     text not null default 'hub_proprio',
  alterado_por_usuario_id  uuid,
  alterado_em              timestamptz not null default now(),
  motivo                   text,
  virada_iniciada_em       timestamptz,
  virada_concluida_em      timestamptz,
  ultima_reconciliacao_em  timestamptz,
  reconciliacao_ok         boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz,
  external_id              text,
  constraint empresa_modo_tenant_id_uk unique (tenant_id, id),
  constraint empresa_modo_valido check (modo in ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest')),
  constraint empresa_modo_motivo_tamanho check (motivo is null or char_length(motivo) <= 500)
);
create unique index empresa_modo_tenant_uk on integracao.empresa_modo (tenant_id) where deleted_at is null;
create trigger empresa_modo_updated_at before update on integracao.empresa_modo
  for each row execute function plataforma.definir_updated_at();
alter table integracao.empresa_modo enable row level security;
alter table integracao.empresa_modo force row level security;
create policy isolamento_tenant on integracao.empresa_modo for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.empresa_modo for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.empresa_modo to macuxi_app;
grant select on integracao.empresa_modo to macuxi_leitura;
create policy leitura on integracao.empresa_modo for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 2. integracao.credencial — evolução aditiva: escopos granulares e nome (RN-INT-26, RN-INT-27)
-- =============================================================================================
alter table integracao.credencial add column if not exists escopos text[] not null default array['integracao.v1']::text[];
alter table integracao.credencial add column if not exists nome text;

alter table integracao.credencial drop constraint if exists credencial_escopos_validos;
alter table integracao.credencial
  add constraint credencial_escopos_validos
  check (cardinality(escopos) >= 1 and integracao.sem_repeticao(escopos));

alter table integracao.credencial drop constraint if exists credencial_nome_tamanho;
alter table integracao.credencial
  add constraint credencial_nome_tamanho
  check (nome is null or (btrim(nome) <> '' and char_length(nome) <= 120));

grant select (escopos, nome) on integracao.credencial to macuxi_leitura;

-- =============================================================================================
-- 3. integracao.idempotencia_api — retenção 24 h para Idempotency-Key unitária (RN-INT-25)
-- =============================================================================================
create table integracao.idempotencia_api (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  conector_id    uuid not null,
  chave          text not null,
  metodo         text not null,
  caminho        text not null,
  hash_corpo     text not null,
  status_http    smallint not null,
  resposta_json  jsonb,
  expira_em      timestamptz not null default (now() + interval '24 hours'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint idempotencia_api_tenant_id_uk unique (tenant_id, id),
  constraint idempotencia_api_conector_fk foreign key (tenant_id, conector_id) references integracao.conector (tenant_id, id),
  constraint idempotencia_api_chave_formato check (chave ~ '^[A-Za-z0-9._:-]{16,128}$'),
  constraint idempotencia_api_metodo_valido check (metodo in ('POST', 'PUT', 'PATCH', 'DELETE')),
  constraint idempotencia_api_caminho_tamanho check (char_length(caminho) between 1 and 300),
  constraint idempotencia_api_hash_formato check (hash_corpo ~ '^[0-9a-f]{64}$'),
  constraint idempotencia_api_status_faixa check (status_http between 100 and 599)
);
create unique index idempotencia_api_chave_uk on integracao.idempotencia_api (tenant_id, conector_id, chave) where deleted_at is null;
create index idempotencia_api_expira_ix on integracao.idempotencia_api (expira_em);
create trigger idempotencia_api_updated_at before update on integracao.idempotencia_api
  for each row execute function plataforma.definir_updated_at();
alter table integracao.idempotencia_api enable row level security;
alter table integracao.idempotencia_api force row level security;
create policy isolamento_tenant on integracao.idempotencia_api for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.idempotencia_api for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update, delete on integracao.idempotencia_api to macuxi_app;
grant select (id, tenant_id, conector_id, metodo, caminho, status_http, expira_em, created_at, updated_at, deleted_at, external_id) on integracao.idempotencia_api to macuxi_leitura;
create policy leitura on integracao.idempotencia_api for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 4. integracao.conexao_erp_rest — modo consumidor do Macuxi ERP (RN-INT-28, RN-INT-32)
-- =============================================================================================
create table integracao.conexao_erp_rest (
  id                                 uuid primary key default gen_random_uuid(),
  tenant_id                          uuid not null references plataforma.tenant (id),
  url_base                           text not null,
  conector_id                        text not null,
  chave_api_prefixo                  text not null,
  chave_api_cifrada                  bytea,
  chave_api_iv                       bytea,
  chave_api_tag                      bytea,
  chave_versao                       smallint,
  webhook_segredo_prefixo            text,
  webhook_segredo_cifrado            bytea,
  webhook_segredo_iv                 bytea,
  webhook_segredo_tag                bytea,
  webhook_segredo_anterior_cifrado   bytea,
  webhook_segredo_anterior_iv        bytea,
  webhook_segredo_anterior_tag       bytea,
  webhook_segredo_anterior_expira_em timestamptz,
  webhook_chave_versao               smallint,
  cadencia_delta_min                 smallint not null default 15,
  webhook_ativo                      boolean not null default false,
  ultimo_sincronismo_em              timestamptz,
  ultimo_status                      text,
  ultimo_teste_em                    timestamptz,
  ultimo_teste_ok                    boolean,
  pausado_em                         timestamptz,
  motivo_pausa                       text,
  ativo                              boolean not null default true,
  created_at                         timestamptz not null default now(),
  updated_at                         timestamptz not null default now(),
  deleted_at                         timestamptz,
  external_id                        text,
  constraint conexao_erp_rest_tenant_id_uk unique (tenant_id, id),
  constraint conexao_erp_rest_url_https check (char_length(url_base) <= 500 and url_base ~ '^https://[A-Za-z0-9.:\[\]-]+(/[^\s?#@]*)?$'),
  constraint conexao_erp_rest_conector_formato check (conector_id ~ '^[A-Za-z0-9._-]{1,100}$'),
  constraint conexao_erp_rest_chave_prefixo_formato check (char_length(chave_api_prefixo) between 4 and 16),
  constraint conexao_erp_rest_chave_iv_tag check (
    (chave_api_cifrada is null) = (chave_api_iv is null)
    and (chave_api_iv is null) = (chave_api_tag is null)
    and (chave_api_cifrada is null or (chave_versao is not null and octet_length(chave_api_iv) = 12 and octet_length(chave_api_tag) = 16))),
  constraint conexao_erp_rest_chave_formato check (
    (chave_api_cifrada is null or octet_length(chave_api_cifrada) between 1 and 8192)
    and (chave_versao is null or chave_versao >= 1)),
  constraint conexao_erp_rest_webhook_prefixo_formato check (webhook_segredo_prefixo is null or char_length(webhook_segredo_prefixo) between 4 and 16),
  constraint conexao_erp_rest_webhook_iv_tag check (
    (webhook_segredo_cifrado is null) = (webhook_segredo_iv is null)
    and (webhook_segredo_iv is null) = (webhook_segredo_tag is null)
    and (webhook_segredo_cifrado is null or (webhook_chave_versao is not null and octet_length(webhook_segredo_iv) = 12 and octet_length(webhook_segredo_tag) = 16))),
  constraint conexao_erp_rest_webhook_formato check (
    (webhook_segredo_cifrado is null or octet_length(webhook_segredo_cifrado) between 1 and 8192)
    and (webhook_chave_versao is null or webhook_chave_versao >= 1)),
  constraint conexao_erp_rest_webhook_ant_iv_tag check (
    (webhook_segredo_anterior_cifrado is null) = (webhook_segredo_anterior_iv is null)
    and (webhook_segredo_anterior_iv is null) = (webhook_segredo_anterior_tag is null)
    and (webhook_segredo_anterior_cifrado is null or (
      webhook_segredo_anterior_expira_em is not null and webhook_chave_versao is not null
      and octet_length(webhook_segredo_anterior_iv) = 12 and octet_length(webhook_segredo_anterior_tag) = 16))),
  constraint conexao_erp_rest_webhook_ant_formato check (
    webhook_segredo_anterior_cifrado is null or octet_length(webhook_segredo_anterior_cifrado) between 1 and 8192),
  constraint conexao_erp_rest_cadencia_min check (cadencia_delta_min between 15 and 1440),
  constraint conexao_erp_rest_ultimo_status_tamanho check (ultimo_status is null or (btrim(ultimo_status) <> '' and char_length(ultimo_status) <= 80)),
  constraint conexao_erp_rest_motivo_pausa_tamanho check (motivo_pausa is null or char_length(motivo_pausa) <= 300),
  constraint conexao_erp_rest_cifra_so_ativa check (
    (ativo and deleted_at is null)
    or (
      chave_api_cifrada is null and chave_api_iv is null and chave_api_tag is null and chave_versao is null
      and webhook_segredo_cifrado is null and webhook_segredo_iv is null and webhook_segredo_tag is null
      and webhook_segredo_anterior_cifrado is null and webhook_segredo_anterior_iv is null and webhook_segredo_anterior_tag is null
      and webhook_segredo_anterior_expira_em is null and webhook_chave_versao is null
    ))
);
create unique index conexao_erp_rest_ativa_uk on integracao.conexao_erp_rest (tenant_id) where ativo and deleted_at is null;

-- revogada (ativo = false) ou apagada (deleted_at) = zera todas as cifras na mesma transação (RN-INT-28)
create or replace function integracao.conexao_erp_rest_apagar_cifra() returns trigger
  language plpgsql
  set search_path = pg_catalog, pg_temp
  as $$
begin
  if not new.ativo or new.deleted_at is not null then
    new.chave_api_cifrada := null;
    new.chave_api_iv := null;
    new.chave_api_tag := null;
    new.chave_versao := null;
    new.webhook_segredo_cifrado := null;
    new.webhook_segredo_iv := null;
    new.webhook_segredo_tag := null;
    new.webhook_segredo_anterior_cifrado := null;
    new.webhook_segredo_anterior_iv := null;
    new.webhook_segredo_anterior_tag := null;
    new.webhook_segredo_anterior_expira_em := null;
    new.webhook_chave_versao := null;
  end if;
  return new;
end
$$;
revoke all on function integracao.conexao_erp_rest_apagar_cifra() from public;

drop trigger if exists conexao_erp_rest_apagar_cifra on integracao.conexao_erp_rest;
create trigger conexao_erp_rest_apagar_cifra before insert or update on integracao.conexao_erp_rest
  for each row execute function integracao.conexao_erp_rest_apagar_cifra();

create trigger conexao_erp_rest_updated_at before update on integracao.conexao_erp_rest
  for each row execute function plataforma.definir_updated_at();
alter table integracao.conexao_erp_rest enable row level security;
alter table integracao.conexao_erp_rest force row level security;
create policy isolamento_tenant on integracao.conexao_erp_rest for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.conexao_erp_rest for all to macuxi_manutencao using (true) with check (true);
revoke all on integracao.conexao_erp_rest from public;
grant select, insert, update on integracao.conexao_erp_rest to macuxi_app;

-- =============================================================================================
-- 5. integracao.erp_cursor — cursor delta por (tenant_id, recurso) nos 14 recursos ADR 0027
-- =============================================================================================
create table integracao.erp_cursor (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references plataforma.tenant (id),
  conexao_id            uuid,
  recurso               text not null,
  cursor_opaco          text,
  servidor_em           timestamptz(3),
  ultimo_sucesso_em     timestamptz,
  ultimo_erro_codigo    text,
  tentativas_falha      smallint not null default 0,
  proxima_tentativa_em  timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  external_id           text,
  constraint erp_cursor_tenant_id_uk unique (tenant_id, id),
  constraint erp_cursor_conexao_fk foreign key (tenant_id, conexao_id) references integracao.conexao_erp_rest (tenant_id, id),
  constraint erp_cursor_recurso_valido check (recurso in (
    'filiais', 'vendedores', 'catalogo', 'formas-pagamento', 'prazos-pagamento', 'produtos', 'precos',
    'estoque', 'clientes', 'enderecos', 'pedidos', 'pre-cadastros', 'titulos', 'notas-fiscais'
  )),
  constraint erp_cursor_opaco_tamanho check (cursor_opaco is null or char_length(cursor_opaco) <= 2048),
  constraint erp_cursor_erro_tamanho check (ultimo_erro_codigo is null or char_length(ultimo_erro_codigo) <= 100),
  constraint erp_cursor_tentativas_nao_negativas check (tentativas_falha >= 0)
);
create unique index erp_cursor_recurso_uk on integracao.erp_cursor (tenant_id, recurso) where deleted_at is null;
create trigger erp_cursor_updated_at before update on integracao.erp_cursor
  for each row execute function plataforma.definir_updated_at();
alter table integracao.erp_cursor enable row level security;
alter table integracao.erp_cursor force row level security;
create policy isolamento_tenant on integracao.erp_cursor for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.erp_cursor for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.erp_cursor to macuxi_app;
grant select on integracao.erp_cursor to macuxi_leitura;
create policy leitura on integracao.erp_cursor for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 6. integracao.webhook_recebido — idempotência e fila de webhooks do Macuxi ERP (RN-INT-30)
-- =============================================================================================
create table integracao.webhook_recebido (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  conexao_id     uuid,
  webhook_id     text not null,
  evento_nome    text not null,
  timestamp_s    bigint,
  status         text not null default 'recebido',
  payload        jsonb,
  tentativas     smallint not null default 0,
  recebido_em    timestamptz not null default now(),
  processado_em  timestamptz,
  erro           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint webhook_recebido_tenant_id_uk unique (tenant_id, id),
  constraint webhook_recebido_conexao_fk foreign key (tenant_id, conexao_id) references integracao.conexao_erp_rest (tenant_id, id),
  constraint webhook_recebido_uk unique (tenant_id, webhook_id),
  constraint webhook_recebido_id_tamanho check (char_length(webhook_id) between 1 and 128),
  constraint webhook_recebido_evento_tamanho check (char_length(evento_nome) between 1 and 120),
  constraint webhook_recebido_status_valido check (status in ('recebido', 'processando', 'concluido', 'falhou')),
  constraint webhook_recebido_tentativas_nao_negativas check (tentativas >= 0),
  constraint webhook_recebido_erro_tamanho check (erro is null or char_length(erro) <= 500)
);
create index webhook_recebido_fila_ix on integracao.webhook_recebido (tenant_id, status, recebido_em)
  where status in ('recebido', 'processando') and deleted_at is null;
create trigger webhook_recebido_updated_at before update on integracao.webhook_recebido
  for each row execute function plataforma.definir_updated_at();
alter table integracao.webhook_recebido enable row level security;
alter table integracao.webhook_recebido force row level security;
create policy isolamento_tenant on integracao.webhook_recebido for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.webhook_recebido for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.webhook_recebido to macuxi_app;
grant select (id, tenant_id, conexao_id, webhook_id, evento_nome, timestamp_s, status, tentativas, recebido_em, processado_em, erro, created_at, updated_at, deleted_at, external_id) on integracao.webhook_recebido to macuxi_leitura;
create policy leitura on integracao.webhook_recebido for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 7. integracao.registro_atual — índice delta para paginação por cursor (RN-INT-25)
-- =============================================================================================
create index if not exists registro_atual_delta_ix
  on integracao.registro_atual (tenant_id, entidade, updated_at, id);

-- =============================================================================================
-- Conferência pelo catálogo: integracao.conexao_erp_rest só para macuxi_app, sem DELETE e sem leitura
-- =============================================================================================
do $$
begin
  if has_any_column_privilege('macuxi_leitura', 'integracao.conexao_erp_rest', 'SELECT, INSERT, UPDATE, REFERENCES')
     or has_table_privilege('macuxi_leitura', 'integracao.conexao_erp_rest', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_worker', 'integracao.conexao_erp_rest', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_portal', 'integracao.conexao_erp_rest', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     or has_table_privilege('macuxi_app', 'integracao.conexao_erp_rest', 'DELETE, TRUNCATE, REFERENCES, TRIGGER') then
    raise exception '0123: privilégio fora do desenho em integracao.conexao_erp_rest' using errcode = '42501';
  end if;
end
$$;
