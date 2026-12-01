# T-0213 · kit do cadastro do BKO: parecer do corretor-redundancias

- **Data:** 30/11/2026, noite de Manaus.
- **Escopo:** `agente/designer-ux-t0213-kit-cadastro` @ `22c186e5f8ec9eda43eca317610b45e8d752458c` (designer-ux). São 18 arquivos: `packages/ui/src/web/**` e `docs/design/componentes.md` §5.7. Também foram lidas as telas que o kit substitui: `perfis-page.tsx`, `construtor-page.tsx`, `trilha-editar-page.tsx`, `marcas-page.tsx` e `usuarios-page.tsx`.
- **Método:** leitura do diff contra `origin/main` e busca de uso de cada export novo (`grep` em `apps/`, `modules/` e `packages/`). Os números começam em RD-3878, o próximo livre depois do RD-3877 (`nuvem/T-0215-corretor-redundancias-parecer`).

## Veredito
**NÃO LIBERADO** `22c186e5f` (designer-ux). Ficam em aberto 8 achados que seguram o lote, RD-3878 a RD-3885: 2 de gravidade média e 6 de baixa, em código de produção e em doc. Os achados RD-3886 e RD-3887 são de gravidade baixa e estão só em teste ou comentário, por isso não seguram o lote e entram no próximo. Os achados RD-3888 a RD-3891 são das telas de outros donos (migração para o kit): não seguram este PR e seguram o lote de cada tela.

Pontos que estão certos e não são achados:
- `JanelaCadastro` reaproveita `useEscape`, `useAvisoObrigatorio`, `CabecalhoDoDialog`, `classesDoDialog` e `Abas`, sem cópia.
- O `Drawer` deixou o cabeçalho feito à mão e passou a usar o `CabecalhoDoDialog`.
- `ListaCadastro` monta `PageHeader`, `CampoBusca`, `FilterBar`, `TabelaDados` e `EstadoVazio` sem reimplementar nenhum deles.
- `MenuAcoes` passou a ter as classes em funções puras.

## Achados que seguram o lote (designer-ux)

| ID | Onde | Tipo | Gravidade | O que se repete | Proposta |
|---|---|---|---|---|---|
| RD-3878 | `overlay.tsx:27,38-40` · `janela-cadastro.ts:29-45` · `overlay.tsx:369` | código | média | A regra do foco inicial está escrita 3 vezes, com seletores quase iguais: `CAMPOS_DO_FOCO_INICIAL` e `focoInicialDoDialog` no Dialog, `CAMPO`, `SELETORES_DO_FOCO_DA_JANELA` e `focoInicialDaJanela` na janela, e um seletor escrito à mão no `Drawer` (`'[data-corpo] :is(textarea, input, select)'` ou `button`). O Drawer agora tem `data-corpo` e `data-fechar`, como a janela. | No `Drawer`, trocar as linhas 366-370 por `focoInicialDaJanela<HTMLElement>(caixa).focus({ preventScroll: true })`. O `CAMPO` da janela deve reaproveitar a parte de campos do `CAMPOS_DO_FOCO_INICIAL` (uma constante só para os campos habilitados). |
| RD-3879 | `overlay.tsx:382-386` e `overlay.tsx:490-494` | código | baixa | As mesmas 5 ligações (`onClickCapture`, `onSubmitCapture`, `onInvalidCapture`, `onInputCapture`, `onChangeCapture`) repetidas no `Drawer` e na `JanelaCadastro`. | `useAvisoObrigatorio` devolve também `props` com as 5 ligações. As duas caixas fazem `{...obrigatorio.props}`. |
| RD-3880 | `overlay.tsx:529-552` (Descartar) · `cadastro.tsx:141-160` (`ConfirmarExclusao`) · `overlay.tsx:232` | código | baixa | O diálogo pequeno de perigo está montado 2 vezes no próprio kit: `Dialog` com o botão `danger` à esquerda, o Cancelar ao lado e sem corpo. Por causa do `children` obrigatório do `Dialog`, a janela passa `{null}` (linha 551). | `children?` opcional no `Dialog` e uma peça interna `ConfirmarPerigo({ open, titulo, rotulo, aoConfirmar, onClose, executando?, testId, children? })`. O `ConfirmarExclusao` e o "Descartar as alterações?" passam a usá-la. |
| RD-3881 | `tabela-dados-componente.tsx:126-141` e `menu-acoes.tsx:87-101` | código | baixa | O botão da "ação escrita" na linha está montado 2 vezes, com `classesDaAcaoEscrita('linha', …)`, `disabled`, `testId` e `aoEscolher`: uma vez para a `acaoPrincipal` e outra no ramo `escrita` do `MenuAcoes`. | Criar um componente `AcaoEscrita({ acao, variante, rotulo?, testId })` em `menu-acoes.tsx`, usado pela coluna principal e pelo ramo `escrita`. |
| RD-3882 | `tabela-dados-componente.tsx:77-86` | código | baixa | `<th scope="col"><span className="sr-only">Ações</span></th>` escrito 2 vezes, uma no ramo `temAcoes` e outra no ramo `colunasDeAcao > 0`. | Um só `th` com a condição `(temAcoes \|\| colunasDeAcao > 0)`, mudando só a classe, a largura e o `colSpan`. |
| RD-3883 | `acoes-cadastro.ts:27,31-36` × `acoes-cadastro.ts:49` × `ui.tsx:317` | código | baixa | No mesmo arquivo, o botão secundário de 42 px sai de duas formas: escrito à mão em `classesDoBotaoAcoes('rodape')` (`h-[42px] rounded-xl … border border-field … text-ink`) e derivado de `classesDoBotao('secondary')` em `classesDaAcaoEscrita('rodape')`. A constante `FOCO` copia o anel de foco que já está na base do `classesDoBotao`. | Exportar de `ui.tsx` o anel de foco (`FOCO_VISIVEL`) e a base do secundário, e montar as duas funções a partir delas. Sai o `FOCO` local. |
| RD-3884 | `cadastro.tsx:63` × `rodape-fixo.ts:22` | texto · código | baixa | O texto "Ações da página" aparece 2 vezes: como literal no `MenuAcoes` do `RodapeCadastro` e na constante `ROTULO_RODAPE` da região. Por isso o leitor de tela ouve o mesmo nome na região e no botão logo dentro dela. | Antes: `rotulo="Ações da página"`. Depois: `rotulo={ROTULO_ACOES}` (o botão diz "Ações" e a região continua "Ações da página"). |
| RD-3885 | `docs/design/componentes.md:429`, `:433`, `:435` e `:450` | doc | média | A linha 427 diz que no §5.7 ficam "só as peças, as medidas e os tokens", mas o §5.7 repete regras de marca do manual §4.3. **F12** aparece 2 vezes no próprio §5.7 (433: "a ação (perigo) à esquerda e o Cancelar ao lado, como na janela (F12)"; 450: "A ordem 'ação à esquerda, Cancelar ao lado' vale para todo `Dialog` do BKO (F12)…") e mais uma no manual. **F10** está na 429: "Com 1 ação só, a ação aparece escrita no lugar do menu". **F13** está na 435: "cabeçalho Azul noite (X com borda `#C9CED5`)". A fonte da verdade é o manual da marca, §4.3. | 429: "…Item de 44 px a 390 px. `formaDoMenu` aplica o F10." 433: "…Título com a ação e o nome (…) e os botões na ordem do F12; sem corpo. O motivo…". 435: tirar "cabeçalho Azul noite (X com borda `#C9CED5`)" e deixar "abaixo de 640 px, tela cheia (cores no F13) e rodapé sempre à vista". 450: trocar a última frase por "Quem monta o `footer` de um `Dialog` segue o F12." |

## Achados que não seguram o lote (gravidade baixa, só em teste ou comentário; entram no próximo)

| ID | Onde | Tipo | Gravidade | O que se repete | Proposta |
|---|---|---|---|---|---|
| RD-3886 | `rodape-fixo.test.ts:33` · `acoes-cadastro.test.ts:23` · `janela-cadastro.test.ts:27-32` | teste | baixa | Testes que só repetem o valor da constante (`ROTULO_NOVO` igual a '+ Novo', `ROTULO_ACOES` igual a 'Ações', `TEXTOS_JANELA.*` iguais ao próprio texto). Não garantem nada além do que o código já diz. | Tirar os três casos. |
| RD-3887 | `cadastro.tsx:5` · `index.ts:42-43` | comentário | baixa | "A `JanelaCadastro` fica em `overlay.tsx`" está escrito em 4 lugares (também em `janela-cadastro.ts:3` e em `componentes.md:435`). | Manter em `janela-cadastro.ts:3` e no doc, e tirar a frase do `cadastro.tsx:5` e do `index.ts:42`. |

## Telas que o kit substitui (outros donos; não seguram o PR do kit e seguram o lote da tela)
Hoje o kit e as peças feitas à mão convivem. Cada dono troca a sua peça depois que o kit entrar no `main` (`componentes.md:450`).

| ID | Onde | Tipo | Gravidade | Dono | O que se repete | Proposta |
|---|---|---|---|---|---|---|
| RD-3888 | `modules/core/web/components/perfis/perfis-page.tsx:430-437` | layout · código | média | modulo-core | Barra fixa feita à mão (`fixed inset-x-0 bottom-0 md:left-[240px] z-30 … border-t border-line bg-surface`) com a mesma função do `RodapeFixo`. | `<RodapeFixo inicio={<span role="status" aria-live="polite" data-testid="perfil.contagem">{contagemNaoSalva(mudancas)}</span>}>` com o Salvar dentro. A sombra `shadow-[0_-2px_8px…]` sai junto (§5.7: sem sombra). |
| RD-3889 | `modules/pesquisa/web/pages/construtor-page.tsx:296-305` | layout · código | média | modulo-pesquisa | Barra `sticky bottom-0 … border-t border-line-2 bg-surface` feita à mão. | `<RodapeFixo posicao="colado" inicio={sujo ? 'Alterações não salvas' : undefined} testId="construtor.barra">`. |
| RD-3890 | `modules/treinamento/web/pages/trilha-editar-page.tsx:243-252` | layout · código | média | modulo-treinamento | Barra `sticky bottom-0 … border-t border-line bg-surface` feita à mão. | `<RodapeFixo posicao="colado" inicio={temErro ? …: undefined}>`. |
| RD-3891 | `modules/catalogo/web/pages/marcas-page.tsx:211-225` | código | média | modulo-catalogo | O `Dialog` de Inativar foi montado à mão e o título (`` `Inativar a marca ${nome}?` ``) repete o que `tituloDaConfirmacao` já faz. | `<ConfirmarExclusao acao="Inativar" objeto="a marca" nome={aInativar.nome} motivo={avisoInativar} executando={situacao.isPending} … testId="marcas.inativar" />`. |

Fora do RD:
- O `usuarios-page.tsx:812-903` usa Desativar, Reativar e "Confirmar", e o `ConfirmarExclusao` não cobre essas ações, por isso não é duplicação do kit. A troca de nome para "Inativar" (F4) é decisão de marca e fica com o designer-ux e o testes.

## Encaminhado ao `testes` (defeito, não é RD; os recados dão 403, então o gerente repassa)
1. `menu-acoes.tsx:87-101`: a única ação extra aparece escrita na linha **sem `aria-label`**. O leitor de tela ouve só "Excluir", sem o nome do registro. A `acaoPrincipal` leva "Editar <nome>" (`tabela-dados-componente.tsx:133`). Se o RD-3881 for corrigido com uma `AcaoEscrita` só, o nome entra nas duas ações.
2. `marcas-page.tsx:216-220`: o Cancelar vem antes do Inativar, ao contrário do F12 do manual §4.3. Resolve-se junto com o RD-3891.

## Pendências do corretor
- Este branch não tem o `catalogo.md` atualizado: as linhas RD-3878 a RD-3891 entram no catálogo na próxima consolidação.
- Recados aos donos e entrega ao gerente: não foram enviados, porque a API dos recados respondeu 403 nesta sessão. O gerente repassa este relatório.
- Reteste: no SHA novo do designer-ux para RD-3878 a RD-3885, e no PR de cada tela para RD-3888 a RD-3891.
