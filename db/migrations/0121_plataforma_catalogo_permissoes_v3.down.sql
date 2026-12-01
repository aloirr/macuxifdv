-- 0121_plataforma_catalogo_permissoes_v3 (down) — volta ao catálogo v2 (0108/0109) e aos 2 modelos de e-mail:
-- 1. catalogo_aplicado de todo tenant volta de versao 3 a 2 (a mesma linha);
-- 2. as concessões das 2 chaves que só a v3 tem (conta_exclusao.pedir e conta_exclusao.decidir) saem com soft delete (a v2 não
--    as conhece). Perda documentada: a concessão dada ou tirada pela API depois da 0121 se perde; volte antes o código da v3
--    (CATALOGO_PERMISSOES_VERSAO = 2), senão todo tenant fica no motor 'base' da API até a v3 voltar;
-- 3. a gêmea plataforma.permissoes_legado_do_perfil volta a ler o modelo v2 (o corpo da 0108);
-- 4. ligar_leitura_por_concessao volta ao corpo da 0109 (aplicar_catalogo_v2) e aplicar_catalogo_v3 é apagada;
-- 5. as linhas versao 3 de plataforma.modelo_permissao são apagadas (catálogo da plataforma; a v1 e a v2 ficam);
-- 6. o check email_saida_modelo_valido volta a ('acesso_inicial', 'nova_senha'). Perda documentada: as linhas de
--    plataforma.email_saida dos 3 modelos da exclusão da conta são APAGADAS antes (as pendentes não saem mais; as enviadas eram
--    só o controle do despacho, sem o endereço em claro).
update plataforma.catalogo_aplicado set versao = 2 where versao = 3;

update plataforma.perfil_concessao c set deleted_at = now()
 where c.deleted_at is null
   and c.chave in (select m3.chave from plataforma.modelo_permissao m3
                    where m3.versao = 3
                      and not exists (select 1 from plataforma.modelo_permissao m2 where m2.versao = 2 and m2.chave = m3.chave));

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
        from p join plataforma.modelo_permissao m on m.versao = 2 and m.modelo = p.base and m.deleted_at is null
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
  perform plataforma.aplicar_catalogo_v2(p_tenant);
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

drop function if exists plataforma.aplicar_catalogo_v3(uuid);

delete from plataforma.modelo_permissao where versao = 3;

delete from plataforma.email_saida
 where modelo in ('conta_exclusao_recebida', 'conta_exclusao_recusada', 'conta_exclusao_executada');
alter table plataforma.email_saida drop constraint email_saida_modelo_valido;
alter table plataforma.email_saida add constraint email_saida_modelo_valido check (modelo in ('acesso_inicial', 'nova_senha'));
