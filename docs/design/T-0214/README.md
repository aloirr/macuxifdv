# T-0214 — Menu Empresa / Parâmetros / Acesso, portal Plataforma e hierarquia de usuários (BKO)

Especificação visual para o `engenheiro-apps` (menu, rotas e redirecionamentos do shell) e o `modulo-core` (usuário, carteira). Segue o padrão aprovado no ERP em 30/11/2026 (SIM-MENU, SIM-JANELA, N1 a N8, H1 a, H2 sim, H4 e H5; texto em `.coord/tarefas/T-0214.md`) e o mapa de rotas do desenho do engenheiro (`docs/desenho/T-0214.md` §8). A simulação do ERP não foi lida (403): esta spec parte da descrição das decisões.

- Janela, lista, rodapé fixo, "Ações ▾" e ação escrita: padrão da T-0213 (`docs/design/simulacoes/cadastro-bko/README.md`, branch `agente/designer-ux-t0213-simulacao-cadastro-bko`). Aqui só entra o que é novo.
- Prints: `<tela>-1366.png` e `<tela>-390.png` (escala 1). Gerar de novo: `node docs/design/T-0214/gerar.mjs`. O gerador falha se algo passar da borda a 390 px ou se um alvo visível tiver menos de 44 px.
- `base.css` é cópia da base da T-0213 até ela entrar no `main`; depois, o gerador passa a ler a de lá e a cópia sai.
- Dados de exemplo (um conjunto só, para o roteiro do testes): empresa Distribuidora Exemplo (`AM4821`), plano Profissional, **23 de 25** licenças em uso (variante só do print `usuario-janela-sem-licenca-*`: **25 de 25**, sem licença livre); usuários da lista de §5 (Ana Souza, administradora, é quem está logada, menos no print do supervisor); carteira de Carlos Lima com 212 clientes.
- Regras que valem em toda tela: menos é mais; uma informação, um lugar; só o que o usuário usa para agir (R-20261110-192153); aviso só na área de Alertas; selo só na exceção; um só principal por tela.

## 1. Árvore do menu

### BKO (cliente)
Os grupos de operação continuam como hoje, em ordem alfabética. Depois de uma **divisa de 1 px** (`#2B3743`, 8 px acima e abaixo) vem o **bloco de administração**, sempre nesta ordem: Empresa, Parâmetros, Acesso. Os itens de Empresa e Acesso ficam na ordem abaixo (por uso); os de Parâmetros, em ordem alfabética. O grupo **Sistema sai**.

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
Parâmetros     Alertas · Calendário · Carteira · Clientes · De-para · Início · Metas e RV · Pedidos · Perfis de acesso · Pesquisa · Produtos · Trade · Treinamento · Visitas
Acesso         Usuários · Aparelhos · Auditoria
```

- Permissão e licença de cada item: as de hoje (mesma `acao`, mesmos perfis, mesma vitrine com cadeado). Item sem permissão some; grupo sem item some.
- Parâmetros ganha **Carteira** (§6) e perde o painel "Módulos", que vai para Empresa › Licenças. A seção de hoje "Acesso" passa a se chamar **Perfis de acesso** (só sobrou esse painel; rota `/parametros/acesso`, como no desenho), e a seção "Integração" passa a se chamar **De-para** (rota `/parametros/integracao`, como no desenho). Assim nenhum nome se repete no menu: "Acesso" e "Integração" ficam só como grupo e item de Empresa.
- Ficam 14 seções em Parâmetros; o menu rola só quando Parâmetros está aberto (regra atual de `menu-bko.ts`).

### Portal Plataforma (`/config`, só o time Macuxi)
O `/config` continua, **só para o time Macuxi** (desenho §8.3), com o mesmo shell visual do BKO: menu lateral grafite com o seletor de empresa e dois grupos, sem divisa:

```
Empresa        Dados cadastrais · Licenças · Integração        (da empresa escolhida no seletor)
Plataforma     Empresas · Diagnósticos · Frases da carga
```

- Empresa usa as mesmas páginas e peças do BKO (§4), na empresa do seletor. "Zerar dados" (Integração) e a gravação de Logo e Nome fantasia (Dados cadastrais) só aparecem aqui.
- "Equipe Macuxi" fica fora até a decisão Q7 do desenho e a API existirem.
- Plataforma nunca aparece no BKO do cliente.

### Seletor de empresa (portal Plataforma)
- 1366: abaixo da logo, a **18 px** dela (área de proteção, manual da marca §2.1), um botão de 44 px na largura do menu: nome em 13 px peso 600, código embaixo em 12 px mono `#C9CED5`, seta à direita. **Fundo transparente, contorno 1 px `#C9CED5`**; `#2B3743` só no hover. Abre a lista sobre o menu (320 px): busca "Buscar empresa ou código" e uma linha de 44 px por empresa (nome e código em mono), a atual com fundo `#ECEEF1`. Escolher troca a empresa e recarrega a tela atual; se a tela não existir na outra empresa (licença), abre Dados cadastrais. Print: `seletor-empresa-aberto-1366.png`.
- 390: botão no topo, entre a logo e o avatar, a **16 px** da logo, com o nome cortado com reticências (até **180 px**); mesmas cores. A lista abre na largura da tela, menos 8 px de cada lado.
- BKO do cliente: só o nome da empresa abaixo da logo, sem botão (como hoje).
- As telas de Plataforma valem para todas as empresas: não dependem do seletor.

### Comportamento em 1366 e 390 px
- **1366** (`*-1366.png`): menu lateral de 240 px. Grupos fechados com "▸"; o grupo da tela atual aberto. A divisa separa os dois blocos também na sanfona.
- **390** (`*-390.png`): o menu lateral some e entra o topo do shell (já existe): "Grupo ▾" e os itens do grupo em chips de 44 px que rolam de lado. "Grupo ▾" abre uma folha de baixo para cima com os grupos (44 px cada), a divisa entre os blocos (`#DFE2E6`, fundo branco) e o grupo atual marcado com a barra laranja de 3 px. Print: `menu-390-grupos-390.png`.

## 2. Rotas novas (mapa do desenho §8.2)

| Item | Rota |
|---|---|
| Empresa › Dados cadastrais | `/empresa/dados` |
| Empresa › Licenças | `/empresa/licencas` |
| Empresa › Integração | `/empresa/integracao` (`#api` ou `#conector`; sem `#`, abre a aba do modo que a empresa usa; sem nenhum, Conector) |
| Parâmetros › Carteira | `/parametros/carteira` (`#historico` abre a aba Histórico) |
| Plataforma › Empresas · Diagnósticos · Frases da carga | as de hoje: `/config/empresas`, `/config/diagnosticos` (e `/<id>`), `/config/frases-carga` |

As demais rotas do BKO não mudam: só o grupo ou o nome de alguns itens muda (Auditoria vai para Acesso; Parâmetros › Perfis de acesso e Parâmetros › De-para ficam em `/parametros/acesso` e `/parametros/integracao`).

## 3. Inventário: onde cada tela vai parar

### `apps/web/app/(bko)`
| Rota de hoje | Hoje | Vai para |
|---|---|---|
| `/`, `/bko` | Início | fica |
| `/auditoria` | Sistema › Auditoria | **Acesso › Auditoria** (rota fica) |
| `/integracao` | Sistema › Integração ERP (monitor por base) | **Empresa › Integração**, painel "Bases" de cada aba (responde a Q5: dentro das abas, sem 3ª aba); `/integracao` redireciona para `/empresa/integracao` |
| `/parametros/acesso` | Parâmetros › Acesso: Perfis de acesso e Módulos | a seção vira **Parâmetros › Perfis de acesso** (rota fica); Módulos → **Empresa › Licenças**, painel "Módulos por usuário"; `/parametros/acesso#usuarios-e-modulos` e `/usuarios-e-modulos` vão para `/empresa/licencas` |
| `/parametros/integracao` | Parâmetros › Integração (de-para) | **Parâmetros › De-para** (rota fica) |
| `/parametros/<outras seções>` | Parâmetros | ficam |
| `/carteira` | Cadastros › Carteira ("Equipe e carteira") | **Parâmetros › Carteira**; `/carteira` redireciona para `/parametros/carteira` |
| `/usuarios`, `/aparelhos` | Acesso | ficam; o grupo Acesso passa para o bloco de administração |
| demais rotas de Análise, Cadastros, Comunicação, Operação, Pesquisa, Produtos, Trade e Treinamento | | ficam |

### `apps/web/app/config` (portal)
| Rota de hoje | Admin do cliente | Time Macuxi |
|---|---|---|
| `/config`, `/config/escolher-empresa` | leva ao BKO, `/empresa/dados` | fica (portal Plataforma) |
| `/config/entrar` | entra e leva ao BKO, `/empresa/dados` | fica |
| `/config/empresas/<id>#empresa` | `/empresa/dados` (Dados da empresa, Logo) e `/empresa/licencas` (Plano, Apps); Administradores → **Acesso › Usuários** (perfil Administrador) | Empresa › Dados cadastrais e Licenças da empresa escolhida |
| `/config/empresas/<id>#integracao` e `#dados` | `/empresa/integracao` | Empresa › Integração da empresa escolhida ("Zerar dados" no "Ações ▾" da base) |
| `/config/empresas`, `/config/empresas/nova` | — | **Plataforma › Empresas** ("+ Novo" abre a janela grande com os passos de hoje) |
| `/config/diagnosticos`, `/config/frases-carga` | — | **Plataforma › Diagnósticos**, **Frases da carga** |

Ações da empresa que hoje ficam no cabeçalho da ficha (suspender, reativar, zerar a empresa inteira, que passa a se chamar **"Zerar a empresa"**) vão para o "Ações ▾" da linha em Plataforma › Empresas. "Zerar dados" fica só na base, em Empresa › Integração.

## 4. Empresa

### Dados cadastrais (`empresa-dados-cadastrais-*.png`)
- Título "Dados cadastrais", sem subtítulo. Dois painéis: a ficha (Razão social, Nome fantasia, CNPJ, Endereço, Telefone, Fuso horário, Código) e "Logo".
- **CNPJ na fonte de texto com `tabular-nums`** (classe `num`), não em mono; o **Código** da empresa vai em mono.
- Rodapé fixo: "Editar" (principal) abre a janela média "Editar dados cadastrais" com os campos de hoje (ADR 0075). Logo e nome fantasia: só o time Macuxi grava; para o cliente, esses dois campos ficam só leitura na janela.
- 390: a ficha vira uma coluna (rótulo em cima do valor).

### Licenças (`empresa-licencas-*.png`)
- Painel **"Plano Profissional"** (o nome do plano no título): Licenças em uso **"23 de 25"** (conta só quem tem "Acessa o sistema: Sim") e Módulos contratados em chips. É o único lugar da contagem.
- Painel "Apps": "Baixar o Macuxi Campo" e "Baixar o Macuxi Gestão" (botões neutros; link temporário de hoje).
- Painel "Módulos por usuário": o painel que hoje está em Parâmetros › Acesso, com **todos** os que têm acesso (quem está "Sem acesso" não aparece). Rodapé fixo com "Salvar" quando há mudança.
- Time Macuxi: "Trocar plano" no rodapé, à esquerda do "Salvar".

### Integração (`empresa-integracao-conector-*.png`, `empresa-integracao-api-*.png`)
Abas **API | Conector** (N6 a), nessa ordem. O monitor de hoje (`/integracao`) é o painel "Bases" de cada aba.

**Aba Conector**
- Painel "Conector": Identificador, Versão, Último sinal, Fila; "Ações ▾": Gerar nova chave · Desativar (perigo, com diálogo). Situação só como selo de exceção ("Sem sinal", "Desativado").
- Sem Conector: o painel mostra os 3 passos de hoje (Baixar o Conector, Gerar a credencial, Instalar o Conector) no lugar da tabela.
- Painel "Bases": Base | **Enviar** | Última carga | Situação | ações.
  - **Enviar** é uma caixa por base: marcada = o Conector envia a base. Troca o diálogo "Bases" de hoje. Marcar grava na hora (aviso "Clientes passa a ser enviada"); desmarcar pede confirmação: "Parar de enviar Clientes?" com "Parar" (perigo) e "Cancelar".
  - **Base que vem pela API** (RN-INT-13): linha mínima, só o nome e "Pela API" no lugar da caixa, sem Última carga, sem Situação e sem ação. Carga e histórico dela ficam só na aba API.
  - Última linha: "Pedidos para o ERP" (hoje, "recebe pedidos"), com a mesma caixa.
  - Situação: selo só na exceção ("Com falha").
  - Ações da linha: base em dia → "Histórico" escrito; com falha → "Ações ▾": Ver erros · Reprocessar · Histórico. O time Macuxi vê também "Zerar dados" (perigo, último, com o diálogo de hoje).
  - 390: ficam a Base e a ação; embaixo do nome, a caixa "Enviar" (44 px de alvo) ou "Pela API", e o selo "Com falha" ao lado da caixa. Última carga sai da linha.

**Aba API**
- Painel "Credenciais": Identificador | Pedidos | Último uso; "Ações ▾": Bases · Gerar nova chave · Desativar.
- Painel "Bases": só as bases das credenciais (Base | Credencial | Última carga | Situação | ações, como na aba Conector, sem a coluna Enviar).
- Painel "Guia": "Baixar o guia em PDF" e o link "OpenAPI 3.1".
- Rodapé fixo: "Gerar credencial" (a chave aparece uma vez na janela, com "Copiar", como hoje).

## 5. Acesso › Usuários

### Quem vê quem (H4)
- **Administrador**: todos os usuários e todas as carteiras.
- **Gerente**: só a equipe dele (todos abaixo dele na hierarquia, inclusive o vendedor que tem o gerente como superior direto). Lista, filtros e listas de escolha mostram só esses; não há aviso nem contagem do que ficou de fora.
- O mesmo recorte vale para Parâmetros › Carteira (§6).

### Lista (`usuarios-lista-*.png`)
- Filtros: busca "Buscar nome ou e-mail", Perfil, **Acesso** (Todos, Com acesso, Sem acesso), Situação.
- Colunas: Nome | Perfil | Superior imediato | **Código no ERP**. Selo **"Sem acesso"** ao lado do nome, só para quem não acessa (exceção). A 390 px, embaixo do nome: "Perfil · Superior".
- Ações da linha: "Editar" · "Ações ▾" com, nesta ordem: **Transferir carteira** (só Vendedor e Promotor), Redefinir senha (só com acesso), Desbloquear (quando bloqueado), Inativar (perigo). Print: `usuarios-acoes-aberto-*.png`.
- Perfis na lista e no campo: Administrador, Analista, Gerente, Supervisor, Vendedor, Promotor, Assistente e **Administrativo** (N2).

### Janela (grande, 960 px; tela cheia a 390)
Título "Editar usuário" (ou "Novo usuário"), **sem subtítulo**: o campo Nome já identifica a pessoa. Abas: **Dados · Equipe e expediente · Endereço · Módulos · Carteira**. "Módulos" só com "Acessa o sistema: Sim". "Carteira" só para Vendedor e Promotor já salvos.

**Dados** (`usuario-janela-dados-*.png`): Nome · E-mail · Perfil · **Acessa o sistema** · Filial de cadastro · Código no ERP (opcional).
- "Acessa o sistema": controle de dois botões **Sim | Não** (42 px; 44 px a 390), sem texto de ajuda.
- Com "Não": E-mail vira opcional, a aba Módulos some e "Redefinir senha" sai do "Ações ▾".
- Usuário que chega pela integração nasce com "Não" (N3); nada a mais na tela: ele aparece com o selo "Sem acesso" na lista.
- O efeito na licença só aparece quando impede salvar: ao salvar "Sim" sem licença livre, erro no campo **"Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças."** (sem a contagem, que fica só em Empresa › Licenças) e o aviso do rodapé da janela "Corrija o campo marcado e salve novamente" (padrão T-0213). Print: `usuario-janela-sem-licenca-*.png`, no cenário com **25 de 25** em uso (Otávio Reis, hoje sem acesso, recebendo "Sim"). Com licença livre, nada é dito.

**Equipe e expediente** (`usuario-janela-equipe-*.png`): **Superior imediato** · **Gerente** (só leitura) · Filiais de venda · Horário de almoço · Nome da equipe (só Supervisor, como hoje).
- Superior imediato: lista com "Nome · Perfil", só com os perfis compatíveis e sem quem está abaixo da pessoa (sem ciclo); a primeira opção é "Sem superior". Para Vendedor e Promotor entram Supervisores **e Gerentes** (premissa: o vendedor pode ter o gerente como superior direto, Q1 do desenho; na lista de exemplo, Diego Alves). Os campos "Gerente" e "Supervisor" de hoje saem: o superior substitui os dois.
- Gerente: campo só leitura (fundo `#ECEEF1`), herdado do superior; muda na hora quando o superior muda; quando o superior direto é o gerente, mostra ele mesmo; "—" quando não há gerente acima.
- Erro do servidor (RN de ciclo ou de perfil, se a lista estiver velha): no campo, "Escolha outro superior: Fulano está abaixo de Carlos Lima."

**Carteira** (`usuario-janela-carteira-*.png`): a contagem "212 clientes" e o botão neutro **"Abrir a carteira"**, que leva a Parâmetros › Carteira já filtrado por esse vendedor. A lista, a busca e as mudanças ficam só lá (uma informação, um lugar); o "Salvar" da janela grava só o usuário. Com alteração não salva na janela, vale o diálogo de saída da T-0213.

### Transferir carteira (janela média, 640 px)
Abre do "Ações ▾" do usuário e do rodapé de Parâmetros › Carteira (com o vendedor do filtro). Título "Transferir carteira"; linha de identificação **só o nome** ("Carlos Lima"): o número de clientes já está em "Todos (n)" e no botão.
- **O que fazer**: Transferir | Acrescentar | Retirar (controle de três botões).
- **Transferir** (`transferir-carteira-*.png`): Clientes ("Todos (212)" ou "Escolher", que abre a lista com caixas e busca) e **Para** (vendedor ou promotor do mesmo papel, **só o nome**: o perfil é o mesmo em todas as opções). Botão principal: **"Transferir 212 clientes"** (o número acompanha a escolha).
- **Quem aparece no "Para" (H5)**: só os permitidos, sem a origem e sem aviso do que ficou de fora.
  - Supervisor: os vendedores (ou promotores) da equipe dele.
  - Gerente: os de toda a equipe dele, inclusive os que têm o gerente como superior direto.
  - Administrador: todos.
  - Print com a lista aberta, logado como o supervisor Rafael Prado: `transferir-carteira-para-aberto-*.png` (só Júlia Nunes e Otávio Reis; Diego Alves, da equipe da gerente, não aparece). Sem "Para" escolhido, o botão principal fica desabilitado: fundo `#ECEEF1` e texto `#5B6673`, sem transparência.
  - O mesmo recorte vale para o filtro "Vendedor ou promotor" de Parâmetros › Carteira e para quem pode abrir a janela.
- **Acrescentar** (`transferir-carteira-acrescentar-*.png`): busca e lista de clientes com caixa; à direita de cada um, o vendedor de hoje ou "Sem vendedor". Só aparecem clientes sem vendedor ou de vendedores que quem está logado pode mexer (H5). Botão: **"Acrescentar 3 clientes"**. Cliente de outro vendedor sai da carteira dele (fica no histórico como transferência).
- **Retirar**: Clientes (Todos ou Escolher). Botão perigo: **"Retirar 12 clientes"**; os clientes ficam sem vendedor.
- Sem segundo diálogo: o botão já diz o que vai acontecer e com quantos. Ao gravar, a janela fecha e o aviso do rodapé diz o resultado: "212 clientes transferidos para Júlia Nunes", "3 clientes acrescentados", "12 clientes retirados".
- Botão desligado enquanto falta escolha (nenhum cliente marcado ou sem "Para").

## 6. Parâmetros › Carteira

Abas **Clientes | Histórico**. Sem subtítulo. O filtro "Vendedor ou promotor" mostra só os permitidos (H4/H5, §5).

**Clientes** (`parametros-carteira-*.png`)
- Filtro **"Vendedor ou promotor"** (obrigatório; inclui "Sem vendedor") e busca "Buscar cliente". Contagem "212 clientes".
- Colunas: Cliente | Cidade | Frequência | Dia. Frequência e dia mudam na própria linha (grava na hora, como hoje). Ação escrita: **"Retirar"** (perigo, com o diálogo pequeno "Retirar Mercadinho Bom Preço da carteira de Carlos Lima?", "Retirar" e "Cancelar").
- Com "Sem vendedor": sem "Retirar"; a ação escrita é "Escolher vendedor", que abre a janela "Transferir carteira" em Acrescentar com o cliente marcado.
- Rodapé fixo: "Exportar CSV" (neutro) e **"Transferir carteira"** (principal, abre a janela com as três operações). Um caminho só para a janela.
- 390: Cliente com as duas listas (frequência e dia) embaixo, e "Retirar".

**Histórico** (`parametros-carteira-historico-*.png`)
- Filtros: Vendedor ou promotor, Período (padrão "Últimos 30 dias"), busca "Buscar cliente".
- Com um vendedor no filtro, colunas: Cliente | Quando | Operação (Transferido, Acrescentado, Retirado) | **Outro vendedor** | Por. "Outro vendedor" mostra só a outra ponta, com a direção: "de Júlia Nunes", "para Otávio Reis" ou "—". "Por" mostra a pessoa ou "Integração". A 390, embaixo do cliente: "30/11/2026 · Acrescentado · de Júlia Nunes" (sem a outra ponta: "21/11/2026 · Retirado").
- Com "Todos" no filtro: Cliente | Quando | Operação | De | Para | Por.
- Rodapé: "Exportar CSV" (uma ação, escrita).
- Sem parâmetro "a confirmar" nesta seção hoje. Se o ADR 0081 criar algum (ex.: o que fazer com o cliente sem vendedor que chega pela integração), ele entra como painel acima das abas, já com o valor padrão (N8 a).

A tela Carteira de Cadastros sai (é esta). O vendedor do cliente continua à vista onde já aparece (Clientes, Cliente 360), sem histórico repetido: o histórico fica só aqui.

## 7. Plataforma (portal `/config`, só o time Macuxi) — `plataforma-empresas-*.png`
- **Empresas**: busca "Buscar empresa ou código", filtro Situação. Colunas: Empresa | Código | Plano | Situação (selo só na exceção: "Em implantação", "Suspensa"). Ações: **"Abrir"** (escolhe a empresa no seletor e vai para Empresa › Dados cadastrais) · "Ações ▾" (**Zerar a empresa** · Suspender) ou "Reativar" escrito na suspensa. Rodapé: "+ Novo".
- **Diagnósticos** e **Frases da carga**: as telas de hoje, no shell novo do portal, sem mudança de conteúdo.

## 8. Textos exatos
| Onde | Texto |
|---|---|
| Grupos do bloco (BKO) | Empresa · Parâmetros · Acesso |
| Grupos do portal | Empresa · Plataforma |
| Itens | Dados cadastrais · Licenças · Integração · Carteira · De-para · Perfis de acesso · Usuários · Aparelhos · Auditoria · Empresas · Diagnósticos · Frases da carga |
| Painéis | Plano Profissional (nome do plano) · Apps · Módulos por usuário · Conector · Bases · Credenciais · Guia |
| Abas | API · Conector · Clientes · Histórico · Dados · Equipe e expediente · Endereço · Módulos · Carteira |
| Campos | Superior imediato · Gerente · Acessa o sistema (Sim, Não) · Código no ERP · Vendedor ou promotor · O que fazer (Transferir, Acrescentar, Retirar) · Para (só o nome) · Clientes (Todos (n), Escolher) |
| Opções | Sem superior · Sem vendedor |
| Colunas | Enviar · Pela API · Pedidos para o ERP · Superior imediato · Código no ERP · Operação · Outro vendedor (com filtro) · De · Para (sem filtro) · Por |
| Selos | Sem acesso · Com falha · Em implantação · Suspensa |
| Botões | Transferir carteira · Transferir n clientes · Acrescentar n clientes · Retirar n clientes · Abrir a carteira · Exportar CSV · Retirar · Escolher vendedor · Abrir · Editar · Gerar credencial · Baixar o guia em PDF |
| Erros | Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças. · Escolha outro superior: Fulano está abaixo de Carlos Lima. |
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
1. Bloco de administração depois de uma divisa, na ordem Empresa, Parâmetros, Acesso; Sistema sai. Plataforma fica no portal `/config`, só do time Macuxi (desenho §8).
2. Perfis de acesso fica em Parâmetros, como seção com o próprio nome (rota de hoje); Aparelhos fica em Acesso; o painel "Módulos" vai para Empresa › Licenças.
3. O de-para continua em Parâmetros, com o nome **De-para**; "Integração" é só Empresa › Integração (API e Conector).
4. "Enviar" é uma caixa por base, gravada na hora, com confirmação só para parar de enviar; "Pedidos para o ERP" entra como a última linha; base pela API só com o nome na aba Conector.
5. Aba Carteira do usuário só com a contagem e "Abrir a carteira"; lista e mudanças só em Parâmetros › Carteira e na janela "Transferir carteira".
6. "Transferir carteira" é uma janela com as três operações (Transferir, Acrescentar, Retirar) e o número de clientes no botão, sem segundo diálogo; um caminho só em cada tela.
7. Efeito na licença dito só quando impede salvar; a contagem fica só em Empresa › Licenças.
8. Superior imediato substitui os campos Gerente e Supervisor do formulário de hoje; o vendedor pode ter o gerente como superior direto (premissa para Q1).
9. H4 e H5 aparecem só como recorte das listas (sem aviso do que ficou de fora).

## 11. O que cada dono faz
- `engenheiro-apps`: grupos e ordem do menu (`apps/web/lib/menu-bko.ts`; SDK pelo `engenheiro-software`), divisa, nomes "Perfis de acesso" e "De-para" das seções de Parâmetros, redirecionamentos do §3, portal `/config` só do time Macuxi com o shell novo, o seletor de empresa e os grupos Empresa e Plataforma.
- `modulo-core`: janela do usuário (campos e abas do §5), Transferir carteira (com o recorte H4/H5 no "Para" e no Acrescentar), Parâmetros › Carteira (§6), Empresa › Dados cadastrais e Licenças, Módulos por usuário.
- `modulo-integracao`: painel "Bases" com a coluna Enviar, a linha mínima "Pela API" e as ações por linha.
- `designer-ux`: peça `BotoesDeEscolha` (Sim | Não; Transferir | Acrescentar | Retirar) e o seletor de empresa no `packages/ui`, se o `engenheiro-apps` quiser a peça no kit; o resto usa as peças da T-0213.
