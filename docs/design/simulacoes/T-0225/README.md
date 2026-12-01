# T-0225 (BM2): menu do BKO e do portal no celular com o botão ☰ e a gaveta

Regra: `docs/design/componentes.md` §5.9 ("BM1 só ☰" e "BM2 sim", 01/12/2026). Menu S4 da T-0224 (`docs/desenho/T-0224.md`,
item 12). Tokens de `apps/web/app/globals.css` e do kit `packages/ui/src/web`. Gerar de novo:
`NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0225/gerar.mjs` (390×844, escala 2, página inteira; falha com alvo de
toque abaixo de 44 px ou rolagem lateral).

## Prints (390 px)

| Print | Tela |
|---|---|
| `bko-fechada-390.png` | BKO, Cadastros › Clientes, gaveta fechada, cabeçalho na opção A da decisão 4 |
| `bko-fechada-390-c.png` | o mesmo, cabeçalho na opção C da decisão 4 |
| `bko-aberta-390.png` | BKO, Cadastros › Clientes, gaveta aberta |
| `portal-fechada-390.png` | Portal `/config`, Plataforma › Empresas, gaveta fechada (opção A) |
| `portal-aberta-390.png` | Portal `/config`, Plataforma › Empresas, gaveta aberta |

Dados fictícios. A gaveta do BKO passa da altura da tela; o print mostra a lista inteira (no aparelho ela rola dentro da gaveta).
Abaixo de 768 px a trilha do cabeçalho mostra só o grupo ("Cadastros", "Plataforma"); o nome da tela fica no título (§5.9).

Já na regra (§5.9): fecha ao escolher um item; só o grupo da tela atual aberto; seletor de empresa no topo no portal (D6.4 da
T-0224); sino e usuário no cabeçalho (T-0216 e T-0217).

## Decisões em aberto (com recomendação)

- **1. Largura da gaveta.** Recomendo `min(320 px, largura − 56 px)`: a 390 px fica com 320 px e sobra uma faixa do véu para
  tocar e fechar.
- **4. Logo e data no cabeçalho abaixo de 640 px.** Hoje a data curta é "Seg., 30 nov." (MC-2410 da T-0224); com o ☰ a mais,
  ela e o logo inteiro não cabem com a área de proteção do logo (MC-2416).
  - **A** (`bko-fechada-390.png`): logo inteiro e data sem o dia da semana ("1 dez. - 05:45"); o logo fica a 8 px do ☰, abaixo
    dos ~15 px de proteção (MC-2416 continua).
  - **B**: sem logo no cabeçalho; logo só na gaveta; data "Ter., 1 dez. - 05:45".
  - **C** (`bko-fechada-390-c.png`): símbolo do logo no cabeçalho, com 16 px livres de cada lado, e o logo inteiro na gaveta;
    data "Ter., 1 dez. - 05:45".

  Recomendo **C** (recomendação da marca; em segundo, B).
- **7. Topo da gaveta.** Faixa Azul noite de 64 px com o logo negativo azul-noite de 24 px, que continua o cabeçalho; o menu
  lateral do computador usa o topo grafite com o logo negativo grafite de 28 px (MC-0056, MC-2417). Recomendo manter o Azul
  noite (recomendação da marca).
