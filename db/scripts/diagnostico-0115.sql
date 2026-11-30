-- Diagnóstico da 0115/0116 (T-0214, ADR 0081). Dono: banco-dados. Só leitura; rode como admin (vê todos os tenants):
--   psql "$URL_ADMIN" -v ON_ERROR_STOP=1 -f db/scripts/diagnostico-0115.sql
-- Nada aqui corrige dado: o que aparecer é dado legado que o tenant acerta caso a caso no BKO (ADR 0073, decisão 3).
-- Sem dado pessoal na saída (só ids e códigos).

-- 1. Diferenças entre a hierarquia da 0069 (guardada em public.hierarquia_conferencia_0115 no dia da migração) e a de hoje pela
--    coluna superior_id. Esperado em árvore coerente: zero linhas. Equipe sem responsável não aparece pelo gerente: o superior
--    do membro é o 1º responsável subindo pelas equipes-pai (o gerente_id que a 0069 dava); aparece pelo supervisor só se o
--    responsável achado acima for supervisor (a 0069 dava supervisor nulo). Causas comuns: equipe com responsável
--    administrativo, chefe de duas equipes, membro de outra equipe que não a que chefia. Na linha do gerente o gerente_id muda
--    de sentido (0069: nulo; 0115: o gerente herdado acima dele) e fica de fora.
select m.empresa_id as tenant_id, m.usuario_id, h.cargo,
       m.supervisor_id as supervisor_0069, h.supervisor_id as supervisor_0115,
       m.gerente_id as gerente_0069, h.gerente_id as gerente_0115
  from public.hierarquia_conferencia_0115 m
  join core.v_usuario_hierarquia h on h.tenant_id = m.empresa_id and h.usuario_id = m.usuario_id
 where h.supervisor_id is distinct from m.supervisor_id
    or (h.cargo is distinct from 'gerente' and h.gerente_id is distinct from m.gerente_id)
 order by m.empresa_id, m.usuario_id;

-- 2. Cadeia de superiores com problema (I4): ciclo, entra num ciclo acima ou mais de 10 níveis. A 0115 desfez os ciclos que
--    vieram da árvore de equipes (o superior do membro de menor id ficou nulo); esperado: zero linhas.
select u.tenant_id, u.id as usuario_id, core.situacao_da_cadeia(u.tenant_id, u.id) as situacao
  from core.usuario u
 where u.deleted_at is null and u.superior_id is not null and core.situacao_da_cadeia(u.tenant_id, u.id) is not null
 order by 1, 2;

-- 3. Superior fora da regra do cargo (RN-CORE-83; o banco não confere o cargo, o domain/API do Core recusa na próxima gravação)
--    e cargo que precisa de superior para ter acesso (vendedor, promotor, supervisor) com acesso e sem superior.
select u.tenant_id, u.id as usuario_id, h.cargo, sc.cargo as cargo_do_superior,
       case when u.superior_id is null then 'sem_superior_com_acesso' else 'cargo_do_superior' end as problema
  from core.usuario u
  join core.v_usuario_hierarquia h on h.tenant_id = u.tenant_id and h.usuario_id = u.id
  left join lateral (select core.cargo_do_usuario(u.tenant_id, u.superior_id) as cargo) sc on true
 where u.deleted_at is null and u.ativo
   and ((u.superior_id is null and u.acessa_sistema and h.cargo in ('vendedor', 'promotor', 'supervisor'))
     or (u.superior_id is not null and not coalesce(
           case h.cargo
             when 'vendedor' then sc.cargo in ('supervisor', 'gerente')
             when 'promotor' then sc.cargo in ('supervisor', 'gerente')
             when 'supervisor' then sc.cargo = 'gerente'
             when 'gerente' then sc.cargo = 'gerente'
             when 'administrativo' then sc.cargo in ('gerente', 'administrativo')
           end, false)))
 order by 1, 2;

-- 4. Nota do ERP com pedido cujo vendedor do pedido difere do vendedor da nota (usuario_id veio do ERP; a 0116 copiou o
--    supervisor e o gerente do pedido, H3, e não reescreveu o usuario_id). Para o tenant conferir com o ERP.
select n.tenant_id, n.id as nota_id, n.external_id, n.usuario_id as vendedor_da_nota, p.vendedor_id as vendedor_do_pedido
  from core.nota_erp n
  join vendedor.pedido p on p.tenant_id = n.tenant_id and p.id = n.pedido_uuid
 where n.deleted_at is null and n.usuario_id is distinct from p.vendedor_id
 order by 1, 2;

-- 5. Contagem por tenant de quem ficou sem acesso no backfill (deixou de contar licença; RN-CORE-85).
select u.tenant_id, count(*) filter (where not u.acessa_sistema) as sem_acesso, count(*) as vivos
  from core.usuario u
 where u.deleted_at is null
 group by u.tenant_id
 order by 1;
