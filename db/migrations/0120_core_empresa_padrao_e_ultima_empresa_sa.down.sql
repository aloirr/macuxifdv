-- 0120_core_empresa_padrao_e_ultima_empresa_sa (down) — desfaz a 0120 de forma idempotente.
-- Os valores gravados em empresa_padrao_id e ultima_empresa_id são descartados junto com as colunas;
-- o grant por coluna do macuxi_leitura sai automaticamente com a remoção de core.usuario.empresa_padrao_id.

drop index if exists plataforma.super_admin_ultima_empresa_ix;
alter table plataforma.super_admin drop constraint if exists super_admin_ultima_empresa_fk;
alter table plataforma.super_admin drop column if exists ultima_empresa_id;

drop index if exists core.usuario_empresa_padrao_ix;
alter table core.usuario drop constraint if exists usuario_empresa_padrao_fk;
alter table core.usuario drop column if exists empresa_padrao_id;
