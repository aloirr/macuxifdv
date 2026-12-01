# T-0217 — Revisão final do engenheiro-software (sino de notificações do BKO)

> 2026-11-30, ~16h55 (Manaus) · engenheiro-software · uma rodada (decisão do Alexandre: só 🔴 segura o merge; 🟡 e 🟢 vão
> ao lote do fim do dia). Base: `origin/main` @ b9e3e60c (v1.0.44 já no `main`, PR #918).

## Heads revisados
| # | Branch | Head | Dono | Conteúdo |
|---|---|---|---|---|
| 1 | `nuvem/T-0217-engenheiro-software-desenho` | fe484db2 | engenheiro-software (revisão como par) | desenho, ADR 0084, `packages/platform-sdk/src/comunicado.ts` |
| 2 | `nuvem/T-0217-banco-dados-migracao` | 185424fc | banco-dados | 0115, RLS, 4 `sa_*`, fixture, `funcoes-sa.ts` |
| 3 | `nuvem/T-0217-modulo-core-rotas` | f750e9b1 | modulo-core | rotas `/v1/core/notificacoes/bko`, domain, testes |
| 4 | `nuvem/T-0217-engenheiro-software-portal` | 892c4071 | engenheiro-software | `apps/api/src/comunicados.ts` (portal) |
| 5 | `nuvem/T-0217-designer-ux-kit-sino` | 7bcbc2f5 | designer-ux | `BotaoSino`, `PainelNotificacoes`, `foco.ts` |
| 6 | `nuvem/T-0217-engenheiro-apps-web` | 31a42222 | engenheiro-apps | sino no cabeçalho, "Ver todas", Portal › Comunicados |
| — | `nuvem/T-0217-gerente-projetos-tarefa` | 327b9e61 | gerente-projetos | tarefa, quadro, RN-CORE-93 a 96 no doc 03 |

## Como conferi
Montei, num HEAD destacado da worktree (nada foi enviado), o `main` + 6 + 3 + 2 (com os conflitos resolvidos como descrito
abaixo, lista `sa_*` com 54) + tarefa, e rodei:
- `typecheck` (turbo) de `@macuxi/platform-sdk`, `@macuxi/ui`, `api`, `web`, `@macuxi/db` e `@macuxi/core`: 6/6 verdes;
- `lint` dos mesmos 6: 0 erros (só avisos que já existiam); `pnpm fronteiras`: nenhum aviso novo nos arquivos da T-0217;
  `node scripts/ci/grafo-turbo.mjs`: ok;
- testes sem banco: SDK `comunicado.test.ts` 7/7; kit `sino.test.ts` + `overlay.test.ts` 41/41; Core
  `notificacoes-bko.test.ts` + `domain/comunicados` 11/11; API `comunicados.test.ts` + `funcoes-sa.test.ts` 12/12; web (lib e
  componentes do sino, cabeçalho, menu e Portal › Comunicados) 57/57;
- testes de banco (Postgres 16.15 local da sessão, `db/scripts/pg-local.sh`, Node 24): `t0217-comunicado.db.test.ts` 15/15,
  `estatico.test.ts` 444/444, `empresa-zerar.db.test.ts` 25/25, Core `notificacoes-bko.db.test.ts` 8/8, API
  `portal.banco.test.ts` 6/6 (catálogo das `sa_*` contra a lista de 54).

## Veredito por branch
| # | Branch | Código | Para o merge |
|---|---|---|---|
| 1 | desenho | sem 🔴 | sem 🔴 (conflito só de append no diário e no README das ADRs) |
| 2 | migração | sem 🔴 | **🔴 M1** (juntar o `main` da v1.0.44: 5 conflitos e a lista `sa_*` de 54) |
| 3 | rotas | sem 🔴 | **🔴 M2** (o PR cai em "agente ambíguo") |
| 4 | portal | sem 🔴 | sem 🔴 (juntar o `main` depois do 1: conflito add/add nos arquivos do SDK, do mesmo dono) |
| 5 | kit | sem 🔴 | sem 🔴 (conflito de append em `packages/ui/src/web/index.ts`) |
| 6 | web | sem 🔴 | **🔴 M3** (o PR cai em "agente ambíguo" e leva a T-0216 junto) |
| — | tarefa | sem 🔴 | sem 🔴 (conflito em `docs/produto/03-regras-de-negocio.md`: manter a RN-CORE-82 e acrescentar a 93 a 96) |

Nenhum 🔴 de código. Os três 🔴 são condições de merge: o PR, do jeito que está, fica vermelho ou não junta.

## 🔴 Condições de merge
- **🔴 M1 — banco-dados — `nuvem/T-0217-banco-dados-migracao`.** O branch saiu de 9146fe7a, antes da v1.0.44. O merge do
  `origin/main` conflita em `db/testes/funcoes-sa.ts`, `db/testes/empresa-zerar.db.test.ts`, `db/testes/estatico.test.ts`,
  `docs/banco/core.md` e `docs/banco/plataforma.md`. Como resolver (simulado e verde, ver "Como conferi"):
  - `funcoes-sa.ts`: manter `FUNCOES_SA_0113` e `FUNCOES_SA_COMUNICADO`; `FUNCOES_SA_ATUAIS` termina em
    `...FUNCOES_SA_0113, ...FUNCOES_SA_COMUNICADO` e o comentário diz **54** (hoje diz 53 no branch e 50 no `main`);
  - `empresa-zerar.db.test.ts:30` importa os dois, e a linha 225 soma `FUNCOES_SA_0113.length + FUNCOES_SA_COMUNICADO.length`;
  - `estatico.test.ts`: importa `FUNCOES_SA_COMUNICADO` e acrescenta `...FUNCOES_SA_COMUNICADO.map(nome)` ao fim da lista
    `novas` do `main`, que já traz as funções da 0111 e da 0113;
  - os dois docs do banco: as duas seções.
  Depois, rodar de novo os `*.db.test.ts` e o `apps/api/test/portal.banco.test.ts` na sessão. Pronto quando o PR mostra só os
  11 arquivos do banco-dados e o resumo dos testes vai no corpo.
- **🔴 M2 — modulo-core — `nuvem/T-0217-modulo-core-rotas`.** O branch tem os commits 7d19b7e7 e 7a4f773e
  (`Agente: engenheiro-software`) além dos dele. Depois do squash do PR 1, esses SHAs não entram no `main`, e o intervalo
  `HEAD^1..HEAD^2` do PR continua com dois agentes. O resultado é "agente ambíguo" (`scripts/coord-lib.mjs:568`) e o CI fica
  vermelho. Correção (doc 07, "Branch e trailer"): branch novo sobre o `main` depois do merge do PR 1, com
  `git checkout <f750e9b1> -- modules/core docs/modulos/core/README.md`, um commit, e fechar o PR antigo. **Não** levar o
  `docs/backlog.md` que aparece no diff: é só a base antiga.
- **🔴 M3 — engenheiro-apps — `nuvem/T-0217-engenheiro-apps-web`.** O intervalo do PR tem commits de engenheiro-software,
  designer-ux, modulo-core e engenheiro-apps, o que dá "agente ambíguo". Ele leva também os dois commits da T-0216
  (2fabe7ec, 8e79c9ca) e uma versão antiga das rotas (4c0eb18c, sem o f750e9b1). Correção: depois dos PRs 1 a 5 e da T-0216 no
  `main`, branch novo sobre o `main` com `git checkout <31a42222> -- apps/web`, um commit, e fechar o antigo. Antes do push,
  rodar o typecheck e os testes do `web` contra o SDK e o kit já no `main` (os do HEAD simulado passaram).

## 🟡 Corrigir no lote do fim do dia
- **🟡 1 — engenheiro-software (eu).** O número da migração ficou 0119 depois da troca para 0115:
  - `docs/decisoes/0084-comunicados-do-time-macuxi-no-sino-do-bko.md:18`, `:48`, `:49`, `:52`;
  - `docs/decisoes/README.md:81` (linha da 0084);
  - `docs/desenho/T-0217.md:5`, `:34`, `:80`, `:81`, `:127`, `:136`, `:166`, `:171`;
  - `apps/api/src/comunicados.ts:2`, `:33`, `:80` e `apps/api/src/app.ts:253`, `:800` (branch do portal).
- **🟡 2 — modulo-core.** O número 0119 aparece no código de produção e no doc do módulo:
  - `modules/core/api/notificacoes-bko.ts:33`;
  - `docs/modulos/core/README.md:33`.
  Os mesmos números em `notificacoes-bko.db.test.ts:2` e `notificacoes-bko.test.ts:84` estão só em comentário e título de
  teste (exceção R-20261111-190159).
- **🟡 3 — banco-dados.** `db/migrations/0115_core_comunicado.down.sql:4` diz "0120+ desfeitas". Com a numeração nova, a
  condição é "0116+ desfeitas" (a T-0214 usa 0116 e 0117).

## 🟢 Sugestões
- **🟢 1 — modulo-core.** A regra "publicado antes da criação do usuário conta como lido" (RN-CORE-94) existe só no SQL
  (`LIDA` em `notificacoes-bko.ts`) e no teste de banco. Uma função pura no `domain` citando RN-CORE-94 deixaria a regra
  visível. Hoje o `domain` tem só a paginação.
- **🟢 2 — engenheiro-software (eu).** A ADR 0084 deve dizer que `publicado_em` pode vir com até 6 casas decimais. A rota do
  Core manda microssegundos (o cursor depende disso para não pular itens), e o portal manda milissegundos
  (`toISOString`). O `z.string().datetime()` aceita os dois. O ERP precisa aceitar os dois ao copiar o bloco.
- **🟢 3 — engenheiro-software (eu).** No `PATCH` e no `DELETE` do portal, o `idDaRota` roda antes do `exigirSuperAdmin`
  (`apps/api/src/comunicados.ts`, rotas `:id`). Quem não está autenticado e manda um id inválido recebe 400 em vez de 401.
  Nada vaza, mas a ordem fica melhor invertida.
- **🟢 4 — engenheiro-apps.** Um perfil personalizado sem `notificacao.ler` (ADR 0073) recebe 403 no sino. Hoje o sino
  mostra "falha" com "Tentar de novo". Esconder o sino sem a permissão evita um botão que nunca funciona.
- **🟢 5 — designer-ux.** O kit tem a própria `interface ItemNotificacao` (`packages/ui/src/web/notificacoes.ts`) com o
  mesmo nome do tipo do SDK. Isso é certo, porque o `packages/ui` não depende do SDK, mas um comentário apontando o
  `ItemNotificacaoSchema` como fonte evita divergência quando o contrato mudar.

## Pontos conferidos sem achado
- **Regra 1 (fronteiras).**
  - `modules/core` importa só `@macuxi/platform-sdk`, `zod` e o próprio `domain`.
  - O web importa o SDK e o kit.
  - O kit importa só `@macuxi/comum`.
  - O `pnpm fronteiras` não acusa nada novo.
- **Regra 5 (tabelas, RLS e tenant).**
  - As 2 tabelas têm as colunas padrão, `enable` + `force`, `isolamento_tenant`, `manutencao` e `leitura`.
  - O `macuxi_app` tem só `SELECT` em `core.comunicado` e `SELECT` + `INSERT` em `core.comunicado_leitura`.
  - A FK composta `(tenant_id, comunicado_id)` impede ler o comunicado de outra empresa.
  - A conferência pelo catálogo no fim da 0115 aborta com 42501 se algum grant sair do desenho.
  - As duas tabelas estão em `TABELAS_FORA_DO_SYNC`.
- **Regra 6 (licença e perfil).**
  - Painel: `RotaModulo` do Core (licença pela plataforma), `superficie: 'bko'`, `acao: 'notificacao.ler'`,
    `carteira: 'nao_se_aplica'`, sem `superAdmin`.
  - Portal: `exigirSuperAdmin`, e as `sa_*` repetem a checagem (28000 e 42501).
- **Segurança.**
  - Outra empresa, comunicado retirado e id inexistente dão o mesmo 404 `NOTIFICACAO_NAO_ENCONTRADA`: a RLS esconde, e o
    teste de banco cobre.
  - As `sa_*` usam `SECURITY DEFINER` com `pg_temp` por último e dão EXECUTE só ao portal; a interna
    `comunicado_portal_json` não dá EXECUTE a ninguém.
  - O link passa pelo SDK (`linkComunicadoValido`) e pelo CHECK do banco. O link externo abre com
    `window.open(..., 'noopener,noreferrer')`.
- **Contrato `notificacao@v1`.**
  - O item `{ id, tipo, titulo 1..80, texto 0..280 string nunca null, link '/...'|'https://'|null, publicado_em ISO UTC, lida }`
    e a página `{ itens, nao_lidas, proximo_cursor }` (`.strict()`) são iguais ao desenho §4 e à ADR 0084 §4, o texto
    combinado com a T-0153.
  - O repositório do ERP não é acessível desta sessão: a igualdade com a cópia do ERP é premissa (ver 🟢 2).
- **Idempotência.**
  - Publicar: o `publicacao_id` vem do portal web ou da API, há trava `pg_advisory_xact_lock` e o reenvio com o mesmo conteúdo
    devolve o gravado; com outro conteúdo, dá 409.
  - Ler e "marcar todas" usam `on conflict do nothing`, e a primeira hora vale.
  - Retirar é idempotente.
- **Logs sem dado pessoal.**
  - Portal: `publicacao_id`, `tipo`, `empresas` e nomes de campos.
  - A auditoria das `sa_*` não leva título, texto nem link.
  - O Core não registra nada.
- **Contagem `sa_*`.** São 49 até a 0103, 50 com a 0113 (v1.0.44) e **54** com a 0115. O `funcoes-sa.test.ts` da API e o
  `portal.banco.test.ts` passam com 54 no HEAD simulado.

## Ordem de merge
Premissas:
- merge por squash, como de costume;
- depois de cada merge, o PR seguinte junta o `origin/main` (merge, sem rebase) e espera o CI verde no novo head;
- a v1.0.44 já está no `main` (b9e3e60c).

1. **PR 1 — desenho** (`nuvem/T-0217-engenheiro-software-desenho`). Base do SDK. Conflitos só de append.
2. **PR 2 — migração** (`nuvem/T-0217-banco-dados-migracao`), depois do 🔴 M1. **A 0115 entra antes da T-0214** (0116 e
   0117), senão o `lerMigracoes` recusa o buraco.
3. **PR 3 — rotas do Core**: o branch novo do 🔴 M2, sobre o `main` com 1 e 2 (o teste de banco precisa da 0115).
4. **PR 4 — portal** (`nuvem/T-0217-engenheiro-software-portal`): juntar o `main` e ficar com a versão do `main` em
   `packages/platform-sdk/src/comunicado*.ts`, `docs/desenho/T-0217.md` e na ADR. As `sa_*` da 0115 já estarão no `main`.
5. **PR 5 — kit** (`nuvem/T-0217-designer-ux-kit-sino`). É independente de 1 a 4 e pode subir antes, mas precisa estar
   no `main` antes do 6.
6. **T-0216** (cabeçalho do BKO, engenheiro-apps). Fora da T-0217, mas tem de entrar antes do web.
7. **PR 6 — web**: o branch novo do 🔴 M3, por último.

A tarefa do gerente (`nuvem/T-0217-gerente-projetos-tarefa`) pode entrar a qualquer momento, de preferência antes do 1, para
o quadro e as RN-CORE-93 a 96 já estarem no `main` quando as rotas que as citam entrarem.

## Fora desta tarefa
Na sessão do engenheiro-apps, o `next dev` avisou de vulnerabilidade conhecida no Next 16.4.3 e sugeriu `next upgrade`. Não
foi aplicado nesta tarefa. Fica para decisão do engenheiro-software sobre a dependência, numa tarefa própria com ADR, se a
troca de versão pedir.
