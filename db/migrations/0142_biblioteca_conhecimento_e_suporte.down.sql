-- 0142_biblioteca_conhecimento_e_suporte.down.sql (T-0251)
DROP FUNCTION IF EXISTS plataforma.suporte_registrar_chamado(jsonb);
DROP FUNCTION IF EXISTS plataforma.biblioteca_pesquisar_manuais(text, boolean, integer);
DROP FUNCTION IF EXISTS plataforma.biblioteca_obter_manual(text, boolean);
DROP FUNCTION IF EXISTS plataforma.biblioteca_listar_manuais(boolean, text);
DROP FUNCTION IF EXISTS plataforma.biblioteca_autenticar_por_email(text);
DROP TABLE IF EXISTS plataforma.suporte_chamado;
DROP TABLE IF EXISTS plataforma.biblioteca_manual;
