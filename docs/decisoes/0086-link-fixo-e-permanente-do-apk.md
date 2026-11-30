# ADR 0086 — Link fixo e permanente do APK do Campo e do Gestão

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0219 (v1.0.46). Regra: RN-CORE-67, na redação da T-0219 ("APKs por link fixo e permanente").
- **Autor**: engenheiro-software
- **Origem**: decisão do dono do produto, 30/11/2026, ~17h50 (Manaus), literal: "AP1 permanente. O link deve ser o mesmo para todos os clientes do fdv. Sempre que lancar uma nova versão, o admin pode ir la na pagina e compartilhar o link para a turma. AP2 sim".
- **Desenho**: `docs/desenho/T-0219.md`.
- **Emenda**:
  - a **ADR 0065**: sai o item 3 (`POST /v1/core/apps/download`) e a parte do item 4 que fazia o `apk_url` antigo apontar para a página `GET /v1/app/atualizar`. A regra "nenhuma rota pública serve o APK" passa a ser "nenhuma rota pública serve os **bytes** do APK": a rota pública só redireciona para o bucket privado;
  - a **ADR 0074** inteira: acaba a validade de 24 h, com `VALIDADE_LINK_APP_S` e `validadeDoLinkS`;
  - o **§2.4 e o §3.3 do desenho da T-0218** (janela "Gerar link") e a **premissa (f) da T-0218** (super-admin sem tela de link), que passa a ser regra.
- **Não muda**: o link do Conector (ADR 0037), o bucket privado, o `apk-publicar.yml` e o `ultimo.json`, o bloqueio do app antigo (ADR 0070) e os endereços (ADR 0071).

## Contexto
Desde a T-0190, o APK só sai por um link temporário que o administrador gera no portal, com licença conferida e auditoria. A ADR 0074 levou a validade a 24 h, porque o link vencia antes de chegar ao vendedor. A T-0218 levou o botão "Gerar link" para a página Apps do BKO.

O dono do produto decidiu (AP1) que o link é **permanente** e **o mesmo para todos os clientes**: a cada versão nova, o administrador abre a página Apps e repassa o mesmo link à equipe. Decidiu também (AP2) que o super-admin do time Macuxi deixa de gerar link no portal.

O APK sozinho não dá acesso: o app exige login, licença do módulo e a versão vigente (ADR 0070). O binário é o mesmo para todos os tenants e não leva dado de cliente.

## Decisão
1. **Um link fixo por app, no host da API:**
   - `https://api.macuxifdv.com.br/v1/apps/baixar/campo`
   - `https://api.macuxifdv.com.br/v1/apps/baixar/gestao`

   A base é `MACUXI_API_URL_PUBLICA` (padrão `https://api.macuxifdv.com.br`), a mesma do `apk_url` antigo. O caminho é a constante `ROTA_LINK_FIXO_APP = '/v1/apps/baixar'` do SDK, e o link sai sempre de `linkFixoDoApp(urlApiPublica, variante)`.
2. **Rota pública do Core, `GET /v1/apps/baixar/:variante`** (`rotasPublicas`, com `limite`):
   - sem token, sem tenant, sem cabeçalho de entrada e sem dado de cliente;
   - lê o `ultimo.json` da variante (`ctx.pacotes.linkDoUltimo`) e responde **302** para a URL assinada do APK vigente, com `Cache-Control: no-store` e `Referrer-Policy: no-referrer`, sem corpo;
   - variante desconhecida ou sem pacote publicado: **404** sem detalhe interno; armazenamento fora: **503** `ARMAZENAMENTO_INDISPONIVEL`; acima do limite por IP: **429** `MUITAS_TENTATIVAS` com `Retry-After`;
   - o bucket continua **privado**: a API nunca serve os bytes.
3. **Validade da URL assinada: a do Conector**, `MACUXI_PACOTES_VALIDADE_S` (padrão 300 s, de 60 a 900 s; `VALIDADE_LINK_PACOTE_S` do SDK). `VALIDADE_LINK_APP_S` e `validadeDoLinkS` saem. O link fixo não vence; quem vence é o redirecionamento, gerado de novo a cada clique.
4. **SDK: rota pública de redirecionamento.** A `RotaPublica` ganha `redireciona: true`, que só vale no Core, em `GET`, sem corpo, `cache`, `conexao`, `cookieSessao`, `tipoConteudo` nem `status`. O `executar` devolve `{ local }`. A API confere o `local` com `urlDePacoteValida` (só `https`; `http://localhost` fora da produção) e responde 302. Só essa rota recebe `ctx.pacotes`; o `ctx.banco` dela não abre tenant.
5. **Licença no app, não no download.** O download não confere licença nem tenant. A licença segue exigida no login e nas rotas do app. Quem **vê** o link na página Apps continua sendo quem tem `app.baixar` (admin), e só nos apps que a empresa licencia.
6. **Sem auditoria por download nem por geração.** Não há mais geração. As ações `core.app_download_link` e `core.app_apk_link` deixam de ser gravadas; os registros antigos ficam na auditoria, sem migração. Nenhum log guarda a URL assinada nem o IP junto do link.
7. **AP2.** Sai `POST /v1/core/apps/download` com o contrato dele. O portal não tem tela nem botão de gerar link do APK, nem para o super-admin. O link sai só pela página Apps do BKO.
8. **O app logado continua com `POST /v1/core/app/apk`** (T-0195), com o mesmo contrato: os apps instalados o usam na tela de atualização, inclusive bloqueados (426). Ele passa a assinar a URL como a rota pública, sem conferir licença e sem auditar.
9. **`apk_url` do contrato antigo** de `GET /v1/app/versao` (apps v1.0.17 e v1.0.18) passa a ser o link fixo da variante. A página `GET /v1/app/atualizar` sai.

## Alternativas
- **Link em `fdv.macuxifdv.com.br/apps/baixar/<app>`, repassado pelo BKO à API.** Recusada:
  - `/apps` no `fdv.` já é a página Apps da T-0218, pelo `[...caminho]` do BKO; `baixar` viraria subpágina do BKO;
  - o Next teria de repassar a rota à API, e o `fdv./config` tem Access da Cloudflare, o que mistura regra de proxy com download público;
  - o `api.` já é público, estável (ADR 0071, item 1) e é o host do `apk_url` antigo.
- **Bucket ou objeto público com nome fixo.** Recusada pela premissa (c) da tarefa: o arquivo ficaria exposto sem limite de taxa e sem como trocar a política depois.
- **API servindo os bytes.** Recusada pela ADR 0065: prende a API e a banda.
- **Validade própria dos APKs (constante nova de minutos).** Recusada: com o link permanente, a URL assinada só precisa durar o redirecionamento; a validade do Conector já é de minutos e configurável, e uma constante a mais é mais um lugar com a mesma informação.
- **Manter `POST apps/download` só para o super-admin.** Recusada por AP2.
- **Tirar `POST /v1/core/app/apk` e montar o link fixo no app.** Recusada nesta versão: os apps instalados (v1.0.33 a v1.0.45) chamam essa rota para se atualizar, inclusive bloqueados. Trocar exige build novo e não traz ganho ao usuário.
- **Contar downloads.** Recusada agora: sem pedido do dono do produto, seria tabela nova e escrita numa rota pública.

## Consequências
- Um link vazado baixa o APK para sempre. Aceito pelo dono do produto: o APK é o mesmo para todos e não abre nada sem login, licença e versão vigente.
- A cada clique a API lê o `ultimo.json` no bucket e assina um GET. O limite por IP segura o abuso. Uma versão nova chega ao link no clique seguinte à publicação.
- Download retomado depois da validade (ex.: rede caiu no meio) falha no bucket; o usuário toca no link fixo de novo.
- O 302 não fica em cache (`no-store`), e um proxy no caminho não guarda a URL assinada.
- Com a rota `apps/download` fora, o Core fica sem rota `superAdmin: 'aceita'`; os testes do portal que a usavam passam a usar uma rota `'aceita'` da Integração (desenho, §8).
- A RN-CORE-67 já está reescrita no doc 03 pela T-0219. As ADRs 0065 e 0074 recebem a nota "Emendada pela ADR 0086".
