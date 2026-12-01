# Guia do visual do app — Campo e Gestão (T-0072)

> 2026-11-03 · designer-ux · referência aprovada: `docs/design/referencia-2026-11-03/Componentes.dc.html`
> Código: `packages/ui/src/mobile` (`tokens.ts`, `movimento.ts` puros; `base.tsx`, `movimento-rn.tsx`, `folha.tsx`, `valores.tsx`, `ui.tsx`).
> Importe sempre de `@macuxi/ui/mobile` (tela) ou `@macuxi/ui/mobile/puro` (lib pura, testes).

## 1. Identidade: marca v1 (T-0172; aprovada pelo dono do produto em 12/11/2026; manual `docs/marca/manual.md` §3 e §4)
| Token | Valor | Uso |
|---|---|---|
| `colors.accent` | `#1E3350` Azul noite | **ação**: botão principal, aba ativa (ícone e borda), seleção, foco, ícone de ação. Nunca encostado no grafite |
| `colors.accentInk` | `#1E3350` | texto de ação sobre claro: link, rótulo de ação, chip, aba ativa |
| `colors.onAccent` | `#FFFFFF` | texto e ícone sobre o Azul noite |
| `colors.accentSoft` / `accentTint` | `#DFE2E6` Azul suave | fundo do chip, do cartão em destaque e da opção marcada |
| `colors.grafico` | `#C2540A` | **só gráfico**: barra de meta e de share, contador, selo, marcador. Nunca texto sobre claro |
| `colors.graficoEscuro` / `accentLight` | `#F59A52` | gráfico e ação sobre o escuro (grafite e Azul noite) |
| `colors.faixa` / `faixaTitulo` / `faixaSub` | `#1E3350` / `#FFFFFF` / `#C9CED5` | cabeçalho da tela (§5.2) |
| `colors.ink` | `#16202A` | texto, botão secundário (borda), cartão escuro (recado), aviso no rodapé |
| `colors.ground` | `#F8F6F1` Pérola | fundo das telas |
| `colors.surface` | `#FFFFFF` | cartões, folha, barra de abas |
| `colors.lineStrong` | `#7A8593` Campo | borda de campo e controle (≥ 3:1 no branco, Pérola e Névoa) |
| `colors.ink2` / `ink3` | `#4A5562` / `#5B6673` | texto secundário / terciário (≥ 4,5:1 no branco e no Pérola) |

**Fonte do sistema** (R-20261115-110600, v1.0.13): famílias, pesos e escala estão no **[manual da marca §5](../marca/manual.md#5-tipografia)**,
que é a fonte da verdade (aqui não se repete a tabela). Este guia só diz qual token do kit cumpre cada papel.

- **App (`packages/ui/src/mobile`):** `fonte` dá só o peso, sem `fontFamily`: `body` (texto) · `medium` (rótulo, meta) ·
  `semibold` (ênfase, rótulo de campo, botão, valor, aba ativa) · `bold` (título) · `mono` (código). Estilos de texto `type`,
  por papel: `h1` número grande · `h1Small` título de tela, folha e diálogo · `saudacao` "Bom dia, Lucas." no Início do Campo
  e do Gestão (22/700, o mesmo de `h1Small`) · `h2` título de seção · `number` valor em destaque · `body` texto ·
  `bodyStrong` ênfase e título de linha · `sub` secundário · `small` legenda · `label` rótulo pequeno · `rotulo` rótulo em
  maiúsculas (quem precisa de largura ou linha própria usa `{ ...t.rotulo, <só o que muda> }`). Tamanhos: `ESCALA_FONTE`.
- **Rótulo de campo do app:** `RotuloCampo` (14/600 `ink`), e o campo inteiro (rótulo, entrada de 52 dp, erro) `CampoTexto`;
  o `CampoSenha`, a `ListaSuspensa` e o `Desconto` usam o mesmo `RotuloCampo`. Nenhuma tela monta rótulo de campo próprio.
- **Web (`packages/ui/src/web`):** `PageHeader` título de página · `Dialog`/`Drawer` título de diálogo · `Panel` título de
  seção · `KpiCard` valor · `CLASSE_CAMPO`/`CLASSE_CAMPO_BASE` campo · `Button` botão · `td`/`tdNum` célula ·
  `th`/`thNum` cabeçalho de tabela · `Badge` chip · `CampoFormulario` rótulo de campo. As pilhas ficam em `--font-sans` e
  `--font-mono` do `apps/web/app/globals.css` (o kit não usa `font-display`).
- **Campo de data, mês e hora (web, T-0224):** o `globals.css` do BKO faz todo campo desses tipos, do kit ou cru,
  caber na caixa e alinhar a data à esquerda. No celular (até 640 px), o filtro de data da `FilterBar` ocupa a linha
  inteira. Testes: `apps/web/lib/campo-data-shell.test.ts` e `campo-data.test.ts`.
- O teste `packages/ui/src/mobile/fonte-sistema.test.ts` segura a regra no kit (só tamanhos da escala, nada em 800/900, sem
  família de fonte).

### 1.1 Contraste da marca (vale para o app e para o BKO/portal)
Código: `packages/ui/src/comum/contraste.ts` (`MARCA`, `DESTAQUE`, `GRAFICO`, `FAIXA`, `FUNDOS`, `PARES_DA_MARCA`,
`PARES_DO_DESTAQUE`), testado em `contraste.test.ts`. Web: as classes em `packages/ui/src/web/cores.ts` (`CLASSES_DESTAQUE`); os
valores moram em `apps/web/app/globals.css` (`--color-accent*`, `--color-grafico*`, `--color-faixa*`) e o teste confere que são
os mesmos. Não há tema escuro; o "escuro" é o grafite dos cartões, do aviso no rodapé e do menu do BKO, e a faixa Azul noite.

**Regra:**
1. Ação é Azul noite: `accent` no preenchimento, `accentInk` no texto (`bg-accent text-white`, `text-accent-ink` no web).
2. O laranja é só gráfico (`colors.grafico`, `bg-grafico`). Texto laranja sobre claro é proibido; se for inevitável, `#8F3D06`.
3. Sobre o escuro, o laranja é o `#F59A52`.
4. Azul noite nunca encosta no grafite (1,29:1): sobre o grafite, o botão principal é branco com texto Azul noite (§3.1), e o
   foco do menu grafite do BKO não é `outline-accent`.
5. Nenhuma tela escreve `#1E3350`, `#C2540A` ou `text-accent` / `text-grafico` à mão: é 🟡 na revisão.

Mínimos WCAG 2.1 AA: texto normal **4,5:1**; texto grande (≥ 24 px, ou ≥ 18,66 px em negrito) **3:1**; ícone, borda e foco **3:1**.

Pares do manual §3 (`PARES_DA_MARCA`, razão conferida no teste):

| Par | Razão |
|---|---|
| branco no Azul noite | 12,77:1 |
| `#C9CED5` no Azul noite | 8,07:1 |
| Azul noite no Pérola | 11,82:1 |
| Azul noite no Azul suave | 9,83:1 |
| grafite no Pérola | 15,26:1 |
| `#4A5562` no Pérola | 7,03:1 |
| `#5B6673` no Pérola | 5,41:1 |
| `#9AA3B0` no grafite | 6,47:1 |
| laranja no Pérola (gráfico) | 4,26:1 |
| `#F59A52` no Azul noite (gráfico) | 5,85:1 |

Usos do kit além desses (`PARES_DO_DESTAQUE`): branco no laranja do contador 4,60:1; Azul noite no branco 12,77:1; `#4A5562` no
Azul suave 5,84:1; laranja no branco 4,60:1 (gráfico); `#F59A52` no grafite 7,56:1; `#F59A52` no trilho `#3A4D68` 3,94:1 (gráfico);
✓ `#7FD1A8` e erro `#F7A59C` na faixa 7,05:1 e 6,58:1.

**Proibidos** (o teste garante que continuam abaixo): texto laranja no Pérola (4,26:1), no grafite (3,58:1) e no Azul suave;
Azul noite no grafite (1,29:1).

BKO: o farol do meio (positivação 55 a 70%, integração até 10 p.p. abaixo da meta) tem o número em `text-warning` (6,60:1 no
Pérola) e a barra em `bg-grafico`; o botão principal passou de grafite a `bg-accent` (Azul noite).

## 2. Espaço, raio, sombra
- `space`: 2 · 4 · 8 · 12 · 16 · 20 · 24 · 32 (`xxs`…`xxxl`).
- `layout`: lateral da tela 20 · topo 28 · **entre blocos 14** · entre cartões 8 · dentro do cartão 12 · dentro da seção 18.
- `radius`: botão 52 → **14**; botão 44 → **12**; cartão **14**; seção (recado) **18**; folha **22**; chip de estado **pílula**.
- `shadow`: o app separa por **borda** (`colors.line`), não por sombra. Sombra só no que flutua: `shadow.folha`, `shadow.aviso`.
- Alvo de toque mínimo **48 dp** (`TOUCH`, `ALTURA.toque`). Visual menor (chip 36, passo 40, Desfazer 36) ganha `hitSlop`.
- **Linha densa (T-0089):** no Android o toque fora da borda do **pai** não chega ao filho, então `hitSlop` não vale quando o
  contêiner tem a altura do visual. Nas peças compactas (`Passo compacto`, `Segmentado compacto`, `CampoAjuste`, `EtiquetaFiltro`)
  o alvo é o próprio botão (≥ 44 × 44 dp) e o visual (30–32 dp) fica desenhado dentro. Peça nova nunca depende de folga.

### 2.1 ENXUTO E CONFORTÁVEL (regra permanente de revisão de tela; dono do produto, 30/11/2026, à noite; manual da marca §4.4)
Texto literal: "Nao tem necessidade tela tela grande toda. adicione ao agente de marca e ux design para valorizar o espaço
deixando o mais enxuto possivel, mas confortável e sem poluir".

Vale para toda tela nova ou refeita (Campo, Gestão, BKO, portal) e entra na revisão de UX (§8, item 11). Cada item violado é 🟡;
tela inteira "esticada" (blocos com altura ou largura sem conteúdo) é 🔴.
1. **Bloco só com a altura do conteúdo.** Nada de painel esticado para igualar o vizinho nem coluna com sobra embaixo.
2. **Campos curtos lado a lado**, e até **6 colunas de dados de leitura** numa linha (ficha, resumo). A 390 px, seletores curtos
   ("Todos", "Ativos") ficam 2 ou 3 por linha; busca e texto longo ocupam a linha.
3. **Campo do tamanho do conteúdo**: código, data, quantidade e identificador não ocupam a largura toda em tela larga.
   **Exceção do filtro de data** (T-0224 item 3, aprovada): abaixo de 640 px, o filtro de data da `FilterBar` ocupa a linha
   inteira (§1); de 640 px para cima vale a largura natural do campo.
4. **Sem faixa meio vazia**: título sozinho numa linha larga recebe os filtros ao lado; uma busca sozinha não ganha faixa própria.
5. **Uma barra de botões por bloco** (página: o rodapé fixo da T-0213; gaveta e diálogo: o pé).
6. **Espaçamento só pelos tokens** (§2: `space` e `layout`; no BKO, os do kit web). Número solto = 🟡.
7. **Sem rótulo redundante nem cartão dentro de cartão**: a lupa e o texto de exemplo dispensam o rótulo "Buscar"; o título da
   coluna não se repete na célula ("Ver", não "Ver log"); a unidade fica no título ou na célula, nunca nos dois; seção dentro de
   painel é título e filete, não outro painel.
Primeira aplicação: simulação da T-0224 (`docs/design/simulacoes/T-0224/README.md`, "Conferência ENXUTO E CONFORTÁVEL").

## 3. Botões em níveis — **um só principal por tela**
| Nível | Componente | Altura | Visual | Quando |
|---|---|---|---|---|
| principal | `<Botao nivel="principal">` · `Button variant="accent"` · `RodapeTotal` | 52 | Azul noite cheio, texto branco 16 | a ação que fecha a tarefa da tela: Enviar pedido, Começar a rota, Registrar check-in |
| secundário | `<Botao>` (padrão) · `Button variant="outlineDark"` | 44 (`alto` → 52 ao lado do principal) | branco, borda grafite 1,5 | alternativa real: Salvar orçamento, Ver rota |
| neutro | `<Botao nivel="neutro">` · `Button variant="ghost"` | 44 | Névoa `#ECEEF1` | Cancelar, Voltar, Fechar |
| perigo | `<Botao nivel="perigo">` · `Button variant="danger"` | 44 | rosa `#FDE8E6`, texto vermelho | Rejeitar, Excluir, Descartar |
| desabilitado | `desligado` / `disabled` | do nível | Névoa `#ECEEF1`, texto `#5B6673` (5,03:1) (sem transparência) | falta dado; diga o motivo perto ("Escolha a forma de pagamento") |
| ocupado | `ocupado` / `loading` | do nível | indicador no lugar do ícone, toque bloqueado | enviando; o texto muda ("Sincronizando…") |

Regras:
- Revisão conta os principais da tela: `nivel="principal"`, `variant="accent"`, `RodapeTotal` e o confirmar do `Dialogo`
  (este só vale dentro do diálogo). Mais de um = 🔴.
- Rótulo = verbo + objeto, até 3 palavras ("Enviar pedido", não "OK"). Sem ponto final. Sem caixa alta.
- Ação destrutiva pede `Dialogo` com `perigo` ("Descartar este pedido?" · Voltar | Descartar), ou `AvisoRodape` com Desfazer
  quando dá para voltar atrás. Prefira o Desfazer: é 1 toque a menos.
- `Button` mantém todas as props antigas; as variantes viraram níveis (accent = principal, outlineDark = secundário, ghost =
  neutro, danger = perigo). `outline` (borda cinza), `dark`, `success`, `locked` e `muted` continuam para os casos que já existem.

### 3.1 Botão sobre fundo escuro (`<Botao sobreEscuro>`; T-0072, marca v1 na T-0172)
Sobre o grafite (faixa "Em atendimento", `Cartao tom="escuro"`) e sobre a faixa Azul noite (tela de entrada), o mesmo nível muda só
de cor (altura, raio, fonte e regras iguais). O Azul noite some no grafite (1,29:1), por isso o principal fica branco:
| Nível | Visual sobre o escuro | Contraste do texto | Exemplo |
|---|---|---|---|
| principal | branco cheio, texto Azul noite | 12,77:1 | "Tentar de novo" (entrada) |
| secundário | só contorno `#C9CED5` 1,5, fundo transparente, texto branco | 16,48:1 no grafite | "Fazer checkout", "Continuar sem sincronizar" |
| neutro | só o texto branco, sem fundo nem contorno | 16,48:1 no grafite | "Ver cliente" |
| perigo | rosa com texto vermelho (igual ao claro) | ≥ 4,5:1 | "Rejeitar", "Excluir" |
| desabilitado | cinza-grafite `#34404D`, texto `#C9CED5` | 6,68:1 | falta dado |
- Um só principal por tela, como no claro.
- Tokens `NIVEIS_BOTAO_ESCURO`, `BOTAO_DESABILITADO_ESCURO`, `FUNDO_ESCURO` e `estiloDoNivel(nivel, { sobreEscuro })`;
  contraste testado em `tokens.test.ts`. Sem a prop, nada muda.

### 3.2 Texto sobre o grafite (cartão escuro, aviso no rodapé)
| Token | Valor | Contraste | Uso |
|---|---|---|---|
| `colors.surface` | `#FFFFFF` | 16,48:1 | texto principal e valor |
| `colors.darkMuted` | `#C9CED5` | 10,42:1 | rótulo, data, assinatura do recado |
| `colors.accentLight` | `#F59A52` | 7,56:1 | ação ("Desfazer") |
| `colors.successOnDark` | `#7FD1A8` | 9,1:1 | ícone e texto de ok |
| `colors.dangerOnDark` | `#F7A59C` | 8,5:1 (5,4:1 sobre `darkTrack`) | alerta: aviso do gatilho no cartão Minha RV (T-0082) |
- Nunca use `colors.danger` (`#A8261B`) nem `colors.success` sobre o grafite: ficam abaixo de 4,5:1. Nenhuma cor escrita à mão.
- O alerta vermelho sempre vem com a palavra ("Gatilho de Positivação ainda não atingido…"), nunca só a cor.

## 4. Cartões, chips e listas
- `Cartao` (`tom`): `padrao` (branco, borda), `destaque` (Azul suave com borda `#9AA3B0`: "Pedidos para aprovar"), `sucesso` (meta batida),
  `escuro` (recado do dia, raio 18), `suave` (dentro de outro cartão). `onPress` deixa o cartão inteiro tocável (afunda ao toque).
  `Card` antigo continua (raio 14).
- `ChipEstado`: **sempre com texto** (o componente não desenha nada sem texto). 28 dp; `pequeno` 24 dp dentro de cartão de lista.
  Tons e textos do pedido: `sucesso` Aprovado · `aviso` Aguardando aprovação (curto: "Aguardando") · `erro` Rejeitado ·
  `neutro` Na fila · `destaque` Orçamento (o tom `roxo` saiu do kit, RD-0235). `Badge` antigo virou pílula de 24 dp.
- `Badge` com `linhas?: 1 | 2` (MC-1790, T-0186): padrão 1 (pílula, texto cortado com "…"; quem já usa não muda). Use
  `linhas={2}` só em **coluna estreita de tabela** onde o estado não cabe numa linha, ex.: coluna Status (92 dp) do Histórico
  do Cliente 360 com "Devolvido parcial". Com 2 linhas: texto centralizado, lineHeight 16, paddingVertical 3, minHeight 24 e
  raio `radius.sm` (8), não pílula (pílula em 2 linhas vira um ovo). Regra pura em `formaDoBadge` (`componentes.ts`).
- Linha de lista: título 16/600, linha de apoio 14 `ink2`, valor 16/700 tabular à direita, chip no alto à direita.
- `LinhaAtalho` (T-0085): linha tocável que leva a **outra vista da mesma aba** ("Rascunhos (2)" em Pedidos, T-0141). Fundo
  `accentSoft` sem borda, raio 12, ícone e seta `accentInk`, rótulo 15/600 (até 24 caracteres), apoio 13 `ink2` (até 36);
  48 dp, 56 com apoio. Não é botão (não conta como principal) nem chip (não filtra). Uso e regra em `docs/design/pedido-v3.md`
  §F.1. O atalho "Ver por linha" do Catálogo e o ícone `arvore` saíram (T-0142: o Catálogo é a hierarquia, sem tela "Por linha").

### 4.1 Escolha e valores do Novo pedido (T-0089; spec `docs/design/novo-pedido-itens.md`)
- `ListaSuspensa`: rótulo 11/700 em maiúsculas em cima, campo de 48 dp (borda `lineStrong`, texto 15/600, seta ⌄), menu ancorado
  logo abaixo (acima se faltar espaço), opções de 48 dp, ✓ na marcada, rola acima de 5. **Opção desabilitada**: fundo
  `ground`, rótulo `inkDisabled` com cadeado, sem toque, e o `motivo` **na própria opção**, numa linha secundária abaixo do
  rótulo (T-0129): 12/16 em `ink2` (6,87:1 sobre `ground`, AA; o motivo não fica apagado, porque é o que a pessoa lê para
  resolver), até 2 linhas, 8 dp de respiro em cima e embaixo (opção de até 70 dp; `alturaDoMenu` reserva a altura e o menu rola
  se precisar). O rótulo continua só o valor ("30/60/90 dias", RN-VEN-25); o TalkBack lê "30/60/90 dias. Acima do prazo médio
  do cliente" com o estado desabilitado. A tela **não** repete o motivo em texto solto abaixo da lista. `falta` (§4.9) =
  borda `danger` e o texto curto embaixo; `desligado` = fundo `lineSoft`. Para Forma de pagamento, Prazo e filtros de 3 a 12 opções; 2 opções = `Segmentado`.
- `CampoAjuste`: desconto ou acréscimo **sempre aberto**, com o tipo ao lado (`TIPOS_AJUSTE`: Desc %, Desc R$, Acrésc %,
  Acrésc R$) num menu do mesmo tipo e o valor digitável à direita. Moldura de 30 dp, alvo de 44 dp.
- `Passo compacto`: caixa "− n +" de 100 × 30 dp num contêiner de 124 × 44 dp (− e + com 44 × 44 dp). Cada toque lê o número
  do momento (o "+" com o teclado aberto, bug do R-20261106-064754). `desligadoAumentar` tira só o "+".
- `Passo` com `decimal` (KG e M, ADR 0076, T-0196): o mesmo passo de 40 dp (alvo de 48 dp) das outras embalagens, para a
  troca UN | CX | KG na folha do item não mudar o tamanho do "− n +". Com `casas` > 0, teclado com vírgula, campo de 88 dp
  ("1234,5678"), até `casas` casas (máx. 4) e "+"/"−" de 1 em 1 na escala (1,25 → 2,25; o "−" que passaria do mínimo não
  mexe). Com `casas: 0` (trava fechada) o teclado é o numérico inteiro (`tecladoDoPasso`, ADR 0076 E4); se vier vírgula
  colada, ela fica à vista e `avisoSemCasas` aparece embaixo (12 pt, `danger`, como o erro do `CampoTexto`); ao sair do
  campo vale o inteiro ("1,5" → 1, nunca 15). Quem decide as casas é o módulo.
- `Segmentado compacto`: 30 dp de visual (o visual não estica até o alvo), 44 × 44 dp de alvo por opção e 6 dp entre elas; largura mínima
  `larguraSegmentadoCompacto(n)` (2 → 94, 3 → 144). UN | CX da linha 3 do item; Dia | Mês | Ano da folha. Num pai com `flex: 1`,
  a linha passa a ter 44 dp de altura de layout (o alvo entra no layout, não é folga).
- Crédito do cliente: a tabela do `pedido-v3.md` §A. `CartaoLeveMais`: uma linha tocável (≥ 56 dp) por item com
  a próxima faixa (`textosLeveMais`); sem item, não aparece.
- Token `colors.inkDisabled` `#5B6673`, o neutro de apoio da paleta (MC-1503 B, R-20261118-210515: o `#8A949C` não entra na
  paleta; 5,84:1 no branco, 5,41:1 no Pérola), só para texto de opção desabilitada, **sempre** com outro sinal (cadeado, sem toque).

### 4.2 Filtro da lista (T-0090; spec `docs/design/pedidos-filtro-periodo.md`)
- `BotaoFiltro`: funil de 48 dp ao lado da busca, com selo laranja do número de filtros fora do padrão.
- `EtiquetaFiltro`: pílula `accentSoft` de 32 dp ("Ontem ✕") num alvo de 44 dp; tocar remove o filtro.
- `FolhaPeriodo`: atalhos (aplica e fecha), "Escolher dia, mês ou ano ›" com Dia/Mês/Ano e "Limpar" (volta ao padrão).
  Comportamento puro em `eventoDaFolha` (`periodo.ts`). Ícones novos: `filtro`, `abaixo` (seta do campo), `subir` (Leve mais).
- **Regra geral do Campo:** ver `filtro-padrao-campo/spec.md` §0.

### 4.3 Regras da senha (T-0093, RN-CORE-32; spec `docs/design/portal-entrar.md` §5)
- `RegrasDaSenha` (web e mobile, mesma API): "A senha precisa ter" + 8 caracteres ou mais · Uma letra · Um número · Um caractere
  especial, ao vivo pelas `faltas` do Core (`faltasNaSenha`); ✓ verde cumprida, círculo vazio neutro faltando, ✕ vermelho com
  `destacar` (depois de tentar salvar). Leitor de tela: "ok"/"falta" por regra (web) e resumo em região viva ("Falta um número.").
  Nunca no login; o kit não recebe a senha. Textos e frases em `comum/senha.ts`.
- `CampoSenha` (web `@macuxi/ui/web` e mobile `@macuxi/ui/mobile`): o campo de senha único, com o olho só em ícone. Medidas,
  textos e comportamento: `campo-senha/spec.md`. Vale também no login; a lista de regras não entra no login.

### 4.4 Permissões e perfis (BKO; T-0111; tabela do perfil: `docs/design/telas/perfis-tabela-kit.md`, ADR 0073)
- Tabela do perfil: `TabelaPermissoes`, `GrupoPermissoes`, `LinhaPermissao`, `SeletorEscopo` e `CaixaMarcar` (`perfis-tabela-kit.md`).
- `Interruptor`: liga/desliga com "Sim"/"Não"/"Em parte" escrito, `role="switch"`, alvo de 44 px; trilho desligado em `disabled`
  (3:1 sobre branco), ligado em `ink`. Em toda página de permissões, liga/desliga é sempre interruptor; caixa fica para listas.
  O ligado é grafite (`ink`) de propósito: é estado, não ação; o Azul noite (`accent`) fica para o botão principal (MC-0018).
- `SeletorDePerfis`: caixas num `fieldset`, opção "todos" opcional, opção travada com motivo. `Cadeado`: regra no hover, foco e
  toque, e como descrição para o leitor de tela.

### 4.5 Formulário com abas: pendências, saída e salvar (T-0126; spec `docs/design/formulario-pendencias.md`)
> **T-0166 (12/11):** vale a **falta no campo, só na tentativa** (`formulario-pendencias.md` §0.0; peças no §4.9).
Vale para o app inteiro (Novo pedido; depois visita, pesquisa, cadastro). RN-CORE-36, RN-VEN-38, RN-VEN-30.
- `FolhaSairDoFormulario`: "Sair do pedido?" · Salvar pedido (`salvar`) · Salvar orçamento (`salvarAlternativo`) · Descartar
  (com `Dialogo perigo`) · Continuar editando, só com os rótulos (RD-0193; rótulos da v1.0.34, `formulario-pendencias.md` §2.2).
  Sem `salvar` = variante da RN-VEN-13. Toque fora = continuar editando.
- `FolhaRetomarRascunho`: depois que o sistema fecha o app, "Continuar pedido de <cliente>" ou "Descartar"; "Agora não" guarda.
- Parte pura (`pendencias.ts`): `eventoDaSaida`, `tituloDaRetomada`, `apoioDaRetomada`.
- Salvar fecha a tela em < 1 s com "Pedido salvo" ou "Orçamento salvo"; no Campo e no Gestão, o envio é o Enviar pedido das Ações
  (`pedido-v2.md` §2.3 e §2.5), e o pedido fica só leitura enquanto `na_fila` (spec §4).

### 4.6 Novo pedido v2: abas, Resumo, desconto, detalhe e histórico (T-0133; spec `docs/design/pedido-v2.md`)
RF-VEN-11, RF-VEN-05, RN-VEN-30, RN-VEN-18. Vale no Campo, no Gestão (pedido em nome) e, nas tags, no BKO.
- 4 abas **Venda · Itens (n) · Entrega · Resumo**; Resumo com `TabelaRotuloValor` (§4.10), principal "Salvar" (largura
  total; abre a escolha Orçamento / Pedido, com uma opção só grava direto) e Cancelar em texto (v1.0.34, `pedido-v2.md` §2.2–2.5).
- `DescontoCompacto`: o mesmo no item e no pedido; uma linha de 44 dp com o tipo (Desc %, Desc R$, Acrésc %, Acrésc R$), o
  valor sem − e + e o equivalente ao lado (`equivalenteDoAjuste`: "−R$ 0,20", "−1,0%", "+R$ 1,50/FD").
- `TagHistorico` / `HistoricoEmTags` (mobile e web, mesmos nomes): "Salvo · 08/11 10:35"; Rejeitado e Cancelado com o motivo em
  1 linha; autor só se não for o vendedor; status sem tag não aparece (`tagsDoHistorico`, `../comum/historico.ts`).
- `RodapeAcoes`: 1 principal (52 dp) e até 4 ações de ícone + rótulo curto (`rotuloCurtoOk`) numa linha de 48 dp; `MenuMais`
  (⋮, ícone `mais`) com a ação destrutiva e confirmação (Voltar do diálogo volta à folha).
- `Faixa` ganhou `apoio` (2ª linha); alertas da aba Venda com `alertaInadimplencia` e `TEXTO_CLIENTE_LIBERADO`.

### 4.7 Novo pedido v3: crédito em tabela, Rascunhos, "preço de" (T-0141; spec `docs/design/pedido-v3.md`)
- Crédito do cliente e totais da folha "Preços de hoje" em **`TabelaRotuloValor`** (§4.10), com `tom`, `carregando` e `rodape`.
  Sem dado = `VALOR_SEM_DADO` ("—", em `ink3`); nunca frase corrida para Limite, Disponível ou Prazo médio.
- Entrada **Rascunhos (n)** em Pedidos com o `LinhaAtalho`; selo "Some em 2 h" (aviso) nas últimas 3 h; selo do orçamento
  "Orçamento · preço de 09/11" (`destaque`, não vence).

### 4.8 Catálogo pela hierarquia (T-0142; spec `docs/design/catalogo-por-linha.md`)
- `ListaNiveis`: cabeçalho "Sistemas · Produtos", um cartão com linhas de 56 dp, contagem em negrito (700) à direita
  (`textoDaContagem`, "1.240"), seta; TalkBack `leituraDoNivel` ("Alimentos, 16 produtos").
- `Trilha`: item com `desligado` = nível pulado (um item só), em `ink2` e sem toque.
- Último nível: o `CartaoProduto` do módulo (o mesmo da busca), com "Serve em:" em até 2 linhas, "Equivale a:" e etiquetas em
  `Selo` neutro; não há outra lista de produtos (a tela "Por linha" saiu). "Oferece junto" só na ficha.

### 4.9 Falta no campo, Balao, CampoEscolha e fim da busca (T-0165, T-0166, T-0167; 12/11)
- **Falta no campo** (`falta.ts`, `falta-rn.tsx`; `formulario-pendencias.md` §0.0): `faltaVisivel(falta, { tentou, saiu })`
  decide se aparece (`vazio` só na tentativa; `invalido` ao sair do campo; `imediata` na hora, ex.: "Máx. 10,0%");
  `TextoDaFalta` (ícone `alert` 14 + 12,5/600 `danger`, 4 dp abaixo do campo) e `bordaDaFalta` (borda `danger` 2 dp).
  Sem fundo vermelho, faixa ou bolinha. `FALTA_OBRIGATORIO` = "Obrigatório".
- **`CampoEscolha`** (`campo-escolha-rn.tsx`; `pedido-v4.md` §5.6): campo 48 dp (borda `lineStrong`, raio 12, seta) que abre
  uma `Folha` com `CampoBusca` (sem acento e sem caixa, `filtrarOpcoes`), linhas de 52 dp (escolhida com ✓ `accentInk` sobre
  `accentSoft`) e a `opcaoFinal` sempre por último ("Outra (digitar)"). Props `falta` e `desligado` (mostra "—").
- **`ListaSuspensa`** (`suspensa.tsx`; Forma e Prazo da aba Venda): prop `falta` como no `CampoEscolha` (borda `danger` 2 e
  `TextoDaFalta` embaixo, "Obrigatório" depois da tentativa; RD-0170).
- **`Balao`** (`balao-rn.tsx`; `pedido-v4.md` §5.3 e §5.4): envolve o texto tocável; o toque abre o balão `ink` (texto branco,
  até 4 linhas, até 300 dp) logo abaixo, com a seta para o alvo (`posicaoDoBalao`; sem espaço embaixo, acima). Fecha com outro
  toque, ao começar a rolar e no Voltar. Sem `texto`, só o filho, sem toque.
- **`MostrarMais`** e **`NadaEncontrado`** (`busca-rn.tsx`; imagem `telas/T-0167-mostrar-mais.png`): "Mostrando 20 de 87" +
  botão secundário "+ Mostrar mais" (some com tudo à vista); "Nenhum produto com “agau”." + "Você quis dizer “água”?".
- **`BotaoEditar`** (`botao-editar-rn.tsx`; `pedido-v4.md` §5.8; R-20261112-082212): o lápis do item já no pedido.
  `tamanho="linha"` 44 dp (aba Itens, no lugar do "+") ou `"tabela"` 32 dp (fim da linha do Resumo), alvo de 48 dp nos dois.
  Prop `item` monta a leitura do TalkBack. Prop `tom` (pedido do dono do produto, 14/11/2026: cor mais viva, verde para dizer
  que o produto já foi adicionado; verde de situação do manual de marca §3):
  - `adicionado`: borda `success` 2, fundo `successBg`, ícone `success` (5,51:1 sobre o fundo; borda 6,43:1 sobre o branco).
    Padrão da `linha`: na aba Itens o lápis verde diz "já no pedido".
  - `padrao`: borda `accent` 1,5, fundo `accentSoft`, ícone `accentInk`. Padrão da `tabela`: no Resumo tudo está no pedido e o
    lápis só quer dizer "editar".
  Sem a prop, o tom sai do tamanho (`tomDoBotaoEditar`); o módulo não precisa passar nada.

### 4.10 Tabelas da ficha (RD-2355, T-0186; `tabela-ficha.ts` puro e `tabela-ficha-rn.tsx`)
Unificam a ficha do Cliente 360 e o detalhe do pedido/Resumo. Cartão `surface`, borda `line`, raio 12 (`TABELA_FICHA.raio`),
fio `lineSoft` entre as linhas, linhas de no mínimo 48 dp. Só tokens do kit.
- **`TabelaRotuloValor`**: quando a seção é uma lista de **pares** (Pagamento, Entrega, Crédito, Cadastro). Rótulo 14 `ink2`
  numa coluna fixa e valor 16 tabular; vazio vira "—" em `ink3`.
  Substitui a `TabelaValores` (RD-2370): também é a tabela do crédito do cliente (aba Venda) e dos totais da folha "Preços de hoje".
  `{ linhas: LinhaRotuloValor[]; larguraRotulo?: number /* 136 */; alinharValor?: 'esq' | 'dir' /* 'dir' */; carregando?; rodape?: { icone?: IconName; texto } | null; testID? }`.
  `LinhaRotuloValor = { id?; rotulo; valor; complemento?: ReactNode; tom?: 'erro' | 'sucesso'; testID?; testIDComplemento?; rotuloAcessivel? }`.
  `id` = chave e testIDs (`<testID>-<id>` na linha, `<testID>-<id>-valor` no valor; sem `id`, a chave é o rótulo). `tom`:
  `erro` em `danger` (disponível negativo, com "−R$" no texto), `sucesso` em `success` (queda de preço), sempre com o texto que diz o
  porquê (`aparenciaDoValor`, puro). Vazio ou "—" sai "—" em `ink3` e o TalkBack lê "sem dado". `carregando`: barra `lineSoft` de
  72 × 12 no lugar de cada valor (nada de "R$ 0,00" falso), TalkBack só com o rótulo e ocupado. `rodape`: linha 12 `ink2` abaixo
  do cartão (`<testID>-rodape`), ex.: ícone `sync` (sem sinal, `wifiOff`) + "Atualizado hoje às 05:38".
  `complemento` em **texto** = 2ª linha do valor (12 `ink2`, ex.: CNPJ abaixo do nome) e entra na leitura do TalkBack
  ("Cliente: Mercado Sol. CNPJ …"); como **elemento** fica à direita do valor (ex.: `BotaoCelula` de ligar). Ficha:
  padrão (136, à direita); pedido: `larguraRotulo={92}` e `alinharValor="esq"` (cliente e endereço longos).
- **`TabelaDados`**: quando a seção é uma lista de **registros com as mesmas colunas** (títulos, notas, histórico, itens).
  `{ colunas: ColunaTabela[]; linhas: LinhaTabela[]; testID? }`. Cabeçalho 12/600 `ink2`, gap 4 e borda 8 iguais no cabeçalho
  e nas linhas.
  `ColunaTabela = { id; titulo; largura?: dp fixos; peso?: parte do resto (flexBasis 0, padrão 1); alinhar?: 'esq'|'dir'|'centro'; numerica? }`
  (`numerica` = à direita por padrão; números sem "R$"). `LinhaTabela` = `{ tipo: 'faixa', key, texto }` (grupo, fundo `ground`)
  ou `{ tipo: 'linha', key, celulas: ReactNode[] (uma por coluna), onPress?, perigo? (fundo `dangerBg` + fio vermelho 3 à
  esquerda), rotulo? (TalkBack da linha), testID? }`.
  - **`CelulaTexto`** `{ principal; segunda?; perigoSegunda?; segundaCodigo?; dir?; mono?; sublinhado?; mudo?; pequeno?; encolher?; testID? }`:
    principal 14/600 (12/400 com `pequeno`, as colunas numéricas do pedido), 2ª linha 12 `ink2`; `dir` = número (à direita,
    tabular); `encolher` = uma linha que encolhe até 80% em vez de quebrar; `mudo` = `ink2` (ajuste "0,0%"); texto longo quebra
    em duas linhas, sem reticências.
  - **`BotaoCelula`** `{ icone: IconName; rotulo; onPress?; desligado?; testID? }`: ícone 20 num alvo de 48 × 48 (ligar,
    WhatsApp, mapa, abrir); desligado em `ink3`. Coluna de botão: `largura: 48`, `titulo: ''`.
- **Migração** (cada dono no seu módulo): core troca `TabelaFicha`/`ColunaFicha`/`LinhaFicha` por `TabelaDados`/`ColunaTabela`/
  `LinhaTabela` e importa `TabelaRotuloValor`, `CelulaTexto` e `BotaoCelula` do kit; vendedor troca o `TabelaRotuloValor` local
  pelo do kit (`larguraRotulo={92} alinharValor="esq"`; o valor passa de 14 para 16) e pode montar a `TabelaDeItens` sobre a
  `TabelaDados` (Código `largura` pelo `larguraDoCodigo`, demais `peso` 30/26/48/40/54 `numerica`, células `CelulaTexto pequeno
  dir encolher`, lápis numa coluna de 32). O `CartaoDeTotais` fica no módulo.

## 5. Folha, diálogo, aviso, abas, estados
- **Folha** (`Folha`, `OpcaoFolha`): sobe de baixo, fundo escurece (`colors.scrim`), alça no topo, raio 22. Toque fora ou Voltar do
  Android fecha. Use para filtros, quantidade, desconto, escolha entre 2–5 opções. Mesmas props da T-0071.
  `fechar={{ rotulo: 'Fechar' }}` (T-0141): ✕ de 48 dp à direita do título, fixo fora da rolagem, chama o mesmo `onFechar`. Use em
  folha com título e conteúdo longo ou formulário (endereço, Preços de hoje); nunca desenhe o ✕ dentro do conteúdo.
  Opções novas (T-0072; sem elas, a folha é a mesma de antes):
  - `rolavel`: altura máxima = tela − área segura do topo − 24 dp (sempre sobra uma faixa do fundo para tocar fora); o
    conteúdo rola, e alça, título e `rodape` ficam fixos. Use quando o conteúdo pode passar da tela (checkout com muitas
    etapas, lista de opções longa).
  - `evitarTeclado`: para folha com campo de texto (justificativa, quantidade, desconto). A folha sobe junto com o teclado, a
    altura máxima desconta o teclado e o campo com foco rola até ficar inteiro à vista (8 dp de folga). Liga `rolavel`. Um toque
    num botão da folha com o teclado aberto já vale (não precisa fechar o teclado antes).
  - Partes puras testadas: `alturaMaximaDaFolha`, `coberturaDoTeclado`, `rolagemAteCampo` (`voltar.test.ts`).
- **Botões das folhas de ação do pedido** (`BotaoFolha`, `LinhaOpcaoFolha`; RD-0039, `botao-folha.ts` e `botao-folha-rn.tsx`):
  - `BotaoFolha tom="perigo"`: vermelho sólido (`danger`) com texto branco (`onAccent`), 50 dp; `tom="contorno"`: branco com borda
    `lineStrong`, 46 dp. Raio `radius.lg`, fonte 15 (≥ 50 dp) ou 14, toque por opacidade 0,8 (sem escala), desligado sem mudar a
    cor. Use só nas folhas de confirmação do pedido (Excluir pedido · Voltar). Em qualquer outra tela ou folha, o botão é
    `Button`/`Botao` do §3 (principal, secundário, neutro, perigo claro).
  - `LinhaOpcaoFolha`: linha de 64 dp com ícone (padrão `file`) num quadrado `accentSoft` de 38 dp, título 15, texto `type.small`
    e seta. Use para escolher o destino de uma ação com texto explicativo (PDF para o cliente / para o BKO). Para escolha simples
    numa `Folha` (2–5 opções de uma linha), continue com `OpcaoFolha`.
- **Diálogo** (`Dialogo`): só para confirmar o que não tem volta. Cancelar = neutro; confirmar = Azul noite ou vermelho (`perigo`).
- **Aviso no rodapé** (`AvisoRodape` + `useAvisoRodape`): grafite, ícone verde de ok, texto branco, ação laranja-clara à direita.
  Some em **2,5 s** (8 s com TalkBack). Texto no passado e com o objeto: "Pedido 000013 enviado para aprovação", "Item removido".
  Ação: "Desfazer". Fica acima da barra de abas (`respiroInferior`). Uso:
  ```tsx
  const aviso = useAvisoRodape();
  aviso.mostrar({ texto: 'Item removido', acao: { rotulo: 'Desfazer', onPress: desfazer } });
  return (<View style={{ flex: 1 }}><Screen>…</Screen><AvisoRodape {...aviso.props} respiroInferior={0} /></View>);
  ```
- **Abas** (`Abas`): padrão com largura igual (cada aba `flex: 1`), sublinhado 3 dp na ativa. Com `rolavel`, faixa horizontal:
  cada aba com a largura do rótulo + 16 dp de cada lado, alvo ≥ 48 dp, e a ativa rola até ficar à vista (destino em
  `rolagemAteAba`, parte pura testada). Use quando os rótulos não cabem em 360 dp (ficha do cliente, 6 abas). Nomes inteiros, nunca abreviar.
- **Barra de abas** (`BarraAbas`): 64 dp + área segura, até 6 abas (Campo desde a T-0170; Gestão desde a T-0187), ícone 22, rótulo 11. Ativa: ícone Azul noite e rótulo `accentInk`
  em negrito; inativa: `ink2`. Contador no canto do ícone: laranja de gráfico (`destaque`, não lidas) ou âmbar (`aviso`, fila). O shell decide as abas.
  Ícones: Clientes `users` nos dois apps; Equipe `equipe` (a supervisora à frente de duas pessoas), só no Gestão (R-20261119-201449).
- **Estados de tela**:
  - carregando: `Loading` (indicador Azul noite) na primeira carga; depois, mostre o que já tem e atualize no lugar;
  - vazio: `EstadoVazio` (título que diz o que falta + o que fazer; ação secundária opcional);
  - erro: `Banner tone="danger"` com o que aconteceu e o que fazer ("Não deu para enviar. O pedido está salvo e vai sozinho quando
    houver sinal.");
  - sem sinal: `Banner` âmbar (`wifiOff`) e `SyncStamp`; nada some da tela por falta de sinal;
  - **listas** (RD-0076, 10/11; regra "nenhum aviso solto", RN-VEN-42; v1.0.17, R-20261120-055304 item 6): **no Campo, a hora
    da sincronização fica só no Início, junto do botão Sincronizar**. Sem faixa de sinal ou de fila no meio da lista e sem
    rodapé "Atualizado às…". A fila é o selo "Na fila" da linha;
  - no app, o selo não mostra "Atualizando…" nem "Sem resposta" (R-20261120-062537). No Gestão, o
    `SeloAtualizacao` com a hora segue à direita do título (textos em `desenhoSeloAtualizacao`);
  - a tela quebrou ao desenhar (erro de render, `ErrorBoundary` do shell): `TelaDeErro` com os textos de `TEXTOS_TELA_DE_ERRO`
    ("Não foi possível mostrar esta tela" · Tentar de novo · Ir para o Início · Enviar o detalhe ao suporte). Nunca
    `EstadoVazio` para erro. Spec: `docs/design/tela-de-erro.md` (T-0140).

### 5.1 Banner, Chip e ícones (decisão de 2026-11-04, revisão do #92)
- **`Banner` continua no kit** e não é trocado pelo `AvisoRodape`: o Banner é o aviso **que fica na tela** enquanto a situação
  dura (erro a corrigir, sem sinal, lição bloqueada, fila esperando); o `AvisoRodape` é o retorno **passageiro** de uma ação
  feita (some em 2,5 s, com Desfazer). Regra: se a pessoa precisa ler depois de 3 s, é Banner.
- **`Chip` continua no kit** e não é trocado pelo `ChipEstado`: o Chip é **escolha** (filtro, período, categoria, conformidade;
  tocável, com `selected`), dentro de `LinhaChips` quando há muitos; o `ChipEstado` é **estado** (não tocável, sempre com texto).
  Chip de escolha nunca mostra estado e ChipEstado nunca filtra.
- **Ícones** (`Icon`, traço 2, caixa 24): `camera` para foto (check-in, gôndola, fachada, pergunta com foto; "Tirar foto",
  "Foto antes"), `inbox` para caixa de entrada (Notificações, estado vazio de recebidos). `icon.test.ts` confere que todo nome
  do tipo tem desenho.

### 5.2 Cabeçalho na faixa Azul noite (`CabecalhoTela`, `<Screen cabecalho>`; T-0172, manual da marca §4)
- **Faixa:** Azul noite, começa na barra de status (soma a área segura) e fica parada em cima; o corpo rola embaixo, no Pérola,
  com os cartões brancos. Sem logo.
- **Textos:** título branco, 22/28 em 700; subtítulo de uma linha em `#C9CED5`, 14. O subtítulo fica abaixo do título ou
  acima dele (`posicaoSubtitulo="acima"`, como a data acima de "Bom dia, Lucas." no Início).
- **Voltar:** dentro da faixa ("‹ Pedidos"), em `#C9CED5`, com as regras do `BackLink` (§6.1).
- **Direita:** uma ação curta de 48 dp (ícone) e, por último, o sino (`SinoNotificacoes`, §5.4). O botão principal fica no
  corpo, nunca na faixa. Nada grafite na faixa, nem o botão Sincronizar. No Campo, sem filtro (§4.2) na faixa.
- **Altura única (v1.0.17, item 5):** a do painel do Início, `ALTURA_CABECALHO` = 100 dp sem a área segura (12 + foto 72 + 16);
  o `CabecalhoTela` usa `alturaMinimaCabecalho(insets.top)` como altura mínima e centraliza o conteúdo na vertical. Só cresce
  quando o voltar e um título de 2 linhas não cabem.
- **Uso:**
  ```tsx
  <Screen cabecalho={{ titulo: 'Clientes', subtitulo: '12 na rota de hoje' }}>…</Screen>
  <Screen cabecalho={{ titulo: 'Bom dia, Lucas.', subtitulo: 'Quinta, 12 de novembro', posicaoSubtitulo: 'acima' }}>…</Screen>
  ```
  O título da faixa substitui o título que a tela desenhava dentro do `Screen`: não repita.
- **Barra de status:** ícones claros com a faixa e escuros sem ela (`estiloBarraDeStatus`). O shell aplica.
- **Medidas:** `CABECALHO`, `layoutCabecalho` e `respiroTopoDoConteudo` (`cabecalho.ts`), testados em `cabecalho.test.ts`.
- **Tela de entrada:** é outra peça, com o logo, a barra e as etapas. Spec em `docs/design/entrada-sync.md`; tokens em
  `TEMAS_ENTRADA` (`entrada.ts`).

### 5.3 Cabeçalho do portal `config.` na faixa Azul noite (web; MC-0022 e MC-0023, 14/11/2026)
**Substituída pela casca única (§5.9, 01/12/2026)** nas telas com menu; continua valendo só para as telas sem menu (marca solta:
Entrar, Escolha a empresa, login do BKO) e para o botão desabilitado no web, abaixo.
Spec das telas: `docs/design/telas/portal-config-enxuto.md` §0. Simulação: `telas/portal-config-enxuto/depois-02-empresas.png`.
- **Barra:** o `header` inteiro é a faixa (`bg-faixa`, Azul noite `#1E3350`), largura total, 72 px; sem borda inferior. O corpo
  continua no Pérola, com os cartões brancos.
- **Marca:** variante da `MarcaNaFaixa` **sem** fundo e sem arredondado próprios (`<MarcaNaFaixa solta={false}>` ou
  `MarcaNaBarra`; o nome fica com o engenheiro-apps). Logo negativo a **104 px** de largura (22 px de altura, acima do mínimo
  de 20 px) e **14 px de folga** em volta (`gap-3.5 p-3.5`; área de proteção = altura do "M", manual §2.3). Ao lado, o filete
  (`bg-faixa-texto/40`) e o nome da área em `text-faixa-texto` (`#C9CED5`, 8,07:1), 15/700 na fonte do sistema.
- **Marca solta** (Entrar, Escolha a empresa, login do BKO, sem barra): a mesma peça dentro de uma faixa arredondada
  (`rounded-xl bg-faixa p-3.5`), com o logo a 104 px.
- **Abas do menu:** ativa `text-white border-b-2 border-white`; inativa `text-faixa-texto border-transparent hover:text-white`.
- **Textos da sessão** ("Sessão até 00:56") e o nome da empresa (onde ainda aparecer): `text-faixa-texto`.
- **Botão sobre a faixa** ("Sair", "Trocar de empresa"): secundário com borda `#C9CED5`, fundo transparente e texto branco
  (12,77:1); hover `bg-white/10`; 36 px de altura com alvo de 44 px. Nunca o principal na faixa.
- **Foco de teclado:** `outline-white` (o `outline-accent` some no Azul noite).

**Botão desabilitado no web (escolha pedida pelo design-de-marca, 14/11):** um padrão só, o do app (§3): **Névoa `#ECEEF1`
com texto `#5B6673` (5,03:1)**, sem transparência. Sai o `#8B96A3` com texto branco (3,00:1, abaixo de 4,5:1) do `Button`
web (`--color-disabled`). A troca no kit (`packages/ui/src/web/ui.tsx`) entra no próximo lote do designer-ux, depois do
"aprovo" do Alexandre que o design-de-marca leva.

### 5.4 Sino de notificações (`SinoNotificacoes`; v1.0.17, R-20261120-055304 item 2; `sino.ts` puro e `sino-rn.tsx`)
- **Um sino só, em todas as telas, inclusive o Início:** o desenho que a Rota já mostra. O shell passa `total` (recados não lidos +
  tarefas novas) e `onPress` (abre o balão) e o entrega ao `CabecalhoTela` pelo `ProvedorSinoCabecalho`.
- **Medidas (`SINO`):** botão e alvo de toque 48 × 48 dp, raio 12 (`radius.md`), borda 1; ícone `bell` 22.
- **Cores (`coresDoSino`):** na faixa (padrão, `sobreFaixa`), botão vazado com borda `faixaTrilho`, ícone `faixaTitulo`, bolinha
  `graficoEscuro` (Sol claro) com aro `faixa`; fora da faixa, botão `surface` com borda `line`, ícone `ink`, bolinha `grafico`
  com aro `ground`.
- **Bolinha (`temNovoNoSino`):** 12 dp com aro de 2, a 10 dp do canto de cima à direita, só quando há novo; **sem número**
  (decisão de 14/11/2026).
- **Posição:** último item da linha do título, borda direita a 20 dp da tela, centralizado na altura da faixa.
- **Leitura (`leituraDoSino`):** "Recados e tarefas" e "Recados e tarefas, há novos".
- **Toque (T-0222):** abre o balão de recados e tarefas logo abaixo do cabeçalho, com 16 dp de margem de cada lado (o `Sino` do
  shell em `apps/mobile/src/components/sino.tsx`, conteúdo `BalaoRecadosETarefas` do Core); nunca folha de baixo para cima.

### 5.5 Frase motivacional do Início (`type.fraseInicio`; v1.0.17, item 1)
- Token `colors.faixaFrase` = Sol claro `#F59A52` (`colors.accentLight`, 5,85:1 na faixa) e estilo `type.fraseInicio`
  (14/700, itálico, até `LINHAS_FRASE_INICIO` = 2 linhas). Aprovado em 20/11/2026 (R-20261120-062210).

### 5.6 Gaveta do BKO: aviso de obrigatório no rodapé (`Drawer`; v1.0.34, R-20261124-092046 item 07)
- **Onde:** rodapé de toda gaveta com `rodape`, à esquerda de Cancelar e Salvar. Os botões ficam num grupo que não se separa, sempre à direita; abaixo de `sm` (ex.: 390 px) o aviso ocupa a linha inteira acima deles.
- **Texto literal do dono do produto** (a concordância fica como ele escreveu): "Campos obrigatórios não preenchido. Preencha e salve novamente" (`TEXTO_AVISO_OBRIGATORIO`). Vermelho (`text-danger`), 15 px semibold, com o ícone de alerta, `role="alert"`, `data-testid="gaveta.aviso-obrigatorio"`. É o único texto novo: o erro de cada campo continua embaixo dele.
- **Quando aparece:** depois de tentar salvar (`type="submit"` de formulário, submit de formulário dentro da gaveta, botão com `data-salvar`, ou o último botão do rodapé quando a gaveta já tinha campo editável no clique; botão que só abre a edição, como "Editar e reenviar", não liga; `data-salvar="false"` exclui), se houver campo vazio que seja `required`/`aria-required="true"`, ou `CampoFormulario` sem `opcional` que a validação da tela marcou (`aria-invalid="true"` ou `erro`). O evento `invalid` nativo de campo vazio também liga. Validação assíncrona do módulo (erro marcado depois de um `await`) conta se chegar em até 2 s (`ESPERA_VALIDACAO_MS`). Decisão pura em `packages/ui/src/web/obrigatorios.ts`.
- **Quando some:** ao digitar ou mudar qualquer campo, e ao fechar a gaveta.
- **Limites:** campo obrigatório sem `input`/`select`/`textarea` (ex.: lista de escolha feita de botões) não liga o aviso; trocar de registro com a gaveta aberta não zera o aviso (a gaveta não sabe do registro).

### 5.7 Tela de cadastro do BKO (T-0213; decisão do dono do produto de 30/11/2026, F2 a F14 aprovados ~13h15)
A regra (abertura na lista, ações da linha, "+ Novo" no rodapé, formulário em abas, Excluir × Inativar, onde vale) está no manual da marca, §4.1; a janela, no §4.2; as decisões de marca (aba, nomes, ordem dos botões, cabeçalho, menu), no §4.3. Aqui ficam só as peças, as medidas e os tokens. Simulação aprovada: branch `agente/designer-ux-t0213-simulacao-cadastro-bko`, `docs/design/simulacoes/cadastro-bko/`.
- **`MenuAcoes` com rótulo:** botão secundário "Ações ▾" (branco, texto `#16202A`, borda `#7A8593`, 500), nunca "⋯" (§5.7.1). Menu branco, borda `#DFE2E6`, item em `#16202A`, hover e foco Névoa `#ECEEF1` com anel Azul noite de 2 px; perigo por último, depois de um traço, em `#A8261B` com hover `#FDE8E6`. Item de 44 px a 390 px. `formaDoMenu` aplica o F10 (na linha da tabela, até a decisão 13 da T-0224; §5.7.1); a ação escrita (`AcaoEscrita`) leva o nome do registro para o leitor de tela ("Excluir Rodoviária Norte").
- **Coluna de ações do `TabelaDados`** → §5.7.1. Link de linha Azul noite 600 (perigo em `#A8261B`). Texto das outras colunas quebra por palavra, nunca no meio; documento e telefone não quebram.
- **`RodapeFixo` / `RodapeCadastro`:** fundo branco, divisória `#DFE2E6` em cima, botões à direita com a mesma altura (42 px; 44 px a 390 px), reserva da altura no fim do conteúdo; "+ Novo" Azul noite, o único principal da tela.
- **`Abas`:** indicador da aba ativa de 3 px desenhado dentro da aba, Azul noite (F9 A); ativa em 600, inativa `#4A5562` em 500.
- **`ConfirmarExclusao`:** diálogo pequeno (`Dialog` padrão, 460 px; folha de baixo a 390 px). Título com a ação e o nome ("Inativar a transportadora Rodoviária Norte Cargas?") e os botões na ordem do F12, com 44 px a 390 px; sem corpo. Monta o `ConfirmarPerigo` de `overlay.tsx`, o mesmo do "Descartar as alterações?". O motivo só aparece quando a pessoa pediu Excluir e o sistema troca por Inativar.
- **`JanelaCadastro`:** a regra (quando abre, tamanhos, abas, Salvar à esquerda e Cancelar, tela cheia no celular, onde vale) está no manual da marca, §4.2. Técnica:
  - fica em `overlay.tsx` e monta o que já existe lá e em `abas.tsx`, sem copiar: `useEscape`, `useAvisoObrigatorio` (não são exportados, por isso a peça mora no mesmo arquivo), `Abas`, o `CabecalhoDoDialog` (título e linha de identificação) com o X como opção (40 px; 44 px a 390 px), que o `Drawer` passa a usar no lugar do cabeçalho escrito à mão, e `classesDoDialog` com duas larguras novas em `LarguraDoDialog`, 640 e 960 px; abaixo de 640 px, tela cheia (cores no F13) e rodapé sempre à vista, só o corpo rola. As divisas do cabeçalho e do rodapé ficam sempre (a janela não usa o `useCorpoRola`);
  - foco: ao abrir, no primeiro campo da aba ativa (`focoInicialDaJanela`, o mesmo da gaveta); Tab e Shift+Tab presos na janela; ao fechar, volta ao "Editar" ou ao "+ Novo" que abriu. Anel de 2 px: Azul noite no branco, Sol claro `#F59A52` no cabeçalho Azul noite;
  - Esc e X fecham como o Cancelar; com alteração, abrem o diálogo pequeno "Descartar as alterações?" (`ConfirmarPerigo`; o Cancelar volta ao primeiro campo). Clicar no véu não fecha;
  - aviso ao salvar: faltando campo, o aviso da §5.6 no rodapé da janela, ao lado dos botões (a 390 px, numa linha acima deles), e a janela fica aberta; salvo, a janela fecha e o `ToastProvider` mostra "<Registro> salvo(a)" (`textoDeSalvo`) acima do `RodapeFixo`. O Salvar leva `data-salvar` (aqui ele é o primeiro botão do rodapé, não o último); o Cancelar e o X levam `data-salvar="false"`;
  - sombra e véu os do `Dialog`, iguais na janela e no diálogo pequeno: sombra `shadow-xl` (`0 20px 25px -5px` e `0 8px 10px -6px`, preto a 10%), sem degradê; véu grafite `#16202A` a 45%. A 390 px, a janela (tela cheia) fica sem sombra. Lista, rodapé fixo e aviso de salvo não têm sombra (o aviso usa borda da cor do tom, em todo o BKO; o "info" em `#7A8593`); o menu "Ações ▾" aberto mantém o `shadow-lg`, como na simulação aprovada. Margem lateral de 24 px no cabeçalho, nas abas, no corpo e no rodapé.
- **`ListaCadastro`:** monta as peças que já existem (`PageHeader`, `CampoBusca`/`FilterBar`, `TabelaDados`, `EstadoVazio` só com o título), sem copiá-las.
- **API (`@macuxi/ui/web`; v1.0.45):**
  - `JanelaCadastro({ open, titulo, subtitulo?, tamanho: 'media' | 'grande', abas?: { itens, valor, onChange, rotulo, idBase }, children, aoSalvar, onClose, alterado?, salvando?, salvarDesligado?, somenteLeitura?, testId? })`. Com `abas`, cada painel é um `PainelAba` com o mesmo `idBase`. Test ids: `<testId>.salvar`, `.cancelar`, `.descartar`, `.continuar`.
  - `ListaCadastro({ titulo, subtitulo?, topo?, busca?: { rotulo, valor, aoMudar }, filtros?, tabela, vazio, vazioComFiltro?, filtrado?, carregando?, rodape?, testId? })`.
  - `RodapeCadastro({ acoes?, novo?: { aoClicar, rotulo?, desligado? }, testId? })` e `RodapeFixo({ children, inicio?, posicao?: 'fixo' | 'colado', rotulo?, testId? })`; o `colado` (sticky) serve ao construtor e à edição de trilha.
  - `ConfirmarExclusao({ open, acao: 'Excluir' | 'Inativar', objeto, nome, motivo?, aoConfirmar, onClose, executando?, testId? })`.
  - `MenuAcoes({ acoes, rotulo?, testId?, variante?: 'icone' | 'linha' | 'rodape', nome? })`: `nome` é o registro da linha; a variante `icone` ("⋯", o padrão de hoje) sai pela §5.7.1.
  - `TabelaDados`: `acaoPrincipal?(linha) => AcaoDoMenu | null`, `acoesExtras?(linha) => AcaoDoMenu[]`, `resumo?(linha)` e `naoQuebra` na coluna; o `acoes` desenha o "Ações ▾" (§5.7.1).
  - `ConfirmarPerigo({ open, titulo, rotulo, aoConfirmar, onClose, executando?, testIds: { confirmar, cancelar }, children? })`; o `children` do `Dialog` passa a ser opcional.
  - `CabecalhoDoDialog({ …, fechar?: { aoFechar, rotulo? }, variante?: 'dialog' | 'gaveta' | 'janela' })`; `LarguraDoDialog` ganha `janela-media` e `janela-grande`.
  - Puras: `formaDoMenu`, `tituloDaConfirmacao`, `tituloDoVazio`, `textoDeSalvo`, `acaoAoFechar`, `classeDaColunaCadastro`, `classesDaPilhaDeAvisos`.
- **Migração:** a troca da gaveta ou da página pela janela, da barra feita à mão pelo `RodapeFixo` (`perfis-page.tsx`, `construtor-page.tsx`, `trilha-editar-page.tsx`) e dos `Dialog` de exclusão pelo `ConfirmarExclusao` fica com o dono de cada tela. Quem monta o `footer` de um `Dialog` segue o F12.
#### 5.7.1 Coluna "Ações" e botão "Ações ▾" em toda tabela com ação (regra permanente; dono do produto, 30/11/2026, ~20h10, T-0224 item 14; manual da marca §4.5)
Texto literal: "Todas as tabelas que tem ações a serem feitas precisam ter o botão ações. isso vale para erp e fdv. coloque como
regra para o design de marca e ux design."

Esta é a única descrição da coluna de ações do `TabelaDados`. Vale para toda tabela com ação no BKO, na Plataforma e no portal
`/config` (e no ERP, pelo mesmo kit). Entra na revisão de UX (§8, item 12) e na do design-de-marca. Tabela com ação fora da regra
é 🔴. Os pontos marcados "pendente" dependem das decisões em aberto do README da T-0224 (`docs/design/simulacoes/T-0224/`); até o
"aprovo" do dono do produto, vale o que está escrito em "Até a aprovação".
1. **Última coluna "Ações"**, com o título visível (não só para o leitor de tela), largura pelo conteúdo.
2. **Botão "Ações ▾" escrito** (o secundário da §5.7; 36 px na linha, 44 px abaixo de 768 px), sempre visível: não aparece só no
   hover e não fica escondido atrás de "⋯", "⋮" ou ícone sozinho.
3. **O menu traz todas as ações da linha**: a principal primeiro (Editar, Abrir, Ver), as outras na ordem da tela e o perigo por
   último, depois do traço.
4. **Nada só no clique da linha**: o `aoAbrir` (clique na linha, Enter no nome) e o nome em link ficam como atalho, e a mesma ação
   está no "Ações ▾". Link ou botão solto em outra coluna ("Ver" na coluna Log, "Reprocessar", "Remover", "Bloquear") vai para o
   menu; a coluna com a ação como texto (ex.: "Ação sugerida") fica só texto.
5. Ações da página (Atualizar, Exportar CSV) não entram na coluna: vão para o rodapé fixo (§5.7, `RodapeFixo`), escritas ou no
   "Ações ▾" do rodapé.
6. **Pendente da decisão 13 do README da T-0224** (uma ação só na linha): recomendação, "Ações ▾" também com uma ação, e o F10
   fica só no rodapé.
7. **Pendente da decisão 2 do README da T-0224** (principal escrita): recomendação, a principal do padrão de cadastro (T-0213)
   escrita ao lado do "Ações ▾" a partir de 768 px ("Editar", "Abrir") e repetida como 1º item do menu; a 390 px só o "Ações ▾".
8. **Pendente da decisão 14 do README da T-0224** (coluna presa): recomendação, a coluna "Ações" presa à direita em toda tabela
   que rola, com sombra e esmaecido de 12 px no fundo da tabela (token `--color-surface`); a 390 px, nas listas de cadastro, à
   esquerda fica presa só a coluna que identifica a linha (Nome, Empresa, Cadastro) e o Código rola. **Exceção: Pedidos abaixo de
   768 px** (decisão 16, a recomendação): a coluna "Ações" rola junto, e Filial, Número e Cliente seguem presos (S2).

**Até a aprovação:** vale o F10 do manual da marca (§4.3): com uma ação só, a ação escrita; com duas ou mais, "Editar" e
"Ações ▾" a partir de 768 px. A coluna "Ações" não precisa ficar presa.

**Como o kit muda** (`packages/ui/src/web`; código no PR do kit, depois da aprovação da simulação):
- `MenuAcoes`: sai a variante `icone` ("⋯"); o padrão passa a ser `linha`. `IconMais` deixa de ser usado em tabela. Com a decisão
  13 aprovada, `formaDoMenu` deixa de trocar o menu pela ação escrita na linha.
- `TabelaDados`: o `acoes` desenha o "Ações ▾", com o título "Ações" visível. `aoAbrir` sem `acoes` nem `acaoPrincipal` é erro de
  tipo (a união das props exige uma ação explícita junto). Com a decisão 2 aprovada, o menu também traz a `acaoPrincipal` (1º
  item), escrita só a partir de 768 px.
- Com a decisão 14 aprovada, `LARGURA_COLUNA_ACOES` (`tabela-dados.ts`, 52 px, fixa para o botão de 36 px) sai: a coluna fica
  com `width: 1%` e `white-space: nowrap` (cerca de 96 px só com o "Ações ▾", 164 px com "Editar" ao lado) e
  `position: sticky; right: 0`, com a exceção do item 8.
- Teste do kit que falha se uma tabela com ação não tiver "Ações" (spec no README da simulação).
Simulação: `docs/design/simulacoes/T-0224/` (prints `item14-*` e os dos itens 4, 5, 6, 9 e 11 refeitos com "Ações ▾").
### 5.8 Sino de notificações do BKO (`BotaoSino`, `PainelNotificacoes`; T-0217; `notificacoes.ts` puro e `sino.tsx`)
- **Referência aprovada:** `docs/design/simulacoes/sino-rodape-download-cabecalho/` (LEIA-ME e `sim.html?v=fdv-sino`). O mesmo kit
  serve o BKO do FDV e o ERP (T-0153); componentes puros, sem fetch. Uso: `<div className="relative"><BotaoSino/><PainelNotificacoes/></div>`.
- **Botão:** as medidas do §5.4 (`SINO_WEB`); `sobreFaixa` (padrão) com borda `FAIXA.trilho` e ponto `grafico-escuro` com aro
  `faixa`; fora da faixa, `surface`/`line` e ponto `grafico` com aro `surface`. `aria-label` por `rotuloDoSino`
  ("Notificações" · "Notificações, 2 não lidas"), `aria-haspopup="dialog"`, `aria-expanded`.
- **Painel:** `role="dialog"` com o título "Notificações"; foco no primeiro item e de volta ao sino; Esc e clique fora fecham;
  o Tab não sai (`ligarPainel`).
- **Balão sobre o sino, em toda largura (T-0222; pedido do dono do produto de 30/11/2026: "Notificação tem que ser um popup em cima
  do sino. Tanto no ero quanto no fdv"; igual ao ERP, T-0156):** nunca folha no rodapé. O balão abre 8 px abaixo do sino, com uma
  seta de 12 px apontando para o meio dele (`CLASSES_SETA_BALAO`), raio 14, borda `line` a 70% e sombra `shadow-xl`.
  - **A partir de 640 px:** 400 px, alinhado à direita do sino, altura máxima de 560 px (e nunca além da tela).
  - **Abaixo de 640 px (ex.: 390 px):** `fixed`, 92vw (4vw de margem de cada lado), topo em `--sino-topo` e seta em `--sino-seta`,
    medidos do sino ao abrir e ao redimensionar (`posicaoDoBalao`); altura máxima de 70dvh, rolagem interna só na lista (título e
    rodapé fixos) e véu leve (`bg-ink/20`) para o toque fora só fechar. Alvos: botões de 44 px e linha do item com 60 px.
  - Prints (1366 e 390; fechado, aberto e aberto com lista longa, o aberto já no vidro fosco): `docs/design/T-0222/`.
- **Vidro fosco (T-0222; pedido do dono do produto de 30/11/2026 ~20h35: "Coloque um popup de notificacao mais clean e meio
  transparente"; simulação S5 aprovada às 21h46, como o sino do ERP, T-0163):** tokens `VIDRO` (`comum/contraste.ts`) e classes
  `CLASSES_VIDRO` (`web/cores.ts`), as mesmas na caixa e na seta.
  - **Fundo:** branco opaco por padrão; onde há `backdrop-filter` (`@supports`), branco a 80% com desfoque de 16 px e saturação
    1,5 do que está atrás. Com "reduzir transparência" (`prefers-reduced-transparency: reduce`) ou "mais contraste"
    (`prefers-contrast: more`) no sistema, volta ao branco opaco (e a borda à `line` cheia).
  - **Seta:** o mesmo vidro, recortada no triângulo de cima (`clip-path`) e irmã da caixa (não filha), para o desfoque pegar a
    tela atrás; a base encosta 1 px na borda de cima da caixa e a esconde.
  - **Linha sob o mouse:** 5% de grafite por cima do vidro (`hover:bg-ink/5`), nunca o Pérola opaco.
  - **Contraste, medido no pior fundo provável** (vidro sobre o grafite `#16202A` do menu e do véu = `#D0D2D4`; sobre o Pérola e
    o branco das telas o vidro é mais claro e o contraste maior). Teste em `sino.test.ts` (`PARES_DO_VIDRO`):

    | Uso | Cor | Fundo | Razão | Mínimo |
    |---|---|---|---|---|
    | título e item | `#16202A` | `#D0D2D4` | 10,87:1 | 4,5 |
    | texto e data do item | `#4A5562` | `#D0D2D4` | 5,01:1 | 4,5 |
    | texto e data, linha sob o mouse | `#4A5562` | `#C7C9CB` | 4,57:1 | 4,5 |
    | ícone, foco e ação em Azul noite | `#1E3350` | `#D0D2D4` | 8,42:1 | 4,5 |
    | ponto de não lida (gráfico) | `#C2540A` | `#D0D2D4` | 3,03:1 | 3 |

    Chip do tipo, círculo do ícone e botões têm fundo opaco próprio (os pares do §1.1 valem).
- **Item (`ItemNotificacao`, a forma do `ItemNotificacaoSchema` do core):** ícone de linha por tipo (`IconFoguete` lançamento,
  `IconInfo` versão, `IconChave` aviso), título, chip do tipo ("Lançamento", "Nova versão", "Aviso"), texto e data curta no fuso
  do tenant (`dataDaNotificacao`: "hoje, 15:20" · "ontem, 17:40" · "28/11, 09:10" · "28/11/2025"). Não lida: ponto `grafico` e título em negrito.
  Contrato `notificacao@v1` (o mesmo no ERP): `titulo` 1..80; `texto` 0..280, nunca null — vazio não mostra a linha, e no painel
  o texto corta com reticências em até 2 linhas (`line-clamp-2`); `link` `/...`, `https://` ou null.
- **Rodapé (S5):** "Ver todas" (principal, do tamanho do texto) e "Marcar todas como lidas" (secundário, só com não lidas, com o
  resto da linha) lado a lado em toda largura, 44 px, recuo de 12 px, sem quebrar o texto (a 390 px: 101 px e 216 px, cabem).
  Vazio: "Nenhuma notificação." sem rodapé.
  Os textos fixos saem de `TEXTOS_SINO` (o shell usa a constante, sem repetir).
- **Falha da leitura:** `erro` (texto curto da tela, ex.: "Não foi possível carregar as notificações.", `role="alert"`) no lugar
  da lista, sem rodapé, com "Tentar de novo" (secundário, 44 px, desabilitado enquanto `carregando`) quando há `aoTentarDeNovo`.

### 5.9 Casca única do BKO (equipe Macuxi e cliente) e menu no celular: botão ☰ e gaveta (decisões do dono do produto de 01/12/2026, horário de Manaus)
**Casca única** (padrão do ERP, TST-0016 "EQ1 macuxifdv", ERP v0.3.40/v0.3.42; simulação `docs/design/simulacoes/T-0225-eq1/`):
- A equipe Macuxi e o cliente usam a **mesma casca** do BKO: cabeçalho Azul noite (logo, data, trilha, sino, usuário), menu
  lateral grafite e rodapé de ações. O portal `/config` deixa de ter casca, menu e seletor de empresa próprios (substitui a
  §5.3, o item 6 da T-0224 e o S4 do portal).
- **Menu por perfil × empresa:** a equipe Macuxi vê só o grupo **Plataforma** (Comunicados, Diagnósticos, Empresas, Frases da
  carga); o admin do cliente vê o menu do BKO (S4: **Início** no topo e os grupos em ordem alfabética pt-BR: Acesso, Análise,
  Cadastros, Comunicação, Empresa, …). Item sem licença ou sem perfil some.
- **Menu do usuário:** o mesmo para todos (`menu-usuario.tsx`: Dados cadastrais e Trocar a senha em gaveta, Sair), sem página
  de perfil. O botão mostra nome e perfil (no cliente, também a empresa); abaixo de `md` só o avatar, e nome e perfil passam
  para o topo do menu aberto.
- **Trilha** do cabeçalho com o nível intermediário em toda largura: "Plataforma › Empresas", "Empresa › Integração",
  "Cadastros › Clientes" (o item em 600 branco); abaixo de `md` corta com reticências.

**Menu no celular:**
Textos literais do dono do produto: **"BM1 só ☰"** (~05h35; vale para o ERP e para o FDV) e **"BM2 sim"** (~05h40; no FDV, o
seletor de grupo do menu, `MenuEstreito`, dá lugar ao botão ☰ com gaveta, igual ao ERP v0.3.40). Simulação:
`docs/design/simulacoes/T-0225/` (T-0225).
- **Onde:** só abaixo de `md` (celular, ex.: 390 px), para todos os perfis. Some o seletor `Grupo do menu` com a faixa de
  abas; o miolo começa logo abaixo do cabeçalho de 64 px. No computador o menu lateral continua à vista e o botão não aparece.
- **Botão:** só o ícone ☰, na ponta esquerda do cabeçalho, antes do logo, sem a palavra "Menu"; o ícone é decorativo
  (`aria-hidden="true"`) e o botão tem `aria-label="Abrir menu"`, `aria-expanded` e `aria-controls` da gaveta. Alvo de 44 × 44 px
  com o mesmo contorno do sino a 390 px; foco visível `outline-white` sobre a faixa (§1.1, regra 4). O kit web não tem ícone de
  menu; o shell usa o caractere ☰.
- **Gaveta:** entra pela esquerda em 280 ms, como a folha (§6; com "reduzir movimento", aparece sem deslizar), em grafite como o
  menu lateral, sobre um véu `ink/35` que cobre o cabeçalho e a página. De cima para baixo:
  1. faixa Azul noite de 64 px com o logo (link para o Início, item 13 da T-0224) e o botão X (`aria-label="Fechar menu"`, 44 px);
  2. no cliente, o nome da empresa em texto `nav-text` (#C9CED5) 600; na equipe Macuxi, nada (sem seletor de empresa);
  3. o mesmo menu do lateral: no cliente, **Início** no topo e os grupos em ordem alfabética pt-BR, sem bloco fixo no fim nem
     divisa; na equipe Macuxi, só Plataforma;
  4. o grupo da tela atual aberto e os outros fechados; **um item ativo só** (`aria-current="page"`, fundo `nav-active` e a barra
     Sol claro); grupo e item com 44 px de altura.
- **Mesmo menu em toda rota:** a gaveta mostra o mesmo menu em toda tela e submenu (itens 6 e 12 da T-0224); item sem licença ou
  sem perfil some como no menu lateral.
- **Fecha** com o X, com Esc, com toque no véu e ao escolher um item; prende o foco enquanto aberta e devolve o foco ao ☰ ao
  fechar. A lista rola dentro da gaveta quando passa da altura da tela.
- **Quem aplica:** o engenheiro-apps, no shell (`apps/web/components/app-shell.tsx`, `cabecalho-bko.tsx`, `menu-usuario.tsx`,
  `lib/menu-bko.ts`; o `portal/moldura-plataforma.tsx` sai), depois do "aprovado" da simulação. Decisões em aberto: README de
  `docs/design/simulacoes/T-0225-eq1/`.

## 6. Movimento (sempre com "reduzir movimento")
| Movimento | Token | Duração | Com "reduzir movimento" | Quem liga |
|---|---|---|---|---|
| Avançar (tela nova entra pela direita, ¼ da largura + esmaecer; no voltar, a anterior entra pela esquerda) | `transicaoDeAvancar(reduzir)` · `duracaoMovimento('avancar')` | 240 ms | sem animação | engenheiro-apps (pilha do shell, §6.1) |
| Troca de aba e toque de novo na aba (volta à raiz) | — | sem deslocamento | sem deslocamento | engenheiro-apps |
| Folha (de baixo, fundo escurece) | `Folha` · `transicaoDeFolha(reduzir)` | 280 ms | aparece sem deslocamento | kit / shell (modais de rota) |
| Toque (afunda 0,97) + vibração leve ao confirmar | `Pressionavel` (`Botao`, `Button`, `Cartao`, `RodapeTotal`) | 120 ms | sem escala; opacidade 0,7; sem vibração | kit (vibração: shell) |
| Aviso no rodapé | `AvisoRodape` | entra em 200 ms, fica 2,5 s | aparece sem deslocamento | kit |
| Diálogo | `Dialogo` | esmaece em 200 ms | instantâneo | kit |

- `useReduzirMovimento()` lê `AccessibilityInfo.isReduceMotionEnabled()` e acompanha `reduceMotionChanged`. Tudo passa por
  `duracaoMovimento(tipo, reduzir)` (0 com reduzir); nenhuma duração escrita à mão (teste em `tokens.test.ts`).
- Curva padrão `CURVA_PADRAO` = cubic-bezier(0.2, 0, 0, 1).
- Vibração: `vibrarLeve()` só vibra se o shell registrar `definirVibracao(...)` (expo-haptics, no `_layout` raiz do shell).
  Vibra o principal, o confirmar do diálogo e o Desfazer. Não vibra em navegação nem em rolagem. **Com "reduzir movimento"
  ligado, não vibra** (o shell registra `null`; decisão de 2026-11-04, R-20261104-231036). No Android segue a opção de retorno
  tátil do sistema.

## 6.1 Navegação entre telas: pilha por aba e voltar (T-0071/T-0072, 2026-11-05, sobre R-20261105-124324)
O shell guarda uma pilha de telas de módulo por aba (`apps/mobile/src/lib/historico-telas.ts`). Os módulos não precisam saber
destas regras; elas valem para o voltar do Android e para o `BackLink` do kit (os dois desempilham juntos).
- **Voltar desempilha antes de sair**: o voltar leva à tela anterior da pilha da aba; na raiz da aba, leva à tela de onde se veio
  (Início, Mais); no Início, sai do app. Folha, Diálogo e o voltar interno de uma tela (abas do Novo pedido) fecham antes.
- **Abrir uma tela empilha**; abrir uma tela que já está na pilha volta até ela (sem duplicar) e anima como voltar.
- **`replace` substitui o topo**: o editor sai da pilha (Salvar orçamento → orçamento; o voltar não reabre o editor). Anima como avançar.
- **Aberta de fora das abas** (cartão do Início, Perfil, notificação fora da aba Alertas): a tela recomeça a pilha da aba dela, e o
  voltar na raiz devolve à origem. Ex.: Início › cartão Novo pedido › Salvar orçamento › voltar = Início.
- **Trocar de aba** (barra ou item do Mais) volta ao topo guardado daquela aba, sem animação. Nada que a pessoa digitou se perde:
  o rascunho do pedido mora no aparelho.
- **Tocar de novo na aba em uso** volta à raiz dela, sem animação (regra do Material e do iOS). O rascunho continua guardado.
  Já na raiz, o toque não faz nada por ora (rolar ao topo fica para depois).
- **Aba acesa = aba dona da pilha**, não o caminho da tela: no detalhe do pedido (`/m/pedido`) aberto pela aba Pedidos, Pedidos fica
  acesa; numa pilha aberta por um cartão do Início cuja raiz não é uma aba, o Início fica aceso; numa tela de um item do Mais, o Mais.
  Feito pelo shell em 2026-11-05 (`abaAcesa`, R-20261105-132401).
- **O rótulo do `BackLink` diz para onde o voltar leva**. Na raiz de uma pilha aberta pelo Início, o voltar leva ao Início, e o rótulo
  deve dizer "Início", não o pai fixo da tela ("Pedidos", "Treinar"). Como (combinado em R-20261105-132419):
  - o kit exporta `ProvedorVoltar` (`value: { rotulo: string } | null`) e `useVoltarDaTela()`; o `BackLink` mostra `value.rotulo`
    por cima do `label` e é lido "Voltar para <rotulo>". Sem provedor, `null` ou rótulo em branco, vale o `label` do módulo;
  - o shell envolve a tela de módulo com `<ProvedorVoltar value={useVoltarDoShell(params)}>` já no primeiro quadro (sem piscar
    "Pedidos" → "Início"): `{ rotulo: 'Início' }` na raiz de pilha aberta pelo Início, `{ rotulo: 'Mais' }` na raiz aberta por um
    link do Mais, `null` no resto;
  - os módulos não mudam nada: continuam passando o `label` do pai deles.
- Sair da sessão ou bloquear o aparelho zera as pilhas; a pilha guarda só caminho e ids, nunca dado de cliente.

## 7. Textos curtos (pt-BR)
- Frases curtas, sem jargão de sistema ("sincronizar" sim; "payload", "status 500" não). Sem ponto final em botão, chip e aba.
- Números: dinheiro já formatado de centavos ("R$ 2.310,40"; no Início pode arredondar para reais: "R$ 1.240"); horas no fuso do
  tenant ("8h02"; "ontem").
- Estados no particípio ("Aprovado", "Enviado"); ações no infinitivo ("Enviar pedido").
- Erro diz o que houve e o que fazer; nunca culpa a pessoa.
- Cor nunca fala sozinha: todo verde/âmbar/vermelho vem com palavra.

## 7.1 Padrões do pedido e do orçamento (revisão de UX da T-0071, 2026-11-04)
- **Sinal de menos**: no valor do ajuste, colado ("−R$ 0,89", "−R$ 3,84"); na linha de total, com espaço ("Descontos − R$ 18,51"),
  como na referência. O equivalente do ajuste em R$ é sempre "= 5,3%", no desconto e no acréscimo (o sentido já está no seletor).
- **Cancelar ao lado de Salvar** no Resumo: secundário de borda cinza (`Button variant="outline"`, 52), como na referência; é a
  única exceção ao "Cancelar = neutro".
- **Tela de só leitura** (pedido já enviado, orçamento de outro vendedor): nenhum campo editável na tela. O ajuste do pedido vira
  uma `LinhaValor` ("Desconto do pedido 1,0% · −R$ 3,84").
- **Sugestão com 1 toque** (+ / ⇄): a linha inteira é tocável, com `BotaoIcone` (`plus` ou `swap`; nunca o caractere ⇄ em texto),
  e o toque mostra `AvisoRodape` ("Açúcar cristal 1 kg adicionado" · Desfazer), porque a linha some da lista.
- **Ação que não volta atrás** (Enviar, Converter em pedido): sempre 2 toques, o segundo numa `Folha` que diz para onde vai
  ("Vai direto ao ERP." / "Vai para o supervisor.").
- **Ação que não se aplica** à situação (orçamento vencido, convertido, cancelado): some. Desabilitado só quando falta um dado que a
  pessoa pode resolver, e com o motivo perto.
- **Chip abreviado** ("28 d", "28/56"): passe `rotuloAcessivel` com o texto completo ("28 dias").
- **Palavras**: orçamento nunca é chamado de pedido na confirmação ("Orçamento 000012 salvo"); sem "servidor", "cache", "BKO" na
  tela do vendedor (use "Macuxi", "aparelho", "escritório").

## 7.2 Decisões da segunda revisão do Novo pedido e do orçamento (T-0071, 2026-11-05, sobre R-20261105-104349)
Referência: `docs/produto/referencias/R-20261103-130003-alexandre-novo-pedido.html` (telas 1 a 5, versão enxuta).
- ~~**Busca antes da trilha** (aba Itens)~~: substituída. A T-0141 (D) tirou o Catálogo da aba Itens, e a trilha-atalho saiu
  com ele; a prop `Trilha.atualTocavel` foi apagada do kit (RD-0050, 10/11). A `Trilha` volta a ser só "onde você está": o
  último item é o lugar atual, sem toque. A trilha usa `accentInk` (o `accent` sobre o fundo dá 4,17:1).
- **Uma linha por produto**, com o `ChipMedida` no alto à direita ("UN", "CX c/ 20"). Com duas medidas, o chip é tocável e alterna
  a medida da linha (mantém a quantidade; `AvisoRodape` "Medida trocada para CX c/ 20" · Desfazer). Uma segunda linha do mesmo
  produto só aparece quando as duas medidas têm quantidade (ex.: depois do "Leve mais"); aí os chips ficam só leitura.
- **Equivalente do desconto em verde** (`colors.success`, `.eq` da referência): "−R$ 0,89", "= 5,3%", "−R$ 3,84". O "+ desconto"
  (ainda sem ajuste) fica em `accentInk`; o equivalente do acréscimo, em `ink2`.
- **Detalhe do orçamento = tela 5**: selo, um cartão (itens compactos, ajuste do pedido, Total, "CIF · 28 dias"), principal
  "Converter em pedido", linha Editar | PDF, depois Duplicar (`neutro`) | Cancelar orçamento (`perigo`, abre o `Dialogo`;
  decidido na conferência de 2026-11-05, R-20261105-114721) e o Histórico. Sem frase do frete,
  sem "Desconto efetivo", Filial e Tabela. Vencido: Duplicar vira o principal, com o PDF (secundário) abaixo; nenhuma frase explicando.
- **Situação do orçamento**: "Orçamento · até 10/11" (`destaque`), "Vencido", "Cancelado" (`neutro`), "Virou pedido 000015"
  (`sucesso`), iguais na lista e no detalhe. Nunca "Orçamento expirado".
- **Depois de salvar o orçamento**, abre o orçamento (tela 5); o editor sai da pilha e o voltar leva para onde o pedido começou
  (Pedidos ou o Início; §6.1). O aviso
  "Orçamento 000012 salvo" pode vir de um invólucro local do módulo (ex.: `AvisoRapido` do Vendedor), desde que ele só repasse
  o `AvisoRodape` do kit, sem estilo próprio.
- **Teclado**: o campo focado fica inteiro acima do teclado; o rodapé Total | Avançar não sobe com o teclado. O que foi digitado
  vale no primeiro toque seguinte (Avançar, aba, Salvar, +/−), sem precisar fechar o teclado.

## 8. Checklist da revisão de UX (designer-ux, antes do merge)
1. Um só principal; os demais no nível certo. 2. Alvos ≥ 48 dp. 3. Contraste ≥ 4,5:1 (tokens do kit já passam; cor solta = 🟡).
4. Chips com texto. 5. Tarefa principal em até 3 toques a partir do Início. 6. Estados vazio, erro, carregando e sem sinal desenhados.
7. Textos da §7. 8. Sem animação própria fora dos tokens (ou com `useReduzirMovimento`).
9. Voltar e abas pela §6.1: o voltar nunca sai do app no meio de uma pilha, e o rótulo do `BackLink` diz para onde ele leva.
10. **Fiel à spec e com acabamento** (pedido do dono do produto, R-20261109-054659): a revisão compara o print do aparelho com a
    imagem aprovada em `docs/design/telas/` (ordem, tamanhos, textos). Tela fora da spec ou com cara de rascunho (valores em
    frase corrida, frase explicativa sobrando, alinhamento solto) é 🔴 e não passa.
11. **ENXUTO E CONFORTÁVEL** (§2.1, 30/11/2026): bloco da altura do conteúdo, campos curtos lado a lado, campo do tamanho do
    conteúdo, sem faixa meio vazia, uma barra de botões por bloco, espaço só por token, sem rótulo redundante nem cartão em cartão.
12. **Botão "Ações" em toda tabela com ação** (§5.7.1, 30/11/2026, ~20h10): última coluna "Ações" com título visível e o botão
    "Ações ▾" escrito e sempre visível (a coluna presa, os pontos pendentes e a exceção de Pedidos na §5.7.1); nada de "⋯", "⋮" ou ícone sozinho, nem ação só no
    clique da linha ou em botão solto em outra coluna. Fora da regra = 🔴.
13. **Casca única e menu no celular (§5.9, "BM1 só ☰" e "BM2 sim", 01/12/2026):** abaixo de 768 px o menu abre por
    um botão só com o ☰ (`aria-label="Abrir menu"`, alvo de 44 px), numa gaveta com o mesmo menu do lateral e um item ativo
    só; a mesma casca, o mesmo menu do usuário e o menu por perfil × empresa para a equipe Macuxi e para o cliente (casca,
    menu ou seletor de empresa próprios do portal é 🔴). Palavra "Menu" no botão, alvo menor que 44 px, seletor de grupo ou faixa de
    abas no lugar da gaveta é 🔴 (decisão do dono do produto).
