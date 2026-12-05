# ADR 0090 — Assistente IA ("Gerar orçamento com IA") e Painel Multi-Provedor (`/config › Assistente IA`)

- **Status:** Aprovada e em execução — 05/12/2026 (Manaus, UTC−4)
- **Data:** 05/12/2026 (Manaus, UTC−4)
- **Autores:** Arquiteto de Software · Designer UX · Design de Marca
- **Relacionadas:** ADR 0013, ADR 0029, ADR 0052, ADR 0066, ADR 0071, ADR 0076, ADR 0080, ADR 0089

## 1. Contexto

Vendedores em rota (App Campo) e operadores comerciais (BKO Web) gastam tempo relevante montando orçamentos repetitivos (complemento da última compra, composição de mix para atingir um valor alvo ou levantamento de peças por veículo/aplicação). Ao mesmo tempo, o uso corporativo de IA generativa exige:

1. **Independência de fornecedor (multi-provedor):** capacidade de operar com **Anthropic (Claude)**, **OpenAI (ChatGPT)** ou **Google (Gemini)** sem reescrever o produto;
2. **Controle rígido de custos:** teto mensal global em US$ com alerta visual em 80% e pausa automática opcional em 100%, além de cotas mensais por empresa e por usuário;
3. **Determinismo comercial:** zero alucinação de preço, estoque, desconto, alçada ou fator de Caixa Master (`RN-VEN-15`, `RN-VEN-42`, `RN-CORE-18`);
4. **Conformidade LGPD absoluta:** zero persistência de prompts brutos com dados pessoais ou arquivos/streams de áudio;
5. **Isolamento de papel:** respeito inegociável à **Regra 7** (Promotor nunca acessa vendas ou orçamentos — oculto na UI e `403 PROIBIDO_PROMOTOR` na API).

## 2. Decisão Arquitetural

### 2.1 Camada de Abstração Multi-Provedor
- Porta única `AdaptadorProvedorIa` com três adaptadores oficiais em `apps/api/src/ia/provedores.ts`:
  - **Claude (Anthropic):** modelos oficiais `claude-haiku-5-5` (padrão) e `claude-sonnet-5-5` (complexo) + ID customizado opcional; suporte a Prompt Caching (`cache_control: ephemeral`) e Tool Calling;
  - **ChatGPT (OpenAI):** modelos oficiais `gpt-4o-mini`, `gpt-4.1-mini` (padrão) e `gpt-5-mini` (complexo) + ID customizado opcional; suporte a Tool Calling e transcrição transitória em memória;
  - **Gemini (Google):** modelos oficiais `gemini-2.5-flash-lite` (padrão), `gemini-2.5-flash` (complexo) e `gemini-3.1-pro` + ID customizado opcional; suporte a Function Calling e transcrição transitória em memória.
- Apenas **um provedor** permanece ativo globalmente por vez (`ativo = true`).
- Todas as chamadas HTTP de saída passam obrigatoriamente por allowlist estrita de hosts HTTPS oficiais (`api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`) e pelo cliente anti-SSRF `@macuxi/platform-sdk/http-saida`, com timeout rígido (25 s orçamento / 10 s teste).

### 2.2 Cofre Cifrado (AES-256-GCM + HKDF-SHA256)
- Segue exatamente o padrão das ADRs 0066, 0080 e 0089:
  - Chave-mestra `MACUXI_CHAVE_SEGREDOS_V<n>` (fora do banco e do backup);
  - Subchave derivada via HKDF-SHA256 com `info = 'plataforma.ia_provedor.chave_api@v1'`;
  - AAD obrigatório `plataforma.ia_provedor|<provedor>|<config_id>`;
  - IV aleatório de 12 bytes, tag de autenticação de 16 bytes;
  - Subchave zerada em memória (`subchave.fill(0)`) ao término de cada operação;
  - Nenhuma API devolve a chave em claro (apenas prefixo mascarado de 6 a 12 caracteres);
  - Tabela `plataforma.ia_provedor_config` sem acesso direto para `macuxi_app`, `macuxi_leitura`, `macuxi_worker` ou `macuxi_portal` (`TABELAS_SO_POR_FUNCAO`), com gatilho que zera cifra/IV/tag/versão/prefixo ao revogar.

### 2.3 Tool Calling Fechado com Domínio Real (5 Ferramentas Determinísticas)
A IA atua exclusivamente como orquestrador semântico. Toda leitura e todo cálculo passam por **5 ferramentas fechadas** executadas no servidor sob RLS e carteira do vendedor:
1. `buscar_clientes_carteira`
2. `ler_historico_compras_cliente`
3. `buscar_produtos_catalogo` (**proibido retornar custo/margem/markup — `RN-CORE-18`**)
4. `sugerir_cross_sell_e_mix`
5. `montar_rascunho_orcamento` (preço sempre por unidade base, Caixa Master via fator oficial `RN-VEN-15`, totais inteiros em centavos e área `Alertas:` conforme `RN-VEN-42`).

### 2.4 Privacidade LGPD (Zero Prompt Bruto e Zero Áudio)
- Prompts brutos, transcrições de voz e buffers de áudio **nunca** são persistidos em banco ou logs (buffers de áudio são zerados imediatamente em `finally`).
- A tabela `plataforma.ia_telemetria_execucao` grava exclusivamente contadores anônimos, enum de intenção, termos técnicos sanitizados (`sanitizarTermosTecnicosIa`), canal (`texto | voz`), atalho utilizado, tokens e custo estimado em microdólares (`custo_estimado_micro_usd`).
- O resumo executivo do período envia ao provedor exclusivamente contadores agregados anônimos.

### 2.5 Banco de Dados (Migração `0128_plataforma_assistente_ia`)
- 6 tabelas no schema `plataforma` (`ia_provedor_config`, `ia_trava_global`, `ia_empresa_config`, `ia_usuario_cota`, `ia_telemetria_execucao`, `ia_resumo_executivo`) com Regra 5, RLS ligado e forçado, zero FKs cross-schema, 10 funções `plataforma.sa_ia_*` (`macuxi_portal`) e 2 funções `plataforma.ia_contexto_execucao` / `plataforma.ia_status_usuario` (`macuxi_app`).

### 2.6 Padrão Visual e Diretrizes de Enxugamento Aprovadas
- Portal `/config › Assistente IA`: 2 abas (`Provedores e Travas` e `Consumo e Pesquisas`) com sublinhado Azul Noite `#1E3350`, 1 único campo `Chave de API`, zero textos de bastidores/explicação repetidos, Tabela Modelo 1 com coluna `Situação` unificada (selo somente na exceção), 4 períodos autorizados (`Hoje`, `7 dias`, `Mês atual`, `Mês anterior`) e botão `Gerar resumo executivo do período` (sem botão `Exportar CSV` extra).
- BKO Web › Pedidos e App Campo: botão `Gerar orçamento com IA` junto no rodapé único (oculto para Promotor), entrada texto/voz + apenas os 3 atalhos rápidos autorizados, aviso de internet exibido **somente quando offline**, e alertas exibidos **apenas** na barra `Alertas:` (`RN-VEN-42`).

## 3. Consequências
- Trocar entre Claude, ChatGPT e Gemini exige apenas um clique no portal `/config › Assistente IA`, sem deploy nem mudança de código.
- Custos ficam previsíveis com alerta automático em 80%, pausa automática em 100% e cotas por empresa/usuário.
- O rascunho gerado online entra no fluxo padrão editável e offline-first (`RN-VEN-38`/`39`) e exige revisão humana explícita antes de confirmar.
