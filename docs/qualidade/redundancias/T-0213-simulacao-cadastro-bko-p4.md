# T-0213: parecer 4 do corretor-redundancias sobre a simulação do cadastro do BKO (janela)

- **Data:** 30/11/2026, horário de Manaus.
- **Escopo:** reauditoria de `docs/design/simulacoes/cadastro-bko/` no commit 34f919706 (rodada 4, branch `agente/designer-ux-t0213-simulacao-cadastro-bko`): README.md (decisões 9 a 12, tabela de telas, kit com a `JanelaCadastro`), `gerar.mjs`, as folhas `folha-*.png`, as capturas `*-janela-1366|390.png`, `transportadoras-janela-obrigatorio-*`, `transportadoras-salva-*`, `transportadoras-janela-foco-*`, `transportadoras-inativar-*`, `catalogo-janela-aba-laranja-1366.png`; `docs/design/componentes.md` §5.7; manual da marca §4.2 (branch `agente/design-de-marca-t0213-padrao-cadastro`, 08c8fb8dc); `packages/ui/src/web/overlay.tsx` (`Dialog`, `Drawer`, `CabecalhoDoDialog`, `classesDoDialog`).
- **Pareceres anteriores:** p1 a p3 (RD-3970 a RD-3985, todos corrigidos), no branch `agente/corretor-redundancias-t0213-parecer-cadastro`.
- **Veredito:** **4 achados em aberto** (3 média, 1 baixa), todos do designer-ux. Não libera.

## Achados novos

| ID | Onde | Tipo | O que se repete | Impacto | Severidade | Proposta (antes → depois) | Dono |
|---|---|---|---|---|---|---|---|
| RD-3986 | README.md:7, :8, :62 e :70–73 × `componentes.md` §5.7 (bullet `JanelaCadastro`) | doc | A técnica da janela está escrita duas vezes: foco (abre no primeiro campo, Tab preso, Esc e X como o Cancelar, volta ao "Editar"/"+ Novo", anel Azul noite/Sol claro), aviso ao salvar (§5.6 no rodapé, linha acima a 390 px, `ToastProvider` acima do `RodapeFixo`), `data-salvar` "porque o `Drawer` acha o Salvar pelo último botão", "Descartar as alterações?", hooks reaproveitados, sombra e véu. As duas cópias já divergem: README:70 "sombra só na janela **e no diálogo pequeno**" × §5.7 "sombra **só na janela**"; README:62 "o véu e a sombra são os do `Dialog`" × README:70 "uma só, `0 16px 40px` grafite a 28%" (o `Dialog` usa `shadow-xl` do Tailwind, que são duas camadas pretas) | manutenção; quem implementa não sabe qual vale | média | §5.7 fica como fonte única da técnica (com a sombra decidida numa frase só). No README: linha 7 → "Aviso ao salvar: `transportadoras-janela-obrigatorio-*` (faltou campo) e `transportadoras-salva-*` (salvou)."; linha 8 → "Foco preso, X e Esc: `transportadoras-janela-foco-*` (anel no X depois de um Tab no Cancelar)."; linha 62, coluna "O que faz" → "janela 640 ou 960 px; tela cheia abaixo de 640 px. Técnica: `componentes.md` §5.7. Referência do ERP: ≈ 13 h a peça e ≈ 7 h para o FDV inteiro"; "Pontos de marca": manter só os valores que a design-de-marca valida (sombra, véu, cores e contrastes a 390 px, Salvar/Cancelar), sem repetir a frase de uso que está na §5.7, e com a mesma regra de sombra da §5.7 | designer-ux |
| RD-3987 | README.md:62 (linha `JanelaCadastro`) e §5.7 × `packages/ui/src/web/overlay.tsx` | código (plano do kit) | A janela proposta tem cabeçalho (título, linha de identificação 13 px, X de 40 px) e larguras próprias. O kit já tem: `CabecalhoDoDialog` (`overlay.tsx:121`, título + linha de identificação 13 px `ink-2`), o mesmo cabeçalho com X escrito à mão no `Drawer` (`overlay.tsx:316–326`) e a tabela de larguras `LarguraDoDialog`/`classesDoDialog` (`:104–118`, 460 a 880 px). A lista "reaproveita" cita só os hooks e as `Abas`; o cabeçalho e a largura viriam numa 3.ª cópia | manutenção (3 cabeçalhos de popup no kit) | média | Acrescentar à lista "reaproveita" (README:62 e §5.7): "`CabecalhoDoDialog` com o X opcional (o `Drawer` passa a usar o mesmo) e as larguras 640 e 960 como novas entradas de `LarguraDoDialog`/`classesDoDialog`". Anotar que `useEscape`, `useCorpoRola` e `useAvisoObrigatorio` não são exportados: a `JanelaCadastro` fica em `overlay.tsx` (sem copiar os hooks) | designer-ux |
| RD-3988 | Trade, lista × janela (`folha-trade.png`, `trade-depois-*`, `trade-janela-*`; `gerar.mjs:420` e `:485`) | indicador | "Checklist de Natal": a lista diz Etapas 6 e **Obrigatórias 6**; a janela do mesmo checklist mostra "Etapas (6)" com **3** marcadas como Obrigatória (`etapas()` marca as 3 primeiras). O mesmo fato com dois números | leitura; o número da lista não bate com o registro aberto | média | `gerar.mjs:420`: `'6', '6'` → `'6', '3'` (ou marcar as 6 etapas na janela); refazer as capturas do Trade | designer-ux |
| RD-3989 | README.md:88 (decisão 7, opção C) × README.md:6 | doc | A opção C cita `catalogo-form-aba-laranja-1366.png` "na gaveta"; o arquivo saiu nesta rodada e a linha 6 já aponta `catalogo-janela-aba-laranja-1366.png`. Mesmo print com dois nomes, um deles morto, e "gaveta" que não existe mais | leitura da decisão pelo dono do produto | baixa | "C) laranja só no formulário de cadastro (`catalogo-janela-aba-laranja-1366.png` mostra o laranja na janela e o Azul noite atrás, que é a C)" | designer-ux |

## Conferido e mantido (não é achado)
- **Repetição entre lista e cabeçalho da janela:** Transportadoras, Clientes, Plano de RV, Trilhas, Trade, De-para, Filiais e Marcas têm só o título ("Editar …"/"Novo …"). Catálogo e Tabelas de preço ("100231 · Arroz Tipo 1 Serra Verde 5 kg") e Usuários ("CL07") trazem a identificação que não está em nenhum campo do formulário e que a janela cobre na lista: manter.
- **Carteira, "Carteira de Carlos Lima"** (`manter?`): a 1366 px o filtro "Carlos Lima" aparece atrás do véu, mas a 390 px a janela é tela cheia e esconde o filtro; diz a quem o cliente vai ser vinculado. Manter, como identificação.
- **"Editar" na mesma posição:** conferido nas 13 folhas a 1366 e 390 px; a janela não mexe na coluna.
- **Selo só na exceção:** sem mudança desde o p3 ("Inativa", "Agendada", "Encerrada", "Sem coordenada").
- **Aviso ao salvar:** "Informe o CNPJ" no campo + o aviso da §5.6 no rodapé é a regra do dono (R-20261124-092046, texto literal); salvo, só "Transportadora salva", sem cobrir o "+ Novo".
- **Inativar:** título com a ação e o nome, sem corpo; botões Inativar e Cancelar (RD-3981 segue corrigido).
- **Decisões 9 a 12:** cada uma pergunta uma coisa só, sem repetir as decisões 1 a 8 nem o texto acima da tabela (a decisão 9 remete ao parágrafo "Questionários fica sem janela" em vez de repetir).
- **Manual §4.2 × §5.7:** a §5.7 remete ao §4.2 para a regra e repete só a medida (640/960, tela cheia abaixo de 640), que é o papel dela.

## Defeito funcional
Nenhum novo. A divergência da sombra (README × §5.7 × `shadow-xl` do `Dialog`) entra no RD-3986, porque some quando houver uma fonte só; se o kit mantiver o `shadow-xl`, o `testes` confere o valor depois do sim.

## Para o gerente aplicar no `catalogo.md` (branch `agente/corretor-redundancias-t0213-parecer-cadastro`)
Abrir:

```
| RD-3986 | Docs › README da simulação T-0213 (linhas 7, 8, 62, 70–73) repete a técnica da `JanelaCadastro` da `componentes.md` §5.7 e já diverge (sombra "só na janela e no diálogo pequeno" × "só na janela"; "a do `Dialog`" × "0 16px 40px grafite 28%") → §5.7 fonte única, README só aponta arquivos e horas | doc | média | designer-ux | aberto | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3987 | Kit › `JanelaCadastro` (README:62, §5.7): cabeçalho e larguras próprios × `CabecalhoDoDialog`, cabeçalho com X do `Drawer` e `LarguraDoDialog`/`classesDoDialog` em `overlay.tsx` → reaproveitar (X opcional no `CabecalhoDoDialog`, 640 e 960 em `LarguraDoDialog`) | código | média | designer-ux | aberto | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3988 | BKO › simulação T-0213, Trade: "Checklist de Natal" com Obrigatórias 6 na lista × 3 marcadas na janela → `gerar.mjs:420` '6','3' | indicador | média | designer-ux | aberto | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) | na resposta ao gerente-projetos (HTTP 403) |
| RD-3989 | Docs › README da simulação T-0213, decisão 7 C: cita `catalogo-form-aba-laranja-1366.png` "na gaveta" (arquivo apagado; linha 6 já cita `catalogo-janela-aba-laranja-1366.png`) → nome novo e "na janela" | doc | baixa | designer-ux | aberto | [T-0213-simulacao-cadastro-bko-p4](T-0213-simulacao-cadastro-bko-p4.md) | na resposta ao gerente-projetos (HTTP 403) |
```

Fechar: nenhum (RD-3970 a RD-3985 já fechados no p3).

## Recados
Não gravados (a API de recados devolve 403 nesta sessão). A entrega segue na resposta ao gerente-projetos, que repassa ao designer-ux.
