-- 0111_core_usuario_email_global (up) — v1.0.44, T-0209, ADR 0078 (D2): login só com e-mail e senha, 1 usuário = 1 empresa.
-- RN-CORE-32 (texto novo da ADR 0078, D1), RN-CORE-58 (e-mail provisório do ERP). Dicionário: docs/banco/core.md e
-- docs/banco/plataforma.md ("0111 — e-mail único entre as empresas").
--
-- 1. Conferência antes de tudo: e-mails vivos (deleted_at nulo, fora o provisório @sem-email.invalid) repetidos entre
--    empresas, comparados por lower(btrim(email)). Maior que zero = raise exception SÓ com o número, sem e-mail nem empresa; a
--    migração roda numa transação, então nada muda e a decisão volta ao dono do produto. core.usuario tem FORCE RLS: a contagem
--    vê todos os tenants pela política manutencao (0031), que o migrador herda; sem ela (e sem superusuário), a 0111 recusa
--    antes de contar (contaria zero no escuro).
-- 2. Índice único parcial core.usuario_email_global_uk (lower(btrim(email))) where deleted_at is null and o e-mail não é o
--    provisório. O usuario_email_uk da 0002 (tenant_id, lower(email)) FICA: há ON CONFLICT e conferências que o inferem.
--    Fora da unicidade: o super-admin (plataforma.super_admin, fora de core.usuario), o provisório do ERP e o apagado.
-- 3. plataforma.tenant_por_email(p_email) -> (tenant_id, status): 0 ou 1 linha, para o login antes do contexto; só o id e o
--    status da EMPRESA viva (nunca id, nome ou hash do usuário). SECURITY DEFINER mínima, mesmo desenho da tenant_por_codigo
--    (0052): stable, search_path = pg_catalog, plataforma, pg_temp; EXECUTE só ao macuxi_app. O usuário continua sendo lido
--    dentro do tenant, sob RLS.
-- 4. plataforma.email_em_outra_empresa(p_email) -> boolean: o e-mail normalizado está vivo em OUTRO tenant que não o da
--    sessão (plataforma.tenant_atual()); sem contexto = 42501; vazio ou provisório = false. Conta o usuário de empresa apagada
--    (o índice da 2 também conta: o 409 do cadastro vem antes do 23505). SECURITY DEFINER, EXECUTE só ao macuxi_app.
-- 5. integracao.lote_linha_erro_codigo_valido ganha 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA' (ADR 0078, D5; CODIGOS_ERRO_LINHA de
--    modules/integracao/contracts/lote.ts). NOT VALID + VALIDATE: só amplia, nenhuma linha antiga cai.
--
-- Volume: core.usuario tem dezenas a poucos milhares de linhas por tenant; o índice é criado na transação (sem CONCURRENTLY),
-- trava core.usuario contra escrita pelo tempo da criação (segundos).
-- Caminho de volta: 0111_core_usuario_email_global.down.sql (apaga as 2 funções e o índice; o CHECK volta à lista da 0010,
-- com as linhas de erro do código novo passadas antes a 'regra_invalida').

do $$
declare
  v_n bigint;
begin
  -- superusuário passa (pg_has_role é true para ele); o migrador sem superusuário herda o macuxi_manutencao desde a 0031
  if not pg_catalog.pg_has_role(current_user, 'macuxi_manutencao', 'USAGE') then
    raise exception '0111: o migrador não vê todas as empresas (sem a política manutencao da 0031); nada foi alterado.'
      using errcode = '42501';
  end if;
  select count(*) into v_n
    from (select lower(btrim(u.email))
            from core.usuario u
           where u.deleted_at is null and lower(btrim(u.email)) not like '%@sem-email.invalid'
           group by 1
          having count(distinct u.tenant_id) > 1) r;
  if v_n > 0 then
    raise exception '0111: % e-mails repetidos entre empresas; nada foi alterado.', v_n using errcode = '23505';
  end if;
end
$$;

create unique index usuario_email_global_uk on core.usuario (lower(btrim(email)))
  where deleted_at is null and lower(btrim(email)) not like '%@sem-email.invalid';

create function plataforma.tenant_por_email(p_email text)
  returns table (tenant_id uuid, status text)
  language sql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select t.id, t.status
      from core.usuario u
      join plataforma.tenant t on t.id = u.tenant_id and t.deleted_at is null
     where lower(btrim(u.email)) = lower(btrim(p_email))
       and u.deleted_at is null
       and lower(btrim(u.email)) not like '%@sem-email.invalid'
     limit 1
  $$;
revoke all on function plataforma.tenant_por_email(text) from public;
grant execute on function plataforma.tenant_por_email(text) to macuxi_app;

create function plataforma.email_em_outra_empresa(p_email text)
  returns boolean
  language plpgsql stable security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_tenant uuid := plataforma.tenant_atual();
  v_email text := lower(btrim(p_email));
begin
  if v_tenant is null then
    raise exception 'email_em_outra_empresa: sem contexto de tenant (app.tenant_id)' using errcode = '42501';
  end if;
  if v_email is null or v_email = '' or v_email like '%@sem-email.invalid' then
    return false;
  end if;
  return exists (
    select 1
      from core.usuario u
     where lower(btrim(u.email)) = v_email
       and u.deleted_at is null
       and lower(btrim(u.email)) not like '%@sem-email.invalid'
       and u.tenant_id <> v_tenant);
end
$$;
revoke all on function plataforma.email_em_outra_empresa(text) from public;
grant execute on function plataforma.email_em_outra_empresa(text) to macuxi_app;

alter table integracao.lote_linha_erro drop constraint lote_linha_erro_codigo_valido;
alter table integracao.lote_linha_erro add constraint lote_linha_erro_codigo_valido
  check (codigo in ('registro_invalido', 'external_id_invalido', 'campo_obrigatorio', 'tipo_invalido', 'formato_invalido', 'valor_fora_da_faixa', 'valor_nao_permitido', 'campo_desconhecido', 'regra_invalida', 'referencia_ausente', 'falha_processamento', 'VENDEDOR_EMAIL_EM_OUTRA_EMPRESA')) not valid;
alter table integracao.lote_linha_erro validate constraint lote_linha_erro_codigo_valido;
