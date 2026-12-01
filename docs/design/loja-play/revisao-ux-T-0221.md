# Revisão de UX das telas novas da T-0221 (Play Store)

> Designer-ux, 30/11/2026 (Manaus). Só texto e visual. Gravidade: 🔴 segura o lote; 🟡 e 🟢 entram no lote se o dono puder,
> senão no seguinte. Base: RN-CORE-13 e RN-CORE-97 (doc 03, branch `nuvem/T-0221-gerente-projetos-tarefa`), desenho
> `docs/desenho/T-0221.md` §3.6, ficha [`ficha.md`](ficha.md) §4.2, e-mails [`../emails/conta-exclusao.md`](../emails/conta-exclusao.md),
> R-20261110-192153 (só o que o usuário usa para agir) e R-20261110-093124 (uma informação, um lugar).

| Tela | Branch (SHA revisto) | Dono | 🔴 | 🟡 | 🟢 |
|---|---|---|---|---|---|
| Aviso de localização | `nuvem/T-0221-engenheiro-apps-aviso-localizacao` (7aed5622) | engenheiro-apps | 0 | 0 | 2 |
| Portão de atualização, canal loja | `nuvem/T-0221-engenheiro-apps-canal-loja` (745e196f) | engenheiro-apps | 1 | 0 | 0 |
| Aviso de versão (servidor) | — (`main`) | modulo-core | 0 | 1 | 0 |
| Excluir minha conta, app | `nuvem/T-0221-modulo-core-conta-exclusao` (e5a6213c) | modulo-core | 2 | 2 | 1 |
| Pedidos de exclusão de conta, BKO | idem | modulo-core | 0 | 6 | 1 |
| Página pública `/excluir-conta` | `nuvem/T-0221-engenheiro-apps-pagina-excluir-conta` (25322f23) | engenheiro-apps | 2 (os mesmos E1 e E2) | 0 | 1 |

## 1. Texto único da exclusão de conta (fonte para E1 e E2)

Um lugar só: `TEXTOS_EXCLUSAO_CONTA` em `modules/core/contracts/conta-exclusao.ts` (modulo-core). A página pública já importa de
`@macuxi/core/contracts` (`validarLogin`) e passa a importar estes textos também, em vez de manter cópia em
`apps/web/lib/excluir-conta.ts`. O e-mail `conta_exclusao_executada` usa a mesma frase da guarda.

| Chave | Texto |
|---|---|
| `menu` | Excluir minha conta |
| `apagado` (nova) | Seu acesso é desativado e seus dados pessoais são apagados: nome, e-mail, telefone, documento, endereços, foto e localização. |
| `guardaLegal` | Pedidos, visitas, documentos fiscais e o registro de auditoria ficam guardados por 5 anos, por obrigação legal, sem identificar você. |
| `confirmar` | Pedir exclusão da conta |
| `naFila` (nova, só app) | Pedido na fila. Sai quando houver sinal. |
| `enviado` | Pedido enviado ao administrador da sua empresa. |
| `unicoAdmin` | Antes de excluir sua conta, defina outro administrador. |

Ordem na tela (app e página pública): título → `apagado` → `guardaLegal` → (página pública: e-mail e senha) → botão. As duas
frases vêm antes dos campos porque é o que a pessoa usa para decidir; ninguém digita a senha sem saber o que acontece.

## 2. Aviso de localização (engenheiro-apps)

Conferi `apps/mobile/src/lib/aviso-localizacao.ts`, `apps/mobile/src/components/tela-aviso-localizacao.tsx` e os dois prints.
Textos literais da ficha §4.2; um só botão principal (52 px, "Continuar") e o neutro de 44 px ("Agora não"); contraste e
hierarquia certos; o aviso cita "com o app fechado ou fora de uso", que é o que a Play exige. A ficha §4.2 foi ajustada à
RN-CORE-13 nova ("Agora não" e Voltar adiam; link "Política de privacidade").

- 🟢 **L1** `tela-aviso-localizacao.tsx:53-59`: o link "Política de privacidade" fica solto abaixo do cartão e, sem sublinhado,
  parece rótulo. Sugestão: levar o `LinkTexto` para dentro do cartão, logo depois do "Quem vê".
- 🟢 **L2** `aviso-localizacao.ts:45` e `:51`: "Quem vê" continua com a premissa da ficha §4.2 (escritório vê o trajeto). Se o
  Alexandre disser que o escritório não vê, troca para "Quem vê: o seu supervisor." / "Quem vê: o seu gerente.".

## 3. Portão de atualização no canal loja (engenheiro-apps)

- 🔴 **C1** `apps/mobile/src/lib/portao-atualizacao.ts:23-48` (`TEXTOS_ATUALIZACAO_APP`), sem mudança no branch: no AAB da loja o
  botão abre a Play Store, mas a tela continua dizendo "reinstale", "Instale por cima desta versão" e "Baixar a versão X.Y.Z". A
  pessoa procura um download que não vem e, na loja, a ação é "Atualizar". Na tela que bloqueia o app, o texto da ação principal
  não pode descrever outro caminho.
  **Correção:** textos por canal (`textosDoPortao(canal)` ou `TEXTOS_ATUALIZACAO_APP[canal]`), lidos com `canalAtual()`;
  teste de unidade com os dois canais. No `apk` nada muda. No `loja`:

  | Chave | `apk` (hoje, fica) | `loja` (novo) |
  |---|---|---|
  | `titulo` | Versão desatualizada, reinstale para continuar. | **Versão desatualizada, atualize para continuar.** |
  | `textoEnviar` | Antes de reinstalar, envie o que está neste aparelho. Não desinstale o app. | **Antes de atualizar, envie o que está neste aparelho. Não desinstale o app.** |
  | `textoBaixar` | Instale por cima desta versão, sem desinstalar o app. | **`null`: sem a linha** (o botão "Atualizar na Play Store" já diz; RD-4005) |
  | `textoNaoAceitos` | Antes de reinstalar, corrija ou descarte… | **Antes de atualizar, corrija ou descarte o item não aceito. / …{n} itens não aceitos.** + " Não desinstale o app." |
  | `textoRascunhos` | Antes de reinstalar, envie ou descarte… | **Antes de atualizar, envie ou descarte o rascunho. / …{n} rascunhos.** + " Não desinstale o app." |
  | `erroLink` | Não deu para preparar o download. | **Não deu para abrir a Play Store.** |
  | `baixar(versao)` | Baixar a versão X.Y.Z | **Atualizar na Play Store** (sem número: a loja entrega a versão liberada nela) |

  Os demais (`naFila`, `erroEnvio`, `semSinalEnvio`, `semSinalLink`, `enviarAgora`, `tentarDeNovo`, `suporte`,
  `desligarModoSemSinal`, `entrar`, `abrirNaoAceitos`, `abrirRascunhos`, `fechar`) servem aos dois canais.

- 🟡 **C2** (modulo-core) `modules/core/contracts/app-atualizacao.ts:49`, `CORPO_AVISO_VERSAO_APP` = "Instale por cima da versão
  atual, sem desinstalar o app.": a notificação sai do servidor, que não sabe o canal do aparelho. **Correção:** texto neutro,
  verdadeiro nos dois canais: **"Atualize sem desinstalar o app."**

## 4. Excluir minha conta, no app (modulo-core)

- 🔴 **E1** `modules/core/contracts/conta-exclusao.ts:85` (`guardaLegal`) × `apps/web/lib/excluir-conta.ts:24`: dois textos para a
  mesma informação. O do app e do BKO deixa de fora "visitas", que a RN-CORE-97 (f) manda guardar, e "sem identificar você"; a
  pessoa recebe no app uma informação legal incompleta e diferente da página pública. **Correção:** `guardaLegal` do §1 (com
  visitas e "sem identificar você") e a página pública importando a constante (dono da página: engenheiro-apps).
- 🔴 **E2** `modules/core/app/telas/excluir-conta.tsx:54-56` e `apps/web/components/excluir-conta.tsx:60-98`: nenhuma das telas
  de pedido diz **o que é apagado**, só o que fica. O desenho §3.6 pede "o que é apagado e o que fica" e a política de exclusão de
  conta da Play pede os tipos de dado apagados e mantidos na página do link. **Correção:** nova chave `apagado` do §1, logo antes
  da `guardaLegal`, nas duas telas (app: modulo-core; página: engenheiro-apps).
- 🟡 **E3** `excluir-conta.tsx:73-75`: com o pedido ainda na fila (sem sinal), a tela já diz "Pedido enviado ao administrador da
  sua empresa", o que não é verdade até a fila sair. **Correção:** `situacao.tipo === 'na_fila'` mostra `naFila` ("Pedido na
  fila. Sai quando houver sinal."); `enviado` fica só para o aceito pelo servidor, com ponto final.
- 🟡 **E4** `excluir-conta.tsx:64-70`: quando a recusa é a do único administrador (`unicoAdmin`, 422), o "Tentar de novo" não
  resolve nada e convida a tocar à toa. **Correção:** nessa recusa, só o aviso; o "Tentar de novo" fica para as falhas que se
  resolvem repetindo.
- 🟢 **E5** `excluir-conta.tsx:46`: "Toque em Pedir exclusão da conta de novo." repete o rótulo à mão; se o rótulo mudar, o texto
  fica errado. Sugestão: "Não foi possível guardar o pedido neste aparelho. Tente de novo."

## 5. Pedidos de exclusão de conta, no BKO (modulo-core)

Arquivo: `modules/core/web/components/conta-exclusao/pedidos-exclusao-page.tsx`.

- 🟡 **B1** `:136-157`: "Executar" e "Recusar" têm o mesmo visual e "Executar" não diz o quê. **Correção:** rótulo
  **"Excluir conta"**; o perigo continua no botão do diálogo ("Excluir a conta").
- 🟡 **B2** `:74`: o subtítulo "Usuários que pediram para excluir a própria conta." repete o título. **Correção:** sem subtítulo.
- 🟡 **B3** `:48`: os avisos de sucesso explicam o sistema ("O usuário já não consegue entrar.", "O usuário recebe o motivo.").
  **Correção:** "Conta excluída." e "Pedido recusado.".
- 🟡 **B4** `:51-55`: no erro, o diálogo fecha e o motivo digitado se perde. **Correção:** o diálogo fica aberto, com o erro dentro
  dele, acima dos botões; o aviso da página só no sucesso.
- 🟡 **B5** `:13` e `:128`: data no fuso fixo `America/Manaus`. **Correção:** `useMe().data.tenant.timezone`, como em
  `usuarios-page.tsx:99`, também no CSV.
- 🟡 **B6** `:126`: o perfil aparece cru (`vendedor`, `admin`). **Correção:** o rótulo de `packages/ui` (`ROTULO_PERFIL_BASE`),
  como na tela Usuários.
- 🟢 **B7** `modules/core/api/conta-exclusao.ts:255`: a notificação ao admin diz "Decida em Usuários, Pedidos de exclusão.", com
  `link: null`, e a tela se chama "Pedidos de exclusão de conta". Sugestão: o link para a tela e o corpo só "Um usuário pediu para
  excluir a conta.".

## 6. Página pública `/excluir-conta` (engenheiro-apps)

Conferi `apps/web/components/excluir-conta.tsx`, `apps/web/lib/excluir-conta.ts` e o print. Marca na faixa, um só botão
principal, links com 44 px e sublinhados, campos do Entrar: consistente com o login. Os 🔴 são o **E1** (importar a constante
única em vez de `TEXTOS_EXCLUIR_CONTA.guardaLegal`) e o **E2** (frase `apagado` antes dos campos), do §4.

- 🟢 **P1** `apps/web/lib/excluir-conta.ts:25` "Pedir exclusão" × app "Pedir exclusão da conta": com a constante única, o mesmo
  rótulo nos dois.

## 7. Pendências
- **modulo-core:** E1, E2, E3, E4, E5, B1 a B7 e C2.
- **engenheiro-apps:** C1, E1 e E2 na página pública, P1, L1 (opcional).
- **corretor-redundancias:** parecer dos textos do §1 e do C1.
- **Alexandre:** L2 (o escritório vê o trajeto?).
