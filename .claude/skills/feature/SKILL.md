---
name: feature
description: Gerente de projetos conduz uma funcionalidade de ponta a ponta com o time (tarefa, desenho, banco, módulos, testes, revisão, fechamento).
argument-hint: <RF-... ou descrição da funcionalidade>
disable-model-invocation: true
---

Conduza a funcionalidade: **$ARGUMENTS**

1. O orquestrador encaminha ao gerente do projeto o objetivo, os limites e as decisões do Alexandre. O gerente registra a tarefa em `.coord/tarefas/T-nnnn.md` e atualiza `.coord/quadro.md`. Apresente objetivo, critérios, módulos e agentes. Quando o escopo ainda exigir aprovação, aguarde a decisão antes de implementar.
2. `engenheiro-software`: desenho técnico e contratos (`docs/desenho/T-nnnn.md`, `.coord/contratos/`).
3. `banco-dados`: schema e migração dos módulos afetados.
4. O gerente delega as frentes aos donos de cada módulo. Paralelize caminhos independentes e reserve os dependentes para a ordem técnica. Respeite as vagas disponíveis e o limite aplicável ao lote. Inclua no briefing o mapa do Graphify e a exigência de consultar o mapa antes de explorar o código, inclusive para subagentes.
5. `testes`: matriz de cenários e relatório critério → teste → resultado.
6. Registre pareceres de Engenharia, Testes, Corretor de Redundâncias, UX e Marca na revisão da etapa. Para etapas sem superfície visual, UX e Marca registram a avaliação de aplicabilidade. Havendo 🔴, devolva ao dono via recado e revalide a revisão atualizada.
7. `node scripts/coord.mjs pendencias` e `node scripts/coord.mjs verificar` sem pendências/violações.
8. Aplique a skill `entrega` para PR e merge comuns automáticos após as verificações. Quando a tarefa exigir simulação, colha a aprovação da prévia antes do PR. Feche o quadro com o que entrou, o roteiro de teste, as premissas e as pendências.

Agrupe as decisões que dependem do Alexandre em um único bloco curto, com a recomendação pronta para copiar e colar. Publique o recado e registre os IDs e as revisões no quadro e no diário para a troca de conta entre Codex e Claude. Indique o próximo marco e sua previsão em Manaus. Quando a previsão estiver indefinida, indique a dependência que precisa ser resolvida.
