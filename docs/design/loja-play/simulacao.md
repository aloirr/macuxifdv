# Simulação da Play Store: Macuxi Campo e Macuxi Gestão (T-0221, PS1)

> 2026-11-30 · designer-ux · **para o Alexandre aprovar antes de publicar.** Tudo aqui é proposta: nada foi enviado à Play.
> Dados das imagens são fictícios ("Ana Exemplo", "Mercado Exemplo"); nenhum cliente real.
> Textos completos e contagem de caracteres: [`ficha.md`](ficha.md). Para refazer as imagens: `node docs/design/loja-play/gerar.mjs`.

## O que você precisa aprovar
Responda por item ("1 aprovado", "3 trocar …"):

1. **Nomes na loja:** "Macuxi Campo" e "Macuxi Gestão" (os mesmos do ícone no celular).
2. **Descrições curtas** (abaixo).
3. **Descrições completas** (abaixo), que começam dizendo que é preciso o login de uma empresa que contrata o Macuxi.
4. **Categoria:** Empresa (Business), nos dois.
5. **Ícones 512×512:** os mesmos do celular, sem mudança.
6. **Banners 1024×500.**
7. **Capturas:** 4 do Campo e 4 do Gestão, com a faixa de título no alto (ver item 13).
8. **Aviso de localização no app** (exigência da Play; aprovado em "T2 sim", RN-CORE-13).
9. **Roteiro do vídeo** de 30 s da declaração de localização.
10. **Preencher:** e-mail de suporte. Endereços fixos na ficha da loja: Política de privacidade
    `https://fdv.macuxifdv.com.br/privacidade` e exclusão de conta `https://fdv.macuxifdv.com.br/excluir-conta`.
11. **Site:** `macuxifdv.com.br` (o mesmo da assinatura do e-mail), **a confirmar pelo Alexandre**.
12. **Frase do banner do Gestão:** A "A equipe de vendas na palma da mão" ou B "Equipe, ranking e aprovações na palma da mão". A marca recomenda **B** (mesmo padrão do Campo: o que o app faz).
13. **Faixa de título nas capturas:** manter (recomendado pela marca: está na paleta e ajuda quem passa rápido pela loja) ou tirar.
14. **Quem vê o trajeto (L2):** o escritório da empresa vê o trajeto, além do supervisor? Se não vê, a linha do aviso fica
    "Quem vê: o seu supervisor." (no Gestão, "Quem vê: o seu gerente.").

## Macuxi Campo (vendedor e promotor)

<img src="icone-campo-512.png" width="128" alt="Ícone do Macuxi Campo">

**Nome:** Macuxi Campo · **Categoria:** Empresa

**Descrição curta** (69 de 80): Pedido, rota e check-in para vendedor e promotor, mesmo sem internet.

**Banner**

![Banner do Macuxi Campo](banner-campo-1024x500.png)

**Capturas** (1080×1920)

| | | | |
|---|---|---|---|
| ![Início](capturas/campo-1-inicio.png) | ![Rota](capturas/campo-2-rota.png) | ![Catálogo](capturas/campo-3-catalogo.png) | ![Sincronização](capturas/campo-4-sincronizacao.png) |
| Início | Rota de hoje | Catálogo | Sincronização |

**Descrição completa** (1.846 de 4.000)

> Para usar o Macuxi Campo, você precisa de um login fornecido pela empresa em que trabalha, que contrata o Macuxi Força de Vendas.
>
> O Macuxi Campo é o app do vendedor e do promotor na rua. Ele guarda no celular o que você precisa para o dia e funciona sem internet: o que você faz sem sinal fica na fila e é enviado na próxima sincronização.
>
> **Para o vendedor**
> • Início com a meta do mês, os recados da supervisão, os orçamentos e os pedidos a faturar.
> • Rota do dia com as visitas em ordem, check-in e checkout em cada cliente.
> • Catálogo com preço, estoque e busca por código, marca ou descrição.
> • Pedido e orçamento no celular, com as regras de desconto da empresa, envio para aprovação quando preciso e o pedido em PDF.
> • Ficha do cliente com histórico de compras, títulos e fotos do ponto de venda.
> • Acompanhamento das metas e da sua performance no mês.
>
> **Para o promotor (trade marketing)**
> • Visita à loja com check-in e checkout.
> • Registro de gôndola, participação na prateleira, preço, ruptura e validade, com fotos.
>
> **Para todos**
> • Pesquisas e treinamentos enviados pela empresa.
> • Notificações de pedidos, aprovações e recados.
>
> **Localização**
> O Macuxi Campo usa a localização do celular para registrar o check-in e o checkout nas visitas e, quando a empresa liga esse recurso, o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho a localização não é registrada. Enquanto o registro está ligado, o Android mostra uma notificação fixa do app.
>
> **Câmera e fotos**
> A câmera é usada para fotografar o ponto de venda, a gôndola e a fachada do cliente. A galeria serve para anexar fotos já tiradas.
>
> O Macuxi Campo é parte do Macuxi Força de Vendas, que também tem o Macuxi Gestão, para supervisores e gerentes, e o painel web da empresa.
>
> Dúvidas ou suporte: {{EMAIL_SUPORTE}} · macuxifdv.com.br

(Na loja os títulos de seção aparecem como texto simples; o negrito aqui é só para leitura.)

## Macuxi Gestão (supervisor e gerente)

<img src="icone-gestao-512.png" width="128" alt="Ícone do Macuxi Gestão">

**Nome:** Macuxi Gestão · **Categoria:** Empresa

**Descrição curta** (75 de 80): Equipe de vendas, ranking e aprovação de pedidos para supervisor e gerente.

**Banner**

![Banner do Macuxi Gestão](banner-gestao-1024x500.png)

**Capturas** (1080×1920)

| | | | |
|---|---|---|---|
| ![Equipe](capturas/gestao-1-equipe.png) | ![Ranking](capturas/gestao-2-ranking.png) | ![Trajeto do dia](capturas/gestao-3-trajeto.png) | ![Aprovações](capturas/gestao-4-aprovacoes.png) |
| Equipe | Ranking | Trajeto do dia | Aprovações |

**Descrição completa** (1.546 de 4.000)

> Para usar o Macuxi Gestão, você precisa de um login de supervisor ou gerente fornecido pela empresa em que trabalha, que contrata o Macuxi Força de Vendas.
>
> O Macuxi Gestão é o app de quem lidera a equipe de vendas. Ele mostra o dia da equipe e guarda no celular o último resultado, para consultar mesmo sem internet.
>
> **O que você acompanha**
> • Equipe agora: quem está em visita, em rota ou sem check-in, com as vendas, as visitas e a cobertura do dia.
> • Ficha de cada pessoa da equipe, com as vendas do dia e do mês, as visitas e, quando a empresa liga esse recurso, o trajeto do dia.
> • Ranking da equipe por vendas, pedidos, positivação, ticket médio e outros indicadores, no dia, na semana ou no mês.
> • Alertas da equipe, como cliente sem visita.
>
> **O que você decide**
> • Aprovações: os pedidos que precisam da sua decisão, com o motivo e o prazo, para aprovar ou rejeitar no celular.
> • Pedido em nome de um vendedor da sua equipe.
>
> **Notificações**
> Avisos de pedidos para aprovar e recados.
>
> **Localização (só para o supervisor)**
> Quando a empresa liga o registro do trajeto, o Macuxi Gestão usa a localização do supervisor para registrar o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso. Fora do horário de trabalho a localização não é registrada. Enquanto o registro está ligado, o Android mostra uma notificação fixa do app.
>
> O Macuxi Gestão é parte do Macuxi Força de Vendas, que também tem o Macuxi Campo, para vendedores e promotores, e o painel web da empresa.
>
> Dúvidas ou suporte: {{EMAIL_SUPORTE}} · macuxifdv.com.br

## Localização em segundo plano (item 8 e 9)
A Play só aceita o "Permitir o tempo todo" com um **aviso dentro do app antes da janela do Android**. A tela já está no
branch do engenheiro-apps (`nuvem/T-0221-engenheiro-apps-aviso-localizacao`). Texto (Campo):

> **Localização**
> O Macuxi Campo coleta a localização do celular para registrar o check-in e o checkout nas visitas e o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso.
> Quem vê: o seu supervisor e o escritório da empresa.
> Política de privacidade (abre `https://fdv.macuxifdv.com.br/privacidade`)
> Na próxima tela, toque em "Durante o uso do app". Depois, marque "Permitir o tempo todo".
> [ Continuar ]
> [ Agora não ]

O Gestão (só o supervisor) tem o mesmo aviso, sem o check-in. "Agora não" e o Voltar só adiam (RN-CORE-13 nova, "T2 sim",
30/11/2026, ~18h45).

Roteiro do vídeo de 30 s (detalhe em [`ficha.md`](ficha.md) §4.4): abrir o app → aviso "Localização" → janela do Android
"Durante o uso" → configurações "Permitir o tempo todo" → check-in no "Mercado Exemplo" → app em segundo plano com a
notificação "Macuxi Campo ativo" → no Gestão, o "Trajeto do dia" da "Ana Exemplo".

## Dúvidas de marca (para o design-de-marca)
1. **Banner:** logo + divisória + nome do app ("Campo" / "Gestão") em 700, como na faixa do login. A distância logo-divisória
   e logo-frase ficou em 64 px num logo de 92 px (M de 57 px), dentro da área de proteção do manual §2.3 (parecer MC-2102).
2. **Capturas com faixa de título** em Pérola sobre a tela do app: a faixa não é tela do app; vale como material de marca?
3. **Ícone 512:** é o `icone-*-1024.png` do manual reduzido, em quadrado cheio; a Play arredonda os cantos sozinha.
