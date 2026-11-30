# ADR 0084 — Comunicados do time Macuxi no sino do BKO: tabela global de plataforma e leitura por usuário no Core

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0217 (v1.0.46). Desenho: `docs/desenho/T-0217.md`.
- **Autor**: engenheiro-software
- **Origem**: pedido do dono do produto de 30/11/2026, ~15h35 e ~15h55 ("SIM-SINO aprovado"); simulação `docs/design/simulacoes/sino-rodape-download-cabecalho/`.
- **Relacionadas**: ADR 0009 (central de notificações, leitura por envio), ADR 0029 (super-admin de plataforma), ADR 0070 (aviso de versão do APK no sininho do app), T-0181 / migração 0081 (frases da carga: conteúdo global da plataforma pelo portal).

## Contexto
O BKO ganha um sino igual ao do app. Ele mostra só comunicados do time Macuxi: lançamento de app, versão nova (ERP e FDV) e aviso do sistema. Um comunicado vale para todas as empresas ou para uma só. Cada usuário do BKO tem o próprio "lido" e pode marcar todas como lidas. Pendência operacional não entra no sino.

A central do app (`core.notificacao`) guarda uma linha por usuário, dentro do tenant, com RLS. Para servir o comunicado global por ela, seria preciso escrever em todos os tenants de uma vez:
- uma função de plataforma faria o fan-out em `core.notificacao` de todos os tenants, fora da RLS;
- o usuário criado depois da publicação não receberia o comunicado, e corrigir ou retirar um comunicado exigiria mexer em milhares de linhas;
- `core.notificacao` também vai ao app pelo pull `notificacao`, e o comunicado do BKO não é para o app.

## Decisão
1. **Comunicado = tabela global de plataforma** (`plataforma.comunicado`, migração 0119). O padrão é o mesmo da `plataforma.frase_carga` (0081):
   - não tem `tenant_id` (exceção declarada em `db/src/excecoes.ts`); `tenant_alvo_id` nulo = todas as empresas, preenchido = só aquela empresa;
   - RLS ligado e forçado, sem grant de tabela para `macuxi_app`, `macuxi_worker` ou `macuxi_portal`; o acesso é só por função;
   - o portal (super-admin) usa as `sa_*_comunicado` na conexão `macuxi_portal`;
   - a API do tenant usa `plataforma.comunicados_visiveis()` (`SECURITY DEFINER`, `EXECUTE` só ao `macuxi_app`), que devolve os globais e os do `plataforma.tenant_atual()`, nunca os de outro tenant.
2. **Lido = tabela do Core por usuário** (`core.comunicado_leitura`, mesma migração): `tenant_id` e RLS `isolamento_tenant` como toda tabela do Core, uma linha por (usuário, comunicado), só inserção. O comunicado publicado antes da criação do usuário conta como lido (RN-CORE-94), sem linha.
3. **Rotas.**
   - O painel fica no Core (`GET /v1/core/notificacoes/bko`, `POST .../bko/:id/lida`, `POST .../bko/lidas`). Ação `notificacao.ler`, que já existe e não pede migração de permissões, e superfície `bko`. A licença do Core é conferida pela plataforma. Não há carteira, porque comunicado não é dado de cliente.
   - A publicação fica no portal (`/v1/plataforma/comunicados`, `apps/api`, só super-admin).
4. **Contrato no SDK** (`packages/platform-sdk/src/comunicado.ts`): `ItemNotificacaoSchema` e `PaginaNotificacoesSchema` dependem só do Zod. O ERP (T-0153) copia o mesmo bloco.
5. **Publicação manual** no portal `config.`. Não há gancho no `producao-publicar`:
   - o workflow não tem credencial de escrita no banco de produção, e não deve ter;
   - a versão do ERP sai de outro repositório;
   - o aviso de versão do APK no app continua o da ADR 0070.
6. **Sem evento e sem push.** O BKO lê online ao abrir a página e ao abrir o sino. O comunicado não entra no sync do app.

## Alternativas
- **Fan-out em `core.notificacao` na publicação**: o diff de leitura seria menor, porque reaproveita `lida_em`. Foi recusada:
  - a escrita atravessa todos os tenants fora da RLS;
  - o usuário novo fica sem o comunicado;
  - corrigir e retirar viram atualizações em massa;
  - o comunicado vazaria para o pull do app;
  - não há um registro único do que o time publicou.
- **Watermark "lidas até" no usuário** em vez da tabela de leitura: o "marcar todas" fica mais barato, mas o "lido" de um só item pediria uma segunda estrutura. Como o volume é pequeno (dezenas de comunicados por ano), a tabela de leitura basta.
- **Comunicado por empresa publicado pelo admin do cliente**: não foi pedido. Fica fora (RN-CORE-95).

## Consequências
- A migração 0119 é aditiva: 2 tabelas, 1 função do app e 4 `sa_*` novas. A lista de `sa_*` muda, então a migração sai junto com `db/testes/funcoes-sa.ts` (lição de 15/11, erro 3).
- Volume: dezenas de comunicados por ano e, por empresa, no máximo uma leitura por usuário e comunicado. Os índices da 0119 cobrem a página e a contagem.
- O ERP precisa da própria tabela, porque o banco é outro. Ele copia o contrato do item e a página, não a migração.
- O caminho de volta é `0119_*.down.sql`: as tabelas e as funções saem, e a auditoria fica. Antes, volte a API, senão ela responde 503 `NOTIFICACOES_INDISPONIVEIS` com 42883 ou 42P01.
