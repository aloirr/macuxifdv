# Dicionário de dados — schema `integracao` (Hub de Integração)

Migração: `db/migrations/0010_integracao.up.sql` (T-0032; volta = `.down.sql`, `drop schema integracao cascade`: apaga
Conectores, chaves, lotes, espelho, fila do ERP e trilhas; depois de um novo up cada Conector precisa de cadastro e chave
nova). Retenção da outbox: `0011_plataforma_outbox_retencao` ([plataforma.md](plataforma.md)). `pg_temp` no fim do
`search_path` das funções SECURITY DEFINER: `0012_search_path_pg_temp` (T-0042). Drizzle:
`modules/integracao/db/nuvem.ts` (uso interno da Integração). Origem: spec R-20261101-013336-banco-dados (revisão do banco da
T-0025) renumerada, desenho `docs/desenho/T-0032.md` §8, ADR 0013, campos de negócio em `docs/modulos/integracao/hub-api.md`
§17b; acréscimos da T-0027 (entidades por Conector, ids inválidos por sessão, `external_id` ≤ 200) e da T-0031 (auditoria
das decisões, erros de retorno, `decidida_por_perfil`).

Campos comuns (`id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`, `external_id`), RLS forçado (`isolamento_tenant`)
e gatilho de `updated_at` como em [plataforma.md](plataforma.md) — **exceto** `inativacao_auditoria` (sem gatilho:
append-only). **Todas fora do sync** (`TABELAS_FORA_DO_SYNC`): nada daqui vai ao aparelho; o que o app vê chega pelos
eventos `integracao.<entidade>.atualizado@1`. Tudo `timestamptz` em UTC; `alterado_em` e o cursor em milissegundos
(`timestamptz(3)`).

**Fronteira**: nenhuma FK para schema de módulo. FKs compostas `(tenant_id, x_id)` só dentro do schema (Conector, sessão,
lote, pendência, fila, retorno) e `tenant_id → plataforma.tenant`. O pedido chega pelo evento `vendedor.pedido.aprovado@1`
(o Hub não lê `vendedor.*`).

**Listas fechadas** (fonte da verdade = contratos da Integração; `db/testes/estatico.test.ts` compara): `entidade` e
`conector.entidades` = `ENTIDADES` (`vendedor, cliente, produto, preco, estoque, titulo, nota, rota`); `lote.modo` =
`ModoCarga`; `lote.status` = `ESTADOS_LOTE`; `lote_linha_erro.codigo` = `CODIGOS_ERRO_LINHA`; `conector.tipo` =
`TIPOS_CONECTOR`; `pendencia_inativacao.estado` = `ESTADOS_PENDENCIA_INATIVACAO`; `mapeamento.tipo` = `TIPOS_MAPEAMENTO`;
`pedido_fila_erp.estado` = `ESTADOS_PEDIDO_ERP`; `pedido_retorno(.erro).status` = `StatusRetornoErp`;
`pedido_retorno_erro.codigo/codigos` = `CODIGOS_ITEM_DESCARTADO` **+ `sequencia_repetida`** (decisão do gerente
R-20261101-160012: sequência repetida em `itens_faturados` vira descarte; o contrato ganha o código na onda 2). Mudar uma
lista é migração nova.

**`external_id` do ERP até 200** (`EXTERNAL_ID_MAX`, T-0027; check `char_length between 1 and 200`): `registro_atual`,
`sessao_carga_recebido` (obrigatório nas duas), `lote_linha_erro` (nulo = ilegível), `cursor_entidade.cursor_external_id`,
`pedido_retorno_erro.produto_external_id`.

**Grants ao `macuxi_app`** (mínimo): `select, insert, update` em quase todas; `delete` só em `lote_staging`,
`lote_linha_erro`, `sessao_carga_recebido` e `mapeamento`; **só `select, insert`** em `inativacao_auditoria` (append-only) e
`pedido_retorno` (trilha). Remoção de Conector, chave, fila e registro = `deleted_at`/`revogada_em`, nunca DELETE.

## Funções
| Função | Quem chama | O que faz |
|---|---|---|
| `integracao.autenticar_chave(p_hash text)` | `macuxi_app` (só ele; `revoke from public`) | **Única leitura sem tenant** (ADR 0013 §3, etapa 3). `stable security definer`, `search_path = pg_catalog, integracao, pg_temp` (0012). Devolve **no máximo 1 linha**: `credencial_id, tenant_id, conector_id, prefixo, escopo, papel, versao_pepper, criada_em, expira_em, anterior_valida_ate, revogada_em, ultimo_uso_em, conector_identificador, conector_tipo, conector_ativo, ips_permitidos (inet[]), recebe_pedidos, entidades (text[])` — **nunca o hash**. Credencial ou Conector com `deleted_at` = nenhuma linha. Não decide nada (revogada, expirada, convivência, inativo e IP são do `avaliarChaveConector`). Busca pelo índice único `credencial_hash_uk` (meta p95 < 50 ms) |
| `integracao.expurgar_retencao(p_agora timestamptz default now(), p_limite int default 5000)` | `macuxi_worker` (só ele) | Retenção do Hub em blocos de até `p_limite` por item; devolve `(item, quantidade)`: `lote` concluído/falhou/cancelado (0087) recebido há > 12 meses (cascata em `lote_staging` e `lote_linha_erro`), `credencial` revogada há > 12 meses, `lote_linha_erro.payload` > 30 dias, `lote_staging.corpo` 7 dias após concluído ou cancelado (30 em `falhou`), `sessao_carga_recebido` de sessão fechada há > 7 dias sem pendência aguardando válida, `registro_atual.payload` 30 dias após inativado. `search_path = pg_catalog, integracao, pg_temp` (0012). Agendamento: engenheiro-software (mesmo worker da outbox) |
| `integracao.sem_repeticao(text[])` | CHECK de `conector.entidades` | imutável; `true` se não há valor repetido |

Premissa (como `plataforma.tenant_por_codigo`, [rls.md](rls.md)): o dono das funções é superusuário ou tem `BYPASSRLS`.

**`pg_temp` por último** (0012, T-0042; recomendação da revisão R-20261101-172531): sem ele explícito, o Postgres procura o
schema temporário da sessão **antes** dos listados, e um papel com TEMP poderia sombrear um nome não qualificado com
objeto próprio rodando com os privilégios do dono. As 4 funções SECURITY DEFINER do banco (`plataforma.tenant_por_codigo`,
`integracao.autenticar_chave`, `integracao.expurgar_retencao`, `plataforma.expurgar_outbox`) ficam com
`search_path = pg_catalog, <schema>, pg_temp`. **Função SECURITY DEFINER nova já nasce assim** (`estatico.test.ts` confere
que toda SECURITY DEFINER das migrações está na lista da 0012 ou numa migração posterior com `pg_temp`).

## Escritas-guarda (a API usa; `db/testes/t0032.test.ts` exercita)
- **Upsert monotônico do registro** (🔴 V1, RN-INT-06): `insert into integracao.registro_atual as r (...) values (...) on conflict
  (tenant_id, entidade, external_id) do update set hash = excluded.hash, payload = excluded.payload, alterado_em =
  excluded.alterado_em, ... where excluded.alterado_em >= r.alterado_em returning (xmax = 0) as nova` — 0 linhas = obsoleta.
  `visto_em`/`sessao_id` da linha obsoleta: `update` à parte (a linha foi vista na sessão).
- **Cursor monotônico**: `insert into integracao.cursor_entidade as c (...) on conflict (tenant_id, conector_id, entidade) do
  update set ... where (c.cursor_alterado_em, c.cursor_external_id) < (excluded.cursor_alterado_em, excluded.cursor_external_id)`
  (collation "C": `'PRD-2' < 'prd-0'`).
- **Decisão da pendência** (P-3): `update integracao.pendencia_inativacao set estado = 'confirmada'|'recusada', decidida_em,
  decidida_por, decidida_por_perfil, motivo_decisao where id = $1 and estado = 'aguardando' returning *` (0 linhas = decidida
  por outro) + `insert into integracao.inativacao_auditoria` **na mesma transação**.
- **Ids inválidos da sessão**: `insert into integracao.sessao_carga_recebido (tenant_id, sessao_id, external_id) ... on
  conflict (tenant_id, sessao_id, external_id) do nothing`; `update sessao_carga set linhas_sem_identificacao =
  linhas_sem_identificacao + $n, invalidas_omitidas = invalidas_omitidas + $m`.
- **Topologia** (RN-INT-13): sem constraint de array; a API faz `pg_advisory_xact_lock(hashtextextended('integracao.topologia:'
  || tenant, 0))` antes de ler os Conectores ativos. O banco guarda só o **P-7** (`conector_recebe_pedidos_uk`).
- **Poll de pedidos**: `select ... from integracao.pedido_fila_erp where tenant_id = $1 and estado = 'pendente' and
  retencao_codigo is null and deleted_at is null order by aprovado_em limit $2 for update skip locked`; retorno: `select ...
  for update` na linha antes de validar o saldo.
- **`ultimo_uso_em`** (no máximo 1×/min): `update integracao.credencial set ultimo_uso_em = now() where id = $1 and
  (ultimo_uso_em is null or ultimo_uso_em < now() - interval '1 minute')` (com o tenant da chave).

## conector
| Coluna | Tipo | Regra |
|---|---|---|
| identificador | text not null | `X-Macuxi-Conector-Id` / `hub.conectorId`; `^[A-Za-z0-9._-]{1,100}$`; **único entre os vivos do tenant** (`conector_identificador_uk`) |
| nome | text not null | 1..120 |
| tipo | text not null | `TIPOS_CONECTOR`; padrão `conector` |
| ativo | boolean not null | padrão `true`; desativar revoga as chaves (API) |
| recebe_pedidos | boolean not null | padrão `true` (como `ConectorCriar`); **P-7: no máximo um ativo com `recebe_pedidos` por tenant** (`conector_recebe_pedidos_uk`, parcial `recebe_pedidos and ativo and deleted_at is null`) |
| **entidades** | text[] not null | P-6/RN-INT-13: as que ESTE Conector alimenta; padrão as 8; não vazia, sem repetição, só `ENTIDADES` |
| ips_permitidos | inet[] not null | IP ou CIDR; vazio = qualquer IP; até 20; o `pg` devolve array de texto |
| versao_conector, versao_contrato | text | do sinal (≤ 40, ≤ 10) |
| ultimo_sinal_em, parado_por_versao, sinal_resumo (jsonb objeto), deriva_relogio_s | | sinal a cada minuto (fillfactor 90) |

## credencial
| Coluna | Tipo | Regra |
|---|---|---|
| conector_id | uuid not null | FK composta → `conector` |
| prefixo | text not null | `^[A-Za-z0-9_-]{4,12}$` (não é segredo) |
| hash_chave | text not null | **HMAC-SHA256(pepper, chave) em hex** (64, minúsculo); **único GLOBAL** (`credencial_hash_uk`, exceção nominal abaixo) |
| versao_pepper | smallint not null | ≥ 1 (troca de pepper sem invalidar tudo de uma vez) |
| escopo | text not null | padrão `integracao.v1` (`^[a-z][a-z0-9_]*\.v[1-9][0-9]*$`) |
| papel | text not null | `atual`\|`anterior`; **no máximo 1 de cada não revogada por Conector** (`credencial_papel_uk`) |
| expira_em, anterior_valida_ate, revogada_em, revogada_por (uuid), motivo_revogacao (≤ 200), ultimo_uso_em | | rotação nunca sobrescreve; `revogada_por` só com `revogada_em` |
| chave_cifrada, chave_nonce (bytea), versao_cifra (smallint) | nulas | **0114** (ADR 0080, RN-INT-23): cópia da chave no portal. AES-256-GCM feito pela API; as três juntas ou nenhuma; revogada ou apagada = nulas (gatilho). Detalhe na seção 0114 |

**Exceção nominal à regra "todo índice único começa por `tenant_id`"** (S0-023 regra 5; a ÚNICA do banco):
`integracao.credencial_hash_uk` = `unique (hash_chave)`, global de propósito. `autenticar_chave` procura a chave **antes** de
se saber o tenant; com `(tenant_id, hash_chave)` a busca viraria varredura entre tenants. O risco que a regra cobre (A
descobre dado de B por colisão, ou fica impedido de cadastrar) não existe: o valor é HMAC-SHA256 com o pepper do servidor
sobre uma chave **gerada pelo servidor**; nenhum tenant escolhe o valor, a colisão é impraticável (2^-256) e o 23505 nunca
chega ao cliente. **Condição de validade: a exceção cai se o Hub passar a aceitar chave escolhida pelo cliente ("traga sua
chave")**; nesse caso o índice volta a `(tenant_id, hash_chave)` e a busca sem tenant precisa de outro desenho (ADR nova).
Registrada pelo nome em `tests/integracao/banco/conformidade.test.ts` (`INDICES_UNICOS_GLOBAIS`); revisão
R-20261101-172531-engenheiro-software (T-0032).

## politica_versao
`versao_minima`, `versao_recomendada` (text not null, semver `MAIOR.MENOR.PATCH[-pre]`), `mensagem` (≤ 300), `pacote` (jsonb
objeto). Uma viva por tenant (`politica_versao_tenant_uk`). Sem linha = sem política (RN-INT-11).

## sessao_carga
| Coluna | Tipo | Regra |
|---|---|---|
| sessao_uuid | uuid not null | o UUID que o Conector manda; único por `(tenant_id, conector_id, sessao_uuid)`. O `id` é do Hub |
| conector_id, entidade | | FK → conector; `ENTIDADES` |
| iniciada_em, ultima_parte (≥ 1), fechada_em | | `fechada_em` nulo **sse** `situacao = 'aberta'` |
| situacao | text not null | `aberta`\|`completa`\|`expirada` |
| inativadas | int not null | ≥ 0 |
| **linhas_sem_identificacao** | int not null default 0 | T-0027: linhas inválidas sem `external_id` legível (ou acima de 200) somadas por parte; > 0 = não inativa nada |
| **invalidas_omitidas** | int not null default 0 | T-0027: linhas inválidas que o Conector não detalhou; > 0 = não inativa nada |
Índice `(tenant_id, entidade, situacao)`.

## sessao_carga_recebido
`sessao_id` (FK → sessao_carga, **on delete cascade**), `external_id` (obrigatório, 1..200). Guarda só os ids **não
aplicados** (`idsDaSessaoNoLote(...).invalidos`: erros do Hub e linhas inválidas do Conector com id), que **nunca** são
inativados (RN-INT-06, 🔴 da T-0027). Único `(tenant_id, sessao_id, external_id)`. Expurgo 7 dias depois de a sessão fechar.

## lote
| Coluna | Tipo | Regra |
|---|---|---|
| conector_id, entidade, modo, versao_contrato | | FK; `ENTIDADES`; `completo`\|`delta`; ≤ 10 |
| sessao_id, sessao_parte (≥ 1), sessao_ultimo | | FK → sessao_carga; **obrigatório no completo e proibido no delta** |
| chave_idempotencia | text not null | `^[A-Za-z0-9._:-]{16,128}$`; **único por `(tenant_id, conector_id, chave_idempotencia)`** (RN-INT-12) |
| hash_conteudo | text not null | sha256 hex do conteúdo canônico (mesma chave + outro hash = 409) |
| status | text not null | `ESTADOS_LOTE_BANCO` = `ESTADOS_LOTE_BKO` (6, com `cancelado` desde a 0087); padrão `recebido`; **um `processando` por Conector+entidade** (`lote_processando_uk`) |
| recebidas | int not null | ≥ 1 |
| duplicadas_no_lote, com_erro, novas, atualizadas, inalteradas, **obsoletas**, inativadas, invalidas_omitidas, tentativas, bytes | int not null | ≥ 0 (`obsoletas`: 🔴 V1) |
| aplicado_ate_indice | int | checkpoint da aplicação em blocos (nulo = nada aplicado) |
| cursor_declarado, cursor_resultante, avisos | jsonb | |
| versao_conector (≤ 40), ultimo_erro (≤ 1000, sem dado pessoal) | text | |
| recebido_em, iniciado_em, concluido_em | timestamptz | retenção 12 meses |
Índices: fila `(tenant_id, status, recebido_em) where status in ('recebido','processando')`; `(tenant_id, recebido_em desc)`;
`... where com_erro > 0`; `(tenant_id, conector_id, recebido_em desc)`; `(tenant_id, entidade, recebido_em desc)`;
`(tenant_id, sessao_id, sessao_parte, recebido_em desc) where sessao_id is not null`.

## lote_staging
`lote_id` (1:1 único, FK **on delete cascade**), `corpo jsonb compression lz4` (objeto `{ registros, linhas_invalidas }`, até
8 MiB). Anulado pelo expurgo.

## lote_linha_erro
`lote_id` (FK cascade), `indice` (≥ 0), `origem` (`hub`\|`conector`), `codigo` (`CODIGOS_ERRO_LINHA`), `campo` (≤ 100),
`mensagem` (1..1000, sem dado pessoal), `reprocessavel`, `payload` (jsonb, **só origem hub**; expurgo 30 dias), `resolvido_em`,
`resolvido_no_lote_id` (sem FK), **`external_id` = chave do ERP da linha** (nulo = ilegível; ≤ 200). Único `(tenant_id,
lote_id, origem, indice)`; índices `(tenant_id, codigo, resolvido_em)` e expurgo `(tenant_id, created_at) where payload is not
null`. Até 5.500 por lote.
`codigo` ganhou `VENDEDOR_EMAIL_EM_OUTRA_EMPRESA` na 0111 (T-0209, ADR 0078 D5): vendedor com e-mail vivo em outra empresa
(`plataforma.email_em_outra_empresa`), recusado sem o e-mail na linha (só o `external_id`). O down da 0111 passa essas linhas a
`regra_invalida`.

## registro_atual
| Coluna | Tipo | Regra |
|---|---|---|
| entidade, **external_id** (not null, 1..200) | text | chave `(tenant_id, entidade, external_id)` — `registro_atual_chave_uk include (hash, alterado_em)` (comparador de hash só com as chaves do lote) |
| conector_id | uuid not null | FK → conector |
| hash | text | **SHA-256 em hex minúsculo, 64 caracteres, do `jsonCanonico` do registro** (CHECK `registro_atual_hash_formato` = `^[0-9a-f]{64}$`, 0010); **nulo só se inativado** (`deleted_at`) |
| payload | jsonb | expurgado 30 dias após inativado |
| valor_controle | bigint | soma de controle da reconciliação |
| alterado_em | timestamptz(3) not null | guarda monotônica |
| ativo | boolean not null | "ativo" = `ativo and deleted_at is null` |
| lote_id, sessao_id | uuid | informativos, sem FK |
| visto_em, aplicado_em | timestamptz not null | |
| deleted_at | | **inativado pela carga completa** |
Índice de candidatos/contagem/reconciliação `(tenant_id, entidade, conector_id, visto_em) include (valor_controle) where ativo
and deleted_at is null`. Tabela única, sem partição (reavaliar acima de 50 milhões de linhas ou p95 > 300 ms). fillfactor 90.

**Formato final do hash** (T-0025, decisão do gerente R-20261101-194718, opção a): o domain da Integração
(`modules/integracao/domain/idempotencia.ts`, `hashRegistro`) calcula **SHA-256 hex (64) do `jsonCanonico(payload)`**; o CHECK
da 0010 fica como está. O FNV-1a de 16 hex da primeira versão do domain **não** é aceito (23514 no upsert; achado 🔴 da
revisão R-20261101-233652-2). Mudar o algoritmo = migração nova com o CHECK e recálculo do espelho (todo hash muda, a
próxima carga completa veria tudo como "atualizado").

## pendencia_inativacao
| Coluna | Tipo | Regra |
|---|---|---|
| sessao_id, entidade, conector_id | | FK → sessao_carga e conector; **uma por sessão**; **uma `aguardando` por Conector+entidade** |
| lote_id | uuid not null | sem FK (o lote expira) |
| estado | text not null | `aguardando`\|`confirmada`\|`recusada`\|`expirada` (expira em 7 dias: `expira_em`) |
| candidatos, total_ativos | int not null | ≥ 0 |
| percentual, limite_pct | numeric(5,2) not null | `limite_pct` em (0, 100] |
| amostra | jsonb not null | lista de até 50 `external_id` |
| decidida_em, **decidida_por** (uuid), **decidida_por_perfil** (`admin`\|`analista`) | | P-3/T-0031: **obrigatórios os três em confirmada/recusada; nulos em aguardando**; autor sempre da sessão do usuário |
| **motivo_decisao** | text | ≤ 300 |
Índice `(tenant_id, estado, entidade)`.

## inativacao_auditoria (APPEND-ONLY)
`pendencia_id` (FK → pendencia), `sessao_id`, `lote_id` (sem FK), `entidade`, `conector_id` (FK), `acao`
(`confirmar`\|`recusar`), `decidida_por` (uuid), `perfil` (`admin`\|`analista`), `decidida_em`, `quantidade` (o que a
pendência previa), `total_ativos`, `percentual numeric(5,2)`, `motivo` (≤ 300), **`inativadas`** (quantos foram de fato
inativados ao confirmar; **nulo na recusa**). Todos obrigatórios menos `motivo` e `inativadas`. **Só `select, insert`** ao
`macuxi_app` (UPDATE/DELETE = 42501); sem gatilho de `updated_at`. Índices `(tenant_id, decidida_em desc)` e `(tenant_id,
pendencia_id)`. Gravada na mesma transação da decisão (sem auditoria não há decisão), junto do `tx.auditar` da plataforma.

## cursor_entidade
`conector_id` (FK), `entidade`, `cursor_alterado_em timestamptz(3)`, `cursor_external_id text collate "C"` (1..200), os dois
nulos ou os dois preenchidos, `atualizado_em`. Único `(tenant_id, conector_id, entidade)`; escrita monotônica.

## reconciliacao
`conector_id` (FK), `entidade`, `data_referencia date`, `contagem_erp`, `soma_erp`, `contagem_macuxi`, `soma_macuxi`,
`diferenca_contagem`, `diferenca_soma` (bigint), `diferenca_pct numeric(12,2)`, `divergente`, `motivos text[]`
(`contagem_divergente`, `soma_divergente`, `soma_ausente`), `situacao` (`comparada`\|`pendente`), `evento_publicado`,
`calculada_em`. Único `(tenant_id, conector_id, entidade, data_referencia)` (reenviar substitui); `(tenant_id, data_referencia
desc) where divergente`.

## mapeamento
`tipo` (`condicao_pagamento`\|`deposito`\|`status`\|`canal`; `canal` desde a 0054), `codigo_erp` e `codigo_macuxi` (1..60), `descricao` (≤ 200), `ativo`.
Único `(tenant_id, tipo, codigo_erp)` entre os vivos; **`condicao_pagamento`: um ativo por `codigo_macuxi`**.

## pedido_fila_erp
| Coluna | Tipo | Regra |
|---|---|---|
| pedido_uuid | uuid not null | **único TOTAL por tenant** (a linha removida continua garantindo a idempotência) |
| estado | text not null | `ESTADOS_PEDIDO_ERP`; padrão `pendente` |
| payload | jsonb | `PedidoParaErp`; **nulo se retido** |
| payload_origem | jsonb not null | `PedidoAprovadoParaFila` (do evento) |
| retencao_codigo, retencao_mensagem | text | `mapeamento_ausente`\|`mapeamento_ambiguo`\|`sequencia_repetida` |
| conector_id | uuid | FK → conector (quem retirou) |
| enviado_em, tentativas, numero_erp, motivo, nota_numero, nota_serie, nota_emitida_em, nota_total_cents (≥ 0) | | |
| notas_aplicadas | jsonb not null | lista `[{ numero, serie }]` |
| itens_faturados_acumulados | jsonb not null | objeto `{ "<sequencia>": { quantidade, valor_cents } }` |
| ultimo_retorno_em, aprovado_em (not null) | timestamptz | o poll ordena por `aprovado_em` |
Remoção só por `deleted_at` (sem DELETE). **Reativação** (RN-INT-08; decisão do gerente R-20261101-194718): pedido removido
(`deleted_at` preenchido; é o `removido_em` do domain `PedidoNaFila`, não há coluna com esse nome) e aprovado de novo **não**
ganha linha nova (o único total `pedido_fila_erp_pedido_uk` daria 23505): é um **UPDATE** da mesma linha que limpa
`deleted_at`, volta a `estado = 'pendente'` com `tentativas = 0` e regrava `payload`/`payload_origem`, `retencao_*` e
`aprovado_em` (o domain devolve `persistencia: 'atualizar'`, `modules/integracao/domain/pedido-fila.ts`). **Retido** = `payload` nulo + `retencao_codigo` preenchido
(CHECK da 0010, linha do `pedido_fila_erp_retido_sem_payload`). Índices: poll `(tenant_id, aprovado_em) where estado = 'pendente' and
retencao_codigo is null and deleted_at is null`; timeout `(tenant_id, enviado_em) where estado = 'enviado'`; retidos
`(tenant_id) where retencao_codigo is not null and deleted_at is null`; lista do BKO `(tenant_id, estado, aprovado_em desc)`.

## pedido_retorno
`pedido_uuid` (FK → fila), `status` (`StatusRetornoErp`), `numero_erp`, `motivo`, `nota_numero`, `nota_serie`,
`nota_emitida_em`, `nota_total_cents`, `itens_faturados` (jsonb lista), `ocorrido_em`, `conector_id` (FK). Trilha de cada
retorno **aceito e não repetido**; segunda guarda da idempotência: único `(tenant_id, pedido_uuid, status, nota_numero,
nota_serie) nulls not distinct`. **Só `select, insert`**. Índice `(tenant_id, pedido_uuid, ocorrido_em)`.

## pedido_retorno_erro
| Coluna | Tipo | Regra |
|---|---|---|
| pedido_uuid | uuid not null | FK → fila |
| **pedido_retorno_id** | uuid | FK → `pedido_retorno` gravado na mesma transação; **nulo quando o retorno é repetido** |
| status, numero_erp, nota_numero, nota_serie, ocorrido_em (not null) | | do retorno |
| indice (≥ 0), sequencia (≥ 1), quantidade (≥ 1) | int not null | do item descartado |
| produto_external_id | text not null | 1..200 |
| codigo | text not null | `CODIGOS_ITEM_DESCARTADO` + `sequencia_repetida` (o primeiro problema) |
| codigos | text[] not null | todos os problemas; não vazio; da mesma lista |
| campo (1..200), motivo (1..1000) | text not null | mensagem legível, sem dado pessoal |
| conector_id | uuid not null | FK → conector |
| resolvido_em | timestamptz | marcado no BKO |
Índices `(tenant_id, created_at desc)` (alerta "retorno com itens descartados" das últimas 24 h e lista do monitor) e
`(tenant_id, pedido_uuid)`. Volume: dezenas por dia no pior caso.

## Testes
`db/testes/t0032.test.ts` (autenticação sem tenant, P-7, entidades, 200 caracteres, idempotência do lote, upsert e cursor
monotônicos, decisão e auditoria append-only, fila/retorno/erros, expurgos como `macuxi_worker`); vazamento entre os 2 tenants
das 17 tabelas em `vazamento.test.ts` (fixture com linhas de A e B em todas, [fixture-dois-tenants.md](fixture-dois-tenants.md));
listas e índices em `estatico.test.ts`; up/down/up em `migracoes.test.ts`; Drizzle × banco em `drizzle-x-banco.test.ts`.
EXPLAIN com volume (20 mil SKUs, 1 milhão de preços, lote de 5.000) fica para a rodada das rotas (consultas reais da API).

## 0013 — entidades novas e versão mínima do Conector (R-20261102-100400; desenho T-0061 §6; ADR 0016)
- Os CHECKs de entidade (`sessao_carga`, `lote`, `registro_atual`, `pendencia_inativacao`, `inativacao_auditoria`,
  `cursor_entidade`, `reconciliacao`) e o de `conector.entidades` aceitam 12: as 8 originais + `catalogo_no`,
  `produto_unidade`, `cliente_endereco`, `transportadora` (`ENTIDADES_0013` em modules/integracao/db/nuvem.ts). O PADRÃO
  de `conector.entidades` continua as 8 originais (`ENTIDADES_ORIGINAIS`).
- `pedido_fila_erp.exige_conector` text nulo: versão mínima do Conector para levar o pedido (semver `1.3.0`); nulo = qualquer.
- Down: apaga as linhas das 4 entidades novas no schema integracao, tira-as das listas dos Conectores e volta os CHECKs às 8.

## 0037 — forma_pagamento, prazo_pagamento e tabela_escalonada no Hub (T-0089; R-20261106-203005)
- Na mesma 0037 das tabelas (`vendedor.forma_pagamento`, `vendedor.prazo_pagamento`, `catalogo.tabela_escalonada`): os 7
  CHECKs de entidade e o de `conector.entidades` aceitam 15 — as 12 da 0013 + `forma_pagamento`, `prazo_pagamento`,
  `tabela_escalonada` (`ENTIDADES_BANCO` = `ENTIDADES` do contrato). O PADRÃO de `conector.entidades` continua as 8
  originais (SQL da 0010 e Drizzle): o admin liga as novas no Conector pelo BKO.
- Medida da faixa: a sigla do Hub (`SIGLA_MEDIDA_FORMATO`, `^[A-Z]{1,4}$`, a mesma do Core, RN-CORE-19). O Hub trata vazio
  como ausente; o consumidor grava NULO (= unidade base), nunca `''` (o CHECK `tabela_escalonada_medida_formato` recusa).
- Down: apaga o que o Hub recebeu das 3 (sessões e recebidos, lotes com staging e erros, registro_atual, cursores,
  reconciliações, pendências e a auditoria delas), tira-as das listas dos Conectores (lista vazia volta às 8) e volta os
  CHECKs às 12 da 0013.
- Testes: `db/testes/forma-prazo-escalonada.test.ts` (listas do up e do down, padrão do Conector, ordem do down; no CI, lote,
  staging, registro_atual e cursor das 3 gravando e entidade desconhecida = 23514); `estatico.test.ts` (ENTIDADES ⊆
  ENTIDADES_BANCO; a 0013 com as 12).

## Cancelamento para o ERP (0043) — T-0114 (R-20261107-235216-modulo-integracao; RN-INT-08, RN-VEN-31)
Migração `0043_integracao_cancelamento_erp`, aditiva, só no schema `integracao`; RLS, políticas e grants herdados (o
`macuxi_app` já tem `update` nas duas tabelas).

| Coluna | Tipo | Regra |
|---|---|---|
| `conector.aceita_cancelamento` | boolean not null default **false** | O Conector executa no ERP o cancelamento feito no Macuxi. False = como antes (o ERP é quem avisa). Ligado pelo BKO |
| `pedido_fila_erp.cancelamento_estado` | text null | nulo (nunca pedido) · `pendente` (consumidor de `vendedor.pedido.cancelado@1`) · `enviado` (poll) · `confirmado` (retorno `cancelado`) · `recusado` (0048, abaixo). CHECK `pedido_fila_erp_cancelamento_estado_valido` = `ESTADOS_CANCELAMENTO_BANCO` (Drizzle) = `EstadoCancelamento` (domain) |
| `pedido_fila_erp.cancelamento_motivo` | text null | 1..500 caracteres, não só espaços (CHECK `pedido_fila_erp_cancelamento_motivo_tamanho`). Texto livre do vendedor: nunca em log |
| `pedido_fila_erp.cancelamento_solicitado_em` | timestamptz null | `cancelado_em` do evento; ordem do poll |
| `pedido_fila_erp.cancelamento_enviado_em` | timestamptz null | última entrega ao Conector (reentrega depois do timeout de envio) |
| `pedido_fila_erp.cancelamento_tentativas` | integer not null default 0 | entregas ao Conector; ≥ 0 (CHECK `pedido_fila_erp_cancelamento_tentativas_validas`) |

- CHECK `pedido_fila_erp_cancelamento_coerente`: estado nulo ⇔ `cancelamento_solicitado_em` nulo; `enviado` ⇒
  `cancelamento_enviado_em` preenchido. `confirmado` sem `enviado_em` vale (o ERP cancelou antes do poll).
- Índice `pedido_fila_erp_cancelamento_ix (tenant_id, cancelamento_solicitado_em, pedido_uuid) where cancelamento_estado in
  ('pendente','enviado') and deleted_at is null`: a consulta do poll (`order by cancelamento_solicitado_em, pedido_uuid limit n
  for update skip locked`), só para o Conector com a opção ligada. Volume: poucas linhas com cancelamento vivo.
- Sem backfill: linhas antigas ficam com estado nulo e 0 tentativas; Conectores existentes com a opção desligada.
- Down (`0043_..._down.sql`, idempotente): apaga índice, CHECKs e as 6 colunas — cancelamentos pendentes se perdem e a opção
  volta desligada num novo up. Desfazer junto o código do Hub da T-0114.
- Views-modelo do Conector: sem mudança (o cancelamento vai do Hub ao Conector pela API, não pela view).
- Testes: `db/testes/cancelamento-erp.test.ts` (estático: só colunas/CHECKs/índice no schema integracao, down completo,
  espelho; no CI: fixture com os padrões, ciclo pendente → enviado → confirmado, cada CHECK com 23514, vazamento entre
  tenants, EXPLAIN do poll no índice, up/down com dados); o teste de banco do consumidor é do modulo-integracao.

## Cancelamento recusado pelo ERP (0048) — T-0114 (R-20261108-095741-modulo-integracao; RN-INT-08, RN-VEN-31)
Migração `0048_integracao_cancelamento_recusado`, aditiva, só em `integracao.pedido_fila_erp`; RLS, políticas e grants herdados.
O Conector devolve o retorno `cancelamento_recusado` (com motivo) para um cancelamento já `enviado`; o Hub (`retornoPedido`) grava a
recusa na própria linha da fila, publica `integracao.pedido.cancelamento_recusado@1` e o monitor do BKO (`bko-monitor.ts`) alerta.

| Coluna | Tipo | Regra |
|---|---|---|
| `pedido_fila_erp.cancelamento_recusado_em` | timestamptz null | instante informado pelo ERP/Conector (`ocorrido_em` do retorno) |
| `pedido_fila_erp.cancelamento_recusa_motivo` | text null | 1..300 caracteres, não só espaços (CHECK `pedido_fila_erp_cancelamento_recusa_motivo_tamanho`). Texto do ERP mascarado pelo Conector: nunca em log |

- CHECK `pedido_fila_erp_cancelamento_estado_valido` trocado: nulo · `pendente` · `enviado` · `confirmado` · **`recusado`**
  (= `ESTADOS_CANCELAMENTO_BANCO` no Drizzle = `EstadoCancelamento` do domain; o teste confere no typecheck).
- CHECK `pedido_fila_erp_cancelamento_coerente` trocado: as 2 regras da 0043, letra por letra, e mais três:
  `recusado` ⇒ `cancelamento_recusado_em` e `cancelamento_recusa_motivo` preenchidos; os dois andam juntos (ambos nulos ou
  ambos preenchidos); preenchidos só em `recusado` ou `confirmado`. **Diferença do pedido** (que pedia os dois nulos fora de
  `recusado`): o retorno `cancelado` posterior (o ERP cancelou por conta própria) só troca o estado para `confirmado` e não
  limpa as colunas; a recusa fica de histórico e o alerta some porque o monitor filtra `recusado`.
- Transições: `enviado` → `recusado` (retorno `cancelamento_recusado`, idempotente) → `confirmado` (retorno `cancelado`). O
  poll não leva de novo a recusa ao Conector (só `pendente`/`enviado`) e o consumidor do `cancelado@1` só grava em estado nulo.
- Índice `pedido_fila_erp_cancelamento_recusado_ix (tenant_id, cancelamento_recusado_em desc) where cancelamento_estado =
  'recusado' and deleted_at is null`: a consulta do monitor (`where tenant_id = $1 and cancelamento_estado = 'recusado' and
  estado <> 'cancelado' order by cancelamento_recusado_em desc limit 1000`). Volume: poucas linhas, uma por pedido.
- `integracao.pedido_retorno` e o evento `integracao.pedido.retorno_erp@1` **não** mudam (a recusa não entra nessa trilha).
- Sem backfill (nenhuma linha antiga tem recusa).
- Down (`0048_..._down.sql`, idempotente): apaga o índice e os CHECKs, volta as linhas `recusado` a `enviado` (`enviado_em`
  garantido), apaga as 2 colunas e recria os 2 CHECKs da 0043 — a recusa e o motivo se perdem; `confirmado` fica. Desfazer
  junto o código do Hub que grava a recusa.
- Testes: `db/testes/cancelamento-recusado.test.ts` (estático: só colunas/CHECKs/índice em `pedido_fila_erp`, regras da 0043
  preservadas, down simétrico, espelho; no CI: a recusa grava pelo update do Hub e aparece no monitor, `cancelado` posterior
  confirma, cada CHECK com 23514, vazamento entre tenants e WITH CHECK, EXPLAIN do monitor no índice, up/down com dados); o
  teste de banco do Hub (`modules/integracao/api/consumidores.db.test.ts`) é do modulo-integracao.

## 0054 — tipo 'canal' no de-para (`0054_integracao_mapeamento_canal`; T-0115, RN-PES-05)
Pedido R-20261109-014928-modulo-integracao. Só `integracao.mapeamento`: o CHECK `mapeamento_tipo_valido` é recriado com
`canal` (= `TIPOS_MAPEAMENTO`). Índices, RLS e grants não mudam; o único-ativo por `codigo_macuxi` continua só da
`condicao_pagamento`. Down: apaga as linhas `tipo = 'canal'` e volta ao CHECK da 0010. A view `vw_macuxi_cliente` ganhou a
coluna `canal` (até 60; NULL/branco = limpa). Testes: `db/testes/mapeamento-canal.test.ts`, `views-modelo-conector.test.ts`.

## Views-modelo do Conector (`db/conector/views-modelo.sql`)
Criado na T-0089 (fatia B2), com as entidades do Hub e, desde a T-0162, as 2 views do retorno do pedido (citado em docs/produto/06-integracao-erp.md e em
docs/modulos/integracao/conector.md §3). É um **modelo**: as tabelas de origem (`erp_*`) são fictícias e o técnico do cliente
troca pelas do ERP dele. Formato:
- **Uma view `vw_macuxi_<entidade>` por entidade**, na ordem de carga do Conector (`ORDEM_CARGA` em
  `apps/conector/src/config/entidades.ts`): vendedor, catalogo_no, transportadora, forma_pagamento, prazo_pagamento, produto,
  produto_unidade, cliente, cliente_endereco, preco, tabela_escalonada, estoque, rota, titulo, nota.
- **Coluna = nome do campo do contrato** (`SCHEMA_REGISTRO`), todas as obrigatórias e as opcionais; objeto aninhado vira
  `<objeto>_<campo>` (`endereco_cidade` → `"endereco.cidade"` no `conector.json`); lista vira uma coluna JSON com o nome do
  campo. A consulta do Conector fica `SELECT * FROM vw_macuxi_<entidade> WHERE ... ORDER BY alterado_em, external_id`.
- **Dialeto**: o corpo ativo é SQL Server (2017+); cada ponto que diverge traz a forma Oracle (12.2+) comentada
  (`-- [Oracle]`) logo acima da linha marcada `-- [SQL Server]`. Divergem: `alterado_em`/`baixado_em`/`emitida_em`
  (`AT TIME ZONE ... AT TIME ZONE 'UTC'` em `DATETIME2(3)` × `SYS_EXTRACT_UTC(FROM_TZ(...))` em `TIMESTAMP(3)`), data civil (`CONVERT(CHAR(10), x, 23)` × `TO_CHAR(x, 'YYYY-MM-DD')`), concatenação (`CONCAT` × `||`) e
  listas JSON (`STRING_AGG`/`FOR JSON PATH` × `LISTAGG`/`JSON_ARRAYAGG`). Dinheiro (`CAST(ROUND(x * 100, 0) AS DECIMAL(19,0))`),
  booleanos (`CASE ... THEN 1 ELSE 0`) e `external_id` (`CAST(... AS VARCHAR(200))`) são iguais nos dois.
- **Fuso (premissa única nos dois dialetos)**: as colunas de data/hora do ERP estão na **hora local do tenant**, sem fuso, e
  a view converte para UTC — SQL Server `CAST(x AT TIME ZONE 'SA Western Standard Time' AT TIME ZONE 'UTC' AS DATETIME2(3))`,
  Oracle `CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(x AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3))`. O exemplo é Manaus;
  Brasília = `E. South America Standard Time` / `America/Sao_Paulo`. ERP que já grava em UTC usa a variante comentada no
  cabeçalho (`CAST(x AS DATETIME2(3))` / `CAST(x AS TIMESTAMP(3))`) em todas as views. O Conector lê o valor como UTC.
- **Teste sem banco** `db/testes/views-modelo-conector.test.ts` (PC e CI): uma view por entidade, na ordem de carga.
  **Falha** com campo obrigatório do contrato sem coluna na view, com coluna fora do contrato (rename/remoção, que já são
  v2) e com coluna repetida; `external_id` sem CPF/CNPJ; os aliases das alternativas comentadas existem na view. Campo
  **opcional** do contrato sem coluna **não falha** (o contrato v1 cresce de forma aditiva e é do `modulo-integracao`): vira
  `console.warn` com a lista. Campo novo no contrato da integração = recado ao `banco-dados` para a view acompanhar.
- **Cliente 360 v2 (T-0186, 0090)**: `vw_macuxi_titulo` devolve `forma_pagamento` (até 120), `nf_numero` (até 40) e `nf_serie` (até
  10); `vw_macuxi_nota`, `forma_pagamento`, `nf_origem_numero` (até 40) e `nf_origem_serie` (até 10, só na devolução). Opcionais, `CAST(NULL
  ...)` no modelo, com os nomes das colunas de `core.titulo` e `core.nota_erp` e os tamanhos do contrato do Hub.
- **Retorno do pedido (T-0162)**: no fim do arquivo, fora das entidades de carga, `vw_macuxi_pedido_status` (16) e
  `vw_macuxi_pedido_nota_item` (17), as views que o `conector.exemplo.json` lê em `pedidos.status`. Status: `pedido_uuid`,
  `situacao` (código do `mapaStatus`: I, R, P, F, C), `numero_pedido`, `motivo`, `nota_numero`, `nota_serie`, `nota_emitida_em`,
  `nota_total_cents`, `ocorrido_em`; uma linha por fato (a situação e cada nota). Regras do `RetornoErp`: faturado (P/F) só
  sai **com nota** (o pedido faturado aparece como I, já informado, e cada nota sai no 2º `SELECT`) e rejeitado (R) sai
  **sempre com motivo**. Itens: `pedido_uuid`, `nota_numero`, `nota_serie`, `sequencia` (a do pedido do Macuxi), `quantidade`
  (unidade base, `DECIMAL(13,4)` desde o Conector 1.6.0, ADR 0076), `valor_cents`, `produto_codigo` (= `vw_macuxi_produto.external_id`). O teste confere as colunas
  contra as consultas do `conector.exemplo.json`. A variante sobre a própria `macuxi_pedido_entrada` está no kit do piloto
  (`modules/integracao/kit-piloto/sql/03-pedido-extensao.sql`).

Regras que toda view-modelo segue (e que o técnico do cliente mantém ao adaptar):
- Colunas comuns (RegistroBase): `external_id` (chave interna do ERP, nunca CPF/CNPJ, até 200), `alterado_em` (UTC, ms,
  nunca nulo: `COALESCE` com a data de inclusão; numa view sobre PostgreSQL, `date_trunc('milliseconds', ...)` também no
  `WHERE`/`ORDER BY`), `ativo` (0/1; inativar, não apagar).
- Filtro do delta (SQL Server e Oracle não têm comparação de linha): `WHERE alterado_em > :cursor_alterado_em OR
  (alterado_em = :cursor_alterado_em AND external_id > :cursor_external_id) ORDER BY alterado_em, external_id`, com
  colação binária no `external_id` (`COLLATE Latin1_General_BIN2` / `NLSSORT(..., 'NLS_SORT=BINARY')`, cabeçalho do `.sql`)
  e o `:limite` (conector.md §5).
- Listas (`parcelas_dias`, `formas_pagamento`, `referencias`, `oferece_junto`) saem como **texto JSON** e o campo usa
  `transformar: "json"` (ex.: `'[28,56]'`, `'["PIX","BOLETO"]'`). Coluna NULA = campo ausente = o Macuxi não altera (o
  Conector omite nulos). Lista que o ERP controla sai com `COALESCE(..., '[]')`, para LIMPAR quando o ERP apaga o último
  item (`formas_pagamento`, `referencias`, `oferece_junto`); lista que o ERP não controla (`etiquetas`) sai NULA.
- `prazo_medio_max_dias` sai `COALESCE(teto, 365)` nos dois dialetos: **365 = sem teto na v1** (cada parcela vai até 365
  dias, então nenhum prazo é barrado, RN-VEN-25; o BKO mostra "365 dias"). ERP que não controla o teto: `CAST(NULL AS INT)`
  (vale o do BKO). Quando o Conector ganhar o opt-in de nulo por campo (I2, modulo-integracao), o modelo troca o 365 por NULL.

| Entidade (ordem de carga) | Colunas da view além das comuns | Observações |
|---|---|---|
| `forma_pagamento` | `codigo` (1..20, único no tenant), `nome` (1..60), `ordem` (inteiro, opcional) | antes do prazo e do cliente |
| `prazo_pagamento` | `forma_external_id`, `codigo` (1..20, único no tenant entre todas as formas), `descricao` (até 60, opcional: o Macuxi gera "28/56 dias"), `parcelas_dias` (JSON, 1..24 itens, 0..365, sem decrescer; `[0]` = à vista), `prazo_medio_dias` (opcional, informativo) | o Macuxi calcula o prazo médio (RN-VEN-24); divergente = aviso `prazo_medio_divergente` |
| `tabela_escalonada` | `produto_external_id`, `medida` (sigla 1 a 4 letras; nula/vazia = unidade base), `quantidade_minima` (inteiro > 0, na medida), `preco_unidade_cents` (> 0, preço da UNIDADE BASE; `centavos_de_decimal` se o ERP guarda reais), `vigencia_inicio` e `vigencia_fim` (data civil `AAAA-MM-DD` no fuso do tenant, `transformar: "data_civil"`; fim nulo = aberta, fim >= início), `tabela_external_id` (nulo = todas as tabelas) | depois do produto (RN-VEN-23) |
| `cliente` (campos novos) | `prazo_medio_max_dias` (0..365; `COALESCE(teto, 365)`, 365 = sem teto na v1), `formas_pagamento` (JSON com os CÓDIGOS das formas, até 20, sem repetir; `SELECT DISTINCT`; sem linha = `'[]'`) | depois das formas; código sem FK no banco (core.cliente) |
| `cliente` (T-0120, R-20261108-230146) | `tabela_preco_external_id` (`CAST(c.id_tabela_preco AS VARCHAR(200))`, igual nos dois dialetos; a MESMA chave da `tabela_external_id` da view 10). **NULL = não altera** (cliente na tabela padrão do ERP fica com o vínculo que já tinha); para **desvincular**, o ERP devolve o id da tabela padrão (`COALESCE(c.id_tabela_preco, <padrão>)` se o ERP permite tirar a tabela) | aditivo e opcional no `ClientePayload` v1; o banco do Hub não muda (fica em `integracao.registro_atual.payload`) |

## 0056 — entidade `filial` no Hub e filial nas views e na entrada de pedidos (T-0149, RN-CORE-39, ADR 0040)
Pedido R-20261110-074414-modulo-integracao (desenho docs/desenho/T-0149.md §3.5 e §4.4).
- **Banco do Hub**: os 7 CHECKs `*_entidade_valida` (sessao_carga, lote, registro_atual, pendencia_inativacao,
  inativacao_auditoria, cursor_entidade, reconciliacao) e `conector_entidades_validas` aceitam `filial` (16 =
  `ENTIDADES_BANCO` = `ENTIDADES` do contrato; `ENTIDADES_0037` guarda as 15). O padrão de `conector.entidades` continua as 8
  originais (o admin liga `filial` no Conector 1.4.0). Volta: o down apaga o que o Hub recebeu de `filial` e volta às 15.
- **Views-modelo** (`db/conector/views-modelo.sql`): `vw_macuxi_filial` nova (1b, logo depois do vendedor, ORDEM_CARGA):
  `external_id`, `alterado_em`, `ativo`, `codigo` (1..20), `nome` (1..80), `cidade`, `uf`. `filial_external_id` em
  `vw_macuxi_cliente` (NULL = não altera), `vw_macuxi_preco` (NULL = padrão; chave `filial:tabela:produto:início` — quem já
  integra com uma filial pode manter a chave antiga e devolver NULL), `vw_macuxi_tabela_escalonada` (NULL = todas as filiais)
  e `vw_macuxi_estoque` (filial do depósito; NULL em depósito novo = padrão).
- **Entrada de pedidos** (`db/conector/entrada-pedido-modelo.sql`, novo): tabela `dbo.macuxi_pedido_entrada` (+ itens) e as
  procedures `dbo.sp_macuxi_pedido_inserir` / `sp_macuxi_pedido_item_inserir` que o `conector.exemplo.json` chama, idempotentes
  pelo `pedido_uuid`; colunas/parâmetros `filial_codigo` (código no Macuxi) e `filial_external_id` (chave no ERP), os dois
  NULOS = filial padrão do ERP (Conector anterior ao 1.4.0 ou pedido da padrão). Testes: `db/testes/filial.test.ts` e
  `db/testes/views-modelo-conector.test.ts`.
- **0059 (T-0159) — dados fiscais da filial**: `vw_macuxi_filial` ganha `cnpj` (14 dígitos sem máscara: a view tira `.`, `/`
  e `-`; o CNPJ **desta** filial, não o da matriz), `logradouro` (até 160), `numero` (até 20), `complemento` (até 80,
  opcional), `bairro` (até 80), `cep` (8 dígitos sem máscara) e `telefone` (até 30, opcional), campos **planos** com os nomes
  de `core.filial` (core.md, "0059"). CNPJ e endereço são obrigatórios na regra (R-20261110-220007): o Hub recusa o registro
  sem eles e mostra o erro no monitor. O `FilialPayload` acompanha com os mesmos nomes (o teste das views recusa coluna fora do
  contrato). Nenhum CHECK nem tabela do schema `integracao` muda.
- **Entrada de pedidos — frete, entrega e pagamento** (Conector 1.4.0; pedido R-20261110-104924-modulo-integracao): 23 colunas
  NULAS em `dbo.macuxi_pedido_entrada` e os mesmos 23 parâmetros com padrão NULL em `dbo.sp_macuxi_pedido_inserir` (o EXEC
  de Conector antigo continua válido; idempotência pelo `pedido_uuid` mantida), nomes iguais aos de `parametrosCabecalho`
  (apps/conector/src/pedidos.ts):
  | Grupo | Colunas (tipo SQL Server) | Regra |
  |---|---|---|
  | Frete (RN-VEN-16) | `frete_modalidade` VARCHAR(3) CIF\|FOB; `frete_transportadora_tipo` VARCHAR(10) cadastrada\|digitada; `frete_transportadora_id` VARCHAR(36) (UUID do Macuxi); `frete_transportadora_external_id` (200); `frete_transportadora_nome` (120); `frete_transportadora_cnpj` (14, dígitos); `frete_transportadora_telefone` (30) | transportadora só no FOB; `digitada` = só nome/CNPJ/telefone |
  | Entrega (RN-VEN-17) | `entrega_origem` VARCHAR(7) erp\|editado; `entrega_external_id` (200); `entrega_logradouro` (160), `entrega_numero` (20), `entrega_complemento` (80), `entrega_bairro` (80), `entrega_cidade` (80), `entrega_uf` (2), `entrega_cep` (9); `entrega_principal` BIT ([Oracle] NUMBER(1)) | `entrega_external_id` NULO = a importação usa os campos de texto |
  | Pagamento (RN-VEN-24) | `pagamento_forma_codigo` (20), `pagamento_forma_external_id` (200), `pagamento_prazo_codigo` (20), `pagamento_prazo_external_id` (200), `pagamento_parcelas_dias` VARCHAR(120) ('30,60,90'), `pagamento_prazo_medio_dias` INT | use o external_id quando houver |
  Teste estático: `db/testes/entrada-pedido-modelo.test.ts` (o EXEC do `conector.exemplo.json` só usa parâmetros da procedure e
  valores do Conector; os 23 com padrão NULL, coluna NULA e no INSERT; IF NOT EXISTS no cabeçalho e no item).

## 0087 — estado `cancelado` do lote (`0087_integracao_lote_cancelado`; T-0173, RN-INT-15)
- `lote_status_valido` recriado com 6 estados: `recebido`, `processando`, `concluido`, `concluido_com_erros`, `falhou`,
  `cancelado` (`ESTADOS_LOTE_BANCO` em `modules/integracao/db/nuvem.ts` = `ESTADOS_LOTE_BKO` do contrato: os 5 da 0010 + `cancelado`). Só
  `recebido` e `processando` podem ser cancelados (regra no domain da Integração); `cancelado` é final.
- `integracao.expurgar_retencao` (create or replace, mesma assinatura, grants e `search_path` da 0012): o cancelado é apagado
  12 meses depois de recebido (cascata) e o corpo do staging sai 7 dias depois (`coalesce(concluido_em, recebido_em)`).
- Sem mudança: `lote_processando_uk` e `lote_fila_ix` (parciais em `processando` / `recebido, processando`: o cancelado sai da
  fila e libera o "um processando"); nenhuma view nem as views-modelo do Conector leem `lote.status`.
- Nenhum dado muda no up; idempotente. **Volta:** o down recusa (P0001) se houver lote `cancelado`; antes, mude-os (ex.:
  para `falhou`, ver o cabeçalho do down). Teste: `db/testes/lote-cancelado.db.test.ts`.

## 0094 — busca na API do ERP, cofre, assistente e painel dos 30 dias (`0094_integracao_busca_erp`; integração por ERP, F2)
Desenho `docs/desenho/integracao-modelos-erp.md` §2.2–§2.5, §4, §5 e §6 (F2), aprovado em R-20261122-005500 (D1–D9). RN
propostas no desenho: RN-INT-17, 18, 20 e 21.
Aditiva: 5 tabelas e 2 funções `IMMUTABLE` de CHECK; nada que existe muda. Todas com os campos comuns, `unique (tenant_id, id)`,
gatilho de `updated_at`, RLS forçado, `isolamento_tenant` (macuxi_app), `manutencao` (0031), FK composta
`(tenant_id, conector_id) → conector` e fora do sync. macuxi_app: `select, insert, update` (sem DELETE). macuxi_worker e
macuxi_portal: nada (o trabalho roda em `comTenant` com o macuxi_app, §2.5). macuxi_leitura (0078, ADR 0055): `select` e política
`leitura` em `conector_api`, `implantacao`, `implantacao_dia` e `coleta_execucao`; nada em `credencial_erp`. Listas = constantes de
`modules/integracao/db/nuvem.ts` (o contrato da F3 deve usar as mesmas).

| Tabela | Colunas próprias | Regras (CHECK / índice) |
|---|---|---|
| `conector_api` (uma viva por Conector, `conector_api_conector_uk`) | `conector_id`, `erp` (`ERPS_BUSCA_API`: protheus, sap_b1, sankhya, senior), `url_base`, `usuario_erp` (não é segredo), `parametros` jsonb, `frequencias` jsonb, `coletas_paradas_em` | URL só `https://`, sem usuário/senha, query nem fragmento, até 500. `parametros`: objeto até 4000 bytes, nenhuma chave com cara de segredo (`integracao.parametros_sem_segredo`: senha, password, passwd, pwd, secret, segredo, token, chave, appkey, key, authorization, cookie, sessao, session; no log, o espelho é `CAMPOS_SEGREDO_LOG` do platform-sdk). `frequencias` = `{entidade: minutos}`, entidade em `ENTIDADES_BANCO`, **inteiro múltiplo de 15, de 15 a 1440** (`integracao.frequencias_validas`; D3, RN-CORE-23; o agendador acorda a cada 15 min); chave ausente = frequência padrão do doc 06 (domain). `coletas_paradas_em` = 401/403 do ERP (§2.4). |
| `credencial_erp` (uma viva por Conector, `credencial_erp_conector_uk`) | `conector_id`, `cifrado`, `iv` (12 bytes), `tag` (16 bytes) bytea, `chave_versao` smallint ≥ 1, `atualizada_em`, `atualizada_por` (uuid sem FK) | AES-256-GCM no processo (AAD `tenant_id\|conector_id`). Os três bytea juntos (`credencial_erp_segredo_tudo_ou_nada`) e **só na linha viva** (`credencial_erp_segredo_so_viva`: apagar = `deleted_at` com os três nulos). Rotação = update da linha viva. **Só o macuxi_app**: sem grant nem política para `macuxi_leitura` (`TABELAS_SEM_LEITURA`, conferir-rls.sql), worker e portal; `revoke all ... from public`; a migração confere no catálogo (42501). O `pg_dump` leva só o cifrado (a chave-mestra fica no `.env`). |
| `implantacao` (uma viva por tenant, `implantacao_viva_uk`) | `passo` 1..7, `erp` (`ERPS_IMPLANTACAO`: os 5 + `outro`), `meio` (`MEIOS_IMPLANTACAO`: conector, api_busca, api_envia), `conector_id` (nulo até o passo 3), `iniciada_em`, `marco_primeira_completa_em` (D+0), `marco_primeiro_pedido_em`, `marco_primeiro_faturamento_em`, `marco_reconciliacao_em`, `marco_sem_alerta_em`, `concluida_em` | Marcos = `MARCOS_IMPLANTACAO` (coluna `marco_<nome>_em`): D+0 = primeira carga completa; reconciliação = 3 seguidas sem divergência; sem alerta = 7 dias seguidos. Marco nulo = não cumprido. `concluida_em` (D+30 ou todos os marcos) exige o D+0 e não é anterior a ele. |
| `implantacao_dia` (um vivo por tenant, implantação e dia, `implantacao_dia_uk`) | `implantacao_id`, `dia` (date, fuso do tenant), `minutos_fora_do_ar` 0..1440, `lotes_concluidos`, `lotes_com_erro`, `divergencias`, `alertas`, `pedidos_integrados`, `pedidos_rejeitados`, `pedidos_presos`, `pedidos_retidos`, `mediana_pedido_s`, `por_entidade` jsonb | Contagens ≥ 0; `por_entidade` objeto até 16000 bytes. Upsert pela tarefa diária. |
| `coleta_execucao` | `conector_id`, `entidade` (`ENTIDADES_BANCO`), `modo` (`ModoCarga`), `origem` (agendada, buscar_agora, recarregar), `estado` (solicitada, executando, concluida, falhou), `falha_classe` (credencial_recusada, transitoria, formato_mudou), `http_status`, `erro_codigo` (≤ 100; nunca a resposta do ERP), `tentativas` 0..100, `paginas`, `linhas`, `lotes`, `solicitada_em`, `iniciada_em`, `concluida_em`, `proxima_tentativa_em`, `trabalho_id` (plataforma.trabalho, sem FK) | `falha_classe` só e sempre no `falhou`; `iniciada_em` fora do `solicitada`; `concluida_em` só em `concluida`/`falhou`. Uma viva (solicitada/executando) por (Conector, entidade) (`coleta_execucao_viva_uk`) e uma `executando` por Conector (`coleta_execucao_executando_uk`). Última por entidade: `coleta_execucao_ultima_ix`. |

- **Volume:** `conector_api`, `credencial_erp` e `implantacao` ~1 por tenant; `implantacao_dia` ≤ 31 por implantação;
  `coleta_execucao` ~16 entidades × até 96 por dia por Conector (≈ 1.500/dia, ≈ 550 mil/ano no pior caso): a retenção
  entra com o trabalho da F3 (pendência).
- **Fixture dois-tenants:** 1 linha por tabela em cada tenant (A: SAP B1 com implantação no passo 7; B: Sankhya parado por
  credencial, passo 3). O cifrado da fixture é texto fixo de teste.
- **Volta:** o down apaga as 5 tabelas (inclusive as credenciais: o cliente redigita depois de um novo up) e as 2 funções.
  Teste: `db/testes/integracao-busca-erp.db.test.ts`.

## 0096 — fila do pré-cadastro de cliente aprovado para o ERP (`0096_integracao_cliente_fila_erp`; v1.0.27, RF-CORE-10)
Decisão do gerente (v1.0.27, item d): o Hub entrega ao ERP o cliente de pré-cadastro (Campo ou BKO) aprovado pelo mesmo padrão
dos pedidos (`pedido_fila_erp` e a consulta `pedidos_pendentes`). Número provisório (ordem de merge). Aditiva: 1 tabela; nada
que existe muda. O Hub não lê `core.cliente` (0095): a linha entra pelo evento do Core com o cadastro canônico em `payload`.

| Coluna | Tipo | Regra |
|---|---|---|
| campos comuns | | `id`, `tenant_id`, `created_at`, `updated_at` (gatilho), `deleted_at` (remoção; sem DELETE), `external_id` |
| `cliente_uuid` | uuid not null | id do cliente no Core; **único por tenant** (`cliente_fila_erp_cliente_uk`) = idempotência da entrada |
| `payload` | jsonb not null | cadastro canônico; objeto (`cliente_fila_erp_payload_objeto`) |
| `aprovado_em` | timestamptz not null | ordem do poll |
| `estado` | text not null default `pendente` | `ESTADOS_CLIENTE_ERP_BANCO`: pendente, enviado, vinculado, rejeitado; `enviado` exige `enviado_em` (`cliente_fila_erp_enviado_coerente`) |
| `enviado_em` | timestamptz | última retirada pelo Conector |
| `tentativas` | integer not null default 0 | ≥ 0 |
| `conector_id` | uuid | Conector que retirou; FK composta `(tenant_id, conector_id) → conector` |
| `motivo` | text | rejeição do ERP (mascarada pelo Conector, nunca em log) |

- **Poll:** `where estado = 'pendente' or (estado = 'enviado' and enviado_em < now() - timeout) order by aprovado_em limit N
  for update skip locked`, pelo índice parcial `cliente_fila_erp_poll_ix (tenant_id, aprovado_em) where estado in ('pendente',
  'enviado') and deleted_at is null` (EXPLAIN no teste).
- **RLS e grants (iguais aos da `pedido_fila_erp`):** RLS forçado; `isolamento_tenant` (macuxi_app: `select, insert, update`),
  `manutencao` (macuxi_manutencao) e `leitura` (macuxi_leitura: `select` por coluna no próprio tenant, **sem `payload` e sem
  `motivo`** — o payload traz CPF/CNPJ, telefone, e-mail e endereço, e a saída desse papel vai para o log do Actions, regra da 0078). Worker e portal:
  nada. Fora do sync (`db/src/excecoes.ts`).
- **Drizzle:** `clienteFilaErp` em `modules/integracao/db/nuvem.ts`.
- **Fixture dois-tenants:** A com um pendente (cliente c3); B com um rejeitado.
- **Volta:** `0096_integracao_cliente_fila_erp.down.sql` apaga a tabela (os aprovados ainda não vinculados precisam ser
  reenfileirados depois de um novo up). Teste: `db/testes/cliente-fila-erp.db.test.ts`.
- **Depois da 0097 (v1.0.28):** `aprovado_em` virou `recebido_em` (ver "0097" abaixo).

## 0097 — `recebido_em` na fila do cliente (`0097_core_cliente_pre_cadastro_erp`; v1.0.28, RN-INT-22)
Na v1.0.28 ninguém aprova o pré-cadastro no FDV: o Hub recebe o cliente pelo evento `core.cliente.pre_cadastrado@1` assim que o
Core o recebe (detalhes de `core.cliente` no [core.md](core.md), "0097"). Em `integracao.cliente_fila_erp`, a coluna
`aprovado_em` vira **`recebido_em`** (timestamptz not null: quando o Core recebeu o pré-cadastro; ordem do poll). O índice
`cliente_fila_erp_poll_ix` fica com o mesmo nome e passa a `(tenant_id, recebido_em) where estado in ('pendente', 'enviado') and
deleted_at is null`; o SELECT por coluna do `macuxi_leitura` acompanha o rename. Poll: `... order by recebido_em limit N for update
skip locked`. Drizzle: `clienteFilaErp.recebido_em`. Volta: o down da 0097 renomeia de volta para `aprovado_em`. Teste:
`db/testes/cliente-pre-cadastro-erp.db.test.ts` (o `cliente-fila-erp.db.test.ts` confere o estado atual com `recebido_em`).

## 0098 — revisão, hash e erros na fila do cliente (`0098_core_integracao_pre_cadastro_revisao`; v1.0.30, ADR 0069, RN-INT-22)
A correção do pré-cadastro recusado é uma revisão nova do mesmo cliente (detalhes de `core.cliente` e da
`core.cliente_pre_cadastro_tentativa` no [core.md](core.md), "0098") e **reabre a mesma linha** de `integracao.cliente_fila_erp`
(`rejeitado → pendente`, revisão nova, `tentativas = 0`; `recebido_em` fica o do primeiro recebimento; `vinculado` nunca reabre).

| Coluna | Tipo | Regra |
|---|---|---|
| `revisao` | integer not null default 1 | revisão do pré-cadastro na linha (`cliente_fila_erp_revisao_valida`: ≥ 1); as linhas de antes da 0098 ficam com 1. SELECT do `macuxi_leitura` |
| `hash` | text null | `sha256` hex do canônico da revisão (`^[0-9a-f]{64}$`, `cliente_fila_erp_hash_formato`); nulo nas linhas de antes da 0098. Sem `macuxi_leitura`; nunca em log |
| `erros` | jsonb null | erros por campo da rejeição (`[{campo, codigo, mensagem}]`, array com até 50, `cliente_fila_erp_erros_lista`), só com `estado = 'rejeitado'` (`cliente_fila_erp_erros_estado`; reabrir exige limpar). Sem `macuxi_leitura`; nunca em log |

Índice do poll sem mudança. Drizzle: `clienteFilaErp.revisao`, `hash` e `erros`. Volta: o down da 0098 apaga as 3 colunas (com os
CHECKs e o grant). Teste: `db/testes/cliente-pre-cadastro-revisao.db.test.ts`.

## 0104 — quantidade fracionária no item descartado (`0104_quantidade_fracionaria`; ADR 0076)
`integracao.pedido_retorno_erro.quantidade`: int → **numeric(14,4)**; `pedido_retorno_erro_numeros_validos` troca
`quantidade >= 1` por **`quantidade > 0`** (0,5 KG descartado é válido). Driver `pg`: chega como string; o Drizzle
(`pedidoRetornoErro.quantidade`) usa `mode: 'number'`. Volta: o down da 0104 só sem fração gravada (`P0001`) e volta o `>= 1`.
Teste: `db/testes/quantidade-fracionaria.db.test.ts`.

## Kit do Conector — quantidade fracionária (ADR 0076; Conector 1.6.0)
Sem migração no Postgres. `db/conector/views-modelo.sql`: regra 9 (quantidade e fator em `DECIMAL(13,4)`, Oracle
`NUMBER(13,4)`, nunca `FLOAT`/`REAL`); `vw_macuxi_produto_unidade.fator` e `vw_macuxi_pedido_nota_item.quantidade` com
`CAST(... AS DECIMAL(13,4))`. `db/conector/entrada-pedido-modelo.sql`: `dbo.macuxi_pedido_entrada_item.quantidade`
`DECIMAL(14,3)` → **`DECIMAL(13,4)`**; colunas novas, NULAS, `fator DECIMAL(13,4)`, `quantidade_venda DECIMAL(13,4)` e
`unidade VARCHAR(6)`, e os parâmetros `@fator`, `@quantidade_venda`, `@unidade` (padrão `NULL`: o EXEC do Conector 1.5.x
continua válido) em `dbo.sp_macuxi_pedido_item_inserir`. Volta: no ERP que já tem a tabela, `ALTER TABLE ... ALTER COLUMN
quantidade DECIMAL(14,3)` só sem fração de 4ª casa gravada, e `DROP COLUMN` das 3 novas. Testes:
`db/testes/entrada-pedido-modelo.test.ts` e `db/testes/views-modelo-conector.test.ts`.

## 0114 — chave de API guardada criptografada (`0114_integracao_credencial_chave_cifrada`; T-0212, ADR 0080, RN-INT-23)
Aditiva em `integracao.credencial`: 3 colunas nulas, sem default nem backfill. A cifra é feita **só na API** (AES-256-GCM,
`node:crypto`; AAD `integracao.credencial|<tenant_id>|<credencial_id>`; segredo `MACUXI_HUB_CHAVE_CIFRA`, nunca no banco, no
SQL nem no backup). O `hash_chave` segue o único caminho da autenticação; `autenticar_chave` não devolve a cifra.

| Coluna | Tipo | Regra |
|---|---|---|
| chave_cifrada | bytea | texto cifrado com a tag de 16 bytes no fim; 17 a 1024 bytes |
| chave_nonce | bytea | nonce de 12 bytes, um por registro |
| versao_cifra | smallint | versão do segredo que cifrou (≥ 1); rotação: a versão antiga sai do servidor quando nenhuma linha a usa |

- **`credencial_cifra_tudo_ou_nada`**: as três nulas ou as três preenchidas. Nulas = linha anterior à v1.0.44 ou gerada sem
  o segredo no servidor (decisão do gerente na T-0212): a chave não é copiável ("Gere uma vez para poder copiar depois").
- **`credencial_cifra_formato`**: `octet_length(chave_nonce) = 12`, `versao_cifra >= 1`, `octet_length(chave_cifrada)` entre 17 e 1024.
- **Gatilho `credencial_apagar_cifra`** (`before insert or update`, função `integracao.credencial_apagar_cifra()`, sem
  `security definer`, `revoke all from public`): com `revogada_em` ou `deleted_at` preenchido, as três voltam a nulo, e uma
  credencial revogada não ganha cifra de novo. A troca para `anterior` (rotação) não apaga.
- **Grants e RLS**: os do `macuxi_app` na tabela cobrem as colunas; `isolamento_tenant` (0010) vale (B não lê nem grava a cifra de
  A). `macuxi_leitura` (0078, regra 8): `chave_cifrada` e `chave_nonce` fora do SELECT por coluna; recebe só `versao_cifra`.
  `macuxi_worker` e `macuxi_portal` sem SELECT.
- **Auditoria**: cada cópia grava `conector.chave_copiar` em `plataforma.auditoria` pela API (`tx.auditar`), nunca o valor;
  sem tabela nova.
- **Volume**: 1 a 2 linhas vivas por Conector; a consulta da cópia vai pela `credencial_papel_uk` (tenant, conector, papel).
- **Volta**: `0114_..._down.sql` tira gatilho, função, CHECKs e colunas (as cifras se perdem; nenhuma chave fica copiável; a
  autenticação não muda). Antes, volte o código da API que lê ou grava as colunas (senão 42703).

Teste: `db/testes/credencial-chave-cifrada.db.test.ts` (CHECKs, gatilho, RLS de dois tenants, papéis, up/down).
