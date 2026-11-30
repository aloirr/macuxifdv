# Aviso de sessão por inatividade no BKO e no portal (T-0211, v1.0.44)

> 2026-11-30 · designer-ux. Regra: RN-CORE-82; desenho técnico: ADR 0079 (D5, cliente). Segue a regra 12 (30/11: botões
> embaixo, juntos, principal à esquerda; spec em `docs/design/v1044-entrada-sem-empresa.md` §6) e o aviso sem prefixo (ADR 0078
> D6). Gerador: `docs/design/simulacoes/v1044-sessao/gerar.mjs` (Chromium, escala 2). Só dados fictícios. Os apps Campo e
> Gestão não mudam (ADR 0079 D6).

## 1. Decisões
- **Diálogo, não faixa.** O aviso tem prazo e a sessão acaba se ninguém agir: precisa ser visto mesmo por quem voltou à aba
  agora ou está no meio de um formulário longo. Faixa no topo some de vista com a página rolada. Diálogo de alerta
  (`role="alertdialog"`, modal), sobre véu; a partir de 640 px, cartão de 400 px centrado; abaixo disso, folha que sobe de
  baixo (como o `Dialog` do BKO). **Não fecha clicando fora.** Atende ao WCAG 2.2.1 (avisar antes do fim e deixar estender com
  uma ação simples).
- **Com contagem regressiva**, "m:ss", em 600 (ênfase, manual §5.2; MC-2101), com algarismos de largura fixa (o texto não dança), atualizada a cada
  segundo. A pessoa sabe se dá tempo de terminar o que faz. O leitor de tela ouve a frase **uma vez, ao abrir**, por extenso
  ("Ela termina em 1 minuto e 59 segundos por falta de uso."); o relógio na tela não é anunciado a cada segundo.
- **Um botão só**, na barra de baixo do diálogo, **à esquerda** (regra 12): "Continuar" (inatividade) ou "Entendi" (teto). O
  foco vai para ele ao abrir; Tab não sai do diálogo; Esc faz o mesmo que o botão.
- **Volta ao Entrar** com o aviso na **área de avisos que já existe** (abaixo do título), **tom atenção** (`Notice
  tone="warning"`, `#7A4F00` no `#FFF1D6`, 6,38:1, ícone de alerta, `role="alert"`). Não é erro da pessoa (perigo) nem
  confirmação (destaque): ela perdeu a sessão sem querer e precisa entrar de novo.

## 2. O aviso "Sua sessão vai expirar"
Aparece quando o `avisoDeExpiracao` do SDK diz `mostrar` (2 min antes da menor das duas expirações).

| | Inatividade (`continuar: true`) | Teto (`motivo: 'teto'`) |
|---|---|---|
| Título | **Sua sessão vai expirar** | **Sua sessão vai expirar** |
| Texto | "Ela termina em **1:59** por falta de uso." | "Ela termina em **1:59** pelo limite de tempo. Salve o que estiver fazendo." |
| Botão (principal, à esquerda) | **Continuar** → chama a rota de continuar (conta como uso); enquanto espera, "Continuando…" desabilitado; na resposta, o aviso fecha | **Entendi** → fecha o aviso (não há "Continuar": não adiantaria) |
| PNG | `bko-aviso-inatividade-1366.png`, `bko-aviso-inatividade-390.png` | `bko-aviso-teto-1366.png` |

Medidas (iguais ao `Dialog` do BKO): título 20/28 bold `ink`; texto 15/22 `ink`; ícone de relógio 22 px em `warning`
(`#7A4F00`) à esquerda do título; respiro 20; botão 42 de altura, mínimo 160 px (na folha abaixo de 640 px, largura toda e 44 de altura, alvo de toque, MC-2100); véu
`ink` a 45%; `z` acima de qualquer outro diálogo (o aviso vence um popup aberto).

Comportamento (para o `engenheiro-apps`):
- O app recalcula `avisoDeExpiracao` a cada segundo enquanto houver sessão e passa `restanteMs`; o aviso some sozinho quando
  `mostrar` fica falso (por exemplo, a pessoa agiu em outra aba e as expirações vieram novas).
- "Continuar" que falha por rede: o aviso continua aberto, o botão volta a "Continuar" e a contagem segue (sem texto novo; se
  o tempo acabar, vale o fim normal).
- "Entendi" no teto: o aviso não volta a abrir na mesma sessão.
- Ao zerar (ou no 401 `SESSAO_INATIVA`/`SESSAO_TETO`): limpa a sessão e vai ao Entrar (§3). Nada de tela intermediária.
- Mesmo comportamento no BKO e no portal `config.`.

## 3. Volta ao Entrar
| Motivo (código do 401) | Aviso (tom atenção, abaixo do título) | PNG |
|---|---|---|
| `SESSAO_INATIVA` | "Sua sessão expirou por inatividade." | `bko-entrar-inatividade-1366.png`, `bko-entrar-inatividade-390.png` |
| `SESSAO_TETO` (BKO e portal) | "Sua sessão chegou ao limite de tempo. Entre novamente." | `bko-entrar-teto-1366.png`, `config-entrar-teto-1366.png` |

- Textos do SDK (`mensagemDoFimDeSessao`), sem prefixo; nada de "Continuar" no Entrar.
- O **e-mail fica preenchido** quando a tela o conhece (a pessoa que estava na sessão) e o **foco vai para a Senha**; sem o
  e-mail, a tela abre como sempre, com o foco no E-mail.
- Um aviso por vez (§3 da `v1044-entrada-sem-empresa.md`): ao tentar entrar, ele dá lugar ao resultado (erro de credenciais
  ou entrada). O aviso não volta ao recarregar a página.
- O Entrar continua sem a barra de ações (regra 12, §6.1 da `v1044-entrada-sem-empresa.md`: uma ação só).

## 4. Kit (`packages/ui`, web)
- Pura (`src/comum/aviso-de-sessao.ts`): `TEXTOS_AVISO_DE_SESSAO`, `relogioDoRestante(ms)` ("m:ss", para cima),
  `leituraDoRestante(ms)` (por extenso), `conteudoDoAvisoDeSessao({ motivo, continuar, restanteMs })` → `{ titulo, texto,
  leitura, botao: { rotulo, acao: 'continuar' | 'fechar' } }`. `continuar: false` vale como teto.
- Componente (`src/web/aviso-de-sessao.tsx`), sem hooks:
  `<AvisoDeSessao aviso={{ motivo, continuar, restanteMs }} aoContinuar={...} aoFechar={...} continuando={bool} />`
  — monte só quando `mostrar`. testIDs: `aviso-sessao`, `aviso-sessao.relogio`, `aviso-sessao.continuar`,
  `aviso-sessao.fechar`; ids `aviso-sessao-titulo` e `aviso-sessao-leitura`.
- O Entrar usa o `Notice tone="warning"` que já existe; nenhum componente novo.

## 5. Premissas
1. O aviso é o mesmo no BKO e no portal (sem a faixa da marca dentro do diálogo; o contexto é a própria tela).
2. A cor e o layout novos (diálogo com relógio em `warning`) passam pela validação do design-de-marca.
3. Dado não salvo de formulário aberto se perde ao fim da sessão; guardar rascunho está fora desta tarefa.
