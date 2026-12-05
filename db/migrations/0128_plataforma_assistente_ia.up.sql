-- 0128_plataforma_assistente_ia (up) — ADR 0090, RF-IA-01..08, RN-IA-01..12:
-- Fundação 100% ADITIVA para o Assistente IA multi-provedor e telemetria 100% LGPD:
--   1. plataforma.ia_provedor_config     — configuração e cofre cifrado (AES-256-GCM + HKDF) dos 3 provedores
--      (claude | chatgpt | gemini); global sem tenant_id, só por função (TABELAS_SEM_TENANT_ID + TABELAS_SO_POR_FUNCAO).
--   2. plataforma.ia_trava_global        — teto mensal global (US$), câmbio de referência, alerta 80%, pausa 100%
--      e cota mensal padrão por usuário (300/mês); global sem tenant_id, só por função.
--   3. plataforma.ia_empresa_config      — habilitação e cotas customizadas por tenant (Regra 5 + RLS, fora do sync).
--   4. plataforma.ia_usuario_cota        — exceção opcional de cota mensal por usuário no tenant (Regra 5 + RLS, fora do sync).
--   5. plataforma.ia_telemetria_execucao — metadados 100% anonimizados (ZERO prompt bruto, ZERO PII, ZERO áudio)
--      para KPIs, tabelas por empresa/usuário e inteligência de pesquisas (Regra 5 + RLS, fora do sync).
--   6. plataforma.ia_resumo_executivo    — histórico de resumos executivos gerados apenas sobre agregados anônimos
--      (global sem tenant_id, só por função).
--   7. Funções SECURITY DEFINER:
--      - Portal (macuxi_portal): 10 funções plataforma.sa_ia_*
--      - Aplicação (macuxi_app): plataforma.ia_contexto_execucao(uuid) e plataforma.ia_status_usuario(uuid)

-- =============================================================================================
-- 1. plataforma.ia_provedor_config — cofre cifrado dos provedores (global, só por função)
-- =============================================================================================
create table plataforma.ia_provedor_config (
  id                       uuid primary key default gen_random_uuid(),
  provedor                 text not null,
  ativo                    boolean not null default false,
  modelo_padrao            text not null,
  modelo_complexo          text not null,
  modelo_customizado_id    text,
  chave_api_prefixo        text,
  chave_api_cifrada        bytea,
  chave_api_iv             bytea,
  chave_api_tag            bytea,
  chave_versao             smallint,
  chave_revogada_em        timestamptz,
  ultimo_teste_em          timestamptz,
  ultimo_teste_ok          boolean,
  ultimo_teste_latencia_ms integer,
  ultimo_teste_erro_codigo text,
  alterado_por_sa_id       uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz,
  external_id              text,
  constraint ia_provedor_config_provedor_valido check (provedor in ('claude', 'chatgpt', 'gemini')),
  constraint ia_provedor_config_modelos_nao_vazios check (
    btrim(modelo_padrao) <> '' and char_length(modelo_padrao) <= 120
    and btrim(modelo_complexo) <> '' and char_length(modelo_complexo) <= 120
    and (modelo_customizado_id is null or (btrim(modelo_customizado_id) <> '' and char_length(modelo_customizado_id) <= 160))
  ),
  constraint ia_provedor_config_prefixo_formato check (
    chave_api_prefixo is null or char_length(chave_api_prefixo) between 4 and 16
  ),
  constraint ia_provedor_config_cifra_tupla check (
    (chave_api_cifrada is null) = (chave_api_iv is null)
    and (chave_api_iv is null) = (chave_api_tag is null)
    and (chave_api_cifrada is null or (
      chave_versao is not null and chave_versao >= 1
      and octet_length(chave_api_cifrada) between 1 and 8192
      and octet_length(chave_api_iv) = 12
      and octet_length(chave_api_tag) = 16
    ))
  ),
  constraint ia_provedor_config_cifra_revogada check (
    (chave_revogada_em is null and deleted_at is null)
    or (chave_api_cifrada is null and chave_api_iv is null and chave_api_tag is null and chave_versao is null)
  ),
  constraint ia_provedor_config_latencia_nao_neg check (
    ultimo_teste_latencia_ms is null or ultimo_teste_latencia_ms >= 0
  )
);

create unique index ia_provedor_config_provedor_uk
  on plataforma.ia_provedor_config (provedor) where deleted_at is null;
create unique index ia_provedor_config_unico_ativo_uk
  on plataforma.ia_provedor_config ((true)) where ativo = true and deleted_at is null;

create or replace function plataforma.ia_limpar_cifra_ao_revogar() returns trigger
language plpgsql as $$
begin
  if new.chave_revogada_em is not null or new.deleted_at is not null then
    new.chave_api_cifrada := null;
    new.chave_api_iv := null;
    new.chave_api_tag := null;
    new.chave_versao := null;
    new.chave_api_prefixo := null;
    if new.deleted_at is not null then
      new.ativo := false;
    end if;
  end if;
  return new;
end;
$$;

create trigger ia_provedor_config_limpar_cifra
  before insert or update on plataforma.ia_provedor_config
  for each row execute function plataforma.ia_limpar_cifra_ao_revogar();

create trigger ia_provedor_config_updated_at
  before update on plataforma.ia_provedor_config
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_provedor_config enable row level security;
alter table plataforma.ia_provedor_config force row level security;
create policy manutencao on plataforma.ia_provedor_config for all to macuxi_manutencao using (true) with check (true);
revoke all on plataforma.ia_provedor_config from public, macuxi_app, macuxi_worker;
revoke all on plataforma.ia_provedor_config from macuxi_portal, macuxi_leitura;

-- Seed inicial dos 3 provedores (sem chave; nenhum ativo até configurar)
insert into plataforma.ia_provedor_config (id, provedor, ativo, modelo_padrao, modelo_complexo)
values
  (plataforma.uuid_de_chave('plataforma:ia_provedor:claude'),  'claude',  false, 'claude-haiku-5-5',      'claude-sonnet-5-5'),
  (plataforma.uuid_de_chave('plataforma:ia_provedor:chatgpt'), 'chatgpt', false, 'gpt-4.1-mini',          'gpt-5-mini'),
  (plataforma.uuid_de_chave('plataforma:ia_provedor:gemini'),  'gemini',  false, 'gemini-2.5-flash-lite', 'gemini-2.5-flash')
on conflict do nothing;

-- =============================================================================================
-- 2. plataforma.ia_trava_global — teto mensal global e cota padrão (singleton, só por função)
-- =============================================================================================
create table plataforma.ia_trava_global (
  id                          uuid primary key default gen_random_uuid(),
  singleton                   boolean not null default true,
  teto_mensal_usd_cents       integer not null default 50000,
  cambio_usd_brl_milesimos    integer not null default 5800,
  alerta_percentual           smallint not null default 80,
  pausar_automaticamente_100  boolean not null default true,
  cota_mensal_usuario_padrao  integer not null default 300,
  alterado_por_sa_id          uuid,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  deleted_at                  timestamptz,
  external_id                 text,
  constraint ia_trava_global_singleton check (singleton = true),
  constraint ia_trava_global_teto_positivo check (teto_mensal_usd_cents between 100 and 100000000),
  constraint ia_trava_global_cambio_positivo check (cambio_usd_brl_milesimos between 1000 and 50000),
  constraint ia_trava_global_alerta_faixa check (alerta_percentual between 50 and 99),
  constraint ia_trava_global_cota_padrao_faixa check (cota_mensal_usuario_padrao between 10 and 50000)
);

create unique index ia_trava_global_singleton_uk
  on plataforma.ia_trava_global (singleton) where deleted_at is null;

create trigger ia_trava_global_updated_at
  before update on plataforma.ia_trava_global
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_trava_global enable row level security;
alter table plataforma.ia_trava_global force row level security;
create policy manutencao on plataforma.ia_trava_global for all to macuxi_manutencao using (true) with check (true);
revoke all on plataforma.ia_trava_global from public, macuxi_app, macuxi_worker;
revoke all on plataforma.ia_trava_global from macuxi_portal, macuxi_leitura;

insert into plataforma.ia_trava_global (id, singleton)
values (plataforma.uuid_de_chave('plataforma:ia_trava_global:singleton'), true)
on conflict do nothing;

-- =============================================================================================
-- 3. plataforma.ia_empresa_config — liga/desliga e cotas por empresa (Regra 5 + RLS)
-- =============================================================================================
create table plataforma.ia_empresa_config (
  id                          uuid primary key default gen_random_uuid(),
  tenant_id                   uuid not null references plataforma.tenant (id),
  habilitado                  boolean not null default false,
  cota_mensal_empresa         integer,
  cota_mensal_usuario_padrao  integer,
  pausado_em                  timestamptz,
  motivo_pausa                text,
  alterado_por_sa_id          uuid,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  deleted_at                  timestamptz,
  external_id                 text,
  constraint ia_empresa_config_tenant_id_uk unique (tenant_id, id),
  constraint ia_empresa_config_cota_emp_faixa check (cota_mensal_empresa is null or cota_mensal_empresa between 10 and 500000),
  constraint ia_empresa_config_cota_usr_faixa check (cota_mensal_usuario_padrao is null or cota_mensal_usuario_padrao between 10 and 50000),
  constraint ia_empresa_config_motivo_tamanho check (motivo_pausa is null or char_length(motivo_pausa) <= 300)
);

create unique index ia_empresa_config_tenant_uk
  on plataforma.ia_empresa_config (tenant_id) where deleted_at is null;

create trigger ia_empresa_config_updated_at
  before update on plataforma.ia_empresa_config
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_empresa_config enable row level security;
alter table plataforma.ia_empresa_config force row level security;
create policy isolamento_tenant on plataforma.ia_empresa_config for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on plataforma.ia_empresa_config for all to macuxi_manutencao using (true) with check (true);
grant select on plataforma.ia_empresa_config to macuxi_app;
grant select on plataforma.ia_empresa_config to macuxi_leitura;
create policy leitura on plataforma.ia_empresa_config for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 4. plataforma.ia_usuario_cota — exceção de cota mensal por usuário (Regra 5 + RLS)
-- =============================================================================================
create table plataforma.ia_usuario_cota (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references plataforma.tenant (id),
  usuario_id          uuid not null,
  cota_mensal         integer not null,
  bloqueado           boolean not null default false,
  alterado_por_sa_id  uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  external_id         text,
  constraint ia_usuario_cota_tenant_id_uk unique (tenant_id, id),
  constraint ia_usuario_cota_faixa check (cota_mensal between 0 and 50000)
);

create unique index ia_usuario_cota_tenant_usuario_uk
  on plataforma.ia_usuario_cota (tenant_id, usuario_id) where deleted_at is null;

create trigger ia_usuario_cota_updated_at
  before update on plataforma.ia_usuario_cota
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_usuario_cota enable row level security;
alter table plataforma.ia_usuario_cota force row level security;
create policy isolamento_tenant on plataforma.ia_usuario_cota for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on plataforma.ia_usuario_cota for all to macuxi_manutencao using (true) with check (true);
grant select on plataforma.ia_usuario_cota to macuxi_app;
grant select on plataforma.ia_usuario_cota to macuxi_leitura;
create policy leitura on plataforma.ia_usuario_cota for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 5. plataforma.ia_telemetria_execucao — metadados 100% LGPD (Regra 5 + RLS)
--    ZERO prompt bruto, ZERO áudio, ZERO PII (nome/CNPJ/CPF/telefone/e-mail)
-- =============================================================================================
create table plataforma.ia_telemetria_execucao (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references plataforma.tenant (id),
  usuario_id               uuid not null,
  origem_app               text not null,
  canal                    text not null,
  atalho_utilizado         text not null default 'livre',
  intencao_principal       text not null,
  termos_tecnicos          text[] not null default array[]::text[],
  provedor                 text not null,
  modelo                   text not null,
  perfil_modelo            text not null,
  tokens_entrada           integer not null default 0,
  tokens_cache_leitura     integer not null default 0,
  tokens_saida             integer not null default 0,
  custo_estimado_micro_usd bigint  not null default 0,
  duracao_ms               integer not null default 0,
  qtd_chamadas_ferramenta  smallint not null default 0,
  qtd_itens_sugeridos      smallint not null default 0,
  resultado                text not null,
  motivo_atrito            text,
  convertido_em_orcamento  boolean not null default false,
  convertido_em_pedido     boolean not null default false,
  executado_em             timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz,
  external_id              text,
  constraint ia_telemetria_tenant_id_uk unique (tenant_id, id),
  constraint ia_telemetria_origem_valida check (origem_app in ('bko', 'campo', 'gestao')),
  constraint ia_telemetria_canal_valido check (canal in ('texto', 'voz')),
  constraint ia_telemetria_atalho_valido check (atalho_utilizado in (
    'livre', 'cross_sell_ultima_compra', 'mix_valor_alvo', 'veiculo_peca'
  )),
  constraint ia_telemetria_intencao_valida check (intencao_principal in (
    'cross_sell_ultima_compra', 'mix_valor_alvo', 'busca_veiculo_peca',
    'reposicao_estoque', 'orcamento_rapido_lista', 'outro_tecnico'
  )),
  constraint ia_telemetria_provedor_valido check (provedor in ('claude', 'chatgpt', 'gemini')),
  constraint ia_telemetria_perfil_valido check (perfil_modelo in ('padrao', 'complexo', 'customizado')),
  constraint ia_telemetria_resultado_valido check (resultado in (
    'rascunho_gerado', 'sem_correspondencia', 'bloqueado_regra', 'erro_provedor'
  )),
  constraint ia_telemetria_motivo_atrito_valido check (motivo_atrito is null or motivo_atrito in (
    'sem_estoque_filial', 'cliente_bloqueado_ou_incompleto', 'termo_sem_correspondencia',
    'multiplo_ou_caixa_master_ajustado', 'limite_credito_insuficiente', 'timeout_provedor'
  )),
  constraint ia_telemetria_termos_limite check (cardinality(termos_tecnicos) <= 12),
  constraint ia_telemetria_metricas_nao_neg check (
    tokens_entrada >= 0 and tokens_cache_leitura >= 0 and tokens_saida >= 0
    and custo_estimado_micro_usd >= 0 and duracao_ms >= 0
    and qtd_chamadas_ferramenta >= 0 and qtd_itens_sugeridos >= 0
  )
);

create index ia_telemetria_periodo_ix
  on plataforma.ia_telemetria_execucao (executado_em desc) where deleted_at is null;
create index ia_telemetria_tenant_periodo_ix
  on plataforma.ia_telemetria_execucao (tenant_id, executado_em desc) where deleted_at is null;
create index ia_telemetria_tenant_usuario_periodo_ix
  on plataforma.ia_telemetria_execucao (tenant_id, usuario_id, executado_em desc) where deleted_at is null;
create index ia_telemetria_termos_gin
  on plataforma.ia_telemetria_execucao using gin (termos_tecnicos) where deleted_at is null;

create trigger ia_telemetria_execucao_updated_at
  before update on plataforma.ia_telemetria_execucao
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_telemetria_execucao enable row level security;
alter table plataforma.ia_telemetria_execucao force row level security;
create policy isolamento_tenant on plataforma.ia_telemetria_execucao for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on plataforma.ia_telemetria_execucao for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on plataforma.ia_telemetria_execucao to macuxi_app;
-- Colunas contendo "token" no nome ficam fora do SELECT do macuxi_leitura (regra 0078 / conferir-rls.sql)
grant select (id, tenant_id, usuario_id, origem_app, canal, atalho_utilizado, intencao_principal, termos_tecnicos, provedor, modelo, perfil_modelo, custo_estimado_micro_usd, duracao_ms, qtd_chamadas_ferramenta, qtd_itens_sugeridos, resultado, motivo_atrito, convertido_em_orcamento, convertido_em_pedido, executado_em, created_at, updated_at, deleted_at, external_id) on plataforma.ia_telemetria_execucao to macuxi_leitura;
create policy leitura on plataforma.ia_telemetria_execucao for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 6. plataforma.ia_resumo_executivo — resumos agregados anônimos do período (só por função)
-- =============================================================================================
create table plataforma.ia_resumo_executivo (
  id                       uuid primary key default gen_random_uuid(),
  periodo_codigo           text not null,
  periodo_inicio           timestamptz not null,
  periodo_fim              timestamptz not null,
  provedor                 text not null,
  modelo                   text not null,
  tokens_entrada           integer not null default 0,
  tokens_saida             integer not null default 0,
  custo_estimado_micro_usd bigint  not null default 0,
  resumo_markdown          text not null,
  gerado_por_sa_id         uuid not null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  deleted_at               timestamptz,
  external_id              text,
  constraint ia_resumo_executivo_periodo_valido check (periodo_codigo in ('hoje', '7d', 'mes_atual', 'mes_anterior')),
  constraint ia_resumo_executivo_provedor_valido check (provedor in ('claude', 'chatgpt', 'gemini')),
  constraint ia_resumo_executivo_texto_tamanho check (char_length(resumo_markdown) between 1 and 8000)
);

create trigger ia_resumo_executivo_updated_at
  before update on plataforma.ia_resumo_executivo
  for each row execute function plataforma.definir_updated_at();

alter table plataforma.ia_resumo_executivo enable row level security;
alter table plataforma.ia_resumo_executivo force row level security;
create policy manutencao on plataforma.ia_resumo_executivo for all to macuxi_manutencao using (true) with check (true);
revoke all on plataforma.ia_resumo_executivo from public, macuxi_app, macuxi_worker;
revoke all on plataforma.ia_resumo_executivo from macuxi_portal, macuxi_leitura;

-- =============================================================================================
-- 7. Funções SECURITY DEFINER do Portal (/config › Assistente IA — EXECUTE só ao macuxi_portal)
-- =============================================================================================

-- 7.1 Painel de configuração (provedores SEM cifras + travas globais + gasto do mês atual em Manaus)
create function plataforma.sa_ia_painel_config(p_sid uuid)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_provedores jsonb;
  v_travas jsonb;
  v_inicio_mes timestamptz;
  v_gasto_micro bigint;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_painel_config: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_painel_config: só o super-admin' using errcode = '42501';
  end if;

  v_inicio_mes := date_trunc('month', now() at time zone 'America/Manaus') at time zone 'America/Manaus';

  select coalesce(sum(t.custo_estimado_micro_usd), 0)::bigint
    into v_gasto_micro
    from plataforma.ia_telemetria_execucao t
   where t.deleted_at is null
     and t.executado_em >= v_inicio_mes;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'provedor', p.provedor,
      'ativo', p.ativo,
      'modelo_padrao', p.modelo_padrao,
      'modelo_complexo', p.modelo_complexo,
      'modelo_customizado_id', p.modelo_customizado_id,
      'chave_configurada', (p.chave_api_cifrada is not null and p.chave_revogada_em is null),
      'chave_prefixo', p.chave_api_prefixo,
      'ultimo_teste_em', p.ultimo_teste_em,
      'ultimo_teste_ok', p.ultimo_teste_ok,
      'ultimo_teste_latencia_ms', p.ultimo_teste_latencia_ms,
      'ultimo_teste_erro_codigo', p.ultimo_teste_erro_codigo
    ) order by case p.provedor when 'claude' then 1 when 'chatgpt' then 2 else 3 end
  ), '[]'::jsonb)
    into v_provedores
    from plataforma.ia_provedor_config p
   where p.deleted_at is null;

  select jsonb_build_object(
    'teto_mensal_usd_cents', g.teto_mensal_usd_cents,
    'cambio_usd_brl_milesimos', g.cambio_usd_brl_milesimos,
    'alerta_percentual', g.alerta_percentual,
    'pausar_automaticamente_100', g.pausar_automaticamente_100,
    'cota_mensal_usuario_padrao', g.cota_mensal_usuario_padrao,
    'gasto_mes_micro_usd', v_gasto_micro
  )
    into v_travas
    from plataforma.ia_trava_global g
   where g.deleted_at is null
   limit 1;

  return jsonb_build_object(
    'provedores', v_provedores,
    'travas', coalesce(v_travas, '{}'::jsonb)
  );
end
$$;
revoke all on function plataforma.sa_ia_painel_config(uuid) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_painel_config(uuid) to macuxi_portal;

-- 7.2 Salvar configuração do provedor (modelos, chave cifrada opcional e ativação exclusiva)
create function plataforma.sa_ia_salvar_provedor(p_sid uuid, p_dados jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_provedor text;
  v_id uuid;
  v_tem_chave boolean;
  v_definir_ativo boolean;
  v_cifra bytea;
  v_iv bytea;
  v_tag bytea;
  v_versao smallint;
  v_prefixo text;
  v_linha plataforma.ia_provedor_config%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_salvar_provedor: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_salvar_provedor: só o super-admin' using errcode = '42501';
  end if;

  v_provedor := p_dados->>'provedor';
  if v_provedor not in ('claude', 'chatgpt', 'gemini') then
    raise exception 'sa_ia_salvar_provedor: provedor inválido' using errcode = '22023';
  end if;

  select p.id, (p.chave_api_cifrada is not null and p.chave_revogada_em is null)
    into v_id, v_tem_chave
    from plataforma.ia_provedor_config p
   where p.provedor = v_provedor and p.deleted_at is null
   for update;

  if v_id is null then
    raise exception 'sa_ia_salvar_provedor: provedor não encontrado' using errcode = 'P0002';
  end if;

  if p_dados ? 'chave_api_cifrada_b64' and p_dados->>'chave_api_cifrada_b64' is not null then
    v_cifra := decode(p_dados->>'chave_api_cifrada_b64', 'base64');
    v_iv := decode(p_dados->>'chave_api_iv_b64', 'base64');
    v_tag := decode(p_dados->>'chave_api_tag_b64', 'base64');
    v_versao := (p_dados->>'chave_versao')::smallint;
    v_prefixo := p_dados->>'chave_api_prefixo';
    v_tem_chave := true;
  end if;

  v_definir_ativo := coalesce((p_dados->>'definir_como_ativo')::boolean, false);
  if v_definir_ativo and not v_tem_chave then
    raise exception 'sa_ia_salvar_provedor: configure a chave de API antes de ativar o provedor' using errcode = '22023';
  end if;

  if v_definir_ativo then
    update plataforma.ia_provedor_config
       set ativo = false, alterado_por_sa_id = v_sa
     where provedor <> v_provedor and ativo = true and deleted_at is null;
  end if;

  update plataforma.ia_provedor_config
     set modelo_padrao = coalesce(nullif(btrim(p_dados->>'modelo_padrao'), ''), modelo_padrao),
         modelo_complexo = coalesce(nullif(btrim(p_dados->>'modelo_complexo'), ''), modelo_complexo),
         modelo_customizado_id = case
           when p_dados ? 'modelo_customizado_id' then nullif(btrim(p_dados->>'modelo_customizado_id'), '')
           else modelo_customizado_id
         end,
         chave_api_cifrada = coalesce(v_cifra, chave_api_cifrada),
         chave_api_iv = coalesce(v_iv, chave_api_iv),
         chave_api_tag = coalesce(v_tag, chave_api_tag),
         chave_versao = coalesce(v_versao, chave_versao),
         chave_api_prefixo = coalesce(v_prefixo, chave_api_prefixo),
         chave_revogada_em = case when v_cifra is not null then null else chave_revogada_em end,
         ativo = case when p_dados ? 'definir_como_ativo' then v_definir_ativo else ativo end,
         alterado_por_sa_id = v_sa
   where id = v_id
   returning * into v_linha;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.ia.provedor.salvar',
    jsonb_build_object(
      'provedor', v_linha.provedor,
      'ativo', v_linha.ativo,
      'chave_atualizada', (v_cifra is not null),
      'modelo_padrao', v_linha.modelo_padrao,
      'modelo_complexo', v_linha.modelo_complexo
    )
  );

  return jsonb_build_object(
    'id', v_linha.id,
    'provedor', v_linha.provedor,
    'ativo', v_linha.ativo,
    'modelo_padrao', v_linha.modelo_padrao,
    'modelo_complexo', v_linha.modelo_complexo,
    'modelo_customizado_id', v_linha.modelo_customizado_id,
    'chave_configurada', (v_linha.chave_api_cifrada is not null and v_linha.chave_revogada_em is null),
    'chave_prefixo', v_linha.chave_api_prefixo,
    'ultimo_teste_em', v_linha.ultimo_teste_em,
    'ultimo_teste_ok', v_linha.ultimo_teste_ok,
    'ultimo_teste_latencia_ms', v_linha.ultimo_teste_latencia_ms
  );
end
$$;
revoke all on function plataforma.sa_ia_salvar_provedor(uuid, jsonb) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_salvar_provedor(uuid, jsonb) to macuxi_portal;

-- 7.3 Obter cifra de um provedor (uso interno do servidor do Portal para Testar conexão ou Resumo executivo)
create function plataforma.sa_ia_obter_provedor_cifra(p_sid uuid, p_provedor text)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_linha plataforma.ia_provedor_config%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_obter_provedor_cifra: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_obter_provedor_cifra: só o super-admin' using errcode = '42501';
  end if;

  if p_provedor is null then
    select * into v_linha from plataforma.ia_provedor_config where ativo = true and deleted_at is null limit 1;
  else
    select * into v_linha from plataforma.ia_provedor_config where provedor = p_provedor and deleted_at is null limit 1;
  end if;

  if v_linha.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_linha.id,
    'provedor', v_linha.provedor,
    'ativo', v_linha.ativo,
    'modelo_padrao', v_linha.modelo_padrao,
    'modelo_complexo', v_linha.modelo_complexo,
    'modelo_customizado_id', v_linha.modelo_customizado_id,
    'chave_api_cifrada_b64', case when v_linha.chave_api_cifrada is not null then encode(v_linha.chave_api_cifrada, 'base64') else null end,
    'chave_api_iv_b64', case when v_linha.chave_api_iv is not null then encode(v_linha.chave_api_iv, 'base64') else null end,
    'chave_api_tag_b64', case when v_linha.chave_api_tag is not null then encode(v_linha.chave_api_tag, 'base64') else null end,
    'chave_versao', v_linha.chave_versao
  );
end
$$;
revoke all on function plataforma.sa_ia_obter_provedor_cifra(uuid, text) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_obter_provedor_cifra(uuid, text) to macuxi_portal;

-- 7.4 Registrar resultado do teste de conexão
create function plataforma.sa_ia_registrar_teste(p_sid uuid, p_provedor text, p_ok boolean, p_latencia_ms integer, p_erro_codigo text)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_agora timestamptz := now();
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_registrar_teste: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_registrar_teste: só o super-admin' using errcode = '42501';
  end if;

  update plataforma.ia_provedor_config
     set ultimo_teste_em = v_agora,
         ultimo_teste_ok = p_ok,
         ultimo_teste_latencia_ms = greatest(coalesce(p_latencia_ms, 0), 0),
         ultimo_teste_erro_codigo = case when p_ok then null else left(coalesce(p_erro_codigo, 'ERRO'), 80) end,
         alterado_por_sa_id = v_sa
   where provedor = p_provedor and deleted_at is null;

  if not found then
    raise exception 'sa_ia_registrar_teste: provedor não encontrado' using errcode = 'P0002';
  end if;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.ia.provedor.testar',
    jsonb_build_object('provedor', p_provedor, 'ok', p_ok, 'latencia_ms', greatest(coalesce(p_latencia_ms, 0), 0))
  );

  return jsonb_build_object('ok', p_ok, 'ultimo_teste_em', v_agora);
end
$$;
revoke all on function plataforma.sa_ia_registrar_teste(uuid, text, boolean, integer, text) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_registrar_teste(uuid, text, boolean, integer, text) to macuxi_portal;

-- 7.5 Revogar chave de API (gatilho zera cifra, IV, tag, versão e prefixo na mesma transação)
create function plataforma.sa_ia_revogar_chave(p_sid uuid, p_provedor text)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_revogar_chave: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_revogar_chave: só o super-admin' using errcode = '42501';
  end if;

  update plataforma.ia_provedor_config
     set ativo = false,
         chave_revogada_em = now(),
         ultimo_teste_ok = null,
         ultimo_teste_erro_codigo = null,
         alterado_por_sa_id = v_sa
   where provedor = p_provedor and deleted_at is null;

  if not found then
    raise exception 'sa_ia_revogar_chave: provedor não encontrado' using errcode = 'P0002';
  end if;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.ia.provedor.revogar',
    jsonb_build_object('provedor', p_provedor)
  );

  return jsonb_build_object('revogado', true, 'provedor', p_provedor);
end
$$;
revoke all on function plataforma.sa_ia_revogar_chave(uuid, text) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_revogar_chave(uuid, text) to macuxi_portal;

-- 7.6 Salvar travas financeiras globais
create function plataforma.sa_ia_salvar_travas(p_sid uuid, p_dados jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_g plataforma.ia_trava_global%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_salvar_travas: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_salvar_travas: só o super-admin' using errcode = '42501';
  end if;

  update plataforma.ia_trava_global
     set teto_mensal_usd_cents = coalesce((p_dados->>'teto_mensal_usd_cents')::integer, teto_mensal_usd_cents),
         cambio_usd_brl_milesimos = coalesce((p_dados->>'cambio_usd_brl_milesimos')::integer, cambio_usd_brl_milesimos),
         alerta_percentual = coalesce((p_dados->>'alerta_percentual')::smallint, alerta_percentual),
         pausar_automaticamente_100 = coalesce((p_dados->>'pausar_automaticamente_100')::boolean, pausar_automaticamente_100),
         cota_mensal_usuario_padrao = coalesce((p_dados->>'cota_mensal_usuario_padrao')::integer, cota_mensal_usuario_padrao),
         alterado_por_sa_id = v_sa
   where singleton = true and deleted_at is null
   returning * into v_g;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.ia.travas.salvar',
    jsonb_build_object(
      'teto_mensal_usd_cents', v_g.teto_mensal_usd_cents,
      'alerta_percentual', v_g.alerta_percentual,
      'pausar_automaticamente_100', v_g.pausar_automaticamente_100,
      'cota_mensal_usuario_padrao', v_g.cota_mensal_usuario_padrao
    )
  );

  return jsonb_build_object(
    'teto_mensal_usd_cents', v_g.teto_mensal_usd_cents,
    'cambio_usd_brl_milesimos', v_g.cambio_usd_brl_milesimos,
    'alerta_percentual', v_g.alerta_percentual,
    'pausar_automaticamente_100', v_g.pausar_automaticamente_100,
    'cota_mensal_usuario_padrao', v_g.cota_mensal_usuario_padrao
  );
end
$$;
revoke all on function plataforma.sa_ia_salvar_travas(uuid, jsonb) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_salvar_travas(uuid, jsonb) to macuxi_portal;

-- 7.7 Atualizar habilitação e cotas de uma empresa (tenant)
create function plataforma.sa_ia_atualizar_empresa(p_sid uuid, p_tenant_id uuid, p_dados jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_hab boolean;
  v_cota_emp integer;
  v_cota_usr integer;
  v_motivo text;
  v_pausado timestamptz;
  v_linha plataforma.ia_empresa_config%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_atualizar_empresa: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_atualizar_empresa: só o super-admin' using errcode = '42501';
  end if;

  if not exists (select 1 from plataforma.tenant t where t.id = p_tenant_id and t.deleted_at is null) then
    raise exception 'sa_ia_atualizar_empresa: empresa não encontrada' using errcode = 'P0002';
  end if;

  v_hab := coalesce((p_dados->>'habilitado')::boolean, false);
  v_cota_emp := case when p_dados ? 'cota_mensal_empresa' and p_dados->>'cota_mensal_empresa' is not null
    then (p_dados->>'cota_mensal_empresa')::integer else null end;
  v_cota_usr := case when p_dados ? 'cota_mensal_usuario_padrao' and p_dados->>'cota_mensal_usuario_padrao' is not null
    then (p_dados->>'cota_mensal_usuario_padrao')::integer else null end;
  v_motivo := nullif(btrim(p_dados->>'motivo_pausa'), '');
  v_pausado := case when not v_hab and v_motivo is not null then now() else null end;

  insert into plataforma.ia_empresa_config (
    tenant_id, habilitado, cota_mensal_empresa, cota_mensal_usuario_padrao, pausado_em, motivo_pausa, alterado_por_sa_id
  ) values (
    p_tenant_id, v_hab, v_cota_emp, v_cota_usr, v_pausado, v_motivo, v_sa
  )
  on conflict (tenant_id) where deleted_at is null do update
    set habilitado = excluded.habilitado,
        cota_mensal_empresa = case when p_dados ? 'cota_mensal_empresa' then excluded.cota_mensal_empresa else ia_empresa_config.cota_mensal_empresa end,
        cota_mensal_usuario_padrao = case when p_dados ? 'cota_mensal_usuario_padrao' then excluded.cota_mensal_usuario_padrao else ia_empresa_config.cota_mensal_usuario_padrao end,
        pausado_em = case when excluded.habilitado then null else coalesce(excluded.pausado_em, ia_empresa_config.pausado_em) end,
        motivo_pausa = case when excluded.habilitado then null else coalesce(excluded.motivo_pausa, ia_empresa_config.motivo_pausa) end,
        alterado_por_sa_id = v_sa
  returning * into v_linha;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, p_tenant_id, 'sa.ia.empresa.atualizar',
    jsonb_build_object(
      'habilitado', v_linha.habilitado,
      'cota_mensal_empresa', v_linha.cota_mensal_empresa,
      'cota_mensal_usuario_padrao', v_linha.cota_mensal_usuario_padrao
    )
  );

  return jsonb_build_object(
    'tenant_id', v_linha.tenant_id,
    'habilitado', v_linha.habilitado,
    'cota_mensal_empresa', v_linha.cota_mensal_empresa,
    'cota_mensal_usuario_padrao', v_linha.cota_mensal_usuario_padrao,
    'pausado_em', v_linha.pausado_em,
    'motivo_pausa', v_linha.motivo_pausa
  );
end
$$;
revoke all on function plataforma.sa_ia_atualizar_empresa(uuid, uuid, jsonb) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_atualizar_empresa(uuid, uuid, jsonb) to macuxi_portal;

-- 7.8 Atualizar cota individual de usuário no tenant
create function plataforma.sa_ia_atualizar_usuario_cota(p_sid uuid, p_tenant_id uuid, p_usuario_id uuid, p_cota_mensal integer, p_bloqueado boolean)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_linha plataforma.ia_usuario_cota%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_atualizar_usuario_cota: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_atualizar_usuario_cota: só o super-admin' using errcode = '42501';
  end if;

  insert into plataforma.ia_usuario_cota (tenant_id, usuario_id, cota_mensal, bloqueado, alterado_por_sa_id)
  values (p_tenant_id, p_usuario_id, p_cota_mensal, coalesce(p_bloqueado, false), v_sa)
  on conflict (tenant_id, usuario_id) where deleted_at is null do update
    set cota_mensal = excluded.cota_mensal,
        bloqueado = excluded.bloqueado,
        alterado_por_sa_id = v_sa
  returning * into v_linha;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, p_tenant_id, 'sa.ia.usuario_cota.atualizar',
    jsonb_build_object('usuario_id', p_usuario_id, 'cota_mensal', v_linha.cota_mensal, 'bloqueado', v_linha.bloqueado)
  );

  return jsonb_build_object(
    'tenant_id', v_linha.tenant_id,
    'usuario_id', v_linha.usuario_id,
    'cota_mensal', v_linha.cota_mensal,
    'bloqueado', v_linha.bloqueado
  );
end
$$;
revoke all on function plataforma.sa_ia_atualizar_usuario_cota(uuid, uuid, uuid, integer, boolean) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_atualizar_usuario_cota(uuid, uuid, uuid, integer, boolean) to macuxi_portal;

-- 7.9 Monitoramento de consumo, custos, conversão e pesquisas 100% LGPD por período (Manaus UTC-4)
create function plataforma.sa_ia_monitoramento(p_sid uuid, p_periodo text, p_tenant_id uuid)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_periodo text := coalesce(nullif(btrim(p_periodo), ''), 'mes_atual');
  v_agora_manaus timestamp;
  v_inicio timestamptz;
  v_fim timestamptz;
  v_trava plataforma.ia_trava_global%rowtype;
  v_kpis jsonb;
  v_por_empresa jsonb;
  v_por_usuario jsonb;
  v_intencoes jsonb;
  v_termos jsonb;
  v_atritos jsonb;
  v_ultimo_resumo jsonb;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_monitoramento: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_monitoramento: só o super-admin' using errcode = '42501';
  end if;

  if v_periodo not in ('hoje', '7d', 'mes_atual', 'mes_anterior') then
    raise exception 'sa_ia_monitoramento: período inválido' using errcode = '22023';
  end if;

  v_agora_manaus := now() at time zone 'America/Manaus';
  if v_periodo = 'hoje' then
    v_inicio := date_trunc('day', v_agora_manaus) at time zone 'America/Manaus';
    v_fim := now();
  elsif v_periodo = '7d' then
    v_inicio := (date_trunc('day', v_agora_manaus) - interval '6 days') at time zone 'America/Manaus';
    v_fim := now();
  elsif v_periodo = 'mes_anterior' then
    v_inicio := (date_trunc('month', v_agora_manaus) - interval '1 month') at time zone 'America/Manaus';
    v_fim := date_trunc('month', v_agora_manaus) at time zone 'America/Manaus';
  else
    v_inicio := date_trunc('month', v_agora_manaus) at time zone 'America/Manaus';
    v_fim := now();
  end if;

  select * into v_trava from plataforma.ia_trava_global where deleted_at is null limit 1;

  with base as (
    select *
      from plataforma.ia_telemetria_execucao t
     where t.deleted_at is null
       and t.executado_em >= v_inicio
       and t.executado_em <= v_fim
       and (p_tenant_id is null or t.tenant_id = p_tenant_id)
  )
  select jsonb_build_object(
    'orcamentos_gerados', count(*) filter (where resultado = 'rascunho_gerado')::integer,
    'empresas_ativas', count(distinct tenant_id) filter (where resultado = 'rascunho_gerado')::integer,
    'usuarios_ativos', count(distinct usuario_id) filter (where resultado = 'rascunho_gerado')::integer,
    'tokens_entrada', coalesce(sum(tokens_entrada), 0)::bigint,
    'tokens_cache_leitura', coalesce(sum(tokens_cache_leitura), 0)::bigint,
    'tokens_saida', coalesce(sum(tokens_saida), 0)::bigint,
    'custo_estimado_usd_cents', round(coalesce(sum(custo_estimado_micro_usd), 0)::numeric / 10000.0)::integer,
    'custo_estimado_brl_cents', round((coalesce(sum(custo_estimado_micro_usd), 0)::numeric / 10000.0) * (v_trava.cambio_usd_brl_milesimos::numeric / 1000.0))::integer,
    'percentual_teto_global', case
      when v_trava.teto_mensal_usd_cents > 0
      then round(((coalesce(sum(custo_estimado_micro_usd), 0)::numeric / 10000.0) / v_trava.teto_mensal_usd_cents::numeric) * 100.0, 1)
      else 0
    end,
    'taxa_conversao_pct', case
      when count(*) filter (where resultado = 'rascunho_gerado') > 0
      then round((count(*) filter (where resultado = 'rascunho_gerado' and (convertido_em_orcamento or convertido_em_pedido))::numeric /
                  (count(*) filter (where resultado = 'rascunho_gerado'))::numeric) * 100.0, 1)
      else 0
    end
  )
    into v_kpis
    from base;

  with por_t as (
    select t.tenant_id,
           count(*) filter (where t.resultado = 'rascunho_gerado')::integer as orcamentos_gerados,
           count(distinct t.usuario_id) filter (where t.resultado = 'rascunho_gerado')::integer as usuarios_ativos,
           round(coalesce(sum(t.custo_estimado_micro_usd), 0)::numeric / 10000.0)::integer as custo_usd_cents,
           count(*) filter (where t.resultado = 'rascunho_gerado' and (t.convertido_em_orcamento or t.convertido_em_pedido))::integer as convertidos
      from plataforma.ia_telemetria_execucao t
     where t.deleted_at is null
       and t.executado_em >= v_inicio
       and t.executado_em <= v_fim
     group by t.tenant_id
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'tenant_id', tn.id,
      'empresa_nome', coalesce(nullif(btrim(tn.nome_fantasia), ''), tn.nome),
      'habilitado', coalesce(ec.habilitado, false),
      'pausada', (ec.pausado_em is not null),
      'orcamentos_gerados', coalesce(pt.orcamentos_gerados, 0),
      'usuarios_ativos', coalesce(pt.usuarios_ativos, 0),
      'cota_mensal_empresa', ec.cota_mensal_empresa,
      'cota_mensal_usuario_padrao', coalesce(ec.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao),
      'custo_estimado_usd_cents', coalesce(pt.custo_usd_cents, 0),
      'taxa_conversao_pct', case
        when coalesce(pt.orcamentos_gerados, 0) > 0
        then round((pt.convertidos::numeric / pt.orcamentos_gerados::numeric) * 100.0, 1)
        else 0
      end,
      'excecao', case
        when ec.pausado_em is not null then 'pausada'
        when not coalesce(ec.habilitado, false) then 'desligada'
        when ec.cota_mensal_empresa is not null and coalesce(pt.orcamentos_gerados, 0) >= ec.cota_mensal_empresa then 'cota_atingida'
        when ec.cota_mensal_empresa is not null and coalesce(pt.orcamentos_gerados, 0) * 100 >= ec.cota_mensal_empresa * v_trava.alerta_percentual then 'alerta_80'
        else null
      end
    ) order by lower(coalesce(nullif(btrim(tn.nome_fantasia), ''), tn.nome))
  ), '[]'::jsonb)
    into v_por_empresa
    from plataforma.tenant tn
    left join plataforma.ia_empresa_config ec on ec.tenant_id = tn.id and ec.deleted_at is null
    left join por_t pt on pt.tenant_id = tn.id
   where tn.deleted_at is null
     and tn.status <> 'encerrado'
     and (p_tenant_id is null or tn.id = p_tenant_id);

  with por_u as (
    select t.tenant_id,
           t.usuario_id,
           count(*) filter (where t.resultado = 'rascunho_gerado')::integer as uso_periodo,
           count(*) filter (where t.canal = 'voz')::integer as qtd_voz,
           count(*) filter (where t.canal = 'texto')::integer as qtd_texto,
           count(*) filter (where t.resultado = 'rascunho_gerado' and (t.convertido_em_orcamento or t.convertido_em_pedido))::integer as convertidos
      from plataforma.ia_telemetria_execucao t
     where t.deleted_at is null
       and t.executado_em >= v_inicio
       and t.executado_em <= v_fim
       and (p_tenant_id is null or t.tenant_id = p_tenant_id)
     group by t.tenant_id, t.usuario_id
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'tenant_id', pu.tenant_id,
      'empresa_nome', coalesce(nullif(btrim(tn.nome_fantasia), ''), tn.nome),
      'usuario_id', pu.usuario_id,
      'usuario_nome', coalesce(u.nome, 'Usuário'),
      'perfil_rotulo', coalesce(initcap(u.perfil), 'Vendedor'),
      'canal_predominante', case when pu.qtd_voz > pu.qtd_texto then 'voz' else 'texto' end,
      'uso_periodo', pu.uso_periodo,
      'cota_mensal', coalesce(uc.cota_mensal, ec.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao),
      'taxa_conversao_pct', case
        when pu.uso_periodo > 0 then round((pu.convertidos::numeric / pu.uso_periodo::numeric) * 100.0, 1)
        else 0
      end,
      'excecao', case
        when coalesce(uc.bloqueado, false) then 'bloqueado'
        when pu.uso_periodo >= coalesce(uc.cota_mensal, ec.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao) then 'cota_atingida'
        when pu.uso_periodo * 100 >= coalesce(uc.cota_mensal, ec.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao) * v_trava.alerta_percentual then 'alerta_80'
        else null
      end
    ) order by pu.uso_periodo desc, lower(coalesce(u.nome, ''))
  ), '[]'::jsonb)
    into v_por_usuario
    from por_u pu
    join plataforma.tenant tn on tn.id = pu.tenant_id
    left join core.usuario u on u.id = pu.usuario_id and u.tenant_id = pu.tenant_id
    left join plataforma.ia_empresa_config ec on ec.tenant_id = pu.tenant_id and ec.deleted_at is null
    left join plataforma.ia_usuario_cota uc on uc.tenant_id = pu.tenant_id and uc.usuario_id = pu.usuario_id and uc.deleted_at is null;

  with tot_int as (
    select count(*)::numeric as total
      from plataforma.ia_telemetria_execucao t
     where t.deleted_at is null
       and t.executado_em >= v_inicio
       and t.executado_em <= v_fim
       and (p_tenant_id is null or t.tenant_id = p_tenant_id)
  ),
  ag_int as (
    select t.intencao_principal as codigo, count(*)::integer as quantidade
      from plataforma.ia_telemetria_execucao t
     where t.deleted_at is null
       and t.executado_em >= v_inicio
       and t.executado_em <= v_fim
       and (p_tenant_id is null or t.tenant_id = p_tenant_id)
     group by t.intencao_principal
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'codigo', a.codigo,
      'rotulo', case a.codigo
        when 'cross_sell_ultima_compra' then 'Complementar última compra (cross-sell)'
        when 'mix_valor_alvo' then 'Montar mix por valor alvo'
        when 'busca_veiculo_peca' then 'Orçamento por veículo/peça'
        when 'reposicao_estoque' then 'Reposição de estoque'
        when 'orcamento_rapido_lista' then 'Lista rápida de itens'
        else 'Outro pedido técnico'
      end,
      'quantidade', a.quantidade,
      'participacao_pct', case when ti.total > 0 then round((a.quantidade::numeric / ti.total) * 100.0, 1) else 0 end
    ) order by a.quantidade desc, a.codigo
  ), '[]'::jsonb)
    into v_intencoes
    from ag_int a cross join tot_int ti;

  select coalesce(jsonb_agg(jsonb_build_object('termo', sub.termo, 'ocorrencias', sub.ocorrencias)), '[]'::jsonb)
    into v_termos
    from (
      select termo, count(*)::integer as ocorrencias
        from plataforma.ia_telemetria_execucao t, unnest(t.termos_tecnicos) as termo
       where t.deleted_at is null
         and t.executado_em >= v_inicio
         and t.executado_em <= v_fim
         and (p_tenant_id is null or t.tenant_id = p_tenant_id)
       group by termo
       order by ocorrencias desc, termo
       limit 15
    ) sub;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'codigo', sub.codigo,
      'rotulo', case sub.codigo
        when 'sem_estoque_filial' then 'Sem estoque na filial'
        when 'cliente_bloqueado_ou_incompleto' then 'Cliente bloqueado ou incompleto'
        when 'termo_sem_correspondencia' then 'Termo sem correspondência no catálogo'
        when 'multiplo_ou_caixa_master_ajustado' then 'Múltiplo ou Caixa Master ajustado'
        when 'limite_credito_insuficiente' then 'Limite de crédito insuficiente'
        else 'Tempo limite do provedor'
      end,
      'ocorrencias', sub.ocorrencias
    ) order by sub.ocorrencias desc, sub.codigo
  ), '[]'::jsonb)
    into v_atritos
    from (
      select t.motivo_atrito as codigo, count(*)::integer as ocorrencias
        from plataforma.ia_telemetria_execucao t
       where t.deleted_at is null
         and t.motivo_atrito is not null
         and t.executado_em >= v_inicio
         and t.executado_em <= v_fim
         and (p_tenant_id is null or t.tenant_id = p_tenant_id)
       group by t.motivo_atrito
    ) sub;

  select jsonb_build_object(
    'id', r.id,
    'periodo_codigo', r.periodo_codigo,
    'provedor', r.provedor,
    'modelo', r.modelo,
    'resumo_markdown', r.resumo_markdown,
    'created_at', r.created_at
  )
    into v_ultimo_resumo
    from plataforma.ia_resumo_executivo r
   where r.deleted_at is null
     and r.periodo_codigo = v_periodo
   order by r.created_at desc
   limit 1;

  return jsonb_build_object(
    'periodo', v_periodo,
    'periodo_inicio', v_inicio,
    'periodo_fim', v_fim,
    'kpis', v_kpis,
    'por_empresa', v_por_empresa,
    'por_usuario', v_por_usuario,
    'pesquisas_lgpd', jsonb_build_object(
      'intencoes', v_intencoes,
      'termos_tecnicos', v_termos,
      'motivos_atrito', v_atritos
    ),
    'ultimo_resumo_executivo', v_ultimo_resumo
  );
end
$$;
revoke all on function plataforma.sa_ia_monitoramento(uuid, text, uuid) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_monitoramento(uuid, text, uuid) to macuxi_portal;

-- 7.10 Salvar resumo executivo gerado apenas sobre agregados anônimos
create function plataforma.sa_ia_salvar_resumo_executivo(p_sid uuid, p_dados jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tipo text;
  v_sa uuid;
  v_linha plataforma.ia_resumo_executivo%rowtype;
begin
  select v.tipo, v.super_admin_id into v_tipo, v_sa from plataforma.sa_sessao_valida(p_sid) v;
  if v_tipo is null then
    raise exception 'sa_ia_salvar_resumo_executivo: sessão do portal inválida' using errcode = '28000';
  end if;
  if v_tipo is distinct from 'super_admin' or v_sa is null then
    raise exception 'sa_ia_salvar_resumo_executivo: só o super-admin' using errcode = '42501';
  end if;

  insert into plataforma.ia_resumo_executivo (
    periodo_codigo, periodo_inicio, periodo_fim, provedor, modelo,
    tokens_entrada, tokens_saida, custo_estimado_micro_usd, resumo_markdown, gerado_por_sa_id
  ) values (
    p_dados->>'periodo_codigo',
    (p_dados->>'periodo_inicio')::timestamptz,
    (p_dados->>'periodo_fim')::timestamptz,
    p_dados->>'provedor',
    p_dados->>'modelo',
    coalesce((p_dados->>'tokens_entrada')::integer, 0),
    coalesce((p_dados->>'tokens_saida')::integer, 0),
    coalesce((p_dados->>'custo_estimado_micro_usd')::bigint, 0),
    p_dados->>'resumo_markdown',
    v_sa
  ) returning * into v_linha;

  perform plataforma.sa_registrar_auditoria(
    'super_admin', v_sa, null, p_sid, null, 'sa.ia.resumo_executivo.gerar',
    jsonb_build_object('periodo_codigo', v_linha.periodo_codigo, 'provedor', v_linha.provedor, 'modelo', v_linha.modelo)
  );

  return jsonb_build_object(
    'id', v_linha.id,
    'periodo_codigo', v_linha.periodo_codigo,
    'provedor', v_linha.provedor,
    'modelo', v_linha.modelo,
    'resumo_markdown', v_linha.resumo_markdown,
    'created_at', v_linha.created_at
  );
end
$$;
revoke all on function plataforma.sa_ia_salvar_resumo_executivo(uuid, jsonb) from public, macuxi_app, macuxi_worker, macuxi_leitura;
grant execute on function plataforma.sa_ia_salvar_resumo_executivo(uuid, jsonb) to macuxi_portal;

-- =============================================================================================
-- 8. Funções SECURITY DEFINER da Aplicação (EXECUTE só ao macuxi_app; respeita tenant_atual())
-- =============================================================================================

-- 8.1 Contexto completo para execução do Assistente IA (inclui cifra do provedor ativo p/ decifragem em memória)
create function plataforma.ia_contexto_execucao(p_usuario_id uuid)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_inicio_mes timestamptz;
  v_prov plataforma.ia_provedor_config%rowtype;
  v_trava plataforma.ia_trava_global%rowtype;
  v_emp plataforma.ia_empresa_config%rowtype;
  v_usr plataforma.ia_usuario_cota%rowtype;
  v_gasto_global_micro bigint;
  v_uso_emp integer;
  v_uso_usr integer;
begin
  if v_tenant is null then
    raise exception 'ia_contexto_execucao: tenant não definido na sessão' using errcode = '42501';
  end if;

  v_inicio_mes := date_trunc('month', now() at time zone 'America/Manaus') at time zone 'America/Manaus';

  select * into v_prov from plataforma.ia_provedor_config
   where ativo = true and deleted_at is null and chave_api_cifrada is not null and chave_revogada_em is null
   limit 1;

  select * into v_trava from plataforma.ia_trava_global where deleted_at is null limit 1;

  select * into v_emp from plataforma.ia_empresa_config where tenant_id = v_tenant and deleted_at is null limit 1;

  select * into v_usr from plataforma.ia_usuario_cota
   where tenant_id = v_tenant and usuario_id = p_usuario_id and deleted_at is null limit 1;

  select coalesce(sum(t.custo_estimado_micro_usd), 0)::bigint
    into v_gasto_global_micro
    from plataforma.ia_telemetria_execucao t
   where t.deleted_at is null and t.executado_em >= v_inicio_mes;

  select count(*)::integer
    into v_uso_emp
    from plataforma.ia_telemetria_execucao t
   where t.tenant_id = v_tenant and t.deleted_at is null
     and t.resultado = 'rascunho_gerado' and t.executado_em >= v_inicio_mes;

  select count(*)::integer
    into v_uso_usr
    from plataforma.ia_telemetria_execucao t
   where t.tenant_id = v_tenant and t.usuario_id = p_usuario_id and t.deleted_at is null
     and t.resultado = 'rascunho_gerado' and t.executado_em >= v_inicio_mes;

  return jsonb_build_object(
    'provedor_ativo', case when v_prov.id is not null then jsonb_build_object(
      'id', v_prov.id,
      'provedor', v_prov.provedor,
      'modelo_padrao', v_prov.modelo_padrao,
      'modelo_complexo', v_prov.modelo_complexo,
      'modelo_customizado_id', v_prov.modelo_customizado_id,
      'chave_api_cifrada_b64', encode(v_prov.chave_api_cifrada, 'base64'),
      'chave_api_iv_b64', encode(v_prov.chave_api_iv, 'base64'),
      'chave_api_tag_b64', encode(v_prov.chave_api_tag, 'base64'),
      'chave_versao', v_prov.chave_versao
    ) else null end,
    'travas', jsonb_build_object(
      'teto_mensal_usd_cents', v_trava.teto_mensal_usd_cents,
      'cambio_usd_brl_milesimos', v_trava.cambio_usd_brl_milesimos,
      'alerta_percentual', v_trava.alerta_percentual,
      'pausar_automaticamente_100', v_trava.pausar_automaticamente_100,
      'cota_mensal_usuario_padrao', v_trava.cota_mensal_usuario_padrao,
      'gasto_global_mes_micro_usd', v_gasto_global_micro
    ),
    'empresa', jsonb_build_object(
      'habilitado', coalesce(v_emp.habilitado, false),
      'pausada', (v_emp.pausado_em is not null),
      'cota_mensal_empresa', v_emp.cota_mensal_empresa,
      'cota_mensal_usuario_padrao', coalesce(v_emp.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao),
      'uso_empresa_mes', v_uso_emp
    ),
    'usuario', jsonb_build_object(
      'cota_mensal', coalesce(v_usr.cota_mensal, v_emp.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao),
      'bloqueado', coalesce(v_usr.bloqueado, false),
      'uso_usuario_mes', v_uso_usr
    )
  );
end
$$;
revoke all on function plataforma.ia_contexto_execucao(uuid) from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.ia_contexto_execucao(uuid) to macuxi_app;

-- 8.2 Status leve para UI (SEM cifra: habilitado + cota do mês do usuário)
create function plataforma.ia_status_usuario(p_usuario_id uuid)
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_inicio_mes timestamptz;
  v_tem_provedor boolean;
  v_trava plataforma.ia_trava_global%rowtype;
  v_emp plataforma.ia_empresa_config%rowtype;
  v_usr plataforma.ia_usuario_cota%rowtype;
  v_uso_usr integer;
  v_limite_usr integer;
begin
  if v_tenant is null then
    raise exception 'ia_status_usuario: tenant não definido na sessão' using errcode = '42501';
  end if;

  v_inicio_mes := date_trunc('month', now() at time zone 'America/Manaus') at time zone 'America/Manaus';

  select exists (
    select 1 from plataforma.ia_provedor_config
     where ativo = true and deleted_at is null and chave_api_cifrada is not null and chave_revogada_em is null
  ) into v_tem_provedor;

  select * into v_trava from plataforma.ia_trava_global where deleted_at is null limit 1;
  select * into v_emp from plataforma.ia_empresa_config where tenant_id = v_tenant and deleted_at is null limit 1;
  select * into v_usr from plataforma.ia_usuario_cota
   where tenant_id = v_tenant and usuario_id = p_usuario_id and deleted_at is null limit 1;

  select count(*)::integer
    into v_uso_usr
    from plataforma.ia_telemetria_execucao t
   where t.tenant_id = v_tenant and t.usuario_id = p_usuario_id and t.deleted_at is null
     and t.resultado = 'rascunho_gerado' and t.executado_em >= v_inicio_mes;

  v_limite_usr := coalesce(v_usr.cota_mensal, v_emp.cota_mensal_usuario_padrao, v_trava.cota_mensal_usuario_padrao, 300);

  return jsonb_build_object(
    'disponivel', (v_tem_provedor and coalesce(v_emp.habilitado, false) and v_emp.pausado_em is null and not coalesce(v_usr.bloqueado, false)),
    'habilitado_empresa', coalesce(v_emp.habilitado, false),
    'provedor_configurado', v_tem_provedor,
    'usado_mes', v_uso_usr,
    'limite_mes', v_limite_usr
  );
end
$$;
revoke all on function plataforma.ia_status_usuario(uuid) from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.ia_status_usuario(uuid) to macuxi_app;
