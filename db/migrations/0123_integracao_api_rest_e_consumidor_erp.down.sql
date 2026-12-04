-- 0123_integracao_api_rest_e_consumidor_erp (down) — desfaz a 0123 de forma idempotente e volta ao catálogo da 0122.
-- Remove o índice delta em integracao.registro_atual, as 5 tabelas novas (filhas antes da mãe conexao_erp_rest), a função
-- do gatilho e as 2 colunas aditivas de integracao.credencial (escopos, nome). Não altera dados legados do Hub/Conectores.

drop index if exists integracao.registro_atual_delta_ix;

drop table if exists integracao.webhook_recebido;
drop table if exists integracao.erp_cursor;
drop trigger if exists conexao_erp_rest_apagar_cifra on integracao.conexao_erp_rest;
drop table if exists integracao.conexao_erp_rest;
drop function if exists integracao.conexao_erp_rest_apagar_cifra();
drop table if exists integracao.idempotencia_api;
drop table if exists integracao.empresa_modo;

alter table integracao.credencial drop constraint if exists credencial_nome_tamanho;
alter table integracao.credencial drop constraint if exists credencial_escopos_validos;
alter table integracao.credencial drop column if exists nome;
alter table integracao.credencial drop column if exists escopos;
