-- A validação do CHECK pelo PostgreSQL cobre todas as empresas, inclusive linhas
-- excluídas. Se qualquer restrição falhar, o migrador reverte a transação inteira.
set local lock_timeout = '5s';

do $$
begin
  alter table catalogo.produto_conteudo
    drop constraint produto_conteudo_aplicacoes_tamanho,
    add constraint produto_conteudo_aplicacoes_tamanho check (aplicacoes is null or char_length(aplicacoes) <= 2000);

  alter table catalogo.produto_referencia
    drop constraint produto_referencia_ordem_faixa,
    add constraint produto_referencia_ordem_faixa check (ordem between 1 and 3);

  -- A própria criação valida a chave da 0075 sob a trava da tabela, sem eleger uma marca nem apagar dados.
  drop index catalogo.produto_referencia_produto_codigo_uk;
  create unique index produto_referencia_produto_codigo_uk
    on catalogo.produto_referencia (tenant_id, produto_id, codigo_compacto) where deleted_at is null;
exception
  when check_violation then
    raise exception 'Reversão da 0148 bloqueada. Revise aplicações acima de 2.000 caracteres e referências com ordem acima de 3, inclusive nas linhas excluídas. Mantenha a 0148 enquanto houver dados incompatíveis.'
      using errcode = '23514';
  when unique_violation then
    raise exception 'Reversão da 0148 bloqueada. Há referências ativas de marcas distintas com o mesmo código compacto no mesmo produto. Mantenha a 0148 até revisar essas referências, inclusive as sem marca.'
      using errcode = '23505';
end $$;
