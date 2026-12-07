/**
 * Testes unitários dos contratos e validadores de `/config › Banco de Dados` (ADR 0091; RN-BD-05/06/08/13/14).
 */
import { describe, expect, it } from 'vitest';
import {
  AtivarBancoEntradaSchema,
  calcularHashParametrosDestino,
  CopiarBancoEntradaSchema,
  DestinoBancoSchema,
  InspecionarBancoEntradaSchema,
  InspecionarBancoRespostaSchema,
  PrepararBancoEntradaSchema,
  ProgressoOperacaoBancoSchema,
  redigirSegredosBanco,
  resumirDestinoSeguro,
  ReverterBancoEntradaSchema,
  ROTAS_BANCO_DADOS,
  StatusBancoRespostaSchema,
  TestarBancoEntradaSchema,
  TestarBancoRespostaSchema,
  UltimaViradaBancoSchema,
  validarCaPem,
  validarHostBancoDestino,
} from './banco-dados';

const DESTINO_VALIDO = {
  host: '10.42.0.15',
  porta: 5432,
  banco: 'macuxi',
  volume_gib: 100,
  admin_usuario: 'pgadmin',
  admin_senha: 'SuperSecretPassword!2026',
};

const CA_PEM_VALIDO = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----';

describe('RN-BD-05: validação de host, porta, identificadores e CA PEM', () => {
  it('aceita IPv4 privado, IPv6 privado e FQDN válidos', () => {
    expect(validarHostBancoDestino('10.42.0.15')).toBeNull();
    expect(validarHostBancoDestino('172.18.3.212')).toBeNull();
    expect(validarHostBancoDestino('db-prod-01.vpc.magalu.internal')).toBeNull();
    expect(validarHostBancoDestino('fd00::10')).toBeNull();
  });

  it('bloqueia localhost, loopback, metadata cloud e entradas com caracteres de shell/URL', () => {
    for (const host of [
      'localhost',
      'sub.localhost',
      '127.0.0.1',
      '127.10.20.30',
      '0.0.0.0',
      '::1',
      '169.254.169.254',
      'fe80::1',
      'metadata.google.internal',
      '10.0.0.1; rm -rf /',
      'postgres://10.0.0.1:5432/macuxi',
      'host..invalido',
    ]) {
      expect(validarHostBancoDestino(host)).not.toBeNull();
      expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, host }).success).toBe(false);
    }
  });

  it('rejeita porta fora de 1024..65535 e identificadores PG inválidos', () => {
    expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, porta: 80 }).success).toBe(false);
    expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, porta: 70000 }).success).toBe(false);
    expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, banco: 'macuxi;drop' }).success).toBe(false);
    expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, banco: 'MacuxiMaiusculo' }).success).toBe(false);
    expect(DestinoBancoSchema.safeParse({ ...DESTINO_VALIDO, admin_usuario: '1admin' }).success).toBe(false);
  });

  it('aceita certificado PEM válido e recusa chave privada ou lixo', () => {
    expect(validarCaPem(CA_PEM_VALIDO)).toBeNull();
    expect(validarCaPem('-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----')).toMatch(/Chave privada/i);
    expect(validarCaPem('-----BEGIN RSA PRIVATE KEY-----\nABC\n-----END RSA PRIVATE KEY-----')).toMatch(/Chave privada/i);
    expect(validarCaPem('nao e um pem')).toMatch(/Certificado CA inválido/i);
    expect(validarCaPem(`${CA_PEM_VALIDO}${'A'.repeat(70_000)}`)).toMatch(/64 KiB/i);
  });
});

describe('RN-BD-08 e RN-BD-13: resumo seguro, hash canônico e redação de segredos', () => {
  it('resumirDestinoSeguro remove admin_senha e ca_pem e calcula tls_modo corretamente', () => {
    const semCa = resumirDestinoSeguro(DESTINO_VALIDO);
    expect(semCa).not.toHaveProperty('admin_senha');
    expect(semCa).not.toHaveProperty('ca_pem');
    expect(semCa.tls_modo).toBe('require');
    expect(semCa.ca_sha256).toBeNull();

    const comCa = resumirDestinoSeguro({ ...DESTINO_VALIDO, ca_pem: CA_PEM_VALIDO });
    expect(comCa.tls_modo).toBe('verify-full');
    expect(comCa.ca_sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('calcularHashParametrosDestino muda ao alterar qualquer parâmetro de conexão', () => {
    const base = calcularHashParametrosDestino(DESTINO_VALIDO);
    expect(calcularHashParametrosDestino({ ...DESTINO_VALIDO, host: '10.42.0.16' })).not.toBe(base);
    expect(calcularHashParametrosDestino({ ...DESTINO_VALIDO, porta: 5433 })).not.toBe(base);
    expect(calcularHashParametrosDestino({ ...DESTINO_VALIDO, banco: 'macuxi_novo' })).not.toBe(base);
    expect(calcularHashParametrosDestino({ ...DESTINO_VALIDO, ca_pem: CA_PEM_VALIDO })).not.toBe(base);
  });

  it('redigirSegredosBanco mascara URLs postgres://, PGPASSWORD, PEM e segredos extras', () => {
    const bruto = `Falha em postgresql://pgadmin:SenhaTop@10.42.0.15:5432/macuxi PGPASSWORD=OutraSenha ${DESTINO_VALIDO.admin_senha} ${CA_PEM_VALIDO}`;
    const limpo = redigirSegredosBanco(bruto, [DESTINO_VALIDO.admin_senha]);
    expect(limpo).not.toContain('SenhaTop');
    expect(limpo).not.toContain('OutraSenha');
    expect(limpo).not.toContain(DESTINO_VALIDO.admin_senha);
    expect(limpo).not.toContain('MIIBIjAN');
    expect(limpo).toContain('postgresql://[REDIGIDO]');
  });
});

describe('Contratos Zod dos 7 verbos de Banco de Dados', () => {
  const OP_ID = '11111111-1111-4111-8111-111111111111';

  it('valida TestarBancoEntrada, PrepararBancoEntrada, CopiarBancoEntrada, AtivarBancoEntrada e ReverterBancoEntrada', () => {
    expect(TestarBancoEntradaSchema.parse({ destino: DESTINO_VALIDO }).modo_preparo).toBe('completo');
    expect(PrepararBancoEntradaSchema.parse({ operacao_id: OP_ID, destino: DESTINO_VALIDO }).modo_preparo).toBe('superadmin');
    expect(
      CopiarBancoEntradaSchema.parse({
        operacao_id: OP_ID,
        destino: DESTINO_VALIDO,
        confirmar_sobrescrita: true,
        senha_superadmin: 'Master#2026',
        codigo_totp: '123456',
      }).confirmar_sobrescrita,
    ).toBe(true);
    expect(
      AtivarBancoEntradaSchema.parse({
        operacao_id: OP_ID,
        destino: DESTINO_VALIDO,
        senha_superadmin: 'Master#2026',
      }).operacao_id,
    ).toBe(OP_ID);
    expect(
      ReverterBancoEntradaSchema.parse({
        senha_superadmin: 'Master#2026',
        motivo: 'Voltar para instância anterior',
      }).motivo,
    ).toBe('Voltar para instância anterior');
  });

  it('rejeita código TOTP fora de 6 dígitos e campos extras em modo strict', () => {
    expect(
      AtivarBancoEntradaSchema.safeParse({
        operacao_id: OP_ID,
        destino: DESTINO_VALIDO,
        senha_superadmin: 'Master#2026',
        codigo_totp: '12345',
      }).success,
    ).toBe(false);
    expect(
      CopiarBancoEntradaSchema.safeParse({
        destino: DESTINO_VALIDO,
        senha_superadmin: 'Master#2026',
        comando_shell: 'ls',
      }).success,
    ).toBe(false);
  });

  it('valida StatusBancoResposta e ProgressoOperacaoBanco com campos específicos do FDV (vector, RLS, timer)', () => {
    const status = StatusBancoRespostaSchema.parse({
      conectado: true,
      latencia_ms: 4,
      origem: 'secrets_github',
      controlador_disponivel: true,
      servidor: {
        host: '172.18.3.212',
        porta: 5432,
        banco: 'macuxi',
        versao_pg: '16.6',
        tls_ativo: true,
        tls_modo: 'verify-full',
        tls_versao: 'TLSv1.3',
        vector_versao: '0.8.0',
      },
      vector_versao: '0.8.0',
      recursos: {
        uso_bytes: 1_073_741_824,
        volume_gib: 100,
        uso_pct: 1,
        conexoes_ativas: 3,
        conexoes_totais: 12,
        conexoes_max: 100,
      },
      migracoes: { ultima_migracao: '0127_ibge_enderecos_caixa_master_preco_unidade', total_aplicadas: 127 },
      rls_violacoes: 0,
      tabelas_protegidas_rls: 74,
      ultimo_backup_timer: {
        timer_ativo: true,
        ultimo_em_utc: '2026-12-05T06:15:00.000Z',
        proximo_em_utc: '2026-12-06T06:15:00.000Z',
        situacao: 'ok',
        detalhe: 'macuxi-backup.timer ativo',
      },
      maiores_tabelas: [{ schema: 'catalogo', tabela: 'produto', tamanho_bytes: 2048000, linhas_estimadas: 12000 }],
      papeis: [
        {
          nome: 'macuxi_app',
          ativo: true,
          login: true,
          superuser: false,
          bypassrls: false,
          createdb: false,
          createrole: false,
          membro_manutencao: false,
          grants_tabela: 0,
          conforme: true,
          motivo_desvio: null,
        },
      ],
      pode_reverter: false,
      banco_anterior: null,
      totp_ativo_conta: false,
      atualizado_em_utc: '2026-12-05T22:00:00.000Z',
    });
    expect(status.vector_versao).toBe('0.8.0');
    expect(status.rls_violacoes).toBe(0);

    const progresso = ProgressoOperacaoBancoSchema.parse({
      operacao_id: OP_ID,
      tipo: 'copiar',
      status: 'concluida',
      etapa_atual: 4,
      progresso_pct: 100,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:00Z', concluida_em_utc: '2026-12-05T22:00:02Z', detalhe: null },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar worker', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:02Z', concluida_em_utc: '2026-12-05T22:00:03Z', detalhe: null },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Preparar e copiar dados', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:03Z', concluida_em_utc: '2026-12-05T22:00:25Z', detalhe: null },
        { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência pós-cópia', status: 'concluida', iniciada_em_utc: '2026-12-05T22:00:25Z', concluida_em_utc: '2026-12-05T22:00:28Z', detalhe: null },
      ],
      conferencia_pos_copia: {
        tabelas_conferidas: [{ tabela: 'plataforma.tenant', origem: 4, destino: 4, igual: true }],
        divergencias: 0,
        ultima_migracao_origem: '0127_ibge_enderecos_caixa_master_preco_unidade',
        ultima_migracao_destino: '0127_ibge_enderecos_caixa_master_preco_unidade',
        migracoes_iguais: true,
        papeis_ok: true,
        rls_violacoes: 0,
        vector_versao: '0.8.0',
      },
      pronto_para_ativar: true,
      worker_retomado: true,
      erro_codigo: null,
      erro_mensagem: null,
      iniciada_em_utc: '2026-12-05T22:00:00Z',
      atualizada_em_utc: '2026-12-05T22:00:28Z',
      concluida_em_utc: '2026-12-05T22:00:28Z',
    });
    expect(progresso.pronto_para_ativar).toBe(true);
  });

  it('valida inspecionar, campos multibanco opcionais em TestarBancoResposta e banco_origem em CopiarBancoEntrada', () => {
    expect(ROTAS_BANCO_DADOS.inspecionar).toBe('/v1/plataforma/banco/inspecionar');
    expect(InspecionarBancoEntradaSchema.parse({ destino: DESTINO_VALIDO }).destino.banco).toBe('macuxi');
    expect(
      InspecionarBancoRespostaSchema.parse({
        ok: true,
        banco_selecionado: 'macuxi',
        bancos_destino: [
          {
            nome: 'macuxi',
            tamanho_bytes: 1024000,
            tabelas_qtd: 68,
            ultima_migracao: '0139_remover_catalogo',
            rls_violacoes: 0,
            situacao: 'preparado',
          },
        ],
        bancos_origem: ['macuxi', 'macuxi_homolog'],
        tabelas: [{ schema: 'catalogo', tabela: 'produto', tamanho_bytes: 512000, linhas_estimadas: 4000 }],
        atualizado_em_utc: '2026-12-07T10:00:00.000Z',
      }).bancos_destino,
    ).toHaveLength(1);

    const testarOk = TestarBancoRespostaSchema.parse({
      ok: true,
      operacao_id: OP_ID,
      expira_em_utc: '2026-12-07T10:30:00.000Z',
      destino: { host: '10.42.0.15', porta: 5432, banco: 'macuxi', volume_gib: 100, tls_modo: 'require' },
      diagnostico: {
        versao_pg: '16.6',
        tls: true,
        tls_verificado: false,
        latencia_ms: 4,
        createdb: true,
        createrole: true,
        rota_dev: 'eth0',
        banco_existe: true,
        banco_tem_dados: false,
        tabelas_existentes: 0,
        espaco_livre_bytes: 50_000_000_000,
        tamanho_atual_bytes: 1_000_000,
        vector_versao: '0.8.0',
      },
      bancos_destino: [
        { nome: 'macuxi', tamanho_bytes: 8_388_608, tabelas_qtd: 0, ultima_migracao: null, rls_violacoes: 0, situacao: 'vazio' },
      ],
      bancos_origem: ['macuxi'],
    });
    expect(testarOk.bancos_destino?.[0]?.situacao).toBe('vazio');
    expect(testarOk.bancos_origem).toEqual(['macuxi']);

    expect(
      CopiarBancoEntradaSchema.parse({
        destino: DESTINO_VALIDO,
        banco_origem: 'macuxi_homolog',
        senha_superadmin: 'Master#2026',
      }).banco_origem,
    ).toBe('macuxi_homolog');
    expect(
      CopiarBancoEntradaSchema.safeParse({
        destino: DESTINO_VALIDO,
        banco_origem: 'Invalido;DROP',
        senha_superadmin: 'Master#2026',
      }).success,
    ).toBe(false);
  });

  it('aceita erro_worker (BD-04), situações incompleto/historico_ilegivel (BD-05) e conferência estendida (BD-01/BD-02)', () => {
    const progressoFalhaDupla = ProgressoOperacaoBancoSchema.parse({
      operacao_id: OP_ID,
      tipo: 'copiar',
      status: 'falhou',
      etapa_atual: 3,
      progresso_pct: 68,
      etapas: [
        { numero: 1, codigo: 'validar_destino', titulo: 'Validar destino', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:00Z', concluida_em_utc: '2026-12-07T10:00:01Z', detalhe: null },
        { numero: 2, codigo: 'pausar_worker', titulo: 'Pausar worker', status: 'concluida', iniciada_em_utc: '2026-12-07T10:00:01Z', concluida_em_utc: '2026-12-07T10:00:02Z', detalhe: null },
        { numero: 3, codigo: 'preparar_e_copiar', titulo: 'Preparar e copiar', status: 'falhou', iniciada_em_utc: '2026-12-07T10:00:02Z', concluida_em_utc: '2026-12-07T10:00:10Z', detalhe: 'pg_restore interrompido' },
        { numero: 4, codigo: 'conferencia_pos_copia', titulo: 'Conferência', status: 'pendente', iniciada_em_utc: null, concluida_em_utc: null, detalhe: null },
      ],
      conferencia_pos_copia: {
        tabelas_conferidas: [{ tabela: 'core.produto', origem: 10, destino: 10, igual: true }],
        divergencias: 0,
        divergencias_por_tenant: 0,
        tabelas_ausentes: [],
        checksums_ok: true,
        grants_verificados: true,
        rls_isolamento_ok: true,
        ultima_migracao_origem: '0139_remover_catalogo',
        ultima_migracao_destino: '0139_remover_catalogo',
        migracoes_iguais: true,
        papeis_ok: true,
        rls_violacoes: 0,
        vector_versao: '0.8.0',
      },
      pronto_para_ativar: false,
      worker_retomado: false,
      erro_codigo: 'ERRO_POSTGRESQL',
      erro_mensagem: 'pg_restore interrompido',
      erro_worker: 'O serviço worker não retornou ao estado running após a tentativa de retomada.',
      iniciada_em_utc: '2026-12-07T10:00:00Z',
      atualizada_em_utc: '2026-12-07T10:00:10Z',
      concluida_em_utc: '2026-12-07T10:00:10Z',
    });
    expect(progressoFalhaDupla.worker_retomado).toBe(false);
    expect(progressoFalhaDupla.erro_worker).toContain('running');

    const insp = InspecionarBancoRespostaSchema.parse({
      ok: true,
      banco_selecionado: 'macuxi_incompleto',
      bancos_destino: [
        { nome: 'macuxi_incompleto', tamanho_bytes: 8_388_608, tabelas_qtd: 1, ultima_migracao: '0139', rls_violacoes: 0, situacao: 'incompleto' },
        { nome: 'macuxi_ilegivel', tamanho_bytes: 8_388_608, tabelas_qtd: 1, ultima_migracao: null, rls_violacoes: null, situacao: 'historico_ilegivel' },
      ],
      bancos_origem: ['macuxi'],
      tabelas: [],
      atualizado_em_utc: '2026-12-07T10:00:00Z',
    });
    expect(insp.bancos_destino.map((b) => b.situacao)).toEqual(['incompleto', 'historico_ilegivel']);
  });

  it('valida UltimaViradaBancoSchema e campos opcionais operacao_vm_em_andamento/ultima_virada em StatusBancoRespostaSchema', () => {
    const viradaOk = UltimaViradaBancoSchema.parse({
      tipo: 'ativar',
      resultado: 'ok',
      host: '10.42.0.15',
      porta: 5432,
      banco: 'macuxi_novo',
      motivo: null,
      concluida_em_utc: '2026-12-07T18:00:00.000Z',
    });
    expect(viradaOk.resultado).toBe('ok');

    const viradaRollback = UltimaViradaBancoSchema.parse({
      tipo: 'ativar',
      resultado: 'rollback_executado',
      host: '10.42.0.15',
      porta: 5432,
      banco: 'macuxi_novo',
      motivo: 'Verificação de /v1/saude falhou em 30 segundos.',
      concluida_em_utc: '2026-12-07T18:01:00.000Z',
    });
    expect(viradaRollback.resultado).toBe('rollback_executado');

    expect(
      UltimaViradaBancoSchema.safeParse({
        tipo: 'copiar',
        resultado: 'ok',
        host: '10.42.0.15',
        porta: 5432,
        banco: 'macuxi',
        motivo: null,
        concluida_em_utc: '2026-12-07T18:00:00.000Z',
      }).success,
    ).toBe(false);

    const statusBase = {
      conectado: true,
      latencia_ms: 3,
      origem: 'superadmin' as const,
      controlador_disponivel: true,
      servidor: {
        host: '10.42.0.15',
        porta: 5432,
        banco: 'macuxi_novo',
        versao_pg: '16.6',
        tls_ativo: true,
        tls_modo: 'verify-full' as const,
        tls_versao: 'TLSv1.3',
        vector_versao: '0.8.0',
      },
      vector_versao: '0.8.0',
      recursos: {
        uso_bytes: 1_073_741_824,
        volume_gib: 100,
        uso_pct: 1,
        conexoes_ativas: 2,
        conexoes_totais: 8,
        conexoes_max: 100,
      },
      migracoes: { ultima_migracao: '0139_remover_catalogo', total_aplicadas: 139 },
      rls_violacoes: 0,
      tabelas_protegidas_rls: 74,
      ultimo_backup_timer: {
        timer_ativo: true,
        ultimo_em_utc: '2026-12-07T06:15:00.000Z',
        proximo_em_utc: '2026-12-08T06:15:00.000Z',
        situacao: 'ok' as const,
        detalhe: 'ok',
      },
      maiores_tabelas: [],
      papeis: [],
      pode_reverter: true,
      banco_anterior: null,
      totp_ativo_conta: false,
      atualizado_em_utc: '2026-12-07T18:05:00.000Z',
    };

    const semCampos = StatusBancoRespostaSchema.parse(statusBase);
    expect(semCampos.operacao_vm_em_andamento).toBeUndefined();
    expect(semCampos.ultima_virada).toBeUndefined();

    const comCampos = StatusBancoRespostaSchema.parse({
      ...statusBase,
      operacao_vm_em_andamento: true,
      ultima_virada: viradaOk,
    });
    expect(comCampos.operacao_vm_em_andamento).toBe(true);
    expect(comCampos.ultima_virada).toEqual(viradaOk);

    const comViradaNull = StatusBancoRespostaSchema.parse({
      ...statusBase,
      operacao_vm_em_andamento: false,
      ultima_virada: null,
    });
    expect(comViradaNull.operacao_vm_em_andamento).toBe(false);
    expect(comViradaNull.ultima_virada).toBeNull();
  });

  it('aceita admin_usuario opcional em status.servidor (retrocompatível), rejeita vazio e descarta segredos', () => {
    const statusBase = {
      conectado: true,
      latencia_ms: 2,
      origem: 'secrets_github' as const,
      controlador_disponivel: true,
      servidor: {
        host: '172.18.3.212',
        porta: 5432,
        banco: 'macuxi',
        versao_pg: '16.6',
        tls_ativo: true,
        tls_modo: 'require' as const,
        tls_versao: 'TLSv1.3',
        vector_versao: '0.8.0',
      },
      vector_versao: '0.8.0',
      recursos: {
        uso_bytes: 1_073_741_824,
        volume_gib: 100,
        uso_pct: 1,
        conexoes_ativas: 1,
        conexoes_totais: 5,
        conexoes_max: 100,
      },
      migracoes: { ultima_migracao: '0139_remover_catalogo', total_aplicadas: 139 },
      rls_violacoes: 0,
      tabelas_protegidas_rls: 74,
      ultimo_backup_timer: {
        timer_ativo: false,
        ultimo_em_utc: null,
        proximo_em_utc: null,
        situacao: 'inativo' as const,
        detalhe: null,
      },
      maiores_tabelas: [],
      papeis: [],
      pode_reverter: false,
      banco_anterior: null,
      totp_ativo_conta: false,
      atualizado_em_utc: '2026-12-07T20:00:00.000Z',
    };

    const semAdmin = StatusBancoRespostaSchema.parse(statusBase);
    expect(semAdmin.servidor.admin_usuario).toBeUndefined();

    const comAdmin = StatusBancoRespostaSchema.parse({
      ...statusBase,
      servidor: {
        ...statusBase.servidor,
        admin_usuario: 'pgadmin',
        admin_senha: 'SegredoNaoDevePassar!',
        ca_pem: CA_PEM_VALIDO,
      },
    });
    expect(comAdmin.servidor.admin_usuario).toBe('pgadmin');
    expect(comAdmin.servidor).not.toHaveProperty('admin_senha');
    expect(comAdmin.servidor).not.toHaveProperty('ca_pem');

    const comAdminVazio = StatusBancoRespostaSchema.safeParse({
      ...statusBase,
      servidor: { ...statusBase.servidor, admin_usuario: '' },
    });
    expect(comAdminVazio.success).toBe(false);
  });
});



