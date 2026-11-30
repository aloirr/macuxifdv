-- 0114_integracao_credencial_chave_cifrada (down) — desfaz a 0114: tira o gatilho, a função, os 2 CHECKs e as 3 colunas de
-- integracao.credencial (as cifras gravadas se perdem: nenhuma chave fica copiável; hash_chave e a autenticação não mudam).
-- O SELECT do macuxi_leitura em versao_cifra sai com a coluna. Idempotente.
-- Pré-condição: a API (geração com cifra, rota de cópia e chave_copiavel do ConectorResumo) sem ler nem gravar as colunas
-- (senão 42703).

drop trigger if exists credencial_apagar_cifra on integracao.credencial;
drop function if exists integracao.credencial_apagar_cifra();
alter table integracao.credencial drop constraint if exists credencial_cifra_formato;
alter table integracao.credencial drop constraint if exists credencial_cifra_tudo_ou_nada;
alter table integracao.credencial drop column if exists versao_cifra;
alter table integracao.credencial drop column if exists chave_nonce;
alter table integracao.credencial drop column if exists chave_cifrada;
