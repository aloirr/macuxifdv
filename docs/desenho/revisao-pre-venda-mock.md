# Revisão — T-0224 (teste instável do pre-venda no liberar v1.0.47) — engenheiro-software

- **Data**: 2026-12-01 (Manaus) · **Branch revisado**: `nuvem/T-0224-modulo-vendedor-pre-venda-mock` (commits `a17f263ee` e `641b800ca`,
  `git diff origin/main...` com base `80a4cc7d5`) · **Dono**: modulo-vendedor
- **Falha de origem**: run 46612209260 do `producao-liberar` (v1.0.47), `modules/vendedor/api/pre-venda.db.test.ts`:
  `consulta não simulada: integracao.cancelamento_erp@1`. Não reproduzida; causa confirmada pela leitura do código (abaixo).
- **Veredito: NÃO APROVADA — 1 🔴, 1 🟡, 2 🟢.** A correção está certa nos arquivos que toca, mas deixa um caminho com o mesmo defeito
  (`sync.db.test.ts`); o liberar pode cair de novo pelo mesmo motivo.

## Causa (confirmada no código)

1. `modules/vendedor/api/sync.ts:190` (`marcarAceiteDeCancelamento`, RN-VEN-31 / T-0138) faz UMA consulta
   `integracao.cancelamento_erp@1` por página quando alguma linha tem status que `dependeDoAceiteDoErp` aceita (enviado/integrado,
   não faturado — `domain/order.ts:297`). Só `ConsultaIndisponivel` é engolida; qualquer outro erro sobe.
2. Os `*.db.test.ts` do Vendedor dividem o mesmo banco efêmero e a mesma fixture `DOIS_TENANTS` (tenant A, `vendedor1`, cliente `c1`)
   e rodam em paralelo. `retorno-erp.db.test.ts:147` grava pedido `integrated`; `pedido.db.test.ts` e o próprio `pre-venda` levam
   pedidos a enviado/integrado. Quando o pull de um arquivo cai depois disso, a página traz um pedido "alheio" que dispara a consulta;
   o `consultar` simulado do arquivo que não a conhecia lança `Error` comum → teste vermelho conforme a ordem de execução.

## O que foi conferido

| Ponto | Resultado |
|---|---|
| Diff líquido | 4 arquivos (`pedido-em-nome`, `prazo-percentual`, `pre-venda`, `quantidade-fracionaria`). `novo-pedido`, `parametros-regras-pedido` e `pedido` já simulavam no `main`; o helper `cancelamento-erp-simulado.ts` do 1º commit foi apagado no 2º (saldo zero). "7 testes" do commit = 4 alterados + 3 que já tinham |
| Fronteira do import | `@macuxi/integracao/contracts` é `modules/integracao/contracts`, permitido (CLAUDE.md regra 1); `@macuxi/integracao` já é dependência em `modules/vendedor/package.json:22` e já é usado assim em `pedidos.ts:8` e `sync.ts`. OK |
| Contrato | `CONSULTA_CANCELAMENTO_ERP.nome` em vez da string literal: troca de versão do contrato quebra o teste na compilação, não em execução. Resposta `{ aceita: false }` válida no schema de saída e coerente com "sem conector que aceite" |
| Regra de negócio | Nenhuma linha de `domain/`, `api/*.ts` de produção, migração ou contrato mudou. RN-VEN-31 intacta |
| Asserções | `{ aceita: false }` = linha sem `erp_aceita_cancelamento`, igual ao comportamento sem Integração; nenhum teste dos 4 arquivos assere essa marca, então a simulação não mascara asserção |
| Segurança / tenant / RLS / idempotência / offline | Sem impacto (só testes) |

## Achados

### 🔴 1 — `modules/vendedor/api/sync.db.test.ts:63-65`: o mesmo caminho continua sem simulação (modulo-vendedor)

O `consultar` do contexto só responde `CONSULTA_PROMOTOR_VE_PEDIDOS` e lança `Consulta não simulada` para o resto. O arquivo chama
`provedorPedido.puxar` como `vendedor1` e como `analista` com escopo `'tenant'` no tenant A — exatamente onde moram os pedidos
`integrated` de `retorno-erp` e `pre-venda`. O filtro `dosOutrosTestes` (linhas 76-83) é aplicado **depois** do `puxar`, ou seja, depois
de `marcarAceiteDeCancelamento` já ter consultado. É a mesma corrida que derrubou o v1.0.47, em outro arquivo. Os demais `*.db.test.ts`
do Vendedor que puxam pedido (`novo-pedido`, `parametros-regras-pedido`, `pedido`, `pedido-em-nome`, `prazo-percentual`, `pre-venda`,
`quantidade-fracionaria`) ficam cobertos com o branch; `retorno-erp` e `consulta-pedidos-da-meta` não passam pelo provedor de pull
(`retorno-erp` usa `sqlPedido` direto). Fora de `modules/vendedor/api/` nenhum teste chama `provedoresSyncVendedor`.

**Correção pedida**: no mesmo branch, acrescentar em `sync.db.test.ts` a linha
`if (def.nome === CONSULTA_CANCELAMENTO_ERP.nome) return { aceita: false };` antes do `throw`. Sem isso o PR não cumpre o objetivo
(liberar estável).

### 🟡 2 — Correção de raiz: isolamento por arquivo (banco-dados, com política do testes)

Simular a consulta em cada arquivo trata o sintoma: cada nova consulta entre módulos no pull (hoje `cancelamento_erp@1`, amanhã outra)
reabre a mesma corrida, e o `sync.db.test.ts` já precisou de um filtro `dosOutrosTestes` pelo mesmo motivo. A raiz é que arquivos
paralelos escrevem e leem o mesmo tenant/vendedor da fixture compartilhada.

Recomendação: `@macuxi/db/teste` oferecer uma fábrica de tenant por arquivo (por exemplo `criarTenantDoArquivo(pool, prefixo)`, que
semeia tenant, usuários, cliente e produtos com ids derivados do prefixo que cada arquivo já usa — `0f53…`, `0f54…`), e os `*.db.test.ts`
que **escrevem** pedido passarem a usá-la. Com isso o pull de um arquivo nunca vê pedido de outro, o filtro `dosOutrosTestes` sai, e a
simulação de `cancelamento_erp@1` fica só onde o teste quer exercitar a RN-VEN-31.

- **Dono**: `banco-dados` (`db/src/teste/index.ts` e `db/seeds/fixtures/dois-tenants.ts`) para a fábrica; `testes` para a política
  ("teste de banco que escreve usa tenant próprio", doc em `tests/README.md`); `modulo-vendedor` (e demais módulos) para migrar os
  arquivos. Alternativa mais barata e pior: `fileParallelism: false` em `modules/vendedor/vitest.config.ts` (modulo-vendedor) — some a
  corrida mas o tempo do liberar sobe; não recomendo como solução final.
- Não segura este PR (que é a correção imediata); vira tarefa própria pelo gerente.

### 🟢 3 — `pre-venda.db.test.ts:16` e `:19`: dois estilos de import do mesmo contrato

O arquivo importa `'../../integracao/contracts'` (linha 16) e `'@macuxi/integracao/contracts'` (linha 19). Ambos são permitidos; unificar
em `@macuxi/integracao/contracts` deixa claro que é dependência declarada.

### 🟢 4 — Mensagem do commit `641b800ca`

Diz "os 7 testes de banco respondem…", mas o diff líquido altera 4. Basta citar na descrição do PR que 3 já simulavam no `main`.

## Recados

- modulo-vendedor: 🔴 1 e 🟢 3 (mesmo branch, um commit).
- gerente-projetos: abrir tarefa para o 🟡 2 com banco-dados (fábrica) e testes (política), e migração dos `*.db.test.ts` pelos módulos.

Verificar: `node scripts/coord.mjs verificar engenheiro-software --base origin/main` sem violações neste branch.

## Reteste — 2026-12-01 (Manaus)

Branch `nuvem/T-0224-modulo-vendedor-pre-venda-mock` @ `4c1789429` (4 commits sobre `80a4cc7d5`, todos com `Agente: modulo-vendedor`).
**Veredito: APROVADA — 0 🔴.** O 🟡 2 segue como tarefa própria (não segura este PR).

| Achado | Resultado |
|---|---|
| 🔴 1 `sync.db.test.ts` | Resolvido em `4c1789429`: `sync.db.test.ts:66` responde `CONSULTA_CANCELAMENTO_ERP.nome` com `{ aceita: false }` antes do `throw` (import em `:18`) |
| 🟢 3 import duplicado | Resolvido em `42e0e00df`: `pre-venda.db.test.ts:16` importa `CONSULTA_CANCELAMENTO_ERP` e `PedidoRetornoErpEvento` de `@macuxi/integracao/contracts` numa linha |
| 🟢 4 mensagem do commit | Fica para a descrição do PR (sem efeito no código) |

Conferido com `git grep` no branch:
- Produção que consulta `integracao.cancelamento_erp@1`: só `sync.ts:192` (pull, `marcarAceiteDeCancelamento`) e `pedidos.ts:419` (cancelar).
- `*.db.test.ts` do Vendedor com `consultar` simulado: `novo-pedido`, `parametros-regras-pedido`, `pedido`, `pedido-em-nome`,
  `prazo-percentual`, `pre-venda`, `quantidade-fracionaria` e `sync` — os 8 respondem `CONSULTA_CANCELAMENTO_ERP.nome`.
- `consulta-pedidos-da-meta.db.test.ts`: `consultar` é função local que chama `consultaPedidosDaMeta.executar`, sem pull nem cancelar.
- `retorno-erp.db.test.ts:190-200`: o "pull" usa `sqlPedido`/`sqlPedidoItem` direto, sem `marcarAceiteDeCancelamento`.
- `leitura-promotor.test.ts:44` (unitário, sem banco): o `consultar` falso responde `{ ligado: true }` a qualquer consulta, não lança.
- Fora de `modules/vendedor` nenhum teste usa `provedoresSyncVendedor`/`provedorPedido`.

Confirma a afirmação do modulo-vendedor: não sobra mock sem a linha em teste que passe pelo pull ou pelo cancelar.
