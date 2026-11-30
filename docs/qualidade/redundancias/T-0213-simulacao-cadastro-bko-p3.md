# T-0213: parecer 3 do corretor-redundancias sobre a simulação do cadastro do BKO

- **Data:** 30/11/2026, horário de Manaus.
- **Escopo:** reauditoria de `docs/design/simulacoes/cadastro-bko/` no commit 6b0464633 (rodada 3, branch `agente/designer-ux-t0213-simulacao-cadastro-bko`): README.md, base.css e as folhas `folha-*.png` de Tabelas de preço, Questionários, Trilhas, Catálogo, Filiais, Marcas, Transportadoras, Trade, De-para, Carteira, Usuários, Plano de RV e Clientes.
- **Parecer 2:** `T-0213-simulacao-cadastro-bko-p2.md` (RD-3779), no branch `agente/corretor-redundancias-t0213-parecer-cadastro`.
- **Veredito:** **liberado. Nenhum achado em aberto, de qualquer gravidade.**

## Reteste do parecer 2

| ID | Situação | Evidência (6b0464633) |
|---|---|---|
| RD-3779 | corrigido | `folha-tabelas-preco`: só "Agendada" e "Encerrada"; as 3 faixas vigentes ficam sem selo (1366 e 390). `folha-questionarios`: só "Rascunho" e "Inativo"; os 3 publicados sem selo. `folha-trilhas`: só "Rascunho" e "Inativa"; as 3 publicadas sem selo. O README traz a regra numa frase só ("Selo só na exceção, em todas as telas"). |

## Mudança da rodada 3 conferida (coluna de ações em duas partes)
- **Editar sempre na mesma posição:** conferido em Catálogo ("Editar" + "Destacar"/"Tirar destaque"), Filiais ("Editar" + "Ações ▾" ou "Reativar"; a filial Padrão só com "Editar"), Marcas e Transportadoras ("Editar" + "Inativar"/"Reativar"), Trade, De-para, Usuários e Tabelas de preço ("Editar" + "Ações ▾"), Plano de RV ("Editar" ou "Ver" na mesma coluna, + "Ações ▾" ou "Duplicar"), Questionários e Trilhas ("Editar" só onde cabe editar, sem deslocar o "Ações ▾"). A 1366 e a 390 px, a ação principal fica na mesma coluna em todas as linhas.
- **Achado novo criado pela mudança:** nenhum. Não há ação repetida entre a linha e o menu, nem texto além da ação, nem rótulo e número que não batam: as contagens seguem num lugar só ("Filiais (4)", "Escalonada (5)", "Trilhas (5)", "Checklists (4)", "Marcas concorrentes (5)", "Transportadoras e frete (6)", "Pesquisas (5)", "Carteira (5)"), e cada uma bate com as linhas da tela.
- **README:** as duas linhas novas (selo na exceção e coluna de ações) dizem cada regra uma vez, sem repetir as decisões 2, 3 e 8.

## Conferido e mantido (não é achado)
- **Plano de RV com "Vigente" em 1 de 3:** o selo marca a exceção, como no parecer 2.
- **Filial "Padrão" e "Incompleta", Carteira "Sem coordenada", Clientes "Pré-cadastro":** selo de exceção, um por linha.

## Defeito funcional
Nenhum novo.

## Para o gerente aplicar no `catalogo.md` (branch `agente/corretor-redundancias-t0213-parecer-cadastro`)
- **Fechar** RD-3779: na coluna de status, trocar `aberto` por `corrigido (6b0464633)`. Na coluna da fonte, acrescentar `· [T-0213-simulacao-cadastro-bko-p3](T-0213-simulacao-cadastro-bko-p3.md)`.

```
| RD-3779 | BKO › simulação T-0213, Tabelas de preço, Questionários e Trilhas: selo no estado normal ("Vigente" 3/5, "Publicado" 3/5, "Publicada" 3/5), enquanto as outras telas ficam sem selo depois do RD-3766 → selo só na exceção | texto | baixa | designer-ux | corrigido (6b0464633) | [T-0213-simulacao-cadastro-bko-p2](T-0213-simulacao-cadastro-bko-p2.md) · [T-0213-simulacao-cadastro-bko-p3](T-0213-simulacao-cadastro-bko-p3.md) | na resposta ao gerente-projetos (HTTP 403) |
```

## Recados
Não gravados (a API de recados devolve 403 nesta sessão). A entrega segue na resposta ao gerente-projetos.
