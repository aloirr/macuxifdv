# T-0224: simulação dos itens 4, 5, 6, 9 e 11 (paridade com o ERP; ENXUTO E CONFORTÁVEL)

Base: v1.0.45 (`alexandre/v1045-conjunto` @ 55c9c94f0): cabeçalho Azul noite da T-0216 (logo `negativo-azul-noite`, MC-2403), menu da T-0214 e padrão de cadastro da T-0213. Tokens de `apps/web/app/globals.css` e do kit `packages/ui/src/web`. Gerar de novo: `node docs/design/simulacoes/T-0224/gerar.mjs`. O script grava os HTML e os PNG (1366×768 e 390×844, escala 2, página inteira) e falha se, a 390 px, a página rolar de lado fora da tabela ou se um alvo de toque tiver menos de 44 px.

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
| 11 | Portal `/config/empresa/integracao`, antes (v1.0.45) | `item11-integracao-portal-antes-1366.png` | `item11-integracao-portal-antes-390.png` |
| 11 | Portal `/config/empresa/integracao`, depois (enxuto) | `item11-integracao-portal-depois-1366.png` | `item11-integracao-portal-depois-390.png` |
| 11 | BKO `/empresa/integracao`, depois (enxuto) | `item11-integracao-bko-depois-1366.png` | `item11-integracao-bko-depois-390.png` |

Os prints "rolada" mostram a mesma lista rolada de lado. Em Usuários, ficam no lugar as colunas Código no ERP e Nome. Em Pedidos, ficam no lugar Filial, Número e Cliente (em 1366 e a 390 px). O resto passa por baixo delas. A coluna que passa por baixo do "⋯" preso à direita some num esmaecido branco de 12 px, sem letra cortada na borda (era o traço vertical do print anterior).

## O que muda

**Item 4: cada campo na sua coluna** (proposta de kit para `TabelaDados` e `ListaCadastro`)
- Célula de lista com um dado só. Código vem antes da descrição ou do nome (`Código | Produto`, `Código no ERP | Nome`). Cliente, vendedor, filial, condição e tabela ficam em colunas próprias.
- Coluna nova `fixa: 'esquerda'` no kit (`position: sticky`, como em `modules/vendedor/web/components/orders/tabela-pedidos.tsx`). Ficam presas o Código e a 1ª coluna. Quando a tabela não cabe, o resto rola de lado. A sombra aparece só com rolagem e só na borda da última coluna presa.
- A 390 px, todas as colunas aparecem. A `prioridade` deixa de esconder coluna nas listas, e o resumo embaixo do nome sai (decisão 1). O título da coluna quebra em até 2 linhas, e o texto longo quebra por palavra (máx. 150 px).
- Vigência vira duas colunas, Início | Fim ("—" sem fim), em Tabelas de preço e Mix de ruptura: "01/11/2026 a 31/12/2026" eram dois dados numa célula.
- Seletores, filtros, títulos e subtítulos continuam com um rótulo só; a busca fica sem rótulo visível (lupa e "Nome ou código").

**Item 5: integração por coluna.** As colunas são Cadastro | Situação | Último envio | Falha | Ação sugerida | Log. A Falha diz o que aconteceu, e a Ação sugerida diz só o que fazer, sem repetir a falha. Quando a tela consegue fazer a ação, ela aparece como botão ("Reprocessar"). O "Ver" aparece em toda linha (o título da coluna já diz Log; leitor de tela: "Ver log de cadastro"), e o menu "⋯" da linha sai. Linhas com falha vêm primeiro, como hoje.

**Item 6: portal com o menu e o cabeçalho do BKO.** Há duas propostas, A e B (decisão 8). Proposta A (`item6-portal-empresas`, `item6-portal-trocar-empresa`): O cabeçalho Azul noite é o mesmo (data, trilha, menu do usuário), sem o sino (D6.3 do desenho). O grupo Plataforma vem em cima, com os itens direto nele, sem submenu, em ordem alfabética (Comunicados, Diagnósticos, Empresas, Frases da carga), só para o time Macuxi; depois da divisa vem o menu do BKO sem mudança (operação, divisa, Empresa, Parâmetros, Acesso). O seletor de empresa sai do menu lateral e vai para o menu do usuário ("Trocar empresa"), onde o BKO já mostra a empresa. A partir de 768 px o menu aberto começa em "Trocar empresa", porque o nome já está no botão (RD-4020); abaixo de 768 px, onde o botão mostra só as iniciais, o bloco "Empresa" fica. "Ver todas as empresas" saiu: é o Plataforma › Empresas do menu (RD-4022). Proposta B (`item6-portal-alternativa`, desenho do engenheiro em `docs/desenho/T-0224.md`): a mesma moldura, com o menu só de Plataforma, a divisa e Empresa. O seletor de empresa fica no topo do menu lateral (a 390 px, antes do grupo), o sino não aparece, e o botão do usuário mostra só nome e perfil: a empresa aparece só no seletor (D6.3, RD-4021).

**Item 9: lista de pedidos.** A ordem das colunas é Filial | Número | Data | Cód. cliente | Cliente | Cód. vendedor | Vendedor | Vlr. tabela | Financ. % | Financ. R$ | Desc. % | Desc. R$ | Acrésc. % | Acrésc. R$ | Total | Condição | Situação | Ações. O "Ajuste" sai. A conta segue o D9.2 do desenho do engenheiro, em centavos: Vlr. tabela (tabela cheia) + Financ. R$ − Desc. R$ + Acrésc. R$ = Total. Os dados fictícios fecham exatamente.
- Financ. % é o % do prazo, com sinal (+ acréscimo, − desconto financeiro). Desc. % e Acrésc. % são calculados sobre Vlr. tabela + Financ. R$, com 2 casas. Desc. e Acrésc. nunca têm sinal, e zero aparece como "0,00".
- O "R$" fica só nas células de Vlr. tabela e Total. Nas colunas com "R$" ou "%" no título, a célula mostra só o número. O Total vem em 600 (MC-2402). Filial, Cód. cliente e Cód. vendedor em mono (MC-2401); Número, Data e valores na fonte do texto. O Cód. vendedor segue a P9.2 do desenho. A Filial mostra o código (`branch_code`), e a Condição mostra o prazo ("28/42 dias").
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
3. **Pedidos: colunas que saem da lista** → P9.4 e tabela 9.2 do desenho (`docs/desenho/T-0224.md`), mesma recomendação.
4. **Pedidos: Filial pelo código** → P9.5 do desenho, mesma recomendação.
5. **Pedidos: rolagem e colunas presas** (o dono do produto aprovou no ERP: "S2 aprovado com rolagem"; o FDV segue o mesmo padrão). As 18 colunas não cabem em 1366 (área útil de cerca de 1.060 px, tabela com cerca de 1.330 px), e a tabela rola de lado. Filial, Número e Cliente ficam presos à esquerda; nada fica preso à direita, e Situação e Ações rolam junto. Sem rolar, a ordem é a pedida (Data e Cód. cliente entre Número e Cliente); ao rolar, Data e Cód. cliente passam por baixo de Filial e Número, e Cliente encosta em Número. A sombra marca a rolagem: na borda direita da área presa quando a tabela foi rolada, e na borda direita da tabela enquanto há colunas à direita (`item9-pedidos-rolada-1366.png` mostra as duas). A 390 px vale o mesmo, mas as três presas somam cerca de 235 px (Filial 57, Número 61, Cliente 117), 66% da área da tabela (356 px), acima dos ~60%: sobram cerca de 120 px para o resto. *Recomendo*, só abaixo de 768 px, limitar Cliente a 96 px (quebra em até 3 linhas), o que baixa as presas para cerca de 59%; se ainda ficar apertado no aparelho, soltar a Filial a 390 px (Número e Cliente presos, cerca de 50%).
6. **Integração: textos de Falha e Ação sugerida.** Hoje a listagem (`LoteListagemItem`) não traz a causa. *Recomendo* um campo `erro_principal` (código e quantidade de linhas), com um catálogo fixo código → falha + ação no `domain` do `modulo-integracao`. O botão "Reprocessar" só aparece quando reprocessar resolve, e a permissão segue igual (RN-INT-15, RN-INT-16).
7. **Integração: coluna "Linhas integradas"** fica fora das 6 colunas pedidas. *Recomendo tirar*, porque a contagem com erro já está na Falha e o resto está no log.
8. **Portal: qual menu.** O pedido literal é "Não deveria mudar o menu lateral". Na proposta A, o menu do portal é o mesmo do BKO (operação, Empresa, Parâmetros, Acesso) mais o grupo Plataforma, e a empresa é trocada no menu do usuário. Na proposta B (desenho do engenheiro, D6.2 a D6.5), a moldura é a mesma, mas o menu tem só Plataforma e Empresa, porque o portal não lê a sessão do BKO. *Recomendo a A*, que é o que o dono do produto pediu. Ela só é possível se o desenho permitir que os itens de operação abram as páginas do BKO da empresa escolhida sem misturar as sessões. Se isso não der nesta versão, *recomendo a B* agora e a A depois.
9. **Portal: ordem do menu** → P6.1 do desenho. Os prints da proposta A já seguem a recomendação (Plataforma em cima, divisa, o menu do BKO); o sino fica oculto no portal (D6.3).
10. **Mix de ruptura: Código e Produto.** Hoje a lista mostra o id do produto. Precisa do código e do nome na listagem da API (`modulo-promotor`). O mesmo vale para "Produto nosso (id)" em Produtos do concorrente.
11. **Usuários: colunas novas Filial e Clientes na carteira.** *Recomendo* incluir: os dados já existem (filial de cadastro, `clientes_carteira`), e "—" fica para quem não tem.
12. **Integração (item 11): um formulário de credencial, com o Tipo** (Conector | API), no lugar dos dois "Gerar a credencial". No Conector as Bases somem (ele leva todas as livres, como hoje); na API aparecem marcadas. *Recomendo*: é o mesmo `POST /conectores`, só muda o `tipo`, e a API revalida as bases como hoje (RN-INT-13).

## Item 11: Integração do portal e do BKO, ENXUTO E CONFORTÁVEL
Base: `apps/web/components/portal/aba-integracao.tsx`, `painel-credencial.tsx` e `baixar-conector.tsx` da v1.0.45 (mesmo branch da base acima). O "antes" redesenha a `AbaIntegracao` a partir do código, na moldura da proposta A do item 6; a tabela "Dados por entidade" (`AbaDados`, só do time Macuxi) fica embaixo, sem mudança, e não entra no print. No BKO, `/empresa/integracao` leva os mesmos 3 blocos e, embaixo, a "Situação por cadastro" do item 5.

**Decisão nova (12, acima):** a tela vira 3 blocos, um embaixo do outro, cada um da altura do conteúdo.
1. **Chave da API e status**: Conectores e credenciais de API numa tabela só: Identificador (preso; abre o painel da credencial) | Tipo | Situação | Versão | Último sinal | Lotes na fila | Linhas na fila | Pedidos | Chave (prefixo e máscara, mono) | "⋯" (Bases, Reativar). Versão, Último sinal e Fila continuam só para o time Macuxi.
2. **Nova credencial**: Tipo, Identificador (200 px) e Nome (280 px) numa linha; Bases em até 5 colunas (2 a 390 px); "Envia os pedidos aprovados ao ERP" e "Gerar credencial" (o único principal da tela) na mesma barra.
3. **Conector e guia**: os 3 passos de instalação numa linha e os 3 downloads numa barra só ("Gerar o link do Conector", "Guia (PDF)", "OpenAPI 3.1").

**O que muda em relação a hoje**
- Saem as duas colunas "Integração via Conector" e "Integração via API" com o filete no meio: a da esquerda deixava uma faixa vazia de cerca de 500 px embaixo.
- Saem os 6 cartões dos dois lados (3 passos, "Gerar a credencial" duas vezes, "Guia", "Credenciais"): o passo 1 era um cartão com um link só, e o passo 3, um cartão com 3 linhas.
- As tabelas "Conectores" e "Credenciais" viram uma (coluna Tipo); a Fila "2 lotes · 380 linhas" vira duas colunas.
- Os dois "Gerar credencial" (um principal e um secundário na mesma tela) viram um só, principal.
- As Bases passam de 2 colunas (8 linhas) para até 5 colunas (4 linhas).
- Identificador e Nome deixam de ocupar metade da coluna cada um e ficam do tamanho do conteúdo.
- O painel da credencial (gaveta, `painel-credencial.tsx`) fica como está: uma barra no pé (Copiar chave; Gerar nova chave, Desativar).
- Dono no código: engenheiro-apps (`apps/web/components/portal/*`), com a `TabelaDados` do kit (coluna presa do item 4).

## Conferência ENXUTO E CONFORTÁVEL (regra de 30/11/2026, `docs/design/componentes.md` §2.1)
| Tela | Conferência |
|---|---|
| Tabelas de preço (item 4) | Corrigido: filtros na linha das abas, sem faixa própria; busca sem o rótulo "Buscar"; Vigência em Início e Fim; coluna "Preço" (RD-4024). |
| De-para (item 4) | Corrigido: filtros na linha do título; busca sem rótulo. |
| Usuários (item 4) | Corrigido: filtros na linha do título; a 390 px, Perfil, Acesso e Situação lado a lado; rolada sem o traço vertical. |
| Mix de ruptura (item 4) | Corrigido: a busca, sozinha numa faixa, foi para a linha das abas; Vigência em Início e Fim; a tabela cabe em 1366 e o "Ações" da linha não fica mais cortado. |
| Integração, situação por cadastro (item 5) | Conforme; só "Ver log" virou "Ver" (rótulo repetido da coluna, RD-4023). |
| Portal, Empresas (item 6, A) | Corrigido: filtros na linha do título; Plataforma em cima e sem sino (RD-4019). |
| Portal, trocar empresa (item 6, A) | Corrigido: sem o bloco "Empresa" a partir de 768 px (RD-4020) e sem "Ver todas as empresas" (RD-4022). |
| Portal, alternativa B (item 6) | Corrigido: empresa só no seletor, fora do botão do usuário (RD-4021). |
| Pedidos (item 9) | Corrigido: filtros na linha do título em 1366, com campos do tamanho do conteúdo (data 152 px, seletor 120 px, busca 200 px); a 390 px, período em 2 colunas e Filial, Vendedor e Situação lado a lado; códigos em mono e Total em 600 (MC-2401, MC-2402). |
| Integração do portal (item 11) | Antes: blocos esticados, cartões de uma linha e dois "Gerar credencial". Depois: conforme. |
| Todas | Peças novas e mudadas desta rodada com espaço só da escala do kit web (múltiplos de 4 px); a moldura copia a da v1.0.45; sombra da rolagem num token só, `--sombra-rolagem` (MC-2404). |
