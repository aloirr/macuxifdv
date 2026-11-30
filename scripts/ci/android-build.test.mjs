// Build Android no Actions (R-20261114-224500-alexandre). node --test scripts/ci/android-build.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  certificadoDoAab,
  certificadoDoApk,
  perfilDoEas,
  planoDoBuild,
  TARGET_SDK_MINIMO,
  targetSdkDosManifestos,
  VERSION_CODE_MAX,
  versionCodeDe,
} from './android-build.mjs';

const ler = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const EAS = JSON.parse(ler('apps/mobile/eas.json'));

test('versionCode: derivado da versão (cresce com ela) ou o informado, sempre dentro do limite', () => {
  assert.equal(versionCodeDe('1.0.8', ''), 1_000_008);
  assert.equal(versionCodeDe('1.0.8', undefined), 1_000_008);
  assert.equal(versionCodeDe('2.13.0', ' '), 2_013_000);
  assert.ok(versionCodeDe('1.0.9', '') > versionCodeDe('1.0.8', ''));
  assert.ok(versionCodeDe('1.1.0', '') > versionCodeDe('1.0.999', ''));
  assert.equal(versionCodeDe('1.0.8', '57'), 57);
  assert.equal(versionCodeDe('1.0.8', String(VERSION_CODE_MAX)), VERSION_CODE_MAX);
  for (const ruim of ['0', '-1', '01', '1.5', 'abc', String(VERSION_CODE_MAX + 1)]) {
    assert.throws(() => versionCodeDe('1.0.8', ruim), /versionCode inválido/, ruim);
  }
  for (const ruim of ['1.0', 'v1.0.8', '1.0.8-beta', '01.0.8', '', '1.0.8\nX=1']) {
    assert.throws(() => versionCodeDe(ruim, ''), /versão inválida/, JSON.stringify(ruim));
  }
  assert.throws(() => versionCodeDe('1.1000.0', ''), /informe o versionCode/);
  assert.equal(versionCodeDe('1.1000.0', '42'), 42, 'fora da faixa, o informado resolve');
});

test('perfil: o env do eas.json de cada variante, com o Node herdado do base, perfil de APK e sem canal', () => {
  for (const variante of ['campo', 'gestao']) {
    const p = perfilDoEas(EAS, variante, 'producao');
    assert.equal(p.nome, `${variante}-producao`);
    assert.deepEqual(p.env, EAS.build[`${variante}-producao`].env);
    assert.equal(p.env.APP_VARIANT, variante);
    assert.equal(p.env.EXPO_PUBLIC_PERFIL_BUILD, 'producao');
    assert.equal(p.node, EAS.build.base.node);
  }
  assert.throws(() => perfilDoEas(EAS, 'promotor', 'producao'), /variante inválida/);
  assert.throws(() => perfilDoEas(EAS, 'campo', 'preview'), /perfil inválido/);
  const aab = { build: { 'campo-producao': { env: { APP_VARIANT: 'campo' }, android: { buildType: 'app-bundle' } } } };
  assert.throws(() => perfilDoEas(aab, 'campo', 'producao'), /perfil tem de ser de APK/);
  const trocada = { build: { 'campo-producao': { env: { APP_VARIANT: 'gestao' }, android: { buildType: 'apk' } } } };
  assert.throws(() => perfilDoEas(trocada, 'campo', 'producao'), /não é campo/);
  const injecao = { build: { 'campo-producao': { env: { APP_VARIANT: 'campo', X: 'a\nGITHUB_TOKEN=1' }, android: { buildType: 'apk' } } } };
  assert.throws(() => perfilDoEas(injecao, 'campo', 'producao'), /env X inválida/);
  // o canal (apk | loja) sai do formato do workflow, nunca do eas.json (ADR 0088)
  for (const variante of ['campo', 'gestao']) assert.ok(!Object.hasOwn(EAS.build[`${variante}-producao`].env ?? {}, 'EXPO_PUBLIC_CANAL'));
  const comCanal = { build: { 'campo-producao': { env: { APP_VARIANT: 'campo', EXPO_PUBLIC_CANAL: 'loja' }, android: { buildType: 'apk' } } } };
  assert.throws(() => perfilDoEas(comCanal, 'campo', 'producao'), /EXPO_PUBLIC_CANAL não pode vir do eas\.json/);
  const circular = { build: { 'campo-producao': { extends: 'a' }, a: { extends: 'campo-producao' } } };
  assert.throws(() => perfilDoEas(circular, 'campo', 'producao'), /circular/);
  assert.throws(() => perfilDoEas({ build: {} }, 'campo', 'producao'), /não existe/);
});

test('plano: nome do build igual ao do EAS (nome-build.ts) e env com NOME_BUILD e VERSION_CODE', () => {
  const p = planoDoBuild({ easJson: EAS, variante: 'gestao', versao: '1.0.8', perfil: 'producao', versionCode: '' });
  assert.equal(p.nome, 'Gestao-Oficial-v1.0.8');
  assert.equal(p.env.NOME_BUILD, 'Gestao-Oficial-v1.0.8');
  assert.equal(p.env.VERSION_CODE, '1000008');
  assert.equal(p.env.APP_VARIANT, 'gestao');
  assert.equal(planoDoBuild({ easJson: EAS, variante: 'campo', versao: '1.2.3', perfil: 'producao', versionCode: '9' }).nome, 'Campo-Oficial-v1.2.3');
});

test('workflow: só manual, permissões mínimas, secrets por variante sem eco e keystore apagada sempre', () => {
  const wf = ler('.github/workflows/android-build.yml');
  assert.match(wf, /^on:\n {2}workflow_dispatch:\n/m);
  assert.doesNotMatch(wf, /^ {2}(push|pull_request|schedule|workflow_run):/m);
  assert.match(wf, /^permissions:\n {2}contents: read\n\n/m);
  assert.match(wf, /runs-on: \$\{\{ vars\.ANDROID_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(wf, /fail-fast: false/);
  assert.match(wf, /run: node scripts\/ci\/android-build\.mjs/);
  for (const s of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.match(wf, new RegExp(`secrets\\[format\\('${s}_\\{0\\}', env\\.SUFIXO\\)\\]`), s);
  }
  // o conjunto de uma variante nunca cai no da outra (a || b com secret vazio cairia)
  assert.doesNotMatch(wf, /secrets\.ANDROID_[A-Z_]+ \|\|/);
  // valor de secret só por variável de ambiente, nunca interpolado no shell
  for (const linha of wf.split('\n').filter((l) => /\$\{\{[^}]*secrets/.test(l))) {
    assert.match(linha, /^\s+[A-Z][A-Z0-9_]*: \$\{\{/, `secret fora de env: ${linha.trim()}`);
  }
  assert.match(wf, /- name: apagar keystore\n\s+if: \$\{\{ always\(\) \}\}\n\s+run: rm -f "\$RUNNER_TEMP\/keystore\.jks"/);
  assert.match(wf, /name: \$\{\{ steps\.plano\.outputs\.nome \}\}/);
  assert.doesNotMatch(wf, /persist-credentials: true/);
});

test('workflow: libera disco depois do install, preserva o NDK do react-native, só ABIs de aparelho e gradle sem daemon', () => {
  const wf = ler('.github/workflows/android-build.yml');
  const limpeza = wf.indexOf('- name: liberar disco');
  const install = wf.indexOf('- name: instalar dependências');
  assert.ok(install > 0 && limpeza > install, 'limpeza depois do install');
  assert.ok(limpeza < wf.indexOf('- name: expo prebuild'), 'limpeza antes do build');
  for (const d of ['/usr/share/dotnet', '/opt/ghc', '/usr/local/.ghcup', '/opt/hostedtoolcache/CodeQL']) assert.ok(wf.includes(d), d);
  assert.match(wf, /docker image prune -af/);
  // a versão do NDK vem do react-native instalado, sem cópia no workflow; sem ela, vermelho
  assert.doesNotMatch(wf, /NDK_VERSAO: /);
  assert.ok(
    wf.includes(`NDK_VERSAO=$(sed -n 's/^ndkVersion = "\\(.*\\)"/\\1/p' node_modules/react-native/gradle/libs.versions.toml)`),
    'NDK_VERSAO lido do libs.versions.toml',
  );
  assert.match(wf, /\[ -n "\$NDK_VERSAO" \] \|\| \{ echo '::error title=NDK::[^']*'; exit 1; \}/);
  assert.match(wf, /\[ "\$\(basename "\$d"\)" = "\$NDK_VERSAO" \] \|\| sudo rm -rf "\$d"/);
  const props = wf.indexOf('- name: gradle.properties (ABIs e memória)');
  assert.ok(props > wf.indexOf('- name: expo prebuild') && props < wf.indexOf('- name: gradlew assembleRelease'));
  assert.match(wf, /definir reactNativeArchitectures 'arm64-v8a,armeabi-v7a'/);
  assert.match(wf, /definir org\.gradle\.jvmargs '-Xmx4g -XX:MaxMetaspaceSize=1g/);
  assert.match(wf, /\.\/gradlew assembleRelease --build-cache --no-daemon/);
});

// Saídas reais de `apksigner verify --print-certs` (certificado descartável; o hash é inventado).
const SHA = 'ab'.repeat(32);
const bloco = (prefixo, sha = SHA, dn = 'CN=Macuxi, O=Macuxi FDV') =>
  [`${prefixo} certificate DN: ${dn}`, `${prefixo} certificate SHA-256 digest: ${sha}`, `${prefixo} certificate SHA-1 digest: ${'cd'.repeat(20)}`, `${prefixo} certificate MD5 digest: ${'ef'.repeat(16)}`].join('\n');
const BT36 = `${bloco('Signer #1')}\n`;
const BT37 = `${bloco('V2 Signer:')}\n`;
const BT37_V3 = `${bloco('V3.0 Signer:')}\n`;

test('certificado: lê o SHA-256 do build-tools 36 (Signer #1) e do 37 (V2/V3.0 Signer:)', () => {
  for (const saida of [BT36, BT37, BT37_V3, `${bloco('V2 Signer:')}\n${bloco('V3.0 Signer:')}\n`, BT37.replace(/\n/g, '\r\n')]) {
    const c = certificadoDoApk(saida, '');
    assert.equal(c.sha, SHA);
    assert.equal(c.conferido, 'sem valor esperado: confira com o do expo.dev');
    // no log só o DN de cada assinante (o SHA-256 sai uma vez, na linha do resultado)
    assert.ok(c.dns.length >= 1 && c.dns.every((l) => / certificate DN: /.test(l)), JSON.stringify(c.dns));
  }
  const esperado = SHA.toUpperCase().match(/../g).join(':');
  assert.equal(certificadoDoApk(BT37, esperado).conferido, 'igual ao esperado');
  assert.equal(certificadoDoApk(`WARNING: META-INF/x não protegido\n${BT37}`, '').sha, SHA);
  // carimbo de origem não é o certificado do app
  assert.equal(certificadoDoApk(`${BT37}${bloco('Source Stamp Signer:', 'ff'.repeat(32))}\n`, '').sha, SHA);
});

test('certificado: vermelho para debug, sem SHA, certificados diferentes ou esperado diferente', () => {
  assert.throws(() => certificadoDoApk(bloco('V2 Signer:', SHA, 'CN=Android Debug, O=Android, C=US'), ''), /debug/);
  assert.throws(() => certificadoDoApk('', ''), /não mostrou o SHA-256/);
  assert.throws(() => certificadoDoApk('Verifies\n', ''), /não mostrou o SHA-256/);
  assert.throws(() => certificadoDoApk(`${bloco('V2 Signer:')}\n${bloco('V3.0 Signer:', 'cd'.repeat(32))}\n`, ''), /certificados diferentes/);
  assert.throws(() => certificadoDoApk(BT37, '00'.repeat(32)), /diferente do esperado/);
});

test('workflow: a assinatura é conferida pelo android-build.mjs, com a saída do apksigner no log e o resumo à parte', () => {
  const wf = ler('.github/workflows/android-build.yml');
  assert.match(wf, /if ! CERTS="\$\("\$FERRAMENTAS\/apksigner" verify --print-certs "\$APK"\)"; then\n\s+printf '%s\\n' "\$CERTS"; echo '::error title=assinatura::/);
  assert.match(wf, /printf '%s\\n' "\$CERTS" \| node scripts\/ci\/android-build\.mjs certificado\n/);
  // a expressão antiga (só "Signer #1") não volta
  assert.doesNotMatch(wf, /\^Signer #1/);
  assert.match(wf, /SHA: \$\{\{ steps\.apk\.outputs\.sha \}\}/);
  assert.match(wf, /CONFERIDO: \$\{\{ steps\.apk\.outputs\.conferido \}\}/);
});

// Saída real de `keytool -printcert -jarfile` (JDK 17+, certificado descartável; o hash é inventado).
const HEX = (b) => Array(32).fill(b).join(':');
const signer = (n, sha = HEX('AB'), dono = 'CN=Macuxi Upload, O=Macuxi FDV', cadeia = '') =>
  [
    `Signer #${n}:`, '', 'Certificate #1:', `Owner: ${dono}`, `Issuer: ${dono}`, 'Serial number: 1b9c594f1c0d7abf',
    'Valid from: Mon Nov 30 18:10:08 AMT 2026 until: Wed Mar 10 18:10:08 AMT 2051', 'Certificate fingerprints:',
    `\t SHA1: ${Array(20).fill('CD').join(':')}`, `\t SHA256: ${sha}`, 'Signature algorithm name: SHA384withRSA', 'Version: 3', '', cadeia,
  ].join('\n');

test('certificado do AAB: SHA-256 da chave de upload no keytool -printcert, cadeia ignorada', () => {
  const c = certificadoDoAab(signer(1));
  assert.equal(c.sha, 'ab'.repeat(32));
  assert.deepEqual(c.donos, ['Owner: CN=Macuxi Upload, O=Macuxi FDV']);
  // certificado da cadeia (emissor) não conta como outro assinante
  const comCadeia = signer(1, HEX('AB'), undefined, `Certificate #2:\nOwner: CN=AC\nCertificate fingerprints:\n\t SHA256: ${HEX('EF')}\n`);
  assert.equal(certificadoDoAab(comCadeia).sha, 'ab'.repeat(32));
  assert.equal(certificadoDoAab(signer(1).replace(/\n/g, '\r\n')).sha, 'ab'.repeat(32));
});

test('certificado do AAB: vermelho sem assinatura, com debug ou com assinantes diferentes', () => {
  assert.throws(() => certificadoDoAab('Not a signed jar file\n'), /AAB sem assinatura/);
  assert.throws(() => certificadoDoAab(''), /AAB sem assinatura/);
  assert.throws(() => certificadoDoAab(signer(1, HEX('AB'), 'CN=Android Debug, O=Android, C=US')), /debug/);
  assert.throws(() => certificadoDoAab(`${signer(1)}\n${signer(2, HEX('CD'))}`), /certificados diferentes/);
});

test('targetSdkVersion: todos os manifestos mesclados com o atributo ≥ mínimo da Play', () => {
  assert.equal(TARGET_SDK_MINIMO, 36);
  const m = (v) => `<manifest><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="${v}" /></manifest>`;
  assert.equal(targetSdkDosManifestos([m(36)]), 36);
  assert.equal(targetSdkDosManifestos([m(37), '<manifest/>', m(36)]), 36, 'manifesto sem o atributo não conta');
  assert.throws(() => targetSdkDosManifestos([m(35)]), /35 abaixo do mínimo da Play \(36\)/);
  assert.throws(() => targetSdkDosManifestos([m(36), m(34)]), /34 abaixo/);
  assert.throws(() => targetSdkDosManifestos(['<manifest/>']), /nenhum manifesto/);
  assert.throws(() => targetSdkDosManifestos([]), /nenhum manifesto/);
});

test('workflow: formato apk (padrão) | aab | ambos, canal por formato e chave de upload só no AAB', () => {
  const wf = ler('.github/workflows/android-build.yml');
  assert.match(wf, / {6}formato:\n {8}description: '[^']+'\n {8}type: choice\n {8}options: \[apk, aab, ambos\]\n {8}default: apk\n/);
  const topo = wf.split('\non:\n')[0];
  for (const s of ['ANDROID_UPLOAD_KEYSTORE_BASE64', 'ANDROID_UPLOAD_KEYSTORE_PASSWORD', 'ANDROID_UPLOAD_KEY_ALIAS', 'ANDROID_UPLOAD_KEY_PASSWORD']) {
    assert.match(wf, new RegExp(`secrets\\[format\\('${s}_\\{0\\}', env\\.SUFIXO\\)\\]`), s);
    assert.ok(wf.includes(`FALTAM+=("${s}_$SUFIXO")`), `falta de ${s} avisada`);
    assert.ok(topo.includes(`${s}_*`), `${s} comentado no topo`);
  }
  const passo = (nome) => {
    const i = wf.indexOf(`- name: ${nome}\n`);
    assert.ok(i > 0, nome);
    const fim = wf.indexOf('\n      - ', i + 1);
    return wf.slice(i, fim < 0 ? undefined : fim);
  };
  const apk = passo('gradlew assembleRelease');
  assert.match(apk, /if: \$\{\{ inputs\.formato != 'aab' \}\}/);
  assert.match(apk, /EXPO_PUBLIC_CANAL: apk\n/);
  assert.match(apk, /createBundleReleaseJsAndAssets --rerun/);
  assert.match(apk, /store\.file="\$RUNNER_TEMP\/keystore\.jks"/);
  const aab = passo('gradlew bundleRelease');
  assert.match(aab, /if: \$\{\{ inputs\.formato != 'apk' \}\}/);
  assert.match(aab, /EXPO_PUBLIC_CANAL: loja\n/);
  assert.match(aab, /\.\/gradlew bundleRelease --build-cache --no-daemon createBundleReleaseJsAndAssets --rerun/);
  assert.match(aab, /store\.file="\$RUNNER_TEMP\/upload\.jks"/);
  assert.doesNotMatch(aab, /ANDROID_KEYSTORE_|ANDROID_KEY_/, 'o AAB nunca usa a keystore do EAS');
  // o cache do Metro de um canal nunca serve ao outro
  assert.match(apk, /TMPDIR: \$\{\{ runner\.temp \}\}\/canal-apk\n/);
  assert.match(aab, /TMPDIR: \$\{\{ runner\.temp \}\}\/canal-loja\n/);
  assert.match(wf, /\$\{\{ runner\.temp \}\}\/canal-apk\/metro-cache\n\s+\$\{\{ runner\.temp \}\}\/canal-loja\/metro-cache\n/);
  assert.match(wf, /rm -f "\$RUNNER_TEMP\/keystore\.jks" "\$RUNNER_TEMP\/upload\.jks"/);
  // conferência do AAB: assinatura e targetSdkVersion pelo android-build.mjs; artefato separado do APK
  const conf = passo('conferir AAB (assinatura e targetSdkVersion)');
  assert.match(conf, /keytool -printcert -jarfile "\$AAB" \| node scripts\/ci\/android-build\.mjs certificado-aab\n/);
  assert.match(conf, /node scripts\/ci\/android-build\.mjs target-sdk "\$\{MANIFESTOS\[@\]\}"/);
  assert.match(conf, /AAB="\$RUNNER_TEMP\/\$NOME_BUILD\.aab"/);
  assert.match(wf, /name: \$\{\{ steps\.plano\.outputs\.nome \}\}-aab\n/);
  // o APK segue com o mesmo nome de artefato (o apk-publicar.yml baixa por ele) e só sai fora do formato aab
  for (const nome of ['conferir assinatura', 'resumo do APK']) assert.match(passo(nome), /if: \$\{\{ inputs\.formato != 'aab' \}\}/, nome);
});
