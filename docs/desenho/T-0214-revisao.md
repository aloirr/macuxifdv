# T-0214 — Hierarquia por superior, acesso ao sistema e carteira com histórico: revisão final do engenheiro-software (backend)

> 2026-11-30 (Manaus) · engenheiro-software · uma rodada · contra o [desenho](T-0214.md) e a
> [ADR 0081](../decisoes/0081-hierarquia-por-superior-imediato-e-acesso-ao-sistema.md) (`nuvem/T-0214-engenheiro-software-desenho`
> @ a7fa5265) e o CLAUDE.md (regras 1 a 8). Legenda: 🔴 bloqueia · 🟡 corrigir (lote do fim) · 🟢 ok ou sugestão.
> Registro em `docs/desenho/` (caminho do engenheiro-software; `docs/revisoes/` é do gerente-projetos).

## Branches revisados

| Branch | SHA | Dono | Resultado |
|---|---|---|---|
| `nuvem/T-0214-banco-dados-migracoes` | 0591f7b8 | banco-dados | sem 🔴 · 2 🟡 |
| `nuvem/T-0214-modulo-core-api` | 61089641 | modulo-core | **2 🔴** (R1, R2 parte Core) · 6 🟡 |
| `nuvem/T-0214-modulo-vendedor-fotografia` | 8f043f5a | modulo-vendedor | sem 🔴 · 1 🟡 |
| `nuvem/T-0214-modulo-integracao-hub-hierarquia` | 0e6f5b9d | modulo-integracao | **1 🔴** (R2 parte Hub) |

Revisão por leitura do diff contra `origin/main` (b9e3e60c). Lint, typecheck e testes ficam com os donos (dizem na entrega); nada
foi rodado nesta rodada.

## 🔴 Bloqueia

**R1 — RN-CORE-90 não é conferida no `PUT /carteira` e no `DELETE /carteira/:id`** · modulo-core ·
`modules/core/api/clientes.ts:215` e `:252`.
O desenho (RN-CORE-90, §4; §6 "Escopo") manda que as rotas de carteira que gravam — `PUT`/`DELETE carteira`, `POST
carteira/movimentos` e a prévia — respeitem a RN-CORE-90. Só as duas rotas novas conferem (`validarOperacao` em
`carteira-movimentos.ts`). As duas antigas só checam `carteira.editar`, então um supervisor ou gerente com essa permissão vincula ou
desvincula cliente de vendedor de outra equipe e passa por cima da regra nova.
Correção: antes de gravar, `lerPessoas` + `solicitanteDe(ctx.usuario, pessoas)` e o mesmo `validarOperacao` do domain, com o
vínculo como `acrescentar` (PUT, `para_usuario_id` = `c.usuario_id`) ou `retirar` (DELETE, `de_usuario_id` = o dono do vínculo),
um cliente só, e o recorte `clientesNoEscopo` de `ctx.carteira()`. Fora = 422 `RN-CORE-90` / `CARTEIRA_FORA_DA_EQUIPE`, sem
gravar. Teste com S1 tentando PUT e DELETE num vendedor de S2, e admin passando.

**R2 — "Gerente sozinho" do Hub contrário à Q1** · modulo-core e modulo-integracao.
- Core, `modules/core/domain/hierarquia-erp.ts:28` e `:52-53` (e o teste `hierarquia-erp.test.ts:39-40`): o gerente que chega
  sem supervisor (nem no payload, nem gravado) **não** é gravado e gera `hierarquia_incompleta`. O desenho §5.5 e a ADR 0081 D7
  (Q1, aplicada na revisão 2) dizem o contrário: o gerente vira o superior imediato do vendedor, **sem aviso**, e
  `hierarquia_incompleta` fica só para `supervisor_external_id: null` em vendedor com acesso.
  Correção: no ramo do gerente, sem supervisor (informado ou atual) e com o vendedor sem superior, `superior_do_vendedor = g.id`
  quando `g` é de cargo gerente e `errosDoSuperior` vem vazio; inverter o teste citando RN-CORE-83 e a Q1.
- Hub (texto que o integrador lê): `docs/modulos/integracao/hub-api.md:531` diz "gerente sem supervisor = `hierarquia_incompleta`"
  e "todos aviso por linha"; `modules/integracao/api/openapi/guia-pdf-textos.ts` diz "aviso na linha" e "`gerente_external_id`
  nulo: limpa" (o Core não limpa o gerente; `null` = não altera). Nenhum desses avisos chega à linha do lote: quem decide é o
  consumidor do Core, depois do lote, e ele grava só no log. Os códigos `hierarquia_incompleta` e `gerente_divergente` em
  `CODIGOS_AVISO_LINHA` (`modules/integracao/contracts/lote.ts:169`, OpenAPI `openapi-hub-v1.json:2964`) ficam sem emissor.
  Correção: texto conforme a ADR 0081 D7 (revisão 3): Q1 com o gerente sozinho gravado; o que o Core não grava vai ao log do FDV;
  tirar os dois códigos da lista e da OpenAPI; regerar o guia PDF e o `.sha256`.

## 🟡 Corrigir no lote do fim

1. **modulo-core** `modules/core/domain/carteira-movimento.ts:107` e `api/carteira-movimentos.ts:117`: com `clientes: { todos: true }`
   não há teto; um vendedor com mais de 5.000 clientes faz o `core.carteira.transferida@1` falhar no Zod (`cliente_ids.max(5000)`)
   e a rota dá 500. Recusar com 422 `OPERACAO_GRANDE_DEMAIS` depois do plano (RN-CORE-86).
2. **modulo-core** `api/carteira-movimentos.ts:114`: um `carteiraDoEvento` e um `publicar` por cliente, até 5.000 × 2 consultas na
   mesma transação. Ler a carteira dos clientes afetados numa consulta só.
3. **modulo-core** `api/usuario-acesso.ts:97` (`PUT usuarios/:id/acesso`): não passa pela RN-CORE-35 (quem edita quem, o
   `conferirAlteracao` do `PUT usuarios/:id`); o `23514 tenant_ultimo_admin` do gatilho (tenant `concessao`) não é traduzido
   (vira 500); e `:84` conta os outros admins pela coluna legada `perfil = 'admin'`, que não vale no tenant `concessao`.
4. **modulo-core** `api/hierarquia-superior.ts:62-63` (consulta), `api/metas.ts` (`gravarMeta`) e `api/consumidores-erp-nota.ts`
   (reserva): a fotografia de **um** usuário lê **todos** os usuários do tenant pela view, que sobe a cadeia de cada linha; isso
   roda a cada pedido recebido. Ler só a cadeia do usuário (`core.cadeia_de_superiores`, já com EXECUTE do `macuxi_app`) e aplicar o
   domain.
5. **modulo-core** `contracts/carteira-movimento.ts:87`: o comentário diz "Consumidor: o próprio Core (aviso…)"; pela ADR 0081 D7
   (revisão 3) o evento fica sem consumidor na v1.0.46.
6. **modulo-core** `api/hierarquia-cadastro.ts:36`, `:47` e `:88`: `hierarquiaAtual`, `conferirHierarquia` e `posicionarNaEquipe`
   não têm mais chamador de produção (código morto depois da troca para `superior_id`); remover com os testes deles.
7. **modulo-vendedor** `modules/vendedor/api/hierarquia-pedido.ts:12`: o `try/catch` engole qualquer erro, mas a consulta roda na
   transação do pedido sem savepoint; um erro de SQL lá dentro aborta a transação (25P02) e o pedido falha mesmo assim, em vez de
   gravar sem fotografia. Pegar só `ConsultaIndisponivel` (como `fotografiaDaNota` do Core faz) e deixar o resto subir.
8. **banco-dados** `db/migrations/0115_…down.sql:232`: a volta apaga `acessa_sistema`, então quem teve o acesso tirado e tem senha
   volta a entrar, e o superior do administrativo (sem equipe na projeção) se perde. Escrever as duas perdas no cabeçalho do down
   e na ADR "Consequências" (o "sem perda" vale só para a árvore de equipes).
9. **banco-dados** `db/migrations/0116_…up.sql:50-56` (pedido) e o backfill da nota: `core.fotografia_da_hierarquia` é chamada por
   pedido, com a cadeia recursiva em cada linha, dentro da transação da migração. Calcular uma vez por `(tenant_id, vendedor_id)`
   distinto (CTE) e juntar.
10. **gerente-projetos** (merge): os branches se misturam — o `modulo-core-api` traz commits do banco-dados e do modulo-vendedor
    (d34f820, 0591f7b, ffa6a72, 9066183) e o `modulo-vendedor-fotografia` traz o b2dd444 do modulo-core. Pela regra "um dono por
    branch", o lote sai num `alexandre/*` conjunto (exceção de vários donos). Na junção, o `hierarquia-pedido.ts` que vale é o do
    8f043f5 (`@macuxi/core/contracts`); a cópia do `modulo-core-api` ainda importa `../../core/contracts/hierarquia-superior`
    (fura a fronteira). O kit (`modules/integracao/kit-thathyany/`) mudou: confirmar se cai na regra do PR conjunto do kit
    (R-20261115-171000).

## 🟢 Conferido ou sugestão

1. **`to_char` em `usuario-acesso.ts:31` — correção aprovada.** `plataforma.licencas_do_tenant()` já devolve `teste_ate text` no
   formato `YYYY-MM-DD` (0086, linhas 259 e 277); `to_char(text, …)` não existe no Postgres (42883). Ler a coluna direto está certo.
2. **Fronteiras:** o Vendedor importa só `@macuxi/core/contracts` (pacote) e lê só `vendedor.pedido`; o Core usa um espelho mínimo
   da consulta opcional `vendedor.fotografia_do_pedido@1` (ADR 0019, sem ciclo); nenhum módulo lê tabela de outro schema. A única
   leitura cruzada (backfill da 0116) é DDL do banco-dados.
3. **RLS e `tenant_id`:** `core.carteira_movimento` com as 6 colunas padrão, RLS forçado (`isolamento_tenant`, `manutencao`,
   `leitura`), só `select`/`insert` ao `macuxi_app` e chave única que faz o reenvio inofensivo. As funções DEFINER têm `search_path`
   fixo com `pg_temp` por último e só tocam o tenant da linha (projeção e tradução) ou o `tenant_atual()` (Empresa, 42501 sem
   contexto); EXECUTE só do `macuxi_app` onde deve, e a 0115 confere isso no fim. As colunas novas de pedido e nota são retrato,
   sem FK para outro schema no pedido.
4. **Contratos:** tudo aditivo — `core.meta.definida@1` (+2 opcionais), HTTP do Core, Hub v1 (`nullish`), entidade de sync nova
   `usuario_hierarquia` no lugar de colunas no `usuario` estrito (o APK v1.0.45 não pede a entidade nova). Registro em
   `.coord/contratos/eventos.md` e `modulos.md` (seção T-0214). A ADR e o desenho foram acertados para a entidade nova.
5. **SQL cru × Drizzle:** o padrão do Core e do Vendedor é SQL parametrizado em `db.query`; o Drizzle é espelho
   (`modules/*/db/nuvem.ts`, atualizados). Nada a trocar. A interpolação do `limite` (número do Zod) e do formato `ISO`
   (constante) é segura.
6. **Idempotência:** operação de carteira por `id` com `pg_advisory_xact_lock` e o resultado da primeira vez; PUT/DELETE e carga do
   ERP idempotentes pelo estado; movimentos com chave única. Sugestão: guardar o resultado na própria operação em vez de lê-lo de
   `plataforma.auditoria` (`carteira-movimentos.ts:103`), para a idempotência não depender do formato da auditoria.
7. **RN-CORE-88 em dois lugares:** a regra está no domain (`fotografiaDaHierarquia`) e em SQL (`core.fotografia_da_hierarquia`, só
   para os backfills). Se a 🟡 4 usar o domain sobre a cadeia, o EXECUTE do `macuxi_app` na função SQL pode sair.

## Decisão: "avisar os aparelhos afetados" (ADR 0081 D7)

**Sai da ADR.** Não há push nem notificação novos: o aparelho fica sabendo pelo sync de sempre. A carteira transferida chega como
vínculo encerrado e vínculo novo na entidade `carteira`, e a troca de superior ou de gerente herdado anda o `updated_at` da view
(entidade `usuario_hierarquia`); os dois aparecem no próximo `GET /v1/sync/novidades` (RN-CORE-23), como qualquer mudança de
carteira feita hoje pelo BKO. Um aviso visível ("Sua carteira mudou") seria texto de tela novo, fora do que o dono do produto
decidiu. Os dois eventos ficam publicados, sem consumidor na v1.0.46 (como `core.tarefa.cancelada@1`). ADR 0081 D7 e desenho
§5.3, §5.4, §5.5 e §7 acertados neste commit.

## Recados

O repositório de recados respondeu 403 nesta sessão. Os pedidos aos donos (R1 e R2 ao modulo-core; R2 ao modulo-integracao; as 🟡
a cada dono) ficam com o gerente-projetos, que leva este parecer a eles.
