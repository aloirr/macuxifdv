# Parecer de marca: aviso de sessão por inatividade no BKO e no portal (T-0211, v1.0.44)

> 30/11/2026 · design-de-marca · `nuvem/v1044-designer-ux-sessao` @ `b03cf1b44` (spec `docs/design/v1044-sessao-inatividade.md`,
> 7 PNGs em `docs/design/simulacoes/v1044-sessao/`, kit `AvisoDeSessao` web e a parte pura em `comum/aviso-de-sessao.ts`).
> Comparado com `docs/marca/manual.md` e com os PNGs da entrada aprovados pelo dono do produto em 30/11 ("A sim", `9d74d1bb0`).
> A regra 12 (decisão do dono do produto de 30/11) vale aqui: um botão só, embaixo, à esquerda.

## Veredito: **liberado com ajustes**

O diálogo usa o mesmo desenho do `Dialog` do BKO: véu grafite a 45%, cartão branco de 400 px com cantos de 16 e, no celular, uma
folha que sobe de baixo. O título fica em 20/700 grafite, o texto em 15 e há um botão principal Azul noite. Nenhuma cor nova, fonte
do sistema e nada da marca dentro do diálogo. Os tons estão certos. Fica um ajuste médio de peso no relógio (MC-2101).

## 1. O que foi conferido

| Ponto | Situação |
|---|---|
| Relógio (ícone) | **Conforme.** `text-warning` `#7A4F00` no branco (7,13:1; o ícone pede 3:1). O aviso é uma situação real, sempre com texto ao lado: é o papel da cor de aviso (§3), e não serve de enfeite. Mesmo tom da volta ao Entrar. |
| Relógio (contagem "1:59") | **Cor e fonte conformes**: grafite, fonte de texto com `tabular-nums` (§5.1, número não é código). **Peso**: ajuste MC-2101. |
| Título e texto | **Conforme.** 20/28 em 700 (título de diálogo, §5.3) e 15/22 em grafite (15,26:1 no Pérola; 16,48:1 no branco). |
| Botão | **Conforme.** `primary` Azul noite com texto branco (12,77:1), 600, 42 px e no mínimo 160 px, à esquerda. "Continuando…" desabilitado na Névoa com `#5B6673` (5,03:1). Na folha do celular, 42 px de altura: mesmo ponto do MC-2100 (T-0209, kit web), sem achado novo. |
| Véu e cartão | **Conforme.** `bg-ink/45` e `rounded-2xl bg-surface shadow-xl`, iguais ao `Dialog` (`overlay.tsx:117,179`). A sombra é a do kit e não fica no logo. |
| Volta ao Entrar | **Conforme.** `Notice tone="warning"`, `#7A4F00` no `#FFF1D6` (6,38:1), ícone de alerta, abaixo do título, no lugar dos avisos que já existe (BKO e portal, 1366 e 390). O tom é coerente com o resto da entrada: o erro da pessoa fica no perigo, a confirmação ("Senha criada.", "enviado") no destaque e a perda de sessão sem culpa dela na atenção, como a "empresa suspensa". Nada de verde nem de laranja. |
| Coerência com os PNGs aprovados | **Conforme.** Faixa com o nome da área, título "Entrar" 24/700, campos com borda Campo, foco Azul noite na Senha, "Esqueci a senha" em Azul noite 600 e rodapé "© 2026 Macuxi". Sem barra no Entrar (§6.1 da spec da entrada). |
| Tipografia | **Conforme.** `gerar.mjs:37` com a pilha do sistema; sem `@font-face`, Archivo ou Plex. |
| Logo | **Conforme.** O diálogo não leva o logo. O menu do BKO por trás do véu mantém o logo negativo, sem deformação. |

## 2. Achados

### MC-2101 · contagem do relógio em 700 · média
| Campo | Conteúdo |
|---|---|
| Onde | `packages/ui/src/web/aviso-de-sessao.tsx:66` (`<strong … className="font-bold tabular-nums">`); spec `docs/design/v1044-sessao-inatividade.md:14` ("em negrito"); simulação `docs/design/simulacoes/v1044-sessao/gerar.mjs:18-19,61` (`<b>` sem peso, 700 do navegador) e os 4 PNGs do aviso |
| Tipo | tipografia |
| Fere | manual §5.2: 700 só para título; valor em destaque é ênfase, 600 (mesmo ponto de MC-0142, MC-0147 e MC-0154). No diálogo, o "1:59" fica com o mesmo peso do título |
| Correção | `aviso-de-sessao.tsx:66`: `font-bold` → `font-semibold`; `gerar.mjs:61`: `.dialogo p b{font-variant-numeric:tabular-nums;font-weight:600}` e PNGs refeitos; spec:14 "em negrito" → "em 600 (ênfase)" |
| Dono | designer-ux |

## 3. Fora do escopo da marca (encaminhar ao dono, não catalogado)
- Texto de interface (designer-ux e corretor): a volta pelo teto diz "Entre novamente." e a volta da troca de senha diz "Entre de
  novo." (`v1044-entrada`, MC-2098). Pede uma forma só. A volta por inatividade não traz a ação.

## 4. Parecer
**Liberado com ajustes.** O MC-2101 (média) corrige antes do lote, e o reteste é no print do BKO e do portal. Na folha do celular,
o botão de 42 px segue o MC-2100 (kit web, T-0209). Os apps Campo e Gestão não mudam (ADR 0079 D6).
