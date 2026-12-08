import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  AAD_EMAIL_ERP,
  AAD_EMAIL_FDV,
  cifrarCofreEmail,
  criarControladorDbctl,
  decifrarCofreEmail,
  TABELAS_CONFERENCIA_FDV,
  validarIntegridadeSchemaFdv,
} from './producao/dbctl-servidor.mjs';

const DESTINO = {
  host: '10.42.0.50',
  porta: 5432,
  banco: 'macuxi_novo',
  volume_gib: 50,
  admin_usuario: 'pgadmin',
  admin_senha: 'Senha-Admin-PG-Test#2026',
};

function criarAmbienteTemporario(comErp = false) {
  const base = mkdtempSync(path.join(tmpdir(), 'fdv-dbctl-setup-'));
  const dirConfig = path.join(base, 'etc-fdv');
  const dirApp = path.join(base, 'opt-fdv');
  const dirConfigErp = path.join(base, 'etc-erp');
  const dirAppErp = path.join(base, 'opt-erp');
  const dirTmpBase = path.join(base, 'tmp');
  mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
  mkdirSync(dirApp, { recursive: true, mode: 0o750 });
  mkdirSync(dirTmpBase, { recursive: true, mode: 0o700 });

  const chaveFdv = randomBytes(32);
  const caminhoChave = path.join(dirConfig, 'dbctl-master.key');
  writeFileSync(caminhoChave, chaveFdv.toString('hex'), { mode: 0o600 });
  chmodSync(caminhoChave, 0o600);

  writeFileSync(
    path.join(dirApp, '.env'),
    'MACUXI_PG_APP_SENHA=app-pass-test-123\nMACUXI_PG_WORKER_SENHA=worker-pass-test-123\n',
    { mode: 0o600 },
  );
  writeFileSync(path.join(dirApp, 'portal.env'), 'MACUXI_PG_PORTAL_SENHA=portal-pass-test-123\n', { mode: 0o600 });

  let chaveErp = null;
  if (comErp) {
    mkdirSync(dirConfigErp, { recursive: true, mode: 0o750 });
    mkdirSync(dirAppErp, { recursive: true, mode: 0o750 });
    chaveErp = randomBytes(32);
    writeFileSync(path.join(dirConfigErp, 'dbctl-master.key'), chaveErp.toString('hex'), { mode: 0o600 });
  }

  return {
    base,
    dirConfig,
    dirApp,
    dirConfigErp,
    dirAppErp,
    dirTmpBase,
    caminhoChave,
    chaveFdv,
    chaveErp,
    caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
    caminhoLock: path.join(base, 'vm.lock'),
    limpar: () => rmSync(base, { recursive: true, force: true }),
  };
}

describe('dbctl-servidor: cofre SMTP (0600), preservação de senha mascarada, setup-token, trava e regressão core.produto', () => {
  it('cifra e decifra cofre SMTP (0600) com AAD_EMAIL_FDV, preserva senha mascarada na edição/teste e sincroniza ERP quando escopo=ambos', async () => {
    const amb = criarAmbienteTemporario(true);
    try {
      const servicosRecriados = [];
      const senhasUsadasNoTeste = [];
      const ctl = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirConfigErp: amb.dirConfigErp,
        dirAppErp: amb.dirAppErp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        conferirRota: false,
        recriarServicos: async () => {
          servicosRecriados.push('api+worker');
        },
        sondarSaude: async () => ({ ok: true, versao: 'v1.0.70' }),
        testarConexaoSmtp: async (cfg) => {
          senhasUsadasNoTeste.push(cfg.senha);
          return { ok: true, categoria: 'ok', mensagem: 'Conexão validada.', latencia_ms: 12 };
        },
      });

      const senhaOriginal = 'S3nh4-SMTP-Cofre-Forte!';
      const rSalvar = await ctl.processarMensagem({
        verbo: 'email_salvar',
        smtp: {
          host: 'smtp.provedor.test',
          porta: 587,
          tls: 'starttls',
          usuario: 'envio@macuxifdv.com.br',
          senha: senhaOriginal,
          remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
          escopo: 'ambos',
        },
      });

      assert.equal(rSalvar.ok, true);
      assert.equal(rSalvar.status, 'ativo');
      assert.equal(rSalvar.tem_senha, true);
      assert.equal(rSalvar.erp_sincronizado, true);
      assert.equal('senha' in rSalvar, false);
      assert.equal(servicosRecriados.length, 1);

      // Permissões 0600 no cofre cifrado e no email.env; 0640 no meta sem senha
      const stCofre = statSync(ctl.caminhos.caminhoEmailCofre);
      assert.equal(stCofre.mode & 0o777, 0o600);
      const stEnv = statSync(path.join(amb.dirApp, 'email.env'));
      assert.equal(stEnv.mode & 0o777, 0o600);
      const metaTexto = readFileSync(ctl.caminhos.caminhoEmailMeta, 'utf8');
      assert.ok(!metaTexto.includes(senhaOriginal));

      // Decifra apenas com AAD_EMAIL_FDV; AAD errado falha fechada
      const decifrado = decifrarCofreEmail(readFileSync(ctl.caminhos.caminhoEmailCofre), amb.chaveFdv, AAD_EMAIL_FDV);
      assert.equal(decifrado.senha, senhaOriginal);
      assert.throws(() => decifrarCofreEmail(readFileSync(ctl.caminhos.caminhoEmailCofre), amb.chaveFdv, AAD_EMAIL_ERP));

      // ERP recebeu cofre cifrado com a chave e AAD do ERP
      const cofreErp = path.join(amb.dirConfigErp, 'email-gerenciado.env.enc');
      assert.equal(existsSync(cofreErp), true);
      const decErp = decifrarCofreEmail(readFileSync(cofreErp), amb.chaveErp, AAD_EMAIL_ERP);
      assert.equal(decErp.senha, senhaOriginal);

      // Edição e teste SEM reenviar senha preservam a senha cifrada do cofre
      const rTestar = await ctl.processarMensagem({
        verbo: 'email_testar_conexao',
        smtp: {
          host: 'smtp.provedor.test',
          porta: 587,
          tls: 'starttls',
          usuario: 'envio@macuxifdv.com.br',
          remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
          escopo: 'produto',
        },
      });
      assert.equal(rTestar.ok, true);
      assert.deepEqual(senhasUsadasNoTeste, [senhaOriginal]);

      const rEditar = await ctl.processarMensagem({
        verbo: 'email_salvar',
        smtp: {
          host: 'smtp2.provedor.test',
          porta: 465,
          tls: 'tls',
          usuario: 'envio@macuxifdv.com.br',
          senha: '',
          remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
          escopo: 'produto',
        },
      });
      assert.equal(rEditar.ok, true);
      assert.equal(rEditar.host, 'smtp2.provedor.test');
      const decEditado = decifrarCofreEmail(readFileSync(ctl.caminhos.caminhoEmailCofre), amb.chaveFdv, AAD_EMAIL_FDV);
      assert.equal(decEditado.senha, senhaOriginal);

      // Helper direto cifrarCofreEmail
      const direto = cifrarCofreEmail({ senha: 'abc' }, amb.chaveFdv, AAD_EMAIL_FDV);
      assert.equal(decifrarCofreEmail(direto, amb.chaveFdv, AAD_EMAIL_FDV).senha, 'abc');
    } finally {
      amb.limpar();
    }
  });

  it('setup-token de uso único, expiração e trava definitiva pós-setup-concluido.json (SETUP_ENCERRADO)', async () => {
    const amb = criarAmbienteTemporario();
    let agoraMs = Date.parse('2026-12-08T02:00:00.000Z');
    try {
      const ctl = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        relogio: () => new Date(agoraMs),
      });

      const gerado = await ctl.processarMensagem({ verbo: 'setup_gerar_codigo', ttl_minutos: 10 });
      assert.equal(gerado.ok, true);
      assert.ok(gerado.codigo.length >= 20);
      assert.equal(statSync(ctl.caminhos.caminhoSetupToken).mode & 0o777, 0o600);

      // Código errado falha
      const errado = await ctl.processarMensagem({ verbo: 'setup_consumir_codigo', codigo: 'ERRADO-0000' });
      assert.equal(errado.ok, false);
      assert.equal(errado.codigo, 'SETUP_CODIGO_INVALIDO');

      // Consome 1x -> sucesso
      const ok1 = await ctl.processarMensagem({ verbo: 'setup_consumir_codigo', codigo: gerado.codigo });
      assert.equal(ok1.ok, true);
      assert.equal(ok1.autorizado, true);

      // Reuso do mesmo código -> SETUP_CODIGO_JA_USADO
      const reuso = await ctl.processarMensagem({ verbo: 'setup_consumir_codigo', codigo: gerado.codigo });
      assert.equal(reuso.ok, false);
      assert.equal(reuso.codigo, 'SETUP_CODIGO_JA_USADO');

      // Gera novo e avança relógio 11 min -> SETUP_CODIGO_EXPIRADO
      const gerado2 = await ctl.processarMensagem({ verbo: 'setup_gerar_codigo', ttl_minutos: 10 });
      agoraMs += 11 * 60_000;
      const exp = await ctl.processarMensagem({ verbo: 'setup_consumir_codigo', codigo: gerado2.codigo });
      assert.equal(exp.ok, false);
      assert.equal(exp.codigo, 'SETUP_CODIGO_EXPIRADO');

      // Conclui setup -> grava setup-concluido.json (0640) e trava definitivamente
      const conc = await ctl.processarMensagem({ verbo: 'setup_concluir', superadmin_email_mascarado: 'a***@macuxifdv.com.br' });
      assert.equal(conc.ok, true);
      assert.equal(existsSync(ctl.caminhos.caminhoSetupConcluido), true);
      assert.equal(statSync(ctl.caminhos.caminhoSetupConcluido).mode & 0o777, 0o640);

      const bloquear1 = await ctl.processarMensagem({ verbo: 'setup_gerar_codigo' });
      assert.equal(bloquear1.ok, false);
      assert.equal(bloquear1.codigo, 'SETUP_ENCERRADO');

      const bloquear2 = await ctl.processarMensagem({ verbo: 'setup_consumir_codigo', codigo: gerado2.codigo });
      assert.equal(bloquear2.ok, false);
      assert.equal(bloquear2.codigo, 'SETUP_ENCERRADO');
    } finally {
      amb.limpar();
    }
  });

  it('trava concorrente (OPERACAO_EM_ANDAMENTO) e rollback automático em email_salvar se saúde falhar', async () => {
    const amb = criarAmbienteTemporario();
    try {
      let liberarPrimeira;
      const primeiraEmCurso = new Promise((r) => {
        liberarPrimeira = r;
      });
      let entrouPrimeira;
      const sinalEntrou = new Promise((r) => {
        entrouPrimeira = r;
      });

      const ctl = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        recriarServicos: async () => {
          entrouPrimeira();
          await primeiraEmCurso;
        },
        sondarSaude: async () => ({ ok: false, versao: null }),
        timeoutSaudeMs: 50,
        intervaloSaudeMs: 10,
      });

      const p1 = ctl.processarMensagem({
        verbo: 'email_salvar',
        smtp: {
          host: 'smtp.teste.local',
          porta: 587,
          tls: 'starttls',
          usuario: 'u@teste.local',
          senha: 'SenhaRollback#123',
          remetente: 'nao-responda@teste.local',
          escopo: 'produto',
        },
      });
      await sinalEntrou;

      // Segunda chamada concorrente deve ser barrada pelo lock
      const r2 = await ctl.processarMensagem({ verbo: 'email_pendente' });
      assert.equal(r2.ok, false);
      assert.equal(r2.codigo, 'OPERACAO_EM_ANDAMENTO');

      liberarPrimeira();
      const r1 = await p1;
      assert.equal(r1.ok, false);
      assert.equal(r1.codigo, 'ROLLBACK_EXECUTADO');
      assert.equal(r1.rollback_executado, true);
      // Rollback removeu o cofre novo (não existia antes)
      assert.equal(existsSync(ctl.caminhos.caminhoEmailCofre), false);
    } finally {
      amb.limpar();
    }
  });

  it('extensão pgvector opcional: emite vector_aviso sem bloquear quando MACUXI_EXIGIR_VECTOR != 1 e bloqueia quando exigirVector=true', async () => {
    const amb = criarAmbienteTemporario();
    try {
      const sondaSemVector = async () => ({
        versao_pg: '16.6',
        tls: true,
        tls_verificado: true,
        latencia_ms: 4,
        createdb: true,
        createrole: true,
        banco_existe: false,
        banco_tem_dados: false,
        tabelas_existentes: 0,
        espaco_livre_bytes: 50 * 1024 ** 3,
        tamanho_atual_bytes: 0,
        vector_versao: null,
      });

      const ctlFlex = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        conferirRota: false,
        exigirVector: false,
        sondarDestino: sondaSemVector,
      });
      const rOk = await ctlFlex.processarMensagem({ verbo: 'testar', destino: DESTINO });
      assert.equal(rOk.ok, true);
      assert.equal(rOk.diagnostico.vector_versao, null);
      assert.ok(String(rOk.diagnostico.vector_aviso ?? '').includes('pgvector'));

      const ctlEstrito = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        conferirRota: false,
        exigirVector: true,
        sondarDestino: sondaSemVector,
      });
      const rBloq = await ctlEstrito.processarMensagem({ verbo: 'testar', destino: DESTINO });
      assert.equal(rBloq.ok, false);
      assert.equal(rBloq.codigo, 'VECTOR_INDISPONIVEL');
    } finally {
      amb.limpar();
    }
  });

  it('REGRESSÃO core.produto (a): banco vazio preparado com sucesso no modo primeira_instalacao contendo core.produto (sem copiar origem)', async () => {
    const amb = criarAmbienteTemporario();
    let bancoCriado = false;
    let migracoesAplicadas = false;
    let tentouLerSuperAdminOrigem = false;
    try {
      const ctl = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        conferirRota: false,
        exigirVector: false,
        executar: async (comando, args) => {
          if (comando === 'psql') {
            const idxC = args.indexOf('-c');
            const sql = idxC >= 0 ? args[idxC + 1] : '';
            const idxF = args.indexOf('-f');
            if (idxF >= 0) return { stdout: 'GRANT\n', stderr: '' };
            if (sql.includes("current_setting('server_version')")) {
              return { stdout: `16.6|t|TLSv1.3|t|t|${bancoCriado ? 't' : 'f'}\n`, stderr: '' };
            }
            if (sql.includes('pg_available_extensions')) return { stdout: '\n', stderr: '' };
            if (sql.includes('pg_database where datname')) return { stdout: bancoCriado ? '1\n' : '\n', stderr: '' };
            if (sql.toLowerCase().startsWith('create database ')) {
              bancoCriado = true;
              return { stdout: 'CREATE DATABASE\n', stderr: '' };
            }
            if (sql.includes('create extension if not exists vector')) {
              throw Object.assign(new Error('extension "vector" is not available'), { stderr: 'ERROR: extension "vector" is not available' });
            }
            if (sql.includes('jsonb_agg') && sql.includes('from plataforma.super_admin')) {
              tentouLerSuperAdminOrigem = true;
              throw new Error('primeira_instalacao não pode ler super_admin de banco de origem inexistente');
            }
            if (sql.includes('information_schema.tables')) {
              return { stdout: migracoesAplicadas ? `${TABELAS_CONFERENCIA_FDV.join('\n')}\n` : '\n', stderr: '' };
            }
            if (sql.includes('public.macuxi_migracao') && !sql.includes('has_table_privilege')) {
              return { stdout: migracoesAplicadas ? '0137_plataforma_usuarios\n' : '\n', stderr: '' };
            }
            if (sql.includes('pg_roles where rolname in')) {
              return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
            }
            if (sql.includes("extname = 'vector'")) return { stdout: '\n', stderr: '' };
            const mReg = /to_regclass\('([^']+)'\)/i.exec(sql);
            if (mReg) return { stdout: migracoesAplicadas ? `${mReg[1]}\n` : '\n', stderr: '' };
            if (sql.includes('not c.relrowsecurity')) return { stdout: '0|12|24\n', stderr: '' };
            if (sql.includes('from plataforma.tenant t where t.deleted_at is null')) return { stdout: '\n', stderr: '' };
            if (sql.includes('begin; select count(*) from core.produto; commit;')) return { stdout: '0\n', stderr: '' };
            if (sql.includes("count(*) filter (where tenant_id::text <> '")) return { stdout: '0|0\n', stderr: '' };
            if (sql.includes('plataforma.tenants_ativos()')) return { stdout: '0|0\n', stderr: '' };
            if (sql.includes('plataforma.sa_contas_para_login')) return { stdout: '0\n', stderr: '' };
            if (sql.includes('has_table_privilege')) return { stdout: 'f|f|f|f\n', stderr: '' };
            return { stdout: '0\n', stderr: '' };
          }
          if (comando === 'docker' && args.includes('banco') && args.includes('migrar') && args.includes('up')) {
            migracoesAplicadas = true;
            return { stdout: 'migracoes ok\n', stderr: '' };
          }
          return { stdout: '0\n', stderr: '' };
        },
      });

      const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
      assert.equal(rTestar.ok, true);

      const rPrep = await ctl.processarMensagem({
        verbo: 'preparar',
        operacao_id: rTestar.operacao_id,
        destino: DESTINO,
        modo_preparo: 'primeira_instalacao',
      });
      assert.equal(rPrep.ok, true, `erro inesperado: ${JSON.stringify(rPrep)}`);
      assert.equal(rPrep.resumo.modo_preparo, 'primeira_instalacao');
      assert.equal(rPrep.resumo.banco_criado, true);
      assert.ok(String(rPrep.resumo.vector_aviso ?? '').includes('pgvector'));
      assert.equal(tentouLerSuperAdminOrigem, false);
    } finally {
      amb.limpar();
    }
  });

  it('REGRESSÃO core.produto (b): banco com public.macuxi_migracao preenchida mas core.produto ausente falha com SCHEMA_INCONSISTENTE', async () => {
    // 1. Validação pura
    const puro = validarIntegridadeSchemaFdv(
      ['plataforma.tenant', 'plataforma.super_admin', 'core.usuario', 'core.cliente', 'vendedor.pedido'],
      ['0001_init', '0137_plataforma_usuarios'],
    );
    assert.equal(puro.ok, false);
    assert.equal(puro.codigo, 'SCHEMA_INCONSISTENTE');
    assert.deepEqual(puro.tabelas_ausentes, ['core.produto']);

    // 2. Integração no verbo preparar do dbctl-servidor
    const amb = criarAmbienteTemporario();
    try {
      const ctl = criarControladorDbctl({
        dirConfig: amb.dirConfig,
        dirApp: amb.dirApp,
        dirTmpBase: amb.dirTmpBase,
        caminhoChave: amb.caminhoChave,
        caminhoAuditoria: amb.caminhoAuditoria,
        caminhoLock: amb.caminhoLock,
        conferirRota: false,
        exigirVector: false,
        executar: async (comando, args) => {
          if (comando === 'psql') {
            const idxC = args.indexOf('-c');
            const sql = idxC >= 0 ? args[idxC + 1] : '';
            if (args.includes('-f')) return { stdout: 'GRANT\n', stderr: '' };
            if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|t\n', stderr: '' };
            if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
            if (sql.includes('pg_database where datname')) return { stdout: '1\n', stderr: '' };
            if (sql.includes('information_schema.tables')) {
              // Faltando propositalmente core.produto (simulando migração quebrada/regressão)
              return {
                stdout: 'plataforma.tenant\nplataforma.super_admin\ncore.usuario\ncore.cliente\nvendedor.pedido\n',
                stderr: '',
              };
            }
            if (sql.includes('public.macuxi_migracao')) return { stdout: '0137_plataforma_usuarios\n', stderr: '' };
            return { stdout: '0\n', stderr: '' };
          }
          return { stdout: 'ok\n', stderr: '' };
        },
      });

      const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
      assert.equal(rTestar.ok, true);

      const rPrep = await ctl.processarMensagem({
        verbo: 'preparar',
        operacao_id: rTestar.operacao_id,
        destino: DESTINO,
        modo_preparo: 'primeira_instalacao',
      });
      assert.equal(rPrep.ok, false);
      assert.equal(rPrep.codigo, 'SCHEMA_INCONSISTENTE');
      assert.deepEqual(rPrep.tabelas_ausentes, ['core.produto']);
    } finally {
      amb.limpar();
    }
  });
});
