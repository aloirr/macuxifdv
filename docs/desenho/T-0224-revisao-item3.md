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
