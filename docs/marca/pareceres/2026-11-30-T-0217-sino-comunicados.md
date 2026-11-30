# Parecer de marca — sino de notificações do BKO e Portal › Comunicados (T-0217)

- Data: 30/11/2026 (Manaus). Rodada única: só 🔴 segura; 🟡 e 🟢 vão para o lote do fim do dia (decisão do Alexandre).
- Escopo:
  - `nuvem/T-0217-designer-ux-kit-sino` @ `3f5d2f05`: `packages/ui/src/web/sino.tsx`, `notificacoes.ts`, `icons.tsx` (`IconSino`, `IconFoguete`, `IconChave`) e `docs/design/componentes.md` §5.7.
  - `nuvem/T-0217-engenheiro-apps-web` @ `9f2856fe`: encaixe no cabeçalho (`cabecalho-bko.tsx`), `/bko/notificacoes` (`notificacoes-bko.tsx`) e `portal/tela-comunicados.tsx`.
- Referência aprovada: `nuvem/simulacao-sino-rodape-download:docs/design/simulacoes/sino-rodape-download-cabecalho/` (LEIA-ME, `fdv-sino-1366.png`, `fdv-sino-cel-390.png`, `fdv-cabecalho-1366.png`; aprovação do Alexandre de 30/11, ~15h55).
- Evidência: diffs contra o `origin/main` e os 11 PNGs de `apps/web/docs/prints/sino-bko/` (sino fechado, painel aberto, Ver todas e Comunicados, em 1366 e 390).

## Resultado: **liberado** (sem achados de marca)

| Item | Conferência | Situação |
|---|---|---|
| A. Cor — ponto do sino na faixa | `bg-grafico-escuro` (Sol claro `#F59A52`) com aro `border-faixa` (Azul noite `#1E3350`); sol claro no Azul noite = 5,85:1 (manual §3). Igual à simulação | conforme |
| A. Cor — borda do sino na faixa | `FAIXA.trilho` `#3A4D68`, o mesmo tom aprovado para o trilho da entrada (manual §5), só contorno, nunca texto | conforme |
| A. Cor — ponto da linha não lida (painel claro) | `bg-grafico` (Sol laranja `#C2540A`) como marcador, papel previsto no manual §3; não é texto. Igual à simulação (`--laranja`) | conforme |
| A. Cor — painel, chips e botões | `bg-surface`, `border-line(-2)`, chip `bg-neutral-soft` (Névoa) com `text-accent-ink` (Azul noite, 10,99:1), texto `text-ink` / `text-ink-2`; "Ver todas" `primary` (Azul noite + branco, 12,77:1), "Marcar todas" `secondary`; "Retirar" `danger` do kit. Nenhum hex solto nos diffs de produção | conforme |
| B. Logo | cabeçalho com o logo negativo na faixa Azul noite, na borda (CAB-F1); portal com o logo negativo na faixa, como hoje. Sem esticar, recolorir nem sombra | conforme |
| B. Ícones | `IconSino` (mesmo `bell` do app), `IconFoguete` (lançamento), `IconInfo` (versão) e `IconChave` (aviso), todos no `Svg` de linha do kit, 22 px no sino e 18 px no círculo Névoa; nenhum emoji (há teste `nenhum emoji`) | conforme |
| C. Tipografia | título do painel 17/700; título da linha 15, 700 só quando não lida; texto 13; data e chip 12 (chip 700). Mesmos pesos da simulação e da escala do manual | conforme |
| E. Aplicações | sino 48×48, raio 12, ponto 12 px sem número; painel de 400 px ancorado no sino em 1366 e folha de baixo para cima em 390; Ver todas com o cabeçalho e a trilha "Notificações"; Comunicados no portal com a mesma faixa Azul noite e o corpo no Pérola | conforme |
| F. Voz | "Notificações", "Nenhuma notificação.", "Ver todas", "Marcar todas como lidas", chips "Lançamento", "Nova versão", "Aviso"; no portal "Publicar comunicado", "Retirar \"…\" do sino?". Curto, direto, sem jargão de marca | conforme |

## Notas encaminhadas (fora do escopo da marca, não catalogadas)

1. **Link cru na tabela de Comunicados** (`apps/web/components/portal/tela-comunicados.tsx`, linha do `c.link`): o print mostra "/bko" abaixo do texto. É texto de interface (excesso ou formato), para o `corretor-redundancias` e o `designer-ux` avaliarem; dono `engenheiro-apps`.
2. **Prints com "Rota não encontrada. Tentar de novo"** atrás do painel (`painel-aberto-1366.png` e `-390.png`): artefato do ambiente do print, não da marca. Para o reteste, o ideal é um print com o Início carregado; dono `engenheiro-apps`.
3. **"Marcar todas como lidas" em duas linhas a 390 px**: layout aceitável (alvo de 44 px mantido); se o `designer-ux` quiser, cabe "Marcar como lidas". Decisão de UX, não de marca.

## Pendências
Nenhuma da marca. Reteste no print do BKO e do portal do build, junto com o roteiro do testes.

## Adendo: cabeçalho do portal `config.` em 1280 px (30/11/2026)

- Escopo: `nuvem/T-0217-engenheiro-apps-sino` @ `24deaa0a`, `apps/web/components/portal/base.tsx` (`MolduraPortal`). A linha única do cabeçalho passa de 768 px para 1280 px (`md:` → `xl:`); abaixo disso ficam 2 linhas, com as abas roláveis e a ativa trazida à vista.
- Evidência: `apps/web/docs/prints/sino-bko/portal-comunicados-1366.png` e `portal-comunicados-390.png` desse branch.

### Resultado: **liberado** (sem achados de marca)

| Item | Conferência | Situação |
|---|---|---|
| B. Logo | `Marca naBarra` (logo negativo na faixa Azul noite, manual §2.1 e §6) sem mudança de arquivo nem de tamanho; `xl:shrink-0` impede que o logo encolha na linha única. A área de proteção (§2.3) segue livre até o separador e "Portal de implantação" em 1366 e em 390 | conforme |
| A. Cor | só tokens: `bg-faixa` (Azul noite `#1E3350`), `text-faixa-texto` (`#C9CED5`, 8,07:1) e aba ativa com texto e traço brancos, como antes. Nenhum hex solto no diff | conforme |
| C. Tipografia | abas 15/600 e "Sessão até" 13, iguais ao que já estava; só o recuo lateral da aba cai de 12 para 8 px a partir de 1280 px, sem mexer em peso nem tamanho | conforme |
| E. Hierarquia | 1366: logo, título do portal, abas, sessão e menu do usuário, na ordem de leitura e sem quebra. 390: logo e menu do usuário na 1ª linha, abas roláveis com a ativa ("Comunicados") visível e sublinhada, "Sessão até" embaixo. A aba cortada à esquerda é o sinal de rolagem, não defeito de marca | conforme |

Pendências da marca: nenhuma. Reteste no print do build, junto com o roteiro do testes.
