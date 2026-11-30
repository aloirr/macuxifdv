# T-0209 + T-0204 (v1.0.44) — revisão final do engenheiro-software

- **Data**: 2026-11-30 (Manaus)
- **Referência**: ADR 0078 (`docs/decisoes/0078-login-so-com-email-e-senha.md`), regras inegociáveis do `CLAUDE.md`.
- **Diffs revisados** (`git diff origin/main...<sha>`):

| Branch `nuvem/v1044-*-entrada` | SHA | Dono |
|---|---|---|
| banco-dados | 8576dc5 | banco-dados |
| modulo-core | d84528f | modulo-core |
| modulo-integracao | f756cf1 | modulo-integracao |
| engenheiro-apps | cdf5648 | engenheiro-apps |
| designer-ux | 495de13 | designer-ux |
| testes | 82e8b74 | testes |
| engenheiro-software | cadd6ab | engenheiro-software |

**Veredito: sem 🔴.** Há 2 🟡 de código e 1 🟡 de integração (a ordem de merge). A rodada de delta do testes, sobre os SHAs
da regra 12, continua sendo condição do lote.

## 🔴 Bloqueia

Nenhum.

## 🟡 Corrigir antes do lote

**🟡1. Limite do login só por IP + e-mail: um IP tenta contra quantos e-mails quiser.**
- Onde: `modules/core/api/index.ts:76`, `:105`, `:135` e `:143` (o `chaveDoEmail` no limite da plataforma) e
  `modules/core/api/limite-login.ts:42` (`chaveDeLogin`).
- Dono: modulo-core.
- Problema: antes, a chave era IP + código da empresa. Com o código conhecido, um IP tinha no máximo 300 tentativas em 5 min
  contra todos os e-mails da empresa. Agora as duas chaves levam o e-mail. Um IP faz 10 falhas por e-mail, sem teto. Isso deixa
  o *password spraying* (uma senha comum em muitos e-mails) sem limite por IP, e o bloqueio por tentativas do usuário (RN-CORE-01)
  não pega esse padrão.
- A falha é minha: a ADR 0078, D3.1, só trocou a chave.
- Correção: um segundo `LimiteDeFalhas` em `autenticacao.ts`, só por IP. Ele conta só falhas (o acerto não consome), então quem
  divide o túnel e entra certo não é afetado. Teto sugerido: 100 falhas em 5 min. Ele é conferido junto do `chaveDeLogin` e
  responde o mesmo 429 `MUITAS_TENTATIVAS`. O teste: um IP com 101 e-mails diferentes e senha errada; a 101ª tentativa leva o 429.
  O teto de 300 por IP + e-mail do `index.ts` pode ficar.
- Junto com a correção, acrescento uma linha em D3.1 da ADR 0078.

**🟡2. Criar a empresa no portal com o e-mail do admin já usado em outra empresa dá 500, e não o 409 da ADR.**
- Onde: `apps/api/src/plataforma.ts:391-395` (`criarEmpresaNoPortal`, `catch` do `dep.fonte.provisionar`).
- Dono: engenheiro-software (eu).
- Problema: a ADR 0078, D4, diz que o 23505 do admin inicial vira 409 `USUARIO_EMAIL_EM_OUTRA_EMPRESA`, mas só o caso
  `ehSemAdminNaEmpresaNova` é traduzido. Hoje o `insert into core.usuario` da `sa_provisionar_tenant` bate no
  `usuario_email_global_uk` e chega ao tratador como "erro não tratado". Nenhum dado fica gravado (a transação volta), e o
  `serializarErro` não registra o `detail` com o e-mail. O super-admin, porém, vê "Erro interno" em vez da frase da ADR.
- Correção: no mesmo `catch`, `code === '23505' && constraint === 'usuario_email_global_uk'` passa a responder
  `ErroHttp(409, CODIGOS_USUARIO.emailEmOutraEmpresa, MENSAGEM_EMAIL_EM_OUTRA_EMPRESA, { campo: 'admin' })`, com
  `@macuxi/core/contracts` (fronteira permitida). O teste fica em `apps/api/test/`, com a fonte falsa lançando o 23505.
- Vai num commit meu no mesmo branch, depois do Core no `main` (as constantes são do Core). O testes repete o E4 pelo portal.

**🟡3. Integração: os branches não compilam um sem o outro, e a 0111 depende da 0110.** Veja a seção "Ordem de merge".

## 🟢 Sugestões (não seguram o lote)

1. **Tempo do 401** (`modules/core/api/autenticacao.ts:200-208` e `:211-241`; modulo-core).
   - Conferido: as duas conferências argon2id rodam em todos os caminhos. São eles: sem empresa, empresa encerrada, usuário
     ausente, senha errada e empresa suspensa com senha errada.
   - Sobra uma diferença pequena. O caminho do e-mail existente abre o `comTenant`, lê o usuário, grava a auditoria e as
     tentativas; o do e-mail inexistente não. São milissegundos, contra dezenas do argon2, e com o limite por e-mail.
   - Sugestão: registrar isso como risco residual na ADR (eu faço junto com o 🟡1) ou igualar o custo com um `semTenant` vazio.
2. **Defesa do consumidor do ERP** (`modules/core/api/consumidores-erp-vendedor.ts:32`; modulo-core).
   - O SAVEPOINT está correto: o consumidor roda na transação do `comTenant`, só o 23505 do `usuario_email_global_uk` é
     engolido e o log leva só o `external_id`.
   - Falta só a prova com Postgres real: o teste usa um banco falso. O nome do índice no 23505 já está provado em
     `db/testes/usuario-email-global.db.test.ts:120`.
   - Sugestão: um caso `.db.test.ts` com o consumidor direto (sem o Hub).
3. **Código de erro de linha fora do padrão** (`modules/integracao/contracts/lote.ts:148`; a ADR é minha).
   - `VENDEDOR_EMAIL_EM_OUTRA_EMPRESA` está em maiúsculas entre códigos em minúsculas (`registro_invalido`, …).
   - Fica assim, porque foi o que a ADR fixou e já está no OpenAPI e no guia do Hub. Um código novo não troca o padrão sem
     versão.
4. **Comentário do down** (`db/migrations/0111_core_usuario_email_global.down.sql:1`; banco-dados).
   - "volta ao catálogo da 0110": a lista restaurada é a da 0010. A 0110 (fotos) não toca no `lote_linha_erro`.
   - Sugestão: trocar para "da 0010".
5. **Atalho no domínio** (`modules/core/api/autenticacao.ts:243`; modulo-core).
   - `decidirAposSenhaCerta(tenant.status, true)` é chamado com o `true` fixo. A função de domínio já cobre a senha errada, mas a
     API não usa esse ramo.
   - Funciona assim. A sugestão é passar a decisão inteira ao domínio quando o arquivo for mexido de novo.

## Itens conferidos sem achado

- **Ordem do D3**:
  - limite → `tenant_por_email` → sem empresa ou encerrada: 2× argon2 contra hash nulo e 401;
  - sob o tenant: sempre 2× argon2, e a senha errada dá 401 com a contagem, também na empresa suspensa;
  - senha certa com a empresa suspensa: 403 `EMPRESA_SUSPENSA`, com auditoria `empresa_suspensa`, sem sessão e sem
    `ultimo_login_em`, antes do bloqueio, do aparelho, do perfil, da senha vencida e da senha a trocar;
  - o "Crie sua senha" passa pelo mesmo `entrar`;
  - regra em `domain/entrada-por-email.ts` com teste RN-CORE-32 (status desconhecido = e-mail inexistente).
- **Enumeração**:
  - o Esqueci responde 202 `{}` em todos os caminhos e calcula o hash antes da busca;
  - empresa não `ativo`, usuário inexistente, inativo ou bloqueado: nada é enviado;
  - a frase de confirmação é uma só (`MENSAGEM_ESQUECI_SENHA`); a `confirmacaoNoApp` só aparece para quem já está dentro.
- **`tenant_por_email` e `email_em_outra_empresa`** (0111):
  - SECURITY DEFINER e `stable`, com `search_path = pg_catalog, plataforma, pg_temp`;
  - `revoke all from public` e EXECUTE só ao `macuxi_app`, com teste dos papéis;
  - o retorno é só `(tenant_id, status)` ou o booleano;
  - a leitura entre tenants vem da política `manutencao` (0031), que o dono herda; a migração recusa um migrador sem ela antes
    de contar;
  - a conferência aborta só com o número, testada com dois tenants;
  - o provisório e o apagado ficam fora da unicidade, e o predicado das funções é o mesmo do índice parcial.
- **Corrida 23505 → 409**: o `traduzirErroDeBanco` de `modules/core/api/usuarios.ts` mapeia o `usuario_email_global_uk`. A
  conferência `email_em_outra_empresa` vem depois da conferência na mesma empresa, como na ADR, e o provisório fica fora.
- **Contrato**:
  - `codigo_empresa` vale `z.string().max(40).optional()` dentro do `.strict()` nas três rotas e é ignorado (não chega ao
    `entrar`);
  - E7 do testes: um código errado ou fora do formato não muda nada;
  - as respostas, o JWT e o refresh não mudam;
  - `tenant.codigo` vem do `tenant_da_sessao()` (0052), depois da senha.
- **Sessão antiga**:
  - app: `apagarChaveLegadaDoCodigo` só remove `fv:codigo_empresa`, nunca lança, e `fv:session` e os tokens não mudam;
  - BKO: `esquecerCodigoDaEmpresa` só remove `macuxi.web.codigo_empresa`, e o e2e usa uma sessão antiga com `codigoEmpresa`;
  - E6 do testes: o JWT e o refresh de antes continuam valendo.
- **Dado pessoal em log**: nenhum log novo leva e-mail. Os únicos são `external_id`, `lote_id`, `entidade` e `codigo`, no Core
  e no Hub. O pino serializa o erro do Postgres sem o `detail`.
- **Fronteiras**:
  - `modules/integracao/domain/vendedor-email.ts` importa só `@macuxi/core/contracts` (`SUFIXO_EMAIL_PROVISORIO` passou do
    domain do Core ao contracts, como fonte única);
  - o teste do Core usa `@macuxi/ui/mobile/puro` (pacote);
  - `packages/ui` não importa módulo;
  - nenhum módulo lê tabela de outro schema.
- **Licença e perfil**: nenhuma rota nova. As rotas públicas de auth seguem com o limite, e o cadastro segue com a checagem de
  admin.
- **E-mail** (meu branch): `codigo_empresa` é opcional e ignorado nos dados, só para as mensagens já na fila; a linha
  "Código da empresa" saiu do corpo; nenhum chamador manda o código.
- **Donos**: cada arquivo dos 7 diffs está no caminho do dono do branch (`node scripts/coord.mjs dono`), e todos os commits
  levam o `Agente:` do dono.

## Ordem de merge

Dependências de compilação conferidas nos diffs:

- O Core apaga `validarLoginNovo` e `MENSAGEM_CODIGO_EMPRESA`, que o `main` usa em `apps/web/components/login-screen.tsx` e
  `apps/web/components/menu-usuario.tsx`. Os shells novos importam `MENSAGEM_EMPRESA_SUSPENSA` e o kit de `packages/ui`.
  **Core e engenheiro-apps não compilam um sem o outro.**
- O teste `modules/core/contracts/mensagens-sem-prefixo.test.ts:2` importa `temPrefixoDeAviso` de `@macuxi/ui/mobile/puro`,
  que só existe no branch do designer-ux.
- O Core para de mandar `codigo_empresa` nos dados do e-mail, mas no `main` o campo é obrigatório em
  `packages/platform-sdk/src/email/modelos.ts`. O meu branch o torna opcional.
- A Integração importa `MENSAGEM_EMAIL_EM_OUTRA_EMPRESA` e `SUFIXO_EMAIL_PROVISORIO` do `@macuxi/core/contracts` novo.
- **0111 × 0110:**
  - `db/testes/estatico.test.ts:266` espera `nomes[110] = 0111`, o que só vale com a 0110 no `main`;
  - o mesmo arquivo conflita com o branch `nuvem/v1044-banco-dados-fotos-cliente`: as duas linhas novas saem da mesma âncora
    (a da 0104), e as duas frentes mexem na mesma linha da lista SECURITY DEFINER (`:925`);
  - também há mudanças nas duas frentes em `docs/banco/plataforma.md` e `modules/core/db/nuvem.ts`, em trechos diferentes.

Recomendação:

1. **Primeiro a 0110** (`nuvem/v1044-banco-dados-fotos-cliente`), no fluxo normal dela.
2. Depois, o **banco-dados** traz o `main` para o branch da entrada com `git merge origin/main`, sem rebase, e resolve o
   `estatico.test.ts`:
   - as duas linhas `nomes[109]`/`nomes[110]`;
   - a lista SECURITY DEFINER com as 4 funções (`arquivos_descartados`, `marcar_bytes_removidos`, `tenant_por_email` e
     `email_em_outra_empresa`);
   - os comentários das duas.
   
   Depois roda `db/testes` com Postgres local.
3. **Um PR conjunto `alexandre/v1044-entrada`** com os 7 branches, no mesmo conjunto que o testes validou no ambiente
   integrado. Motivo: Core e shells compilam só juntos, e o "um dono por branch" só deixa PR com mais de um dono em
   `alexandre/*`.
   - Se o gerente preferir PRs separados, a única sequência em que cada CI fica verde é:
     1. banco-dados;
     2. designer-ux;
     3. engenheiro-software;
     4. **modulo-core + engenheiro-apps juntos** (um `alexandre/*` só para os dois);
     5. modulo-integracao;
     6. testes.
   - Em qualquer caso, o banco-dados entra antes de tudo, porque o Core chama `tenant_por_email` e `email_em_outra_empresa`.
4. O 🟡2 (meu) entra depois do Core, como commit próprio no meu branch, ou no mesmo PR conjunto, se ainda não tiver ido.
