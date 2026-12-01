# Revalidação de marca: T-0213, cadastro do BKO com a janela (simulação), rodada 4 (30/11/2026)

> design-de-marca · 30/11/2026 (Manaus) · T-0213.
> Entrega revista: `docs/design/simulacoes/cadastro-bko/` no branch `agente/designer-ux-t0213-simulacao-cadastro-bko`, commit `34f919706` (rodada 4, janela de cadastro).
> Referência: manual §3 (paleta), §4.2 (janela, decisão do Alexandre de 30/11/2026, ~12h15) e §5 (tipografia), no branch `agente/design-de-marca-t0213-padrao-cadastro`. Parecer anterior: `2026-11-30-t0213-cadastro-bko-rev2.md` (aprovada, MC-2003 a MC-2006 fechados).
> Conferência pelos pixels dos PNGs (script de medição), pelo `base.css` e pelos HTML gerados; contraste calculado pela fórmula da WCAG.

## Parecer: **APROVADA COM AJUSTES** (recomendação; MC-2102 e MC-2103, os dois de gravidade baixa)

Só o Alexandre aprova a marca: este parecer é recomendação. A janela segue o §4.2 e a paleta. Os dois ajustes são de consistência fina e não mudam o desenho.

## Conferência

| Item | Conferido | Resultado |
|---|---|---|
| Tamanho | 1366: Transportadoras x 363–1003 (640 px, média); Usuários x 203–1163 (960 px, grande) | ok |
| Sombra | uma só na janela, `0 16px 40px` grafite `rgba(22,32,42,.28)` (`base.css:121`), sem degradê de preenchimento nem brilho; a 390 px, `box-shadow: none` (`:194`). Lista, rodapé fixo e aviso de salvo sem sombra (o aviso usa borda `#1D6B4F` no `#E2F1EA`, com texto) | ok, salvo MC-2103 |
| Véu | `rgba(22,32,42,.45)` (`base.css:114`); pixel medido no Pérola `#929597`, esperado `#929697` (diferença de arredondamento) | ok, grafite da paleta |
| 390 px | as 14 capturas `*-janela*-390.png` em 390×844, com o topo `#1E3350` e o Salvar `#1E3350` na última faixa da tela, sem rolar; título branco 12,77:1, linha de identificação `#C9CED5` 8,07:1; abas e corpo no branco | ok, salvo MC-2102 |
| Salvar | branco no `#1E3350`, 12,77:1; à esquerda no rodapé da janela, em todas as telas | ok |
| Cancelar | `#16202A` no branco, 16,48:1; borda `#7A8593` | ok |
| Borda dos campos | `#7A8593` medido no PNG (3,75:1 no branco, acima de 3:1 de componente) | ok |
| Foco | 1366: anel Azul noite 2 px no X sobre branco; 390: anel Sol claro `#F59A52` no Azul noite, 5,85:1 | ok |
| Aviso ao salvar | faltou campo: texto literal aprovado de `componentes.md` §5.6 em `#A8261B`, borda do campo em `#A8261B`; salvou: "Transportadora salva" em verde com texto (verde só com texto, §3) | ok |
| Cabeçalho branco no computador (decisão 11) | branco com a divisa `#DFE2E6`; o Azul noite fica na tela cheia do celular. É a recomendação da marca: na 1366 a janela é peça sobre a lista, e um bloco Azul noite competiria com o "+ Novo" e com o menu lateral | ok (depende do Alexandre) |
| Diálogo "Inativar" | título-pergunta "Inativar a transportadora Rodoviária Norte Cargas?": direto, diz o registro e a consequência, sem texto de garantia. Ação "Inativar" no `#A8261B` com branco (7,10:1), à esquerda; "Cancelar" secundário (`#16202A`, borda `#7A8593`) ao lado. O verbo do botão repete o do título: quem lê sabe o que confirma. A 390 px, folha de baixo, com os dois botões à vista | ok de voz e hierarquia |
| Paleta | hex no `base.css` e nos HTML: `#16202A`, `#1D6B4F`, `#1E3350`, `#2B3743`, `#34404D`, `#4A5562`, `#7A4F00`, `#7A8593`, `#A8261B`, `#C2540A` (só na opção B/C da aba), `#C9CED5`, `#DFE2E6`, `#E2F1EA`, `#ECEEF1`, `#F59A52`, `#F8F6F1`, `#FDE8E6`, `#FFF1D6`, `#FFFFFF`, e `#3A4D68` (MC-2102) | ok, salvo MC-2102 |
| Tipografia | fonte do sistema; código (CL07, 100231) em mono | ok (§5) |

## Achados

| ID | Onde | Tipo | Fere | Gravidade | Correção | Dono |
|---|---|---|---|---|---|---|
| MC-2102 | `base.css:198`, X da janela a 390 px (todas as `*-janela*-390.png`) | cor | §3 (cor no papel aprovado) | baixa | `border-color: #3A4D68` → `#C9CED5`. O `#3A4D68` só está aprovado como trilho da barra de sincronização na entrada do app (§4); como contorno do X no Azul noite ele dá 1,48:1 e some. `#C9CED5` é o contorno do botão secundário no escuro já aprovado (8,07:1 no `#1E3350`) | designer-ux |
| MC-2103 | `base.css:115` (`.dialogo`) × `:121` (`.janela`) e README, "Pontos de marca da janela" | aplicação | §4.2 (uma sombra, um véu) | baixa | o diálogo pequeno usa `0 20px 48px rgba(22,32,42,.3)` e a janela `0 16px 40px rgba(22,32,42,.28)`; o README diz que é a mesma. Usar uma sombra só nos dois, a do `Dialog` do kit (`overlay.tsx:117`, `shadow-xl`), como o próprio README manda na `JanelaCadastro`, e escrever o valor no README | designer-ux |

## Depende do Alexandre (README)

1. **Decisão 9**: Questionários sem janela (documento com versão) e Trilhas na janela grande. A marca não se opõe; é decisão de uso.
2. **Decisão 10**: a ordem "ação à esquerda, Cancelar ao lado" no diálogo pequeno. A marca recomenda para **todo `Dialog` do BKO**: um jeito só em toda a casa é o que faz a ação ser achada sem ler. Hoje, no computador, o grupo do diálogo fica à direita e o da janela à esquerda; com "todo `Dialog`", vale alinhar os dois do mesmo lado (decisão de layout do designer-ux).
3. **Decisão 11**: cabeçalho branco da janela no computador e Azul noite só na tela cheia do celular. Recomendada pela marca.
4. **Decisão 12**: a Carteira como está até o recado do SIM-MENU. Decisão de produto; sem efeito de marca.
5. **Aba ativa (decisão 7)**: A) Azul noite com 3 px e peso 600 (recomendada; é a da simulação); B) laranja em todas as abas; C) laranja só no formulário, agora dentro da janela (`catalogo-janela-aba-laranja-1366.png`).

Ao corrigir MC-2102 e MC-2103, o designer-ux regera os PNGs e a marca retesta nos pixels.
