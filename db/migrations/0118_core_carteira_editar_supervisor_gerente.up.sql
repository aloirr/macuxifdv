-- 0118_core_carteira_editar_supervisor_gerente (up) — v1.0.45, T-0214 H5. RN-CORE-90 (a API limita a edição da carteira ao
-- escopo do Supervisor e do Gerente; commit e12f57e80). Premissa do gerente-projetos, a confirmar pelo dono do produto
-- (.coord/tarefas/T-0214.md): os perfis de FÁBRICA Supervisor e Gerente ganham carteira.editar (manifesto do Core:
-- perfis supervisor, gerente, analista e admin). Dicionário: docs/banco/plataforma.md ("0118"). Teste:
-- db/testes/t0214-carteira-editar.db.test.ts.
--
-- A chave já existe no catálogo (só muda quem a tem no modelo): o catálogo segue na versão 2 (CATALOGO_PERMISSOES_VERSAO do
-- SDK sobe só com chave nova, renomeada ou retirada, ADR 0073 §2.2).
-- 1. plataforma.modelo_permissao v2 + 2 linhas (supervisor e gerente, carteira.editar sem nível e sem alvos): 438 -> 440
--    (supervisor 58, gerente 72). Id plataforma.uuid_de_chave('plataforma.modelo_permissao:2:<modelo>:carteira.editar').
--    A gêmea permissoes_legado_do_perfil (lê a v2) e a semeadura de tenant novo passam a dar a chave pela base.
-- 2. Tenant em 'concessao': o perfil vivo de FÁBRICA (fabrica = true) supervisor e gerente, de cargo igual ao código, ganha a
--    concessão (id plataforma.uuid_de_chave('<tenant>:plataforma.perfil_concessao:<perfil>:carteira.editar'), external_id
--    'migracao:0118'), só se o perfil nunca teve linha dessa chave (viva ou apagada = o cliente já decidiu). Perfil
--    personalizado (fabrica = false) não muda.
-- 3. Tenant em 'legado' derivado (perfis_derivados): o personalizado vivo de base supervisor ou gerente sem sobreposição da
--    chave recebe a sobreposição concedida = false (id uuid_de_chave('<tenant>:plataforma.perfil_permissao:0118:<perfil>'),
--    external_id 'migracao:0118'), para ficar como estava (o gatilho do espelho, 0107, mantém as concessões); depois
--    espelhar_perfil nos de fábrica supervisor e gerente (a concessão entra pela gêmea). Tenant em 'legado' não derivado: só a
--    sobreposição do personalizado (a derivação, quando vier, já lê a v2).
-- Não muda a lista de funções sa_* nem o kit do Conector. Sem DDL.
--
-- Caminho de volta: 0118_core_carteira_editar_supervisor_gerente.down.sql (apaga as 2 linhas do modelo, as concessões e as
-- sobreposições marcadas 'migracao:0118' e reespelha os de fábrica do 'legado'). Concessão carteira.editar dada pelo cliente
-- depois da 0118 nos de fábrica fica.

-- 1. Modelo v2 ---------------------------------------------------------------------------------------------------------------
insert into plataforma.modelo_permissao (id, versao, modelo, cargo, chave, nivel, alvos)
select plataforma.uuid_de_chave('plataforma.modelo_permissao:2:' || v.modelo || ':carteira.editar'), 2, v.modelo, v.cargo,
       'carteira.editar', null, null
  from (values ('supervisor', 'supervisor'), ('gerente', 'gerente')) as v (modelo, cargo);

-- 2 e 3. Perfis dos tenants existentes ---------------------------------------------------------------------------------------
do $$
declare
  v_t uuid;
  v_p uuid;
  v_concessao integer := 0;
  v_legado integer := 0;
  v_n integer;
begin
  for v_t in select t.id from plataforma.tenant t order by t.id loop
    if plataforma.leitura_de_perfis(v_t) = 'concessao' then
      insert into plataforma.perfil_concessao (id, tenant_id, perfil_id, chave, external_id)
      select plataforma.uuid_de_chave(v_t::text || ':plataforma.perfil_concessao:' || p.id::text || ':carteira.editar'),
             v_t, p.id, 'carteira.editar', 'migracao:0118'
        from plataforma.perfil p
       where p.tenant_id = v_t and p.deleted_at is null and p.fabrica and p.codigo in ('supervisor', 'gerente')
         and p.cargo = p.codigo
         and not exists (select 1 from plataforma.perfil_concessao c
                          where c.tenant_id = v_t and c.perfil_id = p.id and c.chave = 'carteira.editar');
      get diagnostics v_n = row_count;
      v_concessao := v_concessao + v_n;
    else
      insert into plataforma.perfil_permissao (id, tenant_id, perfil_id, chave, concedida, external_id)
      select plataforma.uuid_de_chave(v_t::text || ':plataforma.perfil_permissao:0118:' || p.id::text),
             v_t, p.id, 'carteira.editar', false, 'migracao:0118'
        from plataforma.perfil p
       where p.tenant_id = v_t and p.deleted_at is null and not p.fabrica and p.base in ('supervisor', 'gerente')
         and not exists (select 1 from plataforma.perfil_permissao s
                          where s.tenant_id = v_t and s.perfil_id = p.id and s.chave = 'carteira.editar' and s.deleted_at is null);
      for v_p in select p.id from plataforma.perfil p
                  where p.tenant_id = v_t and p.deleted_at is null and p.fabrica and p.codigo in ('supervisor', 'gerente')
                  order by p.id loop
        perform plataforma.espelhar_perfil(v_p); -- sem efeito em tenant não derivado
      end loop;
      v_legado := v_legado + 1;
    end if;
  end loop;
  raise notice '0118: % concessão(ões) carteira.editar em tenant(s) em concessao; % tenant(s) em legado reespelhado(s)',
    v_concessao, v_legado;
end
$$;
