# Revisão técnica — kit de colunas da T-0224 (`packages/ui`)

- **Revisor:** engenheiro-software, 01/12/2026 (horário de Manaus).
- **Alvo:** branch `nuvem/T-0224-designer-ux-kit-colunas` @ `31e0286dc6530e71475c57fce3b8f772cb97e712`, diff contra `origin/main` @ `80a4cc7d5`. O commit é um só, do `designer-ux`.
- **Escopo:** API do kit (`fixa`, `acoesPresas`, `rotuloAoAbrir`, `semRolagem`, `RolagemDaTabela`, `BotaoAcoes`, `colunasDosCodigos`, `RodapeCadastro.linhasComAcoes`, `formaDoRodape`, `varianteDoMenu`, `acoesDaLinha`). Também: o alias `icone`, o `resumo` ignorado e o nome da 1ª coluna, que deixa de ser botão.

**Veredito: 🔴 bloqueia.** São dois 🔴: um de acessibilidade com regressão funcional e outro de e2e quebrados. Há ainda cinco 🟡 e quatro 🟢. A tipagem é compatível: os exports que saíram (`classeDaColunaCadastro`, `CLASSE_RESUMO_DA_LINHA`, `LARGURA_COLUNA_ACOES`) não são usados fora de `packages/ui`. O `verificar --por-commit` passa sem violações. O comportamento, porém, não é compatível.

## 🔴 Bloqueia

### 🔴1 — Linha com `aoAbrir` e com `acoes` perde o caminho pelo teclado (WCAG 2.1.1)
- **Onde:** `packages/ui/src/web/tabela-dados-componente.tsx`, em `acoesDaLinha`. A linha é `if (!acaoPrincipal && !acoesExtras && !acoes && aoAbrir) principal = { id: 'abrir', ... }`.
- **Problema:** antes, o nome na 1ª coluna era um `<button>` que chamava `aoAbrir`. Agora o kit só cria o "Abrir" quando a tela não tem nenhuma outra ação. Se a tela passa `aoAbrir` e `acoes` juntos, abrir o item fica só no clique do mouse no `<tr>`. Teclado, leitor de tela e toque sem ponteiro não chegam mais lá. Telas afetadas em `31e0286dc`:
  - `apps/web/components/portal/aba-integracao.tsx:462-463`: Conectores e Credenciais. O painel da credencial fica sem acesso pelo teclado.
  - `modules/catalogo/web/pages/fotos-lote-page.tsx:226-227`: o detalhe do lote.
- **Correção (no kit, dono `designer-ux`):** quando há `aoAbrir` e não há `acaoPrincipal`, criar sempre o "Abrir" (`rotuloAoAbrir`) como principal, haja ou não `acoes`/`acoesExtras`. Incluir um teste com `aoAbrir` + `acoes` em `tabela-colunas.test.ts`.

### 🔴2 — e2e que quebram sem ajuste (ninguém ajustou junto)
O kit muda o que esses testes clicam. Pelo protocolo, a `tests/` e a `apps/web/e2e` precisam mudar no mesmo lote, por recado aos donos (`testes` e `engenheiro-apps`), antes do merge.

**`tests/e2e/kit-cadastro/kit-cadastro.spec.ts`** (página de `pagina.ts`: `acaoPrincipal` com testId `editar.<id>`, `acoesExtras` com 1 ou 2 ações):

| Linha | Teste | Por que quebra |
|---|---|---|
| 54-62 | tela cheia a 390 px | `editar.t1` fica dentro de `hidden md:inline-flex`. A 390 px não está visível e o `click` estoura o tempo. |
| 109-121 (estreito) | rodapé fixo | Clica em `editar.t40` a 390 px, pelo mesmo motivo. |
| 134-143 | "Editar" e "Ações ▾" na mesma posição | No `estreito`, `boundingBox` de `editar.*` é `null` ("sem caixa"). |
| 145-169 | "Ações ▾" pelo teclado (1366) | (a) O 1º item do menu agora é a cópia do "Editar" (`editar.t4.menu`), não `duplicar.t4`, então toda a sequência ↑ ↓ Home End muda. (b) `excluir.t2` (1 ação) não aparece mais escrito, só dentro do menu, que está fechado. |
| 215-240 | alvo ≥ 44 px a 390 | Mede `editar.t1` (oculto) e `excluir.t2` (não existe com o menu fechado). |

**`apps/web/e2e/portal-integracao.spec.ts:41-49`** (`abrirPainel`): clica em `getByRole('button').first()` dentro da linha `integracao.conector.<id>`. Esse era o botão do nome. Agora é o "Ações ▾", que abre o menu, e o painel nunca aparece. Quebra a 1280 e a 390 px. Com a correção do 🔴1, a 1280 px o 1º botão passa a ser o "Abrir", mas a 390 px ele continua oculto: o helper precisa usar o testId do "Abrir" ou o item do menu.

**Conferidos e sem quebra:** `portal-zerar.spec.ts`, `tests/e2e/bko/integracao-simples.spec.ts:547` e `portal-integracao.spec.ts:29-39`. O `*.acoes.<id>` continua sendo um menu com os mesmos itens. Também não quebra `menu-parametros.spec.ts:416` (`fotos-pdv.editar`), que é tabela crua e não usa o kit. Os testes unitários `apps/web/components/portal/aba-integracao.test.tsx:162-164` só conferem que o testId `*.acoes.*` existe, e ele continua existindo. Ficaram de fora desta varredura os e2e que clicam pelo nome da pessoa ou do produto (`getByRole('button', { name: <nome> })`). O `testes` precisa rodar a suíte BKO inteira na sessão.

## 🟡 Corrigir

1. **"Não fecha em 400 ms"** (`menu-acoes.tsx`, efeito do `aberto`, `abertoEm`/`sair`):
   - O menu é `position: fixed`, com a posição calculada ao abrir. Se a tabela rola (o motivo da janela de 400 ms), o menu fica parado e solto do botão.
   - A janela também depende do tempo: em aparelho lento, ou com rolagem suave acima de 400 ms, o menu fecha sozinho.
   - Correção: na rolagem, recalcular `posicaoDoMenu` num `requestAnimationFrame`. Fechar só quando o botão sai da área visível, sem depender de relógio. Se a janela de tempo ficar, levar o 400 para uma constante nomeada e testada.
2. **Rolagem sem limite de frequência** (`rolagem-da-tabela.tsx`, `marcar`):
   - Cada evento de `scroll` grava `dataset` no quadro e depois lê `getBoundingClientRect`, o que força o recálculo de layout.
   - Em seguida, percorre **todas** as células `[data-presa]` (linhas × presas) gravando ou apagando `data-borda`. Em lista de 500 linhas com 3 presas, são cerca de 1.500 escritas no DOM por evento.
   - Correção: agrupar a marcação num `requestAnimationFrame`, gravar só quando o valor muda (guardar a borda anterior) e calcular a borda por `scrollLeft` × deslocamentos medidos no `medir`, sem `getBoundingClientRect` dentro do laço.
   - Em `useLayoutEffect` sem dependências, o `medir` roda a cada render, inclusive a cada tecla na busca. Ele lê `getComputedStyle` e `getBoundingClientRect` de cada título preso. Basta o `ResizeObserver` mais uma dependência na quantidade de linhas e colunas.
3. **P4b fora da `ListaCadastro`**:
   - `modules/catalogo/web/pages/catalogo-page.tsx:278` monta `<RodapeCadastro acoes={acoesPagina}>` à parte, sem `linhasComAcoes`. A tabela dessa página tem ação por linha, então pela P4b as 2 ações deveriam ir no "Ações ▾", mas saem lado a lado.
   - O padrão `false` falha em silêncio. Duas saídas: tornar o campo obrigatório quando o rodapé é usado fora da `ListaCadastro`, ou mandar recado ao `modulo-catalogo` e varrer os outros `RodapeCadastro` soltos.
4. **Testes que faltam** (`tabela-colunas.test.ts` só confere a árvore, sem DOM):
   - nenhum teste de `RolagemDaTabela` (`medir`/`marcar`), nem do fechamento do menu (Esc, clique fora, rolagem e a janela de 400 ms);
   - nenhum caso de `aoAbrir` + `acoes` (o 🔴1).

   Os pontos com DOM ficam para o e2e do kit, que hoje está quebrado (🔴2). As funções puras novas (`formaDoRodape`, `varianteDoMenu`, `colunasPresas`, `indiceDaIdentificacao`, `acoesDaLinha`) estão cobertas.
5. **Documentação desatualizada**: `docs/design/componentes.md:455` ainda lista `classeDaColunaCadastro` entre as funções puras, e ela foi removida.

## 🟢 Sugestões

1. **Trailer `Agente:` fora do último bloco:**
   - A mensagem tem `Agente: designer-ux` num parágrafo e, separado por linha em branco, o bloco `Co-Authored-By`/`Claude-Session`.
   - **O CI de PR não bloqueia.** O `verificar --base` e o `agente-do-branch.mjs` leem qualquer linha `^Agente:` (`scripts/coord-lib.mjs:560` e `:581`), e o `verificar --por-commit` deu OK.
   - Só o `brechas-governanca.mjs trailer` (push ao `main`) exige o último bloco, e apenas para caminhos de governança. Este diff não toca nenhum.
   - Ainda assim, pela regra do time (lição do #888), o `Agente:` deve ir no último bloco, junto do `Co-Authored-By`. Basta acertar a mensagem do squash.
2. **Rótulo do menu solto no cabeçalho:** `modules/promotor/web/pages/trade-page.tsx:100` usa `MenuAcoes rotulo="Mais ações"` sem variante. O botão agora mostra "Ações ▾", e o nome acessível ("Mais ações") não começa pelo texto visível (WCAG 2.5.3, nome no rótulo). Sugestão: usar `rotulo="Ações"` ou `variante="rodape"`, por recado ao `modulo-promotor`.
3. **`semRolagem`:** a principal escrita usa `hidden md:inline-flex`, que depende da largura da janela, mas a tabela `semRolagem` mora em gaveta e diálogo. Numa gaveta estreita em tela larga, "Editar" e "Ações ▾" disputam os 180 px. Melhor usar a consulta de contêiner (`@md/tabela:`), como a `prioridade`.
4. **`@deprecated`:** `resumo` e `variante="icone"` são ignorados sem aviso. Sugestão: abrir uma tarefa de limpeza com prazo (a varredura do README da simulação, item 2, já prevê isso) e remover os dois numa versão seguinte.

## Conferido sem achado

- **Fronteiras:** `packages/ui` importa só `../comum`, dentro do próprio pacote, e não depende de módulo.
- **Exports:**
  - `index.ts` exporta `rolagem-da-tabela`;
  - `classesDaAcaoEscrita` e `classesDoBotaoAcoes` deixaram de usar `Exclude<..., 'icone'>`, e ninguém fora do pacote usava esse tipo;
  - `variante="icone"` não aparece em nenhum módulo.
- **Menu:** `aria-haspopup`, `aria-expanded` e `aria-controls` estão mantidos. O texto visível "Ações" fica com `aria-hidden` e o nome vem do `aria-label` "Ações de <nome>", que começa pelo texto visível. As setas, Home, End e Esc são as mesmas de antes.
- **Bordas:** com `border-separate border-spacing-0`, as bordas continuam nas células (`th`/`td` com `border-b`), sem perda visual.
- **Ouvintes:** a `RolagemDaTabela` registra um ouvinte de rolagem passivo e um `ResizeObserver` por tabela, ambos removidos na desmontagem. Os ouvintes globais do menu existem só enquanto ele está aberto.

## Pronto quando

1. O 🔴1 está corrigido no kit, com teste.
2. Os e2e do 🔴2 estão ajustados pelos donos (`testes`: `tests/e2e/kit-cadastro/`; `engenheiro-apps`: `apps/web/e2e/portal-integracao.spec.ts`) e verdes na sessão, a 1366 e a 390 px.
3. Os 🟡 1, 2, 4 e 5 estão no mesmo lote. O 🟡3 pode ir por recado ao `modulo-catalogo`.

## Reteste — kit @ `c9e78ccfb`

- **Revisor:** engenheiro-software, 01/12/2026 (horário de Manaus).
- **Alvo:** `nuvem/T-0224-designer-ux-kit-colunas` @ `c9e78ccfba01be46daa31babf1ab98305fd7e4c7`. Commits novos depois do `31e0286dc`: `abe33c587`, `cb7203d69` e `c9e78ccfb`.
- **Na sessão, em `packages/ui` @ `c9e78ccfb`:**
  - `pnpm typecheck` (web e mobile) e `pnpm lint` limpos;
  - `pnpm test`: 76 arquivos e 852 testes verdes;
  - `verificar designer-ux --base 80a4cc7d5` OK e `grafo-turbo` OK.

**Veredito: 🟢 para o kit, sem 🔴 nem 🟡 em `packages/ui`.** O 🔴1 e os 🟡 1, 2, 4 e 5 estão resolvidos. O 🟡3 está encaminhado pela migração. O lote da T-0224 continua preso só ao 🔴2: os e2e ajustados precisam entrar junto e verdes na sessão, a 1366 e a 390 px.

### 🔴1 — teclado no "Abrir" (WCAG 2.1.1): resolvido
- `acoesDaLinha` (`tabela-dados-componente.tsx`) agora cria o "Abrir" (`rotuloAoAbrir`) sempre que há `aoAbrir` e nenhuma principal, haja ou não `acoes`. Com outras ações:
  - a partir de 768 px, fica escrito (`<testId>.abrir.<chave>`);
  - é sempre o 1º item do "Ações ▾" (`<testId>.abrir.<chave>.menu`).
- Sem outras ações, o "Abrir" é o item único do menu (`<testId>.abrir.<chave>`, sem `.menu`), pela decisão 13.
- **A 390 px fica alcançável:** "Ações ▾" (44 px, no Tab da linha), depois Enter, e o foco vai ao 1º item, que é o "Abrir".
- O teste está em `tabela-colunas.test.ts` ("`aoAbrir` com outras ações..."). Com isso voltam ao teclado as telas afetadas: `aba-integracao.tsx` (Conectores e Credenciais) e `fotos-lote-page.tsx`.

### 🔴2 — e2e: segue aberto, fora do kit
Os ajustes estão em andamento em outros branches e precisam entrar no mesmo lote:
- **`engenheiro-apps`:** `nuvem/T-0224-engenheiro-apps-kit-e2e` @ `347f39a10`. O `abrirPainel` usa `<tabela>.abrir.<id>` a partir de 768 px e `<tabela>.abrir.<id>.menu` a 390 px, o que está certo. Um detalhe: em `portal-integracao.spec.ts`, no ramo estreito, falta `await` antes do `.click()` (`if (estreito) (await acaoDaLinha(...)).click();`), e a promessa fica solta. Isso vai por recado ao dono.
- **`testes`:** `nuvem/T-0224-testes-kit-e2e` ainda não está no `origin`.

### 🟡 da revisão
1. **Janela de 400 ms: resolvido.**
   - Saiu o relógio. Na rolagem (captura) e no `resize`, um `requestAnimationFrame` recalcula `posicaoDoMenu`.
   - O menu fecha quando o botão sai da área visível, que é a janela cortada pelo quadro `[data-rolagem]`.
   - As contas são puras e testadas: `botaoNaArea` e `intersecao`.
2. **Rolagem: resolvido.**
   - Um quadro de animação por rolagem.
   - A borda sai de `bordaDaAreaPresa(scrollLeft, medidas)`, sem `getBoundingClientRect` no caminho da rolagem.
   - Só as células da borda antiga e da nova são escritas, e só quando a borda muda.
   - O `medir` roda ao montar, no `ResizeObserver` e quando `medida` ("linhas×colunas") muda. Não roda mais a cada render.
3. **P4b fora da `ListaCadastro`: encaminhado, sem correção no código.**
   - `componentes.md` §5.7.1 põe o `linhasComAcoes` na lista de migração "com cada dono".
   - Continuam sem ele os `RodapeCadastro` soltos com tabela de ação por linha: `catalogo-page.tsx:278`, `tabelas-preco-page.tsx:166` e `:330`, `clientes-page.tsx:70`, `plano-rv-page.tsx:519` e `trilhas-page.tsx`.
   - Não segura o kit. Segura a migração de cada tela, com os donos `modulo-catalogo`, `modulo-core` e `modulo-treinamento`.
4. **Testes: resolvido no que é puro.**
   - Coberto: `aoAbrir` + `acoes`, a principal sozinha, `acoes`/`acoesExtras`, `estadoDaRolagem`, `bordaDaAreaPresa`, `botaoNaArea` e `intersecao`.
   - O resto depende do DOM (Esc, clique fora, popover e sombra na rolagem) e fica para os e2e do 🔴2. O pacote não tem jsdom, e isso foi aceito.
5. **Documentação: resolvido.** O `classeDaColunaCadastro` saiu de `componentes.md`. A lista de funções puras e a dos test ids foram atualizadas.

O 🟢1 (trailer) também foi resolvido: os três commits trazem `Agente: designer-ux` no último bloco.

### `popover="manual"`: suporte, foco e Esc
- **Suporte:**
  - Chrome e Edge 114+ (mai/2023);
  - Safari 17+ (macOS e iOS 17, set/2023);
  - Firefox 125+.

  Os alvos (Chrome, Edge e Safari iOS recentes) estão cobertos, e não é preciso fallback dedicado. Sem suporte, o `showPopover` não existe e o atributo é ignorado: o menu fica `fixed` com `z-[55]`. Isso funciona, mas preso ao contexto de empilhamento da célula "Ações" (`sticky`). O único risco é visual: em iOS 16 ou anterior, as presas das linhas de baixo podem cobrir o menu.
- **Camada do topo sem portal: correto.**
  - O DOM fica dentro da linha, então a ordem do Tab, o `contains` do clique fora e o `stopPropagation` (o clique no item não chega ao `onClick` do `<tr>`) continuam valendo.
  - `inset: auto` e `margin: 0` anulam o centramento padrão do `[popover]`.
  - O `showPopover` roda em `useLayoutEffect`, antes da pintura, e o menu não pisca com `display: none`.
  - Ao desmontar, o navegador tira o elemento da camada do topo.
- **Foco:**
  - Ao abrir, vai ao 1º item ativo.
  - Esc e Tab fecham e devolvem o foco ao "Ações ▾", e escolher um item também devolve.
  - Clique fora e rolagem para fora da área fecham sem mover o foco, o que é esperado.
  - O `popover="manual"` não fecha sozinho com Esc nem com clique fora (é assim de propósito), e o kit trata os dois.
- **Leitor de tela:** `role="menu"` e `aria-controls` estão mantidos, e o popover não muda a árvore de acessibilidade.

### 🟢 Sugestões novas (não seguram)
1. **Sombra de linhas novas com a mesma contagem** (`rolagem-da-tabela.tsx`):
   - `data-borda` é escrito à mão nas células.
   - Se a lista troca de linhas sem mudar a quantidade (outra página, outro filtro com o mesmo total) e a tabela está rolada, as linhas novas ficam sem a sombra até a borda mudar ou o tamanho mudar.
   - Sugestão: entrar na `medida` a chave da 1ª linha, ou rodar `marcar(..., true)` num `useLayoutEffect` que dependa de `linhas`.
2. **Esc com todos os itens desligados:** o foco fica no botão, e o `onKeyDown` está só no menu. Nesse caso, Esc não fecha. É raro. Basta tratar Esc também no `BotaoAcoes` enquanto o menu está aberto.
3. **`acaoPrincipal` que devolve `null` com `aoAbrir`:** o kit cria o "Abrir". Isso está certo para o WCAG, mas a JSDoc diz "`null`: sem principal nessa linha". Vale escrever que, com `aoAbrir`, o `null` vira o "Abrir".
4. **`medir`:** grava `--presa-<i>` e lê a largura do título seguinte no mesmo laço. São alguns recálculos de layout por medida, só ao montar ou redimensionar. Para separar, basta ler todas as larguras primeiro e gravar depois.
5. Os 🟢2 (`trade-page.tsx`, "Mais ações") e 🟢3 (`semRolagem` com `md:` em vez de `@md/tabela:`) da revisão continuam valendo.

### Pronto quando (atualizado)
1. ~~🔴1~~ resolvido.
2. 🔴2: os e2e do `testes` (`tests/e2e/kit-cadastro/`) e do `engenheiro-apps` (`portal-integracao.spec.ts`, com o `await`) estão no lote, verdes na sessão a 1366 e a 390 px.
3. 🟡3: os `RodapeCadastro` soltos ganham `linhasComAcoes` na migração de cada tela.
