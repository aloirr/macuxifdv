# Parecer de redundâncias — T-0224, simulação de `integracao.cancelamento_erp@1` nos testes de banco do Vendedor

- **Data:** 01/12/2026 (Manaus)
- **Escopo:** diff de `nuvem/T-0224-modulo-vendedor-pre-venda-mock` @ `a17f263ee324c767061bef834b4a5a0003324c20` contra `origin/main` (`80a4cc7d5`): 8 arquivos, +21 −2.
- **Contexto:** teste instável no liberar da v1.0.47 ("consulta não simulada: integracao.cancelamento_erp@1" em `pre-venda.db.test.ts`).
- **Dono:** modulo-vendedor.
- **Resultado:** **NÃO LIBERADO.** Há 2 achados médios em código de teste (RD-4057 e RD-4058) e 1 achado baixo, só em comentário (RD-4059).

## Conferências pedidas

| Pergunta | Resposta |
|---|---|
| Sobrou cópia inline? | Sim. Em 3 arquivos, a linha antiga com o contrato ficou e a linha nova do helper não é mais alcançada (RD-4057). |
| O helper duplica algo que já existe? | Duplica o contrato. `CONSULTA_CANCELAMENTO_ERP.nome`, de `@macuxi/integracao/contracts`, já traz o nome, e o Vendedor já o importa em `sync.ts`, `pedidos.ts` e 3 `*.db.test.ts` (RD-4058). Não há helper igual em `packages/platform-sdk` (lá só existe `sync-simulado`, do motor de sync) nem em `tests/`. |
| Comentário excessivo? | Sim, mas é baixo. O docblock do helper tem 3 linhas, e o comentário "T-0224: o pull enxerga pedido enviado de outro arquivo" se repete em 5 arquivos (RD-4059). |

## Achados

### RD-4057 · código (teste) · média · modulo-vendedor
- **Onde:** `modules/vendedor/api/novo-pedido.db.test.ts:114-115`, `parametros-regras-pedido.db.test.ts:99` e `:103`, `pedido.db.test.ts:112` e `:116`.
- **O que se repete:** em 3 arquivos, a consulta tem 2 ramos no mesmo `consultar`:
  - `if (def.nome === CONSULTA_CANCELAMENTO_ERP.nome) return { aceita: false };`, que já existia;
  - `if (def.nome === NOME_CANCELAMENTO_ERP) return RESPOSTA_CANCELAMENTO_ERP_RECUSADO;`, que é novo.

  Os dois testam o mesmo nome. O segundo nunca é alcançado, e o import novo só existe por causa dele.
- **Impacto:** manutenção. Quem ler o teste acha que são 2 consultas.
- **Proposta:** nos 3 arquivos, apagar a linha nova e o `import { NOME_CANCELAMENTO_ERP, RESPOSTA_CANCELAMENTO_ERP_RECUSADO } from './cancelamento-erp-simulado';`. Esses 3 arquivos ficam como estão no `main`.

### RD-4058 · código (teste) · média · modulo-vendedor
- **Onde:** `modules/vendedor/api/cancelamento-erp-simulado.ts:6-7` e os usos em `pedido-em-nome`, `pre-venda`, `prazo-percentual` e `quantidade-fracionaria.db.test.ts`.
- **O que se repete:**
  - `NOME_CANCELAMENTO_ERP = 'integracao.cancelamento_erp@1'` repete o literal que o contrato já exporta (`modules/integracao/contracts/consulta-cancelamento.ts:14`, `CONSULTA_CANCELAMENTO_ERP.nome`). São 2 fontes para o mesmo nome no Vendedor.
  - `RESPOSTA_CANCELAMENTO_ERP_RECUSADO` (`{ aceita: false } as const`) é mais longo que o valor que substitui e não usa o tipo da saída do contrato.

  O helper não acrescenta lógica, ao contrário do `filial-simulada.ts`, que monta a resposta a partir da entrada.
- **Impacto:** manutenção. Se o nome mudar de versão (`@2`), o helper fica para trás sem erro de tipo.
- **Proposta:** apagar `cancelamento-erp-simulado.ts`. Nos 4 arquivos que não tinham a linha, usar a mesma linha dos 3 que já a tinham:
  - antes: `if (def.nome === NOME_CANCELAMENTO_ERP) return RESPOSTA_CANCELAMENTO_ERP_RECUSADO;`
  - depois: `if (def.nome === CONSULTA_CANCELAMENTO_ERP.nome) return { aceita: false };`, com `import { CONSULTA_CANCELAMENTO_ERP } from '@macuxi/integracao/contracts';`

  O resultado: os 7 `*.db.test.ts` com uma linha igual, apoiada no contrato, sem arquivo novo. O diff de `prazo-percentual` e `quantidade-fracionaria` passa a trocar só o literal pelo contrato.

### RD-4059 · comentário de teste · baixa · modulo-vendedor (não segura o lote, R-20261111-190159)
- **Onde:** docblock de `cancelamento-erp-simulado.ts:1-5` e `// T-0224: o pull enxerga pedido enviado de outro arquivo` em 5 arquivos. Em `novo-pedido`, esse comentário fica logo abaixo do comentário antigo, que já diz a mesma coisa ("o pull de pedidos enviados (sobra de outros testes no mesmo tenant) consulta o aceite").
- **Impacto:** leitura.
- **Proposta:**
  - o docblock sai junto com o arquivo (RD-4058);
  - nos 4 arquivos que ganham a linha, um comentário curto: `// o pull vê pedido enviado de outro arquivo (banco compartilhado) e consulta o aceite (T-0138)`;
  - nos 3 que já tinham a linha, fica o comentário que já existe.

## Fora do escopo (não catalogado)
- Nenhum defeito funcional visto. A falta de simulação no `pre-venda.db.test.ts`, que causava a instabilidade, foi coberta.

## Reteste
- Quando o modulo-vendedor entregar, conferir:
  - `git grep -n "cancelamento_erp@1\|CONSULTA_CANCELAMENTO_ERP" -- 'modules/vendedor/api/*.db.test.ts'` dá 7 ramos, um por arquivo;
  - `cancelamento-erp-simulado.ts` não existe mais.

## Reteste (01/12/2026, Manaus) · `nuvem/T-0224-modulo-vendedor-pre-venda-mock` @ 641b800caad653791ca4c8cdf0d6e28f937dc21f
- **Resultado:** **NÃO LIBERADO.** RD-4057, RD-4058 e RD-4059 corrigidos. Um achado novo, baixo, em código de teste (RD-4061): 1 linha a juntar.
- **Diff contra `origin/main`:** 4 arquivos, 8 linhas a mais e 2 a menos (`pedido-em-nome`, `prazo-percentual`, `pre-venda` e `quantidade-fracionaria.db.test.ts`). `novo-pedido`, `parametros-regras-pedido` e `pedido` ficaram iguais ao `main`.

| Achado | Status | Evidência |
|---|---|---|
| RD-4057 | corrigido | `git grep "CONSULTA_CANCELAMENTO_ERP\|cancelamento_erp@1" -- 'modules/vendedor/api/*.db.test.ts'` dá 1 ramo por arquivo nos 7 (`novo-pedido:113`, `parametros-regras-pedido:98`, `pedido:111`, `pedido-em-nome:74`, `prazo-percentual:67`, `pre-venda:103`, `quantidade-fracionaria:77`), todos `if (def.nome === CONSULTA_CANCELAMENTO_ERP.nome) return { aceita: false };`. |
| RD-4058 | corrigido | `cancelamento-erp-simulado.ts` não existe no branch, e não sobrou nenhum `NOME_CANCELAMENTO_ERP` ou `RESPOSTA_CANCELAMENTO_ERP_RECUSADO`. Em `prazo-percentual` e `quantidade-fracionaria`, o diff só troca o literal pelo contrato. |
| RD-4059 | corrigido | Saiu o docblock e o comentário "T-0224: …" nos 5 arquivos. Os 4 ramos novos ficaram sem comentário, o que é menos texto que o proposto. Os 3 que já existiam mantêm o comentário antigo. |

### RD-4061 · código (teste) · baixa · modulo-vendedor
- **Onde:** `modules/vendedor/api/pre-venda.db.test.ts:16` e `:19`.
- **O que se repete:** o mesmo módulo é importado 2 vezes, por 2 caminhos:
  - `import { PedidoRetornoErpEvento as RetornoErpConsumido } from '../../integracao/contracts';`, que já existia;
  - `import { CONSULTA_CANCELAMENTO_ERP } from '@macuxi/integracao/contracts';`, que é novo.

  `@macuxi/integracao/contracts` aponta para `modules/integracao/contracts/index.ts`, o mesmo arquivo do caminho relativo.
- **Impacto:** manutenção. Dois imports de um módulo só.
- **Proposta:** juntar numa linha com o nome do pacote, como nos outros 6 arquivos e em `sync.ts` e `pedidos.ts`:
  - antes: as linhas 16 e 19;
  - depois: `import { CONSULTA_CANCELAMENTO_ERP, PedidoRetornoErpEvento as RetornoErpConsumido } from '@macuxi/integracao/contracts';`
- **Segura o lote?** Sim. A exceção de R-20261111-190159 vale só para comentário ou título de teste, e aqui é uma linha de código.

### Próximo reteste
- `git show <SHA>:modules/vendedor/api/pre-venda.db.test.ts | grep -c "integracao/contracts"` dá 1.

## Reteste 2 (01/12/2026, Manaus)
- **Branch:** `nuvem/T-0224-modulo-vendedor-pre-venda-mock` @ `4c17894297dc75efc1781a7d576a4e8e5ecd3e9a` (commits `42e0e00df` e `4c1789429`).
- **Resultado:** **LIBERADO.** RD-4061 corrigido, nenhum achado novo, nenhum achado em aberto.
- **Diff contra `origin/main`:** 5 arquivos, 10 linhas a mais e 3 a menos.

| Achado | Status | Evidência |
|---|---|---|
| RD-4061 | corrigido | `git show 4c1789429:modules/vendedor/api/pre-venda.db.test.ts \| grep -c "integracao/contracts"` dá 1: `import { CONSULTA_CANCELAMENTO_ERP, PedidoRetornoErpEvento as RetornoErpConsumido } from '@macuxi/integracao/contracts';` (linha 16). |

- **`4c1789429` (`sync.db.test.ts`):** 1 import novo (`CONSULTA_CANCELAMENTO_ERP` de `@macuxi/integracao/contracts`, linha 18, sem outro import do mesmo módulo no arquivo) e 1 ramo no mock (`:66`), igual aos outros 7. `git grep -c "CONSULTA_CANCELAMENTO_ERP.nome"` dá 1 por arquivo nos 8 `*.db.test.ts` do Vendedor. Sem comentário, sem literal `cancelamento_erp@1`. Sem redundância.
