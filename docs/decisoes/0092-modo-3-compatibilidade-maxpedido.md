# ADR 0092 — Modo 3 de Integração: Compatibilidade Plug-and-Play maxPedido (MáximaTech v2026.10.08) e Pacote WinThor

- **Status:** Aprovada pelo dono do produto (05/12/2026) — em implementação (Frente F)
- **Data:** 05/12/2026 21h54 (Manaus, UTC−4)
- **Frente / Escopo:** Frente F — Modo 3: Compatibilidade Plug-and-Play maxPedido (MáximaTech) no **Macuxi FDV (`aloirr/macuxifdv`)**
- **Autores:** `engenheiro-software` (arquitetura, protocolo, contratos e segurança) · `designer-ux` · `design-de-marca` · `corretor-redundancias`
- **Evolui:**
  - **ADR 0089** (`docs/decisoes/0089-api-rest-fdv-e-consumidor-macuxi-erp.md`) — API REST do FDV, Consumidor Nativo e Trava Anti-duplicidade `integracao.empresa_modo`;
  - **ADR 0013 / ADR 0016** — Hub `/integracao/v1` e pipeline canônico de lotes/retornos;
  - **ADR 0040** — Filiais (`core.filial`);
  - **ADR 0066** — Cofre de segredos AES-256-GCM + HKDF-SHA256;
  - **ADR 0069** — Reenvio de pré-cadastro com histórico e revisão (`cliente_fila_erp`);
  - **ADR 0072** — Prazos de pagamento `v2`;
  - **ADR 0081** — Hierarquia comercial (`supervisor_external_id`, `gerente_external_id`);
  - **Migração `0127`** — Cliente com 3 endereços embutidos e códigos IBGE (`codigo_uf`, `codigo_municipio`), Produto com **Caixa Master** (`caixa_master_unidade`, `caixa_master_quantidade`, `caixa_master_ean`) e Preço por Produto + `unidade` com fallback automático;
  - **Migração `0129` (T-0240 + T-0242)** — Crédito de devolução/NCC (`credito_devolucao_cents`) e retorno operacional completo (`posicao_operacional`, `criticas`, `itens_cortados`).
- **Novos requisitos e regras propostos:** `RF-INT-13` a `RF-INT-16` (`docs/produto/02-modulos-e-requisitos.md`) e `RN-INT-34` a `RN-INT-41` (`docs/produto/03-regras-de-negocio.md`).

---

## 1. Contexto e Decisão Arquitetural

A **ADR 0089** estruturou o `modules/integracao` do Macuxi FDV sobre dois modos mutuamente exclusivos (`hub_proprio` e `consumidor_erp_rest`), ambos convergindo para o mesmo motor interno de ingestão, guarda monotônica e eventos de fronteira.

No mercado brasileiro de distribuição e autopeças, grande parte das distribuidoras que operam **TOTVS WinThor** (ou ERPs com o integrador MáximaTech já instalado) possui em produção o serviço de integração da família **maxPedido (especificação REST v2026.10.08)** configurado com apenas dois parâmetros de apontamento: `URL_API_ENTRADA` e `URL_API_SAIDA`, mais `login` e `password`.

Para habilitar migração **plug-and-play em minutos**, sem exigir desenvolvimento customizado no cliente e sem contaminar o domínio limpo do Macuxi FDV, esta ADR decide adicionar o **Modo 3 — `compatibilidade_maxpedido`** e entregar o **Pacote WinThor pronto (`db/conector/views-winthor.sql`)**:

1. **Zero contaminação do núcleo (Regra 1):** toda a gramática, tipagem frouxa, grafias legadas (`Sucess`, `Usuaris`, `CODUSUR`, `PVENDA1`, `String JSON`, floats `NUMBER(18,6)`) e regras de staging residem **exclusivamente** em `modules/integracao/compat/maxpedido/`. Os módulos `core`, `catalogo`, `vendedor`, `promotor`, `gestor`, `pesquisa` e `treinamento` continuam recebendo exatamente os mesmos eventos canônicos `@1` definidos na ADR 0089.
2. **Exclusividade transacional por empresa (`integracao.empresa_modo`):** o valor `'compatibilidade_maxpedido'` integra a máquina de estados existente com trava `409 Conflict` bloqueando escritas simultâneas pelos outros modos enquanto ativo.
3. **Aderência literal ao protocolo v2026.10.08:** prefixo único `/compat/maxpedido` (aceitando com e sem `/api/v1`), `POST /Login` com `Sucess` (um `c`) e JWT dedicado com escopo fechado, compressão GZIP/Brotli com trava anti-zip-bomb de 10 MB pós-descompressão, 100% dos 111 endpoints do PDF respondendo `200 OK` (ativos traduzidos + escudo passivo com telemetria sem PII), e saída passiva `StatusPedidos`, `StatusCriticas` e `StatusClientes` mapeada via IDs `BIGINT ↔ UUID` por tenant.
4. **Pacote WinThor pronto (`db/conector/views-winthor.sql`):** conjunto completo de views somente leitura sobre Oracle WinThor para clientes que desejam subir pelo Conector Macuxi em 15 minutos, alinhado aos 3 endereços IBGE, Caixa Master e Preço por Unidade.

```mermaid
flowchart TB
  subgraph Portal["Portal /config › Empresa › Integração"]
    MODO["integracao.empresa_modo (Trava Transacional 409)\nhub_proprio | em_virada_validacao | consumidor_erp_rest | compatibilidade_maxpedido"]
  end

  subgraph Modo1["Modo 1: API REST / Conector (hub_proprio)"]
    HUB["/integracao/v1/* + /v1/*\nBearer + X-Macuxi-Conector-Id"]
  end

  subgraph Modo2["Modo 2: Consumidor Externo (consumidor_erp_rest)"]
    CLI["Worker REST Delta + Webhooks HMAC"]
  end

  subgraph Modo3["Modo 3: Compatibilidade maxPedido (compatibilidade_maxpedido)"]
    INT["Integrador MáximaTech v2026.10.08\nURL_API_ENTRADA = URL_API_SAIDA = https://api.macuxifdv.com.br/compat/maxpedido"]
    ADAPT["modules/integracao/compat/maxpedido/\nLogin (Argon2id + JWT compat) · GZIP/Brotli <= 10 MB\nNormalizador MAIÚSCULO · Staging Preço/IBGE/Caixa Master\nEscudo Anti-Quebra (111 endpoints 200 OK) · Mapa BIGINT ↔ UUID"]
  end

  subgraph CoreInt["Pipeline Canônico Único (modules/integracao — ADR 0089)"]
    PIPE["aplicar-lote.ts · Zod (SCHEMA_REGISTRO)\nCentavos inteiros · UTC · Guarda Monotônica · registro_atual\npedido_fila_erp · pedido_retorno (T-0242) · cliente_fila_erp"]
    BUS["Outbox / Eventos Canônicos @1\nintegracao.<entidade>.atualizado@1\nintegracao.pedido.retorno_erp@1\nintegracao.cliente.retorno_erp@1"]
  end

  subgraph Modulos["Módulos de Domínio (100% Isolados — Regra 1)"]
    DOM["Core · Catálogo · Vendedor · Promotor · Gestor"]
  end

  MODO -->|"hub_proprio"| HUB
  MODO -->|"consumidor_erp_rest"| CLI
  MODO -->|"compatibilidade_maxpedido\n(409 nos demais modos)"| ADAPT
  INT <-->|"HTTPS + GZIP/Brotli\nBearer Token_De_Acesso"| ADAPT
  HUB --> PIPE
  CLI --> PIPE
  ADAPT -->|"Payloads canônicos Zod"| PIPE
  PIPE --> BUS
  BUS --> DOM
  DOM -->|"vendedor.pedido.aprovado@1\ncore.cliente.pre_cadastrado@1"| PIPE
```

---

## 2. Isolamento Absoluto e Fronteiras Estritas (Regra 1 — `RN-INT-34`)

### 2.1 Encapsulamento em `modules/integracao/compat/maxpedido/`

Nenhum arquivo fora de `modules/integracao/compat/maxpedido/` (e do wiring fino de registro do plugin Fastify em `apps/api/src/app.ts` e da extensão da máquina de estados de `empresa_modo`) pode mencionar qualquer símbolo do protocolo MáximaTech/WinThor.

Estrutura de pastas exclusiva dentro de `modules/integracao`:

```text
modules/integracao/
└── compat/
    └── maxpedido/
        ├── index.ts                      # Registro do plugin Fastify /compat/maxpedido
        ├── contratos/
        │   ├── login.ts                  # Schema /Login + resposta literal { Sucess, ... }
        │   ├── endpoints-catalogo.ts     # Registro fechado dos 111 endpoints (ativo vs. passivo)
        │   ├── saida-pedido.ts           # Formato Objeto_Json.txt + PUT StatusPedidos / StatusCriticas
        │   └── saida-cliente.ts          # Formato Objeto_Json_Cli.txt + PUT StatusClientes
        ├── auth/
        │   ├── credencial.ts             # Argon2id (m=65536, t=3, p=1) + verificação tempo constante
        │   └── jwt-compat.ts             # Emissão e verificação JWT aud='macuxi-compat-maxpedido'
        ├── http/
        │   ├── descompressao.ts          # Stream GZIP/Brotli com trava anti-zip-bomb (10 MB / 5 s)
        │   ├── normalizador.ts           # Case-insensitive Oracle MAIÚSCULO + decimal→centavos + fuso→UTC
        │   └── rotas.ts                  # /compat/maxpedido/<Endpoint> e /compat/maxpedido/api/v1/<Endpoint>
        ├── staging/
        │   ├── resolvedor-preco.ts       # Pracas → Regioes → TabelasPrecos + Clientes + Promocoes → preco + unidade
        │   ├── resolvedor-cliente.ts     # Clientes + ClientesEnderecos + Contatos + Cidades(IBGE) → cliente (3 endereços)
        │   ├── resolvedor-produto.ts     # Produtos + Embalagens + Marcas + Agregados/Similares → produto (Caixa Master)
        │   └── resolvedor-equipe-pagto.ts# Supervisores/Gerentes + Planos/Cobrancas vínculos
        ├── tradutores/
        │   ├── entrada-estrutura.ts      # Filiais, Usuaris, Supervisores, Gerentes
        │   ├── entrada-catalogo.ts       # Departamentos..Subcategorias, Produtos, Estoques
        │   ├── entrada-financeiro.ts     # PrestacoesTitulos, NotasSaida*, Nfent, HistoricosPedidos*
        │   └── retorno-operacional.ts    # posicaoPedidoERP + Itens[] cortes → T-0242 (migração 0129)
        ├── saida/
        │   ├── mapa-sequencial.ts        # BIGINT ↔ UUID atômico por tenant (pedidos e pré-cadastros)
        │   ├── serializador-pedido.ts    # pedido_fila_erp → Objeto_Json.txt (String JSON)
        │   └── serializador-cliente.ts   # cliente_fila_erp → Objeto_Json_Cli.txt (String JSON)
        └── telemetria/
            └── metrica-endpoint.ts       # Upsert sem PII em integracao.compat_endpoint_metrica
```

### 2.2 Invariantes de Tradução na Fronteira

1. **Zero campo legado vazando:** identificadores como `CODUSUR`, `Usuaris`, `CODCLI`, `CODPROD`, `PVENDA1`, `QTUNITCX`, `String JSON`, `Sucess` ou floats `NUMBER(18,6)` são convertidos integralmente antes da chamada ao motor canônico `aplicarLote`.
2. **Dinheiro sem erro de ponto flutuante (Regra 4):** a função pura `decimalOracleParaCentavos(valor: string | number)` parseia o número como string decimal normalizada (aceitando ponto ou vírgula), desloca 2 casas decimais e aplica arredondamento `HALF_UP` via `BigInt` — **nunca** faz `Math.round(Number(x) * 100)` sobre IEEE-754 (evitando drift em valores como `19.995` ou `NUMBER(18,6)`).
3. **Datas e fuso horário (Regra 4):** datas civis (`DTVENC`, `DTINICIO`, `DTFIM`) são normalizadas para `'YYYY-MM-DD'`; timestamps locais do Oracle sem offset (`DTULTALTER`, `DTSAIDA`, `DTEMISSAO`) são convertidos usando o fuso cadastrado do tenant (`plataforma.tenant.fuso`, padrão `America/Manaus`) para ISO-8601 UTC com `Z`.
4. **Validação Zod + Pipeline Único:** todo registro traduzido passa pelos schemas canônicos de `modules/integracao/contracts/entidades.ts` (`SCHEMA_REGISTRO`), pela guarda monotônica (`alterado_em` + SHA-256 em `integracao.registro_atual`), pela tabela de erros de linha (`integracao.lote_linha_erro`, sempre sem PII) e publica os eventos `integracao.<entidade>.atualizado@1`, `integracao.pedido.retorno_erp@1` e `integracao.cliente.retorno_erp@1`.
5. **Trava de arquitetura no CI:** a checagem de fronteiras (`pnpm lint` / regra `no-restricted-imports`) bloqueia qualquer importação de `modules/integracao/compat/*` a partir de `modules/{core,catalogo,vendedor,promotor,gestor,pesquisa,treinamento}` ou `packages/*`.

---

## 3. Trava de Modo Exclusiva (`integracao.empresa_modo` — `RN-INT-35`)

### 3.1 Evolução da Máquina de Estados

A tabela `integracao.empresa_modo` (migração `0123`, ADR 0089) e o tipo `ModoIntegracaoEmpresa` em `packages/platform-sdk/src/api-rest-v1.ts` passam a suportar o 4º estado:

```ts
export const MODOS_INTEGRACAO_EMPRESA = [
  'hub_proprio',
  'em_virada_validacao',
  'consumidor_erp_rest',
  'compatibilidade_maxpedido',
] as const;
```

```mermaid
stateDiagram-v2
  [*] --> hub_proprio : Padrão da empresa
  hub_proprio --> em_virada_validacao : Inicia virada para modo consumidor REST
  em_virada_validacao --> consumidor_erp_rest : Reconciliação OK + pedido teste validado
  em_virada_validacao --> hub_proprio : Rollback de virada
  consumidor_erp_rest --> hub_proprio : Rollback controlado (pausa worker antes)
  hub_proprio --> compatibilidade_maxpedido : Ativa Modo 3 (gera credencial + drena lotes)
  compatibilidade_maxpedido --> hub_proprio : Desativa Modo 3 (revoga sessões/credenciais compat)
```

> **Transição entre `consumidor_erp_rest` e `compatibilidade_maxpedido`:** não ocorre em salto direto — exige retorno controlado a `hub_proprio` (pausando worker/webhooks antes) para garantir drenagem limpa e zero dupla origem. Toda alteração de modo executa sob `SELECT ... FROM integracao.empresa_modo WHERE tenant_id = $1 FOR UPDATE` e gera registro em `plataforma.auditoria`.

### 3.2 Matriz de Bloqueio Transacional (`409 Conflict`)

| Canal / Operação | `hub_proprio` | `em_virada_validacao` | `consumidor_erp_rest` | `compatibilidade_maxpedido` |
|---|---|---|---|---|
| Hub REST / Conector — escrita (`/integracao/v1/*`, `/v1/*`) | ✔ Permitido | ⛔ `409 EM_VIRADA_VALIDACAO` | ⛔ `409 MODO_CONSUMIDOR_ERP_ATIVO` | ⛔ **`409 MODO_COMPAT_MAXPEDIDO_ATIVO`** |
| Hub REST / Conector — leitura (`GET`, `POST /sinal`) | ✔ Permitido | ✔ Permitido | ✔ Permitido | ✔ Permitido (somente leitura) |
| Hub REST — 3 exclusivos (`transportadoras`, `tabelas-escalonadas`, `rotas`) | ✔ Permitido | ✔ Permitido | ✔ Permitido | ⛔ **`409 MODO_COMPAT_MAXPEDIDO_ATIVO`** *(compat envia `Transportadoras`, `Descontos` e `RotaCliente`)* |
| Consumidor Externo — worker delta e receptor webhook | ⛔ Parado | ✔ Validação | ✔ Ativo | ⛔ Parado (`409 MODO_COMPAT_MAXPEDIDO_ATIVO` no webhook) |
| **Compat maxPedido — `POST /Login` e rotas `/compat/maxpedido/*`** | ⛔ `401` (Login) / **`409 MODO_COMPAT_MAXPEDIDO_INATIVO`** | ⛔ `401` / `409` | ⛔ `401` / `409` | ✔ **Ativo** |

> **Por que bloquear também os 3 recursos exclusivos no Hub durante `compatibilidade_maxpedido`?** Diferente do Modo 2 (onde o ERP externo não enviava transportadoras, descontos escalonados nem rotas), o integrador maxPedido envia `Transportadoras`, `Descontos` e `RotaCliente`. Bloquear toda escrita no Hub quando `compatibilidade_maxpedido` está ativo evita sobrescrita concorrente em 100% das entidades.

---

## 4. Protocolo Exato maxPedido v2026.10.08 (`RN-INT-36`, `RN-INT-37`)

### 4.1 URL Única e Roteamento Dual sem Colisão

O integrador MáximaTech permite configurar a mesma URL base em `URL_API_ENTRADA` e `URL_API_SAIDA`:

```text
https://api.macuxifdv.com.br/compat/maxpedido
```

O plugin Fastify encapsulado sob o prefixo `/compat/maxpedido` (sem colisão com `/v1/*`, `/integracao/v1/*` ou `/config/*`) aceita **ambos** os formatos de rota exigidos pelas versões do integrador:

- `POST /compat/maxpedido/Login` e `POST /compat/maxpedido/api/v1/Login`
- `POST|PUT|DELETE /compat/maxpedido/:endpoint` e `POST|PUT|DELETE /compat/maxpedido/api/v1/:endpoint`
- `GET /compat/maxpedido/StatusPedidos/:listaStatus/:tipoPedido` e `/compat/maxpedido/api/v1/StatusPedidos/:listaStatus/:tipoPedido`
- `PUT /compat/maxpedido/StatusPedidos` e `/compat/maxpedido/api/v1/StatusPedidos`
- `PUT /compat/maxpedido/StatusCriticas` e `/compat/maxpedido/api/v1/StatusCriticas`
- `GET /compat/maxpedido/StatusClientes/:listaStatus` e `/compat/maxpedido/api/v1/StatusClientes/:listaStatus`
- `PUT /compat/maxpedido/StatusClientes` e `/compat/maxpedido/api/v1/StatusClientes`

A resolução de `:endpoint` é **case-insensitive** (normalizada para minúsculas antes da consulta ao catálogo fechado de endpoints).

### 4.2 Autenticação `POST /Login` — Argon2id, JWT Isolado e Grafia Literal `Sucess` (`RN-INT-36`)

#### Requisição (`POST /compat/maxpedido/Login` ou `/compat/maxpedido/api/v1/Login`)

```json
{
  "login": "mx_compat_am2808",
  "password": "<senha_forte_gerada_no_portal>"
}
```

*(Aceita chaves case-insensitive `login`/`Login` e `password`/`Password` na borda; body nunca é logado.)*

#### Verificação de Segurança

1. **Isolamento total de credenciais:** a consulta ocorre exclusivamente via função `SECURITY DEFINER` `integracao.autenticar_compat_login(p_login text)` sobre `integracao.compat_credencial`, exigindo `tenant.status = 'ativo'`, `empresa_modo.modo = 'compatibilidade_maxpedido'`, `credencial.ativo = true` e `credencial.revogada_em IS NULL`.
2. **Argon2id:** a senha é verificada em tempo constante via `argon2id` (`memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1`, `saltLength: 16`, combinada com pepper de ambiente `MACUXI_COMPAT_PEPPER_V<n>`). Em caso de login inexistente, executa verificação dummy com hash Argon2id sintético para impedir enumeração por temporização.
3. **Rate-limit dedicado:** limite por `(ip, login)` (ex.: 10 falhas em 5 min → `429 Too Many Requests`), auditado sem logar a senha.
4. **JWT de escopo fechado (nunca aceito no BKO/Portal/App):**
   - Assinado com subchave derivada via HKDF-SHA256 (`finalidade = 'compat_maxpedido.jwt@v1'`) a partir de `MACUXI_CHAVE_SEGREDOS_V<n>` (chave distinta da assinatura JWT de usuários de `core.usuario`).
   - Claims obrigatórias:
     - `iss`: `'macuxi-fdv-compat'`
     - `aud`: `'macuxi-compat-maxpedido'`
     - `typ`: `'compat_jwt'`
     - `sub`: `<credencial_id>`
     - `tid`: `<tenant_id>`
     - `ver`: `<versao_senha>` *(rotação/revogação de senha invalida imediatamente tokens emitidos anteriormente)*
     - `iat` / `exp`: TTL padrão **12 horas** (43.200 s).
   - O middleware JWT do BKO/Portal/App recusa `typ === 'compat_jwt'` e `aud === 'macuxi-compat-maxpedido'`, e o middleware do `/compat/maxpedido` recusa qualquer token que não tenha essa assinatura, `aud`, `typ` e `ver` vigente no banco (com cache curto de 30 s invalidado na rotação/desativação).

#### Resposta HTTP `200 OK` (Grafia Literal `Sucess` com um `c`)

```json
{
  "Sucess": true,
  "Data_Criacao": "2026-12-05T21:10:00.000Z",
  "Data_Expiracao": "2026-12-06T09:10:00.000Z",
  "Token_De_Acesso": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "Resposta": "OK"
}
```

- As chamadas subsequentes autenticam via cabeçalho `Authorization: Bearer <Token_De_Acesso>`.
- Em falha de credencial, tenant suspenso ou modo desativado: HTTP `401 Unauthorized` com corpo neutro:
  ```json
  {
    "Sucess": false,
    "Data_Criacao": null,
    "Data_Expiracao": null,
    "Token_De_Acesso": null,
    "Resposta": "Credenciais inválidas"
  }
  ```

### 4.3 Compressão GZIP/Brotli Obrigatória e Trava Anti-Zip-Bomb (`RN-INT-37`)

O integrador MáximaTech comprime lotes grandes de entrada com **GZIP** (ou **Brotli**) e solicita respostas comprimidas nas rotas de saída.

| Proteção | Regra no Plugin `/compat/maxpedido` | Resposta ao exceder |
|---|---|---|
| **Codificações aceitas na entrada** | `Content-Encoding: gzip`, `br` (Brotli) e `identity` (JSON puro opcional para testes de homologação) | `415 Unsupported Media Type` para outros encodings |
| **Codificação na saída** | Negociação automática via `Accept-Encoding` (`br` prioritário se suportado, `gzip` padrão para clientes MáximaTech; `Vary: Accept-Encoding`) | — |
| **Teto de corpo comprimido (wire)** | **2 MiB** (2.097.152 bytes) antes de iniciar descompressão | `413 Payload Too Large` |
| **Trava Anti-Zip-Bomb (pós-descompressão)** | **10 MB exatos (10.485.760 bytes)** contados byte a byte em `Transform` stream acoplado a `zlib.createGunzip()` / `zlib.createBrotliDecompress()`, destruindo o stream imediatamente no byte `10.485.761` antes de alocar buffer ou chamar `JSON.parse` | `413 Payload Too Large` (`{"Sucess":false,"Resposta":"Payload excede o limite de 10 MB após descompressão"}`) |
| **Timeout de descompressão** | **5 segundos** por requisição (proteção contra slowloris / stream stall) | `408 Request Timeout` |
| **Teto de registros por lote** | **5.000 registros** por requisição (alinhado à `RN-INT-25`) | `413 Payload Too Large` (`{"Sucess":false,"Resposta":"Lote excede o limite de 5.000 registros"}`) |

---

## 5. Mapeamento Completo de Entrada (Oracle MAIÚSCULO → Pipeline Canônico) (`RN-INT-38`)

Todos os payloads de entrada aceitam um objeto JSON único ou um array JSON `[ ... ]` (com até 5.000 itens). Na borda, `normalizarChavesMaiusculas(obj)` normaliza recursivamente todas as chaves de 1º e 2º nível para MAIÚSCULAS (eliminando variações entre `Codprod`, `codprod` e `CODPROD`).

### 5.1 Estrutura e Equipe Comercial

| Endpoint maxPedido | Campos Oracle (Case-Insensitive) | Entidade Canônica FDV | Regra de Tradução e Staging |
|---|---|---|---|
| `Filiais` | `CODFILIAL`, `RAZAOSOCIAL`, `FANTASIA`, `CGC`, `ENDERECO`, `NUMERO`, `COMPLEMENTO`, `BAIRRO`, `CIDADE`, `UF`, `CEP`, `TELEFONE`, `DTEXCLUSAO` | `filial` | `external_id = String(CODFILIAL)`; `codigo = String(CODFILIAL)`; CNPJ e CEP só dígitos; `ativo = (DTEXCLUSAO == null)` |
| `Usuaris` | `CODUSUR`, `NOME`, `EMAIL`, `TELEFONE1`/`CELULAR`, `CODFILIAL`, `CODSUPERVISOR`, `BLOQUEIO`, `DTTERMINO` | `vendedor` | `external_id = String(CODUSUR)`; `ativo = (BLOQUEIO !== 'S' && DTTERMINO == null)`; consulta `compat_staging` (`supervisores`/`gerentes`) para preencher `supervisor_external_id` e `gerente_external_id` (ADR 0081) |
| `Supervisores` | `CODSUPERVISOR`, `NOME`, `CODGERENTE`, `POSICAO` | `vendedor` + staging | Grava em `compat_staging` (`tipo_origem = 'supervisor'`) vinculando `CODSUPERVISOR → CODGERENTE`; emite `vendedor` quando possui cadastro operacional |
| `Gerentes` | `CODGERENTE`, `NOME`, `ATIVO` | `vendedor` + staging | Grava em `compat_staging` (`tipo_origem = 'gerente'`) para resolução da cadeia `vendedor → supervisor → gerente` |

### 5.2 Árvore Mercadológica, Catálogo, Caixa Master e Estoque

| Endpoint maxPedido | Campos Oracle (Case-Insensitive) | Entidade Canônica FDV | Regra de Tradução (Alinhada à Migração `0127`) |
|---|---|---|---|
| `Departamentos` | `CODEPTO`, `DESCRICAO`, `DTEXCLUSAO` | `catalogo_no` (nível 1) | `external_id = 'DEP:' + CODEPTO`, `pai_external_id = null`, `nivel = 1` |
| `Secoes` | `CODSEC`, `CODEPTO`, `DESCRICAO`, `DTEXCLUSAO` | `catalogo_no` (nível 2) | `external_id = 'SEC:' + CODSEC`, `pai_external_id = 'DEP:' + CODEPTO`, `nivel = 2` |
| `Categorias` | `CODCATEGORIA`, `CODSEC`, `CATEGORIA`, `DTEXCLUSAO` | `catalogo_no` (nível 3) | `external_id = 'CAT:' + CODCATEGORIA`, `pai_external_id = 'SEC:' + CODSEC`, `nivel = 3` |
| `Subcategorias` | `CODSUBCATEGORIA`, `CODCATEGORIA`, `SUBCATEGORIA` | `catalogo_no` (nível 4) | `external_id = 'SUB:' + CODSUBCATEGORIA`, `pai_external_id = 'CAT:' + CODCATEGORIA`, `nivel = 4` |
| `Marcas` | `CODMARCA`, `MARCA`, `ATIVO` | staging (`marca`) | Persiste em `compat_staging` (`CODMARCA → MARCA`) para enriquecer `produto.marca` e `produto.marca_codigo` |
| `Produtos` | `CODPROD`, `CODFAB`, `CODAUXILIAR`, `DESCRICAO`, `UNIDADE`, `UNIDADEMASTER`, `QTUNITCX`, `CODAUXILIAR2`, `CODMARCA`, `CODEPTO`, `CODSEC`, `CODCATEGORIA`, `CODSUBCATEGORIA`, `OBS2`, `DTEXCLUSAO`, `REVENDA` | `produto` | **`external_id = String(CODPROD)`**, `sku = CODFAB || String(CODPROD)`, `ean = CODAUXILIAR` (validado 8/12..14 dígitos), **`unidade = normalizarSigla(UNIDADE)`**. **Regra de Caixa Master (migração `0127`):** quando `QTUNITCX > 1`, popula `caixa_master_unidade = normalizarSigla(UNIDADEMASTER) !== unidade ? UNIDADEMASTER : 'CX'`, `caixa_master_quantidade = QTUNITCX` e `caixa_master_ean = CODAUXILIAR2` (validado). Nó mais específico (`SUB` → `CAT` → `SEC` → `DEP`) vai em `catalogo_no_external_id`. |
| `Embalagens` | `CODPROD`, `CODFILIAL`, `CODAUXILIAR`, `EMBALAGEM`, `UNIDADE`, `QTUNIT`, `PVENDA`, `DTINATIVO` | staging → reemite `produto` + `preco` | **Sem depender do endpoint descontinuado `produto_unidade`:** grava em `compat_staging` (`tipo_origem = 'embalagem'`). Se `QTUNIT === 1` atualiza EAN/unidade base; se `QTUNIT > 1` (maior embalagem ativa de caixa fechada ou marcada master) atualiza **`caixa_master_unidade`**, **`caixa_master_quantidade`** e **`caixa_master_ean`** no registro do `produto` e, havendo `PVENDA > 0`, aciona o resolvedor de preço com `unidade = caixa_master_unidade`. |
| `ProdutosFiliais` | `CODPROD`, `CODFILIAL`, `FORALINHA`, `REVENDA`, `PROIBIDAVENDA` | staging (`produto_filial`) | Registra disponibilidade/restrição por filial no staging para filtragem de estoque/preço por filial |
| `ProdutosAgregados` | `CODPROD`, `CODPRODAGREGADO` | staging → reemite `produto.oferece_junto` | Agrupa até 5 `CODPRODAGREGADO` ativos por `CODPROD` (teto `RN-CAT-09`) e atualiza `oferece_junto[]` no `produto` |
| `ProdutosSimilares` | `CODPROD`, `CODPRODSIMILAR` / `CODSIMILAR` | staging → reemite `produto.referencias` | Agrupa códigos similares em `referencias[]` (teto `RN-CAT-09`: 3 principais no catálogo, até 10 no contrato) |
| `Estoques` | `CODFILIAL`, `CODPROD`, `QTESTGER`, `QTRESERV`, `QTBLOQUEADA`, `QTINDENIZ`, `DTULTALTER` | `estoque` | `external_id = CODFILIAL + ':' + CODPROD`; `deposito_external_id = 'FILIAL-' + CODFILIAL`; `filial_external_id = String(CODFILIAL)`; **`saldo = MAX(0, QTESTGER - NVL(QTRESERV,0) - NVL(QTBLOQUEADA,0) - NVL(QTINDENIZ,0))`** em decimal exato `DECIMAL(13,4)` |

### 5.3 Resolvedor Automático de Preço (Staging em `integracao` → `preco` + `unidade` + `tabela_escalonada`)

No WinThor/maxPedido, o preço efetivo de um cliente depende da cadeia `Cliente.CODPRACA → Pracas.NUMREGIAO → Regioes → TabelasPrecos (PVENDA / PVENDA1..7) + TabelasPrecosClientes + Descontos / PrecosPromocoes`. O `resolvedor-preco.ts` resolve essa cadeia **100% dentro de `integracao`** usando `integracao.compat_staging`:

```mermaid
flowchart LR
  PR["Pracas\n(CODPRACA → NUMREGIAO)"] --> ST[("integracao.compat_staging")]
  RG["Regioes\n(NUMREGIAO → REGIAO, CODFILIAL)"] --> ST
  TP["TabelasPrecos\n(NUMREGIAO, CODPROD, PVENDA, PVENDA1..7, UNIDADE)"] --> ST
  TPC["TabelasPrecosClientes\n(CODCLI → NUMREGIAO / CODTAB)"] --> ST
  DP["Descontos / PrecosPromocoes\n(DTINICIO, DTFIM, PERCDESC, PVENDA, QTMIN)"] --> ST
  ST --> RES["resolvedor-preco.ts\nNUMBER(18,6) → preco_cents (BigInt HALF_UP)\n+ unidade (base ou Caixa Master)"]
  RES --> P1["Entidade canônica: preco\n(tabela_external_id = 'REG:' + NUMREGIAO [+ ':F' + faixa]\npreco_cents, unidade, filial_external_id)"]
  RES --> P2["Entidade canônica: tabela_escalonada\n(quando QTMIN > 1 em Descontos)"]
  RES --> P3["Vínculo em cliente.tabela_preco_external_id\n(prioridade: TabelasPrecosClientes > Pracas.NUMREGIAO)"]
```

Regras determinísticas do resolvedor:
1. **Chave da tabela de preço:** `'REG:' + NUMREGIAO` (para `PVENDA` ou `PVENDA1` padrão) e, quando o tenant utiliza múltiplas faixas `PVENDA2..7` ativas, `'REG:' + NUMREGIAO + ':P' + n`.
2. **Unidade do preço (alinhado à migração `0127`):**
   - Preço de `TabelasPrecos` sem embalagem específica → emitido com `unidade = produto.unidade` (unidade base).
   - Preço de `Embalagens` ou `TabelasPrecos` associado a `CODAUXILIAR` da Caixa Master → emitido como segundo registro independente com `unidade = produto.caixa_master_unidade` e `external_id = tabela_external_id + ':' + CODPROD + ':' + unidade`.
   - Sem preço específico de Caixa Master cadastrado no WinThor, o Macuxi FDV aplica automaticamente o **fallback `preço_base × caixa_master_quantidade`** (migração `0127`), sem precisar multiplicar linhas artificiais no staging.
3. **Promoções (`PrecosPromocoes`):** quando vigentes (`DTINICIO <= hoje <= DTFIM`), geram registro de `preco` com `vigencia_inicio = DTINICIO` e `vigencia_fim = DTFIM` usando o menor preço promocional válido (`decimalOracleParaCentavos`).
4. **Descontos escalonados (`Descontos` com `QTMIN > 1`):** traduzidos diretamente para `tabela_escalonada` (`quantidade_minima = QTMIN`, `preco_unidade_cents = preco_base_cents * (100 - PERCDESC) / 100` em aritmética inteira exata).
5. **Reemissão em cascata (ordem independente):** se `TabelasPrecos` chegar antes de `Regioes` ou `Pracas`, o staging retém os dados e o resolvedor emite assim que a dependência chegar — o cliente nunca precisa alterar a ordem interna do agendador do integrador MáximaTech.

### 5.4 Pagamentos, Clientes (3 Endereços IBGE), Carteira, Rotas e Financeiro

| Endpoint maxPedido | Campos Oracle (Case-Insensitive) | Entidade Canônica FDV | Regra de Tradução |
|---|---|---|---|
| `Cobrancas` | `CODCOB`, `COBRANCA`, `BOLETO`, `CARTAO`, `DTEXCLUSAO` | `forma_pagamento` | `external_id = CODCOB`, `codigo = UPPER(CODCOB)`, `nome = COBRANCA` |
| `PlanosPagamentos` | `CODPLPAG`, `DESCRICAO`, `NUMDIAS`, `PRAZO1..12`, `NUMPR`, `PERTXVENDA`, `CODCOB`, `DTEXCLUSAO` | `prazo_pagamento` (`v2`, ADR 0072) | Monta `parcelas_dias[]` ordenado de `PRAZO1..PRAZO<NUMPR>` (à vista = `[0]`), `prazo_medio_dias = NUMDIAS`, `percentual_ajuste = PERTXVENDA` (4 casas). Quando o plano se vincula a várias cobranças via `CobrancasPlanosPagamentos`, emite um par `CODCOB:CODPLPAG` por combinação ativa. |
| `PlanosPagamentosClientes` / `CobrancasClientes` / `CobrancasPlanosPagamentos` | `CODCLI`, `CODPLPAG`, `CODCOB` | staging → enriquece `cliente` | Calcula `cliente.formas_pagamento[]` (lista de `CODCOB` permitidos) e `cliente.prazo_medio_max_dias` (maior `NUMDIAS` entre os planos liberados para o cliente) |
| `Clientes` + `ClientesEnderecos` | `CODCLI`, `CLIENTE`, `FANTASIA`, `CGCENT`, `IEENT`, `CONSUMIDORFINAL`, `CONTRIBUINTE`, `TELENT`, `EMAIL`, `CODUSUR1`, `CODPRACA`, `CODFILIALNF`, `LIMCRED`, `BLOQUEIO`, `ENDERCOM/*`, `ENDERCOB/*`, `ENDERENT/*`, `CODCIDADE`, `LATITUDE`, `LONGITUDE`, `OBS` | **`cliente` (payload único com 3 endereços IBGE)** | **Mesclagem no staging (`compat_staging_cliente`):** `ENDERCOM*` → `endereco_principal`; `ENDERCOB*` → `endereco_cobranca`; `ENDERENT*` (ou endereço principal de `ClientesEnderecos`) → `endereco_entrega`. **Códigos IBGE (migração `0127`):** resolve `codigo_uf` (2 dígitos) e `codigo_municipio` (7 dígitos) via `CODIBGE` de `Cidades` em staging ou lookup da tabela IBGE (`plataforma.ibge_municipio` / cache de referência). Resolve `tabela_preco_external_id` via `TabelasPrecosClientes` → `Pracas.NUMREGIAO`. |
| `ClientesPorVendedores` | `CODCLI`, `CODUSUR`, `PRINCIPAL` | staging → enriquece `cliente` | Define/atualiza `vendedor_external_id` principal quando não informado em `Clientes.CODUSUR1` |
| `ClientesCreditosDisponiveis` | `CODCLI`, `VLCREDITO`, `SALDOCREDITO`, `LIMDISP` | staging → `cliente` / crédito NCC (T-0240) | Converte `VLCREDITO` (crédito de devolução/NCC) para `credito_devolucao_cents` e `LIMDISP` para `credito_disponivel_cents` (migração `0129`) |
| `Contatos` | `CODCLI`, `NOMECONTATO`, `CARGO`, `TELEFONE`, `EMAIL` | staging → `cliente.contatos[]` | Mescla até `CONTATOS_MAX` contatos ativos dentro do payload canônico do cliente |
| `Transportadoras` | `CODFORNEC`/`CODTRANSP`, `FORNECEDOR`/`NOME`, `CGC`, `IE`, `TELFAB` | `transportadora` | `external_id = String(CODTRANSP)`, `documento = apenasDigitos(CGC)` (14 dígitos) |
| `RotaCliente` | `CODROTA`, `DESCRICAO`, `CODUSUR`, `CODCLI`, `SEQUENCIA`, `DIASEMANA` | `rota` | Agrupa paradas por `(CODROTA, CODUSUR, DIASEMANA)` ordenadas por `SEQUENCIA` → `paradas[]` |
| `PrestacoesTitulos` | `NUMTRANSVENDA`, `DUPLIC`, `PREST`, `CODCLI`, `DTEMISSAO`, `DTVENC`, `VALOR`, `VPAGO`, `DTPAG`, `CODCOB`, `STATUS` | `titulo` | `external_id = NUMTRANSVENDA + ':' + DUPLIC + ':' + PREST`; `valor_cents` e `saldo_cents = MAX(0, VALOR - NVL(VPAGO,0))` via BigInt; `situacao = (DTPAG != null || saldo_cents === 0) ? 'baixado' : 'aberto'` |
| `NotasSaidaCapas` + `NotasSaidaItens` | `NUMTRANSVENDA`, `NUMNOTA`, `SERIE`, `CODCLI`, `CODUSUR`, `DTSAIDA`, `VLTOTAL`, `NUMITENS`, `NUMPEDRCA`, `DTCANCEL`, `CODCOB` | `nota` (`tipo = 'faturamento'`) | Resolve `pedido_uuid` via `compat_pedido_mapa` quando `NUMPEDRCA` existir; `cancelada = (DTCANCEL != null)` |
| `Nfent` | `NUMTRANSENT`, `NUMNOTA`, `SERIE`, `CODCLI`, `CODUSUR`, `DTENT`, `VLTOTAL`, `NUMNOTADEVOL`, `SERIEDEVOL` | `nota` (`tipo = 'devolucao'`) | Preenche `nf_origem_numero = NUMNOTADEVOL` e `nf_origem_serie = SERIEDEVOL` (regra `nota_erp_nf_origem_so_devolucao`) |
| `HistoricosPedidosCapas` / `Itens` / `Cortes` | `NUMPED`, `NUMPEDRCA`, `POSICAO`, `CODPROD`, `QT`, `QTCORTADA`, `MOTIVOCORTE`, `DTFAT`, `NUMNOTA` | retorno operacional (`T-0242`) | Quando `NUMPEDRCA` existir em `compat_pedido_mapa`, atualiza `posicao_operacional` e `itens_cortados[]` pelo mesmo motor de retorno da migração `0129` |

### 5.5 Escudo Anti-Quebra (111 Endpoints do PDF v2026.10.08) e Telemetria Sem PII (`RN-INT-39`)

O integrador MáximaTech dispara rotinas agendadas contra até **111 endpoints** catalogados na especificação v2026.10.08. Se qualquer endpoint retornar `404 Not Found` ou `405 Method Not Allowed`, o serviço do cliente entra em fila de erro, trava o agendador ou gera alertas falsos de falha de integração.

**Decisão obrigatória:**

1. **Classificação fechada em `endpoints-catalogo.ts`:**
   - **Ativos (25 endpoints consumidos e traduzidos):** os 23 endpoints de entrada listados nas seções 5.1–5.4 + `StatusPedidos`, `StatusCriticas`, `StatusClientes` (saída/retorno).
   - **Passivos — Escudo Anti-Quebra (demais 86 endpoints do PDF + qualquer endpoint desconhecido sob `/compat/maxpedido/*`):** ex. `Cidades` *(além de responder `200 OK`, opcionalmente hidrata o lookup IBGE `CODCIDADE → CODIBGE` sem nunca falhar o lote)*, `Estado`, `Cnaes`, `MarcacoesPonto`, `Veiculos`, `Motoristas`, `Carregamentos`, `Metas`, `Comissoes`, `Tributacoes`, `Cfops`, `Ncms`, `Bairros`, `Atividades`, `Bancos`, `Moedas`, `Mensagem`, `Parametros`, `FiliaisRegioes`, `PoliticasDescontos`, `Campanhas`, `Verbas`, `TitulosReceberBaixas`, etc.
2. **Resposta padrão de endpoint passivo:** HTTP **`200 OK`** (nunca `404` nem `405`):
   ```json
   {
     "Sucess": true,
     "Resposta": "OK",
     "Registros": 312
   }
   ```
3. **Telemetria sem PII (`integracao.compat_endpoint_metrica`):**
   - Toda chamada autenticada (ativa ou passiva) executa upsert atômico contabilizando: `endpoint` (nome canônico do catálogo), `modo_tratamento` (`'ativo' | 'passivo'`), `direcao` (`'entrada' | 'saida_retorno'`), `ultima_chamada_em`, `total_chamadas`, `total_registros`, `ultimo_lote_registros`, `ultimo_status_http`.
   - **Zero PII / zero payload armazenado** nessa tabela: apenas contadores e carimbos para alimentar o **Monitor de Compatibilidade** na tela `Empresa › Integração`.

---

## 6. Tradução de Saída e Retornos (Polling Passivo — `RN-INT-40`)

No protocolo maxPedido, o integrador do cliente realiza **polling passivo** periódico para buscar pedidos aprovados e pré-cadastros de clientes, devolvendo em seguida o resultado da importação, críticas e cortes.

### 6.1 Mapeamento Sequencial por Tenant (`BIGINT ↔ UUID`)

O Macuxi FDV identifica pedidos e pré-cadastros por **UUID v4** (Regra 4), enquanto o WinThor/maxPedido exige chaves numéricas inteiras (`numpedrca` / `id` `BIGINT`).

- **Tabela `integracao.compat_sequencia`:** mantém um contador monotônico `ultimo_numero BIGINT` por `(tenant_id, tipo)` (`'pedido' | 'cliente'`), incrementado atomicamente via `UPDATE ... SET ultimo_numero = ultimo_numero + 1 RETURNING ultimo_numero` (sem sequência global compartilhada entre tenants, evitando vazamento de volume entre empresas).
- **Tabela `integracao.compat_pedido_mapa`:** `UNIQUE (tenant_id, id_pedido)` e `UNIQUE (tenant_id, pedido_uuid)`. Criado sob demanda (idempotente) na primeira leitura de `StatusPedidos` para cada pedido aprovado em `integracao.pedido_fila_erp`.
- **Tabela `integracao.compat_cliente_mapa`:** `UNIQUE (tenant_id, id_cliente)` e `UNIQUE (tenant_id, pre_cadastro_uuid)`. Criado sob demanda na primeira leitura de `StatusClientes` para cada pré-cadastro em `integracao.cliente_fila_erp`.

### 6.2 Pedidos — `GET /StatusPedidos`, `PUT /StatusPedidos` e `PUT /StatusCriticas`

#### Leitura de pedidos pendentes (`GET /compat/maxpedido/api/v1/StatusPedidos/{listaStatus}/{tipoPedido}`)

- `listaStatus`: lista separada por vírgula dos códigos maxPedido (`1` = Aguardando importação → `pedido_fila_erp.status IN ('pendente', 'enviado')`; `2` = Importado; `4` = Rejeitado/Crítica).
- `tipoPedido`: `0` (todos), `1` (venda normal), `5` (bonificação).
- Envelope de resposta HTTP `200 OK` (grafia literal `sucess` / `error` exigida pela especificação):

```json
{
  "sucess": [
    {
      "id": 100048,
      "numpedrca": 100048,
      "status": 1,
      "tipoPedido": 1,
      "dataInclusao": "2026-12-05T18:04:12.000Z",
      "objeto_json": "{\"Numpedrca\":100048,\"Codcli\":4521,\"Codusur\":108,\"Codfilial\":\"1\",\"Codcob\":\"BOL\",\"Codplpag\":28,\"Dtpedido\":\"2026-12-05T14:04:12\",\"Vltotal\":1489.50,\"Obs\":\"Entregar em horario comercial\",\"TipoVenda\":1,\"Frete\":\"CIF\",\"CodTransp\":null,\"Itens\":[{\"Numseq\":1,\"Codprod\":98412,\"Qt\":10,\"Pvenda\":148.95,\"Ptabela\":155.00,\"Percdesc\":3.90,\"Unidade\":\"UN\",\"Qtunitcx\":1}]}"
    }
  ],
  "error": []
}
```

- **Fidelidade ao `Objeto_Json.txt`:** `objeto_json` é serializado como **`String JSON`** escapada, contendo exatamente as chaves esperadas pelo integrador (`Numpedrca`, `Codcli`, `Codusur`, `Codfilial`, `Codcob`, `Codplpag`, `Dtpedido` no fuso do tenant, `Vltotal`, `Vldesconto`, `Obs`, `Obs1`, `Obs2`, `TipoVenda`, `Frete`, `CodTransp`, `CodEndEnt`, e array `Itens[]` com `Numseq`, `Codprod`, `Qt`, `Pvenda`, `Ptabela`, `Percdesc`, `Unidade`, `Qtunitcx`, convertendo `*_cents` para reais com 2 casas sem perda).
- Ao entregar pedidos em `status = 'pendente'`, marca `pedido_fila_erp.status = 'enviado'` e registra `ultima_entrega_em` (reentregável após timeout se não houver `PUT` de confirmação, garantindo entrega pelo menos uma vez com idempotência pelo `Numpedrca`).

#### Retorno de status, críticas e cortes (`PUT /api/v1/StatusPedidos` e `PUT /api/v1/StatusCriticas`)

Recebe o retorno do integrador (objeto ou array), resolve `id` / `numpedrca` → `pedido_uuid` via `compat_pedido_mapa` e desserializa o campo `critica` (que pode vir como `String JSON` ou objeto JSON contendo `posicaoPedidoERP`, `numped`, `criticaImportacao` e `Itens[]`):

| `posicaoPedidoERP` (WinThor / maxPedido) | `status` Canônico (`RetornoErp`) | `posicao_operacional` (T-0242 / Migração `0129`) |
|---|---|---|
| `P` (Pendente / Montagem) | `integrado` | `'pendente'` |
| `B` (Bloqueado Crédito / Limite) | `integrado` | `'bloqueado_credito'` |
| `B` com motivo comercial / preço / margem | `integrado` | `'bloqueado_comercial'` |
| `L` (Liberado) | `integrado` | `'liberado'` |
| `M` (Montado / Separação / Conferência) | `integrado` | `'em_separacao'` |
| `F` (Faturado parcial — com corte/saldo pendente) | `faturado_parcial` | `'faturado_parcial'` |
| `F` (Faturado total) | `faturado_total` | `'faturado'` |
| `C` (Cancelado no ERP) | `cancelado` | `'cancelado'` |
| Rejeição na importação (`Status = 4` sem `numped`) | `rejeitado_erp` | `null` (grava `criticas[]` + `motivo`) |

- **`Itens[]` com corte (`qtCortada > 0` ou `qtAtendida < qtPedida`):** mapeado diretamente para `itens_cortados` (estrutura JSONB da migração `0129` / T-0242: `{ sequencia, produto_external_id, quantidade_pedida, quantidade_cortada, motivo }`).
- **`criticaImportacao` / mensagens de bloqueio:** normalizadas (sanitizando eventual PII) e gravadas em `criticas` JSONB.
- Tudo passa pelo motor existente (`modules/integracao/api/motor-retornos.ts`), respeitando imutabilidade de `numero_erp` (`RN-INT-08`), gravando em `integracao.pedido_retorno` e publicando `integracao.pedido.retorno_erp@1`.

### 6.3 Pré-Cadastros de Clientes — `GET /StatusClientes` e `PUT /StatusClientes`

#### Leitura (`GET /compat/maxpedido/api/v1/StatusClientes/{listaStatus}`)

- Lê `integracao.cliente_fila_erp` (`estado IN ('pendente', 'enviado')`), garante `id_cliente` em `compat_cliente_mapa` e serializa **`objeto_Json`** (`String JSON` fiel ao `Objeto_Json_Cli.txt`, atenção à letra `J` maiúscula literal `objeto_Json` exigida pelo cliente!):
  - Campos no `objeto_Json`: `Id`, `Cliente` (`razao_social`), `Fantasia`, `Cgcent` (`documento`), `Ieent` (`inscricao_estadual`), `Telent`, `Email`, `Enderent`, `Numeroent`, `Complementoent`, `Bairroent`, `Municent`, `Estent`, `Cepent`, `Codcidade` (IBGE 7 dígitos), `Latitude`, `Longitude`, `Codusur1` (`vendedor_external_id`), `Codfilialnf` (`filial_external_id`), `CodigoFdv` (`codigo_fdv` da ADR 0069), além dos endereços de cobrança (`Endercob*`) e principal/comercial (`Endercom*`).
- Retorna `{ "sucess": [ { "id": 5001, "status": 1, "objeto_Json": "{...}" } ], "error": [] }`.

#### Retorno (`PUT /compat/maxpedido/api/v1/StatusClientes`)

- Recebe `{ Id, Codigo, Status, CriticaImportacao, RetornoImportacao }` (case-insensitive).
- Resolve `Id → pre_cadastro_uuid` via `compat_cliente_mapa`:
  - **Importado com sucesso (`Codigo` preenchido):** invoca o motor de `RetornoCliente` com `status = 'vinculado'` e `external_id = String(Codigo)` (respeitando a `revisao` atual da ADR 0069 / `RN-INT-22`), publicando `integracao.cliente.retorno_erp@1`.
  - **Recusado (`CriticaImportacao` ou `Status` de erro):** invoca `RetornoCliente` com `status = 'rejeitado_erp'`, `motivo = CriticaImportacao || RetornoImportacao` (truncado em 1000 chars, sem PII), permitindo reenvio com revisão incrementada no app/BKO (ADR 0069).

---

## 7. Pacote WinThor Pronto (`db/conector/views-winthor.sql` — `RN-INT-41`)

Para distribuidoras com **TOTVS WinThor (Oracle 12c+/19c)** que preferem conectar diretamente ao banco Oracle via **Conector Macuxi on-premise** (subindo a operação em ~15 minutos, sem depender do serviço MáximaTech), o repositório entrega o script pronto `db/conector/views-winthor.sql` (dono: `banco-dados`), 100% aderente às 9 regras de `db/conector/views-modelo.sql` (fuso `America/Manaus`, `NUMBER(19,0)` em centavos, `NUMBER(13,4)` sem float, `ativo` 1/0, `external_id` interno nunca CNPJ/CPF).

### 7.1 Mapa das 12 Views WinThor (`PC*` → `vw_macuxi_*`)

| # | View pronta (`views-winthor.sql`) | Tabelas Oracle WinThor (somente leitura) | Alinhamento Canônico |
|---|---|---|---|
| 1 | `vw_macuxi_filial` | `PCFILIAL` | `CODIGO → external_id/codigo`, `CGC` só dígitos, endereço completo (`RN-CORE-39`) |
| 2 | `vw_macuxi_vendedor` | `PCUSUARI` + `PCSUPERV` | `CODUSUR`, `CODSUPERVISOR → supervisor_external_id`, `PCSUPERV.CODGERENTE → gerente_external_id` (ADR 0081) |
| 3 | `vw_macuxi_catalogo_no` | `PCDEPTO`, `PCSECAO`, `PCCATEGORIA`, `PCSUBCATEGORIA` (`UNION ALL`) | Prefixos `DEP:`, `SEC:`, `CAT:`, `SUB:` (níveis 1 a 4) |
| 4 | `vw_macuxi_forma_pagamento` | `PCCOB` | `CODCOB → external_id/codigo`, `COBRANCA → nome` |
| 5 | `vw_macuxi_prazo_pagamento` | `PCPLPAG` + `PCCOB` | Contrato `v2` (ADR 0072): `parcelas_dias` JSON de `PRAZO1..12`, `NUMDIAS → prazo_medio_dias`, `PERTXVENDA → percentual_ajuste` |
| 6 | `vw_macuxi_produto` | `PCPRODUT` + `PCEMBALAGEM` + `PCMARCA` | **Caixa Master (migração `0127`):** `UNIDADE`, `UNIDADEMASTER`/`QTUNITCX` → `caixa_master_unidade`/`caixa_master_quantidade`/`caixa_master_ean` |
| 7 | `vw_macuxi_preco` | `PCTABPR` + `PCREGIAO` + `PCEMBALAGEM` | `PVENDA` em centavos inteiros (`NUMBER(19,0)`) + coluna **`unidade`** (base + Caixa Master quando existir preço de embalagem) |
| 8 | `vw_macuxi_estoque` | `PCEST` | `GREATEST(0, NVL(QTESTGER,0) - NVL(QTRESERV,0) - NVL(QTBLOQUEADA,0) - NVL(QTINDENIZ,0))` em `NUMBER(13,4)` |
| 9 | `vw_macuxi_cliente` | `PCCLIENT` + `PCPRACA` + `PCCIDADE` | **3 Endereços embutidos + IBGE (migração `0127`):** `ENDERCOM*` (principal), `ENDERCOB*` (cobrança), `ENDERENT*` (entrega) + `PCCIDADE.CODIBGE` (`codigo_uf` 2 dígitos + `codigo_municipio` 7 dígitos) + `credito_devolucao_cents` (T-0240) |
| 10 | `vw_macuxi_titulo` | `PCPREST` | `NUMTRANSVENDA||':'||DUPLIC||':'||PREST`, `VALOR`/`VPAGO` em centavos inteiros |
| 11 | `vw_macuxi_nota` | `PCNFSAID` (`faturamento`) + `PCNFENT` (`devolucao`) | `VLTOTAL` em centavos, `DTCANCEL`, `nf_origem_numero` em devoluções |
| 12 | `vw_macuxi_transportadora` | `PCFORNEC` (`WHERE REVENDA = 'T' OR TIPOFORNEC = 'T'`) | `CODFORNEC`, `FORNECEDOR`, `CGC` (14 dígitos) |

### 7.2 Trecho de Referência das Views Críticas (Oracle WinThor 12c+/19c)

```sql
-- Exemplo: 1. Filial (PCFILIAL)
CREATE OR REPLACE VIEW vw_macuxi_filial AS
SELECT
  CAST(f.CODIGO AS VARCHAR2(200))                                               AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(f.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN f.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  TRIM(f.CODIGO)                                                                AS codigo,
  SUBSTR(TRIM(NVL(f.FANTASIA, f.RAZAOSOCIAL)), 1, 80)                           AS nome,
  SUBSTR(TRIM(f.CIDADE), 1, 80)                                                 AS cidade,
  UPPER(TRIM(f.UF))                                                             AS uf,
  REGEXP_REPLACE(f.CGC, '[^0-9]', '')                                           AS cnpj,
  SUBSTR(TRIM(f.ENDERECO), 1, 160)                                              AS logradouro,
  SUBSTR(TRIM(NVL(f.NUMERO, 'S/N')), 1, 20)                                     AS numero,
  NULL                                                                          AS complemento,
  SUBSTR(TRIM(f.BAIRRO), 1, 80)                                                 AS bairro,
  REGEXP_REPLACE(f.CEP, '[^0-9]', '')                                           AS cep,
  SUBSTR(TRIM(f.TELEFONE), 1, 30)                                               AS telefone
FROM PCFILIAL f;

-- Exemplo: 6. Produto com Caixa Master (PCPRODUT + PCMARCA)
CREATE OR REPLACE VIEW vw_macuxi_produto AS
SELECT
  TO_CHAR(p.CODPROD)                                                            AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(p.DTULTALTER, NVL(p.DTCADASTRO, SYSDATE)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN p.DTEXCLUSAO IS NULL AND NVL(p.REVENDA, 'S') = 'S' THEN 1 ELSE 0 END AS ativo,
  SUBSTR(TRIM(NVL(p.CODFAB, TO_CHAR(p.CODPROD))), 1, 60)                        AS sku,
  CASE WHEN REGEXP_LIKE(TRIM(TO_CHAR(p.CODAUXILIAR)), '^([0-9]{8}|[0-9]{12,14})$')
       THEN TRIM(TO_CHAR(p.CODAUXILIAR)) END                                    AS ean,
  SUBSTR(TRIM(p.DESCRICAO), 1, 200)                                             AS nome,
  SUBSTR(TRIM(m.MARCA), 1, 80)                                                  AS marca,
  CASE WHEN p.CODMARCA IS NOT NULL THEN TO_CHAR(p.CODMARCA) END                 AS marca_codigo,
  UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADE, 'UN')), '[^A-Za-z]', ''), 1, 4)) AS unidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 THEN
    CASE WHEN UPPER(TRIM(NVL(p.UNIDADEMASTER, 'CX'))) <> UPPER(TRIM(NVL(p.UNIDADE, 'UN')))
         THEN UPPER(SUBSTR(REGEXP_REPLACE(TRIM(NVL(p.UNIDADEMASTER, 'CX')), '[^A-Za-z]', ''), 1, 4))
         ELSE 'CX' END
  END                                                                           AS caixa_master_unidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 THEN CAST(p.QTUNITCX AS NUMBER(13,4)) END    AS caixa_master_quantidade,
  CASE WHEN NVL(p.QTUNITCX, 1) > 1 AND REGEXP_LIKE(TRIM(TO_CHAR(p.CODAUXILIAR2)), '^([0-9]{8}|[0-9]{12,14})$')
       THEN TRIM(TO_CHAR(p.CODAUXILIAR2)) END                                   AS caixa_master_ean,
  CASE
    WHEN p.CODSUBCATEGORIA IS NOT NULL THEN 'SUB:' || TO_CHAR(p.CODSUBCATEGORIA)
    WHEN p.CODCATEGORIA    IS NOT NULL THEN 'CAT:' || TO_CHAR(p.CODCATEGORIA)
    WHEN p.CODSEC          IS NOT NULL THEN 'SEC:' || TO_CHAR(p.CODSEC)
    WHEN p.CODEPTO         IS NOT NULL THEN 'DEP:' || TO_CHAR(p.CODEPTO)
  END                                                                           AS catalogo_no_external_id
FROM PCPRODUT p
LEFT JOIN PCMARCA m ON m.CODMARCA = p.CODMARCA;

-- Exemplo: 8. Estoque disponível (PCEST)
CREATE OR REPLACE VIEW vw_macuxi_estoque AS
SELECT
  TRIM(e.CODFILIAL) || ':' || TO_CHAR(e.CODPROD)                                AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(e.DTULTALTER, SYSDATE) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  1                                                                             AS ativo,
  'FILIAL-' || TRIM(e.CODFILIAL)                                                AS deposito_external_id,
  'Filial ' || TRIM(e.CODFILIAL)                                                AS deposito_nome,
  TO_CHAR(e.CODPROD)                                                            AS produto_external_id,
  CAST(GREATEST(0, NVL(e.QTESTGER, 0) - NVL(e.QTRESERV, 0) - NVL(e.QTBLOQUEADA, 0) - NVL(e.QTINDENIZ, 0)) AS NUMBER(13,4)) AS saldo,
  TRIM(e.CODFILIAL)                                                             AS filial_external_id
FROM PCEST e;

-- Exemplo: 9. Cliente com 3 Endereços + IBGE (PCCLIENT + PCPRACA + PCCIDADE)
CREATE OR REPLACE VIEW vw_macuxi_cliente AS
SELECT
  TO_CHAR(c.CODCLI)                                                             AS external_id,
  CAST(SYS_EXTRACT_UTC(FROM_TZ(CAST(NVL(c.DTULTALTER, NVL(c.DTCADASTRO, SYSDATE)) AS TIMESTAMP), 'America/Manaus')) AS TIMESTAMP(3)) AS alterado_em,
  CASE WHEN c.DTEXCLUSAO IS NULL THEN 1 ELSE 0 END                              AS ativo,
  SUBSTR(TRIM(c.CLIENTE), 1, 160)                                               AS razao_social,
  SUBSTR(TRIM(c.FANTASIA), 1, 160)                                              AS nome_fantasia,
  REGEXP_REPLACE(c.CGCENT, '[^0-9]', '')                                        AS documento,
  TO_CHAR(c.CODUSUR1)                                                           AS vendedor_external_id,
  SUBSTR(TRIM(NVL(c.ENDERCOM, c.ENDERENT)), 1, 160)                             AS endereco_principal_logradouro,
  SUBSTR(TRIM(NVL(c.NUMEROCOM, c.NUMEROENT)), 1, 20)                            AS endereco_principal_numero,
  SUBSTR(TRIM(NVL(c.BAIRROCOM, c.BAIRROENT)), 1, 80)                            AS endereco_principal_bairro,
  SUBSTR(TRIM(NVL(c.MUNICCOM, c.MUNICENT)), 1, 80)                              AS endereco_principal_cidade,
  UPPER(TRIM(NVL(c.ESTCOM, c.ESTENT)))                                          AS endereco_principal_uf,
  SUBSTR(LPAD(TO_CHAR(cid.CODIBGE), 7, '0'), 1, 2)                              AS endereco_principal_codigo_uf,
  LPAD(TO_CHAR(cid.CODIBGE), 7, '0')                                            AS endereco_principal_codigo_municipio,
  REGEXP_REPLACE(NVL(c.CEPCOM, c.CEPENT), '[^0-9]', '')                         AS endereco_principal_cep,
  SUBSTR(TRIM(NVL(c.ENDERCOB, c.ENDERENT)), 1, 160)                             AS endereco_cobranca_logradouro,
  SUBSTR(TRIM(NVL(c.NUMEROCOB, c.NUMEROENT)), 1, 20)                            AS endereco_cobranca_numero,
  SUBSTR(TRIM(NVL(c.BAIRROCOB, c.BAIRROENT)), 1, 80)                            AS endereco_cobranca_bairro,
  SUBSTR(TRIM(NVL(c.MUNICCOB, c.MUNICENT)), 1, 80)                              AS endereco_cobranca_cidade,
  UPPER(TRIM(NVL(c.ESTCOB, c.ESTENT)))                                          AS endereco_cobranca_uf,
  REGEXP_REPLACE(NVL(c.CEPCOB, c.CEPENT), '[^0-9]', '')                         AS endereco_cobranca_cep,
  SUBSTR(TRIM(c.ENDERENT), 1, 160)                                              AS endereco_entrega_logradouro,
  SUBSTR(TRIM(c.NUMEROENT), 1, 20)                                              AS endereco_entrega_numero,
  SUBSTR(TRIM(c.BAIRROENT), 1, 80)                                              AS endereco_entrega_bairro,
  SUBSTR(TRIM(c.MUNICENT), 1, 80)                                               AS endereco_entrega_cidade,
  UPPER(TRIM(c.ESTENT))                                                         AS endereco_entrega_uf,
  REGEXP_REPLACE(c.CEPENT, '[^0-9]', '')                                        AS endereco_entrega_cep,
  CAST(ROUND(NVL(c.LIMCRED, 0) * 100, 0) AS NUMBER(19,0))                       AS limite_credito_cents,
  CASE WHEN NVL(c.BLOQUEIO, 'N') = 'S' THEN 1 ELSE 0 END                        AS bloqueado,
  CASE WHEN pr.NUMREGIAO IS NOT NULL THEN 'REG:' || TO_CHAR(pr.NUMREGIAO) END   AS tabela_preco_external_id,
  TRIM(c.CODFILIALNF)                                                           AS filial_external_id
FROM PCCLIENT c
LEFT JOIN PCPRACA pr  ON pr.CODPRACA = c.CODPRACA
LEFT JOIN PCCIDADE cid ON cid.CODCIDADE = c.CODCIDADE;
```

O arquivo completo `db/conector/views-winthor.sql` (disponível para download direto na tela `Empresa › Integração` pelo botão **`Baixar Views WinThor (SQL)`**) conterá todas as 12 views prontas + script de `GRANT SELECT` para o usuário somente leitura `MACUXI_RO` no Oracle WinThor.

---

## 8. Schema SQL Previsto (Migração `0130_integracao_compat_maxpedido.up.sql`)

Todas as tabelas abaixo seguem estritamente a **Regra 5** (`id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`, `external_id`), ativam `ENABLE` e `FORCE ROW LEVEL SECURITY` (`isolamento_tenant` para `macuxi_app`, `manutencao` para `macuxi_manutencao`), não criam FKs para outros schemas (Regra 1), ficam fora do sync (`TABELAS_FORA_DO_SYNC`), e `integracao.compat_credencial` entra em `TABELAS_SEM_LEITURA` (`REVOKE ALL FROM macuxi_leitura`).

```sql
-- 0130_integracao_compat_maxpedido (up) — Frente F (ADR 0092, RN-INT-34 a RN-INT-41)
-- 100% aditiva (expand), compatível com DBaaS sem superusuário.

-- 1. Evolução aditiva do CHECK em integracao.empresa_modo
alter table integracao.empresa_modo drop constraint if exists empresa_modo_valido;
alter table integracao.empresa_modo
  add constraint empresa_modo_valido
  check (modo in ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido'));

-- 2. integracao.compat_credencial — login/senha Argon2id exclusivo (SEM leitura para macuxi_leitura)
create table integracao.compat_credencial (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references plataforma.tenant (id),
  login               text not null,
  senha_hash          text,
  versao_senha        integer not null default 1,
  versao_pepper       smallint not null default 1,
  ativo               boolean not null default true,
  ultimo_login_em     timestamptz,
  revogada_em         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  external_id         text,
  constraint compat_credencial_tenant_id_uk unique (tenant_id, id),
  constraint compat_credencial_login_formato check (login ~ '^[a-z0-9._-]{4,64}$'),
  constraint compat_credencial_versao_positiva check (versao_senha >= 1 and versao_pepper >= 1),
  constraint compat_credencial_hash_so_ativa check ((ativo and deleted_at is null and revogada_em is null) or senha_hash is null)
);
create unique index compat_credencial_login_uk on integracao.compat_credencial (lower(login)) where deleted_at is null;
create unique index compat_credencial_tenant_ativa_uk on integracao.compat_credencial (tenant_id) where ativo and deleted_at is null;

create or replace function integracao.compat_credencial_limpar_hash() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if not new.ativo or new.deleted_at is not null or new.revogada_em is not null then
    new.senha_hash := null;
  end if;
  return new;
end $$;
revoke all on function integracao.compat_credencial_limpar_hash() from public;
create trigger compat_credencial_limpar_hash before insert or update on integracao.compat_credencial
  for each row execute function integracao.compat_credencial_limpar_hash();
create trigger compat_credencial_updated_at before update on integracao.compat_credencial
  for each row execute function plataforma.definir_updated_at();

alter table integracao.compat_credencial enable row level security;
alter table integracao.compat_credencial force row level security;
create policy isolamento_tenant on integracao.compat_credencial for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_credencial for all to macuxi_manutencao using (true) with check (true);
revoke all on integracao.compat_credencial from public;
grant select, insert, update on integracao.compat_credencial to macuxi_app;

-- 3. integracao.compat_endpoint_metrica — telemetria sem PII (Monitor de Compatibilidade)
create table integracao.compat_endpoint_metrica (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references plataforma.tenant (id),
  endpoint               text not null,
  modo_tratamento        text not null,
  direcao                text not null default 'entrada',
  ultima_chamada_em      timestamptz not null default now(),
  total_chamadas         bigint not null default 0,
  total_registros        bigint not null default 0,
  ultimo_lote_registros  integer not null default 0,
  ultimo_status_http     smallint not null default 200,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  deleted_at             timestamptz,
  external_id            text,
  constraint compat_metrica_tenant_id_uk unique (tenant_id, id),
  constraint compat_metrica_endpoint_tamanho check (char_length(endpoint) between 1 and 80),
  constraint compat_metrica_modo_valido check (modo_tratamento in ('ativo', 'passivo')),
  constraint compat_metrica_direcao_valida check (direcao in ('entrada', 'saida_retorno')),
  constraint compat_metrica_contadores_nao_negativos check (total_chamadas >= 0 and total_registros >= 0 and ultimo_lote_registros >= 0)
);
create unique index compat_metrica_tenant_endpoint_uk on integracao.compat_endpoint_metrica (tenant_id, lower(endpoint)) where deleted_at is null;
create trigger compat_metrica_updated_at before update on integracao.compat_endpoint_metrica
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_endpoint_metrica enable row level security;
alter table integracao.compat_endpoint_metrica force row level security;
create policy isolamento_tenant on integracao.compat_endpoint_metrica for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_endpoint_metrica for all to macuxi_manutencao using (true) with check (true);
create policy leitura on integracao.compat_endpoint_metrica for select to macuxi_leitura
  using (tenant_id = plataforma.tenant_atual());
grant select, insert, update on integracao.compat_endpoint_metrica to macuxi_app;
grant select on integracao.compat_endpoint_metrica to macuxi_leitura;

-- 4. integracao.compat_sequencia, compat_pedido_mapa e compat_cliente_mapa (BIGINT <-> UUID por tenant)
create table integracao.compat_sequencia (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references plataforma.tenant (id),
  tipo           text not null,
  ultimo_numero  bigint not null default 100000,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  external_id    text,
  constraint compat_sequencia_tenant_id_uk unique (tenant_id, id),
  constraint compat_sequencia_tipo_valido check (tipo in ('pedido', 'cliente')),
  constraint compat_sequencia_positiva check (ultimo_numero >= 1)
);
create unique index compat_sequencia_tenant_tipo_uk on integracao.compat_sequencia (tenant_id, tipo) where deleted_at is null;
create trigger compat_sequencia_updated_at before update on integracao.compat_sequencia
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_sequencia enable row level security;
alter table integracao.compat_sequencia force row level security;
create policy isolamento_tenant on integracao.compat_sequencia for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_sequencia for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update on integracao.compat_sequencia to macuxi_app;

create table integracao.compat_pedido_mapa (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references plataforma.tenant (id),
  id_pedido    bigint not null,
  pedido_uuid  uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  external_id  text,
  constraint compat_pedido_mapa_tenant_id_uk unique (tenant_id, id),
  constraint compat_pedido_mapa_num_uk unique (tenant_id, id_pedido),
  constraint compat_pedido_mapa_uuid_uk unique (tenant_id, pedido_uuid),
  constraint compat_pedido_mapa_positivo check (id_pedido >= 1)
);
create trigger compat_pedido_mapa_updated_at before update on integracao.compat_pedido_mapa
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_pedido_mapa enable row level security;
alter table integracao.compat_pedido_mapa force row level security;
create policy isolamento_tenant on integracao.compat_pedido_mapa for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_pedido_mapa for all to macuxi_manutencao using (true) with check (true);
create policy leitura on integracao.compat_pedido_mapa for select to macuxi_leitura
  using (tenant_id = plataforma.tenant_atual());
grant select, insert, update on integracao.compat_pedido_mapa to macuxi_app;
grant select on integracao.compat_pedido_mapa to macuxi_leitura;

create table integracao.compat_cliente_mapa (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references plataforma.tenant (id),
  id_cliente         bigint not null,
  pre_cadastro_uuid  uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  external_id        text,
  constraint compat_cliente_mapa_tenant_id_uk unique (tenant_id, id),
  constraint compat_cliente_mapa_num_uk unique (tenant_id, id_cliente),
  constraint compat_cliente_mapa_uuid_uk unique (tenant_id, pre_cadastro_uuid),
  constraint compat_cliente_mapa_positivo check (id_cliente >= 1)
);
create trigger compat_cliente_mapa_updated_at before update on integracao.compat_cliente_mapa
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_cliente_mapa enable row level security;
alter table integracao.compat_cliente_mapa force row level security;
create policy isolamento_tenant on integracao.compat_cliente_mapa for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_cliente_mapa for all to macuxi_manutencao using (true) with check (true);
create policy leitura on integracao.compat_cliente_mapa for select to macuxi_leitura
  using (tenant_id = plataforma.tenant_atual());
grant select, insert, update on integracao.compat_cliente_mapa to macuxi_app;
grant select on integracao.compat_cliente_mapa to macuxi_leitura;

-- 5. integracao.compat_staging — staging de resolução (Preço, Endereços IBGE, Embalagens/Caixa Master, Hierarquia, Pagamentos)
create table integracao.compat_staging (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references plataforma.tenant (id),
  tipo_origem   text not null,
  chave_origem  text not null,
  chave_pai     text,
  dados         jsonb not null,
  hash_dados    text not null,
  ativo         boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  external_id   text,
  constraint compat_staging_tenant_id_uk unique (tenant_id, id),
  constraint compat_staging_tipo_valido check (tipo_origem in (
    'supervisor', 'gerente', 'marca', 'embalagem', 'produto_filial', 'agregado', 'similar',
    'praca', 'regiao', 'tabela_preco', 'tabela_preco_cliente', 'desconto', 'promocao',
    'plano_cliente', 'cobranca_cliente', 'cobranca_plano', 'cliente_base', 'cliente_endereco',
    'cliente_vendedor', 'cliente_credito', 'contato', 'cidade_ibge'
  )),
  constraint compat_staging_hash_formato check (hash_dados ~ '^[0-9a-f]{64}$')
);
create unique index compat_staging_chave_uk on integracao.compat_staging (tenant_id, tipo_origem, chave_origem) where deleted_at is null;
create index compat_staging_pai_ix on integracao.compat_staging (tenant_id, tipo_origem, chave_pai) where deleted_at is null and chave_pai is not null;
create trigger compat_staging_updated_at before update on integracao.compat_staging
  for each row execute function plataforma.definir_updated_at();
alter table integracao.compat_staging enable row level security;
alter table integracao.compat_staging force row level security;
create policy isolamento_tenant on integracao.compat_staging for all to macuxi_app
  using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());
create policy manutencao on integracao.compat_staging for all to macuxi_manutencao using (true) with check (true);
grant select, insert, update, delete on integracao.compat_staging to macuxi_app;

-- 6. Função SECURITY DEFINER integracao.autenticar_compat_login (login exclusivo do Modo 3)
create or replace function integracao.autenticar_compat_login(p_login text)
  returns table (
    credencial_id  uuid,
    tenant_id      uuid,
    tenant_codigo  text,
    tenant_fuso    text,
    login          text,
    senha_hash     text,
    versao_senha   integer,
    versao_pepper  smallint
  )
  language sql stable security definer
  set search_path = pg_catalog, pg_temp
  as $$
    select c.id, t.id, t.codigo, t.fuso, c.login, c.senha_hash, c.versao_senha, c.versao_pepper
      from integracao.compat_credencial c
      join plataforma.tenant t
        on t.id = c.tenant_id
       and t.status = 'ativo'
       and t.deleted_at is null
      join integracao.empresa_modo m
        on m.tenant_id = t.id
       and m.modo = 'compatibilidade_maxpedido'
       and m.deleted_at is null
     where p_login is not null
       and lower(c.login) = lower(btrim(p_login))
       and c.ativo
       and c.revogada_em is null
       and c.deleted_at is null
       and c.senha_hash is not null
     limit 1
  $$;
revoke all on function integracao.autenticar_compat_login(text) from public;
grant execute on function integracao.autenticar_compat_login(text) to macuxi_app;
```

---

## 9. Interface no Portal Superadmin (`/config` › `Empresa › Integração`)

A tela evolui o padrão já aprovado da `Empresa › Integração`, obedecendo integralmente **MENOS É MAIS**, **Botões sempre embaixo e juntos**, **Tabela Padrão Modelo 1**, **sublinhado de aba Azul Noite `#1E3350`**, **zero badge verde decorativo**, **zero presets**, **zero texto de bastidores**, **zero menção a "Macuxi ERP"**, e mantendo **`Baixar app oficial`** no rodapé legal azul do Macuxi FDV:

1. **Barra de abas de modo no topo (sublinhado `#1E3350`):** `API REST` · `Conector local` · **`Compatibilidade maxPedido (Plug-and-Play)`**.
2. **Faixa de conexão em 1 linha limpa:** URL única para Entrada e Saída (`https://api.macuxifdv.com.br/compat/maxpedido` + `Copiar`), Login atual (`mx_compat_am2808`), Último login (`05/12 às 18:10`).
3. **4 KPIs compactos ocupando 100% da largura:** `Última carga` (`há 4 min`) · `Endpoints ativos` (`19`) · `Endpoints passivos` (`6`) · `Pedidos retornados hoje` (`48`).
4. **Tabela Modelo 1 — Monitor de Compatibilidade:** filtro `Todos / Ativos / Passivos`, colunas `ENDPOINT | MODO | ÚLTIMA CHAMADA | REGISTROS | SITUAÇÃO` (`Ativo` em texto limpo Grafite `#16202A`; `Passivo (200 OK)` em texto secundário `#4A5562` — sem badge verde!).
5. **Barra única de ações no rodapé:** **`Gerar / trocar senha`** (primário à esquerda) · **`Baixar Views WinThor (SQL)`** (secundário) · **`Desativar modo`** (destrutivo à direita).
6. **Modal `Credenciais geradas`:** exibe URL única, Login e Senha **uma única vez** com botões `Copiar` limpos e barra inferior única `Copiar tudo` · `Fechar`.

Simulações visuais entregues junto a esta ADR:
- `01_fdv_integracao_modo3_compat_1366.png`
- `02_fdv_compat_credencial_gerada_1366.png`
- `03_fdv_integracao_modo3_compat_1920.png`
- `04_fdv_integracao_modo3_compat_390.png`

---

## 10. Plano de PRs por Dono (`expand → migrate → contract`)

Cada PR pertence a **um único dono** (`.coord/donos.json`), com testes unitários, testes de banco (`*.db.test.ts`), `pnpm lint`, `pnpm typecheck`, `node scripts/coord.mjs verificar` e revisões independentes antes do merge:

| Ordem | PR / Lote | Dono | Escopo Principal | Verificações Obrigatórias |
|---|---|---|---|---|
| **PR 1** | Fundação de Banco + Views WinThor | `banco-dados` | Migração `0130_integracao_compat_maxpedido.{up,down}.sql` (tabela `compat_credencial`, `compat_endpoint_metrica`, `compat_sequencia`, `compat_pedido_mapa`, `compat_cliente_mapa`, `compat_staging`, `CHECK` em `empresa_modo`, `autenticar_compat_login`), atualização de `TABELAS_SEM_LEITURA`/`TABELAS_FORA_DO_SYNC`/`DEFINER_REVISADAS`, e `db/conector/views-winthor.sql` | `conferir-rls.sql`, teste de isolamento cross-tenant, teste de migração `up/down`, validação sintática das 12 views contra `SCHEMA_REGISTRO` |
| **PR 2** | SDK, Contratos e Registro da Rota | `engenheiro-software` | Evolução de `packages/platform-sdk/src/api-rest-v1.ts` (`compatibilidade_maxpedido` + `MODO_COMPAT_MAXPEDIDO_ATIVO` + finalidades HKDF `compat_maxpedido.jwt@v1`), regra de fronteira bloqueando import de `modules/integracao/compat/*` fora de `integracao`, registro do plugin `/compat/maxpedido` em `apps/api/src/app.ts`, ADR 0092 + Docs 02/03/06 | Testes unitários da máquina de estados `409`, checagem de fronteiras (`pnpm lint`), zero colisão de rotas no Fastify |
| **PR 3** | Camada Compat maxPedido (Entrada + Staging + Escudo 111) | `modulo-integracao` | `modules/integracao/compat/maxpedido/{auth,http,contratos,staging,tradutores,telemetria}`: `/Login` Argon2id + JWT isolado + `Sucess`, GZIP/Brotli com trava anti-zip-bomb 10 MB, normalizador Oracle MAIÚSCULO, resolvedor de Preço/IBGE/Caixa Master/Hierarquia, escudo 111 endpoints `200 OK` + telemetria sem PII | Testes unitários (`decimalOracleParaCentavos`, anti-zip-bomb 10 MB + 1 byte → `413`, JWT rejeitado no BKO), `*.db.test.ts` ponta a ponta |
| **PR 4** | Saída Passiva e Retornos (Pedidos + Clientes) | `modulo-integracao` | `modules/integracao/compat/maxpedido/saida/`: mapa sequencial `BIGINT ↔ UUID`, `GET/PUT StatusPedidos`, `PUT StatusCriticas` (T-0242 cortes/posições), `GET/PUT StatusClientes` (ADR 0069 revisões), rotas BKO/Portal de gestão do Modo 3 (ativar/desativar, gerar/trocar senha, listar métricas, download `views-winthor.sql`) | Testes de contrato contra `Objeto_Json.txt` e `Objeto_Json_Cli.txt`, idempotência de `Numpedrca`, imutabilidade de `numero_erp` |
| **PR 5** | Tela Portal `/config` › `Empresa › Integração` | `engenheiro-apps` + `modulo-integracao` *(separados por pasta)* | Evolução dos componentes de integração (`modules/integracao/web/`) e conexão no portal (`apps/web/components/portal/`) conforme os 4 prints aprovados (1366/1920/390 px) | Parecer `designer-ux`, `design-de-marca` e `corretor-redundancias` sem achados; testes RTL + fumaça visual |
| **PR 6** | Suíte Integrada de Aceite | `testes` | Bateria ponta a ponta simulando integrador MáximaTech v2026.10.08 real (login → GZIP carga completa 19 ativos + 6 passivos → pedido aprovado → `GET StatusPedidos` → `PUT StatusCriticas` com corte → `GET/PUT StatusClientes` → tentativa no Hub recebendo `409` → rollback seguro) | Critérios de aceite 100% verdes em `tests/` |

---

## 11. Alternativas Consideradas e Consequências

- **Aceitar campos Oracle diretamente no Hub `/integracao/v1`:** recusada — poluiria os contratos canônicos e violaria a Regra 1 e a paridade com a ADR 0027.
- **Usar sequência global (`CREATE SEQUENCE`) para `numpedrca`:** recusada — exporia o volume de pedidos de outros tenants. A tabela `integracao.compat_sequencia` com RLS por `tenant_id` garante isolamento total.
- **Retornar `404` nos endpoints secundários não consumidos:** recusada — quebra o agendador do integrador MáximaTech. O escudo passivo `200 OK` com telemetria sem PII mantém o cliente operando e dá visibilidade total no Monitor de Compatibilidade.
- **Compartilhar a tabela `core.usuario` ou o segredo JWT de usuários com `/compat/maxpedido/Login`:** recusada — criaria superfície de escalada de privilégio entre credencial de máquina e login de humanos no BKO/App.
