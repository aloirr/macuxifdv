import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { criarControladorDbctl } from './producao/dbctl-servidor.mjs';

const raiz = mkdtempSync(path.join(tmpdir(), 'macuxi-fdv-dbctl-virada-test-'));
after(() => rmSync(raiz, { recursive: true, force: true }));

describe('macuxi-fdv-dbctl — virada resiliente (operacao_vm_em_andamento e ultima_virada)', () => {
  const SENHA_SECRETA = 'SenhaUltraSecreta#2026!';
  const DESTINO = {
    host: '10.42.0.77',
    porta: 5432,
    banco: 'macuxi_novo',
    volume_gib: 100,
    admin_usuario: 'pgadmin',
    admin_senha: SENHA_SECRETA,
  };

  function prepararDirAppBase(base) {
    const dirApp = path.join(base, 'app');
    mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOrigem2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'imagens.env'), 'MACUXI_VERSAO=v1.0.50\nMACUXI_PG_SSL_LIBPQ=require\nMACUXI_PG_SSL_NODE=no-verify\n', { mode: 0o600 });
    return dirApp;
  }

  const SONDAR_OK = async () => ({
    versao_pg: '16.6',
    tls: true,
    tls_verificado: false,
    latencia_ms: 4,
    createdb: true,
    createrole: true,
    banco_existe: true,
    banco_tem_dados: false,
    tabelas_existentes: 0,
    espaco_livre_bytes: 50 * 1024 * 1024 * 1024,
    tamanho_atual_bytes: 1024 * 1024,
    vector_versao: '0.8.0',
  });

  const BACKUP_TIMER_OK = async () => ({
    timer_ativo: true,
    ultimo_em_utc: '2026-12-07T06:00:00.000Z',
    proximo_em_utc: '2026-12-08T06:00:00.000Z',
    situacao: 'ok',
    detalhe: 'ativo',
  });

  it('a) durante verboAtivar em andamento retorna operacao_vm_em_andamento=true; ao concluir retorna false e ultima_virada ok persistida (0640)', async () => {
    const base = mkdtempSync(path.join(raiz, 'virada-ok-'));
    const dirConfig = path.join(base, 'etc');
    const dirApp = prepararDirAppBase(base);
    const caminhoLock = path.join(base, 'vm.lock');

    // Arquivo de lock vazio sem flock ativo não deve marcar operacao_vm_em_andamento=true
    writeFileSync(caminhoLock, '', { mode: 0o600 });

    let entrouRecriar;
    let liberarRecriar;
    const promessaEntrou = new Promise((r) => {
      entrouRecriar = r;
    });
    const promessaLiberar = new Promise((r) => {
      liberarRecriar = r;
    });

    const ctl = criarControladorDbctl({
      dirConfig,
      caminhoChave: path.join(base, 'master.key'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock,
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      timeoutSaudeMs: 200,
      intervaloSaudeMs: 20,
      validarCaPem: async () => undefined,
      lerBackupTimer: BACKUP_TIMER_OK,
      sondarDestino: SONDAR_OK,
      recriarServicos: async () => {
        entrouRecriar();
        await promessaLiberar;
      },
      sondarSaude: async () => ({ ok: true, versao: 'v1.0.50' }),
    });

    const stAntes = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(stAntes.ok, true);
    assert.equal(stAntes.operacao_vm_em_andamento, false);
    assert.equal(stAntes.ultima_virada, null);

    const rTest = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    assert.equal(rTest.ok, true);

    const pAtivar = ctl.processarMensagem({
      verbo: 'ativar',
      operacao_id: rTest.operacao_id,
      destino: DESTINO,
    });
    await promessaEntrou;

    const stDurante = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(stDurante.ok, true);
    assert.equal(stDurante.operacao_vm_em_andamento, true);

    liberarRecriar();
    const rAtivar = await pAtivar;
    assert.equal(rAtivar.ok, true);

    const stDepois = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(stDepois.ok, true);
    assert.equal(stDepois.operacao_vm_em_andamento, false);
    assert.equal(stDepois.ultima_virada.tipo, 'ativar');
    assert.equal(stDepois.ultima_virada.resultado, 'ok');
    assert.equal(stDepois.ultima_virada.host, DESTINO.host);
    assert.equal(stDepois.ultima_virada.porta, DESTINO.porta);
    assert.equal(stDepois.ultima_virada.banco, DESTINO.banco);
    assert.equal(stDepois.ultima_virada.motivo, null);
    assert.equal(typeof stDepois.ultima_virada.concluida_em_utc, 'string');

    // Persistência em ultima-virada.json modo 0640 e sem segredos
    const arqUltima = path.join(dirConfig, 'ultima-virada.json');
    assert.equal(statSync(arqUltima).mode & 0o777, 0o640);
    const bruto = readFileSync(arqUltima, 'utf8');
    assert.ok(!bruto.includes(SENHA_SECRETA));

    // Nova instância do controlador hidrata ultima_virada do disco
    const ctlNovo = criarControladorDbctl({
      dirConfig,
      caminhoChave: path.join(base, 'master.key'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock,
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      lerBackupTimer: BACKUP_TIMER_OK,
    });
    const stReiniciado = await ctlNovo.processarMensagem({ verbo: 'status' });
    assert.deepEqual(stReiniciado.ultima_virada, stDepois.ultima_virada);
  });

  it('b) quando verboAtivar falha e executa rollback, status retorna operacao_vm_em_andamento=false e ultima_virada rollback_executado sem vazar senha', async () => {
    const base = mkdtempSync(path.join(raiz, 'virada-rollback-'));
    const dirConfig = path.join(base, 'etc');
    const dirApp = prepararDirAppBase(base);
    let chamadasCompose = 0;

    const ctl = criarControladorDbctl({
      dirConfig,
      caminhoChave: path.join(base, 'master.key'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      timeoutSaudeMs: 120,
      intervaloSaudeMs: 20,
      validarCaPem: async () => undefined,
      lerBackupTimer: BACKUP_TIMER_OK,
      sondarDestino: SONDAR_OK,
      recriarServicos: async () => {
        chamadasCompose += 1;
        if (chamadasCompose === 1) {
          throw new Error(`falha em postgresql://pgadmin:${SENHA_SECRETA}@10.42.0.77:5432/macuxi_novo PGPASSWORD=${SENHA_SECRETA}`);
        }
      },
      sondarSaude: async () => ({ ok: true, versao: 'v1.0.50' }),
    });

    const rTest = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    const rAtivar = await ctl.processarMensagem({
      verbo: 'ativar',
      operacao_id: rTest.operacao_id,
      destino: DESTINO,
    });
    assert.equal(rAtivar.ok, false);
    assert.equal(rAtivar.codigo, 'ROLLBACK_EXECUTADO');

    const st = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(st.ok, true);
    assert.equal(st.operacao_vm_em_andamento, false);
    assert.equal(st.ultima_virada.tipo, 'ativar');
    assert.equal(st.ultima_virada.resultado, 'rollback_executado');
    assert.equal(st.ultima_virada.host, DESTINO.host);
    assert.equal(st.ultima_virada.porta, DESTINO.porta);
    assert.equal(st.ultima_virada.banco, DESTINO.banco);
    assert.equal(typeof st.ultima_virada.motivo, 'string');
    assert.ok(!st.ultima_virada.motivo.includes(SENHA_SECRETA));
    assert.ok(st.ultima_virada.motivo.includes('[REDIGIDO]'));

    const brutoDisco = readFileSync(path.join(dirConfig, 'ultima-virada.json'), 'utf8');
    assert.ok(!brutoDisco.includes(SENHA_SECRETA));
  });

  it('c) quando verboReverter conclui (ok ou falhou), status retorna ultima_virada correspondente sem vazar segredos', async () => {
    const base = mkdtempSync(path.join(raiz, 'virada-reverter-'));
    const dirConfig = path.join(base, 'etc');
    const dirApp = prepararDirAppBase(base);
    let falharSaudeReversao = false;

    const ctl = criarControladorDbctl({
      dirConfig,
      caminhoChave: path.join(base, 'master.key'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      timeoutSaudeMs: 100,
      intervaloSaudeMs: 20,
      validarCaPem: async () => undefined,
      lerBackupTimer: BACKUP_TIMER_OK,
      sondarDestino: SONDAR_OK,
      recriarServicos: async () => undefined,
      sondarSaude: async () => (falharSaudeReversao ? { ok: false, versao: null } : { ok: true, versao: 'v1.0.50' }),
    });

    const rTest = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    const rAtivar = await ctl.processarMensagem({
      verbo: 'ativar',
      operacao_id: rTest.operacao_id,
      destino: DESTINO,
    });
    assert.equal(rAtivar.ok, true);

    const rRevOk = await ctl.processarMensagem({ verbo: 'reverter', motivo: 'Retorno planejado' });
    assert.equal(rRevOk.ok, true);

    const stRevOk = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(stRevOk.operacao_vm_em_andamento, false);
    assert.equal(stRevOk.ultima_virada.tipo, 'reverter');
    assert.equal(stRevOk.ultima_virada.resultado, 'ok');
    assert.equal(stRevOk.ultima_virada.host, '172.18.3.212');
    assert.equal(stRevOk.ultima_virada.porta, 5432);
    assert.equal(stRevOk.ultima_virada.banco, 'macuxi');
    assert.equal(stRevOk.ultima_virada.motivo, null);

    // Também cobre falha de saúde em verboReverter -> resultado: 'falhou'
    falharSaudeReversao = true;
    const rRevFalha = await ctl.processarMensagem({ verbo: 'reverter' });
    assert.equal(rRevFalha.ok, false);
    const stRevFalha = await ctl.processarMensagem({ verbo: 'status' });
    assert.equal(stRevFalha.operacao_vm_em_andamento, false);
    assert.equal(stRevFalha.ultima_virada.tipo, 'reverter');
    assert.equal(stRevFalha.ultima_virada.resultado, 'falhou');
    assert.equal(typeof stRevFalha.ultima_virada.motivo, 'string');
    assert.ok(!stRevFalha.ultima_virada.motivo.includes('SenhaOrigem2026'));
  });
});
