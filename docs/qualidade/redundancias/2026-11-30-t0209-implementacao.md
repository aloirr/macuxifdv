# T-0209 (critério 7) e T-0204 (critério 3), v1.0.44: parecer do corretor sobre a implementação

- **Data:** 30/11/2026, manhã de Manaus. A simulação foi aprovada pelo dono do produto em 30/11, às 08h07.
- **Base:** `origin/main` 40f57523e com merge local (`--no-ff`, sem push) de 6 branches, num ambiente fora do repositório
  (`/tmp/claude-0/corretor-t0209`). Os 6 merges entraram sem conflito:
  - `nuvem/v1044-designer-ux-entrada` @ 80b348c (kit `RodapeLegal` e `temPrefixoDeAviso` no `Notice` e no `Banner`);
  - `nuvem/v1044-modulo-core-entrada` @ cdc4b82 (contracts, api, domain e app do Core);
  - `nuvem/v1044-engenheiro-apps-entrada` @ fa98469 (`apps/mobile`, `apps/web`: entrada sem a empresa e rodapé);
  - `nuvem/v1044-engenheiro-software-entrada` @ cadd6ab (e-mail sem "Código da empresa");
  - `nuvem/v1044-banco-dados-entrada` @ 4f402f9 (0111);
  - `nuvem/v1044-modulo-integracao-entrada` @ e551e347 (recusa no lote).
- **Escopo:** só excessos, duplicidades e redundâncias. Os defeitos funcionais encontrados estão na seção "Encaminhados ao testes" e
  não foram catalogados.
- **Numeração:** a rodada anterior parou em RD-3786. O branch `nuvem/v1044-corretor-redundancias-vendas-mes` já usa de RD-3787 a
  RD-3803, por isso esta rodada começa em **RD-3804**.
- **Recados:** nenhum foi enviado, por ordem do gerente nesta rodada. Ele repassa a tabela aos donos.

## Prints

Feitos no `next dev` em modo falso, com a API do BKO respondida por rota no Playwright (401, 403 `EMPRESA_SUSPENSA` e 204 no
Esqueci). Chromium em escala 1, só para este relatório. A pílula "1 Insight" no canto é o painel do `next dev` e não faz parte do
produto. Os arquivos ficam em [2026-11-30-t0209-implementacao](2026-11-30-t0209-implementacao/):

| Arquivo | Tela |
|---|---|
| `01-bko-entrar-1366.png`, `02-bko-entrar-390.png` | BKO › Entrar: "E-mail", "Senha", "Entrar", "Esqueci a senha", a linha dos apps e o rodapé "© 2026 Macuxi" |
| `03-bko-empresa-suspensa-390.png` | BKO › Entrar com a empresa suspensa: um aviso de atenção, sem prefixo |
| `04-bko-esqueci-390.png`, `05-bko-esqueci-enviado-390.png` | BKO › Esqueci a senha: só o "E-mail"; depois, a confirmação e o "Não chegou?…" |
| `06-config-entrar-1366.png`, `07-config-erro-390.png` | Portal `config.` › Entrar e Entrar com erro: "E-mail ou senha inválidos." |

**App (Campo e Gestão):** esta sessão não renderizou. O shell Expo não tem alvo web montado aqui, e os testes de render
(`login-tela.test.tsx`) não geram imagem. O parecer do app foi feito pelo código, conferido com os PNGs aprovados da simulação
(`docs/design/simulacoes/v1044-entrada/campo-*.png` e `gestao-*.png`).

## 1. Reteste de RD-3764 a RD-3786

| RD | Situação | Evidência (no merge local) |
|---|---|---|
| RD-3764 | **corrigido** | `login-screen.tsx`: só "E-mail" e "Senha" (prints 01 e 02) |
| RD-3765 | **corrigido** | `lib/login.ts:12-21`: `esquecerCodigoDaEmpresa` apaga a chave e não guarda mais nada |
| RD-3766 | **corrigido** | `ciclo-senha.tsx:166-231`: só o e-mail (print 04) |
| RD-3767 | **corrigido** | Crie sua senha sem a prop `codigoEmpresa`; nenhuma ocorrência em `apps/web` |
| RD-3768 | **corrigido** | `menu-usuario.tsx`: saem o campo e o `pedirCodigo`; `session.ts:64` sem o `codigoEmpresa`; `app-shell.tsx` manda só o e-mail |
| RD-3769 | **aberto**, rebaixado para **baixa** | A tela "Escolha a empresa" (`portal/tela-escolher-empresa.tsx`), o "Trocar de empresa" (`portal/base.tsx:303`) e os desvios `empresas.length >= 2` (`lib/portal-sessao.ts:219,235,324,338`) continuam no código. Com a 0111, o admin do cliente tem uma empresa só, então o ramo não aparece mais na tela (ADR 0078: "a escolha de empresa fica só para o super-admin"). Sobra código que nunca roda. |
| RD-3770 | **aberto** (baixa) | A rota `escolherEmpresa` (`modules/core/api/super-admin.ts:183-195`) só serve ao admin do cliente com 2 ou mais empresas, caso que não existe mais. As `sa_*` ficam por decisão do ADR 0078 (D1). A rota e a tela da API e do web podem sair, ou o ADR registra que ficam até a tarefa do legado (no mínimo na v1.0.46). A decisão é do gerente. |
| RD-3771 | **corrigido** | `tela-login.tsx`: "E-mail" e "Senha"; sai o `propsDoCampoCodigoEmpresa` |
| RD-3772 | **corrigido** | `tela-esqueci-senha.tsx`: só o e-mail |
| RD-3773 | **corrigido** | `tela-crie-sua-senha.tsx` sem o código |
| RD-3774 | **corrigido** | `app/lib/trocar-senha.ts` e `senha.ts` sem `codigo_empresa`; o teste `trocar-senha.test.ts:47` confere |
| RD-3775 | **corrigido** | `apps/mobile/src/lib/codigo-empresa-legado.ts` apaga `fv:codigo_empresa` uma vez, em `plataforma.tsx:617`; `etapa-login.ts` sem o código |
| RD-3776 | **corrigido** | `trocar-senha-shell.ts:20` devolve só o e-mail |
| RD-3777 | **corrigido** | `platform-sdk/src/email/modelos.ts`: sai a linha "Código da empresa". `codigo_empresa` fica opcional e ignorado, só para as mensagens já na fila (ADR 0078), e sai no mínimo na v1.0.46. |
| RD-3778 | **corrigido** | Nenhum `codigo_empresa` em `modules/core/api/*.ts` fora dos testes |
| RD-3779 | **corrigido** | `apps/api/src/plataforma.ts` sem `codigo_empresa` |
| RD-3780 | **corrigido** | Saem `TEXTOS_ESQUECI.codigoEmpresa` e os 2 textos de erro do código. `CodigoEmpresaLegadoSchema` (`auth.ts:33`) fica nos 3 contratos de API (ADR 0078 D4: o APK antigo). O resíduo do lado da tela é o RD-3808. |
| RD-3781 | **corrigido** | O limite é por IP e e-mail (`limite-login.ts`, `index.ts:102,132,140`), e a conta é achada pelo e-mail. A repetição da chave é o RD-3810. |
| RD-3782 | **aberto** (alta) | `docs/produto/03-regras-de-negocio.md:17` e `:33` ainda dizem "código da empresa + e-mail + senha" e que o Esqueci "pede o código da empresa". O texto novo está no ADR 0078 ("Texto novo da RN-CORE-32"). Dono: gerente-projetos, sem branch nesta rodada. |
| RD-3783 | **aberto** (média) | Continuam com o código: `docs/design/ciclo-de-senha.md:34,46,54,80-81,98`, `docs/design/trocar-senha/spec.md:83,117,129`, `docs/design/emails/redefinir-senha.md:19,33,63,73` e os `.html` (`depois-campo.html:49`, `depois-backoffice.html:49`). O `v1044-entrada-sem-empresa.md` não diz que substitui essas specs. Correção: atualizar cada uma ou pôr no topo de cada spec "§x substituído por `docs/design/v1044-entrada-sem-empresa.md`". |
| RD-3784 | **corrigido** | `docs/design/telas/rodape-legal.html`: saem os 2 campos. A sobra do subtítulo é o RD-3817. |
| RD-3785 | **reaberto** (média) | O prefixo saiu, mas `modules/core/web/components/recados/recados-page.tsx:70` mantém "O Início volta à frase padrão.", que explica o funcionamento (R-20261110-192153), e o "hoje" a mais. Texto final: marcar → "Este é o recado do dia no Início do app."; retirar → "Recado do dia retirado." |
| RD-3786 | **manter** | A regra do kit (`acusarPrefixoDeAviso`) vale para o `Notice` e o `Banner`. O "Falha: " ou "Atenção: " em `sr-only` (`inicio-bko-page.tsx:40`) é o rótulo de acessibilidade de um ponto `aria-hidden`, e isso é redundância útil. |

**Placar do reteste:** 17 corrigidos, 1 reaberto (RD-3785), 4 abertos (RD-3769, RD-3770, RD-3782 e RD-3783) e 1 manter (RD-3786).

## 2. Achados novos na implementação

Severidade: **alta** (confunde ou contradiz) · **média** (polui ou custa toque) · **baixa** (código sem efeito na tela).

| RD | Onde (arquivo:linha) | Tipo | Sev. | Dono | O que se repete → correção |
|---|---|---|---|---|---|
| RD-3804 | `modules/core/contracts/ciclo-senha.ts:173-174`: `export const validarLoginNovo = validarLogin`. Usado em `apps/web/components/login-screen.tsx:31,137` e citado em `apps/web/lib/login.ts:3`, `apps/web/lib/ciclo-senha.ts:5`, `apps/web/lib/ciclo-senha.test.ts:163`, `apps/web/lib/login.test.ts:3` e `modules/core/contracts/codigo-empresa.test.ts:3,30,37` | código | baixa | engenheiro-apps · modulo-core | Dois nomes para a mesma função, e o comentário diz "até o engenheiro-apps migrar", mas a migração é deste mesmo lote. → O BKO chama `validarLogin` (e o comentário e o teste trocam o nome). Depois disso, o Core apaga o alias e os 2 testes dele. |
| RD-3805 | `apps/web/lib/login.ts:24` (`CODIGO_EMPRESA_SUSPENSA = 'EMPRESA_SUSPENSA'`) e `:49` (reserva `'Sua empresa está suspensa. Fale com o administrador da Macuxi.'`) | código | baixa | engenheiro-apps | Repete `CODIGOS_AUTH.empresaSuspensa` (`modules/core/contracts/auth.ts:108`) e `MENSAGEM_EMPRESA_SUSPENSA` (`auth.ts:111`), já importáveis de `@macuxi/core/contracts`. Isso confirma o que o gerente apontou. → `tomDoErroDoLogin` e o `case` usam `CODIGOS_AUTH.empresaSuspensa`, a reserva fica `fraseDaApi(x.message) ?? MENSAGEM_EMPRESA_SUSPENSA`, e o export local sai. O literal do teste (`login.test.ts:6`) passa a ser a constante. |
| RD-3806 | `apps/web/components/portal/tela-entrar.tsx:39`: `credenciais: 'E-mail ou senha inválidos.'` | código · texto | baixa | engenheiro-apps | Terceira cópia da frase de `MENSAGEM_CREDENCIAIS` (`auth.ts:126`). → `credenciais: MENSAGEM_CREDENCIAIS`. O modo falso (`lib/portal-falso.ts:811`) também passa a usar a constante. |
| RD-3807 | `modules/core/contracts/ciclo-senha.ts:57` (`confirmacao`) e `:58` (`confirmacaoNoApp`), com o mesmo texto de `MENSAGEM_ESQUECI_SENHA` (`auth.ts:158`). Também o alias `TEXTO_ESQUECI_CONFIRMACAO` (`modules/core/app/lib/senha.ts:15`) e o ternário de `modules/core/app/components/tela-esqueci-senha.tsx:68` | texto · código | média | modulo-core | Três constantes com a mesma frase e um ternário que escolhe entre duas iguais. Dentro do app (`dentroDoApp`), "Se o e-mail estiver cadastrado" é uma condição que não vale para quem já entrou com esse e-mail (texto além do problema). → `confirmacao: MENSAGEM_ESQUECI_SENHA` e `confirmacaoNoApp: 'Enviamos as instruções para o seu e-mail.'`. Se o gerente quiser a mesma frase nas duas, sai a chave `confirmacaoNoApp` e o ternário. Sai também o alias `TEXTO_ESQUECI_CONFIRMACAO`. |
| RD-3808 | `modules/core/contracts/ciclo-senha.ts:142-143` e `:158-159`: `codigo_empresa?: string` "Legado (ADR 0078): ignorado" em `CamposEsqueci` e `CamposLogin` | código | baixa | modulo-core | Os tipos são dos campos da tela, e nenhuma tela manda esse valor. O legado do ADR 0078 D4 é do contrato de API (`CodigoEmpresaLegadoSchema`, `auth.ts:33`), que já o aceita. → Tirar os 2 campos dos tipos de tela. |
| RD-3809 | `modules/core/contracts/auth.ts:28-31`: `normalizarCodigoEmpresa` | código | baixa | modulo-core | Export sem uso fora do próprio teste (`codigo-empresa.test.ts:43`). O código da empresa não é mais digitado na entrada. `CODIGO_EMPRESA_REGEX` e `CODIGO_EMPRESA_TAMANHO` ficam, porque servem ao cadastro do portal (`passo-empresa-legado.tsx`). → Apagar a função e a linha do teste. |
| RD-3810 | `modules/core/api/index.ts:102`, `:132` e `:140`: a mesma lambda `(e.corpo as { email?: string } \| null)?.email?.trim().toLowerCase() ?? ''` | código | baixa | modulo-core | 3 cópias da chave do limite. → `const chaveDoEmail = (e) => normalizarEmail(String((e.corpo as { email?: unknown } \| null)?.email ?? ''))`, usada nas 3 rotas. |
| RD-3811 | `modules/core/domain/entrada-por-email.ts:7`: `normalizarEmailDeEntrada = (email) => email.trim().toLowerCase()` | código | baixa | modulo-core | Igual a `normalizarEmail` (`modules/core/domain/usuarios.ts:29`), no mesmo `domain`. → Usar `normalizarEmail` em `autenticacao.ts:192,380` e apagar a cópia (o comentário "a mesma forma do índice único global" vai para `normalizarEmail`). |
| RD-3812 | `modules/integracao/domain/vendedor-email.ts:9` (`SUFIXO_EMAIL_PROVISORIO = '@sem-email.invalid'`) e `:10` (`MENSAGEM_VENDEDOR_EMAIL_EM_OUTRA_EMPRESA`) | código | média | modulo-integracao · modulo-core | É uma regra do Core copiada em outro módulo (contra "Modular de verdade"): o sufixo do provisório (RN-CORE-58) já existe em `modules/core/domain/vinculo-erp.ts:12`, e a frase é a de `MENSAGEM_EMAIL_EM_OUTRA_EMPRESA` (`modules/core/contracts/usuarios.ts:248`). → O Core expõe `SUFIXO_EMAIL_PROVISORIO` em `contracts` (o `domain` importa de lá), e a Integração importa os dois de `@macuxi/core/contracts`. |
| RD-3813 | `modules/core/app/components/tela-login.tsx:8`, `:22-23`, `:30` e `:110`: prop `rodapeLegal` | código | baixa | modulo-core | Prop sem uso. O shell desenha o `RodapeLegal` no próprio rodapé (`apps/mobile/src/app/login.tsx:225`, some com o teclado), e o comentário de `:8` diz o contrário ("o shell passa o `RodapeLegal`"). Fica um caminho a mais para o mesmo rodapé. → Tirar a prop e o comentário. O rodapé fica só no shell. |
| RD-3814 | App › Entrar: avisos em 2 lugares. O `login.erro` da `TelaLogin` fica entre a Senha e o "Entrar" (`modules/core/app/components/tela-login.tsx:92-96`). O shell põe mais 3 no pé da tela: `login.aparelho-bloqueado`, `login.perfil-fora-do-app` e `login.servidor-indisponivel` (`apps/mobile/src/app/login.tsx:209-223`) | layout | média | engenheiro-apps · modulo-core | A spec aprovada (§3) diz "Um aviso por vez; nenhum aviso fora desse lugar" (R-20261110-093124). Hoje o servidor indisponível e o erro de credenciais podem aparecer juntos, um em cima e outro embaixo. Isso já existia, mas a tela foi refeita neste lote. → O shell passa o aviso dele pela prop `aviso` da `TelaLogin`: `aviso={avisoLogin ?? aviso ?? servidorFora ?? (semFilial ? MENSAGEM_USUARIO_SEM_FILIAL : doLogin.aviso)}`. A `TelaLogin` ganha `tomDoAviso` ('danger' ou 'warning') para o perfil fora do app. O pé fica só com o rodapé legal. |
| RD-3815 | `packages/ui/src/comum/aviso.ts:8` (`PREFIXOS_DE_AVISO`) e `:10` (regex `PREFIXO`) | código | baixa | designer-ux | A lista dos 5 prefixos está escrita 2 vezes, e o export só é usado no teste (`aviso.test.ts:30`). → Uma fonte só: ou a regex é montada a partir de `PREFIXOS_DE_AVISO` (com a grafia sem acento de "Atenção" na lista), ou sai o export e o teste confere a regex. |
| RD-3816 | `modules/core/contracts/mensagens-sem-prefixo.test.ts:6`: `PREFIXO_PROIBIDO = /^(Erro\|Aviso\|Atenção\|Pronto\|Sucesso)\./` | teste | baixa (só teste, não segura) | modulo-core | Terceira cópia da regra, e mais estreita: não pega "Atenção:" nem "Sucesso!". A spec (§4) diz que os módulos conferem as `MENSAGEM_*` "com o `temPrefixoDeAviso`". → `import { temPrefixoDeAviso } from '@macuxi/ui/mobile/puro'` (o Core já depende do `@macuxi/ui`) e `expect(temPrefixoDeAviso(texto), nome).toBe(false)`. |
| RD-3817 | `docs/design/telas/rodape-legal.html:123`: subtítulo "Use o seu e-mail e a sua senha." | doc · texto | média | designer-ux | Repete os rótulos "E-mail" e "Senha" logo abaixo, e a spec aprovada (`v1044-entrada-sem-empresa.md` §1) manda tirar esse subtítulo. Ficam 2 simulações da mesma tela com textos diferentes. A fonte da verdade é `docs/design/simulacoes/v1044-entrada/`. → Tirar o `<span class="sub">`, ou pôr no topo do `.html` (e do `rodape-legal.md`) "Substituída por `docs/design/v1044-entrada-sem-empresa.md` (30/11)". |


**Totais desta rodada:** 14 novos (RD-3804 a RD-3817).
- Por dono, contando duas vezes os achados com dois donos: modulo-core 9, engenheiro-apps 4, designer-ux 2, modulo-integracao 1.
- Por severidade: 4 médias (RD-3807, RD-3812, RD-3814 e RD-3817) e 10 baixas. O RD-3816 é só teste e não segura o lote.
- Abertos que vêm de antes: RD-3769, RD-3770, RD-3782, RD-3783 e RD-3785 (reaberto).

## 3. Conferidos sem RD

- **"Não chegou? Confira o spam ou fale com o administrador da sua empresa."** (`ciclo-senha.ts:59`; print 05) **fica.** São 2 ações
  que o usuário faz quando o e-mail não chega. Não explica o que o sistema faz por trás, então passa na regra "só o que o usuário usa
  para agir" (R-20261110-192153).
- **Rodapé "© 2026 Macuxi" e a marca na faixa** (prints 01 e 06) **ficam.** O rodapé não repete "Macuxi Força de Vendas" nem a área
  ("Backoffice" ou "Portal de implantação"). Fica só a linha legal de autoria, que é redundância útil, decidida na spec §2 e
  aprovada em 30/11. Sem os endereços de Termos e Privacidade, os links e os separadores não aparecem (`partesDoRodapeLegal`).
- **"Vendedores e promotores usam o app Macuxi Campo; supervisores, o Macuxi Gestão."** (BKO, `login-screen.tsx:276`) **fica.** Está
  na simulação aprovada e evita que o vendedor tente entrar no BKO. O `PERFIL_FORA_DO_APP` só aparece depois de uma tentativa.
- **Texto do aviso e rótulo do campo:** nenhum aviso repete o rótulo. "E-mail ou senha inválidos." aparece uma vez, no topo do Entrar
  (BKO e portal) ou acima do "Entrar" (app), sem erro repetido no campo. "Este e-mail já está em uso em outra empresa…" aparece só
  no campo, sem aviso no topo (spec §3).
- **Avisos com prefixo:** nenhum `Notice` ou `Banner` com "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso." nas telas
  tocadas. O kit acusa em desenvolvimento.
- **Chave antiga do BKO apagada em 2 lugares** (`login-screen.tsx:119` e `app-shell.tsx:439`): cada entrada (login ou sessão já
  aberta) roda uma vez. O `layout.tsx` da raiz é de servidor e não tem `localStorage`. Não é repetição de efeito.
- **`CodigoEmpresaLegadoSchema` nos 3 contratos de API e `codigo_empresa` opcional no modelo do e-mail:** é o legado decidido no
  ADR 0078 D4, que sai no mínimo na v1.0.46. O SDK não importa `modules/*`, por isso a cópia `z.string().max(40).optional()` em
  `modelos.ts:56` é necessária.
- **Kit `RodapeLegal`:** web e mobile usam a mesma parte pura (`comum/rodape-legal.ts`), sem texto duplicado entre as plataformas.
- **Testes de banco sem o índice global** (`db/testes/sem-email-global.ts`, usado em 3 suítes): cobrem as `sa_*` que o ADR 0078 D1
  manteve. Saem junto com o RD-3770, se o gerente decidir tirar o ramo do admin do cliente com 2 ou mais empresas.
- **Código morto da remoção:** `CodigoEmpresaSchema`, `CodigoEmpresaFormatoSchema`, `MENSAGEM_CODIGO_EMPRESA`,
  `validarCodigoEmpresaNovo`, `propsDoCampoCodigoEmpresa`, `codigoSalvo`, `cartaoServidorNoLogin`, `pedirCodigo` e os testIDs
  `login.codigo`, `esqueci.codigo` e `login.avancado` não têm mais nenhuma ocorrência. Os testes que conferem a ausência
  (`trocar-senha.codigo` com contagem 0) são válidos. As sobras são os RD-3804, RD-3808 e RD-3809.

## 4. Encaminhados ao testes (defeito funcional, sem RD)

Não foram catalogados e vão pelo gerente ao `testes`:
1. **App › Entrar com a empresa suspensa:** a `TelaLogin` mostra todo erro com `tone="danger"` (`tela-login.tsx:93`). A simulação
   aprovada (`campo-empresa-suspensa-390.png`) e o BKO (print 03) usam o tom de atenção.
2. **Portal `config.` › Entrar:** continua com a linha "Esqueceu a senha? Use "Esqueci a senha" no backoffice."
   (`portal/tela-entrar.tsx:37`; print 06). A simulação aprovada tem o link "Esqueci a senha" nas 4 entradas. A premissa 3 da spec
   admite a linha de hoje se o portal não tiver o fluxo, e isso precisa ser confirmado pelo testes ou pelo gerente.

## Próximo passo

- O gerente repassa a tabela aos donos (T-0209 e T-0204).
- O corretor faz o reteste no SHA novo de cada branch e fecha cada RD no catálogo.
- Situação do lote: **NÃO LIBERADO**. Seguram o lote os RD-3804 a RD-3815, RD-3817, RD-3769, RD-3770, RD-3782, RD-3783 e
  RD-3785.
