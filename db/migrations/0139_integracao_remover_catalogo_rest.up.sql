-- 0139_integracao_remover_catalogo_rest (up) — Remoção do recurso REST `catalogo` (árvore embutida em `produtos`):
--   1. integracao.credencial — remove qualquer escopo `catalogo:*` de `escopos`, mantendo a ordem dos demais;
--      se o array resultante ficar vazio, aplica fallback `array['produtos:ler']::text[]` para respeitar
--      `credencial_escopos_validos` (`cardinality(escopos) >= 1`). Credenciais legadas com `integracao.v1` ficam intactas.
--   2. integracao.erp_cursor — remove linhas de cursor com `recurso = 'catalogo'` e recria a constraint
--      `erp_cursor_recurso_valido` com os 13 recursos ativos (sem `'catalogo'`).
--   3. As tabelas `catalogo.catalogo_no` e `catalogo.produto_no` NÃO são alteradas — seguem no banco para navegação
--      do App Campo, App Gestão e BKO.
--
-- Idempotente: reexecutar após já aplicada não altera linhas e recria a constraint com a mesma definição.
-- Caminho de volta: 0139_integracao_remover_catalogo_rest.down.sql (restaura `'catalogo'` em `erp_cursor_recurso_valido`).

-- =============================================================================================
-- 1. integracao.credencial — limpar escopos `catalogo:*` (fallback `produtos:ler` se esvaziar)
-- =============================================================================================
update integracao.credencial c
   set escopos = coalesce(
         nullif(
           array(
             select e
               from unnest(c.escopos) with ordinality as u(e, ord)
              where e not like 'catalogo:%'
              order by ord
           ),
           '{}'::text[]
         ),
         array['produtos:ler']::text[]
       )
 where exists (
   select 1
     from unnest(c.escopos) as e
    where e like 'catalogo:%'
 );

-- =============================================================================================
-- 2. integracao.erp_cursor — remover cursores de `'catalogo'` e atualizar CHECK de recursos
-- =============================================================================================
delete from integracao.erp_cursor
 where recurso = 'catalogo';

alter table integracao.erp_cursor drop constraint if exists erp_cursor_recurso_valido;
alter table integracao.erp_cursor
  add constraint erp_cursor_recurso_valido
  check (recurso in (
    'filiais', 'vendedores', 'formas-pagamento', 'prazos-pagamento', 'produtos', 'precos',
    'estoque', 'clientes', 'enderecos', 'pedidos', 'pre-cadastros', 'titulos', 'notas-fiscais'
  ));
