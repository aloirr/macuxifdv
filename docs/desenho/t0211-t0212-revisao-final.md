# Revisão final: sessão por inatividade (T-0211, ADR 0079) e cópia da chave de API (T-0212, ADR 0080), v1.0.44

Revisor: `engenheiro-software`, 30/11/2026, à tarde (Manaus). O parecer vai ao gerente e aos donos, sem recado (a caixa de recados
não abriu nesta sessão: HTTP 403 no repositório de recados).
Diffs revistos, cada um contra a sua base (branches empilhados, todos em `origin/nuvem/v1044-*`, `origin/main` 28f0eb5a1):

| Tarefa | Branch | Head | Base usada na leitura |
|---|---|---|---|
| T-0211 | banco-dados-sessao | 55b1662 (0113 em c340aa9) | banco-dados-entrada |
| T-0211 | engenheiro-software-sessao | 2679e4f (**o meu**) | `origin/main` |
| T-0211 | modulo-core-sessao | 2afbe27 | modulo-core-entrada |
| T-0211 | designer-ux-sessao | e32fa67 (AvisoDeSessao) | designer-ux-entrada |
| T-0211 | engenheiro-apps-sessao | adee59c (VigiaDeSessao) | engenheiro-apps-entrada |
| T-0211 | testes-sessao | 5532b24 | testes-entrada |
| T-0212 | banco-dados-chave | d680c53 (0114 em ac5a5e2) | banco-dados-sessao |
| T-0212 | modulo-integracao-chave | 78ee91e | `origin/main` |
| T-0212 | engenheiro-software-chave | 49fa37f (**o meu**) | `origin/main` |
| T-0212 | designer-ux-chave | bc3afcf | designer-ux-sessao |
| T-0212 | engenheiro-apps-chave | 7d2d19f | engenheiro-apps-sessao |

Revisão de leitura: nenhum teste rodado nesta sessão. Lint, typecheck e testes são dos donos, na entrega de cada um.
Os meus dois branches foram lidos com o mesmo rigor; os achados deles estão abaixo, com o meu nome.

**Veredito T-0211: sem 🔴.** 5 🟡 (2 meus) e 6 🟢.
**Veredito T-0212: sem 🔴.** 2 🟡 (os 2 meus) e 7 🟢.

## O que foi conferido e está certo

### T-0211
- **Regra no domain com RN:** a regra está em `modules/core/domain/sessao-inatividade.ts` (`estadoDaSessaoWeb`, `avaliarUsoDaSessao`, `expiracoesDaSessao`), função pura, com teste citando RN-CORE-82. O **teto vem antes da inatividade**, como na D1. O BKO e o portal usam a mesma decisão (`fim-de-sessao.ts`, RD-3825).
- **Refresh não marca uso:** `refresh` chama `avaliarUsoDaSessao(..., marcar: 'nunca')` e a linha nova herda `iniciada_em` e `ultimo_uso_em` (`autenticacao.ts:489` e `:503`). O `renovar` do portal passa por `sessaoDoCabecalho` com `'nunca'`. O `sa_sessao_valida` virou só leitura (0113).
- **App intocado:** sem `fid` no JWT, o `autenticar` não lê nem grava nada novo, e o canal `app` não muda no refresh. O teste S6 dos `testes` prova isso: 13 h de idade e 2 h sem uso continuam renovando, sem `expira_*` no corpo e nos cabeçalhos.
- **Sem anistia:** a 0113 dá às linhas vivas sem aparelho `iniciada_em` = login e `ultimo_uso_em` = última rotação, e o 1º refresh aplica a regra (D7a). O cenário S8 cobre o teto e a inatividade dessas linhas.
- **Claim `sti` no portal:**
  - vai assinada no token e é validada como inteiro positivo;
  - só é usada quando o token já venceu ou a sessão sumiu. Assim o `SESSAO_TETO` aparece no lugar do `SESSAO_PLATAFORMA_INVALIDA`, e o token de 15 min vencido continua renovando;
  - o arredondamento para segundos antecipa o teto em menos de 1 s, sem efeito prático.
- **Erros e contratos:** o 401 sai depois do commit (a revogação persiste) e o corpo é `{ codigo, mensagem }`, sem prefixo (ADR 0078 D6). Os campos novos são aditivos e opcionais, e os códigos e textos saem do SDK (lista da D9).
- **RLS e multi-tenant:** a família é lida na transação do tenant do token. S7: o `fid` de outro tenant dá 401 e a família do outro fica intacta.
- **Segredos e log:** nenhum token, e-mail ou senha em log. O e-mail que o Entrar preenche fica só na memória da aba (`apps/web/lib/session.ts`).
- **Proxy:** o `/api-proxy` repassa todos os cabeçalhos (`apps/web/lib/cabecalho-app.ts`), então o `x-macuxi-uso` chega à API. Os `x-macuxi-expira-*` voltam pela mesma origem, sem CORS.
- **Fronteiras:** o Core importa só `@macuxi/platform-sdk`. O kit (`packages/ui`) não importa `modules/*`. O `apps/web` importa os contratos.

### T-0212
- **AES-256-GCM** (`modules/integracao/api/chave-cifra.ts`):
  - nonce de 12 bytes de `randomBytes` por registro;
  - AAD `integracao.credencial|<tenant>|<credencial_id>`;
  - tag de 16 bytes no fim do texto cifrado;
  - versão escolhida pela maior chave do segredo; a decifra devolve `null` com versão ausente, AAD trocada ou texto adulterado (com teste).
- **Formato do segredo:** `versao:base64`, 32 bytes cada, sem versão repetida. Qualquer entrada inválida = sem segredo.
- **Segredo ausente:** a geração continua e a chave sai não copiável (`chave_copiavel: false`), com um `warn` sem dado nenhum. A cópia responde 503, conforme a decisão do gerente (ADR 0080 §2).
- **Chave fora de log, URL e cache:**
  - a senha e a chave trafegam só no corpo do POST;
  - `semCache: true` na cópia, no cadastro e na geração;
  - `senha` e `chave` estão redigidas no pino (`apps/api/test/log-seguro.test.ts`);
  - o painel chama `chamarPortal` direto, fora do react-query, e o kit não guarda a chave em estado (`campo-segredo-copiavel.tsx:290`).
- **Reautenticação com limite:**
  - admin do cliente: `core.credencial_conferir@1` mais o `LimiteTentativas` (5 em 15 min, chave `copiar:<tenant>:<usuario>`);
  - super-admin: `sa_reautenticar` mais `sa_tentativa_*` (a 5ª falha bloqueia 15 min), com o `super_admin_id` conferido contra a sessão;
  - a resposta é 422 para senha errada (o portal não derruba a sessão) e 429 para bloqueio.
- **Auditoria:** a cópia grava `conector.chave_copiar` com o identificador, o prefixo e a `credencial_id`, dentro da transação, sem o valor e sem a senha.
- **RLS e acesso:** a consulta filtra `tenant_id` e a RLS da 0010 vale. A rota exige `conector.gerenciar` (só `admin`). O 404 vale para Conector de outro tenant.
- **Gatilho da 0114:** revogada ou apagada = as três colunas nulas, no `before insert or update`. Os CHECKs são de tudo ou nada e do formato. O `macuxi_leitura` não lê `chave_cifrada` nem `chave_nonce`.
- **Numeração:** a 0114 depende da 0111 e da 0113, que estão no mesmo branch, e da 0110 e da 0112, que estão em outras frentes. O `migrarUp` aplica as pendentes em ordem e aceita lacuna (`db/src/migrador.ts:110-139`). A ordem de merge fica abaixo.
- **Domain com RN:** `avaliarCopiaChave` (RN-INT-23) decide `chave_nao_copiavel` para credencial ausente, `anterior`, revogada ou sem cifra.

## 🔴 Bloqueiam

Nenhum.

## 🟡 Corrigir antes do merge

### T-0211

1. **modulo-core:** `modules/core/api/repositorio.ts:232` (`sessaoWebDaFamilia`) e `modules/core/api/autenticacao.ts:489`.
   - **Problema:** corrida entre o "Continuar" e uma rotação do refresh. O `marcarUsoDaFamilia` (`:242`) grava o uso nas linhas não revogadas que o comando enxerga. Se uma rotação concorrente (outra aba, ou o `conferir` do vigia) leu a linha antiga antes e insere a nova depois, a linha nova nasce com o `ultimo_uso_em` antigo. Em READ COMMITTED, o `update` do "Continuar" não vê a linha inserida depois do início do comando. O uso do "Continuar" se perde na linha viva, e a pessoa cai na hora antiga com `SESSAO_INATIVA`, mesmo tendo clicado.
   - **Correção:** ler o último uso como `max(ultimo_uso_em)` das linhas não revogadas da família, tanto no `sessaoWebDaFamilia` quanto no refresh, antes de copiar para a linha nova. A marca já fica na linha usada, então o máximo da família recupera o valor. Teste: marcar o uso na linha usada depois da rotação, e o `autenticar` tem de enxergar esse uso.
2. **engenheiro-apps:** `apps/web/lib/vigia-sessao.ts:112` e `:128`.
   - **Problema:** o `conferir` do fim do prazo dispara mesmo com o "Continuar" em curso (só olha o `conferindo`). Se a resposta do refresh chega depois da do "Continuar" com as expirações antigas, o vigia vê `restanteMs <= 0` e encerra a aba localmente (`clearSession`), embora o servidor tenha aceitado o "Continuar". Isso acontece no clique dado nos últimos segundos.
   - **Correção:** não conferir enquanto `estado.continuando`, e o `continuar` esperar o `conferir` em curso. Teste com relógio falso: "Continuar" a 1 s do fim, com o refresh respondendo por último.
3. **engenheiro-software (meu):** ADR 0079 D3.
   - **Problema:** o logout agora derruba o acesso de 15 min. O `autenticar` devolve `null` quando o token tem `fid` e a família não tem linha viva (`autenticacao.ts:557`). Logout, reuso de refresh, troca de senha e corte por inatividade derrubam na hora também o acesso já emitido. O efeito é bom para a segurança, mas não está na ADR: a D3 diz "Logout ... ficam como estão".
   - **Decisão registrada aqui:** **aceito**. É o comportamento esperado de "Sair", vale só no canal `web` e custa só a leitura que a D3 já faz.
   - **Correção:** acrescentar à D3, no `engenheiro-software-sessao`, a frase "com `fid`, família sem linha viva = 401 `SESSAO_INVALIDA`: o logout e a revogação derrubam também o acesso de 15 min do BKO".
4. **engenheiro-software (meu):** `packages/platform-sdk/src/web/session.ts:314` (`guardarExpiracoesDaSessao`).
   - **Problema:** a última resposta vence, mesmo quando traz uma expiração de inatividade **menor** do que a guardada. Uma resposta lenta, de um refresh que leu antes do "Continuar", faz o aviso voltar. Sem o 🟡1 corrigido, isso também derruba a aba.
   - **Correção:** com o mesmo `tetoEm`, guardar a maior `inatividadeEm` (no servidor, o último uso só cresce). O fim real chega pelo 401, que não depende disso. O mesmo vale para o `guardarExpiracoesDoPortal` do engenheiro-apps; a correção do portal fica com ele, por recado do gerente.
5. **banco-dados e testes** (premissa da 0113): `db/migrations/0113_core_sessao_inatividade.up.sql:52`.
   - **Problema:** "linha viva sem aparelho = BKO". O S9 prova a premissa para o Campo e o Gestão de hoje, mas não para uma família de app aberta por um APK antigo sem `dispositivo_id` no login. Essa família viraria `web` e cairia no teto de 12 h. O app trata o 401 como fim de sessão: a pessoa teria de entrar de novo, com pendências na fila.
   - **Correção:** antes do deploy, contar em produção as linhas vivas sem aparelho cujo usuário só tem perfil de app (vendedor ou promotor), sem dado pessoal na saída. Se a conta não der zero, restringir o `update` do legado aos perfis que entram no BKO. O resultado entra no roteiro do `testes`.

### T-0212

6. **engenheiro-software (meu):** `scripts/deploy/producao/env.modelo:10`.
   - **Problema:** o modelo não tem `MACUXI_HUB_CHAVE_CIFRA=`, mas o `preparar-vm.sh` já gera a variável. O modelo é a lista de nomes do `.env` da VM.
   - **Correção:** acrescentar a linha, com o comentário "versao:base64, 32 bytes; nunca regenerar; rotação = nova versão na frente", no mesmo branch `engenheiro-software-chave`.
7. **engenheiro-software (meu):** ordem do meu PR.
   - **Problema:** o `engenheiro-software-chave` saiu do `origin/main` e importa `ReautenticarAdmin` e as opções `cifra` e `reautenticar` de `criarModuloApiIntegracao`, que só existem no `modulo-integracao-chave`. Sozinho, o typecheck do meu PR falha.
   - **Correção:** abrir o meu PR só depois do merge do `modulo-integracao-chave`, com `merge origin/main` no branch e o typecheck rodado na sessão antes do push.

## 🟢 Sugestões (não seguram o lote)

### T-0211
1. **engenheiro-apps:** `apps/web/lib/vigia-sessao.ts`, `encerrar` pelo relógio. Sem rede, ou com o mesmo prazo, a aba limpa a sessão sem revogar a família. O servidor recusa no próximo uso, então não há falha de segurança. Mesmo assim, chamar o `encerrarSessaoWeb` (ou o `sair` do portal) quando houver rede apaga o cookie na hora.
2. **engenheiro-software (meu):** `apps/api/src/app.ts:524`. No caminho "token do portal numa rota sem a opção" (que só serve para a auditoria), o `autenticarPortal` agora pode marcar uso e revogar numa requisição que vai ser recusada. Passar uma variante que só confere, sem marcar.
3. **modulo-core:** o 401 de "família sem linha viva" é `SESSAO_INVALIDA`, e o navegador tenta um refresh, que também falha. Não muda nada para o usuário; só vale registrar no doc do módulo.
4. **engenheiro-apps / designer-ux:** o Esc do aviso faz o mesmo que o botão, então no aviso de inatividade o Esc vale como "Continuar" e conta como uso. A regra está na spec; só vale confirmar com o designer-ux que é a intenção.
5. **banco-dados:** a 0113 classifica o legado por `dispositivo_id`; o down perde o canal. Já está documentado; nada a fazer além do 🟡5.
6. **Todos:** os commits da T-0209 `4f402f924` (banco-dados) e `80b348c93` (designer-ux), que vêm junto nos branches empilhados, têm o `Agente:` separado do bloco final de trailers por uma linha em branco. O `git interpret-trailers` não o enxerga. Esses commits já foram revistos na T-0209; se o CI da governança ler trailers pelo git, o PR desses donos precisa conferir isso antes do push.

### T-0212
7. **modulo-integracao ou banco-dados:** `modules/integracao/api/bko-conectores.ts:277`. Quando a chave `atual` vira `anterior`, a cifra fica guardada, embora o domain nunca deixe copiar uma `anterior`. Apagar a cifra nessa troca (no `update` ou no gatilho da 0114, `:38`, com `new.papel = 'anterior'`) reduz o que fica decifrável no banco.
8. **engenheiro-software (meu):** `apps/api/src/reautenticar-admin.ts:33`. No caminho do admin do cliente, um erro na conferência sobe como 500, sem passar pelo `catch` que vira `indisponivel`. Envolver no mesmo `try` para responder 503, como diz a ADR 0080 §6.
9. **engenheiro-software (meu), ADR 0080 §6:** a API aceita a cópia também com o token do BKO de um `admin`. A senha é pedida de novo; só a tela do BKO não mostra o botão. Registrar na ADR que "pelo portal" é regra da tela, e não da rota.
10. **modulo-integracao:** o `LimiteTentativas` fica em memória por processo, como na RN-INT-16, e se perde num reinício ou com mais de uma réplica. Para o admin do cliente, o `credencial_conferir` roda na transação que o 422 desfaz. Se ele contar falhas no banco, a conta se perde no rollback, e o limite em memória é o que vale. Aceitável na v1.0.44 (uma réplica); registrar.
11. **modulo-integracao:** não há rotina de rotação (re-cifrar com a versão nova). Pela ADR, a versão antiga só sai depois de "Gerar nova chave" em todas as credenciais dela. Um script `scripts/` de re-cifra, com recado ao engenheiro-software, fecha a rotação sem depender dos clientes.
12. **designer-ux:** `campo-segredo-copiavel.tsx:290`. O `clipboard.writeText` roda depois do `await` da API, e o Safari pode recusar por perda do gesto do usuário. O caso já cai no toast "Não deu para copiar. Tente de novo.". Se o ERP tiver o mesmo campo, conferir a solução de lá (ADR 0080 §9).
13. **Pendência do dono do produto (governança, `.github/`):** a variável `MACUXI_HUB_CHAVE_CIFRA`:
    - já é gerada pelo `preparar-vm.sh`, que o `producao-publicar.yml` roda a cada deploy (idempotente, nunca regenera);
    - o `api` a recebe pelo `env_file: .env` do `compose.yml`;
    - falta a conferência dela nas listas de variáveis do `stack-isolado.yml` (linhas 95 e 335);
    - o worker também recebe o `.env` inteiro e, com ele, o segredo, sem precisar (o mesmo já vale para o pepper).

## Ordem de merge

Antes de tudo: os PRs da T-0209 (entrada) e a 0110 e a 0112 das outras frentes, como diz a ADR 0079.

1. **PR conjunto `alexandre/migracao-sessao-inatividade`** (dono do produto): a 0113 (`banco-dados-sessao`) com o `db/testes/funcoes-sa.ts` e o `tests/integracao/banco/conformidade.test.ts` (`testes-sessao`). Ele muda a lista `sa_*` (R-20261115-171000). O 🟡5 é conferido antes.
2. **engenheiro-software-sessao** (SDK e `apps/api`), com o 🟡3 e o 🟡4.
3. **modulo-core-sessao**, com o 🟡1. Ele lê as colunas da 0113 e importa as constantes do passo 2.
4. **designer-ux-sessao**, depois **engenheiro-apps-sessao** (com o 🟡2).
5. **banco-dados-chave** (0114). Já traz a 0111 e a 0113 por merge, então entra depois do passo 1, com `merge origin/main`.
6. **modulo-integracao-chave**. Grava as colunas da 0114.
7. **engenheiro-software-chave** (com o 🟡6 e o 🟡7), depois do passo 6.
8. **designer-ux-chave**, depois **engenheiro-apps-chave**.
9. A RN-INT-23 e a RN-CORE-82 no doc 03 (gerente-projetos), no mesmo lote.

Os diários (`.coord/diario/*.md`) e o `docs/decisoes/README.md` recebem linhas no fim em quase todos os branches. Quem entra depois resolve o conflito de texto com `merge origin/main`, sem rebase.
