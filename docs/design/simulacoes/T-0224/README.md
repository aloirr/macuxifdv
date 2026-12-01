# T-0224: simulação dos itens 4, 5, 6, 9, 11 e 14 (paridade com o ERP; ENXUTO E CONFORTÁVEL; "Ações ▾" em toda tabela com ação)

Base: v1.0.45 (`alexandre/v1045-conjunto` @ 55c9c94f0): cabeçalho Azul noite da T-0216 (logo `negativo-azul-noite`, MC-2403) e padrão de cadastro da T-0213. Menu: o S4 aprovado (desenho `docs/desenho/T-0224.md`, D12.2 e D12.4) em todos os prints, menos o "antes" do item 14, que mostra o menu da T-0214 da v1.0.45. Tokens de `apps/web/app/globals.css` e do kit `packages/ui/src/web`. Gerar de novo: `node docs/design/simulacoes/T-0224/gerar.mjs`. O script grava os HTML e os PNG (1366×768 e 390×844, escala 2, página inteira) e falha se, a 390 px, a página rolar de lado fora da tabela ou se um alvo de toque tiver menos de 44 px.

## Prints

| Item | Tela | 1366 | 390 |
|---|---|---|---|
| 4 | Produtos › Tabelas de preço, aba Preço da UN | `item4-tabelas-preco-1366.png` | `item4-tabelas-preco-390.png` |
| 4 | Parâmetros › De-para | `item4-de-para-1366.png` | `item4-de-para-390.png` |
| 4 | Acesso › Usuários | `item4-usuarios-1366.png` | `item4-usuarios-390.png`, `item4-usuarios-rolada-390.png` |
| 4 | Trade › Cadastros, aba Mix de ruptura | `item4-trade-mix-1366.png` | `item4-trade-mix-390.png` |
| 5 | Empresa › Integração, Situação por cadastro | `item5-integracao-1366.png` | `item5-integracao-390.png` |
| 6 | Portal `/config`, Plataforma › Empresas, menu S4 | `item6-portal-empresas-1366.png` | `item6-portal-empresas-390.png` |
| 6 | Portal, troca de empresa no seletor do topo do menu (D6.4) | `item6-portal-trocar-empresa-1366.png` | `item6-portal-trocar-empresa-390.png` |
| 9 | Operação › Pedidos | `item9-pedidos-1366.png`, `item9-pedidos-rolada-1366.png` | `item9-pedidos-390.png`, `item9-pedidos-rolada-390.png` |
| 11 | Portal `/config/empresa/integracao`, antes (conteúdo da v1.0.45, na moldura S4) | `item11-integracao-portal-antes-1366.png` | `item11-integracao-portal-antes-390.png` |
| 11 | Portal `/config/empresa/integracao`, depois (enxuto) | `item11-integracao-portal-depois-1366.png` | `item11-integracao-portal-depois-390.png` |
| 11 | BKO `/empresa/integracao`, depois (enxuto, perfil Administrador) | `item11-integracao-bko-depois-1366.png` | `item11-integracao-bko-depois-390.png` |
| 14 | Empresa › Integração (situação por cadastro), antes (v1.0.45) | `item14-integracao-antes-1366.png` | `item14-integracao-antes-390.png` |
| 14 | Empresa › Integração (situação por cadastro), depois, menu S4 | `item14-integracao-1366.png` | `item14-integracao-390.png` |
| 14 | Portal, Plataforma › Empresas (`tela-empresas.tsx`), menu S4 | `item14-portal-empresas-1366.png` | `item14-portal-empresas-390.png` |
| 14 | Portal, Empresa › Integração, Conectores e credenciais (`aba-integracao.tsx`) | `item14-portal-credenciais-1366.png` | `item14-portal-credenciais-390.png` |
| 14 | Portal, Empresa › Integração, Dados por entidade (`aba-dados.tsx`) | `item14-portal-dados-1366.png` | `item14-portal-dados-390.png` |

Os prints "rolada" mostram a mesma lista rolada de lado. Em Usuários, a 390 px fica no lugar a coluna Nome (o Código no ERP passa por baixo dela; item 14), e a coluna "Ações" fica presa à direita. Em Pedidos, ficam no lugar Filial, Número e Cliente (em 1366 e a 390 px, S2 aprovado); a coluna "Ações" fica presa à direita só em 1366 e, a 390 px, rola junto com o resto (decisão 17). O resto passa por baixo delas. A coluna que passa por baixo da coluna "Ações" presa à direita some num esmaecido de 12 px no fundo da tabela, pelo token `--color-surface` (o mesmo do `globals.css`), sem letra cortada na borda e sem `#fff` solto.

## O que muda

**Item 4: cada campo na sua coluna** (proposta de kit para `TabelaDados` e `ListaCadastro`)
- Célula de lista com um dado só. Código vem antes da descrição ou do nome (`Código | Produto`, `Código no ERP | Nome`). Cliente, vendedor, filial, condição e tabela ficam em colunas próprias.
- Coluna nova `fixa: 'esquerda'` no kit (`position: sticky`, como em `modules/vendedor/web/components/orders/tabela-pedidos.tsx`). Ficam presas o Código e a 1ª coluna. Quando a tabela não cabe, o resto rola de lado. A sombra aparece só com rolagem e só na borda da última coluna presa.
- A 390 px, todas as colunas aparecem. A `prioridade` deixa de esconder coluna nas listas, e o resumo embaixo do nome sai (decisão 1). O título da coluna quebra em até 2 linhas, e o texto longo quebra por palavra (máx. 150 px).
- Vigência vira duas colunas, Início | Fim ("—" sem fim), em Tabelas de preço e Mix de ruptura: "01/11/2026 a 31/12/2026" eram dois dados numa célula.
- Seletores, filtros, títulos e subtítulos continuam com um rótulo só; a busca fica sem rótulo visível (lupa e "Nome ou código").

**Item 5: integração por coluna** (refeito no item 14). As colunas são Cadastro | Situação | Última carga | Lotes | Falha | Ação sugerida | Ações. A Falha diz o que aconteceu, e a Ação sugerida diz só o que fazer, sem repetir a falha, e fica só texto. "Ver log" (sempre) e "Reprocessar" (só quando reprocessar resolve, RN-INT-15) ficam no "Ações ▾" da linha: saem a coluna Log com o "Ver" e o botão "Reprocessar" solto na célula. "Atualizar" vai para o rodapé fixo. Linhas com falha vêm primeiro, como hoje.

**Item 6: portal com o menu e o cabeçalho do BKO, no S4 aprovado.** As propostas A e B das rodadas anteriores foram substituídas pelo S4 aprovado pelo dono do produto (desenho, D12.2 e D12.4; decisões 8 e 9). Menu do `/config` do time Macuxi: **Início** no topo e os grupos em ordem alfabética, sem divisa: **Empresa** (Dados cadastrais, Integração, Licenças) e **Plataforma** (Comunicados, Diagnósticos, Empresas, Frases da carga). O admin do cliente que ainda fica no portal vê Início e Empresa. No BKO o menu é Início e os grupos do tenant em ordem alfabética (Acesso, Análise, Cadastros, Comunicação, Empresa, Operação, Parâmetros, Pesquisa, Produtos, Trade, Treinamento), sem Plataforma, com Integração em Empresa. O cabeçalho Azul noite é o mesmo do BKO, sem o sino (D6.3); o botão do usuário mostra só nome e perfil (RD-4021). O seletor de empresa fica no topo do menu lateral e, a 390 px, na faixa do menu, antes do grupo (D6.4); `item6-portal-trocar-empresa` mostra a lista aberta, com a empresa atual marcada.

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
2. **Ações da linha a 390 px** (refeita no item 14: o "⋯" saiu). Fica só o "Ações ▾" (44 px), preso à direita; o menu traz Editar como 1º item, as outras ações depois e o perigo por último. À esquerda fica presa só a coluna que identifica a linha (Nome, Produto, Empresa, Descrição); o Código passa por baixo dela. A partir de 768 px, "Editar" escrito e "Ações ▾", padrão da T-0213.
3. **Pedidos: colunas que saem da lista** → P9.4 e tabela 9.2 do desenho (`docs/desenho/T-0224.md`), mesma recomendação.
4. **Pedidos: Filial pelo código** → P9.5 do desenho, mesma recomendação.
5. **Pedidos: rolagem e colunas presas** (o dono do produto aprovou no ERP: "S2 aprovado com rolagem"; o FDV segue o mesmo padrão). As 18 colunas não cabem em 1366 (área útil de cerca de 1.060 px, tabela com cerca de 1.330 px), e a tabela rola de lado. Filial, Número e Cliente ficam presos à esquerda; à direita fica presa a coluna "Ações" (item 14: toda linha com "Ações ▾", com Ver pedido e, se aguarda aprovação, Aprovar e Rejeitar), e Situação rola junto com o resto. Sem rolar, a ordem é a pedida (Data e Cód. cliente entre Número e Cliente); ao rolar, Data e Cód. cliente passam por baixo de Filial e Número, e Cliente encosta em Número. A sombra marca a rolagem: na borda direita da área presa quando a tabela foi rolada, e na borda direita da tabela enquanto há colunas à direita (`item9-pedidos-rolada-1366.png` mostra as duas). A 390 px ficam presas as mesmas três (S2 intacto), que somam cerca de 235 px (Filial 57, Número 61, Cliente até 120), 66% da área da tabela (356 px): sobram cerca de 120 px para o resto. Por isso a coluna "Ações" só fica presa à direita a partir de 768 px (decisão 17); a 390 px ela rola junto, e a sombra na borda direita da tabela marca que há colunas à direita (`item9-pedidos-rolada-390.png`).
6. **Integração: textos de Falha e Ação sugerida.** Hoje a listagem (`LoteListagemItem`) não traz a causa. *Recomendo* um campo `erro_principal` (código e quantidade de linhas), com um catálogo fixo código → falha + ação no `domain` do `modulo-integracao`. O botão "Reprocessar" só aparece quando reprocessar resolve, e a permissão segue igual (RN-INT-15, RN-INT-16).
7. **Integração: coluna "Linhas integradas"** fica fora das 6 colunas pedidas. *Recomendo tirar*, porque a contagem com erro já está na Falha e o resto está no log.
8. **Portal: qual menu.** Decidida: as propostas A e B foram substituídas pelo S4 aprovado (desenho, D12.2). O grupo Plataforma só aparece no `/config`, que fica Início · Empresa (Dados cadastrais, Integração, Licenças) · Plataforma (Comunicados, Diagnósticos, Empresas, Frases da carga); o BKO nunca lê a sessão do portal e não mostra Plataforma. A empresa se troca no seletor do topo do menu (D6.4), não no menu do usuário.
9. **Portal: ordem do menu.** Decidida: a P6.1 foi substituída pelo S4 (D12.4). Início no topo, grupos e itens em ordem alfabética, sem divisa nem bloco fixo no fim, no portal e no BKO (Integração em Empresa). Os prints dos itens 6, 11 e 14 seguem esse menu.
10. **Mix de ruptura: Código e Produto.** Hoje a lista mostra o id do produto. Precisa do código e do nome na listagem da API (`modulo-promotor`). O mesmo vale para "Produto nosso (id)" em Produtos do concorrente.
11. **Usuários: colunas novas Filial e Clientes na carteira.** *Recomendo* incluir: os dados já existem (filial de cadastro, `clientes_carteira`), e "—" fica para quem não tem.
12. **Integração (item 11): um formulário de credencial, com o Tipo** (Conector | API), no lugar dos dois "Gerar a credencial". No Conector as Bases somem (ele leva todas as livres, como hoje); na API aparecem marcadas. *Recomendo*: é o mesmo `POST /conectores`, só muda o `tipo`, e a API revalida as bases como hoje (RN-INT-13).

## Item 11: Integração do portal e do BKO, ENXUTO E CONFORTÁVEL
Base: `apps/web/components/portal/aba-integracao.tsx`, `painel-credencial.tsx` e `baixar-conector.tsx` da v1.0.45 (mesmo branch da base acima). O "antes" redesenha a `AbaIntegracao` a partir do código, na moldura S4 (só o conteúdo é o de antes); a tabela "Dados por entidade" (`AbaDados`, só do time Macuxi) fica embaixo, sem mudança, e não entra no print. No BKO, `/empresa/integracao` leva os mesmos 3 blocos e, embaixo, a "Situação por cadastro" do item 5.

**Decisão nova (12, acima):** a tela vira 3 blocos, um embaixo do outro, cada um da altura do conteúdo.
1. **Chave da API e status**: Conectores e credenciais de API numa tabela só: Identificador (preso) | Tipo | Situação | Versão | Último sinal | Lotes na fila | Linhas na fila | Pedidos | Chave (prefixo e máscara, mono) | Ações ("Abrir" escrito, que abre o painel da credencial, e "Ações ▾": Abrir, Bases; desativada: Abrir, Reativar; item 14). Colunas pelo código da v1.0.45: no portal, Versão, Último sinal e as duas da Fila só para o time Macuxi (`TabelaConectores` com `timeMacuxi`, em `apps/web/components/portal/aba-integracao.tsx`; o sinal e a fila vêm de `GET /v1/integracao/monitor/detalhes`, só do super-admin). No BKO, a rota que a tela usa é `GET /v1/integracao/monitor` (`MonitorResumo.conectores`: identificador e versão); o Administrador vê a Versão, que na v1.0.45 já via no subtítulo "erp · v3.4.2", e não vê Último sinal nem Fila (`item11-integracao-bko-depois`).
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
| Integração, situação por cadastro (itens 5 e 14) | Corrigido: "Ver" da coluna Log e "Reprocessar" solto no "Ações ▾"; "Atualizar" no rodapé; Última carga e Lotes em colunas; a 390 px, linhas da altura do texto (Falha e Ação sugerida em até 2 linhas). |
| Portal, Empresas (item 6) | Corrigido: filtros na linha do título; menu S4 (Início, Empresa, Plataforma, sem divisa) e sem sino (RD-4025). |
| Portal, trocar empresa (item 6) | Corrigido: a lista abre no seletor do topo do menu (D6.4); empresa só no seletor, fora do botão do usuário (RD-4021); sem "Ver todas as empresas" (RD-4022). |
| Pedidos (item 9) | Corrigido: filtros na linha do título em 1366, com campos do tamanho do conteúdo (data 152 px, seletor 120 px, busca 200 px); a 390 px, período em 2 colunas e Filial, Vendedor e Situação lado a lado; códigos em mono e Total em 600 (MC-2401, MC-2402). |
| Integração do portal (item 11) | Antes: blocos esticados, cartões de uma linha e dois "Gerar credencial". Depois: conforme. |
| Portal, Empresas, Credenciais e Dados por entidade (item 14) | Conforme: "Ações ▾" no lugar do "⋯"; Último backup só com a data, para a tabela de Empresas caber em 1366 sem rolar. |
| Todas | Peças novas e mudadas desta rodada com espaço só da escala do kit web (múltiplos de 4 px); a moldura copia a da v1.0.45; sombra da rolagem num token só, `--sombra-rolagem` (MC-2404). |

## Item 14: botão "Ações ▾" em toda tabela com ação (regra de 30/11/2026, ~20h10)
Literal do dono do produto: "Todas as tabelas que tem ações a serem feitas precisam ter o botão ações. isso vale para erp e fdv. coloque como regra para o design de marca e ux design." Regra registrada em `docs/design/componentes.md` §5.7.1 e no checklist §8, item 12. Resumo: última coluna "Ações" com título visível; botão "Ações ▾" escrito e sempre visível (preso à direita quando a tabela rola); nada de "⋯", "⋮" ou ícone sozinho, nem ação só no clique da linha ou em botão solto em outra coluna. A principal do cadastro (Editar, Abrir) continua escrita ao lado a partir de 768 px e entra no menu como 1º item.

**Integração (situação por cadastro)** (`item14-integracao-antes` × `item14-integracao`; o item 5 e o item 11 BKO usam a mesma tabela)
- Antes (v1.0.45, `monitor-page.tsx` + `entidades-panel.tsx`): título "Integração ERP" com subtítulo "erp · v3.4.2 · última carga recebida…", "Atualizar" em link solto no topo, "Última carga · N lotes" ou "· falhou HH:MM" numa célula, "Linhas integradas" e o "⋯" (Visualizar log, Reprocessar).
- Depois: Cadastro | Situação | Última carga | Lotes | Falha | Ação sugerida | Ações. "Atualizar" no rodapé fixo (a barra de botões da página). Sai o subtítulo: a última carga já está na coluna, e o conector e a versão ficam no bloco "Chave da API e status" (item 11). "Ver log" e "Reprocessar" ficam no "Ações ▾".
- Menu S4 (desenho do engenheiro, "Item 12 e 13"): Início no topo; grupos em ordem alfabética, sem divisa nem bloco fixo no fim; Integração em Empresa (Dados cadastrais, Integração, Licenças). No portal do time Macuxi: Início · Empresa · Plataforma.
- ENXUTO a 390 px (correção do `item11-integracao-bko-depois-390.png`): Falha e Ação sugerida quebram em até 2 linhas (220 a 240 px; antes 112 a 150 px, que dava 4 linhas e a linha bem mais alta que o texto); Cadastro quebra por palavra.

**Portal**: `item14-portal-empresas` (Código | Empresa | CNPJ | Plano | Situação | Criada em | Último backup | Ações: "Abrir" e "Ações ▾" com Abrir, Pedir backup, Inativar ou Reativar, Zerar e Excluir por último), `item14-portal-credenciais` (Conectores e credenciais numa tabela, item 11; "Abrir" e "Ações ▾" com Abrir, Bases ou Reativar) e `item14-portal-dados` (Dados por entidade; "Ações ▾" com Ver log, Reprocessar e Zerar por último; "Sem dados" sem ação). O `item6-portal-*` usa a mesma tabela de Empresas.

**Prints refeitos com "Ações ▾"**: itens 4 (De-para, Usuários, Mix de ruptura; o "⋯" de 390 px saiu), 5, 6 (as duas telas), 9 (as quatro) e 11 (portal e BKO depois). O "antes" do item 11 e do item 14 mantém o "⋯" de propósito.

### Tabelas com ação no FDV (main com a v1.0.45; `modules/*/web` e `apps/web/components`)
Levantamento por busca no código (`TabelaDados`, `ListaCadastro`, `<table>`, `MenuAcoes`, `aoAbrir`, `onClick` em `<tr>` e botões dentro de `<td>`). **50 tabelas com ação: 35 mudam de forma** ("⋯", clique na linha ou botão solto) e **15 do padrão da T-0213 só se ajustam** (título "Ações" visível, coluna presa à direita, "Ações ▾" também com uma ação só, Editar no menu a 390 px). Tabelas sem ação (ficam): Preço da UN, linhas com erro do lote, decisões de alçada, alçadas, ranking, painel (equipes e pessoas), respostas em texto, adesão e pessoas das trilhas, ruptura do mix, fotos do lote, Cliente 360, permissões e exceções de perfil (grade de caixas), curvas ABC, editor do plano RV, indicadores, detalhe da tarefa, parâmetros do rastreamento, prazos de pagamento.

| # | Tela | Arquivo | Hoje | Depois |
|---|---|---|---|---|
| 1 | Empresa › Integração, situação por cadastro | `integracao/web/components/entidades-panel.tsx` | "⋯" (Visualizar log, Reprocessar) | "Ações ▾" (Ver log, Reprocessar) |
| 2 | Integração, histórico de lotes (diálogo) | `integracao/web/components/historico-dialog.tsx` | links soltos "Cancelar" e "Ver erros", coluna sem título | "Ações ▾" (Ver erros, Cancelar por último) |
| 3 | Comunicação › Alertas | `gestor/web/pages/alertas-page.tsx` | "⋯" (Dispensar) | "Ações ▾" |
| 4 | Operação › Aprovações | `gestor/web/pages/aprovacoes-page.tsx` | "⋯" (Decidir) | "Ações ▾" |
| 5 | Operação › Pedidos | `vendedor/web/components/orders/tabela-pedidos.tsx` | clique na linha; "⋯" só nas pendentes | "Ações ▾" em toda linha (Ver pedido; Aprovar, Rejeitar); clique fica como atalho |
| 6 | Produtos › Fotos em lote, lotes recentes | `catalogo/web/pages/fotos-lote-page.tsx` | clique na linha; "⋯" (Baixar CSV) | "Ações ▾" (Abrir, Baixar CSV) |
| 7 | Produtos › Catálogo, níveis da hierarquia | `catalogo/web/pages/catalogo-page.tsx:147` | só clique na linha | "Ações ▾" (Abrir) |
| 8 | Trade › Indicadores, share × meta | `promotor/web/pages/trade-page.tsx:121` | só clique na linha (filtra o cliente) | "Ações ▾" (Ver só este cliente) |
| 9 | Parâmetros › Perfis de acesso | `core/web/components/perfis/perfis-page.tsx` | nome e contagem em botão; "⋯" | "Editar" e "Ações ▾" (Editar, Reativar ou Desativar) |
| 10 | Parâmetros › Produtos, medidas | `core/web/components/produtos/medidas-panel.tsx` | "⋯" | "Editar" e "Ações ▾" |
| 11 | Parâmetros, exceções de documentos | `core/web/components/documentos/excecoes-panel.tsx` | "⋯" | "Ações ▾" (Mudar quem vê, Remover exceção) |
| 12 | Parâmetros › Início, frases do dia (lista) | `core/web/components/frases-do-dia/frases-do-dia-panel.tsx` | "⋯" | "Ações ▾" |
| 13 | Acesso › Aparelhos | `core/web/components/aparelhos/aparelhos-page.tsx` | botão solto Bloquear/Liberar | "Ações ▾" |
| 14 | Empresa › Licenças | `core/web/components/licencas/licencas-page.tsx` | botão solto Ativar/Desativar | "Ações ▾" |
| 15 | Análise › Metas | `core/web/components/metas/metas-page.tsx` | botão solto Definir/Editar | "Ações ▾" |
| 16 | Tarefas | `core/web/components/tarefas/tarefas-page.tsx` | link solto "Abrir" | "Ações ▾" (Abrir) |
| 17 | Operação › Visitas | `core/web/components/visitas/visitas-page.tsx` | botões "Etapas" e "Ver foto" em colunas | "Ações ▾" (Ver etapas, Ver foto) |
| 18 | Visitas, etapas (diálogo) | `core/web/components/visitas/etapas-dialog.tsx` | botão solto Dispensar | "Ações ▾" |
| 19 | Farol, vendedores | `core/web/components/farol/farol-page.tsx` | botão no nome (filtra) | "Ações ▾" (Ver clientes do vendedor) |
| 20 | Farol, clientes | `core/web/components/farol/farol-page.tsx:415` | link no cliente (Cliente 360) | "Ações ▾" (Abrir cliente); link fica como atalho |
| 21 | Comunicação › Recados | `core/web/components/recados/recados-page.tsx` | botão solto (recado do dia) | "Ações ▾" |
| 22 | Parâmetros › Calendário | `core/web/components/calendario/calendario-page.tsx` | botão solto Remover | "Ações ▾" |
| 23 | Parâmetros, ausências | `core/web/components/rastreamento/ausencias-panel.tsx` | botão solto Cancelar | "Ações ▾" |
| 24 | Parâmetros › Produtos | `core/web/components/produtos/produtos-page.tsx` | botões soltos Editar e Medidas | "Editar" e "Ações ▾" |
| 25 | Parâmetros, motivos | `core/web/components/motivos/motivos-page.tsx` | botões soltos Editar e Remover | "Editar" e "Ações ▾" |
| 26 | Parâmetros, fotos do PDV | `core/web/components/fotos-pdv/fotos-pdv-page.tsx` | botões soltos Editar e Apagar | "Editar" e "Ações ▾" |
| 27 | Parâmetros, metas de produtividade (grade) | `core/web/components/metas-produtividade/metas-produtividade-panel.tsx` | link solto "Herdar" | "Ações ▾" (Herdar) |
| 28 | Pedido, notas fiscais (gaveta) | `vendedor/web/components/orders/order-drawer.tsx` | botão solto Copiar chave | "Ações ▾" (Copiar chave) |
| 29 | Plataforma › Empresas | `apps/web/components/portal/tela-empresas.tsx`, `empresas-acoes.tsx` | link no nome; "⋯" | "Abrir" e "Ações ▾" (`item14-portal-empresas`) |
| 30 | Empresa › Integração, Conectores | `apps/web/components/portal/aba-integracao.tsx:499` | clique na linha (painel); "⋯" (Bases/Reativar) | "Abrir" e "Ações ▾" (`item14-portal-credenciais`) |
| 31 | Empresa › Integração, Credenciais de API | `apps/web/components/portal/aba-integracao.tsx:513` | idem | idem (tabela única, item 11) |
| 32 | Empresa › Integração, Dados por entidade | `apps/web/components/portal/aba-dados.tsx` | "⋯" (Visualizar log, Reprocessar, Zerar) | "Ações ▾" (`item14-portal-dados`) |
| 33 | Plataforma › Comunicados | `apps/web/components/portal/tela-comunicados.tsx` | links soltos Editar e Retirar | "Editar" e "Ações ▾" |
| 34 | Plataforma › Diagnósticos | `apps/web/components/portal/tela-diagnosticos.tsx` | clique na linha; link no número | "Ações ▾" (Abrir); link fica como atalho |
| 35 | Plataforma › Frases da carga | `apps/web/components/portal/tela-frases-carga.tsx` | botões soltos Editar e Ativar/Desativar | "Editar" e "Ações ▾" |
| 36–50 | Cadastros da T-0213: Catálogo (produtos e grupos), Marcas, Tabelas de preço (escalonada), Carteira, Filiais, Usuários, Pré-cadastros recusados, Plano RV, Questionários, Cadastros de trade, Trilhas, Transportadoras (lista e documentos sem cadastro), De-para | `catalogo-page.tsx`, `marcas-page.tsx`, `tabelas-preco-page.tsx`, `carteira-page.tsx`, `filiais-page.tsx`, `usuarios-page.tsx`, `pre-cadastros-recusados.tsx`, `plano-rv-page.tsx`, `questionarios-page.tsx`, `cadastros-page.tsx`, `trilhas-page.tsx`, `transportadoras-page.tsx`, `de-para-page.tsx` | "Editar" e "Ações ▾"; com uma ação só, a ação escrita (F10: Carteira, Pré-cadastros "Ver histórico", Transportadoras "Cadastrar"); coluna sem título visível | Título "Ações", coluna presa à direita, "Ações ▾" também com uma ação, Editar no menu a 390 px (muda no kit, sem mexer na tela) |

Fora das tabelas, o "⋯" da página (`MenuAcoes` sem variante no `PageHeader`) também sai com a variante `icone`: Alertas, Aprovações, Painel, Ranking, Resultados da pesquisa, Formas de pagamento, Trade, Pedidos e Construtor da pesquisa. Vai para o rodapé fixo, escrito ou no "Ações ▾" do rodapé.

### Teste que falha se uma tabela com ação não tiver "Ações" (o código fica para a implementação)
1. **Kit** (`packages/ui`, designer-ux), teste de componente da `TabelaDados`: com `acoes` ou `acaoPrincipal`, o `<th>` da última coluna tem o texto "Ações" visível (sem `sr-only`) e toda linha com ação tem um `button` de nome acessível que começa por "Ações" com `aria-haspopup="menu"`; nenhum botão da tabela tem só ícone (nome vindo só de `aria-label` sem texto). E de tipo: `aoAbrir` sem `acoes` nem `acaoPrincipal` não compila (`@ts-expect-error` no teste).
2. **Varredura do código** (`tests/`, dono `testes`; o caminho entra nos inputs do `turbo.json` por recado ao engenheiro-software): lê os `.tsx` de `modules/*/web` e `apps/web/components` (sem testes) e falha se achar (a) `MenuAcoes` sem `variante` ou com `variante="icone"`, `IconMais`, "⋯" ou "⋮" em JSX; (b) `<tr` com `onClick`; (c) `<TabelaDados` com `aoAbrir` e sem `acoes`/`acaoPrincipal`; (d) `<Button`, `<button` ou `<Link` dentro de `<tbody>` de uma `<table>` crua fora da célula `data-coluna="acoes"`. Cada falha cita arquivo:linha e a §5.7.1. Uma lista de exceções nomeadas (ex.: caixas de permissão, campos da grade editável) fica no próprio teste, com o motivo.
3. **Tela** (Playwright, dono `testes`, 1366 e 390 px): em cada rota do BKO e do portal com tabela, toda `table` com algum `button` no `tbody` tem `th` "Ações" e um "Ações ▾" por linha com ação, e esse botão fica dentro da área visível da tabela sem rolar de lado (`getBoundingClientRect().right ≤` borda direita do quadro). Exceção nomeada: Pedidos abaixo de 768 px, se a decisão 17 ficar com a recomendação.

### Decisões em aberto (item 14, com recomendação)
13. **Uma ação só na linha.** O F10 da T-0213 trocava o menu pela ação escrita. *Recomendo* "Ações ▾" sempre na linha (literal: "precisam ter o botão ações"), e o F10 fica só no rodapé.
14. **Principal escrita ao lado do "Ações ▾".** *Recomendo* manter "Editar"/"Abrir" escrito a partir de 768 px (T-0213 aprovada, 1 clique para a ação mais usada) e repetir no menu como 1º item, porque a 390 px só o menu aparece.
15. **"Ações" presa à direita** em toda tabela que rola, inclusive Pedidos em 1366 (antes "nada fica preso à direita" no S2). *Recomendo*, pelo "sempre visível"; a 390 px, nas listas de cadastro, o Código passa a rolar e fica presa só a coluna que identifica a linha. Pedidos a 390 px é a decisão 17.
16. **Item 5: coluna Log.** O pedido literal do item 5 tinha a coluna "Log". Com a regra do item 14, *recomendo* tirar a coluna e pôr "Ver log" no "Ações ▾" da linha (1º item, sempre presente), como estão os prints `item5-integracao` e `item14-integracao`: uma ação, um lugar, e a linha fica mais curta a 390 px. Alternativa: manter a coluna Log com "Ver" (texto, 44 px), antes de "Ações", e o "Ações ▾" só com Reprocessar, nas linhas em que reprocessar resolve (RN-INT-15); nas outras, a célula de Ações fica vazia.
17. **Pedidos a 390 px: "Ações" presa ou o S2 intacto.** O S2 aprovado prende Filial, Número e Cliente (cerca de 235 px de 356). *Recomendo* manter o S2 intacto e deixar "Ações" rolar junto a 390 px (presa à direita só a partir de 768 px), como estão os prints: o pedido se abre também pelo toque na linha, que fica como atalho. Alternativa: "Ações" presa à direita também a 390 px (cerca de 96 px) e Cliente limitado a 96 px (mais quebras de linha), o que deixa cerca de 25 px para as colunas que rolam.
