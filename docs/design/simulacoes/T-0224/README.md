# T-0224: simulação dos itens 4, 5, 6 e 9 (paridade com o ERP)

Base: v1.0.45 (`alexandre/v1045-conjunto` @ 55c9c94f0): cabeçalho Azul noite da T-0216, menu da T-0214 e padrão de cadastro da T-0213. Tokens de `apps/web/app/globals.css` e do kit `packages/ui/src/web`. Gerar de novo: `node docs/design/simulacoes/T-0224/gerar.mjs`. O script grava os HTML e os PNG (1366×768 e 390×844, escala 2, página inteira) e falha se, a 390 px, a página rolar de lado fora da tabela ou se um alvo de toque tiver menos de 44 px.

## Prints

| Item | Tela | 1366 | 390 |
|---|---|---|---|
| 4 | Produtos › Tabelas de preço, aba Preço da UN | `item4-tabelas-preco-1366.png` | `item4-tabelas-preco-390.png` |
| 4 | Parâmetros › De-para | `item4-de-para-1366.png` | `item4-de-para-390.png` |
| 4 | Acesso › Usuários | `item4-usuarios-1366.png` | `item4-usuarios-390.png`, `item4-usuarios-rolada-390.png` |
| 4 | Trade › Cadastros, aba Mix de ruptura | `item4-trade-mix-1366.png` | `item4-trade-mix-390.png` |
| 5 | Empresa › Integração, Situação por cadastro | `item5-integracao-1366.png` | `item5-integracao-390.png` |
| 6 | Portal `/config`, Plataforma › Empresas | `item6-portal-empresas-1366.png` | `item6-portal-empresas-390.png` |
| 6 | Portal, troca de empresa no menu do usuário | `item6-portal-trocar-empresa-1366.png` | `item6-portal-trocar-empresa-390.png` |
| 6 | Portal, alternativa do desenho do engenheiro (D6.2 a D6.4) | `item6-portal-alternativa-1366.png` | `item6-portal-alternativa-390.png` |
| 9 | Operação › Pedidos | `item9-pedidos-1366.png`, `item9-pedidos-rolada-1366.png` | `item9-pedidos-390.png`, `item9-pedidos-rolada-390.png` |

Os prints "rolada" mostram a mesma lista rolada de lado. Em Usuários, ficam no lugar as colunas Código no ERP e Nome. Em Pedidos, ficam no lugar Filial, Número e Cliente (em 1366 e a 390 px). O resto passa por baixo delas.

## O que muda

**Item 4: cada campo na sua coluna** (proposta de kit para `TabelaDados` e `ListaCadastro`)
- Célula de lista com um dado só. Código vem antes da descrição ou do nome (`Código | Produto`, `Código no ERP | Nome`). Cliente, vendedor, filial, condição e tabela ficam em colunas próprias.
- Coluna nova `fixa: 'esquerda'` no kit (`position: sticky`, como em `modules/vendedor/web/components/orders/tabela-pedidos.tsx`). Ficam presas o Código e a 1ª coluna. Quando a tabela não cabe, o resto rola de lado. A sombra aparece só com rolagem e só na borda da última coluna presa.
- A 390 px, todas as colunas aparecem. A `prioridade` deixa de esconder coluna nas listas, e o resumo embaixo do nome sai (decisão 1). O título da coluna quebra em até 2 linhas, e o texto longo quebra por palavra (máx. 150 px).
- Seletores, filtros, títulos e subtítulos continuam como hoje, com um rótulo só.

**Item 5: integração por coluna.** As colunas são Cadastro | Situação | Último envio | Falha | Ação sugerida | Log. A Falha diz o que aconteceu, e a Ação sugerida diz só o que fazer, sem repetir a falha. Quando a tela consegue fazer a ação, ela aparece como botão ("Reprocessar"). O "Ver log" aparece em toda linha, e o menu "⋯" da linha sai. Linhas com falha vêm primeiro, como hoje.

**Item 6: portal com o menu e o cabeçalho do BKO.** Há duas propostas, A e B (decisão 8). Proposta A (`item6-portal-empresas`, `item6-portal-trocar-empresa`): O cabeçalho Azul noite é o mesmo (data, trilha, sino, menu do usuário), e o menu lateral também (operação, divisa, Empresa, Parâmetros, Acesso). O grupo Plataforma vem por último, com os itens direto nele, sem submenu, em ordem alfabética (Comunicados, Diagnósticos, Empresas, Frases da carga), e só aparece para o time Macuxi. O seletor de empresa sai do menu lateral e vai para o menu do usuário ("Trocar empresa"), onde o BKO já mostra a empresa. Proposta B (`item6-portal-alternativa`, desenho do engenheiro em `docs/desenho/T-0224.md`): a mesma moldura, com o menu só de Plataforma, a divisa e Empresa. O seletor de empresa fica no topo do menu lateral (a 390 px, antes do grupo), e o sino não aparece.

**Item 9: lista de pedidos.** A ordem das colunas é Filial | Número | Data | Cód. cliente | Cliente | Cód. vendedor | Vendedor | Vlr. tabela | Financ. % | Financ. R$ | Desc. % | Desc. R$ | Acrésc. % | Acrésc. R$ | Total | Condição | Situação | Ações. O "Ajuste" sai. A conta segue o D9.2 do desenho do engenheiro, em centavos: Vlr. tabela (tabela cheia) + Financ. R$ − Desc. R$ + Acrésc. R$ = Total. Os dados fictícios fecham exatamente.
- Financ. % é o % do prazo, com sinal (+ acréscimo, − desconto financeiro). Desc. % e Acrésc. % são calculados sobre Vlr. tabela + Financ. R$, com 2 casas. Desc. e Acrésc. nunca têm sinal, e zero aparece como "0,00".
- O "R$" fica só nas células de Vlr. tabela e Total. Nas colunas com "R$" ou "%" no título, a célula mostra só o número. O Total vem em negrito. A Filial mostra o código (`branch_code`), e a Condição mostra o prazo ("28/42 dias").
- As 18 colunas não cabem em 1366, e a tabela rola de lado, com Filial, Número e Cliente presos à esquerda e sombra na borda (decisão 5). Os títulos quebram em 2 linhas, e Cliente, Vendedor, Condição e o selo da Situação quebram por palavra.

## Item 3: campo de data no kit (especificação; o código fica para depois)
- `input[type=date]`, `input[type=month]` e `input[type=time]` recebem `width: 100%`, `max-width: 100%`, `min-width: 0` e `appearance: none` (no Safari/iOS o campo nativo tem largura mínima própria e passa da borda). Entra em `CLASSE_CAMPO` e numa regra de base do `globals.css` do BKO, para pegar os campos que não usam o kit.
- O rótulo do campo de data também recebe `min-width: 0`. Em tela larga, o filtro de data tem 168 px.
- A 390 px, cada filtro de data ocupa a largura toda. O par De/Até fica lado a lado em 2 colunas iguais (`grid-template-columns: 1fr 1fr`), como em `item9-pedidos-390.png`.
- O formato segue o idioma do navegador (dd/mm/aaaa em pt-BR). Nenhum texto de ajuda.
- Para conferir: Chromium e WebKit do Playwright a 390 px nas telas do levantamento (Calendário, Rotas, Painel, Trajeto, Farol, Metas, Plano RV, Pesquisa, Trade, Trilhas). Nenhum campo pode passar da borda (`getBoundingClientRect().right ≤ 390 − 16`).

## Onde há " · " no BKO (`modules/*/web`, v1.0.45, sem testes e comentários)

**Célula ou resumo de lista: sai** (vira coluna, ou o resumo some com a decisão 1)
- `integracao/web/components/de-para-page.tsx:15,154`: No Macuxi "código · nome" e o resumo (simulado).
- `integracao/web/lib/entidades.ts:76`: Última carga "data · falhou HH:MM" (item 5, simulado).
- `integracao/web/components/lote-drawer.tsx:27`: lista de erros do lote, "external_id · campo · código" → colunas.
- `catalogo/web/pages/tabelas-preco-page.tsx:316`: faixa da escalonada "qtd UN · preço" → colunas.
- `catalogo/web/lib/estoque-filial.ts:19`: estoque por filial "faixa · quantidade" → colunas (conferir onde aparece).
- `core/web/components/pre-cadastro/pre-cadastros-recusados.tsx:180`: código, documento e vendedor na mesma célula.
- `core/web/components/cliente360/cliente360-page.tsx:225-226`: visitas "quando · resultado · sinais".
- `core/web/components/coordenadas/coordenadas-page.tsx:59`: "quando · usuário".
- `core/web/components/perfis/perfis-page.tsx:547`: histórico "quando · usuário".
- `core/web/components/produtos/produtos-page.tsx:141` e `core/web/lib/medidas.ts:9`: "UN · CX c/ 12", "· padrão" → Unidade | Embalagem | Padrão.
- `core/web/components/produtos/produto-medidas-dialog.tsx:53,69`: lista "sigla · descrição" → Sigla | Descrição.
- `core/web/components/recados/recados-page.tsx:224`: "· lida / · não lida" → coluna Situação.
- `core/web/components/routes/routes-page.tsx:649,652` e `routes/previa-panel.tsx:141,165`: "N visitas · km", "Mantida · N visitas" → colunas.
- `core/web/components/visitas/visitas-page.tsx:186`: "distância · justificativa" → colunas.
- `core/web/components/plano-rv/plano-rv-page.tsx:103,509` e `core/web/lib/plano-rv.ts:221`: regras e resumo do plano → colunas (conferir 221).
- `pesquisa/web/pages/construtor-page.tsx:283-284`: versões "Versão N · publicada em · N perguntas · vigente" → colunas.
- `promotor/web/lib/lista-trade.ts:49,54,56`: resumos das listas do trade (somem; as colunas já existem).
- `treinamento/web/pages/trilhas-page.tsx:409,417`: público "perfis · N equipes" e resumo → Perfis | Equipes.
- `vendedor/web/pages/transportadoras-page.tsx:216`: resumo (some).
- `vendedor/web/lib/formas-pagamento.ts:59`: "prazo · inativo" → selo na coluna Situação.
- Kit: `TabelaDados.resumo` (`packages/ui/src/web/tabela-dados-componente.tsx`) e `CodigosDoCliente` dentro de célula (`SEPARADOR_CODIGOS`, "ERP · FDV") → Cód. ERP | Cód. FDV quando estiver em lista.

**Ficam** (título, subtítulo, seletor, opção de busca, ficha da gaveta, gráfico, texto de ajuda, PDF)
- Seletores e opções: `catalogo-page.tsx:519,599`, `tabelas-preco-page.tsx:218,364,366`, `catalogo/web/lib/formularios.ts:222`, `core/web/lib/usuarios.ts:106`, `documentos/excecoes-panel.tsx:148` (conferir se é opção).
- Títulos e subtítulos: `catalogo-page.tsx:318`, `apps-macuxi-page.tsx:94,179,180`, `linha-apps-inicio.tsx:28`, `indicadores-page.tsx:95`, `metas-page.tsx:175,222`, `visitas-page.tsx:27,131`, `produtos-page.tsx:105,192`, `produto-medidas-dialog.tsx:36`, `excecoes-panel.tsx:104`, `tarefa-detalhe.tsx:38`, `etapas-visita.ts:56`, `resultados-page.tsx:133`, `ranking-page.tsx:28`, `order-drawer.tsx:77`, `decisao.tsx:74`, `lote-drawer.tsx:40`, `historico-dialog.tsx:197`.
- Fichas, KPIs, mapa, gráficos e textos: `cliente360-page.tsx:49,87`, `painel-page.tsx:57`, `trajeto-do-dia.tsx:74`, `route-map.tsx:67-79,201`, `route-editor.tsx:162,164`, `rotas-criar.ts:75`, `pesquisa/web/lib/graficos.ts`, `resultados-page.tsx:50,201`, `order-drawer.tsx:102`, `detalhe-pedido.ts:29-50`, `farol.ts:221`, `plan-form.ts:90,122`, `curvas-abc-parametros-panel.tsx:124`, `motivos-page.tsx:149`, `produtos-page.tsx:222`, `parametros-paineis.tsx:51`, `fotos-cliente.ts:37`, `ampliar-foto.tsx`, `fotos-cliente.tsx`, `catalogo/web/exportacao/pdf.ts:49`, `recados-page.tsx:163` (selo).
- A conferir pelo dono: `farol/farol-page.tsx:101`.
- Fora de `modules/`: as listas do portal em `apps/web/components/portal` (`tela-empresas`, `tela-diagnosticos`, `tela-frases-carga`, `aba-integracao`) ficam com o `engenheiro-apps`, junto com o item 6.

## Decisões em aberto (com recomendação)
1. **Resumo embaixo do nome a 390 px.** Com a rolagem lateral, o resumo (`resumo` da `TabelaDados`/`ListaCadastro`) repete as colunas. *Recomendo tirar*, e a `prioridade` deixa de esconder colunas nas listas. Gavetas e diálogos estreitos ficam como estão.
2. **Ações da linha a 390 px.** "Editar" e "Ações ▾" não cabem com as colunas presas. *Recomendo* um "⋯" de 44 px preso à direita, com Editar como 1º item e as outras ações depois, perigo por último. A partir de 768 px fica o padrão da T-0213.
3. **Pedidos: colunas que saem da lista.** UF, Cidade, Supervisor, Motivo e Observação não estão na ordem pedida. *Recomendo* que saiam da lista e fiquem no detalhe do pedido. O motivo da aprovação já aparece em Operação › Aprovações.
4. **Pedidos: Filial com o código** ("0001"), como no D9.1 do engenheiro. *Recomendo* o código: com o nome da filial, a coluna fica mais larga e a rolagem lateral aumenta em 1366.
5. **Pedidos: rolagem e colunas presas** (o dono do produto aprovou no ERP: "S2 aprovado com rolagem"; o FDV segue o mesmo padrão). As 18 colunas não cabem em 1366 (área útil de cerca de 1.060 px, tabela com cerca de 1.330 px), e a tabela rola de lado. Filial, Número e Cliente ficam presos à esquerda; nada fica preso à direita, e Situação e Ações rolam junto. Sem rolar, a ordem é a pedida (Data e Cód. cliente entre Número e Cliente); ao rolar, Data e Cód. cliente passam por baixo de Filial e Número, e Cliente encosta em Número. A sombra marca a rolagem: na borda direita da área presa quando a tabela foi rolada, e na borda direita da tabela enquanto há colunas à direita (`item9-pedidos-rolada-1366.png` mostra as duas). A 390 px vale o mesmo, mas as três presas somam cerca de 235 px (Filial 57, Número 61, Cliente 117), 66% da área da tabela (356 px), acima dos ~60%: sobram cerca de 120 px para o resto. *Recomendo*, só abaixo de 768 px, limitar Cliente a 96 px (quebra em até 3 linhas), o que baixa as presas para cerca de 59%; se ainda ficar apertado no aparelho, soltar a Filial a 390 px (Número e Cliente presos, cerca de 50%).
6. **Integração: textos de Falha e Ação sugerida.** Hoje a listagem (`LoteListagemItem`) não traz a causa. *Recomendo* um campo `erro_principal` (código e quantidade de linhas), com um catálogo fixo código → falha + ação no `domain` do `modulo-integracao`. O botão "Reprocessar" só aparece quando reprocessar resolve, e a permissão segue igual (RN-INT-15, RN-INT-16).
7. **Integração: coluna "Linhas integradas"** fica fora das 6 colunas pedidas. *Recomendo tirar*, porque a contagem com erro já está na Falha e o resto está no log.
8. **Portal: qual menu.** O pedido literal é "Não deveria mudar o menu lateral". Na proposta A, o menu do portal é o mesmo do BKO (operação, Empresa, Parâmetros, Acesso) mais o grupo Plataforma, e a empresa é trocada no menu do usuário. Na proposta B (desenho do engenheiro, D6.2 a D6.5), a moldura é a mesma, mas o menu tem só Plataforma e Empresa, porque o portal não lê a sessão do BKO. *Recomendo a A*, que é o que o dono do produto pediu. Ela só é possível se o desenho permitir que os itens de operação abram as páginas do BKO da empresa escolhida sem misturar as sessões. Se isso não der nesta versão, *recomendo a B* agora e a A depois.
9. **Portal: ordem e sino** (P6.1 do engenheiro). Recomendo Plataforma antes da divisa e Empresa depois, como na B. O sino fica oculto no portal enquanto não houver notificação do time Macuxi.
10. **Mix de ruptura: Código e Produto.** Hoje a lista mostra o id do produto. Precisa do código e do nome na listagem da API (`modulo-promotor`). O mesmo vale para "Produto nosso (id)" em Produtos do concorrente.
11. **Usuários: colunas novas Filial e Clientes na carteira.** *Recomendo* incluir: os dados já existem (filial de cadastro, `clientes_carteira`), e "—" fica para quem não tem.
