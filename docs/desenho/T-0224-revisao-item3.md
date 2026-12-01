# T-0224, item 3: revisão final do engenheiro-software (campo de data e cabeçalho a 390 px)

Data: 30/11/2026 (noite, horário de Manaus). Revisor: engenheiro-software. Diff de cada branch contra o `origin/main`
(`git diff origin/main...<branch>`), lido com `git show`/`git diff`, sem checkout nem alteração de código alheio.

| Branch | Head | Dono (trailers e `coord dono`) | Veredito |
|---|---|---|---|
| `nuvem/T-0224-designer-ux-campo-data` | `7afbd95b3b2b37d481a3e903e2c0654c89451a81` | designer-ux (2 commits) | **Aprovado**, sem 🔴 e sem 🟡 no código |
| `nuvem/T-0224-engenheiro-apps-campo-data` | `53c3e1becac2f9a934a0428a23f48ac37235bfa4` | engenheiro-apps (3 commits) | **Aprovado com 🟡** (conflito com a T-0223, R-3) |
| `nuvem/T-0224-modulo-core-calendario-390` | `0a0655b26316cac4f85e385eb218ae7cca48fb1f` | modulo-core (2 commits) | **Aprovado**, sem 🔴 e sem 🟡 no código |

Nenhum 🔴. O que segue vale para o lote.

## O que foi conferido

- **Fronteiras (regra 1):** o `modulo-core` só importa `@macuxi/ui/web` e `@macuxi/platform-sdk` (sai o `../../lib/classes`
  do próprio módulo). O kit e o shell não importam módulo. Cada branch altera só arquivos do próprio dono (`coord dono`
  em todos os arquivos do diff).
- **Regra de negócio fora do web:** nenhuma. São só classes, CSS, formatação do cabeçalho e rolagem da faixa de abas. A
  inclusão e a remoção de feriado continuam nas mesmas funções (`incluirFeriado`, `onRemover`), e a API não mudou.
- **SDK, permissões e licença:** nada tocado em `packages/platform-sdk`, rotas ou `usePode`. No calendário, o "Remover" sai
  do `Button` e vai para o `MenuAcoes variante="linha"` com uma ação só. O kit desenha isso como a `AcaoEscrita`, com o mesmo
  `data-testid` `calendario.remover.<data>`, o mesmo `disabled` e o `aria-label` "Remover <feriado>". Os testes e o e2e
  que usam o test id continuam valendo. Os feriados nacionais continuam sem ação.
- **Tailwind:** as duas classes com variante arbitrária da `FilterBar`
  (`max-sm:[&>label:has(>input:is([type=date],...))]:w-full` e `max-sm:[&>label>input:is(...)]:w-full`) foram compiladas
  com o Tailwind 4 fora do repositório e geram os seletores esperados. O `@source` de `packages/ui/src/web` já está no
  `globals.css`.
- **CSS global (`globals.css`, `@layer base`):**
  - `min-width: 0; max-width: 100%` no `input` de data, mês, hora e data-hora: fica na camada base, então qualquer
    `min-w-*`/`max-w-*`/`w-*` utilitário vence (por exemplo, o `min-w-[120px]` do `TextField`).
  - `appearance: none` só dentro de `@supports (-webkit-touch-callout: none)`, que é só o Safari do iOS: o desktop e o
    Chromium não mudam. O `min-height: 1.5em` do valor evita o campo vazio sem altura no iOS.
  - `::-webkit-date-and-time-value { text-align: left }` atinge todo campo de data do BKO e do portal. Nas 12 ocorrências
    de `type="date|month|time"` do `main` (módulos, shell e kit), nenhuma usa `text-center`/`text-right`, então não há
    regressão. O seletor amplo é o pedido do item 3 ("do kit ou cru").
- **Acessibilidade:**
  - Abaixo de 640 px, a data do cabeçalho vira dois `span` visíveis ("Seg., 30 nov. 2026" e " - 15:45"). O leitor de tela
    lê a mesma frase de antes.
  - Na trilha, os níveis anteriores ficam `hidden sm:flex`: eles saem da árvore de acessibilidade no celular, e o
    `aria-current="page"` da tela atual continua. O caminho de volta ao grupo fica no menu de topo (`MenuEstreito`).
  - No calendário, o cabeçalho "Ações" passa a ser visível (antes era `sr-only`), como pede o item 14.
  - Não houve mudança de foco.
- **`MenuEstreito`:** o `useRef`/`useEffect` ficam antes do `if (!grupo) return null`, então a ordem dos hooks está
  correta. O efeito só mexe no `scrollLeft` da faixa (a rolagem da página não muda) e não faz nada quando o grupo está
  bloqueado (sem `aria-current`).
- **`dataHoraDoCabecalho`:** o campo `curta` sai e entram `diaCurto` e `hora`. O único consumidor é o `cabecalho-bko.tsx`,
  e não sobra nenhum uso de `.curta`. Os testes da função cobrem Manaus e a meia-noite (`00:05`).
- **Trailers e CI de governança:** os 7 commits trazem um único `Agente:`, igual ao dono do branch. Em `77372cc91` o
  `Agente:` vem antes do `Co-Authored-By`, e em `53c3e1bec` e `0a0655b26` vem colado ao `Claude-Session`. Isso **não
  bloqueia o CI**: o `agenteDosTrailers` (`scripts/coord-lib.mjs:556`, usado por `scripts/ci/agente-do-branch.mjs`) procura
  `^Agente:` em qualquer linha do corpo (regex multilinha), não só no último bloco. O squash junta as mensagens com o
  mesmo agente.
- **Testes:** cada branch traz o teste da própria regra. A `FilterBar` tem as classes travadas e o `className` aplicado. O
  `globals.css` tem as três regras travadas por leitura estática do próprio pacote. O cabeçalho tem teste unitário e e2e a
  390 px em três telas, e o `bko-menu-usuario.spec.ts` foi ajustado à trilha curta. O calendário tem o teste de
  `min-w-0`, rolagem, `w-full` no campo de data e "Ações".

## Achados

### 🟡 (corrigir antes do lote; não seguram este parecer)

- **R-1, prova do critério 2 no WebKit (dono: testes).** O critério 2 pede, a 390 px no Chromium **e no WebKit**, que
  nenhum campo de data passe da borda nas telas listadas (Calendário, Rotas, Painel, Trajeto, Farol, Metas, Plano RV,
  Pesquisa, Trade, Trilhas).
  - O que existe hoje: o e2e novo mede só o cabeçalho, a medição do designer-ux foi feita só no Chromium (mensagem do
    `77372cc91`), e as regras do iOS (`@supports (-webkit-touch-callout)`) não são exercitadas por nenhum teste.
  - O que falta: o testes mede essas telas nos dois motores e anexa o resultado ao roteiro, antes do lote.
  - Não é defeito do código: é a prova que ainda falta.
- **R-2, lint, typecheck e testes na sessão (donos dos 3 branches).** Esta sessão não tem `node_modules`, então a revisão
  não rodou `pnpm lint`/`typecheck`/`test` nem `apps/web` e2e.
  - Cada dono declara na entrega que rodou os scripts do CI nos pacotes tocados: `packages/ui`, `apps/web` (inclusive o
    `bko-cabecalho-390.spec.ts` e o `bko-menu-usuario.spec.ts`) e `modules/core`.
  - Regra R-20261111-155339.
- **R-3, conflito com a T-0223 (dono: engenheiro-apps).** O `git merge-tree` do
  `nuvem/T-0224-engenheiro-apps-campo-data` com o `nuvem/T-0223-engenheiro-apps-ordem` dá **CONFLITO** em
  `apps/web/components/app-shell.tsx`, no `MenuEstreito`.
  - Causa: a T-0223 apaga `const divisa = indiceDaDivisa(grupos)` (e o import), e a T-0224 insere a rolagem da faixa logo
    abaixo dessa linha.
  - Resolução: manter o bloco `faixa`/`useEffect` da T-0224 e a remoção da `divisa` da T-0224 e da T-0223.
  - Pela ordem da tarefa, a T-0223 entra antes, então quem entra em 2º faz merge do `main` e resolve.
  - Os outros pares não conflitam:
    - `designer-ux-campo-data` com `T-0223-designer-ux-ordem-alfabetica` (que também mexe em `ui.tsx` e `componentes.md`)
      e com `T-0222-designer-ux-sino-balao` (que também mexe em `componentes.md`): sem conflito;
    - `modulo-core-calendario-390` com `T-0223-modulo-core-ordem`: sem conflito;
    - os três branches da T-0224 entre si: sem conflito.
  - A T-0222 não mexe em `cabecalho-bko.tsx`: o sino fica em `packages/ui/src/web/sino.tsx`, e o cabeçalho só recebe o
    nó pela prop `sino`. Não há conflito.

### 🟢 (sugestões)

- **S-1, referência a teste de outro branch (designer-ux).** O `docs/design/componentes.md` cita o
  `apps/web/lib/campo-data-shell.test.ts`, que só existe no branch do engenheiro-apps. Basta que os dois entrem no mesmo
  lote. Se o kit entrar sozinho, a referência fica quebrada até o merge do shell.
- **S-2, altura do campo no calendário (modulo-core).** O `CLASSE_CAMPO` do kit tem 42 px. O `CLASSE_CAMPO_BKO` do Core
  tinha 44 px e continua no "Almoço padrão" da mesma tela de Parâmetros › Calendário: são 2 px de diferença entre painéis.
  O próprio `modules/core/web/lib/classes.ts` diz que a troca passa pelo designer-ux e pelo design-de-marca, e a marca
  confere no print.
- **S-3, rolagem da faixa ao redimensionar (engenheiro-apps).** O efeito do `MenuEstreito` roda quando mudam a tela e o
  grupo, mas não quando o aparelho gira. Ao girar, a aba ativa pode ficar cortada até a próxima navegação. Isso não
  segura o lote.
- **S-4, mensagens de commit antigas.** O `2e20d782d` ainda cita a `CLASSE_CAMPO_DATA`, que saiu no `7afbd95b3`. O squash
  pode usar o título e o corpo do último commit.

## Conclusão

Os três branches estão aprovados pela engenharia, **sem 🔴**. Antes do lote, são preciso:

- o merge do `main` com a resolução do R-3 no branch do engenheiro-apps, se a T-0223 entrar antes;
- a prova no WebKit do R-1, pelo testes;
- a declaração de lint, typecheck e testes do R-2, pelos donos.

## Revisão 2 (30/11/2026, noite de Manaus)

Escopo: só os commits novos desde a revisão acima (`ee15ed47d`), lidos com `git show`.

- `33a19557d` (`nuvem/T-0224-designer-ux-campo-data`): `CLASSE_ACOES_CABECALHO` no `PageHeader`.
- `9695fb37d` e `d504c8bf3` (`nuvem/T-0224-engenheiro-apps-campo-data`): data curta sem o ano, e `abas` nas
  dependências do efeito do `MenuEstreito`.
- `62e7743dc` (`nuvem/T-0224-testes-item3`): e2e `tests/e2e/web/campo-data-390-t0224.spec.ts`.

### Veredito por branch

| Branch | Head | Veredito |
|---|---|---|
| `nuvem/T-0224-designer-ux-campo-data` | `33a19557d` | aprovado, com o 🟡 R2-1 |
| `nuvem/T-0224-engenheiro-apps-campo-data` | `d504c8bf3` | aprovado, com o 🟡 R2-2 (conflito com a T-0223) |
| `nuvem/T-0224-testes-item3` | `62e7743dc` | aprovado, só 🟢 |

Nenhum 🔴.

### Análise

- **`PageHeader` e as outras telas.** O `PageHeader` é usado em 26 pontos de `apps/web` e `modules/*/web`.
  - A mudança só acrescenta `max-sm:min-w-0 max-sm:max-w-full`. Acima de 640 px, a classe é a mesma de antes.
  - No celular, a linha de ações já descia para baixo do título pelo `flex-wrap` do contêiner. Agora ela também fica
    limitada à largura da tela, e os botões quebram linha.
  - Só muda o visual das telas cujas ações passavam de 390 px (Metas: `scrollWidth` 610). Nas outras não muda nada.
  - O `min-w-0` não tem efeito junto com o `shrink-0`: quem segura a largura é o `max-w-full`. É inofensivo.
- **Data curta sem o ano.**
  - `diaCurto` virou "Seg., 30 nov.". O ano continua na data longa (acima de 640 px).
  - O teste unitário e os dois e2e (`bko-cabecalho-390` com regex e `scrollWidth <= clientWidth`; `bko-menu-usuario`)
    foram ajustados no mesmo commit, e os prints foram refeitos.
  - Sem efeito em contrato nem em dados.
- **`abas` nas dependências do efeito do `MenuEstreito`.**
  - Não há risco de laço de render: `abas` é uma string (os `href` unidos), comparada por valor, e o efeito não chama
    `setState`. Ele roda de novo só quando a lista de abas do grupo muda de fato.
  - Não há risco de rolar a página sem querer: o efeito só altera o `scrollLeft` da própria faixa (`faixa.current`), sem
    `scrollIntoView` nem rolagem do documento.
  - A causa está certa: os módulos efetivos chegam depois do Core, e as abas de Aprovações e Pedidos entram antes da ativa.
  - Os casos `/rotas` e `/visitas` do e2e falham sem a correção, segundo o commit.
- **e2e do testes.**
  - Segue o padrão dos `tests/e2e/web/*` (igual ao `sino-t0217.spec.ts`): `_portal-comum` (`json`, `semDevOverlay`,
    `UMA`), `next dev` no modo falso na porta `PORTAL_PORTA`, a API pelo `ctx.route` e a sessão pelo `addInitScript`.
  - Está no `testDir` `./tests/e2e` do `playwright.config.ts` da raiz (`workers: 1`, `retries: 0`, 120 s). Não entra
    no CI do PR, como os outros e2e do portal.
  - Os `expect.soft` reúnem todas as falhas da tela numa execução, e a mensagem diz o elemento que passa da borda.
    Isso é bom para o diagnóstico.

### 🟡 (corrigir antes do lote)

- **R2-1, JSDoc fora do lugar (designer-ux), `packages/ui/src/web/ui.tsx:17-25`.** A constante nova entrou entre o
  JSDoc do `PageHeader` ("Cabeçalho da página (revisão do BKO §P1)…") e a função. O comentário do `PageHeader` passou a
  documentar a `CLASSE_ACOES_CABECALHO`, e a função ficou sem documentação. Correção: mova a constante, com o JSDoc
  dela, para antes do JSDoc do `PageHeader`.
- **R2-2, conflito com a T-0223 (engenheiro-apps), `apps/web/components/app-shell.tsx:~387-399`.**
  - O `git merge-tree` de `origin/nuvem/T-0223-engenheiro-apps-ordem` com o `d504c8bf3` dá conflito de conteúdo. A
    T-0223 apaga a linha `const divisa = indiceDaDivisa(grupos);`, que fica colada no bloco `faixa`/`abas`/`useEffect`
    da T-0224.
  - Resolução: fique com o bloco da T-0224 inteiro (`faixa`, `abas` e o `useEffect` com `[ativo, grupo?.id, abas]`), sem
    a linha `divisa`, e confira os imports de `useRef`/`useEffect`.
  - Quem entrar por último faz o merge do `main` no próprio branch, sem rebase e sem force push. Depois roda de novo o
    `bko-cabecalho-390` (Rotas e Visitas). Isso atualiza o R-3.
  - `ui.tsx`: o `33a19557d` com a `T-0223-designer-ux-ordem-alfabetica` não tem conflito (merge-tree limpo). Com o
    `main` atual, os dois heads da T-0224 também não têm conflito.

### 🟢 (sugestões)

- **S2-1, rolagem da faixa refeita (engenheiro-apps).** Se as abas mudarem com a tela aberta (licenças recalculadas), a
  faixa volta para a aba ativa e desfaz uma rolagem manual do usuário. Isso é raro e aceitável.
- **S2-2, prints novos (engenheiro-apps).** Os casos `operacao-rotas` e `operacao-visitas` geram prints com
  `E2E_PRINTS=1`, mas eles não foram commitados em `docs/prints/cabecalho-bko-390/`. Gere-os, se a pasta precisa ter
  todos os casos.
- **S2-3, seletor da FilterBar pela classe (testes e designer-ux).** O `FILTER_BAR`
  (`div[class*="max-sm:[&>label:has("]`) depende do texto da classe Tailwind. Se a classe mudar, o teste cai com
  barulho (`naBarra` diferente do esperado), não em silêncio. Um `data-barra-filtros` na `FilterBar` do kit deixaria o
  seletor estável. O pedido vai ao designer-ux.
- **S2-4, espera fixa (testes), `campo-data-390-t0224.spec.ts:214`.** O `waitForTimeout(300)` pode virar um
  `expect.poll` sobre o `scrollWidth`. E o `ctx.close()` pode ir para um `finally`, para não deixar o contexto aberto
  quando um `throw` interrompe a tela.
- **S2-5, sobreposição com o e2e do engenheiro-apps.** As verificações do sino, do menu do usuário e da aba ativa
  repetem o `apps/web/e2e/bko-cabecalho-390.spec.ts` nas 13 telas. A repetição é aceitável, porque aqui as telas são
  outras. Fica para o corretor-redundancias julgar.

### Conclusão da Revisão 2

Sem 🔴. Antes do lote, faltam o R2-1 (designer-ux) e a resolução do R2-2 no merge com a T-0223 (engenheiro-apps). Os
pontos que a primeira revisão deixou para antes do lote continuam valendo (R-1 no WebKit e R-2 com as declarações).
