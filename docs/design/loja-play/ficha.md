# Ficha da Play Store: Macuxi Campo e Macuxi Gestão (T-0221, PS1)

> 2026-11-30 · designer-ux · **proposta para o Alexandre aprovar** (a página dele é [`simulacao.md`](simulacao.md)). Nada vai à
> loja antes do "aprovado". Textos em pt-BR. Os números entre colchetes são a contagem de caracteres (como a Play conta:
> letras, espaços e pontuação; quebra de linha conta 1), conferida com `node docs/design/loja-play/contar.mjs`.
> Os marcadores `{{EMAIL_SUPORTE}}` e `{{URL_POLITICA_PRIVACIDADE}}` ficam para o Alexandre preencher; o site `macuxifdv.com.br` (o mesmo da assinatura do e-mail, manual da marca §7) está a confirmar por ele.
> Imagens: `node docs/design/loja-play/gerar.mjs` (dados fictícios; nenhum cliente real).

## 1. Resumo dos campos da loja

| Campo da Play | Macuxi Campo | Macuxi Gestão |
|---|---|---|
| Pacote (já no `app.config.ts`) | `br.com.macuxi.campo` | `br.com.macuxi.gestao` |
| Nome do app (≤ 30) | `Macuxi Campo` [12] | `Macuxi Gestão` [13] |
| Descrição curta (≤ 80) | §2.1 [69] | §3.1 [75] |
| Descrição completa (≤ 4.000) | §2.2 [1.928] | §3.2 [1.672] |
| Categoria | Empresa (Business) | Empresa (Business) |
| Tags sugeridas | Vendas, Produtividade | Vendas, Produtividade |
| E-mail de contato | `{{EMAIL_SUPORTE}}` | `{{EMAIL_SUPORTE}}` |
| Site | `macuxifdv.com.br` | `macuxifdv.com.br` |
| Política de privacidade (obrigatória) | `{{URL_POLITICA_PRIVACIDADE}}` | `{{URL_POLITICA_PRIVACIDADE}}` |
| Ícone 512×512 | `icone-campo-512.png` | `icone-gestao-512.png` |
| Gráfico de recursos 1024×500 | `banner-campo-1024x500.png` | `banner-gestao-1024x500.png` |
| Capturas de tela do celular 1080×1920 | `capturas/campo-1…4-*.png` | `capturas/gestao-1…4-*.png` |
| Acesso ao app (revisão do Google) | §5 | §5 |

O nome na loja é o mesmo que aparece embaixo do ícone no celular (`nome` em `apps/mobile/app.config.ts`). A Play não aceita
palavra-chave no nome, por isso "Força de Vendas" fica na descrição e no banner, não no nome.

## 2. Macuxi Campo (vendedor e promotor)

### 2.1 Descrição curta [69]
```text
Pedido, rota e check-in para vendedor e promotor, mesmo sem internet.
```

### 2.2 Descrição completa [1.928]
```text
Para usar o Macuxi Campo, você precisa de um login fornecido pela empresa em que trabalha, que contrata o Macuxi Força de Vendas. O app não tem cadastro aberto: sem esse acesso, ele não passa da tela de entrada.

O Macuxi Campo é o app do vendedor e do promotor na rua. Ele guarda no celular o que você precisa para o dia e funciona sem internet: o que você faz sem sinal fica na fila e é enviado na próxima sincronização.

Para o vendedor
• Início com a meta do mês, os recados da supervisão, os orçamentos e os pedidos a faturar.
• Rota do dia com as visitas em ordem, check-in e checkout em cada cliente.
• Catálogo com preço, estoque e busca por código, marca ou descrição.
• Pedido e orçamento no celular, com as regras de desconto da empresa, envio para aprovação quando preciso e o pedido em PDF.
• Ficha do cliente com histórico de compras, títulos e fotos do ponto de venda.
• Acompanhamento das metas e da sua performance no mês.

Para o promotor (trade marketing)
• Visita à loja com check-in e checkout.
• Registro de gôndola, participação na prateleira, preço, ruptura e validade, com fotos.

Para todos
• Pesquisas e treinamentos enviados pela empresa.
• Notificações de pedidos, aprovações e recados.

Localização
O Macuxi Campo usa a localização do celular para registrar o check-in e o checkout nas visitas e, quando a empresa liga esse recurso, o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho a localização não é registrada. Enquanto o registro está ligado, o Android mostra uma notificação fixa do app.

Câmera e fotos
A câmera é usada para fotografar o ponto de venda, a gôndola e a fachada do cliente. A galeria serve para anexar fotos já tiradas.

O Macuxi Campo é parte do Macuxi Força de Vendas, que também tem o Macuxi Gestão, para supervisores e gerentes, e o painel web da empresa.

Dúvidas ou suporte: {{EMAIL_SUPORTE}} · macuxifdv.com.br
```

## 3. Macuxi Gestão (supervisor e gerente)

### 3.1 Descrição curta [75]
```text
Equipe de vendas, ranking e aprovação de pedidos para supervisor e gerente.
```

### 3.2 Descrição completa [1.672]
```text
Para usar o Macuxi Gestão, você precisa de um login de supervisor ou gerente fornecido pela empresa em que trabalha, que contrata o Macuxi Força de Vendas. O app não tem cadastro aberto: sem esse acesso, ele não passa da tela de entrada.

O Macuxi Gestão é o app de quem lidera a equipe de vendas. Ele mostra o dia da equipe e guarda no celular o último resultado, para consultar mesmo sem internet.

O que você acompanha
• Equipe agora: quem está em visita, em rota ou sem check-in, com as vendas, as visitas e a cobertura do dia.
• Ficha de cada pessoa da equipe, com as vendas do dia e do mês, as visitas e, quando a empresa liga esse recurso, o trajeto do dia.
• Ranking da equipe por vendas, pedidos, positivação, ticket médio e outros indicadores, no dia, na semana ou no mês.
• Alertas da equipe, como cliente sem visita.

O que você decide
• Aprovações: os pedidos que precisam da sua decisão, com o motivo e o prazo, para aprovar ou rejeitar no celular.
• Pedido em nome de um vendedor da sua equipe.

Notificações
Avisos de pedidos para aprovar e recados.

Localização (só para o supervisor)
Quando a empresa liga o registro do trajeto, o Macuxi Gestão usa a localização do supervisor para registrar o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho a localização não é registrada. Enquanto o registro está ligado, o Android mostra uma notificação fixa do app. O gerente não tem a localização registrada.

O Macuxi Gestão é parte do Macuxi Força de Vendas, que também tem o Macuxi Campo, para vendedores e promotores, e o painel web da empresa.

Dúvidas ou suporte: {{EMAIL_SUPORTE}} · macuxifdv.com.br
```

## 4. Localização em segundo plano (declaração da Play e aviso no app)

A Play exige, para quem pede "Permitir o tempo todo" (`ACCESS_BACKGROUND_LOCATION`): (a) um **aviso em destaque dentro do app,
antes da janela do Android**, que diga que o app coleta a localização, para qual recurso, e que isso acontece também com o app
fechado ou fora de uso; (b) a **declaração no Play Console** com a descrição do recurso; (c) um **vídeo curto** mostrando o aviso,
a janela do Android e o recurso funcionando.

### 4.1 O que o app tem hoje (conferido no código, 30/11/2026)
- `apps/mobile/src/lib/permissoes.ts` (RN-CORE-37): linha "Localização o tempo todo" com o motivo
  "Check-in e trajeto no horário de trabalho.", e o passo 2 "Em Permissões › Localização, marque Permitir o tempo todo.".
- `apps/mobile/app.config.ts`: texto do sistema "O Macuxi Campo usa a localização para registrar o check-in na visita ao cliente."
- **Falta para a Play:** desde a R-20261120-052422 o app abre as janelas do Android direto na abertura e a tela "Permissões"
  só aparece se alguma ficar negada. Logo, **não há aviso antes da janela**, e o motivo atual não diz "com o app fechado ou fora
  de uso". A revisão do Google recusa o app assim. A notificação fixa "Macuxi Campo ativo", sem texto, também não diz que é a
  localização (o teste `apps/mobile/src/lib/trajeto.test.ts` proíbe a palavra); a Play aceita, mas o aviso em destaque precisa
  existir.
- **Conflito para o Alexandre decidir:** a RN-CORE-13 diz "sem termo nem aceite" e as regras do corretor tiram do app texto sobre
  "o que o sistema faz por trás". O aviso abaixo é exigência da Play e não passa sem ele; proponho que entre como exceção
  registrada. Quem monta a tela é o `engenheiro-apps` (shell); o texto é este.

### 4.2 Texto do aviso em destaque (proposta)
> **Ajuste de 30/11/2026 (RN-CORE-13 nova, "T2 sim"):** entram o "Agora não", que só adia, e o link "Política de privacidade".
> O Voltar também adia. Conferido na implementação (`apps/mobile/src/lib/aviso-localizacao.ts`, branch
> `nuvem/T-0221-engenheiro-apps-aviso-localizacao`) e nos prints `apps/mobile/docs/prints/T-0221-aviso-localizacao-*.png`.

Tela cheia, antes da primeira janela de localização, no padrão da tela "Permissões" (faixa Azul noite com o título, cartão branco,
um botão principal). Só aparece enquanto falta "Permitir o tempo todo", no Campo e no Gestão do supervisor.

| Item | Campo | Gestão (só o supervisor) |
|---|---|---|
| Título (faixa) | `Localização` [11] | `Localização` [11] |
| Texto | `O Macuxi Campo coleta a localização do celular para registrar o check-in e o checkout nas visitas e o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho, nada é registrado.` [229] | `O Macuxi Gestão coleta a localização do celular para registrar o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho, nada é registrado.` [192] |
| Linha de apoio | `Quem vê: o seu supervisor e o escritório da empresa.` [52] | `Quem vê: o seu gerente e o escritório da empresa.` [49] |
| Passo seguinte | `Na próxima tela, toque em "Durante o uso do app". Depois, marque "Permitir o tempo todo".` [89] | igual [89] |
| Link (fora do cartão, abre o navegador) | `Política de privacidade` [23] → `/privacidade` | igual [23] |
| Botão principal (52 px) | `Continuar` [9] | `Continuar` [9] |
| Botão neutro (44 px, embaixo) | `Agora não` [9] | `Agora não` [9] |

- O "Continuar" abre a janela do Android ("durante o uso") e, em seguida, o passo 2 que o app já tem.
- "Agora não" e o Voltar do Android só adiam: nenhuma janela de localização abre nesta rodada. A RN-CORE-37 continua exigindo a
  permissão: a tela "Permissões" segue com a linha da localização, e o botão dela passa de novo por este aviso.
- Não é termo nem aceite: o "Continuar" só evita repetir o aviso entre os dois passos da mesma abertura.
- Premissa a confirmar: "Quem vê" segue o `core.trajeto.ver_equipe` (padrão supervisor e gerente, só da própria equipe;
  `docs/design/tracking/spec.md` §1). Se o escritório não vê, a linha fica "Quem vê: o seu supervisor."

### 4.3 Texto da declaração no Play Console (campo "descrição do recurso", proposta)
```text
O Macuxi Campo é o app de força de vendas usado por vendedores e promotores contratados por empresas licenciadas. A localização em segundo plano registra o trajeto do dia de trabalho, entre o início e o fim do expediente definidos pela empresa, para que o supervisor acompanhe as visitas da equipe; também registra o check-in e o checkout em cada cliente. O registro para fora do expediente, em feriados, ausências e ao sair da conta, e uma notificação fixa fica visível enquanto ele está ligado.
```
[496] (o Gestão usa o mesmo texto trocando o começo por "O Macuxi Gestão é o app do supervisor e do gerente…" e "o trajeto do
dia de trabalho do supervisor, para que o gerente acompanhe a equipe", sem o check-in.)

### 4.4 Roteiro do vídeo (30 s, Campo; o Gestão repete com o login de supervisor)
Gravação da tela do celular (Android 11 ou superior), vertical, sem som, com login de teste e dados fictícios. Rastreamento
ligado no BKO para a empresa de teste antes de gravar.

| Tempo | O que aparece na tela | Legenda (opcional, na edição) |
|---|---|---|
| 0–3 s | Ícone do Macuxi Campo na tela do celular; toque para abrir; tela de entrada com o logo | "Macuxi Campo" |
| 3–8 s | Aviso em destaque "Localização" (§4.2) inteiro, parado 3 s para ler; toque em "Continuar" | "Aviso antes do pedido de permissão" |
| 8–12 s | Janela do Android "Permitir que o Macuxi Campo acesse a localização?"; toque em "Durante o uso do app" | |
| 12–18 s | Passo 2: o app leva às configurações; toque em "Permitir o tempo todo"; volta ao app | "Permitir o tempo todo" |
| 18–23 s | Login (usuário de teste) e Rota de hoje; check-in no "Mercado Exemplo" | "Check-in na visita" |
| 23–27 s | Botão início do Android (app em segundo plano); a notificação fixa "Macuxi Campo ativo" na barra | "Trajeto registrado com o app fechado" |
| 27–30 s | Gestão, na Ficha da "Ana Exemplo": cartão "Trajeto do dia" com a linha | "O supervisor vê o trajeto do dia" |

## 5. Acesso para a revisão do Google
Os apps só funcionam com login de empresa licenciada, por isso o Play Console pede "instruções de acesso". Proposta: uma empresa
de demonstração só para a revisão, com dados fictícios, um usuário vendedor (Campo) e um supervisor (Gestão), rastreamento ligado
e um pedido aguardando aprovação. Texto do campo:
```text
O app exige login de uma empresa que contrata o Macuxi Força de Vendas. Use a empresa de testes abaixo (dados fictícios). Na primeira abertura, conceda as permissões pedidas; a sincronização leva cerca de 1 minuto.
Código da empresa: {{CODIGO_EMPRESA_REVISAO}}
Usuário: {{USUARIO_REVISAO}}
Senha: {{SENHA_REVISAO}}
```
Quem cria a empresa e os usuários: `modulo-core`/BKO, por pedido do gerente. Os dados nunca vêm de cliente real.

## 6. Pendências fora do designer-ux
1. ~~**engenheiro-apps:** tela do aviso em destaque (§4.2)~~: feita no branch `nuvem/T-0221-engenheiro-apps-aviso-localizacao`;
   revisão em [`revisao-ux-T-0221.md`](revisao-ux-T-0221.md).
2. ~~**Alexandre:** decidir a exceção à RN-CORE-13~~: aprovada, "T2 sim" (30/11/2026, ~18h45); RN-CORE-13 nova no doc 03.
3. **Alexandre:** e-mail de suporte, site e URL da política de privacidade (a Play exige a política publicada e citando
   localização, câmera, fotos e notificações).
4. **gerente-projetos:** formulário de Segurança dos dados (Data safety) e classificação de conteúdo no Play Console.
5. **design-de-marca:** validar banner, ícone e capturas (§ simulacao.md, "Dúvidas de marca").
