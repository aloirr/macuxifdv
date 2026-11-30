# Parecer de marca — Especificação visual do menu e da hierarquia do BKO (T-0214, v1.0.46)

- Data: 30/11/2026 (Manaus)
- Escopo: `nuvem/T-0214-designer-ux-spec` @ `e260a88bfc19b2e54ea56c346d4b0153a26c5d17` — `docs/design/T-0214/` (README, 18 telas HTML, `base.css`, `t0214.css`, `gerar.mjs` e 35 PNGs em 1366 e 390 px).
- Referência de padrão: T-0213, `agente/designer-ux-t0213-simulacao-cadastro-bko` (`docs/design/simulacoes/cadastro-bko/base.css`). O `base.css` da T-0214 é cópia idêntica (conferido com `diff`).
- Evidência: leitura de `t0214.css`, `gerar.mjs` e das telas; prints `seletor-empresa-aberto-1366/390`, `menu-390-grupos-390`, `empresa-dados-cadastrais-1366`, `empresa-licencas-1366`, `usuario-janela-sem-licenca-1366`, `transferir-carteira-1366`, `usuarios-acoes-aberto-390`, `parametros-carteira-historico-1366` e `plataforma-empresas-1366`.

## Resultado: **liberado com ajustes** (5 achados: 1 média, 4 baixas; nenhuma alta)

Não há cor, fonte, peso nem tamanho fora do manual. Os ajustes são de papel da cor, de fonte de código e de área de proteção do logo, todos na spec do `designer-ux`. Corrigidos na spec, o `engenheiro-apps` (menu e seletor) e o `modulo-core` (Dados cadastrais) implementam já corrigido. Nada aqui pede decisão de marca do Alexandre: as decisões do §10 do README são de UX.

## Checklist

| Item | Conferência | Situação |
|---|---|---|
| A. Cor | 19 hex em CSS, HTML e gerador, todos da paleta (§3): `#1E3350`, `#F8F6F1`, `#16202A`, `#2B3743`, `#4A5562`, `#7A8593`, `#C9CED5`, `#DFE2E6`, `#ECEEF1`, `#C2540A`, `#F59A52`, situação com texto (`#1D6B4F`, `#7A4F00`, `#A8261B` e fundos). Nenhum "quase igual" | conforme, salvo MC-2006 e MC-2007 (papel) |
| A. Laranja | sol claro só no título de grupo do menu e na barra da tela atual (como hoje); sol laranja só como marcador do grupo atual na folha de 390 (barra de 3 px sobre a Névoa, papel "marcador"); nunca texto sobre claro | conforme |
| A. Situação | selos "Com falha", "Suspensa", "Em implantação" e "Sem acesso" sempre com texto; erro de licença em `#A8261B` com texto | conforme |
| A. Contraste | Azul noite com branco no `Sim | Não` e no `Transferir | Acrescentar | Retirar` (12,77); `#C9CED5` no `#2B3743` (7,67); caixa marcada Azul noite com ✓ branco | conforme |
| B. Logo | `macuxi-logo-negativo-grafite.svg` a 28 px no menu (1366) e 26 px no topo (390), acima do mínimo de 20 px; nome da distribuidora a 18 px abaixo, como a T-0213 | conforme, salvo MC-2005 (seletor) |
| B. Logo do cliente | painel "Logo" de Dados cadastrais mostra o logo da distribuidora como conteúdo, longe do logo Macuxi e em outro nível | conforme |
| C. Tipografia | só a pilha do sistema e a mono do §5.1; tamanhos 12, 13, 15, 17, 20 e 24; pesos 400, 500, 600 e 700; nada em 800/900 nem abaixo de 12 (a seta "▸" de 11 px vem do `base.css` da T-0213 e é ícone, não texto) | conforme, salvo MC-2003 e MC-2004 (mono) |
| C. Mesmo papel, mesmo peso | rótulos de campo 600; título da janela 20/700; título de página 24/700; grupo do menu 13/600 igual nos dois blocos | conforme |
| E. Aplicações | BKO: menu grafite, conteúdo no Pérola, cartões brancos, principal Azul noite; janela e rodapé fixo iguais aos da T-0213 | conforme |
| F. Voz | "Equipe Macuxi" e "Baixar o Macuxi Campo / Gestão" com o nome inteiro e maiúscula; textos curtos e diretos, sem jargão ("Nenhuma licença livre (25 de 25 em uso)…", "Transferir 212 clientes") | conforme |

## Achados

| ID | Onde | Tipo | Fere | Gravidade | Correção | Dono |
|---|---|---|---|---|---|---|
| MC-2003 | `docs/design/T-0214/gerar.mjs:143` (Empresa › Dados cadastrais, `empresa-dados-cadastrais-*.png`) | tipografia | §5.1 "Não é código: CNPJ e CPF…" | média | `<dt>CNPJ</dt><dd class="mono">12.345.678/0001-90</dd>` → `<dd class="num">…</dd>` (fonte de texto com `tabular-nums`); README §4 registra que CNPJ vai na fonte de texto | designer-ux (spec); modulo-core aplica na tela |
| MC-2004 | `docs/design/T-0214/gerar.mjs:80` e `t0214.css:5` (botão do seletor de empresa, `seletor-empresa-aberto-1366.png`) | tipografia | §5.1 código da empresa é mono | baixa | `<small>AM4821</small>` → `<small class="mono">AM4821</small>` (a lista do seletor, a ficha e Plataforma › Empresas já usam mono: mesmo código, mesma fonte) | designer-ux; engenheiro-apps aplica |
| MC-2005 | `t0214.css:4` `.seletor-empresa { margin-top: 14px }` (1366) e `t0214.css:44` `.topo-movel .emp` (390) | logo | §2.1 (nome da distribuidora fora da área de proteção) e §2.3 | baixa | 1366: `margin-top: 14px` → `18px` (altura do "M" no logo de 28 px ≈ 17,4 px; o `.empresa` da T-0213 já usa 18). 390: o botão fica a ~11 px da escrita (altura do "M" a 26 px ≈ 16 px) → `margin-left: 16px` e `max-width: 200px` → `180px`, para caber com o avatar | designer-ux; engenheiro-apps aplica |
| MC-2006 | `t0214.css:4` `.seletor-empresa` e `t0214.css:44` `.topo-movel .emp` | cor | §3 papéis: `#2B3743` é só tela atual, hover e divisória; `#7A8593` é borda no fundo claro | baixa | `background: #2b3743; border: 1px solid #7a8593` → `background: transparent; border: 1px solid #c9ced5` (contorno do botão sobre o escuro, 10,42:1 no grafite); `#2B3743` fica para o hover | designer-ux; engenheiro-apps aplica |
| MC-2007 | `t0214.css:3` `.divisa-menu` e README §1 ("divisa de 1 px (`#4A5562`…)") | cor | §3 Grafite do menu `#2B3743`: "tela atual, hover e divisória" | baixa | `background: #4a5562` → `#2b3743`, e o README §1 com o mesmo hex. Na folha de 390 (fundo branco) a divisa `#DFE2E6` já está certa | designer-ux; engenheiro-apps aplica |

## Nota (não é achado)
- O subtítulo da janela "Editar usuário" mostra o código interno em mono ("CL07", "OR09") e a lista mostra o "Código ERP" em texto ("0142"). São identificadores diferentes e o §5.1 não lista o código do usuário; fica como está. Se o designer-ux quiser um só, o critério é o do §5.1: mono só para o que a pessoa copia ou confere caractere a caractere.

## Pendências
- `designer-ux`: MC-2003 a MC-2007 na spec, antes de o `engenheiro-apps` e o `modulo-core` implementarem.
- Reteste no print do BKO (1366 e 390) do build v1.0.46, junto com o roteiro do testes.
- Os recados aos donos não foram gravados nesta sessão (HTTP 403 no repositório de recados); o gerente da T-0214 repassa este parecer.

---

## Rodada 2 — reteste @ `d2ec30776961ded78fc4deb76fec9180fbb949b7` (30/11/2026, Manaus)

- Evidência: `git diff e260a88b d2ec3077 -- docs/design/T-0214` (`t0214.css`, `gerar.mjs`, README e HTML) e os prints `seletor-empresa-aberto-1366/390`, `plataforma-empresas-1366`, `empresa-dados-cadastrais-1366`, `menu-390-grupos-390` e os novos `transferir-carteira-para-aberto-1366/390`. O `parametros-carteira-transferir-aberto` saiu.

### Resultado: **liberado com ajustes** (MC-2003 a MC-2007 fechados; 1 achado novo, baixo: MC-2008)

| ID | Conferência em d2ec3077 | Situação |
|---|---|---|
| MC-2003 | CNPJ em `<dd class="num">` (fonte de texto, `tabular-nums` pelo `base.css:6`); README §4 registra "CNPJ na fonte de texto com `tabular-nums` (classe `num`), não em mono". Print de Dados cadastrais conferido | fechado |
| MC-2004 | `<small class="mono">AM4821</small>` no botão do seletor; print 1366 mostra o código em mono, igual à lista e a Plataforma › Empresas | fechado |
| MC-2005 | 1366: `.seletor-empresa { margin-top: 18px }`. 390: `.topo-movel .emp { margin-left: 16px; max-width: 180px }`. README §2 com 18 px, 16 px e 180 px | fechado |
| MC-2006 | `background: transparent; border: 1px solid #c9ced5`, com `#2b3743` só em `:hover`, no 1366 e no 390; README igual | fechado |
| MC-2007 | `.divisa-menu { background: #2b3743 }`; README §1 com `#2B3743`; na folha de 390 segue `#DFE2E6` | fechado |

Varredura do que é novo: os hex acrescentados são todos da paleta (`#1E3350`, `#2B3743`, `#4A5562`, `#7A8593`, `#C9CED5`, `#DFE2E6`, `#ECEEF1`, branco); tamanhos 12, 15 e 20 e pesos 600 e 700, dentro da escala. O portal Plataforma (só Empresa e Plataforma, sem divisa) usa o mesmo shell, logo, seletor e papéis de cor do BKO: conforme. A retirada de "Equipe Macuxi" do portal é decisão de UX (Q7), sem efeito de marca.

### Achado novo

| ID | Onde | Tipo | Fere | Gravidade | Correção | Dono |
|---|---|---|---|---|---|---|
| MC-2008 | `docs/design/T-0214/gerar.mjs:287` (`transferir-carteira-para-aberto-1366/390.png`, botão "Transferir 212 clientes" desabilitado) | cor | §3 Névoa "botão desabilitado" e par `#5B6673` na Névoa (5,03) | baixa | `<button class="btn pri" disabled style="opacity:.45">` (Azul noite a 45% vira um azul acinzentado fora da paleta, com branco abaixo de 4,5:1) → botão desabilitado com fundo `#ECEEF1` e texto `#5B6673`, sem `opacity`; o README da janela registra o estado | designer-ux; engenheiro-apps aplica |

### Pendências
- `designer-ux`: MC-2008 na spec. Não segura a implementação do menu nem do seletor; o `engenheiro-apps` aplica o desabilitado já pelo par da Névoa.
- Reteste no print do BKO (1366 e 390) do build v1.0.46, junto com o roteiro do testes.
- Recados não gravados nesta sessão (HTTP 403 no repositório de recados); o gerente da T-0214 repassa.

---

## Rodada 3 — reteste @ `2478b8690d7b23355acaac421a6513762c80cafb` (30/11/2026, Manaus)

- Evidência: `git diff d2ec3077 2478b869 -- docs/design/T-0214` (`base.css`, `gerar.mjs`, README e HTML) e os prints regerados `transferir-carteira-para-aberto-1366/390` e `empresa-integracao-conector-1366`.

### Resultado: **liberado** (MC-2008 fechado; nenhum achado novo)

| ID | Conferência em 2478b869 | Situação |
|---|---|---|
| MC-2008 | `base.css:35` `.btn.pri:disabled { background: #eceef1; color: #5b6673; cursor: default; }`; o `style="opacity:.45"` saiu do `gerar.mjs` e do HTML (nenhum `opacity` na spec). Prints 1366 e 390: "Transferir 212 clientes" na Névoa com texto de apoio (5,03:1, §3). README §5 registra o estado sem transparência | fechado |

Varredura do que mudou:
- Integração › Conector: "Pela API" vira só texto (`.nota`, `#4A5562` no branco); sai a caixa cinza desenhada com `#ECEEF1`/`#C9CED5` em `style` solto. Menos sinal e sem hex inline: conforme.
- "Para" da transferência só com o nome; "Zerar dados" da empresa passa a "Zerar a empresa"; dados de licença 25 de 25 só no print sem licença. São decisões de UX e de texto, sem efeito de marca.
- Hex de toda a spec continuam na paleta (§3); nada novo de fonte, peso ou tamanho.
- Nota (não é achado): o `base.css` da T-0214 deixa de ser cópia idêntica do da T-0213 por uma linha (`.btn.pri:disabled`). Quando a T-0213 entrar no `main`, a regra vai junto para a base de lá, para o desabilitado ficar igual nas duas.

### Pendências
- Reteste no print do BKO (1366 e 390) do build v1.0.46, junto com o roteiro do testes, inclusive o botão desabilitado no `packages/ui`.
- Recados não gravados nesta sessão (HTTP 403 no repositório de recados); o gerente da T-0214 repassa.
