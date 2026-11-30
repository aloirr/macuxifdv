# T-0210 — Vendas do mês pelo tipo da meta: revisão final do engenheiro-software (parte 1)

> 2026-11-30 · engenheiro-software · contra RN-CORE-20/21, o CLAUDE.md (regras 1 a 6) e `origin/main` 40f57523.
> Legenda: 🔴 bloqueia · 🟡 corrigir · 🟢 ok/sugestão. Parte 2 (Gestor, `nuvem/v1044-modulo-gestor-vendas-mes`) vem depois;
> a seção "Antecipação para a parte 2" só registra o que já se vê dela.
> Registro em `docs/desenho/` (caminho do engenheiro-software; `docs/revisoes/` é do gerente-projetos).

## Branches revisados

| Branch | SHA | Dono | Resultado |
|---|---|---|---|
| `nuvem/v1044-modulo-core-vendas-mes` | 29e70915 | modulo-core | sem 🔴 · 1 🟡 · 4 🟢 |
| `agente/t0210-modulo-vendedor-devolucao` (PR #891) | a5423dcd3 | modulo-vendedor | sem 🔴 · sem 🟡 · 1 🟢 |
| `agente/t0210-engenheiro-apps-cartao` (PR #892) | d103a21b8 | engenheiro-apps | sem 🔴 · 1 🟡 |

## Integração local (sem push)

`origin/main` + os 3 branches (merge em octopus, branch local descartável): **nenhum conflito**.
Typecheck com o script do pacote: `@macuxi/core` (api, web e mobile), `@macuxi/vendedor` e `@macuxi/gestor` (o do `main`)
verdes. Testes: `modules/core` domain 1535/1535; `apps/mobile` `src/lib/inicio.test.ts` 23/23. Os `*.db.test.ts` ficam com os
donos e o testes. A ordem de merge entre Core e Vendedor é livre: o Core tira os campos desconhecidos da saída da consulta
(`z.object` sem `.strict()`), e a linha de devolução sem a marca continua certa (valor 0, `devolvido_cents` abate).

## Decisões pedidas

**(a) Contratos aditivos, sem nova versão nem ADR — aprovado.**
- `core.meta.definida@1` ganhou `tipo` opcional (`modules/core/contracts/eventos.ts:86`). Os consumidores são o próprio Core
  (`api/consumidores-sistema.ts`) e o Gestor (`tolerante(...)`); ausente = `pedido`. Aditivo.
- `vendedor.pedidos_da_meta@1` ganhou `devolucao_avulsa: true` opcional (`modules/vendedor/contracts/pedidos-da-meta.ts:39`).
  Consulta só entre servidores; aditivo.
- `BaseApuracaoSchema` ganhou `misto` (`modules/core/contracts/meta.ts:51`). Quem valida esse enum: `GET /v1/core/indicadores`
  e `GET /v1/core/metas/painel`, lidos só pelo BKO (`modules/core/web/.../indicadores-page.tsx:30`, `metas-page.tsx:45`). Nenhuma
  tela do Campo ou da Gestão chama essas rotas (`grep` em `modules/*/app` e `apps/mobile`: zero). O BKO sai no mesmo deploy da
  API, então nenhum cliente antigo instalado recebe `misto` por estas rotas. **Sem 🔴 na parte 1.** Sobre a parte 2, veja abaixo.

**(b) Funções puras em `contracts` — aprovado, sem ADR.** A regra 2 pede a regra no domain com teste; a regra 1 só deixa outro
módulo importar `contracts`. Uma regra que o Core e o Gestor precisam aplicar igual tem de estar em `contracts`, ou seria
copiada. O projeto já faz assim: `necessidadeDiaria` (`modules/core/contracts/necessidade-diaria.ts`) e `tipoDoToken`
(ADR 0053). As condições: função pequena, pura, sem I/O e sem dependência além de `zod`/`@macuxi/comum`; teste com o RN no
domain do dono (`domain/apuracao.test.ts`, `domain/metas.test.ts`); o domain importa do contrato e não guarda cópia. As três
(`baseDoTipoDaMeta`, `baseDoPainel`, `liquidoFaturado`) cumprem. `packages/*` não serve: é regra do Core, e o pacote comum não
pode saber de RN de módulo.

## Core — `nuvem/v1044-modulo-core-vendas-mes` @ 29e70915 (modulo-core)

- 🟢 Fronteiras: o Core não lê `vendedor.*` (pega as vendas pela consulta `vendedor.pedidos_da_meta@1`) e parou de ler
  `plataforma.parametro` para a base. O domain importa só `../contracts/meta`.
- 🟢 Tenant: as consultas a `core.meta` filtram `periodo` e `deleted_at` (`api/metas.ts:150`, `:222`, `:352`) e rodam na
  transação do tenant.
- 🟢 Remoções (`baseDeApuracao`, `PedidoApuravel`, `realizadoDaMeta`, `BaseApuracao` do domain, `tipoDaMeta`): `grep` no branch e
  no Gestor da parte 2 não acha uso em código. O Gestor do `main` passa no typecheck com o Core novo.
- 🟢 Offline (critério "mesmos números"): no Início, a API manda `core.inicio@1` com os valores já limitados
  (`domain/apuracao.ts:201`), e `app/lib/inicio-local.ts` reaplica `metaDoDia` sobre essa cópia, com o mesmo resultado.
  Na aba Metas, `app/lib/metas-local.ts` usa o `indicador_diario` e a API usa a consulta do Vendedor. Essa diferença já existia
  no `main` e o lote não a aumenta; o read-model diário não leva venda, só positivação (`api/indicador-diario.ts:25`).
- 🟡 `docs/modulos/core/metas.md:4` ainda lista `realizadoDaMeta`, que saiu do domain. Tirar da lista. (modulo-core)
- 🟢 Há dois cortes em zero no Core: `realizadoPartido` (`domain/apuracao.ts:201`) e `metaDoDia`
  (`domain/meta-do-dia.ts:62`). O segundo não muda o número, porque a entrada já vem limitada da API ou da cópia. Se ficar,
  escrever sem a IIFE, que é difícil de ler. Para o corretor-redundancias.
- 🟢 `TipoMeta` tem duas definições: `contracts/meta.ts:5` e `domain/apuracao.ts:15`. O domain pode importar a do contrato.
- 🟢 A cópia do schema da consulta em `api/performance.ts:54` não traz `devolucao_avulsa`; o `z.object` ignora o campo, então
  está certo. Em `agregarFatos`, um intervalo menor que o mês (dia ou semana) com mais devolução que venda dá 0 e não negativo, e a
  soma dos dias pode passar o mês. Registrar em `docs/modulos/core/` se for de propósito.

## Vendedor — `agente/t0210-modulo-vendedor-devolucao` @ a5423dcd3 (modulo-vendedor, PR #891)

- 🟢 RLS e tenant: `vendedor.pedido_devolucao` tem RLS `force` com `isolamento_tenant` (migração 0050). O join é por
  `(tenant_id, pedido_id)` e filtra `deleted_at` nos dois lados. Pedido cancelado não debita devolução (`p.status <> 'cancelled'`),
  porque o cancelamento já abate o valor. Escopo de vendedor/promotor igual ao da parte de faturamento.
- 🟢 Fronteira: só lê `vendedor.*`, e o contrato é o do próprio módulo.
- 🟢 Sugestão: a faixa por `emitida_em` (`api/consulta-pedidos-da-meta.ts:84-90`) não tem índice
  (`pedido_devolucao_pedido_ix` é `(tenant_id, pedido_id)`). Com o volume de hoje não pesa. Se pesar, pedir ao banco-dados
  `(tenant_id, emitida_em)`.

## Apps — `agente/t0210-engenheiro-apps-cartao` @ d103a21b8 (engenheiro-apps, PR #892)

- 🟡 `apps/mobile/src/lib/inicio.ts:86` e `:136` cortam em zero valores que o contrato já proíbe: `core.inicio@1` tem
  `realizado_ate_ontem`, `realizado_hoje` e `mes_pct` como `Inteiro` ≥ 0 (`modules/core/contracts/inicio.ts:11`, `:42-43`, `:156`),
  e o Core agora garante isso (`limitarRealizadoPartido`). Os testes `inicio.test.ts:88-100` montam `realizado_hoje: -1500` e
  `-3000` e `mes_pct: -2000`, que nem o parse do contrato aceita. É uma terceira defesa para um caso que não chega ao app.
  Tirar as duas guardas e os dois testes, ou trocar os testes por um caso válido (devolução já descontada pelo Core: `ate_ontem` 4500,
  `hoje` 0 → "R$ 45"). Decisão final do corretor-redundancias.

## Antecipação para a parte 2 (Gestor, d337f87dc), sem parecer final

- 🔴 provável: `modules/gestor/contracts/ranking.ts` passa `RankingEquipe.base_apuracao` a aceitar `misto`, e
  `RankingEquipe` é `.strict()` e lido com `.parse` pelo app Gestão (`modules/gestor/app/state/use-gestor.ts:138`). Um Gestão já
  instalado com o schema antigo (`aprovado|faturado`) dá erro de parse na tela inteira de Ranking quando a equipe mistura pedido e
  faturamento. Saídas: (1) a API omite `base_apuracao` quando é `misto` (o campo já é opcional; o app antigo só esconde o rótulo)
  e manda o `misto` num campo novo opcional; ou (2) `RankingEquipe@2` com ADR. Isso fecha a resposta à pergunta (a) da tarefa:
  o `misto` do Core não quebra cliente antigo, mas o do Gestor quebra.
- 🟡 provável: o Gestor cria `baseDoTipoDaMeta` próprio (`modules/gestor/domain/apuracao.ts:100`) e `BASE_DAS_VENDAS_ROTULO`
  (`contracts/ranking.ts`) em vez de importar `baseDoTipoDaMeta`, `baseDoPainel` e `BASE_APURACAO_ROTULO` de
  `@macuxi/core/contracts`. O doc do Core (`docs/modulos/core/metas.md`) diz que "o Gestor importa". Ou o Gestor importa, ou o
  Core não exporta.

## Pendências por dono

| Dono | Item |
|---|---|
| modulo-core | 🟡 `docs/modulos/core/metas.md:4` (`realizadoDaMeta`) |
| engenheiro-apps | 🟡 `apps/mobile/src/lib/inicio.ts:86,136` + `inicio.test.ts:88-100` (entradas fora do contrato) |
| modulo-gestor | 🔴 `api/rotas.ts:133,152` (POST dispensar com `licenca: 'tenant'`) · 🔴 `domain/ranking-base-compat.test.ts:2-3,43` (fronteiras) · 🟡 `api/rotas.ts:120-127` (janela pelo `?data=`) · 🟡 `docs/modulos/gestor/regras.md:51` (ranking diário) |
| modulo-core | 🟡 republicar `core.meta.definida@1` com `tipo` das metas de faturamento vigentes (ver parte 2) |

## Parte 2 — Gestor: `nuvem/v1044-modulo-gestor-vendas-mes` @ ca334b82b (modulo-gestor)

Diff olhado: `origin/nuvem/v1044-modulo-core-vendas-mes...ca334b82b -- modules/gestor docs/modulos/gestor`. Na sessão, com o
checkout do SHA: `modules/gestor` vitest 582 verdes (7 pulados, sem banco), `typecheck` 0, `eslint` 0 erros; `pnpm fronteiras`
com **2 erros** (abaixo).

### Achados

- 🔴 `modules/gestor/api/rotas.ts:152` chama `faturamentosDasMetas` em todo `carregarContexto`, inclusive no
  `POST /v1/gestor/alertas/:id/dispensar` (`rotas.ts:343-351`, via `comGestor`). A consulta vai com `{ licenca: 'tenant' }`
  (`rotas.ts:133`), e em escrita a API só aceita isso para consulta `configuracaoDoTenant` (`apps/api/src/outbox.ts:220-222`,
  ADR 0025 §4.1); `vendedor.pedidos_da_meta@1` não é. O `Error` não é `ConsultaIndisponivel`, sai pelo `throw e`
  (`rotas.ts:137`) e vira **500 ao dispensar alerta** sempre que alguém da equipe tem meta de faturamento no mês ou nos 2
  anteriores. Os testes passam porque o falso de `tx` não confere a regra. Correção: buscar as notas só nas rotas que mostram
  vendas (equipe, ficha, ranking), por exemplo `carregarContexto(..., { faturamentos: true })`, e um teste de rota POST com meta de
  faturamento no escopo. Isso também tira a consulta de fila, alertas, trajeto e pedido em nome (hoje até 3 consultas a mais por
  requisição).
- 🔴 `modules/gestor/domain/ranking-base-compat.test.ts:2-3` importa `node:fs` e `node:path` dentro de `domain/`: `pnpm fronteiras`
  sai com `domain-usa-modulo-do-node` (2 erros) e o `pnpm lint` do CI cai. O terceiro caso (`:39-44`, `readFileSync` das telas) sai do
  `domain` (para `app/` ou `web/`, onde já há teste de tela) ou é trocado por uma função pura de rótulo testada no domain.
- 🟡 Metas gravadas antes de T-0210: o Core já guardava `tipo` (`modules/core/contracts/meta.ts`, `PutMetaSchema` no `main`), mas o
  `core.meta.definida@1` só passa a levá-lo agora. Toda meta de faturamento definida antes do deploy fica no read-model do Gestor sem
  `tipo` e conta como pedido (`domain/apuracao.ts:96-97` devolve `null`, `projecao.ts:326` só vale para evento novo), enquanto o
  Início e as Metas do Core já a apuram por faturamento: números diferentes para a mesma pessoa no mesmo mês até alguém salvar a meta
  de novo. Também erra o rótulo: pedido antigo (`null`, fora da lista) + faturamento novo dá "faturado" em vez de "misto". Pedido ao
  **modulo-core**: republicar `core.meta.definida@1` (com `tipo`, `valor_anterior` = `valor`) das metas `venda_cents` de
  faturamento do mês corrente e dos 2 anteriores, uma vez, no deploy da v1.0.44 (a projeção é idempotente por `evento_id` e por
  versão). Sem isso, a regra "sem tipo = pedido" de `regras.md:50` só é verdade para tenants sem meta de faturamento.
- 🟡 `modules/gestor/api/rotas.ts:120-127`: a janela das notas é o mês de `ctx.agora()` e os 2 anteriores, mas painel, ficha e
  ranking aceitam `?data=` livre (`dataDoUsuario`). Com `data` de 3 meses atrás ou mais, a meta de faturamento apura **R$ 0** sem
  aviso. Montar a janela a partir do mês de `data` (e do mês anterior, para a semana que cruza o mês) ou recusar com 422 a data fora da
  janela.
- 🟡 `docs/modulos/gestor/regras.md:51` diz que só "as vendas do mês" seguem a meta, mas o ranking **diário e semanal** de Vendas e
  Ticket médio também segue (`domain/painel.ts:195`, sem `soAprovados`), com o rótulo "faturado". O código está coerente com o rótulo;
  falta o doc dizer "Ranking de Vendas e Ticket médio, em qualquer período, seguem a base da meta do mês de início do período".
- 🟢 `modules/gestor/contracts/ranking.ts:44` repete `z.enum(['aprovado', 'faturado'])`; é o `BaseApuracao` de
  `contracts/parametros.ts:7`, que continua exportado. Usar o mesmo para não haver duas listas.
- 🟢 Semana que cruza o mês usa o tipo da meta do mês de início (`painel.ts:195`, `ranking.ts:145`) para a semana inteira; aceitável,
  e fica coberto pela linha do doc acima.

### Pontos pedidos, conferidos

- **App Gestão instalado (🔴 da parte 1): resolvido.** `base_apuracao` voltou a `aprovado|faturado` opcional e some no `misto`
  (`domain/ranking.ts:149-152`); `base_vendas` só sai com `?base_vendas=1` (`api/rotas.ts:302-304`), e o app antigo não manda o
  parâmetro. `RankingQuery` aceita `base_vendas` opcional e o app antigo não manda nada a mais, então o `.strict()` da query também
  passa. O teste `ranking-base-compat.test.ts:23-31` valida a resposta contra o schema antigo (só precisa sair do `domain`, acima).
  Ordem de deploy: API antes do app novo (o app novo manda `base_vendas=1`, que a API antiga recusaria com 400); é a ordem normal.
- **Cache offline do ranking (`app/state/use-gestor.ts:135-148`): válido.** O guardado não passa de novo por `parse`; o dado antigo
  só tem `base_apuracao` (`aprovado|faturado`) e a tela lê `base_vendas ?? base_apuracao`, com chave do `BASE_APURACAO_ROTULO` do
  Core, que cobre os dois. A chave do cache não muda.
- **Licença do Vendedor desligada:** `vendedor` está em `opcionais` do manifesto, a consulta em `usaConsultas`; com o Vendedor
  inativo no tenant ou não instalado vem `ConsultaIndisponivel`, que o `catch` trata (`rotas.ts:136`): notas vazias, sem 500 (nas
  rotas GET). O `break` só sai do lote do mês e cada mês tenta de novo; funciona, mas um `return []` deixa claro. A licença usada é a
  do tenant (`RN-CORE-27`), como o Core; o usuário, o escopo e a RLS são os da requisição.
- **Imports do Core e do Vendedor:** `BaseApuracaoSchema`, `BASE_APURACAO_ROTULO`, `baseDoPainel`, `liquidoFaturado` de
  `@macuxi/core/contracts` e `FaturamentoDaMetaSchema`/`CONSULTA_PEDIDOS_DA_META` de `../../vendedor/contracts`, só tipo no
  `domain`. Fronteira respeitada (fora os 2 erros do teste). O 🟡 da antecipação (rótulo e regra próprios) está resolvido: o Gestor
  importa do Core.
- **`tipo` da projeção:** `projecao.ts:326` grava `d.tipo ?? 'pedido'`; teste de banco `repositorio-postgres.db.test.ts:47-52`
  confere que o `tipo` sobrevive à gravação. Resta o 🟡 das metas antigas.
- **Decisão E1:** "Pedidos", positivados e desconto sempre por pedido aprovado (`painel.ts:180-194`); "Vendas do dia" com
  `soAprovados` (`painel.ts:415`); Ticket médio em faturamento = `liquidoFaturado ÷ notas com valor` (`apuracao.ts:106-109`). Confere.
- **`base_apuracao` fora de `ParametrosGestor`:** `parametrosDoTenant` filtra pelas chaves de `PARAMETROS_PADRAO`
  (`domain/parametros.ts:27`), então um valor gravado no tenant é ignorado, não recusado pelo `.strict()`. O Gestor não tem rota que
  grave esse parâmetro. Confere.
- **Multi-tenant e permissões:** a consulta roda na transação da rota (RLS do tenant); os `usuario_ids` são os membros do escopo
  (`carregarMembros`) filtrados por perfil vendedor; a implementação do Vendedor ainda reduz vendedor e promotor ao próprio id
  (`modules/vendedor/api/consulta-pedidos-da-meta.ts:46-47`). Promotor não está nos perfis do Gestor e nunca vê; vendedor, só o
  próprio. Nenhuma escrita nova de pedido (RN-PRO-01).

### #892 (engenheiro-apps)

Concordo que sai do lote: `liquidoFaturado` já corta em zero na origem (`modules/core/contracts/meta.ts:86-88`) e o contrato
`core.inicio@1` já proíbe negativo; a guarda do app era terceira defesa.

### Parecer da parte 2

**Bloqueia (🔴 2):** o 500 no `POST .../dispensar` e os 2 erros de fronteiras. Os 🟡 vão ao modulo-gestor e ao modulo-core; o das
metas antigas precisa de decisão do gerente antes do deploy (republicar ou aceitar a divergência até a meta ser salva de novo).

## Parte 3 — confirmação: Gestor @ a6f973afc, Core @ b3f744008

Junção local = head do Gestor (já contém o Core b3f744008 e o `main`). `pnpm fronteiras`: 0 erros, 20 avisos de ciclo, os mesmos
20 do `main`. Typecheck do gestor (api, web e mobile) e do core limpos. `api/rotas.test.ts` e `domain/ranking-base-compat.test.ts`:
34 de 34 verdes.

**Core @ b3f744008:** 🟡 do `metas.md:4` resolvido (cita `realizadoPorTipo` e as funções do contrato); 🟢 do `TipoMeta` resolvido
(`domain/apuracao.ts` reexporta o tipo de `contracts/meta.ts`). Sem 🔴, sem 🟡.

**Gestor @ a6f973afc:**
- Resolvidos: 🔴 do `POST .../dispensar` (sem consulta ao Vendedor; teste de rota 200 com meta de faturamento); 🔴 de fronteiras
  (teste do domain sem `node:fs`); `base_apuracao` = `BaseApuracaoSchema.exclude(['misto'])`; 🟡 do `regras.md` (ranking diário e
  semanal; limite de 3 meses com `?data=` antigo, aceito como regra documentada).
- 🔴 `modules/gestor/api/rotas.ts:336` (`GET /alertas`) chama `comGestor` sem `comNotas`. O `GET /alertas` é a única rota que
  reconcilia e **grava** alertas (`alertasAtualizados`, `rotas.ts:209`), e a regra `ritmo_abaixo_meta` (ligada por padrão,
  `domain/alertas.ts:29`) usa `painelDoMes(...).ritmo_pct` (`alertas.ts:212`), que para meta de faturamento lê
  `faturamentos_da_meta` (`painel.ts:196`). Sem as notas, todo vendedor com meta de faturamento vira "0% do ritmo esperado" a partir
  do 3º dia útil, e o alerta é aberto e persistido. Na parte 2 isso funcionava (todas as rotas carregavam as notas). Correção: passar
  `true` no `GET /alertas` (é GET, a consulta é aceita) e um teste de rota: meta de faturamento com nota que cobre o ritmo não abre
  `ritmo_abaixo_meta`. O `POST .../dispensar` não reconcilia (só lê o alerta gravado), então continua sem notas. (modulo-gestor)
- 🟡 Lacuna do teste removido: a leitura `base_vendas ?? base_apuracao` está duplicada, sem teste, em
  `app/screens/ranking-screen.tsx:41` e `web/pages/ranking-page.tsx:28`. Trocar por uma função pura (ex.: `baseDoRanking(r)` em
  `modules/gestor/contracts/ranking.ts`, ao lado do schema) usada pelas duas telas, com teste: `base_vendas` presente (inclui
  `misto`), só `base_apuracao` (resposta antiga) e nenhum dos dois. Não segura o PR se o gerente aceitar no lote seguinte. (modulo-gestor)

**Pendência registrada (não segura o PR):** metas de faturamento gravadas antes do deploy chegam ao Gestor sem `tipo` até o Core
republicar `core.meta.definida@1`; decisão do Alexandre antes do deploy.

### Parecer da parte 3

| Branch | SHA | Situação |
|---|---|---|
| `nuvem/v1044-modulo-core-vendas-mes` | b3f744008 | sem 🔴 · sem 🟡 |
| `nuvem/v1044-modulo-gestor-vendas-mes` | a6f973afc | 🔴 1 (`GET /alertas` sem notas: falso `ritmo_abaixo_meta`) · 🟡 1 (função pura do rótulo da base) |

## Parte 4 — confirmação final: Gestor @ abe84fe49, Core @ 4880b2ed3, Vendedor @ a5423dcd3

Junção local (nunca enviada) = Gestor abe84fe49 (já contém o Core 4880b2ed3) + Vendedor a5423dcd3. `pnpm fronteiras`: 0 erros e
20 avisos de ciclo, que já estavam no `main` (os imports dos arquivos dos ciclos não mudaram). Typecheck do gestor limpo;
`contracts/index.test.ts` e `api/rotas.test.ts`: 57 de 57 verdes.

- **🔴 da parte 3 resolvido** (commit 0b3085e4e): o `GET /alertas` chama `comGestor(..., true)` (`modules/gestor/api/rotas.ts:340`).
  O teste de rota "GET /alertas apura as notas" confirma que um membro com meta de faturamento e notas suficientes não abre
  `ritmo_abaixo_meta`.
- **Pergunta do gerente (`licenca: 'tenant'` em GET que grava alertas): confirmo, está correto.** `apps/api/src/app.ts:583` define
  `escrita` pelo método HTTP (diferente de GET e HEAD), e o `transacaoTenant` (`app.ts:608`) só limita a `configuracaoDoTenant` em
  escrita. A consulta `vendedor.pedidos_da_meta@1` só lê, e o contrato de consulta (`packages/platform-sdk/src/api.ts:307`) proíbe
  escrita e evento nela. O que o `GET /alertas` grava são os alertas do próprio Gestor (`rotas.ts:209`, `alertasAtualizados`), e
  isso já acontecia antes da T-0210. Com isso, a ADR 0025 é respeitada e o código não muda.
- **🟡 da parte 3 resolvido:** `baseDoRanking(r)` em `modules/gestor/contracts/ranking.ts:53`, usada em
  `app/screens/ranking-screen.tsx:41` e `web/pages/ranking-page.tsx:28`. O teste em `contracts/index.test.ts` cobre `base_vendas`,
  só `base_apuracao` e nenhum dos dois.
- **Core @ 4880b2ed3:** só muda `metas.md`, para tirar a repetição (RD-3811). Sem achado.
- **Pendência que não segura o PR (igual à da parte 3):** as metas de faturamento gravadas antes do deploy chegam sem `tipo` até
  o Core republicar `core.meta.definida@1`. O Alexandre decide antes do deploy.

### Parecer final

| Branch | SHA | Situação |
|---|---|---|
| `nuvem/v1044-modulo-core-vendas-mes` | 4880b2ed3 | sem 🔴 · sem 🟡 |
| `nuvem/v1044-modulo-gestor-vendas-mes` | abe84fe49 | sem 🔴 · sem 🟡 |
| `agente/t0210-modulo-vendedor-devolucao` (#891) | a5423dcd3 | sem 🔴 · sem 🟡 |
| #892 (engenheiro-apps) | — | fora do lote |

## Parte 5 — PRs de doc e teste

Regra de 30/11 (economia): PR só de documento ou teste passa só pela revisão do engenheiro. Diffs contra `origin/main` 40f57523e.

| Branch | SHA | Arquivos | Situação |
|---|---|---|---|
| `nuvem/v1044-testes-vendas-mes` | f704c9a49 | `tests/integracao/demo/vendas-mes-rn-t0210.test.ts`, `docs/testes/T-0210.md` | sem 🔴 · sem 🟡 |
| `nuvem/v1044-designer-ux-vendas-mes` | 8e68c196d | `docs/design/vendas-mes-v1044.md`, `gerar.mjs` e 12 PNGs | sem 🔴 · sem 🟡 |
| `nuvem/v1044-design-de-marca-vendas-mes` | df4964129 | `docs/marca/pareceres/2026-11-30-v1044-vendas-mes.md` | sem 🔴 · sem 🟡 |
| `nuvem/v1044-corretor-redundancias-vendas-mes` | 3661c7405 | relatório, `catalogo.md` e diário | sem 🔴 · 🟡 1 (conflito e números repetidos com a entrada) |

- **Testes:** os imports existem no `main` (`@macuxi/gestor/contracts`, `apps/api/src/banco` e `despachante`, apoio `tests/integracao/apoio`), então o `typecheck:tests` do CI do PR não depende do lote. A execução sim: o teste chama a API com `base_vendas=1` e usa o `tipo` da meta (Core 4880b2ed3, Gestor abe84fe49 e Vendedor a5423dcd3). Hoje o CI do PR não roda a suíte, mas o `producao-liberar` roda. Por isso o PR entra **por último**, depois dos 3. O SQL direto em `vendedor.*` e `core.*` vem do oráculo do teste de integração, fora de `modules/`, e não fere a regra de fronteiras.
- **Designer-ux:** `gerar.mjs` usa `playwright` pelo `createRequire`, como as simulações anteriores em `docs/design/`, e não entra no grafo do turbo. O merge `e3d26c260` não tem o trailer, mas o squash resolve. 🟢
- **Design-de-marca:** o parecer cita designer-ux 98617904 e gestor d337f87dc. Depois deles, o 8e68c196d só apaga 1 linha de doc, e o gestor abe84fe49 só troca a leitura do rótulo por `baseDoRanking`, sem mudar cor nem layout. O parecer continua valendo. 🟢
- 🟡 **Corretor:** `nuvem/v1044-corretor-redundancias-vendas-mes` e `nuvem/v1044-corretor-redundancias-entrada` (21cc24aa4) entram em conflito em `docs/qualidade/redundancias/catalogo.md` e `.coord/diario/corretor-redundancias.md`, porque os dois acrescentam linhas no mesmo ponto. Os dois também usam **RD-3804 a RD-3815 para achados diferentes**. Pela regra da numeração do catálogo ("o número dado a dois achados diferentes ganha sufixo; `a` = o primeiro a entrar no `main`"), a entrada entra primeiro. Depois o corretor faz o merge do `main` no branch da vendas-mes, junta as duas listas e marca os RD-3804 a RD-3815 da vendas-mes com o sufixo `b` no catálogo e no relatório. Sem renumerar: o `docs/testes/T-0210.md` e os commits já citam o RD-3813. (corretor-redundancias)
- 🟡 **Lote (processo, não é da revisão técnica):** a rodada 3 do corretor deixou **não liberados** o core b3f744008, o gestor a6f973afc e o testes 0ad309769. Os heads finais (core 4880b2ed3, gestor abe84fe49, testes f704c9a49) dizem que corrigem o RD-3809 a RD-3811 e o RD-3813, mas ainda não têm parecer do corretor. Pela definição de pronto, o merge espera a rodada 4 do corretor. (gerente-projetos)

### Ordem de merge recomendada (lote T-0210)

1. `agente/t0210-modulo-vendedor-devolucao` (#891) @ a5423dcd3: contrato aditivo de `vendedor.pedidos_da_meta@1` (`devolucao_avulsa`).
2. `nuvem/v1044-modulo-core-vendas-mes` @ 4880b2ed3: `tipo` em `core.meta.definida@1` e funções de `core/contracts/meta.ts`.
3. `nuvem/v1044-modulo-gestor-vendas-mes` @ abe84fe49: já contém o Core. Se o `main` andou, faz o merge do `main` antes, sem rebase.
4. `nuvem/v1044-designer-ux-vendas-mes` @ 8e68c196d e `nuvem/v1044-design-de-marca-vendas-mes` @ df4964129: só doc, independentes entre si.
5. `nuvem/v1044-corretor-redundancias-entrada` @ 21cc24aa4 (lote da entrada), depois `nuvem/v1044-corretor-redundancias-vendas-mes`, com o conflito resolvido e o sufixo `b` (novo SHA).
6. `nuvem/v1044-engenheiro-software-vendas-mes` (este parecer).
7. `nuvem/v1044-testes-vendas-mes` @ f704c9a49: **por último**. Rodar de novo o `vendas-mes-rn-t0210.test.ts` no `main` com 1 a 3 (20/20) antes de pedir o merge.

O #892 (engenheiro-apps) fica fora do lote.
