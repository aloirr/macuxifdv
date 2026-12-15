# Quadro — Sprint 0 (Fundação modular)

> Dono: gerente-projetos. Status: aberta → em_andamento → em_teste → em_revisao → concluida (ou bloqueada).

> **15/12/2026 · Thathyany e catálogo · em revisão**
> Alexandre aprovou as telas, os PDFs e os limites de até 32 referências por produto e 20.000 caracteres de aplicação. Prevalecem os limites menores definidos pela empresa. A autorização cobre a abertura dos PRs. Cada integração depende de CI e Guardiões verdes e de aprovação do respectivo commit.

> **Orçamento com IA no FDV · 15/12/2026.** Busca e revisão integradas em `main` pelos PRs #1519, #1521, #1520 e #1522. A busca verifica a peça e a aplicação antes de consultar preços e saldo da filial. Se há mais de uma opção, o vendedor escolhe. [Evidências da rodada](../docs/status/ESTADO-CODEX.md#orcamento-com-ia). A integração do código e a publicação têm registros separados.

> **Issue `#1478` (Compactação de ações Campo e Gestão) — 8/8 PRs integrados no `main` (`14/12/2026 22h43 Manaus`, `main@c9da4700`):** implementação 100% validada localmente com 4/4 revisões independentes (`revisor-codigo`, `corretor-redundancias`, `designer-ux` e `design-de-marca` `LIBERADO`, 0 achados) e mesclada por squash via Guardião (`guardiao-exec.mjs`) com CI verde em todos os 8 PRs de primeira: `#1510` (`32109c06` `designer-ux` — `CabecalhoTela.abaixo`), `#1511` (`d631e947` `testes` — `pedidos-busca-t0077`), `#1512` (`097e7f0d` `modulo-gestor` — Equipe/Alertas), `#1513` (`dae2fdad` `modulo-treinamento` — Treinar), `#1514` (`76373711` `modulo-pesquisa` — Pesquisas), `#1515` (`88be0d24` `engenheiro-apps` — tela Mais), `#1516` (`08758798` `modulo-core` — Clientes) e `#1517` (`c9da4700` `modulo-vendedor` — Pedidos/Detalhe). Produção e APKs oficiais preservados intactos em **`v1.0.88`**; próxima versão (`v1.0.89`) e validação visual em aparelho aguardam autorização explícita do Alexandre (zero gasto no Device Farm).

> **Macuxi FDV `v1.0.88` + APKs `v1.0.88` EM PRODUÇÃO na VM `macuxi` (14/12/2026 20h45 Manaus):** publicada via Esteira Turbo 100% OIDC (`main@49c73818`, tag `v1.0.88`, Issue `#1507` fechada, `producao-liberar` `#49427424871` 18/18 → `producao-aprovar` `#49428646865` → `producao-publicar` `#49428830833` 5/5) após auditoria física integral em aparelhos Android (`43/43` lotes Device Farm, `86` sessões, `1.499` capturas, `71/71` rotas = `100%`, `0` defeitos reais) e fechamento do Macuxi ERP `v0.3.88` (ADR 0003). **APKs publicados no S3 privado:** `Campo-Oficial-v1.0.88.apk` e `Gestao-Oficial-v1.0.88.apk`. Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` (`v1.0.88`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`). Recado `R-20261215-004609-gerente-projetos`. PRs históricos `#1486`–`#1488` e `#1492` preservados.

> **Auditoria 12/12/2026 — 100% concluída no `main` (`13/12/2026 22h21 Manaus`):** todos os PRs de Onda 1, Governança e Onda 2 visual (`V1–V3`) validados localmente, aprovados (`2/2 LIBERADO`: `revisor-codigo` + `corretor-redundancias`, `0` achados) e mesclados por squash via Guardião (`guardiao-exec.mjs`) com CI verde: **Onda 1** (`#1448` `913cf9ff` `modulo-core`, `#1455` `828a9495` `modulo-catalogo`, `#1462` `8ba0313f` `modulo-vendedor`, `#1464` `9114dbb2` `modulo-integracao`, `#1467` `97d4ff95` `engenheiro-software`, `#1469` `afcb9604` `engenheiro-apps`, `#1471` `eb48e825` `gerente-projetos`), **Governança autorizada** (`#1461` `baf0f6d7` `alexandre` — `1A-04` assinatura APK esquema v3 + `assets/app.config` limpo), **Onda 2 visual `V1–V3`** (`#1472` `d8e200f7` `designer-ux`, `#1473` `07ddb290` `engenheiro-software`, `#1474` `f5e67011` `modulo-integracao`, `#1475` `8112a900` `modulo-core`, `#1476` `de6a52b3` `engenheiro-apps`) e **testes pós-Onda 1** (`#1480` `72c1acc1` `engenheiro-apps` `1A-05` `RN-PRO-01`, `#1483` `2cbbff79` `testes` `T-0093` `2A-09`). Produção VM `macuxi` + APKs preservados intactos em **`v1.0.87`** aguardando decisão de `producao-liberar`.

> **Macuxi FDV `v1.0.87` + APKs `v1.0.87` EM PRODUÇÃO na VM `macuxi` (13/12/2026 09h00 Manaus — Auditoria 12/12/2026 P0/P1):** publicada via Esteira Turbo 100% OIDC (`main@bbc5aec7`, tag `v1.0.87`, Issue `#1439` aprovada e fechada, `producao-liberar` `#49109001399` → `producao-aprovar` `#49110326208` → `producao-publicar` `#49110394469`). Inclui todos os 8 PRs P0/P1 (`#1428`–`#1435`) + correções pós-suíte `#1437` (`modulo-core`, CSRF `CK-05` logout) e `#1438` (`testes`, `fid` JWT) + migração `0146`. **APKs publicados no S3 privado:** `Campo-Oficial-v1.0.87.apk` (`79.385.714 B`) e `Gestao-Oficial-v1.0.87.apk` (`79.399.454 B`). Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` respondendo `v1.0.87`. Ecossistema: ERP `v0.3.87` em produção + Simulador `v1.0.24` + BAP Central `440050f` + Catálogo `c79e56b`. Recado `R-20261213-1300*`. Nenhuma reconciliação em dados reais executada.

> **Auditoria 12/12/2026 P0/P1 • 8/8 PRs mesclados no `main` (`c16bd3ef`, 13/12/2026 06h57 Manaus):** após autorização explícita do Alexandre para excluir a execução cancelada `#49058110562` do Actions, todos os 8 PRs de correção P0/P1 (`#1428` `banco-dados`, `#1432` `modulo-core`, `#1429` `modulo-vendedor`, `#1431` `modulo-catalogo`, `#1433` `modulo-integracao`, `#1430` `designer-ux`, `#1434` `engenheiro-apps`, `#1435` `engenheiro-software`) foram mesclados por squash via Guardião (`guardiao-exec.mjs`) com CI verde e revisões independentes `LIBERADO`. Preparo de versão (`producao-liberar v1.0.87`) aguarda liberação do Macuxi ERP `v0.3.87` (ordem ADR 0003) e autorização explícita do Alexandre.

> **Device Farm • Appium em revisão (12/12/2026 22h13 Manaus).** A primeira rodada em quatro Android revelou uma interrupção na primeira abertura e falha na conexão com a homologação. Engenharia de software em `nuvem/fdv-appium-permissoes` ([PR #1425](https://github.com/aloirr/macuxifdv/pull/1425)). A repetição em aparelhos depende da API de homologação. Ver [estado e cobertura](../docs/status/ESTADO-CODEX.md#aws-device-farm-para-campo-e-gestão).

> **Nova rodada da Thathy • cadastros, pedido e operação das telas (12/12/2026 11h22 Manaus).** ERP `v0.3.85`, FDV e APKs `v1.0.85` publicados. Versão proposta aqui para aprovação após os testes em main, `v1.0.86`. O ZIP da versão `v1.0.24` do Simulador exige aprovação para a publicação automática do [macuxifdv-simulador #33](https://github.com/aloirr/macuxifdv-simulador/pull/33). Evidência dos testes e orientações para instalações existentes no [estado da rodada](../docs/status/ESTADO-CODEX.md). A liberação para produção continua pendente de autorização por versão.

> **Ensaio de integração da Thathyany (12/12/2026 07h39 Manaus).** Estoque por filial, retorno fiscal por pedido, delta de notas fiscais e roteiro de homologação. Os PRs de ERP, Integração FDV e Banco FDV entraram no `main`. O PR do Vendedor segue em validação para merge. [Evidência e pendências](../docs/status/ESTADO-CODEX.md#ensaio-de-integração-da-thathyany).

> **Implantação verificada.** ERP `v0.3.84`, FDV e APKs `v1.0.84` e ZIP Simulador `v1.0.23`. A validação no piloto depende de publicar as versões corrigidas do ERP e do FDV.

> **Macuxi FDV `v1.0.84` + APKs `v1.0.84` EM PRODUÇÃO na VM `macuxi` + Simulador `v1.0.23` (`12/12/2026 06h36 Manaus`):** publicada via Esteira Turbo 100% OIDC (`SHA b45b0e9b`, Issue `#1399`, `producao-liberar` `48904859151` → `producao-aprovar` `48921200777` → `producao-publicar` `48921263100`), com pacote offline Ed25519 na VM `macuxi` e **APKs oficiais `v1.0.84`** (Campo e Gestão) publicados no S3 privado. **Entregas ativas:** `T-0256` (`#1392` `guardiao-exec.mjs`), **PR `#1394`** (blindagem `normalizarEmailConta` em `Plataforma › Contas`), **PR `#1396`** (`05fa7d62`, correção de revisões de pré-cadastro e cursores por conexão ERP, alinhada ao ERP `#1736`) e **PR `#1397`** (`b45b0e9b`, isolamento da fixture DB de exclusão de empresa). Ecossistema: ERP `v0.3.84` + Simulador `v1.0.23` (`MacuxiSimulador.zip`). Zero PRs e zero issues abertas.

> **Macuxi FDV `v1.0.83` + APKs `v1.0.83` EM PRODUÇÃO na VM `macuxi` + Paridade `Plataforma › Contas` (`PR #1394`) no `main` (`11/12/2026 15h08 Manaus`):** `v1.0.83` (`SHA d64e8ad4`, Issue `#1391`, `producao-liberar` `48827636594` → `producao-publicar` `48838671766` em **`1m24s`**, S3 offline + Ed25519, `T-0254` + `T-0255` ativas) e APKs **`Campo-Oficial-v1.0.83.apk`** e **`Gestao-Oficial-v1.0.83.apk`** publicados no S3 privado via 100% OIDC. Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` respondendo `v1.0.83` e `https://biblioteca.macuxifdv.com.br/` ativa. No `main` (`b59b5fff`): `T-0256` (`#1392` `guardiao-exec.mjs`) e **PR `#1394`** (`engenheiro-software`, blindagem defensiva `normalizarEmailConta` em `apps/api/src/contas-portal.ts`, Paridade 1:1 com ERP `v0.3.84`). Simulador **`v1.0.22`** (`MacuxiSimulador.zip`) publicado. Recados `R-20261211-175633-gerente-projetos` e `R-20261211-181645-gerente-projetos`. Zero PRs e zero issues abertas.

> **Concluída no `main` (`11/12/2026 13h56 Manaus` — [T-0256](tarefas/T-0256.md), Paridade 1:1 com `T-0244` no ERP):** eliminação definitiva de login OAuth em Desktop compartilhado no Codex/ChatGPT Agent (`cecfgver_*`) via executor oficial em Node puro `scripts/ci/guardiao-exec.mjs` (`PreToolUse` + comando Bash + `PostToolUse`/`PostToolUseFailure` direto sobre `.claude/hooks/guarda-bash.mjs`, usando `gh`/`GH_TOKEN` nativo e AWS OIDC, sem `codex` CLI aninhado) e proibição documental em `AGENTS.md`, `CLAUDE.md` e `docs/produto/07-agentes-e-coordenacao.md`. **PR mergeado (CI 100% verde):** `#1392` (`engenheiro-software` — 5/5 testes verdes, `corretor-redundancias` `LIBERADO` 0 achados).

> **Concluída no `main` (`11/12/2026 12h28 Manaus` — [T-0255](tarefas/T-0255.md), Paridade 1:1 com `T-0243` no ERP e Simulador PR `#28`):** padronização oficial de `external_id` para chaves naturais limpas (sem prefixos `THA-`/`BAP-` nem de entidade, separador `-`, pré-cadastros/nativos com `external_id = NULL`, pedidos offline mantendo `pedido_uuid`), documentada no Guia da API Hub (`guia-api-hub.pdf` 62 págs + `.sha256`), Guia do Conector PDF e `docs/produto/06-integracao-erp.md`. **PR mergeado (CI 100% verde):** `#1389` (`b0066b62`, `modulo-integracao` — `corretor-redundancias` e `engenheiro-software` `LIBERADO`). Produção VM `macuxi` intacta em `v1.0.82` + APKs `v1.0.82` (pronta para `v1.0.83` quando autorizado).

> **Concluída no `main` (`11/12/2026 12h01 Manaus` — [T-0254](tarefas/T-0254.md), Paridade 1:1 com `T-0242` no ERP):** destaque global de campos obrigatórios em 100% dos cadastros (`#FFF8EB` fundo, `#A47838` borda, `*` em `#A8261B`, opcionais/filtros/somente leitura brancos) e unificação de `Plataforma › E-mail` (`/config/email`, 4 abas incluindo `Servidor SMTP`, redirect `/config/smtp` → `/config/email?aba=smtp`, `Primeira configuração` preservada, zero cruzamento de bancos). **PRs mergeados (1 PR/dono, CI 100% verde):** `#1385` (`9b639ef1`, `design-de-marca`), `#1386` (`fa6686e0`, `designer-ux`) e `#1387` (`f529f3a5`, `engenheiro-apps` — 4/4 pareceres `LIBERADO` sem achados no SHA final `3481f297`). Produção VM `macuxi` intacta em `v1.0.82` + APKs `v1.0.82` (pronta para `v1.0.83` quando autorizado).

> **Macuxi FDV `v1.0.82` + APKs `v1.0.82` EM PRODUÇÃO na VM `macuxi` + `T-0253` concluída + Codex habilitado (11/12/2026 08h07 Manaus):** `v1.0.82` (`main@00c14e59`, Issue `#1381`, `producao-liberar` `48770357027` → `producao-publicar` `48773391714` em **`1m36s`** via S3 offline + Ed25519) e APKs `Campo-Oficial-v1.0.82.apk` e `Gestao-Oficial-v1.0.82.apk` publicados no S3 privado via 100% OIDC (`HTTP 302`). Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.82"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`) e `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`). **[T-0253](tarefas/T-0253.md) concluída** (`#1372`–`#1376`, `#1378`; PR obsoleto `#1370` revisado e fechado). **Codex habilitado como Gerente de Projetos único na nuvem** (`#1379` governança + `#1380`/`#1382` docs, `MACUXI_AGENTE=gerente-projetos` + `MACUXI_GERENTE_UNICO=1`). Zero PRs e zero issues abertas.

> **Macuxi FDV `v1.0.81` PUBLICADO EM PRODUÇÃO na VM `macuxi` (10/12/2026 18h30 Manaus — `T-0252`, Paridade 1:1 com `T-0240` no ERP):** Cadastro completo de Nova Empresa em popup amplo (`960 px` desktop / folha tela cheia `<= 640 px` Azul noite + `← Voltar` `44 px`) em `Plataforma › Empresas › + Novo` publicado via Esteira Turbo (`main@922e7d22`, Issue `#1368`, `producao-liberar` `48636980466`, `producao-publicar` `48662434846` — **1m21s** na VM, 100% offline S3 + Ed25519; build paralelo dos APKs `v1.0.81` Campo e Gestão em andamento para publicação S3 OIDC). Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.81"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`) e `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`). **PRs mergeados:** `#1361`–`#1367` (5/5 pareceres `LIBERADO`). Recado `R-20261210-223629-gerente-projetos`. Detalhes em [T-0252](tarefas/T-0252.md).

> **Macuxi FDV `v1.0.80` + Biblioteca + APKs `v1.0.80` (100% AWS OIDC) + Simulador `v1.0.18` publicados (09/12/2026 17h16 Manaus):**
> - **Servidor + Biblioteca em produção na VM `macuxi`:** `v1.0.80` (`main@26ed983b`, Issue `#1350`, `producao-liberar` `48375575058`, `producao-aprovar` `48378946675`, `producao-publicar` `48379072810`) promovida no S3 sem rebuild, assinada com Ed25519 e publicada em **95 s** (**2m49s** pós-aprovação) via Esteira Turbo (`T-0249`, `T-0250` Contas/Subdomínios e `T-0251` Biblioteca + `(?)` + `/suporte` no ar; `https://fdv.macuxifdv.com.br/v1/saude` em `modo: "operacao"`, `banco: "ok"`, `alertas: []`; `https://biblioteca.macuxifdv.com.br/` `HTTP 200`).
> - **APKs `v1.0.80` publicados no AWS S3 via 100% OIDC:** governança **`#1352`** (`ff85bbf8`, bucket AWS S3 `macuxi-arquivos-prod-883332786767`), build oficial verde **`48391691773`**, governança **`#1353`** (`73e173e0`, migração de `apk-publicar.yml`, `producao-publicar.yml` `apk_publicar` e `conector-publicar.yml` para `AWS_ROLE_TO_ASSUME` OIDC + `aws s3 cp`, eliminando secrets S3 estáticos) e publicação verde **`48402401108`** (`1m21s`) gravando `Campo-Oficial-v1.0.80.apk` (`79.361.434 B`) e `Gestao-Oficial-v1.0.80.apk` (`79.375.178 B`) + `ultimo.json` em `pacotes/{campo,gestao}/`.
> - **Simulador `v1.0.18`** (`aloirr/macuxifdv-simulador`, PR `#24` `537d050`, Release publicada) + higienização documental (issue obsoleta `#1279` fechada; item "Ajuda" baixado em `docs/backlog.md`). Zero PRs e zero issues abertas.

> **Concluída no `main` (09/12/2026 09h14 Manaus — `T-0251`, Paridade 1:1 com `T-0239` no ERP):** Biblioteca de Conhecimento oficial em `https://biblioteca.macuxifdv.com.br` (fonte única no FDV, login sem código da empresa, `RN-BIB-01`/`RN-BIB-02`, 11 manuais `Sistemas` + 6 manuais `Técnico` restritos em ordem alfabética sem marcas de terceiros, busca natural FTS+pgvector, grade `MENOS É MAIS`, leitura em popup F13 `<= 640 px`) + **botão `(?)` ao lado do perfil** (`Biblioteca de Conhecimento` / `Acionar suporte técnico`) + **página `/suporte`** dentro do `<AppShell>` pré-preenchida enviando e-mail interno para `suporte@macuxifdv.com.br`. **PRs mergeados (1 PR/dono, CI 100% verde):** `#1323` (`3a031242`), `#1324` (`252ff73a`), `#1325` (`6dfb78a6`), `#1326` (`219f25a7`), `#1327` (`3bbeda21`), `#1328` (`4d1febdb`), `#1329` (`c33acf9e`), `#1330` (`708a30e0`), `#1331` (`093ca254`), `#1332` (`6c6e4bff`), `#1333` (`121dac80`) e `#1334` (`682bd9e5`). **5 pareceres `LIBERADO` no SHA final `682bd9e5`** (`testes` 44/44+22/22 PG 16, `corretor-redundancias` 0 achados, `designer-ux`, `design-de-marca`, `engenheiro-software` 0 🔴). Detalhes em [T-0251](tarefas/T-0251.md).

> **Concluída no `main` (09/12/2026 07h29 Manaus — `T-0250`, Paridade 1:1 com `T-0238` no ERP):** Painel Unificado de Contas e Módulos (`/plataforma/contas` e `/config/contas`), login e e-mail corporativo exclusivamente por subdomínio da empresa (`<usuario>@<slug>.macuxifdv.com.br`, zero código da empresa nas telas; `codigo_empresa` opcional/ignorado apenas na API para APKs `<= v1.0.43`, `RN-CORE-32`) e identidade única anti-duplicidade FDV ↔ ERP via Hub `/integracao/v1` (HMAC + `SECURITY DEFINER` sob RLS). **PRs mergeados (1 PR/dono, CI 100% verde):** `#1314` (`19364a50`), `#1315` (`b6dfe41c`), `#1316` (`22197ab1`), `#1317` (`5a60fdfe`), `#1318` (`592ef948`), `#1319` (`23468474`), `#1320` (`71b079f8`) e `#1321` (`ba5cd02f`). **5 pareceres aprovados no SHA final** (`testes`, `corretor-redundancias` 0 achados, `designer-ux`, `design-de-marca`, `engenheiro-software`). Detalhes em [T-0250](tarefas/T-0250.md).

> **Esteira Turbo Macuxi — `T-0249` 100% CONCLUÍDA + FDV EM OPERAÇÃO + PRONTA NA VM `macuxi` (09/12/2026 05h53 Manaus, Paridade 1:1 com `T-0237` no ERP):** todos os lotes **A–F** concluídos e validados ([T-0249](tarefas/T-0249.md)). PRs mergeados no `main`: Lote A **`#1303`** (`3bdec060`), Lote C **`#1304`** (`05ab494b`), Lote B **`#1305`** (`c0173010`), Lote D **`#1306`** (`ba4dc163`), **Lote E Governança `#1307`** (`6ed63e07`, autorizado nominalmente), correções Lote F (**`#1309`** `687304c0`, **`#1310`** `da1e48aa`) e status (**`#1308`**, **`#1311`**, **`#1312`** `f2f08147`). **Medição Lote F (`macuxi-ensaio-turbo`, destruída):** pós-aprovação FDV **`1.064–1.407 s` → `54 s` (-96%)**, rollback **`31 s`**, ciclo `Simulador → ERP → FDV → App` **`2 s`**. **Produção VM `macuxi` (`09/12/2026 05h53 Manaus`, IP estático `54.20.237.213`):** alerta `manutencao_banco` corrigido (`https://api.macuxifdv.com.br/v1/saude` `HTTP 200`, `modo: "operacao"`, `dependencias.banco: "ok"`, `outbox: 0`, `alertas: []`, Resend SMTP e Amazon S3 `macuxi-arquivos-prod-883332786767/fdv/` ativos); stack CloudFormation `macuxi-esteira-turbo-iam` (`sa-east-1`, `CREATE_COMPLETE`) com OIDC `token.actions.githubusercontent.com` + Role `macuxi-github-actions-pacotes-s3` gravada em `AWS_ROLE_TO_ASSUME` + `MACUXI_PACOTE_ED25519_PRIV` (fingerprint `962f6b5a3444971d`) em `aloirr/macuxifdv`; na VM `macuxi`: `/etc/macuxi/pacote-ed25519.pub` validada offline, `zstd` v1.5.5, `aws-cli/2.43.5`, scripts em `~/macuxi-deploy/` e usuário IAM `macuxi-vm-pacotes-s3-ro` em `/root/.aws/credentials` (`0600`) com **5 provas de menor privilégio aprovadas** (`releases/*` leitura OK; `staging/*`, escrita e `macuxi-arquivos-prod-883332786767` bloqueados por `AccessDenied`). Conferência única restante pelo proprietário no environment `PRODUCAO` do GitHub: `PROD_HOST=54.20.237.213`, `PROD_USER=ubuntu`, `PROD_SSH_KEY` e `PROD_SSH_KNOWN_HOSTS`.

> **Marco atual (08/12/2026 22h10 Manaus — AWS Lightsail `v1.0.77-prod`, Caminho 2 sem GitHub):** produção atualizada e ativa na VM `macuxi` (`sa-east-1`, conta final `6767`), 100% independente do GitHub na operação, com pacote offline `macuxifdv-v1.0.77-prod.tar.gz` (SHA-256 `da5a2d4e0aa016d55b7119b0a6573dce32f834a242dae218157bbdab1d264af8`) salvo em `s3://macuxi-pacotes-offline-883332786767/releases/2026-12-08-caminho2/SHA256SUMS-v77`, banco `macuxidb`/`macuxi_fdv` (`PostgreSQL 16.16`, `TLS verify-full`, `pgvector 0.8.6`), Resend SMTP ativo, Cloudflare Tunnel `macuxi-aws-lightsail` em `https://fdv.macuxifdv.com.br`, `https://api.macuxifdv.com.br`, `bko.` e `config.` (`HTTP 200 OK`) e Amazon S3 privado `macuxi-arquivos-prod-883332786767` (`MACUXI_ARQUIVOS_DRIVER=s3`, prefixo `fdv/`).
> - **PRs mergeados nesta rodada (CI 100% verde):**
>   - **Regra global única de senha (mínimo 8 caracteres, letras e caractere especial):** **`#1294`** (`engenheiro-software`, `79c5d8e5`), **`#1297`** (`modulo-core`, `e35adbc3`), **`#1298`** (`designer-ux`, `733a377d`) e **`#1299`** (`engenheiro-apps`, `b40a71c5`). Recado oficial: `R-20261209-012339-gerente-projetos`.
>   - **Blindagem contra compactação (100% concluída no `main`, zero duplicação):** Frente 1 **`#1295`** + **`#1300`** (`gerente-projetos`, `5683f1d4`); Frente 2 (**governança**, autorizado pelo Alexandre em `1d9b6398a7ebb81e4f0dd32506a8d231dc7d3483` → squash `4c14ca91`, `R-20261209-020922-gerente-projetos`) **`#1296`** (`alexandre` — hook `SessionStart` `pos-compactacao.mjs` ultra-leve de 4 linhas, 145/145 testes de guardião verdes).
> - **Marco anterior (`08/12/2026 18h20 Manaus`):** migração AWS Lightsail `v1.0.76-prod` (`#1289`, `#1290`, `#1291`, `#1292`, `#1293`; recado `R-20261208-221742-gerente-projetos`).
> - **Próximo passo:** criação do 1º Superadmin em `https://fdv.macuxifdv.com.br/primeira-configuracao`, backup cifrado dos cofres e teste ponta a ponta `Simulador Thathyany → ERP → FDV → App FDV`.

> **Diretriz Executiva (06/12/2026, horário de Manaus — BLOCO 2 `aloirr/macuxifdv`) consolidada no `main`:**
> - **#1193** (`alexandre`, `b8839fb7`, autorizado pelo Alexandre): paridade de `.claude/agents/{designer-ux,design-de-marca,corretor-redundancias}.md` com o Macuxi ERP ("Enxuto e confortável", densidade corporativa, `R-20261202-041017`).
> - **#1194** (`banco-dados`, `10c75182`): migração `0136` (índices da busca sem superusuário, `T-0119`) e migração `0137` (5 funções `SECURITY DEFINER` de gestão de operadores da plataforma, `T-0161`), 577/577 testes DB verdes.
> - **#1195** (`modulo-vendedor`, `fb8304aa`): `T-0224` Item 9 — tabela de Pedidos do BKO em 18 colunas em paridade com `RN-PED-10` do Macuxi ERP.
> - **#1196** (`engenheiro-software`, `c4ed6ad0`): `T-0161` — contratos Zod no SDK e 5 rotas REST `/v1/plataforma/usuarios*` na API com testes sobre Postgres real.
> - **#1197** (`modulo-catalogo`, `7fd4b5e7`): `T-0119` (`D-T0107b`) — otimização da busca com 20 mil SKUs atingindo **p95 = 168 ms** (`< 300 ms`), 192/192 testes verdes.
> - **#1198** (`engenheiro-apps`): `T-0161` — tela `/config/usuarios` no Superadmin com menu condicional, `RodapeFixo`, `Ações ▾` e `next build` verde.
> - **Faxina documental (`gerente-projetos`)**: `docs/backlog.md`, `docs/produto/05-roadmap.md` (`v1.0.62+`, `T-0118` removida dos bloqueadores), remoção de `docs/status/2026-11-30-v1044-entrada-prs.md`, limpeza de `Travado pela nuvem`, cancelamento formal de `T-0100`/`T-0112`/`T-0164`/`T-0201`, deduplicação de `T-0214`/`T-0219`/`T-0221`, baixa das tarefas concluídas até `v1.0.62+` e remoção da menção residual a Agente PO em `CLAUDE.md`/`AGENTS.md`.

> **Backlog Benchmark Mercos (6 itens) concluído no `main` (06/12/2026, 06h41 Manaus).** 100% aditivo e retrocompatível no banco, contratos canônicos, módulos e Hub `/integracao/v1`, com todos os PRs mergeados por squash após CI verde:
> - **#1181** (`banco-dados`, `d761cff5`): migração `0134_benchmark_mercos_prazo_fotos_categorias_estorno` (`vendedor.prazo_pagamento.valor_minimo_cents >= 0`, índice `produto_midia_fotos_hash_ix` em `catalogo.produto_midia`, `core.cliente.restringir_categorias` + `catalogo.cliente_categoria_liberada`, colunas de cancelamento/estorno em `vendedor.pedido_faturamento` + `integracao.pedido_faturamento_nota`, todos com Regra 5 + RLS forçado), espelhos Drizzle e 515 testes DB verdes.
> - **#1182** (`engenheiro-software`, `616800fa`): ADRs `0094` (`docs/decisoes/0094-multi-representadas-e-divisoes.md`) e `0095` (`docs/decisoes/0095-mcp-server-macuxi.md`) + contratos canônicos aditivos em `packages/platform-sdk/src/mercos-contratos.ts` (10/10 testes verdes).
> - **#1183** (`modulo-catalogo`, `942eceee`): filtro puro de categorias liberadas por cliente (`RN-CAT-24`, padrão = todas liberadas; suporte a descendentes) e consulta de hashes SHA-256 das fotos por produto (`RN-CAT-25`, `GET /v1/catalogo/produtos/:id/fotos-hash` + consulta opcional `catalogo.fotos_hash_produto@1`) (25/25 testes verdes).
> - **#1184** (`modulo-vendedor`, `6dc5f2cb`): validação de `valor_minimo_cents` no prazo de pagamento sobre o valor base sem ST/IPI (`RN-VEN-48`, elegibilidade e diferença faltante) e função pura de estorno reversível de faturamento por NF (`RN-VEN-49`, preservação de outras NFs ativas e recálculo de acumulado/status) (50/50 testes verdes).
> - **#1186** (`modulo-integracao`, `485f6a41`): Hub `/integracao/v1` aditivo para os 4 recursos (`valor_minimo_cents`, `fotos[].sha256` + 11ª rota `GET /integracao/v1/produtos/{produto_id}/fotos-hash` via ADR 0019, `restringir_categorias`/`categorias_liberadas`, e retorno `faturamento_estornado` com `estorno_nota`, `RN-INT-38`, evento `integracao.pedido.faturamento_estornado@1`, OpenAPI 3.1 e guia PDF 62 págs + `.sha256`) (167/167 testes verdes).
> - **#1187** (`banco-dados`, `27c7cdfc`): migração `0135_plataforma_zerar_empresa_mercos` incluindo `integracao.pedido_faturamento_nota` em `plataforma.limpar_cadastros` (`c_filas`, DELETE físico em cascata com `vendedor.pedido`) e `plataforma.restaurar_limpeza` (`v_fisico`) + `RETRATO_675` atualizado (`empresa-zerar.db.test.ts` 25/25, `zerar-dados-v1031.test.ts` Z-01..Z-10 10/10 e `conformidade.test.ts` 38/38 verdes).

> **Fase 2 + UI T-0242 concluídas no `main` (06/12/2026, 00h16 Manaus — T-0242 UI, T-0244, T-0245, T-0246, T-0247, T-0248).** 100% aditiva e retrocompatível, fiel às 3 simulações visuais aprovadas pelo Alexandre (com filtro `90 dias | 180 dias | Todas` mantido em Cliente 360 › Notas fiscais e itens, zero badge verde, barra única de ações no rodapé e Regra 7 Promotor 403 / oculto na UI):
> - **#1148** (`engenheiro-software`, `ba1a6ab6`): ADR 0093 oficial (`docs/decisoes/0093-verba-flex-e-comissao-por-desconto.md`) de Verba Flex + Comissão por faixa de desconto em centavos inteiros/bps e offline-first (`T-0248`).
> - **#1152** (`banco-dados`, `3ef5b6f0`): migração `0131_fase2_nota_itens_similares_cif_impostos` (`core.nota_fiscal_item`, `catalogo.produto_similar`, previsão de chegada em `catalogo.estoque_saldo`, colunas SUFRAMA/`impostos_origem` em `vendedor.pedido`/`pedido_item`, regras CIF/faturamento em `core.filial` — tudo com Regra 5 + RLS forçado), espelhos Drizzle e 511 testes DB verdes.
> - **#1153** (`modulo-integracao`, `a1b17af6`): Hub `/integracao/v1` aditivo (`nota_itens`, `similares[]`, previsão de chegada, CIF por filial), 10ª rota `POST /integracao/v1/pedidos/simular-impostos`, tradutores Modo 2, OpenAPI 3.1, guia PDF 59 págs + `.sha256` e coleções Postman/Insomnia (93/93 testes).
> - **#1155** (`modulo-core`, `255272e4`): ingestão `core.nota_fiscal_item`, API `cliente360-v2` (`periodo=90d|180d|todas`, `busca`, `incluir_itens`, Promotor 403), tela **Cliente 360 › Notas fiscais e itens** no BKO Web e App Campo (NCC separado + `Repetir itens no pedido (N)` oculto sem `pedido.criar`) e campos CIF/faturamento em `core.filial`/sync (94/94 testes).
> - **#1158** (`modulo-catalogo`, `6a141b2a`): persistência de previsão de chegada/OC em `catalogo.estoque_saldo` e `similares[]` em `catalogo.produto_similar`, consulta `catalogo.similares_produto@1` + `GET /v1/catalogo/produtos/:id/similares` (`RN-CAT-05`, Promotor sem preço) e pull sync `produto_similar` (69/69 testes).
> - **#1164** (`modulo-vendedor`, `9f5fcad3`): UI da `T-0242` (stepper operacional 4 estágios, bloco `Críticas do pedido (N)`, cortes por item e barra única no rodapé), repetição de itens (`T-0244`), selo `Sem estoque` + `Previsão de chegada` + `Produtos similares em estoque` com `Trocar por similar` (`T-0245`), simulação fiscal offline-first `RN-VEN-49` + `POST /v1/vendedor/pedidos/simular-impostos` (Promotor `403`, `T-0246`) e gatilho `Frete CIF grátis` `RN-VEN-50` (`T-0247`) no BKO Web e App Campo (100/100 testes).

> **Frente F — Modo 3: Compatibilidade Plug-and-Play maxPedido (ADR 0092) concluída no `main` (06/12/2026, 00h04 Manaus — RF-INT-13..16, RN-INT-34..41).** Isolamento absoluto (Regra 1, `dependency-cruiser` 0 erros), zero PII em logs, compressão GZIP/Brotli com anti-zip-bomb 10 MiB (`413`), trava anti-duplicidade `409`, escudo `200 OK` 111+ endpoints, polling passivo + T-0242 e tela 100% fiel à simulação aprovada:
> - **#1147** (`banco-dados`, `50f0ac5e`): migração `0130_integracao_compat_maxpedido` (6 tabelas com Regra 5 + RLS forçado + `autenticar_compat_login` `SECURITY DEFINER`), espelhos Drizzle, 12 views Oracle `db/conector/views-winthor.sql` e testes DB.
> - **#1149** (`engenheiro-software`, `8bbc1bbf`): ADR 0092 oficial em `docs/decisoes/`, modo `compatibilidade_maxpedido` no SDK, regra `compat-maxpedido-isolado` no `dependency-cruiser`, teto 10 MiB/2 MiB/5 s em `compressao.ts` e barreira `ehTokenJwtCompat` no BKO/Portal/App.
> - **#1154** (`modulo-integracao`, `e2b4152e`): camada isolada `modules/integracao/compat/maxpedido/` (Argon2id+pepper, JWT HKDF, normalizadores `BigInt` `HALF_UP`, tradutores de entrada, escudo 111+ endpoints, polling `StatusPedidos`/`StatusCriticas`/`StatusClientes`, rotas BKO), `PainelCompatMaxPedido` + abas de modo em `ControlesIntegracaoEmpresa`, OpenAPI Hub v1 atualizado e 56/56 testes verdes.
> - **#1156** (`banco-dados`, `91766818`): migração `0132_plataforma_zerar_empresa_compat` (inclusão das tabelas `compat_*` em `limpar_cadastros`/`restaurar_limpeza`), guard `temTabela` na fixture `dois-tenants.ts` (0130/0131) e atualização de `RETRATO_675` (42/42 testes DB verdes).
> - **#1157** (`testes`, `f24c6e00`): registro revisado de `integracao.autenticar_compat_login(p_login text)` e `integracao.compat_credencial_login_uk` em `tests/integracao/banco/conformidade.test.ts` (38/38 testes verdes).
> - **#1160** (`engenheiro-software`, `44608e23`): plugin HTTP Fastify `/compat/maxpedido/*` (`apps/api/src/compat-maxpedido.ts`) com rotas duais, GZIP/Brotli 2 MiB/10 MiB/5 s, `transacaoTenant` real, invalidação de cache compartilhada com BKO e 29/29 testes verdes.
> - **#1161** (`engenheiro-apps`, `a276a93f`): download autenticado `views-winthor.sql` em `IntegracaoDoPortal`, mocks das 5 rotas `/integracao/compat/*` em `portal-falso.ts` e testes do portal (42/42 verdes).
> - **#1162** (`testes`, `b6a9284c`): suíte E2E ponta a ponta `tests/integracao/api/compat-maxpedido-e2e.test.ts` simulando integrador maxPedido real sobre `createApp` + Postgres real (39/39 verdes).

> **Fase 1 de evolução `v1` concluída no `main` (05/12/2026, 22h17 Manaus — T-0240, T-0241, T-0242 backend/contrato, T-0243).** 100% aditiva e retrocompatível (ADR 0089), sem alteração de tela (detalhe visual da T-0242 aguarda simulação aprovada pelo Alexandre) e preservando Regra 7 (Promotor 403):
> - **#1138** (`banco-dados`, `2a5c6b91`): migração `0129` (`core.cliente_financeiro.credito_devolucao_cents >= 0`; `posicao_operacional`, `criticas`, `itens_cortados` em `integracao.pedido_fila_erp`/`pedido_retorno` e `vendedor.pedido`), espelhos Drizzle e testes DB (480/480).
> - **#1139** (`engenheiro-software`, `fae59d2d`): compressão HTTP `gzip`/`br` ponta a ponta em `apps/api` e `packages/platform-sdk` (`http-saida.ts`) com trava anti-zip-bomb estrita de 8 MiB pós-descompressão (`413`).
> - **#1142** (`modulo-integracao`, `fe514260`): `credito_disponivel_cents` + `credito_devolucao_cents` (NCC) em `ClientePayload`/Modo 2 (`T-0240`), envio `Content-Encoding: gzip` + `Accept-Encoding: gzip, br` no Conector e Modo 2 (`T-0241`), retorno operacional retrocompatível no Hub (`T-0242`), `x-macuxi-obrigatorio-mvp` + guia "Integração Mínima (Dia 1)" no OpenAPI 3.1, PDF, coleções e Kit Thathyany (`T-0243`).
> - **#1144** (`modulo-core`, `a70ed9e9`): persistência e exposição de `credito_disponivel_cents`, `credito_devolucao_cents` (NCC separado) e `desconto_maximo_pct` do ERP sem tocar `custo_cents` nem logar PII (`T-0240`).
> - **#1145** (`modulo-vendedor`, `032ffbe4`): `credito_devolucao_cents` (NCC separado) em `creditoDisponivel` (`RN-VEN-12`, `T-0240`) e retorno operacional (`posicao_operacional`, `criticas_erp`, `itens_cortados_erp`) em domínio, consumidor e API `Order`/`OrderDetail` (`T-0242` backend/contrato, sem alteração de tela).

> **Lote de paridade visual FDV = ERP + Meu perfil + `/config` unificado concluído no `main` (04/12/2026, 21h49 Manaus — T-0228 a T-0234).**
> - PRs mergeados por dono, com CI 100% verde (incluindo compose de demo e produção no #1065):
>   - **#1059** (`designer-ux`, `8efecd21`): `RodapeFixo`/`BarraDeAcoes` sticky dentro do `<main>` acima do rodapé azul (T-0228), `TabelaDados` `table-auto` + colunas compactas (T-0232), botão único `Ações ▾` obrigatório em 100% das linhas mesmo com 1 ação (T-0233), paridade tipográfica de `PageHeader`/`Panel`/`td` (T-0231).
>   - **#1060** (`modulo-core`, `9cb2cb6d`) + **#1064** (`modulo-core`, `eaad8d15`): rotas `GET /v1/core/eu/perfil` e `PUT /v1/core/eu/avatar` (`acao: 'acesso.bko'`, ADR 0004) para a tela `Meu perfil`; `RodapeFixo` em Perfis (T-0228); `table-auto` em Licenças (T-0232); `MenuAcoes` (`Ações ▾`) em 100% das tabelas do Core (T-0233).
>   - **#1061** (`modulo-integracao`, `e35bcead`): contraste branco sobre Azul noite nos botões primários (T-0231), rodapé `.rodape-pagina-fdv` sticky (T-0228), correção de overflow 1366 px, `table-auto` no Monitor de sincronização e larguras/padding do modal `Nova chave de API` (T-0232).
>   - **#1062** (`engenheiro-apps`, `9580fa63`): paridade 100% de tokens `:root` (`--mx-*` e `--color-*`) com o ERP em `globals.css` (T-0231); empresa acima do menu lateral (`SeletorEmpresaLateral`), caixa de perfil só com Avatar + Nome + Papel, dropdown padronizado (`Ver perfil` · `Alterar senha` · divisor · `Sair` em `#A8261B`) e tela `/perfil` (`Meu perfil` aprovada em 04/12 20h08 com troca/remoção real de foto, zero redundâncias, e-mail folgado e tabela `Filiais vinculadas`) (T-0229); trilha `TrilhaBko` no topo do `<main>` fora da barra azul (T-0230); versão viva no rodapé via `/api-proxy/saude` + `NEXT_PUBLIC_VERSAO` (T-0228); `MenuAcoes` (`Ações ▾`) em Frases da carga e Comunicados (T-0233).
>   - **#1065** (`engenheiro-software`, `f8790b63`): `VERSAO_WEB` atualizada para `1.0.50` no SDK e `MACUXI_VERSAO` exposta no serviço `bko` do `compose.yml` de produção (T-0228).
>   - **#1067** (`engenheiro-apps`, `ccf0ceed`): paridade 100% do `/config` do superadmin com a casca padrão BKO/ERP (`MolduraPlataforma`, menu em ordem alfabética, trilha no topo, `RodapeFixo` e telas do portal) (T-0234).

> **`FDV-REST aprovado` (04/12/2026, 07h08 Manaus — [T-0227](tarefas/T-0227.md), ADR 0089 / alinhamento 1:1 com ADR 0027 r2 do Macuxi ERP).**
> - Decisões do Alexandre em 04/12/2026 (06h24/06h25 Manaus) e aprovação oficial às 07h08 Manaus (`FDV-REST aprovado`): dois modos mutuamente exclusivos por empresa (`API REST do Macuxi FDV` vs. `Conectar ao Macuxi ERP`), **Regra de Paridade** com `Plataforma › Integração` do ERP, 17 recursos REST sob `/integracao/v1` + alias `/v1` (`/v1/catalogo-nos` para zero colisão), tabela `integracao.conexao_erp_rest` com HKDF sobre `MACUXI_CHAVE_SEGREDOS_V<n>` e trava anti-duplicidade `integracao.empresa_modo` (`409 Conflict`).
> - **Plano em 6 fases (`expand → migrate → contract`):**
>   1. **Fase 1 (`expand` — em andamento):** 1A `gerente-projetos` (docs 02 `RF-INT-07..12`, doc 03 `RN-INT-24..33` + Regra de Paridade, doc 06 e quadro/T-0227) · 1B `engenheiro-software` (ADR 0089 + SDK HKDF/envelopes REST) · 1C `banco-dados` (migrações `0123`/`0124` + `modules/integracao/db/nuvem.ts` + `*.db.test.ts`).
>   2. **Fase 2 (`expand`):** evolução da API REST própria do FDV (17 recursos, alias `/v1` + `/v1/catalogo-nos`, escopos `<recurso>:<acao>` com compatibilidade `integracao.v1`, trava `409`, OpenAPI 3.1 + check de *drift*). Donos: `modulo-integracao`, `engenheiro-software`, `testes`.
>   3. **Fase 3 (`expand`):** consumidor nativo REST do Macuxi ERP (tradutor canônico nos 14 recursos, worker delta no pipeline único `aplicar-lote.ts`, receptor de webhooks HMAC-SHA256 ±5 min, envio ativo de pedidos/pré-cadastros, rotas do portal). Donos: `modulo-integracao`, `engenheiro-software`, `testes`.
>   4. **Fase 4 (`expand`):** nova tela `config. › Integração` em paridade 1:1 com o ERP (simulação 1366 px e 390 px aprovada antes de codar; MENOS É MAIS; Botões embaixo e juntos). Donos: `designer-ux`, `design-de-marca`, `engenheiro-apps`, `modulo-integracao`, `corretor-redundancias`, `testes`.
>   5. **Fase 5 (`migrate`):** virada controlada empresa a empresa (piloto `NORTE-AP` → produção, reconciliação divergência 0, rollback < 3 min). Donos: `gerente-projetos`, `modulo-integracao`, `testes`.
>   6. **Fase 6 (`contract`):** limpeza de UI/estados transitórios de virada após ≥ 30 dias estáveis + autorização do Alexandre, **preservando 100% o modo independente `API REST do Macuxi FDV` e o Conector on-premise**.

> **v1.0.43 no ar (28/11, gerente-projetos da nuvem).** Horários de Manaus.
> - No ar às 08h02 (tag v1.0.43, f1d3c98e; liberar 46141467633, publicar 46142316393). APKs Campo e Gestão 1.0.43 em seguida; o Gestão é obrigatório, por causa do campo novo do ranking.
> - Entraram: #874 (T-0206, teste da filial do vendedor), #877 (catálogo consolidado do corretor; o #792 e o #820 foram fechados), #875 e #876 ([T-0207](tarefas/T-0207.md)), #878 (aba de pedidos no app pela leitura do usuário), #879 e #880 (RN-CAT-22, 129 A) e #881 (teste T-0077 critério 4).
> - O 1º liberar (46140134876) caiu num teste de fonte desatualizado pelo #878 e foi corrigido no #881.
> - [T-0201](tarefas/T-0201.md) CANCELADA (R-20261128-060854-alexandre). [T-0206](tarefas/T-0206.md) e [T-0207](tarefas/T-0207.md) concluídas.
> - **v1.0.44:**
>   - [T-0210](tarefas/T-0210.md): Vendas do mês segue a RN-CORE-20 e a RN-CORE-21 e o faturado parcial (1 A); **concluída no main em 30/11** (#891 e #902 a #908);
>   - critério 9 da RN-CAT-22: no aparelho, reprova acima de 900 ms, e acima de 300 ms é só alerta (2 A); acertar o texto do #880 e o modo `MACUXI_DESEMPENHO=1`;
>   - T-0208 (ST e IPI, ADR 0077, `v_icms_st_cents` e `v_ipi_cents`, R-20261128-100133);
>   - T-0203 (**concluída no main em 30/11**: #893 a #896), T-0204 e T-0209 (login sem a empresa);
>   - [T-0200](tarefas/T-0200.md) (🟡 permissoes-perfil.ts:375);
>   - 17 RD abertos no catálogo.
> - Fotos do cliente: simulação aprovada; a migração 0110 continua livre.
> - Limite semanal da conta em aviso: no máximo 3 sessões, e pausa nos 99%.

> **Retomada de 27/11, 23h47 (gerente-projetos no VS Code do Alexandre).** Horários de Manaus.
> - **Recados:**
>   - a pausa das 19h46 (R-20261127-194649-alexandre) terminou com o "retome" (R-20261127-234812-alexandre e R-20261127-225437-alexandre);
>   - o prompt do gerente com as regras de 27/11 está gravado no R-20261127-200824-gerente-projetos;
>   - previsão e estado das frentes: R-20261127-235023 e R-20261127-235223.
> - **No ar: v1.0.42** desde 28/11, 00h47. Antes estava a v1.0.41 (tag 7fa48070, 27/11 13h13, issue #864; liberar 46066654282, publicar 46068920962; sem APK).
> - **v1.0.42**, no main 1e4619eee931eb1dac29c7e07bdaf56a336adb41, com CI 46083571211 verde:
>   - #865 (ADR 0073: o promotor vê pedidos sem tela no BKO, no legado);
>   - #866 (vendedor: leitura pelo cargo do promotor, RN-PRO-01);
>   - #867 (MACUXI_HOSTS_ANTIGOS desligada: links em fdv.);
>   - #868 (recusas do Hub linha a linha no diagnóstico);
>   - #869 (governança retroativa do #868, que saiu sem `Agente: alexandre`; isso não pode se repetir).
>   - No ar em 28/11 às 00h47 (ver a atualização de 02h05 abaixo).
> - **v1.0.40** (tag d9576499, 27/11 06h37, issue #860): #856, o critério do ensaio que aceita a 0109, e #852, o quadro da v1.0.39. Ensaio da 0109 verde (run 46018616299, ROLLBACK).
> - **v1.0.41** (tag 7fa48070): perfis E5 e E6 do ADR 0073:
>   - #853 (kit da tabela de permissões);
>   - #855 (0109, leitura por concessão);
>   - #857 (motor por concessão);
>   - #861 (perfis V2 no core);
>   - #859 e #862 (testes);
>   - #863 (teste do cancelamento do ERP).
>   - O primeiro liberar (8afe764d) caiu no RN-CAT-22 instável. Saiu no 7fa48070 pela decisão "1 A" (R-20261127-165252).
> - **v1.0.43:**
>   - `nuvem/v1043-modulo-core-perfis` @ 12829713 (coluna Módulos, sem os 2 contratos V1, consulta de pedidos por usuário): faltam os pareceres do testes, do corretor, do engenheiro-software e do engenheiro-apps, e o PR;
>   - `nuvem/v1043-modulo-catalogo-rn-cat-22` @ bde0d1dd: o testes não aprovou; falta decidir o critério 9;
>   - aba de pedidos no app (engenheiro-apps);
>   - [T-0201](tarefas/T-0201.md) e [T-0206](tarefas/T-0206.md);
>   - parecer novo do corretor no lugar do #792 e do #820, fechados sem merge em 27/11 às 19h44.
> - **Depois:**
>   - [T-0202](tarefas/T-0202.md) a: simulação, que vai ao Alexandre pelo PO;
>   - v1.0.44: [T-0200](tarefas/T-0200.md), T-0202 c e d, [T-0203](tarefas/T-0203.md), [T-0204](tarefas/T-0204.md), [T-0207](tarefas/T-0207.md), [T-0208](tarefas/T-0208.md) (ST e IPI do ERP, ADR 0077) e [T-0209](tarefas/T-0209.md) (login sem a empresa, ADR 0078; a T-0204 vai no mesmo lote da entrada);
>   - v1.0.45: [T-0205](tarefas/T-0205.md), [T-0161](tarefas/T-0161.md), [T-0163](tarefas/T-0163.md) e [T-0215](tarefas/T-0215.md) (Visualizar log no portal e no BKO).
> - **G (recados no fuso de Manaus, R-20261127-113852):** governança, no ambiente MacuxiFDV-Governanca com MACUXI_AGENTE=alexandre. Entra depois dos APKs 1.0.42.
> - **Com o Alexandre:** os passos manuais foram para o backlog (ver a atualização de 02h05 abaixo). Actions no token já liberado às 00h05.
> - **ERP:** reprocessar os 2 parados da AM2808 depois que o ERP corrigir o envio (v0.3.26). O lembrete de 30/11 às 9h13 descarta a cópia da limpeza.
> - **Atualização de 28/11, 02h05:**
>   - **v1.0.42 no ar às 00h47** (tag 1e4619ee; liberar 46105987565, aprovar 46108543193, publicar 46108601870). O "aprovado" saiu na #871 pelo Gerente Sênior (decisão 126 A, R-20261128-003927).
>   - **APKs Campo e Gestão 1.0.42 às 01h09** (android 46109148383, apk-publicar 46110714439).
>   - Suíte da v1.0.42 pelo liberar (decisão 121 A). Da v1.0.43 em diante, a suíte roda no notebook, com o PostgreSQL 16.15 portátil (5432 e 5433).
>   - **Backlog** (R-20261128-001542, com a palavra dele): todos os passos manuais do Alexandre, ou seja, o token da Cloudflare, o aviso do corte, MACUXI_CHAVE_SEGREDOS_V1 e o IP fixo. O **corte de bko. e config. de 29/11 não acontece**, e os ERPs F3 a F8 ficam parados.
>   - **Ronda do time** a cada 10 min (tarefa "Macuxi ronda do time" no notebook, R-20261128-011457).

> **v1.0.39 no ar (27/11, gerente-projetos).** Horários de Manaus.
> - Servidor às 02h15 (tag v1.0.39, bb9400ce; liberar 45948942882, publicar 45950110849); APKs Campo e Gestão 1.0.39 às 02h38 (android 45950683304, apk-publicar 45953054642).
> - Entraram: #840 (db/testes), #843 (diagnóstico por um cliente, governança), #846 (core: rótulo e recusa do vendedor, corrida do mesmo id, "Carregando…"), #844 e #850 (doc 03), #845 (spec §7.5), #847 (vendedor: pedido mínimo, crédito excedido, estoque insuficiente), #848 (testes) e #849 (menu-bko.test).
> - Decisões: R-20261126-212022-alexandre (PA-1 a PA-10 A), R-20261127-005556-alexandre (cliente sem limite do ERP sem restrição de crédito) e pedidos já em aprovação por crédito ficam como estão (escolha do PO pela recomendação, R-20261127-014631).
> - Teste 003 (run 45951447175): o cliente não tem tabela de preço ligada; a ligação vem do ERP, sem defeito no FDV.
> - Próximos: fotos do cliente (simulação em nuvem/v1039-designer-ux-fotos d5fa1e56; ~36 h com migração 0110); E5 e E6 dos perfis (0109); catálogo do corretor com RD-3721 e RD-3722 corrigidos; a11y do CampoFormulario (aria-describedby, rotuloOculto); oscilações desempenho-veiculo, vinculo-erp.db:197 e o par de deadlock portal-email-senha:277 × excluir_tenant. Limite de 7 dias da conta em alerta: menos paralelismo.

> **Fechamento de 26/11 (gerente-projetos).** Horários de Manaus.
> - **No ar: v1.0.38** (tag v1.0.38, 509a3530, 26/11 20h13, sem APK): #833 (core, campos obrigatórios), #835 (vendedor, dias de atraso e validade do orçamento), #836 (testes), #838 (web, teste do menu), #834 (promotor, teste) e #837 ([T-0199](tarefas/T-0199.md), cursor do sync em microssegundos).
> - **v1.0.37** (tag v1.0.37, e6c4d75e, 26/11 19h48; APKs Campo e Gestão 1.0.37 às 20h08): #801 (0108, catálogo v2), #830 (E4) e #831 (E4b), com o motor novo desligado; ensaio 0105–0108 em produção verde (run 45908291907, ROLLBACK); [T-0197](tarefas/T-0197.md) e [T-0198](tarefas/T-0198.md). O liberar caiu uma vez numa corrida antiga do pré-cadastro e passou no rerun único autorizado (R-20261126-193016-alexandre). #807 e #808 fechados (refeitos no #830 e no #831).
> - **v1.0.39 (27/11; R-20261126-183412-alexandre):**
>   - pedido mínimo, crédito excedido (P-6) e estoque insuficiente: desenho e simulação primeiro, às 08h; pontos em aberto ao Alexandre;
>   - pedido do ERP no FDV: rótulo "Vendedor" para `vendedor_external_id` em `rotuloDoCampo` e o vendedor na correção do recusado (`errosDaRecusaPorColuna`, RN-CORE-78);
>   - consulta por um cliente no diagnóstico (Teste 003, "A" em R-20261126-184213-alexandre), governança do engenheiro-software;
>   - estabilização: corrida `tests/integracao/api/pre-cadastro-revisao-v1030.test.ts:390` (modulo-core); oscilações `modules/catalogo/app/desempenho-veiculo.test.ts:129` (modulo-catalogo) e `modules/core/api/vinculo-erp.db.test.ts:197` (modulo-core); #840 (banco-dados, db/testes: catalogo-v2 e deadlocks);
>   - baixo: "Carregando os campos…" → "Carregando…" (spec menu-parametros §7.1), ajuda do "Preço do orçamento" na spec (designer-ux).
> - **v1.0.40 ou seguinte:** tela dos perfis e troca do motor (E5, E6; migração 0109 reservada, vai para 0110 se a v1.0.39 precisar de migração).
> - Corretor: #820 e #792 ainda abertos.

> **Retomada de 26/11 (sessão do Cline, gerente-projetos).** Horários de Manaus.
> - **No ar: v1.0.36** (tag a10141421, 25/11; issue #822; APKs de Campo e Gestão 1.0.36 publicados às 15h20). A fração (ADR 0076) abre sozinha 24 h depois dos dois APKs.
> - Tags desde a última atualização deste quadro: v1.0.27 a v1.0.32, v1.0.34, v1.0.35 e v1.0.36. A v1.0.33 foi fechada sem publicar (R-20261125-033145). O registro de cada uma fica nos recados do Agente PO.
> - **Ensaio das migrações 0105 a 0108** (R-20261125-124720 e -124914): **não rodou**. O workflow "producao — ensaio das migrações" não tem nenhum disparo. Ele roda do main ou de uma tag v*, com o SHA do head do PR que traz as migrações, e precisa da aprovação do environment PRODUCAO. O gerente da sessão do Cline não dispara: o token não tem permissão de Actions.
> - **v1.0.37 (perfis com o motor novo desligado, R-20261125-121725), estado dos PRs em 26/11:**
>   - **CI verde e `clean`:**
>     - #771 (banco, 0105 a 0107);
>     - #801 (banco, 0108; contém o #771);
>     - #782 (platform-sdk, catálogo v2);
>     - #805 (platform-sdk, fim das listas; contém o #782).
>   - **CI vermelho por "agente ambíguo"**: o PR leva commits de outros donos dos branches de base, e o "verificar donos do PR" barra.
>     - #802 (core, com o 49323bea do engenheiro-software);
>     - #803 (pesquisa, idem);
>     - #804 (promotor, idem);
>     - #807 (E4, com 9 commits do banco-dados);
>     - #808 (E4b, idem).
>   - **Correção, sem force push:** depois que os PRs de base entrarem, cada um é **refeito num branch novo a partir do main**, só com os commits do próprio dono. O PR antigo fecha apontando para o novo. Os pareceres valem no SHA novo, se o diff do dono for o mesmo.
>   - **Ordem:**
>     1. #771 sozinho (migração);
>     2. #801 sozinho (migração);
>     3. #782;
>     4. #805, #802, #803 e #804 **juntos**, porque um sem o outro quebra o teste de igualdade (R-20261125-095020);
>     5. E4 (#807 refeito);
>     6. E4b (#808 refeito).
>   - Antes do liberar: o ensaio 0105 a 0108 em produção e o diagnóstico.
>   - Os PRs do corretor #820 e #792 estão em conflito com o main (`dirty`): o corretor junta o main com merge.
> - **Defeitos do Campo 1.0.36 (25/11, 21h55), na fila depois da v1.0.37:**
>   - [T-0197](tarefas/T-0197.md): catálogo vazio dentro do pedido culpa o aparelho;
>   - [T-0198](tarefas/T-0198.md): Novo pedido sem itens "salva" e some; Salvar inativo até o primeiro item.
>   - Os dois só chegam aos aparelhos no próximo APK.
> - **Outros recados de 25/11:**
>   - pré-cadastro recusado pelo ERP se corrige no BKO, na aba Clientes (R-20261125-154052). O Agente PO confere o log da integração FDV → ERP.

> **PAUSA GERAL** (22/11/2026 ~08h, ordem do Alexandre): tudo parado até a retomada escrita dele. No ar: **v1.0.26** (08h05; #666 + #667). Sessões S17 e S18 interrompidas (o que estava feito fica nos branches `nuvem/v1027-erp-*`).
> **v1.0.27 (só registrado, nada começa antes da retomada):**
> - **Cliente novo para o ERP** ("2 A", 22/11): o cliente do pré-cadastro (RF-CORE-10) aprovado no BKO fica disponível na API para o ERP buscar, e o ERP devolve o código dele, como nos pedidos.
> - **ERPs F3–F8** (D1–D9 aprovadas; ADR 0066; RN-INT-17 a 21): F3/F4 (S17) e F5/F6 (S18) começadas e pausadas; F7 simulador e F8 pareceres por fazer. Ligar a busca exige o secret `MACUXI_CHAVE_SEGREDOS_V1` no PRODUCAO e o IP fixo de saída (Alexandre).
> - **Teste de desempenho do filtro de veículo** (`modules/catalogo/app/desempenho-veiculo.test.ts`): o teto de 900 ms falha no runner do GitHub (caiu nos liberar da v1.0.24 e da v1.0.26); separar o teto do CI do teto do aparelho. Dono: modulo-catalogo.
> - **Borda dos campos #7A8593 no app** ("1 b", 22/11): vai no próximo APK; nenhum APK novo agora.
> - **36 achados abertos** no catálogo de redundâncias (#667), por dono.

> **v1.0.21 em andamento** (R-20261121-200300-alexandre: tudo junto, um PR conjunto; "aprovo deploy v1.0.21" antecipado em R-20261121-214300, válido com o rito completo). Horários de Manaus.
> - **No main:** #651 (registro da v1.0.17 à v1.0.20) e #652 (governança: workflow "producao — reprocessar outbox" e `contagem_integracao` no diagnóstico; frase R-20261121-211800).
> - **PR conjunto:**
>   - [T-0193](tarefas/T-0193.md) (filtro de veículo, RN-CAT-22);
>   - jornada "Esqueci a senha" (EJ-01 a EJ-06; fecha o #288);
>   - aviso dos minutos do bloqueio do portal e a seção de `auth-e-licencas.md` (fecha o #285);
>   - RD-2515, `ROTULO_ENTIDADE`, regra `error` de ciclo no dependency-cruiser (RD-A do #636) e o deadlock do `empresa-acoes.db.test.ts`.
> - **Depois do deploy:** android-build e apk-publicar da v1.0.21; reprocesso dos 36 parados da AM2808 (confirmar=false, depois confirmar=true com a aprovação do dono do produto) e o diagnóstico da AM2808 com `contagem_integracao`.

> **v1.0.22 em andamento** (R-20261121-235000-alexandre: o config. vai para a v1.0.22, com o deploy sob frase própria): [T-0194](tarefas/T-0194.md) (portal config. enxuto, escopo inteiro de 14/11; guia da API em PDF público; empresas sem plano seguem com "Módulos licenciados"); a carga por CSV sai também do BKO (Integração só por Conector ou API).

> **Em aberto** (decidido ou autorizado e ainda não feito).
> - **"Sem preço" AM2808** (opção A, R-20261121-194900): o Conector da AM2808 não manda preço nem estoque. O cliente precisa ativar as entidades `preco` e `estoque` no `conector.json`, com as views `vw_macuxi_preco` e `vw_macuxi_estoque` e as chaves iguais às de produto e filial, e liberar as duas entidades no cadastro do conector no BKO. A confirmação vem pelo diagnóstico com `contagem_integracao`, depois do deploy da v1.0.21. Dono: modulo-integracao, com o cliente.
> - **T-0190:** a retirada de `APP_*_APK_URL` do ambiente está sem prova. Dono: engenheiro-software.
> - ~~**T-0189, D0** (supervisor × RN-CORE-33): sem prova de resposta do dono do produto.~~ Resolvida em 27/11 pela decisão 70: o supervisor não vê o Início do BKO, e a RN-CORE-33 fica mantida.
> - **Busca do Catálogo pela API** (`modules/catalogo/api/consultas-texto.ts`): ela ignora o `cliente_id`, e o escopo do cliente só vale no aparelho (a `veiculos@1` já aplica nos dois). Ela também lê só a `catalogo.produto_busca`, que nenhum código de produção preenche, e por isso o produto que chega pelo Hub não aparece nela. O app não usa essa busca. O teste `catalogo-veiculo-igualdade-t0193` marca o caso com `it.fails`. Dono: modulo-catalogo.
> - **`modules/core/contracts/ciclo-import.test.ts`:** apagar depois da regra `error` do dependency-cruiser (RD-A do #636). Dono: modulo-core.
> - **SSH comum dos workflows:** a ação `.github/actions/ssh-prod` (#652) é usada só no reprocesso; os 7 workflows antigos passam a usá-la. Dono: engenheiro-software (governança).
> - **Pendências da v1.0.16 sem prova:**
>   - RD-2379, RD-2413, RD-2448 e RD-2450 (corretor-redundancias);
>   - o 🟢 do "Enviando…", provável no #597 (engenheiro-apps);
>   - MC-1803, o logo do e-mail (design-de-marca).

> **v1.0.20 no ar, servidor e APK** (21/11; R-20261121-184110 e R-20261121-194500).
> - **No main:**
>   - [T-0192](tarefas/T-0192.md): #639 a #644, #646 e #648;
>   - governança: #620 (apk-publicar, T-0190) e #647 (contagem do catálogo no diagnóstico);
>   - testes: #645 (T-0190) e #649 (T-0191).
> - **SHA** ef063812a9510f2fee16190f4af6a5fbbdbcfb24 (liberar run 44950797425). Publicado às 18h46 (issue #650; publicar run 44958052856). APK Campo e Gestão v1.0.20 (run 44958869719). Diagnóstico AM2808 com a contagem (run 44958892233).

> **v1.0.19 no ar, servidor e APK** (21/11; R-20261121-100754 e R-20261121-102132).
> - **No main:**
>   - [T-0189](tarefas/T-0189.md): #612 a #617;
>   - [T-0190](tarefas/T-0190.md): #618, #619 e #621 a #623;
>   - [T-0191](tarefas/T-0191.md): #625 a #629 e #631 a #634;
>   - busca do Catálogo, etapas 1 a 4: #591 a #594 e #598 a #601;
>   - RF-CAT-04 (RN-CAT-18): #596;
>   - D-PAR-02 a 04: #583 a #586 e #589;
>   - spec do filtro de veículo: #588;
>   - o resto: #595 (governança), #597, #602 a #611, #624 e #635 a #637.
>   - Fechados sem merge: #590 (dividido nos #591 a #594) e #630 (substituído pelo #634).
> - **SHA** 239e6109e57905f8711f51e426dc1b72046375b4. Publicado às 10h15 (issue #638; publicar run 44912384044). APK Campo e Gestão v1.0.19 (run 44913665421).

> **v1.0.18 no ar, servidor e APK** (20/11; R-20261120-233947 e R-20261120-234846).
> - **No main:**
>   - #559 a #582: backlog itens 1 a 15 (R-20261120-133510 e R-20261120-142546; o item 5 em parte, o resto no "Em aberto");
>   - menu Parâmetros;
>   - popup do lote (#569);
>   - fase 2 do diagnóstico (#560);
>   - auditoria da busca (#580).
> - **SHA** 3823e3217d8911825f729a4b3e7c5a4902ba98d2. Publicado às 23h46 (issue #587; publicar run 44862323766). APK Campo e Gestão v1.0.18 (run 44863193919, 21/11 às 0h28).

> **v1.0.17 no ar, servidor e APK** (20/11; R-20261120-070730 e R-20261120-172140).
> - **No main:** #521 a #557, com a [T-0188](tarefas/T-0188.md) (#531, #532, #535 e #554).
> - **SHA** 9bb2454c2ed976d85bdb9b034735a90e9f7c419f. Publicado às 17h12 (issue #558; publicar run 44817382780). APK Campo e Gestão v1.0.17 (run 44819121125).

> **v1.0.16 no ar, servidor e APK** (20/11; R-20261120-013200 e R-20261120-022300). Horários de Manaus.
> - **No main:**
>   - governança: #518 (diagnóstico da outbox, só leitura);
>   - PR conjunto: #519 ([T-0187](tarefas/T-0187.md), PDF na ficha, tabela Carteira do Gestão, barra de 6 abas e o resto do trajeto no Gestão da T-0156, pela S6 do modulo-gestor).
> - **SHA** 85b9e9b47f5a8e08708d86367363a1c34b5ed44c (CI do main, run 44680009884). Publicado à 1h57 (issue #520; aprovação R-20261120-014547-alexandre e R-20261120-014839-alexandre). APK Campo e Gestão v1.0.16 (run 44684485331).
> - **ADRs no main:** 0063 (supervisor rastreado no Gestão; revisa a 0061) e 0064 (PDF nativo no app).
> - **Doc 03, no fechamento:** RN-VEN-43 a 46 (tabela ajustada pelo prazo) e RN-VEN-47 (cards de Pedidos, T-0170), pelo ponto 3 de R-20261117-201110.
> - **Pendências:** seguem no bloco "Em aberto".

> **v1.0.15 no ar, servidor e APK** (19/11; R-20261119-172300 e R-20261119-180100). Horários de Manaus.
> - **No main:**
>   - governança: #504;
>   - P-6: #495, #494 e #507;
>   - rastreamento: #498, #499 e #502;
>   - prazo médio e Alertas: #506 e #508;
>   - catálogo v2: #503;
>   - login e e-mails: #501 e #510;
>   - #509 e #492;
>   - ficha do cliente v2 (T-0186): #514;
>   - limpeza do reteste: #515;
>   - envio do trajeto (T-0156): #516.
>   - Fechados sem merge: #453, #493, #496, #497, #500, #505, #511, #512 e #513.
> - **SHA** 53baf7c3fc854a4a1a00436c80fb585c48e55276 (CI do main, run 44616710113). Publicado às 17h37 (issue #517). APK Campo e Gestão v1.0.15 (run 44618378737).
> - **Pendências:** seguem no bloco "Em aberto".

> **v1.0.14 = cenário A, só servidor** (R-20261117-063420-alexandre e R-20261118-003807-alexandre). O Cline tocou de 16 a 18/11, e a nuvem voltou em 18/11 às 20h57 (R-20261118-205700). Horários de Manaus.
> - **No main:** #420, #486, #403, #396 (0087), #483, #412, #484, #478, #479, #480, #481, #482, #414, #416, #415, #488 e #489 (último: 555c719a, 17/11 às 23h44).
> - **#485** (testes da T-0173): no main em b52ca64d (18/11, 20h58), no SHA da frase 2878f90b (R-20261118-003807).
> - **Main verde** em b52ca64dfc92dad5428921f9d1af2fe7910a5e97 (CI do push, run 44433316282, 18/11 às 21h08).
> - **Reteste sobre o main b52ca64d** (18/11, 21h10):
>   - corretor: LIBERADO. Fica a RD-2220 (baixa, linha velha em `docs/testes/T-0173.md:6`, dono `testes`), que vai para a v1.0.15, como decidiu a rodada 62;
>   - marca: LIBERADO. A MC-0068 (cinzas do PDF do pedido, já em produção) vai para o `modulo-vendedor` na v1.0.15.
> - **"PRONTO PARA LIBERAR v1.0.14 (só servidor)"** no SHA b52ca64d. Deploy pela ponte (R-20261118-003807).
> - **Fechados sem merge:** #487 e #384 (a reconferência de marca da v1.0.13 os substitui) e #345 (substituído pelo #488).
> - **Sem advogado** (R-20261119-0545, alexandre: "quem decide tudo sou eu"): nenhuma condição de "revisão de advogado". O rastreamento é interno e liga quando o dono do produto mandar, pelo parâmetro do BKO. Corrigidos: T-0156, doc 03 (RN-CORE-13), ADR 0061, `docs/desenho/tracking.md` e `T-0156-legal-finalidade.md` (#510).
> - **Economia do Actions** (R-20261117-065555), além do `CLAUDE.md`:
>   - PR só quando é obrigatório;
>   - não juntar o main sem conflito;
>   - pareceres só como comentário no PR;
>   - documentação e diários num PR só, por dono, no fechamento da versão;
>   - um build do Android por versão.
> - **Merges em sequência** (blocos 2 e 3, R-20261117-065959 e R-20261117-184956): sem esperar o CI do main entre um merge e outro, mas cada PR com a sua frase, o CI do head verde, `clean` e o parecer no SHA. Se o CI do main ficar vermelho, nenhum merge novo sai.

> **Manhã de 10/11 — teste da v1.0.2 (dono do produto, 05h32–06h02; 11 recados às 06h22 + regra do corretor às 06h25; "tudo na esteira já"):**
> - **Build v1.0.2 pronto** (f25bbe88, R-20261109-204045).
> - **Tarefas novas:**
>   - T-0144: queda na 1ª abertura; prioridade 1, bloqueia a v1.0.5.
>   - T-0145: permissões obrigatórias.
>   - T-0146: ficha sem repetição.
>   - T-0147: fotos do PDV.
>   - T-0148: aba Itens com popup.
>   - T-0149: filial.
>   - T-0150: Resumo e detalhe em tabela.
>   - T-0151: regras e defeitos do pedido.
>   - T-0152: auditoria do corretor.
>   - T-0153: revisão de todas as telas.
>   - T-0154: GHCR com novas tentativas.
>   - T-0155: demo com faturados.
> - **Vagas (7):**
>   1. engenheiro-apps — T-0144, depois a lógica da T-0145.
>   2. modulo-vendedor — T-0151, depois T-0150/T-0148 com imagem aprovada.
>   3. designer-ux — imagens T-0150 → T-0148 → T-0145 → T-0147 → T-0153.
>   4. engenheiro-software — desenho T-0149 → desenho T-0147 → T-0154 → LGPD T-0145.
>   5. banco-dados — T-0155, depois schemas T-0149/T-0147.
>   6. modulo-core — T-0146, depois T-0147.
>   7. corretor-redundancias — T-0152.
> - **Regra permanente:** o corretor avalia toda entrega antes do lote e do build; qualquer achado em aberto segura (CLAUDE.md e doc 07).
> - **Plano por dia** em R-20261110-061653 e no doc 05.
> - **Timer do gerente:** caixa e pendências no GitHub a cada 5 min (chat do dono do produto, R-20261110-061853).

> **Tarde de 09/11 — lote 03 no main (7c9dafe8, 15 commits por dono; árvore = retrato 6071c775 com CI e stack verdes; verificar --por-commit e trailer sem violação):** T-0140 (lote 03, sem achado alto), T-0141 (Novo pedido v3 aprovado pela imagem; UX sem 🔴; engenheiro sem 🔴), T-0142 (Catálogo pela hierarquia; 🔴 do parâmetro `no` corrigido), T-0117 (refresh do BKO em cookie httpOnly, ADR 0038), T-0098 (download do Conector, ADR 0037), T-0033 (banco modelo), datas impossíveis (Core/Gestor), RD-0045/0046. Lote seguinte (esteira): 7 🟡 de UX da T-0141 e aviso F.4, PDF do BKO com created_at, RD médios/baixos do relatório 2026-11-09-lote03.md, expo-location no package do Core. **T-0143 (recados direto no GitHub)** aguarda o "aprovo" do dono do produto (patch de governança em docs/desenho/T-0143.patch, ADR 0039). Telegram: 403 (bot sem permissão no chat) — passos com o dono do produto. Próximo: demo publicada + base recriada + fotos + smoke do cookie → build Campo-Demo-v1.0.2 / Gestao-Demo-v1.0.2.

> **Manhã de 09/11:** corte dos recados feito pelo dono do produto às 05h24 (junções para C:\macuxifdv-recados); commit 9d097404 (Agente: alexandre) no main com CI verde, inclusive governança. Falta o dono do produto cadastrar o agendador (agendar-sincronizacao.ps1); até lá o clone local fica atrás do GitHub e os agentes leem recados novos por `git show origin/main`. Scripts do corte corrigidos pelo engenheiro-software (na árvore, entram no lote 03). **Lote 03** (T-0140): reteste do corretor em `docs/qualidade/redundancias/2026-11-09-lote03.md` (6 fechados, 9 parciais, RD-0042 novo, nenhum alto); RD-0025 feito (promotor); shell (engenheiro-apps) e T-0098 rota (engenheiro-software) em andamento. **Teste do v1.0.1 (dono do produto, 09/11 05h44–06h56):** T-0141 Novo pedido v3 (designer-ux specs com imagem para aprovação; modulo-vendedor D, E, G, H, I e domain de F) e T-0142 Catálogo pela hierarquia (designer-ux + modulo-catalogo). Docs 02/03 atualizados (RN-VEN-17, 18, 30, 32, 38, 39, 40, 41; RF-VEN-11; RF-CAT-09). Próximo build: Campo-Demo-v1.0.2 / Gestao-Demo-v1.0.2 com lote 03 + T-0141 + T-0142.

> **Madrugada de 09/11:** lote 02 no main (338e9976, 13 commits por dono, árvore = retrato bc7c574 com CI e stack verdes; CI do main vermelho só na governança por dois erros de registro do gerente: trailer da N17 fora do último bloco e diários de outros agentes no commit do gerente — sem efeito no código, registrado ao dono do produto em R-20261109-041423). Demo publicada por dispatch manual, base recriada e 30 fotos recarregadas. **BUILD PRONTO Campo-Demo-v1.0.1 / Gestao-Demo-v1.0.1 (338e9976)** às 04h38 (R-20261109-043936). Depois do build: RD-0013..0041 restantes já feitos na árvore local (core, vendedor, designer, gestor, catálogo, engenheiro-software) para o lote 03; T-0117, T-0098 (rota), zod 4, devolução ligada. Corte dos recados às 5h pelo dono do produto.
>
> **Lote 01 no main (08/11 19h04, 714d0d1b, 15 commits por dono; CI e stack verdes na verificacao/lote01-2026-11-08-1855):** T-0093, T-0094, T-0095, T-0097 (fotos), T-0099, T-0103, T-0106, T-0111, T-0113, T-0114, T-0118, T-0119 (p95 em it.fails), T-0124 (RD-0001 a RD-0012), T-0126, T-0127 a T-0130, T-0133 a T-0137; migrações 0039 a 0049. Recados e lidos ficaram fora do commit: vão para o repositório de recados no corte (T-0139). Build Campo-Demo-v1.0.0 / Gestao-Demo-v1.0.0 com o engenheiro-apps. **v1.0.1 em andamento:** M (T-0138, com D1 e Equivale a), cursor do Hub e erp_aceita_cancelamento (Integração), p95 da busca e retrato (Catálogo), calendário único e RD do Core; depois Gestor (calendário e emitido_em) e os RD-0014 a RD-0031 restantes.
>
> **Redundâncias antes do build (gerente, 08/11 17h50):** como o dono do produto pediu todas as correções antes do build, os RD médios e baixos também entram (lote: RD-0014 a RD-0031, relatório docs/qualidade/redundancias/2026-11-08-lote.md; Início: RD-0002 a RD-0013). Ordem do RD-0019/0020 (ciclo de senha duplicado): modulo-core e engenheiro-software primeiro (contratos e packages/comum), depois engenheiro-apps. Rótulos dos 7 perfis (RD-0014): texto do designer-ux.
>
> **Organograma (08/11, T-0123):** dono do produto → gerente-projetos → engenheiro-software · engenheiro-apps · designer-ux · banco-dados · testes · **corretor-redundancias** (audita redundâncias; não corrige código de outro agente) → modulo-core · catalogo · vendedor · promotor · gestor · pesquisa · treinamento · integracao. Detalhe no doc 07.
>
> **Novo pedido v2 (T-0131, tarefa-mãe; dono do produto, 08/11 ~13h05):** prioridade T-0093 → T-0094 → **Novo pedido v2** → build único. Sequência no modulo-vendedor: F T-0129 (feita) → J T-0135 e I T-0134 → K T-0136 → L T-0137 (absorve a D T-0127, feita) → E T-0128 (em andamento; rótulos da folha mudam na L) → G T-0130 → M T-0138. H: docs T-0132 (feita) e design T-0133 (designer-ux). Fila extra, decidida pelo gerente (todas as correções antes do build): "Equivale a" no PDF interno do pedido (desenho da T-0085) entra com a M; hook `useBloquearSaida` no shell (engenheiro-apps) para a E; 4 🟡 do app e 5 do BKO do Catálogo (R-20261108-130157) com o modulo-catalogo. "aba Detalhes" → "aba Venda" / "aba Entrega".
>
> **Rodada do teste de campo de 08/11 (T-0123 a T-0130):** os 4 bugs do Novo pedido entram antes do build, em sequência no modulo-vendedor para não colidir: F (T-0129) → D (T-0127) → E (T-0128) → G (T-0130); a B (T-0124) depende da A (T-0123); a C (T-0125) já está nos docs e a T-0126 (padrão de pendências) fica com o designer-ux. Depois de D a G: APK de teste e entrega ao dono do produto com o que retestar.
>
> **Fila do lote 2 (08/11 10h):** D-1 no Vendedor (depois do SDK); botão de cancelar pedido integrado e `erp_aceita_cancelamento` no pull; 9 🟡 de UX da página Perfis de acesso e 🟡 das telas de senha; aviso da etapa pendente do Gestão ligado na ficha do cliente (Core) e no registro (Gestor), achado do roteiro R-20261108-095042; fotos de produto no seed da demo, para testar a miniatura; troca do laranja cru por `accentInk` nas telas (lista em R-20261108-103725: modulo-core, engenheiro-apps, pesquisa, treinamento, gestor, promotor); T-0097 b; T-0118; T-0119. Roteiro: `apps/mobile/docs/roteiro-campo-demo-v1.0.0.md` (recriar a base antes de testar).
>
> **Build único só com todas as correções (dono do produto, 08/11 ~09h):** sem defeito conhecido; antes dele, o lote 1 (pronto e revisado) e o lote 2 (D-1, D-MP1/2, 🟡 de UX, T-0114 completa, T-0118, T-0119, T-0097 b, contraste do kit). Sem pressa de horário.
>
> **Próximo build único (R-20261107-163525, substitui as condições anteriores):** Campo e Gestão juntos, com o nome **Campo-Demo-v1.0.0 / Gestao-Demo-v1.0.0** (R-20261107-151653, doc 07 §5). Ele sai quando:
> 1. a T-0093 e a T-0094 estiverem no main, com CI verde e a demo publicada no commit exato;
> 2. a T-0109 (nome e versão) estiver no main;
> 3. nada estiver em andamento em `apps/mobile` ou `modules/*/app`.
>
> O build leva tudo o que entrou desde o d1e0d2a e um **roteiro único desde o e9a65286**, incluindo a passagem para o SQLite e o ciclo de senha. O dono do produto não testa o d1e0d2a.
>
> **Esteira permanente (R-20261107-164646):** backlog só com a autorização escrita do dono do produto; 4 vagas locais sempre ocupadas; frentes na nuvem quando não houver trabalho local sem colisão. Prioridade: T-0093 → T-0094 → build único → o resto.
>
> **Vagas locais (07/11 22h40, limite de 7 pelo dono do produto):** 1. modulo-core — T-0094 C (+ 🟡 da T-0095); 2. banco-dados — 0041 (T-0111/T-0112); 3. engenheiro-apps — T-0094 W; 4. testes — T-0094 T; 5. engenheiro-software — T-0094 S (e-mail na outbox, perfis na API, RN-CORE-35); 6. designer-ux — spec visual da T-0111. 7. modulo-catalogo — pendências da T-0096 e da T-0097; 8. modulo-integracao — pendências da T-0099 e T-0103 (aplicar-lote). Na fila para a próxima vaga: testes, com a T-0110 (conferência).
>
> **Nuvem (07/11 21h55):** N4 #103, N5 #104, N6 #100, N7 #105, N8 #101 e N9 #102 integrados no main (até e00a52df). Abertos ainda: #85–#89 (04/11), em conferência na T-0110.

| Tarefa | Título | Responsável | Onde | Status |
|---|---|---|---|---|
| [T-0001](tarefas/T-0001.md) | Reestruturar o monorepo em modules/ + platform-sdk | engenheiro-software | local | concluida (277/277 da Fase M · Fase M intacta · fronteiras ✅ · revisão sem 🔴) |
| [T-0002](tarefas/T-0002.md) | Banco: schemas plataforma e core, RLS e migrações | banco-dados | local | concluida (94 testes de banco no Docker · vazamento verde · revisão sem 🔴 · 🟡 corrigidos) |
| [T-0003](tarefas/T-0003.md) | Auth, perfis e licenças de módulos | modulo-core | local | concluida (3 critérios ✅ no Postgres real · 245 testes no core, 51 na API) |
| [T-0004](tarefas/T-0004.md) | Shells mobile (campo/gestao), web e api montando módulos pelo manifesto | engenheiro-software | local | concluida (APKs de desenvolvimento campo e gestao gerados no EAS · previews na sequência) |
| [T-0005](tarefas/T-0005.md) | CI e verificação de donos | engenheiro-software | local | concluida (verificar --base e casos A–B · CI do main verde · run 41207939579 foi cancelamento por concorrência) |
| [T-0006](tarefas/T-0006.md) | Plano de testes da fundação | testes | local | concluida (relatório final da Sprint 0 · 230 casos em tests/ com banco real) |

## Conta nova — todo o lote (gerente session_019xHEXs75xqGq9m52u565UD; R-20261115-161800-alexandre e R-20261115-163500-gerente-projetos)
> A conta antiga parou por falta de créditos (16h18) e não toca nada até o dono do produto mandar. A conta nova toca a v1.0.12, a v1.0.13 e a v1.0.14, nessa ordem; onde um arquivo colidir, a v1.0.12/v1.0.13 passa na frente e o PR `nuvem/v1014-*` faz `git merge origin/main` depois.
> **v1.0.12/v1.0.13 (sessões L):** os branches e PRs deixados pela conta antiga (#361, #366, #367, #369, #373, #375, #382–#388, carga T-0181, fotos T-0174, fonte, filtro, catálogo onda 1, Expo, Sincronizar), conferido o último commit de cada um.
> **v1.0.14 (sessões N):** prazo Desc./Acrésc. · logo do cliente (T-0182) · Planos · alertas (T-0180) · Integração ERP simplificada (T-0173) · menu Parâmetros · catálogo v2 (só depois do #361, #382, #386 e #387). Branches novos `nuvem/v1014-<item>-<dono>`, um commit por dono, a partir do main; os branches antigos desses itens ficam congelados (só base).

| Sessão (conta nova) | Dono(s) | Caminhos | Branches | Onde | Desde |
|---|---|---|---|---|---|
| L1 | modulo-core | #361, #386, #385, #375 (arquivos desses PRs) | `nuvem/v1012b-modulo-core`, `catalogo-v1013-modulo-core`, `filtro-padrao-modulo-core-3`, `fonte-sistema-modulo-core-pr` | conta nova, session_019xHEXs6pbzHcfXgipiZQ9J | 2026-11-15 16h29 |
| L2 | testes | `tests/**` dos testes da filial, da fonte, do T-0174 e da carga | `nuvem/v1012b-testes-tol`, `fonte-sistema-testes-*`, `T-0174-testes`, `carga-frases-testes-v5`, `nuvem/v1013-*-testes` | conta nova, session_019xHEXrN9KF9DeuxuBf3yPZ | 2026-11-15 16h29 |
| L3 | engenheiro-apps | `apps/**` dos apps da filial, Expo, fonte, carga, catálogo onda 1, Sincronizar, fotos | `nuvem/v1012b-engenheiro-apps`, `expo-limpeza-v2-engenheiro-apps`, `fonte-sistema-engenheiro-apps-pr`, `carga-frases-engenheiro-apps-v4`, `catalogo-v1013-engenheiro-apps`, `nuvem/v1013-*-engenheiro-apps` | conta nova, session_019xHEXrJAhWZJgUVp4v1w8p | 2026-11-15 16h30 |
| L4 | designer-ux, modulo-catalogo | kit e catálogo de #366, #367, #382, #387, onda 1, Sincronizar, fonte e busca do catálogo | `nuvem/T-0174-designer-ux`, `carga-frases-designer-ux-v4`, `catalogo-v1013-designer-ux-b`, `sync-completa-designer-ux`, `T-0174-modulo-catalogo`, `catalogo-v1013-modulo-catalogo-onda1`, `fonte-sistema-modulo-catalogo-pr`, `busca-marca-ref-modulo-catalogo` | conta nova, session_019xHEXpfo9hF3FwkT9jFWRk | 2026-11-15 16h30 |
| L5 | banco-dados, engenheiro-software, modulo-vendedor, modulo-integracao | carga 0081 e SDK das frases, T-0174 banco/plataforma, docs de 15/11, fonte do vendedor | `nuvem/carga-frases-banco-dados-v6`, `carga-frases-engenheiro-software-v7`, `T-0174-banco-adr0058`, `T-0174-engenheiro-software`, `docs-regras-1511-*`, `fonte-sistema-modulo-vendedor-pr` | conta nova, session_019xHEXsTZHFASgGQtM4kfkU | 2026-11-15 16h30 |
| L7 | modulo-integracao | conversor dos CSVs da thathyany (kit) | `nuvem/v1013-csv-thathyany-modulo-integracao` | conta nova, session_019xHEXqYGjX3qympAQnRTsY | 2026-11-15 17h50 |
| L6 | corretor-redundancias, design-de-marca | `docs/qualidade/redundancias/**`, `docs/marca/**` (pareceres v1.0.12/v1.0.13 e regras da fonte no manual) | `nuvem/v1013-pareceres-corretor-redundancias`, `nuvem/v1013-pareceres-design-de-marca` | conta nova, session_019xHEXoKagvotNxpZHQSNwQ | 2026-11-15 16h31 |
| N1 | banco-dados | `db/**`, `docs/banco/**`, `modules/*/db/**` | `nuvem/v1014-*-banco-dados` | conta nova, session_019xHEXs1QQawy5WjArBfqTZ | 2026-11-15 16h30 |
| N2 | engenheiro-software | `packages/platform-sdk/**`, `packages/comum/**`, `apps/api/**`, `docs/decisoes/**`, `docs/desenho/**`, `.coord/contratos/**`, `scripts/deploy/**` | `nuvem/v1014-*-engenheiro-software` | conta nova, session_019xHEXsTypiamCHw7nkkHyF | 2026-11-15 16h30 |
| N3 | modulo-vendedor, modulo-integracao | `modules/vendedor/**`, `modules/integracao/**`, `apps/conector/**` (menos `modules/*/db/**`) | `nuvem/v1014-*-modulo-vendedor`, `nuvem/v1014-*-modulo-integracao` | conta nova, session_019xHEXt2Ab1EsAyLPofMWSi | 2026-11-15 16h30 |
| N4 | modulo-core, modulo-gestor | `modules/core/**`, `modules/gestor/**` (menos `modules/*/db/**` e os arquivos da L1) | `nuvem/v1014-*-modulo-core`, `nuvem/v1014-*-modulo-gestor` | conta nova, session_019xHEXpQMD1MLrvrR4e1FqU | 2026-11-15 16h30 |
| N5 | engenheiro-apps, designer-ux | `apps/web/**`, `apps/mobile/**`, `packages/ui/**`, `docs/design/**` (menos os arquivos da L3 e da L4) | `nuvem/v1014-*-engenheiro-apps`, `nuvem/v1014-*-designer-ux` | conta nova, session_019xHEXonoo8ujZvMy8Bk69C | 2026-11-15 16h30 |
| N6 | modulo-catalogo, modulo-pesquisa, modulo-promotor, modulo-treinamento | `modules/{catalogo,pesquisa,promotor,treinamento}/**` (menos `modules/*/db/**` e os arquivos da L4) | `nuvem/v1014-*-modulo-<m>` | conta nova, session_019xHEXs2YNCFCb29RoFrasE | 2026-11-15 16h30 |
| N7 | testes | `tests/**`, `docs/testes/**` | `nuvem/v1014-*-testes` | conta nova, a abrir quando os PRs de código existirem | — |
| N8 | corretor-redundancias, design-de-marca | `docs/qualidade/redundancias/**`, `docs/marca/**` | `nuvem/v1014-pareceres-*` | conta nova, session_019xHEXs6eBVQkAQVGXk8Ged | 2026-11-15 17h01 |
| gerente | gerente-projetos | `.coord/quadro.md`, `.coord/tarefas/**`, `docs/produto/**` | `nuvem/v1014-*-gerente-projetos` | conta nova, session_019xHEXs75xqGq9m52u565UD | 2026-11-15 16h15 |

## Travado pela nuvem
| Caminho | Tarefa | Branch | Desde |
|---|---|---|---|
| _(nenhum caminho travado em 06/12/2026)_ | — | — | — |

Regras: `docs/produto/07-agentes-e-coordenacao.md`, seção "Frentes de trabalho: local e nuvem".

## ✅ Main verde desde 2026-11-01 (CI 41286326232, todas as suítes rodando)
Causas corrigidas: teste de db dependente da hora (banco-dados); S1-043c era tempo do teste, não duplicação (testes, core); CI com --continue (engenheiro); commit de rodada por dono (doc 07).

## Meta: fechar a Sprint 0 até sexta, 06/11 (Alexandre, R-20261031-103502)
1. **T-0004** (shells com os 8 módulos, `createApp`, EAS, pendências da T-0002 §6) → **T-0003 Fase 2** (T-0007 já mergeada) → **execução da T-0006** e relatório da Sprint 0.
2. Ajustes pendentes: só os do backlog.
3. Concluídas: T-0001, T-0002, T-0003, T-0005, T-0006, T-0007, T-0009, T-0010, T-0011, T-0012. **Sprint 0 fechada em 2026-11-01** (APKs de desenvolvimento gerados). T-0004 em teste.

## Sprint 1 — Core (planejada em 2026-10-31; meta do roadmap: modo avião — abrir cliente, rota e fazer check-in; sincroniza depois)
Ordem (ondas do desenho, docs/desenho/T-0016.md §9): onda 1 banco lote A + core contratos/domínio + engenheiro E1–E3 (após T-0015) → onda 2 T-0017 + vendedor pull + E4 → onda 3 T-0018 + T-0008 P3/P5 → onda 4 T-0019 + T-0022 (+ T-0020 fase 1) → onda 5 testes e revisão.

| Tarefa | Título | Responsável | Onde | Status |
|---|---|---|---|---|
| [T-0028](tarefas/T-0028.md) | Matriz de testes ponta a ponta da demo | testes | local | concluida (tests/plano/demo-matriz.md) |
| [T-0030](tarefas/T-0030.md) | BKO: páginas da Fase M na API nova (Rotas, Clientes, Metas, RV, Auditoria) | modulo-core | local | concluida (Rotas migrada · 3 páginas "em construção" · Auditoria e F5 · Playwright na raiz) |
| [T-0029](tarefas/T-0029.md) | Fatia vertical do pedido para a demo (com PDF) | engenheiro-software | local | concluida (8cf1021 · CI verde · APKs preview campo 6490e5e6 e gestão c0bf3d91) |
| [T-0026](tarefas/T-0026.md) | Demonstração com o gestor externo (prioridade) | engenheiro-software | local | concluida (APKs de preview + scripts + túnel · docs/status/demo.md) |
| [T-0015](tarefas/T-0015.md) | Ajustes pós-Sprint 0: O-3 (promotor lê pedidos da carteira) e D-1 | engenheiro-software | local | concluida (O-3 e D-1 provados com Postgres) |
| [T-0016](tarefas/T-0016.md) | Desenho técnico e contratos da Sprint 1 | engenheiro-software | local | concluida (aprovado; ADRs 0009/0010) |
| [T-0017](tarefas/T-0017.md) | Carteira e Cliente 360 | modulo-core | local | concluida (critérios ✅ · revisão final sem 🔴) |
| [T-0018](tarefas/T-0018.md) | Rotas e visitas reais, sync de visita e pedido (D-2) | modulo-core | local | concluida (🔴 da revisão corrigido · D-2..D-5 fechados · meta da sprint demonstrada) |
| [T-0019](tarefas/T-0019.md) | Central de notificações | modulo-core | local | concluida (revisão sem 🔴 · push real depende do EAS) |
| [T-0020](tarefas/T-0020.md) | Metas e indicadores básicos — só fase 1 | modulo-core | local | concluida (fase 1 · revisão sem 🔴 · realizado de venda nas Sprints 4–5) |
| [T-0022](tarefas/T-0022.md) | Despachante da outbox (onda 4) | engenheiro-software | local | concluida (revisão sem 🔴) |
| [T-0008](tarefas/T-0008.md) | Adaptador SQLite no aparelho — parte 2 | engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |

## Adiantadas (domínio sem banco/telas) e backlog de outras sprints
| Tarefa | Título | Responsável | Onde | Status |
|---|---|---|---|---|
| [T-0195](tarefas/T-0195.md) | Atualização obrigatória do APK no Campo e na Gestão: aviso no sininho nas primeiras 24 h, depois só a tela de reinstalar | gerente-projetos | — | backlog (R-20261123-200746-alexandre, com a palavra backlog) |
| [T-0007](tarefas/T-0007.md) | Produto no dono definitivo (ADR-0005) | engenheiro-software | nuvem → local (merge 6fba044) | concluida (🔴 da fixture corrigido · 🟡 aplicados · API 37/37 com banco) |
| [T-0011](tarefas/T-0011.md) | Treinamento — domínio (trilhas, XP, níveis, medalhas, ranking) | modulo-treinamento | nuvem → local (merge 9f06e77) | concluida (230 testes · revisão sem 🔴 · RN-TRE-01..08 aplicadas) |
| [T-0012](tarefas/T-0012.md) | Pesquisa — domínio | modulo-pesquisa | nuvem → local (merge f4fdbe5) | concluida (215 testes · revisão sem 🔴 · decisões do Alexandre aplicadas · cliente fechado via RN-CORE-14) |
| [T-0013](tarefas/T-0013.md) | Conector v1 (lado do cliente) — Sprint 2 | modulo-integracao | nuvem → local (merges a7cd2fe, 588da33) | concluida (revisões do dono e do engenheiro sem 🔴 · correções na T-0023) |
| [T-0014](tarefas/T-0014.md) | Gestor — domínio — Sprint 6 | modulo-gestor | nuvem → local (merges b379fe6, f29ad65) | concluida (🔴 da revisão corrigidos na T-0046, PR #33) |
| [T-0021](tarefas/T-0021.md) | Catálogo — domínio — Sprint 3 | modulo-catalogo | nuvem → local (merges 706a31e, 7b3bb50) | concluida (236 testes · revisões do dono e do engenheiro sem 🔴) |
| [T-0023](tarefas/T-0023.md) | Conector: ajustes v1.1 e adaptador Oracle — Sprint 2 | modulo-integracao | nuvem → local (merges bb308bf, e5cb1b9) | concluida (🔴 da nota faturada 2x corrigido na T-0048, 12e45b3; lado do Hub na T-0032) |
| [T-0024](tarefas/T-0024.md) | Payload dos eventos no contracts de cada módulo — Sprint 2 | engenheiro-software | local | concluida (main 6113a9b, lote C2: eventos de todos os módulos no contracts, catraca sem pendentes, subpath @macuxi/platform-sdk/eventos; CI 41987438862 verde; revisão sem 🔴) |
| [T-0025](tarefas/T-0025.md) | Hub /integracao/v1 — desenho, contratos e domínio — Sprint 2 | modulo-integracao | nuvem → local (merge c77278f) | concluida (🔴 do hash → SHA-256 corrigido na T-0032) |
| [T-0027](tarefas/T-0027.md) | Conector ↔ Hub: alinhamento — Sprint 2 | modulo-integracao | nuvem (PR #24, fa837c4) | concluida (falta só a revisão do PR #24 pelo engenheiro, na T-0032) |
| [T-0033](tarefas/T-0033.md) | CI e testes mais rápidos (paralelo, cache Turborepo, banco modelo) — Sprint 2 | engenheiro-software | nuvem (PR #26, fa6d5fa) | concluida |
| [T-0032](tarefas/T-0032.md) | Hub /integracao/v1 — rotas e banco — Sprint 2 | engenheiro-software, banco-dados | local | concluida (0 🔴 · e2e do ciclo com ERP simulado 9f7b165 · carga por arquivo 6f58c94 · core.medidas@1 no Hub e2a066a) |
| [T-0031](tarefas/T-0031.md) | Hub P-3/P-4 e mensagem do Conector conflitante (P-6) — Sprint 2 | modulo-integracao | nuvem (PR #25, 697ab42) | concluida (rotas na T-0032) |
| [T-0034](tarefas/T-0034.md) | engenheiro-apps: next-env definitivo, abas ⛔ dos shells, revisão das telas da T-0029 — Sprint 2 | engenheiro-apps | local | concluida (ajustes da revisão em 13550ad) |
| [T-0035](tarefas/T-0035.md) | Vendedor: 🟡 da T-0029 (fronteira do fuso, /alcadas sem promotor) — Sprint 2 | modulo-vendedor | local | concluida (3 itens no main em 01/11, com a T-0042) |
| [T-0036](tarefas/T-0036.md) | Treinamento: 🟡 e 🟢 da revisão final — Sprint 2 | modulo-treinamento | nuvem (PR #28, 789a191) | concluida |
| [T-0037](tarefas/T-0037.md) | Core: RN-CORE-12 como função pura no domain — Sprint 2 | modulo-core | nuvem (PR #27, 4c08b91) | concluida |
| [T-0038](tarefas/T-0038.md) | Domínio fixo da demo (api-demo/bko-demo.macuxifdv.com.br) — Sprint 2 | engenheiro-software, engenheiro-apps | local (depois do main verde) | concluida (api-demo/bko-demo.macuxifdv.com.br em uso na demo de 03/11) |
| [T-0039](tarefas/T-0039.md) | Checkout validado na API (RN-CORE-12) — Sprint 2 | engenheiro-software, modulo-core | local (destravada; depois da T-0038) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0040](tarefas/T-0040.md) | Promotor: payloads Zod dos eventos promotor.*@1 — Sprint 2 | modulo-promotor | nuvem (PR #30, 3090263) | concluida |
| [T-0041](tarefas/T-0041.md) | Catálogo: timeout real do provedor de IA — Sprint 2 | modulo-catalogo | nuvem (PR #29, b8cae16) | concluida |
| [T-0042](tarefas/T-0042.md) | "Hoje" no fuso do tenant (C6, produção) e testes com hora fixa — Sprint 2 | modulo-core, banco-dados, modulo-vendedor | local | concluida (revisão 0 🔴, R-20261102-095308; 🟡 da carteira com o modulo-core) |
| [T-0043](tarefas/T-0043.md) | Prevenção de hora fixa: relógio de teste e lint (sem o job do CI) — Sprint 2 | engenheiro-software | nuvem (PR #34, dd9ff94) | concluida (lint vira erro em 16/11) |
| [T-0044](tarefas/T-0044.md) | Guardião v5: gh pr merge só com trava — Sprint 2 | alexandre | nuvem (PR #31, f86f59b) | concluida |
| [T-0045](tarefas/T-0045.md) | Revisões pendentes do engenheiro (T-0014, T-0023, T-0025) — Sprint 2 | engenheiro-software | nuvem (PR #32, 2903882) | concluida (🔴 encaminhados) |
| [T-0046](tarefas/T-0046.md) | Gestor: espelhos de eventos + 🔴/🟡 da revisão da T-0014 — Sprint 2 | modulo-gestor | nuvem (PR #33) | concluida |
| [T-0047](tarefas/T-0047.md) | Busca do Catálogo de ponta a ponta (próximo APK de demo) — Sprint 2 | modulo-catalogo (+ eng-software, banco, eng-apps, testes) | local (depois da T-0038) | concluida (busca online e offline no smoke da demo, S2a/S2b) |
| [T-0048](tarefas/T-0048.md) | Conector 1.2.1: nota faturada sem itens repetidos (🔴 da T-0023) — Sprint 2 | modulo-integracao | nuvem (PR #36, 12e45b3) | concluida |
| [T-0049](tarefas/T-0049.md) | Brechas do guardião v5 no CI — Sprint 2 | engenheiro-software | nuvem (78cce46) | concluida |
| [T-0050](tarefas/T-0050.md) | Guardião v6 — Sprint 2 | alexandre | nuvem (PR #37, governança) | concluida |
| [T-0051](tarefas/T-0051.md) | Integração: monitor básico no BKO — Sprint 2 | modulo-integracao | nuvem (PR #38, cf13f6d) | concluida |
| [T-0052](tarefas/T-0052.md) | Catálogo de ponta a ponta: rota de busca, ficha, telas do app e BKO de conteúdo — Sprint 3 | modulo-catalogo | nuvem (PR #45, 39a7e9c) | concluida (etapa 1 39a7e9c; etapa 2, aba e atalho, em de7eb65) |
| [T-0053](tarefas/T-0053.md) | Vendedor parte 1: pré-venda e envio ao ERP pelo Hub — Sprint 4 | modulo-vendedor | nuvem (PR #39, 4067742) | concluida (Vendedor parte 1; a parte da T-0061 segue no local e na T-0054) |
| [T-0054](tarefas/T-0054.md) | Vendedor parte 2: retorno do ERP, faturado no app e devolução — Sprint 5 | modulo-vendedor | nuvem (PR #44, f894246) | concluida |
| [T-0055](tarefas/T-0055.md) | Gestor: rotas e telas (painéis, ranking, aprovações, pedido em nome) — Sprint 6 | modulo-gestor | nuvem (PR #40, ad7f643) | concluida (migração 0014 no PR #46) |
| [T-0056](tarefas/T-0056.md) | Promotor: rotas das coletas e telas da Loja — Sprint 7 | modulo-promotor | nuvem (PR #41, 2bacad4) | concluida (migração 0015 no PR #49) |
| [T-0057](tarefas/T-0057.md) | Pesquisa: construtor no BKO, resposta no app e resultados — Sprint 7 | modulo-pesquisa | nuvem (PR #43, 15698e6) | concluida (migração 0016 no PR #47) |
| [T-0058](tarefas/T-0058.md) | Treinamento: rotas, jornada no app e BKO — Sprint 8 | modulo-treinamento | nuvem (PR #42, d64dd76) | concluida (migração 0017 no PR #48) |
| [T-0060](tarefas/T-0060.md) | Cadastro mínimo do cliente (RN-CORE-16/17, RN-VEN-13, RN-INT-14) — Sprint 4 | modulo-core | local (+ Vendedor na T-0053) | concluida (cadastro mínimo no Core, Hub e app; RN-VEN-13 do incompleto na T-0071; "bloqueado" no core.cadastro_resumo@1 vai com a T-0073) |
| [T-0061](tarefas/T-0061.md) | Novo pedido: árvore, UN/CX, desconto e acréscimo por item, frete, entrega — Sprint 4 | modulo-vendedor | misto (desenho e schema local; telas na T-0052/T-0053) | concluida (#75 45d8447, #65 a42c3f5, promotor_ve_pedidos na API e no pull; a versão nova das 3 abas + orçamento segue na T-0071) |
| [T-0062](tarefas/T-0062.md) | Produto: custo, preço, margem e desconto máximo (preço mínimo) — Sprint 4 | modulo-core | local (+ Vendedor) | concluida (domain produto-preco e cadastro do produto no BKO, 04e0bc6; teto do preço mínimo no novo pedido da T-0071) |
| [T-0063](tarefas/T-0063.md) | Cadastro de medidas do produto e medida no pedido — Sprint 4 | modulo-vendedor | local + nuvem | concluida (0018 c1fc58c · BKO de medidas e core.medidas@1 70b6999 · medida no pedido no #75 · Hub com medidas e2a066a · seed da demo 3b61a43) |
| [T-0067](tarefas/T-0067.md) | BKO de usuários e hierarquia — demo das 15h | modulo-core | nuvem (PR #82) | concluida (revisão sem 🔴 · mesclado em faad794 · 🟡 para depois da demo) |
| [T-0068](tarefas/T-0068.md) | BKO de metas (Metas e RV sai do "em breve") — demo das 15h | modulo-core | nuvem (PR #83) | concluida (revisão sem 🔴 · mesclado em ac4ca3b · 🟡 para depois da demo) |
| [T-0069](tarefas/T-0069.md) | Cadastros de trade no BKO — demo das 15h | modulo-promotor | nuvem (PR #81) | concluida (revisão sem 🔴 · mesclado em 4d6b443 · preço do concorrente na 0020) |
| [T-0071](tarefas/T-0071.md) | Novo pedido em 3 abas (Itens · Detalhes · Resumo) e orçamento (RN-VEN-18) — Sprint 4 | modulo-vendedor | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0072](tarefas/T-0072.md) | Novo visual do app (tokens, botões em níveis, folha, movimento) no Campo e no Gestão — Sprint 4 | designer-ux | local (base e shell) + nuvem (telas dos módulos fora da T-0071) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0073](tarefas/T-0073.md) | Tela de boas-vindas (Início) do Campo e do Gestão — RN-CORE-26 — Sprint 4 | modulo-core | local (0021, shell, Gestor) + nuvem (Core, `nuvem/T-0073-boas-vindas`, 9a9a907) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0074](tarefas/T-0074.md) | Ambiente demo/homologação na Magalu Cloud (VM, Compose, túnel novo, CI/CD, Object Storage, backup) — Sprint 9 | engenheiro-software | local + GitHub Actions | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0075](tarefas/T-0075.md) | Teste de compatibilidade do DBaaS PostgreSQL da Magalu em instância temporária — Sprint 9 | banco-dados | local × instância temporária | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0076](tarefas/T-0076.md) | Início pela referência aprovada (boas-vindas, recados, meta, orçamentos, a faturar, Sincronizar) e Cliente 360 sem Ver catálogo — Sprint 9 | modulo-core | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0077](tarefas/T-0077.md) | Pedidos: busca, período Dia/Mês/Ano, uma linha de situações; Gestão com filtro por vendedor — Sprint 9 | modulo-vendedor | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0078](tarefas/T-0078.md) | Robustez essencial: checklist de segurança e LGPD, observabilidade mínima e carga básica do sync — Sprint 9 | engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0079](tarefas/T-0079.md) | App percebe a base recriada (geracao_base) e apaga o que o servidor não tem mais, sem perder a fila — Sprint 9 | engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0080](tarefas/T-0080.md) | Positivação do mês com o Vendedor desligado: fonte nas notas do ERP — Sprint 9 | engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0081](tarefas/T-0081.md) | Farol de clientes no BKO — Sprint 9 | modulo-core | local | concluida (05/11: BKO do Farol no main 9e5e931 e ajustes até f702090; RN-CORE-28 pela licença do tenant, CSV protegido contra fórmula, 422 para mês futuro; UX e revisão final sem 🔴; testes de perfil, escopo, tenant e licença verdes no CI) |
| [T-0082](tarefas/T-0082.md) | Plano de RV no BKO — Sprint 9 | modulo-core | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0083](tarefas/T-0083.md) | Onboarding de tenant — Sprint 9 | engenheiro-software | local | concluida (05/11: 0029 no main c6a60b5, pnpm tenant:criar no 9e5e931 com a política do Core; isolamento do tenant novo 11/11 verde no CI; RN-CORE-31; revisão sem 🔴) |
| [T-0084](tarefas/T-0084.md) | Aplicação do produto (descrição 2): cadastro, busca com ano em faixa, orçamento e pedido — Sprint 9 | engenheiro-software, banco-dados, modulo-catalogo, modulo-vendedor, modulo-integracao | local (A, B) + nuvem (C `nuvem/T-0085-exportacao-bko`, D `nuvem/T-0085-lista-por-linha`) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0085](tarefas/T-0085.md) | Catálogo do cadastro: referência cruzada, oferece junto, lista por linha, busca pelo código do concorrente, exportação PDF/Excel — Sprint 9 | engenheiro-software, banco-dados, modulo-catalogo, modulo-promotor, modulo-integracao | local (A, B) + nuvem (C `nuvem/T-0085-exportacao-bko`, D `nuvem/T-0085-lista-por-linha`) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0086](tarefas/T-0086.md) | Produção na Magalu: pronta para ligar às 8h de 06/11, no ar até 12h (compose, publicar por tag + aprovação, DBaaS plano B, backup e restauração, alertas, EAS production) — Sprint 9 | engenheiro-software, banco-dados, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0087](tarefas/T-0087.md) | Portal de implantação config.macuxifdv.com.br (empresa, equipe e bases por CSV, integração automática) — Sprint 9 | engenheiro-apps, modulo-core, modulo-integracao, engenheiro-software | local (P, E) + nuvem (N1 `nuvem/T-0087-modelos-csv`, N2 `nuvem/T-0087-openapi`, N3 `nuvem/T-0087-carga-em-partes`) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0088](tarefas/T-0088.md) | SQLite no motor de sync do app (Campo e Gestão), para a busca offline com 20 mil produtos (critério 5 da T-0084) — Sprint 9 | engenheiro-software, engenheiro-apps, banco-dados, modulo-catalogo, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0089](tarefas/T-0089.md) | Novo pedido: aba Itens revisada; formas de pagamento e prazos com prazo médio; tabela escalonada; crédito do cliente em Detalhes; bug do + — Sprint 9 | engenheiro-software, banco-dados, modulo-vendedor, modulo-core, modulo-integracao, engenheiro-apps, designer-ux, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0090](tarefas/T-0090.md) | Pedidos: filtro de período num botão só (modelo A) e troca sem atraso (< 100 ms) — Sprint 9 | modulo-vendedor, designer-ux, engenheiro-apps, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0091](tarefas/T-0091.md) | Super-admin em papel de banco próprio (condição da ADR 0029, antes do 1º cliente real) — Sprint 10 | engenheiro-software, banco-dados, modulo-core, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0092](tarefas/T-0092.md) | Hub: openapi.json público, ajv/ajv-formats devDependency, hub-api.md §15 (pendências do #99) — Sprint 10 | engenheiro-software, modulo-integracao | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0093](tarefas/T-0093.md) | Portal config.: login só com e-mail e senha (8+ com letra, número e especial), sem convite e sem TOTP, com escolha de empresa — Sprint 10 | engenheiro-software, banco-dados, modulo-core, engenheiro-apps, designer-ux, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0094](tarefas/T-0094.md) | Acesso e senhas: admin cria usuários no BKO com senha inicial por e-mail, troca no 1º uso, Esqueci a senha no app, reset pelo BKO; vendedor e supervisor sem BKO e sem config — Sprint 10 | engenheiro-software, banco-dados, modulo-core, engenheiro-apps, designer-ux, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0095](tarefas/T-0095.md) | ERP: guarda de ordem nos consumidores e não reativar o que o admin desligou — Sprint 10 | banco-dados, modulo-core, modulo-catalogo, modulo-integracao | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0096](tarefas/T-0096.md) | Catálogo: faixa aberta de ano no índice local (prazo 31/12/2026) — Sprint 10 | modulo-catalogo | nuvem | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0097](tarefas/T-0097.md) | Catálogo: miniatura do produto no contrato do pull, baixada sob demanda — Sprint 10 | modulo-catalogo, engenheiro-software | nuvem | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0098](tarefas/T-0098.md) | Portal: download do Conector por link temporário de bucket privado — Sprint 10 | engenheiro-software, modulo-integracao, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0099](tarefas/T-0099.md) | Conector: aviso de ordem divergente e opt-in "nulo: limpa" por campo — Sprint 10 | modulo-integracao | nuvem | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0100](tarefas/T-0100.md) | BKO: carga por arquivo self-service e modelos CSV liberados ao admin da empresa — Sprint 10 | modulo-integracao, engenheiro-apps, designer-ux | local | cancelada (06/12/2026: carga CSV self-service substituída pelo portal enxuto — Conector + API REST) |
| [T-0101](tarefas/T-0101.md) | Vendedor: triagem de 05/11 e acabamento visual de Início, Cliente 360 e Pedidos — Sprint 10 | modulo-vendedor, modulo-core, designer-ux | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0102](tarefas/T-0102.md) | Core: etapa pendente, positivação do mês, base recriada no app, RN-CORE-12 no domain, canApprove no SDK, limpeza de sessões — Sprint 10 | modulo-core, banco-dados, engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0103](tarefas/T-0103.md) | Integração: aplicar-lote com parâmetros do tenant e aviso de marca desconhecida no monitor — Sprint 10 | modulo-integracao, modulo-catalogo | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0104](tarefas/T-0104.md) | Kit: Tabs, Progress e ButtonLink; cartões das bases do portal com a última carga — Sprint 10 | designer-ux, modulo-integracao, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0105](tarefas/T-0105.md) | Plataforma e CI: lint hora-fixa como erro (16/11), zod ≥ 4.6.6, job de desempenho, relógio deslocado, CI sem superusuário, feriados, gh no PATH do guardião — Sprint 10 | engenheiro-software, banco-dados | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0106](tarefas/T-0106.md) | Treinamento: 🟡 da revisão final e tabela de lançamento de XP — Sprint 10 | modulo-treinamento, banco-dados | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0107](tarefas/T-0107.md) | Carga com 20 mil SKUs e onboarding de tenant (antes do piloto real) — Sprint 10 | testes, engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0108](tarefas/T-0108.md) | Kit do TI do cliente: coleção Postman/Insomnia e exemplos em Node, C# e Python — Sprint 10 | modulo-integracao | nuvem | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0109](tarefas/T-0109.md) | Nome e versão dos builds (Campo-Demo-vX.Y.Z / Gestao-Demo-vX.Y.Z) — Sprint 10 | engenheiro-apps | nuvem | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0110](tarefas/T-0110.md) | Backlog antigo (Sprints 0 a 2): conferir o que já foi feito e executar o resto — Sprint 10 | gerente-projetos, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0111](tarefas/T-0111.md) | Perfis de acesso no BKO e motor de permissões por perfil (entra com a T-0094) — Sprint 10 | engenheiro-software, banco-dados, modulo-core, designer-ux, engenheiro-apps, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0112](tarefas/T-0112.md) | Multiperfil: usuário com um ou mais perfis (RN-CORE-01) — Sprint 10 | banco-dados, modulo-core, engenheiro-software | local | cancelada (06/12/2026: multiperfil superado pelo modelo de perfil único por operador/usuário) |
| [T-0113](tarefas/T-0113.md) | Cadastro de marcas no Catálogo (ADR que substitui a 0027) — Sprint 10 | engenheiro-software, banco-dados, modulo-catalogo, modulo-promotor | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0114](tarefas/T-0114.md) | Cancelamento do pedido devolvido ao ERP (para ERPs que aceitam) — Sprint 10 | modulo-vendedor, modulo-integracao, engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0115](tarefas/T-0115.md) | Campo "canal" no cliente do Core (público-alvo da Pesquisa) — Sprint 10 | banco-dados, modulo-core, modulo-pesquisa, modulo-integracao | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0116](tarefas/T-0116.md) | Conector v2: atualização automática — Sprint 10 | modulo-integracao, engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0117](tarefas/T-0117.md) | BKO: refresh em cookie httpOnly (+ CSRF), no lugar do localStorage — antes de ligar a produção — Sprint 10 | engenheiro-software, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0118](tarefas/T-0118.md) | API: pool de conexões trava com pushes de pedido simultâneos (D-T0107a) — Sprint 10 | engenheiro-software, modulo-vendedor, modulo-core | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0119](tarefas/T-0119.md) | Catálogo: busca da API com 20 mil produtos em ~5 s (p95 15–20 s), meta 300 ms (D-T0107b) — Sprint 10 | modulo-catalogo, banco-dados, engenheiro-software | local | concluida (06/12/2026: migração 0136 #1194 + otimização catálogo #1197; p95 = 168 ms < 300 ms com 20 mil SKUs) |
| [T-0120](tarefas/T-0120.md) | Onboarding: de-para da condição de pagamento no BKO e vínculo cliente → tabela de preço vindo do ERP — Sprint 10 | modulo-integracao, modulo-vendedor, modulo-catalogo, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0121](tarefas/T-0121.md) | Plataforma: push do Expo fora da transação do consumidor, poda local e variacaoEscopo no sync (N2, N3 da T-0110) — Sprint 10 | engenheiro-software, modulo-core, modulo-catalogo | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0122](tarefas/T-0122.md) | Pequenos itens da conferência T-0110 (N4, N5, N7, N8) e job de CI da carga — Sprint 10 | banco-dados, engenheiro-software, modulo-core, modulo-integracao | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0123](tarefas/T-0123.md) | Frente A — novo agente corretor-redundancias (definição, donos, CLI e guardião) — Sprint 10 | engenheiro-software, gerente-projetos | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0124](tarefas/T-0124.md) | Frente B — 1ª auditoria do corretor-redundancias: Início do app Campo (vendedor), RD-0001..0011 — Sprint 10 | corretor-redundancias, modulo-core, modulo-vendedor | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0125](tarefas/T-0125.md) | Frente C — decisões de produto de 08/11 nos docs 02 e 03 (RN-CORE-36, RN-VEN-38, RN-VEN-16, RN-VEN-30, RF-VEN-11) — Sprint 10 | gerente-projetos | local | concluída (08/11 11h: docs 02 e 03) |
| [T-0126](tarefas/T-0126.md) | Frente C — padrão de pendências de preenchimento em docs/design (vale para o app inteiro) — Sprint 10 | designer-ux | local | concluída (08/11 11h40: spec em docs/design/formulario-pendencias.md e 3 componentes no kit, R-20261108-113954) |
| [T-0127](tarefas/T-0127.md) | Frente D — bug: pendência fora do Resumo e botão "Corrigir frete" no Novo pedido — Sprint 10 | modulo-vendedor, designer-ux, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0128](tarefas/T-0128.md) | Frente E — bug: sair do Novo pedido sem salvar apaga o pedido (RN-VEN-38) — Sprint 10 | modulo-vendedor, engenheiro-apps, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0129](tarefas/T-0129.md) | Frente F — bug: forma de pagamento volta sozinha para Pix / À vista (cliente inadimplente) — Sprint 10 | modulo-vendedor, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0130](tarefas/T-0130.md) | Frente G — bug: Salvar fica processando com a tela do pedido aberta (fila em segundo plano) — Sprint 10 | modulo-vendedor, modulo-core, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0131](tarefas/T-0131.md) | Novo pedido v2 — tarefa-mãe (manhã D, E, F, G + tarde H a M) — Sprint 10 | modulo-vendedor, designer-ux, engenheiro-apps, modulo-core, testes, engenheiro-software | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0132](tarefas/T-0132.md) | Frente H — docs 02 e 03 do Novo pedido v2 (RF-VEN-11 em 4 abas, RF-VEN-05 detalhe, RN-VEN-18 preço congelado e validade, RN-VEN-30 tags, RN-VEN-38 rótulos) — Sprint 10 | gerente-projetos | local | concluída (08/11 13h20: docs 02 e 03) |
| [T-0133](tarefas/T-0133.md) | Frente H — padrão em docs/design: abas do pedido, desconto compacto (componente único em packages/ui), detalhe do pedido e tags de histórico — Sprint 10 | designer-ux | local | concluída (08/11 14h35: docs/design/pedido-v2.md e kit — DescontoCompacto, HistoricoEmTags, RodapeAcoes; R-20261108-143253) |
| [T-0134](tarefas/T-0134.md) | Frente I — bug: editar orçamento reprecifica os itens (preço congelado, RN-VEN-18) — Sprint 10 | modulo-vendedor, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0135](tarefas/T-0135.md) | Frente J — bug: validade do orçamento diferente na mesma tela (15/11 × 16/11) — Sprint 10 | modulo-vendedor, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0136](tarefas/T-0136.md) | Frente K — Novo pedido em 4 abas: Venda · Itens (n) · Entrega · Resumo — Sprint 10 | modulo-vendedor, designer-ux, engenheiro-apps | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0137](tarefas/T-0137.md) | Frente L — Resumo completo, 4 botões e desconto compacto (absorve a D) — Sprint 10 | modulo-vendedor, designer-ux | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0138](tarefas/T-0138.md) | Frente M — detalhe do orçamento/pedido e histórico em tags (Campo, Gestão e BKO) — Sprint 10 | modulo-vendedor, designer-ux, modulo-gestor | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0139](tarefas/T-0139.md) | Recados online: repositório próprio, junções no PC, sincronização a cada 2 min, formulário de issue e Telegram — Sprint 10 | engenheiro-software, gerente-projetos, testes | local | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0187](tarefas/T-0187.md) | Supervisor em campo no app Gestão: rota com check-in/checkout, rastreamento interno, ficha com Check-in, Pesquisa e Novo pedido em nome do vendedor | gerente-projetos | nuvem (S1 a S7 da v1.0.16) | concluida (v1.0.16) |
| [T-0188](tarefas/T-0188.md) | Troca de prazo mantém o preço final: tabela muda e o desconto do item é refeito (RN-VEN-44 nova) | modulo-vendedor | nuvem (v1.0.17) | concluida (v1.0.17) |
| [T-0189](tarefas/T-0189.md) | Início do BKO: Precisa de você, Hoje e Equipe no mês por perfil, escopo e licença (RN-CORE-64/65/66) | modulo-core, engenheiro-apps, designer-ux, design-de-marca, testes, corretor-redundancias | nuvem (v1.0.19) | concluida (v1.0.19; pendências no "Em aberto") |
| [T-0190](tarefas/T-0190.md) | Download dos APKs (Campo e Gestão) por link temporário gerado pelo BKO, como o do Conector (R-20261120-194335 e R-20261120-200027, item 5) | engenheiro-software, modulo-core, engenheiro-apps, testes | nuvem (v1.0.19 e v1.0.20) | concluida no código; a 1ª publicação pelo apk-publicar no "Em aberto" |
| [T-0191](tarefas/T-0191.md) | BKO → Rotas: criar a rota do vendedor por proximidade a partir do endereço base (R1 a R3) e o botão Gerar coordenada pelo OpenStreetMap (R5); RN-CORE-75 a 77 | gerente-projetos, engenheiro-software, banco-dados, modulo-core, designer-ux, design-de-marca, testes, corretor-redundancias | nuvem (v1.0.19) | concluida (v1.0.19) |
| [T-0192](tarefas/T-0192.md) | Catálogo do Campo: sem puxar para atualizar e mais rápido (melhorias A a F; RN-CAT-21) | modulo-catalogo, designer-ux, banco-dados, testes, corretor-redundancias, design-de-marca, gerente-projetos | nuvem (v1.0.20) | concluida (v1.0.20) |
| [T-0193](tarefas/T-0193.md) | Filtro de veículo no Catálogo e no Novo pedido (etapa 6; RN-CAT-22) | engenheiro-software, designer-ux, modulo-catalogo, modulo-vendedor, testes, corretor-redundancias, design-de-marca | nuvem (v1.0.21); teste estável em `nuvem/v1043-modulo-catalogo-rn-cat-22` @ bde0d1dd | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0200](tarefas/T-0200.md) | Fotos do cliente: no app só a última; no BKO até 3 por item, e a 4ª exclui a mais antiga (simulação d5fa1e56 aprovada) | gerente-projetos | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0201](tarefas/T-0201.md) | Jornada do usuário em PDF com as telas atuais | designer-ux | — | cancelada (R-20261128-060854-alexandre; baixa consolidada em 06/12/2026) |
| [T-0202](tarefas/T-0202.md) | BKO e Config no padrão de 27/11 (MENOS É MAIS, botões, tabelas, Config v4 do ERP, admin só com as Integrações em leitura): a simulação, b governança, c e d telas | designer-ux, engenheiro-apps, design-de-marca, corretor-redundancias | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0203](tarefas/T-0203.md) | CNPJ no cadastro de cliente | modulo-core | — | concluída no main em 30/11 (#893 a #896; v1.0.44) |
| [T-0204](tarefas/T-0204.md) | Rodapé legal na tela de entrar (Campo, Gestão, BKO e config.) | designer-ux, engenheiro-apps, design-de-marca | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0205](tarefas/T-0205.md) | Galeria de fotos do produto | modulo-catalogo, banco-dados | — | concluida (v1.0.45–v1.0.62; apenas RF-CAT-08 Wi-Fi no backlog conforme docs/backlog.md) |
| [T-0214](tarefas/T-0214.md) | Menu Empresa/Parâmetros/Acesso e hierarquia de usuários (padrão do ERP); reserva ADR 0081 e migrações 0115 e 0116 (renumeradas em 30/11 ~18h30; a 0117 ficou com a T-0217 na integração da v1.0.45) | engenheiro-software, banco-dados, modulo-core, modulo-integracao, engenheiro-apps, designer-ux, testes, corretor-redundancias, design-de-marca | nuvem `nuvem/T-0214-*` | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0217](tarefas/T-0217.md) | Sino de notificações no BKO (lançamentos, versões, avisos); componente reaproveitável pelo ERP; reserva ADR 0084, migração 0117 (era 0115; renumerada na integração da v1.0.45, porque 0115 e 0116 são da T-0214) e RN-CORE-93 a 96 | engenheiro-software, banco-dados, modulo-core, designer-ux, engenheiro-apps, testes, corretor-redundancias, design-de-marca | nuvem `nuvem/T-0217-*` | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0222](tarefas/T-0222.md) | Sino: notificações num balão ancorado no sino, também no celular (sai a folha) | designer-ux, design-de-marca, corretor-redundancias | nuvem `nuvem/T-0222-*` | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0223](tarefas/T-0223.md) | Ordem alfabética sempre: menu, seletores, tabelas e listas do app (pedidos pela data) | designer-ux, engenheiro-apps, engenheiro-software, modulo-vendedor, testes, corretor-redundancias | nuvem `nuvem/T-0223-*` | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0206](tarefas/T-0206.md) | Filial do vendedor na carga | modulo-integracao, modulo-core | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0207](tarefas/T-0207.md) | Defeito 1 de Vendas do mês: apuração pelo ciclo de status e base das vendas (RN-CORE-21) | modulo-gestor, modulo-core | `nuvem/v1036-modulo-gestor-apuracao` @ ddfeaaef e `nuvem/v1036-modulo-core-base-vendas` @ 1d6e617a | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0208](tarefas/T-0208.md) | ST e IPI vindos do ERP no pedido e no PDF, sem cálculo no FDV (ADR 0077) | engenheiro-software, modulo-vendedor, modulo-integracao, banco-dados | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0209](tarefas/T-0209.md) | Login só com e-mail e senha (1 usuário = 1 empresa), nenhuma tela pede a empresa, avisos sem prefixo (ADR 0078) | engenheiro-software, banco-dados, modulo-core, modulo-integracao, engenheiro-apps, designer-ux | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0211](tarefas/T-0211.md) | BKO e portal config. saem após 1 h sem uso (máx. 12 h no BKO e 8 h no portal); apps não mudam | engenheiro-software, modulo-core, engenheiro-apps, testes | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0212](tarefas/T-0212.md) | "Copiar chave" nas chaves de API do portal config., chave guardada criptografada, senha de novo e auditoria | engenheiro-software, banco-dados, modulo-integracao, engenheiro-apps | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0221](tarefas/T-0221.md) | Macuxi Campo e Macuxi Gestão na Play Store (PS1, 30/11 ~18h00): AAB assinado no Actions, canal loja no portão de atualização, exclusão de conta pelo usuário (app + web), ficha da loja e passo a passo do Play Console | engenheiro-software, banco-dados, modulo-core, engenheiro-apps, designer-ux, design-de-marca, testes, corretor-redundancias | nuvem (sessão T-0221): `docs/loja/`, `docs/desenho/T-0221.md`, `docs/decisoes/0088-*`, `.github/workflows/android-build.yml`, `scripts/ci/android-build.mjs`; ADR 0088; migrações 0119–0121 | backlog (5 PRs finais da Play Store — /excluir-conta e .aab no android-build.yml — aguardam CNPJ/D-U-N-S e conta Google Play organização; ver docs/backlog.md) |
| [T-0213](tarefas/T-0213.md) | Padrão de tela de cadastro (ERP e FDV): lista, Editar + Ações ▾, + Novo no rodapé fixo, formulário em abas (A1 a, A2 a, A3 a de 30/11) | designer-ux, design-de-marca, corretor-redundancias, engenheiro-apps, modulo-* | — | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0215](tarefas/T-0215.md) | Visualizar log no menu Ações (portal config. e monitor do BKO): uma tabela só, histórico de lotes e Ver erros dentro | modulo-integracao, engenheiro-apps, designer-ux, design-de-marca, corretor-redundancias, testes | `nuvem/T-0215-*` | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0219](tarefas/T-0219.md) | Link fixo e permanente do APK do Campo e do Gestão, igual para todos os clientes (302 para URL assinada curta, bucket privado); página Apps com Copiar e QR; sem gerar link no portal (AP1 e AP2, 30/11 17h50) | engenheiro-software, modulo-core, engenheiro-apps, testes, corretor-redundancias, designer-ux, design-de-marca | nuvem (sessão T-0219): `docs/desenho/T-0219.md`, `docs/decisoes/0086-*`, `modules/core/{domain,api,web}` (apps), `apps/web/components/portal/` (resto do gerar link); reserva ADR 0086 | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0220](tarefas/T-0220.md) | Páginas públicas de Termos de uso e Política de privacidade (FDV e ERP; espelho T-0154 no ERP) | gerente-projetos, engenheiro-apps, engenheiro-software, designer-ux, design-de-marca, corretor-redundancias | `nuvem/T-0220-gerente-projetos-legal-textos` (docs/legal/) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0224](tarefas/T-0224.md) | Paridade com o ERP (30/11 à noite): colunas separadas nas listas, integração por coluna, data no celular, portal com o menu do BKO e lista de pedidos | engenheiro-software, designer-ux, engenheiro-apps, modulo-core, modulo-catalogo, modulo-vendedor, modulo-promotor, modulo-treinamento, modulo-integracao, testes, corretor-redundancias, design-de-marca | nuvem `nuvem/T-0224-*` | concluida (06/12/2026: paridade BKO concluída inclusive Item 9 — 18 colunas em Pedidos, #1195) |
| [T-0227](tarefas/T-0227.md) | FDV-REST (ADR 0089 · alinhamento 1:1 com ADR 0027 r2 do Macuxi ERP): 2 modos por empresa (`API REST do Macuxi FDV` vs. `Conectar ao Macuxi ERP`), 17 recursos REST (`/integracao/v1` + alias `/v1` com `/v1/catalogo-nos`), trava anti-duplicidade `409`, Regra de Paridade e entrega em 6 fases | gerente-projetos, engenheiro-software, banco-dados, modulo-integracao, designer-ux, design-de-marca, engenheiro-apps, corretor-redundancias, testes | nuvem `nuvem/fdv-rest-f1a-docs` (Fase 1A) · reserva ADR 0089 e migrações `0123`/`0124` | em_andamento (`FDV-REST aprovado` em 04/12/2026 07h08 Manaus; Fase 1A em PR) |
| T-0228 | Barra de ações nunca abaixo do rodapé azul escuro + versão real/atualizada no rodapé | designer-ux, modulo-core, modulo-integracao, engenheiro-apps, engenheiro-software | nuvem (#1059, #1060, #1061, #1062, #1065) | concluida (04/12/2026: `8efecd21`, `9cb2cb6d`, `e35bcead`, `9580fa63`, `f8790b63`) |
| T-0229 | Empresa acima do menu lateral + caixa/dropdown de perfil padronizado (ERP) + tela `Meu perfil` (`/perfil`) aprovada (foto, zero redundâncias, e-mail folgado, `Filiais vinculadas`) | modulo-core, engenheiro-apps | nuvem (#1060, #1062, #1064) | concluida (04/12/2026: `9cb2cb6d`, `9580fa63`, `eaad8d15`) |
| T-0230 | Trilha (`Empresa › Licenças`, etc.) removida da barra superior azul escura e exibida no topo do conteúdo (`TrilhaBko`, fundo Pérola) | engenheiro-apps | nuvem (#1062) | concluida (04/12/2026: `9580fa63`) |
| T-0231 | Paridade 100% de cores, fontes, pesos e contraste de botões (FDV = ERP; texto branco `#FFFFFF` sobre `#1E3350`) | designer-ux, modulo-integracao, engenheiro-apps | nuvem (#1059, #1061, #1062) | concluida (04/12/2026: `8efecd21`, `e35bcead`, `9580fa63`) |
| T-0232 | Tabelas e cartões responsivos em todo o FDV (`Monitor de sincronização`, modal `Nova chave de API`, overflow 1366 px em `Integração`, `Licenças` e demais tabelas `table-auto`) | designer-ux, modulo-core, modulo-integracao, engenheiro-apps | nuvem (#1059, #1060, #1061, #1062) | concluida (04/12/2026: `8efecd21`, `9cb2cb6d`, `e35bcead`, `9580fa63`) |
| T-0233 | Botão único `Ações ▾` obrigatório em 100% das tabelas do BKO e `/plataforma` (mesmo com 1 ação) | designer-ux, modulo-core, engenheiro-apps | nuvem (#1059, #1060, #1062) | concluida (04/12/2026: `8efecd21`, `9cb2cb6d`, `9580fa63`) |
| T-0234 | Paridade 100% do `/config` do superadmin na casca padrão BKO/ERP (`MolduraPlataforma`, menu alfabético, trilha no topo, `RodapeFixo` e telas do portal) | engenheiro-apps | nuvem (#1067) | concluida (04/12/2026: `ccf0ceed`) |
| T-0240 | Paridade de contratos `clientes`/`produtos` + `credito_disponivel_cents` e `credito_devolucao_cents` (NCC separado) no banco, Core e cálculo `RN-VEN-12` (zero PII em logs) | banco-dados, modulo-integracao, modulo-core, modulo-vendedor | nuvem (#1138, #1142, #1144, #1145) | concluida (05/12/2026: `2a5c6b91`, `fe514260`, `a70ed9e9`, `032ffbe4`) |
| T-0241 | Compressão HTTP `gzip`/`br` ponta a ponta em `/integracao/v1/*` com trava anti-zip-bomb estrita de 8 MiB pós-descompressão (`413`), Conector e Modo 2 | engenheiro-software, modulo-integracao | nuvem (#1139, #1142) | concluida (05/12/2026: `fae59d2d`, `fe514260`) |
| T-0242 | Retorno de pedido com estágios operacionais (`posicao_operacional`), `criticas` estruturadas e `itens_cortados` retrocompatível (backend, contrato e UI no BKO Web + App Campo fiéis à simulação aprovada) | banco-dados, modulo-integracao, modulo-vendedor | nuvem (#1138, #1142, #1145, #1164) | concluida (06/12/2026: `2a5c6b91`, `fe514260`, `032ffbe4`, `9f5fcad3`) |
| T-0243 | Guia "Integração Mínima (Dia 1)" no OpenAPI 3.1 (`x-macuxi-obrigatorio-mvp: true/false`, `x-macuxi-integracao-minima-dia-1`) e no Guia da API em PDF | modulo-integracao | nuvem (#1142) | concluida (05/12/2026: `fe514260`) |
| T-0244 | `nota_itens` no Hub `/integracao/v1` + `core.nota_fiscal_item` (0131, RLS) + tela Cliente 360 › Notas fiscais e itens (filtro `90 dias \| 180 dias \| Todas`, NCC separado, `Repetir itens no pedido (N)`, Promotor 403/oculto) | banco-dados, modulo-integracao, modulo-core, modulo-vendedor | nuvem (#1152, #1153, #1155, #1164) | concluida (06/12/2026: `3ef5b6f0`, `a1b17af6`, `255272e4`, `9f5fcad3`) |
| T-0245 | `similares[]` + previsão de chegada no estoque (`catalogo.produto_similar`, `previsao_chegada_em`/`oc_numero`/`oc_quantidade_escala4`), Hub/Catálogo/Sync e troca rápida `Trocar por similar` no pedido (BKO + App Campo) | banco-dados, modulo-integracao, modulo-catalogo, modulo-vendedor | nuvem (#1152, #1153, #1158, #1164) | concluida (06/12/2026: `3ef5b6f0`, `a1b17af6`, `6a141b2a`, `9f5fcad3`) |
| T-0246 | Impostos por fora (`ICMS-ST`, `IPI`, `SUFRAMA`) offline-first (`RN-VEN-49`, centavos/bps) + `POST /integracao/v1/pedidos/simular-impostos` e `POST /v1/vendedor/pedidos/simular-impostos` (Promotor 403) + card no Detalhe e Montagem | banco-dados, modulo-integracao, modulo-vendedor | nuvem (#1152, #1153, #1164) | concluida (06/12/2026: `3ef5b6f0`, `a1b17af6`, `9f5fcad3`) |
| T-0247 | Regras por filial (`minimo_cif_cents`, `minimo_faturamento_cents`, `modalidade_frete_padrao`) + gatilho `Frete CIF grátis` (`RN-VEN-50`, texto limpo, zero badge verde) no Detalhe e Montagem do Pedido | banco-dados, modulo-integracao, modulo-core, modulo-vendedor | nuvem (#1152, #1153, #1155, #1164) | concluida (06/12/2026: `3ef5b6f0`, `a1b17af6`, `255272e4`, `9f5fcad3`) |
| T-0248 | ADR 0093: Verba Flex + Comissão por faixa de desconto (distribuição, centavos/bps, offline-first no Campo e alçada) | engenheiro-software | nuvem (#1148) | concluida (05/12/2026: `ba1a6ab6`) |
| [T-0194](tarefas/T-0194.md) | Portal config. enxuto: Integração via Conector \| via API, aba Empresa, fim do CSV e da Equipe, guia da API em PDF | engenheiro-apps, modulo-integracao, engenheiro-software, designer-ux, testes, corretor-redundancias, design-de-marca | nuvem (v1.0.22) | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0218](tarefas/T-0218.md) | Página oficial "Apps Macuxi" no BKO: destaque, o que mudou, versões anteriores e download do Campo e do Gestão; sai o "Gerar link" do portal; atalho no Início (SIM-DOWNLOAD) | engenheiro-software, modulo-core, engenheiro-apps, designer-ux, design-de-marca, testes, corretor-redundancias | nuvem (sessão T-0218): `modules/core/{contracts,api,web}` (apps e início), `apps/web/components/portal/{cartao-apps*,aba-empresa.tsx}`, `docs/desenho/T-0218.md`, `packages/ui` (QrCodigo), `packages/platform-sdk/src/pacotes.ts`; reserva ADR 0085 | concluida (baixa consolidada em 06/12/2026 até v1.0.62) |
| [T-0070](tarefas/T-0070.md) | Pendências locais antes da demo das 15h (seed, espelhos, Hub, revisão do Treinamento, testes) | gerente-projetos | local | concluida (demo das 15h no ar em ca61571 · APKs do ac4ca3b · demo-no-ar 41 OK) |
| [T-0066](tarefas/T-0066.md) | Consumidores dos eventos da Integração nos módulos donos (ciclo ERP → Macuxi) — Sprint 2 | modulo-core | local | concluida (consumidor de nota 96a567f; 🟡 da guarda de ordem no backlog, antes do 1º tenant real) |
| [T-0065](tarefas/T-0065.md) | Apuração da meta pelo tipo e atualização automática de 3–5 min — Sprint 4 | modulo-core | local + nuvem | concluida no escopo da demo (apuração por tipo, push, Sincronizar, banco de testes 5434); falta o passo pnpm timers no CI (ci.yml de governança, aguarda autorização) |
| [T-0064](tarefas/T-0064.md) | Correções do teste de campo 02/11 tarde (PDFs, vendedor, área segura, Gestão, puxar para atualizar) — vaga de correção | modulo-vendedor | local (Vendedor e Gestor esperam o merge do #44/#40) | concluida (PDFs 091da4b; acabamento #58–#61; itens do Vendedor no main) |
| [T-0059](tarefas/T-0059.md) | Teste de campo 02/11: sincronização e detalhe do pedido no BKO — Sprint 4 | engenheiro-apps | local | concluida (Sincronizar, motor que retoma, detalhe do BKO; no APK de 03/11) |
| [T-0009](tarefas/T-0009.md) | Integração: domínio e contratos do Hub | modulo-integracao | nuvem → local (merge e20f6ac) | concluida (cancelado do ERP ✅ · revisão sem 🔴 · OrderStatus depois do merge da T-0007) |
| [T-0010](tarefas/T-0010.md) | Promotor: domínio de trade marketing (sem banco, sem telas) | modulo-promotor | local (1ª entrega veio da nuvem, merge 3352d2e) | concluida (155 testes · revisão sem 🔴 · decisões do Alexandre aplicadas) |
| [T-0161](tarefas/T-0161.md) | Operadores da plataforma pelo próprio painel (`/config/usuarios`, paridade com `/plataforma/acesso` do ERP) | banco-dados, engenheiro-software, engenheiro-apps | nuvem (#1194, #1196, #1198) | concluida (06/12/2026: migração 0137 #1194 + SDK/API #1196 + Web /config/usuarios #1198) |
| [T-0164](tarefas/T-0164.md) | Portal: Excel nativo (.xlsx) na carga | gerente-projetos | — | cancelada (06/12/2026: Excel nativo .xlsx substituído pela integração via Conector / API REST) |
| [T-0254](tarefas/T-0254.md) | Destaque global de campos obrigatórios (`#FFF8EB`/`#A47838` + `*` `#A8261B`) e unificação `Plataforma › E-mail` (`/config/email`, aba `Servidor SMTP`, redirect `/config/smtp`) — Paridade 1:1 com ERP `T-0242` | design-de-marca, designer-ux, engenheiro-apps | nuvem (`#1385`, `#1386`, `#1387`) | concluida (11/12/2026 12h01 Manaus: `#1385` `9b639ef1`, `#1386` `fa6686e0`, `#1387` `f529f3a5`, 4/4 pareceres `LIBERADO` no SHA `3481f297`) |
| [T-0255](tarefas/T-0255.md) | Padronização global de `external_id` para chaves naturais limpas nos guias e docs — Paridade 1:1 com ERP `T-0243` e Simulador `#28` | modulo-integracao, gerente-projetos | nuvem (`#1389`) | concluida (11/12/2026 12h28 Manaus: `#1389` `b0066b62`, `guia-api-hub.pdf` 62 págs + `guia-conector-pdf.ts` + `06-integracao-erp.md`; `corretor-redundancias` + `engenheiro-software` `LIBERADO`) |
| [T-0256](tarefas/T-0256.md) | Fim de login em Desktop compartilhado no Codex — executor Node puro `scripts/ci/guardiao-exec.mjs` + regra expressa em `AGENTS.md`/`CLAUDE.md`/doc 07 — Paridade 1:1 com ERP `T-0244` | engenheiro-software, gerente-projetos | nuvem (`#1392`) | concluida (11/12/2026 13h58 Manaus: `#1392` `c6c34a00` `guardiao-exec.mjs` 5/5 testes verdes + docs sincronizados; `corretor-redundancias` `LIBERADO` 0 achados) |

## Próximas sprints
Ver `docs/produto/05-roadmap.md`.
