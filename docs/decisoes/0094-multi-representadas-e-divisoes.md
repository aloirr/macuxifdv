# ADR 0094 — Estudo Arquitetural: Multi-Representadas e Divisões Comerciais

- **Status:** Proposta (Estudo / Desenho — Benchmark Mercos; implementação programada para fase dedicada após validação comercial do dono do produto)
- **Data:** 06/12/2026 (05h21 Manaus, UTC−4)
- **Autor:** `engenheiro-software`
- **Relacionadas / Evolui:**
  - ADR 0001 (monorepo modular e fronteiras entre schemas);
  - ADR 0011 (pedido no servidor e aprovação no `vendedor`);
  - ADR 0018 (modelo de sincronização offline-first do Macuxi Campo);
  - ADR 0040 (filial no Core, preço e estoque por filial no Catálogo);
  - ADR 0081 (hierarquia por superior imediato e carteira de clientes);
  - ADR 0089 (API REST do Macuxi FDV `/integracao/v1`, evolução 100% aditiva e retrocompatível).

---

## 1. Contexto e Problema

Hoje o **Macuxi FDV** modela cada empresa cliente como um `tenant` com uma ou mais **filiais** (`core.filial`, ADR 0040). Esse modelo atende com precisão distribuidoras e atacadistas que faturam de uma ou mais filiais próprias, mas há dois perfis comerciais recorrentes no mercado B2B (notadamente atendidos por referências como Mercos):

1. **Escritórios de representação comercial (multi-representadas):** uma mesma empresa (`tenant`) representa várias indústrias/fornecedores independentes (**representadas**). Cada representada tem CNPJ próprio, catálogo de produtos, tabelas de preço, condições/prazos de pagamento, política de desconto, metas e numeração/envio de pedido separados — enquanto a base de clientes e a força de vendas são compartilhadas (com restrições por representada).
2. **Grupos distribuidores multi-marca / multi-divisão:** uma distribuidora segmenta sua operação em **divisões** (ex.: Linha Leve, Linha Pesada, Lubrificantes, Pós-venda) com equipes, carteiras, metas e regras comerciais distintas dentro do mesmo `tenant` e, eventualmente, compartilhando a mesma filial fiscal.

O objetivo deste estudo é projetar as entidades aditivas **`core.representada`** e **`core.divisao`** garantindo:
- **100% de compatibilidade retroativa** para tenants que operam em modo simples (sem representadas nem divisões);
- **Zero quebra de RLS** ou de fronteiras entre módulos;
- **Sincronização offline-first limpa** no Macuxi Campo e Macuxi Gestão.

---

## 2. Premissas Inegociáveis

1. **Isolamento multi-tenant preservado (`tenant_id` continua mandatório):**
   - `representada` e `divisao` são **sub-partições dentro de um mesmo `tenant`**, nunca substitutas de `tenant_id`.
   - Todas as políticas RLS continuam ancoradas em `tenant_id = plataforma.tenant_atual()`.
2. **100% aditivo e opcional por tenant:**
   - Colunas `representada_id uuid null` e `divisao_id uuid null` nas tabelas existentes nascem **anuláveis** (ou preenchidas com o registro padrão do tenant apenas quando o recurso for habilitado via parâmetro `empresa.multi_representada_ativo` / `empresa.divisoes_ativo`).
   - Tenants que não ativarem o recurso não veem nenhum seletor extra na UI (regra "MENOS É MAIS") nem sofrem sobrecarga de queries.
3. **Um pedido pertence a no máximo uma representada (quando ativa):**
   - Pedidos nunca misturam itens de representadas diferentes no mesmo carrinho/documento, porque cada representada tem faturamento, CNPJ, condições de pagamento e integração ERP/e-mail independentes.
   - Um pedido pode opcionalmente carregar `divisao_id` para separação comercial/metas.
4. **Regra de fronteiras (ADR 0001):**
   - `core.representada` e `core.divisao` moram no schema `core`.
   - Módulos `catalogo`, `vendedor`, `gestor` e `integracao` referenciam `representada_id` / `divisao_id` como `uuid` sem FK cruzada entre schemas, consumindo metadados via consulta de contrato (`core.representadas@1`, `core.divisoes@1`).

---

## 3. Modelo de Dados Proposto (Aditivo)

### 3.1. Novas tabelas no schema `core`

| Tabela | Colunas principais | Regras |
|---|---|---|
| `core.representada` | `id`, `tenant_id`, `codigo`, `razao_social`, `nome_fantasia`, `documento` (CNPJ 14 dígitos), `email_pedidos`, `ativo`, `padrao`, `ordem`, `created_at`, `updated_at`, `deleted_at`, `external_id` | Regra 5 + RLS ativo/forçado + `sync_ix`. Código único vivo por tenant. Máximo 1 representada padrão (`padrao = true`) por tenant quando modo padrão estiver ativo. |
| `core.divisao` | `id`, `tenant_id`, `codigo`, `nome`, `representada_id` (opcional), `ativo`, `ordem`, `created_at`, `updated_at`, `deleted_at`, `external_id` | Regra 5 + RLS ativo/forçado + `sync_ix`. Permite divisões globais no tenant ou subordinadas a uma representada específica. |
| `core.usuario_representada` | `id`, `tenant_id`, `usuario_id`, `representada_id`, `divisao_id` (opcional), `ativo`, `created_at`, `updated_at`, `deleted_at`, `external_id` | Define quais representadas/divisões cada vendedor, supervisor ou promotor pode operar. Ausência de linhas com recurso desligado = acesso total (retrocompatível). |

### 3.2. Impacto aditivo nos módulos existentes

| Módulo | Tabelas impactadas | Comportamento com recurso desligado (`NULL`) | Comportamento com recurso ligado |
|---|---|---|---|
| **Core (Carteira)** | `core.carteira` (`representada_id`, `divisao_id` opcionais) | Carteira única por `(cliente_id, usuario_id)`. | Permite que o mesmo cliente tenha vendedores distintos por representada ou divisão (`unique (tenant_id, cliente_id, usuario_id, coalesce(representada_id, uuid_nil), coalesce(divisao_id, uuid_nil))`). |
| **Catálogo** | `core.produto`, `catalogo.tabela_preco`, `catalogo.cliente_tabela_preco`, `catalogo.catalogo_no` (`representada_id`, `divisao_id` opcionais) | Todo produto/tabela visível segundo escopo de filial e cliente atual. | Produto pertence a uma representada (e opcionalmente a uma divisão); cliente só enxerga tabelas e categorias da representada selecionada na sessão do pedido. |
| **Vendedor (Pedido & Preço)** | `vendedor.pedido`, `vendedor.forma_pagamento`, `vendedor.prazo_pagamento` (`representada_id`, `divisao_id` opcionais) | Pedido usa filial, forma e prazo do tenant. | Seleção de representada ocorre no início do pedido (ou automaticamente quando o vendedor tem apenas 1). Formas, prazos, valor mínimo e alçadas de desconto filtram pela representada escolhida. |
| **Gestor (Metas & Indicadores)** | `core.meta`, `gestor.projecao_fato` (`representada_id`, `divisao_id` opcionais) | Metas consolidadas por vendedor/equipe/filial. | Permite metas e ranking filtrados por representada e/ou divisão. |
| **Integração (`/integracao/v1`)** | `integracao.pedido_fila_erp`, conectores | Fila única por tenant. | Campos aditivos `representada_external_id` e `divisao_external_id` nos payloads de `produto`, `preco`, `cliente`, `prazo_pagamento` e `pedido`. Conectores podem opcionalmente filtrar por `representadas_ids` para rotear pedidos de cada indústria ao ERP correspondente. |

---

## 4. Segurança, RLS e Offline-First

1. **RLS:** Todas as novas tabelas têm `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` e políticas `isolamento_tenant` (`macuxi_app`), `manutencao` (`macuxi_manutencao`) e `leitura` (`macuxi_leitura`).
2. **Escopo de acesso na API:** Além do RLS por `tenant_id`, o middleware/repositório revalida se o `usuario_id` autenticado possui vínculo ativo em `core.usuario_representada` (exceto perfis administrativos com visão global do tenant) antes de retornar produtos, preços ou gravar pedidos.
3. **Sync offline-first (ADR 0018 / ADR 0054):**
   - O pacote da primeira carga (`sync_pacote`) continua particionado por `(tenant, modulo, filial)` no modo simples; quando `multi_representada_ativo = true`, o pull de `core.produto` e `catalogo.tabela_preco_item` aplica filtro pelas representadas vinculadas ao usuário, evitando baixar catálogos de indústrias que o vendedor não representa.
   - `versao_escopo` do usuário inclui o hash das representadas/divisões vinculadas, disparando resync limpo quando o gestor alterar a carteira de representadas do vendedor.
4. **Regra 7 (Promotor):** Promotor vinculado a uma representada/divisão só coleta trade marketing (gôndola, ruptura, share) dos produtos dessa representada, mantendo bloqueio absoluto sobre pedidos.

---

## 5. Compatibilidade Retroativa e Plano de Adoção em Fases

- **Fase 1 (Fundação de banco + SDK):** migração aditiva com `core.representada`, `core.divisao`, `core.usuario_representada` e colunas `uuid null` nos módulos; zero alteração de comportamento enquanto `empresa.multi_representada_ativo = false`.
- **Fase 2 (Domínio + API + Integração):** filtros puros no `domain` de Catálogo e Vendedor, rotas CRUD no BKO, campos opcionais no `/integracao/v1` e particionamento de pull.
- **Fase 3 (App Campo / Gestão + BKO):** seletor de representada ao iniciar pedido (exibido **somente** quando o usuário tiver 2 ou mais representadas ativas), filtro de metas/relatórios por divisão e envio de cópia de pedido por representada.

---

## 6. Consequências

- **Positivas:** destrava o segmento de escritórios de representação comercial e distribuidoras multi-divisão sem criar múltiplos tenants artificiais para a mesma empresa e sem quebrar nenhum cliente existente.
- **Riscos e mitigações:**
  - *Aumento da complexidade de índices únicos:* mitigado usando colunas `nullable` com índices parciais ou `coalesce(representada_id, '00000000-0000-0000-0000-000000000000'::uuid)` apenas onde a chave natural muda.
  - *Poluição visual na tela de empresas simples:* mitigado escondendo completamente qualquer campo de representada/divisão quando o parâmetro do tenant estiver desligado ou houver apenas 1 representada.
