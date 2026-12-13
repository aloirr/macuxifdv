/**
 * Teste de regressão PG16 real para o Achado 2B-03 (P1):
 * Agendador periódico do Consumidor REST do FDV (`consumidor-erp-agendador.ts`) consulta retornos pendentes
 * de pré-cadastros (`integracao.cliente_fila_erp`, estado `enviado`) e de pedidos (`integracao.pedido_fila_erp`,
 * estados `enviado`/`integrado`/`faturado_parcial`) quando `webhook_ativo = false` (modo padrão),
 * refletindo recusa/aprovação de pré-cadastro e posição operacional (`em_separacao`) de pedido sem webhook.
 *
 * Pula sem Postgres; com `MACUXI_PG_EXIGIR=1` falha.
 */
import { randomUUID } from 'node:crypto';
import { manifest as core } from '@macuxi/core/manifest';
import { manifest as integracao } from '@macuxi/integracao/manifest';
import {
  carregarChavesConexaoErp,
  cifrarSegredoConexaoErp,
  type PortaHttpErp,
} from '@macuxi/integracao/api';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { definirModuloApi, HKDF_ERP_REST_CHAVE_API, type ModuloId } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarBancoApp } from '../src/banco';
import { criarAgendadorConsumidorErp, RECURSOS_DELTA_CONSUMIDOR_ERP } from '../src/consumidor-erp-agendador';

const MODULOS_INTEGRACAO = [
  definirModuloApi({ manifesto: core }),
  definirModuloApi({ manifesto: integracao }),
];

const A = DOIS_TENANTS.A.tenantId;
const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;
const AGORA = new Date('2026-12-13T14:00:00.000Z');

describe.skipIf(semBanco())('2B-03 (P1) — Agendador do Consumidor REST faz polling de retornos com webhook_ativo = false × PG16 real', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  const clienteUuid = randomUUID();
  const pedidoUuid = randomUUID();
  const clienteUuidWebhook = randomUUID();
  const pedidoUuidWebhook = randomUUID();
  const conexaoId = randomUUID();
  let conectorId: string;
  let criouConector = false;

  const limpar = async () => {
    await admin.query('delete from integracao.pedido_retorno where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [A, [pedidoUuid, pedidoUuidWebhook]]);
    await admin.query('delete from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = any($2::uuid[])', [A, [pedidoUuid, pedidoUuidWebhook]]);
    await admin.query('delete from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = any($2::uuid[])', [A, [clienteUuid, clienteUuidWebhook]]);
    await admin.query('delete from integracao.webhook_recebido where tenant_id = $1', [A]);
    await admin.query('delete from integracao.erp_cursor where tenant_id = $1', [A]);
    await admin.query('delete from integracao.conexao_erp_rest where tenant_id = $1', [A]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = $1', [A]);
    await admin.query(
      `delete from plataforma.evento
        where tenant_id = $1
          and nome in ('integracao.cliente.retorno_erp@1', 'integracao.pedido.retorno_erp@1')
          and (payload->>'cliente_uuid' = any($2::text[]) or payload->>'pedido_uuid' = any($3::text[]))`,
      [A, [clienteUuid, clienteUuidWebhook], [pedidoUuid, pedidoUuidWebhook]],
    );
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    await limpar();

    // Configura modo consumidor_erp_rest + conexão ativa com webhook_ativo = false
    await admin.query(
      `insert into integracao.empresa_modo (tenant_id, modo)
       values ($1, 'consumidor_erp_rest')`,
      [A],
    );

    const cifra = cifrarSegredoConexaoErp(CHAVES, {
      tenantId: A,
      conexaoId,
      finalidade: HKDF_ERP_REST_CHAVE_API,
      segredo: 'mxe_chave_erp_2b03_0123456789abcdef',
    });

    await admin.query(
      `insert into integracao.conexao_erp_rest (
         id, tenant_id, url_base, conector_id, chave_api_prefixo,
         chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao,
         cadencia_delta_min, webhook_ativo, ativo
       ) values ($1, $2, 'https://erp.macuxifdv.com.br', 'conector-2b03', 'mxe_chav', $3, $4, $5, $6, 15, false, true)`,
      [conexaoId, A, cifra.cifrado, cifra.iv, cifra.tag, cifra.versao],
    );

    // Marca cursores delta como recém sincronizados para focar o ciclo no polling de retornos
    for (const rec of RECURSOS_DELTA_CONSUMIDOR_ERP) {
      await admin.query(
        `insert into integracao.erp_cursor (tenant_id, conexao_id, recurso, ultimo_sucesso_em)
         values ($1, $2, $3, $4::timestamptz)`,
        [A, conexaoId, rec, AGORA.toISOString()],
      );
    }

    // Reusa conector existente da fixture (ou cria com recebe_pedidos = false para não colidir com conector_recebe_pedidos_uk)
    const rExistente = await admin.query<{ id: string }>(
      'select id from integracao.conector where tenant_id = $1 and deleted_at is null limit 1',
      [A],
    );
    if (rExistente.rows[0]?.id) {
      conectorId = rExistente.rows[0].id;
    } else {
      const rHubCon = await admin.query<{ id: string }>(
        `insert into integracao.conector (tenant_id, identificador, nome, ativo, recebe_pedidos)
         values ($1, $2, 'Conector Teste 2B03', true, false)
         returning id`,
        [A, `con-2b03-${randomUUID().slice(0, 8)}`],
      );
      conectorId = rHubCon.rows[0]!.id;
      criouConector = true;
    }

    // Pré-cadastro já enviado aguardando retorno do ERP
    await admin.query(
      `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, payload, recebido_em, estado, enviado_em, tentativas, conector_id, revisao)
       values ($1, $2, $3::jsonb, $4::timestamptz, 'enviado', $4::timestamptz, 1, $5, 1)`,
      [A, clienteUuid, JSON.stringify({ cliente_uuid: clienteUuid, razao_social: 'Oficina Teste 2B03' }), AGORA.toISOString(), conectorId],
    );

    // Pedido já integrado aguardando atualização de posição operacional (em_separacao)
    await admin.query(
      `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, payload, payload_origem, estado, enviado_em, tentativas, conector_id, numero_erp, aprovado_em)
       values ($1, $2, $3::jsonb, $3::jsonb, 'integrado', $4::timestamptz, 1, $5, 'ERP-2B03-01', $4::timestamptz)`,
      [A, pedidoUuid, JSON.stringify({ pedido_uuid: pedidoUuid }), AGORA.toISOString(), conectorId],
    );
  });

  afterAll(async () => {
    if (admin) {
      await limpar();
      if (criouConector && conectorId) {
        await admin.query('delete from integracao.conector where id = $1', [conectorId]).catch(() => undefined);
      }
    }
    await admin?.end();
    await pool?.end();
  });

  it('ciclo() consulta retornos de pré-cadastro e pedido quando webhook_ativo = false e aplica recusa + em_separacao no banco', async () => {
    const urlsChamadas: string[] = [];

    const portaHttp: PortaHttpErp = vi.fn(async (req) => {
      urlsChamadas.push(`${req.metodo} ${req.url}`);
      if (req.url.includes('/v1/pre-cadastros/ext:') && req.url.includes(clienteUuid)) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            cliente_uuid: clienteUuid,
            status: 'recusado',
            motivo: 'Inscrição estadual divergente na SEFAZ',
            revisao: 1,
            decidido_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.url.includes(`/v1/pedidos/ext:${encodeURIComponent(pedidoUuid)}/retorno`)) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            status: 'em_separacao',
            numero_erp: 'ERP-2B03-01',
            posicao_operacional: 'em_separacao',
            ocorrido_em: AGORA.toISOString(),
          }),
        };
      }
      return { status: 200, cabecalhos: {}, corpoTexto: JSON.stringify({ itens: [], proximo_cursor: null }) };
    });

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoApp(pool),
      modulos: MODULOS_INTEGRACAO,
      tenantsAtivos: async () => [A],
      licencasNoTenant: async () => ({
        ativosNoTenant: ['core', 'integracao', 'vendedor'] as ModuloId[],
        parametros: {},
        fuso: 'America/Manaus',
      }),
      chaves: CHAVES,
      portaHttp,
      agora: () => AGORA,
    });

    const resumo = await agendador.ciclo();
    expect(resumo.falhas).toBe(0);
    expect(resumo.tenantsProcessados).toBe(1);
    expect(resumo.preCadastrosRetornosAplicados).toBe(1);
    expect(resumo.pedidosRetornosAplicados).toBe(1);

    // Confirma que os endpoints de retorno foram consultados pelo agendador
    expect(urlsChamadas.some((u) => u.includes('/v1/pre-cadastros/ext:'))).toBe(true);
    expect(urlsChamadas.some((u) => u.includes(`/v1/pedidos/ext:${pedidoUuid}/retorno`))).toBe(true);

    // Confirma persistência real no PG16: pré-cadastro recusado e evento de retorno operacional publicado na outbox
    const rCli = await admin.query<{ estado: string; motivo: string | null }>(
      'select estado, motivo from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2',
      [A, clienteUuid],
    );
    expect(rCli.rows[0]?.estado).toBe('rejeitado');
    expect(rCli.rows[0]?.motivo).toContain('Inscrição estadual divergente');

    const rEvPed = await admin.query<{ payload: { posicao_operacional?: string; status?: string } }>(
      `select payload from plataforma.evento
        where tenant_id = $1
          and nome = 'integracao.pedido.retorno_erp@1'
          and payload->>'pedido_uuid' = $2
        order by ocorrido_em desc
        limit 1`,
      [A, pedidoUuid],
    );
    expect(rEvPed.rows).toHaveLength(1);
    expect(rEvPed.rows[0]?.payload.posicao_operacional).toBe('em_separacao');
  });

  it('quando webhook_ativo = true, o agendador NÃO executa polling de retornos pendentes', async () => {
    await admin.query('update integracao.conexao_erp_rest set webhook_ativo = true where id = $1', [conexaoId]);
    await admin.query(
      `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, payload, recebido_em, estado, enviado_em, tentativas, conector_id, revisao)
       values ($1, $2, $3::jsonb, $4::timestamptz, 'enviado', $4::timestamptz, 1, $5, 1)`,
      [A, clienteUuidWebhook, JSON.stringify({ cliente_uuid: clienteUuidWebhook }), AGORA.toISOString(), conectorId],
    );
    await admin.query(
      `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, payload, payload_origem, estado, enviado_em, tentativas, conector_id, numero_erp, aprovado_em)
       values ($1, $2, $3::jsonb, $3::jsonb, 'integrado', $4::timestamptz, 1, $5, 'ERP-2B03-02', $4::timestamptz)`,
      [A, pedidoUuidWebhook, JSON.stringify({ pedido_uuid: pedidoUuidWebhook }), AGORA.toISOString(), conectorId],
    );

    const portaHttp: PortaHttpErp = vi.fn(async () => ({ status: 200, cabecalhos: {}, corpoTexto: '{}' }));
    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoApp(pool),
      modulos: MODULOS_INTEGRACAO,
      tenantsAtivos: async () => [A],
      licencasNoTenant: async () => ({
        ativosNoTenant: ['core', 'integracao', 'vendedor'] as ModuloId[],
        parametros: {},
        fuso: 'America/Manaus',
      }),
      chaves: CHAVES,
      portaHttp,
      agora: () => AGORA,
    });

    const resumo = await agendador.ciclo();
    expect(resumo.falhas).toBe(0);
    expect(resumo.preCadastrosRetornosAplicados).toBe(0);
    expect(resumo.pedidosRetornosAplicados).toBe(0);
    expect(portaHttp).not.toHaveBeenCalled();
  });
});
