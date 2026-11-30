# ADR 0088 — Distribuição do Campo e do Gestão pela Play Store (AAB, Play App Signing e canal do build)

- **Status**: proposta em 2026-11-30.
- **Data**: 2026-11-30 (Manaus)
- **Tarefa**: T-0221 (Play Store, PS1). O PS2 fica com a ADR 0087, reservada.
- **Autor**: engenheiro-software
- **Origem**: decisão do dono do produto (30/11/2026): publicar o Macuxi Campo (`br.com.macuxi.campo`) e o Macuxi Gestão
  (`br.com.macuxi.gestao`) na Play Store, públicos, funcionando só com o login de uma empresa licenciada.
- **Relacionadas**:
  - ADR 0065: publicação do APK;
  - ADR 0070: atualização obrigatória, RN-CORE-80;
  - ADR 0074: link do APK com 24 h;
  - ADR 0086: link fixo e permanente do APK (T-0219);
  - ADR 0078: login só com e-mail e senha;
  - desenho [T-0221](../desenho/T-0221.md).

## Contexto

Hoje o `.github/workflows/android-build.yml` gera só o APK (`assembleRelease`). O APK é assinado com a keystore do EAS de cada
variante, que vem dos secrets `ANDROID_KEYSTORE_*_CAMPO` e `ANDROID_KEYSTORE_*_GESTAO`. Esse APK é distribuído pelo link do BKO.
O app atualiza pelo portão da RN-CORE-80, que abre o link do APK (`POST /v1/core/app/apk`).

A Play exige quatro coisas:
- o Android App Bundle (AAB) em app novo;
- o Play App Signing;
- a proibição de o app da loja se atualizar por fora dela;
- a exclusão de conta dentro do app e por um link na web.

Além disso, pede o targetSdkVersion do ano: 36 a partir de 31/08/2026.

Os aparelhos em campo já têm o APK assinado com a keystore do EAS. Se a versão da loja usar outro certificado, ela não instala por
cima: o usuário teria de desinstalar e perderia a fila offline.

## Decisão

1. **AAB no mesmo workflow.** O `android-build.yml` ganha a entrada `formato` (`apk`, `aab` ou `ambos`; padrão `apk`, o
   comportamento atual).
   - O `aab` roda `./gradlew bundleRelease` e é assinado com a **chave de upload**.
   - O artefato `.aab` segue o nome de `nome-build.ts` (ex.: `Campo-Oficial-v1.0.45.aab`).
   - O `versionCode` segue a mesma regra do APK (1.0.8 → 1000008).
   - O workflow confere o `targetSdkVersion` ≥ 36 no `android/app/build.gradle` do prebuild e fica vermelho se não bater.
   - O envio ao Play Console é manual, pelo Alexandre: o workflow não tem credencial da Play.
2. **Play App Signing com a keystore atual como chave de assinatura do app.**
   - O Alexandre envia ao Play Console, na criação de cada app, a chave da keystore do EAS da variante. A ferramenta é o PEPK (opção
     "Exportar e enviar uma chave de um repositório Java"), e a keystore nunca passa por agente nem por repositório.
   - Com isso, o APK do link e o app da loja têm o **mesmo certificado** e um instala por cima do outro sem perder a fila.
   - A conferência `ANDROID_CERT_SHA256_<VAR>` do APK continua valendo. O SHA-256 da "chave de assinatura do app" que o Play Console
     mostra tem de ser igual a ela; o Alexandre confere uma vez, por variante.
3. **Chave de upload nova, por variante, só para a Play.**
   - Gerada pelo Alexandre (`keytool -genkeypair`, RSA 4096, validade de 25 anos ou mais) e registrada no Play Console.
   - Fica nos secrets `ANDROID_UPLOAD_KEYSTORE_BASE64_<VAR>`, `ANDROID_UPLOAD_KEYSTORE_PASSWORD_<VAR>`,
     `ANDROID_UPLOAD_KEY_ALIAS_<VAR>` e `ANDROID_UPLOAD_KEY_PASSWORD_<VAR>`, com `<VAR>` = `CAMPO` ou `GESTAO`.
   - Se a chave vazar, o Alexandre pede ao suporte da Play a troca da chave de upload; a chave de assinatura não muda.
   - A keystore do EAS **não** é usada como chave de upload, para não sair do papel de chave de assinatura.
4. **Canal do build `EXPO_PUBLIC_CANAL`.** `apk` no APK do link e `loja` no AAB; ausente conta como `apk`.
   - No canal `loja`, o portão de atualização abre `market://details?id=<pacote>`. Se não abrir, vai para
     `https://play.google.com/store/apps/details?id=<pacote>`.
   - O app da loja **nunca** pede nem abre o link do APK.
   - `REQUEST_INSTALL_PACKAGES` fica em `blockedPermissions` nos dois canais.
   - O detalhe está no desenho §2.
5. **O APK continua.** O link permanente do APK (ADR 0086) segue para quem já usa e para as empresas que não querem a loja, até a
   loja aprovar os dois apps e o dono do produto decidir outra coisa. A versão mínima do servidor (426) só sobe depois que a versão
   estiver **publicada** na Play (runbook abaixo).
6. **Exclusão de conta pelo usuário** (exigência da Play e direito da LGPD). Está no desenho §3 e na RN-CORE-97 (doc 03). É
   pré-requisito para enviar a primeira versão à revisão.

## Alternativas

- **Chave nova da Play como chave de assinatura.** Recusada: o app da loja não instalaria por cima do APK em campo. Seria preciso
  desinstalar, com risco à fila offline (RN-CORE-80).
- **A keystore do EAS também como chave de upload.** Recusada: junta os papéis. Um vazamento do secret exporia a chave de assinatura
  sem a troca que a chave de upload separada permite.
- **Workflow separado para o AAB.** Recusada: duplicaria o prebuild, o cache, a limpeza de disco e o plano. Uma entrada `formato`
  no mesmo workflow mantém um lugar só.
- **Envio automático ao Play Console (API de publicação).** Adiado: pede uma conta de serviço com acesso à Play e um environment
  com aprovação. Reavaliar no PS2.
- **Página de exclusão com confirmação por link no e-mail, sem senha.** Recusada para o PS1: exige token, tabela de confirmação e
  e-mail de ida e volta. A conferência de e-mail e senha já existe no login, com tempo igualado.

## Consequências

- O Alexandre cria quatro secrets por variante (oito no total) e faz o PEPK uma vez por app. Sem os secrets, o formato `aab` fica
  vermelho no primeiro passo, sem gastar o build, e o `apk` não muda.
- Há dois artefatos por versão quando o formato é `ambos`. O build fica mais longo, mas o prebuild é
  feito uma vez só.
- **Runbook da versão:**
  1. build `ambos`;
  2. envio do AAB à faixa interna e depois à produção na Play;
  3. publicação do APK (ADR 0065);
  4. só depois da Play publicada, subir a versão mínima no servidor.
- O targetSdkVersion passa a ser conferido em todo build `aab`. Quando a Play subir a exigência, muda a constante no workflow e,
  se preciso, a versão do Expo (engenheiro-apps).
- **Pendências do Alexandre fora do repositório:**
  - conta de desenvolvedor da Play;
  - fichas da loja (designer-ux);
  - formulário de segurança de dados, com a URL da página `/excluir-conta`;
  - política de privacidade publicada;
  - credenciais de teste para a revisão da Play: uma empresa de demonstração licenciada com um usuário de cada perfil do app.
