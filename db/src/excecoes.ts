/**
 * Exceções declaradas à regra 5 do CLAUDE.md (toda tabela com tenant_id e RLS).
 * Os testes de conformidade (db/testes e tests/integracao/banco) leem esta lista.
 */
export const TABELAS_SEM_TENANT_ID = {
  /** O próprio id é o tenant; RLS por `id = plataforma.tenant_atual()`. */
  'plataforma.tenant': 'id é o tenant (RLS por id)',
  /** Controle do executor de migrações; sem RLS e sem acesso do papel de aplicação. */
  'public.macuxi_migracao': 'controle de migrações (sem acesso do macuxi_app)',
  /**
   * Super-admin de plataforma (0035, T-0087, ADR 0029): identidade FORA dos tenants. Sem tenant_id, sem política e sem grant
   * para o macuxi_app; acesso só pelas funções SECURITY DEFINER plataforma.sa_* (ver TABELAS_SO_POR_FUNCAO).
   */
  'plataforma.super_admin': 'super-admin de plataforma, fora dos tenants (ADR 0029); só por função',
  'plataforma.super_admin_desafio': 'desafio da 2ª etapa do login do super-admin (ADR 0029); só por função',
  'plataforma.super_admin_sessao': 'sessão do super-admin (ADR 0029); só por função',
  /** tenant_alvo_id (nulo fora de tenant, sem FK) no lugar de tenant_id: sobrevive à plataforma.excluir_tenant. */
  'plataforma.auditoria_plataforma': 'auditoria append-only do super-admin, sobrevive à exclusão do tenant (ADR 0029); só por função',
  /** Portal só com e-mail e senha (0039, T-0093, ADR 0031): fora dos tenants, só pelas funções plataforma.sa_*. */
  'plataforma.portal_tentativa': 'bloqueio do login do portal por chave HMAC do e-mail (ADR 0031); só por função',
  'plataforma.portal_sessao': 'sessão do portal, super-admin ou admin do cliente (ADR 0031); só por função',
  /** tenant_alvo_id (sem FK) no lugar de tenant_id, como na auditoria_plataforma: não é tabela de tenant. */
  'plataforma.portal_sessao_empresa': 'empresas conferidas no login do portal (ADR 0031); só por função',
  /**
   * Catálogo de planos (0070, ADR 0047 §1): dado da PLATAFORMA, igual para todos os tenants; gravado só pelas funções do dono.
   * Desde a 0086 o macuxi_app LÊ só a linha do plano da assinatura viva do próprio tenant (política isolamento_tenant pelo id).
   */
  'plataforma.plano': 'catálogo de planos da plataforma, fora dos tenants (ADR 0047); o app lê só o plano do próprio tenant (0086)',
  /**
   * Ações da empresa (0072, ADR 0052): empresa_id SEM FK no lugar de tenant_id, de propósito, como a auditoria_plataforma: o
   * backup, a exclusão e o registro da empresa excluída sobrevivem à plataforma.excluir_tenant. Só pelas funções sa_* e do worker.
   */
  'plataforma.backup_empresa': 'backup da empresa, sobrevive à exclusão do tenant (ADR 0052); só por função',
  'plataforma.backup_empresa_parte': 'partes confirmadas do backup da empresa (ADR 0052); só por função',
  'plataforma.exclusao_empresa': 'job da exclusão da empresa, sobrevive à exclusão do tenant (ADR 0052); só por função',
  'plataforma.empresa_excluida': 'registro da empresa excluída, código nunca reaproveitado (ADR 0052, RN-PLA-10); só por função',
  /** Dados legais da Macuxi (0073, rodapé legal): dado da PLATAFORMA, uma linha só; só pelas funções plataforma.sa_* e dados_legais_publicos. */
  'plataforma.dados_legais': 'razão social, CNPJ e site da Macuxi, fora dos tenants (rodape-legal.md §3.2); só por função',
  /** Frases da tela de carga (0081, T-0181): cadastro GLOBAL do super-admin, vale para todas as empresas; só por função. */
  'plataforma.frase_carga': 'frases da tela de carga, globais (T-0181); portal pelas sa_*_frase_carga, app pela frases_carga_ativas()',
  /** Zerar dados da empresa (0100, ADR 0068): empresa_id SEM FK no lugar de tenant_id, como as da 0072 (sobrevivem à excluir_tenant). */
  'plataforma.zerar_empresa': 'job do zerar dados da empresa, sobrevive à exclusão do tenant (ADR 0068); só por função',
  'plataforma.limpeza_copia': 'cópia das linhas que a limpeza muda, por lote (ADR 0068; a public.macuxi_limpeza_backup do #675); só por função',
  'plataforma.zerar_previa': 'prévia do zerar dados da empresa, contada pelo worker, vale 1 hora (ADR 0068); só por função',
  /** Modelos de perfil (0105, ADR 0073 §2.3): cópia do SDK, igual para todos os tenants; o macuxi_app só lê as linhas vivas. */
  'plataforma.modelo_permissao': 'os 7 modelos de perfil por versão do catálogo, cópia do SDK (ADR 0073); o app só lê',
  /** Perfis da plataforma (0122, P1): matriz dos perfis Administrador e Analista do portal; fora dos tenants, só por função sa_*. */
  'plataforma.super_admin_perfil_permissao': 'matriz de permissões dos perfis da plataforma (0122, P1), fora dos tenants; só por função',
  /** Tabelas oficiais IBGE (0127, Frente B): referência nacional somente leitura para macuxi_app. */
  'core.uf_ibge': '27 UFs oficiais IBGE, referência nacional compartilhada; o app só lê (0127)',
  'core.municipio_ibge': 'municípios oficiais IBGE, referência nacional compartilhada; o app só lê (0127)',
  'core.bairro_ibge': 'bairros oficiais IBGE (Censo), referência nacional compartilhada; o app só lê (0127)',
  /** Assistente IA (0128, ADR 0090): cofre cifrado dos provedores, travas globais e resumos executivos; fora dos tenants, só por função. */
  'plataforma.ia_provedor_config': 'cofre cifrado dos provedores IA (0128, ADR 0090), fora dos tenants; só por função',
  'plataforma.ia_trava_global': 'travas financeiras globais do Assistente IA (0128, ADR 0090), fora dos tenants; só por função',
  'plataforma.ia_resumo_executivo': 'resumos executivos anônimos do Assistente IA (0128, ADR 0090), fora dos tenants; só por função',
  /** Biblioteca de Conhecimento e Suporte Técnico (0142, T-0251): catálogo global de manuais e protocolos de suporte; só por função. */
  'plataforma.biblioteca_manual': 'catálogo global da Biblioteca de Conhecimento (0142, T-0251), fora dos tenants; só por função SECURITY DEFINER (RN-BIB-02)',
  'plataforma.suporte_chamado': 'registro de protocolos de chamados de Suporte Técnico (0142, T-0251), fora dos tenants; só por função SECURITY DEFINER',
} as const;

/**
 * Tabelas com RLS ligado e FORÇADO e SEM política nem grant para o macuxi_app e o macuxi_worker (0035, ADR 0029; 0039, ADR 0031): a
 * aplicação lê 0 linhas (42501 direto, sem grant) e só chega aos dados pelas funções SECURITY DEFINER revisadas. Têm só a
 * política manutencao (0031). Os testes de conformidade aceitam "sem política para o macuxi_app" SÓ nestas.
 */
export const TABELAS_SO_POR_FUNCAO = [
  'plataforma.super_admin',
  'plataforma.super_admin_desafio',
  'plataforma.super_admin_sessao',
  'plataforma.auditoria_plataforma',
  /** 0039 (T-0093, ADR 0031): bloqueio por chave do e-mail e sessão do portal por empresa. */
  'plataforma.portal_tentativa',
  'plataforma.portal_sessao',
  'plataforma.portal_sessao_empresa',
  /** 0072 (ADR 0052): backup, exclusão e empresa excluída; lidos e gravados só pelas sa_* do portal e pelas funções do worker. */
  'plataforma.backup_empresa',
  'plataforma.backup_empresa_parte',
  'plataforma.exclusao_empresa',
  'plataforma.empresa_excluida',
  /** 0073 (rodapé legal): lida pela dados_legais_publicos (app) e pelas sa_* do portal; gravada só pela sa_gravar_dados_legais. */
  'plataforma.dados_legais',
  /** 0081 (T-0181): frases da tela de carga; o app lê pela plataforma.frases_carga_ativas(), o portal pelas sa_*_frase_carga. */
  'plataforma.frase_carga',
  /** 0100 (ADR 0068): zerar dados da empresa, a prévia e a cópia da limpeza; só pelas sa_* do zerar, pelo worker e pelo dono (workflow). */
  'plataforma.zerar_empresa',
  'plataforma.limpeza_copia',
  'plataforma.zerar_previa',
  /** 0122 (P1): matriz de permissões dos perfis da plataforma; lida e editada só pelas sa_perfil* do portal. */
  'plataforma.super_admin_perfil_permissao',
  /** 0128 (ADR 0090): cofre cifrado dos provedores IA, travas globais e resumos executivos; acesso só por funções SECURITY DEFINER. */
  'plataforma.ia_provedor_config',
  'plataforma.ia_trava_global',
  'plataforma.ia_resumo_executivo',
  /** 0142 (T-0251): Biblioteca de Conhecimento e Suporte Técnico; acesso exclusivo via funções SECURITY DEFINER. */
  'plataforma.biblioteca_manual',
  'plataforma.suporte_chamado',
] as const;

/**
 * Tabelas de tenant SEM a política `leitura` e SEM grant ao macuxi_leitura (exceção à regra da 0078, ADR 0055): dado pessoal do
 * trabalhador ou segredo de terceiro (0094) que não pode sair na consulta só leitura, cuja saída vai para o log do Actions. Os testes e o conferir-rls.sql
 * exigem o contrário nelas: nenhuma política nem privilégio para o macuxi_leitura.
 */
export const TABELAS_SEM_LEITURA = [
  /** Rastreamento (0089, T-0156, ADR 0061 item 7): pontos e ausências. */
  'core.ponto_trajeto',
  'core.ausencia_usuario',
  /** Cofre da credencial do ERP (0094, integração por ERP F2, desenho §2.2): só o macuxi_app lê; nem diagnóstico nem suporte. */
  'integracao.credencial_erp',
  /** Conexão e segredos cifrados do modo consumidor Macuxi ERP (0123, T-0227, ADR 0089, RN-INT-28): só o macuxi_app lê. */
  'integracao.conexao_erp_rest',
  /** Modo 3 Compatibilidade maxPedido (0130, ADR 0092, RN-INT-36/38): credencial Argon2id e staging com dados brutos; só o macuxi_app lê. */
  'integracao.compat_credencial',
  'integracao.compat_staging',
] as const;

/** Tabelas sem o índice de sync (tenant_id, updated_at, id): não são puxadas pelo app. */
export const TABELAS_FORA_DO_SYNC = [
  'plataforma.evento',
  'plataforma.evento_consumo',
  'plataforma.auditoria',
  /** Autenticação do Core (0004): ficam só na nuvem, nunca vão ao aparelho. */
  'core.sessao',
  'core.dispositivo',
  /** Convite de 1º acesso (0036, T-0087, RN-CORE-31): só o hash do token; o aceite é na API, nunca vai ao aparelho. */
  'core.usuario_convite',
  /** Outbox de e-mail (0040, T-0094, ADR 0032): carga cifrada com a senha; só a API grava e só o despachante lê. */
  'plataforma.email_saida',
  /**
   * Perfis de acesso (0041, T-0111/T-0112, ADR 0033): a API resolve a cada requisição (plataforma.perfis_do_usuario) e o
   * aparelho recebe só as chaves efetivas por GET /v1/me/modulos; as linhas nunca são puxadas.
   */
  'plataforma.perfil',
  'plataforma.perfil_permissao',
  'plataforma.usuario_perfil',
  /** Perfis sem perfil base (0105, ADR 0073): concessões, versão do catálogo por tenant e achados da migração; a API lê por requisição. */
  'plataforma.perfil_concessao',
  'plataforma.catalogo_aplicado',
  'plataforma.perfil_migracao_conflito',
  /** Metadados de arquivo (0005, ADR 0010): a foto vai pela fila de arquivos, a linha nunca é puxada. */
  'plataforma.arquivo',
  /** Diagnóstico do aparelho (0058, T-0158, ADR 0043): o app só envia (POST /v1/diagnosticos); só o portal do super-admin lê. */
  'plataforma.diagnostico',
  /** Assinatura do tenant (0070, ADR 0047 §2): uma por tenant; o portal grava (sa_gravar_assinatura) e a API lê; nunca vai ao aparelho. */
  'plataforma.assinatura',
  /** Histórico das trocas de plano (0086, ADR 0047 §6): só a sa_trocar_plano grava; nunca vai ao aparelho. */
  'plataforma.assinatura_historico',
  /** Pacote da primeira carga (0074, ADR 0054): o aparelho baixa o arquivo pelo manifesto GET /v1/sync/pacotes; as linhas nunca são puxadas. */
  'plataforma.sync_pacote',
  'plataforma.sync_pacote_pedido',
  /** Trabalho sob demanda (0079, T-0174, ADR 0058): só a API e o worker usam. */
  'plataforma.trabalho',
  /** Lote de fotos por ZIP e o relatório por arquivo (0079, T-0174, RN-CAT-14): só o BKO lê; a foto ligada vai ao aparelho pela produto_midia. */
  'catalogo.foto_lote',
  'catalogo.foto_lote_item',
  /** Último contato do aparelho (0084, T-0180, ADR 0059 §5): o Core grava no sync e só a consulta core.produtividade_equipe@1 lê. */
  'core.usuario_contato',
  /** Rastreamento (0089, T-0156, ADR 0061): os pontos são só de envio; o trajeto chega ao Gestor por core.trajeto_do_dia@1. */
  'core.ponto_trajeto',
  /** Contador do número legível do pedido (0009, T-0029): uma linha por tenant, só o servidor usa. */
  'vendedor.numeracao_pedido',
  /** Contador do Código FDV (0080, T-0175, RN-CORE-59): uma linha por tenant, só o gatilho de core.usuario grava; o código vai no usuário. */
  'core.usuario_codigo_fdv_contador',
  /** Contador do Código FDV do cliente (0098, ADR 0069 item 10): uma linha por tenant, só o gatilho de core.cliente grava; o código vai no cliente. */
  'core.cliente_codigo_fdv_contador',
  /** Cota de IA por usuário/dia (0013, RN-CAT-03): só o servidor usa (catalogo.debitar_cota_ia). */
  'catalogo.uso_ia',
  /** Log de busca (0013, RF-CAT-07): só o BKO lê (termos sem resultado). */
  'catalogo.busca_log',
  /** Notas do ERP (0019, T-0066): base do recálculo de core.historico_compra; só o resumo vai ao aparelho. */
  'core.nota_erp',
  /** Devolução do pedido (0050, T-0054, RN-VEN-37): só o servidor grava e soma; o aparelho recebe o devolvido pelo resumo do pedido. */
  'vendedor.pedido_devolucao',
  /** Aprovação por motivo (0088, T-0184 §7.3): o app recebe as aprovações no detalhe do pedido pela API; o pull não muda. */
  'vendedor.pedido_aprovacao',
  /** 0090 (T-0186, P15): Documentação só online; nada vai ao aparelho. */
  'core.documento_tipo',
  'core.documento_cliente',
  'core.documento_permissao',
  'core.documento_excecao',
  /** 0098 (v1.0.30, ADR 0069): histórico das revisões do pré-cadastro; só a API lê (BKO); a revisão atual vai no pull do cliente. */
  'core.cliente_pre_cadastro_tentativa',
  /** 0117 (T-0217, ADR 0084): comunicados do sino do BKO e o lido por usuário; o BKO lê online, nada vai ao aparelho. */
  'core.comunicado',
  'core.comunicado_leitura',
  /** Hub de Integração (0010, T-0032): nada do schema integracao vai ao aparelho (o que o app vê chega pelos eventos). */
  'integracao.conector',
  'integracao.credencial',
  'integracao.politica_versao',
  'integracao.sessao_carga',
  'integracao.sessao_carga_recebido',
  'integracao.lote',
  'integracao.lote_staging',
  'integracao.lote_linha_erro',
  'integracao.registro_atual',
  'integracao.pendencia_inativacao',
  'integracao.inativacao_auditoria',
  'integracao.cursor_entidade',
  'integracao.reconciliacao',
  'integracao.mapeamento',
  'integracao.pedido_fila_erp',
  'integracao.pedido_retorno',
  'integracao.pedido_retorno_erro',
  /** 0094 (integração por ERP, F2): busca na API do ERP, cofre, assistente e painel dos 30 dias; só a API e o worker. */
  'integracao.conector_api',
  'integracao.credencial_erp',
  'integracao.implantacao',
  'integracao.implantacao_dia',
  'integracao.coleta_execucao',
  /** 0096 (v1.0.27, RF-CORE-10): fila do pré-cadastro recebido para o ERP; só a API. */
  'integracao.cliente_fila_erp',
  /** 0123 (T-0227, ADR 0089): modo de integração, idempotência REST, consumidor Macuxi ERP, cursor e webhooks; só servidor. */
  'integracao.empresa_modo',
  'integracao.idempotencia_api',
  'integracao.conexao_erp_rest',
  'integracao.erp_cursor',
  'integracao.webhook_recebido',
  /** 0115 (T-0214, ADR 0081, RN-CORE-87): histórico da carteira, só acréscimo; o aparelho recebe a carteira por core.carteira. */
  'core.carteira_movimento',
  /** 0127 (Frente B): tabelas oficiais IBGE, referência nacional consultada via API; fora do sync por tenant. */
  'core.uf_ibge',
  'core.municipio_ibge',
  'core.bairro_ibge',
  /** 0128 (ADR 0090): Assistente IA por empresa, cotas de usuário e telemetria anônima LGPD; só servidor/portal. */
  'plataforma.ia_empresa_config',
  'plataforma.ia_usuario_cota',
  'plataforma.ia_telemetria_execucao',
  /** 0130 (Frente F, ADR 0092): Modo 3 Compatibilidade maxPedido; só servidor. */
  'integracao.compat_credencial',
  'integracao.compat_endpoint_metrica',
  'integracao.compat_sequencia',
  'integracao.compat_pedido_mapa',
  'integracao.compat_cliente_mapa',
  'integracao.compat_staging',
  /** 0131 (T-0244): itens de nota fiscal do ERP, consultados online em Cliente 360 › Notas fiscais e itens; fora do sync. */
  'core.nota_fiscal_item',
  /** 0134 (Benchmark Mercos): notas fiscais faturadas por pedido no Hub (estorno reversível); só servidor. */
  'integracao.pedido_faturamento_nota',
] as const;

/**
 * Colunas que já existem no banco mas ainda NÃO estão no espelho Drizzle do módulo, por trava de outra sessão.
 * Os testes Drizzle x SQL/banco aceitam a coluna com ou sem espelho. Tirar daqui quando o espelho entrar.
 * Vazia desde a T-0070 (vendedor.pedido_item, 0018, ganhou espelho em modules/vendedor/db/nuvem.ts); core.cliente_foto.vigente
 * (0110, T-0200) entrou no espelho no mesmo lote da migração.
 */
export const COLUNAS_SEM_ESPELHO_DRIZZLE: Readonly<Record<string, readonly string[]>> = {
  /** 0142 (T-0251): vetor_fts é coluna GENERATED ALWAYS STORED (tsvector) e embedding é adicionada só quando pgvector está instalado. */
  'plataforma.biblioteca_manual': ['vetor_fts', 'embedding'],
};
