-- 0143_revogar_grants_portal_funcoes_nao_sa.up.sql (T-0251)
-- Garante estritamente a regra T-0091: `macuxi_portal` executa exclusivamente funções `plataforma.sa_*`.
-- As funções `plataforma.identidade_*` (0140) e `plataforma.biblioteca_*` / `plataforma.suporte_registrar_chamado` (0142)
-- são invocadas exclusivamente pelo pool da aplicação (`macuxi_app`, via `banco.semTenant`), nunca por `macuxi_portal`.
-- Dono: banco-dados.

REVOKE EXECUTE ON FUNCTION plataforma.identidade_consultar_por_email(text) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.identidade_liberar_acesso(uuid, text, text, text, text) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.identidade_listar_contas_hub() FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.identidade_sincronizar_local(text, text, boolean, text) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.identidade_tenant_por_subdominio(text) FROM macuxi_portal;

REVOKE EXECUTE ON FUNCTION plataforma.biblioteca_autenticar_por_email(text) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.biblioteca_listar_manuais(boolean, text) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.biblioteca_obter_manual(text, boolean) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.biblioteca_pesquisar_manuais(text, boolean, integer) FROM macuxi_portal;
REVOKE EXECUTE ON FUNCTION plataforma.suporte_registrar_chamado(jsonb) FROM macuxi_portal;
