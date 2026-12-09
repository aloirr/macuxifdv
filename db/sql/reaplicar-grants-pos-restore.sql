-- Rotina SQL oficial e 100% idempotente de reaplicação de GRANTs pós-restore (BD-02).
-- Dono: banco-dados.
--
-- Contexto:
--   `pg_dump --no-owner --no-privileges` + `pg_restore --no-owner --no-privileges` preserva
--   schemas, tabelas, índices, funções, `FORCE ROW LEVEL SECURITY` e políticas (`pg_policy`),
--   mas remove todos os `GRANT`/`REVOKE` (inclusive deixando todas as funções recém-criadas
--   com `EXECUTE` aberto para `PUBLIC` por padrão do PostgreSQL!).
--   Como `public.macuxi_migracao` já vem preenchida do dump, rodar `banco migrar up` não
--   reaplica migrações antigas e portanto não restaura os privilégios.
--
-- Uso direto (psql, consumido pelo `dbctl-servidor.mjs` e pelo CLI `banco reaplicar-grants`):
--   psql "$URL_ADMIN" -X -v ON_ERROR_STOP=1 -f db/sql/reaplicar-grants-pos-restore.sql
--
-- Garantias:
--   1. 100% idempotente (pode ser executada N vezes sem erro e com resultado estável).
--   2. Reaplica todos os privilégios de `macuxi_app`, `macuxi_worker`, `macuxi_portal`,
--      `macuxi_leitura` e `macuxi_manutencao` (schemas, tabelas, colunas, sequências e funções).
--   3. Revoga privilégios indevidos de `PUBLIC` e bloqueia acessos cruzados
--      (ex.: `public.macuxi_migracao`, `TABELAS_SO_POR_FUNCAO`, colunas sensíveis de
--      `macuxi_leitura`, funções `SECURITY DEFINER` e `plataforma.sa_*`).
--   4. Mantém `db/scripts/conferir-rls.sql` com ZERO violações após o restore.

BEGIN;

DO $$
DECLARE
  v_schemas_dominio CONSTANT text[] := ARRAY[
    'plataforma',
    'core',
    'catalogo',
    'vendedor',
    'promotor',
    'gestor',
    'pesquisa',
    'treinamento',
    'integracao'
  ];

  -- Mesma lista de `TABELAS_SO_POR_FUNCAO` em db/src/excecoes.ts e db/scripts/conferir-rls.sql
  v_so_por_funcao CONSTANT text[] := ARRAY[
    'plataforma.super_admin',
    'plataforma.super_admin_desafio',
    'plataforma.super_admin_sessao',
    'plataforma.auditoria_plataforma',
    'plataforma.portal_tentativa',
    'plataforma.portal_sessao',
    'plataforma.portal_sessao_empresa',
    'plataforma.backup_empresa',
    'plataforma.backup_empresa_parte',
    'plataforma.exclusao_empresa',
    'plataforma.empresa_excluida',
    'plataforma.dados_legais',
    'plataforma.frase_carga',
    'plataforma.zerar_empresa',
    'plataforma.limpeza_copia',
    'plataforma.zerar_previa',
    'plataforma.super_admin_perfil_permissao',
    'plataforma.ia_provedor_config',
    'plataforma.ia_trava_global',
    'plataforma.ia_resumo_executivo',
    'plataforma.biblioteca_manual',
    'plataforma.suporte_chamado'
  ];

  -- Mesma lista de `TABELAS_SEM_LEITURA` em db/src/excecoes.ts e db/scripts/conferir-rls.sql
  v_sem_leitura CONSTANT text[] := ARRAY[
    'core.ponto_trajeto',
    'core.ausencia_usuario',
    'integracao.credencial_erp',
    'integracao.conexao_erp_rest',
    'integracao.compat_credencial',
    'integracao.compat_staging'
  ];

  -- Tabelas onde `macuxi_app` tem apenas SELECT no nível da tabela (algumas têm INSERT/UPDATE em colunas específicas)
  v_app_so_select CONSTANT text[] := ARRAY[
    'core.bairro_ibge',
    'core.cliente_codigo_fdv_contador',
    'core.comunicado',
    'core.municipio_ibge',
    'core.uf_ibge',
    'core.usuario_codigo_fdv_contador',
    'plataforma.assinatura',
    'plataforma.assinatura_historico',
    'plataforma.diagnostico',
    'plataforma.ia_empresa_config',
    'plataforma.ia_usuario_cota',
    'plataforma.modelo_permissao',
    'plataforma.perfil_migracao_conflito',
    'plataforma.plano',
    'plataforma.sync_pacote',
    'plataforma.sync_pacote_pedido',
    'plataforma.tenant',
    'promotor.concorrente'
  ];

  -- Tabelas append-only onde `macuxi_app` tem SELECT, INSERT
  v_app_insert_select CONSTANT text[] := ARRAY[
    'catalogo.busca_log',
    'core.carteira_movimento',
    'core.comunicado_leitura',
    'core.ponto_trajeto',
    'integracao.inativacao_auditoria',
    'integracao.pedido_retorno',
    'pesquisa.resposta',
    'pesquisa.resposta_foto',
    'pesquisa.resposta_item',
    'plataforma.auditoria',
    'plataforma.email_saida',
    'plataforma.trabalho',
    'promotor.acao_concorrencia',
    'promotor.checklist_resposta',
    'promotor.coleta_preco',
    'promotor.foto_coleta',
    'promotor.gondola_registro',
    'promotor.medicao_share',
    'promotor.ponto_extra',
    'promotor.ruptura_item',
    'promotor.tarefa_execucao',
    'promotor.validade_item',
    'promotor.visita_loja',
    'treinamento.medalha_usuario',
    'treinamento.progresso',
    'treinamento.tentativa',
    'treinamento.trilha_publicacao',
    'treinamento.xp_lancamento',
    'vendedor.pedido_evento'
  ];

  -- Tabelas onde `macuxi_app` tem SELECT, INSERT, DELETE (sem UPDATE)
  v_app_delete_insert_select CONSTANT text[] := ARRAY[
    'integracao.sessao_carga_recebido'
  ];

  -- Tabelas onde `macuxi_app` tem SELECT, INSERT, UPDATE (sem DELETE físico)
  v_app_insert_select_update CONSTANT text[] := ARRAY[
    'catalogo.cliente_categoria_liberada',
    'catalogo.foto_lote',
    'catalogo.foto_lote_item',
    'catalogo.marca_concorrente',
    'catalogo.produto_similar',
    'catalogo.uso_ia',
    'core.ausencia_usuario',
    'core.cliente_pre_cadastro_tentativa',
    'core.deslocamento_dia',
    'core.documento_cliente',
    'core.documento_excecao',
    'core.documento_permissao',
    'core.documento_tipo',
    'core.frase_dia',
    'core.medida',
    'core.meta_produtividade',
    'core.nota_erp',
    'core.nota_fiscal_item',
    'core.tarefa',
    'core.tarefa_destinatario',
    'core.usuario_avatar',
    'core.usuario_contato',
    'core.usuario_convite',
    'core.usuario_filial',
    'integracao.cliente_fila_erp',
    'integracao.coleta_execucao',
    'integracao.compat_cliente_mapa',
    'integracao.compat_credencial',
    'integracao.compat_endpoint_metrica',
    'integracao.compat_pedido_mapa',
    'integracao.compat_sequencia',
    'integracao.conector',
    'integracao.conector_api',
    'integracao.conexao_erp_rest',
    'integracao.credencial',
    'integracao.credencial_erp',
    'integracao.cursor_entidade',
    'integracao.empresa_modo',
    'integracao.erp_cursor',
    'integracao.implantacao',
    'integracao.implantacao_dia',
    'integracao.lote',
    'integracao.pedido_faturamento_nota',
    'integracao.pedido_fila_erp',
    'integracao.pedido_retorno_erro',
    'integracao.pendencia_inativacao',
    'integracao.politica_versao',
    'integracao.reconciliacao',
    'integracao.registro_atual',
    'integracao.sessao_carga',
    'integracao.webhook_recebido',
    'pesquisa.questionario',
    'pesquisa.questionario_versao',
    'plataforma.catalogo_aplicado',
    'plataforma.ia_telemetria_execucao',
    'plataforma.perfil',
    'plataforma.perfil_concessao',
    'promotor.categoria_gondola',
    'promotor.checklist_loja',
    'promotor.foto_referencia',
    'promotor.meta_share',
    'promotor.mix_obrigatorio',
    'promotor.ponto_extra_negociado',
    'promotor.produto_concorrente',
    'promotor.tarefa_trade',
    'vendedor.numeracao_pedido',
    'vendedor.pedido_aprovacao',
    'vendedor.pedido_devolucao',
    'vendedor.pedido_faturamento'
  ];

  -- Funções puras/triggers SECURITY INVOKER liberadas a PUBLIC (mesmo conjunto das migrações)
  v_funcoes_public CONSTANT text[] := ARRAY[
    'catalogo.etiquetas_validas(text[])',
    'catalogo.produto_busca_documento()',
    'catalogo.sem_acento(text)',
    'core.codigos_forma_validos(text[])',
    'core.medida_em_uso()',
    'integracao.frequencias_validas(jsonb)',
    'integracao.parametros_sem_segredo(jsonb)',
    'integracao.sem_repeticao(text[])',
    'pesquisa.normalizar_resposta()',
    'pesquisa.resposta_so_versao_publicada()',
    'pesquisa.tocar_versoes_ao_arquivar()',
    'pesquisa.versao_publicada_imutavel()',
    'plataforma.definir_updated_at()',
    'plataforma.ia_limpar_cifra_ao_revogar()',
    'plataforma.manter_desligado_no_bko()',
    'plataforma.manter_versao_erp()',
    'plataforma.normalizar_slug_subdominio(text)',
    'plataforma.preencher_slug_subdominio_tenant()',
    'plataforma.tenant_atual()',
    'plataforma.uuid_de_chave(text)',
    'promotor.derivar_acao_concorrencia()',
    'promotor.derivar_checklist_resposta()',
    'promotor.derivar_coleta_preco()',
    'promotor.derivar_foto_coleta()',
    'promotor.derivar_gondola_registro()',
    'promotor.derivar_medicao_share()',
    'promotor.derivar_ponto_extra()',
    'promotor.derivar_ruptura_item()',
    'promotor.derivar_tarefa_execucao()',
    'promotor.derivar_validade_item()',
    'promotor.derivar_visita_loja()',
    'treinamento.tocar_trilha()',
    'vendedor.medida_do_item(text)',
    'vendedor.parcelas_validas(integer[])',
    'vendedor.pedido_filial_nos_itens()',
    'vendedor.pedido_item_filial()',
    'vendedor.pedido_item_medida()',
    'vendedor.pedido_item_quantidade_base()',
    'vendedor.prazo_medio_coerente(integer[],integer)'
  ];

  -- Funções (SECURITY DEFINER e INVOKER) com EXECUTE explícito para `macuxi_app`
  v_funcoes_app CONSTANT text[] := ARRAY[
    'catalogo.consultas_ia_do_dia(uuid,timestamp with time zone)',
    'catalogo.debitar_cota_ia(uuid,integer,timestamp with time zone)',
    'core.cadeia_de_superiores(uuid,uuid)',
    'core.cargo_do_usuario(uuid,uuid)',
    'core.filial_padrao_id(uuid)',
    'core.fotografia_da_hierarquia(uuid,uuid)',
    'core.marcar_cliente_inativado()',
    'core.positivacao_do_mes(uuid[],text,date)',
    'core.preencher_filial_padrao()',
    'core.tocar_destinatarios_tarefa()',
    'integracao.autenticar_chave(text)',
    'integracao.autenticar_compat_login(text)',
    'integracao.autenticar_webhook_erp(text)',
    'plataforma.aplicar_travas_do_cargo(jsonb,text)',
    'plataforma.atualizar_assinatura_bko(uuid,jsonb,text)',
    'plataforma.biblioteca_autenticar_por_email(text)',
    'plataforma.biblioteca_listar_manuais(boolean,text)',
    'plataforma.biblioteca_obter_manual(text,boolean)',
    'plataforma.biblioteca_pesquisar_manuais(text,boolean,integer)',
    'plataforma.cargo_da_base(text)',
    'plataforma.concessoes_derivadas(uuid,text)',
    'plataforma.concessoes_do_perfil(uuid)',
    'plataforma.conferir_perfis_do_usuario(uuid,uuid)',
    'plataforma.conferir_perfis_sem_base(uuid)',
    'plataforma.conferir_ultimo_admin(uuid)',
    'plataforma.contratadas_do_plano(plataforma.plano,jsonb)',
    'plataforma.contratadas_do_plano(plataforma.plano,jsonb,jsonb)',
    'plataforma.dados_da_empresa_atual()',
    'plataforma.dados_legais_publicos()',
    'plataforma.diagnosticar_perfis_sem_base(uuid)',
    'plataforma.email_em_outra_empresa(text)',
    'plataforma.frases_carga_ativas()',
    'plataforma.gravar_dados_da_empresa_atual(jsonb)',
    'plataforma.ia_contexto_execucao(uuid)',
    'plataforma.ia_status_usuario(uuid)',
    'plataforma.identidade_consultar_por_email(text)',
    'plataforma.identidade_liberar_acesso(uuid,text,text,text,text)',
    'plataforma.identidade_listar_contas_hub()',
    'plataforma.identidade_sincronizar_local(text,text,boolean,text)',
    'plataforma.identidade_tenant_por_subdominio(text)',
    'plataforma.leitura_de_perfis(uuid)',
    'plataforma.licencas_adicionais_validas(jsonb)',
    'plataforma.licencas_do_tenant()',
    'plataforma.licencas_em_uso(uuid)',
    'plataforma.perfil_compat(text,jsonb)',
    'plataforma.perfil_do_usuario(uuid)',
    'plataforma.perfis_derivados(uuid)',
    'plataforma.perfis_do_usuario(uuid)',
    'plataforma.suporte_registrar_chamado(jsonb)',
    'plataforma.permissoes_efetivas_do_perfil(uuid)',
    'plataforma.permissoes_legado_do_perfil(uuid,boolean)',
    'plataforma.permissoes_normalizadas(jsonb)',
    'plataforma.planos_ativos_bko()',
    'plataforma.resumo_outbox(text[],integer)',
    'plataforma.semear_perfis_fabrica(uuid)',
    'plataforma.situacao_das_licencas(plataforma.plano,jsonb,uuid)',
    'plataforma.situacao_das_licencas(plataforma.plano,jsonb,uuid,jsonb)',
    'plataforma.tem_gestao_do_acesso(jsonb)',
    'plataforma.tenant_da_sessao()',
    'plataforma.tenant_por_codigo(text)',
    'plataforma.tenant_por_email(text)',
    'plataforma.tenant_subdominio_da_sessao()',
    'plataforma.tenant_tem_admin_com_gestao(uuid)',
    'plataforma.teto_escopo_do_cargo(text)',
    'plataforma.trava_da_chave_do_cargo(text,text,text)',
    'plataforma.usuario_admin_com_gestao(uuid,uuid)',
    'promotor.data_iso(text)',
    'promotor.instante_iso(text)',
    'vendedor.proximo_numero_pedido()'
  ];

  -- Funções SECURITY DEFINER com EXECUTE exclusivo para `macuxi_worker`
  v_funcoes_worker CONSTANT text[] := ARRAY[
    'core.expurgar_rastreamento(timestamp with time zone,integer)',
    'integracao.expurgar_retencao(timestamp with time zone,integer)',
    'plataforma.arquivos_descartados(integer)',
    'plataforma.backups_vencidos(integer)',
    'plataforma.executar_exclusao(uuid)',
    'plataforma.executar_previa_zerar(uuid)',
    'plataforma.executar_zerar(uuid)',
    'plataforma.exportar_backup_pagina(uuid,text,jsonb,integer)',
    'plataforma.expurgar_diagnosticos(timestamp with time zone,integer)',
    'plataforma.expurgar_outbox(timestamp with time zone,integer)',
    'plataforma.expurgar_zerar(integer)',
    'plataforma.fechar_backup(uuid,jsonb)',
    'plataforma.fechar_exclusao(uuid,jsonb)',
    'plataforma.fechar_zerar(uuid,text)',
    'plataforma.marcar_backup_apagado(uuid)',
    'plataforma.marcar_bytes_removidos(uuid[])',
    'plataforma.pegar_backup()',
    'plataforma.pegar_exclusao()',
    'plataforma.pegar_previa_zerar()',
    'plataforma.pegar_zerar()',
    'plataforma.registrar_parte_backup(uuid,text,bigint,bigint,text)',
    'plataforma.tabelas_do_backup(uuid)',
    'plataforma.tenant_esta_ativo(uuid)',
    'plataforma.tenants_ativos()',
    'plataforma.trabalho_devolver(uuid,text,text,text,integer)',
    'plataforma.trabalho_renovar(uuid,text,integer)',
    'plataforma.trabalho_reservar(text,integer)'
  ];

  v_papel text;
  v_schema text;
  v_cols text;
  r_tab record;
  r_fn record;
  v_col_grant record;
BEGIN
  -- 1. Garantir existência dos papéis (NOLOGIN caso ainda não existam; nunca altera LOGIN/senha de papel existente)
  FOREACH v_papel IN ARRAY ARRAY['macuxi_manutencao', 'macuxi_app', 'macuxi_worker', 'macuxi_portal', 'macuxi_leitura'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_papel) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION', v_papel);
    END IF;
  END LOOP;

  -- Garantir que o admin executor herda macuxi_manutencao (necessário em DBaaS sem SUPERUSER)
  IF NOT pg_has_role(current_user, 'macuxi_manutencao', 'USAGE') THEN
    BEGIN
      EXECUTE format('GRANT macuxi_manutencao TO %I WITH INHERIT TRUE', current_user);
    EXCEPTION WHEN insufficient_privilege THEN
      -- Em DBaaS onde o admin já possui papel ou política equivalente, segue sem abortar
      NULL;
    END;
  END IF;

  -- Garantir que nenhum papel de aplicação herda macuxi_manutencao (ignoraria RLS)
  FOREACH v_papel IN ARRAY ARRAY['macuxi_app', 'macuxi_worker', 'macuxi_portal', 'macuxi_leitura'] LOOP
    IF pg_has_role(v_papel, 'macuxi_manutencao', 'MEMBER') THEN
      EXECUTE format('REVOKE macuxi_manutencao FROM %I', v_papel);
    END IF;
  END LOOP;

  -- 2. Revogação defensiva em public e nos schemas de domínio
  BEGIN
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  GRANT USAGE ON SCHEMA public TO macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura, macuxi_manutencao;

  IF to_regclass('public.macuxi_migracao') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.macuxi_migracao FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura;
  END IF;
  IF to_regclass('public.hierarquia_conferencia_0115') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.hierarquia_conferencia_0115 FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura;
  END IF;

  -- 3. Schemas de domínio: revogar PUBLIC/cruzamentos e reaplicar USAGE exato + sequências
  FOREACH v_schema IN ARRAY v_schemas_dominio LOOP
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = v_schema) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura', v_schema);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura', v_schema);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura', v_schema);

      EXECUTE format('GRANT USAGE ON SCHEMA %I TO macuxi_app, macuxi_leitura, macuxi_manutencao', v_schema);
      EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO macuxi_app', v_schema);

      IF v_schema IN ('plataforma', 'core', 'integracao') THEN
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO macuxi_worker', v_schema);
      END IF;
      IF v_schema = 'plataforma' THEN
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO macuxi_portal', v_schema);
      END IF;
    END IF;
  END LOOP;

  -- 4. Tabelas de domínio: privilégios de `macuxi_app` (respeitando TABELAS_SO_POR_FUNCAO e perfis por tabela)
  FOR r_tab IN
    SELECT n.nspname AS sch, c.relname AS rel, n.nspname || '.' || c.relname AS fqname, c.relkind
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY (v_schemas_dominio)
       AND c.relkind IN ('r', 'p', 'v', 'm')
     ORDER BY 1, 2
  LOOP
    IF r_tab.relkind IN ('v', 'm') THEN
      IF r_tab.fqname = 'core.v_leitura_usuario_senha' THEN
        EXECUTE format('GRANT SELECT ON %I.%I TO macuxi_leitura', r_tab.sch, r_tab.rel);
      ELSE
        EXECUTE format('GRANT SELECT ON %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
      END IF;
      CONTINUE;
    END IF;

    -- Tabelas só por função: nenhum grant para app/worker/portal/leitura
    IF r_tab.fqname = ANY (v_so_por_funcao) THEN
      CONTINUE;
    END IF;

    IF r_tab.fqname = ANY (v_app_so_select) THEN
      EXECUTE format('GRANT SELECT ON TABLE %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
    ELSIF r_tab.fqname = ANY (v_app_insert_select) THEN
      EXECUTE format('GRANT SELECT, INSERT ON TABLE %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
    ELSIF r_tab.fqname = ANY (v_app_delete_insert_select) THEN
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON TABLE %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
    ELSIF r_tab.fqname = ANY (v_app_insert_select_update) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I.%I TO macuxi_app', r_tab.sch, r_tab.rel);
    END IF;
  END LOOP;

  -- 5. Grants de coluna específicos de `macuxi_app` e `macuxi_worker` (filtrando dinamicamente apenas colunas existentes)
  IF to_regclass('plataforma.email_saida') IS NOT NULL THEN
    GRANT SELECT ON TABLE plataforma.email_saida TO macuxi_worker;
  END IF;
  IF to_regclass('plataforma.sync_pacote') IS NOT NULL THEN
    GRANT SELECT, DELETE ON TABLE plataforma.sync_pacote TO macuxi_worker;
  END IF;
  IF to_regclass('plataforma.sync_pacote_pedido') IS NOT NULL THEN
    GRANT SELECT, DELETE ON TABLE plataforma.sync_pacote_pedido TO macuxi_worker;
  END IF;

  FOR v_col_grant IN
    SELECT * FROM (VALUES
      ('macuxi_app',    'plataforma', 'assinatura',         'UPDATE', ARRAY['updated_at']),
      ('macuxi_app',    'plataforma', 'diagnostico',        'INSERT', ARRAY['android','android_api','aparelho_fabricante','aparelho_modelo','app','build','descricao','detalhe','id','motivo','ocorrido_em','origem','perfil','print_id','tela','tenant_id','usuario_id','versao_app']),
      ('macuxi_app',    'plataforma', 'sync_pacote_pedido', 'INSERT', ARRAY['filial_id','id','modulo','origem','particao','tenant_id']),
      ('macuxi_app',    'promotor',   'visita_loja',        'UPDATE', ARRAY['payload']),
      ('macuxi_worker', 'plataforma', 'diagnostico',        'SELECT', ARRAY['alerta_em','alerta_proxima_em','alerta_recado_id','alerta_situacao','alerta_tentativas','android','android_api','aparelho_fabricante','aparelho_modelo','app','build','id','motivo','ocorrido_em','origem','perfil','print_id','protocolo','recebido_em','tela','tenant_id','usuario_id','versao_app']),
      ('macuxi_worker', 'plataforma', 'diagnostico',        'UPDATE', ARRAY['alerta_em','alerta_proxima_em','alerta_recado_id','alerta_situacao','alerta_tentativas']),
      ('macuxi_worker', 'plataforma', 'email_saida',        'UPDATE', ARRAY['carga','enviado_em','falhou_em','proxima_tentativa_em','tentativas','ultimo_erro']),
      ('macuxi_worker', 'plataforma', 'evento',             'SELECT', ARRAY['agregado_id','deleted_at','id','modulo','nome','ocorrido_em','payload','publicado_em','request_id','tenant_id','tentativas','usuario_id']),
      ('macuxi_worker', 'plataforma', 'evento',             'UPDATE', ARRAY['publicado_em','tentativas','ultimo_erro']),
      ('macuxi_worker', 'plataforma', 'sync_pacote',        'INSERT', ARRAY['bytes','chave_armazenamento','entidades','filial_id','formato','geracao_base','horizonte','id','md5','modulo','particao','tenant_id']),
      ('macuxi_worker', 'plataforma', 'sync_pacote',        'UPDATE', ARRAY['arquivo_apagado_em','deleted_at','situacao','substituido_em']),
      ('macuxi_worker', 'plataforma', 'sync_pacote_pedido', 'INSERT', ARRAY['filial_id','gerar_apos','id','modulo','origem','particao','tenant_id']),
      ('macuxi_worker', 'plataforma', 'sync_pacote_pedido', 'UPDATE', ARRAY['atendido_em','deleted_at','gerar_apos','situacao','tentativas','ultimo_erro'])
    ) AS cfg(papel, sch, rel, priv, colunas)
  LOOP
    IF to_regclass(format('%I.%I', v_col_grant.sch, v_col_grant.rel)) IS NULL THEN
      CONTINUE;
    END IF;
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum)
      INTO v_cols
      FROM pg_attribute a
     WHERE a.attrelid = format('%I.%I', v_col_grant.sch, v_col_grant.rel)::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped
       AND a.attname = ANY (v_col_grant.colunas);
    IF v_cols IS NOT NULL THEN
      EXECUTE format('GRANT %s (%s) ON TABLE %I.%I TO %I', v_col_grant.priv, v_cols, v_col_grant.sch, v_col_grant.rel, v_col_grant.papel);
    END IF;
  END LOOP;

  -- 6. Privilégios de `macuxi_leitura` (0078, ADR 0055): SELECT apenas em tabelas de tenant fora de so_por_funcao/sem_leitura,
  --    excluindo automaticamente colunas sensíveis (hash|token|senha|segredo|chave|carga|cifrad, exceto boolean)
  FOR r_tab IN
    SELECT c.oid, n.nspname AS sch, c.relname AS rel, n.nspname || '.' || c.relname AS fqname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY (v_schemas_dominio)
       AND c.relkind IN ('r', 'p')
       AND c.relrowsecurity
       AND (n.nspname || '.' || c.relname) <> ALL (v_so_por_funcao)
       AND (n.nspname || '.' || c.relname) <> ALL (v_sem_leitura)
       AND (
         (n.nspname = 'plataforma' AND c.relname = 'tenant')
         OR EXISTS (
           SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND a.attnum > 0 AND NOT a.attisdropped
         )
       )
     ORDER BY 2, 3
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_attribute a
       WHERE a.attrelid = r_tab.oid
         AND a.attnum > 0
         AND NOT a.attisdropped
         AND a.attname ~ '(hash|token|senha|segredo|chave|carga|cifrad)'
         AND a.atttypid <> 'boolean'::regtype
    ) THEN
      SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum)
        INTO v_cols
        FROM pg_attribute a
       WHERE a.attrelid = r_tab.oid
         AND a.attnum > 0
         AND NOT a.attisdropped
         AND NOT (a.attname ~ '(hash|token|senha|segredo|chave|carga|cifrad)' AND a.atttypid <> 'boolean'::regtype);
      IF v_cols IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON TABLE %I.%I TO macuxi_leitura', v_cols, r_tab.sch, r_tab.rel);
      END IF;
    ELSE
      EXECUTE format('GRANT SELECT ON TABLE %I.%I TO macuxi_leitura', r_tab.sch, r_tab.rel);
    END IF;
  END LOOP;

  -- 7. Funções dos schemas de domínio:
  --    Primeiro revoga EXECUTE de PUBLIC e de todos os papéis de aplicação (fecha o default de pg_restore --no-privileges),
  --    depois reaplica exatamente conforme o modelo de privilégios do FDV.
  FOR r_fn IN
    SELECT p.oid,
           n.nspname AS sch,
           p.proname AS nome,
           p.prosecdef AS secdef,
           p.oid::regprocedure::text AS assinatura
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = ANY (v_schemas_dominio)
       AND p.prorettype <> 'event_trigger'::regtype
       AND NOT EXISTS (
         SELECT 1 FROM pg_depend d
          WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
       )
     ORDER BY 5
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, macuxi_app, macuxi_worker, macuxi_portal, macuxi_leitura', r_fn.assinatura);

    -- Funções puras/triggers SECURITY INVOKER liberadas a PUBLIC
    IF NOT r_fn.secdef AND r_fn.assinatura = ANY (v_funcoes_public) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC', r_fn.assinatura);
    END IF;

    -- Funções do portal do super-admin (plataforma.sa_* SECURITY DEFINER): exclusivo de macuxi_portal
    IF r_fn.sch = 'plataforma' AND r_fn.nome LIKE 'sa\_%' AND r_fn.secdef THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_portal', r_fn.assinatura);
    END IF;

    -- Funções explícitas de macuxi_app
    IF r_fn.assinatura = ANY (v_funcoes_app) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_app', r_fn.assinatura);
    END IF;

    -- Funções explícitas de macuxi_worker
    IF r_fn.assinatura = ANY (v_funcoes_worker) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_worker', r_fn.assinatura);
    END IF;

    -- Funções explícitas de macuxi_leitura e auxiliares compartilhadas com portal
    IF r_fn.assinatura = 'plataforma.tenant_por_codigo(text)' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_leitura', r_fn.assinatura);
    END IF;
    IF r_fn.assinatura = 'plataforma.licencas_adicionais_validas(jsonb)' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_portal, macuxi_leitura', r_fn.assinatura);
    END IF;
    IF r_fn.assinatura IN (
      'plataforma.biblioteca_autenticar_por_email(text)',
      'plataforma.biblioteca_listar_manuais(boolean,text)',
      'plataforma.biblioteca_obter_manual(text,boolean)',
      'plataforma.biblioteca_pesquisar_manuais(text,boolean,integer)',
      'plataforma.identidade_consultar_por_email(text)',
      'plataforma.identidade_liberar_acesso(uuid,text,text,text,text)',
      'plataforma.identidade_listar_contas_hub()',
      'plataforma.identidade_sincronizar_local(text,text,boolean,text)',
      'plataforma.identidade_tenant_por_subdominio(text)',
      'plataforma.suporte_registrar_chamado(jsonb)'
    ) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO macuxi_portal', r_fn.assinatura);
    END IF;
  END LOOP;
END $$;

COMMIT;
