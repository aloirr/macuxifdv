-- 0131_fase2_nota_itens_similares_cif_impostos (up) — Fase 2 (T-0244, T-0245, T-0246, T-0247):
--   1. T-0244: `core.nota_fiscal_item` (itens das NF-es recebidas do ERP, vinculados a `core.nota_erp`,
--      com Regra 5 + RLS ativo e forçado, fora do sync — consulta online em Cliente 360 › Notas fiscais e itens).
--   2. T-0245: `catalogo.produto_similar` (substitutos diretos de produto sem estoque, Regra 5 + RLS,
--      com índice de sync para o aparelho offline-first) e colunas de previsão de chegada em
--      `catalogo.estoque_saldo` (`previsao_chegada_em`, `oc_numero`, `oc_quantidade_escala4`).
--   3. T-0246: `v_desconto_suframa_cents` e `impostos_origem` em `vendedor.pedido` e
--      `v_desconto_suframa_cents` em `vendedor.pedido_item` (complemento 100% aditivo à 0112).
--   4. T-0247: `minimo_cif_cents`, `minimo_faturamento_cents` e `modalidade_frete_padrao` em `core.filial`
--      (regras comerciais por filial e gatilho de Frete CIF grátis).
--
-- 100% aditiva e retrocompatível; compatível com DBaaS sem superusuário.
-- Caminho de volta: 0131_fase2_nota_itens_similares_cif_impostos.down.sql.

-- =============================================================================================
-- 1. T-0244 — core.nota_fiscal_item (itens de nota fiscal do ERP)
-- =============================================================================================
create table core.nota_fiscal_item (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references plataforma.tenant (id),
  nota_id              uuid not null,
  cliente_id           uuid not null,
  sequencia            integer not null,
  produto_id           uuid,
  produto_codigo       text not null,
  produto_nome         text not null,
  unidade              text,
  fator                numeric(9,4),
  quantidade           numeric(14,4) not null,
  preco_unitario_cents bigint not null,
  total_cents          bigint not null,
  erp_alterado_em      timestamptz(3),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  external_id          text,
  constraint nota_fiscal_item_tenant_id_uk unique (tenant_id, id),
  constraint nota_fiscal_item_nota_fk foreign key (tenant_id, nota_id) references core.nota_erp (tenant_id, id),
  constraint nota_fiscal_item_cliente_fk foreign key (tenant_id, cliente_id) references core.cliente (tenant_id, id),
  constraint nota_fiscal_item_sequencia_positiva check (sequencia >= 1),
  constraint nota_fiscal_item_codigo_preenchido check (char_length(btrim(produto_codigo)) between 1 and 60),
  constraint nota_fiscal_item_nome_preenchido check (char_length(btrim(produto_nome)) between 1 and 200),
  constraint nota_fiscal_item_unidade_tamanho check (unidade is null or char_length(btrim(unidade)) between 1 and 10),
  constraint nota_fiscal_item_fator_positivo check (fator is null or fator > 0),
  constraint nota_fiscal_item_quantidade_positiva check (quantidade > 0),
  constraint nota_fiscal_item_preco_nao_negativo check (preco_unitario_cents >= 0),
  constraint nota_fiscal_item_total_nao_negativo check (total_cents >= 0)
);
create unique index nota_fiscal_item_nota_seq_uk on core.nota_fiscal_item (tenant_id, nota_id, sequencia) where deleted_at is null;
create unique index nota_fiscal_item_external_uk on core.nota_fiscal_item (tenant_id, external_id) where external_id is not null and deleted_at is null;
create index nota_fiscal_item_cliente_ix on core.nota_fiscal_item (tenant_id, cliente_id, nota_id) where deleted_at is null;
create trigger nota_fiscal_item_updated_at before update on core.nota_fiscal_item
  for each row execute function plataforma.definir_updated_at();
alter table core.nota_fiscal_item enable row level security;
alter table core.nota_fiscal_item force row level security;
create policy isolamento_tenant on core.nota_fiscal_item for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on core.nota_fiscal_item for all to macuxi_manutencao using (true) with check (true);
revoke all on core.nota_fiscal_item from public;
grant select, insert, update on core.nota_fiscal_item to macuxi_app;
grant select on core.nota_fiscal_item to macuxi_leitura;
create policy leitura on core.nota_fiscal_item for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 2. T-0245 — catalogo.produto_similar e previsão de chegada em catalogo.estoque_saldo
-- =============================================================================================
create table catalogo.produto_similar (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references plataforma.tenant (id),
  produto_id         uuid not null,
  similar_produto_id uuid not null,
  ordem              integer not null default 0,
  motivo             text,
  ativo              boolean not null default true,
  erp_alterado_em    timestamptz(3),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  external_id        text,
  constraint produto_similar_tenant_id_uk unique (tenant_id, id),
  constraint produto_similar_nao_e_de_si check (produto_id <> similar_produto_id),
  constraint produto_similar_ordem_nao_negativa check (ordem >= 0),
  constraint produto_similar_motivo_tamanho check (motivo is null or char_length(btrim(motivo)) between 1 and 120)
);
create unique index produto_similar_uk on catalogo.produto_similar (tenant_id, produto_id, similar_produto_id) where deleted_at is null;
create unique index produto_similar_external_uk on catalogo.produto_similar (tenant_id, external_id) where external_id is not null and deleted_at is null;
create index produto_similar_sync_ix on catalogo.produto_similar (tenant_id, updated_at, id);
create trigger produto_similar_updated_at before update on catalogo.produto_similar
  for each row execute function plataforma.definir_updated_at();
alter table catalogo.produto_similar enable row level security;
alter table catalogo.produto_similar force row level security;
create policy isolamento_tenant on catalogo.produto_similar for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on catalogo.produto_similar for all to macuxi_manutencao using (true) with check (true);
revoke all on catalogo.produto_similar from public;
grant select, insert, update on catalogo.produto_similar to macuxi_app;
grant select on catalogo.produto_similar to macuxi_leitura;
create policy leitura on catalogo.produto_similar for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

alter table catalogo.estoque_saldo add column if not exists previsao_chegada_em date;
alter table catalogo.estoque_saldo add column if not exists oc_numero text;
alter table catalogo.estoque_saldo add column if not exists oc_quantidade_escala4 bigint;
alter table catalogo.estoque_saldo drop constraint if exists estoque_saldo_oc_numero_tamanho;
alter table catalogo.estoque_saldo add constraint estoque_saldo_oc_numero_tamanho check (oc_numero is null or char_length(btrim(oc_numero)) between 1 and 60);
alter table catalogo.estoque_saldo drop constraint if exists estoque_saldo_oc_quantidade_nao_negativa;
alter table catalogo.estoque_saldo add constraint estoque_saldo_oc_quantidade_nao_negativa check (oc_quantidade_escala4 is null or oc_quantidade_escala4 >= 0);

-- =============================================================================================
-- 3. T-0246 — vendedor.pedido e vendedor.pedido_item: SUFRAMA e origem da simulação fiscal
-- =============================================================================================
alter table vendedor.pedido add column if not exists v_desconto_suframa_cents bigint;
alter table vendedor.pedido add column if not exists impostos_origem text;
alter table vendedor.pedido drop constraint if exists pedido_v_desconto_suframa_nao_negativo;
alter table vendedor.pedido add constraint pedido_v_desconto_suframa_nao_negativo check (v_desconto_suframa_cents is null or v_desconto_suframa_cents >= 0);
alter table vendedor.pedido drop constraint if exists pedido_impostos_origem_valida;
alter table vendedor.pedido add constraint pedido_impostos_origem_valida check (impostos_origem is null or impostos_origem in ('local', 'erp_simulacao', 'erp_retorno'));

alter table vendedor.pedido_item add column if not exists v_desconto_suframa_cents bigint;
alter table vendedor.pedido_item drop constraint if exists pedido_item_v_desconto_suframa_nao_negativo;
alter table vendedor.pedido_item add constraint pedido_item_v_desconto_suframa_nao_negativo check (v_desconto_suframa_cents is null or v_desconto_suframa_cents >= 0);

-- =============================================================================================
-- 4. T-0247 — core.filial: regras por filial e gatilho de Frete CIF grátis
-- =============================================================================================
alter table core.filial add column if not exists minimo_cif_cents bigint;
alter table core.filial add column if not exists minimo_faturamento_cents bigint;
alter table core.filial add column if not exists modalidade_frete_padrao text;
alter table core.filial drop constraint if exists filial_minimo_cif_nao_negativo;
alter table core.filial add constraint filial_minimo_cif_nao_negativo check (minimo_cif_cents is null or minimo_cif_cents >= 0);
alter table core.filial drop constraint if exists filial_minimo_faturamento_nao_negativo;
alter table core.filial add constraint filial_minimo_faturamento_nao_negativo check (minimo_faturamento_cents is null or minimo_faturamento_cents >= 0);
alter table core.filial drop constraint if exists filial_modalidade_frete_padrao_valida;
alter table core.filial add constraint filial_modalidade_frete_padrao_valida check (modalidade_frete_padrao is null or modalidade_frete_padrao in ('cif', 'fob'));
