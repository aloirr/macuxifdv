-- 0115_core_hierarquia_superior_acesso_carteira (up) — v1.0.46, T-0214. Decisão: ADR 0081
-- (docs/decisoes/0081-hierarquia-por-superior-imediato-e-acesso-ao-sistema.md); desenho docs/desenho/T-0214.md §3.1.
-- RN-CORE-83 (superior imediato), RN-CORE-84 (gerente herdado), RN-CORE-85 (acessa o sistema), RN-CORE-87 (histórico da
-- carteira), RN-CORE-88 (fotografia na meta); mantém RN-CORE-04, RN-CORE-35, RN-CORE-56 e RN-PLA-02/04.
-- Dicionário: docs/banco/core.md e docs/banco/plataforma.md ("0115"). Teste: db/testes/hierarquia-superior.db.test.ts. Diagnóstico:
-- db/scripts/diagnostico-0115.sql.
--
-- 1. core.usuario.superior_id (uuid nulo): FONTE da hierarquia. FK composta usuario_superior_fk (mesmo tenant), CHECK
--    usuario_superior_nao_proprio, índice usuario_superior_ix (tenant_id, superior_id) dos vivos. Os cargos aceitos como
--    superior (vendedor -> supervisor ou gerente, Q1 = sim; promotor -> supervisor ou gerente; supervisor -> gerente; gerente ->
--    gerente; administrativo -> gerente ou administrativo) são regra do domain/API do Core (RN-CORE-83, 422); o banco garante
--    só o mesmo tenant, nunca o próprio e a ausência de ciclo (I4).
--    Backfill sem perda: a derivação da view da 0069 (core.superior_pela_equipe): quem chefia equipe viva e ativa (a de menor
--    id) -> o responsável da equipe-pai viva dela; os demais -> o responsável da equipe viva de equipe_id; equipe sem
--    responsável -> o da equipe-pai viva, subindo até achar um (core.responsavel_acima, teto de 10 níveis; assim o gerente
--    herdado é o gerente_id que a 0069 dava pela equipe-pai); nunca o próprio.
--    Ciclo herdado de equipes (dado corrompido): o superior do membro de menor id do ciclo fica nulo (raise notice com a
--    contagem; a consulta 2 do diagnóstico lista). A view antiga fica guardada em public.hierarquia_conferencia_0115 (conferência;
--    sai numa migração futura) e as diferenças com a nova saem na consulta 1 do diagnóstico. A migração NÃO para por diferença.
-- 2. core.usuario.acessa_sistema (boolean not null default true): sem acesso não entra (app, BKO, portal), não conta licença
--    nem como admin. Backfill: false só para quem nunca entrou e não tem como entrar sem ação do admin (sem senha, sem senha
--    temporária, sem último login e sem convite vivo), exceto quem hoje conta como admin com a gestão do acesso (último admin).
--    Os 2 backfills não mexem em updated_at (gatilho usuario_updated_at desligado só nos UPDATEs): o aparelho não puxa todos os
--    usuários de novo por causa da 0115; o Core anda o updated_at quando passar a mandar superior_id no sync (etapa B).
-- 3. Projeção core.equipe <- superior_id (I1 a I4 do desenho), conferida no COMMIT por gatilhos de restrição ADIADOS
--    (SECURITY DEFINER, como os da 0069: o COMMIT de uma sa_* do macuxi_portal não tem acesso a core):
--      usuario_projetar_hierarquia        core.usuario: insert; update de superior_id, perfil, ativo, deleted_at (equipe_id
--                                         gravado pelo jeito antigo vira superior_id na tradução, abaixo)
--      usuario_perfil_projetar_hierarquia plataforma.usuario_perfil: insert; update de perfil_id, deleted_at
--      perfil_projetar_hierarquia         plataforma.perfil: update de cargo
--    core.projetar_hierarquia(tenant, usuarios) — para os usuários dados e os subordinados diretos deles, vivos:
--      I4 sem ciclo: subir por superior_id termina em até 10 passos sem repetir (23514 usuario_superior_ciclo, hint RN-CORE-83);
--      linha já coerente (o superior que a equipe dá = superior_id, e supervisor/gerente chefiando equipe) = nada muda;
--      I2 supervisor ou gerente: chefia uma equipe viva e ativa (a de menor id; sem nenhuma, cria a de id
--         uuid_de_chave(tenant:core.equipe:usuario), nome "Equipe de <nome curto ou nome>"); equipe_pai_id = a equipe chefiada
--         pelo superior (nula sem superior); equipe_id = a dele;
--      I1 vendedor ou promotor: equipe_id = a equipe chefiada pelo superior (nula sem superior);
--      I3 administrativo: equipe_id nulo.
--    COMPATIBILIDADE (premissa do banco-dados, não estava no desenho): até a etapa B o código do Core (hierarquia-cadastro.ts,
--    vinculo-erp.ts), a fixture e os seeds gravam a hierarquia pela equipe. Para eles continuarem certos, a gravação "pelo jeito
--    antigo" é traduzida para superior_id na hora (gatilhos IMEDIATOS, SECURITY DEFINER: a exclusão do tenant
--    pelo papel de manutenção e as sa_* também gravam core.equipe/core.usuario; só o tenant da linha):
--      usuario_hierarquia_legado (BEFORE insert/update de equipe_id em core.usuario): equipe_id gravado sem superior_id na mesma
--        gravação -> superior_id = core.superior_pela_equipe (insert: só se superior_id veio nulo);
--      equipe_hierarquia_legado (AFTER insert/update de responsavel_id, equipe_pai_id, deleted_at, ativo em core.equipe): refaz
--        o superior_id do responsável antigo e do novo, dos membros e dos responsáveis das equipes-filhas (e, nas filhas sem
--        responsável, descendo, dos membros e dos responsáveis das filhas delas).
--    As gravações da própria projeção passam a marca app.hierarquia_projecao = '1' (set_config local) e não voltam pela
--    tradução. Quando o Core gravar só superior_id (etapa B), a tradução deixa de ser usada; sai numa migração futura.
--    O nome e o ativo de core.equipe continuam editáveis pelo BKO.
--    usuario_conferir_promotor (0069) passa a disparar também em update de superior_id (a view lê superior_id), e
--    core.conferir_promotores sai logo quando o tenant não tem promotor vivo, ativo e com equipe (desempenho da carga).
-- 4. View core.v_usuario_hierarquia (create or replace; mesmas 9 colunas, na mesma ordem e com o mesmo sentido + superior_id e
--    acessa_sistema no fim): supervisor_id = o superior do vendedor ou do promotor quando o cargo dele é supervisor; gerente_id
--    = o gerente herdado (RN-CORE-84: o 1º de cargo gerente, vivo, subindo por superior_id a partir do superior; teto de 10
--    níveis, sem laço em dado corrompido); updated_at = o maior entre usuário, vínculo, perfil, equipe e a cadeia de superiores.
--    security_invoker; select ao macuxi_app (como na 0069). Auxiliares (invoker, stable, EXECUTE do macuxi_app):
--    core.cadeia_de_superiores(tenant, usuario) e core.fotografia_da_hierarquia(tenant, usuario) -> (supervisor_id, gerente_id)
--    (RN-CORE-88: supervisor = o próprio se supervisor, senão o superior se supervisor; gerente = o próprio se gerente, senão o
--    herdado); cargo_do_usuario (lida pela fotografia). Internas sem EXECUTE para ninguém: equipe_chefiada_por,
--    responsavel_acima, superior_pela_equipe, situacao_da_cadeia,
--    projetar_hierarquia e as funções dos gatilhos.
-- 5. core.carteira_movimento (nova): histórico da carteira, só acréscimo (RN-CORE-87). Único carteira_movimento_uk (tenant,
--    operacao_id, cliente, usuario, papel, efeito) = idempotência; índices por cliente, por usuário (ocorrido_em desc) e por
--    operação. RLS forçado (isolamento_tenant, manutencao, leitura); macuxi_app só SELECT e INSERT (imutável). Fora do sync.
--    Backfill: cada core.carteira vira 'entrou' em coalesce(inicio, created_at) e a apagada também 'saiu' em deleted_at;
--    operacao 'migracao', origem 'sistema', operacao_id = uuid_de_chave(tenant:migracao-0115:carteira.id).
-- 6. core.meta.supervisor_id e gerente_id (uuid nulos, FKs compostas para core.usuario; índices meta_supervisor_ix e
--    meta_gerente_ix dos vivos): fotografia (RN-CORE-88). Backfill das metas vivas pela hierarquia do dia (fotografia_da_
--    hierarquia), sem mexer em updated_at (meta_updated_at desligado só no UPDATE). Fora do pull do app.
-- 7. Plataforma: licencas_em_uso (0109) não conta quem está sem acesso, nos 2 caminhos; usuario_admin_com_gestao (0109) não
--    conta quem está sem acesso; usuario_conferir_acesso (0109) confere o último admin também quando o acesso sai (gatilho
--    recriado com acessa_sistema; tirar o acesso do último admin = 23514 tenant_ultimo_admin); usuario_entra_no_portal (0046)
--    recusa quem está sem acesso. Recriadas com o mesmo security e search_path de antes; conferência no fim.
-- 8. carteira.editar nos modelos supervisor e gerente (decisão do gerente-projetos, H5 do dono do produto: "supervisor transfere
--    carteira só na equipe dele; gerente também"; o escopo é da API, RN-CORE-89/90). O manifesto do Core dá a ação aos 2
--    cargos, então plataforma.modelo_permissao versão 2 (a do SDK, CATALOGO_PERMISSOES_VERSAO = 2) ganha 2 linhas (supervisor
--    e gerente, sem nível e sem alvos; id uuid_de_chave('plataforma.modelo_permissao:2:<modelo>:carteira.editar')): 440 linhas
--    (supervisor 58, gerente 72). Tenant novo: tenant_semear_concessoes (0108) deriva da v2 e já nasce com a chave.
--    Tenants que existem, derivados (perfis_derivados, 0106): a concessão carteira.editar (id determinístico de
--    sincronizar_concessoes; a apagada volta) entra, em 'legado', em todo perfil vivo de cargo supervisor ou gerente que a
--    deriva (concessoes_derivadas: o acesso de hoje pela base, com as sobreposições), como na 0108; em 'concessao', só nos
--    perfis de fábrica supervisor e gerente (o personalizado é do admin). Raise notice com a contagem (sem dado pessoal).
--
-- RLS: core.carteira_movimento com isolamento_tenant, manutencao e leitura; nenhum grant ao macuxi_worker nem ao macuxi_portal.
-- macuxi_leitura: SELECT nas 2 colunas novas de core.usuario (SELECT por coluna desde a 0078) e em core.carteira_movimento.
-- Volume: usuários por tenant em centenas (cadeia de até 10); movimentos = 1 a 2 por vínculo da carteira + as operações.
--
-- Caminho de volta: 0115_core_hierarquia_superior_acesso_carteira.down.sql — apaga os gatilhos e as funções da projeção e da
-- tradução, volta usuario_conferir_promotor (0069), a view (0069), licencas_em_uso, usuario_admin_com_gestao e
-- usuario_conferir_acesso (0109) e usuario_entra_no_portal (0046) aos textos de antes; apaga core.carteira_movimento (o
-- HISTÓRICO NOVO SE PERDE: o que veio da migração é refeito no próximo up; o gravado pela API não volta), a tabela de
-- conferência (public.hierarquia_conferencia_0115), as colunas da meta e as 2 colunas de core.usuario; as 2 linhas de
-- carteira.editar da v2 saem e a concessão carteira.editar dos perfis de cargo supervisor e gerente sai com soft delete. core.equipe
-- e equipe_id ficam como estão: a projeção os manteve coerentes, então o modelo da 0069 volta a funcionar sem perda. Volte antes o código do Core que lê as colunas novas.

-- 0. Conferências adiadas pendentes rodam agora (ALTER TABLE recusa tabela com evento de gatilho pendente, 55006) ---------------
set constraints all immediate;

-- 1. Colunas em core.usuario ----------------------------------------------------------------------------------------------------
alter table core.usuario add column superior_id uuid;
alter table core.usuario add column acessa_sistema boolean not null default true;
alter table core.usuario add constraint usuario_superior_fk foreign key (tenant_id, superior_id) references core.usuario (tenant_id, id);
alter table core.usuario add constraint usuario_superior_nao_proprio check (superior_id is null or superior_id <> id);
create index usuario_superior_ix on core.usuario (tenant_id, superior_id) where deleted_at is null;
grant select (superior_id, acessa_sistema) on core.usuario to macuxi_leitura;

-- 2. Funções de leitura da árvore (invoker, sob a RLS de quem chama) -------------------------------------------------------------------

-- cargo do perfil vivo do usuário (um por usuário, RN-CORE-54); o mesmo vínculo que a view lê
create function core.cargo_do_usuario(p_tenant uuid, p_usuario uuid) returns text
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    select p.cargo
      from plataforma.usuario_perfil up
      join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
     where up.tenant_id = p_tenant and up.usuario_id = p_usuario and up.deleted_at is null
     order by up.id
     limit 1
  $$;
revoke all on function core.cargo_do_usuario(uuid, uuid) from public;
grant execute on function core.cargo_do_usuario(uuid, uuid) to macuxi_app;

-- a equipe viva e ativa chefiada pelo usuário (com mais de uma, a de menor id, como equipeChefiadaPor do Core)
create function core.equipe_chefiada_por(p_tenant uuid, p_usuario uuid) returns uuid
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    select e.id
      from core.equipe e
     where e.tenant_id = p_tenant and e.responsavel_id = p_usuario and e.deleted_at is null and e.ativo
     order by e.id
     limit 1
  $$;
revoke all on function core.equipe_chefiada_por(uuid, uuid) from public;

-- o 1º responsável subindo a árvore de equipes a partir de p_equipe (viva): a própria equipe; sem responsável, a equipe-pai viva,
-- e assim por diante (teto de 10 níveis, para na repetição); nunca o próprio usuário (achar ele = nulo)
create function core.responsavel_acima(p_tenant uuid, p_equipe uuid, p_usuario uuid) returns uuid
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    with recursive s (responsavel_id, equipe_pai_id, n, caminho) as (
      select e.responsavel_id, e.equipe_pai_id, 1, array[e.id]
        from core.equipe e
       where e.tenant_id = p_tenant and e.id = p_equipe and e.deleted_at is null
      union all
      select p.responsavel_id, p.equipe_pai_id, s.n + 1, s.caminho || p.id
        from s
        join core.equipe p on p.tenant_id = p_tenant and p.id = s.equipe_pai_id and p.deleted_at is null
       where s.responsavel_id is null and s.n < 10 and not (p.id = any(s.caminho))
    )
    select nullif(s.responsavel_id, p_usuario)
      from s
     where s.responsavel_id is not null
     order by s.n
     limit 1
  $$;
revoke all on function core.responsavel_acima(uuid, uuid, uuid) from public;

-- o superior que a árvore de equipes dá (a derivação da view da 0069, sem perder o gerente): chefe -> o 1º responsável a partir
-- da equipe-pai da equipe que chefia; os demais -> o 1º responsável a partir da equipe de p_equipe (equipe sem responsável: o da
-- equipe-pai, como o gerente_id da 0069); nunca o próprio
create function core.superior_pela_equipe(p_tenant uuid, p_usuario uuid, p_equipe uuid) returns uuid
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    select case
             when core.equipe_chefiada_por(p_tenant, p_usuario) is not null then
               core.responsavel_acima(p_tenant,
                 (select e.equipe_pai_id from core.equipe e
                   where e.tenant_id = p_tenant and e.id = core.equipe_chefiada_por(p_tenant, p_usuario)),
                 p_usuario)
             else core.responsavel_acima(p_tenant, p_equipe, p_usuario)
           end
  $$;
revoke all on function core.superior_pela_equipe(uuid, uuid, uuid) from public;

-- I4: subir por superior_id a partir do usuário. null = termina em até 10 passos sem repetir; 'ciclo' = volta ao próprio;
-- 'ciclo_acima' = entra num ciclo de outros; 'fundo' = mais de 10 níveis
create function core.situacao_da_cadeia(p_tenant uuid, p_usuario uuid) returns text
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    with recursive c (atual, n, caminho) as (
      select u.superior_id, 1, array[u.id]
        from core.usuario u
       where u.tenant_id = p_tenant and u.id = p_usuario and u.superior_id is not null
      union all
      select s.superior_id, c.n + 1, c.caminho || c.atual
        from c
        join core.usuario s on s.tenant_id = p_tenant and s.id = c.atual
       where s.superior_id is not null and not (c.atual = any(c.caminho)) and c.n <= 10
    )
    select case
             when bool_or(c.atual = p_usuario) then 'ciclo'
             when bool_or(c.atual = any(c.caminho)) then 'ciclo_acima'
             when max(c.n) > 10 then 'fundo'
           end
      from c
  $$;
revoke all on function core.situacao_da_cadeia(uuid, uuid) from public;

-- 3. Conferência da hierarquia antiga e backfill do superior -----------------------------------------------------------------------
-- tabela de controle da migração, como public.macuxi_migracao: fora dos schemas de domínio (sem RLS, sem sync, sem espelho
-- Drizzle, fora da fixture), sem acesso de nenhum papel da aplicação; só o admin lê (diagnóstico). A coluna da empresa é
-- empresa_id, e não tenant_id, de propósito: o backup e a exclusão do tenant (0072) e os testes de vazamento descobrem as
-- tabelas pela coluna tenant_id, e esta não é dado do tenant
create table public.hierarquia_conferencia_0115 (
  empresa_id     uuid not null,
  usuario_id     uuid not null,
  supervisor_id  uuid,
  gerente_id     uuid,
  guardada_em    timestamptz not null default now(),
  primary key (empresa_id, usuario_id)
);
revoke all on public.hierarquia_conferencia_0115 from public;
comment on table public.hierarquia_conferencia_0115 is
  'Conferência da 0115 (T-0214, ADR 0081): supervisor_id e gerente_id da core.v_usuario_hierarquia da 0069 no dia da migração. Lida só pelo db/scripts/diagnostico-0115.sql; sai numa migração futura.';

insert into public.hierarquia_conferencia_0115 (empresa_id, usuario_id, supervisor_id, gerente_id)
select h.tenant_id, h.usuario_id, h.supervisor_id, h.gerente_id
  from core.v_usuario_hierarquia h;

alter table core.usuario disable trigger usuario_updated_at;

update core.usuario u
   set superior_id = core.superior_pela_equipe(u.tenant_id, u.id, u.equipe_id)
 where u.deleted_at is null
   and core.superior_pela_equipe(u.tenant_id, u.id, u.equipe_id) is not null;

-- ciclo herdado da árvore de equipes: o membro de menor id de cada ciclo fica sem superior
do $$
declare
  v record;
  v_n integer := 0;
begin
  loop
    select u.tenant_id, u.id into v
      from core.usuario u
     where u.superior_id is not null and u.deleted_at is null and core.situacao_da_cadeia(u.tenant_id, u.id) = 'ciclo'
     order by u.tenant_id, u.id
     limit 1;
    exit when not found;
    update core.usuario set superior_id = null where tenant_id = v.tenant_id and id = v.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    raise notice '0115: % superior(es) nulo(s) para desfazer ciclo da árvore de equipes (diagnostico-0115.sql, consulta 2)', v_n;
  end if;
end
$$;

-- acessa o sistema: false só para quem nunca entrou e não entra sem ação do admin (nunca o admin com a gestão do acesso)
update core.usuario u
   set acessa_sistema = false
 where u.deleted_at is null
   and u.senha_hash is null
   and u.senha_temporaria_hash is null
   and u.ultimo_login_em is null
   and not exists (select 1 from core.usuario_convite c
                    where c.tenant_id = u.tenant_id and c.usuario_id = u.id and c.usado_em is null and c.revogado_em is null
                      and c.deleted_at is null and c.expira_em > now())
   and not plataforma.usuario_admin_com_gestao(u.tenant_id, u.id);

alter table core.usuario enable trigger usuario_updated_at;

-- 4. Cadeia, view e fotografia ---------------------------------------------------------------------------------------------------

-- os superiores do usuário, do imediato (nivel 1) para cima; teto de 10 níveis; para na repetição (dado corrompido)
create function core.cadeia_de_superiores(p_tenant uuid, p_usuario uuid)
  returns table (nivel integer, usuario_id uuid, cargo text, vivo boolean, updated_at timestamptz)
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    with recursive c (nivel, id, caminho) as (
      select 1, u.superior_id, array[u.id]
        from core.usuario u
       where u.tenant_id = p_tenant and u.id = p_usuario and u.superior_id is not null
      union all
      select c.nivel + 1, s.superior_id, c.caminho || c.id
        from c
        join core.usuario s on s.tenant_id = p_tenant and s.id = c.id
       where s.superior_id is not null and not (s.superior_id = any(c.caminho || c.id)) and c.nivel < 10
    )
    select c.nivel, s.id, p.cargo, s.deleted_at is null, greatest(s.updated_at, up.updated_at, p.updated_at)
      from c
      join core.usuario s on s.tenant_id = p_tenant and s.id = c.id
      left join plataforma.usuario_perfil up on up.tenant_id = s.tenant_id and up.usuario_id = s.id and up.deleted_at is null
      left join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
  $$;
revoke all on function core.cadeia_de_superiores(uuid, uuid) from public;
grant execute on function core.cadeia_de_superiores(uuid, uuid) to macuxi_app;

create or replace view core.v_usuario_hierarquia with (security_invoker = true) as
select u.tenant_id,
       u.id as usuario_id,
       p.id as perfil_id,
       p.cargo,
       e.id as equipe_id,
       e.nome as equipe_nome,
       case when p.cargo in ('vendedor', 'promotor') and h.cargo_superior = 'supervisor' then u.superior_id end as supervisor_id,
       h.gerente_id,
       greatest(u.updated_at, up.updated_at, p.updated_at, e.updated_at, h.updated_at) as updated_at,
       u.superior_id,
       u.acessa_sistema
  from core.usuario u
  left join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
  left join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
  left join core.equipe e on e.tenant_id = u.tenant_id and e.id = u.equipe_id and e.deleted_at is null
  left join lateral (
    select max(c.cargo) filter (where c.nivel = 1) as cargo_superior,
           (array_agg(c.usuario_id order by c.nivel) filter (where c.cargo = 'gerente' and c.vivo))[1] as gerente_id,
           max(c.updated_at) as updated_at
      from core.cadeia_de_superiores(u.tenant_id, u.id) c
  ) h on true
 where u.deleted_at is null;
comment on view core.v_usuario_hierarquia is
  'Cargo e hierarquia do usuário (0069; desde a 0115, ADR 0081, pela coluna core.usuario.superior_id): cargo do perfil único; equipe e nome da equipe (projeção); supervisor_id (vendedor e promotor: o superior imediato quando o cargo dele é supervisor); gerente_id (o gerente herdado, RN-CORE-84: o 1º de cargo gerente, vivo, subindo pelos superiores); updated_at (usuário, perfil, equipe e cadeia de superiores); superior_id e acessa_sistema. security_invoker: RLS das tabelas.';
grant select on core.v_usuario_hierarquia to macuxi_app;

-- fotografia da hierarquia do usuário (RN-CORE-88): a mesma regra para pedido, meta e nota (e para os backfills)
create function core.fotografia_da_hierarquia(p_tenant uuid, p_usuario uuid)
  returns table (supervisor_id uuid, gerente_id uuid)
  language sql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
    select case when core.cargo_do_usuario(p_tenant, u.id) = 'supervisor' then u.id
                when h.cargo_superior = 'supervisor' then u.superior_id end,
           case when core.cargo_do_usuario(p_tenant, u.id) = 'gerente' then u.id
                else h.gerente_id end
      from core.usuario u
      left join lateral (
        select max(c.cargo) filter (where c.nivel = 1) as cargo_superior,
               (array_agg(c.usuario_id order by c.nivel) filter (where c.cargo = 'gerente' and c.vivo))[1] as gerente_id
          from core.cadeia_de_superiores(p_tenant, u.id) c
      ) h on true
     where u.tenant_id = p_tenant and u.id = p_usuario
  $$;
revoke all on function core.fotografia_da_hierarquia(uuid, uuid) from public;
grant execute on function core.fotografia_da_hierarquia(uuid, uuid) to macuxi_app;

-- 5. Projeção core.equipe <- superior_id (I1 a I4) --------------------------------------------------------------------------------
create function core.projetar_hierarquia(p_tenant uuid, p_usuarios uuid[]) returns void
  language plpgsql volatile
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
declare
  v record;
  v_situacao text;
  v_cargo text;
  v_equipe uuid;
  v_pai uuid;
  v_marca text;
begin
  if p_tenant is null or not exists (select 1 from plataforma.tenant t where t.id = p_tenant) then
    return;
  end if;
  -- I4: sem ciclo e no máximo 10 níveis acima
  for v in
    select u.id from core.usuario u
     where u.tenant_id = p_tenant and u.id = any(coalesce(p_usuarios, '{}')) and u.superior_id is not null and u.deleted_at is null
  loop
    v_situacao := core.situacao_da_cadeia(p_tenant, v.id);
    if v_situacao is not null then
      raise exception 'superior imediato com ciclo ou com mais de 10 níveis acima'
        using errcode = '23514', constraint = 'usuario_superior_ciclo',
              detail = 'usuario_id=' || v.id::text || ' situacao=' || v_situacao, hint = 'RN-CORE-83';
    end if;
  end loop;

  v_marca := current_setting('app.hierarquia_projecao', true);
  perform set_config('app.hierarquia_projecao', '1', true);
  for v in
    select u.id, u.superior_id, u.equipe_id, u.nome, u.nome_curto
      from core.usuario u
     where u.tenant_id = p_tenant and u.deleted_at is null
       and (u.id = any(coalesce(p_usuarios, '{}')) or u.superior_id = any(coalesce(p_usuarios, '{}')))
     order by u.id
  loop
    v_cargo := core.cargo_do_usuario(p_tenant, v.id);
    continue when v_cargo is null;
    v_equipe := core.equipe_chefiada_por(p_tenant, v.id);
    -- já coerente: a equipe dá o mesmo superior (e o supervisor/gerente chefia uma equipe)
    continue when core.superior_pela_equipe(p_tenant, v.id, v.equipe_id) is not distinct from v.superior_id
              and (v_cargo not in ('supervisor', 'gerente') or v_equipe is not null);
    if v_cargo in ('supervisor', 'gerente') then
      -- I2
      if v_equipe is null then
        v_equipe := plataforma.uuid_de_chave(p_tenant::text || ':core.equipe:' || v.id::text);
        insert into core.equipe (id, tenant_id, nome, responsavel_id)
        values (v_equipe, p_tenant, 'Equipe de ' || coalesce(nullif(btrim(v.nome_curto), ''), v.nome), v.id)
        on conflict (id) do update set responsavel_id = excluded.responsavel_id, ativo = true, deleted_at = null;
      end if;
      v_pai := case when v.superior_id is null then null else core.equipe_chefiada_por(p_tenant, v.superior_id) end;
      if v_pai = v_equipe then
        v_pai := null;
      end if;
      update core.equipe set equipe_pai_id = v_pai
       where tenant_id = p_tenant and id = v_equipe and equipe_pai_id is distinct from v_pai;
    elsif v_cargo in ('vendedor', 'promotor') then
      -- I1
      v_equipe := case when v.superior_id is null then null else core.equipe_chefiada_por(p_tenant, v.superior_id) end;
    else
      -- I3
      v_equipe := null;
    end if;
    update core.usuario set equipe_id = v_equipe
     where tenant_id = p_tenant and id = v.id and equipe_id is distinct from v_equipe;
  end loop;
  perform set_config('app.hierarquia_projecao', coalesce(v_marca, ''), true);
end
$$;
revoke all on function core.projetar_hierarquia(uuid, uuid[]) from public;

-- Uma função de gatilho para as 3 tabelas, no COMMIT. SECURITY DEFINER (como core.promotor_conferir, 0069): o COMMIT de uma sa_*
-- chamada pelo macuxi_portal não tem acesso a core. Roda como o dono, só no tenant da linha.
create function core.hierarquia_projetar() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
begin
  case tg_table_schema || '.' || tg_table_name
    when 'core.usuario' then
      perform core.projetar_hierarquia(new.tenant_id, array[new.id]);
    when 'plataforma.usuario_perfil' then
      perform core.projetar_hierarquia(new.tenant_id, array[new.usuario_id]);
    when 'plataforma.perfil' then
      perform core.projetar_hierarquia(new.tenant_id,
        array(select up.usuario_id from plataforma.usuario_perfil up
               where up.tenant_id = new.tenant_id and up.perfil_id = new.id and up.deleted_at is null));
  end case;
  return null;
end
$$;
revoke all on function core.hierarquia_projetar() from public;

create constraint trigger usuario_projetar_hierarquia after insert or update of superior_id, perfil, ativo, deleted_at on core.usuario
  deferrable initially deferred
  for each row execute function core.hierarquia_projetar();
create constraint trigger usuario_perfil_projetar_hierarquia after insert or update of perfil_id, deleted_at on plataforma.usuario_perfil
  deferrable initially deferred
  for each row execute function core.hierarquia_projetar();
create constraint trigger perfil_projetar_hierarquia after update of cargo on plataforma.perfil
  deferrable initially deferred
  for each row execute function core.hierarquia_projetar();

-- Tradução da gravação pelo jeito antigo (equipe) para superior_id, na hora (DEFINER, só o tenant da linha) ----------------------------------------------
create function core.usuario_hierarquia_legado() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
begin
  if coalesce(current_setting('app.hierarquia_projecao', true), '') = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.superior_id is null and new.equipe_id is not null then
      new.superior_id := core.superior_pela_equipe(new.tenant_id, new.id, new.equipe_id);
    end if;
  elsif new.equipe_id is distinct from old.equipe_id and new.superior_id is not distinct from old.superior_id then
    new.superior_id := core.superior_pela_equipe(new.tenant_id, new.id, new.equipe_id);
  end if;
  return new;
end
$$;
revoke all on function core.usuario_hierarquia_legado() from public;

create function core.equipe_hierarquia_legado() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
declare
  v_antigo uuid;
begin
  if coalesce(current_setting('app.hierarquia_projecao', true), '') = '1' then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    v_antigo := old.responsavel_id;
  end if;
  -- a equipe e as descendentes sem responsável (os membros delas sobem até achar um responsável)
  with recursive d (id, n) as (
    select new.id, 1
    union all
    select f.id, d.n + 1
      from d
      join core.equipe f on f.tenant_id = new.tenant_id and f.equipe_pai_id = d.id and f.responsavel_id is null and f.id <> new.id
     where d.n < 10
  )
  update core.usuario u
     set superior_id = core.superior_pela_equipe(u.tenant_id, u.id, u.equipe_id)
   where u.tenant_id = new.tenant_id and u.deleted_at is null
     and (u.id = new.responsavel_id or u.id = v_antigo or u.equipe_id in (select d.id from d)
          or u.id in (select f.responsavel_id from core.equipe f where f.tenant_id = new.tenant_id and f.equipe_pai_id in (select d.id from d)))
     and u.superior_id is distinct from core.superior_pela_equipe(u.tenant_id, u.id, u.equipe_id);
  return null;
end
$$;
revoke all on function core.equipe_hierarquia_legado() from public;

create trigger usuario_hierarquia_legado before insert or update of equipe_id on core.usuario
  for each row execute function core.usuario_hierarquia_legado();
create trigger equipe_hierarquia_legado after insert or update of responsavel_id, equipe_pai_id, deleted_at, ativo on core.equipe
  for each row execute function core.equipe_hierarquia_legado();

-- Promotor (0069): texto da 0069 com a saída rápida do tenant sem promotor (a view passou a subir a cadeia de superiores)
create or replace function core.conferir_promotores(p_tenant uuid, p_usuarios uuid[], p_equipes uuid[]) returns void
  language plpgsql stable
  set search_path = pg_catalog, core, plataforma, pg_temp
  as $$
declare
  v record;
begin
  if not exists (select 1 from plataforma.tenant t where t.id = p_tenant) then
    return;
  end if;
  -- 0115: tenant sem promotor vivo e ativo = nada a conferir (a conferência lê a view, que sobe a cadeia de superiores)
  if not exists (select 1 from core.usuario u
                   join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
                   join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.cargo = 'promotor'
                  where u.tenant_id = p_tenant and u.ativo and u.deleted_at is null and u.equipe_id is not null) then
    return;
  end if;
  for v in
    with eq as (
      select e.id from core.equipe e
       where e.tenant_id = p_tenant
         and (e.id = any(coalesce(p_equipes, '{}')) or e.responsavel_id = any(coalesce(p_usuarios, '{}')))
    ), alvo as (
      select e.id from core.equipe e
       where e.tenant_id = p_tenant
         and (e.id in (select eq.id from eq) or e.equipe_pai_id in (select eq.id from eq)
              or e.responsavel_id in (select m.id from core.usuario m where m.tenant_id = p_tenant and m.equipe_id in (select eq.id from eq)))
    )
    select h.usuario_id, h.supervisor_id, h.gerente_id,
           exists (select 1 from core.v_usuario_hierarquia g
                    where g.tenant_id = h.tenant_id and g.usuario_id = h.gerente_id and g.cargo = 'gerente') as com_gerente,
           exists (select 1 from core.v_usuario_hierarquia s
                    where s.tenant_id = h.tenant_id and s.usuario_id = h.supervisor_id and s.gerente_id = h.gerente_id) as gerente_do_supervisor
      from core.v_usuario_hierarquia h
      join core.usuario u on u.tenant_id = h.tenant_id and u.id = h.usuario_id
     where h.tenant_id = p_tenant and h.cargo = 'promotor' and u.ativo and u.equipe_id is not null
       and (u.id = any(coalesce(p_usuarios, '{}')) or u.equipe_id in (select alvo.id from alvo))
  loop
    if not v.com_gerente then
      raise exception 'promotor sem gerente: a equipe dele precisa ser a de um supervisor (com gerente na equipe-pai) ou a de um gerente'
        using errcode = '23514', constraint = 'promotor_sem_gerente', detail = 'usuario_id=' || v.usuario_id::text,
              hint = 'RN-CORE-56';
    end if;
    if v.supervisor_id is not null and not v.gerente_do_supervisor then
      raise exception 'o gerente do promotor precisa ser o gerente do supervisor dele'
        using errcode = '23514', constraint = 'promotor_gerente_do_supervisor', detail = 'usuario_id=' || v.usuario_id::text,
              hint = 'RN-CORE-56';
    end if;
  end loop;
end
$$;

-- Promotor (0069): a view lê superior_id; a conferência dispara também na troca dele
drop trigger usuario_conferir_promotor on core.usuario;
create constraint trigger usuario_conferir_promotor after insert or update of perfil, equipe_id, ativo, deleted_at, superior_id on core.usuario
  deferrable initially deferred
  for each row execute function core.promotor_conferir();

-- 6. core.carteira_movimento (histórico, só acréscimo) -----------------------------------------------------------------------------
create table core.carteira_movimento (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references plataforma.tenant (id),
  operacao_id  uuid not null,
  operacao     text not null,
  origem       text not null,
  cliente_id   uuid not null,
  usuario_id   uuid not null,
  papel        text not null,
  efeito       text not null,
  ocorrido_em  timestamptz not null,
  autor_id     uuid,
  motivo       text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  external_id  text,
  constraint carteira_movimento_tenant_id_uk unique (tenant_id, id),
  constraint carteira_movimento_cliente_fk foreign key (tenant_id, cliente_id) references core.cliente (tenant_id, id),
  constraint carteira_movimento_usuario_fk foreign key (tenant_id, usuario_id) references core.usuario (tenant_id, id),
  constraint carteira_movimento_autor_fk foreign key (tenant_id, autor_id) references core.usuario (tenant_id, id),
  constraint carteira_movimento_operacao_valida
    check (operacao in ('transferir', 'acrescentar', 'retirar', 'vincular', 'desvincular', 'erp', 'migracao')),
  constraint carteira_movimento_origem_valida check (origem in ('bko', 'erp', 'csv', 'sistema')),
  constraint carteira_movimento_papel_valido check (papel in ('vendedor', 'promotor')),
  constraint carteira_movimento_efeito_valido check (efeito in ('entrou', 'saiu')),
  constraint carteira_movimento_motivo_tamanho check (motivo is null or (btrim(motivo) <> '' and char_length(motivo) <= 200))
);
create unique index carteira_movimento_uk on core.carteira_movimento (tenant_id, operacao_id, cliente_id, usuario_id, papel, efeito);
create index carteira_movimento_cliente_ix on core.carteira_movimento (tenant_id, cliente_id, ocorrido_em desc);
create index carteira_movimento_usuario_ix on core.carteira_movimento (tenant_id, usuario_id, ocorrido_em desc);
create index carteira_movimento_operacao_ix on core.carteira_movimento (tenant_id, operacao_id);
alter table core.carteira_movimento enable row level security;
alter table core.carteira_movimento force row level security;
create policy isolamento_tenant on core.carteira_movimento for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on core.carteira_movimento for all to macuxi_manutencao using (true) with check (true);
revoke all on core.carteira_movimento from public;
-- imutável: sem UPDATE e sem DELETE para a aplicação (RN-CORE-87)
grant select, insert on core.carteira_movimento to macuxi_app;
grant select on core.carteira_movimento to macuxi_leitura;
create policy leitura on core.carteira_movimento for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

insert into core.carteira_movimento (tenant_id, operacao_id, operacao, origem, cliente_id, usuario_id, papel, efeito, ocorrido_em)
select c.tenant_id, plataforma.uuid_de_chave(c.tenant_id::text || ':migracao-0115:' || c.id::text), 'migracao', 'sistema',
       c.cliente_id, c.usuario_id, c.papel, x.efeito, x.ocorrido_em
  from core.carteira c
 cross join lateral (
   values ('entrou', coalesce(c.inicio::timestamp at time zone 'UTC', c.created_at)),
          ('saiu', c.deleted_at)
 ) as x (efeito, ocorrido_em)
 where x.ocorrido_em is not null
on conflict do nothing;

-- 7. Fotografia na meta -------------------------------------------------------------------------------------------------------------
alter table core.meta add column supervisor_id uuid;
alter table core.meta add column gerente_id uuid;
alter table core.meta add constraint meta_supervisor_fk foreign key (tenant_id, supervisor_id) references core.usuario (tenant_id, id);
alter table core.meta add constraint meta_gerente_fk foreign key (tenant_id, gerente_id) references core.usuario (tenant_id, id);
create index meta_supervisor_ix on core.meta (tenant_id, supervisor_id, periodo) where deleted_at is null;
create index meta_gerente_ix on core.meta (tenant_id, gerente_id, periodo) where deleted_at is null;

alter table core.meta disable trigger meta_updated_at;
update core.meta m
   set supervisor_id = f.supervisor_id, gerente_id = f.gerente_id
  from core.meta m2
 cross join lateral core.fotografia_da_hierarquia(m2.tenant_id, m2.usuario_id) f
 where m2.id = m.id and m.deleted_at is null
   and (f.supervisor_id is not null or f.gerente_id is not null);
alter table core.meta enable trigger meta_updated_at;

-- 8. Plataforma: licença e último admin sem quem está sem acesso --------------------------------------------------------------------
-- licencas_em_uso: texto da 0109 + "and u.acessa_sistema"
create or replace function plataforma.licencas_em_uso(p_tenant uuid)
  returns table (item text, em_uso integer)
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with ativos as (
      select u.id as usuario_id, pf.base, pf.codigo, pf.cargo
        from core.usuario u
        join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
        join plataforma.perfil pf on pf.tenant_id = up.tenant_id and pf.id = up.perfil_id and pf.deleted_at is null and pf.ativo
       where u.tenant_id = p_tenant and u.ativo and u.acessa_sistema and u.deleted_at is null
    ),
    ocupa (usuario_id, item) as (
      select a.usuario_id,
             case when plataforma.leitura_de_perfis(p_tenant) = 'concessao' then
               case a.cargo when 'vendedor' then 'vendedor' when 'promotor' then 'promotor'
                            when 'supervisor' then 'gestor' when 'gerente' then 'gestor' when 'administrativo' then 'bko' end
             else
               case a.base when 'vendedor' then 'vendedor' when 'promotor' then 'promotor'
                           when 'supervisor' then 'gestor' when 'gerente' then 'gestor'
                           when 'analista' then 'bko' when 'assistente' then 'bko' when 'admin' then 'bko' end
             end
        from ativos a
      union
      select a.usuario_id, pm.modulo
        from ativos a
        join plataforma.perfil_modulo pm on pm.tenant_id = p_tenant and pm.perfil = a.codigo and pm.deleted_at is null
                                        and pm.modulo in ('pesquisa', 'treinamento')
       where exists (select 1 from plataforma.tenant_modulo tm
                      where tm.tenant_id = p_tenant and tm.modulo = pm.modulo and tm.ativo and tm.deleted_at is null)
         and not exists (select 1 from plataforma.usuario_modulo um
                          where um.tenant_id = p_tenant and um.usuario_id = a.usuario_id and um.modulo = pm.modulo
                            and um.efeito = 'remover' and um.deleted_at is null)
    )
    select i.item, (select count(distinct o.usuario_id) from ocupa o where o.item = i.item)::integer
      from unnest(array['vendedor', 'gestor', 'bko', 'promotor', 'pesquisa', 'treinamento']) with ordinality as i (item, n)
     order by i.n
  $$;

-- usuario_admin_com_gestao: texto da 0109 + "and u.acessa_sistema" nos 2 caminhos
create or replace function plataforma.usuario_admin_com_gestao(p_tenant uuid, p_usuario uuid) returns boolean
  language sql stable
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select case when plataforma.leitura_de_perfis(p_tenant) = 'concessao' then
      exists (
        select 1
          from core.usuario u
          join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
          join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
         where u.tenant_id = p_tenant and u.id = p_usuario and u.ativo and u.acessa_sistema and u.deleted_at is null
           and plataforma.tem_gestao_do_acesso(plataforma.concessoes_do_perfil(p.id)))
    else (
    with perfis as (
      select p.id, p.base
        from core.usuario u
        join plataforma.usuario_perfil up on up.tenant_id = u.tenant_id and up.usuario_id = u.id and up.deleted_at is null
        join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
       where u.tenant_id = p_tenant and u.id = p_usuario and u.ativo and u.acessa_sistema and u.deleted_at is null
    )
    select exists (select 1 from perfis f where f.base = 'admin')
       and not exists (select 1 from perfis f where f.base in ('vendedor', 'promotor', 'supervisor'))
       and not exists (
         select 1
           from unnest(array['acesso.bko', 'perfil.gerir', 'usuario.criar', 'usuario.editar', 'usuario.desativar']) as k (chave)
          where not exists (
            select 1 from perfis f
             where coalesce(
                     (select pp.concedida from plataforma.perfil_permissao pp
                       where pp.tenant_id = p_tenant and pp.perfil_id = f.id and pp.chave = k.chave and pp.deleted_at is null),
                     case when k.chave = 'acesso.bko' then f.base in ('gerente', 'analista', 'assistente', 'admin')
                          else f.base = 'admin' end))))
    end
  $$;

-- usuario_conferir_acesso: texto da 0109; o último admin também quando o acesso sai (old.acessa_sistema)
create or replace function plataforma.usuario_conferir_acesso() returns trigger
  language plpgsql security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
begin
  if not exists (select 1 from plataforma.tenant t where t.id = new.tenant_id) then
    return null;
  end if;
  perform plataforma.conferir_perfis_do_usuario(new.tenant_id, new.id);
  -- desativou, tirou o acesso ou apagou quem tem perfil de base admin ou, no tenant 'concessao', perfil com a gestão do acesso
  if tg_op = 'UPDATE' and old.ativo and old.acessa_sistema and old.deleted_at is null
     and exists (select 1 from plataforma.usuario_perfil up
                   join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id
                  where up.tenant_id = new.tenant_id and up.usuario_id = new.id and up.deleted_at is null
                    and (p.base = 'admin'
                         or (plataforma.leitura_de_perfis(new.tenant_id) = 'concessao'
                             and plataforma.perfil_com_gestao_na_transacao(p.tenant_id, p.id)))) then
    perform plataforma.conferir_ultimo_admin(new.tenant_id);
  end if;
  return null;
end
$$;
revoke all on function plataforma.usuario_conferir_acesso() from public;

drop trigger usuario_conferir_acesso on core.usuario;
create constraint trigger usuario_conferir_acesso after insert or update of perfil, ativo, deleted_at, acessa_sistema on core.usuario
  deferrable initially deferred
  for each row execute function plataforma.usuario_conferir_acesso();

-- usuario_entra_no_portal: texto da 0046 + o usuário com acesso ao sistema
create or replace function plataforma.usuario_entra_no_portal(p_tenant uuid, p_usuario uuid) returns boolean
  language sql stable security invoker
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    with perfis as (
      select p.id, p.base
        from plataforma.usuario_perfil up
        join plataforma.perfil p on p.tenant_id = up.tenant_id and p.id = up.perfil_id and p.ativo and p.deleted_at is null
       where up.tenant_id = p_tenant and up.usuario_id = p_usuario and up.deleted_at is null
    )
    select exists (select 1 from perfis)
       and exists (select 1 from core.usuario u where u.tenant_id = p_tenant and u.id = p_usuario and u.acessa_sistema)
       and not exists (select 1 from perfis f where f.base <> 'admin')
       and exists (
         select 1 from perfis f
          where coalesce(
                  (select pp.concedida from plataforma.perfil_permissao pp
                    where pp.tenant_id = p_tenant and pp.perfil_id = f.id and pp.chave = 'acesso.portal' and pp.deleted_at is null),
                  f.base = 'admin'))
  $$;

-- 8b. carteira.editar nos modelos supervisor e gerente e nos tenants que existem ----------------------------------------------
insert into plataforma.modelo_permissao (id, versao, modelo, cargo, chave, nivel, alvos)
values (plataforma.uuid_de_chave('plataforma.modelo_permissao:2:supervisor:carteira.editar'), 2, 'supervisor', 'supervisor',
        'carteira.editar', null, null),
       (plataforma.uuid_de_chave('plataforma.modelo_permissao:2:gerente:carteira.editar'), 2, 'gerente', 'gerente',
        'carteira.editar', null, null);

do $$
declare
  v_n integer;
begin
  insert into plataforma.perfil_concessao (id, tenant_id, perfil_id, chave, nivel, alvos)
  select plataforma.uuid_de_chave(p.tenant_id::text || ':plataforma.perfil_concessao:' || p.id::text || ':carteira.editar'),
         p.tenant_id, p.id, 'carteira.editar', null, null
    from plataforma.tenant t
    join plataforma.perfil p on p.tenant_id = t.id and p.deleted_at is null and p.cargo in ('supervisor', 'gerente')
   where plataforma.perfis_derivados(t.id)
     and not exists (select 1 from plataforma.perfil_concessao c
                      where c.tenant_id = p.tenant_id and c.perfil_id = p.id and c.chave = 'carteira.editar' and c.deleted_at is null)
     and case when plataforma.leitura_de_perfis(t.id) = 'concessao' then p.fabrica and p.codigo in ('supervisor', 'gerente')
              else coalesce(plataforma.concessoes_derivadas(p.id, p.cargo) ? 'carteira.editar', false) end
  on conflict (id) do update set deleted_at = null, nivel = null, alvos = null;
  get diagnostics v_n = row_count;
  raise notice '0115: carteira.editar concedida em % perfil(is) de cargo supervisor ou gerente', v_n;
end
$$;

-- 9. Conferência: DEFINER, search_path fixo e EXECUTE só do dono onde devia ----------------------------------------------------------
do $$
declare
  v_n integer;
begin
  select count(*) into v_n
    from pg_proc p
   where p.oid in ('plataforma.usuario_conferir_acesso()'::regprocedure, 'plataforma.usuario_perfil_conferir()'::regprocedure,
                   'plataforma.perfil_conferir()'::regprocedure, 'plataforma.perfil_concessao_conferir()'::regprocedure)
     and p.prosecdef
     and p.proconfig @> array['search_path=pg_catalog, plataforma, pg_temp']
     and not exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner);
  if v_n <> 4 then
    raise exception '0115: % de 4 funções de conferência DEFINER com search_path fixo e EXECUTE só do dono', v_n using errcode = '42501';
  end if;
  if (select count(*) from pg_proc p
       where p.oid in ('core.hierarquia_projetar()'::regprocedure, 'core.usuario_hierarquia_legado()'::regprocedure,
                       'core.equipe_hierarquia_legado()'::regprocedure)
         and p.prosecdef and p.proconfig @> array['search_path=pg_catalog, core, plataforma, pg_temp']) <> 3 then
    raise exception '0115: funções de gatilho da hierarquia sem SECURITY DEFINER ou sem search_path fixo' using errcode = '42501';
  end if;
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              where p.oid in ('core.hierarquia_projetar()'::regprocedure, 'core.projetar_hierarquia(uuid, uuid[])'::regprocedure,
                              'core.usuario_hierarquia_legado()'::regprocedure, 'core.equipe_hierarquia_legado()'::regprocedure,
                              'core.situacao_da_cadeia(uuid, uuid)'::regprocedure, 'core.superior_pela_equipe(uuid, uuid, uuid)'::regprocedure,
                              'core.equipe_chefiada_por(uuid, uuid)'::regprocedure)
                and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner) then
    raise exception '0115: função interna da hierarquia com EXECUTE além do dono' using errcode = '42501';
  end if;
end
$$;
