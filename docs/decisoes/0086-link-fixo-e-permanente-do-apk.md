# ADR 0086 — Link fixo e permanente do APK do Campo e do Gestão

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0219 (v1.0.46). Regra: RN-CORE-67, na redação da T-0219 ("APKs por link fixo e permanente").
- **Autor**: engenheiro-software
- **Origem**: decisão do dono do produto, 30/11/2026, ~17h50 (Manaus), literal: "AP1 permanente. O link deve ser o mesmo para todos os clientes do fdv. Sempre que lancar uma nova versão, o admin pode ir la na pagina e compartilhar o link para a turma. AP2 sim".
- **Emenda PS3** (mesma data): decisão do dono do produto, literal: "PS1 sim / PS2 sim / PS3 sim". PS3: até a Play Store aprovar, o link fixo leva ao APK; depois, o **mesmo** link leva à página da loja, por app (decisão 10).
- **Desenho**: `docs/desenho/T-0219.md` (PS3 no §10).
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
   - com destino `apk` (padrão; decisão 10), lê o `ultimo.json` da variante (`ctx.pacotes.linkDoUltimo`) e responde **302** para a URL assinada do APK vigente, com `Cache-Control: no-store` e `Referrer-Policy: no-referrer`, sem corpo;
   - variante desconhecida ou sem pacote publicado: **404** sem detalhe interno; armazenamento fora: **503** `ARMAZENAMENTO_INDISPONIVEL`; acima do limite por IP: **429** `MUITAS_TENTATIVAS` com `Retry-After`;
   - o bucket continua **privado**: a API nunca serve os bytes.
3. **Validade da URL assinada: a do Conector**, `MACUXI_PACOTES_VALIDADE_S` (padrão 300 s, de 60 a 900 s; `VALIDADE_LINK_PACOTE_S` do SDK). `VALIDADE_LINK_APP_S` e `validadeDoLinkS` saem. O link fixo não vence; quem vence é o redirecionamento, gerado de novo a cada clique.
4. **SDK: rota pública de redirecionamento.** A `RotaPublica` ganha `redireciona: true`, que só vale no Core, em `GET`, sem corpo, `cache`, `conexao`, `cookieSessao`, `tipoConteudo` nem `status`. O `executar` devolve `{ local }`. A API confere o `local` com `urlDePacoteValida` (só `https`; `http://localhost` fora da produção) e responde 302. Só essa rota recebe `ctx.pacotes`; o `ctx.banco` dela não abre tenant.
5. **Licença no app, não no download.** O download não confere licença nem tenant. A licença segue exigida no login e nas rotas do app. Quem **vê** o link na página Apps continua sendo quem tem `app.baixar` (admin), e só nos apps que a empresa licencia.
6. **Sem auditoria por download nem por geração.** Não há mais geração. As ações `core.app_download_link` e `core.app_apk_link` deixam de ser gravadas; os registros antigos ficam na auditoria, sem migração. Nenhum log guarda a URL assinada nem o IP junto do link.
7. **AP2.** Sai `POST /v1/core/apps/download` com o contrato dele. O portal não tem tela nem botão de gerar link do APK, nem para o super-admin. O link sai só pela página Apps do BKO.
8. **O app logado continua com `POST /v1/core/app/apk`** (T-0195), com o mesmo contrato: os apps instalados o usam na tela de atualização, inclusive bloqueados (426). Ele passa a assinar a URL como a rota pública, sem conferir licença e sem auditar.
9. **`apk_url` do contrato antigo** de `GET /v1/app/versao` (apps v1.0.17 e v1.0.18) passa a ser o link fixo da variante. A página `GET /v1/app/atualizar` sai.
10. **Destino por app (PS3).** O link fixo responde 302 para o APK assinado (padrão) ou para a página da app na Play Store, por app, sem mudar o endereço, a página Apps nem o QR:
    - **onde**: `MACUXI_APP_DESTINO_CAMPO` e `MACUXI_APP_DESTINO_GESTAO` na API, no arquivo `/opt/macuxi/app-destino.env` da VM, lido só pelo serviço `api`; ausente, vazio ou `apk` = APK. O deploy de versão nunca reescreve o arquivo;
    - **como se troca**: workflow `app-destino.yml` (manual, environment `PRODUCAO`, só com a ordem escrita do dono do produto), que confere o valor com a mesma regra da subida, grava a linha da variante, recria só o contêiner da `api` com a mesma imagem e confere o 302 de fora. Volta atrás com `destino = apk`;
    - **validação** (`urlDaLojaDoApp`, `domain` do Core): `https`, host exatamente `play.google.com`, caminho `/store/apps/details`, um único parâmetro `id` igual ao pacote da variante (`br.com.macuxi.campo` ou `br.com.macuxi.gestao`), sem porta, usuário nem fragmento. O `Location` é a URL canônica montada do pacote. Valor inválido = a API não sobe;
    - **com `loja`**: 302 para a loja sem ler o `ultimo.json` nem assinar URL; o limite por IP e o 404 de variante continuam;
    - **app instalado**: `POST /v1/core/app/apk` ignora o destino e devolve sempre o APK da versão vigente. O app instalado não é mandado à loja nesta ADR; o `apk-publicar` segue obrigatório a cada versão.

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
- **PS3: destino no `ultimo.json`, gravado pelo `apk-publicar`.** Recusada: o `apk-publicar` reescreve o manifesto a cada versão e voltaria o destino para `apk` sem pedido; e o destino `loja` teria de ler o bucket a cada clique (o critério 10 proíbe).
- **PS3: objeto próprio no bucket (`destino.json`) com workflow de troca.** Recusada: lido a cada clique, contraria o critério 10; com cache, a troca demora e o cache é mais uma peça.
- **PS3: variável no `compose.yml` ou no `.env` gravado pelo `producao-publicar`.** Recusada: trocar exigiria um deploy de versão (tag, imagem, aprovação de deploy) só para mudar um endereço.
- **PS3: tabela no banco com tela no portal.** Recusada: pede migração, tabela sem tenant e uma tela de super-admin, o contrário do AP2.
- **PS3: guardar a URL configurada e redirecionar para ela.** Recusada: o `Location` é montado do pacote (`PACOTE_ANDROID_APP`), e o valor configurado só confirma a escolha; o link fixo nunca vira redirecionamento aberto.
- **PS3: mandar o app instalado à loja pelo `app/apk`.** Recusada: a loja pode estar atrás da versão exigida pelo 426 (revisão do Google), e uma assinatura diferente obrigaria a desinstalar, com perda de dados offline.

## Consequências
- Um link vazado baixa o APK para sempre. Aceito pelo dono do produto: o APK é o mesmo para todos e não abre nada sem login, licença e versão vigente.
- A cada clique a API lê o `ultimo.json` no bucket e assina um GET. O limite por IP segura o abuso. Uma versão nova chega ao link no clique seguinte à publicação.
- Download retomado depois da validade (ex.: rede caiu no meio) falha no bucket; o usuário toca no link fixo de novo.
- O 302 não fica em cache (`no-store`), e um proxy no caminho não guarda a URL assinada.
- Com a rota `apps/download` fora, o Core fica sem rota `superAdmin: 'aceita'`; os testes do portal que a usavam passam a usar uma rota `'aceita'` da Integração (desenho, §8).
- PS3: com destino `loja`, o link vazado leva só à página pública da loja. A troca recria o contêiner da `api` (segundos fora); o app offline não sente.
- PS3: a sessão da Play Store (PS1) precisa publicar com os mesmos pacotes e a **mesma chave de assinatura** do APK (Play App Signing com a chave atual) e levar cada versão à loja e ao bucket com o mesmo número. Sem a mesma chave, o APK e a loja não atualizam um ao outro sem desinstalar. Abrir a loja no app instalado pela loja é da tarefa da PS1 (`apps/mobile`).
- A RN-CORE-67 já está reescrita no doc 03 pela T-0219. As ADRs 0065 e 0074 recebem a nota "Emendada pela ADR 0086".
