-- 0128_plataforma_assistente_ia (down) — desfaz integralmente a 0128
drop function if exists plataforma.ia_status_usuario(uuid);
drop function if exists plataforma.ia_contexto_execucao(uuid);
drop function if exists plataforma.sa_ia_salvar_resumo_executivo(uuid, jsonb);
drop function if exists plataforma.sa_ia_monitoramento(uuid, text, uuid);
drop function if exists plataforma.sa_ia_atualizar_usuario_cota(uuid, uuid, uuid, integer, boolean);
drop function if exists plataforma.sa_ia_atualizar_empresa(uuid, uuid, jsonb);
drop function if exists plataforma.sa_ia_salvar_travas(uuid, jsonb);
drop function if exists plataforma.sa_ia_revogar_chave(uuid, text);
drop function if exists plataforma.sa_ia_registrar_teste(uuid, text, boolean, integer, text);
drop function if exists plataforma.sa_ia_obter_provedor_cifra(uuid, text);
drop function if exists plataforma.sa_ia_salvar_provedor(uuid, jsonb);
drop function if exists plataforma.sa_ia_painel_config(uuid);

drop table if exists plataforma.ia_resumo_executivo;
drop table if exists plataforma.ia_telemetria_execucao;
drop table if exists plataforma.ia_usuario_cota;
drop table if exists plataforma.ia_empresa_config;
drop table if exists plataforma.ia_trava_global;
drop table if exists plataforma.ia_provedor_config;
drop function if exists plataforma.ia_limpar_cifra_ao_revogar();
