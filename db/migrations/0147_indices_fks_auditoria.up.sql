-- 0147_indices_fks_auditoria.up.sql (1D-07)
-- Cria índices prefixo (B-tree completos) para todas as 55 FKs sem índice prefixo identificadas
-- na auditoria PG16 nos schemas de domínio do FDV, evitando Seq Scan em DELETE/UPDATE da tabela pai e em JOINs.
-- Dono: banco-dados.

set local lock_timeout = '5s';

-- catalogo
create index if not exists cliente_categoria_liberada_categoria_fk_ix on catalogo.cliente_categoria_liberada (tenant_id, categoria_id);
create index if not exists foto_lote_duplicado_de_fk_ix on catalogo.foto_lote (tenant_id, duplicado_de);

-- core
create index if not exists carteira_movimento_autor_fk_ix on core.carteira_movimento (tenant_id, autor_id);
create index if not exists cliente_foto_enviado_por_fk_ix on core.cliente_foto (tenant_id, enviado_por);
create index if not exists cliente_pre_cadastro_tentativa_corrigido_por_fk_ix on core.cliente_pre_cadastro_tentativa (tenant_id, corrigido_por);
create index if not exists comunicado_leitura_comunicado_fk_ix on core.comunicado_leitura (tenant_id, comunicado_id);
create index if not exists documento_cliente_enviado_por_fk_ix on core.documento_cliente (tenant_id, enviado_por);
create index if not exists meta_produtividade_atualizado_por_fk_ix on core.meta_produtividade (tenant_id, atualizado_por);
create index if not exists meta_produtividade_equipe_fk_ix on core.meta_produtividade (tenant_id, equipe_id);
create index if not exists meta_produtividade_usuario_fk_ix on core.meta_produtividade (tenant_id, usuario_id);
create index if not exists notificacao_autor_fk_ix on core.notificacao (tenant_id, autor_id);
create index if not exists notificacao_recado_do_dia_por_fk_ix on core.notificacao (tenant_id, recado_do_dia_por);
create index if not exists notificacao_tarefa_fk_ix on core.notificacao (tenant_id, tarefa_id);
create index if not exists plano_rv_atualizado_por_fk_ix on core.plano_rv (tenant_id, atualizado_por);
create index if not exists rota_parada_rota_fk_ix on core.rota_parada (tenant_id, rota_id, usuario_id, data);
create index if not exists sessao_dispositivo_fk_ix on core.sessao (tenant_id, dispositivo_id);
create index if not exists tarefa_cancelada_por_fk_ix on core.tarefa (tenant_id, cancelada_por);
create index if not exists tarefa_cliente_fk_ix on core.tarefa (tenant_id, cliente_id);
create index if not exists tarefa_equipe_fk_ix on core.tarefa (tenant_id, equipe_id);
create index if not exists usuario_avatar_alterado_por_fk_ix on core.usuario_avatar (tenant_id, alterado_por);
create index if not exists visita_foto_fachada_fk_ix on core.visita (tenant_id, foto_fachada_id);
create index if not exists visita_motivo_fk_ix on core.visita (tenant_id, motivo_id);

-- integracao
create index if not exists cliente_fila_erp_conector_fk_ix on integracao.cliente_fila_erp (tenant_id, conector_id);
create index if not exists erp_cursor_conexao_fk_ix on integracao.erp_cursor (tenant_id, conexao_id);
create index if not exists implantacao_conector_fk_ix on integracao.implantacao (tenant_id, conector_id);
create index if not exists inativacao_auditoria_conector_fk_ix on integracao.inativacao_auditoria (tenant_id, conector_id);
create index if not exists pedido_fila_erp_conector_fk_ix on integracao.pedido_fila_erp (tenant_id, conector_id);
create index if not exists pedido_retorno_conector_fk_ix on integracao.pedido_retorno (tenant_id, conector_id);
create index if not exists pedido_retorno_erro_conector_fk_ix on integracao.pedido_retorno_erro (tenant_id, conector_id);
create index if not exists pedido_retorno_erro_retorno_fk_ix on integracao.pedido_retorno_erro (tenant_id, pedido_retorno_id);
create index if not exists registro_atual_conector_fk_ix on integracao.registro_atual (tenant_id, conector_id);
create index if not exists webhook_recebido_conexao_fk_ix on integracao.webhook_recebido (tenant_id, conexao_id);

-- pesquisa
create index if not exists resposta_versao_fk_ix on pesquisa.resposta (tenant_id, questionario_id, versao_id);

-- plataforma
create index if not exists arquivo_enviado_por_fk_ix on plataforma.arquivo (tenant_id, enviado_por);
create index if not exists assinatura_historico_plano_anterior_id_fk_ix on plataforma.assinatura_historico (plano_anterior_id);
create index if not exists assinatura_historico_plano_id_fk_ix on plataforma.assinatura_historico (plano_id);
create index if not exists perfil_migracao_conflito_perfil_fk_ix on plataforma.perfil_migracao_conflito (tenant_id, perfil_id);
create index if not exists portal_sessao_empresa_atual_fk_ix on plataforma.portal_sessao (id, tenant_atual_id, usuario_atual_id);

-- promotor
create index if not exists acao_concorrencia_visita_fk_ix on promotor.acao_concorrencia (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists checklist_resposta_visita_fk_ix on promotor.checklist_resposta (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists coleta_preco_visita_fk_ix on promotor.coleta_preco (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists foto_coleta_visita_fk_ix on promotor.foto_coleta (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists gondola_registro_visita_fk_ix on promotor.gondola_registro (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists medicao_share_visita_fk_ix on promotor.medicao_share (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists mix_obrigatorio_categoria_fk_ix on promotor.mix_obrigatorio (tenant_id, categoria_gondola_id);
create index if not exists ponto_extra_visita_fk_ix on promotor.ponto_extra (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists produto_concorrente_categoria_fk_ix on promotor.produto_concorrente (tenant_id, categoria_gondola_id);
create index if not exists ruptura_item_visita_fk_ix on promotor.ruptura_item (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists tarefa_execucao_visita_fk_ix on promotor.tarefa_execucao (tenant_id, visita_loja_id, promotor_id, cliente_id);
create index if not exists validade_item_visita_fk_ix on promotor.validade_item (tenant_id, visita_loja_id, promotor_id, cliente_id);

-- treinamento
create index if not exists quiz_licao_fk_ix on treinamento.quiz (tenant_id, trilha_id, licao_id);

-- vendedor
create index if not exists pedido_condicao_fk_ix on vendedor.pedido (tenant_id, condicao_pagamento_id);
create index if not exists pedido_forma_pagamento_fk_ix on vendedor.pedido (tenant_id, forma_pagamento_id);
create index if not exists pedido_prazo_pagamento_fk_ix on vendedor.pedido (tenant_id, prazo_pagamento_id);
create index if not exists pedido_transportadora_fk_ix on vendedor.pedido (tenant_id, transportadora_id);
