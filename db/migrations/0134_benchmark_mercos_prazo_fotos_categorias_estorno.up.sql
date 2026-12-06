-- 0134_benchmark_mercos_prazo_fotos_categorias_estorno (up) — Benchmark Mercos (Itens 1 a 4):
--   1. Item 1 (`valor_minimo_cents`): valor mínimo do pedido (em centavos, base sem ST/IPI) em `vendedor.prazo_pagamento`
--      (BIGINT NOT NULL DEFAULT 0, CHECK >= 0).
--   2. Item 2 (Fotos por hash): índice otimizado `(tenant_id, produto_id, ordem)` em `catalogo.produto_midia` para consulta
--      dos hashes SHA-256 (`hash_conteudo`, já criado na 0079 com CHECK hex 64) das fotos vivas antes de reenviar ao S3.
--   3. Item 3 (Restrição/Liberação de categorias por cliente):
--      - `core.cliente.restringir_categorias` (BOOLEAN NOT NULL DEFAULT FALSE — padrão = todas liberadas) + GRANT SELECT ao `macuxi_leitura`;
--      - `catalogo.cliente_categoria_liberada` (Regra 5 + RLS ativo/forçado + sync_ix + índice único vivo `(tenant_id, cliente_id, categoria_id)`).
--   4. Item 4 (Estorno reversível de faturamento no retorno do pedido):
--      - colunas aditivas de cancelamento/estorno em `vendedor.pedido_faturamento` (`cancelada_em`, `cancelamento_evento_id`,
--        `cancelamento_motivo`) + índice de NF ativa + `GRANT UPDATE` ao `macuxi_app` + `GRANT SELECT` ao `macuxi_leitura`;
--      - `integracao.pedido_faturamento_nota` (Regra 5 + RLS ativo/forçado, fora do sync) armazenando os itens faturados por NF
--        `(tenant_id, pedido_uuid, numero_nf, serie_nf)` com `cancelada_em` e `itens_json`, permitindo estorno reversível no Hub.
--
-- 100% aditiva e retrocompatível; compatível com DBaaS sem superusuário.
-- Caminho de volta: 0134_benchmark_mercos_prazo_fotos_categorias_estorno.down.sql.

-- =============================================================================================
-- 1. Item 1 — vendedor.prazo_pagamento: valor mínimo do pedido em centavos
-- =============================================================================================
alter table vendedor.prazo_pagamento add column if not exists valor_minimo_cents bigint not null default 0;
alter table vendedor.prazo_pagamento drop constraint if exists prazo_pagamento_valor_minimo_nao_negativo;
alter table vendedor.prazo_pagamento add constraint prazo_pagamento_valor_minimo_nao_negativo check (valor_minimo_cents >= 0);

-- =============================================================================================
-- 2. Item 2 — catalogo.produto_midia: índice para consulta rápida de hashes das fotos por produto
-- =============================================================================================
create index if not exists produto_midia_fotos_hash_ix on catalogo.produto_midia (tenant_id, produto_id, ordem) where tipo = 'foto' and deleted_at is null;

-- =============================================================================================
-- 3. Item 3 — core.cliente.restringir_categorias e catalogo.cliente_categoria_liberada
-- =============================================================================================
alter table core.cliente add column if not exists restringir_categorias boolean not null default false;
-- core.cliente tem grant por coluna para macuxi_leitura (0093): libera leitura da nova coluna
grant select (restringir_categorias) on core.cliente to macuxi_leitura;

create table catalogo.cliente_categoria_liberada (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references plataforma.tenant (id),
  cliente_id   uuid not null,
  categoria_id uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  external_id  text,
  constraint cliente_categoria_liberada_tenant_id_uk unique (tenant_id, id),
  constraint cliente_categoria_liberada_categoria_fk foreign key (tenant_id, categoria_id) references catalogo.catalogo_no (tenant_id, id)
);
create unique index cliente_categoria_liberada_uk on catalogo.cliente_categoria_liberada (tenant_id, cliente_id, categoria_id) where deleted_at is null;
create unique index cliente_categoria_liberada_external_uk on catalogo.cliente_categoria_liberada (tenant_id, external_id) where external_id is not null and deleted_at is null;
create index cliente_categoria_liberada_cliente_ix on catalogo.cliente_categoria_liberada (tenant_id, cliente_id) where deleted_at is null;
create index cliente_categoria_liberada_sync_ix on catalogo.cliente_categoria_liberada (tenant_id, updated_at, id);
create trigger cliente_categoria_liberada_updated_at before update on catalogo.cliente_categoria_liberada
  for each row execute function plataforma.definir_updated_at();
alter table catalogo.cliente_categoria_liberada enable row level security;
alter table catalogo.cliente_categoria_liberada force row level security;
create policy isolamento_tenant on catalogo.cliente_categoria_liberada for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on catalogo.cliente_categoria_liberada for all to macuxi_manutencao using (true) with check (true);
revoke all on catalogo.cliente_categoria_liberada from public;
grant select, insert, update on catalogo.cliente_categoria_liberada to macuxi_app;
grant select on catalogo.cliente_categoria_liberada to macuxi_leitura;
create policy leitura on catalogo.cliente_categoria_liberada for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- =============================================================================================
-- 4. Item 4 — Estorno reversível de faturamento (vendedor.pedido_faturamento + integracao.pedido_faturamento_nota)
-- =============================================================================================
alter table vendedor.pedido_faturamento add column if not exists cancelada_em timestamptz;
alter table vendedor.pedido_faturamento add column if not exists cancelamento_evento_id uuid;
alter table vendedor.pedido_faturamento add column if not exists cancelamento_motivo text;
alter table vendedor.pedido_faturamento drop constraint if exists pedido_faturamento_cancelamento_motivo_tamanho;
alter table vendedor.pedido_faturamento add constraint pedido_faturamento_cancelamento_motivo_tamanho check (cancelamento_motivo is null or char_length(btrim(cancelamento_motivo)) between 1 and 300);
alter table vendedor.pedido_faturamento drop constraint if exists pedido_faturamento_cancelamento_coerente;
alter table vendedor.pedido_faturamento add constraint pedido_faturamento_cancelamento_coerente check ((cancelada_em is null and cancelamento_evento_id is null and cancelamento_motivo is null) or cancelada_em is not null);
create index if not exists pedido_faturamento_nota_ativa_ix on vendedor.pedido_faturamento (tenant_id, pedido_id, nota_numero, nota_serie) where deleted_at is null and cancelada_em is null;
grant update on vendedor.pedido_faturamento to macuxi_app;
-- vendedor.pedido_faturamento tem grant por coluna para macuxi_leitura (0101, nota_chave_acesso fora): libera as 3 novas colunas
grant select (cancelada_em, cancelamento_evento_id, cancelamento_motivo) on vendedor.pedido_faturamento to macuxi_leitura;

create table integracao.pedido_faturamento_nota (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references plataforma.tenant (id),
  pedido_uuid         uuid not null,
  numero_nf           text not null,
  serie_nf            text not null default '',
  emitida_em          timestamptz,
  total_cents         bigint,
  itens_json          jsonb not null default '[]',
  faturada_em         timestamptz not null,
  cancelada_em        timestamptz,
  cancelamento_motivo text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  external_id         text,
  constraint pedido_faturamento_nota_tenant_id_uk unique (tenant_id, id),
  constraint pedido_faturamento_nota_numero_preenchido check (char_length(btrim(numero_nf)) between 1 and 60),
  constraint pedido_faturamento_nota_serie_tamanho check (char_length(serie_nf) <= 20),
  constraint pedido_faturamento_nota_total_nao_negativo check (total_cents is null or total_cents >= 0),
  constraint pedido_faturamento_nota_itens_lista check (jsonb_typeof(itens_json) = 'array'),
  constraint pedido_faturamento_nota_cancelamento_motivo_tamanho check (cancelamento_motivo is null or char_length(btrim(cancelamento_motivo)) between 1 and 300),
  constraint pedido_faturamento_nota_cancelamento_coerente check (cancelamento_motivo is null or cancelada_em is not null)
);
create unique index pedido_faturamento_nota_ativa_uk on integracao.pedido_faturamento_nota (tenant_id, pedido_uuid, numero_nf, serie_nf) where deleted_at is null and cancelada_em is null;
create unique index pedido_faturamento_nota_external_uk on integracao.pedido_faturamento_nota (tenant_id, external_id) where external_id is not null and deleted_at is null;
create index pedido_faturamento_nota_pedido_ix on integracao.pedido_faturamento_nota (tenant_id, pedido_uuid, faturada_em) where deleted_at is null;
create trigger pedido_faturamento_nota_updated_at before update on integracao.pedido_faturamento_nota
  for each row execute function plataforma.definir_updated_at();
alter table integracao.pedido_faturamento_nota enable row level security;
alter table integracao.pedido_faturamento_nota force row level security;
create policy isolamento_tenant on integracao.pedido_faturamento_nota for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.pedido_faturamento_nota for all to macuxi_manutencao using (true) with check (true);
revoke all on integracao.pedido_faturamento_nota from public;
grant select, insert, update on integracao.pedido_faturamento_nota to macuxi_app;
grant select on integracao.pedido_faturamento_nota to macuxi_leitura;
create policy leitura on integracao.pedido_faturamento_nota for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());
