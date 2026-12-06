/**
 * Testes unitários da camada isolada de compatibilidade Plug-and-Play maxPedido (ADR 0092, RN-INT-34..RN-INT-41).
 */
import { describe, expect, it } from 'vitest';
import type { ClienteBanco } from '@macuxi/platform-sdk';
import {
  CATALOGO_ENDPOINTS_COMPAT,
  LimitadorLoginCompat,
  centavosParaDecimalReais,
  dataOracleParaCivil,
  decimalOracleParaCentavos,
  decimalOracleParaQuantidade,
  emitirJwtCompat,
  extrairListaRegistrosMaiusculos,
  gerarHashSenhaCompat,
  gerarLoginCompat,
  gerarSenhaForteCompat,
  mapearPosicaoPedidoErp,
  normalizarChavesMaiusculas,
  normalizarEan,
  normalizarSiglaUnidade,
  resolverChavesJwtCompat,
  resolverEndpointCatalogo,
  sanitizarTextoSemPii,
  serializarClienteParaObjetoJson,
  serializarPedidoParaObjetoJson,
  timestampOracleParaUtc,
  traduzirEntradaMaxPedido,
  utcParaLocalSemOffset,
  verificarJwtCompat,
  verificarSenhaCompat,
} from './index';

function bancoStagingEmMemoria(): ClienteBanco {
  const registros = new Map<string, Record<string, unknown>>();
  return {
    query: async (sql: string, params?: readonly unknown[]) => {
      const s = sql.toLowerCase();
      if (s.includes('insert into integracao.compat_staging')) {
        const tenant = String(params?.[0] ?? '');
        const ent = String(params?.[1] ?? '');
        const chave = String(params?.[2] ?? '');
        const pai = params?.[3] == null ? null : String(params?.[3]);
        const dados = typeof params?.[4] === 'string' ? JSON.parse(params[4]) : params?.[4];
        registros.set(`${tenant}|${ent}|${chave}`, { chave_origem: chave, chave_pai: pai, dados });
        return { rows: [], rowCount: 1 };
      }
      if (s.includes('from integracao.compat_staging') && s.includes('chave_origem = any')) {
        const tenant = String(params?.[0] ?? '');
        const ent = String(params?.[1] ?? '');
        const chaves = (params?.[2] as string[]) ?? [];
        const rows = chaves
          .map((c) => registros.get(`${tenant}|${ent}|${c}`))
          .filter((r): r is Record<string, unknown> => Boolean(r));
        return { rows, rowCount: rows.length };
      }
      if (s.includes('from integracao.compat_staging') && s.includes('chave_pai = any')) {
        const tenant = String(params?.[0] ?? '');
        const ent = String(params?.[1] ?? '');
        const pais = new Set((params?.[2] as string[]) ?? []);
        const rows: Record<string, unknown>[] = [];
        for (const [k, v] of registros.entries()) {
          if (k.startsWith(`${tenant}|${ent}|`) && v.chave_pai && pais.has(String(v.chave_pai))) {
            rows.push(v);
          }
        }
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as ClienteBanco;
}

describe('Compatibilidade maxPedido — normalizadores puros (RN-INT-38)', () => {
  it('converte decimal Oracle para centavos usando BigInt HALF_UP sem erro de ponto flutuante', () => {
    expect(decimalOracleParaCentavos('19.995')).toBe(2000);
    expect(decimalOracleParaCentavos('1.005')).toBe(101);
    expect(decimalOracleParaCentavos('19,995')).toBe(2000);
    expect(decimalOracleParaCentavos('0.145')).toBe(15);
    expect(decimalOracleParaCentavos('-19.995')).toBe(-2000);
    expect(decimalOracleParaCentavos(123.45)).toBe(12345);
    expect(decimalOracleParaCentavos('1.23456e2')).toBe(12346);
    expect(decimalOracleParaCentavos('0')).toBe(0);
    expect(decimalOracleParaCentavos(null)).toBeNull();
    expect(decimalOracleParaCentavos('')).toBeNull();
    expect(centavosParaDecimalReais(12345)).toBe(123.45);
  });

  it('converte datas civis, timestamps Oracle no fuso do tenant para UTC e volta para local sem offset', () => {
    expect(dataOracleParaCivil('2026-12-05T00:00:00')).toBe('2026-12-05');
    expect(dataOracleParaCivil('05/12/2026')).toBe('2026-12-05');
    const utc = timestampOracleParaUtc('2026-12-05T10:30:00', 'America/Manaus', new Date('2026-12-05T12:00:00Z'));
    expect(utc).toBe('2026-12-05T14:30:00.000Z');
    expect(utcParaLocalSemOffset('2026-12-05T14:30:00.000Z', 'America/Manaus')).toBe('2026-12-05T10:30:00');
  });

  it('normaliza chaves Oracle case-insensitive para MAIÚSCULO e extrai lista de registros', () => {
    expect(normalizarChavesMaiusculas({ codprod: 10, pvenda1: '12.50', aninhado: { qtunitcx: 12 } })).toEqual({
      CODPROD: 10,
      PVENDA1: '12.50',
      ANINHADO: { QTUNITCX: 12 },
    });
    expect(extrairListaRegistrosMaiusculos({ codprod: 1 })).toHaveLength(1);
    expect(extrairListaRegistrosMaiusculos([{ codprod: 1 }, { CODPROD: 2 }])).toHaveLength(2);
    expect(decimalOracleParaQuantidade('12,5000')).toBe(12.5);
    expect(normalizarSiglaUnidade(' cx ')).toBe('CX');
    expect(normalizarEan('7891234567890')).toBe('7891234567890');
    expect(normalizarEan('123')).toBeNull();
  });

  it('sanitiza PII (CPF, CNPJ, e-mail) antes de persistir críticas/motivos', () => {
    const limpo = sanitizarTextoSemPii('Cliente 12.345.678/0001-99 CPF 123.456.789-01 email teste@empresa.com.br bloqueado');
    expect(limpo).not.toContain('12.345.678/0001-99');
    expect(limpo).not.toContain('123.456.789-01');
    expect(limpo).not.toContain('teste@empresa.com.br');
    expect(limpo).toContain('[doc]');
    expect(limpo).toContain('[email]');
  });
});

describe('Compatibilidade maxPedido — catálogo de 111+ endpoints e escudo passivo (RN-INT-39)', () => {
  it('cobre ao menos 111 endpoints no catálogo fechado e classifica desconhecidos como passivo 200 OK', () => {
    expect(CATALOGO_ENDPOINTS_COMPAT.length).toBeGreaterThanOrEqual(111);
    expect(resolverEndpointCatalogo('produtos').modo).toBe('ativo');
    expect(resolverEndpointCatalogo('Usuaris')).toMatchObject({ nome: 'Usuaris', modo: 'ativo', direcao: 'entrada' });
    expect(resolverEndpointCatalogo('Cidades')).toMatchObject({ modo: 'passivo', hidrataAuxiliar: true });
    expect(resolverEndpointCatalogo('MarcacoesPonto')).toMatchObject({ modo: 'passivo', nome: 'MarcacoesPonto' });
    expect(resolverEndpointCatalogo('EndpointFuturoMaxima2027')).toMatchObject({
      modo: 'passivo',
      nome: 'EndpointFuturoMaxima2027',
    });
  });
});

describe('Compatibilidade maxPedido — Argon2id, pepper, rate limit e JWT isolado HKDF (RN-INT-35, RN-INT-36)', () => {
  it('gera login/senha forte, valida Argon2id com pepper e bloqueia força bruta após 10 falhas', () => {
    const login = gerarLoginCompat('NORTE-AP');
    expect(login).toBe('mx_compat_norte-ap');
    const senha = gerarSenhaForteCompat();
    expect(senha.length).toBeGreaterThanOrEqual(24);

    const hash = gerarHashSenhaCompat(senha, 'pepper-segredo-teste-32-bytes-ok');
    expect(verificarSenhaCompat(senha, hash, 'pepper-segredo-teste-32-bytes-ok')).toBe(true);
    expect(verificarSenhaCompat(senha + 'x', hash, 'pepper-segredo-teste-32-bytes-ok')).toBe(false);
    expect(verificarSenhaCompat(senha, hash, 'outro-pepper')).toBe(false);

    const limitador = new LimitadorLoginCompat();
    const agora = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) {
      expect(limitador.estaBloqueado('10.0.0.1', login, agora)).toBe(false);
      limitador.registrarFalha('10.0.0.1', login, agora);
    }
    expect(limitador.estaBloqueado('10.0.0.1', login, agora)).toBe(true);
    limitador.limpar('10.0.0.1', login);
    expect(limitador.estaBloqueado('10.0.0.1', login, agora)).toBe(false);
  });

  it('emite e verifica JWT exclusivo com iss/aud/typ dedicados via HKDF e rejeita expirado ou chave trocada', () => {
    const chaves = resolverChavesJwtCompat({
      env: { MACUXI_CHAVE_SEGREDOS_v1: Buffer.alloc(32, 7).toString('base64') },
    });
    const agora = new Date('2026-12-05T12:00:00.000Z');
    const { token, expiraEmIso } = emitirJwtCompat({
      tenantId: 'ba671944-8576-447d-a78a-ba904e629339',
      credencialId: '2f295d62-9756-4849-8383-10283344a001',
      versaoSenha: 2,
      chaves,
      agora,
    });
    expect(expiraEmIso).toBe('2026-12-06T00:00:00.000Z');

    const ok = verificarJwtCompat(token, chaves, new Date('2026-12-05T13:00:00.000Z'));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.claims.aud).toBe('macuxi-compat-maxpedido');
      expect(ok.claims.typ).toBe('compat_jwt');
      expect(ok.claims.ver).toBe(2);
    }

    const expirado = verificarJwtCompat(token, chaves, new Date('2026-12-06T01:00:00.000Z'));
    expect(expirado.ok).toBe(false);

    const outraChave = resolverChavesJwtCompat({
      env: { MACUXI_CHAVE_SEGREDOS_v1: Buffer.alloc(32, 9).toString('base64') },
    });
    expect(verificarJwtCompat(token, outraChave, agora).ok).toBe(false);
  });
});

describe('Compatibilidade maxPedido — tradutores de entrada Oracle -> canônico (RN-INT-34, RN-INT-38)', () => {
  const tenantId = 'ba671944-8576-447d-a78a-ba904e629339';
  const agora = new Date('2026-12-05T15:00:00.000Z');

  it('traduz Usuaris + Supervisores, Produtos + Embalagens (Caixa Master), Estoques, Preços e Clientes (3 endereços + IBGE + NCC)', async () => {
    const db = bancoStagingEmMemoria();
    const ctx = { db, tenantId, fuso: 'America/Manaus', agora };

    // 1. Filial
    const resFilial = await traduzirEntradaMaxPedido(
      'Filiais',
      [{ CODIGO: '1', RAZAOSOCIAL: 'FILIAL MANAUS', CGC: '12.345.678/0001-99', UF: 'AM', CIDADE: 'MANAUS' }],
      ctx,
    );
    expect(resFilial.lotes).toHaveLength(1);
    expect(resFilial.lotes[0].entidade).toBe('filial');
    expect(resFilial.lotes[0].registros[0]).toMatchObject({ external_id: '1', uf: 'AM', ativo: true });

    // 2. Supervisores + Usuaris
    await traduzirEntradaMaxPedido('Supervisores', [{ CODSUPERVISOR: 10, NOME: 'SUPERVISOR NORTE' }], ctx);
    const resVend = await traduzirEntradaMaxPedido(
      'Usuaris',
      [{ CODUSUR: 101, NOME: 'JOAO VENDEDOR', CODSUPERVISOR: 10, EMAIL: 'joao@empresa.com', CODFILIAL: '1' }],
      ctx,
    );
    expect(resVend.lotes[0].entidade).toBe('vendedor');
    expect(resVend.lotes[0].registros[0]).toMatchObject({
      external_id: '101',
      nome: 'JOAO VENDEDOR',
      filial_external_id: '1',
      ativo: true,
    });

    // 3. Produtos + Embalagens (Caixa Master)
    const resProd = await traduzirEntradaMaxPedido(
      'Produtos',
      [
        {
          CODPROD: 5501,
          DESCRICAO: 'FILTRO DE OLEO MOTOR 1.0',
          CODFAB: 'FO-5501',
          CODAUXILIAR: '7891234567890',
          UNIDADE: 'UN',
          QTUNITCX: 12,
          UNIDADEMASTER: 'CX',
          PESOBRUTO: '0.450',
          MULTIPLO: 1,
        },
      ],
      ctx,
    );
    expect(resProd.lotes[0].entidade).toBe('produto');
    expect(resProd.lotes[0].registros[0]).toMatchObject({
      external_id: '5501',
      sku: 'FO-5501',
      unidade: 'UN',
      caixa_master_quantidade: 12,
      caixa_master_unidade: 'CX',
    });

    // 4. Estoques (saldo = QTESTGER - QTRESERV - QTBLOQUEADA)
    const resEst = await traduzirEntradaMaxPedido(
      'Estoques',
      [{ CODPROD: 5501, CODFILIAL: '1', QTESTGER: 100, QTRESERV: 15, QTBLOQUEADA: 5 }],
      ctx,
    );
    expect(resEst.lotes[0].entidade).toBe('estoque');
    expect(resEst.lotes[0].registros[0]).toMatchObject({
      produto_external_id: '5501',
      saldo: 80,
    });

    // 5. TabelasPrecos (PVENDA1 em centavos BigInt HALF_UP)
    const resPreco = await traduzirEntradaMaxPedido(
      'TabelasPrecos',
      [{ NUMREGIAO: 1, CODPROD: 5501, PVENDA1: '29.995', PERDESCMAX: '5.5' }],
      ctx,
    );
    const lotePreco = resPreco.lotes.find((l) => l.entidade === 'preco');
    expect(lotePreco?.registros[0]).toMatchObject({
      tabela_external_id: 'REG:1',
      produto_external_id: '5501',
      preco_cents: 3000,
    });

    // 6. Cidades (passivo auxiliar) + Clientes (3 endereços + IBGE + crédito NCC)
    await traduzirEntradaMaxPedido(
      'Cidades',
      [{ CODCIDADE: 1302603, NOMECIDADE: 'MANAUS', UF: 'AM', CODIBGE: '1302603' }],
      ctx,
    );
    const resCli = await traduzirEntradaMaxPedido(
      'Clientes',
      [
        {
          CODCLI: 9001,
          CLIENTE: 'AUTO PECAS AMAZONAS LTDA',
          FANTASIA: 'AP AMAZONAS',
          CGCENT: '12.345.678/0001-99',
          CODCIDADE: 1302603,
          ENDERCOM: 'AV CONSTANTINO NERY',
          NUMEROCOM: '1000',
          BAIRROCOM: 'CHAPADA',
          MUNICCOM: 'MANAUS',
          ESTCOM: 'AM',
          CEPCOM: '69050-001',
          ENDERENT: 'RUA DAS FLORES',
          MUNICENT: 'MANAUS',
          ESTENT: 'AM',
          ENDERCOB: 'AV DJALMA BATISTA',
          MUNICCOB: 'MANAUS',
          ESTCOB: 'AM',
          LIMCRED: '15000.50',
          VLCREDITODEVOLUCAO: '320.75',
          BLOQUEIO: 'N',
          CODUSUR1: 101,
          NUMREGIAO: 1,
        },
      ],
      ctx,
    );
    const cli = resCli.lotes.find((l) => l.entidade === 'cliente')?.registros[0] as Record<string, unknown>;
    expect(cli).toMatchObject({
      external_id: '9001',
      documento: '12345678000199',
      limite_credito_cents: 1500050,
      credito_devolucao_cents: 32075,
      bloqueado: false,
    });
    expect(cli.endereco_principal).toMatchObject({ codigo_municipio: '1302603', codigo_uf: '13', uf: 'AM' });
    expect(cli.endereco_entrega).toMatchObject({ logradouro: 'RUA DAS FLORES' });
    expect(cli.endereco_cobranca).toMatchObject({ logradouro: 'AV DJALMA BATISTA' });
  });

  it('mapeia corretamente posições WinThor P/B/L/M/F/C para posicao_operacional T-0242', () => {
    expect(mapearPosicaoPedidoErp('P')).toEqual({ status: 'integrado', posicao_operacional: 'pendente' });
    expect(mapearPosicaoPedidoErp('B', { motivo: 'Limite excedido' })).toEqual({
      status: 'integrado',
      posicao_operacional: 'bloqueado_credito',
    });
    expect(mapearPosicaoPedidoErp('B', { motivo: 'Desconto fora da alçada comercial' })).toEqual({
      status: 'integrado',
      posicao_operacional: 'bloqueado_comercial',
    });
    expect(mapearPosicaoPedidoErp('L')).toEqual({ status: 'integrado', posicao_operacional: 'liberado' });
    expect(mapearPosicaoPedidoErp('M')).toEqual({ status: 'integrado', posicao_operacional: 'em_separacao' });
    expect(mapearPosicaoPedidoErp('F', { temCorte: true })).toEqual({
      status: 'faturado_parcial',
      posicao_operacional: 'faturado_parcial',
    });
    expect(mapearPosicaoPedidoErp('F')).toEqual({ status: 'faturado_total', posicao_operacional: 'faturado' });
    expect(mapearPosicaoPedidoErp('C')).toEqual({ status: 'cancelado', posicao_operacional: 'cancelado' });
  });

  it('serializa pedidos e clientes no formato literal Objeto_Json.txt e Objeto_Json_Cli.txt', () => {
    const pedJson = serializarPedidoParaObjetoJson(
      1001,
      {
        cliente_external_id: '9001',
        vendedor_external_id: '101',
        filial_external_id: '1',
        forma_pagamento_codigo: 'BOL',
        prazo_pagamento_external_id: '30',
        total_cents: 5990,
        desconto_cents: 100,
        itens: [
          {
            sequencia: 1,
            produto_external_id: '5501',
            quantidade: 2,
            preco_unitario_cents: 2995,
            preco_tabela_cents: 3045,
            unidade: 'UN',
          },
        ],
      },
      'America/Manaus',
      '2026-12-05T15:00:00.000Z',
    );
    const ped = JSON.parse(pedJson) as Record<string, unknown>;
    expect(ped.Numpedrca).toBe(1001);
    expect(ped.Codcli).toBe(9001);
    expect(ped.Vltotal).toBe(59.9);
    expect(ped.Dtpedido).toBe('2026-12-05T11:00:00');
    expect((ped.Itens as Record<string, unknown>[])[0]).toMatchObject({ Codprod: 5501, Pvenda: 29.95 });

    const cliJson = serializarClienteParaObjetoJson(501, {
      razao_social: 'AUTO PECAS TESTE LTDA',
      nome_fantasia: 'AP TESTE',
      documento: '12345678000199',
      vendedor_external_id: '101',
      endereco_comercial: { logradouro: 'AV BRASIL', numero: '10', cidade: 'MANAUS', uf: 'AM', cep: '69000000' },
    });
    const cli = JSON.parse(cliJson) as Record<string, unknown>;
    expect(cli.Id).toBe(501);
    expect(cli.Cliente).toBe('AUTO PECAS TESTE LTDA');
    expect(cli.Cgcent).toBe('12345678000199');
  });
});
