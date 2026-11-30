# Parecer de marca — "Visualizar log" no portal config. e no monitor do BKO (T-0215, v1.0.45)

- Data: 30/11/2026 (Manaus)
- Escopo:
  - `nuvem/T-0215-modulo-integracao-log` @ `081f17e6f`: `historico-dialog.tsx` (diálogo "Log — ‹Entidade›", colunas novas "Com erro" e larguras), `log-da-entidade.tsx` (novo, monta o diálogo e a gaveta no portal), `entidades-panel.tsx`, `monitor-painel.tsx` e `use-reprocesso.ts`.
  - `nuvem/T-0215-engenheiro-apps-portal-log-r2` @ `8b3bc46f7`: `apps/web/components/portal/aba-dados.tsx` ("Visualizar log" no "⋯" da entidade) e os prints `apps/web/docs/prints/t0215-visualizar-log/` (01-aba-dados, 02-log, 03-erros, em 1366 e 390 px).
- Evidência: os dois diffs e os seis prints reais (modo falso).

## Resultado: **liberado com ajustes** (1 achado baixo)

Nenhuma cor, fonte, raio ou componente novo. O diálogo e a gaveta são os do kit (`Dialog`, `Drawer`, `TabelaDados`, `Badge`, `Button` variante `link` e `primary`); o diff não traz hex, `style` nem classe de cor avulsa.

| Item | Conferência | Situação |
|---|---|---|
| A. Cor | selos pelo `Badge` com `tomDoLote` ("Com falha" perigo, "Concluído" sucesso, "Em dia", "Sem dados" neutro); botão principal no grafite `#1E3350` do kit; véu do diálogo e da gaveta como hoje; aviso "Nada foi aplicado…" no tom de perigo do kit | conforme |
| A. Cor com texto | todo selo tem a palavra (Com falha, Concluído, Em dia, Sem dados, Sim); nenhuma informação só por cor | conforme |
| B. Logo | cabeçalho do portal com o logo negativo sobre o grafite, sem alteração, em 1366 e 390 px | conforme |
| C. Tipografia | fonte do sistema no texto; datas e números com `tabular-nums` (`historico-dialog.tsx`, coluna Recebido e Falhou); códigos do registro na gaveta (`P1000 · catalogo_no · referencia_ausente`) em mono; título do diálogo e da gaveta no peso do kit | conforme, salvo MC-2100 |
| E. Aplicações | mesma peça no BKO e no portal (`LogDaEntidade` reaproveita `HistoricoDialog` e `LoteDrawer`); a 390 px o diálogo vira folha de baixo e a gaveta ocupa a tela, como os outros do kit; "Ver erros", "Fechar", "Reprocessar o lote" e o "⋯" são `Button` do kit, com alvo de 44 px | conforme |
| F. Voz | "Visualizar log", "Log — Produtos", "Ver erros", "Reprocessar o lote", "Fechar", "Com erro": português do Brasil, curtos, verbos de ação; mesmo rótulo no BKO e no portal | conforme |

## Achado

| ID | Onde | Tipo | Fere | Gravidade | Correção | Dono |
|---|---|---|---|---|---|---|
| MC-2100 | subtítulo do diálogo "Log — ‹Entidade›" (`modules/integracao/web/components/historico-dialog.tsx`, `subtitle={linha?.lotes[0]?.conector_id}`) e da gaveta "Lote de ‹Entidade›" (`lote-drawer.tsx:40`); prints 02-log e 03-erros | tipografia | §5.1 "o que é código (mono)": o id do Conector é código | baixa | antes: "erp" na fonte de texto → depois: o id do Conector em mono (`font-mono tabular-nums` do kit, como o código da empresa no cabeçalho), e na gaveta só o id em mono, "· recebido 30/11 às 15:17" na fonte de texto. Se o `Dialog`/`Drawer` do kit só aceitar texto no `subtitle`, passar um nó com `<code>`; sem cor nova | modulo-integracao |

Na gaveta o subtítulo já era assim antes da T-0215; entra aqui porque a mesma peça agora abre no portal e o diálogo novo repete o padrão.

## Risco de leitura (não é achado de marca)
Nos prints de 1366 px (`02-log-1366`), o cabeçalho "Com erro" sai como "Com e…" e a célula "860 de 860" como "860 de 8…". O `modulo-integracao` já ajusta as larguras (`historico-dialog.tsx`: Linhas 104 px, Com erro 72 px). Se o corte persistir no próximo print, o número de linhas aceitas fica ilegível justamente no lote que deu certo. Confiro no reteste; a 390 px as duas colunas saem (prioridade 2) e não há corte.

## Pendências
MC-2100 com o `modulo-integracao`. Reteste no print do head da T-0215, junto com o corte de 1366 px.
