/// <reference types="node" />
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AUD_JWT_COMPAT_MAXPEDIDO,
  BACKOFF_CONSUMIDOR_ERP_MINUTOS,
  CADENCIA_DELTA_MIN_MINUTOS,
  CADENCIA_DELTA_PADRAO_MINUTOS,
  ESCOPOS_API_REST_FDV_VALIDOS,
  ESCOPO_LEGADO_CONECTOR,
  EXTERNAL_ID_REST_MAX,
  EscopoApiRestFdvSchema,
  EscopoCredencialFdvSchema,
  FINALIDADES_HKDF_ERP_REST,
  HKDF_ERP_REST_CHAVE_API,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
  JANELA_ANTI_REPLAY_WEBHOOK_S,
  JANELA_ROTACAO_SEGREDO_WEBHOOK_H,
  MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO,
  METADADOS_RECURSOS_REST_FDV,
  MODOS_INTEGRACAO_EMPRESA,
  MODO_INTEGRACAO_PADRAO,
  ORDEM_DELTA_RECURSOS_ERP,
  PREFIXO_API_REST_ALIAS,
  PREFIXO_API_REST_CANONICO,
  PRESETS_ESCOPOS_REST_FDV,
  QueryListaDeltaFdv,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_API_REST_FDV,
  RECURSOS_EXCLUSIVOS_FDV,
  TYP_JWT_COMPAT_MAXPEDIDO,
  analisarIdentificadorRest,
  assinarWebhookErp,
  avaliarTransicaoModoIntegracao,
  bloqueioHubPorModo,
  codificarCursorDelta,
  decodificarCursorDelta,
  ehRecursoExclusivoFdv,
  ehTokenJwtCompat,
  escopoRestPermitido,
  expandirEscopoLegadoConector,
  filtrarEscoposRestFdvPorLicencas,
  mascararPrefixoSegredo,
  montarAadConexaoErp,
  montarEscopoRestFdv,
  resolverRecursoRestFdv,
  transicaoModoIntegracaoPermitida,
  verificarAssinaturaWebhookErp,
  type EscopoApiRestFdv,
} from './api-rest-v1';

const UUID_EXEMPLO = '0193c9a4-7b2e-7000-8000-1a2b3c4d5e6f';
const INSTANTE_EXEMPLO = '2026-12-04T09:55:12.340Z';
const TIMESTAMP_BASE_S = 1_796_378_225;

describe('API REST v1 do Macuxi FDV — Modos e Trava Anti-duplicidade (RN-INT-24, RN-INT-33, RN-INT-35)', () => {
  it('RN-INT-24/35: expõe os 4 modos fechados e padrão hub_proprio', () => {
    expect(MODOS_INTEGRACAO_EMPRESA).toEqual(['hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido']);
    expect(MODO_INTEGRACAO_PADRAO).toBe('hub_proprio');
  });

  it('RN-INT-24: em consumidor_erp_rest bloqueia escrita nas 13 entidades alinhadas ao ERP com 409 MODO_CONSUMIDOR_ERP_ATIVO', () => {
    for (const recurso of RECURSOS_ALINHADOS_ADR_0027) {
      const r = bloqueioHubPorModo({ modo: 'consumidor_erp_rest', recursoOuEntidade: recurso });
      expect(r.bloqueado).toBe(true);
      if (r.bloqueado) {
        expect(r.status).toBe(409);
        expect(r.codigo).toBe('MODO_CONSUMIDOR_ERP_ATIVO');
        expect(r.detalhes).toEqual({ modo_atual: 'consumidor_erp_rest', entidade: recurso });
      }
    }

    // Também bloqueia usando nomes de entidades legadas do Hub (incluindo catalogo_no -> produtos, ADR 0096)
    for (const entidadeLegada of ['cliente_endereco', 'catalogo_no']) {
      const legado = bloqueioHubPorModo({ modo: 'consumidor_erp_rest', recursoOuEntidade: entidadeLegada, operacao: 'escrita' });
      expect(legado.bloqueado).toBe(true);
      if (legado.bloqueado) {
        expect(legado.status).toBe(409);
        expect(legado.codigo).toBe('MODO_CONSUMIDOR_ERP_ATIVO');
      }
    }
  });

  it('RN-INT-24: em em_virada_validacao bloqueia escrita nas 13 entidades alinhadas ao ERP com 409 EM_VIRADA_VALIDACAO', () => {
    const r = bloqueioHubPorModo({ modo: 'em_virada_validacao', recursoOuEntidade: 'clientes' });
    expect(r.bloqueado).toBe(true);
    if (r.bloqueado) {
      expect(r.status).toBe(409);
      expect(r.codigo).toBe('EM_VIRADA_VALIDACAO');
      expect(r.detalhes).toEqual({ modo_atual: 'em_virada_validacao', entidade: 'clientes' });
    }
  });

  it('RN-INT-35: em compatibilidade_maxpedido bloqueia TODA escrita no Hub (incluindo 3 exclusivos) com 409 MODO_COMPAT_MAXPEDIDO_ATIVO e libera leituras', () => {
    for (const recurso of [...RECURSOS_ALINHADOS_ADR_0027, ...RECURSOS_EXCLUSIVOS_FDV, 'transportadora', 'tabela_escalonada', 'rota']) {
      const r = bloqueioHubPorModo({ modo: 'compatibilidade_maxpedido', recursoOuEntidade: recurso });
      expect(r.bloqueado).toBe(true);
      if (r.bloqueado) {
        expect(r.status).toBe(409);
        expect(r.codigo).toBe('MODO_COMPAT_MAXPEDIDO_ATIVO');
        expect(r.detalhes).toEqual({ modo_atual: 'compatibilidade_maxpedido', entidade: recurso });
      }
    }
    expect(bloqueioHubPorModo({ modo: 'compatibilidade_maxpedido', recursoOuEntidade: 'clientes', operacao: 'leitura' })).toEqual({
      bloqueado: false,
    });
  });

  it('RN-INT-24: libera leituras, hub_proprio e os 3 recursos exclusivos do FDV nos modos consumidor/virada', () => {
    expect(bloqueioHubPorModo({ modo: 'hub_proprio', recursoOuEntidade: 'clientes' })).toEqual({ bloqueado: false });
    expect(bloqueioHubPorModo({ modo: 'consumidor_erp_rest', recursoOuEntidade: 'clientes', operacao: 'leitura' })).toEqual({ bloqueado: false });
    expect(bloqueioHubPorModo({ modo: 'em_virada_validacao', recursoOuEntidade: 'pedidos', operacao: 'leitura' })).toEqual({ bloqueado: false });

    for (const exclusivo of [...RECURSOS_EXCLUSIVOS_FDV, 'transportadora', 'tabela_escalonada', 'rota']) {
      expect(bloqueioHubPorModo({ modo: 'consumidor_erp_rest', recursoOuEntidade: exclusivo })).toEqual({ bloqueado: false });
      expect(bloqueioHubPorModo({ modo: 'em_virada_validacao', recursoOuEntidade: exclusivo })).toEqual({ bloqueado: false });
    }
  });

  it('RN-INT-33/35: valida a máquina de estados e pré-condições de virada, Modo 3 e rollback controlado', () => {
    expect(transicaoModoIntegracaoPermitida('hub_proprio', 'em_virada_validacao')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('hub_proprio', 'consumidor_erp_rest')).toBe(false);
    expect(transicaoModoIntegracaoPermitida('hub_proprio', 'compatibilidade_maxpedido')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('compatibilidade_maxpedido', 'hub_proprio')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('compatibilidade_maxpedido', 'consumidor_erp_rest')).toBe(false);
    expect(transicaoModoIntegracaoPermitida('consumidor_erp_rest', 'compatibilidade_maxpedido')).toBe(false);
    expect(transicaoModoIntegracaoPermitida('em_virada_validacao', 'consumidor_erp_rest')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('em_virada_validacao', 'hub_proprio')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('consumidor_erp_rest', 'hub_proprio')).toBe(true);
    expect(transicaoModoIntegracaoPermitida('consumidor_erp_rest', 'em_virada_validacao')).toBe(false);

    expect(avaliarTransicaoModoIntegracao({ de: 'hub_proprio', para: 'hub_proprio' })).toMatchObject({ ok: false, motivo: 'mesmo_modo' });
    expect(avaliarTransicaoModoIntegracao({ de: 'hub_proprio', para: 'consumidor_erp_rest' })).toMatchObject({
      ok: false,
      motivo: 'transicao_nao_permitida',
    });
    expect(avaliarTransicaoModoIntegracao({ de: 'hub_proprio', para: 'compatibilidade_maxpedido' })).toEqual({
      ok: true,
      de: 'hub_proprio',
      para: 'compatibilidade_maxpedido',
    });
    expect(avaliarTransicaoModoIntegracao({ de: 'compatibilidade_maxpedido', para: 'hub_proprio' })).toEqual({
      ok: true,
      de: 'compatibilidade_maxpedido',
      para: 'hub_proprio',
    });
    expect(avaliarTransicaoModoIntegracao({ de: 'hub_proprio', para: 'em_virada_validacao' })).toEqual({
      ok: true,
      de: 'hub_proprio',
      para: 'em_virada_validacao',
    });

    // Promoção exige reconciliação e pedido teste validados
    expect(
      avaliarTransicaoModoIntegracao({ de: 'em_virada_validacao', para: 'consumidor_erp_rest', reconciliacaoOk: false, pedidoTesteValidado: true }),
    ).toMatchObject({ ok: false, motivo: 'reconciliacao_pendente' });
    expect(
      avaliarTransicaoModoIntegracao({ de: 'em_virada_validacao', para: 'consumidor_erp_rest', reconciliacaoOk: true, pedidoTesteValidado: false }),
    ).toMatchObject({ ok: false, motivo: 'pedido_teste_pendente' });
    expect(
      avaliarTransicaoModoIntegracao({ de: 'em_virada_validacao', para: 'consumidor_erp_rest', reconciliacaoOk: true, pedidoTesteValidado: true }),
    ).toEqual({ ok: true, de: 'em_virada_validacao', para: 'consumidor_erp_rest' });
  });

  it('RN-INT-36: ehTokenJwtCompat identifica tokens do Modo 3 (typ=compat_jwt ou aud=macuxi-compat-maxpedido) e ignora tokens comuns', () => {
    const b64 = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const tokCompat = `Bearer ${b64({ alg: 'HS256', typ: TYP_JWT_COMPAT_MAXPEDIDO })}.${b64({ aud: AUD_JWT_COMPAT_MAXPEDIDO, typ: TYP_JWT_COMPAT_MAXPEDIDO })}.sig`;
    const tokAud = `Bearer ${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ aud: [AUD_JWT_COMPAT_MAXPEDIDO] })}.sig`;
    const tokComum = `Bearer ${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UUID_EXEMPLO, aud: 'macuxi-bko' })}.sig`;

    expect(ehTokenJwtCompat(tokCompat)).toBe(true);
    expect(ehTokenJwtCompat(tokAud)).toBe(true);
    expect(ehTokenJwtCompat(tokComum)).toBe(false);
    expect(ehTokenJwtCompat(undefined)).toBe(false);
    expect(ehTokenJwtCompat('Basic abc')).toBe(false);
  });

  it('RN-INT-33: rollback exige pausar worker ERP antes de liberar Hub', () => {
    // Rollback exige pausar worker ERP antes de liberar Hub
    expect(avaliarTransicaoModoIntegracao({ de: 'consumidor_erp_rest', para: 'hub_proprio', workerErpPausado: false })).toMatchObject({
      ok: false,
      motivo: 'worker_erp_ativo',
    });
    expect(avaliarTransicaoModoIntegracao({ de: 'consumidor_erp_rest', para: 'hub_proprio', workerErpPausado: true })).toEqual({
      ok: true,
      de: 'consumidor_erp_rest',
      para: 'hub_proprio',
    });
  });
});

describe('API REST v1 do Macuxi FDV — Catálogo de 16 recursos, :id e Cursor Delta (RN-INT-25, ADR 0096)', () => {
  it('RN-INT-25: catálogo tem exatamente 16 recursos (13 alinhados ADR 0027/0035 + 3 exclusivos FDV), sem catalogo nem /v1/catalogo-nos', () => {
    expect(RECURSOS_ALINHADOS_ADR_0027).toHaveLength(13);
    expect(RECURSOS_ALINHADOS_ADR_0027).not.toContain('catalogo');
    expect(RECURSOS_EXCLUSIVOS_FDV).toEqual(['transportadoras', 'tabelas-escalonadas', 'rotas']);
    expect(RECURSOS_API_REST_FDV).toHaveLength(16);
    expect(RECURSOS_API_REST_FDV).not.toContain('catalogo');

    expect(PREFIXO_API_REST_CANONICO).toBe('/integracao/v1');
    expect(PREFIXO_API_REST_ALIAS).toBe('/v1');

    // Recurso separado `catalogo` e alias `/v1/catalogo-nos` foram removidos na ADR 0096
    expect(MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO['catalogo-nos']).toBeUndefined();
    expect(MAPA_SEGMENTO_ALIAS_V1_PARA_RECURSO['catalogo']).toBeUndefined();

    // Todos os 16 recursos mapeiam 1:1 para /v1/<recurso>
    for (const r of RECURSOS_API_REST_FDV) {
      expect(METADADOS_RECURSOS_REST_FDV[r].caminhoCanonico).toBe(`/integracao/v1/${r}`);
      expect(METADADOS_RECURSOS_REST_FDV[r].caminhoAliasV1).toBe(`/v1/${r}`);
      const origemEsperada = (RECURSOS_EXCLUSIVOS_FDV as readonly string[]).includes(r) ? 'exclusivo_fdv' : 'alinhado_adr_0027';
      expect(METADADOS_RECURSOS_REST_FDV[r].origem).toBe(origemEsperada);
    }

    // Resolução por nome canônico, alias e entidade legada (`catalogo_no` -> `produtos`, ADR 0096)
    expect(resolverRecursoRestFdv('catalogo-nos')).toBeNull();
    expect(resolverRecursoRestFdv('catalogo')).toBeNull();
    expect(resolverRecursoRestFdv('catalogo_no')).toBe('produtos');
    expect(resolverRecursoRestFdv('cliente_endereco')).toBe('enderecos');
    expect(resolverRecursoRestFdv('produto_unidade')).toBe('produtos');
    expect(resolverRecursoRestFdv('tabela_escalonada')).toBe('tabelas-escalonadas');
    expect(resolverRecursoRestFdv('inexistente')).toBeNull();

    expect(ehRecursoExclusivoFdv('transportadoras')).toBe(true);
    expect(ehRecursoExclusivoFdv('tabela_escalonada')).toBe(true);
    expect(ehRecursoExclusivoFdv('rota')).toBe(true);
    expect(ehRecursoExclusivoFdv('clientes')).toBe(false);
    expect(ehRecursoExclusivoFdv('catalogo_no')).toBe(false);
  });

  it('RN-INT-25: analisarIdentificadorRest distingue UUID de ext:<external_id> sem fallback silencioso e previne double-decoding', () => {
    expect(analisarIdentificadorRest(UUID_EXEMPLO.toUpperCase())).toEqual({
      ok: true,
      identificador: { tipo: 'uuid', id: UUID_EXEMPLO },
    });
    expect(analisarIdentificadorRest('ext:CLI-00142')).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'CLI-00142' },
    });
    expect(analisarIdentificadorRest('ext:SKU%2F1020')).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'SKU/1020' },
    });
    expect(analisarIdentificadorRest('ext:DESC-100%25')).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'DESC-100%' },
    });
    // Com jaDecodificado: true (ex.: request.params.id do Fastify) evita double-decoding e aceita % literal
    expect(analisarIdentificadorRest('ext:DESC-100%', { jaDecodificado: true })).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'DESC-100%' },
    });
    expect(analisarIdentificadorRest('ext:DESC-100%25', { jaDecodificado: true })).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'DESC-100%25' },
    });
    expect(analisarIdentificadorRest('ext:SKU%2F1020', { jaDecodificado: true })).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: 'SKU%2F1020' },
    });
    expect(analisarIdentificadorRest('ext:CLI\x0001', { jaDecodificado: true })).toEqual({
      ok: false,
      motivo: 'external_id_invalido',
    });
    // UUID com prefixo ext: resolve estritamente como external_id
    expect(analisarIdentificadorRest(`ext:${UUID_EXEMPLO}`)).toEqual({
      ok: true,
      identificador: { tipo: 'external_id', externalId: UUID_EXEMPLO },
    });

    // Sem prefixo e fora do formato UUID nunca faz fallback para external_id
    expect(analisarIdentificadorRest('CLI-00142')).toEqual({ ok: false, motivo: 'uuid_invalido' });
    expect(analisarIdentificadorRest('   ')).toEqual({ ok: false, motivo: 'vazio' });
    expect(analisarIdentificadorRest('ext:')).toEqual({ ok: false, motivo: 'external_id_invalido' });
    expect(analisarIdentificadorRest('ext:%E0%A4%A')).toEqual({ ok: false, motivo: 'percent_encoding_invalido' });
    expect(analisarIdentificadorRest(`ext:${'A'.repeat(EXTERNAL_ID_REST_MAX + 1)}`)).toEqual({
      ok: false,
      motivo: 'external_id_invalido',
    });
    expect(analisarIdentificadorRest('ext:CLI%0001')).toEqual({ ok: false, motivo: 'external_id_invalido' });
  });

  it('RN-INT-25: codificarCursorDelta e decodificarCursorDelta são compatíveis byte-a-byte com o ERP e rejeitam datas impossíveis ou com offset', () => {
    const token = codificarCursorDelta({ updated_at: INSTANTE_EXEMPLO, id: UUID_EXEMPLO.toUpperCase() });
    const esperadoNode = Buffer.from(JSON.stringify({ u: INSTANTE_EXEMPLO, i: UUID_EXEMPLO }), 'utf8').toString('base64url');
    expect(token).toBe(esperadoNode);
    expect(decodificarCursorDelta(token)).toEqual({ updated_at: INSTANTE_EXEMPLO, id: UUID_EXEMPLO });

    // Validação de QueryListaDeltaFdv
    expect(QueryListaDeltaFdv.parse({ cursor: token, alterado_desde: INSTANTE_EXEMPLO, incluir_inativos: 'true', limite: '250' })).toEqual({
      cursor: token,
      alterado_desde: INSTANTE_EXEMPLO,
      incluir_inativos: true,
      limite: 250,
    });
    expect(QueryListaDeltaFdv.safeParse({ limite: '501' }).success).toBe(false);
    expect(QueryListaDeltaFdv.safeParse({ cursor: 'invalido' }).success).toBe(false);
    // Data inexistente no calendário (30/02) e offset diferente de Z são rejeitados (paridade 1:1 com ERP)
    expect(QueryListaDeltaFdv.safeParse({ alterado_desde: '2026-02-30T00:00:00Z' }).success).toBe(false);
    expect(QueryListaDeltaFdv.safeParse({ alterado_desde: '2026-12-04T09:55:12-04:00' }).success).toBe(false);
    expect(QueryListaDeltaFdv.safeParse({ alterado_desde: '2026-12-04T09:55:12+00:00' }).success).toBe(false);

    // Tokens inválidos, com campos extras ou data impossível nunca lançam e retornam null
    expect(decodificarCursorDelta('')).toBeNull();
    expect(decodificarCursorDelta('nao+base64url=')).toBeNull();
    const comExtra = Buffer.from(JSON.stringify({ u: INSTANTE_EXEMPLO, i: UUID_EXEMPLO, extra: 1 }), 'utf8').toString('base64url');
    expect(decodificarCursorDelta(comExtra)).toBeNull();
    const comDataImpossivel = Buffer.from(JSON.stringify({ u: '2026-02-30T00:00:00Z', i: UUID_EXEMPLO }), 'utf8').toString('base64url');
    expect(decodificarCursorDelta(comDataImpossivel)).toBeNull();
    expect(() => codificarCursorDelta({ updated_at: '2026-12-04', id: UUID_EXEMPLO })).toThrow(RangeError);
    expect(() => codificarCursorDelta({ updated_at: '2026-02-30T00:00:00Z', id: UUID_EXEMPLO })).toThrow(RangeError);
    expect(() => codificarCursorDelta({ updated_at: '2026-12-04T09:55:12-04:00', id: UUID_EXEMPLO })).toThrow(RangeError);
  });
});

describe('API REST v1 do Macuxi FDV — Escopos <recurso>:<acao>, Legado integracao.v1 e Presets (RN-INT-26)', () => {
  it('RN-INT-26: matriz de escopos e schemas Zod bloqueiam ações não permitidas (pedidos:lote, pre-cadastros:lote, catalogo:*) e autorizam escopo explícito', () => {
    // 14 recursos * 4 ações + 2 filas * 3 ações = 62 escopos válidos (ADR 0096)
    expect(ESCOPOS_API_REST_FDV_VALIDOS).toHaveLength(62);
    expect(ESCOPOS_API_REST_FDV_VALIDOS.some((e) => e.startsWith('catalogo:'))).toBe(false);
    expect(montarEscopoRestFdv('pedidos', 'lote')).toBeNull();
    expect(montarEscopoRestFdv('pre-cadastros', 'lote')).toBeNull();
    expect(montarEscopoRestFdv('produtos', 'lote')).toBe('produtos:lote');

    expect(escopoRestPermitido(['produtos:ler', 'produtos:lote'], 'produtos', 'lote')).toBe(true);
    expect(escopoRestPermitido(['produtos:ler'], 'produtos', 'escrever')).toBe(false);
    // Mesmo que injetado manualmente na lista, ação fora da matriz é sempre bloqueada
    expect(escopoRestPermitido(['pedidos:lote'], 'pedidos', 'lote')).toBe(false);

    // Validação pelos schemas Zod de escopo granular e de credencial
    expect(EscopoApiRestFdvSchema.safeParse('produtos:lote').success).toBe(true);
    expect(EscopoApiRestFdvSchema.safeParse('pedidos:escrever').success).toBe(true);
    expect(EscopoApiRestFdvSchema.safeParse('pedidos:lote').success).toBe(false);
    expect(EscopoApiRestFdvSchema.safeParse('pre-cadastros:lote').success).toBe(false);
    expect(EscopoApiRestFdvSchema.safeParse('catalogo:ler').success).toBe(false);
    expect(EscopoApiRestFdvSchema.safeParse(ESCOPO_LEGADO_CONECTOR).success).toBe(false);
    expect(EscopoApiRestFdvSchema.safeParse('recurso-invalido:ler').success).toBe(false);

    expect(EscopoCredencialFdvSchema.safeParse(ESCOPO_LEGADO_CONECTOR).success).toBe(true);
    expect(EscopoCredencialFdvSchema.safeParse('clientes:webhook').success).toBe(true);
    expect(EscopoCredencialFdvSchema.safeParse('pedidos:lote').success).toBe(false);
    expect(EscopoCredencialFdvSchema.safeParse('catalogo:lote').success).toBe(false);
    expect(EscopoCredencialFdvSchema.safeParse('integracao.v2').success).toBe(false);
  });

  it('RN-INT-26: chave legada integracao.v1 preserva 100% de compatibilidade com Conectores on-premise (incluindo catalogo_no, lista vazia e duplicados)', () => {
    const legada = [ESCOPO_LEGADO_CONECTOR];
    // Sem contexto restritivo: cobre todos os 14 recursos de carga + pedidos/pre-cadastros (ler/escrever), sem webhook
    expect(escopoRestPermitido(legada, 'clientes', 'ler')).toBe(true);
    expect(escopoRestPermitido(legada, 'clientes', 'escrever')).toBe(true);
    expect(escopoRestPermitido(legada, 'clientes', 'lote')).toBe(true);
    expect(escopoRestPermitido(legada, 'pedidos', 'ler')).toBe(true);
    expect(escopoRestPermitido(legada, 'pedidos', 'escrever')).toBe(true);
    expect(escopoRestPermitido(legada, 'pre-cadastros', 'escrever')).toBe(true);
    expect(escopoRestPermitido(legada, 'clientes', 'webhook')).toBe(false);
    expect(escopoRestPermitido(legada, 'pedidos', 'lote')).toBe(false);

    // Com contexto de entidades/recebePedidos do Conector cadastrado
    const ctx = { entidades: ['produto', 'cliente_endereco', 'transportadora'], recebePedidos: false };
    expect(escopoRestPermitido(legada, 'produtos', 'lote', ctx)).toBe(true);
    expect(escopoRestPermitido(legada, 'enderecos', 'escrever', ctx)).toBe(true);
    expect(escopoRestPermitido(legada, 'transportadoras', 'ler', ctx)).toBe(true);
    expect(escopoRestPermitido(legada, 'precos', 'lote', ctx)).toBe(false);
    expect(escopoRestPermitido(legada, 'pedidos', 'ler', ctx)).toBe(false);
    expect(expandirEscopoLegadoConector({ entidades: ['filial'], recebePedidos: true })).toEqual([
      'filiais:ler',
      'filiais:escrever',
      'filiais:lote',
      'pedidos:ler',
      'pedidos:escrever',
      'pre-cadastros:ler',
      'pre-cadastros:escrever',
    ]);

    // Lista vazia de entidades
    expect(expandirEscopoLegadoConector({ entidades: [], recebePedidos: false })).toEqual([]);
    expect(expandirEscopoLegadoConector({ entidades: [], recebePedidos: true })).toEqual([
      'pedidos:ler',
      'pedidos:escrever',
      'pre-cadastros:ler',
      'pre-cadastros:escrever',
    ]);

    // Entidades duplicadas, aliases mapeando para o mesmo recurso (`catalogo_no` e `produto_unidade` -> `produtos`) e itens sem lote/inexistentes
    expect(
      expandirEscopoLegadoConector({
        entidades: ['produto', 'produto_unidade', 'catalogo_no', 'produtos', 'produto', 'pedidos', 'inexistente'],
        recebePedidos: false,
      }),
    ).toEqual(['produtos:ler', 'produtos:escrever', 'produtos:lote']);
  });

  it('RN-INT-26: presets oficiais (Conector / ERP local, ERP Nuvem (REST), BI somente leitura) e filtro por licenças', () => {
    expect(PRESETS_ESCOPOS_REST_FDV.conector_erp_local.rotulo).toBe('Conector / ERP local');
    expect(PRESETS_ESCOPOS_REST_FDV.conector_erp_local.escopos).toContain('clientes:lote');
    expect(PRESETS_ESCOPOS_REST_FDV.conector_erp_local.escopos).toContain('transportadoras:lote');
    expect(PRESETS_ESCOPOS_REST_FDV.conector_erp_local.escopos).toContain('pedidos:escrever');
    expect(PRESETS_ESCOPOS_REST_FDV.conector_erp_local.escopos).not.toContain('clientes:webhook');

    expect(PRESETS_ESCOPOS_REST_FDV.erp_nuvem_rest.rotulo).toBe('ERP Nuvem (REST)');
    expect(PRESETS_ESCOPOS_REST_FDV.erp_nuvem_rest.descricao).toContain('16 recursos');
    expect(PRESETS_ESCOPOS_REST_FDV.erp_nuvem_rest.escopos).toEqual(ESCOPOS_API_REST_FDV_VALIDOS);

    expect(PRESETS_ESCOPOS_REST_FDV.bi_somente_leitura.rotulo).toBe('BI somente leitura');
    expect(PRESETS_ESCOPOS_REST_FDV.bi_somente_leitura.descricao).toContain('16 recursos');
    expect(PRESETS_ESCOPOS_REST_FDV.bi_somente_leitura.escopos).toHaveLength(16);
    expect(PRESETS_ESCOPOS_REST_FDV.bi_somente_leitura.escopos.every((e) => e.endsWith(':ler'))).toBe(true);

    // Filtro por licença: empresa só com core + integracao exclui recursos de catalogo e vendedor
    const filtrados = filtrarEscoposRestFdvPorLicencas(PRESETS_ESCOPOS_REST_FDV.bi_somente_leitura.escopos, ['core', 'integracao']);
    expect(filtrados).toContain('clientes:ler');
    expect(filtrados).toContain('rotas:ler');
    expect(filtrados).not.toContain('produtos:ler');
    expect(filtrados).not.toContain('pedidos:ler');

    // Deduplica entradas repetidas e descarta escopos inválidos ou chaves de protótipo
    const comRuido: EscopoApiRestFdv[] = [
      'clientes:ler',
      'clientes:ler',
      'rotas:escrever',
      'pedidos:lote' as EscopoApiRestFdv,
      'toString:ler' as EscopoApiRestFdv,
      '__proto__:ler' as EscopoApiRestFdv,
      'invalido' as EscopoApiRestFdv,
      'rotas:escrever',
    ];
    expect(filtrarEscoposRestFdvPorLicencas(comRuido, ['core', 'vendedor'])).toEqual(['clientes:ler', 'rotas:escrever']);
  });
});

describe('API REST v1 do Macuxi FDV — Contextos HKDF e AAD do Consumidor ERP (RN-INT-28)', () => {
  it('RN-INT-28: define contextos HKDF fechados, AAD canônico e máscara de 8 caracteres', () => {
    expect(HKDF_ERP_REST_CHAVE_API).toBe('erp_rest.chave_api@v1');
    expect(HKDF_ERP_REST_WEBHOOK_SEGREDO).toBe('erp_rest.webhook_segredo@v1');
    expect(FINALIDADES_HKDF_ERP_REST).toEqual(['erp_rest.chave_api@v1', 'erp_rest.webhook_segredo@v1']);

    expect(montarAadConexaoErp(` ${UUID_EXEMPLO.toUpperCase()} `, 'C1000000-0000-4000-8000-000000000001')).toBe(
      `integracao.conexao_erp|${UUID_EXEMPLO}|c1000000-0000-4000-8000-000000000001`,
    );
    expect(() => montarAadConexaoErp('', UUID_EXEMPLO)).toThrow(RangeError);
    expect(() => montarAadConexaoErp('a|b', UUID_EXEMPLO)).toThrow(RangeError);

    expect(mascararPrefixoSegredo('mk_live_1234567890abcdef')).toBe('mk_live_••••••••');
    expect(mascararPrefixoSegredo('whsec_abcdef999999')).toBe('whsec_ab••••••••');
    expect(mascararPrefixoSegredo('   ')).toBe('');
  });
});

describe('API REST v1 do Macuxi FDV — Verificação HMAC-SHA256 de Webhooks do ERP (RN-INT-30)', () => {
  const SEGREDO_ATUAL = 'whsec_teste_atual_0123456789abcdef_macuxi_erp';
  const SEGREDO_ANTERIOR = 'whsec_teste_anterior_chave_longa_acima_de_64_bytes_para_testar_hash_da_chave_rfc2104_0123456789';
  const CORPO = JSON.stringify({
    id: UUID_EXEMPLO,
    evento: 'pedido.pedido.faturado@v1',
    tenant_codigo: 'EXEMPLO-AP',
    ocorrido_em: INSTANTE_EXEMPLO,
    dados: { id: UUID_EXEMPLO, status: 'faturado', descricao: 'Ação · Ção 🚀' },
  });

  it('RN-INT-30: gera e verifica assinatura idêntica ao node:crypto createHmac(sha256)', () => {
    const cabecalho = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: TIMESTAMP_BASE_S, corpoUtf8: CORPO });
    const hexNode = createHmac('sha256', Buffer.from(SEGREDO_ATUAL, 'utf8'))
      .update(`${TIMESTAMP_BASE_S}.${CORPO}`, 'utf8')
      .digest('hex');
    expect(cabecalho).toBe(`t=${TIMESTAMP_BASE_S},v1=${hexNode}`);

    const res = verificarAssinaturaWebhookErp({
      assinaturaCabecalho: cabecalho,
      segredoAtual: SEGREDO_ATUAL,
      corpoUtf8: CORPO,
      timestampCabecalho: String(TIMESTAMP_BASE_S),
      agoraS: TIMESTAMP_BASE_S + 120,
    });
    expect(res).toEqual({ ok: true, timestampS: TIMESTAMP_BASE_S, usouSegredoAnterior: false });
  });

  it('RN-INT-30: aplica janela anti-replay de ±5 min (300 s) e falha fechado para agoraS/janela inválidos', () => {
    expect(JANELA_ANTI_REPLAY_WEBHOOK_S).toBe(300);
    const cabecalho = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: TIMESTAMP_BASE_S, corpoUtf8: CORPO });

    // Limites exatos: -300 s e +300 s passam
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: TIMESTAMP_BASE_S + 300 }),
    ).toEqual({ ok: true, timestampS: TIMESTAMP_BASE_S, usouSegredoAnterior: false });
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: TIMESTAMP_BASE_S - 300 }),
    ).toEqual({ ok: true, timestampS: TIMESTAMP_BASE_S, usouSegredoAnterior: false });

    // ±301 s falham com 401 ASSINATURA_EXPIRADA
    const esperadoExpirado = {
      ok: false,
      status: 401,
      codigo: 'ASSINATURA_EXPIRADA',
      motivo: 'timestamp_fora_da_janela',
      timestampS: TIMESTAMP_BASE_S,
    };
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: TIMESTAMP_BASE_S + 301 }),
    ).toEqual(esperadoExpirado);
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: TIMESTAMP_BASE_S - 301 }),
    ).toEqual(esperadoExpirado);

    // Fail-closed para agoraS ou janelaSegundos não finitos / negativos
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: Number.NaN }),
    ).toEqual(esperadoExpirado);
    expect(
      verificarAssinaturaWebhookErp({ assinaturaCabecalho: cabecalho, segredoAtual: SEGREDO_ATUAL, corpoUtf8: CORPO, agoraS: Number.POSITIVE_INFINITY }),
    ).toEqual(esperadoExpirado);
    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
        janelaSegundos: Number.NaN,
      }),
    ).toEqual(esperadoExpirado);
    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
        janelaSegundos: -1,
      }),
    ).toEqual(esperadoExpirado);
    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
        janelaSegundos: Number.POSITIVE_INFINITY,
      }),
    ).toEqual(esperadoExpirado);
  });

  it('RN-INT-30: suporta janela dupla de rotação de 24 h (segredo anterior e múltiplos v1) e falha fechado sem rotacaoAte válida', () => {
    expect(JANELA_ROTACAO_SEGREDO_WEBHOOK_H).toBe(24);
    const rotacaoAteS = TIMESTAMP_BASE_S + JANELA_ROTACAO_SEGREDO_WEBHOOK_H * 3600;

    // Emissor ainda assinando com segredo anterior (chave > 64 bytes!) durante janela de 24 h
    const assinadoAnterior = assinarWebhookErp({ segredo: SEGREDO_ANTERIOR, timestampS: TIMESTAMP_BASE_S, corpoUtf8: CORPO });
    const hexAnteriorNode = createHmac('sha256', Buffer.from(SEGREDO_ANTERIOR, 'utf8'))
      .update(`${TIMESTAMP_BASE_S}.${CORPO}`, 'utf8')
      .digest('hex');
    expect(assinadoAnterior).toBe(`t=${TIMESTAMP_BASE_S},v1=${hexAnteriorNode}`);

    // Aceita rotacaoAte como epoch numérico, Date ou ISO-8601 UTC dentro da janela
    for (const rotacaoValida of [rotacaoAteS, new Date(rotacaoAteS * 1000), new Date(rotacaoAteS * 1000).toISOString()]) {
      expect(
        verificarAssinaturaWebhookErp({
          assinaturaCabecalho: assinadoAnterior,
          segredoAtual: SEGREDO_ATUAL,
          segredoAnterior: SEGREDO_ANTERIOR,
          rotacaoAte: rotacaoValida,
          corpoUtf8: CORPO,
          agoraS: TIMESTAMP_BASE_S + 60,
        }),
      ).toEqual({ ok: true, timestampS: TIMESTAMP_BASE_S, usouSegredoAnterior: true });
    }

    // Fail-closed: segredo anterior NUNCA é aceito quando rotacaoAte está ausente, null ou inválido
    const esperadoInvalido = {
      ok: false,
      status: 401,
      codigo: 'ASSINATURA_INVALIDA',
      motivo: 'assinatura_invalida',
      timestampS: TIMESTAMP_BASE_S,
    };
    for (const rotacaoInvalida of [undefined, null, new Date('invalido'), 'data-invalida', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        verificarAssinaturaWebhookErp({
          assinaturaCabecalho: assinadoAnterior,
          segredoAtual: SEGREDO_ATUAL,
          segredoAnterior: SEGREDO_ANTERIOR,
          rotacaoAte: rotacaoInvalida,
          corpoUtf8: CORPO,
          agoraS: TIMESTAMP_BASE_S + 60,
        }),
      ).toEqual(esperadoInvalido);
    }

    // Emissor enviando assinatura dupla t=<ts>,v1=<novo>,v1=<anterior>
    const assinaturaDupla = assinarWebhookErp({
      segredo: 'outro_segredo_futuro',
      segredoAnterior: SEGREDO_ATUAL,
      timestampS: TIMESTAMP_BASE_S,
      corpoUtf8: CORPO,
    });
    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: assinaturaDupla,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
      }),
    ).toEqual({ ok: true, timestampS: TIMESTAMP_BASE_S, usouSegredoAnterior: false });

    // Após rotacaoAte expirar, segredo anterior não é mais aceito
    const tsAposRotacao = rotacaoAteS + 10;
    const assinadoExpirado = assinarWebhookErp({ segredo: SEGREDO_ANTERIOR, timestampS: tsAposRotacao, corpoUtf8: CORPO });
    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: assinadoExpirado,
        segredoAtual: SEGREDO_ATUAL,
        segredoAnterior: SEGREDO_ANTERIOR,
        rotacaoAte: rotacaoAteS,
        corpoUtf8: CORPO,
        agoraS: tsAposRotacao,
      }),
    ).toEqual({ ok: false, status: 401, codigo: 'ASSINATURA_INVALIDA', motivo: 'assinatura_invalida', timestampS: tsAposRotacao });
  });

  it('RN-INT-30: rejeita corpo adulterado, cabeçalho malformado, timestamp divergente, segredo ausente e entradas inválidas ao assinar', () => {
    const cabecalho = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: TIMESTAMP_BASE_S, corpoUtf8: CORPO });

    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: `${CORPO} `,
        agoraS: TIMESTAMP_BASE_S,
      }),
    ).toEqual({ ok: false, status: 401, codigo: 'ASSINATURA_INVALIDA', motivo: 'assinatura_invalida', timestampS: TIMESTAMP_BASE_S });

    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        timestampCabecalho: String(TIMESTAMP_BASE_S + 1),
        agoraS: TIMESTAMP_BASE_S,
      }),
    ).toEqual({ ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido', timestampS: TIMESTAMP_BASE_S });

    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: 't=abc,v1=1234',
        segredoAtual: SEGREDO_ATUAL,
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
      }),
    ).toEqual({ ok: false, status: 401, codigo: 'CABECALHO_INVALIDO', motivo: 'cabecalho_invalido' });

    expect(
      verificarAssinaturaWebhookErp({
        assinaturaCabecalho: cabecalho,
        segredoAtual: '  ',
        corpoUtf8: CORPO,
        agoraS: TIMESTAMP_BASE_S,
      }),
    ).toEqual({ ok: false, status: 401, codigo: 'SEGREDO_AUSENTE', motivo: 'segredo_ausente' });

    expect(() => assinarWebhookErp({ segredo: '  ', timestampS: TIMESTAMP_BASE_S, corpoUtf8: CORPO })).toThrow(RangeError);
    expect(() => assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: -1, corpoUtf8: CORPO })).toThrow(RangeError);
    expect(() => assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: 1.5, corpoUtf8: CORPO })).toThrow(RangeError);
  });
});

describe('API REST v1 do Macuxi FDV — Cadência Delta e Ordem de Dependência (RN-INT-32)', () => {
  it('RN-INT-32: impõe piso mínimo de 15 min, cadências padrão, backoff e ordem de dependência ERP -> FDV', () => {
    expect(CADENCIA_DELTA_MIN_MINUTOS).toBe(15);
    expect(CADENCIA_DELTA_PADRAO_MINUTOS).toEqual({
      precos: 15,
      estoque: 15,
      pedidos: 15,
      'notas-fiscais': 15,
      demais: 60,
    });
    expect(BACKOFF_CONSUMIDOR_ERP_MINUTOS).toEqual([1, 2, 4, 8, 16]);
    expect(ORDEM_DELTA_RECURSOS_ERP).toHaveLength(11);
    expect(ORDEM_DELTA_RECURSOS_ERP).not.toContain('catalogo');
    expect(ORDEM_DELTA_RECURSOS_ERP.indexOf('filiais')).toBeLessThan(ORDEM_DELTA_RECURSOS_ERP.indexOf('vendedores'));
    expect(ORDEM_DELTA_RECURSOS_ERP.indexOf('produtos')).toBeLessThan(ORDEM_DELTA_RECURSOS_ERP.indexOf('precos'));
    expect(ORDEM_DELTA_RECURSOS_ERP.indexOf('produtos')).toBeLessThan(ORDEM_DELTA_RECURSOS_ERP.indexOf('estoque'));
    expect(ORDEM_DELTA_RECURSOS_ERP.indexOf('clientes')).toBeLessThan(ORDEM_DELTA_RECURSOS_ERP.indexOf('enderecos'));
  });
});
