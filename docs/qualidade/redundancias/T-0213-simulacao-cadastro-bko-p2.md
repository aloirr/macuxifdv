# T-0213: parecer 2 do corretor-redundancias sobre a simulação do cadastro do BKO

- **Data:** 30/11/2026, horário de Manaus.
- **Escopo:** reauditoria de `docs/design/simulacoes/cadastro-bko/` (README.md, as 13 folhas `folha-*.png`, os menus abertos, o diálogo Inativar) e de `docs/design/componentes.md` §5.7, no commit a8370c124 (branch `agente/designer-ux-t0213-simulacao-cadastro-bko`). O manual da marca §4.1 foi lido no branch `agente/design-de-marca-t0213-padrao-cadastro`.
- **Parecer 1:** `T-0213-simulacao-cadastro-bko.md` (RD-3764 a RD-3778), no branch `agente/corretor-redundancias-t0213-parecer-cadastro`.
- **Veredito:** **não liberado. Há 1 achado em aberto (RD-3779, baixa).** Os 15 achados do parecer 1 estão corrigidos.

## Reteste do parecer 1

| ID | Situação | Evidência (a8370c124) |
|---|---|---|
| RD-3764 | corrigido | `folha-tabelas-preco`, `folha-trade` e `folha-de-para` a 390 px: as linhas têm de 40 a 60 px, com o nome e o resumo embaixo. O README diz que o `gerar.mjs` falha se uma linha passar de 2× a altura mediana. |
| RD-3765 | corrigido | Filiais, Carteira e Plano de RV ficam sem subtítulo, e o painel "RV por pessoa" saiu. |
| RD-3766 | corrigido | Filiais, Transportadoras, Trade e De-para: a linha ativa fica sem selo, e há um selo por linha ("Padrão", "Incompleta", "Inativa"). |
| RD-3767 | corrigido | Carteira mostra "Desvincular", Catálogo "Destacar"/"Tirar destaque", Marcas e Transportadoras "Inativar"/"Reativar", Plano de RV usado "Ver · Duplicar", e o rodapé "Exportar CSV" e "Exportar RV por pessoa", tudo escrito. A decisão 8 está no README. |
| RD-3768 | corrigido | Questionários mostra o selo "Inativo" e Trilhas "Inativa". A decisão 2 do README traz o mesmo nome. |
| RD-3769 | corrigido | Plano de RV: "Exportar RV por pessoa" no rodapé, e não há mais painel no corpo. |
| RD-3770 | corrigido | A 1366 px os textos quebram por palavra ("Ana / Souza", "de 01/12 a / 31/12/2026", "Analista / comercial"), sem reticências. A 390 px não há palavra partida, e a frequência e o dia da Carteira aparecem inteiros. |
| RD-3771 | corrigido | README, `ListaCadastro`: o `EstadoVazio` fica só com o título, e o "+ Novo" só no rodapé. |
| RD-3772 | corrigido | README: `RodapeFixo` generaliza as 3 barras feitas à mão, e o `RodapeCadastro` é o uso dele. A migração fica com cada dono, depois do sim. |
| RD-3773 | corrigido | O §5.7 traz só as peças e aponta para o manual §4.1, que existe no branch da design-de-marca. O README aponta para os dois e não repete o texto do diálogo. |
| RD-3774 | corrigido | Há uma frase só no README ("2 grupos ou mais e cada um tem 6 campos ou mais…"), e a coluna "Abas" bate com ela. O §5.7 não repete o critério. |
| RD-3775 | corrigido | `transportadoras-inativar-390`: título "Inativar a transportadora Rodoviária Norte Cargas?" com Cancelar e Inativar, sem corpo. O §5.7 diz o mesmo. |
| RD-3776 | corrigido | Rótulo "Etiquetas (opcional)", com a ajuda "Até 10, separadas por vírgula" embaixo. |
| RD-3777 | corrigido | Clientes ficou sem o painel "Clientes (8+)". A trilha começa em "Alimentos". A contagem fica no título ("Filiais (4)", "Carteira (5)") ou na aba ("Escalonada (5)", "Trilhas (5)"), nunca nos dois. |
| RD-3778 | corrigido | Saíram as colunas "Duplicar" e "Vira Inativar". A observação ficou nas decisões 2 e 3. |

## Achado novo

| ID | Gravidade | Tela | O que é | O que fazer | Dono |
|---|---|---|---|---|---|
| RD-3779 | baixa | Tabelas de preço (Escalonada), Questionários e Trilhas (1366 e 390) | Duas regras de selo na mesma simulação. Depois do RD-3766, o estado normal ficou sem selo em Filiais, Transportadoras, Trade e De-para. Nestas 3 telas o estado normal continua com selo: "Vigente" em 3 de 5 faixas, "Publicado" em 3 de 5 questionários e "Publicada" em 3 de 5 trilhas. A 390 px, o selo ocupa o resumo de cada linha. | Selo só na exceção, como nas outras telas: "Agendada", "Encerrada", "Rascunho", "Inativo" e "Inativa". A linha vigente ou publicada fica sem selo, e o filtro Situação continua. Refazer as 3 folhas. | designer-ux |

## Conferido e mantido (não é achado)
- **Selo "Inativa" ou "Destaque" com o link "Reativar" ou "Tirar destaque" na mesma linha:** o selo diz o estado e o link diz a ação. A linha inativa fica esmaecida, e o selo põe em palavra o que a cor mostra (§7: cor nunca fala sozinha).
- **Plano de RV com "Vigente" em 1 de 3 planos:** aqui o selo marca a exceção, o plano que vale agora.
- **Clientes, farol na linha e os cartões Verdes, Amarelos e Vermelhos:** a linha mostra o farol do cliente, e o cartão mostra o total. Os dois já estavam no "antes", e cada um serve a uma decisão.
- **Decisão 8 contra o manual §4.1 ("Editar" e o "Ações ▾" com Duplicar e Excluir):** a decisão está pendente com o dono do produto e está escrita como pergunta. Não é regra repetida.

## Defeito funcional
Nenhum novo. Os três pontos encaminhados ao `testes` no parecer 1 estão no README, em "Para o `testes` conferir no código, depois do sim", e a simulação já os mostra resolvidos.

## Para o gerente aplicar no `catalogo.md` (branch `agente/corretor-redundancias-t0213-parecer-cadastro`)
- **Fechar** RD-3764 a RD-3778: na coluna de status, trocar `aberto` por `corrigido (a8370c124)`. Na coluna da fonte, acrescentar `· [T-0213-simulacao-cadastro-bko-p2](T-0213-simulacao-cadastro-bko-p2.md)`.
- **Abrir** a linha nova:

```
| RD-3779 | BKO › simulação T-0213, Tabelas de preço, Questionários e Trilhas: selo no estado normal ("Vigente" 3/5, "Publicado" 3/5, "Publicada" 3/5), enquanto as outras telas ficam sem selo depois do RD-3766 → selo só na exceção | texto | baixa | designer-ux | aberto | [T-0213-simulacao-cadastro-bko-p2](T-0213-simulacao-cadastro-bko-p2.md) | na resposta ao gerente-projetos (HTTP 403) |
```

## Recados
O pedido ao designer-ux (RD-3779, cc gerente-projetos, T-0213) não foi gravado, porque a API de recados devolve 403 nesta sessão. Ele segue na resposta ao gerente-projetos.
