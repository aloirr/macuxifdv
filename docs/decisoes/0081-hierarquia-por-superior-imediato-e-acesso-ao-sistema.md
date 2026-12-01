# ADR 0081 — Hierarquia por superior imediato, "Acessa o sistema", carteira com histórico e fotografia da hierarquia

- **Status**: proposta.
- **Data**: 2026-11-30 (Manaus)
- **Versão**: v1.0.46 (tarefa T-0214; desenho [docs/desenho/T-0214.md](../desenho/T-0214.md)).
- **Autor**: engenheiro-software
- **Origem**: decisões do dono do produto de 30/11/2026: hierarquia ("H1 a / H2 sim", ~11h20: "Vendedor, é um usuario do erp. cada
  cliente é atrelado ao vendedor, que é um usuario do sistema. ... o vendedor fulano de tal atrelado ao supervisor xxx, tem
  automaticamente o gerente xxxx atrelado a ele. isso é hieraquia.") e o padrão aprovado no ERP ("SIM-MENU aprovado / SIM-JANELA
  aprovado / N1 a / N2 sim / N3 sim / N4 sim / N5 a / N6 a / N7 a / N8 a", ~12h15).
- **Revê**: [0049](0049-cargos-fixos-e-um-perfil-por-usuario.md) §4 (hierarquia pela árvore de `core.equipe`, sem coluna no usuário).
  Continuam valendo: cargos fixos e um perfil por usuário (0049 §1–§3, RN-CORE-53/54), as travas pelo cargo da
  [0073](0073-perfis-sem-perfil-base-e-permissoes-em-tabela.md), RN-CORE-56 (promotor), RN-CORE-57 (código no ERP), RN-PLA-04 (trava
  de licença), as consultas entre módulos da [0012](0012-consultas-entre-modulos.md) e o portal da [0031](0031-portal-so-email-e-senha.md).
- **Regras**: cria RN-CORE-83 a RN-CORE-90; revê RN-CORE-55 e a fonte da RN-CORE-04; mantém RN-CORE-04, RN-CORE-35, RN-CORE-56, RN-INT-04, RN-PLA-02/04.
- **Migrações**: 0115 e 0116 (reservadas no quadro; renumeradas de 0116 e 0117 em 30/11 ~18h30, porque a v1.0.44 ocupa 0110 a 0114
  e o migrador recusa buraco).
- **Revisão 3** (30/11, revisão final do engenheiro, [T-0214-revisao](../desenho/T-0214-revisao.md)): sync pela entidade
  `usuario_hierarquia`, eventos sem consumidor e o aviso aos aparelhos pelo sync de sempre (D7).
- **Revisão 2** (30/11 ~19h): Q1 (vendedor direto do gerente), H3 a H5 do dono do produto (~16h: "H3 copia do pedido / H4 só a
  equipe dele / H5 sim, só na equipe dele"), renumeração, ciclo longo e acesso do Hub só na criação.

## Contexto

1. A hierarquia do FDV (0069) não tem coluna no usuário: o vendedor entra na equipe cujo responsável é o supervisor; o gerente é o
   responsável da equipe-pai. O padrão do ERP pede o contrário na tela: cada usuário tem um **superior imediato** escolhido e um
   **gerente herdado**, calculado e só de leitura. A derivação pela equipe é ambígua quando alguém chefia duas equipes ou é membro de
   uma equipe que não é a que chefia (casos que a 0069 só lista no diagnóstico).
2. `core.equipe` e `core.usuario.equipe_id` são lidos por cerca de 50 arquivos: o escopo RN-CORE-04 (`carteira.ts`, serviço
   `carteira` da plataforma), o Gestor, a Pesquisa e o Treinamento (público por equipe), as metas de produtividade, o Início, as
   notificações de aprovação e o APK (sync). A equipe também é uma coisa com nome ("Equipe Norte"), que o usuário escolhe como público.
3. Hoje todo usuário ativo conta licença, inclusive o vendedor que a carga do ERP cria sem senha e que nunca vai entrar. O padrão do
   ERP pede "Acessa o sistema: sim/não": sem acesso não entra e não conta licença; o vendedor que chega pela integração nasce sem acesso.
4. A carteira (`core.carteira`) só guarda o estado atual; encerrar é `deleted_at`. Não há como saber quem atendia o cliente em março
   nem quem fez a troca, fora da auditoria genérica. O padrão pede "Transferir carteira" (transferir, acrescentar, retirar) e histórico.
5. Relatórios por supervisor e gerente usam a hierarquia de hoje: trocar o supervisor de um vendedor muda o passado. O padrão pede que
   pedido e meta gravem o vendedor, o supervisor e o gerente do momento.
6. O Hub manda o vendedor sem supervisor nem gerente. O ERP (T-0151 de lá) passa a mandar os dois, opcionais.

## Decisão

### D1 — `superior_id` no usuário é a fonte da hierarquia
`core.usuario.superior_id` (FK composta no mesmo tenant, nunca o próprio, sem ciclo). Os cargos aceitos como superior são os da tabela
do desenho §2.1 (RN-CORE-83): vendedor → supervisor ou gerente; promotor → supervisor ou gerente; supervisor → gerente; gerente → gerente
(opcional); administrativo → gerente ou administrativo (opcional). Vendedor, promotor e supervisor precisam de superior para ter
acesso; sem acesso, pode ficar sem (pendência visível no BKO). **Vendedor → supervisor ou gerente** (premissa Q1 do
gerente-projetos, a confirmar pelo dono do produto): com o gerente como superior direto, o gerente herdado é o próprio superior e o
supervisor da fotografia fica vazio; revê a RN-CORE-55. A hierarquia tem no máximo 10 níveis acima de qualquer pessoa: o domínio
recusa com `SUPERIOR_CICLO` o superior cuja cadeia volta ao usuário ou atinge o teto sem chegar ao topo (ciclo longo nunca passa),
e o banco (I4) é a última barreira.

### D2 — Gerente herdado é calculado, nunca gravado no usuário
O primeiro usuário de cargo gerente subindo pelos superiores (RN-CORE-84). Trocar o gerente de um supervisor muda o gerente herdado de
todos os vendedores dele sem gravar nada neles.

### D3 — `core.equipe` vira projeção, mantida pelo banco
A equipe continua existindo, com nome, e `equipe_id` continua preenchido, mas **deixa de ser caminho de escrita**: um gatilho conferido
no COMMIT a recalcula a partir de `superior_id` (supervisor e gerente chefiam a própria equipe, criada se faltar, com a equipe-pai do
superior; vendedor e promotor ficam na equipe do superior; administrativo fica fora). O nome da equipe continua editável.
A view `core.v_usuario_hierarquia` continua com as mesmas 9 colunas e o mesmo sentido, agora lendo `superior_id`, e ganha `superior_id`
e `acessa_sistema` no fim.
Motivo: os ~50 leitores, o escopo RN-CORE-04 e o APK anterior seguem sem mudança; a ambiguidade some porque a fonte é uma coluna.
A projeção no banco (e não na API) garante a coerência para todo gravador do Core (BKO, CSV, carga do ERP, vínculo do ERP).
Trocar os leitores de `core.equipe` pela árvore de superiores e apagar a projeção fica para uma ADR futura, se um dia valer a pena.

### D4 — "Acessa o sistema"
`core.usuario.acessa_sistema boolean not null default true` (RN-CORE-85). Sem acesso: login recusado com a mesma resposta do inativo
(app, BKO, refresh, `autenticar` de cada requisição e portal), fora de `plataforma.licencas_em_uso` e fora da conta do último admin.
Tirar o acesso sobe `sessao_versao`. Ligar exige usuário ativo, e-mail real, superior quando o cargo exige e vaga de licença
(RN-PLA-04). "Enviar acesso" a quem está sem acesso liga o acesso junto. A carga do ERP cria o vendedor novo sem acesso e nunca muda o
acesso de quem já existe: o `acessa_sistema: false` vale só na criação, e o reenvio nunca desliga o acesso que o admin ligou. `ativo` continua com o sentido de hoje (cadastro em uso); o inativo também não entra nem conta.
Backfill: todos com acesso, menos quem nunca entrou, não tem senha e não tem convite vivo (não entra hoje sem ação do admin).

### D5 — Carteira com histórico e operações
`core.carteira` continua sendo o estado atual (e o que o sync manda). Tabela nova `core.carteira_movimento`, imutável (só `insert`
para o `macuxi_app`), uma linha por entrada ou saída de um cliente na carteira de alguém, com operação, origem, autor e motivo
(RN-CORE-87). A API do Core grava o movimento na mesma transação de toda mudança na carteira, por uma função só; não há gatilho porque
o banco não conhece o autor nem a operação. O histórico de hoje entra pela migração (cada vínculo vira "entrou" e, se encerrado,
"saiu").
Operações `transferir`, `acrescentar` e `retirar` (RN-CORE-86) em `POST /v1/core/carteira/movimentos`, com prévia, idempotentes pelo
id gerado no BKO, até 5.000 clientes. O vínculo de vendedor que veio do ERP não é transferido nem retirado no BKO (seria recriado pela
próxima carga, RN-INT-04); acrescentar é permitido.

### D6 — Fotografia da hierarquia no pedido e na meta
`vendedor.pedido` e `core.meta` ganham `supervisor_id` e `gerente_id` (RN-CORE-88). O pedido fotografa quando o servidor o recebe pela
primeira vez e nunca muda; a meta fotografa a cada gravação. O Vendedor obtém a fotografia pela consulta nova
`core.hierarquia_do_usuario@1` (ADR 0012), sem ler tabela do Core. No pedido as colunas são retrato sem FK (outro schema).
A nota do ERP (`core.nota_erp`) ganha as mesmas colunas e **copia o trio do pedido** de origem (H3), pela consulta nova
`vendedor.fotografia_do_pedido@1` (opcional para o Core); sem pedido, fotografa o `usuario_id` da nota ao recebê-la.
**Os antigos** recebem, na migração, a hierarquia do dia da migração: é o mesmo agrupamento que os relatórios mostram hoje, então nada
muda para o usuário no dia do deploy, e a partir dele o passado fica fixo.

### D6a — Escopo pela hierarquia (H4 e H5)
- **RN-CORE-89** (leitura): administrativo (analista, assistente, admin) vê o tenant; gerente e supervisor veem a si e a equipe
  abaixo, direta e indireta, pela árvore de superiores (inativos incluídos); vendedor e promotor, a si. Vale para clientes, pedidos,
  notas e metas. O escopo é pela hierarquia atual; os relatórios agrupam pela fotografia. Revê só a fonte da RN-CORE-04.
- **RN-CORE-90** (carteira): além de `carteira.editar`, administrativo mexe em qualquer carteira; gerente, só entre usuários da
  equipe dele; supervisor, só entre vendedores e promotores da equipe dele (nem a própria, nem a de outro supervisor); fora = 422
  `CARTEIRA_FORA_DA_EQUIPE`, a operação inteira.

### D7 — Contratos
- HTTP do Core: acréscimos opcionais (`superior_id`, `acessa_sistema`, `gerente_nome`, `subordinados`) e rotas novas
  (`usuarios/:id/acesso`, `usuarios/superiores-possiveis`, `carteira/movimentos`, `carteira/movimentos/previa`, `empresa/cadastro`).
  `supervisor_id`/`gerente_id` no corpo de criar e editar usuário ficam aceitos só na v1.0.46 (aba aberta durante o deploy).
- Eventos novos `core.carteira.transferida@1` e `core.usuario.hierarquia_alterada@1`, **sem consumidor na v1.0.46** (fato de negócio
  publicado na transação, como `core.tarefa.cancelada@1`). `core.meta.definida@1` ganha `supervisor_id` e `gerente_id` opcionais
  (compatível). Sem evento de "acesso alterado" (ninguém precisa reagir).
- **Aviso aos aparelhos** (revisão final, 30/11): não há push nem notificação novos. O aparelho fica sabendo pelo sync de sempre: a
  carteira transferida chega como vínculo encerrado (`deleted_at`) e vínculo novo na entidade `carteira`, e a troca de superior ou de
  gerente herdado anda o `updated_at` da `core.v_usuario_hierarquia`; os dois aparecem no próximo `GET /v1/sync/novidades`
  (RN-CORE-23), como qualquer mudança de carteira feita hoje pelo BKO. Um aviso visível ("Sua carteira mudou") seria texto de tela
  novo, fora do que o dono do produto decidiu; se ele pedir, o consumidor dos dois eventos é o lugar.
- Sync: entidade nova de pull **`usuario_hierarquia`** (`{ id, updated_at, deleted_at, external_id, superior_id, gerente_id }`, escopo
  `usuarios`, lida da view), e não colunas novas em `usuario`: o `UsuarioSyncSchema` é estrito e o APK v1.0.45 recusaria a linha.
  O APK anterior não pede a entidade nova. `carteira` não muda; pedido, meta e movimentos ficam fora do aparelho. O APK v1.0.45
  continua funcionando; não há atualização obrigatória por causa disto.
- Hub: `VendedorPayload` ganha `supervisor_external_id` e `gerente_external_id` opcionais, no mesmo
  `integracao.vendedor.atualizado@1` (acréscimo compatível, sem nova versão; ausente = não altera). A regra é do Core (consumidor
  do evento); o que ele não grava (`hierarquia_incompleta`, `gerente_divergente`, código desconhecido) vai ao log por linha, só com o
  código do ERP. Gerente sozinho grava o gerente como superior do vendedor sem supervisor (Q1), sem aviso.
- Consultas novas (ADR 0012): `core.hierarquia_do_usuario@1` (Vendedor, obrigatória) e `vendedor.fotografia_do_pedido@1` (Core,
  opcional).

### D8 — Menu: Empresa, Parâmetros, Acesso; o `/config` só para o time Macuxi
(Passou a uma sessão irmã pela decisão V4 de 30/11 ~16h15; fica aqui como referência, sem mudança.)
O admin do cliente passa a fazer no BKO o que fazia no portal: Empresa › Dados cadastrais, Licenças e Integração [API | Conector].
Parâmetros por assunto ganha Carteira; Acesso reúne Usuários, Aparelhos e Auditoria; a tela Carteira ("Equipe e carteira") sai.
As páginas Empresa exigem `acesso.portal` (as mesmas pessoas que hoje abrem o portal), então permissões e licença não mudam. O
`/config` continua, só para o time Macuxi, como a área Plataforma (empresas, diagnósticos, frases), com a sessão do portal de hoje. A
sessão de admin do cliente no `/config` é levada ao destino equivalente no BKO. O mapa completo está no desenho §8.

## Alternativas consideradas

1. **Manter a equipe como fonte e só mostrar o superior derivado** (sem coluna nova). Menos migração, mas a ambiguidade continua, o
   "Superior imediato" da tela não teria onde ser gravado para o administrativo e para o gerente acima de gerente, e o Hub não teria
   como apontar o supervisor sem criar equipe. Recusada.
2. **`superior_id` como fonte e trocar todos os leitores de `core.equipe` agora.** Uma informação num lugar só, mas mexe em ~50
   arquivos de seis módulos, no escopo da plataforma e no APK, junto com a v1.0.44 em voo. Risco alto para o que se ganha. Fica para
   depois (D3).
3. **Projeção na API em vez de gatilho.** Cada gravador do Core teria de lembrar de recalcular (BKO, CSV, carga do ERP, vínculo do
   ERP); um esquecimento quebra o escopo em silêncio. O gatilho dá a garantia num lugar só e é testável no `*.db.test.ts`. Escolhido o
   gatilho.
4. **Histórico da carteira na própria `core.carteira`** (`inicio`/`fim` sem `deleted_at`). Quebraria todos os leitores que filtram
   `deleted_at is null` e o sync, e não guarda autor nem operação. Recusada.
5. **Gatilho para gravar o movimento da carteira.** Precisaria levar autor e operação ao banco por variável de sessão, mecanismo que
   o projeto não usa (só `app.tenant_id`). Recusada; a API grava por uma função única.
6. **Fotografia a partir da hora do aparelho** (pedido offline). Exigiria guardar o histórico do superior de cada usuário. A diferença
   é de horas a poucos dias e só em quem trocou de supervisor nesse intervalo. Recusada (premissa P2 do desenho).
7. **Deixar nula a fotografia dos antigos.** Todo relatório teria de tratar "sem fotografia" com a hierarquia atual como reserva, que é
   o mesmo número de hoje. Recusada por simplicidade (D6).
8. **Evento `core.usuario.acesso_alterado@1`.** Sem consumidor. Recusado.
9. **Juntar as sessões do portal e do BKO** para o time Macuxi ver a Plataforma dentro do BKO. Mudança de autenticação (ADR 0029/0031)
   fora do que foi decidido. Fica como está (D8).

## Consequências

- Migração 0115: `superior_id` e `acessa_sistema` em `core.usuario`, projeção por gatilho, view compatível, `core.carteira_movimento`,
  fotografia na meta, `licencas_em_uso` e último admin com `acessa_sistema`. 0116: fotografia no pedido e na nota e as funções da Empresa no BKO
  para o `macuxi_app`. A volta mantém `core.equipe` coerente, então o modelo da 0069 volta a funcionar; o histórico novo da carteira se
  perde na volta.
- Clientes com vendedores criados pela carga do ERP passam a ver menos licenças em uso no dia do deploy (o que corrige a conta).
- `HIERARQUIA_DO_CARGO` (SDK) dá lugar a `SUPERIOR_DO_CARGO`; o antigo fica `@deprecated` por uma versão.
- A gravação direta de `equipe_id` e de `core.equipe.responsavel_id/equipe_pai_id` deixa de ter efeito (o gatilho recalcula). O código
  do Core que gravava equipes (`hierarquia-cadastro.ts`, `vinculo-erp.ts`) passa a gravar `superior_id`.
- O Vendedor depende da consulta `core.hierarquia_do_usuario@1` para gravar o pedido novo; sem a resposta (Core fora), o pedido grava
  sem fotografia, nunca falha.
- O admin do cliente não usa mais o `/config`; quem tiver o endereço salvo é levado ao BKO.
- Dado legado inconsistente (equipe com responsável administrativo, chefe de duas equipes) aparece no diagnóstico da 0115 e fica para o
  tenant, caso a caso; a migração não para por isso.
- Perguntas abertas ao dono do produto: desenho §11 (Q1 a Q7).
