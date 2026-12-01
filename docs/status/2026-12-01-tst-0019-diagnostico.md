# TST-0019 — app Campo: aviso de versão some, Início pela metade e Sincronizar girando (diagnóstico só de leitura)

Pedido do dono do produto (01/12/2026), literal: "Apareceu a mensagem da versão desatualizada, mas depois sumiu sozinho e veio pra essa. Verifique".
No ar: site v1.0.47, app 1.0.46. Sintomas: aviso some sozinho; Início com metas vazias e carregando por cima; Produtividade toda "—"; Sincronizar girando sem parar ("Últ. sincronização 18:58" do dia anterior).

Diagnóstico feito só por leitura do `main` (gerente-projetos, sem rodar o app). **Hipótese principal a confirmar pelo dono do código.**

## 1. Quem fecha o aviso de versão e se a versão obrigatória bloqueia
- `apps/mobile/src/state/plataforma.tsx` (~l. 1134–1190) e `apps/mobile/src/lib/versao-app.ts` (`deveAvisarVersao`, `telaDeBloqueioNaEntrada`, l. ~213–227); servidor `apps/api/src/app-versao.ts` (ADR 0070, RN-CORE-80).
- Nas primeiras 24 h depois de publicar, a situação é `aviso` (folha/sininho "Versão X disponível", **não bloqueia** e pode sumir). Depois das 24 h, a API responde **426 `APP_DESATUALIZADO`** em toda rota fora de `ROTAS_LIBERADAS_APP_DESATUALIZADO`.
- O 426 recebido **no meio do uso** (pull, push, consulta do Início) **só marca** `appBloqueadoRef` (l. ~446–470); a **tela de bloqueio só aparece na próxima "entrada"** (abrir o app, voltar ao primeiro plano, login) — `telaDeBloqueioNaEntrada` devolve `mostrando` quando `entrada` é falso.
- Provável sequência: o aviso apareceu na entrada (situação `aviso` pelo relógio local/versão guardada); a seguir a API já devolvia 426 (mais de 24 h desde a publicação da 1.0.47 ou relógio do aparelho diferente), o app marcou "bloqueado" mas **ficou na tela que estava** (Início) — o aviso sumiu e a tela de bloqueio não veio.

## 2. A sincronização roda antes da checagem de versão?
- Na abertura, a versão guardada é lida **antes** do motor (l. ~653), mas a consulta à API (`consultarVersao`) e o `avisarVersao` correm em paralelo com a sincronização de abertura (`sincronizarAoAbrirRef`, l. ~614). Se o 426 chega no pull, `executarSync` (l. 709) já está em curso: o `appBloqueadoRef` só vale para o **próximo** pedido.

## 3. Por que a sincronização não tem tempo limite nem mensagem de erro
- Cada requisição tem tempo limite (12 s, `apps/mobile/src/services/api.ts` l. ~119), mas `executarSync`/`rodarSync` **não têm teto da passada inteira** e o estado `sincronizando` só cai no `finally` da promessa. Com 426 marcado e a passada em curso (ou esperando a trava `travaSync`), o indicador pode ficar girando; não há mensagem de erro para 426 na tela do Início (o erro vai só ao Diagnóstico do Perfil, T-0059, l. ~214).
- A confirmar: se `rodarSync` trata o 426 do pull como erro (sai) ou como "tentar de novo" (laço), e se a `travaSync` fica presa quando a tarefa em segundo plano também recebeu 426.

## 4. Estado vazio das metas e da produtividade
- Metas e Produtividade do Início dependem de dados puxados/consultados; com 426 eles não chegam, e a tela mostra "—" e o carregando por cima, sem dizer o motivo. Falta um estado "app desatualizado" (ou a própria tela de bloqueio) quando o 426 já foi marcado.

## Correção proposta (para os donos)
1. **engenheiro-apps** (`plataforma.tsx`, `versao-app.ts`): ao receber 426 no meio do uso **sem formulário aberto**, mostrar a tela de bloqueio na hora (ou um aviso fixo "Atualize o app" com o botão), em vez de esperar a próxima entrada; encerrar a passada de sincronização em curso com erro claro; teto de tempo para a passada inteira (ex.: 90 s) com mensagem no indicador.
2. **modulo-core** (Início, metas e produtividade): estado de erro/desatualizado no lugar do "—" com carregando eterno.
3. **testes**: cenário com servidor em 426 no meio da sincronização (Campo, 390): o indicador para, a tela de bloqueio aparece, nenhum carregando eterno.
4. **Conferir no servidor** (engenheiro-software): data da publicação da 1.0.47 × as 24 h e o relógio usado; se o 426 veio antes das 24 h, é defeito de servidor.

Estado: diagnóstico registrado; nenhuma correção feita. Quem continua: confirmar a hipótese com o log do aparelho (Diagnóstico do Perfil, última falha da sincronização) e seguir a correção acima.
