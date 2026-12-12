-- 0145 — A chave da NF-e admite CNPJ alfanumérico nas posições 7 a 18 (NT 2025.001).
-- As demais posições continuam numéricas. Nenhuma chave já gravada nem privilégio é alterado.

alter table vendedor.pedido_faturamento
  drop constraint if exists pedido_faturamento_chave_acesso_formato,
  add constraint pedido_faturamento_chave_acesso_formato
  check (nota_chave_acesso is null or nota_chave_acesso ~ '^[0-9]{6}[A-Z0-9]{12}[0-9]{26}$');
