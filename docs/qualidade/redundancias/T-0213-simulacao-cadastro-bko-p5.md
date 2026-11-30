# T-0213: parecer 5 do corretor-redundancias sobre a simulação do cadastro do BKO (janela)

- **Data:** 30/11/2026, horário de Manaus.
- **Escopo:** reteste da rodada 5 (commit b1c2353c6, branch `agente/designer-ux-t0213-simulacao-cadastro-bko`): `docs/design/simulacoes/cadastro-bko/` (README.md, base.css, gerar.mjs, `folha-trade.png`, `catalogo-janela-aba-laranja-1366.png`) e `docs/design/componentes.md` §5.7, conferidos com `packages/ui/src/web/overlay.tsx` (último commit 1d579ff64).
- **Parecer anterior:** p4 (RD-3780 a RD-3783), no branch `agente/corretor-redundancias-t0213-parecer-cadastro`.
- **Veredito:** **liberado**. Os 4 achados do p4 estão corrigidos e a correção não criou achado novo de redundância. Nenhum achado em aberto, de qualquer gravidade.

## Reteste do p4

| ID | Status | Evidência |
|---|---|---|
| RD-3780 | corrigido | README:7 e :8 só apontam os arquivos ("(faltou campo)", "(salvou)", "(anel no X depois de um Tab no Cancelar)"); README:62 → "janela 640 ou 960 px; tela cheia abaixo de 640 px. Técnica: `componentes.md` §5.7"; README:71 não traz mais valor de sombra ("o valor está só na `componentes.md` §5.7"). A sombra agora é uma só regra: §5.7 "sombra e véu os do `Dialog`, iguais na janela e no diálogo pequeno: `shadow-xl` (`0 20px 25px -5px` e `0 8px 10px -6px`, preto a 10%)", igual a `classesDoDialog` (`overlay.tsx:117`, `shadow-xl`) e ao `base.css` (`.dialogo` e `.janela` com o mesmo valor). Véu grafite a 45% = `bg-ink/45` do `Dialog` (`overlay.tsx:178`). |
| RD-3781 | corrigido | §5.7 e README:63 reaproveitam `CabecalhoDoDialog` (`overlay.tsx:121`, título + linha de identificação 13 px `ink-2`) com o X como opção, o `Drawer` passa a usar o mesmo cabeçalho (hoje escrito à mão em `overlay.tsx:316–326`, X de 40 px), e 640/960 entram em `LarguraDoDialog`/`MAX_LARGURA`/`classesDoDialog` (`:104–118`, hoje 460 a 880 px, sem 640 nem 960). A nota de que `useEscape` (`:44`), `useCorpoRola` (`:81`) e `useAvisoObrigatorio` (`:209`) não são exportados bate com o código (`focoInicialDoDialog` é exportado, `:35`). Horas coerentes: 9,2 → 6,9 + 1,5; total 39,2 → 38,4. |
| RD-3782 | corrigido | `gerar.mjs:420` '6','3'; `folha-trade.png`: "Checklist de Natal" com Etapas 6 e Obrigatórias 3 na lista (1366 antes e depois) e "Etapas (6)" com 3 marcadas como Obrigatória na janela (1366 e 390). |
| RD-3783 | corrigido | README:88 cita `catalogo-janela-aba-laranja-1366.png` "na janela"; `catalogo-form-*` não existe mais na pasta e nenhum doc o cita. |

## Conferido e mantido (não é achado)
- **README:63 × §5.7 (X opcional, larguras 640/960):** a linha da tabela de horas diz o que a peça faz, como as demais linhas; é a proposta do p4. Manter.
- **README:71–72 (pontos de marca):** só aponta a §5.7 para a sombra e o véu e traz os valores que a design-de-marca valida (cores e contrastes a 390 px, borda do X `#C9CED5`). Manter.
- **README:54 "gaveta":** fala do `Drawer` que continua no kit fora do cadastro; não é o print da decisão 7. Manter.

## Para o `testes` (defeito funcional, não catalogado)
Recado não gravado (API de recados com 403); o gerente repassa:
1. **README:88 (decisão 7, opção C):** diz que `catalogo-janela-aba-laranja-1366.png` mostra "o Azul noite atrás", mas a janela cobre as abas da página (Produtos, Sinônimos, Buscas sem resultado); no print só aparece o laranja da aba "Ficha". A evidência da opção C não mostra o que o texto afirma.
2. **§5.7 "aviso de salvo não tem sombra (o aviso usa borda)" × kit:** o `ToastProvider` usa `shadow-lg` (`overlay.tsx:369`) e a peça "Aviso ao salvar acima do `RodapeFixo`" (README:64) não prevê tirar a sombra.
3. **Margem do cabeçalho:** a janela simulada usa 24 px nas laterais (`base.css`, `.janela .topo`) e o `CabecalhoDoDialog` que ela vai reaproveitar usa `px-5` (20 px). Valor a acertar antes do código.

## Para o gerente aplicar no `catalogo.md` (branch `agente/corretor-redundancias-t0213-parecer-cadastro`)
Fechar (trocar `aberto` por `corrigido` e acrescentar o reteste):

```
| RD-3780 | ... | doc | média | designer-ux | corrigido | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) · reteste [p5](T-0213-simulacao-cadastro-bko-p5.md) (b1c2353c6) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3781 | ... | código | média | designer-ux | corrigido | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) · reteste [p5](T-0213-simulacao-cadastro-bko-p5.md) (b1c2353c6) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3782 | ... | indicador | média | designer-ux | corrigido | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) · reteste [p5](T-0213-simulacao-cadastro-bko-p5.md) (b1c2353c6) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3783 | ... | doc | baixa | designer-ux | corrigido | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) · reteste [p5](T-0213-simulacao-cadastro-bko-p5.md) (b1c2353c6) | na resposta ao gerente-projetos (HTTP 403) |
```

Abrir: nenhum.
