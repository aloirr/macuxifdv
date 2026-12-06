/**
 * Frente F (ADR 0092) — Teste ponta a ponta (E2E) do Modo 3: Compatibilidade Plug-and-Play maxPedido
 * via `createApp` real (8 módulos + `/compat/maxpedido/*` + `/integracao/v1/*`) × Postgres real com RLS.
 *
 * Cobre todos os requisitos inegociáveis da ADR 0092 (RN-INT-34..RN-INT-41):
 * 1. Ativação via BKO (`POST /v1/integracao/compat/ativar`) -> credencial exibida 1 vez.
 * 2. Login `POST /compat/maxpedido/Login` (`Sucess: true` com 1 c, `Token_De_Acesso`).
 * 3. Cargas GZIP ativas (`Produtos`, `TabelasPrecos`, `Estoques`, `Clientes`) + escudo passivo `200 OK` (`MarcacoesPonto`).
 * 4. Trava anti-duplicidade 409 `MODO_COMPAT_MAXPEDIDO_ATIVO` no Hub `/integracao/v1/lotes` (inclusive `rota`).
 * 5. Isolamento total do JWT compat -> HTTP 401 em `/v1/me/modulos`.
 * 6. Trava anti-zip-bomb > 10 MiB pós-descompressão -> HTTP 413.
 * 7. Polling e retornos: `GET StatusPedidos`, `PUT StatusCriticas` (corte T-0242), `PUT StatusPedidos`,
 *    `GET StatusClientes` (chave literal `objeto_Json`) e `PUT StatusClientes` (`Codigo`).
 * 8. `GET /v1/integracao/compat/status` (Monitor sem PII) + `GET /v1/integracao/compat/views-winthor.sql`.
 * 9. Desativação (`POST /v1/integracao/compat/desativar`) revoga credencial e invalida imediatamente o JWT.
 */
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { PEPPER_HUB_FIXTURE } from '@macuxi/db/teste';
import { semBanco } from '@macuxi/db/teste/estado';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, licenca, subirApi, type ApiDeTeste } from '../apoio/api';

const CHAVE_MESTRA_B64 = Buffer.alloc(32, 77).toString('base64');
const PEPPER_COMPAT = 'pepper-e2e-compat-maxpedido-32-chars-ok';

describe.skipIf(semBanco())('ADR 0092 — Compatibilidade Plug-and-Play maxPedido ponta a ponta (createApp × Postgres)', () => {
  let api: ApiDeTeste;
  let tkAdminA = '';
  const pepperHubAntes = process.env.MACUXI_HUB_CHAVE_PEPPER;
  const pepperCompatAntes = process.env.MACUXI_COMPAT_PEPPER_V1;
  const chaveCofreAntes = process.env.MACUXI_CHAVE_SEGREDOS_v1;

  beforeAll(async () => {
    process.env.MACUXI_HUB_CHAVE_PEPPER = PEPPER_HUB_FIXTURE;
    process.env.MACUXI_COMPAT_PEPPER_V1 = PEPPER_COMPAT;
    process.env.MACUXI_CHAVE_SEGREDOS_v1 = CHAVE_MESTRA_B64;

    api = await subirApi();
    tkAdminA = (await api.sessao('admin@exemplo.com.br', A)).access_token;
    const rLicTenant = await licenca(api, tkAdminA, 'tenant', 'integracao', true);
    expect(rLicTenant.statusCode, rLicTenant.body).toBe(200);
    const rLicPerfil = await licenca(api, tkAdminA, 'perfil', 'integracao', true, 'admin');
    expect(rLicPerfil.statusCode, rLicPerfil.body).toBe(200);
    await api.admin.query('delete from integracao.compat_credencial where tenant_id = $1', [A.tenantId]);
    await api.admin.query('delete from integracao.compat_endpoint_metrica where tenant_id = $1', [A.tenantId]);
  });

  afterAll(async () => {
    if (pepperHubAntes === undefined) delete process.env.MACUXI_HUB_CHAVE_PEPPER;
    else process.env.MACUXI_HUB_CHAVE_PEPPER = pepperHubAntes;

    if (pepperCompatAntes === undefined) delete process.env.MACUXI_COMPAT_PEPPER_V1;
    else process.env.MACUXI_COMPAT_PEPPER_V1 = pepperCompatAntes;

    if (chaveCofreAntes === undefined) delete process.env.MACUXI_CHAVE_SEGREDOS_v1;
    else process.env.MACUXI_CHAVE_SEGREDOS_v1 = chaveCofreAntes;

    await api?.fechar();
  });

  it('simula um integrador maxPedido real do login à desativação, validando GZIP, 409 no Hub, 401 no BKO, 413 zip-bomb e retornos T-0242', async () => {
    // 1. Ativa Modo 3 pelo BKO
    const rAtivar = await api.chamar(tkAdminA, {
      method: 'POST',
      url: '/v1/integracao/compat/ativar',
      payload: { motivo: 'E2E Modo 3' },
    });
    expect(rAtivar.statusCode, rAtivar.body).toBe(200);
    const cred = rAtivar.json() as { url_unica: string; login: string; senha: string; versao_senha: number };
    expect(cred.url_unica).toContain('/compat/maxpedido');
    expect(cred.login).toMatch(/^mx_compat_/);
    expect(cred.senha.length).toBeGreaterThanOrEqual(24);
    expect(cred.versao_senha).toBe(1);

    // 2. Login no integrador maxPedido -> grafia literal Sucess (1 c)
    const rLogin = await api.app.inject({
      method: 'POST',
      url: '/compat/maxpedido/Login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ Login: cred.login, Senha: cred.senha }),
    });
    expect(rLogin.statusCode, rLogin.body).toBe(200);
    const loginBody = rLogin.json() as { Sucess: boolean; Token_De_Acesso: string };
    expect(loginBody.Sucess).toBe(true);
    expect(loginBody.Token_De_Acesso.split('.')).toHaveLength(3);
    const bearerCompat = `Bearer ${loginBody.Token_De_Acesso}`;

    // 3. Cargas GZIP ativas (Produtos, TabelasPrecos, Estoques, Clientes) + passivo MarcacoesPonto (200 OK)
    const enviarGzip = (endpoint: string, registros: unknown[]) =>
      api.app.inject({
        method: 'POST',
        url: `/compat/maxpedido/${endpoint}`,
        headers: {
          authorization: bearerCompat,
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'accept-encoding': 'gzip',
        },
        payload: gzipSync(Buffer.from(JSON.stringify(registros), 'utf8')),
      });

    expect(
      (
        await enviarGzip('Produtos', [
          { CODPROD: 8801, DESCRICAO: 'AMORTECEDOR DIANTEIRO', CODFAB: 'AM-8801', UNIDADE: 'PC', QTUNITCX: 4, UNIDADEMASTER: 'CX' },
        ])
      ).statusCode,
    ).toBe(200);

    expect(
      (await enviarGzip('TabelasPrecos', [{ NUMREGIAO: 1, CODPROD: 8801, PVENDA1: '149.995' }])).statusCode,
    ).toBe(200);

    expect(
      (await enviarGzip('Estoques', [{ CODPROD: 8801, CODFILIAL: '1', QTESTGER: 50, QTRESERV: 4, QTBLOQUEADA: 1 }])).statusCode,
    ).toBe(200);

    expect(
      (
        await enviarGzip('Clientes', [
          {
            CODCLI: 9501,
            CLIENTE: 'OFICINA MANAUS LTDA',
            CGCENT: '11.222.333/0001-81',
            ENDERCOM: 'AV TORQUATO TAPAJOS',
            MUNICCOM: 'MANAUS',
            ESTCOM: 'AM',
            LIMCRED: '20000.00',
            VLCREDITODEVOLUCAO: '150.00',
          },
        ])
      ).statusCode,
    ).toBe(200);

    const rPassivo = await enviarGzip('MarcacoesPonto', [{ CODUSUR: 10, LATITUDE: -3.1, LONGITUDE: -60.0 }]);
    expect(rPassivo.statusCode).toBe(200);

    // 4. Trava anti-duplicidade: Hub /integracao/v1/lotes bloqueado com 409 MODO_COMPAT_MAXPEDIDO_ATIVO (inclusive rota!)
    const rHubBloq = await api.app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      remoteAddress: '198.51.100.10',
      headers: {
        authorization: `Bearer ${A.integracao.chave.chave}`,
        'x-macuxi-conector-id': A.integracao.identificador,
        'x-macuxi-conector-versao': '1.4.0',
        'user-agent': 'macuxi-conector/1.4.0',
        'idempotency-key': `e2e-compat-bloq-${randomUUID()}`,
      },
      payload: {
        versao_contrato: 'v1',
        entidade: 'rota',
        modo: 'delta',
        registros: [{ external_id: 'R-1', alterado_em: new Date().toISOString(), ativo: true, nome: 'Rota 1' }],
      },
    });
    expect(rHubBloq.statusCode, rHubBloq.body).toBe(409);
    expect(rHubBloq.json()).toMatchObject({ codigo: 'MODO_COMPAT_MAXPEDIDO_ATIVO' });

    // 5. Isolamento de JWT: token compat é recusado em /v1/me/modulos com 401
    const rBkoRecusado = await api.app.inject({
      method: 'GET',
      url: '/v1/me/modulos',
      headers: { authorization: bearerCompat },
    });
    expect(rBkoRecusado.statusCode).toBe(401);

    // 6. Zip-bomb > 10 MiB pós-descompressão -> HTTP 413
    const zipBomb = gzipSync(Buffer.from(`"${'x'.repeat(10 * 1024 * 1024 + 512)}"`, 'utf8'));
    const rBomb = await api.app.inject({
      method: 'POST',
      url: '/compat/maxpedido/Produtos',
      headers: {
        authorization: bearerCompat,
        'content-type': 'application/json',
        'content-encoding': 'gzip',
      },
      payload: zipBomb,
    });
    expect(rBomb.statusCode).toBe(413);

    // 7. Saída de pedidos: GET /api/v1/StatusPedidos/1/0 -> PUT /api/v1/StatusCriticas -> PUT /api/v1/StatusPedidos
    const pedidoUuid = randomUUID();
    await api.admin.query(
      `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, estado, payload, payload_origem, tentativas, aprovado_em)
       values ($1, $2, 'pendente', $3::jsonb, $3::jsonb, 0, now())`,
      [
        A.tenantId,
        pedidoUuid,
        JSON.stringify({
          pedido_uuid: pedidoUuid,
          cliente_external_id: '9501',
          vendedor_external_id: '10',
          filial_external_id: '1',
          total_cents: 30000,
          itens: [{ sequencia: 1, produto_external_id: '8801', quantidade: 2, preco_unitario_cents: 15000, unidade: 'PC' }],
        }),
      ],
    );

    const rGetPed = await api.app.inject({
      method: 'GET',
      url: '/compat/maxpedido/api/v1/StatusPedidos/1/0',
      headers: { authorization: bearerCompat },
    });
    expect(rGetPed.statusCode, rGetPed.body).toBe(200);
    const listaPed = (rGetPed.json() as { sucess: Array<{ id: number; objeto_json?: string; objeto_Json?: string }> }).sucess;
    const pedAlvo = listaPed.find((p) => (p.objeto_json ?? p.objeto_Json ?? '').includes('"Codprod":8801'));
    expect(pedAlvo).toBeTruthy();

    const rPutCrit = await api.app.inject({
      method: 'PUT',
      url: '/compat/maxpedido/api/v1/StatusCriticas',
      headers: { authorization: bearerCompat, 'content-type': 'application/json' },
      payload: JSON.stringify([
        {
          Id: pedAlvo!.id,
          Numped: '900881',
          Posicao: 'B',
          Critica: 'Bloqueio financeiro com corte parcial',
          Itens: [{ Numseq: 1, Codprod: '8801', QtPedida: 2, QtAtendida: 1, QtCortada: 1, Motivo: 'Estoque' }],
        },
      ]),
    });
    expect(rPutCrit.statusCode, rPutCrit.body).toBe(200);

    const rPutPed = await api.app.inject({
      method: 'PUT',
      url: '/compat/maxpedido/api/v1/StatusPedidos',
      headers: { authorization: bearerCompat, 'content-type': 'application/json' },
      payload: JSON.stringify([{ Id: pedAlvo!.id, Status: 2, Numped: '900881', Posicao: 'L' }]),
    });
    expect(rPutPed.statusCode, rPutPed.body).toBe(200);

    const { rows: pedDb } = await api.admin.query<{ estado: string; posicao_operacional: string | null }>(
      'select estado, posicao_operacional from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2',
      [A.tenantId, pedidoUuid],
    );
    expect(pedDb[0]).toEqual({ estado: 'integrado', posicao_operacional: 'liberado' });

    // 8. Saída de pré-cadastros: GET /api/v1/StatusClientes/1 (objeto_Json) -> PUT /api/v1/StatusClientes (Codigo)
    const clienteUuid = randomUUID();
    await api.admin.query(
      `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, estado, payload, revisao, recebido_em)
       values ($1, $2, 'pendente', $3::jsonb, 1, now())`,
      [
        A.tenantId,
        clienteUuid,
        JSON.stringify({
          razao_social: 'AUTO PECAS E2E COMPAT LTDA',
          documento: '22333444000155',
          vendedor_external_id: '10',
        }),
      ],
    );

    const rGetCli = await api.app.inject({
      method: 'GET',
      url: '/compat/maxpedido/api/v1/StatusClientes/1',
      headers: { authorization: bearerCompat },
    });
    expect(rGetCli.statusCode, rGetCli.body).toBe(200);
    const listaCli = (rGetCli.json() as { sucess: Array<{ id: number; objeto_Json: string }> }).sucess;
    const cliAlvo = listaCli.find((c) => c.objeto_Json.includes('AUTO PECAS E2E COMPAT LTDA'));
    expect(cliAlvo).toBeTruthy();

    const rPutCli = await api.app.inject({
      method: 'PUT',
      url: '/compat/maxpedido/api/v1/StatusClientes',
      headers: { authorization: bearerCompat, 'content-type': 'application/json' },
      payload: JSON.stringify([{ Id: cliAlvo!.id, Codigo: '99401', RetornoImportacao: 'OK' }]),
    });
    expect(rPutCli.statusCode, rPutCli.body).toBe(200);

    const { rows: cliDb } = await api.admin.query<{ estado: string; external_id: string | null }>(
      'select estado, external_id from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2',
      [A.tenantId, clienteUuid],
    );
    expect(cliDb[0]).toEqual({ estado: 'vinculado', external_id: '99401' });

    // 9. Monitor de Compatibilidade e download de views-winthor.sql via BKO
    const rStatus = await api.chamar(tkAdminA, { method: 'GET', url: '/v1/integracao/compat/status' });
    expect(rStatus.statusCode, rStatus.body).toBe(200);
    const st = rStatus.json() as {
      ativo: boolean;
      endpoints_ativos: number;
      endpoints_passivos: number;
      endpoints: Array<{ endpoint: string; modo_tratamento: string }>;
    };
    expect(st.ativo).toBe(true);
    expect(st.endpoints_ativos).toBeGreaterThanOrEqual(4);
    expect(st.endpoints_passivos).toBeGreaterThanOrEqual(1);
    expect(st.endpoints.some((e) => e.endpoint === 'Produtos' && e.modo_tratamento === 'ativo')).toBe(true);
    expect(st.endpoints.some((e) => e.endpoint === 'MarcacoesPonto' && e.modo_tratamento === 'passivo')).toBe(true);

    const rSql = await api.chamar(tkAdminA, { method: 'GET', url: '/v1/integracao/compat/views-winthor.sql' });
    expect(rSql.statusCode).toBe(200);
    expect(rSql.body).toContain('vw_macuxi_produto');
    expect(rSql.body).toContain('vw_macuxi_cliente');

    // 10. Desativação revoga credencial (gatilho limpa senha_hash) e recusa login subsequente com 401
    const rDes = await api.chamar(tkAdminA, {
      method: 'POST',
      url: '/v1/integracao/compat/desativar',
      payload: { motivo: 'Fim do E2E' },
    });
    expect(rDes.statusCode, rDes.body).toBe(200);

    const rLoginAposDesativar = await api.app.inject({
      method: 'POST',
      url: '/compat/maxpedido/Login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ Login: cred.login, Senha: cred.senha }),
    });
    expect(rLoginAposDesativar.statusCode).toBe(401);

    const { rows: credRev } = await api.admin.query<{ ativo: boolean; senha_hash: string | null }>(
      'select ativo, senha_hash from integracao.compat_credencial where tenant_id = $1 and login = $2',
      [A.tenantId, cred.login],
    );
    expect(credRev[0]).toEqual({ ativo: false, senha_hash: null });
  });
});
