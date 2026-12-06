-- 0131_fase2_nota_itens_similares_cif_impostos (down) — reverte 100% da migração 0131 (idempotente).

-- 4. T-0247 — core.filial
alter table core.filial drop constraint if exists filial_modalidade_frete_padrao_valida;
alter table core.filial drop constraint if exists filial_minimo_faturamento_nao_negativo;
alter table core.filial drop constraint if exists filial_minimo_cif_nao_negativo;
alter table core.filial drop column if exists modalidade_frete_padrao;
alter table core.filial drop column if exists minimo_faturamento_cents;
alter table core.filial drop column if exists minimo_cif_cents;

-- 3. T-0246 — vendedor.pedido e vendedor.pedido_item
alter table vendedor.pedido_item drop constraint if exists pedido_item_v_desconto_suframa_nao_negativo;
alter table vendedor.pedido_item drop column if exists v_desconto_suframa_cents;

alter table vendedor.pedido drop constraint if exists pedido_impostos_origem_valida;
alter table vendedor.pedido drop constraint if exists pedido_v_desconto_suframa_nao_negativo;
alter table vendedor.pedido drop column if exists impostos_origem;
alter table vendedor.pedido drop column if exists v_desconto_suframa_cents;

-- 2. T-0245 — catalogo.estoque_saldo e catalogo.produto_similar
alter table catalogo.estoque_saldo drop constraint if exists estoque_saldo_oc_quantidade_nao_negativa;
alter table catalogo.estoque_saldo drop constraint if exists estoque_saldo_oc_numero_tamanho;
alter table catalogo.estoque_saldo drop column if exists oc_quantidade_escala4;
alter table catalogo.estoque_saldo drop column if exists oc_numero;
alter table catalogo.estoque_saldo drop column if exists previsao_chegada_em;

drop table if exists catalogo.produto_similar;

-- 1. T-0244 — core.nota_fiscal_item
drop table if exists core.nota_fiscal_item;
