-- 0122_plataforma_perfis (down) — remove funções, tabela e coluna perfil_plataforma da 0122 de forma idempotente.
drop function if exists plataforma.sa_perfis_editar(uuid, text, jsonb);
drop function if exists plataforma.sa_perfis_ler(uuid);
drop function if exists plataforma.sa_perfil_da_sessao(uuid);
drop table if exists plataforma.super_admin_perfil_permissao;
alter table plataforma.super_admin drop constraint if exists super_admin_perfil_plataforma_ck;
alter table plataforma.super_admin drop column if exists perfil_plataforma;
