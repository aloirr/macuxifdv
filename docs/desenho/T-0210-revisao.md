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
| modulo-gestor | parte 2: ver a antecipação (🔴 do `misto` no app Gestão instalado) |
