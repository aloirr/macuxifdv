# Redundâncias: T-0214, código do backend (30/11/2026, noite de Manaus)

- **Avaliado** (diff contra `origin/main`, lido por `git diff` e `git archive` no scratchpad, sem checkout):
  - `nuvem/T-0214-modulo-core-api` @ `61089641` (modulo-core; traz o banco 0115/0116 e o vendedor até 9066183d);
  - `nuvem/T-0214-modulo-vendedor-fotografia` @ `8f043f5a` (modulo-vendedor);
  - `nuvem/T-0214-modulo-integracao-hub-hierarquia` @ `0e6f5b9d` (modulo-integracao);
  - `nuvem/T-0214-banco-dados-migracoes` @ `0591f7b8` (banco-dados).
- **Regra da rodada** (decisão V2 do dono do produto, repassada pelo gerente): uma rodada só; só 🔴 segura o lote; 🟡 e 🟢 vão para um lote no fim. Todos estão registrados abaixo.
- **Recados:** não foram gravados, porque o repositório de recados respondeu HTTP 403 nesta sessão (a caixa também). O gerente-projetos repassa este relatório aos donos.
- **Escala:** 🔴 alta (confunde ou contradiz) · 🟡 média (polui ou duplica regra) · 🟢 baixa (estética, comentário, teste).

## Parecer

| Dono | Branch | SHA | Parecer |
|---|---|---|---|
| modulo-core | `nuvem/T-0214-modulo-core-api` | `61089641` | **LIBERADO** (sem 🔴). 🟡 RD-3853 a RD-3861; 🟢 RD-3862 a RD-3866. |
| modulo-vendedor | `nuvem/T-0214-modulo-vendedor-fotografia` | `8f043f5a` | **LIBERADO** (sem 🔴). 🟢 RD-3867. |
| modulo-integracao | `nuvem/T-0214-modulo-integracao-hub-hierarquia` | `0e6f5b9d` | **LIBERADO** (sem 🔴). 🟡 RD-3868 e RD-3869. |
| banco-dados | `nuvem/T-0214-banco-dados-migracoes` | `0591f7b8` | **LIBERADO** (sem 🔴). Entra no RD-3853 e no RD-3858 (lista de operações), junto com o modulo-core. |

Total: **0 🔴, 11 🟡, 6 🟢**.

## Pontos pedidos pelo gerente

| Ponto | Resultado |
|---|---|
| `decidirHierarquiaDoErp` no Core × algo no Hub | Sem duplicação de regra: o Hub tirou o `mapearHierarquiaVendedor` e só repassa os dois códigos. Mas os códigos de aviso estão nos dois módulos, e os do Hub nunca são emitidos (RD-3868). O texto da regra no Hub está em 3 lugares, com versões diferentes (RD-3869). |
| Espelho de `vendedor.fotografia_do_pedido@1` no Core × contrato do Vendedor | Espelho mínimo, no padrão da ADR 0019 (`CONSULTA_PEDIDOS_DA_META`), para não criar ciclo core ↔ vendedor: **manter**. Sobra só a regex de UUID repetida (RD-3866). |
| `gerenteHerdado` × view `v_usuario_hierarquia` × gatilho de `core.equipe` | A regra RN-CORE-84/88 está em 3 lugares: TS, view e função SQL. A API lê a view e recalcula em TS (RD-3853). A projeção da `core.equipe` só mantém a equipe e não calcula gerente: não repete. |
| Códigos de erro e aviso repetidos | RD-3855 (mensagens do acesso escritas 2 vezes), RD-3857 (2 formatos de 422 na mesma rota) e RD-3868 (avisos do ERP). |
| Mensagens em português com o mesmo fato | RD-3855; RD-3865 (fábrica de "Usuário não encontrado" copiada de novo). |
| Exports mortos | RD-3856. |
| Testes duplicados | RD-3864. |
| Docs repetindo o desenho | RD-3869 (Hub). `docs/banco/core.md` é o dicionário e não repete o ADR além do necessário. |
| Números antigos (0116/0117 → 0115/0116; MC-2003..2008) | Nenhum MC-2003..2008 nos 4 heads. "0117" sobra em 3 lugares (RD-3860 doc, RD-3862 comentários). O "0116" do diário do banco-dados (linha 142) é histórico, e a linha 143 registra a renumeração: não é achado. |

## Achados

### RD-3853 🟡 — regra do gerente herdado e da fotografia em 3 implementações (modulo-core · banco-dados)
- **Onde:** `modules/core/domain/hierarquia-superior.ts` (`gerenteHerdado`, `fotografiaDaHierarquia`, `ancestrais`); `db/migrations/0115_core_hierarquia_superior_acesso_carteira.up.sql:262-288` (`core.v_usuario_hierarquia.gerente_id`) e `:290-308` (`core.fotografia_da_hierarquia`); `modules/core/api/hierarquia-superior.ts:11-18` e `:28`.
- **O que se repete:** a RN-CORE-84/88 (subir pelos superiores até o 1º gerente, com teto de 10 níveis) está escrita 3 vezes: em TS, na view e na função SQL. `lerPessoas` lê a view, mas descarta o `h.gerente_id` e recalcula com `gerenteHerdado`. O aparelho recebe o gerente da view (pull `usuario_hierarquia`). O evento `hierarquia_alterada`, a meta, a nota e a consulta `core.hierarquia_do_usuario@1` usam o cálculo em TS. O backfill da 0116 usa a função SQL.
- **Impacto:** manutenção. Uma mudança na regra tem de ser feita em 3 lugares. As versões já diferem quando há superior apagado no meio da cadeia: o TS para no apagado, porque `lerPessoas` filtra `deleted_at`, e a view segue até o gerente vivo. Essa diferença foi encaminhada ao testes como possível defeito e **não** está catalogada aqui.
- **Proposta:** uma fonte só para a API. `lerPessoas` passa a trazer `h.gerente_id`, e a meta e a nota leem `core.fotografia_da_hierarquia`. O TS fica para a validação antes de gravar (o `errosDoSuperior`) e para o "antes × depois" do evento. Se o TS continuar por desempenho, falta um teste de paridade TS × view no `hierarquia-superior.db.test.ts`.

### RD-3854 🟡 — condição "pode usar a sessão" copiada 5 vezes (modulo-core)
- **Onde:** `modules/core/api/autenticacao.ts:440, 482, 549, 554, 605`.
- **O que se repete:** `!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em` aparece 4 vezes e, invertida, mais 1 vez na linha 549. A T-0214 acrescentou `acessa_sistema` em cada cópia, e o domain já tem `estadoDoLoginComAcesso`.
- **Impacto:** manutenção. A próxima condição de bloqueio pode ficar faltando em alguma das 5 cópias.
- **Proposta:** `const podeUsarSessao = (u) => !!u && u.ativo && u.acessa_sistema !== false && !u.bloqueado_em;` no domain (`auth.ts`), usada nas 5 linhas.

### RD-3855 🟡 — mensagens do acesso escritas 2 vezes; o contrato fica sem uso (modulo-core)
- **Onde:** `modules/core/contracts/hierarquia-superior.ts:22` e `:26-34` (`MENSAGENS_SUPERIOR.SUPERIOR_OBRIGATORIO`, `CODIGOS_ACESSO`, `CodigoAcessoSchema`, `MENSAGENS_ACESSO`) × `modules/core/domain/hierarquia-superior.ts:140-143` e `:152`.
- **O que se repete:** "Ative o usuário para liberar o acesso.", "Informe o e-mail da pessoa para liberar o acesso.", "Escolha o superior para liberar o acesso." e "Este é o último administrador. Defina outro antes de tirar o acesso." estão no contrato e de novo, como literais, no domain. `MENSAGENS_ACESSO`, `CODIGOS_ACESSO` e `CodigoAcessoSchema` não têm uso. `SUPERIOR_OBRIGATORIO` está nas duas listas de códigos.
- **Impacto:** manutenção. Uma troca de texto feita só no contrato não chega à resposta da API.
- **Proposta:** o domain usa `MENSAGENS_ACESSO[...]` e `MENSAGENS_SUPERIOR.SUPERIOR_OBRIGATORIO`, e o tipo `ResultadoAcesso['codigo']` passa a ser `CodigoAcesso`. Com isso, os 3 exports deixam de estar mortos.

### RD-3856 🟡 — exports mortos depois da troca para o superior gravado (modulo-core)
- **Onde:**
  - `modules/core/api/hierarquia-cadastro.ts:23` (`pessoasDaHierarquia`), `:36` (`hierarquiaAtual`), `:47` (`conferirHierarquia`) e `:88` (`posicionarNaEquipe`): nenhum uso fora do arquivo desde que o `usuarios.ts` deixou de importá-los;
  - `modules/core/api/hierarquia-superior.ts:59` (`fotografiaDoUsuario`, apelido de `fotografiaDaHierarquia`, sem uso);
  - `modules/core/contracts/hierarquia-superior.ts:118` (`ENTIDADE_SYNC_USUARIO_HIERARQUIA`): o `sync.ts` usa o literal;
  - `:15` (`CodigoSuperiorSchema`).
- **Impacto:** manutenção. As regras da 0069 (`errosDaHierarquia`) seguem vivas só no formulário web (`modules/core/web/lib/usuarios.ts:161`). São 2 regras de hierarquia ativas ao mesmo tempo (RN-CORE-55/57 no form, RN-CORE-83 na API).
- **Proposta:** apagar as 4 funções do `hierarquia-cadastro.ts` (fica `cargoDoPerfil` e `erroDaHierarquiaNoBanco`), o `fotografiaDoUsuario` e o `CodigoSuperiorSchema`; o `sync.ts` passa a usar `ENTIDADE_SYNC_USUARIO_HIERARQUIA`, ou a constante sai. Quando a etapa C trocar o formulário, sai também o `errosDaHierarquia` de `domain/cargos.ts`.

### RD-3857 🟡 — dois formatos de 422 na mesma API, e a RN escrita 2 vezes no erro (modulo-core)
- **Onde:** `modules/core/api/usuarios.ts:80` (`erroDoSuperior`), `usuario-acesso.ts:54` e `:86`, `carteira-movimentos.ts:70` e `:84`.
- **O que se repete:** os erros novos trazem `codigo` = a RN (`RN-CORE-83/85/86/90`) e `detalhes.regra` = **a mesma RN**, e o código real vai para `detalhes.erro`. O resto da API, inclusive essas rotas, usa `codigo` = código do erro: `HIERARQUIA_GERENTE_OBRIGATORIO` no mesmo `POST usuarios`, `CURSOR_INVALIDO` no mesmo `carteira-movimentos.ts` e `USUARIO_NAO_ENCONTRADO`.
- **Impacto:** a tela do BKO precisa ler `codigo` num caso e `detalhes.erro` no outro.
- **Proposta:** `new ErroRegraNegocio(<CODIGO>, mensagem, { regra: 'RN-CORE-8x' })`, como na RN-CORE-35 (`usuarios.ts`, "pode.codigo … { regra: 'RN-CORE-35' }"). Com isso, `regraDoCodigo` só preenche `detalhes.regra`. Se o formato novo for decisão do ADR 0081, ele precisa valer para toda a API e ser citado no contrato.

### RD-3858 🟡 — lista de operações do histórico da carteira em 3 versões (modulo-core · banco-dados)
- **Onde:** `modules/core/contracts/carteira-movimento.ts:63-64` (`OPERACOES_MOVIMENTO` com `csv` e `migracao`; `ORIGENS_MOVIMENTO`) × `modules/core/domain/carteira-movimento.ts:145-146` (união com `csv` e sem `migracao`; origem sem `sistema`) × `modules/core/db/nuvem.ts:423-425` e CHECK `carteira_movimento_operacao_valida` (`0115…up.sql:546-547`, **sem `csv`**).
- **O que se repete:** o mesmo enum em 3 listas, que não batem entre si.
- **Impacto:** manutenção. Uma gravação com `operacao = 'csv'`, que o domain e o contrato aceitam, falharia no CHECK. Isso foi encaminhado ao testes como possível defeito.
- **Proposta:** o domain usa `(typeof OPERACOES_MOVIMENTO)[number]` e `(typeof ORIGENS_MOVIMENTO)[number]` do contrato. O banco-dados alinha o CHECK e o espelho Drizzle à lista do contrato, ou o contrato tira `csv`. Uma lista só, citada nos outros dois.

### RD-3859 🟡 — movimento da carteira montado à mão 4 vezes; o plano do domain fica sem uso (modulo-core)
- **Onde:** `modules/core/api/clientes.ts:245` e `:263`, `consumidores-erp-cliente-extras.ts:28`, `vinculo-erp.ts:77` × `modules/core/domain/carteira-movimento.ts` (`planoDeVincular`, `planoDeDesvincular` e `movimentosDoPlano`).
- **O que se repete:** o objeto de 10 campos (`operacao_id`, `operacao`, `origem`, `autor_id`, `motivo`, `papel`, `ocorrido_em`, `cliente_id`, `usuario_id`, `efeito`) é escrito literal em 4 rotas. Isso é regra RN-CORE-87 fora do domain. `planoDeVincular` e `planoDeDesvincular` existem e têm teste, mas nenhuma rota os chama.
- **Proposta:** `PUT carteira` → `movimentosDoPlano(planoDeVincular(antes, novo), ctx)`; `DELETE` → `movimentosDoPlano(planoDeDesvincular(v, hoje), ctx)`; ERP e vínculo ERP → um `movimentosDoPlano` com `encerrar`/`criar` montados. Senão, apagar as duas funções e os testes delas.

### RD-3860 🟡 — doc com os números antigos das migrações (modulo-core)
- **Onde:** `docs/modulos/core/usuarios.md:106`: "o schema vem das migrações 0116 e 0117 do banco-dados".
- **Proposta:** "o schema vem das migrações 0115 e 0116 do banco-dados".

### RD-3861 🟡 — cabeçalho do `usuarios.ts` contradiz o código (modulo-core)
- **Onde:** `modules/core/api/usuarios.ts:7`: "Superior imediato não é coluna: deriva da equipe (`montarHierarquia`)."
- **Impacto:** contradiz `core.usuario.superior_id` (a fonte desde a 0115) e o `montarItens`, que lê `superior_gravado`. Fica 🟡, e não 🔴, porque está só no comentário.
- **Proposta:** "Superior imediato: `core.usuario.superior_id` (RN-CORE-83); o gerente é o herdado da view (RN-CORE-84)."

### RD-3862 🟢 — comentários de etapa já feita e número de migração antigo (modulo-core)
- **Onde:**
  - `contracts/carteira-movimento.ts:2-3` ("a ligação ao `index.ts` e às rotas é da etapa B");
  - `contracts/hierarquia-superior.ts:2-3` e `:53-54` ("Ficam aqui para a B só espalhar");
  - `domain/carteira-movimento.ts:4` e `domain/hierarquia-superior.ts:6` ("fora do `index.ts` … etapa B": já estão no `index.ts`);
  - `api/usuario-acesso.ts:7` e `contracts/empresa-cadastro.ts:4` ("0117" → "0116").
- **Proposta:** tirar as frases de etapa e trocar "0117" por "0116".

### RD-3863 🟢 — campo opcional só para o dublê de teste (modulo-core)
- **Onde:** `modules/core/api/repositorio.ts:43` e `:51` (`acessa_sistema?: boolean`, "Ausente (dublê antigo) = com acesso"). A consulta SQL sempre devolve a coluna, e o `!== false` / `=== false` se espalha pelo `autenticacao.ts`.
- **Proposta:** campo obrigatório. Os dublês do teste passam a pôr `acessa_sistema: true`.

### RD-3864 🟢 — testes repetidos ou sem valor (modulo-core)
- **Onde:**
  - `contracts/hierarquia-superior.test.ts:45`: "sync compatível com o APK anterior" repete as 3 asserções de `api/sync-hierarquia.test.ts:15`;
  - `api/hierarquia-api.test.ts:8-9`: 2 imports do mesmo módulo;
  - `domain/carteira-movimento.test.ts:137` ("mesma entrada, mesma saída": compara f(x) com f(x)) e `domain/hierarquia-superior.test.ts:165` ("a fotografia é um valor": não confere nada que o teste anterior não garanta).
- **Proposta:** ficar com o de `sync-hierarquia.test.ts`, juntar os imports e apagar os 2 testes de pureza.

### RD-3865 🟢 — "Usuário não encontrado" copiado mais uma vez (modulo-core)
- **Onde:** `modules/core/api/usuario-acesso.ts:26` repete a fábrica de `usuarios.ts:81`, `vinculo-erp.ts:31`, `metas-produtividade.ts:31` e `trajeto-consulta.ts:51`, com o mesmo texto.
- **Proposta:** exportar uma `usuarioNaoEncontrado()` (já existe uma em `rotas.ts:38`, com o "na sua equipe") e usá-la. Os arquivos antigos entram no lote do fim.

### RD-3866 🟢 — regex de UUID ao lado do schema que já valida (modulo-core)
- **Onde:** `modules/core/api/consumidores-erp-nota.ts:25` (`const ID = /^[0-9a-f]{8}-…$/i`). A entrada do espelho na linha 21 já é `z.string().uuid()`.
- **Proposta:** `CONSULTA_FOTOGRAFIA_DO_PEDIDO.entrada.safeParse({ pedido_uuid }).success` no lugar da regex. O espelho em si é **manter** (ADR 0019, sem ciclo core ↔ vendedor).

### RD-3867 🟢 — comentário de dependência já resolvida e lista sem espaço (modulo-vendedor)
- **Onde:** `modules/vendedor/api/hierarquia-pedido.ts:5` ("até lá o import é pelo arquivo do contrato"; desde o `8f043f5a`, o import vem de `@macuxi/core/contracts`); `modules/vendedor/manifest.ts:39` e `manifest.test.ts:33` (`'vendedor.fotografia_do_pedido@1','vendedor.formas_pagamento@1'`, sem espaço).
- **Proposta:** tirar a frase da linha 5 e pôr o espaço depois da vírgula.
- **Manter:** `RespostaHierarquia` (`domain/fotografia-pedido.ts:6`) repete 3 campos de `HierarquiaDoUsuarioSaida`, mas deixa o domain do Vendedor sem depender do contrato do Core.

### RD-3868 🟡 — avisos da hierarquia do ERP declarados no Hub e nunca emitidos (modulo-integracao · modulo-core)
- **Onde:** `modules/integracao/contracts/lote.ts:169` (`'hierarquia_incompleta', 'gerente_divergente'` em `CODIGOS_AVISO_LINHA`) e `docs/openapi-hub-v1.json` × `modules/core/domain/hierarquia-erp.ts:9` (`AvisoHierarquiaErp`, os mesmos literais) e `modules/core/api/consumidores-erp-hierarquia.ts:19` (só `ctx.log.warn`).
- **O que se repete:** os 2 códigos estão nos 2 módulos. No Hub, nenhum código os emite. O consumidor do Core, que roda depois do lote, só grava log. O guia e a `hub-api.md:531` prometem "aviso por linha".
- **Impacto:** o integrador lê no OpenAPI 2 códigos que nunca aparecem no Monitor. Se o aviso devia ou não chegar à linha é questão funcional, encaminhada ao testes.
- **Proposta:** o Core tipa `AvisoHierarquiaErp` a partir de `CODIGOS_AVISO_LINHA`, do contrato da integração, que ele já importa. Se o aviso não chega à linha, os 2 códigos saem do Hub, do OpenAPI e do guia, e a `hub-api.md` passa a dizer "fica no log do consumidor".

### RD-3869 🟡 — regra da hierarquia do ERP em 3 textos do Hub, que diferem entre si e do Core (modulo-integracao)
- **Onde:** `modules/integracao/contracts/entidades.ts:68-72` ("Código inexistente ou o próprio vendedor = aviso"), `api/openapi/guia-pdf-textos.ts:437-438` (2 textos iguais: "Código que não existe ou o próprio vendedor"; "nulo: limpa") e `docs/modulos/integracao/hub-api.md:531` ("código desconhecido ou de outro cargo"; "`null` = limpa").
- **O que se repete:** a mesma regra está escrita 3 vezes, com casos diferentes. Nenhum dos textos traz a exceção do Core (`decidirHierarquiaDoErp`: `null` só limpa quem está sem acesso; com acesso, avisa e não limpa).
- **Fonte da verdade:** o domain do Core e, para o integrador, a `hub-api.md` §"Hierarquia do vendedor".
- **Proposta:** o comentário do contrato aponta para a `hub-api.md`, sem repetir os casos. Os 2 `DESCRICAO_CAMPO` ficam assim: "`external_id` do supervisor (ou do gerente). Regras em 'Hierarquia do vendedor'." A `hub-api.md` passa a ter os casos do Core, inclusive o `null` com acesso. A diferença de comportamento ("nulo: limpa" × Core) foi encaminhada ao testes.

## Encaminhado ao testes (não catalogado)
1. **RD-3853:** gerente herdado com superior apagado no meio da cadeia. O TS para no apagado (`lerPessoas` filtra `deleted_at`), e a view e a `core.fotografia_da_hierarquia` seguem até o gerente vivo. O aparelho (view) e o evento, a meta e a nota (TS) podem ter gerentes diferentes.
2. **RD-3858:** `operacao = 'csv'` está no contrato e no domain, mas fora do CHECK `carteira_movimento_operacao_valida`.
3. **RD-3868 e RD-3869:** o guia do Hub promete aviso por linha e "nulo: limpa", mas o Core só grava log e não limpa o superior de quem tem acesso.

## Redundância útil (manter)
- Ciclo de superiores conferido no domain (422 `SUPERIOR_CICLO`) e no banco (23514 `usuario_superior_ciclo`, `core.situacao_da_cadeia`): o banco é a última barreira, e o próprio código diz isso em `usuarios.ts`.
- Espelho `CONSULTA_FOTOGRAFIA_DO_PEDIDO` no Core (ADR 0019).
- `core.fotografia_da_hierarquia` em SQL para o backfill da 0116: a migração não chama TS. A duplicação com a API está no RD-3853.
