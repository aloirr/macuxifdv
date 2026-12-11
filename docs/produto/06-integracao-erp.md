# 06 — Integração com o ERP do cliente

## Sua proposta
Banco em nuvem do Macuxi conectando-se ao banco do cliente via API REST, extraindo todos os dados necessários.

## Crítica
| Ponto | Risco | Recomendação |
|---|---|---|
| **REST como padrão** | Correto: é universal, fácil de testar, documentar (OpenAPI) e proteger. | **Manter REST** — mas com o Macuxi como **dono do contrato** (Hub de Integração), não adaptando o Macuxi a cada API de cliente. |
| **Quem expõe a API?** | A maioria dos ERPs instalados localmente não tem API REST; pedir ao cliente para criar uma atrasa a venda em meses. | **Conector Macuxi** instalado no servidor do cliente, que lê o banco do ERP (views SQL somente leitura) e **empurra** os dados ao Hub. |
| **Nuvem acessando o banco do cliente** | Exige abrir firewall/VPN, expõe o banco na internet, trava em TI do cliente. | Conexão **sempre de saída** (do cliente para a nuvem, HTTPS 443). Nada de porta aberta no cliente. |
| **"Extrair todos os dados"** | Cargas completas repetidas são lentas, caras e pesam no ERP. | **Delta**: carga inicial completa uma vez; depois só o que mudou (data de alteração/rowversion), mais reconciliação diária por contagem e totais. |
| **ERPs na nuvem** | Já têm API própria. | **Adaptador nuvem-a-nuvem** no Hub (o Hub chama a API do ERP), sem Conector. |
| **Clientes pequenos** | Sem TI, sem servidor. | **Conector** num computador da empresa ou **API** (`/integracao/v1`). Não há carga por arquivo (CSV) no BKO nem no portal (R-20261121-235000-alexandre, item 5; saiu na v1.0.24). |

**Conclusão**: REST sim, em dois caminhos sobre o **mesmo contrato canônico** — Conector (padrão) e API (nuvem-a-nuvem ou o próprio ERP chamando o Hub).

## Fluxos
```
ERP local ──views SQL──► Conector ──HTTPS POST /integracao/v1/lotes──► Hub ──► staging ──validação──► schemas dos módulos ──► eventos ──► apps
ERP local ◄──tabela de entrada/API do ERP── Conector ◄──GET /integracao/v1/pedidos/pendentes── Hub ◄── pedidos aprovados
                                            Conector ──POST /integracao/v1/pedidos/{id}/retorno (nº ERP, status, faturamento)──► Hub
```

## Contrato canônico (entidades e frequência sugerida)
| Entidade | Direção | Frequência | Observação |
|---|---|---|---|
| Filiais | ERP → Macuxi | diário | `filial`: código, nome e cidade/UF (RN-CORE-39, ADR 0040, T-0149). Vem **antes** de cliente, preço, estoque e escalonada. O BKO também cadastra; a empresa nasce com a filial padrão |
| Clientes, contatos, carteira | ERP → Macuxi | 1 h | o cliente traz `filial_external_id` (vazio = filial padrão, RN-CORE-39). | carteira pode ser mantida no Macuxi se o ERP não tiver; cliente sem campo obrigatório entra com `cadastro_incompleto` (RN-INT-14); o cliente traz as **formas de pagamento permitidas** e o **prazo médio máximo** (RN-VEN-25, 06/11) |
| Produtos, categorias, marcas | ERP → Macuxi | 1 h | conteúdo rico (fotos, argumentos) é do Macuxi |
| Árvore do catálogo (nós e produto → nó) | ERP → Macuxi | diário | níveis e nomes do ERP (RF-CAT-04) |
| Unidades de venda do produto | ERP → Macuxi | 1 h | medida da unidade e embalagem (sigla + quantidade) pelas **siglas cadastradas** no tenant (sigla desconhecida = `referencia_ausente`, RN-CORE-19); EAN; preço próprio da embalagem opcional na tabela (RN-VEN-15) |
| Custo e preço de venda do produto | ERP → Macuxi | 1 h | `custo_cents`, `preco_venda_cents`, `desconto_maximo_pct` opcional; o custo nunca vai ao app (RN-CORE-18) |
| Aplicação do produto (descrição 2) | ERP → Macuxi | 1 h | `aplicacao`, texto até 2.000; texto maior chega cortado em 2.000, com aviso no monitor de integração (RN-CAT-11, T-0084) |
| Referência cruzada do produto | ERP → Macuxi | 1 h | `referencias: [{ marca_external_id \| marca_nome, codigo }]`, até 3, código até 30. O ERP não conhece os ids do Macuxi, por isso manda a marca pelo `external_id` ou pelo nome da marca concorrente cadastrada no Promotor; marca desconhecida ou inativa descarta só a referência, com registro no log do consumidor do Catálogo (sem dado pessoal); o aviso no monitor da integração fica para depois (backlog). Passou de 3, o Hub corta com aviso `referencias_cortadas` (RN-CAT-09, T-0085) |
| Oferece junto do produto | ERP → Macuxi | 1 h | `oferece_junto: [produto_external_id]`, até 5 (RF-CAT-09, T-0085) |
| Endereços de entrega do cliente | ERP → Macuxi | 1 h | principal + outros (RN-VEN-17) |
| Transportadoras | ERP → Macuxi | diário | opcional; o BKO também cadastra (RF-VEN-13) |
| Tabelas de preço | ERP → Macuxi | 15 min | o item traz `filial_external_id`, porque o preço vale por filial (RN-CORE-39). A tabela do cliente sem nenhum item na filial dele usa os itens da filial padrão; vigência; **só o preço da unidade** (RN-VEN-15, 06/11): o preço da embalagem é calculado, sem preço de caixa digitado |
| Tabela escalonada | ERP → Macuxi | 15 min | `tabela_escalonada`: produto, embalagem (UN ou a do produto), quantidade mínima, preço por unidade de medida em centavos, vigência e, opcional, a tabela de preço ou o grupo de clientes (RN-VEN-23, 06/11). O BKO também cadastra |
| Estoque por depósito | ERP → Macuxi | 5–15 min | só saldo; reservas são do Macuxi. O depósito tem `filial_external_id`, e o estoque da filial é a soma dos depósitos dela (RN-CORE-39) |
| Financeiro (limite, saldo) e títulos | ERP → Macuxi | 1 h | títulos abertos + baixados recentes |
| Formas de pagamento e prazos | ERP → Macuxi | diário | `forma_pagamento` (código, nome, ativo) e `prazo_pagamento` (forma, código, descrição, parcelas em dias e prazo médio em dias digitado no ERP, todos obrigatórios na `versao_contrato` `v2`; ADR 0072). Substituem as "condições de pagamento" (RN-VEN-24, 06/11). O ERP é a fonte única; o BKO só consulta |
| Faturamento / devoluções | ERP → Macuxi | 15 min | alimenta metas e status |
| Pedidos aprovados | Macuxi → ERP | contínuo (poll 1–2 min) | idempotente por UUID; cada item leva `aplicacao` (retrato gravado no pedido, até 1.000, nulo quando o vendedor desmarcou; RN-VEN-19, T-0084); leva endereço de entrega (retrato do pedido, com `origem` `erp` ou `editado`; o editado vale só para o pedido e não muda o cadastro, RN-VEN-17; no ERP, `external_id` nulo = usar os campos de texto, o que funciona também no Conector 1.3.x; T-0141), frete (modalidade e, no FOB, transportadora cadastrada ou digitada; sem valor), medida, quantidade da embalagem e quantidade em unidades por item, descontos e acréscimos do item e do pedido (RN-INT-08); o pedido leva a forma de pagamento, o prazo e o prazo médio (RN-VEN-24, 06/11). O pedido leva também a **filial** (retrato da filial do cliente no recebimento, RN-CORE-39). Pedido de filial que não é a padrão exige o **Conector 1.4.0**: espera na fila, sem ser recusado (ADR 0040, T-0149) |
| Retorno do pedido (nº ERP, status, nota) | ERP → Macuxi | contínuo | |

### Bloco `frete` do pedido devolvido ao ERP (RN-VEN-16, R-20261102-105040)
```json
"frete": { "modalidade": "CIF" }
"frete": { "modalidade": "FOB", "transportadora": { "tipo": "cadastrada", "id": "…" } }
"frete": { "modalidade": "FOB", "transportadora": { "tipo": "digitada", "nome": "…", "cnpj": "…", "telefone": "…" } }
```
O mapeamento para a NF-e é do ERP (orientação ao cliente): CIF → `modFrete` 0 (transportadora contratada pela empresa) ou 3 (frota própria); FOB → `modFrete` 1, com o grupo da transportadora preenchido com os dados enviados.

## Regras técnicas
- **Lote**: `POST /integracao/v1/lotes` com `entidade`, `modo` (completo | delta), `cursor`, até 5.000 registros; resposta 202 com id do lote; processamento assíncrono em staging; resultado por linha.
- **Idempotência**: chave `external_id` + hash do registro; reenvio não duplica.
- **Validação** com os schemas Zod de `modules/integracao/contracts`; linhas com erro vão para `lote_linha_erro` com motivo legível no BKO; não travam o lote inteiro.
- **Segurança**: credencial por Conector (OAuth2 client credentials ou chave de API rotacionável), escopo por tenant, opção de lista de IPs; usuário do banco do ERP **somente leitura nas views** (e escrita só na tabela de entrada de pedidos).
- **Resiliência**: Conector com fila local em disco, reenvio com backoff, sinal de vida a cada 1 min; alerta no BKO se ficar 15 min sem sinal.
- **Mapeamento**: tela no BKO para de-para de códigos (condição de pagamento, depósito, status).
- **Views-modelo**: `db/conector/views-modelo.sql` com as colunas esperadas por entidade — o técnico do cliente adapta o `SELECT` ao ERP dele.

## Conector Macuxi
Node + TypeScript empacotado como executável e serviço Windows; configuração por arquivo + tela local simples; drivers SQL Server, PostgreSQL, Oracle, MySQL e Firebird (prioridade pela base de clientes); atualização automática; logs locais por 30 dias.

## Evolução REST do FDV e Consumidor Nativo do Macuxi ERP (ADR 0089 · ADR 0027 r2)
> Aprovado pelo Alexandre em **04/12/2026, 07h08 (Manaus)** (`FDV-REST aprovado`; T-0227; RF-INT-07 a RF-INT-12; RN-INT-24 a RN-INT-33). Desenho arquitetural completo em `docs/decisoes/0089-api-rest-fdv-e-consumidor-macuxi-erp.md`, alinhado 1:1 com a **ADR 0027 r2** do Macuxi ERP (`aloirr/macuxierp`, `docs/decisoes/0027-api-rest-central-erp.md`).

### Dois modos mutuamente exclusivos por empresa
No portal `config.` (`Empresa › Integração`), seguindo a **Regra de Paridade** com `Plataforma › Integração` do Macuxi ERP (sem campo "Sentido", sem redundância de "Nome", **MENOS É MAIS** e **Botões sempre embaixo e juntos**), cada empresa opera em exatamente um modo:

1. **`API REST do Macuxi FDV` (`hub_proprio` — venda independente):** voltado a clientes que usam o FDV com **outros ERPs** (WinThor, Protheus, Sankhya, Senior, ERPs locais ou via **Conector Macuxi on-premise**). O FDV é o servidor, gera a chave com matriz de escopos `<recurso>:<acao>` (preservando 100% de compatibilidade com chaves legadas `integracao.v1` e todas as rotas clássicas do Conector) e expõe OpenAPI 3.1 determinístico.
2. **`Conectar ao Macuxi ERP` (`consumidor_erp_rest` — ecossistema nativo Macuxi):** voltado a clientes que usam **Macuxi ERP + Macuxi FDV**. O FDV é o consumidor: guarda cifradas em `integracao.conexao_erp_rest` (AES-256-GCM + HKDF sobre `MACUXI_CHAVE_SEGREDOS_V<n>`) a Chave de API e o segredo HMAC gerados no Macuxi ERP, consome os 14 recursos da ADR 0027 por REST delta (`GET /v1/<recurso>`) e Webhooks assinados (`POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo`, HMAC-SHA256, anti-replay ±5 min, janela dupla de 24 h), envia pedidos (`POST /v1/pedidos`) e pré-cadastros (`POST/PUT /v1/pre-cadastros`) em tempo real e injeta os dados recebidos **exatamente no mesmo pipeline interno do `modules/integracao`** (`aplicar-lote.ts`, guarda monotônica, `registro_atual` e eventos `integracao.<entidade>.atualizado@1`, respeitando estritamente a Regra 1 de fronteiras).

### Os 17 recursos REST sob `/integracao/v1` (e alias `/v1`)
A API REST própria do FDV adota o mesmo padrão da ADR 0027 (paginação delta por cursor opaco, resolução determinística por UUID ou `ext:<external_id>`, CRUD unitário idempotente por `Idempotency-Key`, `DELETE` lógico, lotes de até 5.000 registros / 8 MiB / trava de 30% e OpenAPI 3.1) para **17 recursos**:
- **14 recursos alinhados 1:1 à ADR 0027 do Macuxi ERP:** `filiais`, `vendedores`, `catalogo`, `formas-pagamento`, `prazos-pagamento`, `produtos` (com `unidades`), `precos`, `estoque`, `clientes`, `enderecos`, `pedidos`, `pre-cadastros`, `titulos` e `notas-fiscais`.
- **3 recursos exclusivos do FDV:** `transportadoras`, `tabelas-escalonadas` e `rotas`.
- **Alias curto `/v1/<recurso>` sem colisão:** 16 recursos atendem diretamente em `/v1/<recurso>` (autenticação exclusiva de máquina `Bearer` + `X-Macuxi-Conector-Id`), e `catalogo` atende no alias curto em **`/v1/catalogo-nos`** para preservar intactas as rotas JWT existentes de `/v1/catalogo/*` do BKO e dos apps (no prefixo canônico `/integracao/v1/catalogo` o nome segue idêntico à ADR 0027).

### Trava anti-duplicidade (`409 Conflict`) e virada controlada
Para eliminar estruturalmente qualquer corrida ou dupla gravação entre o empurre legado do Macuxi ERP e o consumidor REST do FDV, a tabela `integracao.empresa_modo` (uma linha viva por `tenant_id`, transições sob `pg_advisory_xact_lock`) controla a máquina de estados **`hub_proprio` → `em_virada_validacao` → `consumidor_erp_rest`**:
- Em `em_virada_validacao` ou `consumidor_erp_rest`, toda chamada de escrita recebida pelo Hub (`/integracao/v1` ou `/v1`) nas 14 entidades geridas pelo Macuxi ERP é recusada imediatamente com **HTTP `409 Conflict`** (`EM_VIRADA_VALIDACAO` ou `MODO_CONSUMIDOR_ERP_ATIVO`, RN-INT-24).
- Os 3 recursos exclusivos do FDV (`transportadoras`, `tabelas-escalonadas`, `rotas`) permanecem editáveis normalmente pelo BKO (ou credencial segregada).
- A virada segue o protocolo seguro da RN-INT-33 (pausa no legado do ERP → validação e reconciliação por `external_id` com divergência 0 → ciclo completo de pedido e retorno → promoção auditada), com rollback controlado em menos de 3 minutos (pausa o worker consumidor antes de reabrir o Hub).

## Modo 3 — Compatibilidade Plug-and-Play maxPedido (ADR 0092)
> Aprovado pelo Alexandre (ADR 0092, Frente F; RF-INT-13 a RF-INT-16; RN-INT-34 a RN-INT-41). Desenho arquitetural completo em `docs/decisoes/0092-modo-3-compatibilidade-maxpedido.md`.

Voltado a distribuidoras e atacadistas (ex.: TOTVS WinThor) que já possuem o integrador da especificação maxPedido (v2026.10.08) rodando no servidor local e desejam migrar para o Macuxi FDV trocando apenas a URL base, o login e a senha:
- **Isolamento total (RN-INT-34):** toda a adaptação de protocolo mora em `modules/integracao/compat/maxpedido/` e traduz os payloads diretamente para o pipeline canônico da ADR 0089 (centavos exatos `BigInt` `HALF_UP`, UTC, validação Zod), sem nenhum vocabulário legado fora dessa pasta.
- **Autenticação, compressão e trava (RN-INT-35..37):** rotas sob `/compat/maxpedido/*` (suporte dual com e sem `/api/v1`), login Argon2id + pepper com JWT HS256 isolado via HKDF (recusado com `401` no BKO/Portal/App), GZIP/Brotli streaming com teto anti-zip-bomb de **10 MiB** pós-descompressão (`413`) e **2 MiB** comprimido, e trava anti-duplicidade total `409 MODO_COMPAT_MAXPEDIDO_ATIVO` no Hub.
- **Escudo 111+ endpoints, polling passivo e views Oracle (RN-INT-39..41):** escudo `200 OK` para endpoints passivos com telemetria sem PII no Monitor de Compatibilidade (`Empresa › Integração › Compatibilidade maxPedido (Plug-and-Play)`), polling passivo de pedidos e pré-cadastros com retorno operacional T-0242 e pacote pronto `db/conector/views-winthor.sql` (12 views Oracle somente leitura) disponível para download autenticado no Portal.

---

## Padrão Oficial de `external_id` — Chaves Naturais Limpas (`T-0255` · Paridade 1:1 com ERP `T-0243`)

> **Decisão aprovada pelo Alexandre (`11/12/2026`, Manaus — `R-20261211-160000-gerente-projetos`):** todos os `external_id` de registros recebidos de ERP externo, Conector, Simulador ou Macuxi ERP adotam exclusivamente a **chave natural limpa do ERP de origem** (até **200 caracteres**), sem prefixo de empresa (`THA-`/`BAP-`) e sem prefixo de tabela/entidade (`FIL-`/`CLI-`/`PRO-`/`VEN-`/`FOR-`/`PRZ-`/`TAB-`/`PRE-`/`EST-`/`PED-`/`NF-`/`TIT-`).

- **Registros nativos:** pré-cadastros e registros nascidos nativamente no Macuxi FDV mantêm `external_id = NULL` (`RN-CORE-59`), e pedidos offline do App FDV continuam usando `pedido_uuid` (UUID v4).
- **Chaves compostas:** separadas por hífen `-` (amigável a URLs REST `ext:<external_id>` sem *percent-encoding*):
  - **Filial:** `<codigo>` (ex.: `0101001`)
  - **Vendedor:** `<codigo_6d>` (ex.: `000001`)
  - **Forma de pagamento:** `<codigo_forma>` (ex.: `BOLETO`, `PIX`, `DINHEIRO`, `CARTAO_CREDITO`, `CARTAO_DEBITO`)
  - **Prazo / Condição de pagamento:** `<codigo_condicao>` (ex.: `001`, `016`, `028`)
  - **Produto (e referências `oferece_junto` / `similares`):** `<sku>` puro (ex.: `CXD13062`)
  - **Tabela de preço (`tabela_external_id`):** `<codigo_tabela>` puro (ex.: `AM1`, `PA1`)
  - **Preço (item de tabela):** `<filial>-<tabela>-<sku>-<unidade>` por filial ou `<tabela>-<sku>-<unidade>` geral (ex.: `0101001-AM1-CXD13062-UN`)
  - **Depósito e Estoque:** depósito `<filial>-<deposito>` (`0101001-01`) e saldo `<filial>-<deposito>-<sku>` (`0101001-01-CXD13062`)
  - **Cliente:** `<codigo>-<loja>` (ex.: `000001-01`)
  - **Pedido histórico:** `<filial>-<numero_pedido>` (ex.: `0101002-123456`)
  - **Nota fiscal histórica:** `<filial>-<serie>-<numero_nf>` (ex.: `0101002-1-45890`)
  - **Título / Parcela histórica:** `<filial>-<serie>-<numero_nf>-<parcela>` (ex.: `0101002-1-45890-1`)

---

## Procedimento Operacional — Reimportação/Reenvio Idempotente de Clientes Antigos (`cliente → tabela de preços`)

Aplicável sempre que clientes já sincronizados anteriormente no Macuxi FDV precisarem preencher ou atualizar o vínculo `tabela_preco_external_id` (ex.: `000001-01` → `AM1`):

1. **Garantir tabelas de preços ativas no ERP/Hub:** certifique-se de que as tabelas de preços (ex.: `AM1`) já estejam ativas no ERP ou no Hub (`/integracao/v1` / `/v1/tabelas-preco`). No FDV, `planejarVinculoTabelaDoErp` resolve o vínculo por `tabela_preco_external_id` sem alterar `id` interno nem duplicar clientes.
2. **Reenviar clientes preservando o mesmo `external_id`:**
   - **Modo Consumidor REST (`consumidor_erp_rest`):** após reimportar os clientes no Macuxi ERP (com o mesmo `external_id` e `tabela_preco_external_id` preenchido), o próximo ciclo delta (`GET /v1/clientes?alterado_desde=...`) ou webhook sincroniza somente os registros alterados e aplica o vínculo via `integracao.cliente.atualizado@1`.
   - **Modo Hub Próprio (`hub_proprio`):** reenvie o lote de `clientes` em modo `delta` (ou reenvio isolado pelo ERP/Conector) com o mesmo `external_id` e `tabela_preco_external_id`. Registros com payload inalterado são contabilizados como `inalteradas`; registros com vínculo novo atualizam a carteira de forma 100% idempotente.
3. **Conferência pós-execução (aceite operacional):**
   - Validar no Monitor de Integração que não há rejeições de aplicação nem duplicação em `vendedor.cliente` (**0 duplicatas** por `external_id`);
   - Confirmar no **App Campo offline** (após sincronização) a aplicação dos preços da tabela vinculada (validado no ciclo piloto com **4.466** clientes atualizados sem duplicação e `000001-01` → `AM1`, `AUDSUP1` R$ 102,49 / saldo `78` e `AUDSUP2` R$ 386,12 / saldo `33`).



