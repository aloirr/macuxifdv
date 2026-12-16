/**
 * Funções SECURITY DEFINER do portal de plataforma, na forma do regprocedure. EXECUTE só ao macuxi_portal desde a 0038
 * (T-0091; nunca PUBLIC, o macuxi_app nem o macuxi_worker).
 *
 * FUNCOES_SA_0035: as 20 da 0035 (T-0087, ADR 0029; na 0035, EXECUTE ao macuxi_app). Valem até a 0038: a 0039 apaga 14
 * delas e reescreve as outras 6 (o down da 0039 as recria). Usadas pelos testes estáticos da 0035 e da 0038 e pelos bancos
 * efêmeros parados nessas versões.
 */
export const FUNCOES_SA_0035 = [
  'plataforma.sa_existe()',
  'plataforma.sa_criar_primeiro(text, text, text)',
  'plataforma.sa_para_login(text)',
  'plataforma.sa_por_id(uuid)',
  'plataforma.sa_registrar_falha(uuid)',
  'plataforma.sa_registrar_sucesso(uuid)',
  'plataforma.sa_gravar_totp_pendente(uuid, text)',
  'plataforma.sa_confirmar_totp(uuid, bigint, text[])',
  'plataforma.sa_marcar_passo(uuid, bigint)',
  'plataforma.sa_usar_recuperacao(uuid, text)',
  'plataforma.sa_regerar_recuperacao(uuid, text[])',
  'plataforma.sa_abrir_desafio(uuid, text)',
  'plataforma.sa_ver_desafio(text)',
  'plataforma.sa_abrir_sessao(text)',
  'plataforma.sa_sessao_valida(uuid)',
  'plataforma.sa_revogar(uuid)',
  'plataforma.sa_auditar(jsonb)',
  'plataforma.sa_listar_tenants(uuid)',
  'plataforma.sa_tenant_ativo(uuid, uuid)',
  'plataforma.sa_provisionar_tenant(uuid, jsonb)',
] as const;

/** As 14 da 0035 que a 0039 (T-0093, ADR 0031) apaga: convite, TOTP, recuperação, desafio e o login por conta. */
export const FUNCOES_SA_REMOVIDAS_0039 = [
  'plataforma.sa_existe()',
  'plataforma.sa_criar_primeiro(text, text, text)',
  'plataforma.sa_para_login(text)',
  'plataforma.sa_por_id(uuid)',
  'plataforma.sa_registrar_falha(uuid)',
  'plataforma.sa_registrar_sucesso(uuid)',
  'plataforma.sa_gravar_totp_pendente(uuid, text)',
  'plataforma.sa_confirmar_totp(uuid, bigint, text[])',
  'plataforma.sa_marcar_passo(uuid, bigint)',
  'plataforma.sa_usar_recuperacao(uuid, text)',
  'plataforma.sa_regerar_recuperacao(uuid, text[])',
  'plataforma.sa_abrir_desafio(uuid, text)',
  'plataforma.sa_ver_desafio(text)',
  'plataforma.sa_abrir_sessao(text)',
] as const;

/**
 * As 12 sa_* públicas da 0039 (T-0093, ADR 0031; a 0040 recria 4 com as mesmas assinaturas e a 0041 não mexe): login só com
 * e-mail e senha, bloqueio por chave do e-mail, sessão por empresa. EXECUTE só ao macuxi_portal. Contrato com o Core e a API:
 * R-20261107-150432-banco-dados. O banco migrado até o fim tem também as da 0042 (FUNCOES_SA_ATUAIS).
 */
export const FUNCOES_SA = [
  'plataforma.sa_tentativa_estado(text)',
  'plataforma.sa_tentativa_falha(text)',
  'plataforma.sa_tentativa_sucesso(text)',
  'plataforma.sa_contas_para_login(text)',
  'plataforma.sa_abrir_sessao_portal(jsonb)',
  'plataforma.sa_escolher_empresa(uuid, uuid)',
  'plataforma.sa_sessao_valida(uuid)',
  'plataforma.sa_revogar(uuid)',
  'plataforma.sa_auditar(jsonb)',
  'plataforma.sa_listar_tenants(uuid)',
  'plataforma.sa_tenant_ativo(uuid, uuid)',
  'plataforma.sa_provisionar_tenant(uuid, jsonb)',
] as const;

/**
 * As 2 sa_* da 0042 (T-0094, padrão de fábrica da T-0111; R-20261107-185546): o super-admin lista os admins da empresa e
 * redefine a senha de um deles (senha temporária de 72 h, e-mail na outbox). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0042 = [
  'plataforma.sa_admins_da_empresa(uuid, uuid)',
  'plataforma.sa_redefinir_senha_admin(uuid, uuid, uuid, text, text, uuid, bytea)',
] as const;

/**
 * As 2 sa_* da 0058 (T-0158, ADR 0043; R-20261110-114603-engenheiro-software): o super-admin lista os diagnósticos dos
 * aparelhos (filtros e keyset) e abre o detalhe (com a chave do print). EXECUTE só ao macuxi_portal; admin do cliente = 42501.
 */
export const FUNCOES_SA_0058 = ['plataforma.sa_listar_diagnosticos(uuid, jsonb)', 'plataforma.sa_diagnostico(uuid, uuid)'] as const;

/**
 * As 14 sa_* públicas do banco parado entre a 0042 e a 0057: as 12 da 0039/0040 (FUNCOES_SA) + as 2 da 0042. Use nas
 * conferências de bancos efêmeros migrados até uma versão dessa faixa (ex.: o up/down da 0042).
 */
export const FUNCOES_SA_ATE_0057 = [...FUNCOES_SA, ...FUNCOES_SA_0042] as const;

/** As 16 sa_* públicas do banco parado entre a 0058 e a 0069: as 14 até a 0057 (FUNCOES_SA_ATE_0057) + as 2 da 0058. */
export const FUNCOES_SA_ATE_0069 = [...FUNCOES_SA_ATE_0057, ...FUNCOES_SA_0058] as const;

/**
 * A sa_* da 0070 (ADR 0047; planos e licenças): o super-admin grava a assinatura da empresa criada pelo passo "Empresa com
 * plano" (apps/api/src/planos-portal.ts). EXECUTE só ao macuxi_portal; admin do cliente = 42501.
 */
export const FUNCOES_SA_0070 = ['plataforma.sa_gravar_assinatura(uuid, uuid, jsonb)'] as const;

/** As 17 sa_* públicas do banco parado na 0070 ou na 0071: as 16 até a 0069 (FUNCOES_SA_ATE_0069) + a da 0070. */
export const FUNCOES_SA_ATE_0071 = [...FUNCOES_SA_ATE_0069, ...FUNCOES_SA_0070] as const;

/**
 * As 8 sa_* da 0072 (ADR 0052; inativar, backup e excluir a empresa no portal): só super-admin (sessão inválida 28000, admin do
 * cliente 42501). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0072 = [
  'plataforma.sa_inativar_tenant(uuid, uuid, text)',
  'plataforma.sa_reativar_tenant(uuid, uuid)',
  'plataforma.sa_pedir_backup(uuid, uuid, uuid)',
  'plataforma.sa_listar_backups(uuid, uuid, uuid)',
  'plataforma.sa_pedir_exclusao(uuid, uuid, uuid, uuid, text)',
  'plataforma.sa_ler_exclusao(uuid, uuid)',
  'plataforma.sa_reautenticar(uuid)',
  'plataforma.sa_acoes_das_empresas(uuid)',
] as const;

/** As 25 sa_* públicas do banco parado na 0072: as 17 até a 0071 (FUNCOES_SA_ATE_0071) + as 8 da 0072. */
export const FUNCOES_SA_ATE_0072 = [...FUNCOES_SA_ATE_0071, ...FUNCOES_SA_0072] as const;

/**
 * As 2 sa_* da 0073 (rodapé legal, docs/design/telas/rodape-legal.md §3.2): o super-admin lê e grava os dados legais da Macuxi
 * (razão social, CNPJ e site). EXECUTE só ao macuxi_portal; admin do cliente = 42501. A leitura pública
 * (plataforma.dados_legais_publicos(), do macuxi_app) não é sa_* e fica em DADOS_LEGAIS_PUBLICOS.
 */
export const FUNCOES_SA_0073 = ['plataforma.sa_dados_legais(uuid)', 'plataforma.sa_gravar_dados_legais(uuid, jsonb)'] as const;
/** A leitura pública dos dados legais (0073): SECURITY DEFINER, sem sessão; EXECUTE só ao macuxi_app. */
export const DADOS_LEGAIS_PUBLICOS = 'plataforma.dados_legais_publicos()';

/**
 * Funções do worker da 0072 (ADR 0052): SECURITY DEFINER, EXECUTE só ao macuxi_worker (o tenant sai da linha do job).
 */
export const FUNCOES_WORKER_0072 = [
  'plataforma.tenant_esta_ativo(uuid)',
  'plataforma.pegar_backup()',
  'plataforma.tabelas_do_backup(uuid)',
  'plataforma.exportar_backup_pagina(uuid, text, jsonb, integer)',
  'plataforma.registrar_parte_backup(uuid, text, bigint, bigint, text)',
  'plataforma.fechar_backup(uuid, jsonb)',
  'plataforma.backups_vencidos(integer)',
  'plataforma.marcar_backup_apagado(uuid)',
  'plataforma.pegar_exclusao()',
  'plataforma.executar_exclusao(uuid)',
  'plataforma.fechar_exclusao(uuid, jsonb)',
] as const;

/**
 * As 27 sa_* públicas do banco até a 0080 (o main antes dos lotes da v1.0.14): as 25 até a 0072 (FUNCOES_SA_ATE_0072) + as 2
 * da 0073. As 0074 a 0080 não trazem sa_* nova (a 0077 recria a sa_sessao_valida com a mesma assinatura).
 */
export const FUNCOES_SA_ATE_0080 = [...FUNCOES_SA_ATE_0072, ...FUNCOES_SA_0073] as const;

/**
 * As 3 sa_* das frases da tela de carga (T-0181, migração plataforma_frase_carga): o super-admin lista, inclui e edita (texto
 * e/ou ativa) as frases. EXECUTE só ao macuxi_portal; admin do cliente = 42501. A leitura das ativas pelo app
 * (plataforma.frases_carga_ativas(), do macuxi_app) não é sa_*.
 */
export const FUNCOES_SA_CARGA = [
  'plataforma.sa_listar_frases_carga(uuid)',
  'plataforma.sa_incluir_frase_carga(uuid, uuid, text)',
  'plataforma.sa_editar_frase_carga(uuid, uuid, text, boolean)',
] as const;

/**
 * As 4 sa_* da logo do cliente (T-0182, migração plataforma_tenant_logo; desenho docs/desenho/T-0182-logo-cliente.md §1.2): ler a
 * marca da empresa (super-admin em qualquer uma; admin do cliente só na empresa atual da sessão) e gravar o nome fantasia, gravar
 * e remover a logo (SÓ super-admin; admin do cliente = 42501). EXECUTE só ao macuxi_portal. A interna que monta o jsonb fica em
 * MARCA_INTERNA_LOGO.
 */
export const FUNCOES_SA_LOGO = [
  'plataforma.sa_marca_da_empresa(uuid, uuid)',
  'plataforma.sa_gravar_nome_fantasia(uuid, uuid, text)',
  'plataforma.sa_gravar_logo(uuid, uuid, jsonb)',
  'plataforma.sa_remover_logo(uuid, uuid)',
] as const;
/** Interna da logo (SECURITY INVOKER, chamada de dentro das sa_* da marca): sem EXECUTE para ninguém além do dono. */
export const MARCA_INTERNA_LOGO = 'plataforma.marca_da_empresa_json(uuid)';

/**
 * As 3 sa_* dos planos (ADR 0047, migração plataforma_planos_troca_licencas; apps/api/src/planos-portal.ts): o catálogo
 * (super-admin e admin do cliente), a ficha da empresa (admin do cliente só a da sessão) e a troca de plano (só super-admin).
 * EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_PLANOS = [
  'plataforma.sa_listar_planos(uuid)',
  'plataforma.sa_assinatura_da_empresa(uuid, uuid)',
  'plataforma.sa_trocar_plano(uuid, uuid, jsonb)',
] as const;

/**
 * A sa_* que oculta a marca do Macuxi (item 15 do Campo v1.0.16, migração plataforma_tenant_ocultar_marca_macuxi; rota PUT
 * /v1/plataforma/empresas/:tenant_id/marca/ocultar-macuxi): SÓ super-admin (RN-CORE-33). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_OCULTAR_MARCA = ['plataforma.sa_gravar_ocultar_marca(uuid, uuid, boolean)'] as const;

/**
 * As 4 sa_* do zerar dados da empresa (0100, ADR 0068; RN-PLA-12; apps/api/src/empresa-zerar-portal.ts): pedir e ler a prévia
 * (contada pelo worker), pedir o zerar (com as entidades; nulo = a empresa inteira) e ler. Só super-admin (sessão inválida 28000,
 * admin do cliente 42501). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_ZERAR = [
  'plataforma.sa_pedir_previa_zerar(uuid, uuid, uuid, text[])',
  'plataforma.sa_ler_previa_zerar(uuid, uuid, uuid)',
  'plataforma.sa_pedir_zerar(uuid, uuid, uuid, text, text[])',
  'plataforma.sa_ler_zerar(uuid, uuid)',
] as const;

/** Funções do worker do zerar (0100, ADR 0068): SECURITY DEFINER, EXECUTE só ao macuxi_worker (o tenant sai da linha do job). */
export const FUNCOES_WORKER_ZERAR = [
  'plataforma.pegar_zerar()',
  'plataforma.executar_zerar(uuid)',
  'plataforma.fechar_zerar(uuid, text)',
  'plataforma.expurgar_zerar(integer)',
  'plataforma.pegar_previa_zerar()',
  'plataforma.executar_previa_zerar(uuid)',
] as const;

/**
 * As 4 sa_* da 0102 (v1.0.34, autorização R-20261124-191902): ler e gravar o cadastro da empresa (super-admin em qualquer empresa
 * ativa; admin do cliente só a da sessão), o "quem sou eu" do topo do portal e a troca da senha do super-admin (só super-admin).
 * EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0102 = [
  'plataforma.sa_quem_sou(uuid)',
  'plataforma.sa_dados_da_empresa(uuid, uuid)',
  'plataforma.sa_gravar_dados_da_empresa(uuid, uuid, jsonb)',
  'plataforma.sa_gravar_senha_super_admin(uuid, text, text)',
] as const;

/**
 * As 3 sa_* da 0103 (v1.0.35, item 3): a troca da senha do admin do cliente pela sessão do portal (conta da empresa atual da
 * sessão): ler o hash e o bloqueio, contar a falha da senha atual (core.usuario.tentativas_falhas/bloqueio_ate, RN-CORE-01) e
 * gravar a nova. Só admin do cliente com empresa escolhida (sessão inválida 28000; super-admin ou sem empresa 42501). EXECUTE só
 * ao macuxi_portal.
 */
export const FUNCOES_SA_0103 = [
  'plataforma.sa_reautenticar_admin(uuid)',
  'plataforma.sa_falha_senha_admin(uuid)',
  'plataforma.sa_gravar_senha_admin(uuid, text, text)',
] as const;

/**
 * A sa_* da 0113 (v1.0.44, T-0211, ADR 0079 D4; RN-CORE-82): marca o uso da sessão viva do portal (ultimo_uso_em = now(),
 * devolve o valor gravado; sessão inválida 28000). A sa_sessao_valida passa a ser só leitura, com a mesma assinatura. EXECUTE só
 * ao macuxi_portal.
 */
export const FUNCOES_SA_0113 = ['plataforma.sa_marcar_uso_portal(uuid)'] as const;

/**
 * As 4 sa_* dos comunicados do sino do BKO (0117, T-0217, ADR 0084; RN-CORE-93 a 96; apps/api/src/comunicados.ts): listar,
 * publicar (uma linha por empresa ativa ou só na escolhida, idempotente pelo publicacao_id), editar título, texto e link e retirar.
 * Só super-admin (sessão inválida 28000, admin do cliente 42501). EXECUTE só ao macuxi_portal. A interna que monta o jsonb fica em
 * INTERNA_COMUNICADO.
 */
export const FUNCOES_SA_COMUNICADO = [
  'plataforma.sa_listar_comunicados(uuid)',
  'plataforma.sa_publicar_comunicado(uuid, uuid, text, text, text, text, uuid)',
  'plataforma.sa_editar_comunicado(uuid, uuid, jsonb)',
  'plataforma.sa_remover_comunicado(uuid, uuid)',
] as const;
/** Interna dos comunicados (SECURITY INVOKER, chamada de dentro das sa_* acima): sem EXECUTE para ninguém além do dono. */
export const INTERNA_COMUNICADO = 'plataforma.comunicado_portal_json(uuid)';

/**
 * As 2 sa_* da 0121 (Paridade ERP ↔ FDV, PR1b): leitura e gravação segura de `plataforma.super_admin.ultima_empresa_id`
 * pela sessão do portal (`p_sid`). Só super-admin (sessão inválida 28000, admin do cliente 42501). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0121 = [
  'plataforma.sa_ultima_empresa_super_admin(uuid)',
  'plataforma.sa_definir_ultima_empresa(uuid, uuid)',
] as const;

/**
 * As 3 sa_* da 0122 (P1, Perfis da plataforma): leitura do perfil/matriz da sessão ativa, leitura das matrizes
 * de Administrador e Analista (só Master) e edição parcial da matriz com trava D3 (só Master). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0122 = [
  'plataforma.sa_perfil_da_sessao(uuid)',
  'plataforma.sa_perfis_ler(uuid)',
  'plataforma.sa_perfis_editar(uuid, text, jsonb)',
] as const;

/**
 * As 10 sa_* da 0128 (ADR 0090, Assistente IA multi-provedor e monitoramento LGPD). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0128 = [
  'plataforma.sa_ia_painel_config(uuid)',
  'plataforma.sa_ia_salvar_provedor(uuid, jsonb)',
  'plataforma.sa_ia_obter_provedor_cifra(uuid, text)',
  'plataforma.sa_ia_registrar_teste(uuid, text, boolean, integer, text)',
  'plataforma.sa_ia_revogar_chave(uuid, text)',
  'plataforma.sa_ia_salvar_travas(uuid, jsonb)',
  'plataforma.sa_ia_atualizar_empresa(uuid, uuid, jsonb)',
  'plataforma.sa_ia_atualizar_usuario_cota(uuid, uuid, uuid, integer, boolean)',
  'plataforma.sa_ia_monitoramento(uuid, text, uuid)',
  'plataforma.sa_ia_salvar_resumo_executivo(uuid, jsonb)',
] as const;

/**
 * As 5 sa_* da 0137 (T-0161, /config/usuarios no Superadmin): listar, criar, editar, alterar situação e redefinir senha
 * dos operadores da plataforma (Master, Administrador e Analista). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0137 = [
  'plataforma.sa_usuarios_listar(uuid)',
  'plataforma.sa_usuario_criar(uuid, text, text, text, text)',
  'plataforma.sa_usuario_editar(uuid, uuid, text, text, text)',
  'plataforma.sa_usuario_situacao(uuid, uuid, boolean)',
  'plataforma.sa_usuario_redefinir_senha(uuid, uuid, text)',
] as const;

/**
 * As 4 sa_* da 0140 (T-0250, subdomínio por empresa e Painel Unificado de Contas): EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0140 = [
  'plataforma.sa_conta_fdv_atualizar_acesso(uuid, text, boolean, text, text[])',
  'plataforma.sa_conta_obter_hash_por_email(uuid, text)',
  'plataforma.sa_contas_unificadas_listar(uuid)',
  'plataforma.sa_definir_subdominio_empresa(uuid, uuid, text)',
] as const;

/**
 * As 7 sa_* criadas pela 0149 (recuperação unificada, senha temporária de super_admin e sobrecargas de sa_usuario_criar/editar
 * com data_nascimento e email_recuperacao). EXECUTE só ao macuxi_portal.
 */
export const FUNCOES_SA_0149 = [
  'plataforma.sa_recuperacao_consultar(text)',
  'plataforma.sa_recuperacao_emitir_temporaria(uuid, text, timestamp with time zone, text)',
  'plataforma.sa_recuperacao_registrar_falha(uuid)',
  'plataforma.sa_super_admin_temporaria_para_login(text)',
  'plataforma.sa_consumir_temporaria_e_trocar_senha(uuid, text)',
  'plataforma.sa_usuario_criar(uuid, text, text, text, text, date, text)',
  'plataforma.sa_usuario_editar(uuid, uuid, text, text, text, date, text, boolean, boolean)',
] as const;

/**
 * As sa_* públicas do banco migrado até a ÚLTIMA (85 funções).
 * Use esta lista nas conferências pelo catálogo do banco migrado até o fim; a FUNCOES_SA continua sendo a do banco parado na 0039,
 * 0040 ou 0041.
 */
export const FUNCOES_SA_ATUAIS = [...FUNCOES_SA_ATE_0080, ...FUNCOES_SA_CARGA, ...FUNCOES_SA_LOGO, ...FUNCOES_SA_PLANOS, ...FUNCOES_SA_OCULTAR_MARCA, ...FUNCOES_SA_ZERAR, ...FUNCOES_SA_0102, ...FUNCOES_SA_0103, ...FUNCOES_SA_0113, ...FUNCOES_SA_COMUNICADO, ...FUNCOES_SA_0121, ...FUNCOES_SA_0122, ...FUNCOES_SA_0128, ...FUNCOES_SA_0137, ...FUNCOES_SA_0140, ...FUNCOES_SA_0149] as const;

/** Interna (SECURITY INVOKER, sem EXECUTE para ninguém além do dono), chamada de dentro das sa_*: assinatura da 0039. */
export const SA_INTERNA = 'plataforma.sa_registrar_auditoria(text, uuid, uuid, uuid, uuid, text, jsonb)';
/** A interna da 0035 (5 argumentos), que a 0039 troca pela SA_INTERNA. */
export const SA_INTERNA_0035 = 'plataforma.sa_registrar_auditoria(uuid, uuid, uuid, text, jsonb)';
/** Do deploy (0039): sem EXECUTE para app, worker ou portal; só a conexão de administração (dono) chama. */
export const CRIAR_SUPER_ADMIN = 'plataforma.criar_super_admin(jsonb)';
