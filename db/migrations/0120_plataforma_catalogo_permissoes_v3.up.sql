-- 0120_plataforma_catalogo_permissoes_v3 (up) — T-0221 (Play Store, PS1; desenho docs/desenho/T-0221.md; ADR 0088; RN-CORE-97).
-- Catálogo de permissões versão 3 do SDK (CATALOGO_PERMISSOES_VERSAO = 3) no molde da 0108, e os 3 modelos de e-mail da
-- exclusão da conta. Número PROVISÓRIO: segue a 0119 (do mesmo lote) e a ordem de merge (R-20261115-140000); o gerente confirma.
-- Dicionário: docs/banco/plataforma.md ("0120 — catálogo de permissões v3"). Teste: db/testes/catalogo-v3.db.test.ts.
--
-- O catálogo v3 = o v2 + 2 chaves do Core, sem nível e sem alvos, nos perfis das ações do manifesto (modules/core/manifest.ts):
--   conta_exclusao.pedir     os 7 modelos (todo perfil autenticado; o promotor também: não é pedido de venda)
--   conta_exclusao.decidir   modelo admin
--
-- 1. plataforma.modelo_permissao versão 3 = linhasDosModelos(modelosDePerfil(manifestos), 3): as 440 linhas da v2 (438 da 0108 + 2 da 0118) (copiadas da
--    própria tabela; a v2 fica congelada) + as 8 das chaves novas = 448 (vendedor 30, promotor 34, supervisor 59, gerente 73,
--    analista 105, assistente 27, admin 120). Id plataforma.uuid_de_chave('plataforma.modelo_permissao:3:<modelo>:<chave>').
--    A v1 e a v2 ficam (histórico e caminho de volta). db/testes/perfis-sem-base-equivalencia-sdk.db.test.ts compara com o SDK.
-- 2. plataforma.permissoes_legado_do_perfil (a gêmea, corpo da 0108) passa a ler o modelo v3. Com ela, concessoes_derivadas,
--    o espelho da 0107, conferir_perfis_sem_base e a derivação de um tenant ainda não derivado ficam coerentes com a v3.
-- 3. plataforma.aplicar_catalogo_v3(tenant) -> 'aplicado' | 'ja_aplicado' | 'sem_catalogo'. Sem EXECUTE para ninguém. Trava
--    do tenant (a de migrar_perfis_sem_base). Roda antes aplicar_catalogo_v2 (tenant ainda na v1 passa pela v2). Tenant
--    derivado (perfis_derivados: 'concessao' ou 'legado' sem conflito para_tenant): todo perfil vivo ganha cada chave nova que
--    concessoes_derivadas(perfil, cargo) dá, isto é, conforme o modelo v3 da base (pedir: todos; decidir: base admin), sem
--    mudar nenhuma outra concessão. Tenant não derivado: só a versão. Por fim catalogo_aplicado passa de versao 2 a 3 (a mesma
--    linha). Sem isso, todo tenant em 'concessao' com a versão 2 voltaria ao motor 'base' da API (motorDePermissao: versão
--    aplicada < versão do código). A leitura ('legado' | 'concessao') não muda. Idempotente.
-- 4. plataforma.ligar_leitura_por_concessao (0109) passa a chamar aplicar_catalogo_v3 no lugar de aplicar_catalogo_v2: tenant
--    novo (tenant_semear_concessoes, que não muda) e tenant parado que for ligado depois nascem na v3; a conferência compara a
--    gêmea v3 com as concessões da v3.
-- 5. plataforma.email_saida: o check email_saida_modelo_valido aceita mais 3 modelos (packages/platform-sdk/src/email/modelos.ts,
--    nomes do gerente-projetos): conta_exclusao_recebida (pedido recebido), conta_exclusao_recusada (recusado, com o motivo) e
--    conta_exclusao_executada (conta excluída). Só amplia: nenhuma linha de hoje fica inválida.
-- 6. Rodada em todos os tenants (bloco no fim), com raise notice da contagem por resultado (sem dado pessoal).
-- Não muda a lista de funções sa_* nem o kit do Conector; nenhuma função SECURITY DEFINER nova.
--
-- Caminho de volta: 0120_plataforma_catalogo_permissoes_v3.down.sql (catalogo_aplicado volta a 2, as concessões das 2 chaves
-- saem com soft delete, a gêmea volta a ler a v2, ligar_leitura_por_concessao volta ao corpo da 0109, aplicar_catalogo_v3 sai,
-- a v3 do modelo é apagada e o check do e-mail volta aos 2 modelos, apagando antes as linhas dos 3 modelos novos).

-- 1. Modelo v3 ---------------------------------------------------------------------------------------------------------------
insert into plataforma.modelo_permissao (id, versao, modelo, cargo, chave, nivel, alvos)
select plataforma.uuid_de_chave('plataforma.modelo_permissao:3:' || m.modelo || ':' || m.chave), 3, m.modelo, m.cargo, m.chave,
       m.nivel, m.alvos
  from plataforma.modelo_permissao m
 where m.versao = 2 and m.deleted_at is null
union all
select plataforma.uuid_de_chave('plataforma.modelo_permissao:3:' || v.modelo || ':' || v.chave), 3, v.modelo, v.cargo, v.chave,
       null, null
  from (values
  ('vendedor', 'vendedor', 'conta_exclusao.pedir'),
  ('promotor', 'promotor', 'conta_exclusao.pedir'),
  ('supervisor', 'supervisor', 'conta_exclusao.pedir'),
  ('gerente', 'gerente', 'conta_exclusao.pedir'),
  ('analista', 'administrativo', 'conta_exclusao.pedir'),
  ('assistente', 'administrativo', 'conta_exclusao.pedir'),
  ('admin', 'administrativo', 'conta_exclusao.decidir'),
  ('admin', 'administrativo', 'conta_exclusao.pedir')
  ) as v (modelo, cargo, chave)
on conflict (id) do nothing;

-- 2. Gêmea de resolverPerfil no modelo v3 (o corpo da 0108 com versao = 3; grants mantidos) --------------------------------
create or replace function plataforma.permissoes_legado_do_perfil(p_perfil uuid, p_parametros boolean default false) returns jsonb
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with p as (
      select pf.tenant_id, pf.id, pf.base,
             plataforma.teto_escopo_do_cargo(plataforma.cargo_da_base(pf.base)) as teto
        from plataforma.perfil pf where pf.id = p_perfil
    ),
    fab as (
      select m.chave, m.nivel, m.alvos
        from p join plataforma.modelo_permissao m on m.versao = 3 and m.modelo = p.base and m.deleted_at is null
    ),
    sob as (
      select s.chave, s.concedida, s.nivel, s.alvos
        from p join plataforma.perfil_permissao s on s.tenant_id = p.tenant_id and s.perfil_id = p.id and s.deleted_at is null
    ),
    res as (
      select f.chave, f.nivel, f.alvos from fab f where not exists (select 1 from sob s where s.chave = f.chave)
      union all
      select s.chave, coalesce(s.nivel, f.nivel, case when s.chave = 'dados.escopo' then 'proprio' end), coalesce(s.alvos, f.alvos)
        from sob s left join fab f on f.chave = s.chave
       where s.concedida
    ),
    travado as (
      select r.chave,
             case when r.chave <> 'dados.escopo' then r.nivel
                  when r.nivel is null or r.nivel not in ('proprio', 'carteira', 'equipe', 'equipes_abaixo', 'tenant') then 'carteira'
                  when array_position(array['proprio', 'carteira', 'equipe', 'equipes_abaixo', 'tenant'], r.nivel)
                       > array_position(array['proprio', 'carteira', 'equipe', 'equipes_abaixo', 'tenant'], p.teto) then p.teto
                  else r.nivel end as nivel,
             r.alvos
        from res r cross join p
       where not (r.chave = 'acesso.bko' and p.base in ('vendedor', 'promotor', 'supervisor'))
         and not (r.chave = 'acesso.portal' and p.base <> 'admin')
         and not (p.base = 'promotor' and r.chave ~ '^pedido(_[a-z0-9_]+)?\.' and split_part(r.chave, '.', 2) <> 'ver')
    ),
    par as (
      select coalesce((select pr.valor <> 'false'::jsonb from plataforma.parametro pr
                        where pr.tenant_id = p.tenant_id and pr.modulo = 'core' and pr.chave = 'promotor_ve_pedidos'
                          and pr.deleted_at is null limit 1), true) as ve_pedidos,
             coalesce((select pr.valor = 'true'::jsonb from plataforma.parametro pr
                        where pr.tenant_id = p.tenant_id and pr.modulo = 'catalogo' and pr.chave = 'promotor_ve_preco_estoque'
                          and pr.deleted_at is null limit 1), false) as ve_preco,
             p.base
        from p
    ),
    ajustado as (
      select t.chave, t.nivel, t.alvos
        from travado t cross join par
       where not (p_parametros and t.chave = 'produto.ver_preco_estoque')
         and not (p_parametros and par.base = 'promotor' and t.chave = 'pedido.ver' and not par.ve_pedidos)
      union all
      select 'produto.ver_preco_estoque', null, null
        from par
       where p_parametros and (par.base <> 'promotor' or par.ve_preco)
    )
    select case when exists (select 1 from p) then
             coalesce((select jsonb_object_agg(a.chave, jsonb_strip_nulls(jsonb_build_object('nivel', a.nivel, 'alvos', to_jsonb(a.alvos))))
                         from ajustado a), '{}'::jsonb)
           end
  $$;

-- 3. Aplicação da v3 a um tenant ---------------------------------------------------------------------------------------------
create function plataforma.aplicar_catalogo_v3(p_tenant uuid) returns text
  language plpgsql volatile
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_novas text[];
  r record;
begin
  if p_tenant is null then
    raise exception 'aplicar_catalogo_v3: p_tenant obrigatório' using errcode = '22004';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('plataforma.migrar_perfis_sem_base:' || p_tenant::text, 0));
  -- tenant ainda na v1 passa antes pela v2 (a mesma trava, reentrante na transação)
  perform plataforma.aplicar_catalogo_v2(p_tenant);
  if not exists (select 1 from plataforma.catalogo_aplicado c where c.tenant_id = p_tenant and c.deleted_at is null) then
    return 'sem_catalogo';
  end if;
  if not exists (select 1 from plataforma.catalogo_aplicado c where c.tenant_id = p_tenant and c.deleted_at is null and c.versao < 3) then
    return 'ja_aplicado';
  end if;
  -- as chaves que a v3 traz (as 2 desta migração), lidas do próprio modelo
  select coalesce(array_agg(distinct m3.chave order by m3.chave), '{}') into v_novas
    from plataforma.modelo_permissao m3
   where m3.versao = 3 and m3.deleted_at is null
     and not exists (select 1 from plataforma.modelo_permissao m2 where m2.versao = 2 and m2.chave = m3.chave and m2.deleted_at is null);
  if plataforma.perfis_derivados(p_tenant) then
    for r in select p.id, p.cargo from plataforma.perfil p where p.tenant_id = p_tenant and p.deleted_at is null order by p.id loop
      perform plataforma.sincronizar_concessoes(r.id,
        plataforma.concessoes_do_perfil(r.id)
        || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(plataforma.concessoes_derivadas(r.id, r.cargo)) e
                      where e.key = any (v_novas)), '{}'::jsonb));
    end loop;
  end if;
  update plataforma.catalogo_aplicado c set versao = 3
   where c.tenant_id = p_tenant and c.deleted_at is null and c.versao < 3;
  return 'aplicado';
end
$$;
revoke all on function plataforma.aplicar_catalogo_v3(uuid) from public;

-- 4. Troca de leitura (0109) com a v3 (o corpo da 0109 com aplicar_catalogo_v3) ---------------------------------------------
create or replace function plataforma.ligar_leitura_por_concessao(p_tenant uuid) returns text
  language plpgsql volatile
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_r text;
begin
  if p_tenant is null then
    raise exception 'ligar_leitura_por_concessao: p_tenant obrigatório' using errcode = '22004';
  end if;
  if not exists (select 1 from plataforma.tenant t where t.id = p_tenant) then
    return 'sem_tenant';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('plataforma.migrar_perfis_sem_base:' || p_tenant::text, 0));
  if plataforma.leitura_de_perfis(p_tenant) = 'concessao' then
    return 'ja_ligado';
  end if;
  v_r := plataforma.migrar_perfis_sem_base(p_tenant);
  perform plataforma.aplicar_catalogo_v3(p_tenant);
  if v_r <> 'derivado' or not plataforma.perfis_derivados(p_tenant) then
    return 'parado';
  end if;
  -- conferência do plano §4.1, usuário por usuário: diferença = defeito da derivação, a migração inteira volta
  if exists (select 1 from plataforma.conferir_perfis_sem_base(p_tenant) x where x.tipo = 'DIFERENCA') then
    raise exception 'ligar_leitura_por_concessao: acesso por concessão diferente do de hoje para algum usuário (tenant %)', p_tenant
      using errcode = '23514', constraint = 'perfis_sem_base_conferencia', hint = 'RN-CORE-35';
  end if;
  update plataforma.catalogo_aplicado c set leitura = 'concessao', aplicado_em = now()
   where c.tenant_id = p_tenant and c.deleted_at is null and c.leitura = 'legado';
  return 'ligado';
end
$$;
revoke all on function plataforma.ligar_leitura_por_concessao(uuid) from public;

-- 5. Modelos de e-mail da exclusão da conta -----------------------------------------------------------------------------------
alter table plataforma.email_saida drop constraint email_saida_modelo_valido;
alter table plataforma.email_saida add constraint email_saida_modelo_valido
  check (modelo in ('acesso_inicial', 'nova_senha', 'conta_exclusao_recebida', 'conta_exclusao_recusada', 'conta_exclusao_executada'));

-- 6. Rodada em todos os tenants ----------------------------------------------------------------------------------------------
do $$
declare
  v_t uuid;
  v_r text;
  v_aplicados integer := 0;
  v_outros integer := 0;
begin
  for v_t in select t.id from plataforma.tenant t order by t.id loop
    v_r := plataforma.aplicar_catalogo_v3(v_t);
    if v_r = 'aplicado' then
      v_aplicados := v_aplicados + 1;
    else
      v_outros := v_outros + 1;
    end if;
  end loop;
  raise notice '0120: catálogo v3 aplicado em % tenant(s); % sem mudança', v_aplicados, v_outros;
end
$$;
