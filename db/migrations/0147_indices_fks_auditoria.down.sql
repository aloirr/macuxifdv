-- 0147_indices_fks_auditoria.down.sql
-- Remove os 55 índices criados na migração 0147.
-- Dono: banco-dados.

set local lock_timeout = '5s';

-- vendedor
drop index if exists vendedor.pedido_transportadora_fk_ix;
drop index if exists vendedor.pedido_prazo_pagamento_fk_ix;
drop index if exists vendedor.pedido_forma_pagamento_fk_ix;
drop index if exists vendedor.pedido_condicao_fk_ix;

-- treinamento
drop index if exists treinamento.quiz_licao_fk_ix;

-- promotor
drop index if exists promotor.validade_item_visita_fk_ix;
drop index if exists promotor.tarefa_execucao_visita_fk_ix;
drop index if exists promotor.ruptura_item_visita_fk_ix;
drop index if exists promotor.produto_concorrente_categoria_fk_ix;
drop index if exists promotor.ponto_extra_visita_fk_ix;
drop index if exists promotor.mix_obrigatorio_categoria_fk_ix;
drop index if exists promotor.medicao_share_visita_fk_ix;
drop index if exists promotor.gondola_registro_visita_fk_ix;
drop index if exists promotor.foto_coleta_visita_fk_ix;
drop index if exists promotor.coleta_preco_visita_fk_ix;
drop index if exists promotor.checklist_resposta_visita_fk_ix;
drop index if exists promotor.acao_concorrencia_visita_fk_ix;

-- plataforma
drop index if exists plataforma.portal_sessao_empresa_atual_fk_ix;
drop index if exists plataforma.perfil_migracao_conflito_perfil_fk_ix;
drop index if exists plataforma.assinatura_historico_plano_id_fk_ix;
drop index if exists plataforma.assinatura_historico_plano_anterior_id_fk_ix;
drop index if exists plataforma.arquivo_enviado_por_fk_ix;

-- pesquisa
drop index if exists pesquisa.resposta_versao_fk_ix;

-- integracao
drop index if exists integracao.webhook_recebido_conexao_fk_ix;
drop index if exists integracao.registro_atual_conector_fk_ix;
drop index if exists integracao.pedido_retorno_erro_retorno_fk_ix;
drop index if exists integracao.pedido_retorno_erro_conector_fk_ix;
drop index if exists integracao.pedido_retorno_conector_fk_ix;
drop index if exists integracao.pedido_fila_erp_conector_fk_ix;
drop index if exists integracao.inativacao_auditoria_conector_fk_ix;
drop index if exists integracao.implantacao_conector_fk_ix;
drop index if exists integracao.erp_cursor_conexao_fk_ix;
drop index if exists integracao.cliente_fila_erp_conector_fk_ix;

-- core
drop index if exists core.visita_motivo_fk_ix;
drop index if exists core.visita_foto_fachada_fk_ix;
drop index if exists core.usuario_avatar_alterado_por_fk_ix;
drop index if exists core.tarefa_equipe_fk_ix;
drop index if exists core.tarefa_cliente_fk_ix;
drop index if exists core.tarefa_cancelada_por_fk_ix;
drop index if exists core.sessao_dispositivo_fk_ix;
drop index if exists core.rota_parada_rota_fk_ix;
drop index if exists core.plano_rv_atualizado_por_fk_ix;
drop index if exists core.notificacao_tarefa_fk_ix;
drop index if exists core.notificacao_recado_do_dia_por_fk_ix;
drop index if exists core.notificacao_autor_fk_ix;
drop index if exists core.meta_produtividade_usuario_fk_ix;
drop index if exists core.meta_produtividade_equipe_fk_ix;
drop index if exists core.meta_produtividade_atualizado_por_fk_ix;
drop index if exists core.documento_cliente_enviado_por_fk_ix;
drop index if exists core.comunicado_leitura_comunicado_fk_ix;
drop index if exists core.cliente_pre_cadastro_tentativa_corrigido_por_fk_ix;
drop index if exists core.cliente_foto_enviado_por_fk_ix;
drop index if exists core.carteira_movimento_autor_fk_ix;

-- catalogo
drop index if exists catalogo.foto_lote_duplicado_de_fk_ix;
drop index if exists catalogo.cliente_categoria_liberada_categoria_fk_ix;
