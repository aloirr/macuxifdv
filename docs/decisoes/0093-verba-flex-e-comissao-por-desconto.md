# ADR 0093 — Estudo Arquitetural: Verba Flex (Conta-Corrente Comercial) e Comissão por Faixa de Desconto

- **Status:** Proposta (Estudo / Desenho — `T-0248`, Fase 2; implementação programada para fase dedicada após validação comercial do dono do produto)
- **Data:** 05/12/2026 (22h33 Manaus, UTC−4)
- **Autor:** `engenheiro-software`
- **Tarefa:** `T-0248` (Frente G — Fase 2)
- **Relacionadas / Evolui:**
  - ADR 0002 (dinheiro em centavos inteiros em `packages/comum`);
  - ADR 0011 / ADR 0062 (pedido no servidor, aprovação por motivo e alçadas no módulo `vendedor`);
  - ADR 0018 (modelo de sincronização offline-first do Macuxi Campo);
  - ADR 0081 (hierarquia por superior imediato — vendedor, supervisor, gerente);
  - ADR 0089 (API REST do Macuxi FDV `/integracao/v1`, evolução 100% aditiva e retrocompatível).

---

## 1. Contexto e Problema

Na operação de distribuição atacadista e autopeças, o vendedor em campo negocia preço item a item dentro de limites comerciais rígidos. Hoje o **Macuxi FDV** já suporta:

1. **Desconto e acréscimo por item** com teto por produto/tabela/política e preço mínimo (`RN-VEN-02`, `RN-VEN-11`);
2. **Alçadas de aprovação por motivo** (`vendedor.pedido_aprovacao`, ADR 0062);
3. **Retorno de faturamento e devolução do ERP** (`vendedor.pedido_faturamento`, `vendedor.pedido_devolucao`, `T-0242`).

Porém, distribuidoras que operam com **negociação ativa de margem** (como no modelo de conta-corrente de verba popularizado no atacado distribuidor brasileiro) precisam de dois mecanismos complementares que ainda não existem no FDV:

1. **Verba Flex (conta-corrente de desconto do vendedor):** quando o vendedor fecha um item **acima** do preço de referência (acréscimo), acumula crédito na sua conta-corrente de verba; quando concede **desconto** abaixo do preço de referência, debita da verba. A verba também pode receber aportes/ajustes do gestor ou do ERP e tem fechamento periódico (competência mensal).
2. **Comissão variável por faixa de desconto:** quanto menor o desconto concedido (ou maior o acréscimo), maior a alíquota de comissão do item; descontos mais agressivos reduzem a comissão progressivamente, alinhando o incentivo do vendedor à margem bruta da distribuidora — visível em tempo real (inclusive offline) durante a montagem do pedido.

Este estudo estabelece a arquitetura, o modelo de dados, as fórmulas em aritmética inteira, o comportamento offline-first, as travas de alçada/segurança e o contrato de integração aditivo antes da escrita de código em produção.

---

## 2. Premissas Inegociáveis

1. **Zero ponto flutuante em dinheiro e alíquotas (ADR 0002):**
   - Todos os valores monetários são inteiros em **centavos** (`bigint` no PostgreSQL, `number` inteiro seguro no TypeScript).
   - Todos os percentuais de desconto, acréscimo, comissão e fator de conversão de verba são representados em **basis points (`bps`)**, onde `100 bps = 1,00%` e `10.000 bps = 100,00%` (inteiros, sem arredondamento binário IEEE-754).
   - Arredondamento único e determinístico: **meio-para-cima (`roundHalfUp`)** centralizado em função pura no `domain` de `vendedor`.
2. **Ledger append-only e idempotência:**
   - O saldo da Verba Flex nunca é editado diretamente por `UPDATE saldo = saldo + X`; ele é a projeção de um razão imutável (`vendedor.verba_flex_movimento`) indexado por `(tenant_id, operacao_id)` único. Reenvios da fila offline ou reprocessamentos de retorno do ERP são 100% idempotentes.
3. **Offline-first no Macuxi Campo (ADR 0018):**
   - O vendedor enxerga o saldo de verba e a estimativa de comissão **sem internet**, calculados pela mesma função pura do `domain` compilada no app e na API (paridade 1:1 de fórmula).
   - A API sempre **revalida** no recebimento do pedido: o cálculo do aparelho é orientativo e a decisão definitiva (aprovação automática × escalada por saldo insuficiente) é autoritativa no servidor.
4. **Regra 7 (Promotor):**
   - Promotor nunca vê Verba Flex, comissão, faixas de desconto nem pedidos (`403` na API, fora do pull do promotor e oculto na UI).
5. **100% aditivo e opcional por empresa (`tenant`):**
   - Empresas que não ativarem Verba Flex ou Comissão por Faixa mantêm exatamente o comportamento atual da `v1`, sem migração forçada de dados nem aumento de complexidade na tela.

---

## 3. Opções Avaliadas

| Tema | Opção A | Opção B (Escolhida) | Justificativa |
|---|---|---|---|
| **Armazenamento do saldo de Verba Flex** | Coluna mutável `saldo_verba_cents` no usuário atualizada em cada pedido. | **Razão append-only (`vendedor.verba_flex_movimento`) + saldo materializado por competência (`vendedor.verba_flex_saldo`).** | Permite auditoria completa (pedido, cancelamento, corte, devolução, aporte manual), reconciliação com ERP e idempotência por `operacao_id`. |
| **Gatilho de consumo da Verba Flex** | Debitar/creditar apenas quando o ERP faturar. | **Reserva no aceite do pedido + efetivação/ajuste no retorno de faturamento, corte ou cancelamento.** | Evita que o vendedor "estoure" a verba emitindo 5 pedidos seguidos antes do faturamento do primeiro; cortes e cancelamentos estornam a diferença automaticamente. |
| **Cálculo de comissão por faixa** | Calcular apenas no ERP (online). | **Tabela de faixas sincronizada + função pura compartilhada (`vendedor/domain`) com revalidação no servidor.** | Garante experiência instantânea offline no Campo e visibilidade de ganho antes de fechar o pedido, sem depender de latência do ERP. |
| **Relação entre Verba Flex e Preço Mínimo (`RN-VEN-11`)** | Verba Flex permite vender abaixo do preço mínimo. | **Preço mínimo (piso de custo/margem) prevalece como trava dura (ou exige alçada superior mesmo com saldo de verba).** | Protege a distribuidora contra venda abaixo do custo em itens de margem estreita ou com ST/IPI desfavorável. |

---

## 4. Desenho da Solução

### 4.1. Verba Flex (Conta-Corrente Comercial)

#### Fórmula por item (função pura em centavos e `bps`)

Para cada item do pedido com:
- `preco_referencia_cents`: preço da tabela vigente do item na unidade vendida (já ajustado pelo prazo financeiro, quando a política da empresa assim definir);
- `preco_vendido_cents`: preço unitário líquido negociado;
- `quantidade_escala4`: quantidade em escala fixa `10^4` (compatível com `numeric(14,4)` da ADR 0076);
- `fator_credito_bps`: percentual do acréscimo que vira crédito de verba (padrão `10000` = 100%, configurável — ex.: `5000` = 50% do acréscimo vira verba, 50% fica na margem da empresa);
- `fator_debito_bps`: percentual do desconto debitado da verba (padrão `10000` = 100%).

Temos:
```text
diferenca_total_cents = roundHalfUp((preco_vendido_cents - preco_referencia_cents) * quantidade_escala4 / 10_000)

Se diferenca_total_cents > 0 (acréscimo):
  variacao_verba_cents = +roundHalfUp(diferenca_total_cents * fator_credito_bps / 10_000)

Se diferenca_total_cents < 0 (desconto):
  variacao_verba_cents = -roundHalfUp(abs(diferenca_total_cents) * fator_debito_bps / 10_000)
```

> **Invariante:** nenhum valor monetário intermediário usa ponto flutuante; o cálculo usa `BigInt` quando `abs(diferenca) * quantidade_escala4` puder exceder `Number.MAX_SAFE_INTEGER`.

#### Ciclo de vida dos lançamentos no razão (`vendedor.verba_flex_movimento`)

| Tipo de lançamento | Sinal | Gatilho | Idempotência (`operacao_id` / chave) |
|---|---|---|---|
| `aporte_inicial` / `ajuste_gestor` | `+` / `-` | BKO (gerente/admin) ou carga do ERP | UUID da operação / `erp:<external_id>` |
| `reserva_pedido` | `+` / `-` | Aceite do pedido (em análise ou aprovado) | `pedido:<pedido_id>:ciclo:<ciclo>:reserva` |
| `estorno_cancelamento` | inverso | Pedido cancelado ou recusado no ERP/alçada | `pedido:<pedido_id>:cancelamento` |
| `ajuste_corte_erp` | inverso proporcional | Retorno operacional `T-0242` (`itens_cortados_erp`) ou `faturado_parcial` | `pedido:<pedido_id>:corte:<hash_cortes>` |
| `estorno_devolucao` | inverso proporcional | Nota de devolução vinculada ao pedido | `devolucao:<nota_id>` |
| `fechamento_competencia` | zera ou carrega saldo | Virada mensal conforme política (`zera`, `carrega_positivo`, `carrega_tudo` com teto) | `competencia:<usuario_id>:<AAAA-MM>` |

#### Parâmetros de política por empresa (`vendedor.verba_flex_politica`)

- `ativo`: `boolean` (padrão `false`);
- `fator_credito_bps`: `integer` (`0..10000`, padrão `10000`);
- `fator_debito_bps`: `integer` (`0..10000`, padrão `10000`);
- `limite_negativo_cents`: `bigint` (`>= 0`, padrão `0` — quanto o vendedor pode ficar negativo antes de exigir aprovação);
- `teto_acumulo_cents`: `bigint | null` (teto máximo do saldo positivo, `null` = sem teto);
- `regra_virada_mes`: `'zera' | 'carrega_positivo' | 'carrega_com_teto'`;
- `dispensa_alcada_com_saldo`: `boolean` (se `true`, desconto dentro do teto de política + coberto pelo saldo de verba aprova automaticamente; **nunca** dispensa trava de preço mínimo `RN-VEN-11`, crédito do cliente `RN-VEN-12` nem inadimplência).

---

### 4.2. Comissão por Faixa de Desconto

#### Modelo de faixas (`vendedor.comissao_faixa`)

Cada empresa configura (no BKO ou via ERP) uma tabela de faixas ordenadas, opcionalmente segmentadas por **filial**, **categoria/nó de catálogo** ou **tabela de preço** (resolução por precedência: específica → geral da empresa):

| Faixa | Desconto mínimo (`bps`) | Desconto máximo (`bps`) | Comissão (`bps`) | Exemplo legível |
|---|---|---|---|---|
| 1 | `-10000` (acréscimo) | `0` | `500` | Sem desconto ou acréscimo → **5,00%** |
| 2 | `1` | `300` | `400` | Desconto de 0,01% até 3,00% → **4,00%** |
| 3 | `301` | `700` | `250` | Desconto de 3,01% até 7,00% → **2,50%** |
| 4 | `701` | `1200` | `100` | Desconto de 7,01% até 12,00% → **1,00%** |
| 5 | `1201` | `10000` | `0` | Acima de 12,00% → **0,00%** (requer alçada) |

- **Validação estrita (função pura):** as faixas ativas dentro do mesmo escopo **não podem ter sobreposição** e devem cobrir sem buracos o intervalo operacional (ou definir explicitamente `comissao_padrao_bps` para fora das faixas).
- **Base de cálculo configurável por empresa:**
  - `'liquido_mercadorias'` (padrão de mercado): sobre o valor líquido dos produtos (`total_cents` do item, **sem** ICMS-ST e **sem** IPI por fora);
  - `'liquido_com_impostos'`: raro, suportado apenas por flag explícita.
- **Fórmula por item:**
  ```text
  desconto_efetivo_bps =
    se preco_referencia_cents <= 0: 0
    senão: roundHalfUp((preco_referencia_cents - preco_vendido_cents) * 10_000 / preco_referencia_cents)
    (negativo quando houve acréscimo)

  comissao_item_cents = roundHalfUp(base_item_cents * aliquota_faixa_bps / 10_000)
  ```
- **Retrato imutável no pedido (`vendedor.pedido_item`):** ao aceitar o pedido, a API grava o retrato `comissao_aliquota_bps`, `comissao_estimada_cents` e `verba_flex_delta_cents` por item, além dos totais consolidados no cabeçalho do pedido. Alterações futuras na tabela de faixas nunca alteram retroativamente pedidos já emitidos.
- **Ajuste no faturamento/devolução:** a comissão realizada acompanha a quantidade efetivamente faturada (`quantidade_faturada`, após cortes da `T-0242`) e abate devoluções proporcionais.

---

### 4.3. Modelo de Dados Previsto (Futuro — Migração Dedicada na Fase 3)

Todas as tabelas abaixo seguirão a **Regra 5** (`id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`, `external_id`) com **RLS ativo** (`isolamento_tenant`) e sem `DELETE` físico no ledger:

1. `vendedor.verba_flex_politica` — 1 linha viva por `tenant_id` (ou opcionalmente por `(tenant_id, filial_id)`).
2. `vendedor.verba_flex_movimento` — razão imutável (append-only) por `(tenant_id, usuario_id, competencia)` com índice único `(tenant_id, operacao_id)` e `CHECK` de tipos válidos.
3. `vendedor.verba_flex_saldo` — projeção rápida do saldo vigente por `(tenant_id, usuario_id, competencia)`, atualizada atomicamente na mesma transação do movimento (usada pelo pull do app).
4. `vendedor.comissao_faixa` — faixas de desconto (`desconto_min_bps`, `desconto_max_bps`, `comissao_bps`, `filial_id`, `tabela_preco_id`, `ativo`).
5. Colunas aditivas (nullable) em `vendedor.pedido` e `vendedor.pedido_item`:
   - `verba_flex_delta_cents` (`bigint`, pode ser negativo ou positivo);
   - `comissao_aliquota_bps` (`integer >= 0`);
   - `comissao_estimada_cents` (`bigint >= 0`).

---

### 4.4. Sincronização Offline-First (Macuxi Campo)

- **Pull (`escopo: usuario`):** o vendedor recebe **exclusivamente** o próprio `verba_flex_saldo` vigente (nunca o de outros vendedores), os parâmetros resumidos de `verba_flex_politica` e as `comissao_faixa` ativas da sua empresa/filial.
- **Reserva local na fila offline:** enquanto houver pedidos na fila local aguardando envio, o app calcula:
  ```text
  saldo_verba_disponivel_offline = saldo_servidor_cents + soma(verba_flex_delta_cents dos pedidos na fila local)
  ```
- **Conflito de concorrência ao sincronizar:** se o saldo no servidor mudou entre a emissão offline e o envio (ex.: outro pedido ou estorno), o servidor **não rejeita** o pedido silenciosamente: se o saldo restante ficar abaixo de `-limite_negativo_cents`, o pedido é aceito e automaticamente entra em aprovação por motivo novo aditivo `verba_flex_insuficiente` (ADR 0062), preservando o pedido capturado em campo.

---

### 4.5. Integração Aditiva com ERP (`/integracao/v1` e Modo 2)

Mantendo 100% de retrocompatibilidade com a `v1` (ADR 0089):

- **Entrada ERP → FDV (opcional):**
  - Entidade aditiva `verba_flex` (saldo inicial / aportes / estornos externos por `vendedor_external_id`, `competencia`, `valor_cents`, `tipo`, `external_id`);
  - Entidade aditiva `comissao_faixa` (faixas de desconto × comissão em `bps`).
- **Saída FDV → ERP (`GET /integracao/v1/pedidos/pendentes`):**
  - Campos opcionais e aditivos no pedido/item (`verba_flex_delta_cents`, `comissao_aliquota_bps`, `comissao_estimada_cents`), ignorados sem erro por ERPs que não os consomem.

---

### 4.6. Visibilidade, Perfis e UX ("MENOS É MAIS")

- **Vendedor (Macuxi Campo):** vê apenas o próprio saldo de Verba Flex (1 linha compacta na montagem do pedido, junto ao resumo comercial) e a comissão estimada do pedido; nunca vê custo do produto (`custo_cents` permanece invisível) nem a verba de colegas.
- **Supervisor / Gerente (Macuxi Gestão e BKO):** vê extrato e saldo da própria equipe (respeitando hierarquia da ADR 0081), aprova pedidos com motivo `verba_flex_insuficiente` e lança aportes/ajustes auditados.
- **Promotor (Regra 7):** zero acesso na UI e `403` em qualquer rota de verba ou comissão.
- **UX:** sem badges verdes ou poluição visual; destaque de aviso apenas na exceção (ex.: `Saldo de verba excedido — irá para aprovação`).

---

## 5. Riscos, Limites e Decisões Pendentes com o Dono do Produto

Antes de iniciar a implementação na Fase 3, validar com o Alexandre:

1. **Base do preço de referência:** a Verba Flex mede o desvio sobre o preço de tabela **antes** ou **depois** do ajuste financeiro de prazo (`prazo_percentual_ajuste`, `RN-VEN-43`)? *Recomendação:* depois do ajuste de prazo (preço à vista/prazo já ajustado), para não distorcer a verba quando o cliente escolhe prazo maior.
2. **Acréscimo gera verba 100% ou parcial?** *Recomendação:* parametrizável por tenant (`fator_credito_bps`, padrão `10000` = 100%).
3. **Virada de mês:** o saldo positivo de Verba Flex zera no dia 1º ou acumula com teto? *Recomendação:* parametrizável por tenant (`regra_virada_mes`, padrão `zera`).
4. **Exibição da comissão estimada no Campo:** mostrar sempre que a tabela de faixas estiver ativa ou exigir flag explícita por empresa? *Recomendação:* flag explícita `exibir_comissao_no_campo` (padrão `false` até o gestor habilitar).

---

## 6. Consequências

- **Positivas:** desenho auditável por ledger append-only; zero erro de arredondamento (centavos + `bps` inteiros); funciona 100% offline no Macuxi Campo sem bloquear vendas em campo; integra-se nativamente com alçadas por motivo (ADR 0062), cortes/devoluções (`T-0242`) e hierarquia (ADR 0081); zero impacto na `v1` para empresas que não ativarem o recurso.
- **Trade-offs:** adiciona 4 tabelas ao schema `vendedor` na Fase 3 e um motivo adicional de aprovação (`verba_flex_insuficiente`), exigindo revisão coordenada de contratos e UI antes da ativação em produção.
