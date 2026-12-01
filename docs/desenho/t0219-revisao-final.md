# T-0219 — Revisão final do engenheiro-software (link fixo do APK; destino APK/Play Store, PS3)

> 2026-11-30, ~20h50 (Manaus) · engenheiro-software · rodada única (só 🔴 segura; 🟡 e 🟢 vão ao lote seguinte).
> Referência: `docs/desenho/T-0219.md` e ADR 0086 (`nuvem/T-0219-engenheiro-software-desenho` @ d8cf2bb0).
> Parecer do corretor (RD-4039 a RD-4046, sem 🔴) em `nuvem/T-0219-corretor-redundancias-parecer`: não repetido aqui.

## Heads revisados
| Branch | Head | Dono | Comparado com |
|---|---|---|---|
| `nuvem/T-0219-modulo-core-dominio` | 9d3d572e | modulo-core | SDK bc946bbe |
| `nuvem/T-0219-modulo-core-link-fixo` | e46e8dfb | modulo-core | domínio |
| `nuvem/T-0219-testes-link-fixo` | 1213e857 (commit 1631bb8e) | testes | link-fixo + API |
| `nuvem/T-0219-engenheiro-software-sdk` | 93a21633 | engenheiro-software | coerência ponta a ponta |
| `nuvem/T-0219-engenheiro-software-api` | ceb5ea4b | engenheiro-software | coerência ponta a ponta |

## Como conferi
- **Testes de banco da API** (passo 2b) no ceb5ea4b: Postgres 16.15 local da sessão (`db/scripts/pg-local.sh`, 5432 e 5433),
  Node 24.22, `MACUXI_PG_EXIGIR=1` (nada pula): `apps/api` inteiro **102/102 arquivos, 1063/1063 testes**, dos quais os
  23 arquivos de banco (`*.banco.test.ts` e `banco.test.ts`) com 94 testes. Inclui `destino-app.test.ts` (subida recusa
  `MACUXI_APP_DESTINO_*` inválido) e `rota-publica-redireciona.test.ts`. Nenhuma correção foi preciso; o head da API não mudou.
- No head do `testes` (1213e857, que junta domínio, link-fixo, SDK e API): `typecheck` de `@macuxi/core`,
  `@macuxi/platform-sdk` e `api` 3/3; `pnpm fronteiras` sem aviso novo nos arquivos da T-0219 (os 23 avisos são antigos);
  Core `link-fixo-app` (domain e api), `novidades-apps` e `app-atualizacao` 66/66.

## Veredito: **LIBERADO, sem 🔴.**

### Conferência contra o desenho e a ADR 0086
- **Fronteiras**: `modules/core/domain/link-fixo-app.ts` importa só `@macuxi/platform-sdk` e os `contracts` do Core;
  `apps/api` usa `destinoDoLinkFixo` pela reexportação de `@macuxi/core/api` e o tipo de `@macuxi/core/contracts`, nunca o `domain`.
- **Regra no domínio com RN-CORE-67**: `varianteDoLinkFixo`, `linkDoAppNaPagina`, `LIMITE_LINK_FIXO_APP`, `urlDaLojaDoApp` e
  `destinoDoLinkFixo` são puras, com teste citando a RN e os casos do §6 (host, porta, usuário, fragmento, `id` da outra
  variante, parâmetro extra, 300 caracteres). A API revalida a cada clique e recusa subir com valor inválido.
- **Rota pública**: `acessoSemTenant` (`comTenant` lança), `ctx.cabecalhos` vazio, sem e-mail; `no-store` desde o `onRequest`
  (vale no 404, 429 e 503 e no `HEAD`); `Referrer-Policy: no-referrer`; limite 60 por IP e app em 5 min; corpo vazio.
- **Sem redirecionamento aberto**: o `Location` da loja é a forma canônica montada de `PACOTE_ANDROID_APP`, não o texto
  configurado; o do APK vem da porta de pacotes; e a API ainda exige `urlDePacoteValida` (senão 500 sem o valor).
- **Sem URL assinada em log**: a rota não loga o `local`; o 500 de configuração leva mensagem fixa; o teste LF-05 varre o log
  em `trace` atrás da URL e do `X-Amz-Signature` e confere zero linhas de `core.app_download_link`/`core.app_apk_link`.
- **Sem dado de cliente**: o link não leva tenant, token nem parâmetro; dois tenants recebem o mesmo `link` (teste multi-tenant).
- **Destino PS3**: `loja` não toca em `ctx.pacotes` (teste com porta espiã que lança: zero chamadas); o destino é por app;
  `app-destino.env` só na `api`, `required: false`, nunca reescrito pelo `implantar.sh` (que loga só `apk`/`loja`).
- **`app/apk` sempre APK**: `rotaApkProprio` chama `assinarApkVigente(ctx.pacotes, variante)` e ignora o destino; coberto com
  destino `loja` no `tests/` e no teste do Core.
- **Contrato**: `NovidadeDoAppSchema` troca `baixavel` por `link` (único consumidor é a página do Core); `apk_url` do contrato
  antigo = link fixo; saíram `POST /v1/core/apps/download`, `GET /v1/app/atualizar`, `ROTA_APP_ATUALIZAR`,
  `ConsultaAppAtualizarSchema` e os contratos de `apps-download`, sem consumidor sobrando no repositório.

### Ponto aberto pelo corretor: `MACUXI_API_URL_PUBLICA` com `@`
**🟡 (não segura).** `urlApiPublicaDoAmbiente` (`apps/api/src/app-versao.ts:74`) aceita `https://x@host`, e `linkFixoDoApp`
(`packages/platform-sdk/src/app-versao.ts:44`) lança: com a variável assim, `GET /v1/core/apps/novidades` (admin licenciado) e o
contrato antigo de `GET /v1/app/versao` dariam 500. Não é 🔴 porque só a configuração do servidor chega lá (nenhuma entrada
externa), a produção não define a variável (vale `URL_API_PUBLICA_PADRAO`), e a falha é fechada: 500 sem detalhe, sem link
errado nem vazamento. Correção (dono: engenheiro-software, junto com o RD-4040): uma regra só no SDK, usada pelo
`linkFixoDoApp` e pela API, e a API passa a **recusar subir** com `MACUXI_API_URL_PUBLICA` inválida (como as outras
variáveis), em vez de cair em silêncio no padrão.

## Achados
| ID | Gravidade | Onde | Dono | Correção |
|---|---|---|---|---|
| ES-0219-1 | 🟡 | `apps/api/src/app-versao.ts:74` × `packages/platform-sdk/src/app-versao.ts:44` | engenheiro-software | O ponto acima: regra única no SDK e subida recusada com base inválida (fecha também o RD-4040). |
| ES-0219-2 | 🟡 | `packages/platform-sdk/src/pacotes.ts:33-42` (SDK 93a21633) | engenheiro-software | `VALIDADE_LINK_APP_S` e `validadeDoLinkS` ficaram `@deprecated` sem nenhum consumidor depois do passo 5 (o `apps-download-t0190.test.ts` saiu); o §3.3 manda tirar: sair no lote seguinte, com a nota da ADR 0074. |
| ES-0219-3 | 🟢 | `modules/core/api/link-fixo-app.ts:49` (e46e8dfb) | modulo-core | A chave do limite usa o parâmetro cru (qualquer texto de até 20 caracteres abre uma janela própria); usar `varianteDoLinkFixo(v) ?? '-'` deixa uma janela por app e uma só para os 404. |

## Pendências fora desta revisão
- Passo 2c (`app-destino.yml`) e passo 4 (engenheiro-apps: teste de `PACOTE_ANDROID_APP` × `app.config.ts`) não foram revisados
  aqui; sem o 2c, o destino fica `apk`.
- Recados dão 403 nesta sessão: os achados vão na resposta ao gerente-projetos.
