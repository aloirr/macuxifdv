# Redundâncias: T-0211, sessão do BKO e do portal expira por inatividade (RN-CORE-82, ADR 0079; v1.0.44, 30/11/2026, horário de Manaus)

Rodada só de código e tela (regra de economia de 30/11). Cada commit da T-0211 foi lido no próprio SHA, com os 12 prints de
`apps/web/docs/prints/sessao-inatividade/` (ccbe236). Os commits de T-0209 que vêm antes nos branches do core e do engenheiro-apps
ficam fora: já tiveram parecer próprio.
A numeração começa em RD-3823: os branches abertos `nuvem/v1044-corretor-redundancias-entrada` e `-vendas-mes` usam até o RD-3822.
Os recados não foram gravados nesta rodada (pedido do gerente). O gerente repassa este relatório aos donos.

| Dono | Branch | SHA revisado | Parecer |
|---|---|---|---|
| engenheiro-software | `nuvem/v1044-engenheiro-software-sessao` | `64113b7c757c4c1dfc67a963be849419b1bc381a` | **NÃO LIBERADO**: RD-3823 e RD-3824 (média), RD-3826 (baixa, em código) |
| modulo-core | `nuvem/v1044-modulo-core-sessao` | `a3e212fd03cc67c786668b3ea947c992fd5bb258` | **NÃO LIBERADO**: RD-3825 (média) |
| designer-ux | `nuvem/v1044-designer-ux-sessao` | `208d2678e3a8db46b692b9a666546a8e89794873` | **NÃO LIBERADO**: a spec acompanha o RD-3823 (`docs/design/v1044-sessao-inatividade.md:50`). O `AvisoDeSessao` está sem achado |
| engenheiro-apps | `nuvem/v1044-engenheiro-apps-sessao` | `ccbe236465720cc154cef28528e0a0a2fbb2f1ae` | **LIBERADO** no código. Os literais de teste acompanham o RD-3823 quando o SDK mudar (não seguram) |

**T-0211: NÃO LIBERADO** (4 achados abertos).

## Prints
- Aviso "Sua sessão vai expirar" (BKO 1366 e 390, portal 1366): título, uma frase com o relógio e um botão. O aviso de inatividade
  não tem excesso. No teto, "Salve o que estiver fazendo." diz à pessoa o que fazer. Fica.
- Entrar depois do fim: o aviso de inatividade ("Sua sessão expirou por inatividade.") está certo. O do teto tem excesso (RD-3823).
- Portal: "Sessão até 17:00" no cabeçalho e o aviso de teto aparecem em momentos diferentes, nunca juntos. Não é RD.

## Achados

### RD-3823: "Entre novamente." no aviso do teto, em cima do título e do botão "Entrar" (texto, média, engenheiro-software + designer-ux)
- **Onde:** `packages/platform-sdk/src/sessao-inatividade.ts:46` (64113b7): `MENSAGEM_SESSAO_TETO`. A spec repete o texto em
  `docs/design/v1044-sessao-inatividade.md:50` (208d267). Prints: `bko-entrar-teto-1366.png` e `config-entrar-teto-1366.png`.
- **O que se repete:** a tela já se chama "Entrar" (título), o botão diz "Entrar" e o e-mail vem preenchido com o foco na Senha. Assim,
  "Entre novamente." é o 3º "entrar" da mesma tela. O aviso de inatividade, na mesma área, não tem essa frase. Os 2 fins ficam com
  formas diferentes, e o do teto quebra em 2 linhas no 1366.
- **Impacto:** leitura.
- **Proposta:**
  - SDK, antes → depois: `'Sua sessão chegou ao limite de tempo. Entre novamente.'` → `'Sua sessão chegou ao limite de tempo.'`.
    O teste `sessao-inatividade.test.ts:32` acompanha.
  - designer-ux: a mesma troca na tabela do §3 da spec (linha 50).
  - Literais de teste que acompanham (não seguram): `modules/core/api/super-admin.test.ts:648`,
    `apps/web/e2e/{bko,portal}-sessao-inatividade.spec.ts`, `apps/web/lib/{vigia-sessao,sessao-inatividade-bko,portal-sessao-inatividade}.test.ts`
    e `packages/platform-sdk/src/web/api-sessao-inatividade.test.ts:164`. O ideal é usar `MENSAGEM_SESSAO_TETO` em vez do literal.

### RD-3824: o teto do portal (8 h) em 2 constantes do SDK (código, média, engenheiro-software)
- **Onde:** `packages/platform-sdk/src/sessao-inatividade.ts:22-23` (`SESSAO_WEB.tetoHorasPortal: 8`) × `packages/platform-sdk/src/plataforma.ts:24`
  (`SESSAO_PLATAFORMA.maximaHoras: 8`). O comentário das linhas 16 e 22 já diz que as 2 são iguais.
- **O que se repete:** o mesmo número, o teto da sessão do portal, em 2 lugares. O core lê um (`tetoDaSessaoWebHoras('portal')`) e o
  login do portal usa o outro (`sessao_expira_em`). Se alguém mudar só um, o token e a regra de inatividade discordam.
- **Impacto:** manutenção.
- **Proposta:** em `sessao-inatividade.ts:23`, trocar `tetoHorasPortal: 8,` por `tetoHorasPortal: SESSAO_PLATAFORMA.maximaHoras,`
  (import de `./plataforma`). O "igual ao" do comentário (linhas 16 e 22) sai.

### RD-3825: a regra da sessão web (fim → 401, conferir e marcar o uso) escrita 2 vezes no core (código, média, modulo-core)
- **Onde (a3e212fd0):**
  - o fim → 401: `modules/core/api/autenticacao.ts:124-129` (`FIM_DA_SESSAO` + `fimDaSessao`, com o `throw erroHttp(401, fim.codigo, fim.mensagem)`
    repetido no `refresh`, no `autenticar` e no `continuar`) × `modules/core/api/super-admin.ts:95-96` (`erroFimDaSessao`);
  - conferir, revogar, marcar o uso se passou 1 min e calcular as expirações: `autenticacao.ts:572-588` (`conferirFamiliaWeb`) ×
    `super-admin.ts:117-131` (`conferirUso`). Há uma 3ª cópia do "estado ≠ viva → revoga" no `refresh` (`autenticacao.ts:488-495`).
- **O que se repete:** a mesma sequência da RN-CORE-82 (`estadoDaSessaoWeb` → revogar → `deveMarcarUso` → `expiracoesDaSessao`),
  com o modo de marcar escrito de 2 jeitos (`'se_passou_1_min'` × `'se_pediu'`). Também se repete o mapa estado → código e texto do 401.
  Só o repositório muda (família do tenant × `sa_*`).
- **Impacto:** manutenção. Mudar a regra (o intervalo do uso, o teto vencer antes) pede 2 a 3 edições iguais.
- **Proposta:**
  - `domain/sessao-inatividade.ts`: uma função pura que decide tudo,
    `decidirSessaoWeb({ iniciadaEm, ultimoUsoEm, agora, tetoHoras, marcar: 'nunca' | 'se_passou_1_min' | 'sempre' })`
    → `{ tipo: 'fim', estado } | { tipo: 'viva', marcarUso: boolean, expiracoes }`. Ela usa um só nome para o modo de marcar.
  - Um `erroDoFimDaSessao(estado)` único: no domain (código e texto do SDK) ou num helper da `api/`, usado pelos 2 arquivos.
  - `conferirFamiliaWeb`, `conferirUso` e o trecho do `refresh` ficam só com a leitura e a escrita do próprio repositório.

### RD-3826: hook `useExpiracoesDaSessao` sem uso (código, baixa, engenheiro-software)
- **Onde:** `packages/platform-sdk/src/web/session.ts:329` (64113b7), exportado pelo `web/index.ts`.
- **O que se repete:** nada chama o hook. O vigia do BKO (`apps/web/lib/vigia-sessao.ts`, ccbe236) lê as expirações pela porta
  (`expiracoesDaSessao` + `assinarExpiracoesDaSessao`). O hook é uma 2ª entrada para o mesmo dado.
- **Impacto:** manutenção (código morto no SDK público).
- **Proposta:** apagar o `useExpiracoesDaSessao` e o import de `useSyncExternalStore`, se ficar sem uso.

## Sem achado
- `AvisoDeSessao` e `TEXTOS_AVISO_DE_SESSAO` (designer-ux): uma fonte para os textos do aviso. O app usa o componente, sem cópia.
- `MENSAGEM_SESSAO_INATIVA` e `MENSAGEM_SESSAO_TETO`: a fonte única é o SDK. O core reexporta (`contracts/auth.ts:128`) e importa
  (`super-admin.ts:16`), sem cópia. Os literais nos testes não seguram.
- `criarRastreadorDeUso` e `instalarOuvintesDeUso`: no SDK. O portal usa o mesmo rastreador, sem reimplementar. Os ouvintes antigos
  do portal (`registrarUso` e `houveUsoRecente`) saíram.
