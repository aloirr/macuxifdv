# T-0205 — Galeria de fotos do produto: revisão do engenheiro-software (contratos, domínio e API)

> 2026-11-30 · engenheiro-software · head `38c990f8418d4bb7288b9aebe4ca7775a9ed5ffd` de `nuvem/T-0205-modulo-catalogo-api`
> (modulo-catalogo), contra o desenho `docs/desenho/T-0205.md` (`nuvem/T-0205-engenheiro-software-desenho`, 35b7cc23) e o
> CLAUDE.md (regras 1 a 8). Legenda: 🔴 bloqueia · 🟡 corrigir · 🟢 ok/sugestão.
> Registro em `docs/desenho/` (caminho do engenheiro-software; `docs/revisoes/` é do gerente-projetos).
> Revisão por leitura do diff (14 arquivos, +911/−6). Não rodei os testes nesta sessão (sem `node_modules`); o lint, o
> typecheck e os `*.db.test.ts` ficam com o dono na entrega.

## Veredito

**Sem 🔴 · sem 🟡 · 5 🟢.** O head segue o desenho nos §3 e §4. O desvio declarado (POST sempre 201) está aceito, com o
ajuste do desenho registrado abaixo.

## Conferência

| Item | Resultado |
|---|---|
| Fronteiras (regra 1) | 🟢 `api/galeria.ts` importa só `@macuxi/platform-sdk`, `../contracts`, `../domain/galeria` e `./miniatura`. O domínio importa só `../contracts` do próprio módulo. Não lê tabela de outro schema. |
| Regra no domain (regra 2) | 🟢 `domain/galeria.ts` tem funções puras (`ordemDaNovaFoto`, `ordenarGaleria`, `renumerarAposRemocao`), com teste citando RN-CAT-23. A API revalida o teto, a lista e a ordem em toda escrita. |
| Contratos (regra 3) | 🟢 `fotos` é aditivo (`contracts/sync-conteudo.ts:87`, `.nullish().catch(null)`). `ProdutoConteudoSyncSchema` não é `strict`, então o APK antigo descarta a chave e segue com a `miniatura`, que continua sendo a da ordem 1. Os eventos `catalogo.foto.definida@1` (`origem: 'ficha'`) e `catalogo.foto.removida@1` (`motivo: 'removida'`) são reusados sem mudança de schema. A reordenação não publica evento (§4.5). Nenhuma versão nova e nenhuma ADR. |
| Ponto único de escrita | 🟢 Todo `update` de `produto_midia` está em `api/miniatura.ts` (`reordenarFotosProduto` :262, `removerFotoDaGaleria` :283). `galeria.ts` só faz `select`. Toda escrita toca `produto_conteudo` na mesma transação, então o cursor do pull anda. A rota com `mudou = false` não grava nem toca. |
| Reordenação em 2 passos | 🟢 É o SQL do §4.3, com `produto_id` também no passo 2 (mais estrito que o desenho). Há conferência de "nenhuma viva com ordem negativa" e lançamento de erro de programação. Na remoção da principal, a linha aposentada fica com `principal = true`, mas `produto_midia_principal_uk` só olha as vivas: sem colisão. |
| Trava por produto | 🟢 `pg_advisory_xact_lock(hashtext('produto_fotos:'‖tenant‖':'‖produto))` (`miniatura.ts:241`) em POST, DELETE e PUT, e no trabalho do lote (`trabalho-fotos-lote.ts:221`, antes do `savepoint`, uma trava por transação, sem risco de deadlock). Há teste de concorrência para adicionar e reordenar. |
| Idempotência (regra 4) | 🟢 O POST com o mesmo `id` + produto + arquivo devolve `criado: false`, sem ressuscitar a removida. Outro produto ou outro arquivo dá 409 `FOTO_ID_EM_USO`. Um DELETE repetido dá 200. Ids UUID gerados no cliente (`IdUuid` no contrato). |
| Tenant / RLS (regra 5) | 🟢 Tudo roda em `ctx.comTenant`, com `tenant_id` explícito nos SQL de escrita e de lista. Há teste "tenant B não vê nem altera" e teste do pull de B. Sem migração (§5 do desenho), então nenhuma tabela nova. |
| Licença, perfil e escopo (regra 6) | 🟢 A plataforma confere a licença do catalogo, com teste 403 `MODULO_INATIVO`. A leitura usa `produto.consultar` e as escritas `produto.enriquecer`, com teste 403 para o perfil sem enriquecer (o promotor nunca escreve). `carteira: 'nao_se_aplica'`, como no desenho. |
| Log e dado pessoal (regra 8) | 🟢 Nenhum log novo. A auditoria grava só ids de mídia e ordens. Fixtures sem dado pessoal. |
| Erros | 🟢 422 `RN-CAT-23` (`ErroRegraNegocio`, com `max` em `detalhes`), 409 `FOTOS_DESATUALIZADAS` / `FOTO_ID_EM_USO` (`ErroHttpModulo`), 404 `FOTO_NAO_ENCONTRADA` / `PRODUTO_NAO_ENCONTRADO`. Textos curtos, do problema e da ação (os textos finais são da simulação). |
| Pull | 🟢 `SQL_FOTOS_DO_CONTEUDO` (`miniatura.ts:54`) é o do §4.4, com as constantes do contrato interpoladas e `versao` por `created_at`+id (não muda ao reordenar). Há teste. |

## Desvio declarado — POST sempre 201: aceito, com ajuste no desenho

O SDK só aceita `status` estático na `RotaModulo`. Por isso o POST responde **201 também no reenvio**, e o reenvio se
reconhece por `criado: false` no corpo. Isso não quebra nenhum cliente: o BKO (C5) ainda não existe, e o padrão do projeto
para o reenvio já é ler `criado`. Ajuste a fazer no desenho, §4 (tabela) e §4.1 passo 2:
"`POST` → `201 { id, criado }`; o reenvio do mesmo `id` responde `201` com `criado: false`". Não é preciso mudar o SDK.
Status dinâmico só se algum cliente precisar do 200, com tarefa própria. O ajuste fica pendente para o branch do desenho
(`nuvem/T-0205-engenheiro-software-desenho`) antes do merge dele.

## Achados 🟢 (sugestões; não seguram o lote)

1. **`modules/catalogo/api/galeria.ts:119` (modulo-catalogo).** O `select ... where id = $1` do reenvio passa pela RLS. Um
   `id` de mídia que já exista em **outro tenant** não aparece e cai no `insert`, que dá 23505 em `produto_midia_pkey` (a PK é
   só `id`). O resultado é **500** no lugar de 409. Com UUID v4 gerado no aparelho, isso só acontece com um cliente forjado,
   e nada vaza além de "erro". Sugestão: tratar 23505 `produto_midia_pkey` como 409 `FOTO_ID_EM_USO`. O mesmo vale para o
   `registrarArquivo` com um `arquivo_id` de outro tenant, se a plataforma também devolver 500 nesse caso. Pode entrar num
   lote seguinte.
2. **`modules/catalogo/api/galeria.ts:152` e `:158` (modulo-catalogo).** O DELETE devolve `id` = **produto**, não a mídia
   removida. Segue o padrão da `foto-principal` (`rotas.ts:472`) e o desenho não fixava qual id. Se o BKO (C5) precisar do
   id removido, troque por `midiaId` agora, antes de ter cliente.
3. **`modules/catalogo/api/rotas.ts:455` (`PUT produtos/:id/foto-principal`, modulo-catalogo).** A rota antiga não pega a
   trava da galeria. Se ela correr junto com uma reordenação no mesmo produto, uma das duas pode cair com 500 (o único da
   ordem ou a conferência de ordem negativa). O desenho manteve a rota "como está" e nenhuma tela a usa. Sugestão: chamar
   `travarFotosDoProduto` também nela (uma linha) para que todas as escritas fiquem sob a mesma trava.
4. **`modules/catalogo/domain/galeria.ts` `ordemDaNovaFoto` (modulo-catalogo).** Vai além do desenho, e para melhor: se a
   maior ordem já é 99 (buraco do lote) e há menos de 99 fotos, usa o primeiro buraco em vez de recusar. Combina com a
   RN-CAT-23 ("até 99 fotos"). Levo a frase para o §3.3 do desenho junto com o ajuste do 201.
5. **`modules/catalogo/contracts/sync-conteudo.ts:87` (modulo-catalogo; app em C4).** O `.catch(null)` vale para a lista
   inteira: **uma** foto inválida (ex.: url externa `http://`, sem `s`) zera a galeria da linha, e o app cai na `miniatura`.
   O desenho aceitou isso ("inválida vira null e não derruba a linha"), mas a `galeriaLocal` do §6.1 ("descarta a inválida")
   não vai ver item a item se a linha chegar já sem `fotos`. Sem ação agora. Se o Alexandre pedir tolerância por foto,
   troque por um `preprocess` que filtra os itens válidos.

Redundância vista (fica com o corretor-redundancias): `comTenantGravando` e `produtoOu404` em `galeria.ts:77-88` repetem
os auxiliares que já existem dentro de `criarRotasCatalogo` (`rotas.ts:254`). Exportar os de `rotas.ts` eliminaria a cópia.

## Pendências fora deste head (desenho §8)

C4 (app), C5 (BKO), E1 (shell, engenheiro-apps), B1 (doc do banco), T1 (testes), a RN-CAT-23 no doc 03 (gerente) e o
parecer do corretor-redundancias. A revisão final da T-0205 acontece quando elas chegarem.

## Revisão 8ae2cf50

> 2026-11-30 · engenheiro-software · head `8ae2cf50861c04ad134e63116f2dd52e9381237f` de `nuvem/T-0205-modulo-catalogo-api`
> (modulo-catalogo), contra o desenho `docs/desenho/T-0205.md` (225ba6cb). Diff de `38c990f8..8ae2cf50` (2 commits do dono e
> 1 merge do `main`; todos os commits do dono com `Agente: modulo-catalogo`).
> **Rodado na sessão:** `pnpm install` (ok); `pnpm --filter @macuxi/catalogo typecheck` (0, os 3 tsconfig); `pnpm --filter
> @macuxi/catalogo test` com o Postgres local (`db/scripts/pg-local.sh --subir`, `MACUXI_PG_EXIGIR=1`): 125 arquivos e
> 1641 testes passam (1 pulado, o de desempenho da busca), com `api/galeria.db.test.ts` (18) e `api/miniatura.db.test.ts`
> (5) rodando de verdade; lint sem erro (2 avisos antigos, fora do diff); `node scripts/ci/grafo-turbo.mjs` 0;
> `coord verificar modulo-catalogo --base origin/main` sem violação.

### Veredito

**Sem 🔴 · sem 🟡 · 2 🟢 novas.** As 5 🟢 da revisão anterior foram tratadas, e a redundância de `galeria.ts` saiu.

### As 🟢 anteriores

| # | Item | Resultado |
|---|---|---|
| 1 | 409 `FOTO_ID_EM_USO` com id de outro tenant | 🟢 Feito. `galeria.ts:125-130` troca o 23505 de `produto_midia_pkey` por 409, com o mesmo texto do mesmo tenant (nada vaza). Teste `galeria.db.test.ts:267` (tenant B usa o id de A). |
| 2 | DELETE devolve o id da mídia | 🟢 Feito. `galeria.ts:153` (reenvio) e `:159` devolvem `midiaId`. Testes em `galeria.db.test.ts:200`. |
| 3 | Trava no `PUT foto-principal` | 🟢 Feito. `rotas.ts:460` chama `travarFotosDoProduto` depois do 404 e antes do `registrarArquivo`; todas as escritas de foto do produto ficam sob a mesma trava. |
| 4 | Buraco na ordem 99 | 🟢 Mantido e testado: `domain/galeria.test.ts:25` ("menos de 99 fotos mas a última na ordem 99 usa o primeiro buraco"), além de 98 → 99 e 99 → `null`. A frase entra no §3.3 do desenho. |
| 5 | Foto inválida sai sozinha | 🟢 Feito. `contracts/sync-conteudo.ts:91-96`: cada item é `nullable().catch(null)` e o `transform` filtra; a linha e as outras fotos seguem; acima de 99 a lista vira `null`. Testes em `contracts/galeria.test.ts:24-27`. |

### `api/escrita.ts` (novo, compartilhado)

🟢 `criarComTenantGravando(aposGravar)` e `produtoOu404(repo, id)` saem de `rotas.ts` e de `galeria.ts` para um lugar só,
com o mesmo comportamento (descarta o retrato no `finally`, depois do commit). Importa só `@macuxi/platform-sdk` e o tipo do
`repositorio` do próprio módulo: dentro da fronteira. Os imports mortos (`ClienteBanco`, `TransacaoTenant`, `ContextoBase`)
saíram. O payload de `catalogo.foto.removida@1` também ganhou um construtor único (`miniatura.ts`, `fotoRemovida`) e o JSON
da miniatura (`sqlJsonMiniatura`) serve à principal e à galeria, sem mudar o SQL gerado (testes de `miniatura.test.ts`).

### Os dois limites

| Limite | Valor | Fonte | Resultado |
|---|---|---|---|
| Envio pelo BKO | 2 MiB | `BYTES_MAX_ENVIO_FOTO_PRODUTO = LIMITE_ARQUIVO_BYTES` (`sync-conteudo.ts:56`; `platform-sdk/src/arquivos.ts:18`) | 🟢 Uma fonte só, a do `PUT /v1/arquivos/:id`. |
| `bytes_max` do pull | 8 MiB | `BYTES_MAX_FOTO_PRODUTO = LIMITES_ZIP_TETO.bytesEntradaMax` (`sync-conteudo.ts:58`; `platform-sdk/src/zip.ts:26`) | 🟢 Uma fonte só; cobre a foto do lote por ZIP (a maior que a guarda aceita para foto de produto) e é ≥ o envio (teste `galeria.test.ts:13-15`). Interpolado no `SQL_FOTOS_DO_CONTEUDO` e validado no `FotoGaleriaSyncSchema` (`max`). |

`FOTOS_PRODUTO_MAX = FOTO_LOTE_ORDEM_MAX` também passa a ter uma fonte só. O contrato importar do `@macuxi/platform-sdk`
segue o padrão dos outros contratos do catálogo (`entidades.ts`, `eventos.ts`, `fotos-lote.ts`).

### Achados 🟢 novos (sugestões; não seguram o lote)

1. **`modules/catalogo/api/galeria.ts:66` (modulo-catalogo).** `url_miniatura: montarUrlMiniatura(...) ?? ''` pode devolver
   `''`, que o contrato `FotoProdutoBko.url_miniatura` (`contracts/rotas.ts:210`, `min(1)`) recusa. Só acontece com mídia
   sem `arquivo_id` e sem `url`, que a galeria não cria. Antes era sempre string. Sugestão: filtrar essa linha em
   `fotosVivas` ou manter o fallback antigo; sem pressa.
2. **`modules/catalogo/contracts/sync-conteudo.ts:94` (C4, app).** Com todas as fotos inválidas, `fotos` chega `[]` (não
   `null`). Na `galeriaLocal` do app, `[]` com `miniatura` presente deve cair na `miniatura` como galeria de uma foto, igual
   ao `fotos` ausente. Fica como critério para o C4.

`BYTES_MAX_ENVIO_FOTO_PRODUTO` ainda não tem uso em produção (só no teste); o consumidor é o BKO (C5).
