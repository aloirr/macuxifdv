# Redundâncias: T-0214, especificação visual do menu Empresa / Parâmetros / Acesso / Plataforma e da hierarquia (30/11/2026, fim da tarde de Manaus)

- **Avaliado:** `nuvem/T-0214-designer-ux-spec` @ `e260a88bfc19b2e54ea56c346d4b0153a26c5d17`, pasta `docs/design/T-0214/`. Li o README, os 18 HTML e os prints em 1366 e 390 px. Usei `git archive` no scratchpad, sem checkout.
- **Critérios:**
  - uma informação, um lugar;
  - só o que o usuário usa para agir (R-20261110-192153);
  - aviso só em "Alertas" (RN-VEN-42);
  - caixa que repete uma linha;
  - menu com item ou caminho repetido;
  - redundância entre as telas do menu novo.
- **Numeração:** começa em RD-3840. O `main` vai até o RD-3815, e há branches abertos do corretor até o RD-3833 (`nuvem/T-0205-corretor-redundancias-simulacao`). A faixa RD-3834 a RD-3839 fica livre como folga.
- **Recados:** não foram gravados, porque o repositório de recados respondeu HTTP 403 nesta sessão. O gerente-projetos repassa este relatório ao designer-ux.

## Parecer

| Dono | Branch | SHA | Parecer |
|---|---|---|---|
| designer-ux | `nuvem/T-0214-designer-ux-spec` | `e260a88bfc19b2e54ea56c346d4b0153a26c5d17` | **NÃO LIBERADO**: 6 achados de gravidade média (RD-3840 a RD-3845) e 4 de gravidade baixa (RD-3846 a RD-3849). Todos estão na spec, que vira tela, e não em título de teste, por isso todos seguram o lote. |

O que a spec já resolve bem:
- a contagem de licença fica só em Empresa › Licenças (falta tirar a cópia do erro, RD-3841);
- o histórico de carteira fica só em Parâmetros › Carteira, sem repetição em Clientes ou no Cliente 360;
- as telas novas não têm aviso fora de "Alertas";
- "Equipe e carteira" e o `/config` separado saem sem deixar caminho duplicado;
- o "Ações ▾" não repete nenhum item.

## Achados

### RD-3840: "212" três vezes na janela Transferir carteira (texto, média, designer-ux)
- **Onde:** README §5 "Transferir carteira" (linha de identificação "Carlos Lima · 212 clientes"), `transferir-carteira.html`, `transferir-carteira-acrescentar.html` e os prints `transferir-carteira-*-1366/390.png`.
- **O que se repete:** o mesmo número aparece 3 vezes na mesma janela: no subtítulo "Carlos Lima · 212 clientes", em "Todos (212)" e no botão "Transferir 212 clientes". No modo Acrescentar, o "212 clientes" do subtítulo não serve para a escolha que se faz ali.
- **Impacto:** leitura. O número do subtítulo não muda nenhuma decisão, porque o botão e a opção "Todos (n)" já mostram o que vai acontecer.
- **Proposta:** a linha de identificação passa a ser só "Carlos Lima". Antes: "Carlos Lima · 212 clientes". Depois: "Carlos Lima". Ficam o "Todos (212)" e o número no botão.

### RD-3841: o erro de licença diz o mesmo fato duas vezes e cria um segundo lugar da contagem (texto, média, designer-ux)
- **Onde:** README §5 Dados (linha 147), §8 Erros (linha 200) e §10 item 7; `usuario-janela-sem-licenca-*.png`.
- **O que se repete:** em "Nenhuma licença livre (25 de 25 em uso)", o parêntese repete o que "Nenhuma licença livre" já disse. Além disso, a contagem "n de n em uso" passa a existir em dois lugares, contra o próprio §4 ("É o único lugar da contagem").
- **Impacto:** leitura e "uma informação, um lugar". A frase fica maior sem dar nenhuma ação a mais.
- **Proposta:** antes: "Nenhuma licença livre (25 de 25 em uso). Tire o acesso de outro usuário ou contrate mais licenças." Depois: **"Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças."** O ajuste vale no §5, no §8 e no print.

### RD-3842: a aba Carteira do usuário repete a lista de Parâmetros › Carteira (layout, média, designer-ux)
- **Onde:** README §5 "Carteira" (linha 154) × §6 "Clientes" (linhas 169 a 171); `usuario-janela-carteira-*.png` × `parametros-carteira-*.png`.
- **O que se repete:** com o vendedor no filtro, a mesma lista aparece nas duas telas: a contagem "212 clientes", a busca "Buscar cliente" e as 4 colunas Cliente | Cidade | Frequência | Dia, com as mesmas linhas. A aba é só leitura. Para mudar a carteira, o usuário precisa ir de qualquer forma a Parâmetros › Carteira ou ao "Transferir carteira".
- **Impacto:** a mesma informação fica em 2 lugares, e há 2 telas para manter. Na janela, a aba mostra uma lista que não aceita nenhuma ação.
- **Proposta:** manter a aba, que foi decisão do dono do produto, mas sem a lista. A aba fica com "212 clientes" e a ação escrita **"Abrir a carteira"**, que leva a Parâmetros › Carteira já filtrado por esse vendedor. A alternativa é a aba virar a própria edição, com Frequência e Dia na linha e "Retirar", mas aí o "Salvar" da janela deixaria de gravar só o usuário (§10 item 5). Por isso recomendo a primeira.

### RD-3843: a base que vem pela API aparece nas duas abas de Empresa › Integração (layout, média, designer-ux)
- **Onde:** README §4 Integração, aba Conector (linha 120: "caixa desligada e 'Pela API' ao lado") × aba API, painel "Bases" (linha 128); `empresa-integracao-conector-*.png` (linha Estoque) × `empresa-integracao-api-*.png` (linha Estoque).
- **O que se repete:** a linha "Estoque" está nas duas abas, com a mesma Última carga ("30/11 15:52") e o mesmo "Histórico".
- **Impacto:** a mesma informação fica em 2 lugares, e a ação "Histórico" da mesma base fica em 2 abas.
- **Proposta:** na aba Conector, a base que vem pela API fica com uma linha mínima: "Estoque" e "Pela API" no lugar da caixa, sem Última carga, sem Situação e sem ação. Essa linha explica por que a caixa não aparece. Carga e histórico ficam só na aba API.

### RD-3844: o Histórico filtrado por vendedor repete o nome do filtro em toda linha (texto, média, designer-ux)
- **Onde:** README §6 Histórico (linha 178); `parametros-carteira-historico-*.png`.
- **O que se repete:** o filtro "Vendedor ou promotor" diz "Carlos Lima", e mesmo assim ele aparece em 5 das 5 linhas, nas colunas De e Para. A 390 px o problema aumenta: "Júlia Nunes → Carlos Lima", "Carlos Lima → —" e "— → Carlos Lima" (seta com traço dos dois lados).
- **Impacto:** leitura. A palavra de contexto se repete e a 390 px a linha fica mais difícil de ler.
- **Proposta:**
  - Com um vendedor no filtro, De e Para viram uma coluna só, **"Outro vendedor"**, com o nome da outra ponta ou "—". Exemplos: "Júlia Nunes", "Otávio Reis", "—".
  - A 390 px: "30/11/2026 · Acrescentado · de Júlia Nunes", "21/11/2026 · Retirado" e "03/11/2026 · Acrescentado".
  - Sem vendedor no filtro (todos), De e Para continuam como estão.

### RD-3845: dois itens "Integração" no bloco de administração (menu, média, designer-ux)
- **Onde:** README §1, árvore do menu (linhas 24 e 25), §3 (linha 70) e §10 item 3; menu dos prints `empresa-*` e `parametros-*`.
- **O que se repete:** "Empresa › Integração" (ligação API e Conector) e "Parâmetros › Integração" (de-para) abrem 2 telas diferentes com o mesmo nome, a 2 grupos de distância no mesmo bloco. A 390 px, o chip mostra só "Integração" nos dois casos.
- **Impacto:** quem procura a integração escolhe entre 2 itens iguais. A spec precisa do §10 item 3 só para explicar a diferença.
- **Proposta:** renomear a seção de Parâmetros para **"De-para"** (Parâmetros › De-para, rota de hoje mantida), assim cada nome leva a uma tela. A alternativa é levar o de-para para uma 3ª aba de Empresa › Integração ("API | Conector | De-para") e tirar o item de Parâmetros. A decisão é do designer-ux com o dono do produto.

### RD-3846: dois caminhos no mesmo rodapé de Parâmetros › Carteira abrem a mesma janela (layout, baixa, designer-ux)
- **Onde:** README §6 Clientes (linha 173); `parametros-carteira-transferir-aberto-*.png`.
- **O que se repete:** "+ Acrescentar clientes" (principal) e "Ações ▾ › Transferir carteira" abrem a mesma janela, que já tem o seletor "Transferir | Acrescentar | Retirar". Assim, cada operação tem 2 caminhos no mesmo rodapé, e o "Retirar" ainda tem um 3º, na linha.
- **Impacto:** toques e escolha. O "Ações ▾" existe só para guardar um caminho que repete o principal.
- **Proposta:** antes: "Ações ▾ (Transferir carteira · Exportar CSV)" e "+ Acrescentar clientes". Depois: "Exportar CSV" (escrito) e **"Transferir carteira"** (principal, que abre a janela). O nome fica igual ao do "Ações ▾" de Usuários. O "Retirar" da linha fica, porque age sobre um cliente só, sem janela.

### RD-3847: código "CL07"/"OR09" no subtítulo da janela do usuário (texto, baixa, designer-ux)
- **Onde:** `gerar.mjs:225`, `:239` e `:248`; `usuario-janela-*.html` (`<div class="sub"><span class="mono">CL07</span>`); `usuario-janela-*-1366/390.png`.
- **O que se repete:** a janela mostra 2 códigos para a mesma pessoa: "CL07" no subtítulo e "Código no ERP 0142" no campo. O "CL07" não aparece na lista, no README nem em nenhum campo, e não serve para nenhuma ação.
- **Impacto:** leitura. Um identificador sem uso faz o usuário perguntar qual dos dois códigos vale.
- **Proposta:** tirar o subtítulo da janela "Editar usuário". O título "Editar usuário" e o campo Nome já identificam a pessoa, e o "Código no ERP" fica só no campo dele.

### RD-3848: o mesmo campo com dois nomes, "Código ERP" e "Código no ERP" (texto, baixa, designer-ux)
- **Onde:** coluna da lista em `usuarios-lista.html` e `usuarios-lista-1366.png` ("Código ERP") × campo da janela em `usuario-janela-dados.html` e no README §5 ("Código no ERP").
- **O que se repete:** um dado com 2 rótulos diferentes.
- **Impacto:** a leitura fica inconsistente, e as constantes de texto ficam duplicadas.
- **Proposta:** usar "Código no ERP" nos 2 lugares.

### RD-3849: o painel "Plano" repete "Plano" no rótulo da primeira linha (texto, baixa, designer-ux)
- **Onde:** README §4 Licenças (linha 107); `empresa-licencas-*.png`.
- **O que se repete:** o título do painel "Plano" e, logo abaixo, a linha "Plano: Profissional".
- **Impacto:** a palavra de contexto aparece 2 vezes no mesmo cartão.
- **Proposta:** o título passa a ser **"Plano Profissional"** e a linha "Plano" sai. Ficam "Licenças em uso 23 de 25" e "Módulos".

## Redundância útil (manter)
- **Erro no campo e "Corrija o campo marcado e salve novamente" no rodapé** (`usuario-janela-sem-licenca`): é o padrão da T-0213. O campo pode estar em outra aba da janela, e o rodapé é o que o usuário vê ao salvar.
- **Chips de módulos em "Plano" e colunas em "Módulos por usuário"**: o primeiro mostra o que foi contratado, e o segundo, o que foi dado a cada pessoa. "Integração" é contratado e não é dado por usuário.
- **"Enviar" ao lado de cada caixa a 390 px** (aba Conector): a 390 px não há cabeçalho de coluna, e o texto é o rótulo do alvo de 44 px.
- **"Abrir" em Plataforma › Empresas, além do seletor de empresa**: é um atalho com ação, que troca a empresa e leva a Dados cadastrais.
- **Gerente só leitura ao lado do Superior imediato**: é decisão do dono do produto (H2). É o dado herdado que quem cadastra confere.

## Encaminhamentos ao testes e ao designer-ux (não são RD)
1. **Os dados de exemplo não batem entre os prints.**
   - `empresa-licencas` mostra "23 de 25" e `usuario-janela-sem-licenca` mostra "25 de 25 em uso" (com o RD-3841 aplicado, o segundo número sai).
   - "Módulos por usuário" lista 6 pessoas, sem Paula Dias, que aparece na lista de Usuários sem o selo "Sem acesso".
   - O roteiro do testes deve usar um conjunto só de dados.
