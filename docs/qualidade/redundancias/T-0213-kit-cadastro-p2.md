# T-0213 · kit do cadastro e shell do BKO: parecer 2 do corretor-redundancias

- **Data:** 30/11/2026, noite de Manaus.
- **Escopo:**
  - kit: `agente/designer-ux-t0213-kit-cadastro` @ `3e3b69345` (designer-ux), diff contra o parecer 1 (`22c186e5f`) e contra `origin/main`;
  - shell: `agente/engenheiro-apps-t0213-rodape-shell` @ `64bec69f6` (engenheiro-apps), 5 arquivos: `globals.css`, `layout.tsx`, `app-shell.tsx`, `portal/tela-empresa.tsx` e `lib/rodape-fixo-shell.test.ts`.
- **Regra da rodada (decisão do Alexandre, V2):** uma rodada só. Só o achado 🔴 segura o lote: gravidade alta, duplicidade ou rótulo errado que o usuário vê, ou defeito que quebra o lote. Os 🟡 e 🟢 vão para um lote no fim e não seguram.
- **Numeração:** RD-3901 a RD-3904. A T-0217 usou até o RD-3900 e a T-0218 reservou do RD-3950 ao RD-3969.

## Veredito
- **Kit `3e3b69345`: LIBERADO.** Os 10 achados do parecer 1 (RD-3878 a RD-3887) estão corrigidos. Os 2 achados novos do kit (RD-3901 e RD-3903) são 🟢 e não seguram.
- **Shell `64bec69f6`: LIBERADO.** Os 2 achados novos do shell (RD-3902 🟡 e RD-3904 🟢) não seguram. A troca da barra de abas feita à mão em `tela-empresa.tsx` pelo `Abas`/`PainelAba` do kit tira uma duplicação (MC-2105) e não traz nenhuma nova.
- **RD-3888 a RD-3891** continuam abertos. São das telas de cada dono: não seguram o kit nem o shell e seguram o lote de cada tela.

## Reteste do parecer 1 (kit)

| ID | Status | Evidência em `3e3b69345` |
|---|---|---|
| RD-3878 | corrigido | `janela-cadastro.ts` exporta `CAMPO_HABILITADO`. O `CAMPOS_DO_FOCO_INICIAL` do `Dialog` passa a ser `${CAMPO_HABILITADO}, button:not([disabled])`. No `Drawer`, o seletor escrito à mão deu lugar a `focoInicialDaJanela(caixa)`, e o `[data-fechar]` vem do `CabecalhoDoDialog`. |
| RD-3879 | corrigido | `useAvisoObrigatorio` devolve `props`, e o `Drawer` e a `JanelaCadastro` fazem `{...obrigatorio.props}`. |
| RD-3880 | corrigido | Peça nova `ConfirmarPerigo` em `overlay.tsx`, usada pelo `ConfirmarExclusao` e pelo "Descartar as alterações?". O `children` do `Dialog` ficou opcional e o `{null}` saiu. |
| RD-3881 | corrigido | `AcaoEscrita` em `menu-acoes.tsx`, usada pela coluna principal e pelo ramo `escrita`. Com ela fecha também o defeito encaminhado ao `testes` no parecer 1: a ação extra escrita agora tem `aria-label` "Excluir <nome>". |
| RD-3882 | corrigido | Um `th` só, com `(temAcoes \|\| colunasDeAcao > 0)`. Os ramos se excluem (`temAcoes = !cadastro && …`), então o número de colunas continua certo. |
| RD-3883 | corrigido | `FOCO_VISIVEL`, `CONTORNO_SECUNDARIO` e `TAMANHO_BOTAO_MD` são exportados de `ui.tsx`, e o `FOCO` local saiu. Ficou uma duplicação nova, no RD-3901. |
| RD-3884 | corrigido | O `RodapeCadastro` passa `rotulo={ROTULO_ACOES}`: a região se chama "Ações da página" e o botão, "Ações". |
| RD-3885 | corrigido | As linhas 429, 433, 435 e 450 do `componentes.md` §5.7 citam o F10, o F12 e o F13 sem repetir a regra do manual. |
| RD-3886 | corrigido | Saíram os 3 testes que só repetiam o valor da constante (`ROTULO_ACOES`, `ROTULO_NOVO` e `TEXTOS_JANELA`). |
| RD-3887 | corrigido | A frase saiu do `cadastro.tsx:5` e do `index.ts:42-43`. |
| RD-3888 a RD-3891 | aberto (outros donos) | Nada mudou nas telas. A barra feita à mão continua em `perfis-page.tsx:430`. Seguram o lote de cada tela, não o deste kit. |

## Achados novos

| ID | Onde | Tipo | Gravidade | Segura o lote? | Dono | O que se repete | Proposta |
|---|---|---|---|---|---|---|---|
| RD-3901 | `packages/ui/src/web/ui.tsx:316` × `cores.ts:15` · `abas.tsx:166` · `permissoes.tsx:121` | código | baixa 🟢 | não (lote do fim) | designer-ux | O `FOCO_VISIVEL` novo tem o mesmo valor que o `CLASSES_DESTAQUE.foco`, que já existia e que o próprio `ui.tsx` usa nas linhas 59 e 173. São duas constantes para o mesmo anel de foco. O anel continua escrito à mão em `abas.tsx:166` e em `permissoes.tsx:121`. | `export const FOCO_VISIVEL = CLASSES_DESTAQUE.foco;`, ou tirar o `FOCO_VISIVEL` e usar o `CLASSES_DESTAQUE.foco`. Trocar os 2 literais pela constante que ficar. |
| RD-3902 | `apps/web/app/globals.css:110-111,116` × `packages/ui/src/web/rodape-fixo.ts:13,16,31,35` · `lib/rodape-fixo-shell.test.ts:30-34` | código · teste | média 🟡 | não (lote do fim) | engenheiro-apps (com o designer-ux) | As medidas do rodapé estão em 2 fontes. No shell, `--rodape-fixo-altura` (57/55 + respiro) e `--rodape-fixo-reserva` (+16). No kit, `ALTURA_RODAPE_FIXO` 69/67, `RESPIRO_ACIMA_DO_RODAPE` 16 e os literais `h-[85px] md:h-[83px]` e `bottom-[85px] md:bottom-[83px]`. **Nenhum arquivo consome as duas variáveis do CSS:** só o teste lê, e ele guarda os números à mão. | Pergunta do gerente: pode ficar aberto até o kit estar no `main`, porque não segura. No lote do fim, a fonte passa a ser **uma só**, a do CSS, que já soma a área segura. O kit usa `h-(--rodape-fixo-reserva)` e `bottom-(--rodape-fixo-reserva)`, e saem os literais 85/83 e o `ALTURA_RODAPE_FIXO`. Se o kit não for consumir as variáveis, elas saem do `globals.css` e o primeiro caso do teste sai junto. |
| RD-3903 | `packages/ui/src/web/rodape-fixo.ts:26` × `apps/web/components/app-shell.tsx:534-537` · `globals.css:105-106` | código · comentário | baixa 🟢 | não (lote do fim) | designer-ux | O kit escreve a largura do menu à mão (`md:left-[240px]`), e o shell agora a expõe em `--menu-lateral-largura`. Os comentários do shell já dizem que o rodapé começa onde o menu acaba por essa variável, mas isso só passa a valer quando o kit usar a variável. | `md:left-(--menu-lateral-largura)` no `classesDoRodapeFixo('fixo')`. Assim os comentários do shell passam a valer, e fora do shell (portal) o rodapé fica com 0. |
| RD-3904 | `apps/web/app/globals.css:107` | comentário | baixa 🟢 | não (lote do fim) | engenheiro-apps | `/* rodapé fixo */` repete o título do bloco de comentário da linha 102 ("rodapé fixo da página"). Ele existe só como âncora do regex do teste (`rodape-fixo-shell.test.ts:27`). | O teste ancora em `:root\s*\{\s*--menu-lateral-largura` e a linha 107 sai. |

Pontos que estão certos e não são achados:
- `tela-empresa.tsx` usa o `Abas` e o `PainelAba` do kit. Saíram a barra feita à mão (`role="tablist"`, `-mb-px border-b-2`) e o `cx`, e os `data-testid` das abas continuam.
- `app-shell.tsx`: o menu usa `w-(--menu-lateral-largura)`, que é uma só fonte para a largura. O `has-[footer.fixed]:pb-0` tira o respiro duplo do fim da página.
- `layout.tsx`: o `interactiveWidget` não repete nada.

## Encaminhado ao `testes` (defeito, não é RD; os recados dão 403 e o gerente repassa)
1. `rodape-fixo.ts:31,35`: a reserva e a pilha de avisos usam 85/83 px fixos, mas o rodapé soma a área segura do aparelho (`pb-[max(0.75rem,env(safe-area-inset-bottom))]`). Em aparelho com área segura de baixo maior que 12 px, a última linha da lista e o aviso de salvo ficam parcialmente atrás do rodapé. A `--rodape-fixo-reserva` do shell já faz a conta certa, e a correção sai junto com o RD-3902.

## Pendências do corretor
- O `catalogo.md` não foi atualizado neste branch. As linhas RD-3878 a RD-3887 (corrigido) e RD-3901 a RD-3904 (aberto) entram na próxima consolidação.
- Recados aos donos e entrega ao gerente: não foram enviados (a API responde 403). O gerente repassa este relatório.
- Reteste no lote do fim: RD-3901 a RD-3904. Os RD-3888 a RD-3891 são retestados no PR de cada tela.
