# Gestor — regras de cálculo (domain)

> Rotas `/v1/gestor`, telas do app Gestão e páginas do BKO (T-0055): `api-e-telas.md`.

Implementação: `modules/gestor/domain/` (funções puras, sem I/O; rodam no app offline, na web e na API). Cada arquivo tem um `*.test.ts` com os casos abaixo (`it('RN-...: ...')`). Contratos Zod (painel, ranking, alerta, fila de aprovação, pedido em nome e os espelhos dos eventos consumidos): `modules/gestor/contracts/`. Tarefa: T-0014 (domínio, contratos e manifesto; sem banco e sem telas) e os ajustes da T-0014 com as **decisões do Alexandre** (R-20261031-165536-alexandre e correções R-20261031-184654), registradas no doc 03 como **RN-GES-01 a 08** (texto literal ao final deste arquivo; ajustes v2: prazo em dias úteis, alerta só ao passar do limite, feriados). T-0046: eventos `promotor.*@1` validados com o contrato oficial do Promotor (desfecho e tarefas por execução); `core.visita.checkout@1` oficial (`fechada_por`, RN-CORE-11) e carteira pendente com aviso no `core.cliente.atualizado@1`. Requisitos: RF-GES-01 a 10 (`docs/produto/02`); regras: `docs/produto/03` (RN-CORE-04/20/21/22, RN-VEN-03/10/30/31/32/35, RN-CORE-14, RN-PRO-01/02/03/04/05/06/07/11) e RN-GES-01..08 (abaixo).

Convenções: dinheiro em centavos inteiros, divisão meio para cima (RN-VEN-02); percentuais com 2 casas, meio para cima (`4.5` = 4,5%); instantes em UTC (ISO com `Z`); **"dia" = data civil no fuso do tenant** (`America/Manaus` por padrão, `localDate` de `@macuxi/comum`, ADR 0002) — só a exibição e o agrupamento por dia usam o fuso, o armazenado é UTC; "sem dado" devolve `null`, nunca divide por zero. **`null` num indicador significa "sem dado" ou "módulo opcional desativado"**: o painel continua válido (RN-CORE-03).

## Parâmetros do tenant
### Gerais (`parametros.ts`, `resolverParametros(parcial)`)
| Parâmetro | Padrão | Onde entra | Origem |
|---|---|---|---|
| `fuso` | `America/Manaus` | todo "dia" | doc 03 (tabela de parâmetros) |
| `base_apuracao` | `aprovado` (ou `faturado`) | nenhuma desde a T-0210 (chave mantida no seed e no BKO; a base vem do tipo da meta de venda) | RN-CORE-21; doc 03 |
| `feriados` | `[]` (datas civis) | dias úteis da meta e do ritmo (RN-CORE-22); **somados aos feriados nacionais** nos dias úteis do prazo da aprovação (RN-GES-03) | RN-CORE-22; RN-GES-03; `@macuxi/comum` |
| `permanencia_min_min` | 10 | visitas do promotor, trade, alerta `visita_curta` | RN-PRO-07 (mesmo parâmetro do Promotor) |
| `peso_parcial_conformidade` | 0 (0 a 1) | conformidade de gôndola do trade | RN-PRO-11 (mesmo parâmetro do Promotor) |
| `prazo_aprovacao_dias_uteis` | 1 (**dias úteis**, inteiro ≥ 1) | prazo da fila de aprovação **e** do alerta de aprovação parada | RN-GES-03 (substitui `aprovacao_prazo_horas`, removido) |
| `aprovacao_aviso_horas` | 4 (horas **úteis restantes** até o prazo; ≥ 0 e **< `prazo_aprovacao_dias_uteis` × jornada do dia**; jornada padrão 10 h) | "vencendo" na fila | premissa T-0014 (revista nos ajustes v2) |
| `horario_comercial` | `{ dias_semana: [1,2,3,4,5], inicio: '08:00', fim: '18:00' }` (1 = segunda … 7 = domingo; `fim` > `inicio`; `24:00` vale) | dias úteis, expediente e horas úteis do prazo da aprovação | RN-GES-03 |
| `pct_tolerancia_frequencia` | 50 (%, ≥ 0) | limite do alerta `cliente_sem_visita` | decisão 1 (RN-GES-01) |
| `dias_sem_visita_padrao` | 30 (dias inteiros, ≥ 0) | limite para cliente sem frequência | decisão 1 (RN-GES-01) |
| `dias_carencia_cliente_novo` | 15 (dias inteiros, ≥ 0) | cliente nunca visitado | decisão 2 (RN-GES-02) |

**Aviso "vencendo" (ajustes v2):** o prazo agora é em dias, mas o aviso continua em **horas úteis restantes** (é a unidade que o gestor sente: "faltam 3 h do expediente"). Como 1 dia útil tem só a jornada do horário comercial (padrão 10 h), o aviso tem de ser **menor que `prazo_aprovacao_dias_uteis` × jornada** (a refine do schema compara com o prazo em dias; com 08:00–18:00 e 1 dia, aviso < 10 h). Quem reduz a jornada (ex.: 08:00–12:00) precisa reduzir o aviso junto, senão `resolverParametros` recusa com mensagem em português que cita `aprovacao_aviso_horas`.

Valores negativos (ou fracionários nos campos de dias) são recusados por `resolverParametros` com mensagem em português que cita o parâmetro.

### Regras de alerta (`alertas.ts`, `resolverRegras(ajustes)`; uma por tipo, cada uma liga/desliga e ajusta)
| Tipo | `limiar` | `janela_dias` | `amostra_min` | Severidade | Módulo de origem |
|---|---|---|---|---|---|
| `cliente_sem_visita` | — (vem do cliente e dos parâmetros, RN-GES-01/02; a regra só liga/desliga e recusa `limiar`) | — | — | atenção | Core |
| `ritmo_abaixo_meta` | 80 (% do ritmo esperado) | — | 3 (dias úteis decorridos) | atenção | Vendedor |
| `pedido_aguardando_aprovacao` | — (vem de `prazo_aprovacao_dias_uteis`, RN-GES-03; a regra só liga/desliga e recusa `limiar`) | — | — | crítica | Vendedor |
| `ruptura_recorrente` | 3 (visitas da loja com ruptura) | 14 | — | atenção | Promotor |
| `visita_curta` | — (usa `permanencia_min_min`) | 3 | — | info | Promotor |
| `fotos_sem_gps` | 20 (% máximo) | 7 | 10 (fotos) | atenção | Promotor |

Padrões **confirmados pelo Alexandre** (decisão 1): ritmo mínimo 80%, aprovação pendente além do prazo da RN-GES-03 (1 dia útil), 3 rupturas em 14 dias, 20% de fotos sem GPS. A amostra de 10 fotos em 7 dias e a janela de 3 dias da visita curta seguem como premissa da T-0014.

**Limiar da regra de aprovação parada (ajustes v2):** o limiar em horas (24) foi **removido**: o alerta é derivado do parâmetro `prazo_aprovacao_dias_uteis`, como já acontece com `cliente_sem_visita`. `resolverRegras` recusa `limiar` nessa regra (mensagem cita o parâmetro); `REGRAS_PADRAO.pedido_aguardando_aprovacao.limiar` é `null`. No `CondicaoAlerta`, `valor` = horas úteis de espera desde a solicitação e `limiar` = horas úteis do prazo (derivadas, para a tela mostrar "10,02 de 10 h"); a regra dispara quando a fila marca o item como `vencido` (mesma função, `situacaoDoPrazo`).

## 1. Projeção dos eventos — `projecao.ts`, `apuracao.ts`
O read-model é alimentado só por eventos (nunca por tabela de outro módulo). O estado (`EstadoProjecao`) guarda **dados brutos**; todos os indicadores são **derivados na consulta**.
- **Idempotência por evento**: `evento_id` já aplicado volta `duplicado` e o estado não muda. **Por chave de negócio**: o mesmo `pedido_id`/`visita_id`/`resposta_id`… com `evento_id` novo não conta duas vezes (vence o carimbo `(ocorrido_em, evento_id)` maior).
- **Fora de ordem**: o histórico de status do pedido é um **conjunto** por `evento_id` e a situação é derivada dele (ordenado por instante e, no empate, `evento_id`); check-in e checkout casam por `visita_id` em qualquer ordem. Teste: sequência original, invertida e embaralhada dão o mesmo estado.
- Payload inválido → `invalido` com o motivo em português, estado intacto; evento de outro nome/versão → `ignorado`.
- O dia e a base de apuração não são fixados na gravação (só UTC): mudar fuso/base não exige replay.

**Base das vendas pelo tipo da meta (T-0210, RN-CORE-20/21)**
- A base de cada pessoa vem do **tipo da meta de venda dela no mês** (`core.meta.definida@1`, campo `tipo`; sem meta ou sem tipo = `pedido`), não do parâmetro `base_apuracao`: meta `pedido` = pedidos aprovados pela data de emissão; meta `faturamento` = Σ das notas pela data do faturamento, líquido de cancelamento e devolução (o parcial soma só a nota recebida), lidas da consulta `vendedor.pedidos_da_meta@1` (mês corrente e 2 anteriores; Vendedor inativo = sem notas).
- **Positivados** contam sempre por pedido aprovado emitido no período, qualquer que seja o tipo da meta.
- O Ranking mostra o rótulo da base só em Vendas e Ticket médio; lista que mistura tipos mostra "base: pela meta de cada pessoa" (`misto`).

**Apuração do pedido (RN-CORE-21, RN-VEN-30/31/32/35)** (a base `aprovado`/`faturado` abaixo é a do tipo da meta)
- Conta na base `aprovado` se o status atual ∈ {aprovado, integrado_erp, faturado_parcial, faturado_total}; na base `faturado`, se ∈ {faturado_parcial, faturado_total}. A data de apuração é o instante em que entrou no **trecho contínuo final** desses status (editar um aprovado o devolve à revalidação e a data passa a ser a da nova aprovação).
- **Líquido de cancelamentos**: pedido cancelado (ou rejeitado) deixa de contar, mesmo depois de aprovado. Orçamento (RN-VEN-32) nunca conta. Pedido sem o evento `criado` (status chegou antes) não conta até o `criado` chegar.
- **Pedido em nome** conta para o `vendedor_id` (RN-CORE-21, RN-VEN-35), nunca para o `autor_id` (gestor).
- Exemplo: criado 29/10, aprovado 30/10 15:00Z → conta em 30/10 (base aprovado); faturado_total em 02/11 → conta em 02/11 (base faturado).

## 2. Painel do dia por usuário de campo — `painel.ts` (`montarPainelDia`), RF-GES-01/02/10
Uma linha por (usuário, dia civil): `status_dia`, `visitas`, `vendas`, `mes`, `trade`, `pesquisa`, `treinamento`.
- **Status do dia (RF-GES-01)**: `em_visita` = há check-in aberto no dia; `em_rota` = já visitou e nada aberto; `sem_checkin` = nenhuma visita no dia.
- **Visitas (RN-CORE-20, RN-GES-05)**: `planejadas` = clientes distintos da rota do dia; `realizadas` = clientes **distintos** com check-in no dia (dia do check-in no fuso do tenant), da rota ou não; `planejadas_realizadas` = clientes **da rota** com check-in no dia da rota; `cobertura_pct` = planejadas_realizadas ÷ planejadas × 100, **no máximo 100** (`null` sem rota); `visitas_extras` = clientes visitados fora da rota do dia (num dia sem rota dentro de um período que tem rota, todo visitado é extra; `null` quando não há rota no período). Exemplos: rota de 4, check-ins em A (duas vezes) e B → realizadas 2, cobertura 50%, extras 0; rota de 10, visitas nos 10 + 2 fora → cobertura **100%** e **2 extras**; 8 da rota + 4 fora → 80% e 4 extras.
- **Tempo em cliente**: soma dos minutos das visitas **encerradas normalmente**; `tempo_medio_min` = total ÷ nº dessas visitas. Visita **fechada pelo servidor** (RN-CORE-11, `fechada_por: 'auto'` do `core.visita.checkout@1`) conta como visita mas **não entra no tempo** (não há duração confiável). O tempo de cada visita é o `permanencia_s` do Core ÷ 60 (no promotor, a `permanencia_min` da visita de loja). **Precedência (T-0046)**: o checkout do `usuario` substitui o `auto` e nunca o contrário, em qualquer ordem de chegada e mesmo com `ocorrido_em` anterior (sync atrasado); entre dois do mesmo tipo vence o carimbo maior. Exemplo: 20 min + 10 min → total 30, médio 15.
- **Conversão (RF-GES-02)**: visitas com pedido ativo (não cancelado/rejeitado, tipo pedido) ÷ visitas realizadas × 100; só vendedor com Vendedor ativo.
- **Vendido × faturado (RN-GES-06)**, seção `faturamento` do dia e `mes.faturamento` (mês até o dia), `faturamentoDoPeriodo`:
  - `vendido_cents` = Σ `total_cents` dos pedidos **criados** no período (dia da criação no fuso do tenant), tipo pedido (orçamento não entra, RN-VEN-32), sem cancelados nem rejeitados;
  - `faturado_cents` = quanto o ERP já faturou **desses pedidos** (`faturadoDoPedido`): faturamento total (`vendedor.pedido.faturado@1` com `parcial: false` ou status `faturado_total`) = total do pedido; parcial = Σ por item de min(quantidade faturada acumulada, pedida) ÷ pedida × total da linha, centavos meio para cima. Pedido sem `itens` no `criado` (campo PEDIDO ao Vendedor) fica com parcial **0 até o total**;
  - `a_faturar_cents` = vendido − faturado (o contrato recusa linha incoerente). É um número da "safra" de pedidos do período, então nunca fica negativo;
  - `vendas_cents` (abaixo) continua na **base de apuração** do tenant (RN-CORE-21) e é o que alimenta meta, ranking e ritmo.
  - Exemplo: pedido de R$ 100,00 (item 1: 10 un. = R$ 60,00; item 2: 4 un. = R$ 40,00); o ERP fatura 5 un. do item 1 → vendido 10.000, faturado **3.000**, a faturar 7.000; depois 1 un. do item 2 → faturado 4.000; faturamento total → 10.000 e a faturar 0. Item de 3 un. = R$ 10,00 com 1 un. faturada → 333.
- **Vendas do dia**: `vendas_cents` = Σ total dos pedidos apurados no dia; `pedidos`; `clientes_positivados` = clientes distintos (RN-CORE-20); `ticket_medio_cents` = vendas ÷ pedidos (meio para cima); `desconto_medio_pct` = (1 − Σ total final ÷ Σ total pela tabela) × 100, **ponderado** (RN-VEN-03), só com pedidos que trazem o total de tabela. Exemplo: 10.000 (tabela 10.000) + 9.000 (tabela 10.000) → vendas 19.000, ticket 9.500, desconto 5%.
- **Mês e meta (RN-CORE-21/22)**, `calcularMeta` / `painelDoMes`, mês acumulado até o dia consultado:
  - atingimento = realizado ÷ meta × 100; falta = max(0, meta − realizado);
  - **necessidade por dia útil = falta ÷ dias úteis restantes** (hoje conta se for útil; calendário de `@macuxi/comum` + `feriados` do tenant), centavos meio para cima; `0` com meta batida; `null` sem meta ou sem dia útil restante;
  - **ritmo (%)** = realizado até ontem ÷ (meta × dias úteis decorridos ÷ dias úteis do mês) × 100.
  - Exemplo (outubro/2026, 22 dias úteis; em 20/10: 13 decorridos, 9 restantes): meta R$ 22.000,00, realizado R$ 10.000,00 (R$ 9.000,00 até ontem) → atingimento 45,45%; falta R$ 12.000,00; necessidade **R$ 1.333,33**/dia útil; ritmo 900.000 ÷ (2.200.000 × 13/22 = 1.300.000) = **69,23%**. Com um feriado em 23/10: 8 restantes → R$ 1.500,00.
- **Trade do promotor (RF-GES-10)** — espelha as regras do Promotor sobre os eventos `promotor.*@1`:
  - **Desfecho da visita de loja (T-0046, RN-CORE-14)** — vocabulário do Promotor, mapeado em `ATENDIMENTO_POR_DESFECHO` (`contracts/eventos-consumidos.ts`; `atendida()` no domain):
    | Desfecho (`promotor.visita_loja.concluida@1`) | Leitura do Gestor | Efeito nos indicadores |
    |---|---|---|
    | `realizada` | atendida | entra em `lojas_visitadas`, coletas e `visitas.realizadas` se tiver a permanência mínima; abaixo dela é `curta` (RN-PRO-07) |
    | `loja_fechada` | sem atendimento | **não** é loja visitada, **não** é curta (nem alerta `visita_curta`), coletas dela não contam (nem na `ruptura_recorrente`); conta em `trade.visitas_sem_atendimento`; as fotos (fachada) entram no % sem GPS |
    | `acesso_negado` | sem atendimento | idem `loja_fechada` |
    O `Record` é total sobre o enum do Promotor: desfecho novo quebra o typecheck do Gestor (e no Promotor exige `@2` + ADR);
  - RN-PRO-07: só coletas de visitas **realizadas e encerradas com ≥ 10 min** entram nos indicadores; visita abaixo disso é "curta" (sinalizada ao gestor: `visitas.curtas`) e visita aberta/automática não conta como realizada do promotor;
  - RN-PRO-11: conformidade = (conformes + parciais × `peso_parcial_conformidade`) ÷ gôndolas × 100; parciais à parte. Ex.: conforme, conforme, parcial, não conforme → 50% (peso 0) ou 62,5% (peso 0,5);
  - RN-PRO-03: share médio = média simples dos shares medidos; meta média e atingimento usam só quem tem share **e** meta (atingimento = Σ share ÷ Σ meta). Ex.: (30, meta 40), (20, meta 20), (10, sem meta) → share médio 20; meta média 30; atingimento 83,33%;
  - RN-PRO-05: ruptura = itens em ruptura (gôndola + total) ÷ itens do mix registrados × 100; falha de reposição (ruptura na gôndola com produto no depósito) à parte. Ex.: 10 itens, 1 na gôndola, 2 totais → ruptura 30%, falha 10%;
  - RN-PRO-04: índice de preço médio = média dos índices informados (sem índice não entra);
  - RN-PRO-02: `fotos_sem_gps_pct` = fotos sem GPS ÷ fotos × 100 do período, de **todas** as visitas (inclusive curtas e sem atendimento); o Promotor sempre manda as contagens (T-0040), então `fotos_total`/`fotos_sem_gps` = `null` só sem visita de loja no período, e o % é `null` com 0 fotos. Ex.: 14 fotos, 3 sem GPS → 21,43%;
  - **tarefas de campanha (T-0046)**: o read-model grava cada `promotor.tarefa.concluida@1` pela **execução** (`execucao_id`, uma por loja/visita); `tarefa_id` é o agrupador da campanha (`execucoesDaTarefa(estado, tarefa_id, promotor?)`). `tarefas_concluidas` = execuções no dia; `tarefas_distintas` = campanhas distintas com execução no dia. Ex.: a mesma tarefa em 3 lojas + outra tarefa numa loja → 4 execuções, 2 tarefas. A mesma execução com `evento_id` novo não conta duas vezes; a ordem de chegada não muda o resultado. As tarefas não passam pelo filtro de permanência (como antes).
- **Pesquisa**: respostas do dia e as sinalizadas como suspeitas (RN-PES-04). **Treinamento**: lições, trilhas concluídas, XP ganho (já com o teto diário, RN-TRE-01) e medalhas.
- **Módulo opcional desativado**: `vendas`/`mes` = `null` sem Vendedor; `trade` = `null` sem Promotor; `pesquisa`/`treinamento` = `null` sem o módulo; `conversao_pedido_pct` = `null` sem Vendedor. **RN-PRO-01**: promotor nunca tem `vendas`/`mes`, mesmo com o Vendedor ativo; vendedor não tem `trade`. As visitas (Core) nunca somem.

## 3. Equipe e escopo — `equipe.ts`, RF-GES-01, RN-CORE-04
- **Árvore** gerente → supervisor → vendedor/promotor a partir de `superior_id` (cadastro do Core). Irmãos em ordem de nome (pt-BR, sem acento/caixa) e id. Superior que não existe no cadastro: o membro vira raiz. **Ciclo**: erro em português (dado corrompido não pode travar o painel).
- **Escopo por perfil** (`escopoDoUsuario`): supervisor → seus subordinados (diretos e indiretos, sem ele); gerente → as equipes abaixo (idem, incluindo supervisores); analista e admin → tenant **em modo leitura** (RN-GES-07: ação `painel_tenant.ver` no manifesto; não têm `fila_aprovacao.decidir` nem `alerta_equipe.dispensar`; configuram as regras com `alerta_regra.gerenciar`); vendedor, promotor e assistente → nenhum. Gestor que não consta no cadastro recebe escopo **vazio**, nunca o tenant. Toda consulta (painel, ranking, fila, alertas, pedido em nome) passa por `podeVer`/`filtrarPorEscopo`; a API revalida.
- **Resumo da equipe** (`resumirEquipe`): contagem por status do dia (quem não tem linha no dia = `sem_checkin`; inativo não conta), vendas e pedidos somados, meta somada **só de quem tem meta**, atingimento = Σ vendas do mês ÷ Σ meta (dos que têm meta), cobertura = Σ planejadas_realizadas ÷ Σ planejadas (máx. 100%, RN-GES-05), `visitas_extras` somadas à parte e `vendido`/`faturado`/`a_faturar` somados (RN-GES-06; `null` sem Vendedor). Sem nenhuma linha com vendas (Vendedor desativado) o total é `null`, não zero. `equipesAbaixo` = um resumo por subordinado direto que também lidera gente (cada supervisor de um gerente).

## 4. Ranking — `ranking.ts`, RF-GES-03
Indicadores: `vendas_cents`, `pedidos`, `positivados`, `ticket_medio_cents`, `atingimento_meta_pct` (**só no período mensal**; nos demais todos ficam sem dado), `cobertura_pct` (vendedor e promotor), `conformidade_pct` e `ruptura_pct` (promotor; **menor é melhor**). Períodos: `diario`; `semanal` = segunda a domingo da semana da data; `mensal` = mês civil — sempre no fuso do tenant. Participam os **ativos** do escopo de quem consulta (RN-CORE-04) com perfil do indicador; módulo do indicador desativado → ranking vazio, sem erro.

**Desempate (ordem total, posições 1, 2, 3… sem repetir):** 1) valor do indicador (maior melhor; `ruptura_pct`: menor melhor); 2) **maior venda no período** (centavos); 3) **mais pedidos** no período; 4) nome (pt-BR, sem diferenciar acento/caixa); 5) id. Quem não tem dado no período (valor `null`) vai ao fim, **sem posição**, ordenado por nome e id; valor 0 é dado. Exemplo (semana): Bruno 50.000 (2 pedidos) e Carla 50.000 (1 pedido) → Bruno antes.

## 5. Alertas — `alertas.ts`, RF-GES-07 (P1)
`avaliarAlertas` devolve as **condições** que valem agora (só regra ligada **e** módulo de origem ativo); `reconciliarAlertas` compara com os alertas gravados e devolve `abrir`, `atualizar`, `encerrar` (idempotente: aplicar e reconciliar de novo dá vazio).
| Tipo | Condição | Alvo / responsável |
|---|---|---|
| `cliente_sem_visita` | **RN-GES-01**: cliente ativo da carteira com dias desde o último check-in de **qualquer usuário** (dia no fuso do tenant) **acima** (>) do limite do cliente = ⌊frequência × (1 + `pct_tolerancia_frequencia` ÷ 100)⌋ — semanal (7) → 10, quinzenal (14) → 21, mensal (30) → 45; sem frequência → `dias_sem_visita_padrao` (30). **RN-GES-02**: nunca visitado só alerta quando os dias na carteira **passam** (>) de `dias_carencia_cliente_novo` (15) (valor `null`, limiar = carência). Sem carteira ou vendedor inativo: não alerta | cliente / vendedor da carteira |
| `ritmo_abaixo_meta` | ritmo (seção 2) < `limiar` (80%) e dias úteis decorridos ≥ `amostra_min` (3). Sem meta: não alerta | vendedor |
| `pedido_aguardando_aprovacao` | solicitação pendente **depois de passar do prazo** de `prazo_aprovacao_dias_uteis` (1 dia útil, RN-GES-03; exatamente no instante do prazo ainda não alerta; a pendência segue a seção 6) | pedido / vendedor do pedido |
| `ruptura_recorrente` | nº de **visitas distintas** da loja (≥ permanência mínima) com ≥ 1 item em ruptura nos últimos `janela_dias` (14) ≥ `limiar` (3) | loja (cliente) / promotor da última ruptura |
| `visita_curta` | visita de loja com permanência < `permanencia_min_min` (10, RN-PRO-07) nos últimos `janela_dias` (3) | visita de loja / promotor |
| `fotos_sem_gps` | nos últimos `janela_dias` (7): fotos ≥ `amostra_min` (10) e % sem GPS **acima** (>) de `limiar` (20) | promotor |
- **Deduplicação**: chave `<tipo>:<alvo_id>`; um alerta aberto por chave (condição repetida na entrada, ou alerta que já existe, não abre outro). Duplicados já gravados: fica o mais antigo, os outros encerram com motivo `duplicado`.
- **Atualização**: se o valor/mensagem/severidade mudou (31 → 35 dias), atualiza o aberto.
- Exemplos RN-GES-01/02 (hoje 30/10): cliente quinzenal visitado em 09/10 (21 dias) não alerta; em 08/10 (22 dias) alerta com valor 22 e limiar 21; sem frequência alerta a partir de 31 dias; cliente nunca visitado na carteira desde 16/10 (14 dias) e desde 15/10 (15 dias) não alerta, desde 14/10 (16 dias) alerta. Aprovação: pedido de sexta 06/11 17:00 (Manaus) não alerta até segunda 09/11 17:00 e alerta a partir de 17:01.
- **Entrada na carteira** (RN-GES-02): `na_carteira_desde` do `core.cliente.atualizado@1` (campo PEDIDO ao Core); sem ele, o primeiro evento do cliente com o vendedor atual (mínimo dos `ocorrido_em`, independe da ordem). Trocar de vendedor reinicia a carência.
- **Encerramento automático**: condição que deixou de valer → `condicao_normalizada`; regra desligada ou módulo desativado → `regra_inativa`.
- **Dispensado** pelo gestor: não reabre enquanto a condição persiste; se a condição some, encerra; se voltar, abre um alerta novo.
- Fora desta tarefa: "vendedor sem check-in até [10h]", "cliente da rota não visitado" e "desconto fora do padrão" (RF-GES-07) — dependem de rota planejada com horário e de evento de desconto; ficam para a próxima.

## 6. Fila de aprovação — `aprovacoes.ts`, RF-GES-04
- **A alçada é do Vendedor** (RN-VEN-10..13): o Gestor **não** recalcula quem aprova o quê. Consome `vendedor.pedido.aprovacao_solicitada@1` (que já traz `nivel`, `motivos`, `desconto_efetivo_pct`, `total_cents` e, opcionalmente, `credito` e `historico` do cliente) e a decisão é executada pelas rotas do Vendedor. O Gestor só: filtra por escopo e ordena por prazo.
- **Pendente** = a solicitação **mais recente** do pedido sem nenhuma transição decisória (aprovado, rejeitado, cancelado, integrado/faturado) a partir dela; vale com eventos fora de ordem. Editar um aprovado gera nova solicitação e o pedido volta à fila (RN-VEN-31).
- **Prazo (RN-GES-03)**: em **DIAS úteis** (`prazo_aprovacao_dias_uteis`, padrão 1), não em horas. `prazo_em` = **mesmo horário local** do N-ésimo dia útil depois do início da contagem (`somarDiasUteis`): pedido de sexta 17:00 vence segunda 17:00. **Início da contagem** (`inicioDaContagem`): o próprio instante se caiu dentro do expediente de um dia útil; senão a próxima abertura (antes de abrir → abertura do dia; depois de fechar — 18:00 exato já é fora —, fim de semana ou feriado → abertura do próximo dia útil): sábado 10:00 ou sexta 19:00 contam de segunda 08:00 e vencem terça 08:00. **Dia útil** (`ehDiaUtil`) = dia da semana do `horario_comercial` (padrão seg–sex 08:00–18:00, no **fuso do tenant**) que não é feriado; feriados = **nacionais** (`feriados.ts`: fixos 01-01, 04-21, 05-01, 09-07, 10-12, 11-02, 11-15, 11-20, 12-25 e Sexta-feira Santa; **função provisória** até o suporte ir para `@macuxi/comum`, que só recebe a lista por parâmetro) ∪ `feriados` do tenant; a checagem de segunda a sexta usa `isBusinessDay` de `@macuxi/comum`. `horas_restantes` = **horas úteis** até o prazo (`horasUteisEntre`; negativo = vencido há N horas úteis); situação: **vencido** só **depois** do instante do prazo (passou do limite), **vencendo** (≤ `aprovacao_aviso_horas`, 4 h úteis restantes), **no_prazo**. Janela 24×7 (`[1..7]`, 00:00–24:00) = 24 h corridas por dia útil. O **alerta** de aprovação parada usa a mesma função: alerta ⇔ `vencido`.
  - Exemplos (Manaus): sexta 06/11 17:00 → vence **segunda 09/11 17:00** (9,5 h úteis restantes às 17:30 de sexta); sábado 10:00 → vence **terça 08:00**; sexta 19:00 → idem; com prazo de 2 dias, sexta 17:00 → **terça 17:00**. Feriado do tenant em 09/11 (ou nacional, como Finados em 02/11/2026: sexta 30/10 17:00 → **terça 03/11 17:00**) empurra o prazo para terça.
  - Fuso: a mesma solicitação de sexta 21:00Z vence segunda 21:00Z em Manaus (17:00) e **terça 11:00Z** em São Paulo (sexta já são 18:00, fora do expediente → conta de segunda 08:00). Fuso com horário de verão (ex.: Nova York) mantém o **horário local**: sexta 12/03/2027 17:00 EST (22:00Z) vence segunda 15/03 17:00 EDT (21:00Z).
  - Meta e ritmo: o cálculo de dias úteis da **meta** (RN-CORE-22) continua só com `feriados` do tenant; incluir os nacionais ali depende de `@macuxi/comum` (pedido ao engenheiro-software).
- **Ordem**: prazo mais antigo primeiro (vencidos, depois vencendo, depois no prazo), desempate por `pedido_id`.
- **Quem vê**: supervisor e gerente, dentro do escopo (RN-CORE-04); analista e admin veem a fila do **tenant em modo leitura** (RN-GES-07, `pode_decidir` sempre falso); itens de nível `analista` ficam fora (fila do BKO do Vendedor, RF-VEN-09). Vendedor, promotor e assistente: fila vazia. Vendedor desativado → fila vazia.
- **Quem decide (RN-GES-04)** (`podeDecidir`): supervisor decide o nível supervisor; gerente decide o nível gerente **e também o nível supervisor** (`acima_do_nivel: true` no item); os demais itens do escopo são acompanhamento.
- **Decisão (RN-GES-08)**: o Gestor não registra nem valida decisão no servidor; quem decide é a rota do Vendedor (`aprovar`, `rejeitar` = devolver, `recusar` = rejeitar de vez), que revalida alçada, escopo e motivo. O app chama a rota com o corpo `{ motivo: <texto livre>, motivo_aprovacao }` (`aprovar` leva só `{ motivo_aprovacao }`; ADR 0062, desenho T-0184 §7.1). O mínimo do texto (`MOTIVO_REJEICAO_MIN`), as decisões (`DECISOES_APROVADOR`), os níveis, os motivos e os estados vêm de `contracts` do Vendedor; `maiorNivel` segue a ordem de `NIVEIS_APROVACAO`.
- `resumirFila`: o único cálculo do resumo (total, vencidos, vencendo e "para mim"), em **pedidos pendentes**, não em motivos. A API, o card do Início, a aba Aprovações e a fila do aparelho depois da decisão usam o mesmo número.

## 7. Pedido em nome do vendedor — `pedido-em-nome.ts`, RF-GES-05, RN-VEN-35
O **motor é do Vendedor** (extensão e ação `pedido.criar_em_nome`, supervisor e gerente). O Gestor decide só **se a função aparece e para quem**: Vendedor desativado → `visivel: false`, sem erro e sem mensagem (RN-CORE-03); perfil fora de supervisor/gerente → `visivel: false` (PERFIL_SEM_ACESSO, matriz do doc 03); vendedor fora do escopo → negado com mensagem (FORA_DO_ESCOPO); promotor (RN-PRO-01) ou vendedor inativo → VENDEDOR_INVALIDO. Contexto passado à extensão (`ContextoPedidoEmNome`): `vendedor_id` = vendedor, `autor_id` = gestor, `cliente_id`, `visita_id?`; autor igual ao vendedor não é "em nome". A alçada do gestor (RN-VEN-10) e a revalidação final são da API do Vendedor.

## Eventos consumidos e espelhos (`contracts/eventos-consumidos.ts`)
Enquanto o dono não publica o schema do evento, o contrato espelha só o que lê (campo novo opcional do publicador é ignorado). Campos **PEDIDO** são acréscimos opcionais pedidos ao publicador; ausentes → indicador `null`. **Quando o schema oficial existe, o Gestor valida com ele**: `promotor.*@1` (T-0046) usa `EVENTOS_PROMOTOR` de `modules/promotor/contracts` — mesma referência, payload completo e `.strict()`, com as revalidações de RN-PRO-02/03/04/05/06/07 (evento que não passa vira `invalido` com o motivo, sem quebrar a projeção). Import relativo à pasta `contracts` do Promotor (fronteira permitida); o Promotor segue opcional no manifesto e fora do `package.json` (premissa: evita mexer no `pnpm-lock.yaml`).
| Evento | Usado em | Observação |
|---|---|---|
| `core.cliente.atualizado@1` | carteira, alerta `cliente_sem_visita` | schema **oficial** do Core (`ClienteAtualizadoSchema`, tolerante): `cliente_id`, `campos[]`, `origem` e a carteira opcional `vendedor_id`, `ativo`, `frequencia_visita` (RN-GES-01), `na_carteira_desde` (RN-GES-02); `nome` não existe no evento (vem de `core.cadastro_resumo@1`). Sem `vendedor_id` ⇒ **carteira pendente** (abaixo) |
| `core.visita.checkin@1` | visitas, status do dia | **oficial** do Core (`VisitaCheckinSchema`, tolerante); o Gestor usa `visita_id`, `usuario_id`, `cliente_id`, `checkin_em` |
| `core.visita.checkout@1` | visitas, tempo, status do dia | **oficial** `VisitaCheckoutSchema` do Core: `fechada_por` (`usuario`/`auto`, RN-CORE-11) e `permanencia_s`; usuario > auto |
| `vendedor.pedido.criado@2` | vendas, vendido | **oficial** do Vendedor (`PedidoCriadoEventoV2`; o `@1` não é lido, ADR 0076 D8; `quantidade` decimal até 4 casas): `tipo` sempre `pedido` (orçamento não é publicado, RN-VEN-32), `total_tabela_cents` e `itens` (`produto_id`, `quantidade`, `total_cents`; RN-GES-06) sempre presentes, `autor_id`, `visita_id` |
| `vendedor.pedido.status_alterado@1` | apuração, fila | traz a transição (`para`, `alterado_em`); `faturado_total` sem evento de faturamento conta como total |
| `vendedor.pedido.faturado@1` | faturado (RN-GES-06) | **oficial** do Vendedor (`PedidoFaturadoEvento`): itens faturados por retorno, `parcial` |
| `vendedor.pedido.aprovacao_solicitada@1` | fila, alerta | **oficial** do Vendedor (`AprovacaoSolicitadaEvento`): `credito` e `historico` `objeto | null` (`null` ⇒ a tela mostra "indisponível") |
| `promotor.visita_loja.concluida@1` | permanência, curtas, sem atendimento, fotos | **oficial** (`VisitaLojaConcluidaV1` do Promotor); `desfecho` = `realizada` \| `loja_fechada` \| `acesso_negado` (tabela acima); `fotos_total`/`fotos_sem_gps` sempre presentes |
| `promotor.gondola.registrada@1`, `share.medido@1`, `preco.coletado@1`, `ruptura.registrada@1` | trade, alerta `ruptura_recorrente` | **oficiais** do Promotor; ruptura chega para **todo** item do mix, inclusive `presente` (base do % de ruptura) |
| `promotor.tarefa.concluida@1` | trade (tarefas) | **oficial**; chave do read-model = `execucao_id`; `tarefa_id` agrupa a campanha; `cliente_id` nunca nulo |
| `pesquisa.resposta.registrada@1`, `treinamento.licao.concluida@1`, `treinamento.medalha.conquistada@1` | pesquisa, treinamento | **oficiais** dos donos (`DEF_RESPOSTA_REGISTRADA`, `DEFINICAO_LICAO_CONCLUIDA`, `DEFINICAO_MEDALHA_CONQUISTADA`), tolerantes |
| `core.rota.dia_planejado@1` | visitas planejadas | schema do Core publicado (`RotaDiaPlanejadoSchema`), mas o Core ainda não publica o evento: fora do `consome` até existir |
| `core.meta.definida@1` | meta do mês | **oficial** do Core (`MetaDefinidaSchema`): só `indicador = venda_cents`; `periodo` = mês, `valor` = centavos (guardado como `MetaDoMes`) |
**Carteira pendente (T-0046)** — enquanto o Core não publica a carteira no `core.cliente.atualizado@1`, o evento real chega sem `vendedor_id`. O Gestor NÃO trata isso como "cliente sem carteira": `aplicarEvento` devolve `aplicado` com `aviso` ("Carteira incompleta: … sem vendedor_id …", só ids, sem dado pessoal), o cliente entra em `carteira_pendente` e `situacaoDaCarteira(estado)` devolve `{ completa: false, clientes_pendentes, aviso }` para a API/BKO mostrar. Regras: (1) cliente sem carteira conhecida + evento sem `vendedor_id` ⇒ pendente; (2) carteira conhecida + evento sem `vendedor_id` que não mexe nela (`campos` sem `vendedor_id`/`ativo`, ex.: lat/long) ⇒ nada muda, sem aviso; (3) carteira conhecida + `campos` com `vendedor_id`/`ativo` mas sem o novo dono ⇒ pendente (o vendedor antigo não recebe alerta); (4) pendente vale enquanto for mais novo que a carteira conhecida — o evento com `vendedor_id` resolve, em qualquer ordem. O alerta `cliente_sem_visita` (RN-GES-01/02) não roda para cliente pendente.

Hierarquia da equipe (`MembroEquipe`: id, nome, perfil, superior_id, ativo): vem do cadastro de usuários do Core por contrato público (não é evento nesta tarefa; o contrato da hierarquia entra na T-0017); a API monta a lista e passa ao domain.
**T-0024 — nenhuma cópia de payload alheio**: `EVENTOS_CONSUMIDOS` (`contracts/eventos-consumidos.ts`) é, por evento, `tolerante(<schema do dono>)` (platform-sdk): chave a mais num `@1` é descartada; tipo, enum, mínimo e refinamento (RN-PRO) seguem validados. Como o Vendedor publica `Id` e `IsoDateTime` como texto livre, o `aplicarEvento` exige UUID (`pedido_id`, `vendedor_id`, `cliente_id`) e data válida (`criado_em`, `solicitada_em`, `faturado_em`) nos eventos do Vendedor. Campo que falte = recado ao dono pedindo o opcional.

## Decisões do Alexandre — RN-GES-01 a 08 (texto do doc 03, seção 11)
Texto literal de `docs/produto/03-regras-de-negocio.md` (o doc 03 traz `${BT}` onde deveria haver crases em RN-GES-03; aqui já com crases). Números entre colchetes = parâmetro do tenant.
- **RN-GES-01** Alerta "cliente sem visita": frequência de visita do cliente + [50%] (semanal → 10 dias; quinzenal → 21; mensal → 45); [30] dias só para cliente sem frequência. O alerta dispara quando **passa** do limite (quinzenal: dia 21 não alerta, dia 22 alerta). Outros alertas: ritmo mínimo da meta [80%], aprovação parada além do prazo da RN-GES-03, [3] rupturas em [14] dias, [20%] de fotos sem GPS.
- **RN-GES-02** Cliente nunca visitado só gera alerta depois de **passar** da carência de [15] dias na carteira (dia 15 não alerta, dia 16 alerta).
- **RN-GES-03** Prazo da aprovação em **dias úteis** [1] (não em horas): pedido de sexta 17:00 vence segunda 17:00. Dias úteis pelo calendário de `packages/comum` (herdado da Fase M), com feriados nacionais e os feriados cadastrados pelo tenant, no fuso do tenant. O alerta de aprovação parada usa o mesmo prazo.
- **RN-GES-04** O gerente pode decidir item do nível do supervisor; fica na auditoria e o supervisor é avisado.
- **RN-GES-05** Cobertura de rota = visitas planejadas realizadas ÷ planejadas (máximo 100%); visitas fora da rota viram o indicador "visitas extras".
- **RN-GES-06** Dois números de venda: "vendido" (valor do pedido) e "faturado" (o que o ERP faturou); a diferença aparece como "a faturar".
- **RN-GES-07** Analista e admin veem os painéis do tenant em modo leitura no BKO.
- **RN-GES-08** Comentário obrigatório só na rejeição; aprovar continua em 1 toque.

Parâmetros relacionados na tabela de parâmetros do doc 03: prazo da aprovação (`prazo_aprovacao_dias_uteis`) = 1 dia útil; horário comercial (`horario_comercial`) = seg–sex 08:00–18:00, fuso do tenant, feriados nacionais + do tenant; fuso horário = America/Manaus.

### Premissas dos ajustes v2 (T-0014)
- A pedido do Alexandre, o prazo e o alerta usam as mesmas funções; "passa do limite" é sempre estrito (`>`): quinzenal 21 → 22, carência 15 → 16, prazo da aprovação vencido só depois do instante do prazo.
- Feriados nacionais ficam em `domain/feriados.ts` (provisório); o doc 03 pede o calendário de `packages/comum`, que só aceita a lista de feriados por parâmetro. Pedido registrado ao engenheiro-software.
- Carnaval, Corpus Christi e feriados estaduais/municipais não estão na lista nacional: o tenant cadastra em `feriados`.
- O cálculo de dias úteis da meta e do ritmo (RN-CORE-22) não mudou (só `feriados` do tenant).
- O parâmetro `aprovacao_prazo_horas` foi removido (o schema é `strict`: configuração antiga com a chave é recusada).
