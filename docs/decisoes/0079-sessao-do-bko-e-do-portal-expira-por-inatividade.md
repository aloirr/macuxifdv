# ADR 0079 — Sessão do BKO e do portal expira por inatividade (1 h sem uso; teto de 12 h e 8 h)

- **Status**: proposta.
- **Data**: 2026-11-30 (Manaus)
- **Versão**: v1.0.44 (tarefa T-0211).
- **Autor**: engenheiro-software
- **Origem**: decisão do dono do produto de 30/11/2026 ("coloque 1 hora sem uso para eles, e ai desloga"), na T-0211, e as
  decisões repassadas pelo gerente em 30/11 (texto do teto nos dois, sessões antigas sem anistia, RN-CORE-82, migração 0113).
- **Relacionadas**: ADR 0006 (sessão e refresh rotativo), ADR 0029 §4 e ADR 0031 (sessão do portal, teto de 8 h), ADR 0038
  (refresh do BKO em cookie httpOnly), ADR 0078 D6 (aviso sem prefixo), RN-CORE-01, RN-CORE-15, **RN-CORE-82** (nova, abaixo).

## Contexto

- **BKO**: o login web (`POST /v1/auth/login` com `app: 'web'`) abre uma família em `core.sessao`. O refresh é opaco
  (`<tenant_id>.<segredo>`), rotativo, vale 30 dias e viaja no cookie httpOnly (ADR 0038). O acesso (JWT de 15 min) leva `sub`,
  `tid`, `perfil`, `did` e `sv`, sem a família. O `packages/platform-sdk/src/web/api.ts` renova sozinho no 401. Resultado: o BKO
  fica aberto por até 30 dias sem uso.
- **Portal**: `plataforma.portal_sessao` já tem `criada_em`, `ultimo_uso_em` e `expira_em` (teto de 8 h, check no banco). O
  `sa_sessao_valida(p_sid)` grava `ultimo_uso_em = now()` a cada chamada, inclusive no `renovar` e nas consultas automáticas
  (`refetchInterval`). Não há corte por inatividade no servidor; o navegador só renova o token de 15 min com uso nos últimos
  10 min.
- **Apps Campo e Gestão** usam o mesmo `core.sessao`, com o refresh no corpo e sem cookie. Eles não podem mudar.

## Decisão

### D1 — Regra (domain do Core, função pura)

`modules/core/domain/sessao-inatividade.ts`:

- `estadoDaSessaoWeb({ iniciadaEm, ultimoUsoEm, agora, tetoHoras })` devolve `'viva' | 'inativa' | 'teto'`:
  - `teto` quando `agora >= iniciadaEm + tetoHoras`;
  - senão, `inativa` quando `agora - ultimoUsoEm > 60 min`;
  - senão, `viva`.
- `deveMarcarUso(ultimoUsoEm, agora)` é verdadeiro quando já passou 1 min ou mais desde a última marca.
- `expiracoesDaSessao(...)` devolve `{ expira_inatividade_em, expira_teto_em }` em ISO UTC.

As constantes ficam no SDK: `SESSAO_WEB = { inatividadeMin: 60, tetoHorasBko: 12, tetoHorasPortal: 8, marcarUsoS: 60,
avisoAntesS: 120 }`. O `SESSAO_PLATAFORMA.maximaHoras` (8) continua sendo o teto do portal.

### D2 — O que é "uso" (opt-in do cliente, decisão no servidor)

- **Conta como uso** a requisição autenticada que traz o cabeçalho `x-macuxi-uso: 1` (`CABECALHO_USO`, no SDK).
- O cliente web do SDK manda esse cabeçalho:
  - em todo método diferente de `GET`;
  - no primeiro `GET` depois de um `pointerdown` ou `keydown` do usuário.
- **Não conta**: o `refetchInterval`, o refetch por foco, o `POST /v1/auth/refresh` e o `POST /v1/plataforma/auth/renovar`
  (rotas públicas, que nunca leem `x-macuxi-uso`) e qualquer requisição sem o cabeçalho.
- Requisição sem o cabeçalho ainda é **conferida**: se a sessão estiver inativa ou no teto, ela é recusada.
- **Custo**: a conferência usa a mesma transação e a mesma leitura por chave do `autenticar`. A escrita só acontece com
  `x-macuxi-uso: 1` e `deveMarcarUso`, ou seja, no máximo 1 `update` por minuto por sessão. Por causa dessa marca de 1 min, o
  corte acontece entre 59 e 60 min depois do último uso real; os testes usam a marca gravada.

### D3 — BKO (`core.sessao`, `modules/core/api/autenticacao.ts`)

- **Banco** (migração 0113, D7): o `core.sessao` ganha `canal` (`'app' | 'web'`, padrão `'app'`), `iniciada_em` e
  `ultimo_uso_em`.
- **Login** e **"Crie sua senha"** com `app: 'web'` gravam `canal = 'web'` e `iniciada_em = ultimo_uso_em = agora`. A rotação do
  refresh copia `canal`, `iniciada_em` e `ultimo_uso_em` para a linha nova da família.
- **Acesso**: o JWT de canal `web` ganha a claim `fid` (o `familia_id`). O JWT do app continua sem `fid`.
- **`autenticar`**, quando há `fid`:
  - lê a linha viva da família (`familia_id = fid`, `usado_em is null`, `revogado_em is null`);
  - `inativa` ou `teto`: revoga a família e lança 401 (D5);
  - `viva`, com `x-macuxi-uso: 1` e `deveMarcarUso`: grava `ultimo_uso_em` em todas as linhas não revogadas da família;
  - devolve em `UsuarioAutenticado.sessao_web` (opcional, no SDK) as duas expirações, que a `apps/api` põe nos cabeçalhos da
    resposta (D4).
- **`refresh`** de canal `web` aplica a mesma conferência **sem marcar uso**. Se a sessão estiver inativa ou no teto, revoga a
  família e responde 401 com o código da D5, e não `SESSAO_INVALIDA`.
- **Logout**, o bloqueio de aparelho (RN-CORE-15) e a `sessao_versao` ficam como estão.
- **Acesso de 15 min** (revisão final, 🟡3, aceito): com `fid`, família sem linha viva = 401 `SESSAO_INVALIDA`. O logout e a
  revogação (reuso de refresh, troca de senha, corte por inatividade ou teto) derrubam também o acesso de 15 min do BKO, na
  hora. Vale só no canal `web` e usa a mesma leitura da linha viva.

### D4 — Portal (`plataforma.portal_sessao`, `modules/core/api/super-admin.ts`)

- O `sa_sessao_valida(p_sid uuid)` mantém a assinatura e passa a ser só leitura: não grava mais `ultimo_uso_em`. Ele passa a
  devolver também `criada_em` e `ultimo_uso_em`.
- A função nova `sa_marcar_uso_portal(p_sid uuid) returns timestamptz` grava `ultimo_uso_em = now()` na sessão viva e devolve o
  valor gravado.
- O `autenticarPortal` aplica a D1 com `tetoHoras = 8`:
  - `inativa`: chama `sa_revogar(p_sid)` e lança 401 (D5);
  - `viva`, com `x-macuxi-uso: 1` e `deveMarcarUso`: chama `sa_marcar_uso_portal`.
- O `renovar` usa a mesma leitura e não marca uso.
- O teto de 8 h continua no banco (`expira_em`, check `portal_sessao_teto`) e no `exp` do token, e passa a responder 401
  `SESSAO_TETO` com a `MENSAGEM_SESSAO_TETO` (D5), no lugar do `SESSAO_PLATAFORMA_INVALIDA` de hoje. Para distinguir o motivo:
  - o token do portal ganha a claim `sti` (início da sessão, `criada_em` em segundos UTC);
  - quando a assinatura confere e o `exp` já passou, o `autenticarPortal` e o `renovar` respondem `SESSAO_TETO` se
    `agora >= sti + 8 h`; senão, seguem com o `SESSAO_PLATAFORMA_INVALIDA` de hoje (token de 15 min vencido, que o navegador
    renova);
  - token sem `sti` (emitido antes da publicação) cai no `SESSAO_PLATAFORMA_INVALIDA`, como hoje; ele vence em até 15 min.
- O `sa_escolher_empresa` continua marcando uso (é ação do usuário).

### D5 — Contrato

- **Códigos** (`CODIGOS_AUTH`, em `modules/core/contracts/auth.ts`, usados também no portal):
  - `sessaoInativa: 'SESSAO_INATIVA'` (401), com `MENSAGEM_SESSAO_INATIVA = 'Sua sessão expirou por inatividade.'`;
  - `sessaoTeto: 'SESSAO_TETO'` (401, no BKO e no portal), com a constante nova
    `MENSAGEM_SESSAO_TETO = 'Sua sessão chegou ao limite de tempo. Entre novamente.'` (o mesmo texto nos dois);
  - os dois textos não têm prefixo (ADR 0078 D6);
  - corpo do 401 igual ao dos outros erros de autenticação: `{ codigo, mensagem }`.
- **Campos aditivos e opcionais**, ausentes no app:
  - `SessaoWebRespostaSchema` e `RefreshWebRespostaSchema` ganham `expira_inatividade_em` e `expira_teto_em` (ISO UTC);
  - `SessaoPortalSchema` ganha `expira_inatividade_em`; o teto já é o `sessao_expira_em`.
- **Cabeçalhos da resposta** de toda rota autenticada do BKO e do portal: `x-macuxi-expira-inatividade` e
  `x-macuxi-expira-teto`. O navegador usa o cabeçalho `Date` para acertar o relógio local com a hora do servidor. A chamada passa
  pelo `/api-proxy` na mesma origem, então não precisa de CORS.
- **"Continuar"** (conta como uso; marca sempre, sem esperar 1 min):
  - BKO: `POST /v1/auth/continuar` (rota do Core, autenticada, qualquer perfil web, com `x-macuxi-uso: 1`). Responde 200
    com `SessaoAtividadeSchema { expira_inatividade_em, expira_teto_em }`;
  - portal: `POST /v1/plataforma/auth/continuar` (token no `Authorization`, como o `renovar`). Responde `SessaoPortal` com o
    token novo.
  - Quando a sessão está no teto, as duas respostas são 401 e o aviso não oferece "Continuar".
- **Cliente** (SDK web e `apps/web`):
  - o aviso "Sua sessão vai expirar" aparece 2 min antes da menor das duas expirações; o botão "Continuar" só aparece quando a
    menor é a de inatividade;
  - 401 com `SESSAO_INATIVA` ou `SESSAO_TETO` não tenta renovar: limpa a sessão e vai ao Entrar com a mensagem do código
    (no teto, "Sua sessão chegou ao limite de tempo. Entre novamente.", sem "Continuar");
  - o portal passa a renovar o token de 15 min em segundo plano, sem depender de uso recente (o `renovar` não conta como
    uso), e o servidor decide o corte.

### D6 — Apps Campo e Gestão não mudam

- O canal vem do login: só `app: 'web'` grava `canal = 'web'`. Campo, Gestão e APK antigo (sem `app`) gravam `canal = 'app'`.
- Sem `fid` no JWT, o `autenticar` não lê nem grava nada novo. O `refresh` de `canal = 'app'` segue igual.
- O app não manda `x-macuxi-uso`; mesmo que mandasse, nada aconteceria sem `fid`.
- Teste obrigatório: família `app` com 2 h sem uso e 13 h de idade continua renovando e autenticando.

### D7 — Migração 0113 (`banco-dados`; 0110 a 0112 já estão em uso)

- `core.sessao`:
  - colunas: `canal text not null default 'app'` (check `in ('app','web')`), `iniciada_em timestamptz`, `ultimo_uso_em timestamptz`;
  - check `canal = 'app' or (iniciada_em is not null and ultimo_uso_em is not null)`;
  - legado, **sem anistia**: as linhas vivas (`revogado_em`, `usado_em` nulos, `expira_em > now()`) **sem `dispositivo_id`**
    passam a `canal = 'web'`, com `iniciada_em` = o menor `created_at` da família (o login) e `ultimo_uso_em` = o `created_at`
    da própria linha (a última rotação, que só acontece com a aba aberta). O BKO não manda aparelho; o app manda (premissa a
    confirmar pelo `testes`);
  - o índice `sessao_familia_ix`, que já existe, atende as consultas.
- `plataforma`: `create or replace` do `sa_sessao_valida(p_sid uuid)` (só leitura, com `criada_em` e `ultimo_uso_em` no
  retorno) e a função nova `sa_marcar_uso_portal(p_sid uuid)` (SECURITY DEFINER, `search_path` fixo, EXECUTE só ao
  `macuxi_portal`).
- A migração muda a lista `sa_*`, então sai no PR conjunto `alexandre/migracao-sessao-inatividade`, com `db/testes/funcoes-sa.ts`
  e `tests/integracao/banco/conformidade.test.ts` (R-20261115-171000). O número 0113 foi confirmado livre pelo gerente (0110
  fotos, 0111 T-0209 e 0112 ST/IPI estão em branches).
- **Pendência ao dono do produto**: o branch do PR conjunto é dele; o gerente não o abre. O `banco-dados` prepara a migração e
  os testes, e o dono do produto abre (ou autoriza) o PR conjunto.
- `down`: apaga as colunas e a função e volta o `sa_sessao_valida` da 0077.

### D7a — Sessões do BKO abertas antes da publicação

Elas caem pelo caminho normal, sem regra especial:

1. A migração dá a elas `iniciada_em` = login e `ultimo_uso_em` = última rotação (D7).
2. O acesso antigo (JWT de 15 min, sem `fid`) continua valendo até vencer, no máximo 15 min depois da publicação: sem `fid`,
   o `autenticar` não confere nada (D6).
3. No primeiro 401 por token vencido, o navegador chama o `refresh`. A linha é `canal = 'web'`, então o `refresh` aplica a D1:
   - login há 12 h ou mais: revoga a família e responde 401 `SESSAO_TETO` ("Sua sessão chegou ao limite de tempo. Entre
     novamente.");
   - última rotação há mais de 60 min: 401 `SESSAO_INATIVA`;
   - senão, emite o acesso novo já com `fid`, e dali em diante vale a regra completa.
4. Aba fechada com sessão antiga: cai no próximo acesso, pelo mesmo `refresh`.

No portal, os tokens antigos vencem em até 15 min (D4); o `renovar` passa a aplicar a D1 com o `criada_em` que já existe no
banco, também sem anistia.

### D8 — RN-CORE-82 (texto proposto para o doc 03)

> **RN-CORE-82 Sessão do BKO e do portal expira por inatividade** (v1.0.44, ADR 0079)
>
> A sessão do BKO e a do portal `config.` terminam depois de **60 min sem uso** ou no **teto desde o login**: 12 h no BKO e 8 h
> no portal.
>
> - **Uso** é a requisição iniciada pelo usuário: ação, navegação ou o "Continuar". A renovação automática do acesso e as
>   consultas automáticas da tela não contam.
> - **Quem decide é o servidor.** Ele guarda o início e o último uso e recusa com 401 `SESSAO_INATIVA` ("Sua sessão expirou por
>   inatividade.") ou, no teto do BKO e do portal, `SESSAO_TETO` ("Sua sessão chegou ao limite de tempo. Entre novamente.").
>   A sessão é encerrada na hora.
> - **Aviso**: 2 min antes, a tela mostra "Sua sessão vai expirar" com "Continuar", que conta como uso. No teto não há
>   "Continuar".
> - As sessões do BKO abertas antes desta regra contam o teto desde o login, sem prazo extra.
> - Os apps **Campo e Gestão não expiram por inatividade**.

> Número: RN-CORE-82, confirmado pelo gerente em 30/11 (o RN-CORE-80 é da ADR 0070 e o RN-CORE-81 da T-0200).

### D9 — Compatibilidade com a T-0141

Uma sessão de diagnóstico vai propor um desenho comum de inatividade com a sessão do ERP (T-0141). O desenho da T-0141 **não
foi achado no repositório**: no `origin/main`, a `.coord/tarefas/T-0141.md` é o "Novo pedido v3" e nenhum doc fora desta ADR
fala de inatividade. Os nomes não foram alinhados; o desenho comum confere com esta lista.

Para o desenho comum não exigir mudança incompatível, ele mantém iguais:

- **Códigos e status**: `SESSAO_INATIVA` e `SESSAO_TETO`, os dois 401, em `CODIGOS_AUTH`, com corpo `{ codigo, mensagem }`.
- **Textos**: `MENSAGEM_SESSAO_INATIVA` ("Sua sessão expirou por inatividade.") e `MENSAGEM_SESSAO_TETO` ("Sua sessão chegou ao
  limite de tempo. Entre novamente."), sem prefixo.
- **Cabeçalhos**: `x-macuxi-uso: 1` na requisição; `x-macuxi-expira-inatividade` e `x-macuxi-expira-teto` (ISO UTC) na resposta.
- **Campos**: `expira_inatividade_em` e `expira_teto_em` (ISO UTC).
- **Regra**: `estadoDaSessaoWeb` com o teto conferido antes da inatividade, a marca de uso de 1 min e o "Continuar" que conta
  como uso.

O desenho comum pode **acrescentar** (outro canal, limites próprios em `SESSAO_WEB`, outra rota de "Continuar"). Renomear ou
mudar o significado de qualquer item acima é mudança incompatível: nova versão e ADR.

## Divisão por dono e ordem de merge

| Ordem | Dono | Entrega |
|---|---|---|
| 0 | (T-0209) | Os PRs da T-0209 (ADR 0078: `modules/core/api/autenticacao.ts`, `contracts/auth.ts`, `apps/web/lib/session.ts`, entrada do BKO e do portal) entram **antes**. Quem vier depois parte do `main` já com eles. |
| 1 | banco-dados | Migração 0113 e os testes `*.db.test.ts` dela, no PR conjunto `alexandre/migracao-sessao-inatividade` (com a lista `sa_*` e a conformidade). |
| 2 | engenheiro-software | SDK: `SESSAO_WEB`, `CABECALHO_USO`, cabeçalhos de expiração, `UsuarioAutenticado.sessao_web`, `SessaoPortalSchema.expira_inatividade_em`; `web/api.ts` (manda `x-macuxi-uso`, não renova no 401 `SESSAO_INATIVA`/`SESSAO_TETO`, guarda as expirações); `apps/api` (repassa os cabeçalhos de resposta). |
| 3 | modulo-core | `domain/sessao-inatividade.ts` com testes (RN-CORE-82); `contracts/auth.ts` (códigos, `MENSAGEM_SESSAO_INATIVA`, `MENSAGEM_SESSAO_TETO`, campos, `SessaoAtividadeSchema`, rota); `api/autenticacao.ts` (canal, `fid`, conferência e marca, refresh); `api/super-admin.ts` e `super-admin-repositorio.ts` (portal, claim `sti`, `SESSAO_TETO`, `continuar`); rota `POST /v1/auth/continuar`. |
| 4 | engenheiro-apps | `apps/web`: aviso de 2 min e "Continuar" no BKO e no portal; volta ao Entrar com a mensagem; listeners de uso; renovação do portal em segundo plano. |
| 4 | designer-ux | Texto e visual do aviso ("Sua sessão vai expirar" + "Continuar") e do aviso no Entrar, sem prefixo. A marca só entra se mudar cor ou layout. |
| 5 | testes | Os casos do critério 6 da T-0211: 59 min passa; 61 min recusa; 12 h e 8 h recusam mesmo com uso; refresh e `renovar` não renovam o uso; app não muda; multi-tenant. |
| 6 | corretor-redundancias, depois engenheiro-software | Parecer e revisão final. |

Os passos 2 e 3 podem andar em paralelo, mas o 3 só entra no `main` depois do 1 (ele lê as colunas novas) e do 2 (ele importa
as constantes). Tudo sai na mesma versão. A migração roda antes da API nova. A API antiga convive com a 0113: as colunas são
novas, e o `sa_sessao_valida` só deixa de marcar uso, o que não quebra nada.

## Alternativas consideradas

- **Contar toda requisição autenticada como uso**: descartada. O `refetchInterval` do BKO e do portal manteria a sessão viva
  para sempre.
- **Marcar uso a cada requisição**: descartada. Custaria uma escrita por requisição; a marca de 1 min basta para um limite de
  60 min.
- **Cortar só no navegador** (como o portal faz hoje): descartada. A decisão pede a regra no servidor.
- **Tabela nova de família de sessão**: descartada. Três colunas no `core.sessao`, copiadas na rotação, resolvem com menos peças.
- **Corte por inatividade dentro do `sa_sessao_valida`**: descartada. Sem linha de retorno, a API não teria como dar o
  `SESSAO_INATIVA`. A API revoga pelo `sa_revogar`, que já existe.

## Consequências

- O BKO deixa de ficar aberto por dias. O refresh de 30 dias continua, mas fica limitado pelo teto de 12 h.
- Toda rota do BKO lê a família (por índice) na mesma transação do `autenticar`, e o uso grava no máximo uma vez por minuto
  por sessão.
- As sessões do BKO abertas antes do deploy não ganham prazo: as com login há 12 h ou mais, ou sem rotação na última hora,
  caem no primeiro `refresh` depois da publicação, em até 15 min (D7a).
- O portal passa a dizer "Sua sessão chegou ao limite de tempo. Entre novamente." no teto de 8 h, como o BKO no de 12 h.
- Apps Campo e Gestão sem mudança de comportamento, com um teste que prova isso.
