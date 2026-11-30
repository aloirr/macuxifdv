# T-0213 — Tela de cadastro do BKO: simulação antes e depois

Regra: `docs/marca/manual.md` §4.1 (entra pelo branch `agente/design-de-marca-t0213-padrao-cadastro`). Peças, medidas e tokens: `docs/design/componentes.md` §5.7. Esta pasta é só simulação: nenhuma tela nem `packages/ui` mudou.

- Folha por tela: `folha-<tela>.png` (antes e depois, 1366 e 390 px). Capturas soltas: `<tela>-antes|depois-1366|390.png`.
- Formulário em abas: `clientes-form-depois-*`, `catalogo-form-depois-*`. Aba laranja (decisão 7): `catalogo-form-aba-laranja-1366.png`.
- Menu aberto: `tabelas-preco-menu-linha-aberto-*` (linha), `clientes-menu-pagina-aberto-*` (rodapé). Diálogo: `transportadoras-inativar-*`. Rodapé no fim da lista a 390 px: `transportadoras-rodape-fim-390.png`.
- Gerar de novo: `node docs/design/simulacoes/cadastro-bko/gerar.mjs`. O gerador falha se o rodapé cobrir a última linha, se uma linha passar de 2× a altura mediana, se uma palavra se partir, se um texto for cortado, se um botão sair da borda ou se a ação principal mudar de posição entre as linhas.
- Selo só na exceção, em todas as telas: "Agendada", "Encerrada", "Rascunho", "Inativo", "Inativa" etc. A linha vigente, publicada ou ativa fica sem selo; o filtro Situação continua.
- Coluna de ações em duas partes de largura fixa: a principal ("Editar" ou "Ver") numa coluna própria, sempre na mesma posição, e a extra (ação escrita ou "Ações ▾") na coluna à direita, alinhada à esquerda. No Catálogo, "Destacar" e "Tirar destaque" ficam escritos nessa coluna, e não no menu: com 1 ação só, ela fica escrita (decisão 8), e o "Editar" não se move.

## Telas que entram

| Tela | Dono | Abas do formulário | Ações da linha | Ações da página (rodapé) |
|---|---|---|---|---|
| Clientes | modulo-core | Dados (7) · Endereço (7) | cliente do ERP: só o link do nome; pré-cadastro: Editar · Ver histórico | Ações ▾ (Parâmetros do farol, Atualizar, Exportar CSV) · + Novo |
| Filiais | modulo-core | sem abas (Dados tem 5) | Editar · Ações ▾ (Tornar padrão · Inativar ou Excluir); a padrão: Editar; a inativa: Editar · Reativar | + Novo |
| Usuários | modulo-core | Dados (6) · Equipe e expediente (7) · Endereço (8) · Módulos | Editar · Ações ▾ (Desbloquear, Redefinir senha · Inativar) | + Novo |
| Carteira | modulo-core | sem formulário (vínculo) | Desvincular; frequência e dia editáveis na linha | Exportar CSV · + Novo (vincular cliente) |
| Plano de RV | modulo-core | sem abas (dados com 4 juntam-se aos indicadores) | Editar ou Ver · Duplicar; plano sem uso: Editar · Ações ▾ (Duplicar · Excluir) | Exportar RV por pessoa · + Novo |
| Catálogo (produto) | modulo-catalogo | Ficha (6) · Relacionados | Editar · Destacar ou Tirar destaque | Ações ▾ (Exportar CSV, Exportar catálogo em PDF, Atualizar); sem + Novo (produto nasce no ERP) |
| Catálogo › Sinônimos | modulo-catalogo | sem abas | Editar · Excluir | + Novo |
| Tabelas de preço (Escalonada) | modulo-catalogo | sem abas (6 campos, um grupo) | Editar · Ações ▾ (Duplicar · Excluir) | Ações ▾ (Exportar CSV, Atualizar) · + Novo; a aba "Preço da UN" só tem o Ações ▾ |
| Marcas concorrentes | modulo-catalogo | sem abas | Editar · Inativar ou Reativar | Ações ▾ (Exportar CSV, Atualizar) · + Novo |
| Transportadoras | modulo-vendedor | sem abas (4 campos) | Editar · Inativar ou Reativar; digitadas pelos vendedores: Cadastrar | Exportar CSV · + Novo |
| Questionários | modulo-pesquisa | construtor próprio (sem mudança) | Editar · Ações ▾ (Ver resultados, Duplicar · Inativar); rascunho: Duplicar · Excluir; inativo: sem Editar, com Reativar | + Novo |
| Trilhas | modulo-treinamento | Dados e público (7) · Conteúdo | rascunho: Editar · Ações ▾ (Publicar, Duplicar · Excluir); publicada: Ações ▾ (Duplicar · Inativar); inativa: Ações ▾ (Duplicar, Reativar) | Ações ▾ (Exportar CSV, Atualizar) · + Novo |
| Cadastros do trade | modulo-promotor | sem abas (grupos com menos de 6) | Editar · Ações ▾ (Duplicar · Inativar); Duplicar só em Checklists e Metas de share | Ações ▾ (Exportar CSV, Mostrar inativos, Atualizar) · + Novo |
| De-para | modulo-integracao | sem abas | Editar · Ações ▾ (Inativar ou Reativar · Excluir) | + Novo; "Alertas" fica no corpo |

Critério das abas, igual nas 14 telas: abas quando há 2 grupos ou mais e cada um tem 6 campos ou mais; grupo menor junta-se ao vizinho.

## Telas que ficam fora

| Tela | Por quê |
|---|---|
| Formas de pagamento e prazos | consulta do ERP: não cria nem edita |
| Alçadas | parâmetro de registro único (4 faixas fixas e os aprovadores) |
| Metas | planilha de meta × realizado do período, edição em lote |
| Tarefas, Rotas | fluxo: atribuir e acompanhar; editor no mapa |
| Aparelhos | consulta com bloqueio |
| Preço e custo | edição de preço em lote; o produto nasce no ERP |
| Coordenadas sugeridas | fila de aprovação |
| Pedidos, Visitas, Recados, Indicadores, Painel, Ranking, Alertas, Aprovações, Resultados, Trajeto, Auditoria, Parâmetros, Fotos em lote | consulta ou fluxo (lista da T-0213) |

## O que falta no `packages/ui` (dono: designer-ux; estimativa com +15%)

| Peça | O que faz | Horas |
|---|---|---|
| `RodapeFixo` e `RodapeCadastro` | `RodapeFixo` generaliza as barras fixas já feitas à mão em `modules/core/web/components/perfis/perfis-page.tsx:430`, `modules/pesquisa/web/pages/construtor-page.tsx:296` e `modules/treinamento/web/pages/trilha-editar-page.tsx:243` (reserva de altura, alinhamento ao menu lateral). `RodapeCadastro` é o uso dele com as ações da página e o "+ Novo". Sem peça paralela; as três telas migram depois do sim, cada uma pelo seu dono | 6,9 |
| `MenuAcoes` com rótulo | botão "Ações ▾" escrito; com 1 ação só, a ação aparece escrita (decisão 8) | 4,0 |
| Coluna de ações no `TabelaDados` | largura pelo conteúdo; texto quebra por palavra; a 390 px ficam a coluna principal, com o resumo da linha embaixo do nome, e as ações | 5,8 |
| `Abas` com indicador de 3 px | `packages/ui/src/web/abas.tsx:81` (`-mb-px ... border-b-2`) e `:117` (`overflow-x-auto`): o `overflow` corta o `-mb-px`, e a aba ativa aparece com 1 px a menos. O indicador passa a ser desenhado dentro da aba, com 3 px | 1,2 |
| `FormularioEmAbas` na `Drawer` | monta `Abas`, `PainelAba` e `Drawer` com rodapé, sem copiá-las | 6,9 |
| `ListaCadastro` | monta `PageHeader`, `CampoBusca`/`FilterBar`, `TabelaDados` e `EstadoVazio` (só o título, ex.: "Nenhuma transportadora cadastrada"; o "+ Novo" fica só no rodapé) | 4,6 |
| `ConfirmarExclusao` | diálogo de Excluir e de Inativar; substitui os `Dialog` de `marcas-page.tsx:211` e `usuarios-page.tsx:763`, `:812`, `:844` | 2,3 |
| Testes e `componentes.md` | funções puras e documentação | 4,6 |
| **Total** | | **36,3** |

## Para o `testes` conferir no código, depois do sim
- A 390 px, nenhum botão da linha sai da borda direita (Tabelas de preço, Trade, De-para).
- A 390 px, toda linha mostra o nome do registro (produto, checklist, código no Macuxi).
- Carteira a 390 px: frequência e dia da visita continuam editáveis na linha.

## Decisões do Alexandre
1. **Clientes:** o "+ Novo" abre o pré-cadastro pelo BKO, que vai ao ERP (a API já aceita a origem `bko`; a tela é nova). O "Editar" só aparece no pré-cadastro. Aprova?
2. **Nomes das ações:** Apagar e Remover passam a se chamar Excluir. Desativar (Usuários, Trade) e Arquivar (Questionários, Trilhas) passam a se chamar Inativar, e o selo passa a "Inativo" ou "Inativa". A volta é sempre "Reativar". "Marcar como destaque" passa a "Destacar" e "Tirar destaque". Aprova?
3. **Duplicar novo:** em Questionários, Trilhas, Checklists e Metas de share do trade e na Escalonada (quantidade mínima em branco). No Plano de RV, "Nova versão" passa a se chamar Duplicar (vigência em branco). Sem Duplicar onde o registro é único: Clientes, Filiais, Usuários, Carteira, Transportadoras (CNPJ) e De-para (código 1:1). Aprova?
4. **Carteira:** entra sem "Editar", com frequência e dia editáveis na própria linha e "Desvincular" escrito. Aprova?
5. **Cadastros dentro de Parâmetros:** Motivos de não venda, Fotos do PDV, Perfis de acesso, Ausências e Feriados são listas de cadastro como o De-para. Entram num segundo lote?
6. **"Transferir carteira":** não existe no FDV. Fica fora? Para entrar, precisa da palavra "backlog".
7. **Aba ativa** (as duas regras aprovadas se contradizem: o ERP usa sublinhado laranja; o manual §3 diz Azul noite): A) Azul noite com 3 px e peso 600 em todas as abas (recomendada pela design-de-marca; é a da simulação); B) laranja em todas as abas do FDV; C) laranja só no formulário de cadastro (`catalogo-form-aba-laranja-1366.png` mostra o laranja na gaveta e o Azul noite atrás, que é a C). Qual?
8. **Menu com 1 ação:** com uma ação só, a ação aparece escrita no lugar do "Ações ▾" (link; perigo em vermelho, com diálogo), 1 toque. "Ações ▾" só com 2 ações ou mais. É o que a simulação mostra (Carteira, Catálogo, Sinônimos, Marcas, Transportadoras, Plano de RV e o rodapé de Carteira, Plano de RV e Transportadoras). A alternativa é o "Ações ▾" sempre, mesmo com uma ação: o lugar não muda, mas são 2 toques. Aprova a ação escrita?
