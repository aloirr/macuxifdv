-- 0110_core_cliente_foto_tres (up) — T-0200 (fotos do cliente: até 3 por item no BKO, a 4ª exclui a mais antiga; só a
-- última no app; RN-CORE-81, RN-CORE-38). Desenho docs/desenho/fotos-cliente.md §3 (engenheiro-software, 28/11/2026).
-- Migração em cima da 0109. Dicionário: docs/banco/core.md e docs/banco/plataforma.md ("0110 — até 3 fotos por item").
-- Teste: db/testes/foto-pdv.test.ts (estático sempre; banco e up/down com o Postgres local).
--
-- Migração ADITIVA: 1 coluna, 1 CHECK, 2 índices (um troca o antigo) e 2 gatilhos em core.cliente_foto; 2 colunas e 1 índice
-- parcial em plataforma.arquivo; 2 funções SECURITY DEFINER do worker. Nenhuma tabela, política ou grant de tabela muda.
-- Nenhum contrato muda de versão. Não mexe nas sa_* nem no kit do Conector.
--
-- core.cliente_foto (dono: Core):
--   vigente boolean not null default false — a foto mais recente do item (cliente, tipo), a única que vai ao app (o pull
--     manda as não vigentes como removidas, desenho §7). Backfill: vigente = true em toda linha viva (até a 0109 havia no
--     máximo uma viva por item, garantido pelo cliente_foto_vigente_uk antigo).
--   cliente_foto_vigente_uk passa a ser (tenant_id, cliente_id, foto_tipo_id) WHERE vigente AND deleted_at IS NULL: uma
--     vigente por item; as vivas não vigentes (até 3 por item, RN-CORE-81) ficam livres. O limite de 3 NÃO vai para gatilho:
--     a regra é do domínio do Core (limitarFotosDoItem) e a API revalida (CLAUDE.md, regra 2).
--   CHECK cliente_foto_vigente_viva (not vigente or deleted_at is null): a apagada nunca é vigente.
--   cliente_foto_item_ix (tenant_id, cliente_id, foto_tipo_id) WHERE deleted_at IS NULL: as vivas do item (push e BKO).
--   Gatilho cliente_foto_desligar_vigente (BEFORE UPDATE OF deleted_at): apagar a vigente desliga a vigente (o "zerar dados"
--     da 0100 e o push de antes da T-0200 só gravam deleted_at; sem ele o CHECK acima os derrubaria com 23514).
--   Gatilho cliente_foto_religar_vigente (AFTER UPDATE, por comando): item que volta a ter viva (restaurar_limpeza da 0100)
--     e ficou sem vigente ganha a mais recente como vigente, na ordem do domínio (RN-CORE-81). O push da T-0200 nunca passa
--     por ele (não restaura foto apagada).
--   Sem ressuscitar as fotos apagadas antes da 0110 (desenho §3 item 6).
--   Volume: até 3 por tipo por cliente (500 clientes × 3 tipos × 3 fotos por vendedor).
--
-- plataforma.arquivo (dono: plataforma):
--   descartado_em timestamptz — nulo = não descartado. A plataforma (descartarArquivos) grava deleted_at E descartado_em
--     quando a 4ª foto exclui a mais antiga: só esse descarte é definitivo. O deleted_at sozinho NÃO é descarte: o "zerar
--     dados" da 0100 (limpar_cadastros) também apaga arquivo e o restaurar_limpeza o devolve por 7 dias; os bytes desses
--     ficam na guarda.
--   bytes_removidos_em timestamptz — nulo = bytes ainda na guarda; preenchida pelo worker depois de remover o original e a
--     miniatura do arquivo descartado (descartado_em).
--   arquivo_descartado_ix (descartado_em, id) WHERE descartado_em IS NOT NULL AND bytes_removidos_em IS NULL AND
--     chave_armazenamento IS NOT NULL: a fila do expurgo dos bytes, entre todos os tenants, mais antigos primeiro.
--
-- Funções do worker (SECURITY DEFINER, dono = migrador, que enxerga os tenants pela política manutencao da 0031; search_path
-- fixo com pg_temp por último; EXECUTE só ao macuxi_worker, padrão da 0089). Só modulo 'core', finalidade 'pdv' e entidade
-- 'cliente_foto' nesta versão (não muda o que acontece com os outros arquivos, desenho §9):
--   plataforma.arquivos_descartados(p_limite integer) returns table (id uuid, tenant_id uuid, chave text): arquivos
--     descartados (descartado_em) com bytes ainda na guarda, mais antigos (descartado_em, id) primeiro; p_limite 1..1000 (fora = 22023).
--   plataforma.marcar_bytes_removidos(p_ids uuid[]) returns integer: grava bytes_removidos_em = now() nos ids que ainda
--     estão na fila (mesmo filtro); devolve quantos marcou. Idempotente (marcar de novo = 0). Nulo ou mais de 1000 ids = 22023.
--
-- RLS: as colunas novas herdam o RLS das tabelas (enable + force + isolamento_tenant, 0005/0057). Nada novo para o macuxi_app
-- (grants de tabela inteira: a coluna nova entra sem grant novo). macuxi_leitura: SELECT de tabela inteira (0078) também
-- cobre as colunas novas (nenhuma é sensível).
--
-- Caminho de volta: 0110_core_cliente_foto_tres.down.sql. ABORTA (23505) se algum item tiver mais de uma foto viva (apague as
-- excedentes antes, deixando só a vigente). Volte antes o código do Core (push, GET e pull) e do worker que lê ou grava
-- vigente, bytes_removidos_em ou chama as funções (senão 42703 ou 42883).

-- =============================================================================================
-- core.cliente_foto — até 3 vivas por item, uma vigente (RN-CORE-81)
-- =============================================================================================
alter table core.cliente_foto add column vigente boolean not null default false;
update core.cliente_foto set vigente = true where deleted_at is null;
drop index core.cliente_foto_vigente_uk;
create unique index cliente_foto_vigente_uk on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where vigente and deleted_at is null;
alter table core.cliente_foto add constraint cliente_foto_vigente_viva check (not vigente or deleted_at is null);
create index cliente_foto_item_ix on core.cliente_foto (tenant_id, cliente_id, foto_tipo_id) where deleted_at is null;

-- Apagar desliga a vigente (BEFORE UPDATE OF deleted_at, só na passagem de viva para apagada): o "zerar dados" da 0100
-- (plataforma.limpar_cadastros, UPDATE genérico de deleted_at) e o push de antes da T-0200 apagam sem tocar em vigente.
create function core.cliente_foto_desligar_vigente() returns trigger
  language plpgsql
  set search_path = pg_catalog, core, pg_temp
  as $$
begin
  new.vigente := false;
  return new;
end
$$;
revoke all on function core.cliente_foto_desligar_vigente() from public;
create trigger cliente_foto_desligar_vigente before update of deleted_at on core.cliente_foto
  for each row when (old.deleted_at is null and new.deleted_at is not null and new.vigente)
  execute function core.cliente_foto_desligar_vigente();

-- Restaurar religa a vigente (AFTER UPDATE, por comando, com as tabelas de transição): no item que voltou a ter viva (apagada
-- -> viva, como no restaurar_limpeza da 0100) e ficou sem vigente, a mais recente vira a vigente, na ordem do domínio
-- (RN-CORE-81, compararFotosRecentes): coalesce(tirada_em, created_at) desc, created_at desc, id desc. Nenhum outro UPDATE
-- (o push da T-0200 só troca vigente e apaga) passa pelo laço: o filtro é a passagem de apagada para viva.
create function core.cliente_foto_religar_vigente() returns trigger
  language plpgsql
  set search_path = pg_catalog, core, pg_temp
  as $$
begin
  -- o comando sem foto restaurada (todo push, a própria religação e o upsert das cargas) sai aqui, sem consulta ao item
  if not exists (select 1 from cliente_foto_novas n join cliente_foto_antigas o on o.id = n.id
                  where o.deleted_at is not null and n.deleted_at is null) then
    return null;
  end if;
  update core.cliente_foto f
     set vigente = true
   where f.id in (
     select distinct on (v.tenant_id, v.cliente_id, v.foto_tipo_id) v.id
       from core.cliente_foto v
       join (select distinct n.tenant_id, n.cliente_id, n.foto_tipo_id
               from cliente_foto_novas n
               join cliente_foto_antigas o on o.id = n.id
              where o.deleted_at is not null and n.deleted_at is null) i
         on i.tenant_id = v.tenant_id and i.cliente_id = v.cliente_id and i.foto_tipo_id = v.foto_tipo_id
      where v.deleted_at is null
        and not exists (select 1 from core.cliente_foto w
                         where w.tenant_id = v.tenant_id and w.cliente_id = v.cliente_id and w.foto_tipo_id = v.foto_tipo_id
                           and w.vigente and w.deleted_at is null)
      order by v.tenant_id, v.cliente_id, v.foto_tipo_id, coalesce(v.tirada_em, v.created_at) desc, v.created_at desc, v.id desc);
  return null;
end
$$;
revoke all on function core.cliente_foto_religar_vigente() from public;
create trigger cliente_foto_religar_vigente after update on core.cliente_foto
  referencing old table as cliente_foto_antigas new table as cliente_foto_novas
  for each statement execute function core.cliente_foto_religar_vigente();

-- =============================================================================================
-- plataforma.arquivo — descarte definitivo e bytes removidos da guarda (desenho §4)
-- =============================================================================================
alter table plataforma.arquivo add column descartado_em timestamptz;
alter table plataforma.arquivo add column bytes_removidos_em timestamptz;
create index arquivo_descartado_ix on plataforma.arquivo (descartado_em, id)
  where descartado_em is not null and bytes_removidos_em is null and chave_armazenamento is not null;

create function plataforma.arquivos_descartados(p_limite integer)
  returns table (id uuid, tenant_id uuid, chave text)
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
begin
  if p_limite is null or p_limite < 1 or p_limite > 1000 then
    raise exception 'arquivos_descartados: p_limite entre 1 e 1000' using errcode = '22023';
  end if;
  return query
  select a.id, a.tenant_id, a.chave_armazenamento
    from plataforma.arquivo a
   where a.descartado_em is not null
     and a.bytes_removidos_em is null
     and a.chave_armazenamento is not null
     and a.modulo = 'core' and a.finalidade = 'pdv' and a.entidade = 'cliente_foto'
   order by a.descartado_em, a.id
   limit p_limite;
end
$$;
revoke all on function plataforma.arquivos_descartados(integer) from public;
grant execute on function plataforma.arquivos_descartados(integer) to macuxi_worker;

create function plataforma.marcar_bytes_removidos(p_ids uuid[])
  returns integer
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_n integer;
begin
  if p_ids is null or cardinality(p_ids) > 1000 then
    raise exception 'marcar_bytes_removidos: p_ids obrigatório, até 1000 ids' using errcode = '22023';
  end if;
  update plataforma.arquivo a
     set bytes_removidos_em = now()
   where a.id = any(p_ids)
     and a.descartado_em is not null
     and a.bytes_removidos_em is null
     and a.chave_armazenamento is not null
     and a.modulo = 'core' and a.finalidade = 'pdv' and a.entidade = 'cliente_foto';
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke all on function plataforma.marcar_bytes_removidos(uuid[]) from public;
grant execute on function plataforma.marcar_bytes_removidos(uuid[]) to macuxi_worker;

-- =============================================================================================
-- Conferência pelo catálogo (aborta com 42501 e nada muda)
-- =============================================================================================
do $$
declare
  v_f text;
  v_p text;
begin
  foreach v_f in array array['plataforma.arquivos_descartados(integer)', 'plataforma.marcar_bytes_removidos(uuid[])'] loop
    if not has_function_privilege('macuxi_worker', v_f, 'execute') then
      raise exception '0110: % sem EXECUTE para o macuxi_worker', v_f using errcode = '42501';
    end if;
    foreach v_p in array array['macuxi_app', 'macuxi_portal', 'macuxi_leitura'] loop
      if has_function_privilege(v_p, v_f, 'execute') then
        raise exception '0110: % executável pelo %', v_f, v_p using errcode = '42501';
      end if;
    end loop;
  end loop;
end
$$;
