-- 0120_core_empresa_padrao_e_ultima_empresa_sa (up) — Paridade ERP ↔ FDV (PR1):
--   1. core.usuario.empresa_padrao_id: empresa padrão do usuário ao entrar (nullable, FK -> plataforma.tenant(id) ON DELETE SET NULL),
--      índice parcial quando preenchida e SELECT por coluna ao macuxi_leitura (0078: core.usuario tem SELECT por coluna).
--   2. plataforma.super_admin.ultima_empresa_id: última empresa acessada pelo super-admin (nullable, FK -> plataforma.tenant(id)
--      ON DELETE SET NULL) e índice parcial quando preenchida.
--
-- Migração 100% ADITIVA e idempotente (IF NOT EXISTS), sem reescrita destrutiva de tabelas.
-- Exclusão de empresa (plataforma.excluir_tenant): ON DELETE SET NULL limpa as referências sem violar FK (23503).
-- Espelho Drizzle: modules/core/db/nuvem.ts (usuario) e db/esquema/plataforma.ts (superAdmin).
-- Caminho de volta: 0120_core_empresa_padrao_e_ultima_empresa_sa.down.sql.

alter table core.usuario add column if not exists empresa_padrao_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'core.usuario'::regclass and conname = 'usuario_empresa_padrao_fk'
  ) then
    alter table core.usuario
      add constraint usuario_empresa_padrao_fk
      foreign key (empresa_padrao_id) references plataforma.tenant (id) on delete set null;
  end if;
end
$$;

create index if not exists usuario_empresa_padrao_ix
  on core.usuario (empresa_padrao_id)
  where empresa_padrao_id is not null;

grant select (empresa_padrao_id) on core.usuario to macuxi_leitura;

alter table plataforma.super_admin add column if not exists ultima_empresa_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'plataforma.super_admin'::regclass and conname = 'super_admin_ultima_empresa_fk'
  ) then
    alter table plataforma.super_admin
      add constraint super_admin_ultima_empresa_fk
      foreign key (ultima_empresa_id) references plataforma.tenant (id) on delete set null;
  end if;
end
$$;

create index if not exists super_admin_ultima_empresa_ix
  on plataforma.super_admin (ultima_empresa_id)
  where ultima_empresa_id is not null;
