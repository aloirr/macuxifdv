# T-0214 — Menu Empresa / Parâmetros / Acesso / Plataforma e hierarquia de usuários (BKO)

Especificação visual para o `engenheiro-apps` (menu, rotas e redirecionamentos do shell) e o `modulo-core` (usuário, carteira). Segue o padrão aprovado no ERP em 30/11/2026 (SIM-MENU, SIM-JANELA, N1 a N8, H1 a, H2 sim; texto em `.coord/tarefas/T-0214.md`). A simulação do ERP não foi lida (403): esta spec parte da descrição das decisões.

- Janela, lista, rodapé fixo, "Ações ▾" e ação escrita: padrão da T-0213 (`docs/design/simulacoes/cadastro-bko/README.md`, branch `agente/designer-ux-t0213-simulacao-cadastro-bko`). Aqui só entra o que é novo.
- Prints: `<tela>-1366.png` e `<tela>-390.png` (escala 1). Gerar de novo: `node docs/design/T-0214/gerar.mjs`. O gerador falha se algo passar da borda a 390 px ou se um alvo visível tiver menos de 44 px.
- `base.css` é cópia da base da T-0213 até ela entrar no `main`; depois, o gerador passa a ler a de lá e a cópia sai.
- Regras que valem em toda tela: menos é mais; uma informação, um lugar; só o que o usuário usa para agir (R-20261110-192153); aviso só na área de Alertas; selo só na exceção; um só principal por tela.

## 1. Árvore do menu

Os grupos de operação continuam como hoje, em ordem alfabética. Depois de uma **divisa de 1 px** (`#4A5562`, 8 px acima e abaixo) vem o **bloco de administração**, sempre nesta ordem: Empresa, Parâmetros, Acesso, Plataforma. Os itens dentro do bloco ficam na ordem abaixo (por uso), e não em ordem alfabética, menos os de Parâmetros. O grupo **Sistema sai**.

```
Análise        Indicadores · Metas · Painel da equipe · Ranking · Trajeto do dia
Cadastros      Clientes · Coordenadas sugeridas · Filiais · Formas de pagamento e prazos · Transportadoras
Comunicação    Alertas · Recados
Operação       Aprovações · Pedidos · Rotas · Visitas
Pesquisa       Pesquisas
Produtos       Catálogo · Fotos em lote · Marcas concorrentes · Preço e custo · Tabelas de preço
Trade          Cadastros · Indicadores
Treinamento    Trilhas
──────────────
Empresa        Dados cadastrais · Licenças · Integração
Parâmetros     Alertas · Calendário · Carteira · Clientes · Início · Integração · Metas e RV · Pedidos · Pesquisa · Produtos · Trade · Treinamento · Visitas
Acesso         Usuários · Perfis de acesso · Aparelhos · Auditoria
Plataforma     Empresas · Diagnósticos · Frases da carga · Equipe Macuxi        (só o time Macuxi)
```

- Permissão e licença de cada item: as de hoje (mesma `acao`, mesmos perfis, mesma vitrine com cadeado). Item sem permissão some; grupo sem item some.
- Parâmetros perde a seção **Acesso** (os dois painéis vão para o menu, ver §3) e ganha **Carteira** (§6). Ficam 13 seções, como hoje; o menu rola só quando Parâmetros está aberto (regra atual de `menu-bko.ts`).
- "Equipe Macuxi" não tem tela hoje. O item só aparece quando a lista existir (pedido ao `modulo-core`, §9); até lá, Plataforma tem 3 itens.

### Seletor de empresa (só o time Macuxi)
- 1366: no lugar do nome da empresa, abaixo da logo, um botão de 44 px na largura do menu: nome em 13 px peso 600, código embaixo em 12 px `#C9CED5`, seta à direita. Fundo `#2B3743`, borda `#7A8593`. Abre a lista sobre o menu (320 px): busca "Buscar empresa ou código" e uma linha de 44 px por empresa (nome e código), a atual com fundo `#ECEEF1`. Escolher troca a empresa e recarrega a tela atual; se a tela não existir na outra empresa (licença), abre o Início. Print: `seletor-empresa-aberto-1366.png`.
- 390: botão no topo, entre a logo e o avatar, com o nome cortado com reticências (até 200 px); a lista abre na largura da tela, menos 8 px de cada lado.
- Admin do cliente com uma empresa: só o nome, sem botão (como hoje). Com mais de uma: o mesmo seletor, só com as empresas dele.
- Plataforma não depende da empresa escolhida: as telas de Plataforma valem para todas.

### Comportamento em 1366 e 390 px
- **1366** (`*-1366.png`): menu lateral de 240 px. Grupos fechados com "▸"; o grupo da tela atual aberto. A divisa separa os dois blocos também na sanfona.
- **390** (`*-390.png`): o menu lateral some e entra o topo do shell (já existe): "Grupo ▾" e os itens do grupo em chips de 44 px que rolam de lado. "Grupo ▾" abre uma folha de baixo para cima com os grupos (44 px cada), a mesma divisa entre os blocos e o grupo atual marcado com a barra laranja de 3 px. Print: `menu-390-grupos-390.png`.

## 2. Rotas novas

| Item | Rota |
|---|---|
| Empresa › Dados cadastrais | `/empresa/dados-cadastrais` |
| Empresa › Licenças | `/empresa/licencas` |
| Empresa › Integração | `/empresa/integracao` (`#api` ou `#conector`; sem `#`, abre a aba do modo que a empresa usa; sem nenhum, Conector) |
| Parâmetros › Carteira | `/parametros/carteira` (`#historico` abre a aba Histórico) |
| Acesso › Perfis de acesso | `/perfis` (volta a ser página; hoje é painel de `/parametros/acesso`) |
| Plataforma › Empresas | `/plataforma/empresas` |
| Plataforma › Diagnósticos | `/plataforma/diagnosticos` e `/plataforma/diagnosticos/<id>` |
| Plataforma › Frases da carga | `/plataforma/frases-carga` |
| Plataforma › Equipe Macuxi | `/plataforma/equipe` (quando existir) |

As demais rotas do BKO não mudam: só o grupo de alguns itens muda.

## 3. Inventário: onde cada tela vai parar

### `apps/web/app/(bko)`
| Rota de hoje | Hoje | Vai para |
|---|---|---|
| `/` | redireciona para `/bko` | fica |
| `/bko` | Início | fica (fora dos grupos) |
| `/auditoria` | Sistema › Auditoria | **Acesso › Auditoria** (rota fica) |
| `/integracao` | Sistema › Integração ERP (monitor por base) | **Empresa › Integração**, painel "Bases" das duas abas; `/integracao` redireciona para `/empresa/integracao` |
| `/parametros/acesso` | Parâmetros › Acesso: Perfis de acesso e Módulos | Perfis de acesso → **Acesso › Perfis de acesso** (`/perfis`); Módulos → **Empresa › Licenças**, painel "Módulos por usuário". `/parametros/acesso` redireciona para `/perfis`; `/usuarios-e-modulos` passa a ir para `/empresa/licencas` |
| `/parametros/<outras seções>` | Parâmetros | ficam (o de-para segue em Parâmetros › Integração) |
| `/carteira` | Cadastros › Carteira | **Parâmetros › Carteira**; `/carteira` redireciona para `/parametros/carteira` |
| `/usuarios`, `/aparelhos` | Acesso | ficam; o grupo Acesso passa para o bloco de administração |
| `/clientes`, `/coordenadas-sugeridas`, `/filiais`, `/formas-pagamento`, `/transportadoras` | Cadastros | ficam |
| `/indicadores`, `/metas`, `/equipe`, `/ranking`, `/trajeto` | Análise | ficam |
| `/alertas`, `/recados` | Comunicação | ficam |
| `/aprovacoes`, `/pedidos`, `/rotas`, `/visitas` | Operação | ficam |
| `/catalogo`, `/catalogo/fotos-lote`, `/catalogo/marcas`, `/produtos`, `/tabelas-preco` | Produtos | ficam |
| `/pesquisas`, `/trade-cadastros`, `/trade`, `/trilhas` | Pesquisa, Trade, Treinamento | ficam |

### `apps/web/app/config` (portal do cliente e do time Macuxi)
Não há mais `/config` separado. Toda rota antiga redireciona (o host `config.` também).

| Rota de hoje | Hoje | Vai para |
|---|---|---|
| `/config` | início do portal | `/bko` |
| `/config/entrar` | entrada do portal | `/login` (uma entrada só) |
| `/config/escolher-empresa` | escolha da empresa | seletor de empresa (§1); depois do login, quem tem mais de uma empresa vê a lista do seletor aberta |
| `/config/empresas` | lista de empresas | **Plataforma › Empresas** |
| `/config/empresas/nova` | nova empresa (passos e plano) | "+ Novo" de Plataforma › Empresas, janela grande com os passos de hoje |
| `/config/empresas/<id>` aba Integração | Conectores, Conector ou API | escolhe a empresa e abre **Empresa › Integração** |
| `/config/empresas/<id>` aba Dados (time Macuxi) | Reprocessar e Zerar dados por base | **Empresa › Integração**, "Ações ▾" da linha da base (só o time Macuxi vê "Zerar dados") |
| `/config/empresas/<id>` aba Empresa | Plano, Apps, Dados da empresa, Administradores, Logo | Plano e Apps → **Empresa › Licenças**; Dados da empresa e Logo → **Empresa › Dados cadastrais**; Administradores → **Acesso › Usuários** (perfil Administrador; "Redefinir senha" no "Ações ▾") |
| `/config/diagnosticos`, `/config/diagnosticos/<id>` | Diagnósticos | **Plataforma › Diagnósticos** |
| `/config/frases-carga` | Frases da carga | **Plataforma › Frases da carga** |
| `/config/<outro>` | 404 | 404 |

Ações da empresa que hoje ficam no cabeçalho da ficha (suspender, reativar, zerar a empresa inteira) vão para o "Ações ▾" da linha em Plataforma › Empresas.

## 4. Empresa

### Dados cadastrais (`empresa-dados-cadastrais-*.png`)
- Título "Dados cadastrais", sem subtítulo. Dois painéis: a ficha (Razão social, Nome fantasia, CNPJ, Endereço, Telefone, Fuso horário, Código) e "Logo".
- Rodapé fixo: "Editar" (principal) abre a janela média "Editar dados cadastrais" com os campos de hoje (ADR 0075). Logo e nome fantasia: só o time Macuxi grava; para o cliente, esses dois campos ficam só leitura na janela.
- 390: a ficha vira uma coluna (rótulo em cima do valor).

### Licenças (`empresa-licencas-*.png`)
- Painel "Plano": Plano, **Licenças em uso "23 de 25"** (conta só quem tem "Acessa o sistema: Sim") e os módulos contratados em chips. É o único lugar da contagem.
- Painel "Apps": "Baixar o Macuxi Campo" e "Baixar o Macuxi Gestão" (botões neutros; link temporário de hoje).
- Painel "Módulos por usuário": o painel que hoje está em Parâmetros › Acesso, só com quem tem acesso. Rodapé fixo com "Salvar" quando há mudança.
- Time Macuxi: "Trocar plano" no rodapé, à esquerda do "Salvar".

### Integração (`empresa-integracao-conector-*.png`, `empresa-integracao-api-*.png`)
Abas **API | Conector** (N6 a), nessa ordem.

**Aba Conector**
- Painel "Conector": Identificador, Versão, Último sinal, Fila; "Ações ▾": Gerar nova chave · Desativar (perigo, com diálogo). Situação só como selo de exceção ("Sem sinal", "Desativado").
- Sem Conector: o painel mostra os 3 passos de hoje (Baixar o Conector, Gerar a credencial, Instalar o Conector) no lugar da tabela.
- Painel "Bases": Base | **Enviar** | Última carga | Situação | ações.
  - **Enviar** é uma caixa por base: marcada = o Conector envia a base. Troca o diálogo "Bases" de hoje. Marcar grava na hora (aviso "Clientes passa a ser enviada"); desmarcar pede confirmação: "Parar de enviar Clientes?" com "Parar" (perigo) e "Cancelar".
  - Base que vem de uma credencial de API (RN-INT-13): caixa desligada e "Pela API" ao lado.
  - Última linha: "Pedidos para o ERP" (hoje, "recebe pedidos"), com a mesma caixa.
  - Situação: selo só na exceção ("Com falha").
  - Ações da linha: base em dia → "Histórico" escrito; com falha → "Ações ▾": Ver erros · Reprocessar · Histórico. O time Macuxi vê também "Zerar dados" (perigo, último, com o diálogo de hoje).
  - 390: ficam a Base e a ação; embaixo do nome, a caixa "Enviar" (44 px de alvo) ou "Pela API". o selo "Com falha" vai junto, ao lado da caixa. Última carga sai da linha.

**Aba API**
- Painel "Credenciais": Identificador | Pedidos | Último uso; "Ações ▾": Bases · Gerar nova chave · Desativar.
- Painel "Bases": só as bases das credenciais (Base | Credencial | Última carga | Situação | ações, como na aba Conector, sem a coluna Enviar).
- Painel "Guia": "Baixar o guia em PDF" e o link "OpenAPI 3.1".
- Rodapé fixo: "Gerar credencial" (a chave aparece uma vez na janela, com "Copiar", como hoje).

## 5. Acesso › Usuários

### Lista (`usuarios-lista-*.png`)
- Filtros: busca "Buscar nome ou e-mail", Perfil, **Acesso** (Todos, Com acesso, Sem acesso), Situação.
- Colunas: Nome | Perfil | Superior imediato | Código ERP. Selo **"Sem acesso"** ao lado do nome, só para quem não acessa (exceção). A 390 px, embaixo do nome: "Perfil · Superior".
- Ações da linha: "Editar" · "Ações ▾" com, nesta ordem: **Transferir carteira** (só Vendedor e Promotor), Redefinir senha (só com acesso), Desbloquear (quando bloqueado), Inativar (perigo). Print: `usuarios-acoes-aberto-*.png`.
- Perfis na lista e no campo: Administrador, Analista, Gerente, Supervisor, Vendedor, Promotor, Assistente e **Administrativo** (novo, N2).

### Janela (grande, 960 px; tela cheia a 390)
Abas: **Dados · Equipe e expediente · Endereço · Módulos · Carteira**. "Módulos" só com "Acessa o sistema: Sim". "Carteira" só para Vendedor e Promotor já salvos.

**Dados** (`usuario-janela-dados-*.png`): Nome · E-mail · Perfil · **Acessa o sistema** · Filial de cadastro · Código no ERP (opcional).
- "Acessa o sistema": controle de dois botões **Sim | Não** (42 px; 44 px a 390), sem texto de ajuda.
- Com "Não": E-mail vira opcional, a aba Módulos some e "Redefinir senha" sai do "Ações ▾".
- Usuário que chega pela integração nasce com "Não" (N3); nada a mais na tela: ele aparece com o selo "Sem acesso" na lista.
- O efeito na licença só aparece quando muda a decisão: ao salvar "Sim" sem licença livre, erro no campo: **"Nenhuma licença livre (25 de 25 em uso). Tire o acesso de outro usuário ou contrate mais licenças."** e o aviso do rodapé da janela "Corrija o campo marcado e salve novamente" (padrão T-0213). Print: `usuario-janela-sem-licenca-*.png`. Com licença livre, nada é dito.

**Equipe e expediente** (`usuario-janela-equipe-*.png`): **Superior imediato** · **Gerente** (só leitura) · Filiais de venda · Horário de almoço · Nome da equipe (só Supervisor, como hoje).
- Superior imediato: lista com "Nome · Perfil", só com os perfis compatíveis e sem quem está abaixo da pessoa (sem ciclo); a primeira opção é "Sem superior". Os campos "Gerente" e "Supervisor" de hoje saem: o superior substitui os dois.
- Gerente: campo só leitura (fundo `#ECEEF1`), herdado do superior; muda na hora quando o superior muda; "—" quando não há gerente acima.
- Erro do servidor (RN de ciclo ou de perfil, se a lista estiver velha): no campo, "Escolha outro superior: Fulano está abaixo de Carlos Lima."

**Carteira** (`usuario-janela-carteira-*.png`): só leitura. Contagem "212 clientes", busca "Buscar cliente" e a lista Cliente | Cidade | Frequência | Dia (a 390, "Semanal, segunda" embaixo do nome). Mudar a carteira é pelo "Transferir carteira" (no "Ações ▾" da lista) ou por Parâmetros › Carteira; assim o "Salvar" da janela grava só o usuário.

### Transferir carteira (janela média, 640 px)
Abre do "Ações ▾" do usuário e do rodapé de Parâmetros › Carteira (com o vendedor do filtro). Título "Transferir carteira"; linha de identificação "Carlos Lima · 212 clientes".
- **O que fazer**: Transferir | Acrescentar | Retirar (controle de três botões).
- **Transferir** (`transferir-carteira-*.png`): Clientes ("Todos (212)" ou "Escolher", que abre a lista com caixas e busca) e **Para** (vendedor ou promotor do mesmo papel, "Nome · Perfil"). Botão principal: **"Transferir 212 clientes"** (o número acompanha a escolha).
- **Acrescentar** (`transferir-carteira-acrescentar-*.png`): busca e lista de clientes com caixa; à direita de cada um, o vendedor de hoje ou "Sem vendedor". Botão: **"Acrescentar 3 clientes"**. Cliente de outro vendedor sai da carteira dele (fica no histórico como transferência).
- **Retirar**: Clientes (Todos ou Escolher). Botão perigo: **"Retirar 12 clientes"**; os clientes ficam sem vendedor.
- Sem segundo diálogo: o botão já diz o que vai acontecer e com quantos. Ao gravar, a janela fecha e o aviso do rodapé diz o resultado: "212 clientes transferidos para Júlia Nunes", "3 clientes acrescentados", "12 clientes retirados".
- Botão desligado enquanto falta escolha (nenhum cliente marcado ou sem "Para").

## 6. Parâmetros › Carteira

Abas **Clientes | Histórico**. Sem subtítulo.

**Clientes** (`parametros-carteira-*.png`)
- Filtro **"Vendedor ou promotor"** (obrigatório; inclui "Sem vendedor") e busca "Buscar cliente". Contagem "212 clientes".
- Colunas: Cliente | Cidade | Frequência | Dia. Frequência e dia mudam na própria linha (grava na hora, como hoje). Ação escrita: **"Retirar"** (perigo, com o diálogo pequeno "Retirar Mercadinho Bom Preço da carteira de Carlos Lima?", "Retirar" e "Cancelar").
- Com "Sem vendedor": sem "Retirar"; a ação escrita é "Escolher vendedor", que abre a janela "Transferir carteira" em Acrescentar com o cliente marcado.
- Rodapé fixo: "Ações ▾" (Transferir carteira · Exportar CSV) e **"+ Acrescentar clientes"** (principal). Print com o menu aberto: `parametros-carteira-transferir-aberto-*.png`.
- 390: Cliente com as duas listas (frequência e dia) embaixo, e "Retirar".

**Histórico** (`parametros-carteira-historico-*.png`)
- Filtros: Vendedor ou promotor, Período (padrão "Últimos 30 dias"), busca "Buscar cliente".
- Colunas: Cliente | Quando | Operação (Transferido, Acrescentado, Retirado) | De | Para | Por. "Por" mostra a pessoa ou "Integração". A 390: data e "Operação: De → Para" embaixo do cliente.
- Rodapé: "Exportar CSV" (uma ação, escrita).
- Sem parâmetro "a confirmar" nesta seção hoje. Se o ADR 0081 criar algum (ex.: o que fazer com o cliente sem vendedor que chega pela integração), ele entra como painel acima das abas, já com o valor padrão (N8 a).

A tela Carteira de Cadastros sai (é esta). O vendedor do cliente continua à vista onde já aparece (Clientes, Cliente 360), sem histórico repetido: o histórico fica só aqui.

## 7. Plataforma (só o time Macuxi) — `plataforma-empresas-*.png`
- **Empresas**: busca "Buscar empresa ou código", filtro Situação. Colunas: Empresa | Código | Plano | Situação (selo só na exceção: "Em implantação", "Suspensa"). Ações: **"Abrir"** (escolhe a empresa no seletor e vai para Empresa › Dados cadastrais) · "Ações ▾" (Zerar dados · Suspender) ou "Reativar" escrito na suspensa. Rodapé: "+ Novo".
- **Diagnósticos** e **Frases da carga**: as telas de hoje, dentro do shell do BKO, sem mudança de conteúdo.
- **Equipe Macuxi**: lista Nome | E-mail | Último acesso, "+ Novo", "Ações ▾" (Redefinir senha · Inativar). Só quando a API existir.

## 8. Textos exatos
| Onde | Texto |
|---|---|
| Grupos do bloco | Empresa · Parâmetros · Acesso · Plataforma |
| Itens | Dados cadastrais · Licenças · Integração · Carteira · Usuários · Perfis de acesso · Aparelhos · Auditoria · Empresas · Diagnósticos · Frases da carga · Equipe Macuxi |
| Abas | API · Conector · Clientes · Histórico · Dados · Equipe e expediente · Endereço · Módulos · Carteira |
| Campos | Superior imediato · Gerente · Acessa o sistema (Sim, Não) · Vendedor ou promotor · O que fazer (Transferir, Acrescentar, Retirar) · Para · Clientes (Todos (n), Escolher) |
| Opções | Sem superior · Sem vendedor |
| Colunas | Enviar · Pela API · Pedidos para o ERP · Superior imediato · Operação · De · Para · Por |
| Selos | Sem acesso · Com falha · Em implantação · Suspensa |
| Botões | Transferir carteira · Transferir n clientes · Acrescentar n clientes · Retirar n clientes · + Acrescentar clientes · Retirar · Escolher vendedor · Abrir · Editar · Gerar credencial · Baixar o guia em PDF |
| Erros | Nenhuma licença livre (25 de 25 em uso). Tire o acesso de outro usuário ou contrate mais licenças. · Escolha outro superior: Fulano está abaixo de Carlos Lima. |
| Avisos ao gravar | n clientes transferidos para Fulano · n clientes acrescentados · n clientes retirados · Clientes passa a ser enviada |
| Diálogos | Parar de enviar Clientes? (Parar, Cancelar) · Retirar Mercadinho Bom Preço da carteira de Carlos Lima? (Retirar, Cancelar) |

Singular: "1 cliente transferido", "Transferir 1 cliente".

## 9. Estados
- Carregando: `LoadingBlock` no lugar do painel ("Buscando…" com o nome da coisa), sem esqueleto no menu.
- Vazio: só o título ("Nenhum cliente na carteira", "Nenhuma mudança no período", "Nenhuma credencial"); a ação fica no rodapé.
- Erro: `ErrorBlock` com "Tentar de novo".
- Sem conexão: o aviso de sessão sem conexão de hoje (shell).
- Sem permissão de editar: a mesma tela sem rodapé e sem ações de linha (lista e janela só leitura).

## 10. Decisões de UX assumidas (para o Alexandre confirmar no lote)
1. Bloco de administração depois de uma divisa, na ordem Empresa, Parâmetros, Acesso, Plataforma; Sistema sai.
2. Perfis de acesso e Aparelhos ficam em Acesso (o ERP lista só Usuários e Auditoria, mas o FDV tem as duas telas); o painel "Módulos" vai para Empresa › Licenças.
3. Parâmetros › Integração (de-para) continua em Parâmetros; Empresa › Integração é a ligação (API e Conector).
4. "Enviar" é uma caixa por base, gravada na hora, com confirmação só para parar de enviar; "Pedidos para o ERP" entra como a última linha.
5. Aba Carteira do usuário só leitura; toda mudança de carteira pela janela "Transferir carteira" ou por Parâmetros › Carteira.
6. "Transferir carteira" é uma janela com as três operações (Transferir, Acrescentar, Retirar) e o número de clientes no botão, sem segundo diálogo.
7. Efeito na licença dito só quando impede salvar; a contagem fica em Empresa › Licenças.
8. Superior imediato substitui os campos Gerente e Supervisor do formulário de hoje.

## 11. O que cada dono faz
- `engenheiro-apps`: grupos e ordem do menu (`apps/web/lib/menu-bko.ts`, SDK `GRUPOS_FIXOS_NO_FIM` pelo `engenheiro-software`), divisa, seletor de empresa, rotas novas e redirecionamentos do §3, Plataforma só para o time Macuxi, telas do portal dentro do shell.
- `modulo-core`: janela do usuário (campos e abas do §5), Transferir carteira, Parâmetros › Carteira (§6), Perfis de acesso como página, Módulos por usuário em Empresa › Licenças, lista da Equipe Macuxi (se houver API).
- `modulo-integracao`: painel "Bases" com a coluna Enviar e as ações por linha.
- `designer-ux`: peça `BotoesDeEscolha` (Sim | Não; Transferir | Acrescentar | Retirar) e o seletor de empresa no `packages/ui`, se o `engenheiro-apps` quiser a peça no kit; o resto usa as peças da T-0213.
