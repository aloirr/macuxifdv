# ADR 0029 — Super-admin de plataforma: identidade fora dos tenants, 2º fator TOTP, sessão curta e auditoria total

- **Status**: **aceita com condição** em 2026-11-06 pelo Alexandre (R-20261106-182000, item 3). Condição: **antes do 1º cliente
  real**, as funções `plataforma.sa_*` passam para um papel de banco próprio (`macuxi_portal`), usado só pela API do portal, e o
  `macuxi_app` deixa de conseguir abrir sessão de super-admin (Decisão §8). Caminho: T-0091 (desenho
  [docs/desenho/T-0091.md](../desenho/T-0091.md)). Até lá, a produção liga só com o tenant de teste.
- **Parcialmente substituída** em 2026-11-07 pela [ADR 0031](0031-portal-so-email-e-senha.md) (decisão do dono do produto, T-0093):
  saem o §2 (primeiro acesso por convite), o §3 (TOTP obrigatório e a dependência `qrcode`), o `amr=["pwd","otp"]` e o "2º fator"
  do §4 e o mínimo de 12 caracteres da senha (agora RN-CORE-32 para todas). O portal entra só com e-mail e senha, também para o
  admin do cliente, e o super-admin nasce pelo deploy. Continuam valendo o §1, a sessão curta do §4, o bloqueio, os §5 a §8.
- **Data**: 2026-11-06
- **Tarefa**: T-0087 (desenho: [docs/desenho/T-0087.md](../desenho/T-0087.md))
- **Autor**: engenheiro-software
- **Base**: T-0083 §1 e §8 (a tela do operador pedia ADR própria), ADR 0006 (login do tenant), ADR 0013 (chave do Conector), ADR 0028
  (host `config.` no mesmo serviço do BKO), mensagem do Alexandre de 05/11 21h50

## Contexto
O portal `config.macuxifdv.com.br` deixa a Macuxi (o Alexandre) criar a empresa cliente e carregar a base dela sem linha de comando. Quem
usa o portal não é usuário de nenhum tenant: precisa enxergar todos e criar tenant novo, algo que o `macuxi_app` não faz (a
`provisionar_tenant` da T-0083 não tem grant a ele). É o acesso mais poderoso do produto e fica na internet.

## Decisão
1. **Identidade própria, fora dos tenants**: `plataforma.super_admin` (sem `tenant_id`, como `plataforma.tenant`; exceção à regra 5
   registrada aqui). RLS ligado e forçado **sem política** para `macuxi_app`; todo acesso por funções `SECURITY DEFINER` pequenas, com
   `search_path` fixo, grant só ao `macuxi_app` (nunca ao `macuxi_worker`) na 0035; **com a T-0091, só ao `macuxi_portal`** (§8). `PERFIS` não muda: o super-admin não é perfil de tenant.
2. **Primeiro acesso por convite secreto**: só com **zero** super-admins e com o `MACUXI_SUPERADMIN_CONVITE` (≥ 32 caracteres, secret do
   environment `PRODUCAO`), conferido em tempo constante. Depois do primeiro, a rota responde 410 para sempre. Novos super-admins e a
   redefinição do 2º fator ficam para um comando com a conexão de administração (fora da T-0087).
3. **2º fator TOTP obrigatório** (RFC 6238, SHA-1, 6 dígitos, 30 s, janela ±1, sem reuso do mesmo passo). Segredo de 20 bytes cifrado com
   AES-256-GCM (`MACUXI_CHAVE_TOTP`; AAD = id do super-admin). 10 códigos de recuperação de uso único, só o SHA-256 guardado. Implementado com
   `node:crypto`; a única dependência nova é o gerador de QR no apps/web (`qrcode`, JS puro, MIT), aceita por esta ADR.
4. **Sessão curta e revogável**: JWT com **segredo próprio** (`MACUXI_JWT_SEGREDO_PLATAFORMA`), `aud=macuxi-plataforma`, `sid`,
   `amr=["pwd","otp"]`, 2 h renováveis com uso (eram 15 min; Emenda 1), teto de 8 h. A sessão é conferida no banco **a cada requisição** (revogar vale na hora).
   5 falhas → bloqueio de 15 min. O token fica no `sessionStorage` da origem `config.` (o BKO, outra origem, nunca o lê).
5. **Rota de módulo opta pelo super-admin** (`RotaModulo.superAdmin: 'aceita' | 'exige'`), com o tenant no cabeçalho `x-macuxi-tenant`.
   A API monta um usuário `admin` do tenant com os módulos **licenciados ao tenant** e `ctx.superAdmin`; licença, Zod e RLS continuam
   valendo; ação/perfil do manifesto e carteira não (a opção da rota é a autorização). Rota sem a opção recusa o token (401).
   Rotas sem tenant (empresas) são da plataforma (`/v1/plataforma/*`, montadas pela API, que conhece todos os manifestos).
6. **Toda requisição do super-admin é auditada pela API** em `plataforma.auditoria_plataforma` (append-only), no fim da resposta e também
   quando recusada; login, TOTP e recuperação são auditados pelo Core na mesma tabela. Sem dado pessoal: ids, modelo da rota, status,
   contagens, `request_id`, prefixo do IP. O fato no tenant vai também à `plataforma.auditoria` dele (`usuario_id` = id do super-admin).
7. **Só no host `config.`**: o apps/web responde 404 para `/config/*` nos outros hosts. Recomendado (sem código, decisão do Alexandre):
   Cloudflare Access no host `config.` com o e-mail dele, como uma 3ª barreira.
8. **Papel de banco próprio do portal** (condição do aceite; T-0091, antes do 1º cliente real):
   - `macuxi_portal`: LOGIN, sem SUPERUSER/BYPASSRLS/CREATEDB/CREATEROLE/REPLICATION, sem grant em tabela e sem filiação; só `USAGE`
     no schema `plataforma` e `EXECUTE` nas funções `plataforma.sa_*`. `macuxi_app` e `macuxi_worker` perdem o EXECUTE (42501).
   - A API abre um 2º pool com ele, usado só nas rotas `plataforma/auth/*` (Core, marcadas no SDK), em `/v1/plataforma/*`, na
     conferência da sessão, no `sa_tenant_ativo` e na auditoria. O dado do tenant continua no `macuxi_app`, com RLS.
   - Plano B do DBaaS (ADR 0024) mantido: `CREATE ROLE` com os atributos pelo admin com CREATEROLE; papel existente só recebe `LOGIN
     PASSWORD` com verificador SCRAM (B0); nenhum superusuário, nenhum ALTER de atributo, nenhum BYPASSRLS.
   - A senha nasce na VM (`portal.env`, modo 600), lida só pelo contêiner `api` e pelo passo de papéis do deploy; o worker nunca a recebe.
   - Toda função `sa_*` nova tem EXECUTE só ao `macuxi_portal` (o teste de conformidade cobra).

## Alternativas
- **Super-admin como perfil `admin` de um tenant "Macuxi"** com poderes extras: mistura o RLS dos tenants com um acesso que atravessa
  todos; um erro de escopo vazaria dados entre clientes. Recusada.
- **Só Cloudflare Access na frente** (sem identidade própria): sem 2º fator controlado por nós, sem auditoria por ação e a API ficaria
  aberta a quem chamasse direto `api.`. Fica como camada extra, não como a proteção.
- **WebAuthn/passkey**: mais forte, mas mais código no navegador e no servidor do que cabe até 12h de 06/11. Pode substituir o TOTP depois.
- **Papel de banco próprio para o portal** (outra conexão): isolaria melhor, mas exige outro pool e outro segredo na VM no dia do deploy.
  As funções `SECURITY DEFINER` que conferem a sessão dão o mesmo efeito prático agora; revisitar quando houver mais de um operador.
  **Adotada como condição do aceite** (Decisão §8, T-0091).

## Consequências
- Três segredos novos no `.env`/`PRODUCAO`: `MACUXI_SUPERADMIN_CONVITE`, `MACUXI_CHAVE_TOTP`, `MACUXI_JWT_SEGREDO_PLATAFORMA`. Sem eles as
  rotas do portal respondem 503 (falha fechada).
- Perder o celular **e** os códigos de recuperação exige o comando de administração (procedimento a escrever com o T-0086).
- Quem marca uma rota com `superAdmin` responde por não gravar o id do super-admin em FK para `core.usuario`.
- **Até a T-0091** (0035 como está): o `macuxi_app` ganha poder de criar tenant, mas só por função que exige sessão de super-admin viva. **Limite**: a senha e o TOTP são
  conferidos no Node (a chave do TOTP fica fora do banco), então o banco não distingue o Core de quem tenha a **credencial do
  `macuxi_app`**: com ela, dá para abrir desafio e sessão de super-admin pelas funções `sa_*` sem senha nem TOTP. A proteção contra
  isso é a própria credencial (só no `.env` da VM e no secret `PRODUCAO`, nunca em log) e a trilha: toda sessão aberta grava
  `sa.sessao.aberta` (e todo tenant provisionado, `sa.tenant.provisionar`) na `plataforma.auditoria_plataforma` **pelo próprio banco**,
  append-only, que o app não altera nem apaga. Quem vazar a credencial do app já lê e grava os dados de todos os tenants pelo RLS
  (`app.tenant_id` é do app), então o portal não amplia o dano de dados; amplia a criação de tenant, que fica auditada. Fechar o
  limite pede o papel de banco próprio do portal (§8). Limite aceito só até a T-0091 e só com o tenant de teste (docs/banco/plataforma.md).
- **Depois da T-0091**: o `macuxi_app` (e uma injeção de SQL em qualquer rota de tenant, que roda com ele) não chama nenhuma `sa_*`.
  O limite passa para a senha do `macuxi_portal`, que só existe no contêiner `api` e no passo de papéis do deploy: com ela ainda se
  abre sessão sem senha nem TOTP, e a sessão continua auditada pelo banco. Fechar isso de vez pediria conferir o 2º fator dentro do
  banco (chave do TOTP no banco), o que não fazemos.
- Mais um pool na API (2 conexões; ADR 0024 item 8) e mais um segredo na VM; sem ele, o portal responde 503 e os tenants seguem.
- A `sa_provisionar_tenant` grava `plataforma.parametro` (entidade de sync) num papel que o horizonte do pull não enxerga: roda com
  `statement_timeout` abaixo da margem do horizonte (desenho T-0091 §3 item 5).

## Emenda 1 (2026-11-14) — token do portal de 2 h

- **Origem**: dono do produto, 14/11/2026, recado R-20261114-125500-alexandre ("aumente o tempo de sessao para duas horas"), com o
  print do portal `config.` em "Sua sessão terminou. Entre de novo.".
- **Decisão**: no §4, "15 min renováveis com uso" passa a **2 h (120 min) renováveis com uso** (`SESSAO_PLATAFORMA.tokenMin = 120`
  no platform-sdk). Sem uso por 2 h, o portal pede login de novo.
- **Não muda**: o teto absoluto de 8 h, a sessão conferida no banco a cada requisição (revogar continua valendo na hora), o bloqueio
  de 15 min após 5 falhas e o token no `sessionStorage` da origem `config.`.
- **Consequência**: um token vazado vale até 2 h em vez de 15 min; a revogação na hora continua, porque o banco é conferido a cada
  requisição.

## Nota de revisão (2026-12-01, T-0226)
A entrada do super-admin passa ao login único em `/login` (`POST /v1/auth/entrar`), com a mesma sessão de plataforma (§4 e §5 com
as Emendas da ADR 0031). As telas do portal saem de `/config/*` para `/plataforma/*`, na casca única do BKO (EQ1 da T-0224). O token
continua no `sessionStorage` com o prefixo `macuxi.portal.*`, agora no host `fdv.`. Detalhes: Emenda 2 da
[ADR 0031](0031-portal-so-email-e-senha.md) e [docs/desenho/login-unico.md](../desenho/login-unico.md).

## Revisão T-0224 · EQ1

A casca e o menu lateral compartilhados recebem os dados da sessão por propriedades. O portal continua usando o acesso de Plataforma, sem importar a sessão nem as consultas do BKO. O shell do BKO também não importa a sessão ou a API do portal.
