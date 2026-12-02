# T-0226 — Login único em `/login` (padrão do ERP): sem endereço paralelo para o portal

Autor: engenheiro-software · 01/12/2026, ~08h (horário de Manaus) · base de leitura: `origin/main` @ 80a4cc7d5 e o desenho EQ1 em
`origin/nuvem/T-0224-engenheiro-software-desenho` @ ab487d85b (ainda **fora** do `main`). Só desenho: nenhum código de produção.
Donos conferidos com `node scripts/coord.mjs dono <caminho>`. Decisão de sessão: **Emenda 2 da [ADR 0031](../decisoes/0031-portal-so-email-e-senha.md)**.

Origem: dono do produto, 01/12/2026 ~07h50, literal: "Eu ja nao disse que nao quero mais endereços paralelos? é pra deixar igual no
ERP. tudo na tela principal fdv.macuxifdv.com.br e a partir dali acessar os menus conforme a permissão e perfil do usuario". Ele
entrou com o super-admin em `fdv.macuxifdv.com.br/login?next=/bko` e recebeu "E-mail ou senha inválidos": o `/login` chama só
`POST /v1/auth/login` (tenant) e o super-admin mora em `plataforma.super_admin`, que só o `/config/entrar` conhece.

## Resumo
- **Um login só, em `/login`**, que chama uma rota nova `POST /v1/auth/entrar` (core). A API confere a senha **nas duas contas** (time
  Macuxi e usuário do tenant) e devolve o **destino**: `plataforma` (super-admin) ou `bko` (usuário do tenant).
- **Duas sessões, um login** (não uma sessão só): a rota emite **a mesma sessão de hoje** de cada tipo — a do portal (ADR 0029/0031,
  `typ=sa`, 2 h/8 h, conferida no banco a cada requisição) para o time Macuxi, e a do BKO (ADR 0079, cookie de renovação) para o
  tenant. Tokens, segredos, `aud`, RLS e contratos das rotas existentes não mudam.
- **Endereços**: as telas do portal passam de `/config/*` para `/plataforma/*` (na casca única do EQ1, grupo Plataforma); `/config/entrar`
  → `/login`, `/config/*` → `/plataforma/*`, hosts `bko.`/`config.` → `fdv.` (308). Nenhuma tela manda para outro endereço.
- **Sem migração** (sem tabela nova, sem `sa_*` nova): as duas tabelas de contas continuam separadas, como no ERP.

## 1. Modelo de sessão (decisão; detalhes na Emenda 2 da ADR 0031)
| Opção | Avaliação |
|---|---|
| **A. Uma sessão só** (um token para super-admin e tenant) | Recusada: o token do tenant leva `tid` e passa pela RLS; o do super-admin não tem tenant e é conferido em `plataforma.sessao` pela conexão `macuxi_portal`. Juntar exigiria reescrever `autenticar` do SDK, as duas tabelas de sessão e todas as rotas `superAdmin: 'aceita'|'exige'`, e abriria a porta para rota de tenant com token sem empresa (o que o EQ1-A proíbe). Dias de trabalho e risco alto, sem ganho visível ao usuário. |
| **B. Duas sessões emitidas pelo mesmo `/login`** | **Escolhida.** O usuário vê um login, uma casca e um menu; por trás, cada conta recebe a sessão que já existe e já foi auditada. |

Regras da opção B:
1. **Precedência** (ADR 0031 §2, último item, mantido): se a senha confere no super-admin, a sessão é de super-admin, mesmo que o
   e-mail também exista em `core.usuario` (a ADR 0078 deixa o super-admin fora da unicidade). O time Macuxi usa outro e-mail para
   testar como cliente. Sem tela de escolha "Plataforma ou Empresa".
2. **Escolha de empresa**: o usuário do tenant tem uma empresa só (ADR 0078 D1), então não escolhe. O super-admin não tem empresa
   própria: escolhe em Plataforma › Empresas ou no seletor da página de tenant no menu Plataforma; nunca vê dado de tenant sem
   empresa escolhida (EQ1-C). Onde fica cada escolha na tela: [simulação T-0226](../design/simulacoes/T-0226/README.md), decisões 2
   e 4. Regra técnica: toda rota de tenant chamada pelo super-admin leva a empresa na requisição e a API a confere; sem ela, 422.
   O chip de contexto é só de leitura. A página pode reabrir a última empresa escolhida explicitamente pelo mesmo usuário
   após conferir que o acesso continua autorizado. Mudou o acesso, a página pede uma nova escolha antes de mostrar dados.
   O `/config/escolher-empresa` caduca (redireciona para `/login`).
3. **Admin do cliente**: entra pelo `/login` e vai ao BKO com a sessão do tenant. As três telas que hoje ele só tem no portal
   (`/config/empresa/{dados,licencas,integracao}`) passam a **páginas do BKO** dos módulos (core: Dados cadastrais e Licenças;
   integracao: Integração), como o `ClienteVaiAoBko` já previa (T-0214). Até elas existirem, **transitório**: a resposta do
   `auth/entrar` do admin traz também a sessão `admin_cliente` do portal (a senha já foi conferida nela pela mesma
   `sa_contas_para_login`), guardada na mesma aba; "Sair" e o fim por inatividade do BKO encerram as duas. O transitório sai no PR
   que publicar as páginas no BKO (critério: `paginaDoBkoExiste` verdadeiro para as três).
4. **Armazenamento** (inalterado): portal em `sessionStorage` com prefixo `macuxi.portal.*`; BKO com o acesso no `sessionStorage` e
   a renovação no cookie httpOnly. Mesmo host `fdv.` (ADR 0071): a barreira entre as duas continua sendo CSP + prefixo + "quem lê o
   quê" (D6.6/EQ1-A).

## 2. API (core) e SDK
| Rota | Conexão | Corpo / resposta | Dono |
|---|---|---|---|
| `POST /v1/auth/entrar` (nova, pública, só `app: 'web'`) | **`app` + `portal`** (ver SDK) | corpo = `LoginSenhaRequestSchema` (e-mail, senha); 200 = `EntrarRespostaSchema` (abaixo); erros = os do `auth/login` web (401 genérico, 403 `SENHA_A_TROCAR`/`PERFIL_FORA_DO_APP`, 410, 423, 429) | modulo-core |
| `POST /v1/auth/login` e `POST /v1/plataforma/auth/login` | sem mudança | os apps Android continuam no `auth/login`; o `plataforma/auth/login` fica para o `/config/entrar` até o PR 4b e depois **sai** (ver §6) | modulo-core |

`EntrarRespostaSchema` (em `modules/core/contracts`, aditivo, sem versão nova):
`{ destino: 'bko', sessao: SessaoWebResposta, portal?: SessaoPortalResposta /* só admin, transitório */ } | { destino: 'plataforma', sessao: SessaoPortalResposta }`.

Fluxo do `entrar` (função de serviço no `api` do core; a regra de precedência é função pura no `domain`, teste citando RN-CORE-33):
1. Limite por IP (10/5 min, como `auth/login`) e **uma** chave de bloqueio por e-mail (a HMAC da ADR 0031 §4 e o `limite-login.ts`
   contam **uma** falha quando as duas contas falham; nenhuma falha a mais para o super-admin por causa da tentativa no tenant).
2. Em paralelo e **sempre os dois** (tempo igual exista ou não cada conta): `sa.conferir(email, senha)` (portal: `sa_contas_para_login`,
   argon2id no Node) e `auth.conferir(email, senha, 'web')` (o caminho atual do `auth/login`, sem emitir nada).
3. `decidirEntrada(super, tenant)` (domain): super ok → `plataforma`; senão tenant ok ou erro de negócio do tenant (403/410/423)
   → o mesmo resultado do `auth/login`; senão 401 genérico "E-mail ou senha inválidos." Nunca revela qual conta existe.
4. Emite só a sessão do destino (e a `admin_cliente` no transitório). Auditoria: o super-admin grava `sa.login` com
   `rota='/v1/auth/entrar'` na `auditoria_plataforma` (append-only, já existe); o tenant grava como hoje.

**SDK** (engenheiro-software, `packages/platform-sdk/src/api.ts`): hoje `problemasConexaoRotaPublica` só aceita `conexao: 'portal'`
em `plataforma/...`. Entra `conexao: 'app+portal'`, aceito **só** no core e **só** em `auth/entrar` (lista fechada, teste novo),
com `ctx.dbPortal` além do `ctx.db`. Nenhuma outra rota pode pedir as duas conexões.

## 3. Segurança
- **Fixação de sessão**: nada da sessão vem do cliente; o `auth/entrar` sempre cria `sid` novo (portal) e família nova de renovação
  (BKO) e apaga a sessão anterior da aba antes de gravar a nova (a tela chama `limparSessaoPortal` + `encerrarSessao` local).
- **CSRF**: a rota exige `X-Macuxi-CSRF: 1` (como o login web, T-0117) porque grava cookie; o token do portal nunca vai em cookie.
- **Rate limit e bloqueio**: §2 passo 1; 429/423 sem dizer qual conta.
- **CSP**: a política estrita com nonce (`politicaDoPortal`) passa a valer em `/login` (onde a senha do super-admin é digitada) e em
  `/plataforma/*` (onde mora o token dele), além do `/config/*` enquanto existir. Estender a todo o BKO fica recomendado num PR
  próprio (risco 3).
- **`next=`**: `safeNext` passa a conferir o destino: super-admin só vai a `/plataforma/*` (senão, Início da Plataforma); tenant
  nunca vai a `/plataforma/*` (senão, `/bko`).
- **Auditoria**: §2 passo 4; o painel de auditoria do portal não muda.
- **TOTP** (backlog, ADR 0031 "Alternativas"): quando voltar, entra como 2ª etapa **só** no destino `plataforma`, dentro do mesmo
  `/login` (resposta `destino: 'plataforma', etapa: 'otp'`); nada desta emenda o impede.
- **Cloudflare Access** no host `config.` (mitigação da ADR 0031) perde o sentido com o corte do host; o risco "senha do super-admin
  vazada" volta a depender só da senha, do bloqueio e da auditoria até o TOTP. Registrado na Emenda 2.

## 4. Web (`apps/web`, engenheiro-apps)
| Arquivo | Mudança |
|---|---|
| `components/login-screen.tsx`, `lib/session.ts` | `pedirEntrada` → `POST /v1/auth/entrar`; `destino: 'bko'` grava como `salvarSessaoReal`; `destino: 'plataforma'` grava com `salvarSessaoPortal` e vai ao Início da Plataforma; `safeNext` por destino (§3). Lê também o fim de sessão do portal (`consumirFimDoPortal`). Nenhum texto sobre "outro endereço" ou "time Macuxi". |
| `lib/portal-sessao.ts`, `lib/portal.ts` | `ENTRADA_DO_PORTAL` = `/login`; `CAMINHO_*` passam a `/plataforma/...`; o `noPortal` vira `naPlataforma`. Regras puras novas de redirecionamento (abaixo). |
| `proxy.ts` | 308 de `/config/entrar` → `/login` (mantém `next` seguro), `/config` → `/plataforma/empresas`, `/config/<x>` → `/plataforma/<x>` (com o mapa do EQ1-A para `empresa/*?empresa=<id>`), host `bko.`/`config.` → `https://fdv.<domínio>` + caminho traduzido; CSP estrita em `/login` e `/plataforma/*`. |
| `app/config/**` (15 páginas) | **saem** no 4b: o proxy redireciona antes de chegar a elas; o e2e confere o 308. |
| `app/(plataforma)/plataforma/**` (novo grupo de rotas) | as telas de hoje do portal, com o `layout.tsx` da `GuardaPortal` + `CascaDoPortal` (EQ1-A); sem sessão manda ao `/login`. Fica fora do `(bko)/layout.tsx` (o `AppShell` exige sessão de tenant). O segmento estático `plataforma` vence o `(bko)/[...caminho]`. |
| `components/portal/guarda*.tsx`, `vigia` | sem sessão / fim da sessão → `/login` (com o motivo, como o BKO). |
| `app/config/entrar`, `escolher-empresa`, `tela-escolher-empresa.tsx` | saem com o PR 4b. |
Menu: o super-admin recebe `gruposDoPortal('super_admin')` = só Plataforma (EQ1-B), montado da **sessão do portal**, sem
`/v1/me/modulos`; o tenant recebe o menu do perfil × licença (`montarGruposMenu`), nunca Plataforma. Paridade T-0165 (Master,
Administrador, Analista) é do tenant e não muda: o login só escolhe a sessão.

## 5. Mudança no EQ1 (`docs/desenho/T-0224.md`, seção "EQ1 — casca única", hoje só no branch do desenho)
A aplicar pelo engenheiro-software no próprio branch do EQ1 (`nuvem/T-0224-engenheiro-software-desenho`) ou, se ele já tiver
merge, num PR de docs depois deste:
- **PE1 → SIM (decidida pelo dono do produto, 01/12 ~07h50)**: login único em `/login`; `/config/entrar` sai. A frase "sessões
  separadas, sem ADR nova" passa a "sessões separadas, um login (Emenda 2 da ADR 0031)".
- **EQ1-A, tabela de rotas**: o prefixo passa de `/config/*` para `/plataforma/*` (o motivo "CSP pelo caminho" vale para
  `/plataforma/*`); `/config/escolher-empresa` sai (§1.2); `/config/entrar` → `/login`; `/config` (raiz) → `/plataforma/empresas`.
- **EQ1-A, `ClienteVaiAoBko`**: o admin do cliente não entra mais no portal; as três telas vão ao BKO (§1.3).
- **EQ1-B, tabela**: a linha "Admin do cliente no portal (transitório)" vale só até o fim do transitório (§1.3).
- **EQ1-F, testes de permissão**: "digitando `/config/*` com a sessão do BKO na aba (vai ao `/config/entrar`)" passa a
  "digitando `/plataforma/*` com a sessão do BKO (vai ao `/login`)".

## 6. Dados
**Sem migração.** `plataforma.super_admin` e `core.usuario` continuam separadas (como no ERP: conta da plataforma × usuário do
tenant). `sa_contas_para_login` já devolve super-admin e admins; a lista de `sa_*` e o kit do Conector não mudam (sem PR conjunto).
Pergunta ao banco-dados (recado, 20 min): confirmar que a auditoria de `sa_contas_para_login` aceita a `rota` nova sem mudança.

## 7. Testes
- **Unidade (modulo-core)**: `decidirEntrada` (super ok; tenant ok; os dois; nenhum; tenant 403/410/423; super ok + tenant 423 →
  plataforma), contagem única de falha, tempo constante (as duas conferências chamadas sempre), CSRF exigido.
- **DB (modulo-core, Postgres local)**: `auth/entrar` com super-admin real e com usuário de tenant; super-admin com o mesmo e-mail
  de um usuário de tenant → plataforma; auditoria gravada com a rota nova.
- **SDK**: `app+portal` só no core e só em `auth/entrar`.
- **Web (engenheiro-apps)**: `safeNext` por destino; mapa de redirecionamentos de `/config/*`, `/config/entrar?next=`, hosts
  `bko.`/`config.`; CSP em `/login` e `/plataforma/*`; login grava a sessão certa e limpa a anterior.
- **E2E (testes, 1366 × 768 e 390 × 844, Chromium e WebKit)**: super-admin em `/login?next=/bko` → Início da Plataforma com só o grupo
  Plataforma; admin, Master e Analista (T-0165) → BKO com o menu do perfil; vendedor → mensagem do perfil; `/config/entrar`,
  `/config/empresas`, `config.`/`bko.` → 308 para `fdv.`; sem sessão em `/plataforma/empresas` → `/login`.
- **Multi-tenant e permissão**: token do super-admin em rota de tenant → 401; token de tenant em `/v1/plataforma/*` → 401; usuário
  do tenant digitando `/plataforma/*` → `/login`, sem ver `nav-grupo-plataforma`; senha errada não revela qual conta existe (mesmo
  status, mesmo texto, mesma ordem de grandeza de tempo).

## 8. Ordem dos PRs (um PR por dono)
Estado conferido em 01/12 ~08h: **T-0222 e T-0223 sem código no `main`**; o EQ1 só em desenho (branch acima, sem merge).
1. **Este desenho + Emenda 2 da ADR 0031 + notas nas ADR 0029 e 0071** (engenheiro-software, docs).
2. **SDK `app+portal`** (engenheiro-software) — independente do EQ1; pode sair já.
3. **`auth/entrar` + contrato** (modulo-core), depois do 2.
4. **4a — login único já** (engenheiro-apps), depois do 3 e **sem esperar o EQ1**: `/login` chama `auth/entrar`; super-admin cai no
   portal de hoje (`/config/empresas`); `/config/entrar` → `/login`; hosts → `fdv.`; CSP no `/login`. Resolve o erro do dono do
   produto na próxima versão.
5. EQ1 (ordem da seção EQ1-F do T-0224: T-0222 → T-0223 → simulação EQ1 → SDK → engenheiro-apps 5a/5b).
6. **4b — `/plataforma/*`** (engenheiro-apps), depois do 5: telas do portal em `/plataforma/*` na casca única; `/config/*` → 308;
   saem `/config/entrar`, `escolher-empresa` e as páginas `app/config/**`.
7. **Páginas do admin no BKO** (modulo-core: Dados cadastrais e Licenças; modulo-integracao: Integração) e a saída do transitório
   (modulo-core no `auth/entrar`; engenheiro-apps no `ClienteVaiAoBko`). Pode correr em paralelo com 5 e 6. Fora da estimativa abaixo.
8. designer-ux (textos do login e mensagens de fim de sessão) antes do 4a; testes (e2e) → corretor-redundancias e design-de-marca →
   revisão final do engenheiro-software, a cada PR de código.

## 9. Estimativa (minutos, sem os 15%)
| Dono | Min | O quê |
|---|---|---|
| engenheiro-software | 150 | SDK `app+portal` + teste (60), ajuste do EQ1 no T-0224 (15), revisões finais dos PRs 3, 4a e 4b (75) |
| banco-dados | 20 | confirmação da auditoria (§6), sem migração |
| modulo-core | 240 | contrato, `decidirEntrada` no domain, serviço `entrar`, rota, testes de unidade e de DB |
| engenheiro-apps | 420 | 4a (180: login, sessão, proxy, hosts, CSP, testes) + 4b (240: 15 páginas para `/plataforma/*`, guarda, redirecionamentos, e2e de `apps/web`) |
| designer-ux | 60 | textos do login único e do fim de sessão; conferência das telas |
| design-de-marca | 30 | validação do login e da casca da Plataforma |
| corretor-redundancias | 45 | pareceres do 4a e do 4b |
| testes | 240 | e2e 1366/390 × 2 motores, permissões T-0165, multi-tenant |
Total: 1.205 min. Fora: o EQ1 (já estimado na T-0224) e o PR 7 (páginas do admin no BKO).

## 10. Riscos
1. **4b depende do EQ1**, que depende da T-0222 e da T-0223 (nenhuma no `main`): o 4a entrega o login único antes, com o portal
   ainda em `/config/*` (o endereço muda depois, sem o usuário digitar nada).
2. **Transitório do admin do cliente** (duas sessões na aba) até o PR 7: mais um caminho de "Sair"; coberto por teste.
3. **CSP só em `/login` e `/plataforma/*`**: o resto do BKO segue sem CSP no mesmo host onde mora o token do super-admin. Recomendo
   PR próprio do engenheiro-apps para levar a política a todo o web.
4. **Sem 2º fator e sem o Access do host `config.`** depois do corte: o super-admin fica só com a senha (risco já aceito na ADR 0031).
5. **Precedência do super-admin** sobre a conta de tenant com o mesmo e-mail e a mesma senha: o time Macuxi precisa de outro e-mail
   para testar como cliente (aviso no recado ao time).
6. **Apps Android** não mudam (`auth/login`); um super-admin no Campo/Gestão continua recusado.
