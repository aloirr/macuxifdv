#!/usr/bin/env bash
# Somente no runner descartável, antes da obtenção da sessão AWS.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${VERSAO:?}" "${OPERACAO:?}"
test "$ROTEIRO" = appium-isolado
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
unset ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL
teste=$(node --input-type=module -e "import {parametros} from './scripts/ci/device-farm.mjs'; console.log(parametros(process.env).teste)")
codigo=$(node --input-type=module -e "import {versionCodeDe} from './scripts/ci/android-build.mjs'; console.log(versionCodeDe(process.env.VERSAO))")
export APP_VARIANT="${OPERACAO#testar-}" EXPO_PUBLIC_PERFIL_BUILD=homologacao
unset EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR
export EXPO_PUBLIC_API_URL=https://127.0.0.1:18443/v1
export JAVA_HOME="${JAVA_HOME_17_X64:?}"
export PATH="$JAVA_HOME/bin:$PATH"
destino="$RUNNER_TEMP/fdv-local"
mkdir -p "$destino/db/src" "$destino/db/docs"
# Versão travada no monorepo. Nenhum secret do Android oficial é necessário.
npm install --global --prefix "$RUNNER_TEMP/ferramentas" "$(node -p 'require("./package.json").packageManager')" --no-audit --no-fund
export PATH="$RUNNER_TEMP/ferramentas/bin:$PATH"
pnpm install --frozen-lockfile

# Postgres 16 Linux x64 portátil, incluindo extensões, sem instalar serviços no host.
curl -fsSL --proto '=https' --max-time 90 'https://registry.npmjs.org/@embedded-postgres/linux-x64/-/linux-x64-16.15.0-beta.19.tgz' -o "$RUNNER_TEMP/pg.tgz"
test "$(openssl dgst -sha512 -binary "$RUNNER_TEMP/pg.tgz" | openssl base64 -A)" = 'TXULIde/Cmev3x+mtPjO3PY57M4/Q96Df6dVf0npGVhw5hKAFdhcVFwUXcRxOn+p8JcfpSTWoD4UwLiFHuJX+Q=='
tar -xzf "$RUNNER_TEMP/pg.tgz" -C "$RUNNER_TEMP" package/native package/scripts/hydrate-symlinks.js package/package.json
node "$RUNNER_TEMP/package/scripts/hydrate-symlinks.js"
mv "$RUNNER_TEMP/package/native" "$destino/pg"
cp -R db/migrations "$destino/db/"
# O binário portátil não traz LZ4. Mudar só a compressão da cópia descartável.
sed -i 's/jsonb compression lz4/jsonb compression pglz/' "$destino/db/migrations/0010_integracao.up.sql"
cp modules/integracao/docs/guia-api-hub.pdf "$destino/db/docs/"
cp apps/api/package.json "$destino/db/"
node_modules/.bin/esbuild scripts/ci/device-farm/api-isolada.mjs --bundle --platform=node --target=node24 --format=esm \
  --banner:js="import{createRequire as _cr}from'node:module';const require=_cr(import.meta.url);" --outfile="$destino/db/src/api.mjs"
cp scripts/ci/device-farm/{isolado,roteiro,gestos,permissoes,plano,inicio,vendas,visitas,modulos,documento,auditar}.mjs "$destino/"
printf '{"variante":"%s"}' "$APP_VARIANT" > "$destino/app.json"
# Certificado descartável para loopback. Só a parte pública entra no APK.
openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' \
  -keyout "$destino/localhost.key" -out "$destino/localhost.crt" 2>/dev/null
(
  cd "$destino"
  if test "$APP_VARIANT" = campo; then perfis="vendedor promotor"; else perfis="gerente supervisor"; fi
  for perfil in $perfis; do node isolado.mjs --validar "$perfil"; done
)

# Build isolado em checkout efêmero, sem push, assinatura oficial nem upload público.
cd apps/mobile
printf '{"versao":"%s"}\n' "$VERSAO" > scripts/eas/versao.json
pnpm exec expo prebuild --platform android --clean --no-install
cd android
sed -i -E "s/^([[:space:]]*versionCode)[[:space:]]+[0-9]+/\1 $codigo/" app/build.gradle
grep -qE "^[[:space:]]*versionCode $codigo$" app/build.gradle
res=app/src/main/res
mkdir -p "$res/xml" "$res/raw"
cp "$destino/localhost.crt" "$res/raw/fdv_local.crt"
cat > "$res/xml/fdv_local_tls.xml" <<'XML'
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">127.0.0.1</domain>
    <trust-anchors><certificates src="@raw/fdv_local" /></trust-anchors>
  </domain-config>
</network-security-config>
XML
sed -i 's|<application |<application android:networkSecurityConfig="@xml/fdv_local_tls" |' app/src/main/AndroidManifest.xml
grep -q 'android:networkSecurityConfig="@xml/fdv_local_tls"' app/src/main/AndroidManifest.xml
# Só aparelhos físicos ARM. A chave de assinatura também é descartável.
senha=$(openssl rand -hex 24)
keytool -genkeypair -alias ensaio -keyalg RSA -validity 2 -dname CN=Ensaio -storepass "$senha" -keypass "$senha" -keystore "$RUNNER_TEMP/ensaio.p12"
bash ../../../scripts/ci/device-farm/compilar-android.sh assembleRelease --no-daemon --max-workers=2 -PreactNativeArchitectures=arm64-v8a,armeabi-v7a \
  '-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8' \
  -Pandroid.injected.signing.store.file="$RUNNER_TEMP/ensaio.p12" \
  -Pandroid.injected.signing.store.password="$senha" -Pandroid.injected.signing.key.alias=ensaio \
  -Pandroid.injected.signing.key.password="$senha"
apk="$RUNNER_TEMP/isolado.apk"
cp app/build/outputs/apk/release/app-release.apk "$apk"
unzip -p "$apk" assets/index.android.bundle | grep -aF "$EXPO_PUBLIC_API_URL" >/dev/null
printf '%s %s\n' "$teste" "$(sha256sum "$apk" | cut -d' ' -f1)" > "$RUNNER_TEMP/isolado.ok"
