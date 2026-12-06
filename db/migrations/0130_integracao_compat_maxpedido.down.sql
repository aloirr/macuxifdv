-- 0130_integracao_compat_maxpedido (down) — Frente F (ADR 0092): reversível e idempotente.

drop function if exists integracao.autenticar_compat_login(text);

drop table if exists integracao.compat_staging;
drop table if exists integracao.compat_cliente_mapa;
drop table if exists integracao.compat_pedido_mapa;
drop table if exists integracao.compat_sequencia;
drop table if exists integracao.compat_endpoint_metrica;
drop table if exists integracao.compat_credencial;

drop function if exists integracao.compat_credencial_limpar_hash();

update integracao.empresa_modo
   set modo = 'hub_proprio'
 where modo = 'compatibilidade_maxpedido';

alter table integracao.empresa_modo drop constraint if exists empresa_modo_valido;
alter table integracao.empresa_modo
  add constraint empresa_modo_valido
  check (modo in ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest'));
