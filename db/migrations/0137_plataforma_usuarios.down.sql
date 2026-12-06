-- 0137_plataforma_usuarios (down) — T-0161.

drop function if exists plataforma.sa_usuario_redefinir_senha(uuid, uuid, text);
drop function if exists plataforma.sa_usuario_situacao(uuid, uuid, boolean);
drop function if exists plataforma.sa_usuario_editar(uuid, uuid, text, text, text);
drop function if exists plataforma.sa_usuario_criar(uuid, text, text, text, text);
drop function if exists plataforma.sa_usuarios_listar(uuid);
