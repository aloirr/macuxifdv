-- 0129_fase1_credito_ncc_e_retorno_operacional (up) — Fase 1 (T-0240 + T-0242):
--   1. T-0240: `core.cliente_financeiro.credito_devolucao_cents` (NCC — crédito de devolução separado do limite,
--      bigint NOT NULL DEFAULT 0, CHECK >= 0). `credito_disponivel_cents` já existe desde a 0006.
--   2. T-0242: estágios operacionais (`posicao_operacional`), críticas estruturadas (`criticas` / `criticas_erp`) e
--      cortes de itens (`itens_cortados` / `itens_cortados_erp`) em:
--      - `integracao.pedido_fila_erp`
--      - `integracao.pedido_retorno`
--      - `vendedor.pedido`
--      Todas as colunas são 100% aditivas (nullable / default 0), preservando retrocompatibilidade total com `v1`.
--
-- Compatível com DBaaS sem superusuário; idempotente (`add column if not exists`). RLS e grants na tabela permanecem intactos.
-- Caminho de volta: 0129_fase1_credito_ncc_e_retorno_operacional.down.sql.

-- =============================================================================================
-- 1. T-0240 — core.cliente_financeiro: crédito de devolução (NCC separado)
-- =============================================================================================
alter table core.cliente_financeiro add column if not exists credito_devolucao_cents bigint not null default 0;
alter table core.cliente_financeiro drop constraint if exists cliente_financeiro_credito_devolucao_nao_negativo;
alter table core.cliente_financeiro add constraint cliente_financeiro_credito_devolucao_nao_negativo check (credito_devolucao_cents >= 0);

-- =============================================================================================
-- 2. T-0242 — integracao.pedido_fila_erp e integracao.pedido_retorno
-- =============================================================================================
alter table integracao.pedido_fila_erp add column if not exists posicao_operacional text;
alter table integracao.pedido_fila_erp add column if not exists criticas jsonb;
alter table integracao.pedido_fila_erp add column if not exists itens_cortados jsonb;
alter table integracao.pedido_fila_erp drop constraint if exists pedido_fila_erp_posicao_operacional_valida;
alter table integracao.pedido_fila_erp add constraint pedido_fila_erp_posicao_operacional_valida check (
  posicao_operacional is null or posicao_operacional in ('pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'));
alter table integracao.pedido_fila_erp drop constraint if exists pedido_fila_erp_criticas_array;
alter table integracao.pedido_fila_erp add constraint pedido_fila_erp_criticas_array check (criticas is null or jsonb_typeof(criticas) = 'array');
alter table integracao.pedido_fila_erp drop constraint if exists pedido_fila_erp_itens_cortados_array;
alter table integracao.pedido_fila_erp add constraint pedido_fila_erp_itens_cortados_array check (itens_cortados is null or jsonb_typeof(itens_cortados) = 'array');

alter table integracao.pedido_retorno add column if not exists posicao_operacional text;
alter table integracao.pedido_retorno add column if not exists criticas jsonb;
alter table integracao.pedido_retorno add column if not exists itens_cortados jsonb;
alter table integracao.pedido_retorno drop constraint if exists pedido_retorno_posicao_operacional_valida;
alter table integracao.pedido_retorno add constraint pedido_retorno_posicao_operacional_valida check (
  posicao_operacional is null or posicao_operacional in ('pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'));
alter table integracao.pedido_retorno drop constraint if exists pedido_retorno_criticas_array;
alter table integracao.pedido_retorno add constraint pedido_retorno_criticas_array check (criticas is null or jsonb_typeof(criticas) = 'array');
alter table integracao.pedido_retorno drop constraint if exists pedido_retorno_itens_cortados_array;
alter table integracao.pedido_retorno add constraint pedido_retorno_itens_cortados_array check (itens_cortados is null or jsonb_typeof(itens_cortados) = 'array');

-- =============================================================================================
-- 3. T-0242 — vendedor.pedido: posição operacional, críticas e cortes do ERP
-- =============================================================================================
alter table vendedor.pedido add column if not exists posicao_operacional text;
alter table vendedor.pedido add column if not exists criticas_erp jsonb;
alter table vendedor.pedido add column if not exists itens_cortados_erp jsonb;
alter table vendedor.pedido drop constraint if exists pedido_posicao_operacional_valida;
alter table vendedor.pedido add constraint pedido_posicao_operacional_valida check (
  posicao_operacional is null or posicao_operacional in ('pendente', 'bloqueado_credito', 'bloqueado_comercial', 'liberado', 'em_separacao', 'faturado_parcial', 'faturado', 'cancelado'));
alter table vendedor.pedido drop constraint if exists pedido_criticas_erp_array;
alter table vendedor.pedido add constraint pedido_criticas_erp_array check (criticas_erp is null or jsonb_typeof(criticas_erp) = 'array');
alter table vendedor.pedido drop constraint if exists pedido_itens_cortados_erp_array;
alter table vendedor.pedido add constraint pedido_itens_cortados_erp_array check (itens_cortados_erp is null or jsonb_typeof(itens_cortados_erp) = 'array');
