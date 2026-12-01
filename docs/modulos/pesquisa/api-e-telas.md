# Pesquisa — API, sync e telas (T-0057)

Fatia vertical do módulo sobre o domain da T-0012 (`regras.md`): rotas `/v1/pesquisa`, sync do aparelho, telas do app
(Campo e Gestão) e páginas do BKO. Regra de negócio só no `domain` (teste antes, citando RN); a API revalida tudo.

## Dados: repositório Postgres (migração 0016)
As rotas e o sync falam só com `RepositorioPesquisa` (`modules/pesquisa/api/repositorio.ts`). **A API em produção usa o
Postgres**: `modules/pesquisa/api/index.ts` monta `moduloApi = criarApiPesquisa(criarRepositorioPostgres())`, como o
Catálogo; `criarRepositorioEmMemoria()` ficou só para os testes de unidade (`apoio-teste.ts`, `api.test.ts`). O SQL de cada
método está em `docs/banco/pesquisa.md` ("Consultas do repositório SQL") e em `api/repositorio-postgres.ts`; o espelho
Drizzle é `modules/pesquisa/db/nuvem.ts` (comparado com o `create table` da 0016 em `db/nuvem.test.ts`).

- **RLS**: tudo roda dentro de `ctx.comTenant`; leituras não filtram `tenant_id` (a política isola); o `tenant_id` do token só
  preenche os INSERTs e a política recusa o que não for do tenant do contexto.
- **Instantes**: instantes de negócio (vigência, `respondida_em`, `criado_em`...) voltam com milissegundos, como o JavaScript
  os escreve; cursores (`updated_at` do pull) voltam com **microssegundos**. A comparação de conteúdo da resposta
  (`impressaoDaResposta`) normaliza a hora do aparelho, então reenviar sem milissegundos não vira conflito.
- **RN-PES-01 no banco**: o domain recusa antes; se algo passar, o banco recusa (gatilho, `23514`) e a API devolve o erro de
  negócio, nunca 500 (`traduzirErroBanco`): `23514` → 422 `VERSAO_PUBLICADA_IMUTAVEL` / `VERSAO_NAO_PUBLICADA` /
  `RASCUNHO_INVALIDO` / `RESPOSTA_INVALIDA`; `23505` → 409 `VERSAO_EM_EDICAO` (outro rascunho aberto ou número repetido),
  `RESPOSTA_JA_EXISTE`, `JA_EXISTE`; `23503` → 422 `VERSAO_INEXISTENTE` / `RESPOSTA_INVALIDA` / `REFERENCIA_INVALIDA` ou 404.
- **Push idempotente**: o UUID do aparelho é a chave. Reenvio igual = `aceito` sem duplicar linha, item, foto nem evento;
  conteúdo diferente = `conflito` (nunca sobrescreve; o papel da API nem tem `update` em `resposta`). Duas entregas
  simultâneas do mesmo UUID: a perdedora recebe `23505`, a transação dela é desfeita e o push **refaz uma vez**, já vendo a
  vencedora (duplicada ou conflito). Foto: `tx.registrarArquivo` (finalidade `pesquisa_foto`) antes do INSERT; a mesma foto
  em outra resposta é `ARQUIVO_JA_REFERENCIADO` e nada fica gravado. `resposta_item` e `resposta_foto` nascem do gatilho.
- **Arquivar** só atualiza `pesquisa.questionario`; o gatilho toca o `updated_at` das versões publicadas e elas descem de novo
  no pull com `arquivado_em` (o rascunho não desce).
- **Pull de respostas**: o escopo (autoria/carteira) é decidido no código; o repositório lê lotes pelo cursor
  (`(updated_at, id)`) até juntar `limite` linhas do escopo, para a página sair cheia e o motor não achar que acabou.
- **Limites conhecidos**: `listarRespostas` (resultados, galeria, CSV) lê as respostas do questionário e o escopo/filtros
  rodam em código (teto de 500 na tela); com centenas de milhares de respostas por questionário, a apuração deve migrar para
  `resposta_item`/`resposta_foto` por SQL (agregação por `pergunta_id`), como o doc do banco prevê.

Testes com Postgres real: `api/repositorio-postgres.db.test.ts` (fixture dois-tenants; sem hora fixa — o "agora" da API é o
instante da fixture, `agoraDaFixture()`); sem Docker/Postgres pulam com aviso e com `MACUXI_PG_EXIGIR=1` falham.

Eventos, auditoria e arquivos já são reais: `tx.publicar`, `tx.auditar` e `tx.registrarArquivo` gravam na transação do
tenant (`plataforma.*`).

## Rotas (`/v1/pesquisa`)
| Método e caminho | Permissão | Carteira | O que faz |
|---|---|---|---|
| `GET questionarios` | perfis supervisor, gerente, analista, admin | não se aplica | Lista com `?situacao=` e `?q=` (resumo da vigente; arquivado vence) |
| `GET questionarios/:id` | idem | não se aplica | Cabeçalho, versões e validação do rascunho aberto |
| `POST questionarios` | `questionario.criar` | não se aplica | Cria com a v1 em rascunho; mesmo `id` de novo devolve o existente; auditado |
| `PUT questionarios/:id/rascunho` | `questionario.editar` | não se aplica | Salva o rascunho; sem rascunho abre a próxima versão (`iniciarEdicao`); 422 `RASCUNHO_INVALIDO`/`QUESTIONARIO_ARQUIVADO` |
| `POST questionarios/:id/publicar` | `questionario.publicar` | não se aplica | `publicarVersao` + auditoria `questionario.publicar` (RN-AUD-01); 422 `VERSAO_INVALIDA` com `detalhes.problemas`; 409 `SEM_RASCUNHO` |
| `POST questionarios/:id/arquivar` | `questionario.arquivar` | não se aplica | Arquiva = **Inativar** na tela (idempotente, auditado); as versões descem de novo ao aparelho com `arquivado_em` |
| `POST questionarios/:id/reativar` | `questionario.arquivar` | não se aplica | **Reativar** (T-0213, F4): volta o inativo a ativo (idempotente, auditado `questionario.reativar`); o gatilho toca as versões publicadas e elas descem com `arquivado_em` nulo |
| `DELETE questionarios/:id` | `questionario.editar` | não se aplica | **Excluir** (T-0213, F4): só o rascunho nunca publicado e sem respostas (`podeExcluirQuestionario`); 422 `QUESTIONARIO_PUBLICADO`/`QUESTIONARIO_COM_RESPOSTAS`/`QUESTIONARIO_ARQUIVADO`; soft delete do questionário e do rascunho, auditado `questionario.excluir`; 204 |
| `GET questionarios/:id/resultado` | `resultado.ver` | filtrar no domínio | `?versao=` → apuração da versão; sem versão → consolidado entre versões (RN-PES-01). `?de=&ate=` (dia civil do fuso do tenant), `?equipes=a,b` |
| `GET questionarios/:id/respostas` | `resultado.ver` | filtrar no domínio | Até 500 respostas mais recentes (texto aberto e conferência) |
| `GET questionarios/:id/galeria` | `resultado.ver` | filtrar no domínio | Fotos (id, pergunta, cliente, hora); o binário é `GET /v1/arquivos/:id` (ADR 0010) |
| `GET questionarios/:id/exportar` | `resultado.exportar` | filtrar no domínio | `{ nome_arquivo, tipo: 'text/csv', conteudo }` — UTF-8 com BOM e `;`, uma coluna por pergunta (id estável), fórmulas neutralizadas |

Escopo dos resultados (RN-CORE-04): `respostasNoEscopo(respostas, ctx.usuariosVisiveis())` — supervisor/gerente veem só
os usuários visíveis (a equipe); analista/admin, o tenant. Erros do domain viram 422 com o código do domain e
`detalhes.rn`.

## Sync (ADR 0009)
| Entidade | Direção | Escopo | Linha |
|---|---|---|---|
| `questionario_versao` | pull | tenant | `QuestionarioVersaoSync`: só versões **publicadas**, com perguntas/regras/público aninhados e o `arquivado_em` do questionário |
| `resposta_pesquisa` | push + pull | carteira (+ as próprias) | Push: `RespostaEnvio` (só inserção). Pull: `RespostaPesquisaSync` (resumo, sem o conteúdo) para a frequência por cliente e o checkout |

Recebimento (`receberResposta` no domain + `api/sync.ts`), item a item, cada um na sua transação: `remover` → `SOMENTE_INSERCAO`;
perfil que não responde → `PERFIL_SEM_ACESSO`; cliente fora da carteira → `FORA_DA_CARTEIRA`; questionário inexistente no
tenant → `QUESTIONARIO_INEXISTENTE`; mesmo id e mesmo conteúdo → `aceito` sem evento novo; mesmo id e conteúdo diferente →
`conflito` (nunca sobrescreve); versão inexistente/rascunho, perfil fora do público da versão ou resposta inválida → rejeitado
com o código do domain; relógio adiantado ou fora da vigência → **aceita com suspeita** (RN-PES-04). Aceita: grava, liga cada
foto (`registrarArquivo`, finalidade `pesquisa_foto`) e publica `pesquisa.resposta.registrada@1` na mesma transação.

`questionario` e `pergunta` continuam no `sync` do manifesto sem provedor próprio (viajam dentro da linha da versão).

## App (Campo e Gestão; `modules/pesquisa/app`)
- **Aba "Pesquisas"** (`/m/pesquisas`, ação `pesquisa.responder`): avulsas aplicáveis agora (`ofertaDePesquisas`: público,
  vigência, frequência); as que pedem cliente ou já foram respondidas no período aparecem como indisponíveis, com a data
  em que voltam. Banner com as respostas na fila.
- **Responder** (`/m/responder-pesquisa?questionario=&cliente=&visita=`): os nove tipos, regras condicionais aplicadas na
  hora (`camposVisiveis`), rascunho salvo a cada toque em `mod:pesquisa:rascunho:<questionario>:<visita|cliente|avulsa>`,
  envio validado no aparelho (`prepararEnvio`) para a fila do motor; fotos vão para a fila de arquivos. A versão fica fixa
  enquanto o formulário está aberto (RN-PES-01).
- **Etapa do checkout** (`visita.etapas_checkout`, obrigatória): lista as obrigatórias da visita (pendente / respondida /
  dispensada). `concluida()` usa o retrato local em memória + a fila do motor (resposta offline já libera); **sem retrato
  carregado fica pendente** (falha fechada); cliente fechado dispensa (RN-CORE-14).
- **Ficha do cliente** (`cliente.abas`) e **card no Início** (`inicio.cards`, também aquece o retrato local).
- **Foto**: o módulo não tem câmera. O shell registra a captura com `definirCapturaFotoPesquisa` (exportado de
  `@macuxi/pesquisa/app`), devolvendo o UUID da foto gravada em `fotos/<uuid>.jpg` (1600 px, JPEG 80). Sem captura
  registrada, a pergunta de foto orienta a atualizar o app.

## BKO (`modules/pesquisa/web`)
- **Pesquisas** (`/pesquisas`, menu; T-0213, padrão de cadastro do BKO): `ListaCadastro` com filtros na URL; "Editar" (ou "Ver"
  sem `questionario.editar`) leva ao construtor e "Ações ▾" traz Ver resultados, Duplicar, Inativar, Reativar e Excluir
  (rascunho: Duplicar · Excluir; inativo: sem Editar, com Reativar); "+ Novo" no rodapé fixo (analista/admin) cria o
  rascunho e abre o construtor. Questionário não tem janela (documento com versão). **Duplicar** (F5, `web/lib/duplicar.ts`):
  questionário novo em rascunho, "Cópia de <nome>", com perguntas, regras, público, modo e frequência; sem respostas,
  histórico nem vigência; usa o `POST questionarios` e o `PUT .../rascunho`. Selo só na exceção (Rascunho, Rascunho aberto, Inativo).
  No contrato e na API o estado segue `arquivado`; "Inativar/Reativar" são só rótulos.
- **Questionário** (`/pesquisa?id=`): construtor do rascunho — configuração (título, descrição, modo, frequência, vigência
  em dias do fuso do tenant, fim inclusivo), público (perfis, segmentos, regiões, equipes e clientes por id), perguntas dos
  nove tipos com opções e limites, regras "mostrar/ocultar se…" só sobre perguntas anteriores; salvar, publicar, inativar (rodapé `RodapeFixo` colado; confirmação `ConfirmarExclusao`),
  "Editar" (abre a próxima versão) e histórico. Sem `questionario.editar`, tudo em leitura.
- **Resultados** (`/pesquisa-resultados?id=&de=&ate=&versao=`): indicadores (respostas, respondentes, taxa, suspeitas),
  gráfico por pergunta, textos, galeria (fotos pela API de arquivos com a sessão) e exportação CSV.

## Premissas da T-0057
1. **Equipe do usuário**: nem a API nem o aparelho recebem hoje a equipe do usuário. A resposta grava `equipe_id = null` e,
   no aparelho, `equipe_ids = []` — pesquisa com público por **equipe** não aparece para ninguém até o Core oferecer a
   consulta/linha (recado ao modulo-core). O filtro de equipe nos resultados fica pronto (`?equipes=`), sem efeito até lá.
2. **Região do cliente**: o `cliente` do Core não tem região; o público por região não casa no aparelho até o Core ter o campo.
3. **Taxa de resposta**: sem o universo do público (usuários/clientes) vindo do Core, a taxa sai `null` ("—" na tela).
4. **Repositório Postgres** na API (migração 0016); o em memória só serve aos testes de unidade.
5. **Servidor revalida** perfil, versão e conteúdo; o público por equipe/segmento/região é checado só no aparelho (o
   servidor não tem esses dados ainda).
6. **Resultados no app de Gestão** ficam fora (RF-PES-06 é do BKO 🖥️); a Gestão responde pesquisas como o Campo.
7. Dependências de tela (`react`, `react-native`, `expo-router`, `@tanstack/react-query`, `@macuxi/ui`) resolvem pelo
   `node_modules` achatado (`nodeLinker: hoisted`); declarar no `package.json` do módulo depende do lockfile
   (engenheiro-software).

## Consulta `pesquisa.etapas_checkout@1` (T-0039)

Oferecida ao Core (ADR 0012), com os schemas de `modules/core/contracts/etapas-checkout.ts`. O Core a chama no `visita_checkout` e não confia nas etapas do aparelho (RN-CORE-12).

- Devolve no máximo uma etapa agregada, `pesquisa.obrigatoria`. `obrigatoria` e `concluida` vêm do domain (`verificarEtapasCheckoutServidor`, RN-PES-03): concluída = resposta registrada no servidor para a mesma visita e o mesmo cliente. Sem pesquisa obrigatória aplicável, lista vazia.
- Cliente fechado (RN-CORE-14) dispensa: `obrigatoria=false`, `concluida=true` (o Core também dispensa).
- Limite: a consulta só recebe visita, cliente, usuário e cliente fechado, e não chama outro módulo. Perfil vem do usuário da requisição. Pesquisa com público restrito por equipe, segmento ou região NÃO vira etapa (não dá para verificar; não bloqueia a visita por engano). Pesquisa sem restrição, por perfil ou por cliente nominal é verificada. Pendência: campos aditivos no contrato (recado ao Core).
