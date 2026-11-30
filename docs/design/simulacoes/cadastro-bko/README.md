# T-0213 — Tela de cadastro do BKO: simulação antes e depois

Padrão aprovado em 30/11/2026: `docs/marca/manual.md` §4.1. Esta pasta é só simulação: nenhuma tela nem `packages/ui` mudou.

- Folha por tela: `folha-<tela>.png` (antes e depois, 1366 e 390 px). Capturas soltas: `<tela>-antes|depois-1366|390.png`.
- Formulário em abas: `clientes-form-depois-*`, `catalogo-form-depois-*`; aba ativa em laranja, para a marca comparar: `catalogo-form-aba-laranja-1366.png`.
- Menu "Ações ▾" aberto: `tabelas-preco-menu-linha-aberto-1366.png` (Duplicar, traço, Excluir), `transportadoras-menu-linha-aberto-*`, `transportadoras-menu-pagina-aberto-*`.
- Diálogo de Inativar: `transportadoras-inativar-1366|390.png`. Rodapé fixo em 390 px no fim da lista: `transportadoras-rodape-fim-390.png`.
- Gerar de novo: `node docs/design/simulacoes/cadastro-bko/gerar.mjs`. O gerador falha se o rodapé cobrir a última linha.

## Telas que entram

| Tela | Dono | Antes | Depois | Abas do formulário | Ações da linha (Editar + Ações ▾) | Duplicar | Vira Inativar |
|---|---|---|---|---|---|---|---|
| Clientes | modulo-core | 3 botões no topo; sem ação na linha | "+ Novo" e Ações ▾ (Parâmetros do farol, Atualizar, Exportar CSV) no rodapé; busca à frente dos filtros | Dados (7) · Endereço (7) | Editar só no pré-cadastro; Ações ▾: Ver histórico. Cliente do ERP: só o link do nome | não (documento único) | — (o cliente se inativa no ERP) |
| Filiais | modulo-core | "Nova filial" no topo; 3 botões na linha | "+ Novo" no rodapé; busca nova | sem abas (2 grupos; "Dados" teria 5 campos) | Ações ▾: Tornar padrão · Excluir | não | Excluir vira Inativar quando a filial tem clientes |
| Usuários | modulo-core | "Novo usuário" no topo; menu "⋯" | "+ Novo" no rodapé; busca com ícone | Dados (6) · Equipe e expediente (7) · Endereço (8) · Módulos | Ações ▾: Desbloquear, Redefinir senha · Inativar | não | Desativar passa a se chamar Inativar |
| Carteira | modulo-core | Exportar no topo; painel "Vincular cliente" no meio; "Desvincular" na linha | "+ Novo" abre "Vincular cliente"; Ações ▾ (Exportar CSV) no rodapé; busca na carteira | — (vínculo) | sem Editar: frequência e dia seguem editáveis na linha; Ações ▾: Desvincular | não | — |
| Plano de RV | modulo-core | "Novo plano" no topo; 3 botões na linha | "+ Novo" no rodapé; busca nova | sem abas (dados com 4 campos juntam-se aos indicadores) | Editar (ou Ver, se já pagou mês fechado); Ações ▾: Duplicar · Excluir | sim (troca "Nova versão"; vigência em branco) | — (plano usado não tem Excluir; o seguinte o substitui) |
| Catálogo (produto) | modulo-catalogo | "⋯" no topo; seções em botões; "⋯" na linha | Ações ▾ da página (Exportar CSV, PDF, Atualizar) no rodapé; seções em abas | Ficha (6) · Relacionados | Ações ▾: Marcar como destaque | não | — (produto nasce no ERP; sem "+ Novo") |
| Catálogo › Sinônimos | modulo-catalogo | "Novo grupo" no topo; "⋯" | "+ Novo" no rodapé | sem abas | Ações ▾: Excluir (era Remover) | não | — |
| Tabelas de preço (Escalonada) | modulo-catalogo | "Nova faixa" e "⋯" no topo | "+ Novo" e Ações ▾ no rodapé; a aba "Preço da UN" é consulta e só ganha o Ações ▾ | sem abas (6 campos) | Ações ▾: Duplicar · Excluir (era Remover) | sim (quantidade mínima em branco) | — |
| Marcas concorrentes | modulo-catalogo | "Nova marca" e "⋯" no topo | "+ Novo" e Ações ▾ no rodapé | sem abas | Ações ▾: Inativar ou Reativar | não | já é Inativar |
| Transportadoras | modulo-vendedor | "Nova transportadora" e "⋯" no topo | "+ Novo" e Ações ▾ no rodapé; "Cadastrar" à vista nas digitadas | sem abas (4 campos) | Ações ▾: Inativar ou Reativar, agora com diálogo | não (CNPJ único) | já é Inativar |
| Questionários | modulo-pesquisa | "Novo questionário" no topo; "⋯" só com Ver resultados | "+ Novo" no rodapé | construtor próprio (sem mudança) | Editar; Ações ▾: Ver resultados, Duplicar · Inativar (com respostas) ou Excluir (rascunho) | sim (novo) | Arquivar passa a se chamar Inativar |
| Trilhas | modulo-treinamento | "+ Nova trilha" e "⋯" no topo | "+ Novo" e Ações ▾ no rodapé | Dados e público (7) · Conteúdo | Editar no rascunho; Ações ▾: Publicar, Duplicar · Inativar | sim (novo; nasce rascunho) | Arquivar passa a se chamar Inativar |
| Cadastros do trade | modulo-promotor | "Novo …" e "Mais ações" no topo | "+ Novo" e Ações ▾ no rodapé; busca nova | sem abas (2 grupos) | Ações ▾: Duplicar (Checklists e Metas de share) · Inativar | sim, só nessas duas | Desativar passa a se chamar Inativar |
| De-para | modulo-integracao | "Novo de-para" no topo | "+ Novo" no rodapé; busca e filtro de entidade novos; "Alertas" fica onde está | sem abas | Ações ▾: Inativar ou Ativar · Excluir (era Apagar) | não (código 1:1) | — (de-para não tem movimento) |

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
| `RodapeCadastro` | rodapé fixo da página: branco, divisória `#DFE2E6`, "Ações ▾" da página e "+ Novo" (Azul noite) à direita; reserva o espaço no fim do conteúdo; 44 px a 390 px | 6 |
| `MenuAcoes` com rótulo | botão "Ações ▾" escrito (hoje "⋯" e "Mais ações"); borda `#7A8593`; hover Névoa `#ECEEF1`; perigo `#A8261B` com hover `#FDE8E6`; itens de 44 px a 390 px | 3,5 |
| Coluna de ações no `TabelaDados` | "Editar" à vista (link) + "Ações ▾", ou só um deles; largura menor a 390 px; coluna principal quebra linha em vez de cortar | 4,6 |
| `FormularioEmAbas` na `Drawer` | `Abas` no topo da gaveta; Cancelar e Salvar iguais em todas as abas; pendência marcada na aba (§4.5) | 6,9 |
| `ListaCadastro` | título, busca (`CampoBusca`) e filtros acima, tabela, estado vazio com "+ Novo" | 5,8 |
| `ConfirmarExclusao` | diálogo de Excluir e de Inativar ("tem pedidos; será inativada, não apagada") | 2,3 |
| Testes e `componentes.md` | funções puras e documentação | 4,6 |
| **Total** | | **33,7** |

O `apps/web` (engenheiro-apps) precisa só alinhar o rodapé à borda do menu lateral, se o kit não resolver sozinho.

## Decisões do Alexandre
1. **Clientes:** o "+ Novo" abre o pré-cadastro pelo BKO, que vai ao ERP (a API já aceita a origem `bko`; a tela é nova). O "Editar" só aparece no pré-cadastro. Aprova?
2. **Nomes das ações:** Apagar e Remover passam a se chamar Excluir. Desativar e Arquivar passam a se chamar Inativar. Aprova?
3. **Duplicar novo:** em Questionários, Trilhas, Checklists e Metas de share do trade e na Escalonada. No Plano de RV, "Nova versão" passa a se chamar Duplicar. Aprova?
4. **Carteira:** entra sem "Editar", com frequência e dia editáveis na própria linha. Aprova?
5. **Cadastros dentro de Parâmetros:** Motivos de não venda, Fotos do PDV, Perfis de acesso, Ausências e Feriados são listas de cadastro como o De-para. Entram num segundo lote?
6. **"Transferir carteira":** não existe no FDV. Fica fora? Para entrar, precisa da palavra "backlog".
7. **Aba ativa:** o padrão do ERP usa um sublinhado laranja de 3 px. O manual da marca (§3) diz que a aba ativa é Azul noite e que o Sol laranja fica só nos gráficos. O kit atual usa sublinhado Azul noite de 2 px. A simulação mostra o Azul noite com 3 px e peso 600 (`catalogo-form-aba-laranja-1366.png` mostra o laranja). A escolha passa pela design-de-marca.
