# Redundâncias: T-0214, reavaliação da especificação visual (30/11/2026, noite de Manaus)

- **Avaliado:** `nuvem/T-0214-designer-ux-spec` @ `d2ec30776961ded78fc4deb76fec9180fbb949b7`, pasta `docs/design/T-0214/`. Li o README, o `gerar.mjs`, os HTML e os prints em 1366 e 390 px, a partir de um `git archive` no scratchpad, sem checkout.
- **Parecer anterior:** `e260a88b`, NÃO LIBERADO, RD-3840 a RD-3849 ([relatório](2026-11-30-t0214-spec-menu-hierarquia.md)).
- **Critérios:** os mesmos de antes: uma informação, um lugar; só o que o usuário usa para agir (R-20261110-192153); aviso só em "Alertas" (RN-VEN-42); o mesmo nome para duas coisas no menu ou na mesma tela.
- **Recados:** não foram gravados, porque o repositório de recados respondeu HTTP 403 nesta sessão. O gerente-projetos repassa este relatório ao designer-ux.

## Parecer

| Dono | Branch | SHA | Parecer |
|---|---|---|---|
| designer-ux | `nuvem/T-0214-designer-ux-spec` | `d2ec30776961ded78fc4deb76fec9180fbb949b7` | **NÃO LIBERADO**: os 10 achados anteriores estão corrigidos, mas há 3 achados novos de gravidade baixa (RD-3850 a RD-3852). Eles estão na spec e nos prints, que viram tela, e não em título de teste, por isso seguram o lote. |

## Reteste dos achados anteriores

| RD | Status | Evidência em d2ec3077 |
|---|---|---|
| RD-3840 | corrigido | README §5 (linha 160): a identificação ficou só "Carlos Lima". Nos prints `transferir-carteira-*`, o 212 aparece só em "Todos (212)" e no botão. |
| RD-3841 | corrigido | README §5 (linha 150) e §8: "Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças.", sem a contagem. O print `usuario-janela-sem-licenca-1366` está igual ao texto. |
| RD-3842 | corrigido | README §5 (linha 157) e §10 item 5: a aba Carteira tem só "212 clientes" e "Abrir a carteira". Nos prints `usuario-janela-carteira-1366/390` não há lista nem busca. |
| RD-3843 | corrigido | README §4 (linha 118): Estoque na aba Conector sem Última carga, sem Situação e sem ação. O print a 390 mostra só "Estoque / Pela API". O que sobrou no print de 1366 é outro achado, o RD-3850. |
| RD-3844 | corrigido | README §6 (linha 187): com o filtro, a coluna "Outro vendedor" mostra "de Júlia Nunes" ou "—". A 390: "30/11/2026 · Acrescentado · de Júlia Nunes" e "21/11/2026 · Retirado". |
| RD-3845 | corrigido | README §1 (linhas 27 e 32) e §10 item 3: Parâmetros › **De-para**, rota `/parametros/integracao`. "Integração" ficou só em Empresa. |
| RD-3846 | corrigido | README §6 (linha 182): o rodapé tem "Exportar CSV" e "Transferir carteira". O print `parametros-carteira-1366` confirma. |
| RD-3847 | corrigido | README §5 (linha 144): a janela não tem subtítulo. Não há mais "CL07" nem "OR09" no `gerar.mjs` nem nos HTML. |
| RD-3848 | corrigido | "Código no ERP" na coluna da lista (`usuarios-lista-1366`), no campo e no §8. |
| RD-3849 | corrigido | Painel "Plano Profissional" sem a linha "Plano" (`empresa-licencas-1366`). |

## Pontos pedidos nesta reavaliação

- **Renome Parâmetros › Integração → "De-para":** resolve o RD-3845. Nenhum outro item do bloco de administração repete "De-para" ou "Integração".
- **"Perfis de acesso" em Parâmetros:** não é redundância. O nome não repete o do grupo "Acesso", e a tela é uma só, sem outro caminho para ela. A localização (Parâmetros, e não Acesso) é a decisão de UX §10 item 2, que o Alexandre confirma no lote. O status é `fora`, sem número.
- **Aba Carteira do usuário com "212 clientes" e "Abrir a carteira":** a contagem aparece de novo em Parâmetros › Carteira, mas em outra tela, e é a única coisa que a aba mostra antes da ação. Ela diz se vale abrir a carteira. Não é achado.
- **Portal Plataforma, grupo Empresa com as páginas do BKO:** fica como `manter`.
  - O público é outro: só o time Macuxi usa o portal, e o admin do cliente vai do `/config` para o BKO (§3).
  - Nenhuma tela do portal repete informação de outra tela do portal.
  - O que muda no portal tem uso: "Zerar dados" e a gravação de Logo e Nome fantasia.
  - **Condição para o código:** as páginas são as mesmas do BKO, com as mesmas peças (§4 e §7), e não uma cópia no `apps/web/app/config`. Uma página reimplementada vira achado de código no PR do engenheiro-apps.
- **Fora do escopo da T-0214 (já existiam antes):** em Parâmetros há seções com o mesmo nome de itens da operação (Alertas, Clientes, Pedidos, Pesquisa, Trade, Treinamento, Visitas). É a convenção atual: cada seção leva o nome do módulo que ela configura. Esta spec não cria nenhum desses nomes, por isso não catalogo.

## Achados novos

### RD-3850: a caixa desligada e "Pela API" dizem o mesmo fato na linha Estoque, a 1366 (layout, baixa, designer-ux)
- **Onde:** `gerar.mjs:187` (a função `enviar('api')` desenha a caixa com o fundo `#ECEEF1` e, ao lado, o texto "Pela API"); prints `empresa-integracao-conector-1366.png` e `seletor-empresa-aberto-1366.png`.
- **O que se repete:** na coluna Enviar, a caixa cinza desligada e o texto "Pela API" marcam a mesma coisa, ou seja, 2 marcadores para 1 fato. O README §4 (linha 118) diz "'Pela API' no lugar da caixa", e o print a 390 já faz assim. Só o print de 1366 diverge.
- **Impacto:** leitura. Uma caixa desligada parece uma opção que o usuário poderia ligar, mas aqui não há nada para ligar.
- **Proposta:** a 1366, a coluna Enviar da linha Estoque mostra só o texto "Pela API", sem a caixa, como no README e no print a 390. No `gerar.mjs:187`, `enviar('api')` passa a devolver só `<span class="nota">Pela API</span>`.

### RD-3851: "Zerar dados" é o nome de duas ações diferentes no portal (texto, baixa, designer-ux)
- **Onde:** README §3 (linha 90: "Zerar dados" no "Ações ▾" da base, em Empresa › Integração), §3 (linha 94: zerar a empresa inteira) e §7 (linha 195: "Ações ▾ (Zerar dados · Suspender)" em Plataforma › Empresas); `gerar.mjs:347`.
- **O que se repete:** o mesmo rótulo para 2 ações destrutivas de alcance diferente. Uma apaga uma base, a outra apaga a empresa inteira. As duas estão no mesmo portal e só o time Macuxi as vê.
- **Impacto:** decisão. Antes de uma ação destrutiva, quem lê "Zerar dados" precisa ler o diálogo para saber o alcance.
- **Proposta:** em Plataforma › Empresas, o rótulo passa a ser **"Zerar a empresa"**. Na base, fica "Zerar dados". O ajuste vale no §7, no `gerar.mjs:347` e no §3 (linha 94).

### RD-3852: " · Vendedor" repetido em todas as opções do campo "Para" (texto, baixa, designer-ux)
- **Onde:** README §5 (linha 162: "Para (vendedor ou promotor do mesmo papel, 'Nome · Perfil')"); prints `transferir-carteira-1366/390.png` ("Júlia Nunes · Vendedor") e `transferir-carteira-para-aberto-1366/390.png` ("Júlia Nunes · Vendedor", "Otávio Reis · Vendedor").
- **O que se repete:** a lista só tem pessoas do mesmo papel da origem, então o perfil é igual em todas as opções e no campo escolhido. Ele não diferencia ninguém.
- **Impacto:** leitura. Num campo que pede uma decisão, o perfil vira ruído.
- **Proposta:** antes: "Júlia Nunes · Vendedor". Depois: **"Júlia Nunes"**. O ajuste vale no README §5, no §8 (o campo "Para" é só o nome) e nos dois prints. O "Nome · Perfil" continua no "Superior imediato", onde a lista mistura Supervisores e Gerentes e o perfil serve para escolher.

## Redundância útil (manter)
Continuam valendo os itens do parecer anterior. Acrescento 2:
- **Grupo Empresa do portal com as páginas do BKO:** a justificativa e a condição de código estão acima.
- **Seletor de empresa e "Abrir" em Plataforma › Empresas:** os dois levam à mesma empresa por caminhos diferentes. O seletor serve para trocar de empresa em qualquer tela. O "Abrir" serve para entrar a partir da lista de gestão, que tem as colunas Plano e Situação e as ações da empresa.

## Encaminhamento ao testes (não é RD)
- **Dados de exemplo:** Empresa › Licenças mostra "23 de 25", ou seja, 2 licenças livres, mas o print `usuario-janela-sem-licenca` mostra o erro "Nenhuma licença livre" para Otávio Reis. O README (linha 8) diz que há "um conjunto só" de dados. O roteiro do testes precisa usar 25 de 25 nesse caso ou explicar o cenário. O pedido de antes sobre a Paula Dias foi atendido: ela já aparece em "Módulos por usuário".
