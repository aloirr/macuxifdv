# T-0225 (BM2): menu do BKO e do portal no celular com o botão ☰ e a gaveta

Regra: `docs/design/componentes.md` §5.9 ("BM1 só ☰" e "BM2 sim", 01/12/2026). Menu S4 da T-0224 (`docs/desenho/T-0224.md`,
item 12). Tokens de `apps/web/app/globals.css` e do kit `packages/ui/src/web`. Gerar de novo:
`NODE_PATH=$(npm root -g) node docs/design/simulacoes/T-0225/gerar.mjs` (390×844, escala 2, página inteira; falha com alvo de
toque abaixo de 44 px ou rolagem lateral).

## Prints (390 px)

| Print | Tela |
|---|---|
| `bko-fechada-390.png` | BKO, Cadastros › Clientes, gaveta fechada |
| `bko-aberta-390.png` | BKO, Cadastros › Clientes, gaveta aberta |
| `portal-fechada-390.png` | Portal `/config`, Plataforma › Empresas, gaveta fechada |
| `portal-aberta-390.png` | Portal `/config`, Plataforma › Empresas, gaveta aberta |

Dados fictícios. A gaveta do BKO passa da altura da tela; o print mostra a lista inteira (no aparelho ela rola dentro da gaveta).

## Decisões em aberto (com recomendação)

1. **Largura da gaveta.** Recomendo `min(320 px, largura − 56 px)`: a 390 px fica com 320 px e sobra uma faixa do véu para tocar
   e fechar.
2. **Fecha ao escolher um item.** Recomendo que sim: a tela nova abre sem a gaveta por cima. Também fecha com X, Esc e toque no véu.
3. **Sino e usuário.** Recomendo que fiquem no cabeçalho, fora da gaveta: são usados sem abrir o menu e já têm lugar fixo (T-0216 e
   T-0217).
4. **Data no cabeçalho a 390 px.** Com o ☰ a mais, a data curta com o dia da semana ("Ter., 1 dez. - 05:45") não cabe e fica
   cortada. Recomendo tirar o dia da semana abaixo de 640 px ("1 dez. - 05:45"), mantendo o logo no cabeçalho. Alternativa: logo
   só na gaveta, abaixo de 768 px.
5. **Empresa no portal.** Recomendo o seletor de empresa no topo da gaveta, no lugar do nome em texto do BKO (D6.4 da T-0224), para
   o time Macuxi trocar de empresa sem sair do menu.
6. **Grupos abertos.** Recomendo abrir só o grupo da tela atual, com os outros fechados, para o item ativo aparecer sem rolar.
