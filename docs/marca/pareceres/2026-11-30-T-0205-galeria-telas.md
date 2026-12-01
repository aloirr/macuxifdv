# Parecer de marca — Galeria de fotos do produto, telas reais (T-0205, v1.0.46)

- Data: 30/11/2026 (Manaus). Rodada única (decisão V2: só achado alto segura; o resto vai ao lote do fim do dia).
- Escopo:
  - `nuvem/T-0205-modulo-catalogo-telas` @ `767c37ed`: `modules/catalogo/web/pages/galeria-produto.tsx` (BKO) e `modules/catalogo/app/telas/galeria.tsx` (ficha do app, sem print: conferido no código);
  - `nuvem/T-0205-engenheiro-apps-visor` @ `9d2a59d2`: `apps/mobile/src/components/visor-foto.tsx` (contador "n de N" do visor).
- Evidência: prints reais do BKO em 1366 e 390 (`03-bko-fotos-produto`, `04-bko-ampliar`, `06-bko-ordenar-teclado`), abertos um a um. O selo vermelho "1 Issue · 1 Insight" é do modo de desenvolvimento do Next e foi ignorado. As fotos coloridas numeradas são fotos de teste (conteúdo, não interface).
- Base: simulação validada `nuvem/T-0205-designer-ux-simulacao` @ `a57ef82` (parecer `2026-11-30-T-0205-galeria-simulacao.md`, no branch `nuvem/T-0205-design-de-marca-simulacao`) e o manual §3, §4 e §5.
- Diferença conhecida e aceita: o BKO real abre a janela grande `JanelaCadastro` com abas (Ficha, Aplicação, Referências, Oferece junto), não a gaveta lateral de 560 px da simulação. A janela é componente já liberado; o cabeçalho escuro dela no 390 e o anel de foco do ✕ não são da T-0205.

## Resultado: **liberado com ajustes** (6 achados: 3 médios e 3 baixos; nenhum alto, nada segura)

| Item | Conferência | Situação |
|---|---|---|
| A. Cor (BKO) | grade `bg-surface`, borda `line`, Adicionar tracejado `ink-3` (`#7A8593`), selo "Principal" `accent-ink` no `accent-soft` (Azul noite no Azul suave, 9,83:1), foco e alvo de arraste `accent` (Azul noite), véu do ampliar `ink` a 94% (o mesmo da T-0200), Salvar Azul noite | conforme |
| A. Cor (Remover) | `text-danger` passado ao `Button` secundário perde para o `text-ink` do contorno: no print, "Remover" sai em grafite, sem a cor de ação destrutiva da simulação | **MC-2411** |
| A. Cor (contornos do ampliar) | ✕ com `border-white/80` e setas com `border-white/60` e `bg-ink/60`: transparências que viram cinzas fora da paleta; a simulação usa `#C9CED5` | **MC-2415** |
| A. Cor (app) | caixa da galeria `surface`, borda `line`, ícone `galeria` em `ink3` no estado sem foto (como o Catálogo, MC-0004) | conforme |
| A. Cor (app, fundo do slide) | o slide é sempre `neutralBg` (Névoa `#ECEEF1`), também com a foto carregada; com `contain`, a foto fica com faixas cinza dos lados. A simulação mostra a foto sobre branco e a Névoa só na foto que não veio | **MC-2412** |
| A. Token (app) | pílula com `rgba(22,32,42,0.78)` e `#FFFFFF` escritos no código (valores certos, mas fora do token) | **MC-2413** |
| A. Contraste | "2 de 5" branco no `ink` 94% (>15:1); selo 9,83:1; pílula do app ~8:1 sobre foto branca | conforme |
| B. Logo | menu do BKO com o logo negativo grafite e "Força de Vendas" (prints 1366); nada de marca de terceiro na interface | conforme |
| C. Tipografia | "Fotos" h3 15/600, "980" em mono no subtítulo da janela, selo 13/600, Adicionar 15/600, contagem do ampliar 15/600 (igual à simulação) | conforme |
| C. Contador do visor do app | `contador` 16/600; a simulação aprovada (`02-app-ampliar`) tem 14/600, o mesmo da pílula da ficha | **MC-2414** |
| E. Aplicação (BKO, 1366) | grade de 3 colunas em largura total da janela: cada quadrado tem ~295 px (a simulação tinha ~163 px na gaveta de 560); só a seção Fotos ocupa a tela, e Descrição e o resto da ficha somem abaixo da dobra | **MC-2410** |
| E. Aplicação (BKO, 390) | grade de 3 com quadrados de ~110 px, Descrição logo abaixo; ampliar com setas embaixo da foto e os dois botões dividindo a largura, como na simulação | conforme |
| E. Ordenar pelo teclado (`06`) | foto em foco com contorno Azul noite de 2 px, sem cor nova; a ordem muda na grade | conforme |
| E. Ampliar (`04`) | só "2 de 5" e Fechar no topo (sem nome nem código, como fechou o MC-2105 da simulação); Remover e Tornar principal juntos embaixo, como na T-0200 | conforme (fora o MC-2411) |
| F. Voz | "Fotos", "Principal", "Adicionar", "2 de 5", "Remover", "Tornar principal": curtos e diretos | conforme |

## Achados

### MC-2410 — grade de fotos grande demais na janela do BKO (média)
| Campo | Conteúdo |
|---|---|
| Onde | BKO › Catálogo › Editar produto › Ficha, 1366 (`03-bko-fotos-produto-1366.png`, `06-bko-ordenar-teclado-1366.png`); `modules/catalogo/web/pages/galeria-produto.tsx:182` |
| Tipo | aplicação |
| Fere | ENXUTO E CONFORTÁVEL (Alexandre, 30/11, ~19h55: bloco só com a altura que o conteúdo pede) e checklist E (a tela tem de ser a simulação aprovada: quadrados de ~163 px) |
| Correção | antes: `<div className="grid grid-cols-3 gap-3" role="list">` → depois: `<div className="grid max-w-[512px] grid-cols-3 gap-3" role="list">` (3 × ~160 px + 2 × 12). No 390 nada muda (a janela tem menos de 512 px) |
| Dono | modulo-catalogo |

### MC-2411 — "Remover" sem a cor de perigo (média)
| Campo | Conteúdo |
|---|---|
| Onde | ampliar do BKO, 1366 (`04-bko-ampliar-1366.png`); `galeria-produto.tsx:325` |
| Tipo | cor |
| Fere | manual §3 (erro `#A8261B` marca a ação destrutiva, sempre com texto) e a simulação validada ("Remover" `#A8261B` no branco, ~7:1) |
| Correção | o `cx` não resolve conflito de classe e o `text-ink` do `CONTORNO_SECUNDARIO` ganha do `text-danger`. Antes: `className="flex-1 text-danger sm:flex-none"` → depois: `className="flex-1 text-danger! sm:flex-none"` (ou uma variante do kit, se o designer-ux preferir). Texto e ícone da lixeira em `danger` `#A8261B` no branco |
| Dono | modulo-catalogo |

### MC-2412 — Névoa atrás da foto carregada na ficha do app (média)
| Campo | Conteúdo |
|---|---|
| Onde | app Campo › ficha do produto, galeria; `modules/catalogo/app/telas/galeria.tsx:22` e `:84` |
| Tipo | cor · aplicação |
| Fere | simulação validada (`.gal` em branco; Névoa só no estado sem foto, `05-app-foto-nao-baixada`) e manual §3 (Névoa é fundo de estado neutro, não moldura de foto) |
| Correção | antes: `slide: { …, backgroundColor: colors.neutralBg }` sempre → depois: `backgroundColor: uri ? colors.surface : colors.neutralBg` no `Slide` (o estilo base fica sem cor) |
| Dono | modulo-catalogo |

### MC-2413 — cor da pílula escrita no código do app (baixa)
| Campo | Conteúdo |
|---|---|
| Onde | `modules/catalogo/app/telas/galeria.tsx:86-87` |
| Tipo | cor |
| Fere | checklist A (cor só pelo token, nunca hex solto) |
| Correção | `'#FFFFFF'` → `colors.surface` (como o ✕ do visor); `'rgba(22,32,42,0.78)'` → token novo no `packages/ui` (por exemplo `colors.pilulaSobreFoto`, Grafite `#16202A` a 78%), criado pelo designer-ux e usado pelo módulo |
| Dono | modulo-catalogo (o token: designer-ux) |

### MC-2414 — contador do visor do app maior que o aprovado (baixa)
| Campo | Conteúdo |
|---|---|
| Onde | visor de foto do app, galeria; `apps/mobile/src/components/visor-foto.tsx:300` |
| Tipo | tipografia |
| Fere | checklist C (mesmo papel, mesmo jeito: a pílula da ficha e o contador do visor são "n de N") e a simulação `02-app-ampliar` (14/600) |
| Correção | `contador: { ...fonte.semibold, fontSize: 16, … }` → `fontSize: 14` |
| Dono | engenheiro-apps |

### MC-2415 — contornos translúcidos no ampliar do BKO (baixa)
| Campo | Conteúdo |
|---|---|
| Onde | ampliar do BKO (`04-bko-ampliar-1366.png` e `-390`); `galeria-produto.tsx:266` (setas) e `:303` (Fechar) |
| Tipo | cor |
| Fere | manual §3 (nada de cor "quase igual": branco a 60–80% sobre o véu vira cinza fora da paleta) e a simulação (`.afechar` com borda `#C9CED5`) |
| Correção | Fechar `border-white/80` → borda `#C9CED5` (o `claroNaFaixa` do `contraste.ts`; o kit web ainda não tem a classe, o designer-ux cria o token `--color-claro-na-faixa`); setas `border-white/60 bg-ink/60` → a mesma borda, sem fundo (o véu já é `ink` a 94%) |
| Dono | modulo-catalogo |

## Numeração
Os números da simulação (MC-2104, MC-2105 e MC-2106, no branch `nuvem/T-0205-design-de-marca-simulacao`) colidem com o main, onde MC-2104 a MC-2107 já são da T-0213 e da T-0214. Este parecer usa MC-2410 a MC-2415, livres no main e em todos os `origin/*` (o maior em uso era MC-2409). A renumeração da simulação fica para o merge daquele branch.

## Pendências
- `modulo-catalogo`: MC-2410, MC-2411, MC-2412, MC-2413 e MC-2415. `engenheiro-apps`: MC-2414. `designer-ux`: os tokens da pílula (MC-2413) e da borda clara (MC-2415).
- Nenhum segura a entrega (decisão V2): vão ao lote do fim do dia. Reteste no print do BKO (1366) e no print do aparelho quando houver.
