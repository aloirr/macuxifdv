# Revalidação de marca: T-0213, padrão de tela de cadastro do BKO (simulação), rodada 2 (30/11/2026)

> design-de-marca · 30/11/2026 (Manaus) · T-0213.
> Entrega revista: `docs/design/simulacoes/cadastro-bko/` no branch `agente/designer-ux-t0213-simulacao-cadastro-bko`, commit `a8370c124` (rodada 2).
> Parecer anterior: `docs/marca/auditorias/2026-11-30-t0213-cadastro-bko.md` (branch `agente/design-de-marca-t0213-padrao-cadastro`), aprovada com ajustes, MC-2003 a MC-2006.
> Conferência pelos pixels dos PNGs regerados (script de medição, não a olho), pelo `base.css` e pelos HTML gerados.

## Parecer: **APROVADA** (recomendação; sem achado de marca em aberto)

Só o Alexandre aprova a marca: este parecer é recomendação. Os quatro achados da rodada 1 estão corrigidos nos PNGs, e as mudanças novas (Destacar, ação escrita, Inativo/Inativa) não ferem o manual. A cor da aba ativa continua com o Alexandre (A Azul noite, recomendada · B laranja em todas as abas · C laranja só no formulário).

## Reteste dos achados

| ID | O que foi pedido | Conferido | Resultado |
|---|---|---|---|
| MC-2003 | sublinhado da aba ativa com 3 px reais | `base.css:94` `.aba.ativa { box-shadow: inset 0 -3px 0 #1e3350 }`, sem depender do `-mb-px`. Pixels: 3 linhas `#1E3350` em `catalogo-form-depois-1366.png` (y 112–114), `tabelas-preco-depois-1366.png`, `catalogo-depois-1366.png` e `trilhas-depois-1366.png` (y 163–165), `clientes-form-depois-1366.png` (y 105–107); a 390 px, `catalogo-form-depois-390.png`, `catalogo-depois-390.png`, `tabelas-preco-depois-390.png` e `clientes-form-depois-390.png` também com 3 px. Opção B (`catalogo-form-aba-laranja-1366.png`): 3 linhas `#C2540A`. O "antes" (`.abas.kit-atual`) continua com 2 px, como deve, porque retrata o kit de hoje | **fechado** |
| MC-2004 | só marcas inventadas | Catálogo: Serra Verde, Buritizal, Campo Claro, Lavrado, Malacacheta, Cauamé, Tacutu; Marcas concorrentes: Anauá, Buritizal Premium, Surumu, Ajarani, Tacutu Mais. Busca por mais de 40 marcas reais de bens de consumo em todos os `*.html` e no README: nenhuma ocorrência (antes e depois) | **fechado** |
| MC-2005 | a volta é sempre "Reativar" | README, linhas 15, 22–25 e 27, e decisão 2 ("A volta é sempre 'Reativar'"); nenhum "Ativar" sozinho nos HTML; PNGs de Marcas e Transportadoras mostram "Reativar" | **fechado** |
| MC-2006 | "Ações ▾" e "+ Novo" com a mesma altura no rodapé | `base.css:104` `.rodape-fixo .btn-acoes { height: 42px }`. Pixels a 1366: os dois botões com 42 px em Marcas, Transportadoras, Tabelas de preço, Trilhas, Trade, Clientes, Carteira e Plano de RV; o "Exportar CSV" escrito também 42 px | **fechado** |

## Mudanças novas da rodada 2

| Item | Parecer |
|---|---|
| **"Destacar" / "Tirar destaque"** (Catálogo, no lugar de "Marcar como destaque") | ok de voz: verbo direto, curto, no infinitivo; o par diz o que acontece. O selo da linha continua "Destaque" (`b-pending`: `#1E3350` em `#DFE2E6`, 9,83:1, ok). Link em Azul noite 600, como "Editar": o laranja não entra. |
| **1 ação escrita no lugar do "Ações ▾"** (decisão 8 do README) | ok de marca: mesmo estilo do "Editar" (link Azul noite 600); perigo ("Inativar") em `#A8261B` (7,10:1 no Pérola/branco, com diálogo); "Reativar" e "Cadastrar" em Azul noite. No rodapé, a ação única vira botão secundário ("Exportar CSV", "Ações ▾" só com 2 ou mais). Um papel, um jeito, em todas as telas vistas. |
| **"Inativo" / "Inativa"** no lugar de "Arquivado" / "Arquivada" e "Desativado" | ok: o selo usa a mesma palavra do botão "Inativar"; gênero acompanha o cadastro (questionário e de-para: Inativo; marca, transportadora, filial, trilha: Inativa). "Arquivad*" só sobra nos `*-antes.html`, que retratam a tela de hoje. |
| **Paleta** | todos os hex do `base.css` e dos HTML estão na §3 do manual: `#16202A`, `#1D6B4F`, `#1E3350`, `#2B3743`, `#34404D`, `#4A5562`, `#7A4F00`, `#7A8593`, `#A8261B`, `#C2540A` (só na opção B), `#C9CED5`, `#DFE2E6`, `#E2F1EA`, `#ECEEF1`, `#F59A52` (só no menu lateral escuro, como já aprovado), `#F8F6F1`, `#FDE8E6`, `#FFF1D6`, `#FFFFFF`. Nenhuma cor nova. |

## Observação fora do escopo de marca (não é achado MC)

No Catálogo a 1366 px, o "Editar" muda de posição entre as linhas com "Tirar destaque" e com "Destacar" (larguras diferentes da ação escrita). É alinhamento de layout, do designer-ux e do corretor; a marca não segura por isso.

## Depende do Alexandre

1. A cor da aba ativa no FDV: A) Azul noite com 3 px e peso 600 (recomendada); B) laranja em todas as abas; C) laranja só no formulário. Texto proposto para a §4.1 do manual no parecer da rodada 1.
2. Os nomes das ações (README, decisão 2): a marca recomenda aprovar "Excluir", "Inativar" / "Reativar", selo "Inativo/Inativa" e "Destacar" / "Tirar destaque".
3. A ação escrita com 1 ação só (README, decisão 8): a marca não se opõe; é decisão de uso.

MC-2003 a MC-2006 fecham com esta revalidação (registrar no `catalogo.md` junto com o parecer da rodada 1, quando o branch da marca entrar).
