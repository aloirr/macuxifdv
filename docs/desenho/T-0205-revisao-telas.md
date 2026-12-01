# T-0205 — Galeria de fotos do produto: revisão das telas (engenheiro-software)

> 2026-11-30 · engenheiro-software · rodada única (decisão V2: só 🔴 segura). Heads revisados, diff contra `origin/main` (0f003325):
> - `origin/nuvem/T-0205-modulo-catalogo-telas` `767c37edbfaba8db67212b3f2acba0cd828c7f60` (modulo-catalogo; C4 app, C5 BKO);
> - `origin/nuvem/T-0205-engenheiro-apps-visor` `9d2a59d2482369fd01e28fbf4f4a4db6d6d9a7e5` (engenheiro-apps; visor);
> - os dois sobre o SDK `fc058606` (`nuvem/T-0205-engenheiro-software-visor-sdk`, campo `galeria` do `PedidoAbrirFoto`).
>
> Referência: desenho `docs/desenho/T-0205.md` (§6.2, §6.3, §7) e CLAUDE.md (regras 1 a 8). Legenda: 🔴 bloqueia · 🟡 corrigir · 🟢 ok/sugestão.

## Rodado na sessão (merge local dos dois heads, sem commit)

| Comando | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | ok |
| `pnpm --filter @macuxi/catalogo typecheck` | 0 erros |
| `pnpm --filter @macuxi/catalogo test` | 118 arquivos ok, 13 pulados (`*.db.test.ts`, sem Postgres nesta rodada); 1579 testes ok |
| `pnpm --filter @macuxi/catalogo lint` | 0 erros (2 avisos antigos, fora do diff) |
| `apps/mobile`: `pnpm typecheck` · `pnpm test` · `pnpm lint` | 0 erros · 91 arquivos, 866 testes ok · limpo |
| `pnpm fronteiras` | nenhuma violação nova (o ciclo de `api/galeria.ts` já está no `main`) |

## Veredito

**1 🔴 · 2 🟡 · 4 🟢.** O 🔴 é do head `767c37ed` (modulo-catalogo). O head do visor `9d2a59d2` (engenheiro-apps) está sem 🔴 nem 🟡.

## 🔴 Bloqueia

**R-1 — tocar numa foto da ficha baixa todas as fotos inteiras antes de abrir o visor** (`modules/catalogo/app/telas/galeria.tsx:37-45`, dono modulo-catalogo).
`abrir` faz `Promise.all(fotos.map(resolver))`, e `resolver` chama `urlBaixavel(f.inteira)` em cada foto. Com sinal, o resolvedor
do shell (`apps/mobile/src/lib/miniatura-endereco.ts`, `criarResolvedorMiniatura`) baixa cada foto que ainda não está no
disco: até N downloads em paralelo, de até `BYTES_MAX_FOTO_PRODUTO` (4 MB) cada, com tempo limite de 30 s. O visor só abre
depois do mais lento, e até lá o toque não mostra nada.
Isso quebra o desenho §6.2 ("Foto inteira: só quando a pessoa a abre (toque) ou chega nela na galeria; nunca em lote") e a
própria regra da ficha (`quemCarrega`: a da tela e as vizinhas). No campo, com 3G, o toque fica parado por segundos e gasta
dados móveis com fotos que a pessoa talvez nem veja.
**Pronto quando:** ao tocar, baixa no máximo a foto inteira tocada (e, se quiser, as vizinhas). As outras entram na passagem com o
que já está no aparelho (a inteira já guardada ou a miniatura do cache) ou ficam fora. O visor abre sem esperar as outras.
Um teste em `app/lib/galeria.test.ts` (ou da tela) com um resolvedor que conta as chamadas prova isso.
O contrato do SDK (`galeria.uris` já resolvidas) não muda. Se o dono precisar que o visor resolva cada foto ao chegar nela,
isso pede um campo novo no `PedidoAbrirFoto` (aditivo, engenheiro-software) e fica para outra tarefa.

## 🟡 Corrigir

**Y-1 — Salvar do BKO falhando entre o POST e o envio dos bytes** (`modules/catalogo/web/pages/galeria-produto.tsx:141-146`, dono modulo-catalogo).
A ordem é DELETE das removidas → para cada nova, `POST produtos/:id/fotos` + `PUT /v1/arquivos/:id` → `PUT .../fotos/ordem`.
Ela é obrigatória, porque o POST registra o arquivo (`tx.registrarArquivo`) e só depois o upload completa a linha.
Se falhar no meio com a janela aberta, o Salvar de novo funciona: a lista na tela, o `id` da mídia e o `arquivoId` (gerados no
navegador) são os mesmos, o DELETE repetido dá 200, o POST repetido dá `criado: false` e o PUT dos bytes com o mesmo
sha256 dá 200.
Se a pessoa **cancelar** depois de uma falha no envio dos bytes, fica uma mídia viva com arquivo `aguardando`, sem bytes. Ela
aparece como quadro vazio no BKO e como caixa neutra na ficha do app, e já não pode ser reenviada (abre como "guardada").
**Pronto quando:** a mídia sem bytes recebidos não aparece no GET nem no pull (ou é removida no catch, com um DELETE de
compensação), com teste. Se a escolha for filtrar na API, o filtro vai junto com `comImagem` em `api/galeria.ts` e com o
`SQL_FOTOS_DO_CONTEUDO`.

**Y-2 — URL de blob sem `revokeObjectURL`** (`modules/catalogo/web/pages/galeria-produto.tsx:58`, dono modulo-catalogo).
`useImagemDoServidor` cria `URL.createObjectURL` a cada consulta e nunca revoga. Abrir e fechar a janela de produtos com
muitas fotos (até 99 miniaturas mais as fotos inteiras ampliadas) deixa os blobs presos até a aba fechar.
**Pronto quando:** a URL é revogada quando a consulta sai do cache (ou ao desmontar), de preferência reusando o
`useUrlDoBlob` do Core, que é o mesmo caminho da RD-4062.

## 🟢 Conferido

| Item | Resultado |
|---|---|
| Fronteiras (regra 1) | 🟢 Os dois heads importam só `@macuxi/platform-sdk` (`/react`, `/web`), `@macuxi/ui`, `../../contracts` e `../../domain` do próprio módulo. O visor importa só o SDK e o Core `app` que já usava. |
| Contrato `fotos` e reserva | 🟢 `fotosDaLinha` (`app/lib/galeria.ts:20-31`) valida cada foto com `FotoGaleriaSyncSchema` e descarta a inválida. Ordena por `ordem`. Com `fotos` vazio ou `null` (APK ou servidor antigo), usa a `miniatura` da linha como galeria de uma foto, sem foto inteira. Linha removida = sem galeria. Há teste de todos os casos. |
| Offline (regra 6) | 🟢 A ficha lê `produto_conteudo` do aparelho (`galeriaLocal`, por `produto_id`). As miniaturas só pedem com sinal (`useMiniaturaDaMidia`). Sem sinal, o resolvedor devolve só o que está no disco. O visor mantém a regra do endereço (local abre, rede só com sinal) foto a foto. |
| Idempotência (regra 4) | 🟢 `id` da mídia e `arquivoId` são `crypto.randomUUID()` no navegador e ficam com a foto até o Salvar dar certo. As rotas são idempotentes (ver Y-1). Com 409 `FOTOS_DESATUALIZADAS`, a lista volta a carregar do servidor e mostra o aviso. |
| Permissão e licença (regra 6) | 🟢 Sem `produto.enriquecer` (`podeEditar = podeConteudo`): sem "Adicionar", `draggable=false`, Alt+setas ignorado, ampliar sem Remover nem Tornar principal (`controlesDoAmpliar`). O plano de gravação fica vazio, então nada é enviado. A API revalida perfil e licença em toda rota (revisão da API). O app não tem ação de editar. |
| Log e dado pessoal (regra 8) | 🟢 Nenhum log novo nos dois heads. As URIs `file://` só passam nos parâmetros da rota do visor. |
| Visor sem galeria = T-0200 | 🟢 Sem `galeria`, `aoDeslizar` é `undefined`: `AreaDeslizavel` devolve só o filho e `FotoComZoom` segue igual (a flag `pinca` não muda nada sem deslize). Título e subtítulo continuam e o ⋮ "Trocar foto" fica igual. `rotaDoVisor` e `pedidoDoVisor` sem galeria devolvem os mesmos parâmetros. A galeria inválida cai em "só o `uri`" (`galeriaValida` = regra do SDK + `uriAceita` em todas). |
| Gravação junto com as outras seções | 🟢 `salvarTudo` (`web/pages/catalogo-page.tsx:299-310`) roda Ficha, Cadastro e Fotos em paralelo. Se uma falha, a janela fica aberta, e o Salvar de novo regrava as outras sem efeito duplo, porque todas são idempotentes. Sugestão: depois de gravar as fotos, atualizar `guardadas.current` para o retry não reenviar os bytes. |

## Pareceres do corretor e da marca

- Corretor (RD-4061 a RD-4074, `nuvem/T-0205-corretor-redundancias-telas` fb4afbd8): **nenhum é 🔴** para a engenharia. A
  RD-4062 (blob) e o Y-2 se resolvem juntos.
- Marca (MC-2410 a MC-2415, `nuvem/T-0205-design-de-marca-telas` 0b0c501a): **nenhum é 🔴** para a engenharia.

## Confirmação 0c1e27b3

Head `0c1e27b3` de `nuvem/T-0205-modulo-catalogo-telas`, um commit sobre `767c37ed` (`git diff 767c37ed 0c1e27b3`, 6 arquivos).
Números da sessão do gerente: typecheck dos 3 tsconfig limpo, lint com 0 erros e 1582 testes passando. **Veredito: sem 🔴.**

| Item | Resultado |
|---|---|
| 🔴 tocar baixava todas as fotos (`app/telas/galeria.tsx:44`) | 🟢 Fechado. `enderecosParaVisor` (`app/lib/galeria.ts:77-81`) só chama o resolvedor na foto tocada. As outras vão com a uri `https` que já existe (foto inteira, senão miniatura), sem baixar nada. A que só tem url relativa vira `null`, e o `pedidoDoVisor` a tira e acerta o índice. Há teste de que o resolvedor roda uma vez só. §6.2 respeitado: nada em lote, e o visor busca cada uri de rede só quando ela aparece. |
| Contrato do SDK (`galeria` só com `uri`, `uri === uris[indice]`, 1..99) | 🟢 O `pedidoDoVisor` não mudou. A `galeria` só vai com 2 fotos ou mais e com a tocada resolvida, e `uris[indice]` é o próprio `uri`. São no máximo 99 fotos (`FOTOS_PRODUTO_MAX`). `https://` passa no `uriAceita` do visor. Se a foto tocada não resolver, o app continua abrindo pelo `arquivo_id`. O teste roda `galeriaDoPedido` ≠ `null`. |
| 🟡 Y-2 blob nunca revogado (`web/pages/galeria-produto.tsx:53-77`) | 🟢 Fechado. `useImagemDoServidor` passou a usar `useEffect` com `revokeObjectURL` quando a url muda e quando a tela desmonta. Uma resposta que chega depois da limpeza é descartada (`vivo`), então nenhum blob fica sem revogar. |
| 🟡 Y-1 mídia viva sem bytes depois de falha + Cancelar (`web/pages/galeria-produto.tsx:161-167`) | 🟢 Fechado. `enviarFotoNova` (`web/lib/galeria.ts:133-141`) faz POST, depois PUT dos bytes. Se o PUT falha, manda o DELETE de compensação e repassa o erro original. Se o DELETE também falhar, o erro do envio continua aparecendo. Os testes cobrem criar → bytes → apagar, o caminho feliz e a falha no criar. |

Fica o 🟢 já anotado: atualizar `guardadas.current` depois de gravar, para o retry não reenviar os bytes. Esse ponto não bloqueia.

## Revisão final e113cb13 / 1e03f46a

Heads que vão a merge: `e113cb131adb28e237b0bdafd1b4cd59434c67b0` de `nuvem/T-0205-modulo-catalogo-telas` (`git diff 0c1e27b3 e113cb13`, 2 arquivos) e `1e03f46a78de19dcc4e6af320a777e96d44a8490` de `nuvem/T-0205-engenheiro-apps-visor` (`git diff 9d2a59d2 1e03f46a`, 3 arquivos). Motivo: D3 do testes (as fotos postas pelo BKO, só com url relativa, ficavam fora da galeria). O testes passou 18/18. **Veredito: sem 🔴 nos dois heads.**

| Item | Resultado |
|---|---|
| D3: fotos relativas na galeria (`modules/catalogo/app/lib/galeria.ts:79`) | 🟢 As fotos não tocadas vão com a url da foto INTEIRA (https, senão `/v1/arquivos/<id>`), nunca a `/miniatura`. Só a miniatura do servidor antigo, sem inteira, fica `null` e sai da passagem. A tocada continua sendo a única que passa pelo resolvedor. Teste novo com galeria só de fotos relativas (4 fotos chegam ao visor). |
| Contrato do SDK (`galeriaDoPedido`) | 🟢 Sem mudança no SDK. Com todas as fotos na passagem, `indice` é a posição real e `uris[indice] === uri` (teste confere). Teto de 99 (`FOTOS_PRODUTO_MAX`). A url relativa não é vazia, então a regra do SDK vale como está. |
| Segurança: só `/v1/arquivos/<uuid>` (`apps/mobile/src/lib/visor-foto.ts:46-65`) | 🟢 `URI_ARQUIVO` é ancorado nas duas pontas e exige UUID: `/miniatura`, id fora de UUID, outra rota relativa e `https://host/v1/arquivos/<id>` não viram download com sessão (testes). O id sai minúsculo e o download usa só ele (`baixarArquivoDoVisor`: `api().bytes('/v1/arquivos/' + encodeURIComponent(id))`, na base da API da sessão, `no-store`, teto de 20 MB, 30 s). Uma url arbitrária nunca recebe o token. O `arquivoLocal` monta o nome do arquivo com o UUID, sem risco de sair da pasta. |
| Validação da galeria no visor | 🟢 Toda uri da galeria passa por `uriAceita` antes de abrir. Se o servidor mandar uma url inteira fora do padrão, a galeria toda cai para "só o `uri`" (o comportamento seguro). |
| §6.2 (foto inteira só ao abrir ou chegar nela; nunca em lote) | 🟢 `criarResolvedorDoVisor` (`visor-foto.ts:198`) chama o carregador só para a foto da tela (`app/foto.tsx:39`). O download em andamento é compartilhado, a foto aberta não baixa de novo enquanto o visor está aberto, e a falha não fica guardada. Sem sinal: "Sem internet", sem chamar o carregador. O efeito descarta a resposta que chega depois da troca de foto (`vivo`). |
| §6.2 (guarda em `cache/` e `BYTES_MAX_FOTO_PRODUTO`) | 🟡 Já registrado como D4 (médio, vai ao lote seguinte): o visor guarda em memória (data URI, enquanto está aberto) e usa o teto do visor (20 MB), não o cache de disco nem os 8 MiB da foto de produto. Não bloqueia: não há download em lote, nada fica em disco fora da regra e a sessão é exigida. No D4, ligar ao `services/miniaturas.ts` (`<id>-<versao>.foto`, 30 s) resolve também o peso das data URIs de quem passa por muitas fotos. |
| Fronteiras e log | 🟢 Nenhum import novo fora de `@macuxi/platform-sdk` e do próprio módulo/shell. Nenhum log novo. |

🟢 Sugestão (não bloqueia): em `galeria.ts:79`, aceitar na passagem só https ou `/v1/arquivos/<uuid>` (como no visor) e tirar o resto. Assim uma url estranha tira só a própria foto, e não a galeria inteira.
