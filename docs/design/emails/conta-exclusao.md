# E-mails da exclusão de conta (T-0221, RN-CORE-97)

> Designer-ux, 30/11/2026. Regra: RN-CORE-97 (doc 03, branch `nuvem/T-0221-gerente-projetos-tarefa`); desenho
> `docs/desenho/T-0221.md` §3.2 e §3.3; ADR 0088. Layout: o **layout-base** de [`redefinir-senha.md`](redefinir-senha.md) §2 e §5,
> sem mudança (logo, título, uma linha de contexto, bloco opcional, assinatura; tabelas, estilos inline, modo escuro, versão só
> texto). Base dos cortes: R-20261110-192153 (só o que o usuário usa para agir) e R-20261110-093124 (uma informação, um lugar).

## 1. Os três e-mails

Os três vão ao **usuário que pediu a exclusão**, no endereço da conta. O administrador não recebe e-mail: o aviso a ele é a
notificação do sino do BKO e o push no Gestão (desenho §3.4).

| Modelo | Quando sai | Para |
|---|---|---|
| `conta_exclusao_recebida` | O servidor grava o pedido (app, BKO ou página pública com a senha certa). Não sai de novo quando o pedido já estava aberto (RN-CORE-97 b). | endereço da conta |
| `conta_exclusao_recusada` | O administrador recusa, com o motivo (RN-CORE-97 c). | endereço da conta |
| `conta_exclusao_executada` | O administrador executa (RN-CORE-97 e). | endereço **original**, lido antes da anonimização e não gravado (desenho §3.3, item 6) |

**Pré-cabeçalho:** nenhum texto escondido (layout-base §5). A prévia da caixa de entrada mostra o título e a linha de contexto,
que já são o resumo; a coluna "Prévia" abaixo é o que aparece ali.

### 1.1 `conta_exclusao_recebida`

| Parte | Texto |
|---|---|
| Assunto | **Pedido de exclusão da sua conta** |
| Prévia | Seu pedido foi para o administrador da {empresa_nome}… |
| Título | **Seu pedido foi para o administrador da {empresa_nome}** |
| Contexto | Se não foi você que pediu, fale com ele. |
| Bloco | — |
| Botão | — |
| Rodapé | Equipe Macuxi FDV · Boa Vista, RR · macuxifdv.com.br |

Fora: "Recebemos o seu pedido" (o assunto já diz), o prazo de guarda (vai no e-mail da execução, quando vale), "você vai receber
outro e-mail com a decisão" (funcionamento) e o link do app (não há o que fazer nele).

### 1.2 `conta_exclusao_recusada`

| Parte | Texto |
|---|---|
| Assunto | **Pedido de exclusão da sua conta recusado** |
| Prévia | Sua conta continua ativa. Dúvidas sobre o motivo… |
| Título | **Sua conta continua ativa** |
| Contexto | Dúvidas sobre o motivo: fale com o administrador da {empresa_nome}. |
| Bloco | rótulo **Motivo** (13/18 `#5B6673`) e o `{motivo}` em 15/22 grafite, fonte do texto (não mono), com as quebras de linha mantidas |
| Botão | — |
| Rodapé | igual |

- O `{motivo}` é o texto do administrador como ele escreveu (10 a 500 letras), escapado (`escaparHtml`). Nunca vai para o assunto
  nem para log.
- Fora: "O administrador da {empresa_nome} recusou a exclusão" (o assunto já diz; RD-4018), "Você pode pedir de novo" (está no app e na página pública, o pedido continua disponível) e "Olá, {nome}".

### 1.3 `conta_exclusao_executada`

| Parte | Texto |
|---|---|
| Assunto | **Sua conta no Macuxi foi excluída** |
| Prévia | A {empresa_nome} apagou os seus dados pessoais. Pedidos, visitas… |
| Título | **A {empresa_nome} apagou os seus dados pessoais** |
| Contexto | Pedidos, visitas, documentos fiscais e o registro de auditoria ficam guardados por 5 anos, por obrigação legal, sem identificar você. |
| Bloco | — |
| Botão | — |
| Rodapé | igual |

- A frase do contexto é a `FRASE_GUARDA_LEGAL_CONTA` (SDK), **a mesma** das telas (app, BKO e página pública; ver [`../loja-play/revisao-ux-T-0221.md`](../loja-play/revisao-ux-T-0221.md) §1). Uma frase, um texto: muda num lugar só.
- Sem nome do usuário (no `To:` também não: a conta já foi anonimizada; o `To:` leva só o endereço).
- Fora: "A {empresa_nome} excluiu a sua conta no Macuxi" (o assunto já diz; RD-4018), "Você não consegue mais entrar" (consequência que o título já cobre), a lista do que foi apagado item a item (o título
  resume; a lista está na página pública e no app, onde a pessoa decide) e qualquer link para entrar.

## 2. Versão só texto (`text/plain`, mesma ordem)

```
Seu pedido foi para o administrador da Distribuidora Exemplo

Se não foi você que pediu, fale com ele.

--
Equipe Macuxi FDV · Boa Vista, RR · macuxifdv.com.br
```

```
Sua conta continua ativa

Dúvidas sobre o motivo: fale com o administrador da Distribuidora Exemplo.

Motivo
Há pedidos seus em aberto. Fale comigo antes de pedir de novo.

--
Equipe Macuxi FDV · Boa Vista, RR · macuxifdv.com.br
```

```
A Distribuidora Exemplo apagou os seus dados pessoais

Pedidos, visitas, documentos fiscais e o registro de auditoria ficam guardados por 5 anos, por obrigação legal, sem identificar você.

--
Equipe Macuxi FDV · Boa Vista, RR · macuxifdv.com.br
```

Dados fictícios.

## 3. Dados de cada modelo

| Modelo | `empresa_nome` | `motivo` (texto livre) | `nome` | senha, `apps`, `validade_horas` |
|---|---|---|---|---|
| `conta_exclusao_recebida` | sim | — | só no `To:` | — |
| `conta_exclusao_recusada` | sim | sim, obrigatório | só no `To:` | — |
| `conta_exclusao_executada` | sim | — | — | — |

Hoje o `DadosMensagemEmailSchema` exige `login`, `senha` e `validade_horas` (feito para os e-mails de senha). Os três modelos
precisam de uma carga própria, sem senha; o `motivo` de hoje é o enum do `nova_senha` e não serve para o texto da recusa (outro
nome de campo, por exemplo `motivo_recusa`). A forma da carga é do engenheiro-software.

## 4. Quem implementa

| Dono | Arquivo | O que muda |
|---|---|---|
| engenheiro-software | `packages/platform-sdk/src/email/modelos.ts` | `MODELOS_EMAIL` com os três modelos, `ASSUNTOS_EMAIL`, carga sem senha (§3), título, contexto e bloco do §1 no mesmo `montar` do layout-base; a frase da guarda vem de uma constante única |
| engenheiro-software | `packages/platform-sdk/src/email/modelos.test.ts` | assunto e título por modelo, `motivo_recusa` escapado, sem nome no corpo, versão só texto igual ao HTML |
| modulo-core | `modules/core/api/conta-exclusao.ts` | enfileira cada e-mail no momento da tabela do §1, com o endereço original no `executada` |

## 5. Pendências antes do lote
- **corretor-redundancias:** parecer dos textos do §1 e §2.
- **design-de-marca:** nada novo de cor ou layout (é o layout-base já validado); só confirma.
