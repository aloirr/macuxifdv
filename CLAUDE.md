# Macuxi FDV — guia do repositório para o Claude Code

Plataforma SaaS de força de vendas **modular**: app Android **Macuxi Campo** (vendedor/promotor), app Android **Macuxi Gestão** (supervisor/gerente), **Backoffice Web** e **Hub de Integração** com o ERP, sobre PostgreSQL em nuvem.
Tudo em **português do Brasil** (respostas, recados, commits, docs). Código segue o padrão já existente.

## Documentos de referência
`docs/produto/` — 01 visão e escopo · 02 módulos e requisitos (RF) · 03 regras e permissões (RN) · 04 arquitetura e dados · 05 roadmap · 06 integração ERP · 07 agentes e coordenação. Decisões: `docs/decisoes/` (ADR). Status: `docs/status/`.

## Estrutura
```
apps/mobile (shell Expo: variantes campo|gestao) · apps/web (shell BKO) · apps/api (Fastify, monólito modular)
apps/conector (Conector on-premise)
modules/<core|catalogo|vendedor|promotor|gestor|pesquisa|treinamento|integracao>/{manifest.ts,domain,contracts,api,app,web,db}
packages/{platform-sdk,ui,config} · db/ (migrações, RLS, seeds, views do Conector) · tests/ · .coord/ (time de agentes)
```

## Comandos
`pnpm install` · `pnpm dev` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm --filter <pacote> test`
Repositório: `aloirr/macuxifdv` no GitHub. **Time 100% na nuvem** (dono do produto, chat de 14/11/2026, depois do build Oficial v1.0.7; ADR do time na nuvem, proposto): todo o time roda em sessões do claude.ai/code (Linux, bash), com PR e CI no GitHub; o PC (VS Code) não roda mais o time. A Fase M (mockup com Excel) fica no PC do dono do produto (`C:\Users\domon\dev\forca-vendas`) — só consulta e cópia, nunca alterar; o que for preciso dela o dono do produto anexa à tarefa.
**Sem Docker** (R-20261105-053835): nenhum agente roda `docker`. **Testes de banco na sessão** (R-20261115-213600-alexandre): as sessões da nuvem sobem Postgres local sem Docker e rodam os `*.db.test.ts` e `tests/` antes do push; o CI do PR e do push ao `main` fica só com governança, verificar e build, e a suíte completa roda uma vez por versão, no `producao-liberar`, no SHA da versão (R-20261120-073449-alexandre). Regra completa no doc 07, seção 3. A demo foi desligada em 14/11/2026 (ADR 0051).
**Horário de Manaus** (R-20261114-195100-alexandre): horários em texto para pessoas (recados, docs, relatórios) no fuso de Manaus (UTC−4); carimbos técnicos e banco em UTC.
Coordenação: `node scripts/coord.mjs` (caixa, enviar, pendencias, dono, verificar).
**Mapa do código (Graphify)** (R-20261122-040155-alexandre): antes de abrir arquivos para achar onde algo está, consulte `graphify query "<pergunta>" --graph ../grafo-macuxifdv/graphify-out/graph.json --budget 1500` (também `explain "X"`, `path "A" "B"`, `affected "X"`, com o mesmo `--graph`). Abra só os arquivos que a consulta apontar. O mapa é montado na criação da sessão, fora do repositório, sem IA. Depois de mudar muitos arquivos, refaça com `graphify extract . --code-only --out ../grafo-macuxifdv` (~1 min). Nunca rode `graphify` sem `--out` fora do repositório (gravaria graphify-out/ dentro dele) e nunca use `graphify extract` sem `--code-only` (chamaria IA).

## Regras inegociáveis
1. **Fronteiras**: módulo importa só `packages/*`, `modules/core/contracts` e `modules/<outro>/contracts`; nunca lê tabela de outro schema.
2. Regra de negócio no `domain` do módulo, função pura, teste antes, citando `RN-...`. A API sempre revalida.
3. Tipos só de `contracts` (Zod). Eventos `<modulo>.<entidade>.<fato>@vN`; mudança incompatível = nova versão + ADR.
4. Dinheiro em centavos; datas UTC (exibição no fuso do tenant); UUID gerado no aparelho; escrita idempotente.
5. Toda tabela: `id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`, `external_id`; RLS ligado.
6. Offline-first no app; toda rota checa perfil, escopo de carteira e **licença do módulo**. **RN-CORE-33:** vendedor, promotor e supervisor não acessam BKO nem Plataforma (salvo `Sistemas` na Biblioteca).
7. **RN-PRO-01:** promotor (trade marketing: gôndola, share, preço, ruptura, validade) nunca cria, edita, cancela ou aprova pedido (`403` na UI e na API).
8. Segredos só em `.env`; sem dado pessoal em log; commit, push e PR só pelo fluxo de PR abaixo (um PR por dono e por lote).
9. **MENOS É MAIS ("Enxuto e confortável", 27/11/2026):** preenchimento 100% horizontal na grade de 12 colunas antes de descer, campos curtos em poucas colunas, última linha de cartões esticada sem sobra lateral e tokens padrão de `packages/ui` (vale para quem monta e para quem revisa); toda simulação passa antes pelos 3 revisores (`corretor-redundancias` zero achado, `designer-ux`, `design-de-marca`) antes de exibir (`1366`, `1920` BKO/ERP e `390 px`); **Paridade 1:1** ERP ↔ FDV nas superfícies equivalentes; logos só em SVG/ativo oficial com área de proteção (proibido logo em texto e proibido marcas comerciais de terceiros nas telas).
10. **Botões sempre embaixo e juntos (27/11/2026):** barra única de botões no rodapé de cada bloco e barra fixa no rodapé da página (principal à esquerda, secundários/destrutivos à direita); fora dela, apenas busca, filtros e links/`Ações ▾` de linha.
11. **Inclusão e edição em Popup sobre a origem (07–08/12/2026):** `+ Novo`, `Incluir`, `Editar` e `Alterar` abrem modal sobre a consulta preservando busca, filtros, empresa ativa, seleção, página, rolagem e foco (`<= 640 px`: folha tela cheia abaixo do topo, cabeçalho Azul noite, `← Voltar` `44 px`).
12. **Regra global única de senha (08/12/2026):** mínimo de **8 caracteres**, com **letras** e **caractere especial**, para todas as senhas e perfis (inclusive Superadmin).

## Time de agentes
A sessão principal roda como **`gerente-projetos`** (definido em `.claude/settings.json`; comando único para ERP e FDV, papel de PO separado extinto em 06/12/2026), que comanda: `engenheiro-software` (plataforma: API, SDK, contratos, CI, ADRs, revisão final), `engenheiro-apps` (shells mobile/web, transições do shell, build Android, revisão técnica das telas), `designer-ux` (`packages/ui`, `docs/design/`, visual, textos e revisão de UX das telas), `banco-dados`, `testes`, `corretor-redundancias` (excessos, duplicidades e redundâncias; toda tarefa passa por ele; defeito funcional é do `testes`), `design-de-marca` (guardião da marca, `docs/marca/`; T-0169) e os agentes `modulo-core`, `modulo-catalogo`, `modulo-vendedor`, `modulo-promotor`, `modulo-gestor`, `modulo-pesquisa`, `modulo-treinamento`, `modulo-integracao`.
**Cada agente altera só os próprios caminhos (`.coord/donos.json`) e fala com os outros por recados** (`.coord/recados/`, skill `protocolo-recados`). O guardião (`.claude/hooks/guarda-donos.mjs`) bloqueia o resto. **Nunca desabilite o guardião.**
**Sessões de agente:** toda sessão nova que o gerente abre usa **Opus 5.5 com esforço médio** (`model: claude-opus-5-5`, `effort: medium`).
Skills: `/status`, `/feature <RF ou descrição>`, `/entrega`.
**Esteira permanente** (R-20261107-164646, até o Alexandre mandar parar): tudo o que ele pede, e tudo o que é preciso para entregar, entra na esteira e segue em execução. **Backlog só com a autorização escrita dele**, num recado ou no chat com a palavra "backlog". **Nenhum agente ocioso**: as **7 vagas** (dono do produto, 07/11 22h35; antes 8, 6 e 4) são **7 sessões da nuvem** sempre ocupadas, cada uma em caminhos exclusivos que não colidem com os das outras. Prioridade: T-0093 → T-0094 → build único Campo-Demo-v1.0.0 / Gestao-Demo-v1.0.0 → o resto. Os detalhes estão no doc 07, seções 4 e 5; a 5 traz o nome e a versão dos builds.
**Recados no repositório próprio** (dono do produto, 08/11/2026 ~22h e 09/11/2026; ADR 0035 e ADR 0039, T-0139 e T-0143): o repositório `aloirr/macuxifdv-recados` é a fonte única dos recados. Todo recado vai para lá:
- **Direto no GitHub:** `node scripts/coord.mjs` grava (`enviar`, `lido`) e lê (`caixa`, `pendencias`, `ler`, `fio`) direto no repositório de recados, pela API do GitHub (token do `gh` ou `MACUXI_RECADOS_TOKEN`). Não há recado local, junção, clone nem Agendador. "Enviado" só aparece com o commit confirmado; sem rede, o recado não é gravado e o comando avisa.
- **Dono do produto:** escreve pelo formulário de issue ou pela ponte. O Telegram está no backlog (R-20261109-125750).
- **Leitura:** cada agente confere a própria caixa no início de cada tarefa; o gerente confere as caixas em toda ronda (sessão fixa, a cada 15–20 min; no PC era a cada 5 min) e cobra os recados não lidos.
- **Commits:** recados e lidos não entram mais nos commits do repositório de código.

**Chat com o Alexandre:** blocos curtos sem tabelas largas; decisões pendentes num único bloco final com (a) contexto em 1–2 linhas, (b) recomendação clara e (c) bloco ```` ```txt ```` pronto para Copiar. Toda decisão do chat vira recado `aviso` para `todos` (texto literal, data e hora de Manaus); toda mudança relevante atualiza imediatamente `*-recados`, `.coord/quadro.md` e `docs/status/ESTADO-CODEX.md`.

## Nuvem, PR e git
Toda tarefa roda numa **sessão da nuvem** (claude.ai/code), num branch `nuvem/*`, `alexandre/*` ou `agente/*`. Não há mais frente local: a coluna **Onde** do quadro e o "Travado pela nuvem" passam a registrar a sessão e os caminhos de cada tarefa, e duas sessões nunca alteram o mesmo caminho. O **gerente-projetos é uma sessão fixa** com rondas agendadas a cada 15–20 min (caixas, PRs prontos, CI, quadro).
- **Só por PR**: nada vai direto ao `main` (acabou o "commit no `main` pelo gerente no fim da rodada"). **Um PR por dono e por lote**, com o trailer `Agente: <dono>` em todo commit e o título `[PRONTO PARA MERGE] ...` quando estiver pronto. O merge (squash) acontece **depois do CI do PR verde**, com o `main` verde, pela regra de "Quem faz o merge" do doc 07; PR de governança (`.claude/**`, `.coord/donos.json`, `scripts/coord*.mjs`, `.github/**`) só sai com a frase literal `"autorizo o merge do PR #N no commit <sha de 40>"` dada diretamente pelo Alexandre.
- **Codex na nuvem (zero login em Desktop compartilhado)**: use `MACUXI_AGENTE=gerente-projetos` e `MACUXI_GERENTE_UNICO=1` direto no Bash nativo do container (já autenticado em `gh`/`GH_TOKEN` e AWS via OIDC). **Proibido** abrir `codex` CLI aninhado (`codex login`, Device Auth, `hooks/list` ou Desktop compartilhado `"Assumir controle"`) ou sondar `gh pr merge ... --help`; em hosts que não disparam `.claude/settings.json` sozinhos, execute merges e comandos protegidos via `node scripts/ci/guardiao-exec.mjs -- <comando>`.
- **Antes de branch, PR, merge ou liberar**, leia as [particularidades do CI, do merge e do deploy](docs/produto/07-agentes-e-coordenacao.md#particularidades-do-ci-do-merge-e-do-deploy-vale-para-claude-e-codex): trailer com um nome só, "agente ambíguo", exceção de vários donos, branch antigo e liberar só em SHA com CI de push verde.
- **Economia do Actions**: lint, typecheck e testes rodam na sessão antes do push; **um commit por PR** e um push só; **um rerun só**, e apenas para falha de infraestrutura (rede, runner, serviço fora). Falha de código volta ao dono para corrigir.
- **Produção, Build e Deploy**: AWS Lightsail Caminho 2 (08/12/2026) — VM `macuxi` 100% por pacotes `.tar.gz` offline no S3 privado + túnel `macuxi-aws-lightsail` + cofres `0600`, zero GitHub em execução. **Build** do APK pelo workflow `android-build.yml`, sem conta da Expo (`apps/mobile/docs/build-android.md`); **deploy** pelos workflows de produção (`producao-publicar.yml` e afins), só com `"aprovo deploy vX.Y.Z"` do Alexandre.
- **Proibido**: force push, rebase do `main`, push direto ao `main`, merge com CI vermelho, apagar histórico. Detalhes: `docs/produto/07-agentes-e-coordenacao.md`, seções 3 a 5.

## Definição de pronto
- Lint, typecheck e testes verdes.
- **Nenhum ensaio sem lint e typecheck limpos na sessão** (a regra nasceu "no PC") em todos os pacotes tocados, com o mesmo script do CI, inclusive `typecheck:tests` quando `tests/` mudou (regra fixa do dono do produto, R-20261111-155339). O dono roda e diz na entrega; o gerente confere antes de disparar o ensaio. Os detalhes estão no doc 07.
- Critérios da tarefa demonstrados pelo testes, que também confere valor × regra em todo indicador.
- **Parecer do corretor-redundancias sem nenhum achado em aberto, de qualquer gravidade** (regra permanente do dono do produto, R-20261110-062506):
  - toda entrega que muda tela, texto, relatório ou regra, de qualquer agente (Campo, Gestão, BKO), passa por ele **antes do lote e antes do build**, como passa pelo testes;
  - o parecer olha o print do aparelho: repetição, caixa repetindo uma linha, texto além do problema e da ação, rótulo e número que não batem;
  - **uma informação, um lugar:** o que uma seção da tela já mostra não aparece em outro lugar da mesma tela, e nenhum aviso fica fora da área "Alertas" (R-20261110-093124, RN-VEN-42);
  - **só o que o usuário usa para agir:** texto que ele não usa para decidir ou agir agora também é excesso e sai, mesmo certo e sem repetição. Exemplos: o que o sistema faz por trás ("vai junto", "o app guarda…", "a equipe vê…"), explicação de funcionamento e texto de garantia (R-20261110-192153);
  - cada build leva o relatório do corretor junto com o roteiro do testes;
  - resolva também os achados em comentários e títulos de testes antes do envio da rodada.
- **Validação do design-de-marca** em toda mudança de cor ou layout, em qualquer superfície (Campo, Gestão, BKO, portal, PDFs, e-mails e site), antes do lote e do build. Só o dono do produto aprova a marca (R-20261112-065914).
- Revisão do engenheiro sem 🔴.
- `node scripts/coord.mjs verificar` sem violações.
- Quadro, backlog e docs atualizados.

## Tudo Local Antes do GitHub · 13/12/2026

Regra fixa do Alexandre para todos os agentes, inclusive Claude, Codex e Google. As revisões cabem a agentes distintos do autor, mesmo quando o projeto não tiver um perfil com o nome da função.

> Tudo Local Antes do GitHub: desenvolver, rodar banco local (Postgres sem Docker), testes, lint, typecheck, build, coord.mjs verificar, revisões independentes (revisor-codigo, corretor-redundancias e, quando houver tela/PDF/e-mail, designer-ux e design-de-marca) e todas as correções 100% localmente antes de abrir PR. Consolidar tudo do mesmo dono na rodada em 1 único PR limpo e subir ao GitHub somente no final (1 commit/push final por PR já revisado e verde localmente), exclusivamente para o CI final obrigatório (ci-ok/conferir), Guardiões, merge e deploy sob as autorizações vigentes. Não usar o GitHub Actions como ambiente de tentativa e erro.

## Regra fixa de execução e retomada · 16/12/2026

Vale para todos os agentes e tarefas abertas, inclusive após compactação ou troca de sessão.

- Antes de começar ou retomar, leia o último registro da tarefa e confira as mudanças desde então. Compare o código, os PRs, as execuções em curso e a versão publicada. Uma tarefa aberta pode aguardar apenas validação. Separe implementação, revisão, publicação e comprovação em uso.
- Mantenha um único registro no quadro, na tarefa ou no PR existente. Ao avançar, parar ou transferir, atualize responsável, revisão, evidências e IDs, bloqueio e próxima ação. Omita segredos e dados pessoais. Retome a execução existente pelo ID. Se houver dúvida sobre um disparo, confira o histórico antes de agir.
- Confira espaço, dependências, acessos e verificações acionadas pelos arquivos antes de trabalhar. Divida o trabalho sem sobrepor responsáveis. Execute em paralelo as etapas independentes e reúna as revisões aplicáveis sobre a mesma revisão final.
- Faça uma vez cada verificação local exigida para a revisão. Antes de repetir, registre o motivo e o alcance da repetição. Mudança relevante, evidência inválida, falha comprovada ou controle obrigatório justificam nova execução. Repita só o necessário e preserve o histórico. Em falha externa, confirme a recuperação antes da nova tentativa permitida.
- Respeite a regra Tudo Local Antes do GitHub, o CI final obrigatório, os Guardiões e as autorizações. Informe tempo medido, espera externa e economia estimada separadamente. Não prometa prazo de serviço indisponível.

## Regra fixa de integração contínua · 13/12/2026

Alexandre definiu este padrão para os projetos atuais e novos do ecossistema Macuxi e BAP.

- Medir o tempo total, a fila e as etapas mais lentas antes e depois da mudança. Comparar execuções verdes de escopo equivalente. Registrar os tempos reais e distinguir estimativas.
- Executar etapas independentes em paralelo quando houver ganho. Dividir suítes longas por duração, mantendo testes que compartilham estado no mesmo grupo. Isolar bancos, diretórios e artefatos. Respeitar a memória, a capacidade dos executores e o orçamento.
- Preservar escopo, testes, Guardiões, revisões e aprovações. Comprovar que a divisão cobre cada caso uma única vez, inclusive testes novos. Manter a verificação final obrigatória e bloquear falha, cancelamento ou ausência de qualquer etapa exigida para o escopo.
- Cancelar somente execuções superadas do mesmo PR. Separar chaves de cache por ferramenta e grupo. Não reutilizar credenciais, dados de clientes ou resultados de outra revisão como evidência.
- Manter publicação, migrações e deploy sob as autorizações próprias. Ao iniciar um projeto, incluir estas regras nas instruções do repositório e validar o CI no primeiro PR.

## Correções durante a auditoria · 14/12/2026

Regra fixa do Alexandre para o FDV. Assim que a evidência confirmar um defeito e a correção estiver definida, implemente e teste a correção localmente, em paralelo com a conferência das demais telas. Não espere o último lote. Preserve a versão em teste, os arquivos originais e a ligação de cada achado com a tela, o perfil e a revisão observada.

Registre separadamente o que foi observado, o que foi corrigido e testado localmente e o que foi confirmado no aparelho com a correção. Mantenha a paridade entre Campo e Gestão, as revisões independentes, o CI, os Guardiões e as autorizações vigentes. Uma correção local não autoriza repetir lotes, consumir minutos pagos, fazer merge, publicar ou implantar.

## Paridade entre Macuxi Campo e Macuxi Gestão · 13/12/2026

O Campo é a referência do Gestão em toda experiência equivalente. Antes de mudar uma tela, compare os dois aplicativos no mesmo estado e tamanho. Use os mesmos componentes e tokens para as cores, a tipografia, os ícones, as ações, os avisos e os espaçamentos. Confira também o comportamento do teclado, a rolagem, os pop-ups, a confirmação de saída, o retorno, a sincronização e a atualização. Corrija defeitos do Campo na origem, sem reproduzi-los no Gestão.

- A barra principal comporta seis posições, contando Início. Quando os destinos autorizados ultrapassam seis, a sexta posição é Mais e abre a lista dos demais. Se todos couberem, dispense Mais. Não duplique essa lista no Perfil. Preserve o histórico de cada aba.
- Filtre antes de distribuir. Licenças, perfil, ações, carteira e responsabilidades continuam valendo. Registre o motivo de cada diferença intencional. A identidade do aplicativo e seus indicadores próprios continuam distintos.
- O servidor é definido pelo build. O aparelho determina a conectividade. Não ofereça troca de servidor ou simulação de desconexão ao usuário. Mostre a situação da sincronização uma vez por tela.
- Toda mudança compartilhada inclui testes nas duas variantes e revisão de redundâncias, UX e marca. Compare vendedor, promotor, supervisor e gerente, com e sem excedente, em tela estreita e com texto ampliado. Mostre ao Alexandre as capturas reais para aprovação. Diferencie prévia local de evidência do Android e informe qualquer lacuna.
