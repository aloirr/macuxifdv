-- 0114_integracao_credencial_chave_cifrada (up) — chave de API guardada criptografada para a cópia no portal (T-0212, v1.0.44;
-- ADR 0080, RN-INT-23). Aditiva: 3 colunas nulas em integracao.credencial, sem default e sem backfill (as linhas antigas ficam
-- com as três nulas e não ganham cópia). A cifra é AES-256-GCM feita pela API (segredo MACUXI_HUB_CHAVE_CIFRA só no servidor,
-- nunca no banco): chave_cifrada = texto cifrado com a tag de 16 bytes no fim; chave_nonce = nonce de 12 bytes;
-- versao_cifra = versão do segredo que cifrou (rotação). O hash_chave continua o único caminho da autenticação.
-- Sem o segredo no servidor, a credencial é gerada sem cifra (as três nulas): o banco aceita.
-- Gatilho credencial_apagar_cifra: credencial revogada (revogada_em) ou apagada (deleted_at) fica sem cifra; não é recuperável.
-- Grants: os do macuxi_app na tabela (select, insert, update) cobrem as colunas novas; RLS isolamento_tenant da 0010 vale.
-- macuxi_leitura (0078, regra 8): chave_cifrada e chave_nonce ("chave" no nome) ficam fora do SELECT por coluna; recebe só
-- versao_cifra. A auditoria da cópia vai para plataforma.auditoria pela API (tx.auditar), sem tabela nova.
-- Dicionário: docs/banco/integracao.md ("0114"). Teste: db/testes/credencial-chave-cifrada.db.test.ts.
-- Volta: 0114_integracao_credencial_chave_cifrada.down.sql (apaga as cifras: as chaves ficam não copiáveis até "Gerar nova
-- chave"; a autenticação não muda).

alter table integracao.credencial add column if not exists chave_cifrada bytea;
alter table integracao.credencial add column if not exists chave_nonce bytea;
alter table integracao.credencial add column if not exists versao_cifra smallint;

-- as três nulas ou as três preenchidas
alter table integracao.credencial drop constraint if exists credencial_cifra_tudo_ou_nada;
alter table integracao.credencial
  add constraint credencial_cifra_tudo_ou_nada
  check ((chave_cifrada is null) = (chave_nonce is null) and (chave_nonce is null) = (versao_cifra is null));

-- nonce de 12 bytes, versão >= 1, cifra com ao menos 1 byte além da tag de 16 (teto folgado de 1024)
alter table integracao.credencial drop constraint if exists credencial_cifra_formato;
alter table integracao.credencial
  add constraint credencial_cifra_formato
  check (chave_cifrada is null
         or (octet_length(chave_cifrada) between 17 and 1024 and octet_length(chave_nonce) = 12 and versao_cifra >= 1));

-- revogada ou apagada = sem cifra (antes dos CHECKs; vale para insert e update)
create or replace function integracao.credencial_apagar_cifra() returns trigger
  language plpgsql
  set search_path = pg_catalog, pg_temp
  as $$
begin
  if new.revogada_em is not null or new.deleted_at is not null then
    new.chave_cifrada := null;
    new.chave_nonce := null;
    new.versao_cifra := null;
  end if;
  return new;
end
$$;
revoke all on function integracao.credencial_apagar_cifra() from public;

drop trigger if exists credencial_apagar_cifra on integracao.credencial;
create trigger credencial_apagar_cifra before insert or update on integracao.credencial
  for each row execute function integracao.credencial_apagar_cifra();

grant select (versao_cifra) on integracao.credencial to macuxi_leitura;
