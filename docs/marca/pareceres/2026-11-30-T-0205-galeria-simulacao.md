# Parecer de marca — Galeria de fotos do produto, simulação (T-0205, v1.0.45)

- Data: 30/11/2026 (Manaus)
- Escopo: `nuvem/T-0205-designer-ux-simulacao` @ `da491540`: `docs/design/galeria-produto-v1045.md` e os 9 PNGs (com o `.html` e o `gerar.mjs`) em `docs/design/simulacoes/2026-11-30-galeria-produto/`. Simulação antes de ir ao Alexandre; ainda não há código.
- Base de comparação: manual §3 (paleta e contraste), §4 (layout), §5 (tipografia) e o padrão aprovado das fotos do cliente (T-0200, simulação `docs/design/fotos-cliente-v1039.md`, commit d5fa1e56, aprovada "1 A" em R-20261127-060714-alexandre).
- Evidência: os PNGs abertos um a um e a varredura de hex, família e peso no `gerar.mjs` e nos `.html`.

## Resultado: **liberado com ajustes** (2 achados, 1 média e 1 baixa)

Cor, layout dos componentes, tipografia e tom estão no manual. Os dois ajustes são da moldura da simulação e de consistência entre o ampliar do app e o do BKO; corrigir antes de levar ao Alexandre, para ele aprovar a tela como ela vai ficar.

| Item | Conferência | Situação |
|---|---|---|
| A. Cor (interface) | só tokens da paleta: Pérola `#F8F6F1`, branco, Grafite `#16202A`, Azul noite `#1E3350` (cabeçalho, Salvar, contorno da foto erguida), `#4A5562`, `#5B6673`, `#7A8593` (borda tracejada do Adicionar e dos botões de contorno), `#DFE2E6`/`#ECEEF1`/`#C9CED5`, sol claro `#F59A52` só no título de grupo do menu, `#2B3743` na tela atual do menu, erro `#A8261B` só no Remover (com texto) e sucesso `#1D6B4F`/`#E2F1EA` só no "Estoque: 17" (com texto) | conforme |
| A. Cor (fotos fictícias) | `#2B2F33`, `#33383D`, `#6E7883`, `#9AA3AD`, `#B7BEC6`, `#C9D3DE`, `#2E4A6B`, `#3F6390`, `#DDE6F0`, `#E9EAE6` e o vermelho da pinça aparecem só dentro dos SVGs que fazem o papel de foto do produto; são conteúdo do cliente, não interface | conforme |
| A. Contraste | pílula "n de N": branco sobre `#16202A` a 78% (sobre foto branca dá cerca de `#4B525A`, ~8:1); selo "Principal" `#1E3350` no `#DFE2E6` (~10:1); "Remover" `#A8261B` no branco (~7:1); textos do ampliar em branco sobre `#16202A` a 94% | conforme |
| A. Cor do visor | app: fundo `colors.ink` (o do `VisorDeFoto` que já existe); BKO: véu `#16202A` a 94%, o mesmo do ampliar aprovado na T-0200 | conforme |
| B. Logo (menu do BKO) | o menu de `03`, `04` e `06` (1366) mostra só "Distribuidora Exemplo", **sem o logo Macuxi** negativo grafite; a simulação aprovada da T-0200 tem o logo de 28 px e o nome embaixo (manual §2, MC-0056) | **MC-2100** |
| B. Marca de terceiros | "TRAVEX" e "PAF.1434" são fictícios, dentro da foto do produto (marca do produto do cliente) | conforme |
| C. Tipografia | só a pilha do sistema e a mono; pesos 400, 500, 600 e 700, nada em 800/900; "980" em mono na gaveta | conforme |
| C. Mesmo papel, mesmo jeito | o ampliar do app mostra "PAF.1434" abaixo do nome e o do BKO mostra "980", em fonte de texto | **MC-2101** |
| E. Aplicações | app: cabeçalho Azul noite, corpo Pérola, cartões brancos raio 16, a galeria antes do Preço; BKO: gaveta no padrão "Editar produto", grade de 3 com raio 12, Adicionar tracejado, Salvar/Cancelar no rodapé; ampliar com Remover e Tornar principal juntos embaixo, como na T-0200 | conforme |
| E. Sem foto no aparelho | caixa `neutralBg` com o ícone `galeria` em `ink3`, sem texto; é o mesmo estado sem foto do Catálogo já liberado (MC-0004, parecer de 14/11) | conforme |
| F. Voz | "Fotos", "Principal", "Adicionar", "n de N", "Remover", "Tornar principal", "Fechar": curtos e diretos, sem jargão | conforme |

## Achados

### MC-2100 — menu do BKO sem o logo Macuxi (média)
| Campo | Conteúdo |
|---|---|
| Onde | `03-bko-fotos-produto.png`, `04-bko-ampliar-ou-ordenar.png` e `06-bko-ordenar.png` (1366); `gerar.mjs:151` |
| Tipo | logo · aplicação |
| Fere | manual §2 (logo do menu lateral do BKO, MC-0056) e §4 (BKO: menu grafite com o logo negativo grafite) |
| Correção | antes: `<nav class="menu"><b>Distribuidora Exemplo</b>…` → depois: o mesmo bloco da T-0200, `<img src="../../../marca/ativos/2026-11-12-v1/macuxi-logo-negativo-grafite.svg" height="28" alt="Macuxi Força de Vendas"><span>Distribuidora Exemplo</span>` (nome em `#C9CED5`, uma linha abaixo, fora da área de proteção). Ajustar o caminho relativo à pasta `simulacoes/2026-11-30-galeria-produto/` e gerar de novo os três PNGs |
| Dono | designer-ux |

### MC-2101 — identificador diferente no ampliar do app e do BKO (baixa)
| Campo | Conteúdo |
|---|---|
| Onde | `02-app-ampliar.png` (subtítulo "PAF.1434") x `04-bko-ampliar-ou-ordenar.png` e `-390` (subtítulo "980"); `gerar.mjs:192` |
| Tipo | tipografia · aplicação |
| Fere | checklist C (mesmo papel, mesmo jeito em telas equivalentes) e manual §5.1 (código do produto em mono) |
| Correção | o spec diz "nome e código do produto": mostrar **"980"** nos dois ampliares. No BKO, `<span>980</span>` → `<span><code>980</code></span>` (`ui-monospace`, `tabular-nums`, como na linha da gaveta). No app, trocar `PAF.1434` por `980` no subtítulo do visor |
| Dono | designer-ux |

## Pendências
Os dois achados voltam ao designer-ux. Reteste nos PNGs gerados de novo, antes de a simulação ir ao Alexandre. Depois do "aprovo", a validação do código (modulo-catalogo) passa de novo pela marca, no print do aparelho e do BKO.
