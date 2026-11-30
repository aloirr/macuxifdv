-- 0110_core_cliente_foto_tres (down) — volta à 0109: uma foto viva por item (cliente, tipo).
-- ABORTA (23505, nada muda) se algum item tiver mais de uma foto viva: apague as excedentes antes, deixando só a vigente
--   (update core.cliente_foto set deleted_at = now() where deleted_at is null and not vigente; e descarte os arquivos delas).
-- Sai: os 2 gatilhos de core.cliente_foto e as funções deles, as 2 funções do worker, arquivo_descartado_ix e
-- descartado_em e bytes_removidos_em (a data do descarte e a da remoção dos bytes se perdem; os arquivos descartados seguem com
-- deleted_at), cliente_foto_item_ix, o CHECK cliente_foto_vigente_viva e a coluna vigente; o
-- cliente_foto_vigente_uk volta a ser (tenant_id, cliente_id, foto_tipo_id) WHERE deleted_at IS NULL.
-- Volte antes o código do Core (push, GET e pull) e do worker que lê ou grava vigente, descartado_em, bytes_removidos_em ou chama as funções.
do $$
declare
  v_n integer;
begin
  select count(*) into v_n
    from (select 1 from core.cliente_foto
           where deleted_at is null
           group by tenant_id, cliente_id, foto_tipo_id
          having count(*) > 1) x;
  if v_n > 0 then
    raise exception '0110 down: % item(ns) de foto do cliente com mais de uma foto viva; apague as excedentes antes', v_n
      using errcode = '23505';
  end if;
end
$$;

drop function if exists plataforma.marcar_bytes_removidos(uuid[]);
drop function if exists plataforma.arquivos_descartados(integer);
drop index if exists plataforma.arquivo_descartado_ix;
alter table plataforma.arquivo drop column if exists bytes_removidos_em;
alter table plataforma.arquivo drop column if exists descartado_em;

drop trigger if exists cliente_foto_religar_vigente on core.cliente_foto;
drop function if exists core.cliente_foto_religar_vigente();
drop trigger if exists cliente_foto_desligar_vigente on core.cliente_foto;
drop function if exists core.cliente_foto_desligar_vigente();
drop index if exists core.cliente_foto_item_ix;
alter table core.cliente_foto drop constraint if exists cliente_foto_vigente_viva;
drop index if exists core.cliente_foto_vigente_uk;
create unique index cliente_foto_vigente_uk on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where deleted_at is null;
alter table core.cliente_foto drop column if exists vigente;
