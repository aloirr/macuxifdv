# Build do APK (Campo e Gestão) pelo GitHub Actions

Workflow `.github/workflows/android-build.yml`, sem conta da Expo (R-20261115-091000-alexandre).

## 1. Disparar
No GitHub: **Actions** → **android build** → **Run workflow**, no branch `main`:

| Input | O que pôr |
|---|---|
| `variante` | `ambas`, `campo` ou `gestao` |
| `versao` | versão do app em X.Y.Z (ex.: `1.0.13`) |
| `perfil` | `producao` (perfil `<variante>-producao` do `apps/mobile/eas.json`, canal Oficial) |
| `version_code` | vazio: sai da versão (`1.0.13` → `1000013`). Preencha só se o aparelho recusar instalar por cima |

## 2. Baixar o APK
No fim do run, seção **Artifacts**: um arquivo por variante, com o nome do build
(ex.: `Campo-Oficial-v1.0.13` e `Gestao-Oficial-v1.0.13`). Fica 30 dias no run.

## 3. Conferir versão e assinatura
- No resumo do run, um bloco por APK: versionName, versionCode, perfil, tamanho e SHA-256 do certificado.
- "igual ao esperado": assinatura de produção confirmada. "sem valor esperado": compare o SHA-256 com o do
  run anterior da mesma variante; se for diferente, não distribua.
- No aparelho: **Perfil**, linha da versão no fim da tela, com o nome do build (ex.: `Campo-Oficial-v1.0.13`).

## 4. Se falhar
- "secrets ausentes": a mensagem lista os secrets da variante que faltam em **Settings** → **Secrets and
  variables** → **Actions**; quem cria é o dono do produto.
- "versão inválida" ou "versionCode inválido": corrija o input e rode de novo.
- Erro no passo **conferir assinatura**: não distribua o APK; a mensagem do passo diz o motivo.
- Outro erro: log do passo vermelho.

## 5. AAB da Play Store (canal `loja`, T-0221)
O Campo (`br.com.macuxi.campo`) e o Gestão (`br.com.macuxi.gestao`) vão para a Play Store em AAB, com os mesmos perfis
`<variante>-producao`. O que muda é o canal do build, na variável `EXPO_PUBLIC_CANAL`, que o `android-build.yml` passa:

| Canal | Arquivo | `EXPO_PUBLIC_CANAL` | Botão "Baixar a versão X.Y.Z" do portão de atualização |
|---|---|---|---|
| `apk` | APK de distribuição direta | `apk` (ou sem a variável) | pede o link temporário (`POST /v1/core/app/apk`) e abre no navegador |
| `loja` | AAB da Play Store | `loja` | abre `market://details?id=<pacote>`; sem o app da loja, `https://play.google.com/store/apps/details?id=<pacote>`. Não chama a API |

- Outro valor em `EXPO_PUBLIC_CANAL` falha o build no `app.config.ts` (`canalDoBuild`); o canal vai em `extra.canal`.
- O portão de "nada se perde" vale nos dois canais: o botão só aparece com a fila, os "Não aceito" e os rascunhos em zero.
- Política da Play: o app não se atualiza sozinho nem manda baixar APK. Nenhuma variante declara
  `REQUEST_INSTALL_PACKAGES` (fica em `blockedPermissions`, para nenhum plugin trazer); o teste
  `src/lib/canal-build.test.ts` confere.
- `targetSdkVersion` 36: vem do Expo SDK 57 (React Native 0.86, `targetSdk = "36"`), sem override no `app.config.ts`.
  Ao trocar de SDK, confira de novo o mínimo exigido pela Play.
- Assinatura: o AAB vai com a chave de upload e a Play reassina com a chave do app (Play App Signing). Os secrets da
  chave de upload ficam em **Settings** → **Secrets and variables** → **Actions**; quem cria é o dono do produto, e
  nenhum valor de secret vai para o repositório nem para recado.
- O AAB não instala direto no aparelho: o teste é pela faixa de teste interno da Play Console.
