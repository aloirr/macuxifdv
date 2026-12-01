-- 0122_vendedor_pedido_composicao (up) — composição do total na lista de pedidos do BKO (T-0224 item 9, "P9 aprovado" pelo dono
-- do produto em 01/12/2026, ~06h45 de Manaus). Desenho: docs/desenho/T-0224.md D9.2 e D9.7. Dicionário: docs/banco/vendedor.md
-- ("0122"). Teste: db/testes/pedido-composicao.db.test.ts.
--
-- Migração ADITIVA: 3 colunas bigint nulas, sem default, e 3 CHECKs. Sem backfill: `add column` nulo sem default não reescreve
-- a tabela nem anda o updated_at (nenhum aparelho puxa de novo). NULL nas 3 = pedido anterior à 0122 (a API deriva, D9.8).
-- RLS, políticas, grants e índices de vendedor.pedido não mudam: as colunas herdam os da tabela; nenhum índice novo (a lista
-- não filtra nem ordena por elas). Fora do pull do app, das views do Conector e das funções sa_* (não muda o kit do Conector).
--
-- vendedor.pedido.total_tabela_cheia_cents  bigint null, >= 0   Vlr. tabela: Σ linhas da tabela cheia (com a faixa, RN-VEN-23)
--                                                                ANTES do % do prazo (RN-VEN-43/45), sem frete (RN-VEN-16)
-- vendedor.pedido.desconto_total_cents      bigint null, >= 0   Desc. R$: itens abaixo da tabela ajustada + desconto do pedido
-- vendedor.pedido.acrescimo_total_cents     bigint null, >= 0   Acrésc. R$: itens acima da tabela ajustada + acréscimo do pedido
-- CHECKs:
--   pedido_composicao_junta          as 3 nulas juntas ou preenchidas juntas;
--   pedido_composicao_nao_negativa   >= 0 nas 3;
--   pedido_composicao_fecha          preenchidas: total_tabela_cents − desconto_total_cents + acrescimo_total_cents = total_cents.
-- O Financ. R$ NÃO é gravado: é total_tabela_cents − total_tabela_cheia_cents (com sinal; % do prazo negativo = desconto
-- financeiro). Por isso o fechamento do desenho (Vlr. tabela + Financ. − Desc. + Acrésc. = Total) é, no banco, o CHECK acima; o
-- Vlr. tabela cheia só tem o >= 0.
-- Quem grava: a API do Vendedor no recebimento e no orçamento (receber.ts e orcamentos.ts, D9.6), com o total_cents, na mesma
-- instrução; o aparelho não manda (RN-VEN-02). Volume: o de hoje (pedidos por tenant). Consultas: a lista do BKO (D9.5).
--
-- Caminho de volta: 0122_vendedor_pedido_composicao.down.sql (apaga os 3 CHECKs e as 3 colunas; o pedido volta a derivar a
-- composição, D9.8). Volte antes o código do Vendedor que lê ou grava as colunas (senão 42703).

alter table vendedor.pedido add column if not exists total_tabela_cheia_cents bigint;
alter table vendedor.pedido add column if not exists desconto_total_cents bigint;
alter table vendedor.pedido add column if not exists acrescimo_total_cents bigint;

alter table vendedor.pedido drop constraint if exists pedido_composicao_junta;
alter table vendedor.pedido add constraint pedido_composicao_junta
  check (num_nulls(total_tabela_cheia_cents, desconto_total_cents, acrescimo_total_cents) in (0, 3));
alter table vendedor.pedido drop constraint if exists pedido_composicao_nao_negativa;
alter table vendedor.pedido add constraint pedido_composicao_nao_negativa
  check (total_tabela_cheia_cents >= 0 and desconto_total_cents >= 0 and acrescimo_total_cents >= 0);
alter table vendedor.pedido drop constraint if exists pedido_composicao_fecha;
alter table vendedor.pedido add constraint pedido_composicao_fecha
  check (total_tabela_cents - desconto_total_cents + acrescimo_total_cents = total_cents);
