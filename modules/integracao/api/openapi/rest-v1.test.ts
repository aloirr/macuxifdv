/**
 * Validação da especificação OpenAPI 3.1 da API REST do Macuxi FDV (ADR 0089, T-0227 Fase 2B;
 * RN-INT-24, RN-INT-25, RN-INT-26, RN-INT-30) contra o meta-schema oficial OAS 3.1.0.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import {
  ESCOPO_LEGADO_CONECTOR,
  ESCOPOS_API_REST_FDV_VALIDOS,
  METADADOS_RECURSOS_REST_FDV,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_API_REST_FDV,
} from '@macuxi/platform-sdk';
import { gerarOpenApiHub } from './gerar';
import { documentoOpenApiRestFdv, gerarOpenApiRestFdv, resumoExtensaoRestFdv } from './rest-v1';

const ARQUIVO_SCHEMA_OFICIAL = fileURLToPath(new URL('./oas-3.1-schema.json', import.meta.url));
const docRest = gerarOpenApiRestFdv();
const jsonRest = documentoOpenApiRestFdv();

type Json = Record<string, unknown>;

const RECURSOS_EXPOSTOS = RECURSOS_API_REST_FDV.filter((r) => (r as string) !== 'catalogo');
const ALINHADOS_EXPOSTOS = RECURSOS_ALINHADOS_ADR_0027.filter((r) => (r as string) !== 'catalogo');
const ESCOPOS_EXPOSTOS = ESCOPOS_API_REST_FDV_VALIDOS.filter((e) => !e.startsWith('catalogo:'));

describe('RN-INT-25 / RN-INT-26 / RN-INT-30: OpenAPI 3.1 da API REST do FDV (sem recurso catalogo separado + webhooks)', () => {
  it('RN-INT-25: o documento REST completo é válido pelo schema oficial OpenAPI 3.1.x e determinístico', () => {
    const oficial = JSON.parse(readFileSync(ARQUIVO_SCHEMA_OFICIAL, 'utf8')) as Json;
    const adaptado = JSON.parse(JSON.stringify(oficial).replaceAll('{"$dynamicRef":"#meta"}', '{"$ref":"#/$defs/schema"}')) as Json;
    const ajv = new Ajv2020({ strict: false, allErrors: true, formats: { 'media-range': true } });
    addFormats(ajv);
    ajv.addFormat('uri-reference', /^[^\s]*$/);
    const validar = ajv.compile(adaptado);
    expect(validar(JSON.parse(JSON.stringify(docRest))), JSON.stringify(validar.errors?.slice(0, 5), null, 2)).toBe(true);
    expect(JSON.stringify(gerarOpenApiRestFdv())).toBe(JSON.stringify(docRest));
    expect(jsonRest).toBe(`${JSON.stringify(docRest, null, 2)}\n`);
  });

  it('RN-INT-25: cobre os recursos REST sem catalogo nem /v1/catalogo-nos, documenta arvore_catalogo em produto, Idempotency-Key e 409 anti-duplicidade', () => {
    expect(RECURSOS_EXPOSTOS.length).toBeGreaterThanOrEqual(15);
    expect(docRest.paths['/catalogo']).toBeUndefined();
    expect(docRest.paths['/catalogo/{id}']).toBeUndefined();
    expect(docRest.paths['/catalogo/lotes']).toBeUndefined();
    expect(jsonRest).not.toContain('/v1/catalogo-nos');

    for (const r of RECURSOS_EXPOSTOS) {
      const meta = METADADOS_RECURSOS_REST_FDV[r];
      expect(docRest.paths[`/${r}`]?.get, `GET /${r}`).toBeDefined();
      expect((docRest.paths[`/${r}`]?.get as Json)['x-macuxi-alias-v1']).toBe(meta.caminhoAliasV1);
      expect(docRest.paths[`/${r}/{id}`]?.get, `GET /${r}/{id}`).toBeDefined();

      if (r === 'pedidos' || r === 'pre-cadastros') {
        expect(docRest.paths[`/${r}`]?.post).toBeUndefined();
        expect(docRest.paths[`/${r}/{id}/retorno`]?.post).toBeDefined();
        expect(docRest.paths[`/${r}/{id}/retorno`]?.patch).toBeDefined();
      } else {
        expect(docRest.paths[`/${r}`]?.post, `POST /${r}`).toBeDefined();
        expect(docRest.paths[`/${r}/{id}`]?.put, `PUT /${r}/{id}`).toBeDefined();
        expect(docRest.paths[`/${r}/{id}`]?.delete, `DELETE /${r}/{id}`).toBeDefined();
        expect(docRest.paths[`/${r}/lotes`]?.post, `POST /${r}/lotes`).toBeDefined();
        if (r === 'notas-fiscais') {
          expect(docRest.paths[`/${r}/{id}`]?.patch).toBeUndefined();
        } else {
          expect(docRest.paths[`/${r}/{id}`]?.patch, `PATCH /${r}/{id}`).toBeDefined();
        }
      }
    }

    // ProdutoPayload documenta arvore_catalogo no OpenAPI REST v1
    const produtoSchema = docRest.components.schemas.ProdutoPayload as { properties?: Record<string, unknown> };
    expect(produtoSchema.properties?.arvore_catalogo).toBeDefined();

    // Escritas em recursos alinhados ao ERP documentam 409 anti-duplicidade (RN-INT-24)
    for (const r of ALINHADOS_EXPOSTOS) {
      const opEscrita = (r === 'pedidos' || r === 'pre-cadastros'
        ? docRest.paths[`/${r}/{id}/retorno`]?.post
        : docRest.paths[`/${r}`]?.post) as { responses: Record<string, Json> };
      expect(opEscrita.responses['409']).toEqual({ $ref: '#/components/responses/BloqueioModoConsumidorErp' });
    }
  });

  it('RN-INT-26 / RN-INT-30: documenta Bearer + X-Macuxi-Conector-Id, escopos sem catalogo + integracao.v1, Idempotency-Key e receptor de webhook HMAC ERP', () => {
    expect(docRest.components.securitySchemes.chaveApiFdv).toMatchObject({ type: 'http', scheme: 'bearer' });
    expect(docRest.components.securitySchemes.webhookHmacErp).toMatchObject({ type: 'apiKey', in: 'header', name: 'X-Macuxi-Webhook-Signature' });
    expect(docRest.components.parameters.ConectorId).toMatchObject({ name: 'X-Macuxi-Conector-Id', in: 'header', required: true });
    expect(docRest.components.parameters.IdempotencyKey).toMatchObject({ name: 'Idempotency-Key', in: 'header', required: true });
    expect(docRest.components.headers.IdempotencyReplayed).toBeDefined();
    expect(docRest.paths['/webhooks/erp/{codigo_empresa}']?.post).toBeDefined();
    expect(docRest.paths['/webhooks/macuxi-erp/{codigo_empresa}']?.post).toBeDefined();

    const ext = resumoExtensaoRestFdv();
    expect((ext.recursos as unknown[]).length).toBe(RECURSOS_EXPOSTOS.length);
    expect((ext.recursos as { recurso: string }[]).some((r) => r.recurso === 'catalogo')).toBe(false);
    expect(ext.escopos_validos).toEqual([...ESCOPOS_EXPOSTOS]);
    expect((ext.escopos_validos as string[]).some((e) => e.startsWith('catalogo:'))).toBe(false);
    expect((ext.autenticacao as Json).escopo_legado_compativel).toBe(ESCOPO_LEGADO_CONECTOR);
  });

  it('RN-INT-25: GET /integracao/v1/openapi.json incorpora x-macuxi-api-rest-v1 sem dado de tenant nem rota do BKO', () => {
    const hubDoc = gerarOpenApiHub();
    expect(hubDoc['x-macuxi-api-rest-v1']).toEqual(resumoExtensaoRestFdv());
    const serializadoHub = JSON.stringify(hubDoc);
    expect(serializadoHub).not.toMatch(/tenant_id/i);
    expect(serializadoHub).not.toMatch(/\/v1\/integracao\//);
    expect(jsonRest).not.toMatch(/tenant_id/i);
    expect(jsonRest).not.toMatch(/\/v1\/integracao\//);
  });
});
