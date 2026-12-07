-- 0139_integracao_remover_catalogo_rest (down) — Restaura `'catalogo'` na constraint `erp_cursor_recurso_valido`.
-- Idempotente: recria o CHECK com os 14 recursos originais da 0123 (escopos limpos e cursores removidos não são recriados).

alter table integracao.erp_cursor drop constraint if exists erp_cursor_recurso_valido;
alter table integracao.erp_cursor
  add constraint erp_cursor_recurso_valido
  check (recurso in (
    'filiais', 'vendedores', 'catalogo', 'formas-pagamento', 'prazos-pagamento', 'produtos', 'precos',
    'estoque', 'clientes', 'enderecos', 'pedidos', 'pre-cadastros', 'titulos', 'notas-fiscais'
  ));
