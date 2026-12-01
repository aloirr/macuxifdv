-- 0119_core_conta_exclusao_pedido (up) — T-0221 (Play Store, PS1; desenho docs/desenho/T-0221.md §3.5, §3.7 e §3.8; ADR 0088;
-- RN-CORE-97, LGPD art. 18, VI). Número PROVISÓRIO: o main está na 0118 (T-0214 e T-0217 mescladas); a 0120 (catálogo v3) vem
-- em seguida; o número segue a ordem de merge (R-20261115-140000) e o gerente confirma. Dicionário: docs/banco/core.md ("0119").
-- Teste: db/testes/conta-exclusao-pedido.db.test.ts (estático sempre; banco e up/down na sessão).
--
-- Migração ADITIVA: uma tabela nova e o DELETE da localização do usuário anonimizado (abaixo); nenhuma coluna, CHECK ou função
-- existente muda. Nenhuma função SECURITY DEFINER nova (a rota pública resolve o tenant por plataforma.tenant_por_email e grava
-- no contexto do tenant, como o login): a lista das plataforma.sa_* e o kit do Conector não mudam.
--
-- Localização do usuário anonimizado (RN-CORE-97 (e); desenho §3.7): a execução apaga de verdade core.ponto_trajeto (0089) e
-- core.deslocamento_dia (0066), na transação do tenant, logo depois de zerar core.usuario. Menor privilégio escolhido:
--   grant delete nas 2 ao macuxi_app + política RESTRITIVA so_anonimizado (for delete, to macuxi_app): a linha só sai se o
--   usuário dela, no mesmo tenant, está inativo e sem senha (senha_hash e senha_temporaria_hash nulas) — o estado que a
--   execução grava antes do DELETE. A isolamento_tenant (for all) já vale para o DELETE: outro tenant e sem contexto = 0 linhas.
--   Sem SECURITY DEFINER: a função ignoraria a RLS (dono da migração) e teria de refazer o filtro do tenant à mão, e entraria
--   na lista de funções privilegiadas; o grant + RLS mantém o isolamento no próprio Postgres. O expurgo (0089, worker) e o
--   macuxi_manutencao não mudam (a restritiva é só do macuxi_app). DELETE que a política barra afeta 0 linhas (sem erro).
--
-- core.conta_exclusao_pedido — o pedido de exclusão da conta feito pelo próprio usuário (app, BKO logado ou página pública).
--   Colunas comuns (id = UUID do aparelho ou da página web; tenant_id, created_at, updated_at, deleted_at, external_id), mais:
--     usuario_id     uuid not null         quem pediu (sempre o do token ou o da senha conferida); FK composta -> core.usuario
--     origem         text not null         'app' (Campo, Gestão e BKO logado) | 'web' (página pública)
--     situacao       text not null         'pedida' (padrão) | 'executada' | 'recusada'
--     motivo_recusa  text null             10..500 caracteres depois do btrim; preenchido se e só se situacao = 'recusada'
--     pedida_em      timestamptz not null  quando o pedido chegou
--     decidida_por   uuid null             o admin que executou ou recusou; FK composta -> core.usuario
--     decidida_em    timestamptz null      quando decidiu (a data da execução quando executada); com decidida_por, os dois
--                                          preenchidos se e só se situacao <> 'pedida'
--   Índices:
--     conta_exclusao_pedido_aberto_uk (tenant_id, usuario_id) where situacao = 'pedida' and deleted_at is null — RN-CORE-97 (b):
--       no máximo um pedido aberto por usuário. O segundo INSERT 'pedida' do mesmo usuário cai em 23505; o serviço do Core
--       devolve o aberto. Também serve a lista do admin (prefixo tenant_id, só as abertas). Volume: poucos por tenant.
--     conta_exclusao_pedido_external_uk (tenant_id, external_id) parcial, como as outras tabelas.
--   RLS ligado e forçado, isolamento_tenant (macuxi_app), manutencao (0031) e a regra da 0078 (grant select e política leitura ao
--   macuxi_leitura; nenhuma coluna é sensível pelo nome). macuxi_app: select, insert, update; SEM delete (soft delete).
--   Fora do sync (TABELAS_FORA_DO_SYNC): o app só envia pela outbox (entidade conta_exclusao) e nunca puxa as linhas.
--
-- Caminho de volta: 0119_core_conta_exclusao_pedido.down.sql — tira o DELETE e a so_anonimizado das 2 tabelas da localização e
-- APAGA core.conta_exclusao_pedido com os dados (os pedidos e as decisões se perdem; os usuários já anonimizados continuam
-- anonimizados e a localização já apagada não volta). Volte antes o código do Core que lê ou grava a tabela (senão 42P01) ou
-- apaga a localização (senão 42501). Idempotente.

create table core.conta_exclusao_pedido (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  usuario_id     uuid not null,
  origem         text not null,
  situacao       text not null default 'pedida',
  motivo_recusa  text,
  pedida_em      timestamptz not null,
  decidida_por   uuid,
  decidida_em    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint conta_exclusao_pedido_tenant_id_uk unique (tenant_id, id),
  constraint conta_exclusao_pedido_usuario_fk foreign key (tenant_id, usuario_id) references core.usuario (tenant_id, id),
  constraint conta_exclusao_pedido_decidida_por_fk foreign key (tenant_id, decidida_por) references core.usuario (tenant_id, id),
  constraint conta_exclusao_pedido_origem_valida check (origem in ('app', 'web')),
  constraint conta_exclusao_pedido_situacao_valida check (situacao in ('pedida', 'executada', 'recusada')),
  constraint conta_exclusao_pedido_motivo_recusa check (
    (situacao = 'recusada') = (motivo_recusa is not null)
    and (motivo_recusa is null or char_length(btrim(motivo_recusa)) between 10 and 500)),
  constraint conta_exclusao_pedido_decisao_coerente check (
    (situacao <> 'pedida') = (decidida_por is not null)
    and (situacao <> 'pedida') = (decidida_em is not null))
);
create unique index conta_exclusao_pedido_aberto_uk on core.conta_exclusao_pedido (tenant_id, usuario_id)
  where situacao = 'pedida' and deleted_at is null;
create unique index conta_exclusao_pedido_external_uk on core.conta_exclusao_pedido (tenant_id, external_id)
  where external_id is not null and deleted_at is null;
create trigger conta_exclusao_pedido_updated_at before update on core.conta_exclusao_pedido
  for each row execute function plataforma.definir_updated_at();
alter table core.conta_exclusao_pedido enable row level security;
alter table core.conta_exclusao_pedido force row level security;
create policy isolamento_tenant on core.conta_exclusao_pedido for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual())
  with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on core.conta_exclusao_pedido for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on core.conta_exclusao_pedido to macuxi_app;
grant select on core.conta_exclusao_pedido to macuxi_leitura;
create policy leitura on core.conta_exclusao_pedido for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());

-- Localização do usuário anonimizado (RN-CORE-97 (e)): DELETE só do macuxi_app, só no tenant e só de usuário inativo e sem senha
create policy so_anonimizado on core.ponto_trajeto as restrictive for delete to macuxi_app
  using (exists (select 1 from core.usuario u
                  where u.tenant_id = ponto_trajeto.tenant_id and u.id = ponto_trajeto.usuario_id
                    and not u.ativo and u.senha_hash is null and u.senha_temporaria_hash is null));
grant delete on core.ponto_trajeto to macuxi_app;
create policy so_anonimizado on core.deslocamento_dia as restrictive for delete to macuxi_app
  using (exists (select 1 from core.usuario u
                  where u.tenant_id = deslocamento_dia.tenant_id and u.id = deslocamento_dia.usuario_id
                    and not u.ativo and u.senha_hash is null and u.senha_temporaria_hash is null));
grant delete on core.deslocamento_dia to macuxi_app;
