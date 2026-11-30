# ADR 0084 — Comunicados do time Macuxi no sino do BKO: uma linha por empresa e leitura por usuário no Core

- **Status**: proposta em 2026-11-30; revista no mesmo dia (armazenamento por empresa e item com `texto`, alinhados com o ERP, T-0153, por decisão do gerente-projetos).
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0217 (v1.0.46). Desenho: `docs/desenho/T-0217.md`.
- **Autor**: engenheiro-software
- **Origem**: pedido do dono do produto de 30/11/2026, ~15h35 e ~15h55 ("SIM-SINO aprovado"); simulação `docs/design/simulacoes/sino-rodape-download-cabecalho/`.
- **Relacionadas**: ADR 0009 (central de notificações, leitura por envio), ADR 0029 (super-admin de plataforma), ADR 0070 (aviso de versão do APK no sininho do app), T-0181 / migração 0081 (frases da carga: conteúdo global da plataforma pelo portal).

## Contexto
O BKO ganha um sino igual ao do app. Ele mostra só comunicados do time Macuxi: lançamento de app, versão nova (ERP e FDV) e aviso do sistema. Um comunicado vale para todas as empresas ou para uma só. Cada usuário do BKO tem o próprio "lido" e pode marcar todas como lidas. Pendência operacional não entra no sino.

A central do app (`core.notificacao`) guarda uma linha por usuário e vai ao app pelo pull `notificacao`. O comunicado do BKO não é para o app, e uma linha por usuário perderia o usuário criado depois da publicação.

O ERP (T-0153) tem o mesmo sino e decidiu guardar o comunicado por empresa. Os dois produtos devem ter o mesmo modelo e o mesmo item.

## Decisão
1. **Comunicado = uma linha por empresa** em `core.comunicado` (migração 0115), com as colunas padrão, `tenant_id` e RLS `isolamento_tenant` como toda tabela do Core (regra 5 do CLAUDE.md):
   - "Todas as empresas" grava uma linha em cada empresa ativa na hora da publicação, todas com o mesmo `publicacao_id`; o único `(tenant_id, publicacao_id)` torna a distribuição idempotente;
   - "Uma empresa" grava uma linha só nela;
   - a empresa criada depois não recebe os comunicados anteriores (premissa aceita);
   - a escrita é só pelas `sa_*_comunicado` do portal (`SECURITY DEFINER`, conexão `macuxi_portal`, só super-admin); o `macuxi_app` tem só `SELECT`, e a RLS limita a leitura à empresa da sessão;
   - corrigir e retirar atuam em todas as linhas do mesmo `publicacao_id`.
2. **Lido = tabela do Core por usuário** (`core.comunicado_leitura`, mesma migração): `tenant_id` e RLS `isolamento_tenant`, FK composta para `core.comunicado`, uma linha por (usuário, comunicado), só inserção. O comunicado publicado antes da criação do usuário conta como lido (RN-CORE-94), sem linha.
3. **Rotas.**
   - O painel fica no Core (`GET /v1/core/notificacoes/bko`, `POST .../bko/:id/lida`, `POST .../bko/lidas`). Ação `notificacao.ler`, que já existe e não pede migração de permissões, e superfície `bko`. A licença do Core é conferida pela plataforma. Não há carteira, porque comunicado não é dado de cliente.
   - A publicação fica no portal (`/v1/plataforma/comunicados`, `apps/api`, só super-admin); o `:id` do portal é o `publicacao_id`.
4. **Contrato no SDK** (`packages/platform-sdk/src/comunicado.ts`): o item `notificacao@v1 = { id, tipo: 'lancamento'|'versao'|'aviso', titulo: 1..80, texto: 0..280 (string, nunca null), link: '/...' | 'https://...' | null, publicado_em: ISO UTC, lida }` e a página `{ itens, nao_lidas, proximo_cursor }` dependem só do Zod. O ERP (T-0153) copia o mesmo bloco.
5. **Publicação manual** no portal `config.`. Não há gancho no `producao-publicar`:
   - o workflow não tem credencial de escrita no banco de produção, e não deve ter;
   - a versão do ERP sai de outro repositório;
   - o aviso de versão do APK no app continua o da ADR 0070.
6. **Sem evento e sem push.** O BKO lê online ao abrir a página e ao abrir o sino. Nada vai para `core.notificacao`, e o comunicado não entra no sync do app.

## Alternativas
- **Tabela global de plataforma sem `tenant_id`** (`plataforma.comunicado` com `tenant_alvo_id` nulo para todas, lida por uma função `SECURITY DEFINER` do app; era a primeira versão deste ADR). Guardaria uma linha por publicação e entregaria o comunicado à empresa criada depois. Foi trocada:
  - o ERP guarda por empresa, e os dois produtos devem ter o mesmo modelo, para o mesmo desenho, os mesmos testes e o mesmo raciocínio de suporte;
  - a tabela por empresa segue a regra 5 (colunas padrão, `tenant_id`, RLS `isolamento_tenant`) sem exceção em `db/src/excecoes.ts`, e o isolamento entre empresas fica na RLS padrão, não no `where` de uma função `SECURITY DEFINER` que o app chama;
  - o custo (uma linha por empresa, dezenas de publicações por ano) é pequeno, e corrigir ou retirar é um `update` por `publicacao_id`.
- **Fan-out em `core.notificacao` na publicação**: reaproveitaria `lida_em`. Foi recusada:
  - é uma linha por usuário, e o usuário novo fica sem o comunicado;
  - o comunicado vazaria para o pull do app;
  - não há um registro único do que o time publicou.
- **Watermark "lidas até" no usuário** em vez da tabela de leitura: o "marcar todas" fica mais barato, mas o "lido" de um só item pediria uma segunda estrutura. Como o volume é pequeno, a tabela de leitura basta.
- **Comunicado por empresa publicado pelo admin do cliente**: não foi pedido. Fica fora (RN-CORE-95).

## Consequências
- A migração 0115 é aditiva: 2 tabelas do Core e 4 `sa_*` novas (`sa_listar_comunicados`, `sa_publicar_comunicado`, `sa_editar_comunicado`, `sa_remover_comunicado`), sem função do app. A lista de `sa_*` muda, então a migração sai junto com `db/testes/funcoes-sa.ts` (lição de 15/11, erro 3).
- Volume: dezenas de publicações por ano, vezes o número de empresas ativas; por empresa, no máximo uma leitura por usuário e comunicado. Os índices da 0115 cobrem a página e a contagem.
- A empresa criada ou reativada depois da publicação não recebe os comunicados anteriores. Se um dia for preciso, o portal publica de novo só para ela.
- O ERP precisa da própria tabela, porque o banco é outro. Ele segue o mesmo modelo e copia o contrato do item e da página, não a migração.
- O caminho de volta é `0115_*.down.sql`: as tabelas e as funções saem, e a auditoria fica. Antes, volte a API, senão ela responde 503 `NOTIFICACOES_INDISPONIVEIS` com 42P01.
