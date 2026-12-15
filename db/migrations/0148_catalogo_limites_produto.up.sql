-- 0148 — Amplia a aplicação no catálogo (RN-CAT-11) e as referências cruzadas (RN-CAT-09).
-- A ordem continua única por tenant e produto entre as referências ativas.
-- O retrato da aplicação no pedido mantém seu limite próprio (RN-VEN-19).
set local lock_timeout = '5s';

alter table catalogo.produto_conteudo
  drop constraint produto_conteudo_aplicacoes_tamanho,
  add constraint produto_conteudo_aplicacoes_tamanho check (aplicacoes is null or char_length(aplicacoes) <= 20000);

alter table catalogo.produto_referencia
  drop constraint produto_referencia_ordem_faixa,
  add constraint produto_referencia_ordem_faixa check (ordem between 1 and 32);

-- A 0075 já garante uma só referência viva por produto e compacto. A marca passa
-- a distinguir códigos iguais. Duas referências sem marca continuam equivalentes.
drop index catalogo.produto_referencia_produto_codigo_uk;
create unique index produto_referencia_produto_codigo_uk
  on catalogo.produto_referencia (tenant_id, produto_id, marca_id, codigo_compacto)
  nulls not distinct where deleted_at is null;

-- O pull antigo enviou referências sem marca como excluídas. Recoloca apenas as
-- vivas no delta, uma vez, sem trocar id ou conteúdo. Uma reentrega idêntica
-- preserva o updated_at e não corrigiria os aparelhos que já receberam a lápide.
update catalogo.produto_referencia
   set updated_at = now()
 where marca_id is null and deleted_at is null and updated_at < now()
   and not exists (select 1 from public.macuxi_migracao where versao = '0148');
