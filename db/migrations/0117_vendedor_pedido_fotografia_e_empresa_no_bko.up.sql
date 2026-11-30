-- 0117_vendedor_pedido_fotografia_e_empresa_no_bko (up) — v1.0.46, T-0214. Decisão: ADR 0081 (D6 e D8); desenho
-- docs/desenho/T-0214.md §3.2; H3 do dono do produto (30/11/2026, ~16h de Manaus, "H3 copia do pedido"). RN-CORE-88.
-- Dicionário: docs/banco/hierarquia-superior.md e docs/banco/vendedor.md. Teste: db/testes/hierarquia-superior.db.test.ts.
--
-- 1. vendedor.pedido.supervisor_id e gerente_id (uuid nulos): fotografia da hierarquia do vendedor quando o servidor recebe o
--    pedido pela primeira vez; nunca mais muda (RN-CORE-88). RETRATO SEM FK (o usuário é do schema core; como
--    core.nota_erp.pedido_uuid, ADR 0005/0012). Índices pedido_supervisor_ix e pedido_gerente_ix (tenant, x, created_at desc).
--    Backfill de todos os pedidos pela core.fotografia_da_hierarquia (0116) do vendedor_id: a hierarquia do dia da migração (o
--    mesmo agrupamento que os relatórios mostram hoje). É a única leitura entre schemas, e é da migração (DDL do banco-dados),
--    não do módulo; o Vendedor grava a fotografia dos pedidos novos pela consulta core.hierarquia_do_usuario@1 (etapa do
--    modulo-vendedor). Fora do pull e do push do app. O backfill não mexe em updated_at (pedido_updated_at desligado só no
--    UPDATE): nenhum pedido é puxado de novo pelo aparelho por causa da 0117.
-- 2. core.nota_erp.supervisor_id e gerente_id (uuid nulos, FKs compostas nota_erp_supervisor_fk e nota_erp_gerente_fk para
--    core.usuario; índices parciais dos vivos com valor): H3 — a nota copia o trio vendedor/supervisor/gerente do pedido;
--    mudar a hierarquia depois não muda pedido nem nota gravados. Backfill: nota com pedido_uuid de um pedido do mesmo tenant
--    = supervisor e gerente do pedido; sem pedido = fotografia do usuario_id da nota (o vendedor do ERP) no dia da migração;
--    sem os dois = nulos. usuario_id da nota NÃO é reescrito (vem do ERP, base da positivação, RN-CORE-27); nota cujo
--    usuario_id difere do vendedor_id do pedido sai na consulta 4 do db/scripts/diagnostico-0116.sql. Sem mexer em updated_at.
-- 3. Empresa no BKO (o admin do cliente sai do portal, D8): funções SECURITY DEFINER do tenant do contexto
--    (plataforma.tenant_atual(); sem contexto = 42501), EXECUTE só do macuxi_app, search_path fixo com pg_temp por último:
--    - plataforma.dados_da_empresa_atual() -> jsonb com as mesmas chaves da sa_dados_da_empresa (0102);
--    - plataforma.gravar_dados_da_empresa_atual(p jsonb) -> o mesmo jsonb + campos_alterados (text[], só os nomes, para a
--      auditoria que a API grava): as validações da sa_gravar_dados_da_empresa (exatamente as 11 chaves, texto ou null, btrim,
--      vazio vira null, razão social obrigatória com 2 a 200 caracteres, os CHECKs da 0102). CNPJ imutável; logo e nome
--      fantasia continuam só no portal do time Macuxi. Nada mudou = não grava. Ninguém além do macuxi_app executa.
--    Não muda a lista de funções sa_* nem o kit do Conector.
--
-- Caminho de volta: 0117_vendedor_pedido_fotografia_e_empresa_no_bko.down.sql — apaga as 2 funções e as colunas (com índices e
-- FKs). PERDE a fotografia dos pedidos e notas (os relatórios voltam à hierarquia atual). Volte antes o código que lê as
-- colunas e chama as funções.

set constraints all immediate;

-- 1. Fotografia no pedido ------------------------------------------------------------------------------------------------------
alter table vendedor.pedido add column supervisor_id uuid;
alter table vendedor.pedido add column gerente_id uuid;
create index pedido_supervisor_ix on vendedor.pedido (tenant_id, supervisor_id, created_at desc) where supervisor_id is not null;
create index pedido_gerente_ix on vendedor.pedido (tenant_id, gerente_id, created_at desc) where gerente_id is not null;

alter table vendedor.pedido disable trigger pedido_updated_at;
update vendedor.pedido p
   set supervisor_id = f.supervisor_id, gerente_id = f.gerente_id
  from vendedor.pedido p2
 cross join lateral core.fotografia_da_hierarquia(p2.tenant_id, p2.vendedor_id) f
 where p2.id = p.id
   and (f.supervisor_id is not null or f.gerente_id is not null);
alter table vendedor.pedido enable trigger pedido_updated_at;

-- 2. Fotografia na nota do ERP (H3: copia do pedido) ----------------------------------------------------------------------------
alter table core.nota_erp add column supervisor_id uuid;
alter table core.nota_erp add column gerente_id uuid;
alter table core.nota_erp add constraint nota_erp_supervisor_fk foreign key (tenant_id, supervisor_id) references core.usuario (tenant_id, id);
alter table core.nota_erp add constraint nota_erp_gerente_fk foreign key (tenant_id, gerente_id) references core.usuario (tenant_id, id);
create index nota_erp_supervisor_mes_ix on core.nota_erp (tenant_id, supervisor_id, ano_mes) where deleted_at is null and supervisor_id is not null;
create index nota_erp_gerente_mes_ix on core.nota_erp (tenant_id, gerente_id, ano_mes) where deleted_at is null and gerente_id is not null;

alter table core.nota_erp disable trigger nota_erp_updated_at;
update core.nota_erp n
   set supervisor_id = x.supervisor_id, gerente_id = x.gerente_id
  from core.nota_erp n2
 cross join lateral (
   select p.supervisor_id, p.gerente_id
     from vendedor.pedido p
    where n2.pedido_uuid is not null and p.tenant_id = n2.tenant_id and p.id = n2.pedido_uuid
   union all
   select f.supervisor_id, f.gerente_id
     from core.fotografia_da_hierarquia(n2.tenant_id, n2.usuario_id) f
    where n2.usuario_id is not null
      and not exists (select 1 from vendedor.pedido p where n2.pedido_uuid is not null and p.tenant_id = n2.tenant_id and p.id = n2.pedido_uuid)
   limit 1
 ) x
 where n2.id = n.id
   and (x.supervisor_id is not null or x.gerente_id is not null);
alter table core.nota_erp enable trigger nota_erp_updated_at;

-- 3. Empresa no BKO ----------------------------------------------------------------------------------------------------------------
create function plataforma.dados_da_empresa_atual()
  returns jsonb
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
begin
  if v_tenant is null then
    raise exception 'dados_da_empresa_atual: sem empresa no contexto' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
                   'tenant_id', t.id, 'cnpj', t.documento, 'razao_social', t.nome, 'nome_fantasia', t.nome_fantasia,
                   'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento, 'bairro', t.bairro,
                   'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
                   'inscricao_estadual', t.inscricao_estadual, 'atualizado_em', plataforma.instante_iso(t.updated_at))
            from plataforma.tenant t
           where t.id = v_tenant);
end
$$;
revoke all on function plataforma.dados_da_empresa_atual() from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.dados_da_empresa_atual() to macuxi_app;

create function plataforma.gravar_dados_da_empresa_atual(p jsonb)
  returns jsonb
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_chaves constant text[] := array['razao_social', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep',
                                    'telefone', 'email', 'inscricao_estadual'];
  v_novo jsonb := '{}'::jsonb;
  v_antes jsonb;
  v_campos text[];
  k text;
begin
  if v_tenant is null then
    raise exception 'gravar_dados_da_empresa_atual: sem empresa no contexto' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object'
     or (select array_agg(c order by c) from jsonb_object_keys(p) c) is distinct from (select array_agg(c order by c) from unnest(v_chaves) c) then
    raise exception 'gravar_dados_da_empresa_atual: p deve ter exatamente as chaves %', array_to_string(v_chaves, ', ') using errcode = '22023';
  end if;
  foreach k in array v_chaves loop
    if jsonb_typeof(p -> k) not in ('string', 'null') then
      raise exception 'gravar_dados_da_empresa_atual: % deve ser texto ou null', k using errcode = '22023';
    end if;
    -- btrim; vazio vira null
    v_novo := v_novo || jsonb_build_object(k, nullif(btrim(p ->> k), ''));
  end loop;
  if v_novo ->> 'razao_social' is null then
    raise exception 'gravar_dados_da_empresa_atual: razao_social obrigatória' using errcode = '22023';
  end if;
  if char_length(v_novo ->> 'razao_social') not between 2 and 200 then
    raise exception 'gravar_dados_da_empresa_atual: razao_social com 2 a 200 caracteres' using errcode = '23514';
  end if;

  select jsonb_build_object(
           'razao_social', t.nome, 'logradouro', t.logradouro, 'numero', t.numero, 'complemento', t.complemento,
           'bairro', t.bairro, 'municipio', t.municipio, 'uf', t.uf, 'cep', t.cep, 'telefone', t.telefone, 'email', t.email,
           'inscricao_estadual', t.inscricao_estadual)
    into v_antes
    from plataforma.tenant t
   where t.id = v_tenant
     for update;
  if v_antes is null then
    raise exception 'gravar_dados_da_empresa_atual: empresa do contexto inexistente' using errcode = '42501';
  end if;
  select coalesce(array_agg(c order by c), '{}') into v_campos
    from unnest(v_chaves) c
   where (v_antes -> c) is distinct from (v_novo -> c);
  if cardinality(v_campos) > 0 then
    update plataforma.tenant
       set nome = v_novo ->> 'razao_social',
           logradouro = v_novo ->> 'logradouro',
           numero = v_novo ->> 'numero',
           complemento = v_novo ->> 'complemento',
           bairro = v_novo ->> 'bairro',
           municipio = v_novo ->> 'municipio',
           uf = v_novo ->> 'uf',
           cep = v_novo ->> 'cep',
           telefone = v_novo ->> 'telefone',
           email = v_novo ->> 'email',
           inscricao_estadual = v_novo ->> 'inscricao_estadual'
     where id = v_tenant;
  end if;
  -- só os nomes dos campos alterados, nunca os valores (a API audita)
  return plataforma.dados_da_empresa_atual() || jsonb_build_object('campos_alterados', to_jsonb(v_campos));
end
$$;
revoke all on function plataforma.gravar_dados_da_empresa_atual(jsonb) from public, macuxi_worker, macuxi_portal, macuxi_leitura;
grant execute on function plataforma.gravar_dados_da_empresa_atual(jsonb) to macuxi_app;
