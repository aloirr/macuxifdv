-- 0145 — Restaura o formato numérico para as gravações seguintes e preserva chaves alfanuméricas já gravadas.
-- O CHECK só volta a ser validado sobre todas as linhas se as chaves existentes já forem compatíveis.
-- Com chaves alfanuméricas históricas, a leitura continua disponível, mas o CHECK numérico também impede atualizações
-- nessas linhas, inclusive estornos. Reaplique a 0145 para operar essas notas.

alter table vendedor.pedido_faturamento
  drop constraint if exists pedido_faturamento_chave_acesso_formato,
  add constraint pedido_faturamento_chave_acesso_formato
  check (nota_chave_acesso is null or nota_chave_acesso ~ '^[0-9]{44}$') not valid;

do $$
begin
  if not exists (select 1 from vendedor.pedido_faturamento where nota_chave_acesso !~ '^[0-9]{44}$') then
    alter table vendedor.pedido_faturamento validate constraint pedido_faturamento_chave_acesso_formato;
  end if;
end $$;
