# ADR 0095 — Estudo Arquitetural: MCP Server Macuxi (Exposição Segura de Tools e Resources sobre a API REST v1)

- **Status:** Proposta (Estudo / Desenho — Benchmark Mercos; implementação programada para fase dedicada após aprovação do dono do produto)
- **Data:** 06/12/2026 (05h21 Manaus, UTC−4)
- **Autor:** `engenheiro-software`
- **Relacionadas / Evolui:**
  - ADR 0004 / ADR 0073 (permissões por perfil e catálogo de ações);
  - ADR 0080 (chaves de API cifradas e política de segredos);
  - ADR 0089 (API REST oficial `/integracao/v1` e escopos `<recurso>:<acao>`);
  - ADR 0090 (Assistente IA, orçamento, cotas por empresa/usuário e telemetria LGPD).

---

## 1. Contexto e Problema

Empresas usuárias do **Macuxi FDV** e parceiros de integração cada vez mais operam copilotos, agentes de atendimento e fluxos de automação via **Model Context Protocol (MCP)**. Sem uma porta oficial e governada, integrações de IA tendem a:
- pedir chaves administrativas amplas demais;
- fazer scraping ou consultas SQL diretas fora das regras de negócio e RLS;
- vazar dados sensíveis (custo de produto, dados pessoais de clientes, chaves de API) para prompts ou logs de terceiros.

Este estudo desenha o **MCP Server Macuxi** como uma camada fina e segura sobre as **rotas oficiais da API REST v1** (`/v1` e `/integracao/v1`), reutilizando 100% da autenticação, RLS, escopo de carteira, permissões de perfil e licenças de módulo já auditados na plataforma.

---

## 2. Princípio Arquitetural Central: Zero Acesso Direto ao Banco

O **MCP Server Macuxi NUNCA conecta diretamente ao PostgreSQL.**

```text
[Cliente MCP (Claude / Copilot / Agente do Cliente)]
        │  JSON-RPC 2.0 sobre Streamable HTTP (TLS) ou stdio local
        ▼
[MCP Server Macuxi (apps/mcp ou plugin dedicado)]
        │  HTTPS interno com Bearer Token scoped (usuário ou chave de integração)
        ▼
[Macuxi API REST v1 (Fastify — apps/api)]
        │  Autenticação -> Licença do módulo -> Perfil/Permissão -> Carteira -> RLS (macuxi_app)
        ▼
[PostgreSQL (FORCE ROW LEVEL SECURITY)]
```

Com isso, **toda invariant de segurança do FDV é herdada automaticamente**:
1. **RLS por tenant:** o token recebido na sessão MCP só opera no `tenant_id` autenticado.
2. **Carteira e hierarquia (ADR 0081):** um vendedor conectado ao MCP só consulta clientes e pedidos da própria carteira; um supervisor vê sua equipe; o gestor vê sua regional.
3. **Licença de módulo (RN-CORE-01):** se a empresa não contratou `pesquisa`, `treinamento` ou `promotor`, as tools correspondentes nem são anunciadas no `tools/list` e retornam `403` na API.
4. **Regra 7 (Promotor):** usuário com cargo `promotor` nunca recebe tools de criação/edição/consulta de pedidos, preço ou verba.
5. **Proteção de dado interno:** custo de produto (`custo_cents`), senha, hash de credencial e segredos nunca são retornados pela API REST de usuário/integração e, portanto, jamais chegam ao contexto do modelo.

---

## 3. Autenticação, Escopos e Governança de Credenciais

### 3.1. Dois perfis de credencial MCP (ambos com escopo explícito)

| Perfil | Origem do token | Uso típico | Escopo padrão |
|---|---|---|---|
| **Usuário (OAuth 2.1 / Bearer de sessão curta com PKCE)** | Login do próprio usuário do FDV (`vendedor`, `supervisor`, `gerente`, `administrativo`) com consentimento explícito dos escopos MCP | Copiloto comercial pessoal no Claude/ChatGPT/IDE | Herda exatamente as permissões do perfil, a carteira e as filiais do usuário; **somente leitura por padrão** (`mcp:ler`). |
| **Integração Scoped (Chave de API dedicada)** | Emitida no BKO/Portal por admin com ação `conector.gerenciar` (mesmo padrão da ADR 0080/0089) | Agentes de backoffice, automação de pré-atendimento e consultas ERP | Restrita à lista explícita de escopos `<recurso>:ler` (e, quando autorizado expressamente, `<recurso>:escrever`), com validade configurável e revogação imediata. |

### 3.2. Trava de escrita segura (Human-in-the-Loop)

- **Leitura por padrão:** na Fase 1 do MCP Server, 100% das tools públicas são **somente leitura** (`readOnlyHint: true`, `destructiveHint: false`).
- **Ações de escrita (Fase 2, opt-in por tenant):**
  - Nunca executam operações destrutivas (excluir cliente, cancelar NF, alterar permissão ou credencial — **permanentemente proibidas via MCP**).
  - Criação de rascunho de pedido (`criar_rascunho_pedido`) só cria no estado `draft` (nunca aprova nem envia ao ERP automaticamente), exige `Idempotency-Key` obrigatória e passa por 100% das validações do `domain` de `vendedor` (preço mínimo, valor mínimo do prazo, categorias liberadas, crédito).

---

## 4. Catálogo Inicial de Tools e Resources (v1)

### 4.1. Tools (somente leitura na v1)

| Tool MCP | Rota oficial chamada | Permissão / Escopo exigido | Proteções aplicadas |
|---|---|---|---|
| `buscar_produtos` | `GET /v1/catalogo/produtos` | `catalogo:ler` + licença `catalogo` | Respeita tabela de preço do cliente, filial e restrição de categorias liberadas (`0134`); sem `custo_cents`. |
| `consultar_estoque_produto` | `GET /v1/catalogo/estoque` | `catalogo:ler` + licença `catalogo` | Filtra pelas filiais permitidas ao usuário; exibe previsão de chegada (`previsao_chegada_em`). |
| `consultar_hashes_fotos_produto` | `GET /integracao/v1/produtos/:id/fotos-hash` | `produtos:ler` (integração) | Retorna apenas `ordem`, `principal`, `sha256` e `arquivo_id`; sem URLs assinadas nem dados privados. |
| `buscar_clientes` | `GET /v1/core/clientes` | `cliente:ler` | Respeita carteira do usuário e mascara campos LGPD desnecessários no resumo. |
| `consultar_posicao_financeira_cliente` | `GET /v1/core/clientes/:id/financeiro` | `cliente:ler` + `financeiro:ler` | Limite, disponível, NCC (`credito_devolucao_cents`) e títulos em aberto; auditado. |
| `listar_pedidos` | `GET /v1/vendedor/pedidos` | `pedido:ler` + licença `vendedor` | Bloqueado para `promotor` (Regra 7); inclui `posicao_operacional`, críticas e cortes. |
| `detalhar_pedido` | `GET /v1/vendedor/pedidos/:id` | `pedido:ler` + licença `vendedor` | Inclui itens, notas faturadas ativas/estornadas e histórico de status. |
| `simular_elegibilidade_prazo` | `POST /v1/vendedor/prazos/simular` | `pedido:ler` + licença `vendedor` | Valida `valor_minimo_cents` (sem ST/IPI) e informa diferença faltante para liberar prazos maiores. |

### 4.2. Resources (somente leitura)

- `macuxi://tenant/politicas-comerciais` — resumo não-sensível das regras comerciais ativas (valor mínimo por filial, regras de frete CIF, lista de formas/prazos ativos com `valor_minimo_cents`).
- `macuxi://catalogo/arvore-categorias` — árvore de categorias ativas (`catalogo.catalogo_no`) para navegação contextual sem alucinação de códigos.

---

## 5. Auditoria, Cotas e Proteção Anti-Vazamento (LGPD)

1. **Auditoria obrigatória (`plataforma.auditoria`):** toda chamada de tool propaga `X-Request-Id`, `X-Macuxi-Canal: mcp` e `X-Macuxi-Mcp-Tool: <nome>` até a API, gravando trilha imutável com `tenant_id`, `usuario_id` (ou `conector_id`), tool, status HTTP e latência — **sem gravar payload com dado pessoal (LGPD)**.
2. **Redação automática (camada de saída):** toda resposta do MCP Server passa pelo sanitizador compartilhado (`packages/platform-sdk/src/segredos-log.ts`) e por uma lista branca estrita de campos Zod por tool, garantindo que campos extras eventualmente adicionados na API nunca vazem acidentalmente para um LLM externo.
3. **Rate limiting e cotas (ADR 0090):**
   - Limite de requisições por minuto por credencial/usuário (padrão `60 req/min`, burst `15`).
   - Teto de paginação por chamada MCP (`limit <= 50` itens) para evitar exfiltração em massa da base de clientes ou catálogo via prompt injection.
   - Controle de ativação por empresa (`empresa.mcp_ativo`, padrão `false`): nenhuma empresa tem acesso MCP habilitado sem consentimento explícito do admin no BKO/Portal.
4. **Defesa contra Prompt Injection:**
   - Campos de texto livre vindos do ERP ou do campo (`observacao`, `motivo_recusa`, `nome_fantasia`) são devolvidos em estrutura JSON tipada com metadado de campo de dados (nunca concatenados em instruções de sistema).
   - Tools com efeito colateral ficam desabilitadas por padrão e exigem confirmação humana fora do fluxo automático do modelo.

---

## 6. Consequências

- **Positivas:** posiciona o Macuxi FDV na fronteira de integrações com IA (paridade e vantagem competitiva sobre o mercado) mantendo 100% das travas de segurança multi-tenant, LGPD, carteira e licenciamento da plataforma.
- **Custos / Trade-offs:** o hop HTTP extra entre MCP Server e API adiciona poucos milissegundos de latência interna, amplamente compensados pela eliminação de duplicação de regras de autorização e risco de bypass de RLS.
- **Próximos passos (quando aprovado pelo dono do produto):** criar pacote `apps/mcp` com transporte Streamable HTTP + OAuth 2.1/Bearer scoped, catálogo inicial das 8 tools somente leitura e painel de ativação/auditoria MCP no BKO.
