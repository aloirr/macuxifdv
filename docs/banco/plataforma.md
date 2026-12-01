# Dicionário de dados — schema `plataforma`

Migrações `db/migrations/0001_plataforma.up.sql`, `0003_plataforma_worker`, `0005_plataforma_arquivo` e `0035_plataforma_super_admin` (super-admin, sem tenant_id) e `0038_plataforma_papel_portal` (papel `macuxi_portal` das `sa_*`) e `0039_plataforma_portal_email_senha` (portal só com e-mail e senha, sessão por empresa) (volta: `.down.sql` de cada uma). Drizzle: `db/esquema/plataforma.ts`.
Campos comuns em toda tabela (regra 5): `id uuid pk default gen_random_uuid()`, `tenant_id uuid not null → plataforma.tenant`,
`created_at`, `updated_at` (trigger `definir_updated_at`, cursor do sync), `deleted_at` (exclusão lógica), `external_id text` (código no ERP).
RLS: política `isolamento_tenant` em todas (ver [rls.md](rls.md)).

## tenant — empresa cliente (exceção: sem `tenant_id`)
| Coluna | Tipo | Regra |
|---|---|---|
| codigo | text not null | "código da empresa" do login; até a 0067 `^[a-z0-9][a-z0-9-]{1,39}$`; **desde a 0068** esse formato (legados: thathyany, demo, teste-macuxi) OU o código da licença `^(UF)[0-9]{4}$` (27 UFs, maiúsculas, ex.: `AM4821`); único sem diferenciar maiúsculas (`tenant_codigo_uk`, `lower(codigo)`) |
| nome | text not null | |
| documento | text | CNPJ só dígitos |
| fuso | text not null | IANA, padrão `America/Sao_Paulo` (exibição no fuso do tenant; dados em UTC) |
| plano | text not null | padrão `piloto` |
| status | text not null | `ativo` \| `suspenso` \| `encerrado` |
| geracao_base | uuid not null | 0022 (T-0079): geração dos dados do tenant, padrão `gen_random_uuid()`. **Gira** em toda operação que apaga ou volta os dados do tenant: seed demo `--recriar`, restauração de backup (`db/backup/restaurar-vm.sh`, todos os tenants) e tenant novo (primeiro seed de servidor novo). **Nunca** no uso normal. Vai no `/me` e no envelope do pull (contrato do engenheiro-software); o aparelho compara com o guardado e, se mudou, reenvia a fila, limpa a cópia local e puxa tudo |

Função `tenant_por_codigo(codigo)` (SECURITY DEFINER) para o login. Aplicação: só `SELECT` (vê o próprio).
Função `girar_geracao_base(p_tenant uuid default null) → integer` (0022, SECURITY INVOKER, sem EXECUTE para `public`,
`macuxi_app` ou `macuxi_worker`): troca `geracao_base` do tenant (null = todos) e devolve quantos girou. Só o dono do banco
(superusuário do seed e do restaurar-vm.sh) roda; a tabela tem FORCE RLS, então papel sem BYPASSRLS gira 0 (o seed trata como erro).
Caminho de volta: `0022_plataforma_geracao_base.down.sql` (apaga coluna e função; app volta ao comportamento sem marcador).
Função `tenants_ativos() → table (id uuid)` (0027, T-0039, ADR 0022; SECURITY DEFINER, `search_path = pg_catalog, plataforma,
pg_temp`, `execute` **só ao `macuxi_worker`**; `macuxi_app` e `public` sem EXECUTE): ids dos tenants com `status = 'ativo'` e
`deleted_at is null`, ordenados por id. Só o id sai; o agendador das tarefas periódicas (`apps/api/src/agendador.ts`) lê
licenças, parâmetros e fuso depois em `comTenant` (macuxi_app, RLS). Caminho de volta: `0027_plataforma_tenants_ativos.down.sql`
(apaga a função; o worker vê `to_regprocedure` nulo e deixa o agendador desligado com warn). Teste: `db/testes/tenants-ativos.test.ts`.
Função `provisionar_tenant(p jsonb) → jsonb` (0029, T-0083, RN-CORE-31; SECURITY INVOKER, `search_path = pg_catalog, plataforma,
pg_temp`, sem EXECUTE para `public`, `macuxi_app` e `macuxi_worker`): porta do comando `pnpm tenant:criar` (conexão de
administração). Entrada `{ codigo, nome, documento?, fuso? (America/Sao_Paulo), plano? (piloto), modulos: [{ modulo, licencas?,
perfis }], admin: { email, nome, senha_hash (argon2id PHC) }, redefinir_senha? }`; saída `{ tenant_id, resultado:
criado|atualizado|sem_mudanca, modulos_adicionados, admin: criado|existente|senha_redefinida, avisos }`. Idempotente pelo código
(`on conflict (lower(codigo)) do nothing`): tenant existente não muda (aviso); só os módulos que faltam entram, com os perfis
pedidos; perfis de módulo existente e módulo desativado não mudam (aviso); admin por `(tenant_id, lower(email))`: cria (perfil
admin, ativo, sem equipe) ou mantém, e só `redefinir_senha = true` troca o `senha_hash`. Nenhuma linha em `parametro` (os
gatilhos `tenant_semear_core` e `tenant_semear_medidas` seguem como em qualquer tenant). Uma linha de `auditoria`
`tenant.provisionar` (módulo `core`, ator nulo) só quando algo muda, sem e-mail, nome ou hash. Entrada inválida = 22023 (sem dado
pessoal na mensagem; o hash é conferido antes do insert para o CHECK não expor a linha); tenant encerrado ou excluído = 55000.
Com superusuário, desliga `log_statement` e `log_min_duration_statement` na transação (o comando também desliga antes da
chamada). Premissa: o admin é superusuário ou BYPASSRLS (como `excluir_tenant`). Caminho de volta:
`0029_plataforma_provisionar_tenant.down.sql` (apaga a função; tenants já criados ficam). Teste: `db/testes/provisionar-tenant.test.ts`.

### 0068 — código da licença (código da empresa; dono do produto, R-20261114-130500, R-20261114-131200 e R-20261114-131500)
"O codigo da licenca e assim: UF0001 onde UF é a UF do cliente. O numero é aleatorio." O código da empresa nasce como
**UF do cliente + 4 dígitos aleatórios**, em maiúsculas (`AM4821`), único na plataforma. Sem sequência.
- **CHECK `tenant_codigo_formato`**: `codigo ~ '^[a-z0-9][a-z0-9-]{1,39}$' or codigo ~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)[0-9]{4}$'`.
  Os legados (`thathyany` em produção, `demo` na demo, `teste-macuxi` nos testes) continuam válidos; a migração não troca código.
- **Caixa**: grava e exibe em maiúsculas; o login compara sem diferenciar (`tenant_por_codigo`: `lower(t.codigo) = lower(p_codigo)`,
  0052). O índice único é por `lower(codigo)`: `am4821` (formato legado) e `AM4821` não convivem.
- `uf_valida(p_uf text) → boolean` (immutable): sigla de uma das 27 UFs, aceita minúscula e espaços nas pontas.
- `sortear_codigo_licenca(p_uf text) → text`: trava consultiva por UF (`pg_advisory_xact_lock`, até o fim da transação), até 20
  sorteios de `UF || lpad(random 0..9999)` livres por `lower(codigo)`; sem sorte, sorteia entre os números livres da UF
  (`generate_series(0, 9999)`); UF esgotada = **54000** ("não há código livre para a UF TO..."); UF inválida = 22023.
- `provisionar_tenant` (mesma assinatura, SECURITY INVOKER) aceita:
  - `id` (opcional, UUID gerado pelo chamador) = id do tenant e **chave de idempotência**: com id de tenant existente, a chamada é
    sobre ele (mesmo tenant, mesmo código, sem sortear); trava consultiva por id antes da busca (chamadas simultâneas com o mesmo
    id não sorteiam dois códigos). Se o código dele não é da UF pedida, não muda (aviso
    `tenant existente: o código X não muda (troca: atribuir_codigo_licenca)`).
  - `uf` (texto; `"am"` vale `AM`): obrigatória sem `codigo`; fora das 27 ou não texto = 22023, mesmo com `codigo`.
  - `codigo` ausente, `null` ou `""` = código da licença sorteado (tenant novo). Sem `codigo`, `id` e `uf` são obrigatórios (22023).
  - `codigo` informado: como antes (minúsculas, idempotente pelo código, sem diferenciar maiúsculas). `id` e `codigo` de tenants
    diferentes = 23505.
  - Saída ganha `codigo` (text): `{ tenant_id, codigo, resultado, modulos_adicionados, parametros_gravados, admin, avisos }`.
- `sa_provisionar_tenant` trata como empresa **nova** (sem admin = 22023, hint RN-CORE-34) também a entrada sem `codigo` cujo `id`
  não é de tenant vivo; a `uf` segue na entrada.
- 0077 (T-0176, RN-CORE-39): a `provisionar_tenant` (create or replace, texto da 0068) dá ao admin que ela **cria** a filial
  padrão do tenant como cadastro e venda (CLI, seeds e portal; a `sa_provisionar_tenant` não muda). Admin existente não muda.
  Detalhes no [core.md](core.md).
- `atribuir_codigo_licenca(p_tenant_id uuid, p_uf text) → jsonb` (SECURITY INVOKER, sem EXECUTE para a aplicação: roda pela
  conexão de administração, como a `provisionar_tenant`): dá o código da licença a um tenant existente.
  `{ tenant_id, codigo_anterior, codigo, resultado: 'atribuido' | 'sem_mudanca' }`. Já com código da mesma UF = o mesmo
  (`sem_mudanca`; `codigo_anterior` = o da última atribuição na auditoria, ou o próprio). Grava `plataforma.auditoria`
  `core / tenant.codigo_licenca` com `antes {codigo}` e `depois {codigo}`. UF inválida ou tenant nulo = 22023; tenant inexistente
  = P0002; encerrado ou excluído = 55000.

**Como dar o código da licença à thathyany** (quando o dono do produto informar a UF; exemplo com RR), na conexão de
administração de produção:
```sql
begin;
select plataforma.atribuir_codigo_licenca(t.id, 'RR') from plataforma.tenant t where t.codigo = 'thathyany';
-- confira o retorno: {"codigo": "RR4821", "codigo_anterior": "thathyany", "resultado": "atribuido", ...}
commit;
```
Rodar de novo com a mesma UF devolve o mesmo código. A partir do commit, o login da empresa é com o código novo (o antigo deixa de
valer): avise o cliente e os aparelhos que guardam o código digitado. Sessões e tokens seguem (são pelo id do tenant).

Caminho de volta: `0068_plataforma_tenant_numero_licenca.down.sql` (funções da 0040/0039, CHECK da 0001 e apaga as 3 funções
novas). **O down falha (55000) se algum tenant tiver código da licença** (o CHECK da 0001 não aceita maiúsculas), sem mudar nada:
devolva antes o código antigo de cada um (`antes` da auditoria `tenant.codigo_licenca`; quem nasceu com o código da licença precisa
de um código no formato antigo, ex.: `lower(codigo)`) e rode de novo. Teste: `db/testes/tenant-numero-licenca.db.test.ts`.

## tenant_modulo — módulos do tenant (RN-CORE-01/02)
| Coluna | Tipo | Regra |
|---|---|---|
| modulo | text not null | id do módulo (`core`, `vendedor`, ..., `teste`); único por tenant |
| ativo | boolean not null | `core` não pode ficar inativo (check) |
| plano, licencas | text, integer | licenças >= 0 |
| parametros | jsonb not null | **legado, sem uso** (T-0016 §7, R-20261031-165647): parâmetros do tenant só em `plataforma.parametro`; `comment` de LEGADO na 0011 (a coluna fica até uma migração que a remova) |
| ativado_em, desativado_em | timestamptz | retenção de 90 dias conta de `desativado_em` (RN-CORE-02) |

Índices: único `(tenant_id, modulo)` ativo; sync `(tenant_id, updated_at, id)`.

## perfil_modulo — módulos por perfil (RN-CORE-01)
| Coluna | Tipo | Regra |
|---|---|---|
| perfil | text not null | até a 0040: CHECK `admin, analista, assistente, supervisor, gerente, vendedor, promotor`. **Desde a 0041** (ADR 0033): CÓDIGO do perfil do tenant, FK `perfil_modulo_perfil_fk (tenant_id, perfil) → plataforma.perfil (tenant_id, codigo)` (de fábrica ou personalizado) |
| modulo | text not null | único `(tenant_id, perfil, modulo)` |

## usuario_modulo — exceção por usuário (RN-CORE-01)
| Coluna | Tipo | Regra |
|---|---|---|
| usuario_id | uuid not null | FK composta `(tenant_id, usuario_id) → core.usuario` (criada na 0002) |
| modulo | text not null | único `(tenant_id, usuario_id, modulo)` |
| efeito | text not null | Sprint 0: só `remover` (exceção nunca acrescenta módulo) |
| motivo | text | |

Módulos efetivos = ativos do tenant ∩ perfil − exceções (calculado no `domain` do Core, revalidado por requisição).
Desde a 0041 (multiperfil, T-0112): (união dos módulos dos perfis do usuário) ∩ ativos do tenant − exceções.

## evento — outbox (doc 04 "Comunicação entre módulos")
| Coluna | Tipo | Regra |
|---|---|---|
| nome | text not null | `<modulo>.<entidade>.<fato>@N` (ex.: `core.usuario.modulos_alterados@1`) |
| modulo | text not null | = 1º segmento do nome (check) |
| agregado_id | uuid | entidade de origem |
| payload | jsonb not null | sem dado pessoal desnecessário |
| ocorrido_em | timestamptz not null | |
| publicado_em | timestamptz | NULL = pendente para o pg-boss |
| tentativas, ultimo_erro | integer, text | controle de entrega |
| usuario_id | uuid | autor do fato (envelope do SDK; 0003). Sem FK (o evento pode vir do Hub/sistema) |
| request_id | text | requisição de origem (rastreio ponta a ponta; 0003) |

Índices: `(ocorrido_em) where publicado_em is null` (fila), `(tenant_id, ocorrido_em, id)`, único `(tenant_id, id)`
(`evento_tenant_id_uk`, alvo da FK de `evento_consumo`). Gravado na mesma transação do fato.
Acesso: `macuxi_app` pelo RLS do tenant; `macuxi_worker` (ADR 0007) lê todos os tenants e só atualiza
`publicado_em`, `tentativas`, `ultimo_erro` (ver [rls.md](rls.md)).

**Retenção (0011, T-0032)**: `plataforma.expurgar_outbox(p_agora timestamptz default now(), p_limite int default 10000)`
devolve `(item, quantidade)` para `evento` e `evento_consumo`. Por tenant, apaga os eventos **publicados** há mais de N dias
(até `p_limite` por tenant por chamada) e os consumos deles na mesma transação; evento pendente (`publicado_em` nulo) nunca
sai. N = parâmetro `plataforma.parametro` (`modulo = 'plataforma'`, `chave = 'outbox.retencao_dias'`, número de dias; sem
linha = **30**; limitado a 7..365). `SECURITY DEFINER`, `search_path = pg_catalog, plataforma, pg_temp` (0012), `execute` só ao `macuxi_worker` (agendamento do
engenheiro-software). Índice `evento_publicado_ix (tenant_id, publicado_em) where publicado_em is not null`. Motivo: a carga
inicial do Hub gera ~100 a 200 mil eventos por tenant.

**Resumo para o `/v1/saude` (0024, T-0078)**: `plataforma.resumo_outbox(p_nomes text[], p_max_tentativas integer)` devolve uma
linha `(pendentes integer, parados integer, mais_antigo_s double precision)` com os eventos não publicados de **todos** os
tenants cujo nome está em `p_nomes`: `pendentes` = `tentativas < p_max_tentativas`, `parados` = `tentativas >= p_max_tentativas`,
`mais_antigo_s` = segundos desde o `ocorrido_em` mais antigo dos pendentes (nulo sem pendente). Lista nula ou vazia = 0, 0,
nulo. Só agregados: nenhum id, tenant, payload ou erro sai. `SECURITY DEFINER`, `search_path = pg_catalog, plataforma, pg_temp`,
`execute` só ao `macuxi_app` (a API chama em `apps/api/src/banco.ts`, `resumoOutbox`; o worker conta direto com a política
`despacho_outbox`). Índice `evento_pendente_ix`. **0099 (v1.0.30)**: o evento apagado (`deleted_at` preenchido, como os da
limpeza da AM2808) sai das três contagens (`create or replace`, mesma assinatura, dono e EXECUTE), e o `macuxi_worker` ganha
`select (deleted_at)` para o despachante filtrar o apagado no despacho e no `reprocessarParados`. Down: volta o corpo da 0024 e
revoga o SELECT. Teste `db/testes/resumo-outbox-vivos.db.test.ts`.

## evento_consumo — consumo idempotente da outbox (ADR 0007, migração 0003)
| Coluna | Tipo | Regra |
|---|---|---|
| consumidor | text not null | `<modulo>.<nome>` (check de formato, minúsculas) |
| evento_id | uuid not null | FK composta `(tenant_id, evento_id)` -> `evento (tenant_id, id)`, `on delete cascade` |
| processado_em | timestamptz not null | default `now()` |

Único `evento_consumo_uk (tenant_id, consumidor, evento_id)` (sem predicado: chave de idempotência absoluta); índice
`(tenant_id, evento_id)`. O handler grava na transação do efeito com
`on conflict (tenant_id, consumidor, evento_id) do nothing` (0 linhas = já processado). RLS por tenant para
`macuxi_app`; nenhum acesso do `macuxi_worker`. Fora do sync do app.

## parametro — parâmetros do tenant (doc 03, tabela de padrões)
| Coluna | Tipo | Regra |
|---|---|---|
| modulo | text not null | dono do parâmetro |
| chave | text not null | `^[a-z][a-z0-9_.]*$`; único `(tenant_id, modulo, chave)` |
| valor | jsonb not null | número, texto, booleano ou objeto |

## auditoria — RN-AUD-01 (quem, quando, antes/depois)
| Coluna | Tipo | Regra |
|---|---|---|
| usuario_id | uuid | autor (NULL = sistema/integração) |
| modulo, acao, entidade | text not null | ex.: `core`, `licenca.alterar`, `usuario_modulo` |
| entidade_id | uuid | |
| antes, depois | jsonb | |
| request_id | text | correlação com o log |
| ocorrido_em | timestamptz not null | |

Aplicação só faz `SELECT` e `INSERT`. Índices `(tenant_id, ocorrido_em, id)` e `(tenant_id, entidade, entidade_id)`.

**Parâmetros padrão do Core** (0006): `core.semear_padroes` grava em todo tenant (existentes e novos, gatilho
`tenant_semear_core`) `core / checkin.raio_m = 200` (RN-CORE-10) e `core / metas.base_apuracao = "aprovado"` (RN-CORE-21),
com id `uuid_de_chave('<tenant_id>:plataforma.parametro:core:<chave>')` e `on conflict do nothing` (valor editado pelo
tenant é mantido). As chaves antigas `raio_checkin_m` / `base_apuracao_metas` do seed Fase M e da fixture ficam como legado
(não são lidas pelo Core novo).

## arquivo — fotos/arquivos enviados pelo aparelho (0005, ADR 0010). Fora do sync
| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | UUID do aparelho (o mesmo gravado na coluna que referencia, ex.: `core.visita.foto_fachada_id`) |
| modulo | text not null | dono (licença checada no GET) |
| finalidade | text not null | ex.: `fachada`, `gondola_antes` |
| entidade, entidade_id | text, uuid not null | dono lógico (ex.: `visita` / id) |
| cliente_id | uuid | FK composta para `core.cliente` (escopo de carteira do GET) |
| enviado_por | uuid not null | FK composta para `core.usuario` (o upload só completa linha do mesmo usuário) |
| tipo | text not null | só `image/jpeg` |
| tamanho_bytes | integer | 1 a 2.097.152 (2 MB) |
| sha256 | text | hex 64 (idempotência do upload) |
| largura_px, altura_px | integer | > 0 |
| situacao | text not null | `aguardando` (criada pelo módulo na transação do comando) → `recebido` (rota `PUT /v1/arquivos/:id`) |
| recebido_em, chave_armazenamento | | `recebido` exige `recebido_em`, `sha256`, `tamanho_bytes` e `chave_armazenamento` (`<tenant_id>/<modulo>/<aaaa-mm>/<id>.jpg`) |

Índices: `arquivo_entidade_ix (tenant_id, entidade, entidade_id)`; parcial `arquivo_aguardando_ix (tenant_id, situacao) where
situacao = 'aguardando'` (monitor de fotos que não chegaram); `(tenant_id, cliente_id)`; único `(tenant_id, id)` (alvo de FK).
Os bytes NUNCA ficam no banco (porta `ArmazenamentoArquivos`); o down da 0005 deixa os bytes órfãos.

### 0110 — bytes removidos da foto do cliente descartada (`0110_core_cliente_foto_tres`; T-0200, RN-CORE-81)
Desenho `docs/desenho/fotos-cliente.md` §3 e §4. Quando a 4ª foto de um item do cliente entra, a mais antiga é excluída e o
arquivo dela é **descartado** (`deleted_at` e `descartado_em`, pela API na mesma transação); o worker remove os bytes
depois do commit. O `deleted_at` sozinho **não** é descarte: o "zerar dados" da 0100 (`limpar_cadastros`) também apaga
arquivos e o `restaurar_limpeza` os devolve por 7 dias, então os bytes deles ficam na guarda.

| Coluna nova | Tipo | Regra |
|---|---|---|
| descartado_em | timestamptz | nulo = não descartado; a plataforma (`descartarArquivos`) grava junto com `deleted_at` no descarte definitivo |
| bytes_removidos_em | timestamptz | nulo = bytes ainda na guarda; o worker grava depois de remover o original e a miniatura |

- Índice parcial `arquivo_descartado_ix (descartado_em, id) where descartado_em is not null and bytes_removidos_em is null and
  chave_armazenamento is not null`: a fila do expurgo, entre todos os tenants, mais antigos primeiro.
- Funções do worker (SECURITY DEFINER, `search_path = pg_catalog, plataforma, pg_temp`, EXECUTE só ao `macuxi_worker`; o
  `macuxi_worker` continua sem grant na tabela). Na 0110 **só** `modulo = 'core'`, `finalidade = 'pdv'` e
  `entidade = 'cliente_foto'` (desde a 0121, também a foto do perfil; outro uso pede ADR, desenho §9):
  - `plataforma.arquivos_descartados(p_limite integer) returns table (id uuid, tenant_id uuid, chave text)`: descartados com
    bytes na guarda, por `(descartado_em, id)`; `p_limite` 1..1000 (fora = 22023).
  - `plataforma.marcar_bytes_removidos(p_ids uuid[]) returns integer`: grava `bytes_removidos_em = now()` nos ids ainda na
    fila (mesmo filtro); devolve quantos marcou; idempotente (de novo = 0). Nulo ou mais de 1000 ids = 22023.
- A conferência no fim do up aborta (42501) se o `macuxi_app`, o `macuxi_portal` ou o `macuxi_leitura` puderem executar.
- **Volta**: saem as 2 funções, o índice, `descartado_em` e `bytes_removidos_em` (as datas do descarte e da remoção se
  perdem; os descartados seguem com `deleted_at`). O down da 0110 aborta antes se algum item de foto do cliente tiver mais de uma viva ([core.md](core.md), "0110").
  Teste: `db/testes/foto-pdv.test.ts`.

### 0121 — bytes removidos da foto do perfil do usuário anonimizado (`0121_plataforma_expurgo_avatar`, provisória; T-0221, RN-CORE-97 e)
A anonimização do Core (`anonimizarUsuario`) descarta o arquivo da foto do perfil (`deleted_at` e `descartado_em`). As 2
funções do worker da 0110 passam a enxergar, além da foto do cliente, a foto do perfil: `modulo = 'core'` e
(`finalidade = 'pdv'` e `entidade = 'cliente_foto'`) **ou** (`finalidade = 'avatar'` e `entidade = 'usuario_avatar'`).
Mesma assinatura e retorno, SECURITY DEFINER, `search_path` e EXECUTE só ao `macuxi_worker`; nenhuma tabela, índice, política
ou grant muda. A troca de foto do perfil (só `deleted_at`) continua fora da fila.
- **Volta** (`.down.sql` da 0121): as 2 funções voltam ao corpo da 0110. As fotos do perfil já marcadas com `bytes_removidos_em`
  ficam marcadas; as descartadas ainda na fila deixam de sair (bytes órfãos na guarda até subir a 0121 de novo). Volte antes o
  worker que conta com o avatar na fila.
- Teste: `db/testes/expurgo-avatar.db.test.ts`.

## Super-admin de plataforma (0035, T-0087, ADR 0029) — fora dos tenants, só por função
Migração `0035_plataforma_super_admin` (volta: `.down.sql`, APAGA as 4 tabelas com a auditoria e devolve a `provisionar_tenant`
da 0029). Drizzle: `superAdmin`, `superAdminDesafio`, `superAdminSessao`, `auditoriaPlataforma` em `db/esquema/plataforma.ts`
(só para tipar; a aplicação nunca consulta as tabelas direto).

**Exceção à regra 5 (justificativa).** O super-admin (o operador da Macuxi no portal `config.`) não é usuário de nenhum tenant:
enxerga todos e cria tenant novo. Por isso as 4 tabelas **não têm `tenant_id`** (como `plataforma.tenant`), estão em
`TABELAS_SEM_TENANT_ID` e em `TABELAS_SO_POR_FUNCAO` (`db/src/excecoes.ts`). O isolamento é outro: **RLS ligado e forçado SEM
política e SEM grant de tabela** para `macuxi_app` e `macuxi_worker` (42501 direto; com um grant indevido, 0 linhas), só a política
`manutencao` (0031) para o migrador; a aplicação chega aos dados **só** pelas funções `SECURITY DEFINER` abaixo (`search_path`
fixo com `pg_temp` por último, `revoke all from public`, `execute` só ao **`macuxi_portal`** desde a 0038, T-0091 — na 0035 era o
`macuxi_app`; app e worker recebem 42501). Os campos comuns
(`id`, `created_at`, `updated_at`, `deleted_at`, `external_id`) existem em todas. Nenhum `ALTER ROLE` (plano B do DBaaS).

| Tabela | Colunas principais | Regras |
|---|---|---|
| `super_admin` | `email`, `nome`, `senha_hash` (argon2id, CHECK como `core.usuario`), `totp_segredo_cifrado`, `totp_pendente_cifrado` (`v1.<iv>.<tag>.<cifra>`, AES-256-GCM, AAD = id; a chave `MACUXI_CHAVE_TOTP` fica fora do banco), `totp_confirmado_em`, `totp_ultimo_passo bigint`, `recuperacao_hashes text[]` (SHA-256 hex, até 20), `falhas`, `bloqueado_ate`, `ativo` | único `lower(email)` entre os vivos; `totp_confirmado_em` existe se e só se há segredo; os hashes de recuperação nunca saem do banco (as funções devolvem a contagem) |
| `super_admin_desafio` | `super_admin_id`, `desafio_hash` (SHA-256 hex, único), `etapa` (`segundo_fator` ou `cadastrar_totp`), `expira_em`, `consumido_em` | prazo de até 5 min (CHECK); uso único; abrir um novo invalida o anterior aberto |
| `super_admin_sessao` | `super_admin_id`, `criada_em`, `ultimo_uso_em`, `expira_em`, `revogada_em` | teto de até 8 h (CHECK); viva = não revogada, `expira_em > now()`, super-admin vivo, ativo e com TOTP confirmado |
| `auditoria_plataforma` | `super_admin_id` (nulo na falha com e-mail inexistente), `sessao_id`, `tenant_alvo_id` (nulo fora de tenant), `acao`, `metodo`, `rota` (modelo, sem query), `status`, `request_id`, `ip_prefixo` (/24 ou /48), `detalhes jsonb` (objeto de até 4 KB), `ocorrido_em` | **append-only**: gatilho recusa `update`, `delete` e `truncate` para todos (42501), inclusive o dono; sem dado pessoal |

**Retenção (pedido item 6):** o tenant da ação fica em `tenant_alvo_id`, **sem FK** e de propósito **sem o nome `tenant_id`**: a
`excluir_tenant` (0024/0032) apaga toda tabela com coluna `tenant_id`, e a auditoria da plataforma sobrevive à exclusão (provado em
`db/testes/super-admin.test.ts`). Sem expurgo por ora (como `plataforma.auditoria`). `super_admin_id` tem FK (super-admin só é
apagado logicamente); `sessao_id` não tem (a sessão pode ser expurgada no futuro sem tocar a auditoria).

**Funções da 0035** (histórico: as 14 do convite, do TOTP e do desafio **saem na 0039** e as outras 6 mudam; ver "Portal só com
e-mail e senha" abaixo. Todas `SECURITY DEFINER`, `execute` só ao `macuxi_portal` desde a 0038):

| Função | Devolve | O que faz |
|---|---|---|
| `sa_existe()` | `boolean` | já houve super-admin (qualquer linha, mesmo apagada): o primeiro acesso responde 410 para sempre |
| `sa_criar_primeiro(p_email text, p_nome text, p_senha_hash text)` | `uuid` ou nulo | trava consultiva; cria só com **zero** linhas, senão nulo; 22023 sem dado pessoal na entrada inválida |
| `sa_para_login(p_email text)` e `sa_por_id(p_id uuid)` | `table (id, email, nome, senha_hash, ativo, falhas, bloqueado_ate, totp_confirmado_em, totp_segredo_cifrado, totp_pendente_cifrado, totp_ultimo_passo bigint, recuperacao_restantes integer)` | linha viva (0 linhas = não existe). O `bigint` chega como texto no node-pg |
| `sa_registrar_falha(p_id uuid)` | `table (falhas integer, bloqueado_ate timestamptz)` | +1 falha; a 5ª seguida bloqueia por 15 min e zera; bloqueado = nada muda (devolve o estado) |
| `sa_registrar_sucesso(p_id uuid)` | `void` | zera falhas e bloqueio vencido; bloqueio vigente não é desfeito |
| `sa_gravar_totp_pendente(p_id uuid, p_cifrado text)` | `boolean` | só antes do TOTP confirmado (redefinir = comando de administração) |
| `sa_confirmar_totp(p_id uuid, p_passo bigint, p_recuperacao_hashes text[])` | `boolean` | pendente vira segredo, grava o passo usado e os 1 a 20 hashes distintos, numa só vez |
| `sa_marcar_passo(p_id uuid, p_passo bigint)` | `boolean` | só avança (mesmo passo ou anterior = falso: sem reuso) |
| `sa_usar_recuperacao(p_id uuid, p_hash text)` | `integer` ou nulo | remove o hash e devolve quantos restam; inexistente ou já usado = nulo |
| `sa_regerar_recuperacao(p_id uuid, p_hashes text[])` | `integer` ou nulo | troca todos (exige TOTP confirmado) |
| `sa_abrir_desafio(p_id uuid, p_desafio_hash text)` | `table (etapa text, expira_em timestamptz)` | 0 linhas se inativo, apagado ou bloqueado; etapa calculada aqui (sem TOTP = `cadastrar_totp`) |
| `sa_ver_desafio(p_desafio_hash text)` | `table (super_admin_id uuid, etapa text, expira_em timestamptz)` | desafio aberto, no prazo, de super-admin ativo e sem bloqueio; não consome |
| `sa_abrir_sessao(p_desafio_hash text)` | `table (sessao_id uuid, super_admin_id uuid, expira_em timestamptz)` | **consome** o desafio; abre sessão de 8 h só com TOTP confirmado, ativo e sem bloqueio |
| `sa_sessao_valida(p_sid uuid)` | `table (super_admin_id uuid, expira_em timestamptz)` | 0 linhas = inválida; atualiza `ultimo_uso_em` (serve também de "renovar") |
| `sa_revogar(p_sid uuid)` | `boolean` | revoga (2ª vez = falso) |
| `sa_auditar(p jsonb)` | `uuid` | `{ super_admin_id, sessao_id, tenant_id (vai para tenant_alvo_id), acao, metodo, rota, status, request_id, ip_prefixo, detalhes? }`; a query da rota cai; IP fora do formato de prefixo não é gravado |
| `sa_listar_tenants(p_sid uuid)` | `jsonb` `{ itens: [{ id, codigo, razao_social, cnpj, fuso, status, criada_em, modulos: [{ modulo, licencas }] }] }` | = `ListaEmpresasSchema`; só módulos vivos, ativos e do contrato (`MODULOS`); sessão inválida = 28000 |
| `sa_tenant_ativo(p_sid uuid, p_tenant uuid)` | `boolean` | sessão viva **e** tenant `ativo` e vivo |
| `sa_provisionar_tenant(p_sid uuid, p jsonb)` | `jsonb` (o da `provisionar_tenant`) | sessão viva (senão 28000); recusa `admin` e `redefinir_senha` (22023); chama a `provisionar_tenant` com `sem_admin = true` e `ator_id` = super-admin da sessão |

Fatos gravados **pelo próprio banco** na auditoria (`detalhes.origem = 'banco'`, pela `sa_registrar_auditoria`, interna, sem
`execute` para ninguém): `sa.primeiro_acesso`, `sa.totp.confirmado`, `sa.bloqueio`, `sa.sessao.aberta`, `sa.sessao.revogada`,
`sa.recuperacao.usada`, `sa.recuperacao.regerada`, `sa.tenant.provisionar`. O Core grava pelo `sa_auditar` os de login (com o
prefixo do IP); a API grava `sa.requisicao` de toda requisição do super-admin.

**Papel `macuxi_portal` (0038, T-0091; condição do aceite da ADR 0029, R-20261106-182000 item 3; desenho
`docs/desenho/T-0091.md` §2).** Só o 2º pool da API (rotas `plataforma/*`, sessão viva a cada requisição, `sa_tenant_ativo` e a
auditoria `sa.requisicao`) conecta com ele; o dado do tenant segue no `macuxi_app` com RLS.
- Atributos: `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`; não é membro de papel nenhum (a 0038 aborta
  com 42501 se for), não é dono de nada, **nenhum grant de tabela/coluna/sequência**; só `USAGE` no schema `plataforma` e
  `EXECUTE` nas 20 `sa_*`. Direto em qualquer tabela (as 4 do super-admin, `tenant`, `parametro`, `core.*`) = 42501.
- `macuxi_app`, `macuxi_worker` e `PUBLIC` **sem** `EXECUTE` em nenhuma `sa_*` (a 0038 confere pelo catálogo e aborta se sobrar).
  `sa_registrar_auditoria` (interna) e `provisionar_tenant` (só a conexão de administração) seguem sem `EXECUTE` para ninguém.
- Nasce pela 0038 (`NOLOGIN`, só se falta) ou antes, pelo passo de papéis: `garantirPapelPortal` (`@macuxi/db`, B0 do plano B do
  DBaaS, ADR 0024: papel novo = `CREATE ROLE` com os atributos; existente = só `ALTER ROLE ... LOGIN PASSWORD <verificador SCRAM>`,
  atributos conferidos em `pg_roles`), com `MACUXI_PG_PORTAL_SENHA` (local: `macuxi_portal_local`, recusada fora do local; fora do
  local é opcional: sem ela o papel fica `NOLOGIN`, `urlPortal(cfg)` lança e o portal responde 503). `banco migrar up` e `banco
  papeis` (`db/scripts/banco.ts`) rodam o passo antes das migrações. A senha fica no `portal.env` da VM, só no contêiner `api` e no
  serviço de ferramenta `banco`, nunca no worker.
- **Regra para migrações novas:** toda função `plataforma.sa_*` nasce com `revoke all ... from public` e `EXECUTE` **só** ao
  `macuxi_portal` (nunca ao `macuxi_app` nem ao `macuxi_worker`). `db/testes/papel-portal.test.ts` e
  `tests/integracao/banco/conformidade.test.ts` conferem pelo catálogo (toda `sa_*` do `pg_proc`), não por lista fixa.
- **Horizonte do pull (risco do desenho §3.5):** a `sa_provisionar_tenant` grava `plataforma.parametro` (entidade de sync) numa
  sessão que o cálculo do horizonte (`pg_stat_activity` do `macuxi_app`) não enxerga. A API roda essa chamada com `set local
  statement_timeout = '1500ms'` (abaixo da margem de 2 s), numa transação de um comando; as demais `sa_*` não gravam tabela de sync.
- Down da 0038: `EXECUTE` de volta ao `macuxi_app` (estado da 0035), o portal perde `EXECUTE` e `USAGE`; o papel fica (do cluster).

**Limite registrado:** a conferência da senha e do TOTP é no Node (a chave do TOTP fica fora do banco), então quem tiver a
credencial do `macuxi_portal` consegue abrir desafio e sessão pelas funções (até a 0037, a do `macuxi_app`, presente também no
worker e nas ferramentas). Cada sessão aberta fica em `sa.sessao.aberta`, que ninguém apaga; a barreira é a credencial do
`macuxi_portal` (só no `portal.env` da VM).

**`provisionar_tenant` (0035, aditiva):** chaves novas opcionais `sem_admin` (não cria admin; com ele, `admin` ou
`redefinir_senha = true` = 22023; sem ele, o admin continua obrigatório), `parametros` (`[{ modulo, chave, valor }]` em
`plataforma.parametro` com `on conflict do nothing`; o módulo tem de ser do tenant; sem repetição; valor não nulo) e `ator_id`
(vai para `plataforma.auditoria.usuario_id`). A saída ganha `parametros_gravados` (chaves inseridas nesta chamada) e
`admin = 'sem_admin'`. 2x a mesma entrada = mesmas linhas.

Volume: 1 a 3 super-admins, poucas sessões e desafios por dia; auditoria na casa dos milhares de linhas por dia de implantação.
Índices: `super_admin_email_uk`, `super_admin_desafio_hash_uk`, `super_admin_desafio_aberto_ix`, `super_admin_sessao_viva_ix`,
`auditoria_plataforma_ocorrido_ix`, `auditoria_plataforma_super_admin_ix`, `auditoria_plataforma_tenant_alvo_ix` (parcial).

## Portal só com e-mail e senha (0039, T-0093, ADR 0031) — super-admin e admin do cliente, sessão por empresa
Migração `0039_plataforma_portal_email_senha` (volta: `.down.sql`, recria as 20 `sa_*` e a interna com o texto exato da 0035 e
os grants da 0038; APAGA as 3 tabelas novas, o índice `core.usuario_admin_email_ix` e as colunas `ator_tipo`/`usuario_id` da
auditoria, cujas linhas ficam). Drizzle: `portalTentativa`, `portalSessao`, `portalSessaoEmpresa` e as 2 colunas novas em
`auditoriaPlataforma`. Contrato com o Core e a API: R-20261107-150432-banco-dados. **Entra no `main` no mesmo commit do Core
(fatia C) e da API (fatia S):** as 14 funções do convite/TOTP/desafio somem e a `sa_sessao_valida` muda o retorno.

O portal passa a ter **dois tipos de acesso** (ADR 0031 §2): `super_admin` (`plataforma.super_admin`; vê todas as empresas) e
`admin_cliente` (`core.usuario` com `perfil = 'admin'`, `ativo`, `bloqueado_em` nulo, `senha_hash` não nulo, sem `deleted_at`,
em `plataforma.tenant` `ativo` e viva — RN-CORE-33; só nas empresas em que a senha conferiu). A senha é conferida **no Node**
(argon2id): o banco só devolve os hashes das contas candidatas do e-mail. O bloqueio é por **chave do e-mail** (HMAC-SHA256 hex
com o segredo da plataforma, calculado no Node): igual para e-mail que existe e que não existe; o e-mail nunca vai à tabela.

| Tabela | Colunas principais | Regras |
|---|---|---|
| `portal_tentativa` | `chave` (64 hex, única), `falhas` (0 a 4), `bloqueado_ate` | sem e-mail; o acerto apaga a linha (bloqueio vivo fica); sem expurgo (1 linha por e-mail que errou) |
| `portal_sessao` | `tipo` (`super_admin`/`admin_cliente`), `super_admin_id` (FK), `tenant_atual_id` e `usuario_atual_id` (a empresa escolhida; nulas = ainda não escolheu), `criada_em`, `ultimo_uso_em`, `expira_em`, `revogada_em` | CHECK do ator (super-admin sem empresa; cliente sem `super_admin_id`, empresa e usuário juntos); teto de 8 h; FK composta `(id, tenant_atual_id, usuario_atual_id)` → `portal_sessao_empresa`: a empresa atual é sempre uma das conferidas |
| `portal_sessao_empresa` | `sessao_id` (FK), `tenant_alvo_id`, `usuario_id` (sem FK) | 1 a 20 por sessão (função); única por `(sessao_id, tenant_alvo_id)`. **`tenant_alvo_id`, não `tenant_id`, de propósito** (como na `auditoria_plataforma`): com `tenant_id` ela viraria tabela de tenant para a conformidade, o vazamento e a `excluir_tenant` |
| `auditoria_plataforma` (+0039) | `ator_tipo` (`super_admin`/`admin_cliente`, CHECK; nulo nas linhas antigas, no login sem conta e nos fatos do deploy), `usuario_id` (`core.usuario.id` do admin do cliente, sem FK) | append-only continua; índice parcial `auditoria_plataforma_usuario_ix` |

As 3 tabelas: sem `tenant_id` (exceção à regra 5; `TABELAS_SEM_TENANT_ID` e `TABELAS_SO_POR_FUNCAO`), RLS ligado e forçado, só a
política `manutencao`, nenhum grant de tabela (app, worker e portal = 42501). Índice novo numa tabela do Core:
`core.usuario_admin_email_ix (lower(email)) where deleted_at is null and perfil = 'admin'` (a busca entre empresas por e-mail).

**Funções** (todas `SECURITY DEFINER`, `search_path = pg_catalog, plataforma, pg_temp`, `revoke` de `PUBLIC`/`macuxi_app`/
`macuxi_worker`, `EXECUTE` **só** ao `macuxi_portal`; a 0039 confere pelo catálogo que são exatamente estas 12):

| Função | Devolve | O que faz |
|---|---|---|
| `sa_tentativa_estado(p_chave text)` | `table (falhas integer, bloqueado_ate timestamptz)`, sempre 1 linha | chave sem registro = `(0, null)`; `bloqueado_ate` só com bloqueio vivo; chave fora de `^[0-9a-f]{64}$` = 22023 |
| `sa_tentativa_falha(p_chave text)` | idem | bloqueio vivo: nada muda; senão +1; a 5ª seguida zera e bloqueia 15 min (grava `sa.bloqueio`) |
| `sa_tentativa_sucesso(p_chave text)` | `void` | apaga o registro da chave se não houver bloqueio vivo |
| `sa_contas_para_login(p_email text)` | `table (tipo text, conta_id uuid, tenant_id uuid, tenant_codigo text, tenant_nome text, senha_hash text)` | até **20 linhas no total**: super-admin ativo primeiro (tenant nulo), depois os admins qualificados por `tenant.nome`, `tenant.id`; e-mail por `lower(btrim())`; vazio ou fora do formato = 0 linhas, sem erro; grava `sa.login.consulta {contas: n}` (sem e-mail) |
| `sa_abrir_sessao_portal(p jsonb)` | `table (sessao_id uuid, expira_em timestamptz)` | `{tipo:'super_admin', super_admin_id}` ou `{tipo:'admin_cliente', empresas:[{tenant_id, usuario_id}]}` (1 a 20, sem repetir tenant); reconfere TODAS as contas (uma que deixou de valer = 0 linhas, nada gravado); 1 empresa = já escolhida; 8 h; grava `sa.sessao.aberta`; formato errado = 22023 |
| `sa_escolher_empresa(p_sid uuid, p_tenant uuid)` | `table (tenant_id uuid, usuario_id uuid, codigo text, nome text)` | só sessão viva de `admin_cliente`, só tenant da lista, reconferindo admin e empresa; troca a empresa atual; grava `sa.empresa.escolher`; senão 0 linhas |
| `sa_sessao_valida(p_sid uuid)` | `table (tipo text, super_admin_id uuid, tenant_id uuid, usuario_id uuid, expira_em timestamptz)` | viva = não revogada e no prazo; super-admin ativo; cliente com empresa: 0 linhas **na hora** se o admin deixou de valer ou a empresa saiu de `ativo`; atualiza `ultimo_uso_em`. As sessões da `super_admin_sessao` (0035) não valem mais |
| `sa_revogar(p_sid uuid)` | `boolean` | revoga (2ª vez = falso); grava `sa.sessao.revogada` com o ator |
| `sa_auditar(p jsonb)` | `uuid` | como na 0035, mais `ator_tipo` (fora da lista = 22023) e `usuario_id` |
| `sa_listar_tenants(p_sid uuid)` | `jsonb` = `ListaEmpresasSchema` (nome em `razao_social`) | super-admin: todas as vivas; cliente: só as conferidas no login; sessão inválida = 28000 |
| `sa_tenant_ativo(p_sid uuid, p_tenant uuid)` | `boolean` | super-admin: tenant ativo; cliente: `p_tenant` é a empresa atual |
| `sa_provisionar_tenant(p_sid uuid, p jsonb)` | `jsonb` (o da `provisionar_tenant`) | só sessão de super-admin (cliente ou inválida = 28000); aceita `admin {email, nome, senha_hash}` (RN-CORE-34; empresa existente: o admin existente fica e a senha não muda, RN-CORE-31); empresa **nova** sem `admin` = 22023 com `hint = 'RN-CORE-34'` (a API traduz em 422); empresa existente sem `admin` = `sem_admin`; `redefinir_senha` ou `sem_admin` na entrada = 22023; `ator_id` = super-admin; o admin criado recebe a filial padrão como cadastro e venda pela `provisionar_tenant` (0077, RN-CORE-39, `docs/banco/core.md`) |

- Interna: `sa_registrar_auditoria(p_ator_tipo, p_super_admin, p_usuario, p_sessao, p_tenant, p_acao, p_detalhes)` (`SECURITY
  INVOKER`, sem `EXECUTE` para ninguém), no lugar da de 5 argumentos.
- **Deploy:** `plataforma.criar_super_admin(p jsonb) → jsonb` (fora do prefixo `sa_`; `SECURITY INVOKER`; sem `EXECUTE` para
  app, worker ou portal: só a conexão de administração, pela CLI `super-admin`). Entrada `{acao: 'criar'|'redefinir'|'desativar',
  email, nome?, senha_hash?}` (chave desconhecida = 22023; só hash argon2id PHC; mensagens sem e-mail nem hash). Saída
  `{resultado, super_admin_id, sessoes_revogadas}`: `criar` → `criado` | `sem_mudanca` (já existe pelo `lower(email)`, ativo ou
  não; nada muda); `redefinir` → `redefinido` (hash novo, zera `falhas`/`bloqueado_ate` da 0035, revoga as sessões) |
  `nao_encontrado`; `desativar` → `desativado` (revoga as sessões) | `sem_mudanca` | `nao_encontrado`; desativar o **último
  ativo** = 22023. Trava consultiva (uma mudança por vez). Grava `sa.super_admin.<acao>`. O bloqueio por chave do e-mail (15 min)
  não é zerado aqui: o banco não conhece a chave.
- **Saem** (o down recria): `sa_existe`, `sa_criar_primeiro`, `sa_para_login`, `sa_por_id`, `sa_registrar_falha`,
  `sa_registrar_sucesso`, `sa_gravar_totp_pendente`, `sa_confirmar_totp`, `sa_marcar_passo`, `sa_usar_recuperacao`,
  `sa_regerar_recuperacao`, `sa_abrir_desafio`, `sa_ver_desafio`, `sa_abrir_sessao`. Ficam as tabelas `super_admin_desafio` e
  `super_admin_sessao` (histórico) e as colunas de TOTP da `super_admin` (TOTP opcional no backlog).

Fatos gravados pelo banco desde a 0039: `sa.login.consulta`, `sa.bloqueio`, `sa.sessao.aberta`, `sa.empresa.escolher`,
`sa.sessao.revogada`, `sa.tenant.provisionar` (com `admin`), `sa.super_admin.criar|redefinir|desativar`. O Core grava pelo
`sa_auditar` o `sa.login.ok` e o `sa.login.falha`; a API, o `sa.requisicao` dos dois tipos, com `ator_tipo` e `usuario_id`.

**Limite registrado (ADR 0031):** quem tiver a senha do `macuxi_portal` abre sessão sem senha também de admin do cliente e lê o
hash dos admins de um e-mail que já conheça; toda consulta e toda sessão ficam na auditoria append-only pelo próprio banco.
Volume: poucas sessões por dia; até 20 empresas por e-mail. Testes: `db/testes/portal-email-senha.test.ts` (estático, banco com a
fixture dois-tenants e up/down num banco efêmero).

### Portal com a versão da conta (0040, T-0094 §8.1)
- `portal_sessao_empresa` ganha `sessao_versao integer not null default 0` (CHECK `>= 0`): a `core.usuario.sessao_versao` da
  conta no login.
- `sa_contas_para_login(p_email)` passa a devolver `table (tipo, conta_id, tenant_id, tenant_codigo, tenant_nome, senha_hash,
  trocar_senha boolean, senha_expira_em timestamptz, sessao_versao integer)` — super-admin com `false`, nula e nula; **nunca** o
  hash temporário (a senha do "Esqueci" não vale no portal). A API tira da lista a conta com `trocar_senha` e, se a senha só
  conferiu nelas, responde 403 `SENHA_A_TROCAR`.
- `sa_abrir_sessao_portal(p)`: cada empresa aceita `sessao_versao` opcional (inteiro `>= 0`; outro tipo = 22023); conta com
  `trocar_senha` ou versão diferente da informada = 0 linhas, nada gravado; grava a versão de agora em `portal_sessao_empresa`.
- `sa_escolher_empresa` e `sa_sessao_valida`: a sessão de `admin_cliente` cai **na hora** se a `sessao_versao` de qualquer conta
  conferida no login mudou ou se ela ficou com `trocar_senha` (a sessão nasceu do conhecimento daquela senha). Super-admin não
  muda.
- Assinaturas (argumentos) iguais às da 0039: `apps/api/test/funcoes-sa.ts`, `db/testes/funcoes-sa.ts` e o `banco-dbaas.sh` não
  mudam. As 4 são recriadas (drop + create) com EXECUTE só ao `macuxi_portal`; a 0040 refaz a conferência das 12 e confere que o
  `macuxi_portal` não tem privilégio na `email_saida`.

### Portal e multiperfil (0046, D-MP2, T-0094/T-0111; RN-CORE-33, RN-CORE-35, ADR 0033)
Migração `0046_plataforma_portal_multiperfil` (em cima da 0045; volta: `.down.sql`, recria as 4 com o texto da 0040 e apaga a
função nova; nenhum dado muda). Até a 0045, o portal decidia a entrada do admin do cliente só pelo perfil **principal**
(`core.usuario.perfil = 'admin'`): com o multiperfil da 0041, admin + vendedor (ou com `acesso.portal` revogado) entrava.
Ficou numa migração nova porque o filtro lê `usuario_perfil`, `perfil` e `perfil_permissao` (0041): a 0040 não pode depender
da 0041.
- `plataforma.usuario_entra_no_portal(p_tenant uuid, p_usuario uuid) -> boolean`: gêmea de `podeEntrar(perfis, 'portal')` do SDK
  sobre os perfis **vivos e ativos** do usuário (os de `perfis_do_usuario`): ao menos um; **todos de base admin** (regra mais
  restritiva: um perfil de qualquer outra base — vendedor, promotor, supervisor, gerente, analista ou assistente — fecha o
  portal); `acesso.portal` pela **união** (sobreposição viva, senão a fábrica: só o admin). Um personalizado de base admin com
  `acesso.portal` revogado, sozinho, fecha; junto do admin de fábrica, não (igual ao SDK e à tela). SECURITY INVOKER, stable,
  `search_path` fixo, **sem EXECUTE** para app, worker, portal e PUBLIC (só as `sa_*`, como dono, a chamam). Sem o prefixo
  `sa_`: as listas `SA_PORTAL`/`SA_INTERNAS` e o `banco-dbaas.sh` não mudam.
- `sa_contas_para_login` (admin do cliente só com a função: quem não entra = 0 linhas, a mesma resposta de e-mail inexistente),
  `sa_abrir_sessao_portal` (reconfere na abertura), `sa_escolher_empresa` (reconfere na troca de empresa) e `sa_sessao_valida`
  (a sessão cai **na hora** quando a conta da empresa atual ganha um perfil de outra base ou perde o `acesso.portal`, sem
  depender da `sessao_versao`): o texto da 0040 + o filtro; `create or replace` com as mesmas assinaturas, retornos e ACLs
  (EXECUTE só ao `macuxi_portal`; continuam 14 `sa_*`).
- Não mudaram na 0046: `sa_admins_da_empresa` e `sa_redefinir_senha_admin` (0042) — são o resgate da senha do admin pelo suporte,
  não a entrada no portal. A 0047 (abaixo) passa as duas para os perfis reais.
- Volume: a função roda por conta candidata (até 20 no login; 1 por chamada de sessão), pelos índices da 0041
  (`usuario_perfil_usuario_ix`, `perfil_tenant_id_uk`, `perfil_permissao_uk`). Teste: `db/testes/portal-multiperfil.test.ts`
  (estático; banco com a fixture dois-tenants: admin só, admin + cada outra base = `podeEntrar` do SDK, dois perfis admin e
  `acesso.portal` revogado, sessão que cai, a mesma pessoa em duas empresas; up/down num banco efêmero).

### Resgate da senha do admin pelos perfis (0047, resto do D-MP2, T-0094/T-0111; RN-CORE-33, RN-CORE-35, ADR 0033)
Migração `0047_plataforma_portal_admin_multiperfil` (em cima da 0046; volta: `.down.sql`, recria as 2 `sa_*` com o texto exato da
0042 e apaga a função nova; nenhum dado muda). Até a 0046, as 2 funções do resgate decidiam "é admin" pelo perfil **principal**:
quem tinha vendedor (ou outra base) como principal e admin como extra não era alcançado nem pelo suporte nem pelo BKO
(`senha.redefinir` nunca alcança alvo com algum perfil de base admin), e a lista não dizia que o admin + vendedor não entra no
portal. Decisão do gerente (08/11, igual ao SDK e à ADR 0033): entre perfis de base admin vale a **soma**; admin + qualquer base
não admin fecha o portal.
- `plataforma.usuario_tem_perfil_admin(p_tenant uuid, p_usuario uuid) -> boolean`: algum perfil **vivo e ativo** de base admin
  entre os do usuário (os mesmos de `perfis_do_usuario` e da `usuario_entra_no_portal`). É o complemento exato do BKO: o suporte
  alcança quem o BKO não alcança, sem buraco nem sobreposição. SECURITY INVOKER, stable, `search_path` fixo, **sem EXECUTE** para
  app, worker, portal e PUBLIC (só as `sa_*`, como dono, a chamam). Sem o prefixo `sa_`: `SA_PORTAL`/`SA_INTERNAS` não mudam.
- `sa_admins_da_empresa`: mesma assinatura; o retorno **ganha a última coluna `entra_no_portal boolean`** (drop + create, ACL
  igual). Lista quem tem algum perfil de base admin (admin principal, admin extra, admin + vendedor, personalizado de base
  admin); `entra_no_portal` = `usuario_entra_no_portal` (0046, a regra mais restritiva): só admin = true; admin + outra base ou
  personalizado sem `acesso.portal`, sozinho = false. A coluna fala só dos perfis: `ativo`, `bloqueado`, `tem_senha` e
  `trocar_senha` completam se a conta entra de fato. O `AdminDaEmpresaSchema` do SDK (z.object) ignora a coluna até expô-la.
- `sa_redefinir_senha_admin`: mesma assinatura e retorno (`create or replace`, ACL igual). O alvo passa a ser quem tem algum
  perfil vivo e ativo de base admin, mesmo que o principal seja outro; o resto é o da 0042. Sem perfil de base admin (ou só com
  um inativo / vínculo apagado) = P0002.
- RN-CORE-35, regra mais restritiva: vale para os **acessos** (BKO, portal), não para as ações. Redefinir é ação do super-admin
  sobre a conta e não dá acesso (admin + vendedor segue sem portal e sem BKO). Aplicada ao alvo, devolveria o buraco; ela entra
  só na coluna `entra_no_portal`.
- Volume: raro (suporte). Semi-join por usuário em `usuario_perfil_usuario_ix` + `perfil_tenant_id_uk`; a `usuario_entra_no_portal`
  só nas até 50 linhas devolvidas. Continuam 14 `sa_*` do portal. Teste: `db/testes/portal-admin-multiperfil.test.ts` (estático:
  o texto da 0042 com as trocas exatas; banco com a fixture dois-tenants: admin principal, admin + vendedor, vendedor + admin
  extra, perfil inativo/vínculo apagado, personalizado sem portal, multi-tenant com a mesma pessoa em A e B, complemento do BKO
  pelo `pode` do SDK; up/down num banco efêmero).

### Redefinir a senha do admin pelo portal (0042, T-0094, padrão de fábrica da T-0111)
> **0047:** a lista e o alvo da redefinição passaram do perfil principal `admin` para "algum perfil vivo e ativo de base admin", e a
> lista ganhou `entra_no_portal` (seção acima). A tabela abaixo é o texto da 0042.
Migração `0042_plataforma_portal_redefinir_senha_admin` (em cima da 0041, mesmo lote; volta: `.down.sql`, só o drop das 2
funções — senhas já redefinidas continuam temporárias, e-mails enfileirados seguem e a auditoria fica). Decisão do dono do
produto R-20261107-185546 (doc 03 §2): o super-admin da Macuxi redefine pelo portal a senha do admin do cliente. Só funções
(nenhuma tabela, coluna ou política nova); SECURITY DEFINER, `search_path = pg_catalog, plataforma, pg_temp`, EXECUTE **só** ao
`macuxi_portal` (app, worker e PUBLIC sem); só com sessão viva de **super-admin** (admin do cliente ou sessão inválida = 28000).
O portal continua sem privilégio direto em `core.usuario` e na `email_saida`. Agora são **14** `sa_*` do portal
(`FUNCOES_SA_ATUAIS` em `db/testes/funcoes-sa.ts`; a 0042 confere pelo catálogo).

| Função | Retorno | Regras |
|---|---|---|
| `sa_admins_da_empresa(p_sid uuid, p_tenant uuid)` | `table (usuario_id uuid, nome text, email text, ativo boolean, bloqueado boolean, tem_senha boolean, trocar_senha boolean, senha_expira_em timestamptz, sessao_versao integer)` | os admins (`core.usuario.perfil = 'admin'`, o perfil principal, mesmo critério do login do portal) **vivos** da empresa, por nome e id, até 50; empresa inexistente/apagada = 0 linhas; nunca hash; grava `sa.admin.listar {admins: n}` |
| `sa_redefinir_senha_admin(p_sid uuid, p_tenant uuid, p_usuario uuid, p_senha_hash text, p_email text, p_email_id uuid, p_carga bytea)` | `table (email_id uuid, chave_idempotencia text, sessao_versao integer, senha_expira_em timestamptz, repetida boolean)` | ver abaixo |

`sa_redefinir_senha_admin`, numa transação só (a da chamada):
1. alvo = admin vivo, **ativo** e sem `bloqueado_em` da empresa `p_tenant`, empresa `ativo` e viva; senão **P0002** (API: 404);
2. `p_email` = e-mail **atual** do alvo (`lower(btrim())`): a API cifrou a carga para ele; diferente = **55000** (API: 409 e
   recarrega a lista) — a senha nunca vai para um endereço antigo;
3. senha temporária como a 0040 (o mesmo `update` do reset do BKO): `senha_hash = p_senha_hash` (argon2id PHC; só o hash),
   `trocar_senha = true`, `senha_expira_em = now() + 72 h` (P4), `senha_temporaria_*` nulas, `tentativas_falhas = 0`,
   `bloqueio_ate` nulo, `sessao_versao + 1` (token, refresh e sessão do portal do admin caem na hora) e refresh revogados;
4. `email_saida` com `id = p_email_id`, `modelo 'nova_senha'`, `carga = p_carga` (já cifrada pela API, AAD `id|tenant|modelo`;
   1 a 16384 bytes), `chave_idempotencia = '<usuario>:redefinida_portal:<versão nova>'`, `expira_em` = validade da senha;
5. auditoria sem dado pessoal: `plataforma.auditoria` do tenant (`core`, `usuario.senha_redefinir`, entidade `usuario`,
   `usuario_id` nulo, `depois {trocar_senha, sessoes_revogadas, origem: 'portal', email: 'enfileirado'}`) e
   `auditoria_plataforma` (`sa.admin.senha_redefinir {alvo, email_id, sessoes_revogadas}`).

Idempotente por `p_email_id`: a retentativa devolve a linha gravada com `repetida = true` e nada muda; o mesmo id com outro
tenant/usuário = 22023. Entrada inválida (nulo, hash fora do PHC argon2id, e-mail fora do formato, carga vazia/grande) = 22023,
sem dado pessoal na mensagem. Volume: raro (suporte). Teste: `db/testes/portal-redefinir-senha.test.ts` (estático; banco com a
fixture dois-tenants; up/down num banco efêmero).

## Outbox de e-mail (0040, T-0094, ADR 0032 §6) — `email_saida`. Fora do sync
Migração `0040_core_senha_email_saida` (volta: `.down.sql`, APAGA a tabela com os e-mails não enviados). Drizzle: `emailSaida`
em `db/esquema/plataforma.ts`. No lugar do pg-boss: a API grava **na mesma transação** da senha (`macuxi_app` no contexto do
tenant), então senha trocada ⇔ e-mail na fila. A porta `ServicoEmail.enfileirar` (SDK, frente N5) faz o `insert ... on conflict
do nothing`; o despachante (`apps/api/src/email/`, papel `macuxi_worker`) lê o lote pendente com `for update skip locked`,
decifra, envia e **zera a carga**.

| Coluna | Tipo | Regra |
|---|---|---|
| usuario_id | uuid not null | destinatário; FK composta `(tenant_id, usuario_id)` → `core.usuario` |
| modelo | text not null | `acesso_inicial` ("Seu acesso ao Macuxi") \| `nova_senha` ("Sua nova senha") \| desde a 0120 (T-0221, RN-CORE-97), os da exclusão da conta: `conta_exclusao_recebida` \| `conta_exclusao_recusada` \| `conta_exclusao_executada` |
| chave_idempotencia | text not null | única por tenant (`email_saida_chave_uk`); `^[A-Za-z0-9_.:+-]{1,200}$` (sem `@` nem espaço: nunca o e-mail). Ex.: `<usuario_id>:<sessao_versao>` |
| carga | bytea | o texto **cifrado** (AES-256-GCM; `para` + dados do modelo, com a senha). Só no pendente: CHECK `(enviado_em is null and falhou_em is null) = (carga is not null)`; 1 a 16 KiB |
| tentativas | integer not null default 0 | `>= 0` |
| proxima_tentativa_em | timestamptz not null default now() | espera crescente entre falhas |
| expira_em | timestamptz not null default now() + 72 h | passou = falha final (a senha temporária também venceu) |
| enviado_em, falhou_em | timestamptz | excludentes (CHECK) |
| ultimo_erro | text | só código curto `^[A-Za-z0-9_.:-]{1,60}$` (nada do texto do servidor SMTP, que pode repetir o e-mail); `anonimizado` na LGPD |

Índices: `email_saida_chave_uk (tenant_id, chave_idempotencia)`, `email_saida_pendente_ix (proxima_tentativa_em) where enviado_em
is null and falhou_em is null` (o lote do despachante) e `email_saida_usuario_ix (tenant_id, usuario_id)` (anonimização).
RLS ligado e forçado: `isolamento_tenant` (`macuxi_app`: só `select, insert`; sem `update` nem `delete`), `manutencao`,
`despacho_email` (`for select to macuxi_worker using (true)`: todos os tenants, como a `despacho_outbox`) e
`despacho_email_marcar` (`for update to macuxi_worker using (enviado_em is null and falhou_em is null) with check (true)`:
só linha pendente). `macuxi_worker`: `select` e `update (carga, tentativas, proxima_tentativa_em, enviado_em, falhou_em,
ultimo_erro)`, sem `insert` nem `delete`. `macuxi_portal`: nada. Volume: dezenas por tenant por mês; sem expurgo ainda (as
enviadas ficam sem carga; um expurgo por idade entra com a política de retenção do [lgpd.md](lgpd.md)). Na exclusão do tenant,
a `excluir_tenant` apaga as linhas pela ordem das FKs.

## Perfis de acesso (0041, T-0111/T-0112, ADR 0033) — `perfil`, `perfil_permissao`, `usuario_perfil`. Fora do sync
Migração `0041_plataforma_perfis_de_acesso` (em cima da 0040; volta: `.down.sql`, APAGA perfis personalizados, sobreposições,
multiperfil e as linhas de `perfil_modulo` de perfis personalizados; o perfil volta a ser só `core.usuario.perfil`). Drizzle:
`perfil`, `perfilPermissao`, `usuarioPerfil` em `db/esquema/plataforma.ts`; ids determinísticos `idPerfilFabrica(tenant, base)` e
`idUsuarioPerfil(tenant, usuario, perfil)` em `db/src/ids.ts`. Modelo: o **padrão de fábrica** de cada perfil base mora no SDK
(`packages/platform-sdk/src/permissoes-perfil.ts` + `perfis` das ações dos manifestos); o banco guarda os perfis do tenant, **só o
que o tenant mudou** e os perfis de cada usuário. Registro: `.coord/contratos/permissoes.md`. Regras: RN-CORE-01, RN-CORE-04,
RN-CORE-33, RN-CORE-35, RN-PRO-01.

### perfil — perfil de acesso do tenant
| Coluna | Tipo | Regra |
|---|---|---|
| codigo | text not null | `^[a-z][a-z0-9_]{1,39}$` (= `CODIGO_PERFIL_RE`); único por tenant **entre todos, apagados inclusive** (`perfil_codigo_uk (tenant_id, codigo)`): é a chave da FK de `perfil_modulo`, dos alvos de `senha.redefinir` e da auditoria. Imutável |
| nome | text not null | não vazio, até 80; os de fábrica = `ROTULO_PERFIL` do SDK |
| descricao | text | até 500 |
| base | text not null | um dos 7 `PERFIS` (`perfil_base_valida`); imutável |
| fabrica | boolean not null default false | `fabrica` ⇒ `codigo = base` (`perfil_fabrica_codigo`) e sempre ativo e não apagado (`perfil_fabrica_ativo`); imutável |
| ativo | boolean not null default true | perfil em uso por usuário não desativa (`perfil_em_uso`, no COMMIT) |

Único `perfil_tenant_id_uk (tenant_id, id)` (alvo das FKs compostas). Os 7 de fábrica existem em todo tenant: semeados pela 0041
nos existentes e pelo gatilho `tenant_semear_perfis` (AFTER INSERT em `plataforma.tenant`) nos novos — `provisionar_tenant`,
`sa_provisionar_tenant` e os seeds ganham os perfis sem mudar de texto. Gatilho `perfil_imutavel` (código, base e fábrica, 23514).
`macuxi_app`: `select, insert, update` (sem `delete`: perfil sai por soft delete).

### perfil_permissao — sobreposição do tenant numa chave (tabela vazia = padrão de fábrica)
| Coluna | Tipo | Regra |
|---|---|---|
| perfil_id | uuid not null | FK composta `perfil_permissao_perfil_fk (tenant_id, perfil_id)` → `perfil` |
| chave | text not null | `^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$` (= `ACAO_RE`), ex.: `usuario.criar`, `senha.redefinir`, `dados.escopo` |
| concedida | boolean not null | `false` = tira a chave que a fábrica dá; revogada não leva `nivel` nem `alvos` |
| nivel | text | `NIVEIS_ESCOPO ∪ NIVEIS_ALCADA` (`proprio, carteira, equipe, equipes_abaixo, tenant, ate_alcada, acima_alcada`); em `dados.escopo`, só os de escopo. Nulo = o da fábrica |
| alvos | text[] | 1 a 50 códigos de perfil ou `*` (todos que não são de base admin); nulo = os da fábrica |

Único vivo `perfil_permissao_uk (tenant_id, perfil_id, chave) where deleted_at is null`. "Restaurar o padrão" = apagar as linhas.
A migração não grava nenhuma linha. Travas no banco (gatilho `perfil_permissao_travas`, 23514, cópia de `travaDaChave` do SDK):
`acesso.bko` concedido a base vendedor/promotor/supervisor e `acesso.portal` a base que não é admin (RN-CORE-33); escrita de
pedido (`pedido*.` menos `ver`) concedida a base promotor (RN-PRO-01); `dados.escopo` acima do da base (RN-CORE-04).

### usuario_perfil — perfis do usuário (multiperfil, RN-CORE-01)
| Coluna | Tipo | Regra |
|---|---|---|
| usuario_id | uuid not null | FK composta `usuario_perfil_usuario_fk` → `core.usuario` (on delete cascade) |
| perfil_id | uuid not null | FK composta `usuario_perfil_perfil_fk` → `perfil` |

Único vivo `usuario_perfil_uk (tenant_id, usuario_id, perfil_id) where deleted_at is null`; índices `usuario_perfil_usuario_ix
(tenant_id, usuario_id)` (a leitura por requisição) e `usuario_perfil_perfil_ix (tenant_id, perfil_id) where deleted_at is null`
(contagem de usuários por perfil na página). Semeadura da 0041: um vínculo por `core.usuario` (ativos, inativos e apagados) com o
perfil de fábrica de `core.usuario.perfil`. Gravar com `on conflict do nothing`.

`core.usuario.perfil` continua (perfil **principal**, vai no token). Garantias:
- gatilho `usuario_perfil_principal` (AFTER INSERT/UPDATE OF perfil, deleted_at em `core.usuario`): sem perfil vivo e ativo da
  base do principal, liga o de fábrica dessa base. Na troca de perfil de quem tem SÓ o vínculo de fábrica do perfil anterior, o
  vínculo anterior é apagado (soft delete): o Core que só grava `core.usuario.perfil` continua certo. Com 2+ perfis, só acrescenta.
- no **COMMIT** (gatilhos de restrição adiáveis, 23514): todo usuário não apagado tem 1+ perfil vivo (`usuario_sem_perfil`),
  nenhum vínculo vivo com perfil inativo/apagado (`usuario_perfil_indisponivel`) e um perfil cuja base = `core.usuario.perfil`
  (`usuario_perfil_principal`).
- **último admin** (`tenant_ultimo_admin`, RN-CORE-35): toda mudança que mexe na condição de admin (desativar/apagar usuário com
  perfil de base admin; tirar o vínculo admin; ligar perfil vendedor/promotor/supervisor a um admin; desativar perfil de base
  admin; sobreposição de `acesso.bko`, `perfil.gerir`, `usuario.criar|editar|desativar`) exige que sobre um usuário ativo com
  perfil de base admin, nenhum perfil que feche o BKO e, pela união dos perfis, `acesso.bko` e a gestão do acesso. Tenant
  provisionado sem admin não é afetado por quem não mexe em admin. A autogestão (o ator não tira a gestão de si) fica no domain
  do Core.

### Leitura da API e funções
- `plataforma.perfis_do_usuario(p_usuario uuid)` → `(perfil_id uuid, codigo text, base text, nome text, fabrica boolean,
  sobreposicoes jsonb, modulos text[])`: os perfis vivos e ativos do usuário **no tenant do contexto** (sem contexto = 0 linhas),
  ordem `fabrica desc, codigo`; `sobreposicoes` = `[{chave, concedida, nivel, alvos}]` por chave (= `SobreposicaoPermissao` do
  SDK); `modulos` = `perfil_modulo` do código. A API chama a cada requisição na transação das licenças
  (`apps/api/src/licencas.ts`) e resolve com `resolverPerfil`/`combinarPerfis`. Plano esperado (sem Postgres local; EXPLAIN a
  confirmar no CI/VM): buscas por índice (`usuario_perfil_usuario_ix`, `perfil_tenant_id_uk`, `perfil_permissao_uk`, único de
  `perfil_modulo`), poucas linhas por usuário.
- `plataforma.usuario_admin_com_gestao(tenant, usuario)` e `plataforma.tenant_tem_admin_com_gestao(tenant)`: gêmeas de
  `ehAdminComGestao` do SDK; o Core pode usar para mensagem antecipada (o COMMIT confere de qualquer jeito).
- Internas: `semear_perfis_fabrica(uuid)`, `conferir_perfis_do_usuario(uuid, uuid)`, `conferir_ultimo_admin(uuid)` e as funções
  de gatilho. SECURITY INVOKER (a RLS vale), `search_path` fixo com `pg_temp` no fim, sem EXECUTE para PUBLIC — **exceto**, desde
  a 0049 (abaixo), as 4 funções dos gatilhos adiáveis, que são SECURITY DEFINER.

### 0049 — conferências do COMMIT como dono (defeito R-20261108-130423-testes)
Migração `0049_plataforma_conferencias_no_commit_definer` (em cima da 0048; só `ALTER FUNCTION`; volta: `.down.sql`, as 4 voltam a
invoker e o defeito volta junto). Gatilho adiado dispara no COMMIT, **fora** da função que escreveu: quando a escrita vinha de
uma `sa_*` (SECURITY DEFINER) chamada pelo `macuxi_portal` — a `sa_provisionar_tenant` cria o admin em `core.usuario` —, a
conferência rodava como `macuxi_portal`, que não tem grant de tabela: `permission denied for table tenant` no COMMIT e 500 em
`POST /v1/plataforma/empresas`. Os testes do banco não pegavam porque rodavam em transação desfeita.
- `usuario_conferir_acesso()`, `usuario_perfil_conferir()`, `perfil_conferir()` e `perfil_permissao_conferir()` passam a
  **SECURITY DEFINER**, mesmo `search_path` (`pg_catalog, plataforma, pg_temp`), EXECUTE só do dono. Rodam como o migrador
  (superusuário no Docker; `macuxi_admin` com a política `manutencao` no DBaaS), a mesma premissa das `sa_*`.
- Por que é o menor privilégio: função `trigger` só é chamada pelo mecanismo de gatilho (nenhum papel ganha função nova); as 4
  só leem, só do tenant da linha escrita, e o resultado é "segue" ou 23514. GRANT ao portal exigiria SELECT **e política** em
  `core.usuario`, `perfil`, `usuario_perfil`, `perfil_permissao` e `tenant` de todos os tenants (só o SELECT, sem política, faria
  a conferência ver 0 linhas e passar em silêncio); `set constraints all immediate` em cada `sa_*` recriaria funções da 0039/0047
  e a próxima `sa_*` que esquecesse a linha repetiria o defeito.
- As auxiliares (`conferir_perfis_do_usuario`, `conferir_ultimo_admin`, `tenant_tem_admin_com_gestao`,
  `usuario_admin_com_gestao`) seguem invoker: chamadas de dentro das 4, rodam como o dono. Nada muda para o `macuxi_app`.
- Prova (COMMIT de verdade, banco efêmero): `db/testes/conferencias-no-commit.test.ts` — na 0048 o COMMIT do portal dá 42501;
  na 0049 a empresa nasce com o admin (autocommit e transação explícita); `usuario_sem_perfil` e `tenant_ultimo_admin` seguem
  barrando no COMMIT do `macuxi_app`.

RLS (como `perfil_modulo`): `isolamento_tenant` do `macuxi_app` e `manutencao`; `macuxi_worker` e `macuxi_portal`: nada. Fora do
sync (o aparelho recebe as chaves efetivas por `GET /v1/me/modulos`). Auditoria das mudanças: `plataforma.auditoria`, pelo Core.
Volume: 7 + poucos perfis por tenant, dezenas de sobreposições, 1 a 3 vínculos por usuário. Na exclusão do tenant, a
`excluir_tenant` apaga pela ordem das FKs; as conferências do COMMIT ignoram tenant que não existe mais e, no `--recriar` da demo,
os ids determinísticos fazem os perfis e vínculos recriados casarem com os apagados.


### 0051 — nome do perfil Assistente (RD-0014, T-0111)
Pedido R-20261108-202329-designer-ux; texto em `docs/design/perfis-de-acesso.md` §0.1. `plataforma.semear_perfis_fabrica(uuid)`
(create or replace; mesmas ACLs, EXECUTE só ao `macuxi_app`) semeia o assistente de fábrica como **"Assistente"** (antes
"Assistente de BKO"); os outros 6 nomes não mudam (Vendedor, Promotor, Supervisor, Gerente, Analista, Admin). Nos tenants que
já existem, só o perfil `fabrica` de base `assistente` com o nome antigo exato passa a "Assistente"; quem renomeou fica. Código,
base, marca de fábrica, ids e permissões não mudam. **Volta**: a função da 0041 e o nome antigo (um nome "Assistente" posto à mão
também volta; o nome é só exibição). Testes: `db/testes/perfil-assistente.test.ts` (texto da função = 0041 com o nome trocado,
update restrito, fixture com os 7 nomes da tela, up/down com tenant antigo, renomeado e novo).

### 0052 — login sem nome do tenant (T-0122 N5)
Pedido R-20261109-000053-engenheiro-software. `plataforma.tenant_por_codigo(text)` (login, SEM contexto, SECURITY DEFINER,
search_path da 0012, EXECUTE só ao `macuxi_app`) devolve só **(id, status)**: o nome e o fuso das empresas não saem antes da
senha (não dá para enumerar empresas pelo código). Função nova **`plataforma.tenant_da_sessao()`** → (id, codigo, nome, fuso)
do tenant da sessão (`app.tenant_id`), SECURITY INVOKER (lê `plataforma.tenant` pela RLS; sem contexto = 0 linhas), EXECUTE só
ao `macuxi_app`: o Core lê o nome e o fuso depois da senha, dentro de `comTenant`. **Sobe no mesmo lote do Core**
(`tenantParaExibicao`). `evento_nome_formato` e `evento_consumo_consumidor_formato` alinhados ao `EVENTO_RE` do SDK (segmento
`[a-z][a-z0-9_]*`, sem hífen; NOT VALID + VALIDATE). **Volta**: a função da 0001 (id, nome, fuso, status) e os CHECKs com hífen;
`tenant_da_sessao` sai. Testes: `db/testes/tenant-por-codigo-minimo.test.ts`.

### 0069 — cargo do perfil e um perfil por usuário (`0069_core_cargo_hierarquia`; decisão do dono do produto de 14/11/2026)
Decisão: [ADR 0049](../decisoes/0049-cargos-fixos-e-um-perfil-por-usuario.md) (R-20261114-153500, -153800, -154000).

**`perfil.cargo`** text NOT NULL, **sem padrão** (`perfil_cargo_valido`: `vendedor`, `promotor`, `supervisor`, `gerente`, `administrativo`;
lista `CARGOS` do `@macuxi/platform-sdk` (ADR 0049 §1), importada pelo espelho). Quem cria perfil personalizado informa o cargo (insert sem cargo = 23502). O
cargo é editável (o domain do Core decide se o BKO deixa trocar o de fábrica; o banco não trava). Mapeamento base → cargo =
`plataforma.cargo_da_base(text)` (SQL imutável, EXECUTE ao `macuxi_app`), usado no backfill (fábrica e personalizados que já
existiam: o cargo da base deles; não existe perfil sem base) e em `semear_perfis_fabrica` (tenant novo):

| base | vendedor | promotor | supervisor | gerente | analista | assistente | admin | outro |
|---|---|---|---|---|---|---|---|---|
| cargo | vendedor | promotor | supervisor | gerente | administrativo | administrativo | administrativo | administrativo |

Mudar o mapeamento depois = migração nova com `create or replace function plataforma.cargo_da_base` + `update` dos perfis.
O cargo `promotor` tem regra no banco (gerente obrigatório): ver [core.md](core.md) "0069"; trocar o cargo de um perfil em uso
(`update ... set cargo`) também é conferido (gatilho `perfil_conferir_promotor`).

**Um perfil por usuário** — restrição de exclusão `usuario_perfil_um_vivo` em `usuario_perfil`: `exclude using btree (tenant_id
with =, usuario_id with =) where (deleted_at is null) deferrable initially deferred`. No máximo **um vínculo vivo** por (tenant,
usuário); conferida no COMMIT (23P01), então a troca pode apagar o antigo e inserir o novo em qualquer ordem na mesma transação; é
índice, segura também contra duas gravações concorrentes. **Não use `on conflict do nothing` sem alvo** em `usuario_perfil`: o
Postgres recusa restrição adiável como árbitro (use `on conflict (id)`). O único `usuario_perfil_uk` da 0041 continua (o mesmo
perfil vivo duas vezes = 23505 na hora).
- Gatilho `usuario_perfil_principal` (função `garantir_perfil_principal`, create or replace): trocar `core.usuario.perfil` para
  uma base que o usuário não tem **substitui** o vínculo (soft delete do vivo + o de fábrica da base nova). Sem o "com 2+ perfis
  só acrescenta" da 0041.
- Limpeza na migração (quem tinha 2+ vínculos vivos): fica **um**, pela ordem — perfil ativo e vivo antes de inativo/apagado;
  base `admin > gerente > supervisor > analista > assistente > vendedor > promotor` (pela **base**: o cargo `promotor` não muda
  a ordem, o promotor já era o último); na mesma base, o personalizado antes do de
  fábrica (foi a escolha do admin), **salvo na base admin**, em que fica o de fábrica (garante a gestão do acesso, RN-CORE-35);
  depois o vínculo mais novo; por fim o id. Os outros: soft delete com `deleted_at` = instante da migração (=
  `public.macuxi_migracao.aplicada_em` da 0069). `core.usuario.perfil` passa à base do que ficou quando era outra (anda o
  `updated_at`). Lista dos afetados (rodar **antes** do deploy): `db/scripts/diagnostico-0069.sql`, consulta 1.
- As conferências da 0041 (`usuario_sem_perfil`, `usuario_perfil_indisponivel`, `usuario_perfil_principal`, `tenant_ultimo_admin`)
  continuam iguais. Na fixture dois-tenants, desde a 0069, ninguém tem 2 perfis (`vendedor_externo` e `vendedor_balcao` ficam sem
  usuário). Os testes de portal da 0046/0047 montam 2+ perfis só **dentro** da transação (sem COMMIT) para provar a regra mais
  restritiva do portal, que fica como defesa.

**Volta** (`.down.sql`): saem os 4 gatilhos do promotor e as 2 funções deles, a view da hierarquia, a exclusão, `perfil.cargo` (o cargo de personalizado se perde;
reaplicar volta ao da base) e `cargo_da_base`; `garantir_perfil_principal` volta ao texto da 0041 e `semear_perfis_fabrica` ao
da 0051; os vínculos apagados pela 0069 (deleted_at = `aplicada_em` da 0069, perfil ainda ativo e sem vínculo vivo igual) voltam
a vivos. `core.usuario.perfil` **não volta** (fica a base mais alta, que continua entre os perfis). Volte antes o Core que grava o
cargo e lê a view. Testes: `db/testes/cargo-hierarquia.db.test.ts` (estático no PC; fixture e up/down no CI); ajustados
`perfis-acesso`, `portal-multiperfil` e `portal-admin-multiperfil`.

## Funções
- `plataforma.tenant_atual()` (0001): contexto do tenant (falha fechada).
- `plataforma.tenant_por_codigo(text)` (0001): login, SECURITY DEFINER revisada; `pg_temp` no fim do `search_path` (0012); só (id, status) desde a 0052. Fica até a remoção do `codigo_empresa` legado (ADR 0078 D4).
- `plataforma.tenant_por_email(text)` e `plataforma.email_em_outra_empresa(text)` (0111, ADR 0078): login sem código e conferência do cadastro e da carga; seção "0111".
- `plataforma.tenant_da_sessao()` (0052): id, codigo, nome e fuso do tenant da sessão (INVOKER, pela RLS), depois da senha.
- `plataforma.uuid_de_chave(text)` (0005): UUID determinístico (md5 de `macuxi:<chave>` com versão 5 e variante RFC 4122),
  gêmeo de `idDeChave` em `db/src/ids.ts`. Usado nas linhas padrão semeadas em todo tenant.
- `plataforma.resumo_outbox(text[], integer)` (0024): contagens da outbox para o `/v1/saude` (seção evento).
- `plataforma.tenants_ativos()` (0027): ids dos tenants ativos para o agendador do worker (seção tenant); só `macuxi_worker`.
- `plataforma.provisionar_tenant(jsonb)` (0029): onboarding de tenant pelo comando `pnpm tenant:criar` (seção tenant); SECURITY
  INVOKER, só o dono/admin do banco executa.
- LGPD (0024, T-0078; roteiro [lgpd.md](lgpd.md)): `anonimizar_usuario(p_tenant, p_usuario)`, `anonimizar_cliente(p_tenant,
  p_cliente)`, `anonimizar_contato(p_tenant, p_contato)` e `excluir_tenant(p_tenant, p_codigo)`. Todas `SECURITY INVOKER`,
  `search_path` fixo, sem `execute` para `public`, `macuxi_app` ou `macuxi_worker`: só o dono do banco roda, à mão. Devolvem
  `(item|tabela, quantidade)`. `excluir_tenant` exige o código do tenant e `status = 'encerrado'` e apaga toda tabela com
  `tenant_id` (descoberta pelo catálogo). Desde a 0032 (T-0075, B2 do DBaaS; mesma assinatura e retorno) apaga em ordem de
  FK calculada no catálogo, com o ciclo `core.usuario` <-> `core.equipe` quebrado por `update ... = null`, sem
  `session_replication_role` e com gatilhos ligados: roda sem superusuário, pela política `manutencao` (0031). O down da 0032
  volta ao corpo da 0024 (`session_replication_role = replica`, só superusuário).
- Papel `macuxi_manutencao` e política `manutencao` (0031, T-0075, B1 do DBaaS): ver [rls.md](rls.md), "Papel de manutenção".
- Super-admin (0035, T-0087): as 20 funções `sa_*` (EXECUTE só ao `macuxi_portal` desde a 0038, T-0091) e a `provisionar_tenant`
  com `sem_admin`, `parametros` e `ator_id`: seção "Super-admin de plataforma" acima. Desde a 0039 (T-0093): as 12 `sa_*` do
  login só com e-mail e senha e a `criar_super_admin` (deploy): seção "Portal só com e-mail e senha" acima.

## 0057 — leitura restrita de arquivo por perfil (`0057_core_foto_pdv`; T-0147, ADR 0041)
Pedido R-20261110-065020-engenheiro-software. `plataforma.arquivo.perfis_leitura text[]`:
- **NULO = regra de hoje** (ADR 0010: licença + perfil do módulo + carteira do `cliente_id`).
- **Lista** = o usuário precisa ter um destes perfis **e** a carteira (o `GET /v1/arquivos/:id` e a miniatura respondem 404
  sem motivo fora disso, `cache-control: private, no-store`). CHECK `arquivo_perfis_leitura_validos`: 1..7 perfis da
  plataforma (`PERFIS` do platform-sdk), sem nulo; lista vazia é recusada (use nulo).
- Quem grava: o módulo dono no `tx.registrarArquivo` (o Core: `PERFIS_DOC_SENSIVEL` = admin, analista, gerente, supervisor nos tipos
  sensíveis) e o `tx.restringirArquivos` quando o tipo muda de sensível. Sem índice (a leitura é pela PK). Fora do sync.
- Os gatilhos `tenant_semear_filial` (0056) e `tenant_semear_foto_tipo` (0057) entram em `plataforma.tenant` como os da 0006,
  0018, 0037 e 0041: o tenant novo nasce com a filial padrão e o tipo "Fachada", sem mudar `provisionar_tenant`.
- Volta: a coluna e o CHECK saem (a leitura dos sensíveis volta à regra da carteira: desfaça antes a regra do GET).

## Diagnóstico do aparelho (0058, T-0158, ADR 0043) — `diagnostico`. Fora do sync
Migração `0058_plataforma_diagnostico` (volta: `.down.sql`, APAGA os diagnósticos e a sequência; os prints em
`plataforma.arquivo` e os bytes ficam). Desenho `docs/desenho/T-0158.md` §4; contrato `packages/platform-sdk/src/diagnostico.ts`.
Drizzle: `diagnostico` em `db/esquema/plataforma.ts`. O botão "Enviar diagnóstico" (v1.0.4) e a queda automática (v1.0.5)
chegam por `POST /v1/diagnosticos`; a API grava no contexto do tenant (`macuxi_app`), o worker manda o recado automático e o
super-admin lê no portal. **Só dado técnico**: empresa e usuário por id, vindos do token.

| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | gerado no aparelho; repetir o envio = `insert ... on conflict (id) do nothing` e reler o protocolo |
| protocolo | bigint not null | número legível **global** ("nº 0042", `formatarProtocolo` do SDK), default `nextval('plataforma.diagnostico_protocolo_seq')` (sequência `owned by` a coluna, começa em 1). Único (`diagnostico_protocolo_uk`, sem `tenant_id` de propósito: nenhum tenant escolhe o valor). O app não tem INSERT na coluna |
| usuario_id | uuid not null | quem enviou; FK composta `(tenant_id, usuario_id)` → `core.usuario` |
| perfil | text not null | perfil base de quem enviou: os 7 `PERFIS` do SDK (CHECK) |
| origem | text not null | `botao` \| `queda` \| `erro_tela` (`ORIGENS_DIAGNOSTICO`) |
| app | text not null | `campo` \| `gestao` |
| versao_app | text not null | 1..20 (ex.: `1.0.4`) |
| build | text | ≤ 60 (`runtimeVersion`/`nativeBuildVersion`) |
| aparelho_fabricante, aparelho_modelo, android | text | ≤ 60, ≤ 80, ≤ 20. Nunca IMEI, série ou nome do aparelho |
| android_api | integer | 0..1000 |
| tela | text | rota do expo-router, ≤ 200, **sem `?` nem `#`** (CHECK: a query string pode levar dado pessoal; a API corta antes) |
| motivo | text | ≤ 60 (`crash_nativo`, `anr`... ou a origem do erro de tela; nulo no botão) |
| descricao | text | "O que aconteceu?", ≤ 1000, já mascarado pela API (`mascararDadoPessoal`) |
| detalhe | jsonb not null default `{}` | só as chaves `erro`, `saida_android`, `sync`, `ultimas_saidas` (CHECK; a lista tem até 5 saídas do Android, `MAX_SAIDAS_DIAGNOSTICO`), objeto, até 32 KB |
| print_id | uuid | id do print em `plataforma.arquivo` (`modulo = 'plataforma'`, `finalidade = 'print_diagnostico'`, `entidade = 'diagnostico'`). **Sem FK**: o print que não chega sai em 7 dias e a linha fica |
| ocorrido_em | timestamptz not null | instante do aparelho (toque ou `quando` da saída) |
| recebido_em | timestamptz not null default now() | relógio do servidor: ordem da lista, filtros de data e prazo de 90 dias |
| alerta_situacao | text not null default `pendente` | `pendente` \| `enviado` \| `agrupado` \| `falhou` \| `desligado` (recado automático, worker) |
| alerta_tentativas | integer not null default 0 | 0..100 |
| alerta_proxima_em | timestamptz | espera exponencial do worker |
| alerta_recado_id | text | `R-<aaaammdd>-<hhmmss>-<remetente>[-n]` |
| alerta_em | timestamptz | quando o recado foi gravado |
| comuns | | `tenant_id`, `created_at`, `updated_at` (gatilho), `deleted_at` (não usado: o expurgo apaga de fato), `external_id` (sempre nulo) |

Índices: `diagnostico_protocolo_uk (protocolo)`; os da lista do portal, todos com `(recebido_em desc, id desc)` no fim para o
keyset: `diagnostico_recebido_ix` (sem filtro e expurgo), `diagnostico_tenant_ix (tenant_id, ...)`,
`diagnostico_versao_ix (versao_app, ...)`, `diagnostico_modelo_ix (aparelho_modelo, ...)`, `diagnostico_motivo_ix (motivo, ...)`;
`diagnostico_alerta_pendente_ix (alerta_proxima_em) where alerta_situacao = 'pendente'` (lote do worker) e
`diagnostico_usuario_ix (tenant_id, usuario_id)` (FK). Volume: dezenas por dia na plataforma toda; até ~100 mil linhas em 90 dias.

**Acesso** (RLS ligado e forçado):
- `macuxi_app`: `isolamento_tenant`; `select` e `insert` **por coluna** (`id, tenant_id, usuario_id, perfil, origem, app,
  versao_app, build, aparelho_fabricante, aparelho_modelo, android, android_api, tela, motivo, descricao, detalhe, print_id,
  ocorrido_em`) + `usage` na sequência. Sem `update` nem `delete`. O mesmo `id` de outro tenant: o insert não faz nada e a
  releitura não acha (a API responde 409 `DIAGNOSTICO_JA_EXISTE`).
- `macuxi_worker`: `diagnostico_alerta` (`for select using (true)`, todos os tenants) e `diagnostico_alerta_marcar` (`for
  update using (alerta_situacao in ('pendente', 'agrupado')) with check (true)`); `select` por coluna **sem `descricao` e
  `detalhe`** (o recado nunca leva texto livre nem pilha) e `update` só de `alerta_situacao, alerta_tentativas,
  alerta_proxima_em, alerta_recado_id, alerta_em`. Sem `insert` nem `delete` direto.
- `macuxi_portal`: nada na tabela; só as funções abaixo. `manutencao`: a de toda tabela (0031).

**Funções** (SECURITY DEFINER, `search_path = pg_catalog, plataforma, pg_temp`):
- `plataforma.sa_listar_diagnosticos(p_sid uuid, p_filtro jsonb) returns jsonb` — EXECUTE só ao `macuxi_portal`. Sessão
  inválida ou vencida = 28000; admin do cliente = 42501. `p_filtro` (o `DiagnosticoFiltroSchema`, revalidado): `versao`,
  `modelo`, `tenant_id`, `motivo`, `origem` (igualdade), `de` (`recebido_em >=`) e `ate` (`recebido_em <`), `cursor`; chave fora
  do contrato, valor que não é texto ou valor inválido = 22023; texto vazio = sem filtro. Devolve `{ itens: [...], cursor }`
  (`DiagnosticoListaSchema`), 50 por página, do mais novo ao mais antigo; `tenant_nome` = `plataforma.tenant.nome`;
  `tem_print` = há arquivo `recebido`. Cursor opaco `"<recebido_em em UTC com microssegundos>Z|<id>"` (keyset
  `(recebido_em, id) <`); nulo na última página. Audita `sa.diagnostico.listar` com a contagem.
- `plataforma.sa_diagnostico(p_sid uuid, p_id uuid) returns jsonb` — EXECUTE só ao `macuxi_portal`; mesmos códigos de sessão;
  não achou = P0002. Devolve o `DiagnosticoDetalheSchema` (item + `build`, `aparelho_fabricante`, `android_api`, `tela`,
  `descricao`, `erro`, `saida_android`, `ultimas_saidas` (`[]` se ausente), `sync`, `usuario_id`, `perfil`, `alerta {situacao, recado_id, em}`) e mais `print_id`
  e `chave_armazenamento` (do print `recebido`; nulo sem print), que a API usa para ler os bytes e não repassa ao portal.
  Audita `sa.diagnostico.ver` com o id e o protocolo (nunca o texto).
- `plataforma.expurgar_diagnosticos(p_agora timestamptz default now(), p_limite integer default 500) returns table
  (diagnosticos integer, arquivos integer, chaves text[])` — EXECUTE só ao `macuxi_worker` (tarefa diária, desenho §3). Numa
  transação: apaga **de fato** até `p_limite` diagnósticos com `recebido_em < p_agora - 90 dias` (o mais antigo primeiro, `for
  update skip locked`) e o arquivo do print deles; e até `p_limite` prints `aguardando` com mais de 7 dias. Devolve as
  contagens e as chaves do armazenamento para o worker chamar `ArmazenamentoArquivos.remover` **depois do commit** (falhou =
  `warn`; a chave órfã fica sob `<tenant_id>/plataforma/`). `p_limite` 1..5000 (fora = 22023). Repita até `diagnosticos = 0`
  e `arquivos = 0`.

As 2 `sa_*` entram nas listas de conformidade (`db/testes/funcoes-sa.ts` `FUNCOES_SA_0058`; `apps/api/test/funcoes-sa.ts` e
`scripts/deploy/producao/banco-dbaas.sh`, do engenheiro-software): o portal passa a executar **16** `sa_*`. Prova:
`db/testes/diagnostico.test.ts` (estático sempre; banco no CI: RLS entre os 2 tenants, app sem update/delete, worker sem texto
livre, `sa_listar_diagnosticos` recusa o admin do cliente, keyset, expurgo com o print, up/down).

Consultas da API (referência):
```sql
-- POST /v1/diagnosticos (comTenant): grava e relê o protocolo (repetição = 200 com o mesmo protocolo)
insert into plataforma.diagnostico (id, tenant_id, usuario_id, perfil, origem, app, versao_app, build, aparelho_fabricante,
  aparelho_modelo, android, android_api, tela, motivo, descricao, detalhe, print_id, ocorrido_em)
values ($1, plataforma.tenant_atual(), $2, ...) on conflict (id) do nothing returning protocolo;
select usuario_id, protocolo from plataforma.diagnostico where id = $1;   -- 0 linhas = id de outro tenant (409)
-- worker, alerta (60 s)
select id, tenant_id, protocolo, origem, app, versao_app, aparelho_modelo, android, tela, motivo, usuario_id, perfil, print_id, recebido_em
  from plataforma.diagnostico
 where alerta_situacao = 'pendente' and (alerta_proxima_em is null or alerta_proxima_em <= now())
 order by recebido_em limit 10 for update skip locked;
```

## Planos e assinatura (0070, ADR 0047) — `plano` e `assinatura`. Fora do sync
Migração `0070_plataforma_plano_assinatura` (volta: `.down.sql`, APAGA o catálogo e as assinaturas; desfaça antes a 0071 e
desligue `MACUXI_PLANOS` na API). Desenho `docs/desenho/planos-e-licencas.md`; contrato `packages/platform-sdk/src/planos.ts` e
`apps/api/src/planos-portal.ts` (`fontePlanosNoBanco`). Drizzle: `plano` e `assinatura` em `db/esquema/plataforma.ts`. O
catálogo é **dado** (RN-PLA-01): preços, licenças e dias de teste vêm do seed com os números do dono do produto, nunca de código.

### plano — catálogo de planos da plataforma (exceção: sem `tenant_id`; só por função)
| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | `PlanoSchema.id`; a assinatura aponta para ele |
| codigo | text not null | `^[a-z][a-z0-9_]{1,29}$` (`CodigoPlano` do SDK); único entre os vivos (`plano_codigo_uk`, parcial `deleted_at is null`) |
| nome | text not null | 1..60 (o que a coluna Plano do portal mostra) |
| ordem | integer not null default 0 | ≥ 0; ordem de exibição e de "subir de plano" |
| preco_mensal_centavos | bigint not null | ≥ 0, centavos |
| licenca_vendedor, licenca_gestor, licenca_bko, licenca_promotor | integer | licenças incluídas por tipo (RN-PLA-02); **null = sem limite**; ≥ 0 |
| modulos | text[] not null default `{}` | módulos incluídos; só os 8 `MODULOS` do SDK (CHECK `plano_modulos_validos`); core e integracao entram sempre pela API |
| adicionais | jsonb not null default `[]` | `[{ adicional: promotor \| pesquisa \| treinamento, preco_unitario_centavos, incluidos (null = ilimitado) }]`; lista de até 3 (CHECK) |
| meses_gratis_anual | integer not null default 0 | 0..11 (RN-PLA-06: no anual paga-se 12 − isto) |
| dias_teste | integer not null default 0 | 0..90 (0 = sem teste) |
| ativo | boolean not null default true | fora de venda = false (a `sa_gravar_assinatura` recusa com `PLANO_INATIVO`) |
| comuns | | `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` (sem `tenant_id`: `TABELAS_SEM_TENANT_ID`) |

Versão nova do plano (preço ou licenças) = **linha nova** com o mesmo código e a antiga com `deleted_at`: as assinaturas antigas
continuam na linha que contrataram. RLS ligado e forçado. Na 0070, só a política `manutencao` e nenhum grant de tabela; **desde
a 0086** o `macuxi_app` lê só o plano da assinatura viva do próprio tenant (ver "Troca de plano e licenças (0086)"). Worker e
portal continuam sem grant. Volume: poucas linhas.

### assinatura — o plano de cada tenant
| Coluna | Tipo | Regra |
|---|---|---|
| plano_id | uuid not null | FK → `plataforma.plano` (a linha contratada; índice `assinatura_plano_ix`) |
| ciclo | text not null default `mensal` | `mensal` \| `anual` |
| adicionais | jsonb not null default `[]` | `[{ adicional, quantidade 1..100000 }]`, até 3, sem repetir (a `sa_*` confere; o CHECK garante a lista) |
| teste_ate | date | último dia do teste grátis, **inclusive**, no fuso do tenant (RN-PLA-06); null = sem teste |
| paga | boolean not null default false | o teste terminou com contratação, ou começou sem teste. CHECK `assinatura_paga_ou_teste`: `paga or teste_ate is not null` |
| pedido_id | uuid not null | UUID do portal que gravou (chave de idempotência do passo "Empresa com plano") |
| comuns | | `tenant_id` (FK `plataforma.tenant`), `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` |

Uma **viva** por tenant: `assinatura_tenant_uk (tenant_id) where deleted_at is null`. Empresa sem assinatura = legado anterior
aos planos (sem trava, RN-PLA-04). RLS ligado e forçado: `isolamento_tenant` (o `macuxi_app` só **lê** a do próprio tenant) e
`manutencao`; worker e portal sem grant. Escrita só pela `sa_gravar_assinatura`. Fora do sync (`TABELAS_FORA_DO_SYNC`). Volume:
uma linha por tenant. A trava do cadastro de usuários (`plataforma.licencas_do_tenant()`, RN-PLA-04) e a troca de plano
(`sa_trocar_plano`, `assinatura_historico`) estão na 0086.

### Funções
- `plataforma.sa_gravar_assinatura(p_sid uuid, p_tenant uuid, p jsonb) returns jsonb` — a chamada da API
  (`select plataforma.sa_gravar_assinatura($1, $2, $3::jsonb)`). SECURITY DEFINER, `search_path = pg_catalog, plataforma,
  pg_temp`, EXECUTE só ao `macuxi_portal`. Só super-admin: sessão inválida ou vencida = 28000; admin do cliente = 42501.
  `p` = `EntradaAssinatura` da API: `{ plano (código), ciclo, adicionais, teste_ate ('AAAA-MM-DD' | null), paga, pedido_id }`;
  chave fora dessas, valor fora do formato ou `paga = false` sem `teste_ate` = 22023. Plano que não existe (vivo) = 22023 com
  `hint = 'PLANO_DESCONHECIDO'`; plano inativo = `PLANO_INATIVO`; adicional que o plano não vende = `ADICIONAL_FORA_DO_PLANO` (a
  API devolve 422 com o hint). Tenant que não existe ou excluído = P0002. **Idempotente**: uma por tenant (trava consultiva por
  tenant); se já houver assinatura viva, nada muda e devolve `existente` com o `teste_ate` gravado. Retorno
  `{ resultado: 'criada' | 'existente', teste_ate: 'AAAA-MM-DD' | null }`. Audita `sa.assinatura.gravar` com `plano`, `ciclo`,
  `com_teste` e `resultado` (sem dado pessoal). O portal passa a executar **17** `sa_*` (`db/testes/funcoes-sa.ts`
  `FUNCOES_SA_0070`; as listas de `apps/api/test/funcoes-sa.ts`, `scripts/deploy/producao/banco-dbaas.sh` e
  `tests/integracao/banco/conformidade.test.ts` ganham a função pelos donos).
- `plataforma.sa_listar_tenants(p_sid uuid)` (0071, `0071_plataforma_listar_tenants_plano`; volta: `.down.sql` com o texto da
  0039): tudo o que a 0039 fazia (sessão, super-admin todas as vivas, admin do cliente só as do login, módulos do contrato) e
  cada item ganha, por `left join` na assinatura viva e no plano dela: `plano` (`plano.nome` ou null; o nome fica mesmo com a
  linha do plano trocada por versão nova), `teste_ate` (`to_char(teste_ate, 'YYYY-MM-DD')` ou null) e `paga`
  (`coalesce(paga, false)`). A API tira o `paga` e calcula o `em_teste` no fuso de cada empresa (`EmpresaResumoSchema`).

Prova: `db/testes/plano-assinatura.db.test.ts` (estático sempre; banco no CI: acesso direto por papel, CHECKs, a
`sa_gravar_assinatura` com sessão, perfis, erros, hints, idempotência e auditoria, a lista com e sem assinatura, up/down da 0070
e da 0071). Fixture: `PLANOS_FIXTURE` (fixture_pme ativo, fixture_antigo inativo; fora de `ORDEM_TABELAS`, gravados antes) e
`ASSINATURAS_FIXTURE` (A em teste até 2026-11-27; B paga, anual) em `db/seeds/fixtures/dois-tenants.ts`.

Consultas da API (referência):
```sql
-- POST /v1/plataforma/empresas-com-plano, depois da empresa criada (macuxi_portal)
select plataforma.sa_gravar_assinatura($1, $2, $3::jsonb) as r;   -- { resultado, teste_ate }
-- GET /v1/plataforma/empresas (lista com a coluna Plano)
select plataforma.sa_listar_tenants($1) as r;                      -- itens[].plano, teste_ate, paga
```


## Troca de plano e licenças (0086, ADR 0047) — `assinatura_historico`, a trava e as `sa_*` do portal. Fora do sync
Migração `0086_plataforma_planos_troca_licencas` (em cima da 0085; aditiva). Decisão: [ADR 0047](../decisoes/0047-planos-e-licencas.md)
§3 a §6 e §8, revista pela [ADR 0049](../decisoes/0049-cargos-fixos-e-um-perfil-por-usuario.md) (um perfil por usuário, sem
multiperfil); desenho `docs/desenho/planos-e-licencas.md` §3; telas 2 a 6 do portal (`docs/design/telas/portal-config-enxuto.md`
§11.3 e §11.4; R-20261115-123000, item 1). Contrato: `ListaPlanosSchema`, `FichaAssinaturaSchema`, `TrocarPlanoSchema` e
`UsoDeLicencaSchema` (`packages/platform-sdk/src/planos.ts`), chamados por `apps/api/src/planos-portal.ts`. Drizzle:
`assinaturaHistorico` em `db/esquema/plataforma.ts`.

### Catálogo de venda (seed na migração)
Os planos são dado da plataforma e valem em todo ambiente, inclusive produção. Por isso o seed vai na migração, como os perfis de
fábrica (0041) e a linha dos dados legais (0073), e não em `db/seeds/` (só a demo e a Fase M rodam). Números da tabela do §11.3
da spec (ponte de 14/11, R-20261114-132600, item 1). Ids fixos `00830000-0000-4000-8000-00000000000N`; código já vivo no catálogo
não é sobrescrito (`on conflict do nothing`). Preço novo = linha nova (versão), nunca `update` no seed.

| codigo | nome | ordem | preco_mensal_centavos | vendedor | gestor | bko | promotor |
|---|---|---|---|---|---|---|---|
| `light` | Light | 1 | 61000 | 10 | 1 | 1 | 0 |
| `pme` | PME | 2 | 119700 | 20 | 2 | 3 | 0 |
| `enterprise` | Enterprise | 3 | 171900 | 30 | 3 | 5 | 0 |
| `corporate` | Corporate | 4 | 259250 | 50 | 5 | 5 | 0 |

Todos: `modulos` = core, catalogo, vendedor, gestor e integracao; `adicionais` = Promotor 8000, Pesquisa 1000 e Treinamento 1000
centavos por mês, todos com `incluidos` 0 (o adicional liga o módulo); `meses_gratis_anual` 2 (anual = 10 × o mensal) e
`dias_teste` 14. A fixture dois-tenants usa planos só de teste (`fixture_pme`, `fixture_antigo`), sem colidir com estes.

### assinatura_historico — uma linha por troca de plano (RN-PLA-05)
| Coluna | Tipo | Regra |
|---|---|---|
| assinatura_id | uuid not null | FK composta `assinatura_historico_assinatura_fk` (tenant_id, assinatura_id) → `plataforma.assinatura` (tenant_id, id); a 0086 cria o alvo `assinatura_tenant_id_uk` unique (tenant_id, id) na assinatura (o down o apaga) |
| pedido_id | uuid not null | UUID do portal (`TrocarPlanoSchema.pedido_id`); único por tenant (`assinatura_historico_pedido_uk (tenant_id, pedido_id)`): é a chave de idempotência da troca |
| plano_anterior_id, plano_id | uuid not null | FK → `plataforma.plano` (a linha de antes e a de depois) |
| ciclo_anterior, ciclo | text not null | `mensal` \| `anual` |
| adicionais_anteriores, adicionais | jsonb not null default `[]` | `[{ adicional, quantidade }]`, até 3 |
| modulos_ligados | text[] not null default `{}` | módulos que a troca inseriu ou religou no `tenant_modulo` (só os 8 `MODULOS`) |
| super_admin_id | uuid | quem trocou (sem FK; a `auditoria_plataforma` guarda a sessão) |
| comuns | | `tenant_id` (FK), `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` |

Índice `assinatura_historico_assinatura_ix (tenant_id, assinatura_id, created_at)`. RLS ligado e forçado: `isolamento_tenant` (o
`macuxi_app` só **lê** as do próprio tenant), `manutencao` e `leitura` (o `macuxi_leitura` da 0078 lê as do próprio tenant;
sem coluna sensível, SELECT na tabela); worker e portal sem grant. Escrita só pela `sa_trocar_plano`. Fora
do sync (`TABELAS_FORA_DO_SYNC`). Volume: poucas linhas por tenant. Fixture: uma troca em A e uma em B
(`ASSINATURAS_FIXTURE.*.historico`).

### Mudanças de acesso nas tabelas da 0070
- `plataforma.plano`: política `isolamento_tenant` (`for select`) para o `macuxi_app` com `id in (plano_id da assinatura viva do
  tenant atual)` e `grant select`. Sai de `TABELAS_SO_POR_FUNCAO` (continua em `TABELAS_SEM_TENANT_ID`). Só leitura; a escrita é do dono.
- `plataforma.assinatura`: `grant update (updated_at)` ao `macuxi_app`, o privilégio que o Postgres exige para o `select ... for
  no key update` da trava (vale para todo `for ...` de travar linha). O gatilho `assinatura_so_trava` (BEFORE UPDATE) recusa com
  42501 todo UPDATE de quem tem os privilégios do `macuxi_app` (`pg_has_role(current_user, 'macuxi_app', 'usage')`: ele mesmo ou
  papel que o herda; `member` pegaria o admin, membro com SET e sem INHERIT), menos quem tem os do dono da tabela (as `sa_*`
  DEFINER e o superusuário); travar a linha não dispara gatilho. O app continua sem INSERT, sem DELETE e sem UPDATE nas outras colunas.

### A trava do cadastro de usuários (RN-PLA-04)
`plataforma.licencas_do_tenant()` → `(item text, contratadas integer, em_uso integer, teste_ate text, paga boolean)`: 6 linhas na
ordem de `ITENS_CONTADOS` (`vendedor`, `gestor`, `bko`, `promotor`, `pesquisa`, `treinamento`); `teste_ate` (`AAAA-MM-DD` ou
null) e `paga` se repetem em cada linha. O Core chama na **mesma transação** do insert ou update do usuário, dentro de
`comTenant`, e converte com `usoPorItem` para a `conferirNovoUsuario` do SDK.
- SECURITY INVOKER, sob RLS do tenant corrente (`app.tenant_id`); EXECUTE só ao `macuxi_app`.
- 1º comando: `select ... from plataforma.assinatura where tenant_id = tenant_atual() and deleted_at is null for no key update`
  (conflita consigo mesmo, com o `for update` da `sa_trocar_plano` e com todo UPDATE da linha; não segura o `for key share` das
  FKs que apontam para a assinatura). 2º comando (foto nova): a contagem. Dois cadastros simultâneos ficam em fila e o segundo já vê o usuário do primeiro (a corrida da
  última vaga). Exige READ COMMITTED, o padrão: em REPEATABLE READ o segundo contaria com a foto antiga.
- Sem assinatura (legado anterior aos planos) ou sem contexto: nenhuma linha (não trava).
- Apoio (SECURITY INVOKER, `search_path` fixo, sem EXECUTE para PUBLIC):
  - `plataforma.contratadas_do_plano(plano, adicionais jsonb)` → `(item, contratadas)`: gêmea de `licencasContratadas`
    (RN-PLA-01). Vendedor, gestor e BKO = os do plano; promotor = plano + adicional; Pesquisa e Treinamento = incluídos no plano
    + adicional, 0 se o plano não vende nem tem o módulo, sem limite (null) se tem o módulo sem vender; `null` + adicional =
    `null`. IMMUTABLE; EXECUTE ao `macuxi_app`.
  - `plataforma.licencas_em_uso(p_tenant uuid)` → `(item, em_uso)`: RN-PLA-02 e RN-PLA-03 com a ADR 0049. Conta o usuário ativo e
    não excluído (o bloqueado continua contando) pela **base** do seu perfil vivo e ativo: vendedor; promotor; supervisor e
    gerente = gestor; analista, assistente e admin = bko (= `LICENCA_DO_PERFIL` do SDK, conferido no teste estático). Sem
    prioridade de multiperfil: há um perfil por usuário (`usuario_perfil_um_vivo`). Pesquisa e Treinamento: usuário ativo com o
    módulo efetivo (`perfil_modulo` do perfil ∩ `tenant_modulo` ativo − exceção `remover` do usuário), de qualquer tipo. STABLE;
    EXECUTE ao `macuxi_app` (outro tenant, pela RLS, dá zeros); o dono a usa nas `sa_*` com o tenant da chamada.
  - `plataforma.situacao_das_licencas(plano, adicionais jsonb, p_tenant uuid)` → `(item, contratadas, em_uso, n)`: a única
    junção das duas, na ordem de `contratadas_do_plano` (`n` = posição). A trava e as `sa_*` leem daqui. STABLE; EXECUTE ao
    `macuxi_app`.
  - `plataforma.plano_json(plano)` → o `PlanoSchema` (licenças em objeto). Só o dono.

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; o portal ganha 3 `sa_*`)
SQLSTATE: 28000 sessão inválida ou vencida; 42501 permissão; P0002 não achou; 22023 validação (na escrita, com o código no `hint`).
- `plataforma.sa_listar_planos(p_sid uuid) returns jsonb` → `{ itens: Plano[] }` (`ListaPlanosSchema`): todos os planos vivos,
  ativos e inativos, por `ordem` e `codigo`. Super-admin e admin do cliente. Sem auditoria (a API audita a requisição).
- `plataforma.sa_assinatura_da_empresa(p_sid uuid, p_tenant uuid) returns jsonb` → a ficha sem o `valor` (a API calcula com
  `valorDaAssinatura`): `{ tenant_id, plano, ciclo, adicionais, teste_ate, paga, desde, atualizada_em, licencas }`, com `desde` e
  `atualizada_em` em ISO UTC e `licencas` = os 6 itens `{ item, contratadas, em_uso }` (os mesmos números da trava). Super-admin:
  qualquer empresa. Admin do cliente: só a empresa escolhida na sessão; outra = 42501, antes de dizer se ela existe. Sem
  assinatura ou empresa inexistente = P0002 (a API devolve 404 `SEM_ASSINATURA`).
- `plataforma.sa_trocar_plano(p_sid uuid, p_tenant uuid, p jsonb) returns jsonb` → `{ resultado: 'trocada' | 'existente',
  modulos_ligados: text[] }`. Só super-admin. `p` = `EntradaTrocaDePlano` da API: `{ plano, ciclo, adicionais, pedido_id, modulos }`;
  chave fora ou formato errado = 22023. Ordem:
  1. trava consultiva por tenant (a mesma da `sa_gravar_assinatura`) e a assinatura viva em `for update` (a mesma linha da trava
     do cadastro); empresa ou assinatura ausente = P0002;
  2. **idempotente**: `pedido_id` já no histórico do tenant devolve `existente` e nada muda;
  3. plano do catálogo: `PLANO_DESCONHECIDO`, `PLANO_INATIVO`, `ADICIONAL_FORA_DO_PLANO`; `modulos` diferente de core e integracao
     + os do plano + os adicionais (`modulosDaAssinatura`) = `MODULOS_FORA_DO_PLANO`;
  4. RN-PLA-05: contratadas do plano novo × em uso, item a item; abaixo do uso = 22023 `PLANO_ABAIXO_DO_USO` (a mensagem traz os
     itens), nada muda e nenhum usuário é desativado;
  5. grava plano, ciclo e adicionais na assinatura (`teste_ate` e `paga` não mudam);
  6. **liga** no `tenant_modulo` os módulos do plano: insere o que falta e religa o desligado (`ativado_em` = agora,
     `desativado_em` = null). **Nunca desliga** módulo: desligar é do BKO de licenças (RN-CORE-02, retenção de 90 dias), que
     confere quem usa. Os perfis do módulo novo (`perfil_modulo`) o admin liga no BKO;
  7. grava o histórico e audita `sa.assinatura.trocar` (`plano`, `plano_anterior`, `ciclo`, `resultado`, `modulos_ligados`; sem
     dado pessoal).

Conferência no fim da migração: nenhuma `sa_*` para app, worker ou PUBLIC; as 3 novas ao portal; o total do portal = o de antes
+ 3 (pela diferença, porque as 0075 a 0085 de outros lotes também acrescentam `sa_*`); a trava e as de apoio só ao app;
`plano_json` e o gatilho só do dono; nenhum privilégio de tabela fora do desenho. `db/testes/funcoes-sa.ts` ganhou
`FUNCOES_SA_PLANOS` (em `FUNCOES_SA_ATUAIS`); a API e o `banco-dbaas.sh` leem essa lista (RD-0910).

Consultas (referência):
```sql
-- portal (macuxi_portal)
select plataforma.sa_listar_planos($1) as r;                       -- { itens }
select plataforma.sa_assinatura_da_empresa($1, $2) as r;           -- ficha sem valor
select plataforma.sa_trocar_plano($1, $2, $3::jsonb) as r;         -- { resultado, modulos_ligados }
-- cadastro de usuários do Core (macuxi_app, na transação do insert/update, comTenant)
select item, contratadas, em_uso, teste_ate, paga from plataforma.licencas_do_tenant();
```
Plano esperado (sem Postgres local; EXPLAIN a confirmar no CI): a assinatura pelo índice único parcial `assinatura_tenant_uk`; a
contagem percorre os usuários do tenant (`core.usuario` por `tenant_id`), o vínculo por `usuario_perfil_usuario_ix` e o perfil
pela PK; centenas de usuários por tenant, bem abaixo da meta de 300 ms.

**Volta** (`.down.sql`): apaga as 3 `sa_*`, a trava e as de apoio, o gatilho, os grants novos, a política do plano, o histórico e
os 4 planos do seed que nenhuma assinatura usa (os usados ficam). As assinaturas ficam como a última troca deixou e os módulos
ligados continuam. Antes: desligue `MACUXI_PLANOS` na API e volte o Core sem a trava.

Prova: `db/testes/planos-troca-licencas.db.test.ts` (estático sempre, inclusive o seed contra a tabela do §11.3 da spec; banco no
CI: catálogo, RLS, trava = SDK, ficha, troca com idempotência, módulos e recusa abaixo do uso, admin do cliente de outra empresa;
banco efêmero: a corrida da última vaga com COMMIT de verdade e o up/down).

## Ações da empresa (0072, ADR 0052) — inativar, backup e excluir. Fora do sync
Migração `0072_plataforma_empresa_acoes` (em cima da 0071; volta: `.down.sql`, que APAGA os registros de backup, exclusão e
empresa excluída e as colunas da inativação; desligue antes `MACUXI_EMPRESA_ACOES` e o worker de backup). Desenho
`docs/desenho/empresa-acoes.md` §4; contrato `packages/platform-sdk/src/empresa-acoes.ts` (RN-PLA-07..11). Drizzle: colunas
novas do `tenant` e `backupEmpresa`, `backupEmpresaParte`, `exclusaoEmpresa`, `empresaExcluida` em `db/esquema/plataforma.ts`.
Teste: `db/testes/empresa-acoes.db.test.ts`.

### tenant — colunas da inativação (RN-PLA-07)
| Coluna | Tipo | Regra |
|---|---|---|
| inativada_em | timestamptz | quando ficou inativa (`status = 'suspenso'`, rótulo "Inativa"); null = ativa |
| motivo_inativacao | text | opcional (a tela envia `{}`; null = sem motivo); `MOTIVOS_INATIVACAO` do SDK (CHECK `tenant_motivo_inativacao_valido`); sem texto livre |

CHECK `tenant_inativacao_coerente`: ativo ⇔ sem data, e o motivo só existe fora de `ativo` (suspenso e encerrado sempre com a
data; o motivo pode ser nulo). Gatilho `tenant_inativacao_preencher` (BEFORE): status `ativo` limpa os dois; status fora de
`ativo` sem data ganha `now()`, sem motivo (o `update ... set status = 'suspenso'` direto continua valendo). Na migração, as
linhas fora de `ativo` ganharam a data do `updated_at` e motivo nulo.

### Tabelas que sobrevivem à exclusão (exceção da regra 5; só por função)
As quatro têm `empresa_id` **sem FK** (ou o próprio id, na `empresa_excluida`) e nenhum `tenant_id`, como a
`auditoria_plataforma`: a `excluir_tenant` não as toca. RLS ligado e forçado, só a política `manutencao`, nenhum grant de tabela
(`macuxi_app`, `macuxi_worker` e `macuxi_portal`: 42501). `TABELAS_SEM_TENANT_ID` e `TABELAS_SO_POR_FUNCAO`.

**backup_empresa** — um job de backup por linha (RN-PLA-08).
| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | gerado no portal (chave de idempotência do pedido) |
| empresa_id | uuid not null | o tenant (sem FK) |
| codigo | text not null | código da empresa no pedido (vai ao manifesto) |
| situacao | text not null default `em_andamento` | `em_andamento` → `pronto` \| `falhou` → `apagado` (retenção) |
| consistente | boolean not null default false | pedido com a empresa inativa e ela inativa até o fim (a `sa_reativar_tenant` zera o do backup em andamento; a `fechar_backup` reconfere `inativada_em <= iniciado_em`) |
| pedido_em, iniciado_em, concluido_em, expira_em | timestamptz | `iniciado_em` = 1ª vez que o worker pegou; `expira_em` = fim + 30 dias (o da exclusão: fim da exclusão + 90 dias) |
| progresso_pct | integer not null default 0 | 0..100; as partes levam até 90, o fechamento a 100 |
| tamanho_bytes, tabelas, linhas, arquivos | bigint/integer | do fechamento (`tabelas` e `linhas` somados das partes) |
| erro_codigo | text | `^[A-Z][A-Z0-9_]{1,59}$`, só (e sempre) em `falhou` |
| bloqueado_ate | timestamptz | concessão do worker (10 min, renovada a cada página e parte) |
| super_admin_id, sessao_id | uuid | quem pediu |
| comuns | | `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` |

CHECKs: pronto tem `concluido_em`, `tamanho_bytes` e 100%; em andamento sem `concluido_em`. Índices: um em andamento por
empresa (`backup_empresa_um_em_andamento_uk`), `(empresa_id, pedido_em desc, id)` (lista do portal), fila `(pedido_em, id)` dos
em andamento e `expira_em` dos prontos e falhos (retenção). Volume: poucas linhas por empresa por mês.

**backup_empresa_parte** — parte confirmada no bucket: `backup_id` (FK, `on delete cascade`), `tabela`
(`esquema.tabela`), `ordem` (da `ordem_do_backup`), `linhas`, `bytes`, `sha256` (hex); única por `(backup_id, tabela)` (o worker
retoma da última confirmada; regravar a mesma parte só a atualiza).

**exclusao_empresa** — o job da exclusão (RN-PLA-09): `id` (portal), `empresa_id`, `codigo`, `backup_id` (FK para o backup que
liberou), `situacao` (`em_andamento` \| `concluida` \| `falhou`), `etapa` (`banco` → `arquivos` → `fim`), `pedida_em`,
`concluida_em`, `linhas_apagadas`, `arquivos_apagados`, `contagem` (jsonb: linhas apagadas por tabela, o retorno da
`excluir_tenant`), `erro_codigo` (só e sempre em `falhou`), `bloqueado_ate`, `super_admin_id`, `sessao_id` e os comuns.
Concluída tem `concluida_em` e etapa `fim`. Uma em andamento por empresa (`exclusao_empresa_em_andamento_uk`).

**empresa_excluida** — o registro da empresa apagada (RN-PLA-10): `id` (= o do tenant), `codigo`, `documento` (CNPJ),
`razao_social`, `excluida_em`, `backup_id`, `exclusao_id` (FKs), `super_admin_id` e os comuns. Código único entre as excluídas
(`empresa_excluida_codigo_uk`, `lower(codigo)`). A restauração (operação manual, desenho §3) apaga a linha do id restaurado.

### Código da licença nunca reaproveitado (RN-PLA-10)
- Gatilho `tenant_codigo_nao_reaproveitado` (BEFORE INSERT ou UPDATE OF `codigo` em `plataforma.tenant`): código de empresa
  excluída com **outro** id = 23505. Vale para `provisionar_tenant`, `sa_provisionar_tenant`, `atribuir_codigo_licenca` e
  qualquer insert. O mesmo id (restauração) passa.
- `sortear_codigo_licenca` (create or replace; mesma assinatura e ACL da 0068) não sorteia código de empresa excluída.

### Despachante e e-mail pulam a empresa inativa (RN-PLA-07)
`plataforma.tenant_esta_ativo(p_tenant uuid) returns boolean` (SECURITY DEFINER, EXECUTE só ao `macuxi_worker`): status `ativo` e
não apagado. As políticas do worker passam a usá-la: `despacho_outbox` (`plataforma.evento`, SELECT) =
`nome like 'plataforma.tenant.%' or tenant_esta_ativo(tenant_id)`; `despacho_email` (`plataforma.email_saida`, SELECT) =
`tenant_esta_ativo(tenant_id)`. As consultas do despachante e do worker de e-mail **não mudam**: as linhas da empresa inativa
ficam esperando (sem contar tentativa) e voltam ao reativar. O agendador já parava (`tenants_ativos`, 0027).

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; o portal passa a 25 `sa_*`)
Todas: sessão inválida = 28000; admin do cliente = 42501; o código do contrato vai no `hint` do erro.

| Função | Retorno | Erros |
|---|---|---|
| `sa_inativar_tenant(p_sid uuid, p_tenant uuid, p_motivo text)` | `SituacaoEmpresaResposta` (`resultado` `alterado` \| `sem_mudanca`); grava status, data e motivo (`p_motivo` opcional: null = sem motivo), auditoria `tenant.inativado` e o evento `plataforma.tenant.inativado@1` na outbox, na mesma transação | 22023 (motivo fora da lista); P0002 `TENANT_NAO_ENCONTRADO`; 55000 `EXCLUSAO_EM_ANDAMENTO` |
| `sa_reativar_tenant(p_sid uuid, p_tenant uuid)` | idem; auditoria `tenant.reativado`, evento `plataforma.tenant.reativado@1`; o backup em andamento deixa de ser consistente | P0002; 55000 `EXCLUSAO_EM_ANDAMENTO` |
| `sa_pedir_backup(p_sid uuid, p_tenant uuid, p_id uuid)` | `BackupEmpresa` (o mesmo id devolve o mesmo); auditoria `tenant.backup_pedido` | P0002; 55000 `EXCLUSAO_EM_ANDAMENTO` / `BACKUP_EM_ANDAMENTO`; 23505 (id de backup de outra empresa) |
| `sa_listar_backups(p_sid uuid, p_tenant uuid, p_backup uuid)` | `{ itens: BackupEmpresa[] }` (até 20, do mais novo; `p_backup` = só aquele; vale para a empresa excluída) | P0002 |
| `sa_pedir_exclusao(p_sid uuid, p_tenant uuid, p_id uuid, p_backup uuid, p_codigo text)` | `ExclusaoEmpresa` (`em_andamento`/`banco`; o mesmo id devolve a mesma); auditoria `tenant.exclusao_pedida` | P0002; 55000 `EXCLUSAO_EM_ANDAMENTO`; 22023 `EXCLUSAO_EMPRESA_ATIVA`, `EXCLUSAO_SEM_BACKUP`, `EXCLUSAO_BACKUP_ANTES_DA_INATIVACAO`, `EXCLUSAO_BACKUP_VENCIDO`, `EXCLUSAO_CODIGO_NAO_CONFERE`; 23505 (id de outra empresa) |
| `sa_ler_exclusao(p_sid uuid, p_tenant uuid)` | `ExclusaoEmpresa` mais recente ou null (também depois de concluída) | — |
| `sa_reautenticar(p_sid uuid)` | table `(super_admin_id, email, senha_hash)` do super-admin da sessão (a API confere a senha e conta a falha em `sa_tentativa_falha`); auditoria `sa.reautenticar` | — (0 linhas = conta inativa) |
| `sa_acoes_das_empresas(p_sid uuid)` | `{ itens: [{ tenant_id, inativada_em, motivo_inativacao, ultimo_backup, exclusao, exclusao_bloqueada }] }` das empresas vivas; a API junta no item da `sa_listar_tenants` pelo `tenant_id` (sem ele, é o `AcoesDaEmpresaSchema`) | — |

A senha do super-admin é conferida pela API **antes** da `sa_pedir_exclusao`, que revalida a `conferirExclusao` na transação
(pela interna `exclusao_bloqueada`).

### Funções do worker (SECURITY DEFINER; EXECUTE só ao `macuxi_worker`; o tenant sai sempre da linha do job)
- `pegar_backup() returns jsonb` — próximo backup em andamento sem concessão viva (`for update skip locked`), marca `iniciado_em`
  na 1ª vez e dá 10 min; devolve `BackupEmpresa` + `codigo` + `partes` (tabelas já confirmadas). null = fila vazia.
- `tabelas_do_backup(p_backup uuid) returns table (ordem, tabela, chave text[], adiar text[])` — a `ordem_do_backup` (só com o
  backup em andamento: 55000; inexistente: P0002).
- `exportar_backup_pagina(p_backup uuid, p_tabela text, p_depois jsonb, p_limite integer) returns table (chave jsonb, linha
  jsonb)` — página por keyset da chave primária (`p_depois` = a `chave` da última linha; null = do começo; `p_limite` 1..5000),
  só do tenant da linha do backup; `linha` = `to_jsonb` da linha inteira (a restauração volta com `jsonb_populate_record`).
  Tabela fora da lista = 22023.
- `registrar_parte_backup(p_backup uuid, p_tabela text, p_linhas bigint, p_bytes bigint, p_sha256 text) returns jsonb` —
  idempotente por (backup, tabela); progresso até 90%.
- `fechar_backup(p_backup uuid, p_resultado jsonb) returns jsonb` — `{ situacao: 'pronto', tamanho_bytes, arquivos }` (exige
  todas as partes: 55000 `BACKUP_INCOMPLETO`) ou `{ situacao: 'falhou', erro_codigo }`; reconfere a consistência; expira em 30
  dias; evento `backup_concluido@1` ou `backup_falhou@1` na outbox do tenant; auditoria `tenant.backup_concluido`/`_falhou`.
- `backups_vencidos(p_limite integer)` (1..500) e `marcar_backup_apagado(p_backup uuid)` — retenção (RN-PLA-11): falho vencido;
  pronto vencido com outro pronto mais novo da empresa, ou da empresa excluída (o pronto mais novo de quem existe sempre fica).
- `pegar_exclusao() returns jsonb` — próxima exclusão em andamento sem concessão viva.
- `executar_exclusao(p_exclusao uuid) returns jsonb` — etapa `banco`, na transação do worker: reconfere, `encerrado`,
  `excluir_tenant` (0032), outros backups em andamento da empresa = `falhou`/`EMPRESA_EXCLUIDA`, backup da exclusão guardado 90
  dias, `empresa_excluida`, auditoria `tenant.excluido` (detalhes = payload de `plataforma.tenant.excluido@1`), etapa
  `arquivos`. Conferência que não passa = exclusão `falhou` com o código (empresa intacta). Etapa já passada = devolve.
- `fechar_exclusao(p_exclusao uuid, p_resultado jsonb) returns jsonb` — `{ situacao: 'concluida', arquivos_apagados }` (só na
  etapa `arquivos`) ou `{ situacao: 'falhou', erro_codigo }` (só na etapa `banco`; na `arquivos`, 55000: tente de novo).

### Internas (SECURITY INVOKER; só o dono)
`instante_iso(timestamptz)`, `backup_empresa_json(backup_empresa)`, `exclusao_empresa_json(exclusao_empresa)`,
`exclusao_bloqueada(p_tenant, p_backup, p_exclusao)` (a `conferirExclusao` do SDK, mesma ordem) e `ordem_do_backup()`:
`plataforma.tenant` (ordem 1) e toda tabela com `tenant_id`, mães antes das filhas; ciclo de FK (hoje `core.usuario` ↔
`core.equipe`) e autorreferência anulável viram colunas `adiar` (a restauração grava nulo e completa no fim).

Pendente (fora da 0072): a restauração (`db/backup/restaurar-empresa.mjs`, com o leitor do manifesto, e o ensaio backup →
exclusão → restauração no CI). Os gatilhos de semeadura (`tenant_semear_*` na inserção do tenant, `usuario_perfil_principal`,
`resposta_normalizar`) gravam linhas que o backup também traz: a restauração precisa desligá-los (`alter table ... disable
trigger user` pelo dono, numa janela) ou apagar o semeado antes de cada tabela. Exceção: `core.usuario_codigo_fdv_contador`, `core.cliente_codigo_fdv_contador` e os
gatilhos de Código FDV de `core.usuario` e `core.cliente` ficam ligados (0080 e 0098; restauração em qualquer ordem, ver core.md). O teste desta migração prova a outra metade: o
que a exclusão apaga é, tabela a tabela, o que o backup exportou.

Consultas da API e do worker (referência):
```sql
select plataforma.sa_inativar_tenant($1, $2, $3) as r;            -- POST …/inativar
select plataforma.sa_reativar_tenant($1, $2) as r;                -- POST …/reativar
select plataforma.sa_pedir_backup($1, $2, $3) as r;               -- POST …/backups (202)
select plataforma.sa_listar_backups($1, $2, $3) as r;             -- GET …/backups[/:backup_id]
select * from plataforma.sa_reautenticar($1);                     -- POST …/exclusao, antes da sa_pedir_exclusao
select plataforma.sa_pedir_exclusao($1, $2, $3, $4, $5) as r;     -- POST …/exclusao (202)
select plataforma.sa_ler_exclusao($1, $2) as r;                   -- GET …/exclusao (null = 404)
select plataforma.sa_acoes_das_empresas($1) as r;                 -- GET /v1/plataforma/empresas (bloco acoes)
select plataforma.pegar_backup() as r;                            -- worker (macuxi_worker)
select * from plataforma.exportar_backup_pagina($1, $2, $3::jsonb, 5000);
```

### 0074 — pacote pronto da primeira carga (`0074_plataforma_sync_pacote`; ADR 0054)
`plataforma.sync_pacote` e `plataforma.sync_pacote_pedido`: dicionário completo, RLS, grants, índices e ciclo de vida em
[sync-pacote.md](sync-pacote.md).

## 0079 — arquivos do lote de fotos e trabalho sob demanda (`0079_catalogo_foto_lote`; T-0174, ADR 0058)
Mesma migração das tabelas do lote ([catalogo.md](catalogo.md), "0079"). Teste: `db/testes/foto-lote.db.test.ts`.

**`arquivo`**: `arquivo_tipo_valido` = `image/jpeg` \| `image/png` \| `image/webp` \| `application/zip`
(`TIPOS_ARQUIVO_BANCO` em `db/esquema/plataforma.ts`; o `TIPOS_ARQUIVO` do SDK fica contido nele). `arquivo_tamanho_faixa` por
tipo: imagem 1..8388608 (8 MiB), ZIP 1..524288000 (500 MiB). A rota antiga de foto continua com 2 MB no código (teto por
categoria da API). `arquivo_recebido_completo`: o ZIP fica `recebido` no `concluir` **sem** `sha256` (o SHA é calculado no
trabalho e fica em `catalogo.foto_lote.sha256`); a `chave_armazenamento` do ZIP é a da parte 1 (`<id>.p001.zip`); a imagem
recebida continua exigindo o `sha256`. Volta: o down devolve os CHECKs da 0005 e **falha (55000)** se houver PNG, WEBP, ZIP ou arquivo acima de 2 MiB.

### trabalho — trabalho sob demanda de um módulo. Fora do sync
Disparado por evento da outbox (o consumidor da plataforma grava em `comTenant`, `macuxi_app`), executado em fatias pelo laço
do worker. Um vivo por `(tenant_id, modulo, nome, alvo_id)` (`trabalho_alvo_uk`): grave com `insert ... on conflict do nothing`.

| Coluna | Tipo | Regra |
|---|---|---|
| modulo | text not null | `^[a-z][a-z0-9-]*$` |
| nome | text not null | `^[a-z][a-z0-9_]*$`, ≤ 100 (ex.: `processar_foto_lote`) |
| alvo_id | uuid not null | entidade do módulo (ex.: `catalogo.foto_lote.id`); sem FK |
| evento_id | uuid | evento da outbox que disparou; sem FK (a outbox tem retenção) |
| situacao | text not null default `pendente` | `pendente` \| `em_execucao` \| `concluido` \| `falhou` |
| tentativas, fatias | integer not null default 0 | >= 0 |
| proxima_em | timestamptz not null default now() | quando pode rodar de novo |
| travado_ate, travado_por | timestamptz, text | juntos (`trabalho_trava_par`); obrigatórios no `em_execucao`; processo 1..200 |
| ultimo_erro | text | **só código** `^[A-Za-z0-9_.:-]{1,100}$` (nunca mensagem nem dado pessoal) |
| concluido_em | timestamptz | só e sempre no `concluido` e no `falhou` |

Índice `trabalho_fila_ix (situacao, proxima_em)`. **macuxi_app**: select e insert no próprio tenant (RLS), sem UPDATE/DELETE.
**macuxi_leitura** (0078): select e a política `leitura`.
**macuxi_worker**: nenhum privilégio de tabela; só EXECUTE nas funções (SECURITY DEFINER, `search_path = pg_catalog, plataforma,
pg_temp`, só tenants `ativo` e vivos):

| Função | O que faz |
|---|---|
| `trabalho_reservar(p_processo text, p_trava_s integer)` → `table(id, tenant_id, modulo, nome, alvo_id, tentativas, fatias)` | 0 ou 1 linha: o vencido mais antigo (`pendente` com `proxima_em <= now()` ou `em_execucao` com trava vencida), `for update skip locked`; marca `em_execucao`, `travado_ate = now() + p_trava_s`, `travado_por`. p_processo 1..200, p_trava_s 1..3600 (senão 22023) |
| `trabalho_devolver(p_id uuid, p_processo text, p_resultado text, p_erro text, p_espera_s integer)` → boolean | só com a trava do processo (false = perdeu a trava; nada muda). `continua` → `pendente` agora, `fatias + 1`; `concluido` → `concluido`, `fatias + 1`; `adiar` → `pendente` daqui a `p_espera_s`, sem contar tentativa (licença inativa); `erro` (com `p_erro`) → `tentativas + 1`, `ultimo_erro`, `pendente` daqui a `p_espera_s` ou, com `p_espera_s` nulo, `falhou` (definitivo). Solta a trava |
| `trabalho_renovar(p_id uuid, p_processo text, p_trava_s integer)` → boolean | estende a trava entre os itens; false = não é mais deste processo |
## Frases da carga (0081, T-0181) — `frase_carga`. Global, só por função, fora do sync por linha
Migração `0081_plataforma_frase_carga` (volta: `.down.sql`, APAGA as frases, inclusive as incluídas e editadas no portal; a
auditoria fica). Spec aprovada: `docs/design/carga-aviso-frases/spec.md` §2 a §4 e `frases.md` (commit `3cdb384`). Drizzle:
`fraseCarga` em `db/esquema/plataforma.ts`. Teste: `db/testes/t0181-frase-carga.db.test.ts`.

**Tabela global, sem `tenant_id`** (exceção declarada em `db/src/excecoes.ts`: `TABELAS_SEM_TENANT_ID` e `TABELAS_SO_POR_FUNCAO`,
e em `db/scripts/conferir-rls.sql`): as frases valem para todas as empresas e só o super-admin (time Macuxi) cadastra; frase por
empresa não foi pedida (spec §4). Mesmo precedente das tabelas globais da 0035/0039 (`super_admin`, `portal_sessao`...): RLS
ligado e forçado, só a política `manutencao`, **nenhum grant de tabela** para `macuxi_app`, `macuxi_worker` ou `macuxi_portal`.
Sem dado de tenant e sem dado pessoal.

| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid pk | as 30 iniciais: `uuid_de_chave` pela fórmula do cabeçalho de `packages/platform-sdk/src/frase-carga.ts`; as incluídas: `gen_random_uuid()` |
| numero | integer not null | o "Nº" do portal; >= 1; único (`frase_carga_numero_uk`); na inclusão = `max(numero) + 1`; nunca reusado (não há exclusão) |
| texto | text not null | 1..90 caracteres depois do `btrim` (`FRASE_CARGA_MAX`), gravado sem espaços nas pontas; único entre as vivas sem diferenciar maiúsculas nem espaços nas pontas (`frase_carga_texto_uk`, `lower(btrim(texto)) where deleted_at is null`) |
| ativa | boolean not null default true | inativa sai do sorteio do app no próximo sync e continua no portal |
| ordem | integer not null | >= 1; ordem de leitura do app; a incluída recebe `max(ordem) + 1` |
| created_at, updated_at, deleted_at, external_id | | comuns (regra 5); `updated_at` pelo gatilho `frase_carga_updated_at`; `deleted_at` e `external_id` sem uso hoje |

Índices: `frase_carga_numero_uk (numero)`, `frase_carga_texto_uk` (acima) e `frase_carga_ativa_ix (ordem, numero) where ativa and
deleted_at is null` (leitura do app). Volume: dezenas de linhas.

**Carga inicial** (na própria migração): as 30 do `frases.md`, texto literal, Nº e ordem 1..30, todas ativas;
`on conflict do nothing` **sem alvo** (idempotente: id, Nº ou texto vivo já existentes ficam como estão). O teste do banco
(`t0181-frase-carga.db.test.ts`) confere o seed (texto, Nº e id) contra o `FRASES_CARGA_INICIAIS` do SDK.

**Funções** (SECURITY DEFINER, `search_path = pg_catalog, plataforma, pg_temp`, padrão da 0058; assinaturas alinhadas com a
API na tabela da seção 3, "Banco — funções que a API chama", de `docs/desenho/T-0181.md`):
- `plataforma.sa_listar_frases_carga(p_sid uuid) returns jsonb` → `{ itens: [{ id, numero, texto, ativa, ordem }] }`: as vivas,
  ativas primeiro e depois as inativas, cada grupo pelo `numero`. Audita `sa.frase_carga.listar` com a contagem.
- `plataforma.sa_incluir_frase_carga(p_sid uuid, p_id uuid, p_texto text) returns jsonb` → `{ id, numero, texto, ativa, ordem }`:
  `p_id` gerado pela API (nulo = o banco gera); nasce ativa, `numero = max(numero) + 1` e `ordem = max(ordem) + 1` (tabela
  travada na transação). Reenvio com o mesmo `p_id` e o mesmo texto (sem diferenciar maiúsculas nem espaços nas pontas) devolve
  a frase já gravada, sem nova auditoria; o mesmo `p_id` com outro texto = 23505. Audita `sa.frase_carga.incluir` com
  `frase_id` e `numero` (nunca o texto).
- `plataforma.sa_editar_frase_carga(p_sid uuid, p_id uuid, p_texto text, p_ativa boolean) returns jsonb` → a frase depois. Nulo =
  não muda; ativar/desativar = `p_ativa` com `p_texto` nulo; só grava quando algo muda. Audita `sa.frase_carga.editar` com
  `frase_id`, `numero`, `texto_mudou` e `ativa`.
- As 3: EXECUTE só ao `macuxi_portal`. Erros para a API traduzir (pelo código): sessão inválida ou vencida **28000**; admin do
  cliente **42501**; id não achado ou apagado **P0002**; texto vazio ou acima de 90 **23514** (do CHECK
  `frase_carga_texto_tamanho`; a API recusa antes, com 422 pelo SDK); repetida entre as vivas **23505** (do índice
  `frase_carga_texto_uk`; também o mesmo `p_id` com outro texto na inclusão). O limite e a repetida são decididos só pela
  tabela (RD-0523): as funções não repetem a checagem e propagam o erro do banco. Sem exclusão (desativar basta).
- `plataforma.frases_carga_ativas() returns jsonb` → `{ frases: [{ id, texto, ordem }] }` (`language sql stable`): as ativas e
  vivas, por `ordem, numero`. EXECUTE só ao `macuxi_app` (`GET /v1/sync/frases-carga`, dentro do `comTenant` da requisição;
  nada de tenant entra nem sai). O aparelho guarda a lista e sorteia offline.

As 3 `sa_*` entram nas listas de conformidade (`db/testes/funcoes-sa.ts` `FUNCOES_SA_CARGA`; em `FUNCOES_SA_ATUAIS`, uma
constante por lote da v1.0.14). Fora deste caminho, a cargo dos donos:
`apps/api/test/funcoes-sa.ts` e `scripts/deploy/producao/banco-dbaas.sh` (engenheiro-software) e
`DEFINER_REVISADAS`/`DEFINER_REVISADAS_PORTAL` de `tests/integracao/banco/conformidade.test.ts` (testes). A conferência do fim da
0081 não fixa o total de `sa_*` (fica em `db/testes/funcoes-sa.ts`): confere as 3 novas no portal e nenhuma `sa_*` no app, no
worker ou em PUBLIC.

Consultas da API (referência):
```sql
-- portal (macuxi_portal, sessão do super-admin)
select plataforma.sa_listar_frases_carga($1) as r;                       -- GET /v1/plataforma/frases-carga
select plataforma.sa_incluir_frase_carga($1, $2, $3) as r;               -- POST (sid, id, texto)
select plataforma.sa_editar_frase_carga($1, $2, $3, $4) as r;            -- PATCH /:id (texto e/ou ativa; ausente = null)
-- app (macuxi_app)
select plataforma.frases_carga_ativas() as r;                            -- GET /v1/sync/frases-carga
```

## Logo e nome fantasia da empresa (0083, T-0182) — colunas em `tenant`. Fora do sync
Migração `0083_plataforma_tenant_logo` (aditiva; volta: `.down.sql`, que APAGA o nome fantasia e os metadados das logos — os
objetos ficam órfãos no armazenamento, apagáveis pela chave `<tenant_id>/plataforma/...`; antes do down, volte a API sem as
rotas da marca). Desenho `docs/desenho/T-0182-logo-cliente.md` §1.2; spec `docs/design/telas/logo-cliente.md`; contrato
`MarcaEmpresaSchema` em `packages/platform-sdk/src/empresa-logo.ts`. Decisão do gerente (T-0182): **só o super-admin grava**
(RN-CORE-33; a logo e o nome fantasia são cadastrados só no portal `config.`). Drizzle: colunas novas do `tenant` em
`db/esquema/plataforma.ts`. Teste: `db/testes/tenant-logo.db.test.ts`.

### tenant — colunas da marca
Os **bytes** da logo ficam no armazenamento de arquivos da plataforma (disco em dev/CI, S3 em produção); aqui só os metadados.
Nenhum índice novo (lida sempre pela PK).

| Coluna | Tipo | Regra (CHECK) |
|---|---|---|
| nome_fantasia | text | sem espaço nas pontas, não vazio, até 80 (`tenant_nome_fantasia_valido`); null = a tela usa a razão social (`nome`) |
| logo_id | uuid | gerado pela API a cada envio |
| logo_tipo | text | `image/png` ou `image/jpeg` (`tenant_logo_tipo_valido`) |
| logo_sha256 | text | `^[0-9a-f]{64}$` (`tenant_logo_sha256_hex`); idempotência e `ETag` |
| logo_tamanho_bytes | integer | 1 a 1048576 (`tenant_logo_tamanho_faixa`) |
| logo_largura_px | integer | 1 a 4096 (`tenant_logo_largura_faixa`) |
| logo_altura_px | integer | 200 a 4096 (`tenant_logo_altura_faixa`) |
| logo_chave | text | `<id do tenant>/plataforma/<aaaa-mm>/<logo_id>.png` ou `.jpg`, com a extensão do `logo_tipo` (`tenant_logo_chave_formato`): só a chave do próprio tenant e da própria logo |
| logo_atualizada_em | timestamptz | quando a logo atual foi gravada |

CHECK `tenant_logo_completa`: as 8 `logo_*` todas nulas ou todas preenchidas.
Leitura pelo app: o `macuxi_app` já lê a linha do **próprio** tenant (`select` da 0001 com a política `isolamento_tenant`); a
API lê as colunas novas junto com o fuso, sem grant novo. Ninguém da aplicação grava direto (sem `update`); o portal não lê a
tabela (só pelas funções).
**macuxi_leitura** (0078): o SELECT de tabela vira SELECT por coluna, sem `logo_sha256` e `logo_chave` (sensíveis pelo nome,
regra 8; padrão da 0079 em `catalogo.produto_midia`); a política `leitura` fica. O down devolve o SELECT de tabela.

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; mais 4 `sa_*`)
Todas: sessão inválida = 28000; tenant nulo = 22023; tenant inexistente ou apagado = P0002 (`hint` `TENANT_NAO_ENCONTRADO`),
conferido **depois** do perfil (o admin de outra empresa não descobre se ela existe). Retorno `MarcaEmpresa` + `logo.chave`
(só a API usa; a rota tira antes de responder):
`{ tenant_id, razao_social, nome_fantasia, logo: null | { sha256, tipo, tamanho_bytes, largura_px, altura_px, atualizada_em, chave } }`.

| Função | Quem | Retorno e regra | Erros |
|---|---|---|---|
| `sa_marca_da_empresa(p_sid uuid, p_tenant uuid) returns jsonb` | super-admin (qualquer empresa) ou admin do cliente só na empresa atual da sessão | a marca | 42501 (outra empresa) |
| `sa_gravar_nome_fantasia(p_sid uuid, p_tenant uuid, p_nome text) returns jsonb` | **só super-admin** | a marca; `null` apaga; igual = nada muda nem audita; novo audita `sa.empresa.nome_fantasia` `{ antes, depois }`; `for update` | 42501; 23514 (CHECK) |
| `sa_gravar_logo(p_sid uuid, p_tenant uuid, p jsonb) returns jsonb` | **só super-admin** | a marca + `chave_anterior` (texto ou null). `p` com exatamente `id, tipo, sha256, tamanho_bytes, largura_px, altura_px, chave`. Mesmo `sha256` do gravado = nada muda nem audita (a `logo.chave` da resposta é a gravada: se for outra, a API apaga o objeto que acabou de enviar). Senão grava, `logo_atualizada_em = now()`, audita `sa.empresa.logo.gravar` `{ sha256_antes, sha256_depois }` (sem bytes) | 42501; 22023 (forma: chave a mais/a menos, tipo JSON errado, `id` fora de UUID minúsculo, número não inteiro ou com mais de 9 dígitos); 23514 (CHECKs) |
| `sa_remover_logo(p_sid uuid, p_tenant uuid) returns jsonb` | **só super-admin** | a marca (`logo: null`) + `chave_anterior`; já sem logo = nada muda nem audita; senão audita `sa.empresa.logo.remover` `{ sha256_antes }` | 42501 |

Interna (SECURITY INVOKER; só o dono): `marca_da_empresa_json(p_tenant uuid)` monta o jsonb num lugar só.

Consultas da API (referência):
```sql
select plataforma.sa_marca_da_empresa($1, $2) as r;              -- GET …/marca e GET …/logo (chave e tipo)
select plataforma.sa_gravar_nome_fantasia($1, $2, $3) as r;      -- PUT …/marca
select plataforma.sa_gravar_logo($1, $2, $3::jsonb) as r;        -- PUT …/logo, depois de gravar o objeto
select plataforma.sa_remover_logo($1, $2) as r;                  -- DELETE …/logo, depois apaga chave_anterior
select nome, nome_fantasia, logo_sha256, logo_tipo, logo_largura_px, logo_altura_px, logo_chave
  from plataforma.tenant where id = $1;                           -- macuxi_app, contexto do tenant (lerTenant)
```

### Ocultar a marca do Macuxi (0091; item 15 do teste de campo do Campo v1.0.16)
Migração `0091_plataforma_tenant_ocultar_marca_macuxi` (aditiva; volta: `.down.sql`, que APAGA a escolha das empresas —
anote antes com `select id from plataforma.tenant where ocultar_marca_macuxi`; antes do down, volte a API sem a rota nova e
sem o campo no contrato da marca). Rota `PUT /v1/plataforma/empresas/:tenant_id/marca/ocultar-macuxi` (engenheiro-software).
Teste: `db/testes/tenant-ocultar-marca.db.test.ts`.

| Coluna | Tipo | Regra |
|---|---|---|
| ocultar_marca_macuxi | boolean not null default false | true = o app e o BKO mostram só a marca do cliente, sem a do Macuxi |

- Leitura pelo app e pelo BKO: `select ocultar_marca_macuxi from plataforma.tenant where id = plataforma.tenant_atual()` — o
  `macuxi_app` lê pelo SELECT de tabela da 0001 com a política `isolamento_tenant` (só a própria linha), sem grant novo; não
  grava. O `macuxi_leitura` ganha SELECT na coluna (não é sensível).
- O jsonb da marca (interna `marca_da_empresa_json`, usada pelas 5 `sa_*` da marca) ganha `ocultar_marca_macuxi`:
  `{ tenant_id, razao_social, nome_fantasia, ocultar_marca_macuxi, logo }`.
- `sa_gravar_ocultar_marca(p_sid uuid, p_tenant uuid, p_ocultar boolean) returns jsonb` — **só super-admin** (RN-CORE-33;
  admin do cliente = 42501, mesmo na própria empresa); sessão inválida = 28000; tenant ou `p_ocultar` nulo = 22023; empresa
  inexistente ou apagada = P0002 (`TENANT_NAO_ENCONTRADO`). Devolve a marca (com `logo.chave`, que a rota tira); igual = nada
  muda nem audita; novo audita `sa.empresa.ocultar_marca` `{ antes, depois }`; `for update`. EXECUTE só ao `macuxi_portal`.

```sql
select plataforma.sa_gravar_ocultar_marca($1, $2, $3) as r;      -- PUT …/marca/ocultar-macuxi
```

## Zerar dados da empresa (0100, ADR 0068) — `limpar_cadastros`, `limpeza_copia`, `zerar_empresa` e `zerar_previa`. Fora do sync
Migração `0100_plataforma_zerar_empresa` (em cima da 0099; número provisório; v1.0.31). Volta: `.down.sql`, que devolve as cópias
à `public.macuxi_limpeza_backup` do #675 e APAGA os registros de zerar e as prévias do portal (desligue antes as rotas e o worker
do zerar).
Desenho `docs/desenho/empresa-zerar.md` §2, §4 e §5; contrato `packages/platform-sdk/src/empresa-zerar.ts` (RN-PLA-12). Drizzle:
`zerarEmpresa`, `zerarPrevia` e `limpezaCopia` em `db/esquema/plataforma.ts`. Teste: `db/testes/empresa-zerar.db.test.ts`. A `excluir_tenant`
fica como na 0032.

### A regra: `limpar_cadastros(p_tenant uuid, p_lote text, p_entidades text[] default null, p_exigir_hub_parado boolean default true, p_simular boolean default false)`
`returns table (r_ordem int, r_tabela text, r_modo text, r_linhas bigint)`. SECURITY DEFINER, `search_path = pg_catalog, pg_temp`,
sem EXECUTE para ninguém (só o dono, as SECURITY DEFINER da 0100 e o migrador no workflow). Não abre nem fecha transação.
- **Empresa inteira** (`p_entidades` nulo) = o corpo da `pg_temp.macuxi_limpar_cadastros` do PR #675
  (`scripts/producao/limpar-cadastros-rotina.sql`; as regras do cabeçalho dela valem aqui): raízes (os 11 cadastros do ERP com
  `external_id`, todos os pedidos e os usuários não administradores), cascata (FK, nome de coluna, `plataforma.arquivo` pelo
  `entidade_id`, posse × autoria), `c_fica`, soft no domínio e físico no Hub (`c_fisico`), outbox, filiais sem o `external_id`,
  pacote de sync `substituido` e `girar_geracao_base`. O teste guarda o retrato fixo do resultado do #675 nos dados de
  `scripts/producao/teste/limpar-cadastros-dados.sql` (`RETRATO_675`: ordem, tabela, modo e linhas) e confere o resumo, a cópia
  e o estado final contra ele; sem segunda cópia da rotina.
- **Por entidade** (`p_entidades` = lista de `ENTIDADES_ZERAR`; vazia, repetida ou fora da lista = 22023): raízes = as tabelas do
  mapa (linhas vivas com `external_id`; `vendedor` = os usuários não administradores); a mesma cascata e mais "pedido inteiro"
  (o pedido que perde item sai); depois, o Hub de **toda entidade afetada** (as pedidas e as que caíram pela cascata, mesma
  regra da `entidades_afetadas_limpeza`: título, nota e endereço ao zerar cliente) — as 8 tabelas com a coluna `entidade`,
  inclusive `lote`, `registro_atual` e `cursor_entidade`; staging, erros e recebidos pela cascata; as não afetadas ficam.
  Sem isso o reenvio delta da dependente com a mesma chave voltava `repetido` e nada era recriado; derivados só pela cascata; filiais só com `filial` na lista; outbox só pelo `agregado_id`; pacote e `geracao_base` sempre.
- **Simular** (`p_simular`): as mesmas raízes e a mesma cascata, só contando o que o UPDATE e o DELETE pegariam (sem cópia, sem
  UPDATE, sem DELETE, sem trava, sem girar a geração); o resumo é igual ao do executado (o teste prova). Usado pela prévia.
- **Trava do Hub só da empresa** (com `p_exigir_hub_parado`, fora do simular): `select … for update` no `integracao.conector` e
  nos `integracao.lote` da empresa. As FKs de `lote`, `sessao_carga` e `registro_atual` para o conector tomam `FOR KEY SHARE`, que
  espera o `FOR UPDATE`: lote, sessão e registro novos da empresa esperam; a troca de situação do lote (recebido → processando,
  reprocessar) também. O Hub das outras empresas segue (antes era `lock table … share row exclusive`, que parava todas; o teste
  prova com duas conexões). Sem mudar o Hub. O worker tem `lock_timeout` de 5 s: 55P03 e nova tentativa.
- **Mudanças do §4.1** sobre o #675: lote `^[0-9]{8}T[0-9]{6}Z(-[0-9a-f]{8})?$` (22023); cópia em `limpeza_copia` (lote repetido
  = 23505); a trava acima e a recusa 55000 `ZERAR_HUB_PROCESSANDO` só com `p_exigir_hub_parado`; rótulos =
  nome puro da tabela e o `r_modo` diz o que foi feito (`soft`, `fisico`, `filial` em `core.filial`, `sync_pacote`, `girar` em
  `plataforma.tenant`); tabelas temporárias `on commit drop`.

Mapa e apoio (SECURITY INVOKER, imutáveis, sem EXECUTE para ninguém):
- `mapa_limpeza_entidades() returns jsonb` — `{ entidade: { ordem, raizes[] } }`, as 16 de `ENTIDADES_ZERAR` na ordem de carga:
  filial (sem raiz), vendedor (`core.usuario`), catalogo_no, forma_pagamento, prazo_pagamento, produto, produto_unidade, preco
  (`catalogo.tabela_preco` e `catalogo.tabela_preco_item`: o registro do Hub é o item), tabela_escalonada, estoque
  (`catalogo.estoque_saldo` e `catalogo.deposito`), cliente, cliente_endereco, transportadora, rota, titulo e nota (`core.nota_erp`).
- `entidades_limpeza_ordenadas(text[]) returns text[]` — as conhecidas, sem repetição, na ordem de carga.
- `entidades_afetadas_limpeza(p_resultado jsonb, p_entidades text[]) returns text[]` — as pedidas e as entidades cujas raízes
  tiveram linhas `soft` (filial: linhas no modo `filial`), na ordem de carga. Ex.: zerar `cliente` derruba endereços, títulos e
  notas do cliente → `cliente, cliente_endereco, titulo, nota`.

Volta e descarte (SECURITY INVOKER, sem EXECUTE para ninguém; o migrador pelo workflow):
- `restaurar_limpeza(p_tenant uuid, p_lote text) returns table (r_tabela text, r_modo text, r_linhas bigint)` — o
  `limpar-cadastros-restaurar.sql` do #675 promovido: físico volta inteiro (pais antes dos filhos), soft volta o `deleted_at`,
  filial volta o `external_id`, gira a geração; lote sem cópia = P0002. Lote de um zerar do portal: `desfeito_em` e auditoria
  `tenant.zerar_desfeito`. A cópia fica.
- `descartar_limpeza(p_tenant uuid, p_lote text) returns bigint` — apaga a cópia do lote (LGPD); zerar do portal ganha
  `expurgado_em`.

### Tabelas (só por função: RLS ligado e forçado, só a `manutencao`, nenhum grant; app, worker e portal 42501)
**limpeza_copia** — a cópia de cada linha que a limpeza muda, na mesma transação. As 6 primeiras colunas = as da
`public.macuxi_limpeza_backup` do #675, na mesma ordem, com o tenant em `empresa_id` (o `.copy` da VM entra com `\copy
plataforma.limpeza_copia (lote, empresa_id, tabela, modo, linha, copiado_em) from …`); depois as comuns da regra 5. Sem
`tenant_id` nem FK, como as da 0072 (`TABELAS_SEM_TENANT_ID`): sobrevive à `excluir_tenant` e sai pelo descarte ou pelo expurgo.
| Coluna | Tipo | Regra |
|---|---|---|
| lote | text not null | formato do lote |
| empresa_id | uuid not null | o tenant (sem FK) |
| tabela | text not null | `esquema.tabela` |
| modo | text not null | `soft` \| `fisico` \| `filial` \| `sync_pacote` |
| linha | jsonb not null | `to_jsonb` da linha inteira (objeto) |
| copiado_em | timestamptz not null default now() | |
| id, created_at, updated_at, deleted_at, external_id | | comuns |
Índices: `(lote, tabela)` e `(empresa_id, lote)`. A 0100 move para ela as linhas da `public.macuxi_limpeza_backup`, se existir, e
apaga a `public`. Volume: uma linha por linha mudada (o portal recusa acima de 2 milhões); guarda dado do tenant pelo prazo da
cópia (portal: 7 dias, `expurgar_zerar`; workflow: descarte manual). `TABELAS_SO_POR_FUNCAO`.

**zerar_empresa** — o job do portal (sem `tenant_id` nem FK: `TABELAS_SEM_TENANT_ID`, sobrevive à `excluir_tenant`).
| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | do portal (chave de idempotência) |
| empresa_id | uuid not null | o tenant (sem FK) |
| codigo | text not null | código da empresa no pedido |
| lote | text not null unique | carimbo UTC do pedido + `-` + 8 primeiros dígitos do id |
| entidades | text[] | nulo = a empresa inteira; senão ≥ 1, sem repetição, na ordem de carga |
| entidades_afetadas | text[] | só no concluído (`entidades_afetadas_limpeza`) |
| situacao | text not null default `em_andamento` | `em_andamento` → `concluido` \| `falhou`; um em andamento por empresa |
| pedido_em, concluido_em | timestamptz | concluído ⇔ `concluido_em`, `linhas_apagadas`, `contagem`, `copia_expira_em` e `entidades_afetadas` |
| linhas_apagadas | bigint | soma das linhas `soft` e `fisico` |
| contagem | jsonb | lista `LinhaLimpeza[]` (`[{tabela, modo, linhas}]`), só as com linhas |
| copia_expira_em | timestamptz | `concluido_em` + 7 dias |
| expurgado_em, desfeito_em | timestamptz | a cópia saiu (`expurgar_zerar`, `descartar_limpeza`) · restaurado (`restaurar_limpeza`) |
| erro_codigo | text | `^[A-Z][A-Z0-9_]{1,59}$`, só e sempre em `falhou` |
| tentativas, bloqueado_ate | integer, timestamptz | worker (concessão de 10 min; teto 3, depois `falhou` `ZERAR_FALHOU`) |
| super_admin_id not null, sessao_id | uuid | quem pediu |
| comuns | | `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` |
Índices: em andamento único por empresa, `(empresa_id, pedido_em desc, id)`, fila e expurgo. Poucas linhas por empresa.

**zerar_previa** — a prévia: pedida pelo portal, contada pelo worker (fora do pool do portal, de 10 s), lida pelo portal. Sem
`tenant_id` nem FK (`TABELAS_SEM_TENANT_ID`), como a `zerar_empresa`.
| Coluna | Tipo | Regra |
|---|---|---|
| id | uuid | do portal (chave de idempotência) |
| empresa_id | uuid not null | o tenant (sem FK) |
| entidades | text[] | nulo = a empresa inteira; senão ≥ 1, sem repetição, na ordem de carga |
| situacao | text not null default `em_andamento` | `em_andamento` → `pronta` \| `falhou` |
| resultado | jsonb | só e sempre na `pronta`: `{linhas: [{ordem, tabela, modo, linhas}], entidades_afetadas: [...], total}` |
| erro_codigo | text | `^[A-Z][A-Z0-9_]{1,59}$`, só e sempre em `falhou` (`ZERAR_FALHOU`, `TENANT_NAO_ENCONTRADO`) |
| tentativas, bloqueado_ate | integer, timestamptz | worker (concessão de 2 min; teto 3, depois `falhou` `ZERAR_FALHOU`) |
| expira_em | timestamptz not null default now() + 1 hora | vencida: a leitura não acha e o `pegar_previa_zerar` apaga |
| super_admin_id not null, sessao_id | uuid | quem pediu |
| comuns | | `created_at`, `updated_at` (gatilho), `deleted_at`, `external_id` |
Índices: `(empresa_id, created_at desc, id)`, fila (`em_andamento`) e `(expira_em, id)`. Poucas linhas (vivem 1 hora).

### Portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; 42 `sa_*`)
Sessão inválida = 28000; admin do cliente = 42501; o código do contrato vai no `hint`.
| Função | Retorno | Erros |
|---|---|---|
| `sa_pedir_previa_zerar(p_sid uuid, p_tenant uuid, p_id uuid, p_entidades text[] default null)` | `PreviaZerarEmpresa` (abaixo) em andamento; o mesmo id devolve a mesma prévia; não conta nada (quem conta é o worker) | P0002 `TENANT_NAO_ENCONTRADO`; 22023 entidades; 23505 id de outra empresa |
| `sa_ler_previa_zerar(p_sid uuid, p_tenant uuid, p_id uuid)` | `PreviaZerarEmpresa` ou null (nenhuma, vencida ou de outra empresa) | — |
| `sa_pedir_zerar(p_sid uuid, p_tenant uuid, p_id uuid, p_codigo text, p_entidades text[] default null)` | `ZerarEmpresa` em andamento (o mesmo id devolve o mesmo), sem recontar; auditoria `tenant.zerar_pedido` `{zerar_id, lote, entidades}` | P0002; 55000 `EXCLUSAO_EM_ANDAMENTO`, `ZERAR_EM_ANDAMENTO`, `BACKUP_EM_ANDAMENTO`, `ZERAR_HUB_PROCESSANDO`; 22023 `ZERAR_CODIGO_NAO_CONFERE` e entidades; 23505 id de outra empresa |
| `sa_ler_zerar(p_sid uuid, p_tenant uuid)` | `ZerarEmpresa` mais recente ou null | — |

`PreviaZerarEmpresa` (`zerar_previa_json`, interna): `{ id, situacao, entidades, linhas: [{ordem, tabela, modo, linhas}],
entidades_afetadas, total, bloqueio, erro_codigo, criado_em }`. `linhas` (só as com contagem, na ordem do executar),
`entidades_afetadas` e `total` (soft + físico = o `linhas_apagadas` do executar) só na `pronta`; `bloqueio` calculado na leitura.
`modo` é o do resumo da `limpar_cadastros` (o mesmo da `contagem` do zerar): saem `soft` e `fisico` (somam o `total`); não saem
`filial` (`core.filial` perde só o `external_id`), `sync_pacote` (`plataforma.sync_pacote` vira `substituido`) e `girar`
(`plataforma.tenant`, nova geração da base). Medida (23/11/2026, Postgres 16 local): ~2 milhões de linhas (1.999.963) no
`executar_zerar` em 1 min 27 s; a prévia (simular) em 23 s.

`zerar_bloqueado(p_tenant, p_zerar, p_total)` (interna) é a fonte única do bloqueio (RN-PLA-12): exclusão (ou `encerrado`), zerar,
backup, lote do Hub em `processando`, volume acima de `zerar_max_linhas()`. Chega à tela pelo `bloqueio` da prévia e pelo
`erro_codigo` do zerar recusado no worker (`sa_ler_zerar`).

Internas de um lugar só (SECURITY INVOKER, sem EXECUTE para ninguém; só as funções da 0100 chamam):
- `zerar_max_linhas() returns bigint` (immutable, 2.000.000) — o teto de linhas do portal, lido pela `zerar_bloqueado` e pela
  `executar_zerar`;
- `zerar_max_pegadas() returns integer` (immutable, 3) — o teto de vezes que o worker pega o mesmo zerar (`pegar_zerar`) ou a mesma
  prévia (`pegar_previa_zerar`) sem fechar;
- `resumir_limpeza(p_tenant, p_lote, p_entidades, p_exigir_hub_parado, p_simular) returns table (linhas jsonb, total bigint)` — o
  resumo da `limpar_cadastros`: `linhas` = as com contagem, na ordem do resumo, com `ordem`; `total` = soft + físico. A
  `executar_previa_zerar` grava as `linhas` como vêm; a `executar_zerar` grava a `contagem` sem a `ordem` (`LinhaLimpezaSchema` é
  `.strict()`).

### Worker (SECURITY DEFINER; EXECUTE só ao `macuxi_worker`; o tenant sai da linha do job)
- `pegar_previa_zerar() returns table (id uuid, empresa_id uuid)` — apaga as vencidas (até 500), fecha `falhou` `ZERAR_FALHOU` a
  pegada `zerar_max_pegadas()` vezes sem fechar e devolve a próxima em andamento, viva, sem concessão (`skip locked`), 2 min,
  `tentativas + 1`.
- `executar_previa_zerar(p_previa uuid) returns jsonb` — a `resumir_limpeza(tenant, lote, entidades, false, true)` (simular, sem
  trava do Hub) numa subtransação desfeita; grava `pronta` com o resultado; erro = `falhou` `ZERAR_FALHOU`; empresa que saiu =
  `falhou` `TENANT_NAO_ENCONTRADO`; já fechada = devolve.
- `pegar_zerar() returns table (id uuid, empresa_id uuid)` — fecha `falhou` `ZERAR_FALHOU` (auditoria `tenant.zerar_falhou`) o
  pegado `zerar_max_pegadas()` vezes sem fechar, pela `fechar_zerar` (o processo caiu no meio; nada foi apagado); devolve o
  próximo em andamento sem concessão viva (`skip locked`), 10 min, `tentativas + 1`; nenhum = nenhuma linha.
- `executar_zerar(p_zerar uuid) returns jsonb` — reconfere (bloqueio = `fechar_zerar` com o código, nada muda, sem erro); roda a
  `resumir_limpeza(tenant, lote, entidades, true, false)`; acima de `zerar_max_linhas()` = 22023 `ZERAR_VOLUME_ALTO` (desfaz); lote
  do Hub no meio = 55000 `ZERAR_HUB_PROCESSANDO`; fecha `concluido` com a `contagem`, as `entidades_afetadas` e a cópia por 7 dias; auditoria
  `tenant.zerado` (payload de `plataforma.tenant.zerado@1`: `tenant_id`, `codigo`, `zerar_id`, `lote`, `entidades`,
  `linhas_apagadas`, `copia_expira_em`, `zerado_em`). Já fechado = devolve.
- `fechar_zerar(p_zerar uuid, p_erro_codigo text) returns jsonb` — `falhou` com o código e a auditoria `tenant.zerar_falhou` (o
  único lugar; `pegar_zerar` e `executar_zerar` também fecham por ela); já falhou = devolve; concluído = 55000.
- `expurgar_zerar(p_limite integer) returns integer` — até `p_limite` (1..500) zerar concluídos vencidos: apaga a cópia do lote e
  marca `expurgado_em`; devolve quantos. Os lotes do workflow não entram.

Consultas (referência):
```sql
select plataforma.sa_pedir_previa_zerar($1, $2, $3, $4::text[]) as r;   -- POST …/zerar/previa (id do portal)
select plataforma.sa_ler_previa_zerar($1, $2, $3) as r;                  -- GET …/zerar/previa/:id (null = 404)
select plataforma.sa_pedir_zerar($1, $2, $3, $4, $5::text[]) as r;       -- POST …/zerar (202), depois da sa_reautenticar
select plataforma.sa_ler_zerar($1, $2) as r;                             -- GET …/zerar (null = 404)
select id, empresa_id from plataforma.pegar_previa_zerar();              -- worker
select plataforma.executar_previa_zerar($1) as r;                        -- worker
select id, empresa_id from plataforma.pegar_zerar();                     -- worker
select plataforma.executar_zerar($1) as r;                               -- worker, numa transação de 15 min
select plataforma.fechar_zerar($1, $2);                                  -- worker, depois do ROLLBACK
select plataforma.expurgar_zerar($1) as n;                               -- worker, de hora em hora
select * from plataforma.limpar_cadastros(:'tenant'::uuid, :'lote', string_to_array(nullif(:'entidades', ''), ','), :'gravar'::boolean);  -- workflow
select * from plataforma.restaurar_limpeza(:'tenant'::uuid, :'lote');    -- workflow, restaurar
select plataforma.descartar_limpeza(:'tenant'::uuid, :'lote');           -- workflow, descartar
```

## Dados da empresa, quem sou eu e senha do super-admin (0102, v1.0.34) — colunas em `tenant`. Fora do sync
Migração `0102_plataforma_dados_da_empresa` (aditiva; autorização do dono do produto R-20261124-191902; a 0101 é a do
faturamento). Volta: `.down.sql`, que apaga as 4 funções e as 10 colunas e PERDE o cadastro das empresas (anote antes com a
consulta do cabeçalho do up); a razão social (`nome`) e a senha trocada ficam; antes do down, volte a API sem as rotas novas.
Drizzle: colunas novas do `tenant` em `db/esquema/plataforma.ts`. Teste: `db/testes/dados-empresa.db.test.ts`.

### tenant — colunas do cadastro
O resto do cadastro já existia: razão social = `nome`; CNPJ = `documento`; nome fantasia = `nome_fantasia` (0083, gravado só
pela `sa_gravar_nome_fantasia`). Todas text nulas; CHECK `tenant_<coluna>_formato` em cada uma. Nenhum índice novo.

| Coluna | Regra (CHECK) |
|---|---|
| logradouro | sem espaço nas pontas, não vazio, até 200 |
| numero | idem, até 20 |
| complemento | idem, até 100 |
| bairro | idem, até 100 |
| municipio | idem, até 100 |
| uf | `^[A-Z]{2}$` e uma das 27 UFs |
| cep | `^[0-9]{8}$` (só dígitos) |
| telefone | `^[0-9]{10,11}$` (DDD + número, só dígitos) |
| email | sem espaço nas pontas, até 254, regex da `super_admin_email_formato` (0035) |
| inscricao_estadual | `^(ISENTO\|[0-9]{2,14})$` |

O `macuxi_app` lê a própria linha (`isolamento_tenant`, 0001) e não grava; o portal não lê a tabela; o `macuxi_leitura` ganha
SELECT nas 10 (nenhuma sensível pelo nome).

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; mais 4 `sa_*`, 46 no total até a 0106)
Sessão inválida = 28000. `DadosDaEmpresa` = `{ tenant_id, cnpj, razao_social, nome_fantasia, logradouro, numero, complemento,
bairro, municipio, uf, cep, telefone, email, inscricao_estadual, atualizado_em }` (`atualizado_em` = `tenant.updated_at` em ISO UTC).

| Função | Quem | Retorno e regra | Erros |
|---|---|---|---|
| `sa_dados_da_empresa(p_sid uuid, p_tenant uuid) returns jsonb` | pela `sa_tenant_ativo`: super-admin em qualquer empresa **ativa**; admin do cliente só na empresa da sessão | `DadosDaEmpresa` | 22023 (tenant nulo); 42501 (sem acesso, inexistente ou inativa) |
| `sa_gravar_dados_da_empresa(p_sid uuid, p_tenant uuid, p jsonb) returns jsonb` | o mesmo acesso | `DadosDaEmpresa`. `p` com **exatamente** `razao_social, logradouro, numero, complemento, bairro, municipio, uf, cep, telefone, email, inscricao_estadual`; cada valor texto ou null, com `btrim` e vazio = null. CNPJ e nome fantasia nunca entram. `for update`; nada mudou = não grava nem audita; senão audita `sa.empresa.cadastro` `{ campos: [chaves alteradas] }`, **sem os valores** | 22023 (chave faltando ou a mais, `p` não objeto, valor não texto, razão social nula ou vazia); 23514 (razão social fora de 2..200; CHECKs `tenant_<coluna>_formato`); 42501 |
| `sa_quem_sou(p_sid uuid) returns table (nome text, perfil text, cargo text)` | qualquer sessão | super-admin: `super_admin.nome`, perfil e cargo nulos; admin do cliente com empresa: `core.usuario.nome` + `plataforma.perfil.nome` e `.cargo` do vínculo vivo em `usuario_perfil` (sem vínculo = nulos); admin sem empresa escolhida = 0 linhas | — |
| `sa_gravar_senha_super_admin(p_sid uuid, p_hash_atual text, p_hash_novo text) returns boolean` | **só super-admin** | grava só se `senha_hash = p_hash_atual` (senão false); zera `falhas` e `bloqueado_ate`; revoga **todas** as sessões vivas do super-admin, inclusive a atual; audita `sa.senha.trocada` `{ sessoes_revogadas }`. A senha atual é conferida na API com o argon2 (hash lido pela `sa_reautenticar`, 0072; falha contada em `sa_tentativa_*`) | 42501 (admin do cliente); 22023 (hash atual nulo; hash novo fora do PHC argon2id) |

```sql
select plataforma.sa_dados_da_empresa($1, $2) as r;                -- GET …/empresas/:tenant_id/cadastro
select plataforma.sa_gravar_dados_da_empresa($1, $2, $3) as r;     -- PUT …/empresas/:tenant_id/cadastro
select nome, perfil, cargo from plataforma.sa_quem_sou($1);        -- topo do portal
select plataforma.sa_gravar_senha_super_admin($1, $2, $3) as r;    -- troca da senha, depois da sa_reautenticar e do argon2
```

## Senha do admin do cliente no portal (0103, v1.0.35 item 3) — só funções. Fora do sync
Migração `0103_plataforma_senha_admin_portal` (aditiva: 3 funções, nenhuma tabela, coluna, política ou grant existente muda).
Volta: `.down.sql`, que apaga as 3 funções; nada de dado se perde (a senha trocada fica em `core.usuario.senha_hash`, a
auditoria é append-only); antes do down, volte a API ao 403 `TROCA_SO_SUPER_ADMIN` para o admin do cliente. Teste:
`db/testes/senha-admin-portal.db.test.ts`.

A rota `POST /v1/plataforma/auth/senha` passa a atender o admin do cliente na conta da **empresa atual da sessão**
(`portal_sessao.tenant_atual_id`/`usuario_atual_id`). O bloqueio é o da conta, o mesmo do login do BKO/app e da rota pública
`POST /v1/auth/senha/trocar`: `core.usuario.tentativas_falhas` e `bloqueio_ate` (0004; RN-CORE-01: 5 falhas seguidas = 15 min;
vencido recomeça; vivo não conta nem estende). O super-admin segue na `sa_reautenticar` + `sa_tentativa_*` +
`sa_gravar_senha_super_admin` (0072/0039/0102).

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; mais 3 `sa_*`, 49 no total)
Todas: sessão inválida = 28000; super-admin ou admin do cliente sem empresa escolhida = 42501. Nunca hash nem e-mail em erro ou
auditoria.

| Função | Retorno e regra | Erros |
|---|---|---|
| `sa_reautenticar_admin(p_sid uuid) returns table (tenant_id uuid, usuario_id uuid, email text, senha_hash text, falhas integer, bloqueado_ate timestamptz)` | a conta para a API conferir a senha atual com o argon2; `bloqueado_ate` só quando vivo; `falhas` = 0 se o bloqueio venceu. Audita `sa.reautenticar` quando acha a conta | 28000, 42501 |
| `sa_falha_senha_admin(p_sid uuid) returns table (falhas integer, bloqueado_ate timestamptz)` | senha atual errada: bloqueio vivo = nada muda (devolve o estado); senão `falhas` = (vencido ? 0 : falhas) + 1 e, na 5ª, `bloqueio_ate = now() + 15 min` (falhas fica 5). `for update` na linha. Audita `sa.bloqueio` `{ minutos: 15 }` ao bloquear | 28000, 42501 |
| `sa_gravar_senha_admin(p_sid uuid, p_hash_atual text, p_hash_novo text) returns boolean` | grava só se `senha_hash = p_hash_atual` e sem bloqueio vivo (`bloqueio_ate` nulo ou vencido; senão false, nada muda: pedidos paralelos que passaram juntos pelo 423 da rota não gravam com a conta já bloqueada). Como a `trocarSenha` da rota pública: sem senha a trocar nem temporária, falhas e bloqueio zerados, `sessao_versao + 1`, `core.sessao` revogadas; revoga também as `portal_sessao` de admin do cliente com a conta em `portal_sessao_empresa` (inclusive a atual). Audita no tenant `usuario.senha_trocar` `{ motivo: 'voluntaria', sessoes_revogadas: true, origem: 'portal' }` e na plataforma `sa.senha.trocada` `{ sessoes_revogadas, sessoes_app_revogadas }` | 28000, 42501, 22023 (hash atual nulo; hash novo fora do PHC argon2id) |

```sql
select * from plataforma.sa_reautenticar_admin($1);              -- hash e bloqueio (423 se bloqueado_ate não nulo)
select * from plataforma.sa_falha_senha_admin($1);               -- senha atual errada (401/423 pelo estado devolvido)
select plataforma.sa_gravar_senha_admin($1, $2, $3) as r;        -- false = 409 (a senha mudou no meio ou a conta bloqueou)
```

## 0105 a 0107 — perfis sem perfil base (v1.0.35, ADR 0073; plano [plano-migracao-perfis-sem-base.md](plano-migracao-perfis-sem-base.md)). Fora do sync
Etapa E2 do plano. Três migrações, aplicadas juntas no mesmo deploy (o backfill da 0106 e o espelho da 0107 andam juntos):
- `0105_plataforma_perfil_concessao` (aditiva): as 4 tabelas, a cópia v1 dos 7 modelos e as travas por cargo.
- `0106_plataforma_perfis_sem_base_derivacao`: diagnóstico e derivação base + sobreposições → concessões, e a rodada em todos
  os tenants.
- `0107_plataforma_perfis_sem_base_conferencia_espelho`: conferência por usuário, espelho da janela de transição e semeadura
  do tenant novo já derivado.

**Motor novo desligado na v1.0.37** (decisão do dono do produto): a 0106 deriva e a 0107 mantém `perfil_concessao` em dia, mas
**nenhum** tenant passa a `leitura = 'concessao'` (todos e o tenant novo ficam em `legado`). Quem liga é a 0109 (v1.0.40), pela
conferência (seção "0109 — leitura por concessão" abaixo). `perfis_derivados(tenant)` diz se o tenant tem as concessões derivadas e mantidas (é o que liga o espelho).

O modelo de hoje **fica** (fase 1): `perfil.base`, `perfil.fabrica`, `perfil_permissao`, os 2 parâmetros e `core.usuario.perfil`
não mudam; a API de hoje continua certa. Só muda `perfil.cargo` de perfil **sem usuários** cujo cargo não é o da base (auditoria
`perfil.migracao_cargo`); a chave cortada pela trava num perfil sem usuários vai à auditoria `perfil.migracao_corte` (por perfil e
chave, só a chave e o valor). Drizzle: `perfilConcessao`, `modeloPermissao`, `catalogoAplicado` e `perfilMigracaoConflito` em
`db/esquema/plataforma.ts`. Ids: `idPerfilConcessao` e `idCatalogoAplicado` em `db/src/ids.ts`.

### Tabelas
| Tabela | Colunas (além das comuns) | Regras |
|---|---|---|
| `modelo_permissao` (sem `tenant_id`) | `versao`, `modelo` (os 7 de `PERFIS`), `cargo`, `chave`, `nivel`, `alvos` | Único `(versao, modelo, chave)`. Versão 1 = 406 linhas, congeladas do SDK (`matrizDeFabrica` dos 8 manifestos = `modelosDePerfil` da E1); versão 2 = 438 (0108), 440 desde a 0118; versão 3 = 448 (0120). App só lê as vivas, com contexto de tenant |
| `perfil_concessao` | `perfil_id` (FK composta, `on delete cascade`), `chave`, `nivel`, `alvos` | Só o que está marcado; desmarcar = soft delete. Único vivo `(tenant_id, perfil_id, chave)`; índice `perfil_concessao_leitura_ix (tenant_id, perfil_id) include (chave, nivel, alvos)`. `dados.escopo` exige nível de escopo |
| `catalogo_aplicado` | `versao`, `aplicado_em`, `leitura` (`legado` \| `concessao`) | Único vivo `(tenant_id, versao)`. É a chave da transição: `plataforma.leitura_de_perfis(tenant)` |
| `perfil_migracao_conflito` | `perfil_id` (FK, `on delete set null (perfil_id)`), `perfil_codigo`, `usuario_id`, `tipo`, `efeito` (`para_tenant` \| `ajustado` \| `aviso`), `chave`, `antes`, `depois`, `resolvido_em` | Sem dado pessoal. Id determinístico `uuid_de_chave('<tenant>:plataforma.perfil_migracao_conflito:<tipo>:<perfil>:<chave ou ->')`. App só lê |

**Travas por cargo** (gatilho `perfil_concessao_travas`, imediato, 23514, `constraint = perfil_concessao_trava_do_cargo`, `hint` = a
RN; função `trava_da_chave_do_cargo(cargo, chave, nivel)` = `travaDaChavePeloCargo` do SDK mais o teto do escopo):
RN-PRO-01 (escrita de pedido no cargo promotor), RN-CORE-33 (`acesso.bko` em vendedor, promotor e supervisor; `acesso.portal`
fora do administrativo; `acesso.campo` fora de vendedor e promotor; `acesso.gestao` fora de supervisor e gerente) e RN-CORE-04
(`dados.escopo` acima de `teto_escopo_do_cargo`). O que depende do conjunto (portal só com a gestão completa, perfil ativo com
algum `acesso.*`, último admin) fica no domain e na API do Core; no banco, a migração confere.

### Derivação (0106)
- `permissoes_legado_do_perfil(perfil, parametros)`: gêmea SQL de `resolverPerfil` (modelo v1 da base − revogações ∪
  concessões das sobreposições − travas da base; escopo fora da família → `carteira`, acima do da base → o da base). Com
  `parametros = true`, o efeito de hoje dos 2 parâmetros: base promotor sem `pedido.ver` com `core.promotor_ve_pedidos = false` e
  com `produto.ver_preco_estoque` só com `catalogo.promotor_ve_preco_estoque = true`; as outras bases sempre com
  `produto.ver_preco_estoque`.
- `concessoes_derivadas(perfil, cargo)` = `aplicar_travas_do_cargo(permissoes_legado_do_perfil(perfil, true), cargo)`.
- `diagnosticar_perfis_sem_base(tenant)` (só leitura) e `migrar_perfis_sem_base(tenant)` → `derivado` | `ja_migrado` | `parado`
  (sem EXECUTE para ninguém: só o dono). Achados:

| Tipo | Com usuários | Sem usuários |
|---|---|---|
| `CARGO_DIFERENTE_DA_BASE` | `para_tenant` (o resto do perfil não é apurado) | `ajustado`: cargo = `cargo_da_base(base)`, com auditoria |
| `TRAVA_NOVA_CORTA` (a trava do cargo corta ou muda a chave) | `para_tenant` | `ajustado`: a chave sai (o escopo desce ao teto) |
| `PERFIL_SEM_ACESSO` (ativo sem `acesso.*`) | `para_tenant` | `aviso` |
| `TENANT_SEM_ADMIN` (tinha admin com gestão e ficaria sem) | `para_tenant` | — |
| `REVOGACAO_SEM_EFEITO` / `CONCESSAO_SEM_EFEITO` (sobreposição de `pedido.ver` ou `produto.ver_preco_estoque` que hoje não vale) | `aviso` (a caixa fica como o usuário vê: decisão 5) | `aviso` |
| `ADMIN_MUDA` (vira ou deixa de ser admin pela gestão do acesso; alcance do `senha.redefinir '*'` muda) | `aviso` | — |
| `NOME_DIVERGENTE` (`perfil_compat` ≠ base) | `aviso` | — |

  Com algum `para_tenant`: nenhuma concessão, `catalogo_aplicado` em `legado`, o tenant segue no modelo de hoje até o tenant
  decidir e o dono rodar `select plataforma.migrar_perfis_sem_base('<tenant>')` de novo. Sem: ajustes, concessões de todo perfil
  vivo (ativos e inativos), equivalência dos perfis com usuário (diferença = 23514, a migração inteira volta) e
  `catalogo_aplicado` em `legado` (derivado; `ja_migrado` só para o tenant já em `concessao`).
- `perfis_derivados(tenant)` (só leitura, também do `macuxi_app`): `catalogo_aplicado` vivo e, em `legado`, nenhum
  `para_tenant` em aberto.
- **Idempotente**: ids determinísticos (`<tenant>:plataforma.perfil_concessao:<perfil>:<chave>`); `sincronizar_concessoes` só
  grava o que muda (nem o `updated_at` anda); tenant em `concessao` é pulado; achado repetido não muda, o que sumiu ganha
  `resolvido_em`.
- **Volta** (`.down.sql` da 0106): o perfil cujas concessões mudaram fora da derivação recebe as sobreposições = diferença para o
  modelo da base (cortadas pelas travas da base: perda documentada); o cargo dos ajustados volta; concessões, achados e
  `catalogo_aplicado` são apagados. Diagnóstico à mão: `db/scripts/diagnostico-0106.sql`.

### Conferência e espelho (0107)
- `conferir_perfis_sem_base(tenant)` → `(usuario_id, perfil_codigo, chave, antes, depois, tipo)`: `DIFERENCA` por chave (acesso
  de hoje com os parâmetros × concessões, alvos em ordem) e `NOME_DIVERGENTE`. Esperado: zero `DIFERENCA` em todo tenant
  derivado; no deploy, a equivalência é a de `migrar_perfis_sem_base` (0106), que aborta com 23514.
- Espelho (gatilhos AFTER por linha, funções `SECURITY DEFINER`, sem EXECUTE para ninguém), só no tenant derivado
  (`perfis_derivados`; em `legado` também), sem apagar nem alterar nada do modelo antigo:
  `perfil_permissao_espelho` (sobreposição gravada ou apagada), `perfil_espelho` (perfil novo, troca de cargo),
  `parametro_espelho` (os 2 parâmetros; refaz os perfis de base promotor) e `tenant_semear_perfis_concessao` (tenant novo nasce
  derivado, em `legado`, depois de `tenant_semear_perfis`). O corte pelo cargo vira `TRAVA_NOVA_CORTA` `aviso`; perfil ativo sem acesso,
  `PERFIL_SEM_ACESSO` `aviso`. Saem na fase 2, com `perfil.base`, `perfil_permissao` e os parâmetros.
- Na `excluir_tenant`, `catalogo_aplicado` sai antes de `perfil_permissao` e `parametro` (ordem alfabética das folhas): o espelho
  não regrava nada no meio.

### Catálogo de permissões v2 (0108)
- `modelo_permissao` versão 2 = `linhasDosModelos(modelosDePerfil(manifestos), 2)` do SDK: as 406 da v1 + 32 linhas de 7 chaves
  de leitura sem nível e sem alvos (438; 440 desde a 0118). `carteira.ver`, `equipe.ver`, `rota.ver` e `visita.ver` (core) nos modelos supervisor,
  gerente, analista, assistente e admin; `questionario.ver` (pesquisa), `cadastro_trade.ver` e `relatorio_trade.ver` (promotor)
  nos mesmos, menos o assistente. São os perfis das rotas de hoje (`ACOES_DA_TRANSICAO` do SDK): ninguém ganha nem perde acesso.
- `permissoes_legado_do_perfil` passa a ler a v2 (a chave nova vale pela base, como a rota de hoje); derivação, espelho,
  conferência e a derivação de tenant ainda não derivado seguem coerentes sem mudar de corpo.
- `aplicar_catalogo_v2(tenant)` → `aplicado` | `ja_aplicado` | `sem_catalogo` (sem EXECUTE para ninguém; mesma trava de
  `migrar_perfis_sem_base`): no tenant derivado (`perfis_derivados`), cada perfil vivo ganha as chaves novas de `concessoes_derivadas` (o
  personalizado administrativo de base assistente fica sem as 3 de pesquisa e promotor), sem mexer nas outras concessões; depois,
  `catalogo_aplicado.versao` passa de 1 a 2 **na mesma linha** (o id segue `<tenant>:plataforma.catalogo_aplicado:1`, o do upsert
  de `migrar_perfis_sem_base`). Tenant não derivado (parado): só a versão (a derivação dele já é da v2). A leitura não muda:
  nenhum tenant passa a `concessao` (motor desligado na v1.0.37; quem liga é a 0109). Rodada em todos os tenants; tenant novo:
  `tenant_semear_concessoes` aplica a v2 depois da derivação (nasce na v2, em `legado`). Idempotente.
- **Volta** (`.down.sql` da 0108): versão 2 → 1, as concessões das 7 chaves com soft delete (a chave desmarcada pela API nova volta
  a valer pela base: perda documentada), a gêmea na v1, o gatilho do tenant novo da 0107 e a v2 do modelo apagada.

### Catálogo de permissões v3 (0120, provisória; T-0221, RN-CORE-97)
- `modelo_permissao` versão 3 = `linhasDosModelos(modelosDePerfil(manifestos), 3)` do SDK: as 440 da v2 (0108 e 0118) + 8 linhas de 2 chaves do
  Core sem nível e sem alvos (448): `conta_exclusao.pedir` nos 7 modelos e `conta_exclusao.decidir` no admin.
- `permissoes_legado_do_perfil` passa a ler a v3; `aplicar_catalogo_v3(tenant)` → `aplicado` | `ja_aplicado` | `sem_catalogo`
  (sem EXECUTE para ninguém; mesma trava; roda antes a v2): no tenant derivado, em `legado` ou em `concessao`, cada perfil vivo
  ganha as chaves novas de `concessoes_derivadas` (pela base), sem mexer nas outras; depois `catalogo_aplicado.versao` passa de 2
  a 3 na mesma linha. Sem ela, o tenant em `concessao` voltaria ao motor `base` da API (`motorDePermissao`: versão aplicada <
  versão do código). `ligar_leitura_por_concessao` (0109) passa a aplicar a v3 (tenant novo e tenant parado ligado depois nascem
  na v3). Rodada em todos os tenants. Idempotente.
- `email_saida_modelo_valido` aceita `conta_exclusao_recebida`, `conta_exclusao_recusada` e `conta_exclusao_executada`.
- **Volta** (`.down.sql` da 0120): versão 3 → 2, as concessões das 2 chaves com soft delete, a gêmea na v2, `ligar_leitura_por_concessao`
  da 0109, `aplicar_catalogo_v3` e a v3 do modelo apagadas; as linhas de `email_saida` dos 3 modelos novos são apagadas e o check
  volta aos 2 (perda documentada). Volte antes o código com `CATALOGO_PERMISSOES_VERSAO = 3`.
- Teste: `db/testes/catalogo-v3.db.test.ts`.

### 0109 — leitura por concessão (v1.0.40, etapa E6)
`0109_plataforma_perfis_leitura_concessao` liga o motor novo **por tenant, pela conferência** (plano §5 passo 2):
`ligar_leitura_por_concessao(tenant)` roda `migrar_perfis_sem_base` e `aplicar_catalogo_v2`; com achado `para_tenant` o tenant
fica em `legado` (os conflitos ficam gravados); sem, a conferência do §4.1 (`conferir_perfis_sem_base`): uma linha `DIFERENCA`
aborta a migração inteira (23514, `perfis_sem_base_conferencia`); sem diferença, `catalogo_aplicado.leitura = 'concessao'` e
`aplicado_em` = agora. Rodada em todo tenant com `raise notice` da contagem (ligados, parados, sem mudança, achados abertos por
tipo e efeito; sem dado pessoal). Idempotente (tenant ligado = `ja_ligado`; o parado repete a derivação sem mudar linha). Tenant
novo: `tenant_semear_concessoes` chama `ligar_leitura_por_concessao` (nasce na v2 e em `concessao`). Não muda a lista de `sa_*`
nem o kit do Conector. Antes do deploy: `db/scripts/diagnostico-0109.sql` (só leitura) diz o que vai acontecer em cada tenant
(`ja_ligado`, `parado`, `ABORTA`, `derivar`, `ligado`).

**Caminho duplo** por `leitura_de_perfis(tenant)`: `legado` = o modelo de hoje, sem mudança; `concessao` = `perfil_concessao`. Num
tenant recém-ligado os dois dão o mesmo (prova por usuário em `db/testes/perfis-leitura-concessao.db.test.ts`).

**Contrato para a API e o Core** (todas SECURITY INVOKER, `stable`, `search_path` fixo; RLS do `macuxi_app` vale):

| Função | Assinatura e retorno | Caminho `concessao` | Caminho `legado` | EXECUTE |
|---|---|---|---|---|
| `permissoes_efetivas_do_perfil` | `(p_perfil uuid) → jsonb` `{ chave: { nivel?, alvos? } }`, alvos em ordem; perfil fora do tenant = `null` | `concessoes_do_perfil` | `permissoes_legado_do_perfil(perfil, true)` (com os 2 parâmetros) | `macuxi_app` |
| `perfil_do_usuario` (nova) | `(p_usuario uuid) → table (perfil_id uuid, codigo text, nome text, cargo text, base text, leitura text, permissoes jsonb)`; o perfil vivo e ativo do usuário no tenant do contexto, 0 ou 1 linha (fora de contexto = 0) | `permissoes` = concessões | `permissoes` = acesso de hoje | `macuxi_app` |
| `usuario_admin_com_gestao` | `(p_tenant, p_usuario) → boolean` | usuário ativo com perfil vivo e ativo com `acesso.bko` + a gestão completa (`tem_gestao_do_acesso`), de qualquer cargo | corpo da 0041 (base admin) | `macuxi_app` |
| `tenant_tem_admin_com_gestao` | `(p_tenant) → boolean` | algum usuário com `usuario_admin_com_gestao`, com o filtro prévio do perfil com a concessão viva `perfil.gerir` (1.S1) | corpo da 0041 | `macuxi_app` |
| `usuario_tem_perfil_admin` (portal, `sa_*`) | `(p_tenant, p_usuario) → boolean` | perfil vivo e ativo com a concessão `perfil.gerir` (o alvo que o BKO não alcança, RN-CORE-34) | base admin (0047) | ninguém |
| `licencas_em_uso` | `(p_tenant) → table (item, em_uso)` | item pelo **cargo** (vendedor, promotor, supervisor/gerente → gestor, administrativo → bko) | pela base (0086) | `macuxi_app` |
| `ligar_leitura_por_concessao` | `(p_tenant) → text` (`ligado`, `ja_ligado`, `parado`, `sem_tenant`) | — | — | ninguém (só o dono) |

`perfis_do_usuario` (0041) não muda: ninguém lê `cargo` nem `permissoes` por ela (a API lê `perfil_do_usuario`; RD-3732).

- **Último admin pela gestão do acesso** (RN-CORE-35, ADR 0073 §2.5 decisão 4): no tenant `concessao`, admin é quem tem a gestão
  completa pelas concessões, de qualquer base ou cargo. Os 3 gatilhos de restrição da 0041 (`usuario_conferir_acesso`,
  `usuario_perfil_conferir`, `perfil_conferir`) são recriados com SECURITY DEFINER explícito e `search_path` fixo e, além da base
  admin, conferem o último admin quando o perfil tem a gestão (`perfil_com_gestao_na_transacao(tenant, perfil)`, interna, sem
  EXECUTE: concessão viva `perfil.gerir` ou concessão gravada nesta transação). Cobre desativar ou apagar o usuário, trocar ou
  tirar o vínculo e desativar ou apagar o perfil. O gatilho novo `perfil_concessao_conferir` cobre tirar uma concessão da gestão.
  Tudo no COMMIT (`tenant_ultimo_admin`, 23514). No `legado`, o mesmo de hoje.
- **A API** (`apps/api/src/licencas.ts`) lê `perfil_do_usuario` (`codigo`, `cargo`, `base`, `permissoes`). O motor da API continua
  decidido por `catalogo_aplicado` (versão e leitura).
- **Fixture `dois-tenants`**: grava `catalogo_aplicado` em `legado` (o motor dos testes de hoje); os testes do caminho novo ligam o
  tenant na transação.
- **Volta** (`.down.sql` da 0109, plano §4.3): sai o gatilho; o perfil mudado pela API nova (concessões ≠ `concessoes_derivadas`)
  recebe as sobreposições recalculadas contra o modelo v2 da base (lidas antes de gravar, por causa do espelho); todo tenant volta a
  `legado`; as 5 funções recriadas e as 3 dos gatilhos voltam como cópia exata (texto e ACL) e as 5 novas saem. Perda documentada:
  o que só o modelo novo aceita volta cortado pelas travas da base. Num tenant em que o único admin é só pela gestão num perfil de
  base diferente de admin, o down para com 23514 (`tenant_ultimo_admin`) no recálculo das sobreposições; antes de descer, devolva a
  gestão a um perfil de base admin.

### Desempenho
- Rodada no fixture (2 tenants, 16 perfis, ~870 concessões): menos de 1 s. Por perfil: uma derivação (~100 chaves) por gravação
  do caminho antigo. A 0109 no teste (5 tenants, 24 usuários, demo inclusa): menos de 1 s.
- `perfil_do_usuario` no tenant `concessao` (perfil admin, 118 concessões): Bitmap Index Scan em `perfil_concessao_leitura_ix`,
  ~1,8 ms por chamada no Postgres local (meta p95 < 300 ms).

### Pendências das próximas etapas
- `perfil_imutavel` (troca de base no perfil sem vínculo) e `perfil_fabrica_ativo` (os 7 padrão desativáveis) no tenant migrado:
  ainda como na 0041 (a API nova não pode desativar os padrão nem mudar a base).
- Conferências do conjunto no COMMIT para a escrita direta em `perfil_concessao` (portal com gestão, perfil sem acesso): no domain
  e na API do Core. O último admin já está no banco (0109).

## 0111 — e-mail único entre as empresas (`0111_core_usuario_email_global`; v1.0.44, T-0209, ADR 0078 D2) — só funções. Fora do sync
O índice `core.usuario_email_global_uk` e a conferência que aborta estão em [core.md](core.md) ("0111"). As duas funções são
SECURITY DEFINER mínimas, no desenho da `tenant_por_codigo` (0052): `stable`, `search_path = pg_catalog, plataforma, pg_temp`,
`revoke all from public`, **EXECUTE só ao `macuxi_app`** (nem worker, nem portal, nem leitura). Leem `core.usuario` de todos os
tenants pela política `manutencao` do dono e devolvem só o necessário; o usuário continua sendo lido dentro do tenant, sob RLS.
Alternativa recusada (ADR 0078): papel com BYPASSRLS ou leitura de `core.usuario` de todos os tenants pela API.

| Função | Retorno e regra | Erros |
|---|---|---|
| `tenant_por_email(p_email text) returns table (tenant_id uuid, status text)` | **sem contexto** (login, troca e Esqueci a senha). 0 ou 1 linha: o id e o status da empresa do usuário vivo com `lower(btrim(email)) = lower(btrim(p_email))`, com a empresa viva (`deleted_at` nulo nos dois). Provisório `@sem-email.invalid`, vazio, nulo ou inexistente = 0 linhas. Nunca id, nome nem hash do usuário. A API trata 0 linhas e `encerrado` como e-mail inexistente (401 com o mesmo tempo) e `suspenso` só depois da senha certa (ADR 0078 D3) | — |
| `email_em_outra_empresa(p_email text) returns boolean` | **com contexto** (cadastro e edição no BKO, carga do ERP). true se o e-mail normalizado está vivo em **outro** tenant que não `tenant_atual()`. Conta também o usuário de empresa apagada (o índice conta: o 409 vem antes do 23505). Vazio, nulo ou provisório = false | 42501 sem contexto (`app.tenant_id` nulo ou vazio) |

```sql
select tenant_id, status from plataforma.tenant_por_email($1);    -- 0 linhas = 401 CREDENCIAIS_INVALIDAS (mesmo tempo)
select plataforma.email_em_outra_empresa($1) as r;                 -- true = 409 USUARIO_EMAIL_EM_OUTRA_EMPRESA (ou recusa no lote)
```

Volta: `0111_core_usuario_email_global.down.sql` apaga as 2 funções e o índice (volte antes o Core e a Integração que as
chamam). Teste: `db/testes/usuario-email-global.db.test.ts`.

## 0113 — sessão do portal por inatividade (`0113_core_sessao_inatividade`; v1.0.44, T-0211, ADR 0079 D4, RN-CORE-82)
O portal sai depois de 60 min sem uso; o teto de 8 h continua no `expira_em` (check `portal_sessao_teto`). A regra é da API
(`autenticarPortal`, domain do Core); o banco guarda `criada_em` e `ultimo_uso_em` (`plataforma.portal_sessao`, sem coluna nova).

| Função | Retorno | Regra |
|---|---|---|
| `sa_sessao_valida(p_sid uuid)` | `table (tipo text, super_admin_id uuid, tenant_id uuid, usuario_id uuid, expira_em timestamptz, sem_filial boolean, criada_em timestamptz, ultimo_uso_em timestamptz)` | mesma assinatura e mesmas regras de sessão viva da 0077; agora **só leitura** (não grava `ultimo_uso_em`; segue `volatile`) e com `criada_em` e `ultimo_uso_em` no fim do retorno. 0 linhas = inválida |
| `sa_marcar_uso_portal(p_sid uuid)` | `timestamptz` | **nova**: grava `ultimo_uso_em = now()` na sessão viva (a régua da `sa_sessao_valida`) e devolve o valor gravado; inválida = 28000. Não confere inatividade: a API chama só com a sessão `viva`, com `x-macuxi-uso: 1` e 1 min desde a última marca |

- As duas: SECURITY DEFINER, `search_path = pg_catalog, plataforma, pg_temp`, EXECUTE só ao `macuxi_portal` (nem `public`,
  `macuxi_app`, `macuxi_worker` ou `macuxi_leitura`).
- As `sa_*` que chamam a `sa_sessao_valida` deixam de marcar uso por tabela; a `sa_escolher_empresa` continua marcando (ação do
  usuário). O `renovar` e as consultas automáticas não marcam mais.
- Lista das `sa_*`: `FUNCOES_SA_0113` em `db/testes/funcoes-sa.ts` (50 no total); sai no PR conjunto
  `alexandre/migracao-sessao-inatividade` com `tests/integracao/banco/conformidade.test.ts` (R-20261115-171000).
- Volta: o down apaga a `sa_marcar_uso_portal` e volta a `sa_sessao_valida` ao texto da 0077 (que marca uso a cada chamada).
  Teste: `db/testes/sessao-inatividade.db.test.ts`.

## 0115 — licença, último admin e portal sem quem está sem acesso (`0115_core_hierarquia_superior_acesso_carteira`; v1.0.46, T-0214, ADR 0081, RN-CORE-85)
A coluna `core.usuario.acessa_sistema` e o resto da migração estão em [core.md](core.md) ("0115").
- `licencas_em_uso`: conta só `ativo and acessa_sistema` (nos 2 caminhos).
- `usuario_admin_com_gestao`: só quem tem acesso (último admin, RN-CORE-35).
- `usuario_conferir_acesso` (gatilho recriado com `acessa_sistema`): tirar o acesso do último admin = `23514 tenant_ultimo_admin`.
- `usuario_entra_no_portal`: recusa quem está sem acesso.
- Volta: o down volta as 4 funções aos textos da 0109 e da 0046. Teste: `db/testes/hierarquia-superior.db.test.ts`.

## 0116 — Empresa no BKO (`0116_vendedor_pedido_fotografia_e_empresa_no_bko`; v1.0.46, T-0214, ADR 0081 D8) — só funções. Fora do sync
- `plataforma.dados_da_empresa_atual()` e `plataforma.gravar_dados_da_empresa_atual(p jsonb)`: Empresa › Dados cadastrais no
  BKO, só do `plataforma.tenant_atual()` (sem contexto = 42501), SECURITY DEFINER, EXECUTE só do `macuxi_app`. Mesmas chaves e
  validações da `sa_dados_da_empresa`/`sa_gravar_dados_da_empresa` (0102); a gravação devolve também `campos_alterados` (só os
  nomes) para a auditoria da API. CNPJ, logo e nome fantasia ficam fora.
- Não muda a lista de funções `sa_*` nem o kit do Conector. Volta: o down apaga as 2 funções. Teste:
  `db/testes/hierarquia-superior.db.test.ts`.

## Comunicados do sino do BKO (0117, T-0217, ADR 0084) — 4 `sa_*` e 1 interna
Migração `0117_core_comunicado`; as tabelas `core.comunicado` e `core.comunicado_leitura` estão em [core.md](core.md), "0117".
Volta: `.down.sql`, que apaga as 5 funções e as 2 tabelas (a auditoria `sa.comunicado.*` fica). Teste:
`db/testes/t0217-comunicado.db.test.ts`. Lista: `FUNCOES_SA_COMUNICADO` e `INTERNA_COMUNICADO` em `db/testes/funcoes-sa.ts`.

### Funções do portal (SECURITY DEFINER; EXECUTE só ao `macuxi_portal`; mais 4 `sa_*`, 54 no total)
Todas: `search_path = pg_catalog, plataforma, core, pg_temp`; sessão inválida = 28000; quem não é super-admin = 42501
(RN-CORE-95). Título, texto, tipo e link fora da regra: o CHECK da tabela recusa (23514). A auditoria nunca leva título, texto
nem link. `ComunicadoPortal` = `{ id (= publicacao_id), tipo, titulo, texto, link, tenant_alvo_id (nulo = todas), empresas
(linhas vivas), publicado_em (ISO UTC) }`.

| Função | Retorno e regra | Erros |
|---|---|---|
| `sa_listar_comunicados(p_sid uuid) returns jsonb` | `{ itens: ComunicadoPortal[] }`, uma entrada por `publicacao_id` com linha viva, mais nova primeiro. Audita `sa.comunicado.listar` `{ itens }` | 28000, 42501 |
| `sa_publicar_comunicado(p_sid uuid, p_publicacao_id uuid, p_tipo text, p_titulo text, p_texto text, p_link text, p_tenant_alvo_id uuid) returns jsonb` | `p_tenant_alvo_id` nulo: uma linha em cada empresa ativa (`status = 'ativo'` e não apagada, o critério da `tenants_ativos()`, 0027), `para_todas = true`; preenchido: só nela. Mesmo `publicacao_id` e `publicado_em = now()` em todas; `publicado_por` = o super-admin. Título e texto com `btrim` (texto nulo = `''`). Idempotente: se já há linha do `publicacao_id`, não insere nada (nem na empresa criada depois) e devolve o gravado quando conteúdo e destino são os mesmos. Audita `sa.comunicado.publicar` `{ publicacao_id, tipo, tenant_alvo_id, empresas }` | 28000, 42501, 23505 (mesmo id, outro conteúdo ou destino), 23503 (empresa inexistente ou não ativa), 23514 |
| `sa_editar_comunicado(p_sid uuid, p_publicacao_id uuid, p_mudancas jsonb) returns jsonb` | em todas as linhas vivas da publicação, só as chaves presentes entre `titulo`, `texto` (`''` esvazia) e `link` (`null` apaga); tipo, destino e hora ficam. Audita `sa.comunicado.editar` `{ publicacao_id, campos }` | 28000, 42501, 22023 (chave fora das 3, objeto vazio, `titulo`/`texto` nulos ou de outro tipo), P0002 (sem linha viva), 23514 |
| `sa_remover_comunicado(p_sid uuid, p_publicacao_id uuid) returns jsonb` | `deleted_at = now()` nas linhas vivas da publicação (sai do sino de todas as empresas); idempotente. Devolve `{ id, removido: true }`. Audita `sa.comunicado.remover` `{ publicacao_id, linhas }` | 28000, 42501, P0002 (publicação inexistente) |

`plataforma.comunicado_portal_json(uuid)`: interna (SECURITY INVOKER, sem EXECUTE para ninguém além do dono) que monta o
`ComunicadoPortal` dentro das três últimas, como a `marca_da_empresa_json` da 0083.

## 0118 — `carteira.editar` no Supervisor e no Gerente de fábrica (`0118_core_carteira_editar_supervisor_gerente`; v1.0.45, T-0214 H5, RN-CORE-90) — só dados. Fora do sync
Premissa do gerente-projetos, a confirmar pelo dono do produto (`.coord/tarefas/T-0214.md`). A API já limita a edição da carteira
ao escopo do Supervisor e do Gerente (RN-CORE-90). A chave já existia: o catálogo segue na versão 2 (o SDK só sobe a versão com
chave nova, renomeada ou retirada).
- `modelo_permissao` v2 + 2 linhas (`supervisor` e `gerente`, `carteira.editar` sem nível e sem alvos): 438 → 440 (supervisor 58,
  gerente 72). A gêmea `permissoes_legado_do_perfil` e a semeadura de tenant novo passam a dar a chave pela base.
- Tenant em `concessao`: o perfil vivo de **fábrica** (`fabrica = true`, cargo = código) `supervisor` e `gerente` ganha a concessão
  (id `<tenant>:plataforma.perfil_concessao:<perfil>:carteira.editar`, `external_id = 'migracao:0118'`), só se nunca teve linha
  dessa chave (viva ou apagada = o cliente já decidiu). Perfil personalizado não muda.
- Tenant em `legado`: o personalizado vivo de base `supervisor` ou `gerente` sem sobreposição da chave recebe a sobreposição
  `concedida = false` (`external_id = 'migracao:0118'`; fica como estava) e os de fábrica são reespelhados (`espelhar_perfil`).
- **Volta** (`.down.sql`): apaga as 2 linhas do modelo e as concessões e sobreposições `migracao:0118`; reespelha os de fábrica do
  `legado`. Concessão dada pelo cliente depois (outro id) fica. Teste: `db/testes/t0214-carteira-editar.db.test.ts`.
