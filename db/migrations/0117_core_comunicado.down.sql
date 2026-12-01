-- 0117_core_comunicado (down) — desfaz a 0117 (T-0217) e volta ao catálogo e às ACLs anteriores.
-- APAGA core.comunicado_leitura (os lidos) e core.comunicado (os comunicados de todas as empresas; reaplicar a 0117 não os
-- traz de volta). A auditoria (plataforma.auditoria_plataforma, sa.comunicado.*) FICA. Pré-condição: a API sem as rotas
-- /v1/core/notificacoes/bko e /v1/plataforma/comunicados (senão 42P01/42883) e 0118+ desfeitas. Idempotente.

drop function if exists plataforma.sa_remover_comunicado(uuid, uuid);
drop function if exists plataforma.sa_editar_comunicado(uuid, uuid, jsonb);
drop function if exists plataforma.sa_publicar_comunicado(uuid, uuid, text, text, text, text, uuid);
drop function if exists plataforma.sa_listar_comunicados(uuid);
drop function if exists plataforma.comunicado_portal_json(uuid);
-- as tabelas levam junto índices, gatilhos e políticas; a leitura antes (FK para core.comunicado)
drop table if exists core.comunicado_leitura;
drop table if exists core.comunicado;
