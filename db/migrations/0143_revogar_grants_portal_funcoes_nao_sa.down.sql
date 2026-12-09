-- 0143_revogar_grants_portal_funcoes_nao_sa.down.sql (T-0251)
-- Reverte a revogação de EXECUTE em macuxi_portal das funções 0140 e 0142.

GRANT EXECUTE ON FUNCTION plataforma.identidade_consultar_por_email(text) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.identidade_liberar_acesso(uuid, text, text, text, text) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.identidade_listar_contas_hub() TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.identidade_sincronizar_local(text, text, boolean, text) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.identidade_tenant_por_subdominio(text) TO macuxi_portal;

GRANT EXECUTE ON FUNCTION plataforma.biblioteca_autenticar_por_email(text) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_listar_manuais(boolean, text) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_obter_manual(text, boolean) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.biblioteca_pesquisar_manuais(text, boolean, integer) TO macuxi_portal;
GRANT EXECUTE ON FUNCTION plataforma.suporte_registrar_chamado(jsonb) TO macuxi_portal;
