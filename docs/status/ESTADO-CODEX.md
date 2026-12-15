# Estado para continuar no Codex (gerente de projetos)

Atualizado em **15/12/2026 14h07 (Manaus, UTC−4)**.

## Thathyany e catálogo

O servidor do FDV `v1.0.90` entrou em produção em 15/12/2026 às 13h42 de Manaus. A migração `0148` foi aplicada. Às 14h01, os dois aplicativos foram liberados na mesma versão. Os endereços `api` e `fdv` responderam HTTP 200 sem alertas nem eventos pendentes na fila.

A busca, a sincronização e os PDFs passaram a tratar referências com e sem marca. A pesquisa considera a aplicação, o veículo e o ano. O orçamento com IA reconhece referências compostas sem interpretar ano ou quantidade como código de peça. O ERP `v0.3.89` informa no contrato público até 32 referências por produto e 20.000 caracteres de aplicação. Os limites menores da empresa continuam valendo. O simulador Thathyany v1.0.26 consultou esse contrato em produção. A carga local usou 56.492 registros de demonstração.

Os arquivos públicos do Campo e do Gestão têm código de versão `1000090`, assinaturas v2 e v3 e o mesmo certificado da versão anterior de cada aplicativo. O SHA-256 de cada arquivo confere com o da compilação e o da publicação. A conferência do Campo incluiu o download completo em 19 partes. Esta entrega não teve teste em aparelho.

Os PRs #1528 a #1530 e #1535 a #1538 compõem a entrega no commit `85338aba82087461aeb55bb9ddac55eefbab7e9f`. Os originais #1531 a #1534 foram preservados. A issue #1539 registra a aprovação. Preparo #49597343313, aprovação #49604961053 e publicação #49605171270. Recados `R-20261215-124207-gerente-projetos` e `R-20261215-140631-gerente-projetos`.

O preparo passou na segunda tentativa após um conflito de bloqueios no PostgreSQL de teste. Depois da publicação, o PR #1540 (`d4c78cac`) isolou os dois testes que excluem empresas em bancos descartáveis. Os aplicativos e o servidor mantêm o código publicado.

## Histórico das entregas anteriores

As versões e pendências nos registros abaixo correspondem à data de cada entrega.

<a id="orcamento-com-ia"></a>
## Orçamento com IA

O vendedor escolhe cliente e condições comerciais em **Pedidos → Gerar orçamento com IA**. Pode descrever o veículo e as peças ou colar os códigos, um por linha. Ao revisar, confirma os itens e resolve o que ficou em aberto. A geração depende de conexão. O pedido manual continua disponível offline nos aplicativos.

| Entrega integrada | PR | Commit no `main` |
| --- | --- | --- |
| Catálogo e aplicação | #1519 | `86c82c2e` |
| Regressões de busca e de cópia de pedido | #1521 | `c7ae5412` |
| Revisão em Campo, Gestão e painel web | #1520 | `102591f4` |
| Validação da solicitação, preços, cotas e contrato da API | #1522 | `4d3d7fa6` |

### Como conferir com dados fictícios

Use um cliente da carteira, com filial e tabela ativas. Informe “Monte um orçamento para Gol G6 1.6 2015, 2 amortecedores dianteiros, 1 jogo de pastilhas, 2 discos de freio e 4 velas”. Na base de teste, as três primeiras linhas custam R$ 440,00, R$ 95,00 e R$ 290,00.

- Com um único modelo de vela compatível, quatro unidades de `VE1004` a R$ 30,00 levam a **R$ 945,00**. Para conferir o mesmo total por códigos, envie `2x CB3401` (referência cruzada), `ERP/009` (código ERP), `7891234567895 x 2` (EAN) e `4x VE1004` (SKU), cada um em uma linha, sem as explicações entre parênteses.
- Com dois modelos de vela compatíveis, a prévia mantém **R$ 825,00** e mostra as opções. Em **Ajustar**, acrescente “código VE1005” às quatro velas e gere outra prévia. A R$ 35,00 por unidade, o total passa a **R$ 965,00**.
- Uma combinação de ano e motor encontrada em aplicações distintas não confirma uma peça. Uma filial divergente impede a consulta dos preços e do saldo.

### Alcance da validação

A suíte geral local teve 3.028 testes aprovados, 22 pulados e 9 pendentes. Houve testes com PostgreSQL 16.15 e ensaio adicional em memória com até 20.701 produtos fictícios. O provedor de IA foi simulado. A revisão visual incluiu o painel web e os componentes reais do Campo e do Gestão em React Native Web. A confirmação em aparelho físico está fora dessa evidência. A publicação deve ser conferida no fluxo oficial da versão.

## Issue `#1478` — Compactação de ações nos apps Campo e Gestão (`8/8` PRs no `main`, sem deploy ainda)

- **Conclusão no `main` (`c9da4700`) sob autorização do Alexandre (`R-20261215-012337-gerente-projetos`):** todos os 8 PRs de código/testes validados 100% localmente (Regra Fixa 16), aprovados por 4 revisores independentes (`revisor-codigo`, `corretor-redundancias`, `designer-ux` e `design-de-marca` `LIBERADO`, 0 achados) e mesclados por squash via Guardião (`guardiao-exec.mjs`) com CI verde na primeira tentativa:
  - **`#1510`** (`32109c06`, `designer-ux`): prop opcional `abaixo` na superfície clara de `CabecalhoTela` (`packages/ui/src/mobile/ui.tsx`, 966/966 testes).
  - **`#1511`** (`d631e947`, `testes`): alinhamento de `tests/modulos/pedidos-busca-t0077.test.ts` à busca fixa no cabeçalho sem etiqueta duplicada (58/58 testes).
  - **`#1512`** (`097e7f0d`, `modulo-gestor`): `Ranking` no cabeçalho de Equipe e `Dispensar` inline em Alertas com empilhamento em fonte grande/tela estreita e alvo `48 dp` offline.
  - **`#1513`** (`dae2fdad`, `modulo-treinamento`): `Começar`/`Continuar` inline no cartão da trilha com fallback para `320 dp` e fonte `2x` (442/442 testes).
  - **`#1514`** (`76373711`, `modulo-pesquisa`): `Responder` inline na ficha do cliente com rótulo acessível por pesquisa (510/510 testes).
  - **`#1515`** (`88be0d24`, `engenheiro-apps`): remoção do vão artificial acima de `Licenciado para` na tela Mais (1021/1021 testes).
  - **`#1516`** (`08758798`, `modulo-core`): busca, filtro e `+ Novo cliente` unificados na faixa clara de Clientes (35/35 testes).
  - **`#1517`** (`c9da4700`, `modulo-vendedor`): busca, filtro, `+ Novo pedido` + `Gerar orçamento com IA` em Pedidos (sem zona morta no `OrderRow`, `RN-PRO-01` preservada) e menu contextual compacto no Detalhe (2186/2186 testes).
- **Produção e governança preservadas:** produção na VM `macuxi` e APKs oficiais continuam intactos em **`v1.0.88`**; nenhuma liberação (`v1.0.89`), publicação ou execução paga no Device Farm foi disparada. Issue `#1478` permanece aberta apenas para a conferência visual futura na próxima versão quando autorizada.

## Macuxi FDV `v1.0.88` + APKs Campo e Gestão `v1.0.88` — EM PRODUÇÃO na VM `macuxi`

- **Publicação concluída em 14/12/2026 às 20h45 (Manaus)** sob a autorização nominal do Alexandre (`R-20261214-160502-gerente-projetos`), após conclusão integral do Macuxi ERP `v0.3.88` (ADR 0003).
- **Auditoria física Android (100%):** `43/43` lotes Device Farm (`86` sessões físicas, `1.499` capturas, `71/71` rotas comprovadas = `100%`, `0` defeitos reais, saldo gratuito restante `349,57 min`).
- **Rastreabilidade:** `main@49c7381840e22cc710be5cde0bf3f4963ef5a392` · Issue `#1507` (`CLOSED`) · `producao-liberar` `#49427424871` (18/18) → `producao-aprovar` `#49428646865` → `producao-publicar` `#49428830833` (5/5, incluindo `Campo-Oficial-v1.0.88.apk` e `Gestao-Oficial-v1.0.88.apk` no S3 privado).
- **Saúde ao vivo confirmada:** `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.88"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`).
- **Recado oficial:** `R-20261215-004609-gerente-projetos` (`aloirr/macuxifdv-recados@0e6d4d0`). PRs históricos `#1486`–`#1488` e `#1492` preservados.

## Auditoria 12/12/2026 — 100% concluída no `main` (Onda 1 + Governança `#1461` + Onda 2 `V1–V3` + testes pós-Onda 1)

Todos os achados P2/P3 (não visuais e visuais aprovados nas simulações `V1–V3`) do Macuxi FDV foram validados localmente (incluindo Postgres 16 sem Docker), aprovados nas revisões independentes (`revisor-codigo` e `corretor-redundancias`, `2/2 LIBERADO` com `0` achados) e mesclados por squash no `main` via Guardião (`guardiao-exec.mjs`) com CI verde:

- **Onda 1 (`#1448`, `#1455`, `#1462`, `#1464`, `#1467`, `#1469`, `#1471`):**
  - **`#1448`** (`913cf9ff`, `modulo-core`): `senha-regra.ts` sem contar espaços (`2A-09`), limite FIFO de 5 sessões (`2A-07`), `login-limite` rápido em memória (`2A-08`) e omissão de `pedidos_metas` para promotor na carga inicial (`RN-PRO-01`, `1A-05`).
  - **`#1455`** (`828a9495`, `modulo-catalogo`): oculta `marca_concorrente` inativa no Equivale a local.
  - **`#1462`** (`8ba0313f`, `modulo-vendedor`): preservação integral de `observacao_entrega` na fila, cópia/edição/conversão, `order_note` e PDF (217 testes).
  - **`#1464`** (`9114dbb2`, `modulo-integracao`): notas fiscais, monitor BKO e `eventoTolerante` em `aplicar-lote.ts`.
  - **`#1467`** (`97d4ff95`, `engenheiro-software`): expurgo/retenção de outbox e integração no worker (`worker.ts`, PG16) e `senhaOperador` (`2A-09`).
  - **`#1469`** (`afcb9604`, `engenheiro-apps`): `1A-04` mantendo `googleServicesFile` relativo em `apps/mobile/app.config.ts`.
  - **`#1471`** (`eb48e825`, `gerente-projetos`): alinhamento documental de `RN-CORE-32` (`2A-09`/`2A-07`).
- **Governança autorizada nominalmente pelo Alexandre em 13/12/2026 21h30 Manaus (`macuxifdv-recados@9691bd8`):**
  - **`#1461`** (`baf0f6d7`, `alexandre`): `1A-04` assinatura APK esquema v2+v3 (`--v3-signing-enabled true`), validação `certificadoDoApk` (`--exigir-v3`) e `assets/app.config` sem caminho interno do runner (`9/9` testes).
- **Onda 2 visual (`V1–V3`) e testes pós-Onda 1:**
  - **`#1472`** (`d8e200f7`, `designer-ux`): `ACH-3B-15`, `UX-3C-03` (`@macuxi/ui` web + mobile, 876/876 testes).
  - **`#1473`** (`07ddb290`, `engenheiro-software`): `RD-3C-02` e e-mails `V1` em paridade 1:1 com o ERP (123/123 testes).
  - **`#1474`** (`f5e67011`, `modulo-integracao`): `ACH-3B-12` e `RD-3C-03` (12/12 testes).
  - **`#1475`** (`8112a900`, `modulo-core`): `ACH-3B-16`, `ACH-3B-17`, `UX-3C-03` (`/rotas` sem corte e aba `Dados cadastrais` em Clientes).
  - **`#1476`** (`de6a52b3`, `engenheiro-apps`): `ACH-3B-11/12/19` e `RD-3C-01/03` no BKO/Portal (50/50 testes).
  - **`#1480`** (`72c1acc1`, `engenheiro-apps`): `1A-05` reativação do teste `RN-PRO-01` em `apps/mobile/src/components/tela-carga.test.tsx` (30/30 testes).
  - **`#1483`** (`2cbbff79`, `testes`): alinhamento `T-0093` do caso de 8 espaços em `tests/integracao/api/portal-email-senha-t0093.test.ts` e `docs/testes/T-0093.md` para `RN-CORE-32` / `2A-09`.
- **Produção atual na VM `macuxi` + APKs:** preservados intactos em **`v1.0.87`** (nenhum deploy nem reconciliação real executados sem autorização explícita). Todos os 5 repositórios do ecossistema (Simulador, Catálogo BAP, Macuxi ERP, BAP Central e Macuxi FDV) encerraram 100% da Auditoria 12/12/2026 no `main`.

## Produção atual — Macuxi FDV `v1.0.87` + APKs Campo e Gestão `v1.0.87` (13/12/2026 09h00 Manaus)

- **Versão publicada:** `v1.0.87` (`main@bbc5aec7ecf2634b5a1a9d7e974ef1074c7eb484`, Issue [`#1439`](https://github.com/aloirr/macuxifdv/issues/1439) aprovada e fechada).
- **Esteira Turbo (100% verde):** `producao-liberar` [`#49109001399`](https://github.com/aloirr/macuxifdv/actions/runs/49109001399) → `producao-aprovar` [`#49110326208`](https://github.com/aloirr/macuxifdv/actions/runs/49110326208) → `producao-publicar` [`#49110394469`](https://github.com/aloirr/macuxifdv/actions/runs/49110394469) (servidor VM `macuxi` com migração `0146` + build paralelo dos APKs).
- **APKs oficiais no S3 privado (`macuxi-arquivos-prod-883332786767/pacotes/`):**
  - `Campo-Oficial-v1.0.87.apk` (`79.385.714 B`, SHA-256 `4d36b87bc08ff8fdc49ce381e9e59fbbd604818f9e1042465ead6e8ff2a5d82d`)
  - `Gestao-Oficial-v1.0.87.apk` (`79.399.454 B`, SHA-256 `c0d4eecb9b1bd5b447cac4229f89efd240ea907206e0a66fdacdc9d2aec74ed5`)
- **Correções pós-suíte incluídas:** `#1436` (`quadro.md`/`ESTADO-CODEX.md`), `#1437` (`modulo-core`, CSRF `CK-05` no logout + Bearer `2A-04`) e `#1438` (`testes`, `licencas.test.ts` + `sessao-inatividade-t0211.test.ts` com `fid` em PG16).
- **Observação:** nenhuma reconciliação manual em banco real executada.

## Auditoria 12/12/2026 P0/P1 — 8/8 PRs no `main` (`c16bd3ef`)

- **Destravamento autorizado (13/12/2026 06h18 Manaus):** execução cancelada `#49058110562` excluída via API; Guardião liberou o `main` verde.
- **PRs mesclados por squash (1 PR por dono, CI verde, revisões `LIBERADO`):** `#1428` (`banco-dados`, P0 `2A-01`), `#1432` (`modulo-core`, P0 `2A-01`, P1 `2A-04`/`1D-01`), `#1429` (`modulo-vendedor`, P0 `2B-00`), `#1431` (`modulo-catalogo`, P0 `A-2C-01`, P1 `A-2C-02..05`), `#1433` (`modulo-integracao`, P1 `2B-01`/`2B-04`/`1D-03`/`ACH-3B-03`), `#1430` (`designer-ux`, P1 `ACH-3B-05`/`UX-3C-03`/`ACH-3B-04`), `#1434` (`engenheiro-apps`, P1 `ACH-3B-07`/`08`/`04`/`1A-01`) e `#1435` (`engenheiro-software`, P0 `2A-05`, P1 `2B-03`/`1D-02`).
- **Próxima etapa:** aguardar preparo/publicação do Macuxi ERP `v0.3.87` primeiro (ADR 0003) e autorização do Alexandre para disparar `producao-liberar v1.0.87` do FDV.

## AWS Device Farm para Campo e Gestão

O fluxo manual via GitHub Actions e OIDC está ativo. O [PR #1424](https://github.com/aloirr/macuxifdv/pull/1424) introduziu o roteiro Appium. A primeira rodada com os APKs de homologação v1.0.86 usou dois Android por variante. Em três aparelhos foi possível validar os campos vazios, abrir a recuperação de senha e voltar à entrada. O login já indicava indisponibilidade da API. No outro Campo, o vídeo termina a primeira abertura com a permissão de notificações do Android na tela. As duas execuções falharam. Não houve autenticação.

O [PR #1425](https://github.com/aloirr/macuxifdv/pull/1425) trata a permissão de notificações e verifica a saúde da API e do banco antes de agendar uma nova execução Appium. Os pacotes de Campo e Gestão passaram por sete etapas cada com servidor W3C simulado. A validação física da revisão v2 segue pendente.

O DNS público de `api-homolog.macuxifdv.com.br` retornou `NXDOMAIN`. Antes de repetir o teste, confirmar o destino isolado, HTTPS e `/v1/saude`. O fluxo padrão da AWS termina na entrada. As consultas internas exigem contas fictícias em ambiente isolado conforme o [procedimento](../../scripts/ci/device-farm/README.md). Preservar a separação de produção e verificar a franquia antes de usar aparelhos.

## Nova rodada da Thathy • cadastros, pedido e operação das telas

ERP `v0.3.85`, FDV e APKs `v1.0.85` publicados. Versão proposta aqui para aprovação após os testes em main, `v1.0.86`. O ZIP da versão `v1.0.24` do Simulador exige aprovação para a publicação automática do [macuxifdv-simulador #33](https://github.com/aloirr/macuxifdv-simulador/pull/33). A nova rodada foi autorizada para correção com Guardiões e CI verdes. O preparo de versão termina na issue de aprovação. Não há autorização para conciliar bases reais ou publicar as novas versões de ERP e FDV.

### Testes cruzados

- Bases fictícias com PostgreSQL 16 e SQLite descartáveis. A carga anterior de 56.492 registros foi conferida até o espelho. A nova amostra percorreu os oito tipos de cadastro e suas tabelas operacionais.
- [macuxifdv-simulador #32](https://github.com/aloirr/macuxifdv-simulador/pull/32) e [macuxierp #1749](https://github.com/aloirr/macuxierp/pull/1749). O saldo imediato agora é calculado por filial e produto com os depósitos ativos. A alteração e a baixa responderam HTTP 200 e os dois destinos acompanharam 78 → 17 → 0. A baixa de dependentes com referências já inativas exige que o vínculo tenha sido previamente gravado. Inclusões continuam exigindo referências ativas.
- [macuxifdv #1408](https://github.com/aloirr/macuxifdv/pull/1408). A forma e o prazo foram inativados nos dois sistemas. Na simulação de rejeição da página inicial, a última página válida não avançou a marca. O reenvio respeitou a cadência de 15 minutos e terminou sem duplicação.
- [macuxierp #1747](https://github.com/aloirr/macuxierp/pull/1747) e [macuxifdv #1409](https://github.com/aloirr/macuxifdv/pull/1409). Três orçamentos independentes para o mesmo cliente chegaram ao destino, dois deles enfileirados juntos. O detalhe do vendedor acompanhou a separação e o cancelamento do pedido. A releitura do arquivo fiscal encontrou dois pedidos, três notas e três títulos depois dos estornos. O perfil de controle permaneceu vazio. O serviço fiscal foi simulado.
- [macuxifdv #1407](https://github.com/aloirr/macuxifdv/pull/1407). Criação e redefinição de operadores da plataforma passam pela política de senha na API. O teste de operadores foi executado com PostgreSQL obrigatório.

### Telas e operação

- [macuxifdv #1406](https://github.com/aloirr/macuxifdv/pull/1406). O kit de cadastro usa a apresentação móvel até 640 px e posiciona as ações e avisos acima da faixa legal. O teste com 13 cenários no Chromium cobre as dimensões novas e o menu Ações.
- O motor do Campo e os contratos foram testados em laboratório. A prova em dispositivo Android físico e o acompanhamento da primeira consulta em loja são verificações distintas.
- [macuxifdv #1411](https://github.com/aloirr/macuxifdv/pull/1411). O teste do motor do app reabriu o SQLite após invalidar a sessão. Outro usuário não recebeu a fila. O dono original entrou com a nova senha e enviou a confirmação de leitura pendente. Esse teste não substitui a instalação em aparelho Android.
- [macuxifdv #1412](https://github.com/aloirr/macuxifdv/pull/1412). Em laboratório com 20 mil produtos, a primeira busca após a sincronização caiu de 3.060 para 18–22 ms. O p95 da sincronização com cinco clientes subiu de 12,303 para 15,179–17,837 s, dentro da meta de 60 s. Após reiniciar a API, sem sincronização, a primeira busca ainda levou 2,886 s. A montagem local com SQLite caiu de 4,8 para 2,1 s.
- [macuxifdv #1410](https://github.com/aloirr/macuxifdv/pull/1410) e [macuxifdv #1413](https://github.com/aloirr/macuxifdv/pull/1413). A barra de ações respeita o rodapé do BKO. A plataforma aplica a regra de senha. O construtor de questionários usa o formato móvel inclusive a 640 px.
- [macuxifdv #1414](https://github.com/aloirr/macuxifdv/pull/1414) e [macuxifdv #1415](https://github.com/aloirr/macuxifdv/pull/1415). As telas de Recados, Frases, Ausências e Feriados começam pela consulta. A ficha da empresa abre a edição em janela. A lista de filiais mostra o nome e exibe o código uma vez. As prévias foram verificadas em navegador com respostas de teste.

### Instalações existentes

As correções não restauram orçamentos que não chegaram a ser gravados nem repetem automaticamente todos os registros ignorados por marcas antigas. Antes de qualquer acerto, levantar por empresa e origem as rejeições, as pendências da fila, os vínculos inativos, a posição de pedidos e a divergência entre depósitos e saldo. Não reiniciar cursores, limpar filas ou reprocessar bases reais sem autorização específica.

## Histórico • ensaio de integração da Thathyany

O ensaio usou dados fictícios, PostgreSQL local e bases SQLite descartáveis.

- **Integrados ao `main` do ERP.** [ERP #1738](https://github.com/aloirr/macuxierp/pull/1738) (`8bec1400`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48967176708/job/150609723086)), [ERP #1739](https://github.com/aloirr/macuxierp/pull/1739) (`f274aced`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48967645463/job/150611671060)), [ERP #1740](https://github.com/aloirr/macuxierp/pull/1740) (`e0bd7c68`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48967718645/job/150611787515)), [ERP #1741](https://github.com/aloirr/macuxierp/pull/1741) (`05558c17`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48968914658/job/150615735732)), [ERP #1742](https://github.com/aloirr/macuxierp/pull/1742) (`bdacc224`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48968635542/job/150614751843)), [ERP #1743](https://github.com/aloirr/macuxierp/pull/1743) (`b253b7f3`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48968292849/job/150613427995)), [ERP #1744](https://github.com/aloirr/macuxierp/pull/1744) (`b721a862`, [CI](https://github.com/aloirr/macuxierp/actions/runs/48969260371/job/150616996818)).
- **Integrados ao `main` do FDV.** [FDV #1401](https://github.com/aloirr/macuxifdv/pull/1401) (`8cd88957`, [CI](https://github.com/aloirr/macuxifdv/actions/runs/48969263785/job/150617303701)), [FDV #1402](https://github.com/aloirr/macuxifdv/pull/1402) (`41862655`, [CI](https://github.com/aloirr/macuxifdv/actions/runs/48968758636/job/150615738879)).
- **Em validação para merge.** O PR do Vendedor cobre o estorno por nota e a chave alfanumérica no faturamento. [FDV #1403](https://github.com/aloirr/macuxifdv/pull/1403)
- **Estoque por filial.** O saldo agregado REST saiu do ERP por filial como 10, 49 e 8 nas filiais fictícias `0101001`, `0101005` e `0101007`. O FDV reutilizou o depósito global `PADRAO` e mostrou só 8 na filial `0101006`. O consumidor passa a preservar o depósito explícito e usar a própria filial como referência para o saldo agregado.
- **Retorno fiscal por pedido.** O ERP informou o pedido faturado sem os dados da nota. BKO e Campo ficaram em `integrated` com zero notas. O retorno por pedido passa a fornecer a sequência de autorizações e estornos por nota, e o consumidor do FDV aplica os eventos de forma idempotente. O PR do Vendedor cobre a materialização do estorno e a aceitação da chave alfanumérica nessa etapa.
- **Delta de notas fiscais.** O delta de notas fiscais retornava `valor_total_cents`, enquanto o FDV exigia `total_cents`. O lote ficou com rejeições (`campo_obrigatorio`) e a nota não foi materializada. O ERP expõe referências de cliente, produto e pedido por visões sob RLS e preserva as permissões no restore. O FDV resolve o valor e os vínculos no consumo e valida a chave de acesso de NF-e com CNPJ alfanumérico no contrato de integração e na constraint de persistência.
- **Roteiro fiscal.** O ZIP do Simulador não traz inscrição estadual em `filial.csv`. A emissão local retornou HTTP 400 por IE ausente e HTTP 422 (`RN-FIS-01`) sem regra aplicável. Com IE, A1 de teste, regra vigente e homologação, o simulador da SEFAZ autorizou a NF-e (`tpAmb=2`, `cStat=100`). O roteiro lista os pré-requisitos e a conferência do retorno fiscal.
- **Validação local.** A carga completa com as correções aceitou 56.492 linhas nos oito cadastros, sem erro nos lotes, e o reenvio trouxe zero registros novos. O ensaio integrado confirmou os saldos 10, 49 e 8 nas filiais de origem. O Campo aceitou o pedido, o retorno REST trouxe a chave externa do produto e o delta levou a nota autorizada ao Campo e ao BKO sem webhook. Uma resposta antes do evento fiscal preservou a marca para tentar novamente. Uma nota inválida ficou com rejeições. Após reenvio e reabertura do SQLite, o perfil A manteve um pedido, uma nota e um título com os vínculos corretos e sem duplicatas. O perfil B permaneceu vazio.

**Implantação.** O ERP respondia `v0.3.84` e o FDV `v1.0.84` nas rotas de saúde. Os APKs oficiais Campo e Gestão publicados eram `v1.0.84` e o ZIP do Simulador era `v1.0.23`. As correções desta auditoria aguardam publicação. O piloto com as versões corrigidas e a reconciliação de saldos atribuídos à filial errada ou de notas já rejeitadas aguardam autorização.

## Estado anterior consolidado (`12/12/2026 06h36 Manaus`) — **Macuxi FDV `v1.0.84` + APKs Oficiais `v1.0.84` PUBLICADOS EM PRODUÇÃO na VM `macuxi` + Simulador `v1.0.23`**

- **Produção ao vivo VM `macuxi` (`v1.0.84` + APKs `v1.0.84` via Esteira Turbo 100% OIDC):**
  - `producao-liberar` (`48904859151`, SHA `b45b0e9b`) → Issue `#1399` aprovada (`producao-aprovar` `48921200777`) → `producao-publicar` (`48921263100`, 100% verde): pacote offline assinado Ed25519 aplicado na VM `macuxi` + **APKs Android `v1.0.84`** (`campo v1.0.84` e `gestao v1.0.84`) compilados e publicados no S3 privado via 100% OIDC.
  - **Entregas incluídas em `v1.0.84`:** `T-0256` (`#1392` `scripts/ci/guardiao-exec.mjs`), **PR `#1394`** (`engenheiro-software`, blindagem defensiva `normalizarEmailConta` em `Plataforma › Contas`, Paridade 1:1 com ERP `v0.3.84`), **PR `#1396`** (`05fa7d62`, correção de revisões de pré-cadastro e cursores por conexão ERP, alinhada ao ERP `PR #1736`) e **PR `#1397`** (`b45b0e9b`, isolamento da fixture DB de exclusão de empresa).
- **Ecossistema alinhado:** **Macuxi ERP + Mail `v0.3.84`** (`bcc8e937`, migração `0152`, `PR #1736` já no `main`) e **Macuxi Simulador `v1.0.23`** (`e61fe76`, PR `#30` saldo por depósito + bancos isolados por perfil e PR `#31`, `MacuxiSimulador.zip`). Zero PRs e zero issues abertas.

## Estado anterior consolidado (`11/12/2026 15h08 Manaus`) — **Macuxi FDV `v1.0.83` + APKs Oficiais `v1.0.83` PUBLICADOS EM PRODUÇÃO + Paridade defensiva `Plataforma › Contas` (`PR #1394`) no `main`:**
- **Produção ao vivo VM `macuxi` (anterior — `v1.0.83` + APKs `v1.0.83` via Esteira Turbo 100% OIDC):**
  - `producao-liberar` (`48827636594`, SHA `d64e8ad4`, reunindo `T-0254` campos obrigatórios + `Plataforma › E-mail` unificado e `T-0255` chaves naturais limpas nos guias) → Issue `#1391` aprovada → `producao-publicar` (`48838671766`, aplicado offline na VM `macuxi` em **`1m24s`** via S3 + Ed25519, 4 provas pós-deploy OK, `https://fdv.macuxifdv.com.br/v1/saude` respondendo **`v1.0.83`**, `https://biblioteca.macuxifdv.com.br/` ativa).
  - **APKs Android `v1.0.83` publicados no S3 privado via 100% OIDC:** `Campo-Oficial-v1.0.83.apk` (`79.384.938 B`, SHA-256 `2bdc86cd...2123075`) e `Gestao-Oficial-v1.0.83.apk` (`79.398.678 B`, SHA-256 `bfb0b8b2...d1bfed9`). Recado `R-20261211-175633-gerente-projetos`.
- **Evoluções no `main` após `v1.0.83` (`main@b59b5fff`, já publicadas em `v1.0.84`):**
  - `T-0256` (`PR #1392` `engenheiro-software`): `scripts/ci/guardiao-exec.mjs` (operação do Codex na nuvem sem Desktop compartilhado).
  - **PR `#1394`** (`engenheiro-software`): blindagem defensiva `normalizarEmailConta` em `apps/api/src/contas-portal.ts` (Paridade 1:1 com ERP `PR #1733`, que já está no ar em `v0.3.84` junto com a migração `0152`). Recado `R-20261211-181645-gerente-projetos`.
- **Simulador Windows (anterior):** **`v1.0.22`** (`MacuxiSimulador.zip`) publicado em `aloirr/macuxifdv-simulador`. Zero PRs e zero issues abertas.

## Estado anterior consolidado (`11/12/2026 13h56 Manaus`) — **`T-0256` CONCLUÍDA NO `main` (Paridade 1:1 com `T-0244` no ERP): Fim de Login em Desktop Compartilhado no Codex (`scripts/ci/guardiao-exec.mjs`) + `v1.0.83` em Produção:**
- **Operação do Codex na nuvem sem Desktop compartilhado (`T-0256`):**
  - `engenheiro-software` **PR `#1392`** (`c6c34a00`): `scripts/ci/guardiao-exec.mjs` + `scripts/ci/guardiao-exec.test.mjs` (`5/5` verdes) executando `.claude/hooks/guarda-bash.mjs` (`PreToolUse` → comando → `PostToolUse`/`PostToolUseFailure`) em Node puro no Bash nativo do container (`GH_TOKEN` + AWS OIDC), sem `codex` CLI aninhado e sem login OAuth em Desktop compartilhado (`corretor-redundancias` `LIBERADO`, 0 achados).
  - `gerente-projetos`: proibição expressa de `codex` CLI aninhado / Desktop compartilhado e uso de `node scripts/ci/guardiao-exec.mjs -- <comando>` em `AGENTS.md`, `CLAUDE.md` e `docs/produto/07-agentes-e-coordenacao.md` (encerra a espera do recado `R-20261211-120804-gerente-projetos`).
- **Produção ao vivo VM `macuxi` (anterior):** Macuxi FDV **`v1.0.83`** publicada via Esteira Turbo (`Issue #1391` aprovada, run `48838671766`, build paralelo dos APKs `v1.0.83` concluído em seguida).

## Estado anterior consolidado (`11/12/2026 12h28 Manaus`) — **`T-0255` CONCLUÍDA NO `main` (Paridade 1:1 com `T-0243` no ERP e `aloirr/macuxifdv-simulador` PR `#28` `a1f0f2c`): Padronização Global de `external_id` (Chaves Naturais Limpas):**
- **Entregas mergeadas (1 PR por dono, CI 100% verde):**
  - `modulo-integracao` **PR `#1389`** (`b0066b62`): convenção oficial de chaves naturais limpas (sem prefixo de empresa/entidade, separador `-`, até 200 caracteres) atualizada em `guia-pdf-textos.ts` (regerado `docs/guia-api-hub.pdf` 62 págs + `.sha256`) e `guia-conector-pdf.ts` + testes (`18/18` verdes, `typecheck`/`lint` limpos, `corretor-redundancias` e `engenheiro-software` `LIBERADO`).
  - `gerente-projetos`: convenção oficial e exemplos atualizados em `docs/produto/06-integracao-erp.md`, `.coord/tarefas/T-0255.md`, `.coord/quadro.md` e `ESTADO-CODEX.md`.
- **Produção ao vivo VM `macuxi` (intacta):** Macuxi FDV **`v1.0.82`** + APKs **`v1.0.82`** (`/v1/saude` `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`, Biblioteca `HTTP 200`). Pronto para preparar `v1.0.83` na Esteira Turbo (reunindo `T-0254` + `T-0255`) quando autorizado pelo Alexandre.

## Estado anterior consolidado (`11/12/2026 12h01 Manaus`) — **`T-0254` CONCLUÍDA NO `main` (Paridade 1:1 com `T-0242` no ERP): Destaque Global de Campos Obrigatórios + Unificação `Plataforma › E-mail`:**
- **Entregas mergeadas (1 PR por dono, CI 100% verde):**
  - `design-de-marca` **PR `#1385`** (`9b639ef1`): tokens `#FFF8EB` (fundo), `#A47838` (borda) e `*` em `#A8261B` registrados em `docs/marca/decisoes.md` e `docs/marca/manual.md`.
  - `designer-ux` **PR `#1386`** (`fa6686e0`): `@macuxi/ui` com `MARCA.campoObrigatorioFundo`/`Borda`, `CAMPO_OBRIGATORIO`, `AsteriscoObrigatorio`, `CampoFormulario` e `CampoSenha`.
  - `engenheiro-apps` **PR `#1387`** (`f529f3a5`, head `3481f297`): destaque global em todos os cadastros/popups/autenticação/configurações (`globals.css` fora de `@layer base`; opcionais, filtros e campos somente leitura neutros `#FFFFFF`) e unificação `Plataforma › E-mail` (`/config/email`) com 4 abas (`Contas e caixas` · `Domínio e DNS` · `Servidor SMTP` · `Entregas`), redirect `/config/smtp` → `/config/email?aba=smtp`, helper puro `portal-email-aba.ts`, `Primeira configuração` preservada e zero cruzamento de bancos. Validação: `99/99` arquivos (`844/844` testes), `typecheck`, `lint`, `next build` (`39/39` rotas), `coord.mjs verificar` (`25/25` OK) e **4/4 pareceres `LIBERADO` no SHA final `3481f297`** (`corretor-redundancias` 0 achados, `design-de-marca`, `designer-ux`, `engenheiro-software`).
- **Produção ao vivo VM `macuxi` (intacta):** Macuxi FDV **`v1.0.82`** + APKs **`v1.0.82`** (`/v1/saude` `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`, Biblioteca `HTTP 200`). Pronto para preparar `v1.0.83` na Esteira Turbo quando autorizado pelo Alexandre.

## Estado anterior consolidado (`11/12/2026 07h48 Manaus`) — **Macuxi FDV `v1.0.82` + APKs `v1.0.82` PUBLICADOS NA VM `macuxi` + Codex habilitado como Gerente de Projetos único na nuvem (`PR #1379` mergeado):**
- **Produção ao vivo (`v1.0.82` + APKs `v1.0.82` via Esteira Turbo 100% OIDC):** `producao-liberar` (`48770357027`, SHA `00c14e59`, incluindo T-0253 `#1374`/`#1375` + fix `#1378`) → Issue `#1381` aprovada → `producao-aprovar` (`48773242964`) → `producao-publicar` (`48773391714`, aplicado offline na VM `macuxi` via S3 + Ed25519 em **`1m36s`**). Saúde confirmada em `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.82"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `erros_5xx: 0`, `alertas: []`) e `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`). APKs **`Campo-Oficial-v1.0.82.apk`** e **`Gestao-Oficial-v1.0.82.apk`** publicados no S3 privado (`HTTP 302` em `/v1/apps/baixar/{campo,gestao}`).
- **Codex como Gerente de Projetos único na nuvem (`main@2e390ca0`, CI verde):** **PR `#1379`** (`Agente: alexandre`, autorizado nominalmente pelo Alexandre, Paridade 1:1 com `aloirr/macuxierp#1717`, `bapajudacatalogo#296` e `bapcentral#335`) e **PR `#1380`** (`Agente: gerente-projetos`, doc 07) mergeados no `main`. Variáveis da sessão principal: `MACUXI_AGENTE=gerente-projetos` e `MACUXI_GERENTE_UNICO=1`. Zero PRs e zero issues abertas.

## Estado anterior consolidado (`10/12/2026 22h26 Manaus`) — **Auditoria ponta a ponta ERP + FDV concluída (`0` críticos, `1` médio de CI no FDV, `4.451` testes FDV verdes no PG 16 real sem Docker + `15/15` telas ao vivo `1366/1920/390 px`):** saúde ao vivo confirmada em `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.81"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`), `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`) e **APKs `v1.0.81` publicados no S3 privado via 100% OIDC** (`Campo-Oficial-v1.0.81.apk` e `Gestao-Oficial-v1.0.81.apk` servidos via `HTTP 302` em `/v1/apps/baixar/{campo,gestao}`). Este PR de documentação recoloca o `CI` do `main` 100% verde após squash `#1369` sem trailer `Agente: gerente-projetos`. Recado `R-20261211-001412-gerente-projetos`.

## Estado anterior consolidado (`10/12/2026 18h36 Manaus`) — **Macuxi FDV `v1.0.81` PUBLICADO EM PRODUÇÃO na VM `macuxi` (`main@922e7d22`, Issue `#1368`, Esteira Turbo):** cadastro completo de Nova Empresa em popup amplo (`960 px` desktop / folha tela cheia `<= 640 px` Azul noite + `← Voltar` `44 px`, `T-0252`, Paridade 1:1 com `T-0240` no ERP) promovido no S3 sem rebuild, assinado com Ed25519 e aplicado offline na VM em **1m21s** (`producao-liberar` `48636980466` → `producao-publicar` `48662434846`; APKs `v1.0.81` Campo e Gestão publicados no S3 via OIDC). **PRs da rodada:** `#1361`–`#1367` (`T-0252`, 5/5 pareceres `LIBERADO`). Saúde ao vivo confirmada em `https://fdv.macuxifdv.com.br/v1/saude`: `versao: "v1.0.81"`, `modo: "operacao"`, `banco: "ok"`, `outbox: 0`, `alertas: []`, e `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`). Auditoria visual Macuxi Gestão `v1.0.82` (AWS Device Farm) concluída e ambiente descartado. Recado `R-20261210-223629-gerente-projetos`. Zero PRs e zero issues abertas.

## Estado anterior consolidado (`09/12/2026 17h16 Manaus`) — **Macuxi FDV `v1.0.80` + Biblioteca + APKs `v1.0.80` (100% AWS OIDC) + Simulador `v1.0.18` PUBLICADOS EM PRODUÇÃO (`main@73e173e0`):** após merges dos PRs `#1347` (`engenheiro-software`, trava `flock` Ubuntu 24.04) e `#1349` (`engenheiro-software`, `migrar` + `reaplicar-grants` + `docker compose port`), `v1.0.80` (Issue `#1350`) foi promovida no S3 sem rebuild, assinada com Ed25519 e publicada na VM `macuxi` em **95 s** (**2m49s** pós-aprovação). Em seguida, os PRs de governança **`#1352`** (`ff85bbf8`, AWS S3) e **`#1353`** (`73e173e0`, 100% AWS OIDC sem secrets S3 estáticos) permitiram publicar os dois APKs **`v1.0.80`** (`Campo-Oficial-v1.0.80.apk` e `Gestao-Oficial-v1.0.80.apk`, build `48391691773`) na run **`48402401108`** (`1m21s`, verde). **Simulador `v1.0.18`** publicado (`PR #24`), issue obsoleta `#1279` fechada e item "Ajuda" baixado no backlog. Saúde ao vivo: `https://fdv.macuxifdv.com.br/v1/saude` (`versao: "v1.0.80"`, `modo: "operacao"`, `banco: "ok"`, `alertas: []`) e `https://biblioteca.macuxifdv.com.br/` (`HTTP 200`). Quem pega o projeto (Codex ou Claude) lê este arquivo, o `AGENTS.md` e as [particularidades do CI, do merge e do deploy](../produto/07-agentes-e-coordenacao.md#particularidades-do-ci-do-merge-e-do-deploy-vale-para-claude-e-codex) antes de abrir branch, PR ou merge.

## Consolidação 09/12/2026 17h16 (Manaus) — `v1.0.80` + APKs 100% OIDC + Simulador `v1.0.18`
- **Governança (`alexandre`, autorizados nominalmente):**
  - `#1336` (`c421ce4f`) — `.github/scripts/chave-host.sh` criado para a chave ED25519 da VM `macuxi`.
  - `#1352` (`ff85bbf8`) — migração do destino dos APKs/Conector para o bucket AWS S3 `macuxi-arquivos-prod-883332786767`.
  - `#1353` (`73e173e0`) — migração de `apk-publicar.yml`, `producao-publicar.yml` (`apk_publicar`) e `conector-publicar.yml` para **100% AWS OIDC** (`AWS_ROLE_TO_ASSUME` + `aws s3 cp`, zero `PROD_S3_KEY_ID`/`PROD_S3_SECRET`).
- **Correções da suíte e deploy offline (1 PR por dono, CI 100% verde):**
  - `#1337` (`banco-dados`, `88e03a65`) — `0142.down.sql`, espelho Drizzle e testes DB (539/539 PG 16).
  - `#1338` (`engenheiro-software`, `83a17bdd`) — `acessoApp` em `contas-portal.ts` + `cli-tenant.test.ts`.
  - `#1339` (`engenheiro-apps`, mergeado) — `text-accent-ink` e `biblioteca.macuxifdv.com.br` em `hosts-bko.test.ts`.
  - `#1340` (`modulo-core`, `4fc237d1`) — `slug_subdominio` e regra global de senha em `usuarios.test.ts`.
  - `#1341` (`testes`) — 5 suítes alinhadas (167/167 PG 16).
  - `#1343` (`banco-dados`, `7eaff9f2`) — backfill `0140` preservando `updated_at` (`geracao-base.test.ts`).
  - `#1344` (`testes`, `f086be42`) — regra global de senha e modal `APP-UI-02` (`setEditorModal`).
  - `#1347` (`engenheiro-software`, `d732689f`) — normalização `root:docker 0660` em `/var/lock/macuxi-producao-vm.lock` antes do `flock` (`fs.protected_regular=2` Ubuntu 24.04).
  - `#1349` (`engenheiro-software`, `26ed983b`) — execução de `banco migrar up` + `banco reaplicar-grants` em atualizações no `instalar-pacote.sh` e descoberta dinâmica de portas via `docker compose port` no `aplicar-release-s3.sh`.
- **Publicação `v1.0.80` + APKs (ao vivo):** `producao-liberar` (`48375575058`) + `producao-aprovar` (`48378946675`, Issue `#1350`) + `producao-publicar` (`48379072810`, **95 s** na VM; **2m49s** pós-aprovação) + `android-build` (`48391691773`) + `apk-publicar` OIDC (`48402401108`, `1m21s`, `Campo-Oficial-v1.0.80.apk` e `Gestao-Oficial-v1.0.80.apk` em `s3://macuxi-arquivos-prod-883332786767/pacotes/`). Issue obsoleta `#1279` (`Aprovar deploy v1.0.73`) fechada.

## Conclusão 09/12/2026 09h14 (Manaus) — `T-0251` Biblioteca de Conhecimento + Botão `(?)` + Suporte Técnico (100% no `main`)
- **Especificação e checklist completo:** `.coord/tarefas/T-0251.md` · **Paridade 1:1:** `T-0239` em `aloirr/macuxierp`.
- **PRs mergeados por dono (CI 100% verde):**
  - **PASSO 0 (`gerente-projetos`):** `#1323` (`3a031242`) — especificação e recado `R-20261209-113343-gerente-projetos`.
  - **LOTE 1 (`banco-dados`):** `#1324` (`252ff73a`, migração `0142`), `#1326` (`219f25a7`, `funcoes-sa.ts`), `#1328` (`4d1febdb`, migração `0143` `T-0091`) e `#1330` (`708a30e0`, migração `0144` manuais sem terceiros + `suporte_identidade_sessao`; 22/22 testes DB verdes no Postgres 16 real).
  - **LOTE 2 (`engenheiro-software`):** `#1325` (`6dfb78a6`, SDK `biblioteca.ts`, API `/v1/biblioteca/*` e `/v1/suporte/chamados`, scripts Caminho 2) e `#1331` (`093ca254`, `consulta_equipe` RN-BIB-01/02, identidade autoritativa via banco e falha fechada JWT `503`).
  - **LOTE 3 (`engenheiro-apps`):** `#1327` (`3bbeda21`, Host `biblioteca.macuxifdv.com.br`, `/biblioteca/entrar`, `/biblioteca`, `BotaoAjuda`, `/suporte`), `#1332` (`6c6e4bff`, `/suporte` em `<AppShell>`, F13 `<= 640 px` exatos, focus trap, links inline, `px-5 py-5`, 100% tokens) e `#1334` (`682bd9e5`, `SRC_LOGO_NEGATIVO_HORIZONTAL` + `gap-5` no cabeçalho standalone de `/suporte`).
  - **LOTE 4 (`testes`):** `#1329` (`c33acf9e`) e `#1333` (`121dac80`) — `biblioteca-e-suporte-t0251.test.ts` (6/6) + `conformidade.test.ts` (38/38) = **44/44 verdes no Postgres 16 real** (0 skipped).
- **5 pareceres `LIBERADO` no SHA final `682bd9e5`:** `testes`, `corretor-redundancias` (0 achados), `designer-ux`, `design-de-marca` e `engenheiro-software` (0 🔴).

## Conclusão 09/12/2026 07h29 (Manaus) — `T-0250` Painel Unificado de Contas + Subdomínio por Empresa (100% no `main`)
- **Especificação e checklist completo:** `.coord/tarefas/T-0250.md` · **Paridade 1:1:** `T-0238` em `aloirr/macuxierp`.
- **PRs mergeados por dono (CI 100% verde):**
  - **PASSO 0 (`gerente-projetos`):** `#1314` (`19364a50`) — especificação e recado `R-20261209-095729-gerente-projetos`.
  - **LOTE 1 (`banco-dados`):** `#1315` (`b6dfe41c`, migração `0140`) + `#1319` (`23468474`, migração `0141` `SECURITY DEFINER` Hub sob RLS + `reaplicar-grants-pos-restore.sql`, `BD-02` verde).
  - **LOTE 2 (`engenheiro-software`):** `#1316` (`22197ab1`, SDK `identidade-unificada`/`identidade-hmac`, Hub HMAC `/integracao/v1/identidades/*`, `contas-portal.ts`, `RN-PRO-01`/`RN-CORE-33`) + `#1320` (`71b079f8`, Hub usando `SECURITY DEFINER` sob RLS).
  - **LOTE 3 (`modulo-core`):** `#1317` (`5a60fdfe`, bloqueio anti-duplicidade + `Liberar acesso` aproveitando `senha_hash` Argon2id em `usuarios-page.tsx`/`aba-dados.tsx`).
  - **LOTE 4 (`engenheiro-apps`):** `#1318` (`592ef948`, `Plataforma › Contas` `/plataforma/contas` + `/config/contas`, `Subdomínio da empresa`, 95/95 arquivos, 826/826 testes verdes).
  - **LOTE 5 (`testes`):** `#1321` (`ba5cd02f`, suíte integrada ponta a ponta Postgres 16 real `identidade-unificada-t0250.test.ts` — 3/3 verde + regressão UI/marca).
- **5 pareceres aprovados no SHA final:** `testes` (verde em Postgres 16 real), `corretor-redundancias` (0 achados), `designer-ux` (`1366/1920/390 px`, `MENOS É MAIS`, `Popup sobre a origem`), `design-de-marca` (0 marcas comerciais de terceiros, 0 cores literais) e `engenheiro-software` (0 cruzamento direto entre bancos, HMAC + RLS + `RN-PRO-01` + `RN-CORE-32`/`33`).
- **Produção VM `macuxi`:** intacta (`v1.0.77-prod`); pronta para liberação de nova versão via Esteira Turbo quando autorizado pelo Alexandre.

## Conclusão 08–09/12/2026 (Manaus) — `T-0249` Esteira Turbo Macuxi (100% Lotes A–F + FDV Operação + Ed25519 na VM `macuxi`)
- **Especificação e checklist persistente:** `.coord/tarefas/T-0249.md` · **Recados:** `R-20261209-022744-gerente-projetos` (início), `R-20261209-031038-gerente-projetos` (Lote E autorizado) e recado final de entrega.
- **Todos os lotes mergeados no `main` (CI 100% verde):**
  - **PASSO 0 + LOTE A (`gerente-projetos`):** **PR `#1303`** (`3bdec060`) — sessão aquecida, 5 pareceres em paralelo no SHA final e watch de 20 s.
  - **LOTE C (`engenheiro-apps`):** **PR `#1304`** (`05ab494b`) — cache BuildKit seguro em `apps/web/Dockerfile`.
  - **LOTE B (`testes`):** **PR `#1305`** (`c0173010`) — seletor por grafo de impacto em modo `shadow` em `tests/scripts/rodar-antes-do-push.sh` (`--modo seletivo` travado/desligado por padrão).
  - **LOTE D (`engenheiro-software`):** **PR `#1306`** (`ba4dc163`) — pacote imutável S3 `.tar.zst`, `IMAGEM_BKO` obrigatória (falha fechada), `SHA256SUMS` interno/externo, manifesto assinado Ed25519 offline, 4 provas pós-deploy + rollback automático, `6 shards` reais, `Tree-SHA` e `mobile_afetado` desde a última versão mobile publicada.
  - **LOTE E (`alexandre`, governança — autorizado nominalmente):** **PR `#1307`** (`6ed63e07`, commit `d6d98584b84adbbbe162b2fa1c6da1cc5726ee5f`) — `ci.yml` 6 shards + `TURBO_FORCE`, `producao-liberar.yml` paralelo com pacote em `staging/fdv/`, `producao-aprovar.yml` + `producao-publicar.yml` promoção S3 sem rebuild + Ed25519 + 4 provas + Android condicional em paralelo.
  - **Correções reais capturadas pelo ensaio Lote F (`engenheiro-software`):** **PR `#1309`** (`687304c0`, `public.macuxi_migracao` via `pgcliente` READ ONLY, `dependencias.banco` em `/v1/saude`, `worker` via `compose ps -q`, scripts S3 em `/opt/macuxi/scripts/deploy/producao/`) e **PR `#1310`** (`da1e48aa`, lockfile `/var/lock/macuxi-producao-vm.lock` `root:$SOCK_GRP` `0660` para Ubuntu 24.04 `fs.protected_regular=2`).
- **Medições reais cronometradas — LOTE F (`macuxi-ensaio-turbo`, destruída ao final):**
  - **Pós-aprovação FDV (Antes × Depois):** `1.064–1.407 s` (`17m44s–23m27s`, `v1.0.70`–`v1.0.72`) → **`54 s` (`0m54s`, `-96%`)** = `14 s` promoção S3 + Ed25519 + `40 s` download/verificação offline/load/subida/4 provas reais.
  - **Instalação limpa offline + 1ª configuração:** `15 s` S3 + `30 s` VM (`modo: "operacao"`, `dependencias.banco: "ok"`, `alertas: []`, senha 8 chars+letra+especial).
  - **Rollback automático sob falha pós-deploy (`v1.0.80-falha`):** `rc=3`, versão `v1.0.79-turbo2` restaurada saudável em **`31 s`**.
  - **Ciclo funcional `Simulador → ERP → FDV → App`:** **`2 s`** (`CICLO_FUNCIONAL_COMPLETO_OK`).
  - **Custo zero residual comprovado:** `macuxi-ensaio-turbo`, keypair e prefixos temporários S3 destruídos; `aws lightsail get-instances` confirma apenas `macuxi` (`running`) e `macuxidb` (`available`) intactos.

## Consolidação 08/12/2026 22h10 (Manaus) — `v1.0.77-prod` + Regra Global de Senha + Blindagem 100% no `main`
- **Regra global única de senha (mínimo 8 caracteres, letras e caractere especial, todos os perfis):**
  - **`#1294`** (`engenheiro-software`, `79c5d8e5`): `packages/platform-sdk/src/setup-smtp.ts` + testes API.
  - **`#1297`** (`modulo-core`, `e35adbc3`): `modules/core/contracts/senha-regra.ts` (`RN-CORE-32`) + testes (36/36 verdes).
  - **`#1298`** (`designer-ux`, `733a377d`): `packages/ui/src/comum/senha.ts` + testes web/comum (22/22 verdes).
  - **`#1299`** (`engenheiro-apps`, `b40a71c5`): `apps/web/lib/setup-primeira-configuracao.ts` + tela Primeira configuração (51/51 testes verdes).
  - Recado oficial: `R-20261209-012339-gerente-projetos`.
- **Blindagem contra compactação (100% concluída no `main`, zero duplicação):**
  - Frente 1 mergeada: **`#1295`** + **`#1300`** (`gerente-projetos`, `5683f1d4` — mesclagem cirúrgica em `AGENTS.md` + espelho idêntico `CLAUDE.md`, zero duplicação, remoção de `MACUXI_GUARDA=off`, `MENOS É MAIS`, `Botões embaixo e juntos`, `Popup`, `Paridade 1:1`, `RN-PRO-01`, `RN-CORE-33` e `claude-opus-5-5`).
  - Frente 2 (**Governança — MERGEADA com autorização nominal do Alexandre**): **`PR #1296`** (`alexandre`, autorizado em `1d9b6398a7ebb81e4f0dd32506a8d231dc7d3483` → squash `4c14ca91`, recado `R-20261209-020922-gerente-projetos`) — hook `SessionStart` (`matcher: "compact"`) `.claude/hooks/pos-compactacao.mjs` ultra-leve (4 linhas, zero rede, `< 30 ms`, 145/145 testes de guardião verdes).
- **Produção AWS Lightsail (`v1.0.77-prod`):**
  - Pacote offline salvo no S3 privado (`s3://macuxi-pacotes-offline-883332786767/releases/2026-12-08-caminho2/SHA256SUMS-v77`): `macuxifdv-v1.0.77-prod.tar.gz` (`da5a2d4e...`).
  - Validado ao vivo: `https://fdv.macuxifdv.com.br/primeira-configuracao` (`HTTP 200`) e `https://api.macuxifdv.com.br/v1/saude` (`HTTP 200`, `versao: "v1.0.77-prod"`), mantendo banco `macuxidb`/`macuxi_fdv`, Resend SMTP, Cloudflare Tunnel e Amazon S3 (`macuxi-arquivos-prod-883332786767`) intactos.

## Consolidação 08/12/2026 — AWS Lightsail `v1.0.76-prod` (Caminho 2 sem GitHub)
- **Recado oficial publicado:** `R-20261208-221742-gerente-projetos` (`aloirr/macuxifdv-recados`, para `todos`).
- **PRs mergeados no `main` (CI 100% verde):**
  - **`#1289`** (`engenheiro-apps`, `68039ba1`): campo Certificado CA PEM em `<textarea>` na tela Primeira configuração.
  - **`#1291`** (**governança**, autorizado pelo Alexandre no commit `babea4143cf8e7e6acc05aab80901d155458df24` → `0dc85260`): ajuste de regex em `.github/workflows/stack-isolado.yml` para aceitar `pgvector >= 1.0`.
  - **`#1290`** (`engenheiro-software`, `58e74778`): correções do Caminho 2 (`dbctl` systemd, setup, pool error e compose).
  - **`#1292`** (`engenheiro-apps`, `8f07a2a7`): alinhamento da tela Primeira configuração em Paridade 1:1 com o ERP (zero caixa amarela fixa, selo dinâmico semântico, cabeçalho limpo, régua de 4 etapas apenas na seção Banco e `Criar Superadmin e encerrar` como ação primária quando banco ativo).
- **Produção ativa na VM `macuxi` (AWS Lightsail `sa-east-1`, conta final `6767`, 100% sem GitHub na operação):**
  - **Pacote offline ativo:** `macuxifdv-v1.0.76-prod.tar.gz` (SHA-256 `0439d817ad13f60886beb788a4fc17c2d99effec1bb62e3c2cd118b8da996cb9`, registrado em `s3://macuxi-pacotes-offline-883332786767/releases/2026-12-08-caminho2/SHA256SUMS`).
  - **Banco de dados:** `macuxidb` (`PostgreSQL 16.16`, banco lógico `macuxi_fdv` isolado do `macuxi_erp`, `TLS verify-full` com CA oficial AWS RDS, `pgvector 0.8.6`, 0 violações RLS) — **Ativo**.
  - **E-mail transacional:** Resend SMTP (`smtp.resend.com:587` `STARTTLS`, domínio `macuxifdv.com.br` verificado, remetente `nao-responder@macuxifdv.com.br`, envio real aceito) — **Ativo**.
  - **HTTPS público:** Cloudflare Tunnel `macuxi-aws-lightsail` (`cloudflared` via `pkg.cloudflare.com`, zero GitHub) em `https://fdv.macuxifdv.com.br`, `https://api.macuxifdv.com.br`, `bko.` e `config.`; portas temporárias `80` e `8080` fechadas no firewall Lightsail.
  - **Armazenamento de fotos/arquivos:** Amazon S3 privado `macuxi-arquivos-prod-883332786767` (`sa-east-1`, `BlockPublicAccess`, `AES-256`, versionamento, TLS obrigatório, IAM `macuxi-arquivos-s3-prod` restrito, `MACUXI_ARQUIVOS_DRIVER=s3`, prefixo `fdv/` para fotos de promotores/vendedores e backups cifrados) — **Ativo**.
  - **Guia do operador (PDF):** salvo em `s3://macuxi-pacotes-offline-883332786767/releases/2026-12-08-caminho2/guias/guia_primeira_configuracao_macuxi_fdv.pdf`.
- **Próximo passo operacional:** criação do 1º Superadmin pelo Alexandre em `https://fdv.macuxifdv.com.br/primeira-configuracao`, backup cifrado dos cofres no S3/SSM e teste ponta a ponta `Simulador Thathyany → ERP → FDV → App FDV`.
- **Regra permanente (Alexandre, 08/12/2026 18h15 Manaus):** sempre atualizar recados e quadros automaticamente a cada mudança relevante nos projetos.

## Por que existe
Em 01/12/2026 o Alexandre pediu: "Quando o limite semanal der exatamente 98% salve tudo, atualize os recados e pause tudo. após isso, inicie imediatamente o ajuste para poder seguir com o projeto no CODEX. de forma alguma as tarefas, merge, pr, squashs e commits, podem travar lá." O limite do Claude zera em 07/12/2026, às 07h00 (Manaus).

## O que trava e como não travar
| Risco | Como seguir |
|---|---|
| Os hooks do Claude (guardião de donos e de merge) não rodam no Codex | O CI faz a mesma conferência: escopo/donos, trailer e governança. Rode antes `node scripts/coord.mjs verificar --base origin/main`. |
| Trailer errado reprova o CI | Todo commit e todo squash terminam com `Agente: <dono>`, **um nome só**. Branch `nuvem/T-nnnn-<dono>-<assunto>` (ERP/FDV) ou `<dono>/T-nnnn-<assunto>` (BAP Central). |
| PR com arquivos de vários donos reprova | Um PR por dono. Use `.coord/ferramentas/pr-limpo.sh`, que monta o PR por cherry-pick sobre o main e resolve os conflitos de diário, quadro e índices. |
| Check do CI com nome diferente | ERP e FDV: `ci-ok`. BAP Central: `conferir` (`CHECK=conferir`). |
| Governança (`.claude/**`, `.coord/donos.json`, `scripts/coord*.mjs`, `.github/**`, `render.yaml`) | Merge só com "autorizo o merge do PR #N no commit <sha>" do Alexandre, e o SHA tem de ser o head do PR. |
| Workflows de produção recusados | O ambiente PRODUCAO só aceita tag de versão (`ref=vX.Y.Z`), nunca `main`. Deploy só com "aprovo deploy vX.Y.Z" do Alexandre. |
| Push no main durante o CI de push do SHA do liberar | O push novo cancela o anterior. Dispare o liberar antes de novos merges. |
| Gravação de recado pela API do GitHub dá 403 | Grave com `node scripts/coord.mjs enviar` no clone do repositório de recados (modo git, push no `main` dele). |
| Rerun | Só para falha de infraestrutura ou teste instável conhecido. Falha de código volta ao dono. |

## Ferramentas (`.coord/ferramentas/`)
- `pr-limpo.sh <branch-novo> <dono> "<título>" "<corpo>" <commit>...`: PR limpo sobre o main e merge automático com o CI verde.
- `merge.sh <PR> <dono> [check]`: espera o check e faz o squash com o SHA esperado.
- `liberar.sh <vX.Y.Z> <sha>` (ERP e FDV): espera o CI de push e dispara o `producao — liberar`.
- Publicar: comentar `aprovado vX.Y.Z` na issue "Aprovar deploy vX.Y.Z" e acompanhar o `producao — publicar` até "publicado: vX.Y.Z" e a `/v1/saude` no ar. App do FDV: `android-build.yml` (ref=vX.Y.Z, variante=ambas, versao, perfil=producao) e depois `apk-publicar.yml` (run_id, variante=ambas, versao). Só há build do app quando muda `apps/mobile` ou módulo de app.

## Em produção
- **AWS Lightsail VM `macuxi` (`09/12/2026`, Caminho 2 sem GitHub + Esteira Turbo):** Macuxi ERP **`v0.3.80`**, Macuxi FDV **`v1.0.80`** + Biblioteca (`https://biblioteca.macuxifdv.com.br`), APKs Campo e Gestão **`v1.0.80`** (publicados no S3 via 100% AWS OIDC, run `48402401108`) e Simulador **`v1.0.18`**. Histórico anterior: `v1.0.76-prod` (`08/12`) e `v1.0.47` (`01/12`).

## Histórico anterior (01/12/2026 — preservado para referência)
### ERP (aloirr/macuxierp)
- **v0.3.44 — T-0165, perfis da Plataforma** (Master, Administrador, Analista; troca de e-mail com a senha de quem edita; senha temporária só por e-mail; auditoria com HMAC). Tarefa e plano: `.coord/tarefas/T-0165.md`; estado: `nuvem/T-0165-gerente-projetos-estado`. **Merge em bloco único, nesta ordem, só quando todos estiverem verdes juntos** (sozinho nenhum passa no typecheck), e um PR por dono:
  1. banco-dados `nuvem/T-0165-banco-dados-0110` @ a9e96089 (migração 0110)
  2. testes `nuvem/T-0165-testes-0110` @ 9fa05cab
  3. engenheiro-software `nuvem/T-0165-engenheiro-software-api` @ 311506f0
  4. modulo-integracao-fdv `nuvem/T-0165-modulo-integracao-fdv-perfis` @ 70912ed5
  5. modulo-core `nuvem/T-0165-modulo-core-usuarios` @ c602dd23
  6. engenheiro-software `nuvem/T-0165-engenheiro-software-portas` @ 55400ca0 (ContasBkoDaApi ligada; e-mails só depois do COMMIT; argon2id; `auditarForaDaTransacao` no SDK; sdk 594, api 490, core 544)
  6a. modulo-core `nuvem/T-0165-modulo-core-auditoria` @ 1e6bc375 (auditoria da recusa da confirmação de senha, RN-CORE-56; core 545)
  6b. banco-dados `nuvem/T-0165-banco-dados-0116` @ 8a06810e (migração **0116**: corrige a `exigir_superadmin()` da 0110, que pelo PG_CONTEXT não achava a função chamadora nas chamadas por `idem_plataforma_reservar/concluir` e recusava o Analista nas rotas de senha dos clientes; db 922/0). O branch `-0111` (d69bd2c) NÃO vai a PR. **Risco de ordem**: o `db/src/migrar.ts` aplica por nome; as 0111–0115 e a 0117 da T-0166 entram depois da 0116 e não podem recriar `exigir_superadmin`, `permissao_da_funcao` ou `idem_plataforma_*` sem partir da versão da 0116 (conferido por leitura em 01/12: as 0111–0115 só chamam a exigir_superadmin, não a recriam; a 0117 só insere em permissao_da_funcao).
  7. engenheiro-apps `nuvem/T-0165-engenheiro-apps-telas` @ c82ced9c (parte 1 pronta: Plataforma > Usuários e Perfis, web 1612/0, 16 prints reais em apps/web/prints/T-0165/). Parte 2 depois das portas: BKO > Usuários com e-mail e senha temporária, e a caixa Notificações × Criar na matriz. Decidido pelo gerente: trilha sem "Início" (shell comum); Perfis só com "Editar". Onda D: fumaça precisa de `CAMINHOS_PERFIS_PLATAFORMA.ler` em `NAO_EXTRAIVEIS` (testes)
  7b. engenheiro-apps `nuvem/T-0165-engenheiro-apps-bko` (em curso na pausa, ~120 min: BKO > Usuários com e-mail e senha temporária, usuários do cliente no /config, caixa Notificações × Criar, prints reais). Já inclui o apps-telas: um PR só do engenheiro-apps a partir do apps-bko.
  Onda D: testes roda o `equipe-acesso` sobre a cadeia inteira e tira da lista do defeito as duas rotas de senha; corretor; design-de-marca nos prints reais; revisão final; liberar v0.3.44. Riscos registrados: a lista fixa de funções do /config na 0110 (fora da lista = só Master/Administrador) e a publicação casada com a API nova. Regra confirmada: ninguém inativa nem muda o perfil da própria conta (403 HIERARQUIA, `propria_conta`).
- **v0.3.45 — T-0166 fase 1, tela de Integração** (simulação aprovada; decisões T66, T66b, IN1–IN3, EP1, CT1, EN1–EN4, EI1–EI4, TS2 "Ainda não integrado" para Tabela escalonada/Transportadoras/Rotas, TS3 "Aguardando 1ª nota" para Títulos/Notas). Tarefa e quadro: `nuvem/T-0166-gerente-projetos`. Entra **depois** da v0.3.44 (o IN3 usa a matriz de perfis; quem entrar por último põe as 6 funções novas em `permissao_da_funcao`). Bloco único, PR com exceção de vários donos (doc 07), nesta ordem:
  1. banco-dados `nuvem/T-0166-banco-dados-fase1` @ 0c35365d (0111–0115 e 0117 para o IN3; a 0112 do catalogo_no só vai junto com o lote do engenheiro)
  2. engenheiro-software `nuvem/T-0166-engenheiro-software-fase1-b` @ c96884ca (SDK com catalogo_no, frase "ZERAR", POST revogar)
  3. modulo-cadastros `nuvem/T-0166-modulo-cadastros-fase1-c` @ 0a58a6d3
  4. modulo-pedido `nuvem/T-0166-modulo-pedido-fase1` @ 33370eca
  5. modulo-integracao-fdv `nuvem/T-0166-modulo-integracao-fdv-fase1-c` @ 494af3fa
  6. testes `nuvem/T-0166-testes-fase1-b` @ c51c0fbb
  7. engenheiro-apps `nuvem/T-0166-engenheiro-apps-fase1-b` @ f7dfcc18
  Suíte integrada (montagem local do engenheiro, 7 lotes por cherry-pick) em 01/12 ~09h15: verdes lint, typecheck, typecheck:tests, db 940, cadastros 1045, integracao-fdv 716, SDK 581, api 478, pedido 561; vermelhos web 10 (frase antiga em 3 testes), tests/ 2 (fumaca-telas sem os 2 GETs da entrada; isolamento sem revogar/nome). Rodada de correção em branches novos: banco `-fase1-b` (sobre o main, conflito só em docs/banco/README.md), integracao-fdv `-fase1-d` (RD-2824/2825, situação da entrada no domain, TS2), testes `-fase1-c` (fumaça, isolamento, RD-2834, critério TS2), depois apps (RD-2826 a 2833, frase nos 3 testes, TS2) e nova montagem. 🔴 do engenheiro: a 0110 não põe as 6 funções novas da T-0166 em `permissao_da_funcao` e deixa `portal_testar` como editar; vai numa migração **0117** da T-0166 depois de a 0110 entrar no main (amarra a fase 1 à v0.3.44).
  **Heads após a rodada de correção (valem estes)**: banco `nuvem/T-0166-banco-dados-fase1-b` @ ad9df4ce (sobre o main; db 940) → engenheiro c96884ca → cadastros 0a58a6d3 (2 commits) → pedido 33370eca → integracao-fdv `-fase1-d` @ 0283a4f8 (RD-2824/2825 feitos; uma função de situação, selo e data para entrada e saída; TS2 `ainda_nao_integrado`; 719 verdes) → testes `-fase1-c` @ 97d662a7 (281 na montagem) → apps `nuvem/T-0166-engenheiro-apps-fase1-c` (em curso na pausa: RD-2826 a 2833, frase nos 3 testes, rótulos TS2, prints 390). Depois: nova montagem e suíte completa. Ponta solta para depois do PR: `envio_parado_motivo` no `CadastroIntegracaoFdv` do SDK (a tela lê do /cadastros).
  **Antes do PR**: corrigir os achados do corretor RD-2824 a RD-2834 (🔴 2824 contratos locais repetem o SDK; 2826 precedência da RN-INF-14 duplicada na web; 2829 Zerar pedidos fora do padrão; 2830 dois Revogar na entrada; 🟡 2825, 2827, 2828, 2832, 2833, 2834; 2831 pode ficar), aplicar TS2/TS3 (~45 min), rodar a suíte completa montada e a revisão final do engenheiro-software.
- **T-0166 fase 2** (menu Plataforma > Entidades com versões): simulação aprovada (`nuvem/T-0166-designer-ux-simulacao` @ 0261d1bf; o "Testar na v3" fica só no Ações ▾); ADR 0027 proposta em `nuvem/T-0166-engenheiro-software-adr` @ 8f44ac99 (premissas a confirmar com o Alexandre: validade do teste 24 h, título e nota fora até a F4, depósito jsonb de 64 KiB, numeração RN-PLT). ~55 h de agentes.
- T-0167 (v0.3.44): P4b, lista antiga do pedido (RD-2818) e sobras 🟡.
### FDV (aloirr/macuxifdv)
- **v1.0.48, prioridade**: login único em `fdv.macuxifdv.com.br` igual ao ERP (sem `/config/entrar`, `bko.`, `config.`; os antigos só redirecionam; a conta decide o destino; menus por perfil); casca, cabeçalho, rodapé e Integração iguais ao ERP; Plataforma com Auditoria, Empresas, Frases da carga, Integração, Notificações, Usuários (MN1 Comunicados → Notificações; MN2 Diagnósticos dentro de Integração; MN3 Frases da carga fica). Simulação antes do código. Agentes designer-ux, design-de-marca e corretor no padrão do ERP: governança, branch `alexandre/T-0221-agentes-padrao-erp` (pedir "autorizo o merge do PR #N no commit <sha>"). Estado da sessão de paridade nos branches `nuvem/T-0221-*` e `nuvem/T-0224-*`/`T-0225-*`.
- **TST-0019 (app Campo, defeito)**: o Alexandre disse "Apareceu a mensagem da versão desatualizada, mas depois sumiu sozinho e veio pra essa. Verifique". O aviso de versão some sozinho; o Início abre com as metas vazias e um carregando por cima, a Produtividade em "—" e o Sincronizar girando sem fim (última sincronização no dia anterior). Diagnóstico pedido à sessão do FDV: quem fecha o aviso, se a versão obrigatória bloqueia, sincronização antes da checagem de versão, falta de tempo limite e de erro, estado vazio. Perguntar ao Alexandre a versão instalada (Mais → Sobre).
- Paridade T-0221 (P4, P5, P9, P4b aprovados; trilha clicável); Play Store por último; teste instável em `pre-venda.db.test.ts`.
- Super-admin: `superadmin@macuxifdv.com.br`, senha redefinida em 01/12 (`producao — super-admin`, ref=v1.0.47).
### BAP Central (aloirr/bapcentral)
- **T-0069** (filtro de tempo e realizado no Painel Executivo; FT1–FT6 aprovados). Ordem dos PRs, **depois da T-0039** (#252, #254, #249, rascunho; o `testes/T-0039-transicao` conflita em tests/test_T0013): docs `gerente-projetos/T-0069-rn-filtro-tempo` @ de1b0bc → contrato `engenheiro-software/T-0069-contrato` @ 53d6729 → `modulo-rota/T-0069-visitas-por-dia` @ 6ca4347 → `modulo-farois/T-0069-nucleo` @ 2e55b07 → `engenheiro-dados/T-0069-cache` @ 9389d73 → `modulo-web/T-0069-painel` @ 8ee2491 (VERSAO acima da 0.20.0 do main) → `modulo-robo/T-0069-pacote` @ 52ce7cc (só depois da web) → `testes/T-0069-testes` @ 641c463. Rodada de correção em curso na pausa: revisor-ux 🔴 (tela 06 e comparativos nov/set), revisor-codigo 3 🟡 (du=0 no 1º DU; estado das visitas pelo supervisor; caminho no aviso), marca (`.bc3-selo.ok` → `--faixa-texto`), corretor RD-0324 a RD-0329; depois, reteste dos 4 pareceres. Os heads novos ficam nos mesmos branches ou em `-b`, com o estado no commit; trabalho não commitado vira `docs/status/T-0069-<dono>-wip.patch`.
### Simulador (aloirr/macuxifdv-simulador)
- v1.0.7 "Atualizar banco de dados": esperando a aprovação dos prints pelo Alexandre; depois Release com o .exe e pausa do Simulador.

## Trava conhecida (só no Claude)
- Diários `.coord/diario/<agente>.md`: o `coord dono` diz gerente-projetos, mas o guardião do Claude impede o gerente de escrever o diário dos outros e os donos não escrevem porque o `dono` diz gerente. No Codex não trava. Correção é de governança (donos.json ou guardião), com o "autorizo" do Alexandre.
- Recados do FDV: a gravação pela API dá 403; gravar por git no clone do `aloirr/macuxifdv-recados`.

## Regras do Alexandre que valem em tudo
Português do Brasil e horário de Manaus; toda resposta termina com a tabela "Código | Decisão | Minha recomendação" e um bloco para copiar; simulação limpa antes do código de tela; "MENOS É MAIS"; botões embaixo e juntos; "Ações ▾" por linha; Editar e "+ Novo" em janela; trilha clicável; nada de "Equipe Macuxi"; nada de endereço paralelo; app de iPhone fora do projeto; aviso no celular a cada versão no ar; segredos nunca em código, log, recado ou chat.

## Codex como agente único: regras para não travar
O Codex não roda os hooks do Claude (guardião de donos, de merge e do Graphify). Nada local bloqueia. Quem confere é o CI, e ele olha o **trailer**, não a ferramenta.
1. **Um commit por dono.** O Codex faz o papel de todos os donos. Cada commit leva só arquivos de um dono (`node scripts/coord.mjs dono <caminho>`) e termina com `Agente: <esse dono>`, um nome só, no último bloco da mensagem. Antes do push, rode `node scripts/coord.mjs verificar --por-commit origin/main..HEAD`, que deve dar 0 violações.
2. **Um PR por dono**, sempre que o PR ficar verde sozinho. Use `.coord/ferramentas/pr-limpo.sh` (cherry-pick sobre o main, squash com o trailer certo).
3. **Bloco de vários donos que só fica verde junto** (T-0165 e T-0166 do ERP): um branch só, um commit por dono, na ordem do bloco, com o main juntado por merge. Rode a suíte completa. O PR cai em "agente ambíguo" no passo "verificar donos do PR". O merge é **sem squash** (`gh api -X PUT repos/<repo>/pulls/<N>/merge -f merge_method=merge -f sha=<head>`), para o CI de push conferir cada commit pelo próprio trailer. Ele só sai com a frase do Alexandre: "autorizo o merge do PR #N no commit <sha> com o verificar vermelho".
4. **Governança** (`.claude/**`, `.coord/donos.json`, `scripts/coord*.mjs`, `.github/**`, `render.yaml`, `CLAUDE.md`/`AGENTS.md` quando forem do Alexandre): PR próprio com `Agente: alexandre` e merge só com "autorizo o merge do PR #N no commit <sha>".
5. **Diários** `.coord/diario/<agente>.md`: cada commit escreve só o diário do próprio dono. O diário de outro dono vai no commit daquele dono.
6. **Recados**: `node scripts/coord.mjs enviar --de <dono> ...` no clone do repositório de recados (modo git). Fora do Claude Code não há variável de papel, e o `--de` vale para qualquer agente. `--de alexandre` só quando for a palavra dele.
7. **Produção**: workflows do ambiente PRODUCAO só a partir de tag (`ref=vX.Y.Z`); deploy só com "aprovo deploy vX.Y.Z". O liberar só aceita SHA do main com o CI de push verde (`.coord/ferramentas/liberar.sh`).
8. **Graphify**: no Codex é recomendado, não é trava. Abra só os trechos necessários.

## Pedidos do Alexandre depois da pausa (01/12/2026)
- **CR1 aprovado ("Cr1 sim")**: pedido FDV → ERP com crítica clara no FDV: número do pedido no ERP, situação, motivo por item em linguagem simples, data e ação (corrigir ou reenviar), sem campo vazio. Conferir antes o que já existe (status do pedido e da nota e cancelamento devolvidos ao FDV). Simulação primeiro; entra depois da v1.0.48.
- **TST-0020, tela Perfil do app Campo**: o Alexandre disse, literal, "Ridículo essa área de perfil do fdv. Revise com os agentes e corrija. Também o botão atualizar está por baixo dos botões do celular". Revisão com designer-ux, design-de-marca e corretor, simulação no tamanho real do celular antes do código. Problemas vistos nos prints:
  - "Verificar atualização" fica por baixo da barra de navegação do Android: falta a área segura (safe area) no rodapé, e isso vale para toda tela do app;
  - carregando flutuando por cima do nome e do conteúdo;
  - "Última sincronização" duas vezes, com valores diferentes (27/11 18:58 no alto e "18:58 · 0 na fila" embaixo); sincronização parada em 62%, com o botão girando sem fim (mesma causa do TST-0019: falta tempo limite e mensagem de erro);
  - informação técnica para o vendedor: "Simular aparelho sem sinal", "Servidor https://api…/v1 · Endereço definido nesta versão", "Diagnóstico mostrar" — sai da tela do usuário, ou vai para um modo suporte escondido;
  - botões soltos em vários lugares ("Meus módulos" sozinho num cartão, "Sair / trocar usuário" no meio, "Verificar atualização" no fim): pela regra "botões embaixo e juntos", uma barra só no rodapé;
  - nome e e-mail longos quebrando; a versão aparece como "Campo-Oficial-v1.0.36".
- **AP1**: o aparelho do Alexandre está com o app **Campo 1.0.36**, e a versão no ar é a 1.0.46. Isso explica o aviso de versão desatualizada do TST-0019. Pedir que ele instale a 1.0.46 pela página Apps e teste de novo. O defeito do aviso que some sozinho continua valendo: a versão antiga tem de ser bloqueada ou avisada de forma fixa.

- **Decisões do Alexandre sobre o Perfil (01/12):** "PF1 sim / PF2 junto com a v1.0.48". As opções técnicas (simular sem sinal, servidor, diagnóstico) saem da tela do vendedor e vão para um modo suporte escondido. A correção do Perfil, junto com a área segura do rodapé em todas as telas do app, entra na v1.0.48.
