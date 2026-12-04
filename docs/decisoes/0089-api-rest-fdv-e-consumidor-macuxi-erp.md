# ADR 0089 — API REST do Macuxi FDV, Consumidor Nativo do Macuxi ERP e Trava Anti-duplicidade

- **Status:** Aprovada em 04/12/2026 07h08 (Manaus, UTC−4) — decisão `FDV-REST aprovado` do dono do produto.
- **Data:** 04/12/2026 (Manaus, UTC−4)
- **Tarefa:** T-0227 (`FDV-REST`, Fase 1B)
- **Autor:** `engenheiro-software`
- **Origem:** Decisões arquitetural, de paridade e de aprovação do dono do produto em 04/12/2026 (`06h24`, `06h25` e `07h08` Manaus).
- **Contrato de referência externo:** **ADR 0027** do Macuxi ERP (`aloirr/macuxierp`, `docs/decisoes/0027-api-rest-central-erp.md`).
- **Relacionadas / Evolui:**
  - ADR 0013 (Hub `/integracao/v1` e chave de Conector);
  - ADR 0016 (entidades aditivas do Hub);
  - ADR 0040 (filiais);
  - ADR 0066 (busca em API de ERP, cofre de credenciais e `http-saida` anti-SSRF);
  - ADR 0069 (reenvio de pré-cadastro com histórico);
  - ADR 0072 (prazos de pagamento `v2`);
  - ADR 0080 (cópia da chave de API guardada cifrada);
  - Requisitos e regras: `RF-INT-07` a `RF-INT-12` (`docs/produto/02-modulos-e-requisitos.md`) e `RN-INT-24` a `RN-INT-33` (`docs/produto/03-regras-de-negocio.md`).

---

## 1. Contexto e Decisão Arquitetural

Com a aprovação da **ADR 0027** no **Macuxi ERP** (`aloirr/macuxierp`), o ERP consolida-se como **servidor REST central** (`/v1/...`) e fonte única da verdade dos 14 recursos corporativos. No **Macuxi FDV**, isso define dois cenários comerciais estratégicos que convivem com clareza absoluta na arquitetura, no banco e na interface:

1. **Modo 1 — `API REST do Macuxi FDV (FDV gera a chave)` (venda independente):**
   - Voltado a clientes que contratam o Macuxi FDV com **outros ERPs** (ERPs locais, ERPs em nuvem de terceiros ou via **Conector Macuxi on-premise**).
   - O **FDV é o servidor**: gera e gerencia a Chave de API com matriz de escopos granulares `<recurso>:<acao>`, preserva 100% de compatibilidade com os Conectores on-premise em produção (`integracao.v1`) e evolui o Hub (`/integracao/v1/<recurso>` + alias `/v1/<recurso>` sem colisão) para o mesmo padrão REST da ADR 0027.
2. **Modo 2 — `Conectar ao Macuxi ERP (usa chave gerada no ERP)` (ecossistema nativo Macuxi):**
   - Voltado a clientes que utilizam **Macuxi ERP + Macuxi FDV** integrados nativamente.
   - O **FDV é o consumidor**: armazena de forma cifrada (AES-256-GCM + HKDF-SHA256) a Chave de API e o segredo HMAC gerados no Macuxi ERP, consome os 14 recursos da ADR 0027 via REST delta (`GET /v1/<recurso>`) e Webhooks assinados (HMAC-SHA256), envia pedidos aprovados (`POST /v1/pedidos`) e pré-cadastros (`POST /v1/pre-cadastros`) em tempo real e injeta os dados recebidos **exatamente no mesmo pipeline interno de validação, guarda monotônica e eventos do `modules/integracao`**.

### Regra de Paridade de Tela (04/12/2026 06h25 Manaus)

A tela de configuração de integração do portal `/config` do Macuxi FDV (`apps/web/components/portal/aba-integracao.tsx`) segue a **mesma linguagem visual, estrutura de tela, tokens de `packages/ui` e regras de UX e marca** da tela `Plataforma › Integração` do Macuxi ERP:

- **Zero campo "Sentido"** (`entrada | saida`) e **zero redundância de "Nome"**: uma integração própria tem **Nome do software** (título), **Código** (`conector_id`), **Chave gerada pelo FDV** (com `CampoSegredoCopiavel` da ADR 0080 / RN-INT-23) e **Recursos e permissões** (matriz `<recurso>:<acao>` com atalhos/presets apenas na UI).
- **MENOS É MAIS** e **Botões sempre embaixo e juntos**: preenchimento horizontal antes de descer, barra única de ações no rodapé de cada bloco (ação principal à esquerda, destrutivo à direita) e barra fixa no rodapé da tela.
- **Seletor explícito de modo por empresa** no topo (`API REST do Macuxi FDV` vs. `Conectar ao Macuxi ERP`), protegido por trava transacional contra dupla origem na mesma empresa.

```mermaid
flowchart TB
  subgraph Portal["Portal /config › Integração (Paridade 1:1 com Macuxi ERP)"]
    MODO["Trava de Modo por Empresa (integracao.empresa_modo)\nhub_proprio | em_virada_validacao | consumidor_erp_rest"]
  end

  subgraph Modo1["Modo 1: API REST do Macuxi FDV (Venda Independente)"]
    EXT["ERPs Externos /\nConector On-Premise"]
    HUB["API REST do FDV\n/integracao/v1/... + alias /v1/...\nBearer + X-Macuxi-Conector-Id + Escopos\nOpenAPI 3.1"]
  end

  subgraph Modo2["Modo 2: Conectar ao Macuxi ERP (Consumidor Nativo)"]
    ERP["Macuxi ERP (ADR 0027)\nhttps://erp.macuxifdv.com.br/v1/..."]
    CLI["Worker Consumidor REST + Receptor Webhook\nAES-256-GCM + HKDF · HMAC-SHA256 ±5 min"]
  end

  subgraph CoreInt["Núcleo Único do modules/integracao (Sem Duplicar Regras)"]
    PIPE["Pipeline Canônico do FDV\nZod · Guarda Monotônica · registro_atual\npedido_fila_erp · cliente_fila_erp"]
    BUS["Outbox / Eventos de Fronteira\nintegracao.<entidade>.atualizado@1\nintegracao.pedido.retorno_erp@1\nintegracao.cliente.retorno_erp@1"]
  end

  subgraph Modulos["Demais Módulos do FDV (Fronteiras Estritas — Regra 1)"]
    DOM["Core · Catálogo · Vendedor · Gestor · Apps"]
  end

  MODO -->|"hub_proprio"| HUB
  MODO -->|"consumidor_erp_rest\n(bloqueia push legado com 409)"| CLI
  EXT <-->|"HTTPS (Chave gerada no FDV)"| HUB
  ERP <-->|"HTTPS REST Delta + Webhooks HMAC\n(Chave gerada no ERP)"| CLI
  HUB --> PIPE
  CLI -->|"Mesmo tradutor canônico"| PIPE
  PIPE --> BUS
  BUS --> DOM
  DOM -->|"vendedor.pedido.aprovado@1\ncore.cliente.pre_cadastrado@1"| PIPE
```

---

## 2. Parte 1 — Evolução da API REST Própria do Macuxi FDV (Venda Independente)

### 2.1 Prefixos de Rota (`/integracao/v1/...` Canônico + Alias `/v1/...` sem Colisão)

No `apps/api/src/app.ts` do Macuxi FDV, as rotas autenticadas por JWT dos módulos BKO/App já ocupam `/v1/<modulo>/*` (`core`, `catalogo`, `vendedor`, `promotor`, `gestor`, `pesquisa`, `treinamento`, `integracao`) e as rotas da plataforma (`/v1/saude`, `/v1/sync/*`, `/v1/plataforma/*`, `/v1/me/*`, `/v1/apps/*`, `/v1/arquivos/*`, `/v1/auditoria`).

Decisão aprovada (zero colisão no roteador Fastify, zero quebra):

1. **Prefixo canônico completo:** `/integracao/v1/<recurso>` — expõe os **17 recursos** do FDV com os mesmos nomes da ADR 0027 (incluindo `/integracao/v1/catalogo` e `/integracao/v1/catalogo/:id`), além de preservar 100% das rotas clássicas do Conector (`/integracao/v1/lotes`, `/pedidos/pendentes`, `/clientes/pendentes`, `/reconciliacoes`, `/sinal` e política de versão `426`).
2. **Alias REST curto sem colisão:** `/v1/<recurso>` — plugin Fastify encapsulado de máquina (`Authorization: Bearer` + `X-Macuxi-Conector-Id`, nunca aceita JWT de usuário):
   - **16 recursos mapeados diretamente em `/v1/<recurso>`:** `filiais`, `vendedores`, `formas-pagamento`, `prazos-pagamento`, `produtos`, `precos`, `estoque`, `clientes`, `enderecos`, `transportadoras`, `tabelas-escalonadas`, `rotas`, `pedidos`, `pre-cadastros`, `titulos`, `notas-fiscais`, além de `/v1/lotes/:id`, `/v1/lotes/:id/confirmar-inativacao`, `/v1/cursores/:entidade`, `/v1/sinal` e `/v1/openapi.json`.
   - **Resolução explícita da colisão de `catalogo`:** como `/v1/catalogo/*` pertence às rotas JWT do módulo `catalogo`, no alias curto `/v1/` a árvore do catálogo atende em **`/v1/catalogo-nos`** (e `/v1/catalogo-nos/:id`, `/v1/catalogo-nos/lotes`), enquanto `/integracao/v1/catalogo` atende com o nome curto idêntico ao da ADR 0027.

### 2.2 Catálogo Canônico dos 17 Recursos REST do FDV (`RN-INT-25`)

| # | Recurso REST | Alias `/v1/` | Entidade legada (`ENTIDADES`) | `GET` lista/delta | `GET /:id` (UUID / `ext:`) | `POST` | `PUT /:id` | `PATCH /:id` | `DELETE /:id` (lógico) | `POST /.../lotes` | Origem |
|---|---|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|---|
| 1 | `filiais` | `/v1/filiais` | `filial` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 2 | `vendedores` | `/v1/vendedores` | `vendedor` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 3 | `catalogo` | `/v1/catalogo-nos` | `catalogo_no` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 4 | `formas-pagamento` | `/v1/formas-pagamento` | `forma_pagamento` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 5 | `prazos-pagamento` | `/v1/prazos-pagamento` | `prazo_pagamento` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 (v2, ADR 0072) |
| 6 | `produtos` | `/v1/produtos` | `produto` + `produto_unidade` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ (+ `unidades`) | Alinhado ADR 0027 |
| 7 | `precos` | `/v1/precos` | `preco` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 8 | `estoque` | `/v1/estoque` | `estoque` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 9 | `clientes` | `/v1/clientes` | `cliente` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 10 | `enderecos` | `/v1/enderecos` | `cliente_endereco` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 11 | `pedidos` | `/v1/pedidos` | *(fila de pedidos)* | ✔ (`?status=aprovado`) | ✔ (+ `/retorno`) | — (`405`) | — (`405`) | ✔ (`/retorno`) | — (`405`) | — (`405`) | Alinhado ADR 0027 (FDV origina pedidos; ERP lê e retorna status/nota) |
| 12 | `pre-cadastros` | `/v1/pre-cadastros` | *(fila de clientes novos)* | ✔ (`?status=pendente`) | ✔ (+ `/retorno`) | — (`405`) | — (`405`) | ✔ (`/retorno`) | — (`405`) | — (`405`) | Alinhado ADR 0027 (FDV origina pré-cadastros; ERP lê e vincula/recusa) |
| 13 | `titulos` | `/v1/titulos` | `titulo` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Alinhado ADR 0027 |
| 14 | `notas-fiscais` | `/v1/notas-fiscais` | `nota` | ✔ | ✔ | ✔ | ✔ | — (`405`) | ✔ (cancelamento lógico) | ✔ | Alinhado ADR 0027 (no FDV é espelho comercial/meta de NF-e de ERP externo) |
| 15 | `transportadoras` | `/v1/transportadoras` | `transportadora` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Exclusivo FDV (`RF-VEN-13`) |
| 16 | `tabelas-escalonadas` | `/v1/tabelas-escalonadas` | `tabela_escalonada` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Exclusivo FDV (`RN-VEN-23`) |
| 17 | `rotas` | `/v1/rotas` | `rota` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | Exclusivo FDV (`RF-CORE-05`) |

**Regras REST unificadas com a ADR 0027 (`RN-INT-25`):**
- **Paginação e delta por cursor opaco:** `GET` aceita `cursor` (`base64url` de `{ "u": "<updated_at_iso_utc>", "i": "<uuid>" }`), `alterado_desde` (ISO-8601 UTC com `Z`), `incluir_inativos=true|false` e `limite` (`1..500`, padrão `100`), com `ORDER BY updated_at ASC, id ASC` (nunca `OFFSET`) e envelope `{ itens, proximo_cursor, tem_mais, servidor_em }`.
- **Resolução determinística de `:id`:** UUID sem prefixo busca exclusivamente a chave primária `id`; `ext:<external_id_url_encoded>` (`1..200` chars, sem caracteres de controle) busca exclusivamente `(tenant_id, entidade, external_id)` — **zero fallback silencioso**.
- **Idempotência:** `POST`/`PUT`/`PATCH` unitários e `POST /.../lotes` exigem `Idempotency-Key` (`^[A-Za-z0-9._:-]{16,128}$`, retenção 24 h; corpo divergente = `409 CONFLITO`).
- **Exclusão lógica (`DELETE`):** grava `deleted_at = now()`, `ativo = false`, propagado em deltas com `incluir_inativos=true` e reativável por `PUT /ext:<external_id>` com `ativo: true`.
- **Lotes assíncronos:** teto de **5.000 registros**, **8 MiB** e trava de inativação em massa de **30%** (`RN-INT-06`).
- **Precisão e OpenAPI 3.1:** dinheiro em centavos inteiros (`*_cents`), datas em ISO-8601 UTC com `Z` e especificação **OpenAPI 3.1** gerada deterministicamente dos schemas Zod (`GET /integracao/v1/openapi.json` e `GET /v1/openapi.json`) com verificação contra *drift* no CI.

### 2.3 Escopos Granulares `<recurso>:<acao>` e Compatibilidade 100% com Conectores On-Premise (`RN-INT-26`)

Formato canônico idêntico ao da ADR 0027: `<recurso>:<acao>`, com `<acao>` ∈ `{ ler, escrever, lote, webhook }`.

- **Presets oficiais de UI (apenas frontend; o banco persiste sempre `escopos text[]`):**
  1. **`Conector / ERP local`:** `ler, escrever, lote` nos 15 recursos de carga (10 cadastros + 3 exclusivos FDV + `titulos` + `notas-fiscais`) + `pedidos:ler, escrever` + `pre-cadastros:ler, escrever`.
  2. **`ERP Nuvem (REST)`:** todos os escopos válidos da matriz (`ler`, `escrever`, `lote` onde permitido e `webhook`) filtrados pelos módulos licenciados.
  3. **`BI somente leitura`:** `ler` em todos os 17 recursos licenciados.
  4. **`Limpar`:** matriz vazia para seleção manual.
- **Compatibilidade integral com chaves legadas (`integracao.v1`):**
  - A coluna `integracao.credencial.escopo` (`'integracao.v1'`) é preservada em `expand` e complementada por `escopos text[] NOT NULL DEFAULT array['integracao.v1']::text[]`.
  - Na avaliação de permissão (`escopoRestPermitido`), chaves contendo `'integracao.v1'` expandem automaticamente em memória para `ler, escrever, lote` nas `entidades[]` cadastradas do Conector + `pedidos:ler, escrever` e `pre-cadastros:ler, escrever` quando `recebe_pedidos = true`. Nenhum Conector em produção precisa trocar chave ou ser reinstalado.

### 2.4 Contratos e Utilitários no `@macuxi/platform-sdk`

O arquivo `packages/platform-sdk/src/api-rest-v1.ts` (puro TypeScript sem dependência de `node:*`, seguro para API, BKO Web e apps mobile/Hermes, reexportado em `packages/platform-sdk/src/index.ts`) concentra a fonte única de verdade de:
- máquina de estados de `integracao.empresa_modo` e trava `bloqueioHubPorModo` (`RN-INT-24`, `RN-INT-33`);
- catálogo dos 17 recursos, caminhos canônicos `/integracao/v1/<recurso>` e alias `/v1/<recurso>` com `/v1/catalogo-nos` (`RN-INT-25`);
- escopos `<recurso>:<acao>`, validador `escopoRestPermitido` com compatibilidade `integracao.v1` e presets oficiais (`RN-INT-26`);
- constantes HKDF (`HKDF_ERP_REST_CHAVE_API`, `HKDF_ERP_REST_WEBHOOK_SEGREDO`) e AAD de conexão ERP (`RN-INT-28`);
- `analisarIdentificadorRest`, `codificarCursorDelta`/`decodificarCursorDelta`, `verificarAssinaturaWebhookErp` (HMAC-SHA256 com comparação em tempo constante, janela anti-replay ±5 min e janela dupla 24 h — `RN-INT-30`) e `CADENCIA_DELTA_MIN_MINUTOS = 15` (`RN-INT-32`).

---

## 3. Parte 2 — Modo Consumidor Nativo: `Conectar ao Macuxi ERP`

### 3.1 Cofre Cifrado (AES-256-GCM + HKDF-SHA256) e Segurança de Saída (`RN-INT-28`)

O cofre de segredos (`packages/platform-sdk/src/cofre-segredos.ts`, ADR 0066) é estendido de forma retrocompatível com derivação **HKDF-SHA256** sobre a chave-mestra `MACUXI_CHAVE_SEGREDOS_V<n>` (fora do banco e do backup):
- **Finalidades fechadas:**
  - `HKDF_ERP_REST_CHAVE_API = 'erp_rest.chave_api@v1'` — cifra a Chave de API gerada no Macuxi ERP;
  - `HKDF_ERP_REST_WEBHOOK_SEGREDO = 'erp_rest.webhook_segredo@v1'` — cifra o segredo HMAC do Webhook (atual e anterior durante rotação de 24 h).
- **AAD obrigatório:** `integracao.conexao_erp|<tenant_id>|<conexao_id>` (minúsculas). Cifra copiada para outro tenant ou outra conexão falha na verificação da tag GCM.
- **Exibição e redação:** nenhuma rota retorna o segredo em claro; a interface exibe apenas os **8 primeiros caracteres mascarados** (`prefixo`). Revogar ou excluir a conexão anula imediatamente os campos cifrados na mesma transação por gatilho no banco.
- **Anti-SSRF:** toda chamada HTTP de saída do FDV ao ERP passa obrigatoriamente por `@macuxi/platform-sdk/http-saida` (HTTPS em produção, bloqueio de IPs privados/loopback/link-local/metadados, proteção contra DNS rebinding, sem redirecionamento entre hosts).

### 3.2 Mapeamento dos 14 Recursos da ADR 0027 para o Pipeline Único do `modules/integracao` (`RN-INT-29`)

O consumidor REST do Macuxi ERP **nunca** escreve diretamente nas tabelas de `core`, `catalogo` ou `vendedor` (Regra 1 — Fronteiras). Todos os dados recebidos passam pelo tradutor canônico puro (`modules/integracao/domain/tradutor-erp-rest.ts`) e entram no mesmo motor do Hub (`aplicar-lote.ts`, guarda monotônica, `integracao.registro_atual` e eventos `integracao.<entidade>.atualizado@1`):

| # | Recurso ADR 0027 (`/v1/...`) | Direção | Entidade interna FDV | Evento publicado → Módulo consumidor | Observação |
|---|---|---|---|---|---|
| 1 | `filiais` | ERP → FDV | `filial` | `integracao.filial.atualizado@1` → `modulo-core` | 1ª na ordem de carga (`RN-CORE-39`) |
| 2 | `vendedores` | ERP → FDV | `vendedor` | `integracao.vendedor.atualizado@1` → `modulo-core` | Vincula `filial_external_id`; respeita `RN-CORE-32` |
| 3 | `catalogo` | ERP → FDV | `catalogo_no` | `integracao.catalogo_no.atualizado@1` → `modulo-catalogo` | Árvore hierárquica |
| 4 | `formas-pagamento` | ERP → FDV | `forma_pagamento` | `integracao.forma_pagamento.atualizado@1` → `modulo-vendedor` | Código até 30 chars |
| 5 | `prazos-pagamento` | ERP → FDV | `prazo_pagamento` | `integracao.prazo_pagamento.atualizado@1` → `modulo-vendedor` | Contrato `v2` (ADR 0072) |
| 6 | `produtos` | ERP → FDV | `produto` + `produto_unidade` | `integracao.produto*.atualizado@1` → `modulo-core`/`modulo-catalogo` | `unidades[]` desdobrado no tradutor; sem `custo_cents` (`RN-CORE-18`) |
| 7 | `precos` | ERP → FDV | `preco` | `integracao.preco.atualizado@1` → `modulo-catalogo` | `preco_cents` inteiro em centavos |
| 8 | `estoque` | ERP → FDV | `estoque` | `integracao.estoque.atualizado@1` → `modulo-catalogo` | Suporta fracionário `KG`/`M` (ADR 0076) |
| 9 | `clientes` | ERP → FDV | `cliente` | `integracao.cliente.atualizado@1` → `modulo-core` | *Thin event* → `GET /v1/clientes/:id` |
| 10 | `enderecos` | ERP → FDV | `cliente_endereco` | `integracao.cliente_endereco.atualizado@1` → `modulo-core` | *Thin event* → `GET /v1/enderecos/:id` |
| 11 | `pedidos` | **FDV → ERP** + retorno | `pedido_fila_erp` + `pedido_retorno` | Consome `vendedor.pedido.aprovado@1`; publica `integracao.pedido.retorno_erp@1` | `POST /v1/pedidos` + `Idempotency-Key: pedido:<uuid>` (`RN-INT-31`) |
| 12 | `pre-cadastros` | **FDV → ERP** + decisão | `cliente_fila_erp` | Consome `core.cliente.pre_cadastrado@1` / `pre_cadastro_revisado@1`; publica `integracao.cliente.retorno_erp@1` | `POST /v1/pre-cadastros` (r1) / `PUT /v1/pre-cadastros/ext:<uuid>` (r≥2, ADR 0069) |
| 13 | `titulos` | ERP → FDV | `titulo` | `integracao.titulo.atualizado@1` → `modulo-core` | Abertos, vencidos e baixados |
| 14 | `notas-fiscais` | ERP → FDV *(somente leitura)* | `nota` | `integracao.nota.atualizado@1` → `modulo-core`/`modulo-gestor` | Somente leitura no ERP (`RN-INF-19`); ignora homologação sem `conta_como_real = true` |

> Os 3 recursos exclusivos do FDV (`transportadoras`, `tabelas-escalonadas`, `rotas`) permanecem gerenciados no BKO do FDV sem interferência do modo `Conectar ao Macuxi ERP`.

### 3.3 Receptor de Webhooks, Envio Ativo e Cadência Delta (`RN-INT-30`, `RN-INT-31`, `RN-INT-32`)

- **Receptor `POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo` (`RN-INT-30`):**
  1. localiza `conexao_erp_rest` ativa por função `SECURITY DEFINER` dedicada (`401` neutro em falha);
  2. valida `|agora_s - ts| <= 300` (anti-replay ±5 min → fora da janela: `401 ASSINATURA_EXPIRADA`);
  3. valida `HMAC-SHA256(segredo, "${ts}.${raw_body_utf8}")` em tempo constante (`timingSafeEqual`) contra o segredo atual e, durante janela dupla de 24 h, contra o segredo anterior;
  4. deduplica por `UNIQUE (tenant_id, webhook_id)` em `integracao.webhook_recebido` (`200 OK` imediato se repetido);
  5. enfileira evento interno na outbox e retorna `200 OK` rápido; para eventos *thin*, o worker consulta `GET /v1/<recurso>/:id` autenticado.
- **Envio ativo FDV → ERP (`RN-INT-31`):** pedidos aprovados saem por `POST /v1/pedidos` (`Idempotency-Key: pedido:<uuid>`, `external_id: <uuid>`), cancelamentos permitidos por `POST /v1/pedidos/ext:<uuid>/cancelar`, e pré-cadastros por `POST /v1/pre-cadastros` (r1) ou `PUT /v1/pre-cadastros/ext:<uuid>` (r≥2). Retornos chegam via webhook com fallback em `GET /v1/pedidos/ext:<uuid>/retorno` e `GET /v1/pre-cadastros/ext:<uuid>`.
- **Cadência delta (`RN-INT-32`):** piso mínimo de **15 minutos** (`CADENCIA_DELTA_MIN_MINUTOS = 15`, ADR 0066 / `RN-INT-17`), seguindo a ordem `filiais → vendedores → catalogo → formas-pagamento → prazos-pagamento → produtos → precos → estoque → clientes → enderecos → titulos → notas-fiscais` (`15 min` para `precos`, `estoque`, `pedidos` e `notas-fiscais`; `60 min` para os demais). Backoff exponencial com jitter (`1, 2, 4, 8, 16 min`, respeitando `Retry-After`); `401`/`403` pausam coletas e alertam o portal.

---

## 4. Parte 3 — Trava Anti-duplicidade, Banco de Dados (`0123+`) e Virada Segura

### 4.1 Máquina de Estados `integracao.empresa_modo` (`RN-INT-24`, `RN-INT-33`)

```mermaid
stateDiagram-v2
  [*] --> hub_proprio : Padrão da empresa
  hub_proprio --> em_virada_validacao : 1. Pausa legado no ERP\n2. Configura chave ERP no FDV\n3. Inicia validação
  em_virada_validacao --> consumidor_erp_rest : Reconciliação OK +\nPedido teste validado
  em_virada_validacao --> hub_proprio : Cancela virada (rollback)
  consumidor_erp_rest --> hub_proprio : Rollback controlado\n(pausa worker ERP antes)
```

| Operação | `hub_proprio` | `em_virada_validacao` | `consumidor_erp_rest` |
|---|---|---|---|
| Hub FDV — escrita nos 14 recursos alinhados ao ERP | ✔ Permitido | ⛔ **`409 EM_VIRADA_VALIDACAO`** | ⛔ **`409 MODO_CONSUMIDOR_ERP_ATIVO`** |
| Hub FDV — leitura (`GET`) e `POST /sinal` | ✔ Permitido | ✔ Permitido | ✔ Permitido (com aviso de modo migrado) |
| Hub FDV — 3 recursos exclusivos (`transportadoras`, `tabelas-escalonadas`, `rotas`) | ✔ Permitido | ✔ Permitido | ✔ Permitido |
| Consumidor REST do ERP — leitura/reconciliação | ⛔ Parado | ✔ Validação/paridade | ✔ Ativo (delta + webhooks) |
| Consumidor REST do ERP — envio de pedidos/pré-cadastros | ⛔ Parado | 🧪 Somente teste do operador | ✔ Automático por evento |

### 4.2 Impacto no Banco de Dados (Migrações `0123+`, dono `banco-dados`, Regra 5 + RLS)

Todas as tabelas novas seguem a Regra 5 (`id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`, `external_id`), ativam `ENABLE/FORCE ROW LEVEL SECURITY` (`isolamento_tenant`) e não criam FKs para outros schemas:
- **Migração `0123`:** `integracao.empresa_modo` (1 linha viva por tenant; ausência = `hub_proprio`), evolução aditiva `integracao.credencial.escopos text[] NOT NULL DEFAULT array['integracao.v1']::text[]`, `integracao.idempotencia_api`, índice delta `registro_atual_delta_ix (tenant_id, entidade, updated_at, id)` e atualização de `integracao.autenticar_chave`.
- **Migração `0124`:** `integracao.conexao_erp_rest` (com gatilho anulando campos cifrados ao inativar/excluir e `REVOKE ALL FROM macuxi_leitura`), `integracao.erp_cursor`, `integracao.webhook_recebido` (`UNIQUE (tenant_id, webhook_id)`) e função `SECURITY DEFINER` `integracao.autenticar_webhook_erp`.
- `integracao.conector_api` e `integracao.credencial_erp` (migração `0094`, ADR 0066) permanecem intocadas para adaptadores de ERPs terceiros.

### 4.3 Roteiro de Virada Empresa a Empresa e Rollback `< 3 min` (`RN-INT-33`)

Para uma empresa fictícia de exemplo (`Autopeças Exemplo Ltda` / código `EXEMPLO-AP`):
1. Criar Chave de API (preset `Macuxi FDV`) e assinatura de Webhook no Macuxi ERP apontando para `https://api.macuxifdv.com.br/integracao/v1/webhooks/macuxi-erp/EXEMPLO-AP`.
2. Pausar a "Conexão legada (Hub FDV)" no Macuxi ERP e aguardar drenagem dos lotes em trânsito.
3. No portal `/config › Integração` do FDV, iniciar virada (`em_virada_validacao`, ativando `409 EM_VIRADA_VALIDACAO` no Hub), cadastrar URL, código, Chave de API e Segredo HMAC, e executar **Testar conexão** + teste de webhook (`200 OK`).
4. Executar reconciliação por `external_id` e contagens de ativos (tolerância zero para divergência) gravando watermarks iniciais.
5. Validar 1 ciclo completo de pedido e retorno sem duplicidade.
6. Promover para `consumidor_erp_rest` (auditado em `plataforma.auditoria`, ativando `409 MODO_CONSUMIDOR_ERP_ATIVO`).
7. Após 7 dias estáveis sem divergência, revogar a credencial legada no ERP.
8. **Rollback (< 3 min):** reverter para `hub_proprio` pausa imediatamente o worker consumidor e a recepção de webhooks antes de liberar novamente o Hub `/integracao/v1`, reativando a conexão legada no ERP sem perda nem duplicação.

---

## 5. Plano de Entrega em 6 Fases (`expand → migrate → contract`)

| Fase | Estágio | Objetivo | Donos principais | Zero-Downtime |
|---|---|---|---|---|
| **Fase 1** | `expand` | Docs 02/03/06, ADR 0089, contratos/utilitários `api-rest-v1` no SDK, cofre HKDF e migrações `0123`/`0124` | `gerente-projetos`, `engenheiro-software`, `banco-dados`, `testes` | 100% aditivo |
| **Fase 2** | `expand` | API REST própria do FDV (`/integracao/v1/<recurso>` + alias `/v1/<recurso>` com `/v1/catalogo-nos`), escopos, trava `409` e OpenAPI 3.1 | `modulo-integracao`, `engenheiro-software`, `testes` | Rotas clássicas do Conector intactas |
| **Fase 3** | `expand` | Consumidor REST do Macuxi ERP (worker delta, tradutor canônico, receptor de webhooks HMAC, envio de pedidos e pré-cadastros) | `modulo-integracao`, `engenheiro-software`, `testes` | Só executa para empresas fora de `hub_proprio` |
| **Fase 4** | `expand` | Nova tela `/config › Integração` com paridade 1:1 com Macuxi ERP (simulação prévia 1366/390 px, MENOS É MAIS, Botões embaixo e juntos) | `designer-ux`, `design-de-marca`, `engenheiro-apps`, `modulo-integracao`, `corretor-redundancias`, `testes` | Aprovação visual prévia obrigatória |
| **Fase 5** | `migrate` | Virada controlada empresa a empresa (piloto → produção, monitoramento de 7 dias por empresa) | `gerente-projetos`, `modulo-integracao`, `testes` | Rollback individual < 3 min |
| **Fase 6** | `contract` | Limpeza de estados/telas transitórios de virada (preservando 100% do modo `API REST do Macuxi FDV` e Conector on-premise) | `gerente-projetos`, `engenheiro-software`, `modulo-integracao`, `engenheiro-apps`, `corretor-redundancias`, `testes` | Só após ≥ 30 dias estáveis + autorização |

---

## 6. Alternativas Consideradas

- **Manter `/v1/catalogo` no alias REST do FDV:** recusada — colidiria diretamente com as rotas JWT existentes de `modulo-catalogo` (`/v1/catalogo/produtos`, `/busca`, `/hierarquia`). O alias `/v1/catalogo-nos` elimina a colisão enquanto `/integracao/v1/catalogo` preserva o nome idêntico ao da ADR 0027.
- **Criar um segundo pipeline de escrita direta nas tabelas de `core`/`catalogo`/`vendedor` para o consumidor do ERP:** recusada — violaria a Regra 1 (Fronteiras) e duplicaria regras de validação, guarda monotônica e eventos.
- **Reaproveitar `integracao.conector_api` / `credencial_erp` (ADR 0066) para o Macuxi ERP:** recusada — mistura adaptadores heterogêneos de ERPs terceiros com o contrato canônico da ADR 0027 e com a rotação dupla de segredo de webhook.
- **Permitir convivência simultânea de escrita pelo Hub e pelo consumidor ERP na mesma empresa:** recusada — gera risco estrutural de duplicação de pedidos e sobrescrita fora de ordem. A trava `409` em `integracao.empresa_modo` elimina o risco por construção.

## 7. Consequências

- O Macuxi FDV passa a atender simultaneamente a venda independente (com API REST moderna e compatibilidade integral com Conectores on-premise) e a integração nativa com o Macuxi ERP (com delta resiliente e webhooks em tempo real).
- A tela de integração do FDV alcança paridade visual e estrutural com a do Macuxi ERP, eliminando "Sentido" e redundância de "Nome".
- Nenhuma credencial legada ou Conector em produção sofre quebra nas Fases 1 a 6; o modo `API REST do Macuxi FDV` permanece como produto estratégico permanente.
