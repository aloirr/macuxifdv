-- 0129_fase1_credito_ncc_e_retorno_operacional (down) — desfaz integralmente a 0129

alter table vendedor.pedido
  drop constraint if exists pedido_itens_cortados_erp_array,
  drop constraint if exists pedido_criticas_erp_array,
  drop constraint if exists pedido_posicao_operacional_valida,
  drop column if exists itens_cortados_erp,
  drop column if exists criticas_erp,
  drop column if exists posicao_operacional;

alter table integracao.pedido_retorno
  drop constraint if exists pedido_retorno_itens_cortados_array,
  drop constraint if exists pedido_retorno_criticas_array,
  drop constraint if exists pedido_retorno_posicao_operacional_valida,
  drop column if exists itens_cortados,
  drop column if exists criticas,
  drop column if exists posicao_operacional;

alter table integracao.pedido_fila_erp
  drop constraint if exists pedido_fila_erp_itens_cortados_array,
  drop constraint if exists pedido_fila_erp_criticas_array,
  drop constraint if exists pedido_fila_erp_posicao_operacional_valida,
  drop column if exists itens_cortados,
  drop column if exists criticas,
  drop column if exists posicao_operacional;

alter table core.cliente_financeiro
  drop constraint if exists cliente_financeiro_credito_devolucao_nao_negativo,
  drop column if exists credito_devolucao_cents;
