-- 0122_vendedor_pedido_composicao (down) — desfaz a 0122 (T-0224 item 9, desenho docs/desenho/T-0224.md D9.7) e volta à 0121.
-- APAGA os CHECKs pedido_composicao_fecha, pedido_composicao_nao_negativa e pedido_composicao_junta e as colunas
-- total_tabela_cheia_cents, desconto_total_cents e acrescimo_total_cents de vendedor.pedido. Perda: a tabela cheia exata dos
-- pedidos gravados depois da 0122; a lista volta a derivar a composição do próprio pedido (D9.8, Total igual, Vlr. tabela e
-- Financ. com possível diferença de centavos). Volte antes o código do Vendedor que lê ou grava as colunas (senão 42703).
-- Idempotente (if exists em tudo). Pré-condição: 0123+ desfeitas.

alter table vendedor.pedido drop constraint if exists pedido_composicao_fecha;
alter table vendedor.pedido drop constraint if exists pedido_composicao_nao_negativa;
alter table vendedor.pedido drop constraint if exists pedido_composicao_junta;
alter table vendedor.pedido drop column if exists acrescimo_total_cents;
alter table vendedor.pedido drop column if exists desconto_total_cents;
alter table vendedor.pedido drop column if exists total_tabela_cheia_cents;
