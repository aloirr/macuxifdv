/**
 * Testes abrangentes do Lote D da Esteira Turbo Macuxi (FDV — T-0249):
 * - Manifesto Ed25519 (12 campos obrigatórios, assinatura, verificação offline e falha fechada sob adulteração);
 * - Empacotamento .tar.zst (zstd -T0) + .tar.gz, falha fechada se IMAGEM_BKO ausente, SHA256SUMS interno + externo obrigatórios;
 * - 4 provas obrigatórias pós-deploy + rollback automático via aplicar-release-s3.sh;
 * - 6 shards calibrados por duração real (incluindo @macuxi/db normal e admin sem superusuário);
 * - Prefixo imutável S3 staging/releases e cálculo mobile_afetado desde última versão mobile publicada (nunca HEAD~1).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { calcularMobileAfetado, lerWorkspace, mobileAfetado } from '../ci/escopo.mjs';
import { conferirPacoteStaging, prefixoReleaseS3, prefixoStagingS3 } from '../ci/producao-conferir.mjs';
import { DURACOES_REAIS_S, SEM_SUPER, dividir, duracaoDoPacote, itensDoWorkspace } from '../ci/shards.mjs';
import {
  assinarManifestoJson,
  gerarParChavesEd25519,
  serializarManifesto,
  verificarManifestoAssinado,
} from './producao/manifesto-pacote.mjs';
import { avaliarQuatroProvas } from './producao/verificar-pos-deploy.mjs';

const DIR_DEPLOY = path.dirname(fileURLToPath(import.meta.url));
const DIR_PROD = path.resolve(DIR_DEPLOY, 'producao');
const DIR_REPO = path.resolve(DIR_DEPLOY, '..', '..');
const SHA40 = 'a'.repeat(40);
const SHA40_BASE = '1'.repeat(40);
const HASH64 = 'b'.repeat(64);
const HASH64_B = 'c'.repeat(64);

const tmpBase = mkdtempSync(path.join(tmpdir(), 'esteira-turbo-fdv-'));
after(() => rmSync(tmpBase, { recursive: true, force: true }));

function criarStubDocker(binDir, logFile, { temBko = true } = {}) {
  mkdirSync(binDir, { recursive: true });
  const dockerBin = path.join(binDir, 'docker');
  writeFileSync(
    dockerBin,
    `#!/usr/bin/env bash
set -euo pipefail
echo "docker $*" >> "${logFile}"
if [ "\${1:-}" = "image" ] && [ "\${2:-}" = "inspect" ]; then
  if [ "${temBko ? '1' : '0'}" = "0" ] && [[ "\${3:-}" == *bko* ]]; then
    echo "Error: No such image: \${3:-}" >&2
    exit 1
  fi
  echo "sha256:${'d'.repeat(64)}"
  exit 0
fi
if [ "\${1:-}" = "save" ]; then
  out=""
  shift
  while [ $# -gt 0 ]; do
    if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi
  done
  printf 'FAKE-DOCKER-IMAGE-TAR\\n' > "$out"
  exit 0
fi
exit 0
`,
    { mode: 0o755 },
  );
  chmodSync(dockerBin, 0o755);
}

describe('Esteira Turbo Macuxi — Lote D (FDV)', () => {
  it('manifesto Ed25519 amarra os 12 campos, verifica offline e falha fechado sob adulteração', () => {
    const par1 = gerarParChavesEd25519();
    const par2 = gerarParChavesEd25519();
    const dados = {
      produto: 'fdv',
      versao: 'v1.0.78',
      sha: SHA40,
      pacote_arquivo: 'macuxifdv-v1.0.78.tar.zst',
      pacote_sha256: HASH64,
      sha256sums_interno_sha256: HASH64_B,
      imagens_digests: { api: 'sha256:1', bko: 'sha256:2' },
      mail_incluido: false,
      migracao_head: '0120_teste.sql',
      issue_numero: 1310,
      aprovado_por: 'aloirr',
      aprovado_em_utc: '2026-12-09T02:00:00.000Z',
    };
    const json = serializarManifesto(dados);
    const sig = assinarManifestoJson(json, par1.privadaPem);

    assert.equal(
      verificarManifestoAssinado({
        manifestoJson: json,
        assinaturaB64: sig,
        chavePublicaPem: par1.publicaPem,
        pacoteSha256Esperado: HASH64,
        sha256sumsInternoEsperado: HASH64_B,
        produtoEsperado: 'fdv',
      }).ok,
      true,
    );
    assert.equal(
      verificarManifestoAssinado({ manifestoJson: json, assinaturaB64: sig, chavePublicaPem: par2.publicaPem }).ok,
      false,
    );
    assert.equal(
      verificarManifestoAssinado({
        manifestoJson: json.replace('v1.0.78', 'v1.0.79'),
        assinaturaB64: sig,
        chavePublicaPem: par1.publicaPem,
      }).ok,
      false,
    );
  });

  it('empacotar-versao.sh do FDV FALHA FECHADO (exit 1) se IMAGEM_BKO faltar e gera SHA256SUMS interno + externo em .tar.zst', () => {
    const binSemBko = path.join(tmpBase, 'bin-sem-bko');
    criarStubDocker(binSemBko, path.join(tmpBase, 'docker-sem-bko.log'), { temBko: false });
    const falhaBko = spawnSync(
      'bash',
      [
        path.join(DIR_PROD, 'empacotar-versao.sh'),
        '--versao',
        'v1.0.78',
        '--imagem-api',
        'macuxi-api-prod:v1.0.78',
        '--imagem-bko',
        'macuxi-bko-prod:v1.0.78',
        '--saida',
        path.join(tmpBase, 'dist-falha'),
      ],
      { env: { ...process.env, PATH: `${binSemBko}:${process.env.PATH}` }, encoding: 'utf8' },
    );
    assert.notEqual(falhaBko.status, 0, 'empacotar-versao.sh deve falhar fechado sem IMAGEM_BKO');
    assert.match(falhaBko.stderr, /IMAGEM_BKO/);

    // Com API + BKO presentes -> gera .tar.zst com SHA256SUMS interno + externo e valida assinatura Ed25519
    const binOk = path.join(tmpBase, 'bin-ok');
    criarStubDocker(binOk, path.join(tmpBase, 'docker-ok.log'), { temBko: true });
    const relDir = path.join(tmpBase, 'release-zst');
    const emp = spawnSync(
      'bash',
      [
        path.join(DIR_PROD, 'empacotar-versao.sh'),
        '--versao',
        'v1.0.78',
        '--sha',
        SHA40,
        '--imagem-api',
        'macuxi-api-prod:v1.0.78',
        '--imagem-bko',
        'macuxi-bko-prod:v1.0.78',
        '--formato',
        'zst',
        '--saida',
        relDir,
      ],
      { env: { ...process.env, PATH: `${binOk}:${process.env.PATH}` }, encoding: 'utf8', timeout: 60_000 },
    );
    assert.equal(emp.status, 0, `${emp.stdout}\n${emp.stderr}`);
    const pacoteZst = path.join(relDir, 'macuxifdv-v1.0.78.tar.zst');
    assert.equal(existsSync(pacoteZst), true);

    // Verifica que SHA256SUMS interno está dentro do pacote e passa no --apenas-verificar
    const privArq = path.join(tmpBase, 'priv.pem');
    const pubArq = path.join(tmpBase, 'pub.pem');
    assert.equal(
      spawnSync(process.execPath, [path.join(DIR_PROD, 'manifesto-pacote.mjs'), 'gerar-chaves', '--privada', privArq, '--publica', pubArq]).status,
      0,
    );
    assert.equal(
      spawnSync(
        process.execPath,
        [
          path.join(DIR_PROD, 'manifesto-pacote.mjs'),
          'assinar',
          '--manifesto',
          path.join(relDir, 'manifesto-base.json'),
          '--saida-manifesto',
          path.join(relDir, 'manifesto.json'),
          '--saida-sig',
          path.join(relDir, 'manifesto.json.sig'),
          '--chave-privada',
          privArq,
          '--issue-numero',
          '1310',
          '--aprovado-por',
          'aloirr',
        ],
      ).status,
      0,
    );

    const verif = spawnSync(
      'bash',
      [
        path.join(DIR_PROD, 'instalar-pacote.sh'),
        '--pacote',
        pacoteZst,
        '--checksums',
        path.join(relDir, 'SHA256SUMS'),
        '--manifesto',
        path.join(relDir, 'manifesto.json'),
        '--chave-publica',
        pubArq,
        '--exigir-assinatura',
        '--apenas-verificar',
      ],
      { encoding: 'utf8' },
    );
    assert.equal(verif.status, 0, `${verif.stdout}\n${verif.stderr}`);
    assert.match(verif.stdout, /externa \+ interna/);

    // Rollback automático em aplicar-release-s3.sh sob falha nas 4 provas pós-deploy
    const dirApp = path.join(tmpBase, 'opt-fdv');
    const dirCfg = path.join(tmpBase, 'etc-fdv');
    mkdirSync(dirApp, { recursive: true });
    mkdirSync(dirCfg, { recursive: true });
    writeFileSync(path.join(dirApp, 'imagens.env'), 'MACUXI_VERSAO=v1.0.77\n');
    writeFileSync(path.join(dirApp, 'compose.yml'), '# compose anterior v1.0.77\n');
    writeFileSync(path.join(dirApp, '.env'), 'A=1\n');
    writeFileSync(path.join(dirCfg, 'setup-concluido.json'), '{"ok":true}\n');

    const verificadorFalho = path.join(tmpBase, 'verificador-falho.mjs');
    writeFileSync(verificadorFalho, 'console.error("falha simulada na prova (d)"); process.exit(1);\n');
    const instaladorNoop = path.join(tmpBase, 'instalador-noop.sh');
    writeFileSync(instaladorNoop, `#!/usr/bin/env bash\nset -e\necho "MACUXI_VERSAO=v1.0.78" > "${dirApp}/imagens.env"\n`, { mode: 0o755 });
    chmodSync(instaladorNoop, 0o755);

    const rb = spawnSync(
      'bash',
      [
        path.join(DIR_PROD, 'aplicar-release-s3.sh'),
        '--versao',
        'v1.0.78',
        '--sha',
        SHA40,
        '--dir-release',
        relDir,
        '--chave-publica',
        pubArq,
        '--pasta',
        dirApp,
        '--config-dir',
        dirCfg,
        '--trava',
        path.join(tmpBase, 'deploy-fdv.lock'),
        '--tentativas',
        '1',
      ],
      {
        env: {
          ...process.env,
          PATH: `${binOk}:${process.env.PATH}`,
          MACUXI_VERIFICADOR_POS_DEPLOY: verificadorFalho,
          MACUXI_INSTALADOR_PACOTE: instaladorNoop,
        },
        encoding: 'utf8',
      },
    );
    assert.equal(rb.status, 3, `esperado código 3 de rollback, recebido ${rb.status}: ${rb.stdout}\n${rb.stderr}`);
    assert.match(`${rb.stdout}\n${rb.stderr}`, /ROLLBACK AUTOMÁTICO/);
    assert.match(readFileSync(path.join(dirApp, 'imagens.env'), 'utf8'), /MACUXI_VERSAO=v1\.0\.77/);
  });

  it('4 provas pós-deploy, 6 shards calibrados, S3 staging e mobile_afetado desde última versão mobile publicada', () => {
    assert.equal(
      avaliarQuatroProvas({
        versaoEsperada: 'v1.0.78',
        saudeApi: { status: 200, json: { versao: 'v1.0.78', modo: 'operacao', banco: 'ok' } },
        statusWeb: 200,
        migracaoHeadEsperada: '0120_teste.sql',
        migracaoResultado: { ok: true, headAplicada: true, errosGrantRls: 0 },
        workerEstado: { status: 'running', restarting: false, restartCount: 0, health: 'healthy' },
      }).ok,
      true,
    );

    const ws = lerWorkspace(DIR_REPO);
    const itens = itensDoWorkspace(ws, DIR_REPO, '', true);
    assert.ok(DURACOES_REAIS_S['@macuxi/db'] >= 280 && DURACOES_REAIS_S['@macuxi/db'] <= 350);
    assert.ok(DURACOES_REAIS_S[SEM_SUPER] >= 280 && DURACOES_REAIS_S[SEM_SUPER] <= 350);
    const shards6 = dividir(itens, 6);
    assert.equal(shards6.length, 6);
    assert.ok(Math.max(...shards6.map((s) => s.soma)) <= 340);
    assert.ok(duracaoDoPacote('@macuxi/pacote-futuro', null) >= 10);

    assert.equal(
      prefixoStagingS3({ produto: 'fdv', versao: 'v1.0.78', sha: SHA40 }),
      `s3://macuxi-pacotes-offline-883332786767/staging/fdv/v1.0.78/${SHA40}/`,
    );
    assert.equal(
      prefixoReleaseS3({ produto: 'fdv', versao: 'v1.0.78', sha: SHA40 }),
      `s3://macuxi-pacotes-offline-883332786767/releases/fdv/v1.0.78/${SHA40}/`,
    );
    assert.equal(
      conferirPacoteStaging(
        { produto: 'fdv', versao: 'v1.0.78', sha: SHA40 },
        () => 'macuxifdv-v1.0.78.tar.zst\nSHA256SUMS\nmanifesto-base.json\n',
      ).erro,
      undefined,
    );

    // mobile_afetado: cobre os 6 caminhos oficiais, nunca apenas HEAD~1, fallback seguro true
    assert.equal(mobileAfetado(['apps/api/src/servidor.ts', 'modules/vendedor/api/rotas.ts']), false);
    for (const afetado of [
      'apps/mobile/app/index.tsx',
      'modules/vendedor/app/PedidoTela.tsx',
      'packages/ui/src/Botao.tsx',
      'packages/platform-sdk/src/tipos.ts',
      'eas.json',
      '.github/workflows/android-build.yml',
    ]) {
      assert.equal(mobileAfetado([afetado]), true, afetado);
    }
    assert.equal(mobileAfetado(null), true);

    // Sem base mobile publicada -> fallback seguro true
    const semBase = calcularMobileAfetado({ shaAlvo: SHA40 }, () => '');
    assert.equal(semBase.mobile_afetado, true);

    // Com base mobile publicada e diff só em apps/api -> false
    const chamadas = [];
    const soApi = calcularMobileAfetado(
      { shaAlvo: SHA40, baseMobileSha: SHA40_BASE },
      (...args) => {
        chamadas.push(args);
        if (args[0] === 'rev-parse') return SHA40;
        if (args[0] === 'diff') return 'apps/api/src/servidor.ts\n';
        return '';
      },
    );
    assert.equal(soApi.mobile_afetado, false);
    assert.ok(chamadas.some((c) => c[0] === 'diff' && c.includes(SHA40_BASE) && c.includes(SHA40)));
  });
});
