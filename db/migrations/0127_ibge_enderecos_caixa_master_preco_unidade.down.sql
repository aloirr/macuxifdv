-- 0127_ibge_enderecos_caixa_master_preco_unidade (down) — desfaz a 0127 (apaga tabelas IBGE e colunas novas).

-- 4. catalogo.tabela_preco_item: volta unidade anulável com regex original
drop index if exists catalogo.tabela_preco_item_filial_vigencia_uk;
alter table catalogo.tabela_preco_item drop constraint if exists tabela_preco_item_unidade_formato;
alter table catalogo.tabela_preco_item alter column unidade drop not null;
alter table catalogo.tabela_preco_item alter column unidade drop default;
alter table catalogo.tabela_preco_item add constraint tabela_preco_item_unidade_formato check (unidade is null or unidade ~ '^[A-Z0-9]{1,6}$');
create unique index tabela_preco_item_filial_vigencia_uk on catalogo.tabela_preco_item
  (tenant_id, tabela_preco_id, filial_id, produto_id, unidade, vigencia_inicio) nulls not distinct where deleted_at is null;

-- 3. core.produto: remove colunas de Caixa Master
alter table core.produto drop constraint if exists produto_caixa_master_ean_com_unidade;
alter table core.produto drop constraint if exists produto_caixa_master_ean_formato;
alter table core.produto drop constraint if exists produto_caixa_master_par;
alter table core.produto drop constraint if exists produto_caixa_master_quantidade_positiva;
alter table core.produto drop constraint if exists produto_caixa_master_unidade_formato;
alter table core.produto drop column if exists caixa_master_ean;
alter table core.produto drop column if exists caixa_master_quantidade;
alter table core.produto drop column if exists caixa_master_unidade;

-- 2. core.cliente e core.cliente_endereco: remove colunas IBGE e índice único por tipo
alter table core.cliente drop constraint if exists cliente_codigo_uf_coerente;
alter table core.cliente drop constraint if exists cliente_codigo_municipio_formato;
alter table core.cliente drop constraint if exists cliente_codigo_uf_formato;
alter table core.cliente drop column if exists codigo_municipio;
alter table core.cliente drop column if exists codigo_uf;

drop index if exists core.cliente_endereco_tipo_uk;
alter table core.cliente_endereco drop constraint if exists cliente_endereco_codigo_uf_coerente;
alter table core.cliente_endereco drop constraint if exists cliente_endereco_codigo_municipio_formato;
alter table core.cliente_endereco drop constraint if exists cliente_endereco_codigo_uf_formato;
alter table core.cliente_endereco drop column if exists codigo_municipio;
alter table core.cliente_endereco drop column if exists codigo_uf;

-- 1. Tabelas IBGE (em ordem reversa de FK)
drop table if exists core.bairro_ibge;
drop table if exists core.municipio_ibge;
drop table if exists core.uf_ibge;
