-- 0118_core_carteira_editar_supervisor_gerente (down) — desfaz a 0118 (T-0214 H5): os modelos de fábrica Supervisor e Gerente
-- voltam sem carteira.editar. Apaga as 2 linhas do modelo v2 e as concessões e sobreposições marcadas external_id
-- 'migracao:0118' (mesmo as que o cliente apagou depois); reespelha os perfis de fábrica supervisor e gerente dos tenants em
-- 'legado' (a concessão sai pela gêmea). Concessão carteira.editar dada pelo cliente depois da 0118 (outro id) fica.
-- Pré-condição: a API sem o Supervisor e o Gerente editando a carteira pelo perfil de fábrica (RN-CORE-90). Idempotente.

delete from plataforma.modelo_permissao
 where versao = 2 and modelo in ('supervisor', 'gerente') and chave = 'carteira.editar';

delete from plataforma.perfil_concessao where chave = 'carteira.editar' and external_id = 'migracao:0118';

-- o gatilho do espelho (0107) reespelha o personalizado ao apagar a sobreposição
delete from plataforma.perfil_permissao where chave = 'carteira.editar' and external_id = 'migracao:0118';

do $$
declare
  v_p uuid;
begin
  for v_p in select p.id from plataforma.perfil p
              where p.deleted_at is null and p.fabrica and p.codigo in ('supervisor', 'gerente')
                and plataforma.leitura_de_perfis(p.tenant_id) = 'legado'
              order by p.id loop
    perform plataforma.espelhar_perfil(v_p);
  end loop;
end
$$;
