# Entrada sem a empresa e rodapé legal (T-0209 e T-0204, v1.0.44)

> 2026-11-28 · designer-ux · Etapa 1 (simulação para o Alexandre, pelo PO, antes do PR). Regras: RN-CORE-32, RN-CORE-33,
> RN-CORE-34; ADR 0078 (1 usuário = 1 empresa). Decisões: R-20261128-002948, R-20261128-003116, R-20261128-003454 (T-0209) e
> R-20261128-000314 (T-0204, 122 A). Gerador: `docs/design/simulacoes/v1044-entrada/gerar.mjs` (Chromium, escala 2; tokens de
> `docs/design/telas/telas.css`, marca v1). Só dados fictícios (Ana Souza, `ana.souza@exemplo.com.br`).

## 1. O que muda
- **Nenhuma tela pede a empresa.** Sai o campo "Código da empresa" do Entrar (Campo, Gestão, BKO) e do Esqueci a senha; sai o
  subtítulo do BKO "Use o código da sua empresa, o seu e-mail e a sua senha." (os rótulos já dizem); sai o "Avançado · servidor"
  do login do app. A empresa vem do usuário.
- **Entrar igual nas quatro portas:** título "Entrar", "E-mail", "Senha" (com o olho), um só principal "Entrar", link
  "Esqueci a senha" e o rodapé legal.
- **Avisos sem prefixo:** nenhum "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso."; o tom vem da cor e do ícone.
- **Faixa do app com o nome da área** ("Campo" / "Gestão"), como a `MarcaNaFaixa` do BKO e do portal: sem ela, as entradas do
  Campo e do Gestão ficam idênticas. Sai a linha de baixo "Macuxi Campo · vendedores e promotores" (o lugar é do rodapé legal).
  **Precisa da validação do design-de-marca** (mudança de layout da faixa).
  Área de proteção do logo (manual §2.3): logo a 44 px de altura, 28 px até o divisor, 14 px até o nome, e 28 px acima e abaixo
  na faixa.
- **Cores dos campos e avisos:** borda do campo `#7A8593` no app e na web (manual §3); aviso de atenção (empresa suspensa) em
  `#7A4F00` no `#FFF1D6` (6,38:1).

## 2. Rodapé legal proposto (T-0204)
Uma linha, centralizada, no pé da tela de Entrar (não nas demais etapas), texto 12 px:

**© 2026 Macuxi · Termos de uso · Política de privacidade**

- "© 2026 Macuxi" em `ink2` (#4A5562, 7,03:1 no Pérola); os dois links em `accentInk` (#1E3350, 11,82:1), semibold, alvo ≥ 44 px
  de altura; separador "·" em `ink3`. Cabe em uma linha a 390 px.
- O ano sai do relógio (o ano corrente), não fica fixo no código.
- Não repete nada da tela: a marca já está na faixa, por isso não há "Macuxi Força de Vendas" nem versão no rodapé.
- Os links abrem as páginas públicas de Termos e de Privacidade (no app, no navegador do sistema; no web, em outra aba).
  **As páginas e os endereços ainda não existem** — ficam para o dono do produto definir (premissa 1).
- **Links opcionais (premissa desta rodada):** no kit, `termosUrl` e `privacidadeUrl` são opcionais; link sem endereço não
  aparece, nem o "·" antes dele. Sem nenhum dos dois, a linha fica só "© <ano> Macuxi". Quando as páginas forem publicadas, a
  tela passa o endereço e o link aparece, sem mudar o kit. Esta simulação prevalece sobre `docs/design/telas/rodape-legal.md`
  (14/11), que dependia de tabela, rota e tela no portal fora deste lote.
- **Kit (`packages/ui`):** `RodapeLegal` no web (`<footer data-testid="rodape-legal">`, links `target="_blank"`
  `rel="noopener noreferrer"`) e no mobile (`testID="login.rodape-legal"`, links `Pressable` com papel `link` e
  `Linking.openURL`); props `ano?` (teste; sem ela, o ano do relógio), `termosUrl?`, `privacidadeUrl?`. Parte pura:
  `partesDoRodapeLegal`, `textoDoRodapeLegal`, `TEXTOS_RODAPE_LEGAL`, `RODAPE_LEGAL` (`src/comum/rodape-legal.ts`).

## 3. Telas e textos
PNGs em `docs/design/simulacoes/v1044-entrada/` (largura × 2 de escala).

| PNG | Tela | Texto, de cima para baixo |
|---|---|---|
| `campo-entrar-390.png`, `campo-entrar-1366.png` | Entrar do Campo | faixa: logo · "Campo"; "Entrar"; "E-mail"; "Senha" (olho); botão "Entrar"; link "Esqueci a senha"; rodapé legal |
| `gestao-entrar-390.png`, `gestao-entrar-1366.png` | Entrar do Gestão | igual ao Campo, faixa "Gestão" |
| `bko-entrar-390.png`, `bko-entrar-1366.png` | Entrar do BKO | faixa: logo · "Backoffice"; "Entrar"; "E-mail"; "Senha"; "Entrar"; "Esqueci a senha"; "Vendedores e promotores usam o app Macuxi Campo; supervisores, o Macuxi Gestão."; rodapé legal |
| `config-entrar-390.png`, `config-entrar-1366.png` | Entrar do portal config. | faixa: logo · "Portal de implantação"; cartão com "Entrar", "E-mail", "Senha", "Entrar", "Esqueci a senha"; rodapé legal |
| `campo-esqueci-390.png` | Esqueci a senha (app) | "Esqueci a senha"; "E-mail" (vem preenchido do Entrar); barra (§6): "Enviar instruções" · "Voltar ao login" |
| `campo-esqueci-enviado-390.png` | Esqueci a senha, enviado (app) | "Esqueci a senha"; aviso (tom destaque, ícone de envio) **"Se o e-mail estiver cadastrado, enviamos as instruções."**; "Não chegou? Confira o spam ou fale com o administrador da sua empresa."; barra (§6): "Voltar ao login" |
| `bko-esqueci-1366.png`, `bko-esqueci-enviado-1366.png`, `bko-esqueci-390.png`, `config-esqueci-1366.png` | Esqueci a senha (BKO e config.) | iguais às do app |
| `campo-crie-senha-390.png`, `bko-crie-senha-1366.png`, `bko-crie-senha-390.png` | Crie sua senha | "Crie sua senha"; subtítulo do motivo; e-mail; "Senha nova"; "Repita a senha"; regras; barra (§6): "Salvar e entrar" · "Voltar ao login" |
| `campo-esqueci-teclado-390.png`, `campo-crie-senha-teclado-390.png` | Esqueci e Crie com o teclado aberto (app) | a barra fica logo acima do teclado; o conteúdo rola por trás |
| `campo-erro-credenciais-390.png`, `bko-erro-credenciais-1366.png` | Entrar com erro | aviso perigo **"E-mail ou senha inválidos."**; o e-mail fica, a senha é limpa |
| `campo-empresa-suspensa-390.png`, `bko-empresa-suspensa-1366.png` | Entrar, empresa suspensa (só com a senha certa) | aviso atenção **"Sua empresa está suspensa. Fale com o administrador da Macuxi."** |
| `cadastro-email-em-uso-390.png`, `cadastro-email-em-uso-1366.png` | Novo usuário (BKO e config.; fragmento) | erro no próprio campo E-mail **"Este e-mail já está em uso em outra empresa. Use outro e-mail."** (sem aviso repetido no topo) |

Posição do aviso: no app, entre a Senha e o "Entrar" (como hoje na `TelaLogin`); no web, abaixo do título (como hoje no
`login-screen.tsx` e na `tela-entrar.tsx`). Um aviso por vez; nenhum aviso fora desse lugar.

## 4. Regra do aviso sem prefixo (para o `packages/ui`)
`Banner` (mobile) e `Notice` (web) passam a recusar texto que comece por "Erro.", "Aviso.", "Atenção.", "Pronto." ou "Sucesso."
(e as variantes com dois-pontos): em desenvolvimento, falha o teste; o leitor de tela anuncia só o texto (o papel `alert`/`status`
já diz a natureza). Feito no kit: `temPrefixoDeAviso(texto)` e `acusarPrefixoDeAviso` (`src/comum/aviso.ts`); o `Banner` e o
`Notice` acusam no console em desenvolvimento (`__DEV__` no app; `NODE_ENV` diferente de `production` no web e no Vitest) e não
fazem nada em produção. O `packages/ui` não importa `modules/*`: as constantes `MENSAGEM_*` dos contracts são conferidas pelos
testes de cada módulo com o `temPrefixoDeAviso`.

## 5. Premissas
1. Termos de uso e Política de privacidade: as páginas e os endereços ainda não existem. Nesta rodada os links são opcionais
   no kit e ficam escondidos enquanto não houver endereço (o rodapé mostra só "© <ano> Macuxi"); publicar as páginas antes é
   decisão do Alexandre.
2. O botão do Esqueci passa de "Enviar senha temporária" para **"Enviar instruções"**, para casar com a resposta fixa; sai a
   instrução de cima ("Informe o código da empresa…") — o rótulo e o botão já dizem o que fazer; sai o "Ela vale por 24 horas".
3. O portal config. ganha o "Esqueci a senha" (hoje: "Esqueceu a senha? Fale com a Macuxi.", sem link), pelo pedido de as quatro
   entradas terem o link. O superadmin fica fora da unicidade do e-mail; o fluxo dele no portal é decisão do engenheiro-software
   no ADR 0078. Se o portal não tiver o fluxo, volta a linha de hoje.
4. A largura 1366 do Campo e do Gestão representa o tablet deitado: a faixa ocupa a largura, o formulário fica numa coluna de
   até 440 px no centro.
5. O rodapé legal fica só no Entrar (não no Esqueci, no Crie sua senha nem na Escolha a filial).
6. A faixa do app com "Campo"/"Gestão" e o rodapé novo dependem da validação do design-de-marca; os tons dos avisos (perigo para
   as credenciais, atenção para a suspensa, destaque para o enviado — nunca verde) seguem o `ciclo-de-senha.md`.
7. Fonte do sistema (manual da marca §5).

## 6. Regra 12: botões embaixo, juntos, numa barra fixa (30/11/2026)
Decisão do dono do produto, 30/11 ~09h45 ("P2 sim"): **os botões ficam embaixo e juntos, a ação principal à esquerda, as
destrutivas à direita, numa barra fixa no rodapé da página**; vale para tela nova ou mexida, inclusive as entradas. Esta seção
é a spec da regra no repositório (não havia outra). Kit: `BarraDeAcoes` (web e mobile), §6.3.

### 6.1 O que muda em cada tela da entrada
| Tela | Muda? | Barra (da esquerda para a direita) |
|---|---|---|
| **Entrar** (Campo, Gestão, BKO, portal) | **Não.** Uma ação só: o "Entrar" fica logo abaixo da Senha, com o link "Esqueci a senha" embaixo dele e o rodapé legal no pé da página. A barra separaria o único botão dos dois campos e disputaria o pé com o rodapé legal. | — |
| **Esqueci a senha** (app, BKO, portal) | **Sim.** O link "Voltar ao login" vira botão secundário e vai para a barra, ao lado do principal. | **Enviar instruções** (principal) · **Voltar ao login** (secundário) |
| **Esqueci a senha, enviado** | **Sim.** O "Voltar ao login" sai do fim do texto e fica na barra, no mesmo lugar do passo anterior (o dedo não procura o botão). Aqui ele é o principal (a única ação). | **Voltar ao login** (principal) |
| **Crie sua senha** (app, BKO) | **Sim.** O link "Voltar ao login" vira secundário e vai para a barra. O "Salvar e entrar" sai de baixo das regras da senha. | **Salvar e entrar** (principal) · **Voltar ao login** (secundário) |
| Crie sua senha, Esqueci e Entrar: **avisos** | Não mudam de lugar: no app, entre o último campo e o fim do conteúdo; no web, **abaixo do título** (§3). No `EsqueciSenha` do web, o erro hoje vem **depois** do botão: com a barra, ele passa para logo abaixo do título. | — |

Nenhuma tela da entrada tem ação destrutiva; quando houver (fora daqui), ela é a última da barra, na ponta direita (no web,
empurrada para a direita a partir de 640 px; no celular, a última posição).

### 6.2 Layout
**Celular (app; e web abaixo de 640 px):**
- A barra fica **fora da rolagem**, presa ao pé da tela: fundo branco (`surface`), linha de cima de 1 px (`line`), respiro de
  12 em cima, 20 nas laterais e, embaixo, o maior entre 12 e a área segura do aparelho.
- Até **2 botões por linha, com a mesma largura**, 12 entre eles; o 3º (se houver) desce para uma 2ª linha. Todos com **52 de
  altura** na barra (alinhados lado a lado); o nível vem da cor e do peso: principal Azul noite cheio em 600, secundário com borda grafite 1,5 em 500 (manual §5.2, MC-2099)
  (`outlineDark`), perigo no `dangerBg`. No web estreito, os botões têm 44 de altura (alvo de toque, MC-2100) e dividem a largura.
- **Teclado aberto:** a barra sobe e fica **logo acima do teclado**; o conteúdo rola por trás dela. No app isso já vem do
  `AcimaDoTeclado` do shell (KeyboardAvoidingView com `padding`, `softwareKeyboardLayoutMode: 'resize'`), que envolve a
  `Screen` inteira: com a barra na prop `rodape` da `Screen`, ela sobe junto. O "ir" do teclado (`returnKeyType="go"`) continua
  acionando o principal. Ver `campo-esqueci-teclado-390.png` e `campo-crie-senha-teclado-390.png`.
- Conteúdo: a `Screen` reserva o espaço da barra (ela fica fora do `ScrollView`), o último campo nunca fica por baixo.

**Web (BKO e portal, a partir de 640 px):**
- Barra **fixa no pé da janela** (`position: fixed`, largura toda), fundo branco, linha de cima, respiro 12 × 20 e a área
  segura embaixo. O miolo tem a **largura da coluna do conteúdo** (BKO `max-w-[400px]`, portal `max-w-[440px]`), centralizado:
  os botões começam na mesma linha vertical dos campos.
- Botões com **42 de altura**, largura do texto com **mínimo de 160 px**, **alinhados à esquerda**, 12 entre eles. Principal
  primeiro (também na ordem do DOM e do Tab).
- A página reserva **72 px** no fim do conteúdo (`RESERVA_DA_BARRA_WEB`) para a barra não cobrir o último campo.
- O principal de formulário é `type="submit"` e a barra fica **dentro do `<form>`** (o Enter continua enviando).
- O Esqueci enviado mantém o foco no "Voltar ao login" (`autoFocus`) e o `aria-describedby` da confirmação.

### 6.3 Kit (`packages/ui`)
- Pura (`src/comum/barra-de-acoes.ts`, nos dois kits): `PapelNaBarra = 'principal' | 'secundaria' | 'perigo'`;
  `ordenarAcoesDaBarra(acoes)` (principal, secundárias, destrutivas; estável); `conferirBarraDeAcoes(acoes)` (uma só principal,
  no máximo 3, nenhuma vazia, rótulo preenchido) e `acusarBarraDeAcoes` (console em desenvolvimento); `BARRA_DE_ACOES`
  (medidas).
- Web: `<BarraDeAcoes acoes={[{ id, rotulo, papel, tipo?: 'button' | 'submit', aoAcionar?, desabilitada?, autoFocus?,
  descritaPor?, testId? }]} larguraConteudo="max-w-[400px]" />` (`role="group"`, `aria-label="Ações"`,
  `data-testid="barra-de-acoes"`); `RESERVA_DA_BARRA_WEB` no contêiner do conteúdo.
- App: `<Screen rodape={<BarraDeAcoes acoes={[{ id, rotulo, papel, aoAcionar, desabilitada?, carregando?, testID? }]} />}>`.
- Os testIDs das telas continuam (`esqueci.enviar`, `esqueci.voltar`, `esqueci.voltar-login`, `crie-senha.salvar`,
  `crie-senha.voltar`): passe-os no `testId`/`testID` da ação.

### 6.4 Quem implementa
- **modulo-core** (`modules/core/app/components/tela-esqueci-senha.tsx` e `tela-crie-sua-senha.tsx`): botões e link saem do
  corpo e vão para `rodape` da `Screen` com a `BarraDeAcoes` (ordem da tabela 6.1). Os estilos `link`/`linkTexto` deixam de
  ser usados nessas duas telas.
- **engenheiro-apps** (`apps/web/components/ciclo-senha.tsx`, `EsqueciSenha` e `CrieSuaSenha`, usados no BKO e no portal):
  `BarraDeAcoes` dentro do `<form>`, `larguraConteudo` da coluna da moldura (BKO 400, portal 440), `RESERVA_DA_BARRA_WEB` no
  conteúdo; o erro do Esqueci sobe para baixo do título.
- O **Entrar** não muda. Validação do design-de-marca: layout novo (barra) nas entradas.
