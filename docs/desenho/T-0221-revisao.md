# T-0221 — revisão final de código (PS1, Play Store)

> 2026-11-30 (Manaus) · engenheiro-software · revisão final da pilha da T-0221 contra `origin/main` **0f0033258** (v1.0.45).
> Legenda: 🔴 bloqueia o merge · 🟡 corrigir antes do lote · 🟢 sugestão. Só o 🔴 segura.
> A caixa de recados estava fora do ar (HTTP 403): os pedidos aos donos vão por esta revisão e pela resposta ao gerente.

## 1. Heads revisados e base de cada um

| Branch | Head | Base comparada | Dono (trailer) | `verificar --por-commit` | Conflito com o `main` |
|---|---|---|---|---|---|
| `nuvem/T-0221-banco-dados-conta-exclusao` | f4b020c0 | `main` (merge-base b9e3e60c) | banco-dados | 0 violações | **sim** (8 arquivos) |
| `nuvem/T-0221-modulo-core-conta-exclusao` | f448fdd1 | banco | modulo-core, **com commits do engenheiro-software e do banco-dados** | 0 violações; `verificar --base` = **agente ambíguo** | **sim** |
| `nuvem/T-0221-engenheiro-software-conta-exclusao-publica` | f5644ac3 | core (contém o core inteiro + f5644ac) | engenheiro-software + modulo-core + banco-dados | 0 violações | **sim** |
| `nuvem/T-0221-engenheiro-apps-pagina-excluir-conta` | 017d0337 | rota em ca6e0561 (atrás do head da rota) | engenheiro-apps (+ os de baixo) | 0 violações | **sim** (17 arquivos na pilha) |
| `nuvem/T-0221-engenheiro-apps-canal-loja` | 6fd43e6c | `main` | engenheiro-apps | 0 violações | não |
| `nuvem/T-0221-engenheiro-apps-aviso-localizacao` | f754dbb9 | canal-loja | engenheiro-apps | 0 violações | não |
| `nuvem/T-0221-alexandre-android-aab` | 6fad980a | `main` | alexandre (governança) | 0 violações | não |
| `nuvem/T-0221-engenheiro-software-desenho` | este commit | `main` | engenheiro-software | 0 violações | resolvido aqui (`docs/decisoes/README.md`) |
| `nuvem/T-0221-gerente-projetos-tarefa` | cd2ac78f | `main` | gerente-projetos | 0 violações | **sim** (quadro, diário, doc 03) |

Premissa: o pedido dizia "main na 0114; 0115–0119 em branches da T-0214/T-0217". No `origin/main` de agora **0115–0118 já estão no
main** (v1.0.45: 0115 hierarquia, 0116 fotografia, 0117 comunicado, 0118 carteira.editar); a antiga `0119_core_comunicado` virou 0117.
Nenhum branch aberto usa a 0119. Testes não rodados nesta sessão (sem `node_modules`); só `node --test scripts/ci/android-build.test.mjs`
(verde) e as conferências de git e do `coord verificar`.

## 2. 🔴 Bloqueios

**🔴1 — banco-dados — buraco na numeração (0120/0121 sobre o main na 0118).**
`db/src/migrador.ts:62` lança `Numeração de migração com buraco: esperado 0119, achei 0120`: com o branch como está, `migrar` falha
na sessão, no liberar e na produção.
Correção exata, no `nuvem/T-0221-banco-dados-conta-exclusao`:
1. `git merge origin/main` (merge, sem rebase) e resolver os 8 conflitos: `.coord/diario/banco-dados.md`, `db/seeds/fixtures/dois-tenants.ts`,
   `db/src/excecoes.ts`, `db/testes/empresa-zerar.db.test.ts`, `db/testes/estatico.test.ts`, `db/testes/perfil-concessao-travas.db.test.ts`,
   `db/testes/perfis-sem-base-equivalencia-sdk.db.test.ts`, `docs/banco/core.md` (e `modules/core/db/nuvem.ts`, comentário do cabeçalho).
2. `git mv` `0120_core_conta_exclusao_pedido.{up,down}.sql` → **`0119_core_conta_exclusao_pedido`** e
   `0121_plataforma_catalogo_permissoes_v3.{up,down}.sql` → **`0120_plataforma_catalogo_permissoes_v3`**; trocar "0120"/"0121" e
   "PROVISÓRIO" nos cabeçalhos, nos `describe` de `db/testes/conta-exclusao-pedido.db.test.ts` e `db/testes/catalogo-v3.db.test.ts`, em
   `docs/banco/core.md`, `docs/banco/plataforma.md` e no comentário de `modules/core/db/nuvem.ts` ("0119: conta_exclusao_pedido").
3. Recontar o catálogo v3: a 0118 do main pôs 2 linhas no modelo **v2** (438 → 440, `carteira.editar` em supervisor e gerente). A
   v3 copia a v2 da tabela (certo), então passa a **448** linhas, não 446: corrigir o comentário da migração e as contagens por
   modelo em `catalogo-v3.db.test.ts` e `perfis-sem-base-equivalencia-sdk.db.test.ts`; o instantâneo
   `apps/api/test/catalogo-permissoes.instantaneo.json` é refeito pelo engenheiro-software depois do merge do main na rota.
4. Rodar na sessão os `*.db.test.ts` de `db/` com Postgres local (up/down/up) e `node scripts/coord.mjs verificar banco-dados --base origin/main`.
Regra para o número: é o seguinte ao último do `main` **no momento do merge**. Se outra migração entrar antes, renumere de novo
antes do merge (e o merge do main nos branches de cima traz o novo nome).

**🔴2 — modulo-core, engenheiro-software, engenheiro-apps — pilha atrás do main com conflitos.**
O merge do main na página (que contém toda a pilha) dá 17 conflitos; os do Core são `modules/core/api/index.ts`,
`modules/core/api/licencas.test.ts`, `modules/core/domain/index.ts`, `modules/core/manifest.ts`, `docs/modulos/core/README.md`,
`.coord/contratos/eventos.md` e os diários. Correção: cada dono junta o `main` (merge, sem rebase) **depois** do 🔴1, na ordem da §4:
modulo-core no core (já com o banco renumerado), engenheiro-software junta o core na rota, engenheiro-apps junta a rota na página.
Os 🟡1 e 🟡2 entram nesse mesmo merge do core.

**🔴3 — gerente-projetos — o PR do core não passa no "verificar donos do PR" e o squash quebra a pilha.**
O branch do core tem commits de 3 donos (04bfc11, ddf7a3e e ca6e056 do engenheiro-software; 2e9025f, b6a15d4 e f4b020c do banco):
`verificar --base origin/main` = "agente ambíguo: banco-dados, engenheiro-software, modulo-core". O rota contém o core inteiro (o core
avançou até ca6e056 da rota). Além disso, com o squash do banco, os commits originais dele continuam fora do `main` e reaparecem nos
PRs de cima ("agente ambíguo" de novo). Correção: seguir a ordem da §4 — banco **sem squash** e core + rota **num PR só**, do branch da
rota, pela exceção de vários donos do doc 07 (merge sem squash, com a frase do Alexandre e o SHA exato). Não abrir PR do branch do core.

## 3. 🟡 Corrigir antes do lote

**🟡1 — modulo-core — "Acessa o sistema" (0115, RN-CORE-85) fora da exclusão de conta.** Depois do merge do main:
- `modules/core/api/conta-exclusao.ts:87` (outros admins, RN-CORE-97 d) e `:277` (consumidor que avisa os admins) contam
  `perfil = 'admin' and ativo`; o main conta o último admin com `and acessa_sistema` (`modules/core/api/usuario-acesso.ts:84`).
  Sem isso, um admin "só cadastro" conta como o "outro administrador" e o pedido passa, ou ele recebe aviso sem poder entrar.
- `modules/core/api/conta-exclusao-publica.ts:75` usa `estadoDoLogin`; o login do main usa `estadoDoLoginComAcesso`
  (`modules/core/api/autenticacao.ts:264`). "A conferência é a do login" exige a mesma função: usuário sem acesso ao sistema → `recusado`.
- Teste citando RN-CORE-97 (d) e RN-CORE-85 para os 3 casos.

**🟡2 — modulo-core — convite pendente sobrevive à anonimização.** `anonimizarUsuario` (`modules/core/api/conta-exclusao.ts:158`)
revoga as sessões, mas não o `core.usuario_convite` pendente (0036). Acrescentar, na mesma transação:
`update core.usuario_convite set revogado_em = now() where usuario_id = $1 and usado_em is null and revogado_em is null and deleted_at is null`
e o caso no `conta-exclusao.db.test.ts`.

**🟡3 — engenheiro-apps — janela de localização sem o aviso em destaque (Play, RN-CORE-13).**
- `apps/mobile/src/state/plataforma.tsx:1563`: `if (e && !(await antesDoPedido(botao, e))) return;` pula o aviso quando
  `estadosPermissoesRef.current` é `null`. Ler antes (`e ?? await lerPermissoes()`) e sempre passar pelo portão.
- `apps/mobile/src/services/device.ts:65` (`posicaoAgora`, foto do promotor) chama `requestForegroundPermissionsAsync()`: abre a
  janela do Android sem o aviso (por exemplo depois do "Agora não"). Trocar por `getForegroundPermissionsAsync()` (só lê; sem
  permissão = `null`, "sem GPS", como já documentado) e teste.

**🟡4 — gerente-projetos — dependência da T-0220.** A página `/excluir-conta` (link "Política de privacidade") e o aviso de
localização (`URL_POLITICA_PRIVACIDADE = https://fdv.macuxifdv.com.br/privacidade`) apontam para a `/privacidade` da T-0220, que não
está no `main`. A T-0220 tem de estar publicada antes do envio à revisão da Play; entra no quadro como pré-requisito do envio.

**🟡5 — gerente-projetos — branch da tarefa em conflito** com o `main` em `.coord/quadro.md`, `.coord/diario/gerente-projetos.md` e
`docs/produto/03-regras-de-negocio.md` (o main ganhou a RN-CORE-95 e a 96; a RN-CORE-97 continua livre). Juntar o main antes do PR.

## 4. 🟢 Sugestões

- 🟢1 (alexandre, `android-build.yml`): conferir o SHA-256 do certificado de upload com uma variável `ANDROID_UPLOAD_CERT_SHA256_*`,
  como já se faz no APK; hoje o AAB só mostra o SHA no resumo.
- 🟢2 (modulo-core): o avatar sai por soft delete em `plataforma.arquivo`; confirmar que o arquivo físico é apagado pelo expurgo
  (RN-CORE-97 e diz "foto apagada").
- 🟢3 (engenheiro-software, meu): medir na VM o tempo das duas conferências argon2id contra o `PISO_CONTA_EXCLUSAO_MS` (1500 ms); se
  passar do piso, o tempo volta a separar e-mail existente de inexistente.
- 🟢4 (engenheiro-software, meu): o desenho §2 citava `linksDaLoja` em `canal.ts`; corrigido neste commit para o que foi implementado
  (`canalDoBuild` no `app.config.ts`, `canal-loja.ts` e `pacotes-android.json`).

## 5. O que foi conferido sem achado

- **Fronteiras:** `apps/api` importa só `@macuxi/core/api` e o SDK; o Core importa só SDK e os próprios `contracts`; a página web importa
  `@macuxi/core/contracts` e o SDK. Nenhuma leitura de tabela de outro schema.
- **Rota pública** (`apps/api/src/conta-exclusao-publica.ts`): `202 {}` sempre, piso de tempo também na falha de banco, duas conferências
  argon2id mesmo sem usuário, limite por IP (5/min, 20/h) e por e-mail (5/h) antes do banco, `bodyLimit` 2 KB e `.strict()`,
  `cache-control: no-store`, log só com `request_id`, `tenant_id`, resultado e id do pedido (nunca e-mail, senha ou mensagem do
  Postgres). A tentativa não conta para o bloqueio do login (ninguém bloqueia a conta alheia por aqui).
- **RLS e banco:** `core.conta_exclusao_pedido` com as colunas comuns, RLS ligado e forçado, `isolamento_tenant`, `manutencao`,
  `leitura`; sem DELETE ao `macuxi_app`. O DELETE da localização é grant + política RESTRITIVA `so_anonimizado` (só usuário inativo e
  sem senha), sem SECURITY DEFINER nova; a lista das `sa_*` e o kit do Conector não mudam (sem PR conjunto `alexandre/migracao-*`).
  A ordem ZERAR → DELETE em `anonimizarUsuario` está testada.
- **Idempotência e offline:** UUID do aparelho ou da página; `on conflict do nothing` + trava `pg_advisory_xact_lock` por usuário +
  índice parcial de um aberto; o push `conta_exclusao` devolve aceito/rejeitado por item; a página repete o mesmo `id` no "Tentar de novo".
- **Contratos:** `core.usuario.exclusao_pedida@1` e `core.usuario.anonimizado@1` em `.coord/contratos/eventos.md`, sem dado pessoal;
  ações `conta_exclusao.pedir` (7 perfis; não é pedido de venda, então a regra 7 do promotor não se aplica) e `conta_exclusao.decidir`
  (admin) no manifesto e em `.coord/contratos/permissoes.md`; catálogo v3 com instantâneo.
- **Auditoria e e-mail:** a decisão audita só ids; o diff de usuário do main já não guarda nome nem e-mail; o motivo da recusa é
  escapado no HTML e trocado por marcador na versão de log; o `executada` vai ao e-mail original, lido antes da anonimização.
- **ERP:** conta anonimizada não é reativada nem atualizada pela carga (`consumidores-erp-vendedor.ts`), nem pelo BKO (`usuarios.ts`).
- **Workflow AAB:** secrets só por `secrets[...]` da variante, keystores com `umask 077` e apagadas em `always()`, `contents: read`,
  bundle JS refeito por canal (`--rerun`) e cache do Metro separado; targetSdk ≥ 36 conferido; o `apk` continua o padrão.
- **Canal loja:** `REQUEST_INSTALL_PACKAGES` bloqueada nos dois canais; na loja o portão nunca chama `POST /v1/core/app/apk`.

## 6. Ordem de merge

O `main` usa squash; as pilhas foram feitas com merges `--no-ff`. Ordem:

1. **gerente-projetos — tarefa e doc 03** (`nuvem/T-0221-gerente-projetos-tarefa`), depois do 🟡5. Squash. A RN-CORE-97 e a 13 entram
   antes do código que as cita.
2. **engenheiro-software — desenho e ADR 0088** (`nuvem/T-0221-engenheiro-software-desenho`, já com o main e esta revisão). Squash.
3. **banco-dados** (`nuvem/T-0221-banco-dados-conta-exclusao`), depois do 🔴1. **Merge sem squash** (`merge_method=merge`): os 3
   commits do banco viram ancestrais do `main` e saem dos PRs de cima. Todos com `Agente: banco-dados`, então o
   `verificar --por-commit` do push ao `main` fica verde.
4. **modulo-core + engenheiro-software num PR só**, do branch `nuvem/T-0221-engenheiro-software-conta-exclusao-publica`, depois do 🔴2
   e dos 🟡1/🟡2 (modulo-core junta o main no core; engenheiro-software junta o core na rota, refaz o instantâneo e roda os testes).
   Exceção de vários donos do doc 07: **merge sem squash**, com a frase "autorizo o merge do PR #N no commit <sha> com o verificar
   vermelho" do Alexandre e o SHA exato. O PR do branch do core não é aberto (o branch fica como histórico).
5. **engenheiro-apps — página** (`nuvem/T-0221-engenheiro-apps-pagina-excluir-conta`): depois do 4, juntar o `main`; o PR fica só com
   os commits do engenheiro-apps. Squash.
6. **engenheiro-apps — canal loja** (`nuvem/T-0221-engenheiro-apps-canal-loja`). Squash. Independe de 3–5.
7. **engenheiro-apps — aviso de localização** (`nuvem/T-0221-engenheiro-apps-aviso-localizacao`), depois do 6 e do 🟡3: juntar o
   `main`. Squash (os commits do canal que reaparecem são do mesmo dono e já estão no main, sem conflito).
8. **alexandre — workflow AAB** (`nuvem/T-0221-alexandre-android-aab`), governança, com a frase de autorização. Pode entrar a qualquer
   momento, mas o **primeiro AAB só sai com 6 e 7 no `main`** (sem o canal, o AAB pediria o APK por fora da loja: violação P1) e a
   T-0220 publicada (🟡4).

Os PRs de 1, 2, 6 e 8 não dependem da pilha do banco e podem andar em paralelo. O envio à revisão da Play precisa de 3, 4, 5 e 7 no
`main`, do deploy da versão com a 0119/0120 e da T-0220 no ar.

## 7. Números provisórios 0120/0121

O `main` está na **0118** (não na 0114). A 0119 está livre (a `0119_core_comunicado` da T-0217 virou 0117). Renumerar **agora**, no
branch do banco: `0120_core_conta_exclusao_pedido` → **0119**, `0121_plataforma_catalogo_permissoes_v3` → **0120** (🔴1). Se outra
migração chegar ao `main` antes do passo 3 da §6, o banco renumera de novo antes do merge, e os branches de cima recebem o nome novo
pelo merge do `main`.

## 8. Adendo — conferência final sobre os heads finais (2026-11-30, noite, Manaus)

`origin/main` **0f0033258** (migrações até a 0118, ADRs até a 0085). Cada branch foi testado com `git merge-tree` contra o `main` e,
numa cópia local, mesclado em sequência na ordem do §8.4 (squash onde é squash, `--no-ff` onde é merge), sem enviar nada.
Testes não rodados nesta sessão (sem `node_modules`); conferidos `coord verificar --por-commit` e `brechas-governanca trailer`.

### 8.1 Heads e veredito

| Branch | Head | Merge com o `main` | `verificar --por-commit` | Veredito |
|---|---|---|---|---|
| `nuvem/T-0221-gerente-projetos-tarefa` | 0c5ead39 | limpo (main mesclado em a05fc49b) | 0 violações (7) | 🟢 aprovado; 🟡5 fechado |
| `nuvem/T-0221-engenheiro-software-desenho` | este commit | limpo | 0 violações | 🟢 aprovado |
| `nuvem/T-0221-banco-dados-conta-exclusao` | f1e0bded | limpo (main mesclado em b80829c7) | 0 violações (6) | 🟢 aprovado; 🔴1 fechado |
| `nuvem/T-0221-modulo-core-conta-exclusao` | 3f559e68 | limpo | 0 violações | 🟢 aprovado (sem PR próprio); 🟡1 e 🟡2 fechados |
| `nuvem/T-0221-engenheiro-software-conta-exclusao-publica` | 2931f7e1 | limpo | 0 violações | 🟢 aprovado; 🔴2 fechado |
| `nuvem/T-0221-engenheiro-apps-pagina-excluir-conta` | f90aa258 | limpo | 0 violações (20) | 🟢 aprovado |
| `nuvem/T-0221-engenheiro-apps-canal-loja` | bf574240 | limpo (main mesclado em 1a16c679) | 0 violações | 🟢 aprovado |
| `nuvem/T-0221-engenheiro-apps-aviso-localizacao` | 0092e86e | limpo | 0 violações (7) | 🟢 aprovado; 🟡3 fechado |
| `nuvem/T-0221-alexandre-android-aab` | 6fad980a | limpo | 0 violações; trailer `alexandre` no último bloco | 🟢 aprovado (governança) |
| `nuvem/T-0221-designer-ux-ficha-loja` | 9c80150b | limpo (main mesclado em 50687ae8) | 0 violações (5) | 🟢 aprovado |
| `nuvem/T-0221-testes-criterios` | 43828887 | limpo | 0 violações (1) | 🔴4 (desatualizado, abaixo) |
| `nuvem/T-0221-corretor-redundancias-parecer` | 932de8f4 | **conflito**: `.coord/diario/corretor-redundancias.md`, `docs/qualidade/redundancias/catalogo.md` | 0 violações (2) | 🔴5 |
| `nuvem/T-0221-design-de-marca-parecer` | cab0ddd7 | **conflito**: `.coord/diario/design-de-marca.md`, `docs/marca/catalogo.md` | 0 violações (2) | 🔴5 |

### 8.2 Itens da revisão

- **🔴1 fechado.** Migrações 0119 (`core_conta_exclusao_pedido` + DELETE da localização), 0120 (catálogo v3, 448 linhas) e **0121
  nova** (`plataforma_expurgo_avatar`), contínuas à 0118 do `main`. A 0121 fecha o 🟢2: `arquivos_descartados` e
  `marcar_bytes_removidos` passam a ver `core/avatar/usuario_avatar`, mesma assinatura, `SECURITY DEFINER`, `search_path` e ACL
  da 0110 (EXECUTE só ao `macuxi_worker`, conferido no fim do up); não é `sa_*` nem kit do Conector, então não pede PR conjunto
  `alexandre/migracao-*`. O Core grava `descartado_em` no avatar anonimizado (3f559e68) e o expurgo tem teste
  (`apps/api/test/expurgo-arquivos.banco.test.ts`, 2931f7e1). Regra mantida: se outra migração entrar no `main` antes do PR do
  banco, renumerar de novo.
- **🔴2 fechado.** Banco com o `main` (b80829c7); core juntou o banco (08d2679f); rota juntou core e banco (bac9510c, cfcb595d);
  página juntou a rota (eb881433). Nenhum conflito com o `main` atual; a sequência inteira mescla sem conflito na cópia.
- **🔴3 fechado pela ordem do §8.4** (forma dos PRs; o branch do core continua sem PR próprio).
- **🟡1 fechado** (816a735c): `acessa_sistema` na contagem de outros admins e no consumidor do aviso; `estadoDoLoginComAcesso` na
  página pública; testes citando RN-CORE-97 (d) e RN-CORE-85 (`conta-exclusao-publica.test.ts`, `conta-exclusao.test.ts`,
  `conta-exclusao.db.test.ts`).
- **🟡2 fechado** (816a735c): convite pendente revogado na anonimização, com caso no `conta-exclusao.db.test.ts`.
- **🟡3 fechado** (0092e86e): `pedirPeloBotao` lê o aparelho quando não há leitura e sempre passa pelo portão; `posicaoAgora` usa
  `getForegroundPermissionsAsync`. Os únicos `request*PermissionsAsync` restantes estão em `services/permissoes.ts`, atrás do portão.
- **🟡4 aberto (gerente-projetos):** a T-0220 (`/privacidade`) segue fora do `main`; continua pré-requisito do envio à Play.
- **🟡5 fechado** (a05fc49b).
- **🟢1 aberto** (SHA-256 do certificado de upload no AAB). **🟢3 aberto** (medir as duas argon2id na VM).

### 8.3 Achados novos nos commits desde a revisão

- **Rotas renomeadas** (3f559e68, modulo-core): `conta/exclusao/pedidos…` → `conta/exclusao/solicitacoes…`, porque o
  `ehCaminhoDePedido` do SDK tratava o segmento `pedidos` como pedido de venda (RN-PRO-01) e barrava o promotor. Correto e
  alinhado em contrato (`modules/core/contracts/conta-exclusao.ts`), web do Core, `permissoes.md` e README do Core; o desenho
  (`docs/desenho/T-0221.md` §3.2 e §3.5) foi alinhado neste commit.
- **🔴4 — testes — `nuvem/T-0221-testes-criterios` 43828887 está atrás da pilha.**
  - `tests/integracao/api/conta-exclusao-t0221.test.ts:21`: `URL_LISTA = '/v1/core/conta/exclusao/pedidos'`; com as rotas novas, a
    lista, o executar e o recusar devolvem 404, e caem os casos que listam ou decidem (a partir da linha 138). Trocar para `/v1/core/conta/exclusao/solicitacoes`.
  - `tests/integracao/api/promotor-pedido.test.ts:107` e `promotor-ve-pedidos.test.ts:87`: o ajuste "rota só do BKO que o
    `ehCaminhoDePedido` pega" deixou de valer (o segmento mudou); refazer ou retirar o ajuste e rodar de novo.
  - `tests/integracao/multitenant/vazamento-escrita.test.ts:52` e `banco/conformidade.test.ts:536`: "0120" → **0119**; e a
    tolerância "enquanto a 0120 não estiver no `main`" sai quando o PR do banco entrar (o teste passa a exigir a FK).
  - `docs/testes/T-0221.md:20, :74, :80, :93`: renumeração local 0115/0116, conflitos e a O-1 já resolvidos; atualizar.
  - Juntar o head da página (f90aa258) e do aviso (0092e86e), rodar `tests/` com o Postgres local e `typecheck:tests`.
- **🔴5 — corretor-redundancias e design-de-marca — pareceres em conflito com o `main`.** Cada dono junta o `main` (merge, sem
  rebase) e resolve o próprio diário e o próprio catálogo. Lembrete ao corretor: o RD-4005 reaberto no 932de8f4 foi corrigido no
  canal (bf574240); conferir no reteste.
- Nenhum 🔴 de código nos commits novos da pilha (816a735c, 3f559e68, 2931f7e1, f1e0bded, 0092e86e, bf574240, f90aa258, 9c80150b,
  0c5ead39): sem dado pessoal em log ou evento, RLS e ACL intactos, sem caminho de governança fora do branch do AAB.

### 8.4 Ordem final dos PRs

Todos com base `main`, título `[PRONTO PARA MERGE] ...`, CI do PR e do `main` verdes. "Frase" = recado do Alexandre "autorizo o
merge do PR #N no commit <sha completo>" (na exceção de vários donos, "... com o verificar vermelho").

| # | Branch (head) | Forma | Trailer | Frase do Alexandre |
|---|---|---|---|---|
| 1 | `nuvem/T-0221-gerente-projetos-tarefa` (0c5ead39) | squash | `Agente: gerente-projetos` | não |
| 2 | `nuvem/T-0221-engenheiro-software-desenho` (este commit) | squash | `Agente: engenheiro-software` | não |
| 3 | `nuvem/T-0221-banco-dados-conta-exclusao` (f1e0bded) | **merge sem squash** (`merge_method=merge`) | `Agente: banco-dados` em todos os commits | não (um dono só) |
| 4 | `nuvem/T-0221-engenheiro-software-conta-exclusao-publica` (2931f7e1; leva o core 3f559e68) | **merge sem squash**, exceção de vários donos (modulo-core + engenheiro-software) | o de cada commit | **sim**, com o SHA exato e "com o verificar vermelho" |
| 5 | `nuvem/T-0221-engenheiro-apps-pagina-excluir-conta` (f90aa258) | squash, depois do 4 (o PR fica só com engenheiro-apps) | `Agente: engenheiro-apps` | não |
| 6 | `nuvem/T-0221-engenheiro-apps-canal-loja` (bf574240) | squash | `Agente: engenheiro-apps` | não |
| 7 | `nuvem/T-0221-engenheiro-apps-aviso-localizacao` (0092e86e) | squash, depois do 6 (contém o 6; pode ir sozinho no lugar do 6+7) | `Agente: engenheiro-apps` | não |
| 8 | `nuvem/T-0221-alexandre-android-aab` (6fad980a) | squash, governança (`.github/workflows/android-build.yml`) | `Agente: alexandre` no último bloco, colado no Co-Authored-By | **sim** |
| 9 | `nuvem/T-0221-designer-ux-ficha-loja` (9c80150b) | squash | `Agente: designer-ux` | não |
| 10 | `nuvem/T-0221-testes-criterios` (depois do 🔴4) | squash, depois do 4, 5 e 7 | `Agente: testes` | não |
| 11 | `nuvem/T-0221-corretor-redundancias-parecer` (depois do 🔴5) | squash | `Agente: corretor-redundancias` | não |
| 12 | `nuvem/T-0221-design-de-marca-parecer` (depois do 🔴5) | squash | `Agente: design-de-marca` | não |

1, 2, 6, 8 e 9 não dependem da pilha do banco e podem andar em paralelo. Os PRs 4 e 5 só abrem pronto depois do merge do 3 (o diff
do 4 fica só com core e rota). O primeiro AAB só sai com 6 e 7 no `main`; o envio à revisão da Play pede 3, 4, 5 e 7 no `main`, a
versão com a 0119–0121 publicada e a T-0220 no ar (🟡4).
