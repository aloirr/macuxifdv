# T-0218 — Apps Macuxi no BKO: parecer de UX (designer-ux, 30/11/2026)

Rodada única de revisão (dono do produto, 30/11 16h15): só 🔴 segura; 🟡 e 🟢 vão para o lote do fim do dia, com dono.

**Veredito: aprovado, sem 🔴.**

- Heads revisados:
  - `nuvem/T-0218-modulo-core-novidades` em `908c5d3d` (já com o SDK e o `QrCodigo`);
  - `nuvem/T-0218-engenheiro-apps-portal` em `a7cef9c9`.
- Integração só local (sem push): `origin/main` `9146fe7a` + os dois merges.
- Como rodou:
  - BKO em `next dev` com `NEXT_PUBLIC_PORTAL_FALSO=1`, no host `fdv.localhost`;
  - API do BKO interceptada no Playwright, com respostas do contrato `NovidadesAppsRespostaSchema` e `LinkDownloadAppSchema`;
  - portal no modo falso (`admin@uma.com.br`).
- Referência: simulação aprovada `docs/design/simulacoes/sino-rodape-download-cabecalho/` (`?v=download`, `download-1366.png`, `download-390.png`) e `docs/desenho/T-0218.md`.

## Conferido (ok)
- Hierarquia igual à da simulação:
  - título e uma frase;
  - destaque Azul noite (`bg-accent`) com o selo Sol claro (`accent-light`) e texto grafite;
  - um cartão por app;
  - "O que mudou na 1.0.44";
  - "Versões anteriores".
- Sem rolagem horizontal em 1366 nem em 390, em todos os estados.
- Alvos de toque: nenhum botão ou link da página nem das janelas abaixo de 44 px em 390. A exceção é o link do portal (🟡 2).
- Janela do link e janela da versão:
  - o foco entra no `Dialog`;
  - Esc fecha;
  - o foco volta à linha "Ver";
  - em 390 a janela vira folha de baixo para cima.
- Sem licença: o botão fica desativado, com o motivo visível (`aria-describedby`).
- Quem não administra: "Peça o link a quem administra a empresa" aparece uma vez só, sem botões.
- Ícones: os oficiais em `public/marca`; os do kit são `IconDownload`, `IconCopiar` e `IconChevronRight`. Nenhum emoji.
- Cores só por token. Contraste do texto secundário (`ink-2` #4A5562 sobre branco) de 7,4:1.
- A linha do Início fica logo depois de "Precisa de você", não é alerta e tem "Ver e baixar" secundário.

## 🔴
Nenhum.

## 🟡 (lote do fim do dia)

| # | Onde | Achado | Correção | Dono |
|---|---|---|---|---|
| 1 | `apps/web/components/portal/aba-empresa.tsx:65` | O texto do link do portal é só "Apps Macuxi". O admin não sabe que ali se baixa o app. | Texto: **"Baixar os apps"**, mantendo o `IconDownload`. Assim casa com o "Ver e baixar" do Início. O nome da página aparece no destino. | engenheiro-apps |
| 2 | `apps/web/components/portal/aba-empresa.tsx:64` | O link tem 42 px de altura, abaixo dos 44 px. | Acrescentar `min-h-11` à classe. | engenheiro-apps |
| 3 | `modules/core/web/components/apps-macuxi/janela-link.tsx:97` | A janela tem dois botões principais: "Baixar …apk" e "Fechar". A regra é um só principal por tela. | "Fechar" sem `variant="primary"` (secundário). | modulo-core |
| 4 | `modules/core/web/components/apps-macuxi/apps-macuxi-page.tsx:150-170` | "Versões anteriores" sai sem o cabeçalho Versão · Data · Destaque da simulação e do desenho §3 item 5. Em 390 o destaque é cortado com "…" ("ST e IPI vindos do…"). | Pôr a linha de cabeçalho das colunas. Trocar `truncate` (l. 162) por quebra de linha (`break-words`), como na simulação em 390. | modulo-core |
| 5 | `modules/core/web/components/apps-macuxi/apps-macuxi-page.tsx:82,90` | Em 390 o botão "Gerar link de download" fica com a largura do texto. Na simulação ele ocupa a largura do cartão. | `w-full sm:w-auto` no lugar de `self-start` até `sm`. | modulo-core |
| 6 | `modules/core/web/components/apps-macuxi/linha-apps-inicio.tsx:18-28` | Em 390 o texto "Apps Macuxi · versão 1.0.44 disponível" quebra em 3 linhas ao lado do botão. | Em tela estreita, o botão vai para uma linha própria, com largura total (`basis-full sm:basis-auto`). Também serve deixar o texto ocupar a linha toda. | modulo-core |

## 🟢
- `packages/ui/src/web/icons.tsx:37` está como `IconAlert =(p` (falta espaço). O Prettier aponta isso e arquivos de `apps-macuxi/`, mas não segura o lint. Corrigir no próximo toque. O `icons.tsx` é do designer-ux; os outros são do modulo-core.
- A janela da versão anterior mostra o título do destaque, mas não a frase (`destaque.texto`). Fica como está, porque a lista de novidades já explica a versão.

## Prints (escala 2)
Pasta `docs/design/telas/T-0218/`:
- `apps-admin-{1366,390}.png`;
- `apps-sem-licenca-{1366,390}.png`;
- `apps-nao-admin-{1366,390}.png`;
- `apps-janela-link-{1366,390}.png`;
- `apps-versao-anterior-{1366,390}.png`;
- `inicio-apps-{1366,390}.png`;
- `portal-empresa-apps-{1366,390}.png`.

Dados fictícios: v1.0.44 e anteriores, link assinado de exemplo.
