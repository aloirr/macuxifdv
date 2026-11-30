# T-0218 — Página "Apps Macuxi" no BKO: revisão final do engenheiro-software (parte 1)

> 2026-11-30 · engenheiro-software · contra o desenho `docs/desenho/T-0218.md` (branch `nuvem/T-0218-engenheiro-software-sdk`),
> RN-CORE-67, o CLAUDE.md (regras 1 a 8) e `origin/main` 9146fe7a. Rodada única: só 🔴 segura o merge; 🟡 e 🟢 vão ao lote do fim do dia.
> Legenda: 🔴 bloqueia · 🟡 corrigir · 🟢 ok/sugestão. A parte 2 (Core, `nuvem/T-0218-modulo-core-novidades`) vem depois.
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
