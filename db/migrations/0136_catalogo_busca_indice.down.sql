-- 0136_catalogo_busca_indice (down) — T-0119 (D-T0107b).

drop index if exists catalogo.produto_busca_sku_prefix_ix;
drop index if exists catalogo.produto_busca_fts_simple_gin_ix;
drop index if exists catalogo.estoque_saldo_positivo_ix;
