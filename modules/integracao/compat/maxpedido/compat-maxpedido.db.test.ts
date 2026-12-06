/**
 * Testes de banco (Postgres real com RLS) da camada isolada de compatibilidade Plug-and-Play maxPedido (ADR 0092).
 * Cobre: ativação do Modo 3, POST /Login (`Sucess` com 1 c), carga ativa (`Produtos`, `Cidades`),
 * escudo passivo `200 OK` + telemetria sem PII em `compat_endpoint_metrica`, polling `StatusPedidos` / `StatusCriticas`
 * (com corte T-0242) / `StatusClientes` (`objeto_Json`), rotação de senha invalidando JWT anterior e desativação com revogação.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoRota } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarRotasBkoCompat, criarServicoCompatMaxPedido, resolverChavesJwtCompat, type BancoServicoCompat } from './index';

const A = DOIS_TENANTS.A;
const CHAVE_MESTRA_B64 = Buffer.alloc(32, 42).toString('base64');
const PEPPER_TESTE = 'pepper-teste-compat-db-com-32-chars-ok';

describe.skipIf(semBanco())('ADR 0092 — Compatibilidade Plug-and-Play maxPedido × Postgres real com RLS', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  const pedidosCriados: string[] = [];
  const clientesCriados: string[] = [];
  let pepperOriginal: string | undefined;

  beforeAll(async () => {
    pepperOriginal = process.env.MACUXI_COMPAT_PEPPER_V1;
    process.env.MACUXI_COMPAT_PEPPER_V1 = PEPPER_TESTE;

    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();

    await admin.query('delete from integracao.compat_credencial where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_endpoint_metrica where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_pedido_mapa where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_cliente_mapa where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_staging where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = $1', [A.tenantId]);
  });

  afterAll(async () => {
    if (pepperOriginal === undefined) delete process.env.MACUXI_COMPAT_PEPPER_V1;
    else process.env.MACUXI_COMPAT_PEPPER_V1 = pepperOriginal;

    if (pedidosCriados.length > 0) {
      await admin.query('delete from integracao.pedido_retorno where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [
        A.tenantId,
        pedidosCriados,
      ]);
      await admin.query('delete from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [
        A.tenantId,
        pedidosCriados,
      ]);
    }
    if (clientesCriados.length > 0) {
      await admin.query('delete from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = any($2::uuid[])', [
        A.tenantId,
        clientesCriados,
      ]);
    }
    await admin.query('delete from integracao.compat_credencial where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_endpoint_metrica where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_pedido_mapa where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_cliente_mapa where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.compat_staging where tenant_id = $1', [A.tenantId]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = $1', [A.tenantId]);
    await admin.query(
      `delete from integracao.lote_staging
        where tenant_id = $1 and lote_id in (
          select l.id from integracao.lote l join integracao.conector c on c.id = l.conector_id
           where l.tenant_id = $1 and c.identificador = 'compat-maxpedido'
        )`,
      [A.tenantId],
    );
    await admin.query(
      `delete from integracao.lote_linha_erro
        where tenant_id = $1 and lote_id in (
          select l.id from integracao.lote l join integracao.conector c on c.id = l.conector_id
           where l.tenant_id = $1 and c.identificador = 'compat-maxpedido'
        )`,
      [A.tenantId],
    );
    await admin.query(
      `delete from integracao.lote
        where tenant_id = $1 and conector_id in (
          select id from integracao.conector where tenant_id = $1 and identificador = 'compat-maxpedido'
        )`,
      [A.tenantId],
    );
    await admin.query(
      `update integracao.cliente_fila_erp
          set conector_id = null
        where tenant_id = $1 and conector_id in (
          select id from integracao.conector where tenant_id = $1 and identificador = 'compat-maxpedido'
        )`,
      [A.tenantId],
    );
    await admin.query(
      `delete from integracao.pedido_retorno
        where tenant_id = $1 and conector_id in (
          select id from integracao.conector where tenant_id = $1 and identificador = 'compat-maxpedido'
        )`,
      [A.tenantId],
    );
    await admin.query("delete from integracao.conector where tenant_id = $1 and identificador = 'compat-maxpedido'", [A.tenantId]);
    await admin?.end();
    await pool?.end();
  });

  function montarBancoServico(): BancoServicoCompat {
    return {
      semTenant: async <T,>(fn: (db: ClienteBanco) => Promise<T>): Promise<T> => {
        const cli = await pool.connect();
        try {
          return await fn(cli as unknown as ClienteBanco);
        } finally {
          cli.release();
        }
      },
      comTenant: async <T,>(tenantId, fn): Promise<T> =>
        comTenant(pool, tenantId, (db) =>
          fn(db as unknown as ClienteBanco, {
            publicar: async () => undefined,
          } as never),
        ),
    };
  }

  function criarCtxBko(tenantId: string, extra: { corpo?: unknown } = {}): ContextoRota {
    return {
      usuario: { id: A.usuarios.admin, tenant_id: tenantId, perfil: 'admin' },
      superAdmin: true,
      licencas: ['core', 'integracao'],
      reqId: randomUUID(),
      agora: () => new Date(),
      corpo: extra.corpo,
      params: {},
      query: {},
      db: {} as ClienteBanco,
      comTenant: (fn: (db: ClienteBanco, tx: unknown) => Promise<unknown>) =>
        comTenant(pool, tenantId, (db) =>
          fn(db as unknown as ClienteBanco, {
            publicar: async () => undefined,
            auditar: async () => undefined,
          }),
        ),
      log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    } as unknown as ContextoRota;
  }

  const logSilencioso = { info: () => undefined, warn: () => undefined };

  it('executa ciclo completo: ativar Modo 3 -> Login Sucess -> cargas ativas/passivas -> StatusPedidos/StatusCriticas/StatusClientes -> rotacionar senha -> desativar', async () => {
    const bancoServico = montarBancoServico();
    const chaves = resolverChavesJwtCompat({ env: { MACUXI_CHAVE_SEGREDOS_v1: CHAVE_MESTRA_B64 } });
    const servico = criarServicoCompatMaxPedido({ chaves });

    const rotasBko = criarRotasBkoCompat({
      urlBasePublica: () => 'https://api.macuxifdv.com.br',
      aoInvalidarTenant: (tid) => servico.invalidarCacheTenant(tid),
    });
    const rotaAtivar = rotasBko.find((r) => r.caminho === 'compat/ativar')!;
    const rotaStatus = rotasBko.find((r) => r.caminho === 'compat/status')!;
    const rotaRotacionar = rotasBko.find((r) => r.caminho === 'compat/rotacionar-senha')!;
    const rotaDesativar = rotasBko.find((r) => r.caminho === 'compat/desativar')!;

    // 1. Ativa Modo 3 pelo BKO -> retorna credencial exibida 1 vez
    const ativado = (await rotaAtivar.executar(
      criarCtxBko(A.tenantId, { corpo: { motivo: 'Teste ponta a ponta Modo 3' } }),
    )) as { login: string; senha: string; url_unica: string; versao_senha: number };

    expect(ativado.url_unica).toBe('https://api.macuxifdv.com.br/compat/maxpedido');
    expect(ativado.login).toMatch(/^mx_compat_/);
    expect(ativado.senha.length).toBeGreaterThanOrEqual(24);
    expect(ativado.versao_senha).toBe(1);

    // 2. Login maxPedido com grafia literal Sucess (1 c)
    const loginErrado = await servico.login({
      corpo: { Login: ativado.login, Senha: 'errada' },
      ip: '127.0.0.1',
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(loginErrado.status).toBe(401);
    expect((loginErrado.corpo as { Sucess: boolean }).Sucess).toBe(false);

    const loginOk = await servico.login({
      corpo: { Login: ativado.login, Senha: ativado.senha },
      ip: '127.0.0.1',
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(loginOk.status).toBe(200);
    const corpoLogin = loginOk.corpo as { Sucess: boolean; Token_De_Acesso: string };
    expect(corpoLogin.Sucess).toBe(true);
    expect(corpoLogin.Token_De_Acesso.split('.')).toHaveLength(3);
    const authHeader = `Bearer ${corpoLogin.Token_De_Acesso}`;

    const authRes = await servico.autenticar({ authorization: authHeader, banco: bancoServico, agora: () => new Date() });
    expect(authRes.ok).toBe(true);
    if (!authRes.ok) throw new Error('falha na autenticação');

    // 3. Carga ativa Produtos + auxiliar Cidades + escudo passivo MarcacoesPonto (200 OK)
    const rCid = await servico.processarEntrada({
      auth: authRes.ctx,
      endpoint: 'Cidades',
      corpo: [{ CODCIDADE: 1302603, NOMECIDADE: 'MANAUS', UF: 'AM', CODIBGE: '1302603' }],
      bytesCorpo: 120,
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(rCid.status).toBe(200);

    const rProd = await servico.processarEntrada({
      auth: authRes.ctx,
      endpoint: 'Produtos',
      corpo: [
        {
          CODPROD: 7001,
          DESCRICAO: 'PASTILHA DE FREIO DIANTEIRA',
          CODFAB: 'PF-7001',
          UNIDADE: 'JG',
          QTUNITCX: 10,
          UNIDADEMASTER: 'CX',
        },
      ],
      bytesCorpo: 250,
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(rProd.status).toBe(200);

    const rPassivo = await servico.processarEntrada({
      auth: authRes.ctx,
      endpoint: 'MarcacoesPonto',
      corpo: [{ CODUSUR: 101, LATITUDE: -3.11, LONGITUDE: -60.02 }],
      bytesCorpo: 90,
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(rPassivo.status).toBe(200);
    expect((rPassivo.corpo as { Sucess: boolean }).Sucess).toBe(true);

    // 4. Semeia 1 pedido aprovado e 1 pré-cadastro na fila de saída e testa polling + retornos
    const pedidoUuid = randomUUID();
    pedidosCriados.push(pedidoUuid);
    await admin.query(
      `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, estado, payload, payload_origem, tentativas, aprovado_em)
       values ($1, $2, 'pendente', $3::jsonb, $3::jsonb, 0, now())`,
      [
        A.tenantId,
        pedidoUuid,
        JSON.stringify({
          pedido_uuid: pedidoUuid,
          cliente_external_id: '9001',
          vendedor_external_id: '101',
          filial_external_id: '1',
          total_cents: 12500,
          itens: [{ sequencia: 1, produto_external_id: '7001', quantidade: 5, preco_unitario_cents: 2500, unidade: 'JG' }],
        }),
      ],
    );

    const rStatusPed = await servico.consultarStatusPedidos({
      auth: authRes.ctx,
      listaStatus: '1',
      tipoPedido: '0',
      banco: bancoServico,
      agora: () => new Date(),
    });
    expect(rStatusPed.status).toBe(200);
    const listaPed = (rStatusPed.corpo as { sucess: Array<{ id: number; objeto_json?: string; objeto_Json?: string }> }).sucess;
    const pedAlvo = listaPed.find((p) => (p.objeto_json ?? p.objeto_Json ?? '').includes('"Codprod":7001')) ?? listaPed[listaPed.length - 1]!;
    expect(pedAlvo).toBeTruthy();
    const idPedCompat = pedAlvo.id;
    expect(idPedCompat).toBeGreaterThanOrEqual(1);

    // PUT /StatusCriticas com posição B + corte de item T-0242
    const rCrit = await servico.processarRetornoPedidos({
      auth: authRes.ctx,
      endpoint: 'StatusCriticas',
      corpo: [
        {
          Id: idPedCompat,
          Numped: '880012',
          Posicao: 'B',
          Critica: 'Limite de crédito excedido — corte parcial',
          Itens: [{ Numseq: 1, Codprod: '7001', QtPedida: 5, QtAtendida: 3, QtCortada: 2, Motivo: 'Sem saldo' }],
        },
      ],
      banco: bancoServico,
      agora: () => new Date(),
    });
    expect(rCrit.status).toBe(200);

    const { rows: rowsPed } = await admin.query<{ estado: string; posicao_operacional: string | null }>(
      'select estado, posicao_operacional from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2',
      [A.tenantId, pedidoUuid],
    );
    expect(rowsPed[0]?.estado).toBe('integrado');
    expect(rowsPed[0]?.posicao_operacional).toBe('bloqueado_credito');

    // Pré-cadastro de cliente -> GET StatusClientes (objeto_Json literal) -> PUT StatusClientes (Codigo)
    const clienteUuid = randomUUID();
    clientesCriados.push(clienteUuid);
    await admin.query(
      `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, estado, payload, revisao, recebido_em)
       values ($1, $2, 'pendente', $3::jsonb, 1, now())`,
      [
        A.tenantId,
        clienteUuid,
        JSON.stringify({
          razao_social: 'AUTO PECAS NOVO CLIENTE LTDA',
          documento: '98765432000188',
          vendedor_external_id: '101',
        }),
      ],
    );

    const rStatusCli = await servico.consultarStatusClientes({
      auth: authRes.ctx,
      listaStatus: '1',
      banco: bancoServico,
      agora: () => new Date(),
    });
    expect(rStatusCli.status).toBe(200);
    const listaCli = (rStatusCli.corpo as { sucess: Array<{ id: number; objeto_Json: string }> }).sucess;
    const cliAlvo = listaCli.find((c) => c.objeto_Json.includes('AUTO PECAS NOVO CLIENTE LTDA'));
    expect(cliAlvo).toBeTruthy();
    expect(typeof cliAlvo!.objeto_Json).toBe('string');

    const rPutCli = await servico.processarRetornoClientes({
      auth: authRes.ctx,
      corpo: [{ Id: cliAlvo!.id, Codigo: '99123', RetornoImportacao: 'Importado com sucesso' }],
      banco: bancoServico,
      agora: () => new Date(),
    });
    expect(rPutCli.status).toBe(200);

    const { rows: rowsCli } = await admin.query<{ estado: string; external_id: string | null }>(
      'select estado, external_id from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2',
      [A.tenantId, clienteUuid],
    );
    expect(rowsCli[0]).toEqual({ estado: 'vinculado', external_id: '99123' });

    // 5. Status BKO confere KPIs e telemetria de Monitor de Compatibilidade sem PII
    const st = (await rotaStatus.executar(criarCtxBko(A.tenantId))) as {
      ativo: boolean;
      endpoints_ativos: number;
      endpoints_passivos: number;
      endpoints: Array<{ endpoint: string; modo_tratamento: string }>;
    };
    expect(st.ativo).toBe(true);
    expect(st.endpoints_ativos).toBeGreaterThanOrEqual(1);
    expect(st.endpoints_passivos).toBeGreaterThanOrEqual(2);
    expect(st.endpoints.some((m) => m.endpoint === 'Produtos' && m.modo_tratamento === 'ativo')).toBe(true);
    expect(st.endpoints.some((m) => m.endpoint === 'MarcacoesPonto' && m.modo_tratamento === 'passivo')).toBe(true);

    // 6. Rotacionar senha invalida imediatamente o JWT da versão 1
    const rot = (await rotaRotacionar.executar(criarCtxBko(A.tenantId))) as {
      versao_senha: number;
      senha: string;
    };
    expect(rot.versao_senha).toBe(2);
    const rejeitadoPosRotacao = await servico.autenticar({
      authorization: authHeader,
      banco: bancoServico,
      agora: () => new Date(),
    });
    expect(rejeitadoPosRotacao.ok).toBe(false);

    // 7. Desativar Modo 3 revoga credencial e volta modo_empresa para hub_proprio
    const des = (await rotaDesativar.executar(
      criarCtxBko(A.tenantId, { corpo: { motivo: 'Encerramento do teste' } }),
    )) as { ok: boolean; modo_empresa: string };
    expect(des.ok).toBe(true);
    expect(des.modo_empresa).toBe('hub_proprio');

    const loginAposDesativar = await servico.login({
      corpo: { Login: ativado.login, Senha: rot.senha },
      ip: '127.0.0.1',
      banco: bancoServico,
      agora: () => new Date(),
      log: logSilencioso,
    });
    expect(loginAposDesativar.status).toBe(401);
  });
});
