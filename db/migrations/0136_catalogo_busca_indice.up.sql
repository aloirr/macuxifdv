-- 0136_catalogo_busca_indice (up) — T-0119 (D-T0107b):
-- Índices para manter GET /v1/catalogo/busca < 300 ms (p95) com 20 mil SKUs,
-- sem exigir CREATE EXTENSION nem superusuário no DBaaS:
--   1. Índice parcial de saldo positivo em catalogo.estoque_saldo para corte de candidatos;
--   2. Índice GIN to_tsvector('simple', ...) e índice B-tree text_pattern_ops em catalogo.produto_busca.
-- Caminho de volta: 0136_catalogo_busca_indice.down.sql.

create index if not exists estoque_saldo_positivo_ix
  on catalogo.estoque_saldo (tenant_id, produto_id, deposito_id)
  where deleted_at is null and quantidade > 0;

create index if not exists produto_busca_fts_simple_gin_ix
  on catalogo.produto_busca
  using gin (to_tsvector('simple', coalesce(nome, '') || ' ' || coalesce(marca, '') || ' ' || coalesce(categoria, '') || ' ' || coalesce(atributos, '') || ' ' || coalesce(aplicacao, '')))
  where deleted_at is null and ativo;

create index if not exists produto_busca_sku_prefix_ix
  on catalogo.produto_busca (tenant_id, lower(sku) text_pattern_ops)
  where deleted_at is null and ativo and sku is not null;
