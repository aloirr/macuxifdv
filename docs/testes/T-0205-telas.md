# T-0205 — Galeria de fotos do produto: telas do app (C4), visor do shell e BKO (C5)

Regra RN-CAT-23 (RF-CAT-07, RF-CAT-08); desenho `docs/desenho/T-0205.md` §6 e §7; simulação aprovada `docs/design/galeria-produto-v1045.md` (`nuvem/T-0205-designer-ux-simulacao` a57ef82). Rodada **única** (decisão V2: só defeito 🔴 segura; o resto vai ao lote do fim do dia).

Pilha conferida em 30/11/2026 (~22h Manaus), num ramo só local: `origin/main` (0f003325) + `nuvem/T-0205-modulo-catalogo-telas` **767c37ed** (app C4 e BKO C5) + `nuvem/T-0205-engenheiro-apps-visor` **9d2a59d2** (visor), os dois sobre o SDK fc058606.

**Reteste do D1** em 30/11/2026 (~22h30 Manaus): a mesma pilha com o catálogo em **0c1e27b3** (`enderecosParaVisor`: só a foto tocada passa pelo resolvedor; as outras entram com a https que já existe ou saem da passagem; no BKO, blob revogado e mídia sem bytes apagada se o envio falhar). D1 **fechado** (GA-03 virou `it`); a correção abriu o **D3** (abaixo).

**Reteste do D3** em 30/11/2026 (~22h40 Manaus): `origin/main` (0f003325) + catálogo **e113cb13** (`enderecosParaVisor`: as não tocadas entram com a https ou a relativa `/v1/arquivos/<id>` da foto inteira, nunca a `/miniatura`; só a tocada é resolvida) + visor **1e03f46a** (`uriAceita` aceita `/v1/arquivos/<uuid>`; `criarResolvedorDoVisor` baixa só a foto da tela quando a pessoa chega nela, pelo `carregarFotoPdv`, em memória; sem sinal, "Sem internet"). D3 **fechado** (GA-04 virou `it`; GV-01..GV-04 novos); aberto o **D4** (média, não segura). Postgres local sem Docker (`db/scripts/pg-local.sh --subir`), BKO em `next dev` e Chromium já instalado (sem `playwright install`, `--trace off`).

Arquivos:
- `tests/modulos/galeria-telas-t0205.test.ts` — GT-01..GT-11: app → SDK → visor (sem banco) e o Salvar do BKO pela API real com o aparelho do promotor (motor de sync real; o POST + bytes passa pelo `enviarFotoNova` real);
- `tests/modulos/galeria-app-toque-t0205.test.ts` — GA-01..GA-05: o toque na galeria do app com o código real do componente (`galeria.tsx`);
- `tests/modulos/galeria-visor-t0205.test.ts` — GV-01..GV-05: a passagem do Catálogo pela rota do shell até o resolvedor do visor (`criarResolvedorDoVisor`, o de `foto.tsx`), com o deslize do shell e um carregador espião;
- `tests/e2e/bko/galeria-produto-t0205.spec.ts` — GE-01..GE-08: Playwright no BKO com a API simulada por `page.route`.

Multi-tenant, licença do módulo, perfil na API, idempotência, teto de 99 e convivência com o lote por ZIP já estão no `main` (`tests/modulos/galeria-produto-t0205.test.ts`, G-01..G-20, verde nesta pilha).

Convenção: `it` = vale hoje; `it.fails` = defeito aberto (quando corrigir, fica vermelho e vira `it`). **Os três arquivos dependem dos dois heads**: só entram verdes no `main` depois dos PRs do `modulo-catalogo` e do `engenheiro-apps`.

## Matriz

| # | Critério | Teste | Resultado |
|---|---|---|---|
| 1 | App: todas as fotos, na ordem (a 1ª é a principal), chegue como chegar do pull | GT-01; GT-06/GT-07 (ordem do aparelho = ordem da tela do BKO, motor real) | ✅ |
| 2 | App: pílula "n de N" só com 2+; rótulo × valor | GT-02 (1 foto: nada; 2: "1 de 2"; total encolheu: não passa do total) | ✅ |
| 3 | App: foto não baixada = caixa neutra, sem texto | revisão de `galeria.tsx:92` (sem endereço: `Icon galeria` sobre `neutralBg`, sem `Text`); roteiro manual passo 3 | ✅ (código) · aparelho no roteiro |
| 4 | App: `fotos` vazio/null usa a miniatura; sem nada, sem galeria | GT-03 | ✅ |
| 5 | App: offline abre o que está no aparelho | GA-02 (a tocada abre a miniatura do cache e a passagem leva as 5; a tocada sem nada cai no `arquivo_id` → "Sem internet"; nenhuma rede); GV-03 (deslizar até uma nunca aberta: "Sem internet" sem chamar o carregador); GT-05. **Deslizar até uma já aberta antes: GV-05 `it.fails` (D4)** | ✅ (a tocada) · D4 média |
| 6 | App: a foto inteira só quando aberta, **nunca em lote** (desenho §6.2; RF-CAT-08 no 4G) | GA-03 (tocar a 1ª de 5 com sinal: o resolvedor recebe só `/v1/arquivos/<1ª>`); GA-04 (tocar a 3ª: só a 3ª); GV-01 (abrir o visor não baixa as outras; deslizar até a 4ª chama o carregador **uma** vez, só para ela; voltar e ir de novo não baixa); GV-02 (99 fotos, 2 deslizes = 2 downloads; ponta, deslize curto e vertical não baixam) | ✅ D1 fechado |
| 7 | Visor: desliza, "n de N", sem título | GA-04 (fotos do BKO, relativas: 5 uris, índice 2, `uri === uris[indice]`, sem `/miniatura`, sem título); GA-01 e GA-05 (https: 5 e 99 uris; 1 foto = sem galeria; mistura relativa/https na ordem); GV-01/GV-02 (a galeria relativa sobrevive à rota e o deslize troca a foto); GT-04; testes do dono (43 verdes) | ✅ D3 fechado |
| 8 | Visor: sem galeria se comporta como antes (foto do PDV, T-0200) | GT-05 (uma foto só = sem galeria; PDV mantém título e subtítulo); GV-04 (PDV por `arquivo_id` sem `galeria` e com título; foto única: deslizar não troca nem baixa; `/miniatura` recusada pelo visor) | ✅ |
| 9 | BKO: seção Fotos (1ª da janela), "Principal" só na 1ª, "+ Adicionar" no fim | GE-01 | ✅ |
| 10 | BKO: Adicionar só JPEG até 2 MB, erro com o nome do arquivo | GE-02 (PNG e 2 MB + 1 recusados; 2 MB exatos entra; `accept="image/jpeg"`) | ✅ |
| 11 | BKO: ampliar com Remover e Tornar principal juntos; sem Tornar principal na 1ª; ← →; Esc fecha só o ampliar | GE-03 | ✅ |
| 12 | BKO: ordem por arrastar e por Alt+setas | GE-04 (arrastar a 5ª sobre a 2ª e Alt+← na 4ª: o PUT da ordem traz a lista da tela) | ✅ |
| 13 | BKO: grava só no Salvar, na ordem DELETE → POST + PUT arquivo (JPEG) → PUT ordem | GE-02/GE-04 (nada antes do Salvar; sequência exata); GT-06/GT-07 pela API real | ✅ |
| 14 | BKO: Cancelar desfaz | GE-05 (Cancelar → Descartar: nenhuma escrita); GT-08 | ✅ |
| 15 | BKO: perfil sem `produto.enriquecer` só vê | GE-06 (gerente: sem Adicionar, Remover, Tornar principal, `draggable=false`, Alt+← não move, sem Salvar) | ✅ |
| 16 | BKO: Salvar de novo depois de falha no meio termina igual à tela | GT-09 (rede cai depois do DELETE e do 1º POST; o 2º Salvar com as mesmas `guardadas` fecha certo, sem foto a mais) | ✅ |
| 16b | BKO: envio dos bytes falha → Cancelar não deixa mídia sem imagem | GT-11 (API real: bytes acima de 2 MB → `POST 201`, `PUT arquivo 413`, `DELETE 200`; servidor e aparelho iguais a antes); GE-08 (PUT do arquivo 500 → DELETE da mídia recém-criada, "Não foi possível enviar a foto (500)." na seção, janela aberta; Cancelar → Descartar sem nova escrita) | ✅ |
| 17 | BKO: remover todas = aparelho sem galeria | GT-10 | ✅ |
| 18 | Console sem erro do React vindo da seção; 390 px sem rolagem horizontal | GE-07 | ✅ (ver D2, fora da seção) |

Rodada (reteste do D3, catálogo e113cb13 + visor 1e03f46a): galeria T-0205 em `tests` 45/45 (GT 11, GA 5, GV 5 com 1 `it.fails` = D4, G 24 do `main`); e2e 8/8 (`next dev`, Chromium, `--trace off`); testes dos donos verdes nesta pilha (catálogo inteiro 1691, com `galeria` app+web 25; `apps/mobile` inteiro 870, com `visor-foto` 43; SDK `ambiente` 15); `lint:tests`, `typecheck:tests` e `grafo-turbo` limpos. **Critérios: 18/18** (o 5 com a ressalva do D4).

## Defeitos

### D1 🔴 — FECHADO em 0c1e27b3 (GA-03 `it`) — tocar uma foto da galeria do app baixava TODAS as fotos inteiras antes de abrir o visor
- **Regra:** desenho §7, "Foto inteira: só quando a pessoa a abre (toque) ou chega nela na galeria; **nunca em lote**"; RF-CAT-08 (no 4G, a foto baixa sob demanda); simulação ("nunca as 99 de uma vez").
- **Onde:** `modules/catalogo/app/telas/galeria.tsx:114` — `abrir` faz `Promise.all(fotos.map(resolver))`, e o `resolver` (linha 109) chama `urlBaixavel(f.inteira)` para cada foto; com sinal, o resolvedor do shell (`apps/mobile/src/lib/miniatura-endereco.ts`, `criarResolvedorMiniatura`) baixa cada `/v1/arquivos/<id>` (até `bytes_max` de 8 MiB por foto). O visor só abre quando a última termina.
- **Efeito:** com N fotos, o toque consome N fotos inteiras de dados móveis e a tela fica parada (sem retorno) até todas chegarem.
- **Reproduzir:** `tests/modulos/galeria-app-toque-t0205.test.ts`, GA-03 (`it.fails`): 5 fotos, sinal, tocar a 1ª → o resolvedor recebe as 5 rotas inteiras (esperado: só a da 1ª). No aparelho: roteiro, passo 4.
- **Dono:** `modulo-catalogo`. A passagem ao visor só aceita endereço já resolvido (`file://`/`http(s)`; `uriAceita` em `apps/mobile/src/lib/visor-foto.ts`); se a correção pedir fonte preguiçosa por foto no visor, é com o `engenheiro-software` (SDK `PedidoAbrirFoto.galeria`) e o `engenheiro-apps` (visor).

### D4 média (não segura, lote do fim do dia) — no visor, a foto da galeria já aberta antes não abre sem sinal e é baixada de novo com sinal
- **Regra:** desenho §1 e §6.2: "Tudo o que já foi baixado fica no cache de disco do shell e abre sem sinal"; "O que já foi aberto abre sem sinal".
- **Onde:** `apps/mobile/src/lib/visor-foto.ts`, `criarResolvedorDoVisor` (1e03f46a): `/v1/arquivos/<uuid>` sem sinal responde "Sem internet" antes de olhar qualquer cache; com sinal chama o `carregarFotoPdv` (`apps/mobile/src/services/foto-pdv.ts`), que só conhece `fotos/<id>.jpg` (foto do PDV) e não o cache do Catálogo (`cache/miniaturas/<id>-<versao>.foto`, `apps/mobile/src/lib/miniatura-endereco.ts`). A foto aberta antes pelo toque (que grava no cache de disco) volta a ser baixada ao deslizar até ela, e sem sinal mostra "Sem internet".
- **Efeito:** offline, só a foto tocada abre; deslizar até outra já vista mostra "Sem internet". Com sinal, consumo repetido da mesma foto (até `BYTES_MAX_FOTO_PRODUTO`). Além disso, o visor guarda em memória (`data:` em base64) cada foto visitada até fechar: muitas fotos grandes numa sessão pesam na memória do aparelho (passo 2b do roteiro).
- **Reproduzir:** `tests/modulos/galeria-visor-t0205.test.ts`, GV-05 (`it.fails`): 5 fotos do BKO, sem sinal, tocar a 2ª e deslizar para a 1ª (já aberta antes) → "Sem internet" (esperado: a foto). No aparelho: roteiro, passo 3.
- **Dono:** `engenheiro-apps` (o resolvedor do visor consultar o cache de disco do shell por `arquivo_id` antes da rede, e gravar nele o que baixar, em vez de memória).

### D3 🔴 — FECHADO em e113cb13 + 1e03f46a (GA-04 `it`; GV-01..GV-04) — com as fotos do BKO, o visor nunca recebia a passagem entre fotos ("n de N" sumia)
- **Regra:** critério 7 (simulação aprovada `docs/design/galeria-produto-v1045.md` e desenho §6.3: o visor passa de uma foto a outra deslizando, com "n de N"); desenho §6.2: a foto inteira baixa "quando a pessoa a abre (toque) **ou chega nela na galeria**".
- **Onde:** `modules/catalogo/app/lib/galeria.ts`, `enderecosParaVisor` (0c1e27b3): toda foto não tocada só entra com url `https://`; com url relativa sai da passagem. O pull manda `coalesce(m.url, '/v1/arquivos/' || arquivo_id)` (`modules/catalogo/api/miniatura.ts`, `SQL_FOTOS_DO_CONTEUDO`), e a foto adicionada pelo BKO tem `m.url` nulo: **todas as fotos do BKO são relativas**. Resultado: o `pedidoDoVisor` fica com 1 uri e o visor abre sem galeria, sem contador e sem deslizar, com 2 ou 99 fotos. Também sai da passagem a foto que já está no cache do aparelho (GA-02).
- **Reproduzir:** `tests/modulos/galeria-app-toque-t0205.test.ts`, GA-04 (`it.fails`): 5 fotos do pull (`/v1/arquivos/<id>`), sinal, tocar a 3ª → `abrirFoto({ uri })` sem `galeria` (esperado: 5 uris, índice 2). No aparelho: roteiro, passo 2.
- **Causa de fundo:** o `PedidoAbrirFoto.galeria` do SDK só aceita endereço já resolvido (`uris: string[]`), então a tela tem de escolher entre baixar tudo (D1) e mandar só a tocada (D3). Cumprir os dois pede fonte preguiçosa por foto no visor (ex.: a lista leva também o `arquivo_id`/rota de cada foto e o visor resolve ao chegar nela), o que é mudança aditiva do SDK (`engenheiro-software`) e do visor (`engenheiro-apps`); um paliativo só do catálogo é incluir as fotos já no cache do aparelho sem rede (o resolvedor do shell em modo "só cache"), que devolve a passagem parcial.
- **Dono:** `modulo-catalogo` (a tela), com `engenheiro-software` e `engenheiro-apps` se a correção for a fonte preguiçosa.

### D2 baixa — "1 Issue" do Next nos prints do BKO: `aoMudar` levado ao `<input>` da busca do Catálogo (não é da seção Fotos)
- O selo de `03-bko-fotos-produto-1366.png` é um erro de verdade do React, não do ambiente, mas **não vem da tela nova**: "React does not recognize the `aoMudar` prop on a DOM element" (log do `next dev`). Não é hydration nem `key`.
- **Onde:** `useBuscaComEspera` devolve `{ value, onChange, onKeyDown, aoMudar }` (`modules/catalogo/web/lib/lista.tsx:49`) e a página espalha tudo no campo: `<CampoBusca … {...busca} />` (`modules/catalogo/web/pages/catalogo-page.tsx:240` no `main`, 241 na pilha); `CampoBusca` passa o resto ao `<input>` (`packages/ui/src/web/ui.tsx:94`). Está no `main` desde a T-0213 (a39a8d28, 30/11).
- **Efeito:** só aviso no console em desenvolvimento (função não vira atributo); nada visível em produção.
- **Reproduzir:** abrir `/catalogo` no `next dev` e ver o console. GE-07 filtra esse aviso e prova que a seção Fotos não gera nenhum.
- **Dono:** `modulo-catalogo` (lote do fim do dia).

### Observação baixa — FECHADA em 0c1e27b3 (revisão do código: `useImagemDoServidor` revoga o blob ao trocar a foto e ao desmontar) — URLs de objeto das fotos do BKO não eram liberadas
`modules/catalogo/web/pages/galeria-produto.tsx:58`: `URL.createObjectURL` da imagem do servidor nunca tem `revokeObjectURL` (só as prévias das novas são liberadas, linha 98). Abrir muitos produtos numa sessão longa acumula memória no navegador. Dono: `modulo-catalogo`.

## Teste manual (aparelho real, Campo com o APK da pilha)

Preparo: no BKO, um produto com 5 fotos (uma em retrato, uma em paisagem) e outro com 1 foto; sincronize o Campo no Wi-Fi e abra a ficha de cada um uma vez.

1. **Ordem e pílula:** abra o produto de 5 fotos. A galeria fica no topo, 4:3, foto inteira sem recorte, a principal primeiro e "1 de 5" no canto de baixo à direita. Deslize até a última: "5 de 5", na ordem do BKO. No produto de 1 foto não há pílula; num produto sem foto, a ficha começa pelo Preço.
2. **Visor (D3 fechado):** toque na 3ª foto. Esperado: abre em tela cheia com só o ✕ e "3 de 5" no topo (sem nome do produto), também com as fotos adicionadas pelo BKO. Deslize para os lados: troca a foto e o contador; a foto vizinha mostra a roda enquanto baixa e depois a foto inteira (nunca a miniatura esticada). Com pinça aproximada, arrastar não troca a foto. ✕ volta à ficha. Abra a foto do PDV de um cliente: o visor continua com título e sem contador.
2b. **Memória (D4):** num produto com 20+ fotos grandes (lote, até 8 MB), com sinal, deslize até a última e volte à primeira. Esperado: o app não fecha nem trava; anote se a troca fica lenta.
3. **Sem sinal (D4):** ative o modo avião e abra um produto com fotos que você nunca abriu. As fotos que não estão no aparelho aparecem como caixa cinza com o ícone, **sem texto nem roda girando**; a pílula continua. A foto que você já abriu antes aparece ao tocar nela; tocar numa sem nada no aparelho mostra "Sem internet". No visor, deslize até outra foto já aberta antes: esperado a foto; hoje (D4) mostra "Sem internet".
4. **D1 (fechado), consumo ao tocar:** com 4G e o cache do app limpo, abra o produto de 5 fotos e toque na 1ª. Anote quanto demora para o visor abrir e o consumo de dados do app (Configurações → Uso de dados) antes e depois. Esperado: só a foto tocada baixa (cerca de uma foto de consumo).
5. **BKO → aparelho:** no BKO, remova a 2ª foto, adicione um JPEG, torne principal a última e arraste outra; Salvar. Sincronize o Campo: a galeria mostra a mesma ordem da tela do BKO, a principal é a mesma que tinha o selo "Principal", e a pílula mostra o total novo.
6. **BKO, falha no envio:** no BKO, com a rede do navegador em "Offline" logo depois de clicar Salvar com uma foto nova (DevTools → Network), veja o erro na seção; Cancelar → Descartar; reabra o produto: a foto nova não aparece nem como caixa vazia, e o Campo, depois do sync, mostra a galeria de antes.
