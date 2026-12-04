-- 0121_sa_ultima_empresa_funcoes (down) — remove as funções sa_* da 0121 de forma idempotente.
drop function if exists plataforma.sa_definir_ultima_empresa(uuid, uuid);
drop function if exists plataforma.sa_ultima_empresa_super_admin(uuid);
