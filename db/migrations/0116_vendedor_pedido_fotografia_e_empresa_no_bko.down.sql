-- 0116_vendedor_pedido_fotografia_e_empresa_no_bko (down) — T-0214, ADR 0081.
-- Apaga as 2 funções da Empresa no BKO e as colunas de fotografia do pedido e da nota (índices e FKs saem com elas). PERDA
-- DOCUMENTADA: a fotografia dos pedidos e das notas (os relatórios voltam à hierarquia atual). Idempotente. Volte antes o código
-- que lê as colunas e chama as funções.

drop function if exists plataforma.gravar_dados_da_empresa_atual(jsonb);
drop function if exists plataforma.dados_da_empresa_atual();

drop index if exists core.nota_erp_supervisor_mes_ix;
drop index if exists core.nota_erp_gerente_mes_ix;
alter table core.nota_erp drop column if exists supervisor_id;
alter table core.nota_erp drop column if exists gerente_id;

drop index if exists vendedor.pedido_supervisor_ix;
drop index if exists vendedor.pedido_gerente_ix;
alter table vendedor.pedido drop column if exists supervisor_id;
alter table vendedor.pedido drop column if exists gerente_id;
