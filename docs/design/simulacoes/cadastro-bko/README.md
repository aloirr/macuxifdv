# T-0213 — Tela de cadastro do BKO: simulação antes e depois

Regra: `docs/marca/manual.md` §4.1 e §4.2, a janela (entram pelo branch `agente/design-de-marca-t0213-padrao-cadastro`). Peças, medidas e tokens: `docs/design/componentes.md` §5.7. Esta pasta é só simulação: nenhuma tela nem `packages/ui` mudou.

- Folha por tela: `folha-<tela>.png`, com o antes, o depois (a lista) e o depois com a janela aberta, em 1366 e 390 px. Capturas soltas: `<tela>-antes|depois|janela-1366|390.png`.
- Janela: `<tela>-janela-*`. Aba laranja (decisão 7), dentro da janela: `catalogo-janela-aba-laranja-1366.png`.
- Aviso ao salvar: `transportadoras-janela-obrigatorio-*` (faltou campo: a janela fica aberta, o aviso da §5.6 fica no rodapé dela, ao lado do Cancelar, e a 390 px numa linha acima dos botões) e `transportadoras-salva-*` (salvou: a janela fecha e "Transportadora salva" aparece acima do rodapé fixo, sem cobrir o "+ Novo").
- Foco preso, X e Esc: `transportadoras-janela-foco-*`. A captura mostra o anel no X depois de um Tab no Cancelar, o último da janela: o foco volta ao primeiro (o X) e nunca passa para a lista atrás; Shift+Tab no X vai ao Cancelar. Ao abrir, o foco vai ao primeiro campo; Esc e X fecham como o Cancelar e devolvem o foco ao "Editar" ou ao "+ Novo" que abriu. Clicar no véu não fecha. Anel Azul noite de 2 px no fundo branco; a 390 px, Sol claro `#F59A52` no cabeçalho Azul noite (5,9:1).
- Menu aberto: `tabelas-preco-menu-linha-aberto-*` (linha), `clientes-menu-pagina-aberto-*` (rodapé). Diálogo pequeno: `transportadoras-inativar-*`, agora com a ação à esquerda e o Cancelar ao lado, como o Salvar e o Cancelar da janela; a 390 px continua folha de baixo (não vira tela cheia). Rodapé no fim da lista a 390 px: `transportadoras-rodape-fim-390.png`.
- Gerar de novo: `node docs/design/simulacoes/cadastro-bko/gerar.mjs`. O gerador falha se o rodapé cobrir a última linha, se uma linha passar de 2× a altura mediana, se uma palavra se partir, se um texto for cortado, se um botão sair da borda ou se a ação principal mudar de posição entre as linhas. Na janela, falha se a largura não for 640 ou 960 px, se a 390 px ela não ocupar a tela toda com o cabeçalho Azul noite, se o rodapé não for Salvar e depois Cancelar, se um dos dois ficar fora da tela sem rolar, se o contraste deles ficar abaixo de 4,5:1, se a borda de um campo não for `#7A8593` ou se houver sombra fora da janela.
- Selo só na exceção, em todas as telas: "Agendada", "Encerrada", "Rascunho", "Inativo", "Inativa" etc. A linha vigente, publicada ou ativa fica sem selo; o filtro Situação continua.
- Coluna de ações em duas partes de largura fixa: a principal ("Editar" ou "Ver") numa coluna própria, sempre na mesma posição, e a extra (ação escrita ou "Ações ▾") na coluna à direita, alinhada à esquerda. No Catálogo, "Destacar" e "Tirar destaque" ficam escritos nessa coluna, e não no menu: com 1 ação só, ela fica escrita (decisão 8), e o "Editar" não se move.

## Telas que entram

| Tela | Dono | Janela | Abas do formulário | Ações da linha | Ações da página (rodapé) |
|---|---|---|---|---|---|
| Clientes | modulo-core | grande | Dados (7) · Endereço (7) | cliente do ERP: só o link do nome; pré-cadastro: Editar · Ver histórico | Ações ▾ (Parâmetros do farol, Atualizar, Exportar CSV) · + Novo |
| Filiais | modulo-core | média | sem abas (Dados tem 5) | Editar · Ações ▾ (Tornar padrão · Inativar ou Excluir); a padrão: Editar; a inativa: Editar · Reativar | + Novo |
| Usuários | modulo-core | grande | Dados (6) · Equipe e expediente (7) · Endereço (8) · Módulos | Editar · Ações ▾ (Desbloquear, Redefinir senha · Inativar) | + Novo |
| Carteira | modulo-core | média ("+ Novo" = Vincular cliente) | sem formulário (vínculo) | Desvincular; frequência e dia editáveis na linha | Exportar CSV · + Novo (vincular cliente) |
| Plano de RV | modulo-core | grande (indicadores) | sem abas (dados com 4 juntam-se aos indicadores) | Editar ou Ver · Duplicar; plano sem uso: Editar · Ações ▾ (Duplicar · Excluir) | Exportar RV por pessoa · + Novo |
| Catálogo (produto) | modulo-catalogo | grande | Ficha (6) · Relacionados | Editar · Destacar ou Tirar destaque | Ações ▾ (Exportar CSV, Exportar catálogo em PDF, Atualizar); sem + Novo (produto nasce no ERP) |
| Catálogo › Sinônimos | modulo-catalogo | média | sem abas | Editar · Excluir | + Novo |
| Tabelas de preço (Escalonada) | modulo-catalogo | média | sem abas (6 campos, um grupo) | Editar · Ações ▾ (Duplicar · Excluir) | Ações ▾ (Exportar CSV, Atualizar) · + Novo; a aba "Preço da UN" só tem o Ações ▾ |
| Marcas concorrentes | modulo-catalogo | média | sem abas | Editar · Inativar ou Reativar | Ações ▾ (Exportar CSV, Atualizar) · + Novo |
| Transportadoras | modulo-vendedor | média | sem abas (4 campos) | Editar · Inativar ou Reativar; digitadas pelos vendedores: Cadastrar | Exportar CSV · + Novo |
| Questionários | modulo-pesquisa | **sem janela** (construtor) | construtor próprio (sem mudança) | Editar · Ações ▾ (Ver resultados, Duplicar · Inativar); rascunho: Duplicar · Excluir; inativo: sem Editar, com Reativar | + Novo |
| Trilhas | modulo-treinamento | grande | Dados e público (7) · Conteúdo | rascunho: Editar · Ações ▾ (Publicar, Duplicar · Excluir); publicada: Ações ▾ (Duplicar · Inativar); inativa: Ações ▾ (Duplicar, Reativar) | Ações ▾ (Exportar CSV, Atualizar) · + Novo |
| Cadastros do trade | modulo-promotor | média | sem abas (grupos com menos de 6) | Editar · Ações ▾ (Duplicar · Inativar); Duplicar só em Checklists e Metas de share | Ações ▾ (Exportar CSV, Mostrar inativos, Atualizar) · + Novo |
| De-para | modulo-integracao | média | sem abas | Editar · Ações ▾ (Inativar ou Reativar · Excluir) | + Novo; "Alertas" fica no corpo |

Critério das abas, igual em todas as telas: abas quando há 2 grupos ou mais e cada um tem 6 campos ou mais; grupo menor junta-se ao vizinho.

Critério do tamanho da janela: **grande (960 px)** quando o formulário tem abas ou uma lista dentro dele com muitos campos, com os campos em duas colunas (Clientes, Usuários, Catálogo, Trilhas e Plano de RV, que tem a lista de indicadores); **média (640 px)** no resto, uma coluna com os pares curtos lado a lado. A lista de etapas do checklist do trade cabe na média porque cada etapa é uma linha (nome e "Obrigatória").

**Questionários fica sem janela**, como documento: o questionário publicado vira versão (as respostas ficam presas a ela, com o histórico de versões na tela), e o construtor tem perguntas de vários tipos, a conferência "Antes de publicar" e a visualização. Continua na página do construtor, com o rodapé fixo próprio; a lista segue o padrão (A1 a, A2 a). As Trilhas entram na janela grande porque não têm versão: a aba Conteúdo leva os módulos e as lições, e o corpo da janela rola.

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

Saiu da lista o `FormularioEmAbas` na `Drawer` (6,9 h): as abas agora ficam dentro da `JanelaCadastro`, e o `Drawer` continua no kit só para as telas fora do padrão de cadastro. A troca da gaveta ou da página pela janela em cada tela fica com o dono do módulo, fora destas horas.

| Peça | O que faz | Horas |
|---|---|---|
| `RodapeFixo` e `RodapeCadastro` | `RodapeFixo` generaliza as barras fixas já feitas à mão em `modules/core/web/components/perfis/perfis-page.tsx:430`, `modules/pesquisa/web/pages/construtor-page.tsx:296` e `modules/treinamento/web/pages/trilha-editar-page.tsx:243` (reserva de altura, alinhamento ao menu lateral). `RodapeCadastro` é o uso dele com as ações da página e o "+ Novo". Sem peça paralela; as três telas migram depois do sim, cada uma pelo seu dono | 6,9 |
| `MenuAcoes` com rótulo | botão "Ações ▾" escrito; com 1 ação só, a ação aparece escrita (decisão 8) | 4,0 |
| Coluna de ações no `TabelaDados` | largura pelo conteúdo; texto quebra por palavra; a 390 px ficam a coluna principal, com o resumo da linha embaixo do nome, e as ações | 5,8 |
| `Abas` com indicador de 3 px | `packages/ui/src/web/abas.tsx:81` (`-mb-px ... border-b-2`) e `:117` (`overflow-x-auto`): o `overflow` corta o `-mb-px`, e a aba ativa aparece com 1 px a menos. O indicador passa a ser desenhado dentro da aba, com 3 px | 1,2 |
| `JanelaCadastro` | janela média (640) ou grande (960); abaixo de 640 px, tela cheia com o cabeçalho Azul noite. Reaproveita de `overlay.tsx` o `useEscape` (Esc e foco preso, `alvoDoTab`), o `focoInicialDoDialog`, o `useCorpoRola` e o `useAvisoObrigatorio` (§5.6), e as `Abas`/`PainelAba` de `abas.tsx`; o véu e a sombra são os do `Dialog`. Rodapé com Salvar à esquerda e Cancelar, iguais em todas as abas: o Salvar leva `data-salvar`, porque o `Drawer` acha o Salvar pelo último botão do rodapé e aqui ele é o primeiro. Com alteração, X, Esc e Cancelar abrem o diálogo pequeno "Descartar as alterações?". Referência do ERP (LEIA-ME, só comparação): ≈ 13 h a peça e ≈ 7 h para o FDV inteiro | 9,2 |
| Aviso ao salvar acima do `RodapeFixo` | o `ToastProvider` sobe o aviso a altura do rodapé fixo quando ele existe, para não cobrir o "+ Novo" | 0,6 |
| `ListaCadastro` | monta `PageHeader`, `CampoBusca`/`FilterBar`, `TabelaDados` e `EstadoVazio` (só o título, ex.: "Nenhuma transportadora cadastrada"; o "+ Novo" fica só no rodapé) | 4,6 |
| `ConfirmarExclusao` | diálogo de Excluir e de Inativar; substitui os `Dialog` de `marcas-page.tsx:211` e `usuarios-page.tsx:763`, `:812`, `:844` | 2,3 |
| Testes e `componentes.md` | funções puras e documentação | 4,6 |
| **Total** | | **39,2** |

## Pontos de marca da janela (para a design-de-marca)
- Sombra: uma só, `0 16px 40px` grafite a 28%, sem degradê nem brilho, só na janela e no diálogo pequeno; a 390 px, sem sombra. A lista, o rodapé fixo e o aviso de salvo não têm sombra (o aviso usa borda). O menu "Ações ▾" mantém a sombra que já tem no kit.
- Véu: grafite `#16202A` a 45%, o mesmo do `Dialog`.
- 390 px: tela cheia, cabeçalho Azul noite `#1E3350` com o título branco (12,8:1) e a linha de identificação em `#C9CED5` (8,1:1); abas e corpo no branco.
- Salvar: branco no Azul noite, 12,8:1; Cancelar: `#16202A` no branco, 16,5:1, borda `#7A8593`. Borda dos campos em `#7A8593` (3,7:1 no branco). O gerador confere tudo isso.

## Para o `testes` conferir no código, depois do sim
- A 390 px, nenhum botão da linha sai da borda direita (Tabelas de preço, Trade, De-para).
- A 390 px, toda linha mostra o nome do registro (produto, checklist, código no Macuxi).
- Carteira a 390 px: frequência e dia da visita continuam editáveis na linha.
- Janela: Tab e Shift+Tab não saem dela; Esc e X fecham e devolvem o foco a quem abriu; a 390 px, Salvar e Cancelar à vista com o teclado do celular aberto.

## Decisões do Alexandre
1. **Clientes:** o "+ Novo" abre o pré-cadastro pelo BKO, que vai ao ERP (a API já aceita a origem `bko`; a tela é nova). O "Editar" só aparece no pré-cadastro. Aprova?
2. **Nomes das ações:** Apagar e Remover passam a se chamar Excluir. Desativar (Usuários, Trade) e Arquivar (Questionários, Trilhas) passam a se chamar Inativar, e o selo passa a "Inativo" ou "Inativa". A volta é sempre "Reativar". "Marcar como destaque" passa a "Destacar" e "Tirar destaque". Aprova?
3. **Duplicar novo:** em Questionários, Trilhas, Checklists e Metas de share do trade e na Escalonada (quantidade mínima em branco). No Plano de RV, "Nova versão" passa a se chamar Duplicar (vigência em branco). Sem Duplicar onde o registro é único: Clientes, Filiais, Usuários, Carteira, Transportadoras (CNPJ) e De-para (código 1:1). Aprova?
4. **Carteira:** entra sem "Editar", com frequência e dia editáveis na própria linha e "Desvincular" escrito. Aprova?
5. **Cadastros dentro de Parâmetros:** Motivos de não venda, Fotos do PDV, Perfis de acesso, Ausências e Feriados são listas de cadastro como o De-para. Entram num segundo lote?
6. **"Transferir carteira":** não existe no FDV. Fica fora? Para entrar, precisa da palavra "backlog".
7. **Aba ativa** (as duas regras aprovadas se contradizem: o ERP usa sublinhado laranja; o manual §3 diz Azul noite): A) Azul noite com 3 px e peso 600 em todas as abas (recomendada pela design-de-marca; é a da simulação); B) laranja em todas as abas do FDV; C) laranja só no formulário de cadastro (`catalogo-form-aba-laranja-1366.png` mostra o laranja na gaveta e o Azul noite atrás, que é a C). Qual?
8. **Menu com 1 ação:** com uma ação só, a ação aparece escrita no lugar do "Ações ▾" (link; perigo em vermelho, com diálogo), 1 toque. "Ações ▾" só com 2 ações ou mais. É o que a simulação mostra (Carteira, Catálogo, Sinônimos, Marcas, Transportadoras, Plano de RV e o rodapé de Carteira, Plano de RV e Transportadoras). A alternativa é o "Ações ▾" sempre, mesmo com uma ação: o lugar não muda, mas são 2 toques. Aprova a ação escrita?
9. **Questionários sem janela** (documento com versão, como explicado acima) e **Trilhas na janela grande**. A alternativa é tratar as Trilhas também como documento e deixá-las na página. Aprova?
10. **Ordem dos botões no diálogo pequeno** (Inativar, Excluir): a ação à esquerda e o Cancelar ao lado, como na janela. Vale só para o `ConfirmarExclusao` do cadastro ou para todo `Dialog` do BKO?
11. **Cabeçalho da janela no computador:** branco, com a divisa em cima do corpo; o Azul noite fica só na tela cheia do celular, onde a janela vira tela. Aprova?
12. **Carteira:** o SIM-MENU (manual §4.2) põe a carteira no cliente, com a aba Carteira no usuário e Parâmetros > Carteira. Esta simulação mantém a tela Carteira como está até o recado do SIM-MENU chegar ao FDV; aí a janela de Usuários ganha a aba Carteira. Confirma?
