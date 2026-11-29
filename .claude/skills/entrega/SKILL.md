---
name: entrega
description: Fecha a sprint do Macuxi FDV — qualidade, revisão, recados pendentes, quadro, status e roteiro de demonstração.
disable-model-invocation: true
---

1. Rode `pnpm lint`, `pnpm typecheck`, `pnpm test`. Falhou → pare e mostre o erro e o agente dono.
2. `node scripts/coord.mjs pendencias`: nenhuma pendência aberta de tarefas da sprint (ou justificativa).
3. Donos: em branch de agente (`agente/T-nnnn-<agente>`) ou com trailer `Agente:`, rode `node scripts/coord.mjs verificar <agente> --base origin/main` (sem o agente, ele é inferido do branch/trailer) — saída 0 = OK, 1 = violação, 2 = erro de uso. Sem agente definido (sprint inteira na árvore compartilhada), rode `node scripts/coord.mjs verificar --por-dono`: alterações agrupadas por dono, sem caminhos `sem-dono` ou `congelado`. Violação → pare e mostre o arquivo e o dono.
4. O gerente reúne os pareceres de Engenharia, Testes, Corretor de Redundâncias, UX e Marca para a revisão entregue. UX e Marca registram a aplicabilidade quando a etapa não altera superfície visual. Revise de novo quando o SHA ou o diff mudar de forma relevante.
5. Confira os critérios de pronto da sprint em `docs/produto/05-roadmap.md`.
6. Atualize `.coord/quadro.md`, `docs/backlog.md` e `docs/status/AAAA-MM-DD.md` (o que entrou, testes por pacote, pendências e riscos). Informe o próximo marco e a previsão em Manaus ou a dependência que impede estimar.
7. Envie recado `entrega` para `alexandre` com um roteiro de demonstração de 5 a 8 passos.

**1 push por PR** e testes de banco na sessão antes do push: doc 07, seção 3, e `CLAUDE.md` (R-20261115-215000-alexandre).

**Antes do push** (R-20261115-213600-alexandre; caso `bc26a241`, 15/11 22h30: o #386 e o #385 quebraram dependentes): `bash tests/scripts/rodar-antes-do-push.sh` (afetados e dependentes, banco e `tests/`; cole o bloco no PR). Uso: `docs/testes/antes-do-push.md`.

## PR, merge e publicação

- **PR e merge comuns automáticos** (Alexandre, `R-20261128-210033-gerente-projetos`): abra o PR depois dos testes e das revisões aplicáveis, das simulações exigidas aprovadas e das dependências satisfeitas. Com CI verde no PR e no `main`, confira os pareceres no SHA que será integrado e faça o merge com o rito do doc 07.
- **Governança** segue os guardas técnicos, o PR próprio e a autorização por número e SHA exigida pelo doc 07.
- **Deploy e ativação** seguem os fluxos e aprovações próprios da versão.

Responda com um resumo de até 15 linhas.
