# ADR 0096 — Embutir `arvore_catalogo` em `produtos` e remover o recurso REST separado `catalogo`

- **Status:** Aceita e implantada (estratégia Expand → Migrate → Contract; alinhada à ADR 0035 do Macuxi ERP)
- **Data:** 07/12/2026 (00h00 Manaus, UTC−4)
- **Autor:** `engenheiro-software`
- **Relacionadas / Evolui:**
  - ADR 0035 do Macuxi ERP (`arvore_catalogo` embutida em `produtos` e remoção do recurso REST separado `catalogo`);
  - ADR 0089 (API REST do Macuxi FDV e Consumidor Nativo do Macuxi ERP — emendada por esta ADR);
  - ADR 0092 (Modo 3 — compatibilidade Plug-and-Play);
  - `RF-CAT-04`, `RF-INT-07..12`, `RN-INT-24..33`.

---

## 1. Contexto e Motivação ("MENOS É MAIS")

Na consolidação da API REST do Macuxi FDV e do Consumidor Nativo do Macuxi ERP (ADR 0089), a arquitetura adotou o princípio **"MENOS É MAIS"** para reduzir a fricção de integração de ERPs terceiros e do próprio Macuxi ERP: estruturas hierárquicas ou auxiliares fortemente acopladas a um cadastro principal trafegam embutidas nele, eliminando dependências topológicas artificiais entre cargas separadas (como já ocorre com `unidades` embutidas em `produtos` e `enderecos` embutidos em `clientes` no consumidor REST do ERP).

Entretanto, a árvore de catálogo (`catalogo_no`) ainda era exposta como um recurso REST independente (`/integracao/v1/catalogo` com alias especial `/v1/catalogo-nos` para evitar colisão com `/v1/catalogo/*` do BKO e dos apps), exigindo:

1. Gerenciamento manual de identificadores externos artificiais (`external_id`, `pai_external_id`) para cada pasta/categoria;
2. Sincronização prévia em ordem topológica (`pais` antes de `filhos`) antes do envio de `produtos`;
3. Quatro escopos extras (`catalogo:ler`, `catalogo:escrever`, `catalogo:lote`, `catalogo:webhook`), um cursor delta adicional no consumidor ERP e um alias de exceção `/v1/catalogo-nos`.

Com a publicação da **ADR 0035 no Macuxi ERP**, o ERP passou a embutir `arvore_catalogo` (`1..8` níveis) diretamente no payload de `produtos` e removeu o recurso REST separado `catalogo`. Esta ADR formaliza a mesma evolução no **Macuxi FDV**, preservando a navegação rápida (`< 50 ms`) no banco de dados e a retrocompatibilidade com Conectores on-premise legados e o Modo 3.

---

## 2. Decisão

### 2.1. Campo `arvore_catalogo` (`1..8` níveis) embutido em `produtos`

O contrato de `ProdutoBase` (`modules/integracao/contracts/entidades.ts`, exposto no OpenAPI 3.1 da API REST v1 e no consumidor REST do Macuxi ERP) inclui o campo opcional:

```ts
arvore_catalogo: z.array(z.string().trim().min(1).max(120)).max(8).nullish();
```

**Semântica idempotente:**

| Valor recebido em `arvore_catalogo` | Comportamento no `modulo-catalogo` |
|---|---|
| `undefined` (campo ausente) | Mantém o vínculo atual do produto na árvore (ou usa `catalogo_no_external_id` legado quando informado — prioridade 2). |
| `null` ou `[]` (array vazio) | Desvincula o produto da árvore (`catalogo.produto_no`) e aciona a limpeza automática de nós órfãos. |
| `["Nivel 1", ..., "Nivel N"]` (`1 <= N <= 8`) | Executa upsert hierárquico determinístico dos níveis `1..N` (cada segmento com `trim()`, `1..120` caracteres) e vincula o produto ao último segmento (`Nivel N`) — prioridade 1. |

### 2.2. Tabelas internas preservadas (`< 50 ms`)

As tabelas relacionais **`catalogo.catalogo_no`** e **`catalogo.produto_no`** permanecem intactas no PostgreSQL (com RLS por `tenant_id` e índices hierárquicos):

- O BKO, o sync offline-first (pacotes SQLite) e os apps Campo e Gestão continuam navegando diretamente sobre `catalogo.catalogo_no` e `catalogo.produto_no`, mantendo o alvo de latência **`< 50 ms`** sem alteração no formato dos pacotes nem no código mobile;
- Nenhuma coluna ou índice de navegação de catálogo é removido.

### 2.3. Upsert hierárquico determinístico e limpeza de nós órfãos (`modulo-catalogo`)

Implantado no PR #1235 (`modulo-catalogo`):

- **Planejamento puro (`modules/catalogo/domain/erp.ts`):** `planejarSegmentosArvoreCatalogo` e `planejarProdutoNoDoErp` geram códigos e `external_id` determinísticos no prefixo **`ARV:`** para até 8 níveis (`120` chars por segmento), com prioridade 1 para `arvore_catalogo` e prioridade 2 para `catalogo_no_external_id` legado;
- **Upsert idempotente (`modules/catalogo/api/consumidores-erp.ts`):** `garantirNoSegmento` e `garantirArvore` fazem upsert por `(pai_id, codigo)`, reativando nós inativos preservando o UUID;
- **Limpeza automática de órfãos:** `limparNosOrfaos` percorre de baixo para cima os ancestrais de nós cujo `external_id LIKE 'ARV:%'` quando um produto é movido ou desvinculado, removendo apenas nós sem produtos nem filhos ativos e preservando integralmente ancestrais em uso, nós legados de Conectores e nós manuais.

### 2.4. Remoção do recurso REST separado `catalogo` (Contract em `@macuxi/platform-sdk` e `apps/api`)

O recurso REST separado `'catalogo'` é removido definitivamente do contrato oficial da API REST v1 do FDV (`packages/platform-sdk/src/api-rest-v1.ts`):

- Removido de `RECURSOS_ALINHADOS_ADR_0027` (**14 → 13** recursos alinhados ao ERP);
- Removido de `RECURSOS_API_REST_FDV` (**17 → 16** recursos REST oficiais: 13 alinhados + 3 exclusivos FDV);
- Removido de `ORDEM_DELTA_RECURSOS_ERP` (**12 → 11** recursos na ordem delta canônica; no agendador do worker sem `enderecos`, **11 → 10** recursos);
- Removido de `METADADOS_RECURSOS_REST_FDV` e de `ESCOPOS_API_REST_FDV_VALIDOS` (**66 → 62** escopos granulares válidos: 14 recursos com lote × 4 + 2 filas × 3);
- Removido o alias especial `/v1/catalogo-nos` (`MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO`): com a saída de `catalogo`, não existe mais colisão com `/v1/catalogo/*` do BKO/App, e todos os **16** recursos mapeiam 1:1 para `/v1/<recurso>`;
- Descrições dos `PRESETS_ESCOPOS_REST_FDV` atualizadas para refletir os **16** recursos oficiais;
- Banco de dados (`banco-dados`, PR #1236 — migração `0139_integracao_remover_catalogo_rest.{up,down}.sql`): remove escopos `catalogo:*` de `integracao.credencial` (preservando `integracao.v1` intacta e aplicando fallback `produtos:ler` se esvaziar), remove cursores `recurso = 'catalogo'` de `integracao.erp_cursor` e recria a constraint `erp_cursor_recurso_valido` com os 13 recursos ativos;
- Módulo `integracao` (`modulo-integracao`, PR #1238): adiciona `arvore_catalogo` em `ProdutoBase`, propaga no consumidor REST do ERP, remove `'catalogo'` da matriz de escopos no BKO e do documento OpenAPI 3.1.

**Impacto consolidado na API REST v1 do FDV:**

| Dimensão da API REST v1 (FDV) | Antes (ADR 0089) | Depois (ADR 0096) | Delta |
|---|---:|---:|---|
| Recursos alinhados ao ERP (`RECURSOS_ALINHADOS_ADR_0027`) | **14** | **13** | −1 (`catalogo`) |
| Recursos exclusivos do FDV (`RECURSOS_EXCLUSIVOS_FDV`) | **3** | **3** | 0 |
| Total de recursos REST (`RECURSOS_API_REST_FDV`) | **17** | **16** | −1 (`catalogo`) |
| Ordem delta ERP → FDV (`ORDEM_DELTA_RECURSOS_ERP`) | **12** | **11** | −1 (`catalogo`) |
| Recursos delta no worker (`RECURSOS_DELTA_CONSUMIDOR_ERP`) | **11** | **10** | −1 (`catalogo`) |
| Escopos granulares válidos (`ESCOPOS_API_REST_FDV_VALIDOS`) | **66** | **62** | −4 (`catalogo:*`) |
| Alias excepcional `/v1/catalogo-nos` | **Sim** | **Removido** | 100% 1:1 em `/v1/<recurso>` |

### 2.5. Preservação do protocolo legado `catalogo_no` (Conectores antigos e Modo 3)

Para não quebrar nenhum Conector on-premise em produção nem o Modo 3 (ADR 0092):

- `'catalogo_no'` permanece em `ENTIDADES_LEGADAS_HUB_FDV` e nos contratos de lotes legados do Hub;
- Em `MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV`, **`catalogo_no` passa a mapear para `'produtos'`** (mesmo padrão já adotado por `produto_unidade: 'produtos'`);
- Com isso:
  - chaves legadas com escopo `integracao.v1` e chaves granulares com `produtos:lote`/`produtos:escrever` continuam autorizando cargas legadas de `catalogo_no` no Hub (`rotas-lotes.ts`);
  - a trava anti-duplicidade `bloqueioHubPorModo` continua retornando HTTP `409` (`MODO_CONSUMIDOR_ERP_ATIVO` / `EM_VIRADA_VALIDACAO` / `MODO_COMPAT_MAXPEDIDO_ATIVO`) para tentativas de escrita legada em `catalogo_no` quando a empresa estiver no Modo 2 ou Modo 3;
  - `resolverRecursoRestFdv('catalogo-nos')` e `resolverRecursoRestFdv('catalogo')` passam a retornar `null`, enquanto `resolverRecursoRestFdv('catalogo_no')` retorna `'produtos'`.

---

## 3. Sequência de Implantação (Expand → Migrate → Contract)

1. **PR #1235 (`modulo-catalogo`):** upsert hierárquico determinístico (`ARV:*`) de `arvore_catalogo` e limpeza automática de nós órfãos em `catalogo.catalogo_no` / `catalogo.produto_no`;
2. **PR #1236 (`banco-dados`):** migração `0139_integracao_remover_catalogo_rest.{up,down}.sql` limpando `catalogo:*` das credenciais e `'catalogo'` de `integracao.erp_cursor`;
3. **PR #1238 (`modulo-integracao`):** `arvore_catalogo` em `ProdutoBase`, propagação no consumidor REST do ERP e remoção de `catalogo` da matriz do BKO e do OpenAPI REST v1;
4. **PR Contract (`engenheiro-software` — esta ADR):** publicação da ADR 0096, remoção definitiva de `'catalogo'` e `/v1/catalogo-nos` em `packages/platform-sdk/src/api-rest-v1.ts`, mapeamento `catalogo_no -> 'produtos'` em `MAPA_ENTIDADE_LEGADA_PARA_RECURSO_FDV` e validação do agendador `apps/api/src/consumidor-erp-agendador.ts`.

---

## 4. Consequências

### Positivas
- **Paridade total com a ADR 0035 do Macuxi ERP:** menos um recurso, menos quatro escopos, menos um cursor delta e zero exceções de alias em `/v1/<recurso>`;
- **Zero regressão nos apps e no BKO:** `catalogo.catalogo_no` e `catalogo.produto_no` seguem intactos (`< 50 ms`), e o consumidor de catálogo mantém os nós organizados sem órfãos;
- **Retrocompatibilidade garantida:** Conectores on-premise antigos (`catalogo_no` / `integracao.v1`) e o Modo 3 continuam operando sem interrupção, mantendo o bloqueio 409 anti-duplicidade no Modo 2.

### Riscos e Mitigações
- **Chaves de API granulares antigas contendo apenas `catalogo:*`:** mitigado pela migração `0139`, que aplica fallback seguro `produtos:ler` quando a remoção de `catalogo:*` esvaziaria o array `escopos` (preservando a constraint `credencial_escopos_validos`);
- **Integradores externos chamando `/v1/catalogo-nos` ou `/integracao/v1/catalogo`:** mitigado pela documentação OpenAPI atualizada (`arvore_catalogo` em `ProdutoPayload`) e pela preservação silenciosa de `catalogo_no` nas rotas legadas de lote para Conectores antigos.
