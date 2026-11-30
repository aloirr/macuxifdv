#!/usr/bin/env node
/**
 * Plano do build Android no GitHub Actions (.github/workflows/android-build.yml; R-20261114-224500-alexandre). Sem
 * dependência: node:fs e as regras de nome de apps/mobile/src/lib/nome-build.ts (importadas com remoção de tipos do
 * Node), para o nome do APK seguir a mesma regra dos builds anteriores.
 *
 * Reproduz o perfil do eas.json (`<variante>-<perfil>`): o `env` do perfil (APP_VARIANT, EXPO_PUBLIC_*), o Node do
 * perfil e o tipo do build (perfil de APK; o AAB da Play sai do mesmo perfil). Versão do input (X.Y.Z) e versionCode:
 *   - informado: inteiro de 1 a 2100000000 (limite do Google Play);
 *   - vazio: derivado da versão, MAIOR*1000000 + MENOR*1000 + CORRECAO (1.0.8 → 1000008). Cresce com a versão, não
 *     depende do run e fica muito acima do versionCode dos APKs antigos feitos no EAS (conta da Expo desligada), então
 *     o APK do Actions instala por cima deles.
 *
 * Uso no workflow:  VARIANTE=campo VERSAO=1.0.8 PERFIL=producao VERSION_CODE_INFORMADO= node scripts/ci/android-build.mjs
 * Escreve em $GITHUB_ENV (env do perfil, NOME_BUILD, VERSION_CODE) e em $GITHUB_OUTPUT (node, nome, version_code).
 *
 * Conferência da assinatura:  apksigner verify --print-certs APK | ESPERADO=<sha> node scripts/ci/android-build.mjs certificado
 * Mostra no log o DN de cada assinante e uma linha com o SHA-256 e o resultado (públicos) e escreve em $GITHUB_OUTPUT (sha, conferido).
 *
 * AAB da Play (T-0221, ADR 0088; entrada `formato` do workflow):
 *   keytool -printcert -jarfile AAB | node scripts/ci/android-build.mjs certificado-aab
 *     SHA-256 do certificado da chave de UPLOAD (público) no log e em $GITHUB_OUTPUT (sha); vermelho se debug ou sem assinatura.
 *   node scripts/ci/android-build.mjs target-sdk <AndroidManifest.xml...>
 *     targetSdkVersion dos manifestos mesclados do build (o que vai ao AAB) ≥ TARGET_SDK_MINIMO; escreve em $GITHUB_OUTPUT (target_sdk).
 * Saída: 0 = ok; 2 = entrada inválida ou assinatura recusada (::error:: com o motivo).
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const nomes = await import('../../apps/mobile/src/lib/nome-build.ts');

export const VARIANTES = ['campo', 'gestao'];
/** Perfis do eas.json que o workflow aceita (o sufixo de `<variante>-<perfil>`), com o canal do nome do build. */
export const PERFIS = { producao: 'producao' };
export const VERSION_CODE_MAX = 2_100_000_000;
/** targetSdkVersion mínimo da Play para app novo e atualização (31/08/2026); sobe aqui quando a Play subir. */
export const TARGET_SDK_MINIMO = 36;
const NOME_VAR = /^[A-Z_][A-Z0-9_]*$/;

/** versionCode do input ou derivado da versão (função pura). Lança Error com o motivo. */
export function versionCodeDe(versao, informado) {
  if (!nomes.versaoValida(versao)) throw new Error(`versão inválida: ${JSON.stringify(versao)} (use X.Y.Z, por exemplo 1.0.8)`);
  const texto = String(informado ?? '').trim();
  if (texto) {
    if (!/^[1-9]\d{0,9}$/.test(texto) || Number(texto) > VERSION_CODE_MAX) {
      throw new Error(`versionCode inválido: ${JSON.stringify(texto)} (inteiro de 1 a ${VERSION_CODE_MAX})`);
    }
    return Number(texto);
  }
  const [maior, menor, correcao] = versao.split('.').map(Number);
  if (menor > 999 || correcao > 999 || maior > 2099) {
    throw new Error(`versão ${versao} fora da faixa do versionCode derivado (MENOR e CORRECAO até 999, MAIOR até 2099): informe o versionCode`);
  }
  return maior * 1_000_000 + menor * 1_000 + correcao;
}

/** Perfil do eas.json da variante: env, Node e conferência do APK (função pura). Lança Error com o motivo. */
export function perfilDoEas(easJson, variante, perfil) {
  if (!VARIANTES.includes(variante)) throw new Error(`variante inválida: ${JSON.stringify(variante)} (campo ou gestao)`);
  if (!Object.hasOwn(PERFIS, perfil)) throw new Error(`perfil inválido: ${JSON.stringify(perfil)} (${Object.keys(PERFIS).join(', ')})`);
  const builds = easJson?.build ?? {};
  const nome = `${variante}-${perfil}`;
  const cadeia = [];
  for (let atual = nome; atual; atual = builds[atual]?.extends) {
    if (!builds[atual]) throw new Error(`perfil ${atual} não existe em apps/mobile/eas.json`);
    if (cadeia.includes(atual)) throw new Error(`extends circular em apps/mobile/eas.json: ${[...cadeia, atual].join(' → ')}`);
    cadeia.push(atual);
  }
  // do mais básico ao perfil: o perfil sobrescreve o que herdou (mesma regra do EAS)
  const p = cadeia.reverse().reduce((acc, n) => {
    const b = builds[n];
    return { ...acc, ...b, env: { ...acc.env, ...b.env }, android: { ...acc.android, ...b.android } };
  }, { env: {}, android: {} });
  if (p.android.buildType !== 'apk') {
    throw new Error(`perfil ${nome}: android.buildType "${p.android.buildType ?? '(vazio)'}"; o perfil tem de ser de APK (o AAB sai do mesmo perfil pela entrada formato)`);
  }
  // o canal (apk | loja) é do formato do workflow, nunca do perfil (ADR 0088)
  if (Object.hasOwn(p.env, 'EXPO_PUBLIC_CANAL')) throw new Error(`perfil ${nome}: env EXPO_PUBLIC_CANAL não pode vir do eas.json (o canal sai do formato do workflow)`);
  if (p.env.APP_VARIANT !== variante) throw new Error(`perfil ${nome}: env.APP_VARIANT "${p.env.APP_VARIANT ?? '(vazio)'}" não é ${variante}`);
  for (const [k, v] of Object.entries(p.env)) {
    if (!NOME_VAR.test(k) || typeof v !== 'string' || /[\r\n]/.test(v)) throw new Error(`perfil ${nome}: env ${k} inválida (nome em MAIÚSCULAS e valor de uma linha)`);
  }
  return { nome, env: p.env, node: p.node ?? '' };
}

/** Plano completo de uma variante (função pura). */
export function planoDoBuild({ easJson, variante, versao, perfil, versionCode }) {
  const p = perfilDoEas(easJson, variante, perfil);
  const code = versionCodeDe(versao, versionCode);
  const nome = nomes.nomeDoBuild(variante, PERFIS[perfil], versao);
  return { perfilEas: p.nome, node: p.node, env: { ...p.env, NOME_BUILD: nome, VERSION_CODE: String(code) }, nome, versionCode: code };
}

/**
 * SHA-256 do certificado de assinatura na saída de `apksigner verify --print-certs` (função pura). Aceita os dois
 * formatos: até o build-tools 36 (`Signer #1 certificate SHA-256 digest: <hex>`) e a partir do 37 (`V2 Signer: ...`,
 * `V3.0 Signer: ...`, um bloco por esquema). Todos os assinantes têm de ter o mesmo certificado; o carimbo de origem
 * (Source Stamp) não é o certificado do app e fica fora. Lança Error com o motivo.
 */
export function certificadoDoApk(saida, esperado) {
  const texto = String(saida ?? '');
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => / certificate (DN|SHA-256 digest): /.test(l) && !/^Source Stamp/i.test(l));
  if (linhas.some((l) => / certificate DN: .*CN=Android Debug/.test(l))) throw new Error('o APK saiu com o certificado de debug');
  const shas = [...new Set(linhas.map((l) => / certificate SHA-256 digest: ([0-9a-f]{64})$/i.exec(l)?.[1]?.toLowerCase()).filter(Boolean))];
  if (shas.length === 0) throw new Error('apksigner não mostrou o SHA-256 do certificado');
  if (shas.length > 1) throw new Error(`assinantes com certificados diferentes: ${shas.join(', ')}`);
  const [sha] = shas;
  const normal = String(esperado ?? '').replace(/[:\s]/g, '').toLowerCase();
  if (normal && normal !== sha) throw new Error(`SHA-256 ${sha} diferente do esperado na variável ANDROID_CERT_SHA256 da variante`);
  const dns = linhas.filter((l) => / certificate DN: /.test(l));
  return { sha, conferido: normal ? 'igual ao esperado' : 'sem valor esperado: confira com o do expo.dev', dns };
}

/**
 * SHA-256 do certificado que assinou o AAB, na saída de `keytool -printcert -jarfile` (função pura). O AAB vai à Play
 * assinado com a chave de UPLOAD (ADR 0088); a Play assina o app com a chave de assinatura. Lança Error com o motivo.
 */
export function certificadoDoAab(saida) {
  const texto = String(saida ?? '');
  if (/CN=Android Debug/.test(texto)) throw new Error('o AAB saiu com o certificado de debug');
  // um bloco por assinante ("Signer #n:"); o certificado do assinante é o primeiro da cadeia do bloco
  const blocos = /^Signer #\d+:/m.test(texto) ? texto.split(/^Signer #\d+:/m).slice(1) : [texto];
  const primeiro = (b) => /^\s*SHA256:\s*((?:[0-9A-F]{2}:){31}[0-9A-F]{2})\s*$/im.exec(b)?.[1].replace(/:/g, '').toLowerCase();
  const shas = [...new Set(blocos.map(primeiro).filter(Boolean))];
  if (shas.length === 0) throw new Error('keytool não mostrou o SHA-256 do certificado (AAB sem assinatura?)');
  if (shas.length > 1) throw new Error(`assinantes com certificados diferentes: ${shas.join(', ')}`);
  const donos = texto.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(Owner|Proprietário|Dono):/i.test(l));
  return { sha: shas[0], donos };
}

/**
 * targetSdkVersion dos manifestos mesclados (função pura): os que trazem o atributo têm de ser todos ≥ `minimo` e ao menos um
 * tem de trazer. Devolve o menor valor encontrado. Lança Error com o motivo.
 */
export function targetSdkDosManifestos(textos, minimo = TARGET_SDK_MINIMO) {
  const valores = textos.flatMap((t) => [...String(t ?? '').matchAll(/android:targetSdkVersion\s*=\s*"(\d+)"/g)].map((m) => Number(m[1])));
  if (valores.length === 0) throw new Error('nenhum manifesto mesclado do release traz android:targetSdkVersion');
  const menor = Math.min(...valores);
  if (menor < minimo) throw new Error(`targetSdkVersion ${menor} abaixo do mínimo da Play (${minimo}): suba o SDK do Expo ou o android.targetSdkVersion`);
  return menor;
}

const principal = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const falhar = (titulo, err) => {
  console.log(`::error title=${titulo}::${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
};

if (principal && process.argv[2] === 'certificado-aab') {
  const saida = readFileSync(0, 'utf8');
  try {
    const c = certificadoDoAab(saida);
    for (const l of c.donos) console.log(l);
    console.log(`SHA-256 do certificado de upload: ${c.sha}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha=${c.sha}\n`);
  } catch (err) {
    // a saída do keytool -printcert só tem certificados públicos: vai inteira ao log
    console.log(saida.trim() || '(keytool sem saída)');
    falhar('assinatura do AAB', err);
  }
} else if (principal && process.argv[2] === 'target-sdk') {
  try {
    const arquivos = process.argv.slice(3);
    if (arquivos.length === 0) throw new Error('nenhum AndroidManifest.xml mesclado do release encontrado no build');
    const menor = targetSdkDosManifestos(arquivos.map((a) => readFileSync(a, 'utf8')));
    console.log(`targetSdkVersion ${menor} (mínimo da Play ${TARGET_SDK_MINIMO}) em ${arquivos.length} manifesto(s)`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `target_sdk=${menor}\n`);
  } catch (err) {
    falhar('targetSdkVersion', err);
  }
} else if (principal && process.argv[2] === 'certificado') {
  const saida = readFileSync(0, 'utf8');
  try {
    const c = certificadoDoApk(saida, process.env.ESPERADO);
    for (const l of c.dns) console.log(l);
    console.log(`SHA-256 do certificado: ${c.sha} (${c.conferido})`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha=${c.sha}\nconferido=${c.conferido}\n`);
  } catch (err) {
    // a saída do apksigner só tem certificados e erros de verificação (nada secreto): vai inteira ao log
    console.log(saida.trim() || '(apksigner sem saída)');
    falhar('assinatura', err);
  }
} else if (principal) {
  const raiz = fileURLToPath(new URL('../../', import.meta.url));
  try {
    const easJson = JSON.parse(readFileSync(resolve(raiz, 'apps/mobile/eas.json'), 'utf8'));
    const e = process.env;
    const plano = planoDoBuild({ easJson, variante: e.VARIANTE, versao: e.VERSAO, perfil: e.PERFIL, versionCode: e.VERSION_CODE_INFORMADO });
    const linhas = (o) => Object.entries(o).map(([k, v]) => `${k}=${v}\n`).join('');
    if (e.GITHUB_ENV) appendFileSync(e.GITHUB_ENV, linhas(plano.env));
    if (e.GITHUB_OUTPUT) appendFileSync(e.GITHUB_OUTPUT, linhas({ node: plano.node, nome: plano.nome, version_code: plano.versionCode }));
    console.log(`[android-build] ${plano.nome}: perfil ${plano.perfilEas}, versionCode ${plano.versionCode}, Node ${plano.node || '(do .nvmrc)'}`);
    console.log(`[android-build] env do perfil: ${Object.keys(plano.env).join(', ')}`);
  } catch (err) {
    falhar('android build', err);
  }
}
