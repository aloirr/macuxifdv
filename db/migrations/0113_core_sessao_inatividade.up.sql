-- 0113_core_sessao_inatividade (up) — v1.0.44, T-0211 (ADR 0079 D3, D4, D7 e D7a; RN-CORE-82): a sessão do BKO e a do portal
-- `config.` expiram depois de 60 min sem uso ou no teto desde o login (12 h no BKO, 8 h no portal). Quem decide é a API (domain
-- do Core, estadoDaSessaoWeb); o banco guarda o início e o último uso. Número 0113: 0110 a 0112 são de outras frentes (ADR
-- 0079 D7). Dicionário: docs/banco/core.md ("0113") e docs/banco/plataforma.md ("0113"). Teste:
-- db/testes/sessao-inatividade.db.test.ts (estático sempre; banco e up/down na sessão).
--
-- 1. core.sessao (BKO, Campo e Gestão; fora do sync):
--    - canal text not null default 'app', check sessao_canal_valido (in ('app','web')). O login com app: 'web' grava 'web'
--      (D3); Campo, Gestão e APK antigo ficam no padrão 'app' (D6: o INSERT de hoje, sem a coluna, continua valendo).
--    - iniciada_em timestamptz (o login da família) e ultimo_uso_em timestamptz (a última marca de uso), nulas no 'app'.
--      Check sessao_web_tempos: canal = 'app' or (as duas preenchidas). Check sessao_uso_depois_do_inicio:
--      ultimo_uso_em >= iniciada_em (como portal_sessao_uso). A rotação do refresh copia canal, iniciada_em e ultimo_uso_em
--      para a linha nova; a marca de uso grava ultimo_uso_em em todas as linhas não revogadas da família (API do Core).
--    - Índice: nenhum novo. A leitura da linha viva da família e a marca usam sessao_familia_ix (tenant_id, familia_id), da 0004.
--    - macuxi_app: herda os grants da tabela (select, insert, update, delete). macuxi_leitura (0078, SELECT por coluna, porque
--      token_hash é sensível): ganha SELECT nas 3 colunas novas (nenhuma é sensível pelo nome).
--    - Preenchimento das sessões abertas antes da publicação, SEM anistia (D7, D7a): a linha viva (revogado_em e usado_em
--      nulos, expira_em > now()) SEM dispositivo_id é do BKO (o BKO não manda aparelho; o app manda) e passa a 'web', com
--      iniciada_em = o menor created_at da família (o login) e ultimo_uso_em = o created_at da própria linha (a última rotação,
--      que só acontece com a aba aberta). Linhas usadas, revogadas, vencidas ou com aparelho ficam 'app', com os tempos nulos.
--      O updated_at das linhas preenchidas sobe (gatilho sessao_updated_at); sessao não vai ao aparelho.
-- 2. plataforma.sa_sessao_valida(p_sid uuid) — mesma assinatura, agora SÓ LEITURA (D4): não grava mais ultimo_uso_em (segue
--    volatile, como as que a chamam). O retorno ganha criada_em e ultimo_uso_em (depois de sem_filial) = drop + create, com os grants de sempre (só o
--    macuxi_portal). As regras de sessão viva são as da 0077, sem mudança. As sa_* que a chamam leem colunas pelo nome
--    (select v.tipo ...): nada muda nelas, a não ser que deixam de marcar uso (a API marca com a função abaixo; a
--    sa_escolher_empresa continua marcando, é ação do usuário).
-- 3. plataforma.sa_marcar_uso_portal(p_sid uuid) returns timestamptz — NOVA (D4): grava ultimo_uso_em = now() na sessão viva
--    (a mesma régua da sa_sessao_valida) e devolve o valor gravado. Sessão inválida = 28000, como as outras sa_*. Não confere
--    inatividade: a API só chama depois de aplicar a regra (estadoDaSessaoWeb = 'viva'). SECURITY DEFINER, search_path fixo com
--    pg_temp por último; EXECUTE só ao macuxi_portal (nem public, macuxi_app ou macuxi_worker).
--
-- Muda a lista das plataforma.sa_* (db/testes/funcoes-sa.ts, FUNCOES_SA_0113): sai no PR conjunto
-- alexandre/migracao-sessao-inatividade, com tests/integracao/banco/conformidade.test.ts (R-20261115-171000).
-- Convivência: a API antiga roda sobre a 0113 (as colunas são novas, com padrão; o sa_sessao_valida só deixa de marcar uso).
-- Caminho de volta: 0113_core_sessao_inatividade.down.sql — apaga a sa_marcar_uso_portal, volta a sa_sessao_valida ao texto da
-- 0077 (que marca uso a cada chamada) e apaga os 3 checks e as 3 colunas (o canal e os tempos se perdem; reaplicar a 0113
-- refaz o preenchimento a partir do created_at). Volte antes o código do Core que lê ou grava as colunas (senão 42703) e o
-- que chama a sa_marcar_uso_portal (senão 42883).

-- =============================================================================================
-- core.sessao — canal, início e último uso (ADR 0079 D3, D7)
-- =============================================================================================
alter table core.sessao add column canal text not null default 'app';
alter table core.sessao add column iniciada_em timestamptz;
alter table core.sessao add column ultimo_uso_em timestamptz;

-- legado sem anistia (D7, D7a): linha viva sem aparelho = BKO
update core.sessao s
   set canal = 'web', iniciada_em = f.inicio, ultimo_uso_em = s.created_at
  from (select tenant_id, familia_id, min(created_at) as inicio from core.sessao group by tenant_id, familia_id) f
 where f.tenant_id = s.tenant_id and f.familia_id = s.familia_id
   and s.revogado_em is null and s.usado_em is null and s.expira_em > now() and s.dispositivo_id is null;

alter table core.sessao add constraint sessao_canal_valido check (canal in ('app', 'web'));
alter table core.sessao add constraint sessao_web_tempos
  check (canal = 'app' or (iniciada_em is not null and ultimo_uso_em is not null));
alter table core.sessao add constraint sessao_uso_depois_do_inicio check (ultimo_uso_em >= iniciada_em);

grant select (canal, iniciada_em, ultimo_uso_em) on core.sessao to macuxi_leitura;

-- =============================================================================================
-- plataforma.sa_sessao_valida — só leitura, com criada_em e ultimo_uso_em (ADR 0079 D4)
-- =============================================================================================
-- Texto da 0077 com select no lugar do update ... returning; retorno novo = drop + create; grants iguais aos da 0077.
drop function if exists plataforma.sa_sessao_valida(uuid);
create function plataforma.sa_sessao_valida(p_sid uuid)
  returns table (tipo text, super_admin_id uuid, tenant_id uuid, usuario_id uuid, expira_em timestamptz, sem_filial boolean,
                 criada_em timestamptz, ultimo_uso_em timestamptz)
  language sql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
    select x.tipo, x.super_admin_id, x.tenant_atual_id, x.usuario_atual_id, x.expira_em,
      -- 0077 (RN-CORE-39): admin do cliente sem filial de cadastro; super-admin e sessão sem empresa escolhida = false
      case when x.tipo = 'admin_cliente' and x.usuario_atual_id is not null
           then coalesce((select u.filial_cadastro_id is null from core.usuario u
                           where u.tenant_id = x.tenant_atual_id and u.id = x.usuario_atual_id), false)
           else false end,
      -- 0113 (RN-CORE-82): início e último uso, para a regra de inatividade da API
      x.criada_em, x.ultimo_uso_em
      from plataforma.portal_sessao x
     where x.id = p_sid and x.revogada_em is null and x.deleted_at is null and x.expira_em > now()
       and (
         (x.tipo = 'super_admin'
          and exists (select 1 from plataforma.super_admin s where s.id = x.super_admin_id and s.deleted_at is null and s.ativo))
         or (x.tipo = 'admin_cliente' and x.tenant_atual_id is null)
         or (x.tipo = 'admin_cliente'
             and exists (select 1 from core.usuario u join plataforma.tenant t on t.id = u.tenant_id
                          where u.tenant_id = x.tenant_atual_id and u.id = x.usuario_atual_id and u.perfil = 'admin' and u.ativo
                            and u.bloqueado_em is null and u.senha_hash is not null and u.deleted_at is null
                            and t.status = 'ativo' and t.deleted_at is null
                            -- 0046: cai na hora se a conta da empresa atual deixou de ser só admin com acesso.portal
                            and plataforma.usuario_entra_no_portal(u.tenant_id, u.id)))
       )
       -- 0040: admin do cliente cai na hora se a senha de QUALQUER conta conferida no login mudou (sessao_versao) ou ficou
       -- a trocar (RN-CORE-34): a sessão inteira nasceu do conhecimento daquela senha
       and (x.tipo <> 'admin_cliente'
            or not exists (select 1 from plataforma.portal_sessao_empresa e
                             join core.usuario u on u.tenant_id = e.tenant_alvo_id and u.id = e.usuario_id
                            where e.sessao_id = x.id and e.deleted_at is null
                              and (u.sessao_versao <> e.sessao_versao or u.trocar_senha)))
  $$;
revoke all on function plataforma.sa_sessao_valida(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_sessao_valida(uuid) to macuxi_portal;

-- =============================================================================================
-- plataforma.sa_marcar_uso_portal — marca o uso da sessão viva (ADR 0079 D4)
-- =============================================================================================
create function plataforma.sa_marcar_uso_portal(p_sid uuid)
  returns timestamptz
  language plpgsql volatile security definer
  set search_path = pg_catalog, plataforma, pg_temp
  as $$
declare
  v_uso timestamptz;
begin
  update plataforma.portal_sessao x
     set ultimo_uso_em = now()
   where x.id = p_sid
     and exists (select 1 from plataforma.sa_sessao_valida(p_sid))
  returning x.ultimo_uso_em into v_uso;
  if v_uso is null then
    raise exception 'sa_marcar_uso_portal: sessão do portal inválida' using errcode = '28000';
  end if;
  return v_uso;
end
$$;
revoke all on function plataforma.sa_marcar_uso_portal(uuid) from public, macuxi_app, macuxi_worker;
grant execute on function plataforma.sa_marcar_uso_portal(uuid) to macuxi_portal;
