-- 0132_plataforma_zerar_empresa_compat (up) — ADR 0092: inclui as tabelas do Modo 3 (0130) em
-- plataforma.limpar_cadastros e plataforma.restaurar_limpeza:
-- - c_filas (DELETE físico em cascata com cliente/pedido): integracao.compat_cliente_mapa, integracao.compat_pedido_mapa
-- - c_compat_hub (DELETE físico na limpeza da empresa inteira): integracao.compat_staging, integracao.compat_endpoint_metrica
-- - c_fica (configuração/credenciais preservadas): integracao.compat_credencial, integracao.compat_sequencia,
--   integracao.empresa_modo, integracao.conexao_erp_rest

create or replace function plataforma.limpar_cadastros(p_tenant uuid, p_lote text, p_entidades text[] default null,
                                                       p_exigir_hub_parado boolean default true, p_simular boolean default false)
  returns table (r_ordem int, r_tabela text, r_modo text, r_linhas bigint)
  language plpgsql volatile security definer
  set search_path = pg_catalog, pg_temp
  as $$
declare
  -- todas as linhas da empresa, DELETE físico, filhos antes dos pais (FKs)
  c_hub constant text[] := array['integracao.inativacao_auditoria', 'integracao.pendencia_inativacao',
    'integracao.lote_linha_erro', 'integracao.lote_staging', 'integracao.lote', 'integracao.sessao_carga_recebido',
    'integracao.sessao_carga', 'integracao.registro_atual', 'integracao.cursor_entidade', 'integracao.reconciliacao',
    'integracao.coleta_execucao', 'gestor.projecao_fato'];
  -- filas e mapas do Hub que saem com o cliente ou o pedido (cascata), DELETE físico, filhos antes dos pais
  c_filas constant text[] := array['integracao.cliente_fila_erp', 'integracao.pedido_retorno_erro',
    'integracao.pedido_retorno', 'integracao.pedido_fila_erp',
    'integracao.compat_cliente_mapa', 'integracao.compat_pedido_mapa'];
  -- dados auxiliares/telemetria do Modo 3 (0130), DELETE físico na limpeza da empresa inteira
  c_compat_hub constant text[] := array['integracao.compat_staging', 'integracao.compat_endpoint_metrica'];
  c_fisico constant text[] := c_hub || c_filas || c_compat_hub;
  -- todas as linhas vivas da empresa, soft
  c_derivados constant text[] := array['gestor.alerta', 'core.indicador_diario'];
  -- nunca entram na cascata (configurações, credenciais e sequências monotônicas)
  c_fica constant text[] := array['core.filial', 'core.usuario_codigo_fdv_contador', 'core.equipe', 'core.medida',
    'core.foto_tipo', 'core.motivo', 'core.frase_dia', 'core.documento_tipo', 'core.documento_permissao',
    'core.documento_excecao', 'core.plano_rv', 'integracao.conector', 'integracao.conector_api', 'integracao.credencial',
    'integracao.credencial_erp', 'integracao.mapeamento', 'integracao.implantacao', 'integracao.implantacao_dia',
    'integracao.politica_versao', 'integracao.empresa_modo', 'integracao.conexao_erp_rest',
    'integracao.compat_credencial', 'integracao.compat_sequencia',
    'vendedor.numeracao_pedido', 'vendedor.condicao_pagamento'];
  -- referência entre módulos sem FK: nome da coluna (uuid) -> tabela
  c_nome constant jsonb := '{"cliente_id": "core.cliente", "cliente_uuid": "core.cliente", "pre_cadastro_uuid": "core.cliente",
    "produto_id": "core.produto", "relacionado_id": "core.produto", "pedido_id": "vendedor.pedido", "pedido_uuid": "vendedor.pedido",
    "orcamento_id": "vendedor.pedido", "visita_id": "core.visita", "deposito_id": "catalogo.deposito",
    "tabela_preco_id": "catalogo.tabela_preco", "rota_id": "core.rota", "rota_parada_id": "core.rota_parada",
    "no_id": "catalogo.catalogo_no", "usuario_id": "core.usuario", "vendedor_id": "core.usuario",
    "promotor_id": "core.usuario"}';
  -- colunas de posse: as únicas que levam a linha junto com o usuário (as de autoria ficam como histórico)
  c_posse constant text[] := array['usuario_id', 'vendedor_id', 'promotor_id'];
  -- do schema plataforma, só estas entram na cascata
  c_plataforma constant text[] := array['arquivo', 'usuario_perfil', 'usuario_modulo'];
  c_schemas constant text[] := array['core', 'catalogo', 'vendedor', 'promotor', 'pesquisa', 'treinamento', 'gestor', 'integracao', 'plataforma'];
  -- por entidade: as tabelas do Hub com a coluna entidade (as demais do Hub saem pela cascata das FKs)
  c_hub_entidade constant text[] := array['integracao.inativacao_auditoria', 'integracao.pendencia_inativacao',
    'integracao.lote', 'integracao.sessao_carga', 'integracao.registro_atual', 'integracao.cursor_entidade',
    'integracao.reconciliacao', 'integracao.coleta_execucao'];
  c_mapa constant jsonb := plataforma.mapa_limpeza_entidades();
  v_inteira constant boolean := p_entidades is null;
  v_entidades text[];
  v_afetadas text[];
  r record;
  n bigint;
  v_novos bigint;
  v_volta int := 0;
  t text;
begin
  if p_tenant is null or p_lote is null or p_lote !~ '^[0-9]{8}T[0-9]{6}Z(-[0-9a-f]{8})?$' then
    raise exception 'tenant ou lote inválido' using errcode = '22023';
  end if;
  if not v_inteira then
    v_entidades := plataforma.entidades_limpeza_ordenadas(p_entidades);
    if cardinality(p_entidades) = 0 or cardinality(v_entidades) <> cardinality(p_entidades) then
      raise exception 'entidades inválidas: vazia, repetida ou fora da lista' using errcode = '22023';
    end if;
  end if;
  perform set_config('app.tenant_id', p_tenant::text, true);
  if p_exigir_hub_parado then
    if not p_simular then
      perform 1 from integracao.conector c where c.tenant_id = p_tenant for update;
      perform 1 from integracao.lote l where l.tenant_id = p_tenant for update;
    end if;
    if exists (select 1 from integracao.lote l where l.tenant_id = p_tenant and l.status = 'processando') then
      raise exception 'lote do Hub em processamento nesta empresa: espere terminar (nada mudou)'
        using errcode = '55000', hint = 'ZERAR_HUB_PROCESSANDO';
    end if;
  end if;

  drop table if exists pg_temp._limpeza_alvo, pg_temp._limpeza_ref, pg_temp._limpeza_resumo;
  create temp table _limpeza_alvo (tabela text not null, id uuid not null, primary key (tabela, id)) on commit drop;
  create temp table _limpeza_resumo (ordem int, tabela text, modo text, linhas bigint) on commit drop;

  -- 1. raízes
  if v_inteira then
    insert into _limpeza_alvo select 'core.cliente', x.id from core.cliente x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'core.produto', x.id from core.produto x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'catalogo.catalogo_no', x.id from catalogo.catalogo_no x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'catalogo.tabela_preco', x.id from catalogo.tabela_preco x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'catalogo.deposito', x.id from catalogo.deposito x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'vendedor.forma_pagamento', x.id from vendedor.forma_pagamento x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'vendedor.prazo_pagamento', x.id from vendedor.prazo_pagamento x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'vendedor.transportadora', x.id from vendedor.transportadora x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'core.rota', x.id from core.rota x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'core.titulo', x.id from core.titulo x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'core.nota_erp', x.id from core.nota_erp x where x.tenant_id = p_tenant and x.deleted_at is null and x.external_id is not null;
    insert into _limpeza_alvo select 'vendedor.pedido', x.id from vendedor.pedido x where x.tenant_id = p_tenant and x.deleted_at is null;
  end if;
  if v_inteira or 'vendedor' = any (v_entidades) then
    insert into _limpeza_alvo select 'core.usuario', u.id from core.usuario u
     where u.tenant_id = p_tenant and u.deleted_at is null and u.perfil <> 'admin'
       and not exists (select 1 from plataforma.usuario_perfil up join plataforma.perfil pf on pf.tenant_id = up.tenant_id and pf.id = up.perfil_id
                        where up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null and pf.base = 'admin');
  end if;
  if v_inteira then
    foreach t in array c_hub || c_compat_hub || array['integracao.compat_cliente_mapa'] loop
      execute format('insert into _limpeza_alvo select %L, x.id from %s x where x.tenant_id = %L', t, t, p_tenant);
    end loop;
    foreach t in array c_derivados loop
      execute format('insert into _limpeza_alvo select %L, x.id from %s x where x.tenant_id = %L and x.deleted_at is null', t, t, p_tenant);
    end loop;
  else
    for r in select distinct x.tabela from jsonb_each(c_mapa) e cross join lateral jsonb_array_elements_text(e.value -> 'raizes') x(tabela)
              where e.key = any (v_entidades) and x.tabela <> 'core.usuario' order by 1 loop
      execute format('insert into _limpeza_alvo select %L, x.id from %s x where x.tenant_id = %L and x.deleted_at is null and x.external_id is not null on conflict do nothing',
                     r.tabela, r.tabela, p_tenant);
    end loop;
  end if;

  -- 2. cascata: referências (FK para o id, ou nome de coluna entre módulos) de tabelas do domínio com tenant_id, id e deleted_at
  create temp table _limpeza_ref on commit drop as
  with tabelas as (
    select c.oid, n.nspname || '.' || c.relname as nome
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname = any (c_schemas)
       and (n.nspname <> 'plataforma' or c.relname = any (c_plataforma))
       and not (n.nspname || '.' || c.relname) = any (c_fica)
       and (select count(*) from pg_attribute a where a.attrelid = c.oid and not a.attisdropped
             and a.attname in ('tenant_id', 'id', 'deleted_at')) = 3),
  por_fk as (
    select tb.nome as tabela, a.attname::text as coluna, fn.nspname || '.' || fc.relname as alvo
      from pg_constraint k
      join tabelas tb on tb.oid = k.conrelid
      join pg_class fc on fc.oid = k.confrelid join pg_namespace fn on fn.oid = fc.relnamespace
      cross join lateral unnest(k.conkey, k.confkey) as u(ck, fk)
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.ck
      join pg_attribute fa on fa.attrelid = k.confrelid and fa.attnum = u.fk
     where k.contype = 'f' and fa.attname = 'id' and a.attname <> 'tenant_id'),
  por_nome as (
    select tb.nome as tabela, a.attname::text as coluna, c_nome ->> a.attname::text as alvo
      from tabelas tb join pg_attribute a on a.attrelid = tb.oid and not a.attisdropped
     where c_nome ? a.attname::text and a.atttypid = 'uuid'::regtype)
  select distinct x.tabela, x.coluna, x.alvo from (select * from por_fk union all select * from por_nome) x
   where x.alvo <> 'core.usuario' or x.coluna = any (c_posse);

  <<cascata>> loop
    v_volta := 0;
    loop
      v_volta := v_volta + 1;
      v_novos := 0;
      for r in select f.tabela, f.coluna, f.alvo from _limpeza_ref f
                where exists (select 1 from _limpeza_alvo a where a.tabela = f.alvo) order by 1, 2 loop
        execute format('insert into _limpeza_alvo select %L, x.id from %s x where x.tenant_id = %L and x.%I in (select a.id from _limpeza_alvo a where a.tabela = %L) %s on conflict do nothing',
                       r.tabela, r.tabela, p_tenant, r.coluna, r.alvo,
                       case when r.tabela = any (c_fisico) then '' else 'and x.deleted_at is null' end);
        get diagnostics n = row_count;
        v_novos := v_novos + n;
      end loop;
      insert into _limpeza_alvo select 'plataforma.arquivo', x.id from plataforma.arquivo x
       where x.tenant_id = p_tenant and x.deleted_at is null and x.entidade_id in (select a.id from _limpeza_alvo a)
      on conflict do nothing;
      get diagnostics n = row_count;
      v_novos := v_novos + n;
      if not v_inteira then
        insert into _limpeza_alvo select 'vendedor.pedido', x.id from vendedor.pedido x
         where x.tenant_id = p_tenant and x.deleted_at is null
           and x.id in (select i.pedido_id from vendedor.pedido_item i
                         where i.tenant_id = p_tenant and i.id in (select a.id from _limpeza_alvo a where a.tabela = 'vendedor.pedido_item'))
        on conflict do nothing;
        get diagnostics n = row_count;
        v_novos := v_novos + n;
      end if;
      exit when v_novos = 0;
      if v_volta > 30 then raise exception 'cascata sem fim (mais de 30 voltas)'; end if;
    end loop;
    exit cascata when v_inteira;
    v_afetadas := array(select e.key from jsonb_each(c_mapa) e
                         where e.key = any (v_entidades)
                            or exists (select 1 from _limpeza_alvo a where e.value -> 'raizes' ? a.tabela));
    v_novos := 0;
    foreach t in array c_hub_entidade loop
      execute format('insert into _limpeza_alvo select %L, x.id from %s x where x.tenant_id = %L and x.entidade = any (%L::text[]) on conflict do nothing',
                     t, t, p_tenant, v_afetadas);
      get diagnostics n = row_count;
      v_novos := v_novos + n;
    end loop;
    exit cascata when v_novos = 0;
  end loop cascata;
  if exists (select 1 from _limpeza_alvo a where a.tabela like 'integracao.%' and not a.tabela = any (c_fisico)) then
    raise exception 'tabela do Hub fora de c_fisico: %',
      (select string_agg(distinct a.tabela, ', ') from _limpeza_alvo a where a.tabela like 'integracao.%' and not a.tabela = any (c_fisico));
  end if;

  -- 3. cópia (mesma transação) e execução; no simular, só a contagem do que o UPDATE e o DELETE pegariam
  if not p_simular and exists (select 1 from plataforma.limpeza_copia b where b.lote = p_lote) then
    raise exception 'lote % já existe na cópia', p_lote using errcode = '23505';
  end if;
  for r in select x.tabela, case when x.tabela = any (c_fisico) then 'fisico' else 'soft' end as modo,
                  coalesce(array_position(c_fisico, x.tabela), 100) as ordem
             from (select distinct a.tabela from _limpeza_alvo a) x order by 3, 1 loop
    if p_simular then
      execute format('select count(*) from %s x where x.tenant_id = %L %s and x.id in (select a.id from _limpeza_alvo a where a.tabela = %L)',
                     r.tabela, p_tenant, case when r.modo = 'soft' then 'and x.deleted_at is null' else '' end, r.tabela)
        into n;
      insert into _limpeza_resumo values (r.ordem, r.tabela, r.modo, n);
      continue;
    end if;
    execute format('insert into plataforma.limpeza_copia (lote, empresa_id, tabela, modo, linha)
                    select %L, %L, %L, %L, to_jsonb(x) from %s x
                     where x.tenant_id = %L and x.id in (select a.id from _limpeza_alvo a where a.tabela = %L)',
                   p_lote, p_tenant, r.tabela, r.modo, r.tabela, p_tenant, r.tabela);
    if r.modo = 'fisico' then
      execute format('delete from %s x where x.tenant_id = %L and x.id in (select a.id from _limpeza_alvo a where a.tabela = %L)', r.tabela, p_tenant, r.tabela);
    else
      execute format('update %s x set deleted_at = now(), updated_at = now()
                       where x.tenant_id = %L and x.deleted_at is null and x.id in (select a.id from _limpeza_alvo a where a.tabela = %L)', r.tabela, p_tenant, r.tabela);
    end if;
    get diagnostics n = row_count;
    insert into _limpeza_resumo values (r.ordem, r.tabela, r.modo, n);
  end loop;

  -- usuários que saem: o token de acesso cai na próxima requisição (autenticacao.ts confere a sessao_versao)
  if not p_simular then
    update core.usuario u set sessao_versao = u.sessao_versao + 1
     where u.tenant_id = p_tenant and u.id in (select a.id from _limpeza_alvo a where a.tabela = 'core.usuario');
  end if;

  -- 4. outbox: não publicado de registro que sai e, na empresa inteira, todo o do Hub
  if p_simular then
    select count(*) into n from plataforma.evento e
     where e.tenant_id = p_tenant and e.publicado_em is null and e.deleted_at is null
       and ((v_inteira and e.nome like 'integracao.%') or e.agregado_id in (select a.id from _limpeza_alvo a));
  else
    insert into plataforma.limpeza_copia (lote, empresa_id, tabela, modo, linha)
    select p_lote, p_tenant, 'plataforma.evento', 'soft', to_jsonb(e) from plataforma.evento e
     where e.tenant_id = p_tenant and e.publicado_em is null and e.deleted_at is null
       and ((v_inteira and e.nome like 'integracao.%') or e.agregado_id in (select a.id from _limpeza_alvo a));
    update plataforma.evento e set deleted_at = now(), updated_at = now()
     where e.tenant_id = p_tenant and e.publicado_em is null and e.deleted_at is null
       and ((v_inteira and e.nome like 'integracao.%') or e.agregado_id in (select a.id from _limpeza_alvo a));
    get diagnostics n = row_count;
  end if;
  insert into _limpeza_resumo values (200, 'plataforma.evento', 'soft', n);
  -- 5. filiais: ficam, sem a chave do ERP (empresa inteira ou filial na lista)
  if v_inteira or 'filial' = any (v_entidades) then
    if p_simular then
      select count(*) into n from core.filial f where f.tenant_id = p_tenant and f.deleted_at is null and f.external_id is not null;
    else
      insert into plataforma.limpeza_copia (lote, empresa_id, tabela, modo, linha)
      select p_lote, p_tenant, 'core.filial', 'filial', to_jsonb(f) from core.filial f
       where f.tenant_id = p_tenant and f.deleted_at is null and f.external_id is not null;
      update core.filial f set external_id = null where f.tenant_id = p_tenant and f.deleted_at is null and f.external_id is not null;
      get diagnostics n = row_count;
    end if;
    insert into _limpeza_resumo values (201, 'core.filial', 'filial', n);
  end if;
  -- 6. pacote de sync pronto -> substituido
  if p_simular then
    select count(*) into n from plataforma.sync_pacote s where s.tenant_id = p_tenant and s.situacao = 'pronto' and s.deleted_at is null;
  else
    insert into plataforma.limpeza_copia (lote, empresa_id, tabela, modo, linha)
    select p_lote, p_tenant, 'plataforma.sync_pacote', 'sync_pacote', to_jsonb(s) from plataforma.sync_pacote s
     where s.tenant_id = p_tenant and s.situacao = 'pronto' and s.deleted_at is null;
    update plataforma.sync_pacote s set situacao = 'substituido', substituido_em = now()
     where s.tenant_id = p_tenant and s.situacao = 'pronto' and s.deleted_at is null;
    get diagnostics n = row_count;
  end if;
  insert into _limpeza_resumo values (202, 'plataforma.sync_pacote', 'sync_pacote', n);
  -- 7. geração da base (0022)
  if not p_simular then
    perform plataforma.girar_geracao_base(p_tenant);
  end if;
  insert into _limpeza_resumo values (203, 'plataforma.tenant', 'girar', 1);

  return query select s.ordem, s.tabela, s.modo, s.linhas from _limpeza_resumo s order by s.ordem, s.tabela;
end
$$;

create or replace function plataforma.restaurar_limpeza(p_tenant uuid, p_lote text)
  returns table (r_tabela text, r_modo text, r_linhas bigint)
  language plpgsql volatile security invoker
  set search_path = pg_catalog, pg_temp
  as $$
declare
  r record;
  n bigint;
  -- o mesmo conjunto de c_fisico da limpar_cadastros, pais antes dos filhos
  v_fisico constant text[] := array['integracao.coleta_execucao', 'integracao.reconciliacao', 'integracao.cursor_entidade',
    'integracao.sessao_carga', 'integracao.sessao_carga_recebido', 'integracao.lote', 'integracao.lote_staging',
    'integracao.lote_linha_erro', 'integracao.registro_atual', 'integracao.pendencia_inativacao',
    'integracao.inativacao_auditoria', 'integracao.cliente_fila_erp', 'integracao.pedido_fila_erp',
    'integracao.pedido_retorno', 'integracao.pedido_retorno_erro', 'gestor.projecao_fato',
    'integracao.compat_cliente_mapa', 'integracao.compat_pedido_mapa',
    'integracao.compat_staging', 'integracao.compat_endpoint_metrica'];
  t text;
  v_zerar uuid;
begin
  if p_tenant is null or p_lote is null then
    raise exception 'restaurar_limpeza: tenant e lote obrigatórios' using errcode = '22023';
  end if;
  perform set_config('app.tenant_id', p_tenant::text, true);
  if not exists (select 1 from plataforma.limpeza_copia b where b.lote = p_lote and b.empresa_id = p_tenant) then
    raise exception 'lote % sem cópia para esta empresa', p_lote using errcode = 'P0002';
  end if;
  for r in select distinct b.tabela from plataforma.limpeza_copia b
            where b.lote = p_lote and b.empresa_id = p_tenant and b.modo = 'fisico' loop
    if not r.tabela = any (v_fisico) then raise exception 'tabela física fora da lista: %', r.tabela; end if;
  end loop;
  foreach t in array v_fisico loop
    execute format('insert into %1$s select (jsonb_populate_record(null::%1$s, b.linha)).* from plataforma.limpeza_copia b
                     where b.lote = %2$L and b.empresa_id = %3$L and b.tabela = %4$L and b.modo = ''fisico''', t, p_lote, p_tenant, t);
    get diagnostics n = row_count;
    if n > 0 then r_tabela := t; r_modo := 'fisico'; r_linhas := n; return next; end if;
  end loop;
  for r in select distinct b.tabela from plataforma.limpeza_copia b
            where b.lote = p_lote and b.empresa_id = p_tenant and b.modo = 'soft' order by 1 loop
    execute format('update %1$s t set deleted_at = (b.linha->>''deleted_at'')::timestamptz, updated_at = now()
                      from plataforma.limpeza_copia b
                     where b.lote = %2$L and b.empresa_id = %3$L and b.tabela = %4$L and b.modo = ''soft''
                       and t.tenant_id = b.empresa_id and t.id = (b.linha->>''id'')::uuid', r.tabela, p_lote, p_tenant, r.tabela);
    get diagnostics n = row_count;
    r_tabela := r.tabela; r_modo := 'soft'; r_linhas := n; return next;
  end loop;
  update core.filial f set external_id = b.linha->>'external_id', updated_at = now()
    from plataforma.limpeza_copia b
   where b.lote = p_lote and b.empresa_id = p_tenant and b.modo = 'filial'
     and f.tenant_id = b.empresa_id and f.id = (b.linha->>'id')::uuid;
  get diagnostics n = row_count;
  r_tabela := 'core.filial'; r_modo := 'filial'; r_linhas := n; return next;
  perform plataforma.girar_geracao_base(p_tenant);
  r_tabela := 'plataforma.tenant'; r_modo := 'girar'; r_linhas := 1; return next;
  update plataforma.zerar_empresa z set desfeito_em = now()
   where z.lote = p_lote and z.empresa_id = p_tenant and z.situacao = 'concluido' and z.desfeito_em is null
  returning z.id into v_zerar;
  if v_zerar is not null then
    perform plataforma.sa_registrar_auditoria(null, null, null, null, p_tenant, 'tenant.zerar_desfeito',
      jsonb_build_object('zerar_id', v_zerar, 'lote', p_lote));
  end if;
end
$$;
