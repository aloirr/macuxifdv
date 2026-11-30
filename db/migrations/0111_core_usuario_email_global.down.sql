-- 0111_core_usuario_email_global (down) — desfaz a 0111 (T-0209, ADR 0078 D2) e volta ao catálogo da 0110.
-- Apaga plataforma.email_em_outra_empresa, plataforma.tenant_por_email e core.usuario_email_global_uk (o usuario_email_uk da
-- 0002 fica, como sempre esteve). O CHECK integracao.lote_linha_erro_codigo_valido volta à lista da 0010: as linhas de erro
-- com o código 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA' passam antes a 'regra_invalida' (a recusa por regra da lista antiga); a linha
-- e as contagens do lote ficam.
-- Volte antes o Core e a Integração que chamam as funções. Idempotente. Pré-condição: 0112+ desfeitas.

drop function if exists plataforma.email_em_outra_empresa(text);
drop function if exists plataforma.tenant_por_email(text);
drop index if exists core.usuario_email_global_uk;

update integracao.lote_linha_erro set codigo = 'regra_invalida' where codigo = 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA';
alter table integracao.lote_linha_erro drop constraint if exists lote_linha_erro_codigo_valido;
alter table integracao.lote_linha_erro add constraint lote_linha_erro_codigo_valido
  check (codigo in ('registro_invalido', 'external_id_invalido', 'campo_obrigatorio', 'tipo_invalido', 'formato_invalido', 'valor_fora_da_faixa', 'valor_nao_permitido', 'campo_desconhecido', 'regra_invalida', 'referencia_ausente', 'falha_processamento'));
