# T-0218 — Página "Apps Macuxi" no BKO: revisão final do engenheiro-software (parte 1)

> 2026-11-30 · engenheiro-software · contra o desenho `docs/desenho/T-0218.md` (branch `nuvem/T-0218-engenheiro-software-sdk`),
> RN-CORE-67, o CLAUDE.md (regras 1 a 8) e `origin/main` 9146fe7a. Rodada única: só 🔴 segura o merge; 🟡 e 🟢 vão ao lote do fim do dia.
> Legenda: 🔴 bloqueia · 🟡 corrigir · 🟢 ok/sugestão. A parte 2 (Core, `nuvem/T-0218-modulo-core-novidades`) está no fim deste arquivo.
> Registro em `docs/desenho/` (caminho do engenheiro-software; `docs/revisoes/` é do gerente-projetos).

## Veredito por SHA

| Branch | SHA | Dono(s) | Resultado |
|---|---|---|---|
| `nuvem/T-0218-engenheiro-software-sdk` | 06bc910e | engenheiro-software | válido (sem auto-revisão) |
| `alexandre/T-0218-qr` | 4e7161c7 | designer-ux + engenheiro-software | aprovado · sem 🔴 · 2 🟡 |
| `nuvem/T-0218-engenheiro-apps-url` | 153d1f8e | engenheiro-software (2 commits do SDK) + engenheiro-apps | código ok; **não vira PR próprio**: entra no portal (ver "Ordem") |
| `nuvem/T-0218-engenheiro-apps-portal` | fe9b79c7 | engenheiro-apps | aprovado · sem 🔴 · 1 🟡 (resolvido junto com o url) |
| `nuvem/T-0218-testes-apps` | 37a9cb09 | testes | **🔴 1** · 1 🟡 |

Todos entram no `origin/main` 9146fe7a sem conflito, cada um sozinho (`git merge-tree`). Entre si, o único conflito é
portal × url em `apps/web/lib/conector-download.ts`. Os demais pares (portal × QR, portal × testes) não conflitam.

## Conferências

- **Fronteiras**: `packages/ui` só ganha `qrcode-generator` (sem dependências); `apps/web` importa `urlDePacoteValida` de
  `@macuxi/platform-sdk` (já é dependência do shell). Nenhum módulo importa fora de `packages/*` e `contracts`. Os testes de
  integração importam só o tipo `VersoesApp` de `apps/api/src/app-versao` (padrão que já existe em `tests/`).
- **Segurança**: nenhuma rota de API nova nestes branches (nenhum arquivo de `apps/api` nem de `modules/*/api`). Os PNGs de
  `apps/web/public/marca/` são estáticos e públicos por natureza (ícones de marca), com `marca` em `PREFIXOS_RESERVADOS`.
  O `QrCodigo` não loga nem envia a URL (gera no navegador, `<svg>` sem `dangerouslySetInnerHTML`). O portal deixa de chamar
  `POST /v1/core/apps/download`; a rota continua com `app.baixar`, licença e auditoria sem URL (desenho §2.4).
- **`urlDePacoteValida` antes de href/QR**: no portal, o `href` do Conector segue o `refine` da resposta (hoje com a função
  local, depois com a do SDK). Na página `/apps`, a checagem antes do `href` e do QR fica para a parte 2 (Core).
- **Código morto (desenho §4.2)**: o portal remove `cartao-apps.tsx` e o teste, `DOWNLOAD_APPS`, `textosDoApp`,
  `TEXTOS_CARTAO_APPS`, o ramo `sem-licenca`, `ROTAS_PORTAL.appDownload`, o caso do `portal-falso.ts` e os imports do Core.
  O `useLinkDoPacote` deixa de ser exportado. `grep "apps/download\|APP_SEM_LICENCA" apps/web` no head do portal: nada.
  Sobra só `LinkDownloadAppResposta`, que existe no url e não no portal; ele some ao juntar os dois (abaixo).
- **ADR 0085**: número livre no `origin/main` e em todos os branches remotos (a 0084 é de outro branch).
- **Não rodei** lint, typecheck nem testes desta rodada: a sessão está sem `node_modules`. Fica como premissa o que os donos
  declararam nas entregas. O CI do PR confere o build.

## Achados

### 🔴 (segura o merge)

1. **`tests/e2e/web/portal-01b-04-api.spec.ts` (caso "04 Apps (T-0218)"), testes.** O teste espera
   `toHaveText('Apps Macuxi')` no `empresa-pagina.apps`. O portal fe9b79c7 mostra **"Baixar os apps"** (parecer UX 1 e 2;
   `aba-empresa.tsx`). Com os dois no `main`, o teste cai na suíte da versão.
   - **Correção**: trocar o texto esperado e o título do teste para "Baixar os apps".
   - **No `docs/testes/T-0218.md`**:
     - a linha P-07 também cita "Apps Macuxi";
     - o cabeçalho cita o portal `a7cef9c9`: passar para `fe9b79c7`.

### 🟡 (lote do fim do dia)

1. **`packages/ui/src/web/icons.tsx` (QR), designer-ux.** `export const IconAlert =(p: IconProps)`: sem o espaço depois do
   `=`, o que mexe numa linha que a tarefa não precisava tocar. Volte ao `export const IconAlert = (p: IconProps)` de antes.
2. **`packages/ui/package.json` (QR), designer-ux.** O `"qrcode-generator": "^2.0.4"` não segue a ADR 0085 §1, que pede
   **versão fixa**. O lockfile prende a 2.0.4, mas a faixa `^` deixa entrar uma minor nova na próxima atualização do lock. Troque
   por `"2.0.4"`. Se o designer-ux preferir manter a faixa, ele avisa o engenheiro-software, que ajusta o texto da ADR.
3. **`apps/web/lib/conector-download.ts` (portal), engenheiro-apps.** O `urlDeDownloadValida` local fica duplicado com o
   `urlDePacoteValida` do SDK assim que o SDK entra. Resolve-se ao absorver o url no portal (ver "Ordem").
4. **`tests/e2e/bko/apps-macuxi-t0218.spec.ts` (`test.fail` AP-05, D1), testes.** Quando a correção do D1 do Core entrar, o
   `test.fail` fica vermelho. Por isso o branch do testes só vai ao `main` **depois** do Core, já com `test` no lugar do
   `test.fail`, conferido contra o head corrigido do Core.

### 🟢

- `urlDePacoteValida` pura, sem `process.env`, com teste de `javascript:`, `data:`, `ftp://localhost` e texto vazio.
- `QrCodigo` com cor só por token, quiet zone de 4, `null` para texto vazio ou longo demais, e teste sem `react-dom`.
- No portal, o super-admin fica sem o link (desenho §4.3). A premissa ainda precisa da confirmação do Alexandre pelo gerente.

## Ordem de merge

1. **SDK** (`nuvem/T-0218-engenheiro-software-sdk`, 06bc910e, squash).
2. **QR** (`alexandre/T-0218-qr`, 4e7161c7, merge sem squash: dois donos, um commit por dono).
3. **Portal + url juntos.** O `nuvem/T-0218-engenheiro-apps-url` **não vira PR**.
   - O url nasceu sobre o SDK. Depois do squash do SDK, os commits `b186f546`/`06bc910e` (engenheiro-software) continuam em
     `origin/main..HEAD`, e o PR cairia em "agente ambíguo". Além disso, o url conflita com o portal no mesmo arquivo.
   - Por isso o engenheiro-apps:
     1. junta o `main` (já com o SDK) no portal, por merge;
     2. aplica no `apps/web/lib/conector-download.ts` do portal a troca do 153d1f8e: importa `urlDePacoteValida` do SDK,
        cria o `linkValido` no `refine` do `LinkDownloadConectorResposta` e apaga a função local e o teste dela em
        `conector-download.test.ts`;
     3. fecha o branch url.

     Fica um dono só, e o `LinkDownloadAppResposta` do url não volta.
4. **Core** (`nuvem/T-0218-modulo-core-novidades`), depois da parte 2 desta revisão.
   - *Preferível*: o Core vir **antes** do portal, para o `main` nunca ter o link "Baixar os apps" apontando para um `/apps`
     que ainda não existe, nem ficar sem nenhum download dos apps.
   - A ordem proposta (portal antes do Core) também serve, desde que os dois saiam na mesma versão: o `producao-liberar`
     é por versão.
5. **Testes** (`nuvem/T-0218-testes-apps`), com o 🔴 1 corrigido e o `test.fail` do D1 trocado por `test` (🟡 4).

---

# Parte 2 — Core (`nuvem/T-0218-modulo-core-novidades`, head b3ae9fa0)

> 2026-11-30 · engenheiro-software · só os commits do modulo-core: 6d33a013, 908c5d3d, 3c54c570 e b3ae9fa0. O merge 577e77a2
> traz o SDK e o QR, já revistos na parte 1. Conferido contra o desenho `docs/desenho/T-0218.md` §1 a §5 e contra a parte 1.
> Base nova: o `origin/main` andou para b9e3e60c (#918, v1.0.44 conjunto).

## Veredito

| Branch | SHA | Dono | Resultado |
|---|---|---|---|
| `nuvem/T-0218-modulo-core-novidades` | b3ae9fa0 | modulo-core | **aprovado** · sem 🔴 · 2 🟡 · condição de merge na "Ordem" (abaixo) |

## Conferências

- **Fronteiras**: o Core importa só `@macuxi/platform-sdk` (`VARIANTES_APP`, `versaoAppValida`, `urlDePacoteValida`,
  `NOME_APP_VARIANTE`, `pode`), `@macuxi/ui/web`, `next/link`, React e React Query, além dos próprios `contracts`, `domain` e `lib`.
  Nenhum import de outro módulo, nenhuma tabela nova, nenhum SQL novo.
- **Contrato e JSON**: `NovidadesAppsArquivoSchema` (`modules/core/contracts/novidades-apps.ts`) é `.strict()`, com versão
  `X.Y.Z`, data `AAAA-MM-DD`, limites 60/140/160/12 e `superRefine` de ordem decrescente sem repetição, como no desenho §1.
  `modules/core/api/novidades-apps.ts:12` faz o `parse` na carga do módulo (falha fechada). O JSON de b3ae9fa0 (1.0.44 e 1.0.43)
  passa pelo esquema. `resolveJsonModule` está na base e a API roda em `tsx` (Dockerfile `node --import tsx`, `COPY . .`).
- **Rota `GET /v1/core/apps/novidades`**: `superficie: 'bko'`, `carteira: 'nao_se_aplica'`, `semCache`, sem `acao` e sem
  `superAdmin` (super-admin 401, vendedor/promotor/supervisor 403 `PERFIL_SEM_BKO` pela plataforma). Sem rota pública nova.
  O `POST apps/download` não mudou. A rota não assina URL nem audita.
- **Licença e permissão (RN-CORE-67)**: a precedência permissão → licença → pacote está em `motivoDoApp` (domain). Quem não
  tem `app.baixar` não dispara a consulta de licença. A licença é a do tenant da sessão, e o teste multi-tenant cobre isso.
- **`urlDePacoteValida` antes do `href` e do QR**: `janela-link.tsx:41-44`. A resposta passa por `LinkDownloadAppSchema.safeParse`
  e pela checagem do SDK (HTTPS obrigatório em produção). Se falhar, vira o estado `falha` e a URL não chega ao `<a>` nem ao `QrCodigo`.
- **URL assinada nunca guardada nem em log**: a URL fica só no estado React enquanto a janela está aberta. Fechar descarta
  (`pedido.current++` e `setAberta(null)`). Não há `localStorage`, cache do React Query (a geração não é `useQuery`), `console` nem log.
- **1 POST por clique**: a geração está no handler `gerar` (`apps-macuxi-page.tsx`), não num `useEffect`. O contador `pedido`
  descarta a resposta de uma janela já fechada. O teste "cada geração faz exatamente 1 POST" cobre isso.
- **`maiorVigente` / `divisaoDasVersoes` no domain**: estão em `modules/core/domain/novidades-apps.ts`, com testes do D1
  (vigente 1.0.45 sem entrada: sem "O que mudou", e a 1.0.44 em "Versões anteriores"). `versoesVisiveis` reaproveita `maiorVigente`,
  e `ORDEM` deu lugar a `VARIANTES_APP` do SDK.
- **`lancamentosDeApps` para a T-0217**: está no domain e é exportado pelo `domain/index.ts`. Tem `id` estável
  `apps.lancamento.<versao>`, só versões visíveis, a mais nova primeiro, e teste.
- **Código morto**: nada. Todas as exportações de `web/lib/apps-macuxi.ts` e de `janela-link.tsx` têm uso. `CAMINHO_APPS` sai
  pelo `web/index.ts` para o portal.
- **`inicio-bko-page.tsx`**: 3 linhas (um import, `<LinhaAppsInicio />` logo depois de "Precisa de você" e uma linha em branco).
  Diff mínimo, fora da área de alertas (desenho §5).
- **Conflitos**: o Core não conflita sozinho com o `origin/main` b9e3e60c: `modules/core/api/index.ts` e `domain/index.ts` se juntam
  sem conflito. Os dois conflitos de `git merge-tree` vêm do SDK e do QR (ver "Ordem").
- **Não rodei** lint, typecheck nem testes: a sessão está sem `node_modules`. Fica como premissa o que o modulo-core declarou na
  entrega. Com a base nova (#918 mexeu em 51 arquivos, entre eles `modules/core`), o typecheck precisa rodar de novo depois de juntar o `main`.

## Achados

### 🔴

Nenhum.

### 🟡 (lote do fim do dia, modulo-core)

1. **`modules/core/web/components/apps-macuxi/apps-macuxi.test.tsx` ("gerar link").** Falta o caso da URL insegura. Acrescente:
   `api` resolve um link com `url: 'javascript:alert(1)'` (e outro com `http://` e `NODE_ENV=production`), e `gerarLinkDoApp`
   devolve `{ fase: 'falha', falha: { texto: TEXTO_LINK_INVALIDO } }`. É a garantia de segurança da página e hoje não tem teste.
2. **`modules/core/api/novidades-apps.test.ts`.** O desenho §6 (item 4) pede 401 sem token, 401 do super-admin e 403
   `PERFIL_SEM_BKO`. O teste confere só a configuração da rota (sem `acao` e sem `superAdmin`), e o bloqueio fica com a plataforma.
   Se a suíte `tests/` do testes (AP-*) já cobre esses três casos contra a API real, cite o caso no comentário do teste. Se não cobre,
   peça ao testes por recado.

### 🟢

- `lancamentosDeApps` repete o literal `'/apps'`, que já existe em `CAMINHO_APPS` (o domain não importa `web`). Se a T-0217
  precisar, mova a constante para `contracts`.
- `web/lib/apps-macuxi.ts` importa `../../domain/novidades-apps`, enquanto a página importa `../../../domain` (o índice).
  Padronize pelo índice.
- A prop `inicial` de `AppsMacuxiView` existe só para teste. Não pesa, mas pode virar um parâmetro do teste.
- O destaque sem `destaque` na entrada mostra "Versão X" (parecer UX), não a frase do desenho §3. O desenho fica com a decisão da UX;
  o engenheiro-software atualiza o §3 no próximo lote do desenho.

## Ordem de merge (substitui a da parte 1)

O `main` andou para b9e3e60c. **O SDK e o QR passaram a conflitar com ele**:
- o SDK em `docs/decisoes/README.md`, porque a #918 acrescentou as ADRs 0078 a 0080 no fim da tabela. É conflito trivial: fica a
  linha da 0085 depois da 0080. A 0085 continua livre;
- o QR em `packages/ui/src/web/index.ts`, onde a #918 acrescentou 15 linhas.

Cada dono junta o `main` no próprio branch **por merge, sem rebase**.

**Condição nova: o SDK entra por merge SEM squash.** O branch do Core contém os commits do SDK (b186f546 e 06bc910e) pelo merge
577e77a2. Se o SDK sair por squash, esses SHAs não chegam ao `main`, continuam em `origin/main..HEAD` do Core e o PR do Core cai em
"agente ambíguo", como o url na parte 1. O QR já ia sem squash. O SDK tem um dono só e os dois commits trazem
`Agente: engenheiro-software`, então o `verificar --por-commit` passa.

1. **SDK** (`nuvem/T-0218-engenheiro-software-sdk`): junta o `main` e entra por merge sem squash.
2. **QR** (branch conjunto `T-0218-qr`): junta o `main` e entra por merge sem squash (dois donos, um commit por dono).
3. **Core** (`nuvem/T-0218-modulo-core-novidades`):
   - junta o `main` (já com o SDK e o QR);
   - confere `git log origin/main..HEAD` só com commits `modulo-core` e de merge, e `verificar --por-commit` com 0;
   - roda o typecheck e os testes na sessão;
   - entra por squash (um dono).

   Vem **antes** do portal, para o link "Baixar os apps" nunca apontar para um `/apps` que não existe.
4. **Portal + url juntos** (engenheiro-apps), como na parte 1, item 3, sobre o `main` com o Core.
5. **Testes** (`nuvem/T-0218-testes-apps`), com o 🔴 1 da parte 1 corrigido e o `test.fail` AP-05 (D1) trocado por `test`,
   conferido contra o Core b3ae9fa0, que já corrige o D1.

Os 🟡 da parte 2 vão no lote do fim do dia e não seguram o merge.
