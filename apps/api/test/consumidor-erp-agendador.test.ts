/**
 * Testes unitários do Agendador do Consumidor REST do Macuxi ERP (T-0227 Fase 3B, ADR 0089 §§3.2–3.3,
 * RN-INT-28 a RN-INT-32):
 * - 1 ciclo completo com 2 tenants elegíveis (`consumidor_erp_rest` e `em_virada_validacao`) e skip de tenant inelegível;
 * - Ordem canônica: webhooks -> `ORDEM_DELTA_RECURSOS_ERP` -> pedidos -> cancelamentos -> pré-cadastros;
 * - Isolamento de falha entre tenants (erro em T1 nunca derruba T2 nem o processo);
 * - Interrupção do tenant quando a conexão pausa por auth (`erro_pausado`), sem afetar o tenant seguinte;
 * - Prevenção de sobreposição concorrente de ciclos (`sobreposto: true`);
 * - Skip automático quando `MACUXI_CHAVE_SEGREDOS_V*` está ausente/inválida (`ativo() === false`, `semChave: true`);
 * - Encerramento limpo no `parar()` aguardando ciclo em curso e cancelando próximos agendamentos;
 * - Validação de `MACUXI_CONSUMIDOR_ERP_INTERVALO_MS` (`lerIntervaloConsumidorErpMs`).
 */
import { carregarChavesConexaoErp, type ConsumidorErp } from '@macuxi/integracao/api';
import {
  defineModule,
  definirModuloApi,
  ORDEM_DELTA_RECURSOS_ERP,
  type AcessoBanco,
  type ClienteBanco,
  type LogRota,
  type ModuloId,
} from '@macuxi/platform-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  criarAgendadorConsumidorErp,
  INTERVALO_CONSUMIDOR_ERP_PADRAO_MS,
  lerIntervaloConsumidorErpMs,
  LIMITE_POLLING_RETORNOS_PADRAO,
  RECURSOS_DELTA_CONSUMIDOR_ERP,
} from '../src/consumidor-erp-agendador';
import type { LicencasTenant } from '../src/licencas';

const T1 = '00000000-0000-4000-8000-000000000001';
const T2 = '00000000-0000-4000-8000-000000000002';
const T3 = '00000000-0000-4000-8000-000000000003';
const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;

const modulosMinimos = [
  definirModuloApi({ manifesto: defineModule({ id: 'core', versao: '1.0.0', perfis: ['admin'], acoes: {} }) }),
  definirModuloApi({ manifesto: defineModule({ id: 'integracao', versao: '1.0.0', depende: ['core'], perfis: ['admin'], acoes: {} }) }),
];

function criarBancoFake(
  elegiveis: Readonly<Record<string, 'consumidor_erp_rest' | 'em_virada_validacao' | null>>,
  extras: {
    webhookAtivoPorTenant?: Readonly<Record<string, boolean>>;
    preCadastrosEnviadosPorTenant?: Readonly<Record<string, readonly string[]>>;
    pedidosAbertosPorTenant?: Readonly<Record<string, readonly string[]>>;
    limitesConsultados?: number[];
  } = {},
): AcessoBanco {
  return {
    comTenant: async (tenantId, fn) => {
      const db = {
        query: vi.fn(async (sql: string, params?: readonly unknown[]) => {
          if (sql.includes('from integracao.empresa_modo')) {
            const modo = elegiveis[tenantId] ?? null;
            const webhook_ativo = extras.webhookAtivoPorTenant?.[tenantId] ?? false;
            return modo ? { rows: [{ modo, webhook_ativo }], rowCount: 1 } : { rows: [], rowCount: 0 };
          }
          if (sql.includes('from integracao.cliente_fila_erp')) {
            if (extras.limitesConsultados && params?.[1] !== undefined) {
              extras.limitesConsultados.push(Number(params[1]));
            }
            const ids = extras.preCadastrosEnviadosPorTenant?.[tenantId] ?? [];
            return { rows: ids.map((cliente_uuid) => ({ cliente_uuid })), rowCount: ids.length };
          }
          if (sql.includes('from integracao.pedido_fila_erp')) {
            if (extras.limitesConsultados && params?.[1] !== undefined) {
              extras.limitesConsultados.push(Number(params[1]));
            }
            const ids = extras.pedidosAbertosPorTenant?.[tenantId] ?? [];
            return { rows: ids.map((pedido_uuid) => ({ pedido_uuid })), rowCount: ids.length };
          }
          return { rows: [], rowCount: 0 };
        }),
      } as unknown as ClienteBanco;
      return fn(db);
    },
    semTenant: async () => {
      throw new Error('semTenant não é usado pelo agendador');
    },
  };
}

function criarConsumidorStub(op: {
  chamadas?: string[];
  falharEm?: string;
  pausarEm?: string;
  aoWebhooks?: (tenantId: string) => Promise<void>;
} = {}): ConsumidorErp {
  const chamadas = op.chamadas ?? [];
  return {
    processarWebhooksPendentes: vi.fn(async (ctx) => {
      chamadas.push(`${ctx.tenantId}:webhooks`);
      if (op.aoWebhooks) await op.aoWebhooks(ctx.tenantId);
      if (ctx.tenantId === op.falharEm) throw new Error('falha transitória no tenant');
      return { processados: 2, concluidos: 2, falharam: 0 };
    }),
    sincronizarRecursoDelta: vi.fn(async (ctx, recurso) => {
      chamadas.push(`${ctx.tenantId}:delta:${recurso}`);
      if (ctx.tenantId === op.pausarEm && recurso === 'filiais') {
        return {
          status: 'erro_pausado' as const,
          recurso,
          paginas: 0,
          itensLidos: 0,
          lotesCriados: [],
          cursorFinal: null,
          servidorEm: null,
          codigoErro: 'HTTP_401',
        };
      }
      return {
        status: recurso === 'precos' ? ('sincronizado' as const) : ('ignorado_cadencia' as const),
        recurso,
        paginas: recurso === 'precos' ? 1 : 0,
        itensLidos: recurso === 'precos' ? 5 : 0,
        lotesCriados: recurso === 'precos' ? ['lote-1'] : [],
        cursorFinal: null,
        servidorEm: '2026-12-04T15:00:00.000Z',
      };
    }),
    sincronizarRegistroUnitario: vi.fn(async () => ({ ok: true, lotesCriados: [] })),
    enviarPedidosPendentes: vi.fn(async (ctx) => {
      chamadas.push(`${ctx.tenantId}:pedidos`);
      return { enviados: 1, integradosImediatos: 1, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }),
    enviarCancelamentosPendentes: vi.fn(async (ctx) => {
      chamadas.push(`${ctx.tenantId}:cancelamentos`);
      return { enviados: 1, recusados: 0, errosTransitorios: 0 };
    }),
    enviarPreCadastrosPendentes: vi.fn(async (ctx) => {
      chamadas.push(`${ctx.tenantId}:pre-cadastros`);
      return { enviados: 1, decididosImediatos: 0, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }),
    consultarRetornoPedido: vi.fn(async () => ({ status: 'sem_novidade' as const })),
    consultarRetornoPreCadastro: vi.fn(async () => ({ status: 'sem_novidade' as const })),
    consultarNotasFiscais: vi.fn(async () => ({
      status: 'ignorado_cadencia' as const,
      recurso: 'notas-fiscais' as const,
      paginas: 0,
      itensLidos: 0,
      lotesCriados: [],
      cursorFinal: null,
      servidorEm: null,
    })),
  };
}

function criarLogMemoria() {
  const linhas: { nivel: string; o: Record<string, unknown>; msg: string }[] = [];
  const log: LogRota = {
    info: (o, msg) => linhas.push({ nivel: 'info', o: o as Record<string, unknown>, msg: msg ?? '' }),
    warn: (o, msg) => linhas.push({ nivel: 'warn', o: o as Record<string, unknown>, msg: msg ?? '' }),
    error: (o, msg) => linhas.push({ nivel: 'error', o: o as Record<string, unknown>, msg: msg ?? '' }),
  };
  return { log, linhas };
}

const licencasComIntegracao = async (): Promise<LicencasTenant> => ({
  ativosNoTenant: ['core', 'integracao'] as ModuloId[],
  parametros: {},
  fuso: 'America/Manaus',
});

describe('T-0227 Fase 3B: agendador do Consumidor REST do Macuxi ERP', () => {
  afterEach(() => vi.useRealTimers());

  it('executa 1 ciclo com 2 tenants elegíveis na ordem canônica (webhooks -> ORDEM_DELTA -> pedidos/cancelamentos/pré-cadastros) e ignora inelegível', async () => {
    const chamadas: string[] = [];
    const consumidor = criarConsumidorStub({ chamadas });
    const { log } = criarLogMemoria();

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest', [T2]: 'em_virada_validacao', [T3]: null }),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1, T2, T3],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
      log,
    });

    const deltaEsperado = ORDEM_DELTA_RECURSOS_ERP.filter((r) => r !== 'enderecos');
    expect(agendador.ativo()).toBe(true);
    expect(RECURSOS_DELTA_CONSUMIDOR_ERP).toEqual(deltaEsperado);
    expect(RECURSOS_DELTA_CONSUMIDOR_ERP).toHaveLength(10);
    expect(RECURSOS_DELTA_CONSUMIDOR_ERP).not.toContain('enderecos');
    expect(RECURSOS_DELTA_CONSUMIDOR_ERP).not.toContain('catalogo');

    const resumo = await agendador.ciclo();
    expect(resumo).toEqual({
      semChave: false,
      sobreposto: false,
      tenantsVerificados: 3,
      tenantsElegiveis: 2,
      tenantsProcessados: 2,
      webhooksConcluidos: 4,
      recursosSincronizados: 2,
      pedidosEnviados: 2,
      cancelamentosEnviados: 2,
      preCadastrosEnviados: 2,
      preCadastrosRetornosAplicados: 0,
      pedidosRetornosAplicados: 0,
      falhas: 0,
    });

    const esperadoPorTenant = (t: string) => [
      `${t}:webhooks`,
      ...deltaEsperado.map((r) => `${t}:delta:${r}`),
      `${t}:pedidos`,
      `${t}:cancelamentos`,
      `${t}:pre-cadastros`,
    ];
    expect(chamadas).toEqual([...esperadoPorTenant(T1), ...esperadoPorTenant(T2)]);
  });

  it('isola falha de um tenant: erro inesperado em T1 é logado e T2 conclui normalmente', async () => {
    const chamadas: string[] = [];
    const consumidor = criarConsumidorStub({ chamadas, falharEm: T1 });
    const { log, linhas } = criarLogMemoria();

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest', [T2]: 'consumidor_erp_rest' }),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1, T2],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
      log,
    });

    const resumo = await agendador.ciclo();
    expect(resumo).toMatchObject({
      tenantsVerificados: 2,
      tenantsElegiveis: 2,
      tenantsProcessados: 1,
      falhas: 1,
      webhooksConcluidos: 2,
      pedidosEnviados: 1,
    });
    expect(chamadas.some((c) => c.startsWith(`${T2}:pedidos`))).toBe(true);
    const aviso = linhas.find((l) => l.nivel === 'warn');
    expect(aviso?.o).toMatchObject({ tipo: 'consumidor_erp', tenant_id: T1 });
  });

  it('interrompe chamadas restantes de T1 se conexão pausar por auth (erro_pausado) e segue para T2', async () => {
    const chamadas: string[] = [];
    const consumidor = criarConsumidorStub({ chamadas, pausarEm: T1 });

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest', [T2]: 'consumidor_erp_rest' }),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1, T2],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
    });

    const resumo = await agendador.ciclo();
    expect(resumo.tenantsProcessados).toBe(2);
    expect(resumo.falhas).toBe(0);
    expect(chamadas.filter((c) => c.startsWith(`${T1}:`))).toEqual([`${T1}:webhooks`, `${T1}:delta:filiais`]);
    expect(chamadas.some((c) => c.startsWith(`${T2}:pre-cadastros`))).toBe(true);
  });

  it('não permite sobreposição concorrente de ciclos (2ª chamada simultânea retorna sobreposto=true)', async () => {
    let liberar!: () => void;
    const bloqueio = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const chamadas: string[] = [];
    const consumidor = criarConsumidorStub({
      chamadas,
      aoWebhooks: async () => {
        await bloqueio;
      },
    });

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest' }),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
    });

    const primeiro = agendador.ciclo();
    // Garante que o primeiro ciclo entrou no ponto assíncrono antes de chamar o segundo
    await vi.waitFor(() => expect(chamadas).toContain(`${T1}:webhooks`));

    const segundo = await agendador.ciclo();
    expect(segundo.sobreposto).toBe(true);
    expect(segundo.tenantsVerificados).toBe(0);

    liberar();
    const resPrimeiro = await primeiro;
    expect(resPrimeiro.sobreposto).toBe(false);
    expect(resPrimeiro.tenantsProcessados).toBe(1);
  });

  it('fica inativo e faz skip sem consultar banco quando MACUXI_CHAVE_SEGREDOS_V* está ausente', async () => {
    const tenantsAtivos = vi.fn(async () => [T1]);
    const consumidor = criarConsumidorStub();

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest' }),
      modulos: modulosMinimos,
      tenantsAtivos,
      licencasNoTenant: licencasComIntegracao,
      envSegredos: () => ({}),
      consumidor,
    });

    expect(agendador.ativo()).toBe(false);
    const resumo = await agendador.ciclo();
    expect(resumo.semChave).toBe(true);
    expect(tenantsAtivos).not.toHaveBeenCalled();

    const laco = agendador.iniciar({ intervaloMs: 1_000 });
    await laco.parar();
    expect(tenantsAtivos).not.toHaveBeenCalled();
  });

  it('encerra limpo no parar(): aguarda o ciclo em curso terminar e não agenda novos ciclos', async () => {
    let liberar!: () => void;
    const bloqueio = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    let ciclosIniciados = 0;
    const consumidor = criarConsumidorStub({
      aoWebhooks: async () => {
        ciclosIniciados += 1;
        await bloqueio;
      },
    });

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake({ [T1]: 'consumidor_erp_rest' }),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
    });

    const laco = agendador.iniciar({ intervaloMs: 25 });
    await vi.waitFor(() => expect(ciclosIniciados).toBe(1));

    let parou = false;
    const promessaParar = laco.parar().then(() => {
      parou = true;
    });
    await Promise.resolve();
    expect(parou).toBe(false);

    liberar();
    await promessaParar;
    expect(parou).toBe(true);

    // Espera além do intervalo configurado para provar que nenhum novo ciclo rodou após parar()
    await new Promise((r) => setTimeout(r, 60));
    expect(ciclosIniciados).toBe(1);
  });

  it('valida MACUXI_CONSUMIDOR_ERP_INTERVALO_MS (padrão, 0 desliga e rejeita inválidos)', () => {
    expect(lerIntervaloConsumidorErpMs({})).toBe(INTERVALO_CONSUMIDOR_ERP_PADRAO_MS);
    expect(lerIntervaloConsumidorErpMs({ MACUXI_CONSUMIDOR_ERP_INTERVALO_MS: '0' })).toBe(0);
    expect(lerIntervaloConsumidorErpMs({ MACUXI_CONSUMIDOR_ERP_INTERVALO_MS: '15000' })).toBe(15_000);
    expect(() => lerIntervaloConsumidorErpMs({ MACUXI_CONSUMIDOR_ERP_INTERVALO_MS: '500' })).toThrow(/MACUXI_CONSUMIDOR_ERP_INTERVALO_MS/);
    expect(() => lerIntervaloConsumidorErpMs({ MACUXI_CONSUMIDOR_ERP_INTERVALO_MS: 'abc' })).toThrow(/MACUXI_CONSUMIDOR_ERP_INTERVALO_MS/);
  });

  it('2B-03: faz polling de retornos de pré-cadastros e pedidos quando webhook_ativo = false e pula quando webhook_ativo = true', async () => {
    const cli1 = '00000000-0000-4000-8000-000000000101';
    const ped1 = '00000000-0000-4000-8000-000000000201';
    const cli2 = '00000000-0000-4000-8000-000000000102';
    const ped2 = '00000000-0000-4000-8000-000000000202';
    const consumidor = criarConsumidorStub();
    vi.mocked(consumidor.consultarRetornoPreCadastro).mockResolvedValue({ status: 'aplicado', estadoAtual: 'rejeitado' });
    vi.mocked(consumidor.consultarRetornoPedido).mockResolvedValue({ status: 'aplicado', estadoAtual: 'integrado' });

    const agendador = criarAgendadorConsumidorErp({
      app: criarBancoFake(
        { [T1]: 'consumidor_erp_rest', [T2]: 'consumidor_erp_rest' },
        {
          webhookAtivoPorTenant: { [T1]: false, [T2]: true },
          preCadastrosEnviadosPorTenant: { [T1]: [cli1], [T2]: [cli2] },
          pedidosAbertosPorTenant: { [T1]: [ped1], [T2]: [ped2] },
        },
      ),
      modulos: modulosMinimos,
      tenantsAtivos: async () => [T1, T2],
      licencasNoTenant: licencasComIntegracao,
      chaves: CHAVES,
      consumidor,
    });

    const resumo = await agendador.ciclo();
    expect(resumo.falhas).toBe(0);
    expect(resumo.preCadastrosRetornosAplicados).toBe(1);
    expect(resumo.pedidosRetornosAplicados).toBe(1);

    // T1 (webhook_ativo = false) consultou ambos; T2 (webhook_ativo = true) não consultou polling
    expect(consumidor.consultarRetornoPreCadastro).toHaveBeenCalledTimes(1);
    expect(consumidor.consultarRetornoPreCadastro).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T1 }), { clienteUuid: cli1 });
    expect(consumidor.consultarRetornoPedido).toHaveBeenCalledTimes(1);
    expect(consumidor.consultarRetornoPedido).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T1 }), { pedidoUuid: ped1 });
  });

  it.each(['HTTP_429', 'HTTP_503', 'TIMEOUT'] as const)(
    'interrompe polling de retornos no 1º item em erro transitório/rate-limit (%s) e usa padrão quando limitePollingRetornos é NaN',
    async (codigoErro) => {
      const cli1 = '00000000-0000-4000-8000-000000000301';
      const cli2 = '00000000-0000-4000-8000-000000000302';
      const ped1 = '00000000-0000-4000-8000-000000000401';
      const limitesConsultados: number[] = [];
      const consumidor = criarConsumidorStub();
      vi.mocked(consumidor.consultarRetornoPreCadastro).mockResolvedValue({ status: 'erro', codigoErro });

      const agendador = criarAgendadorConsumidorErp({
        app: criarBancoFake(
          { [T1]: 'consumidor_erp_rest' },
          {
            webhookAtivoPorTenant: { [T1]: false },
            preCadastrosEnviadosPorTenant: { [T1]: [cli1, cli2] },
            pedidosAbertosPorTenant: { [T1]: [ped1] },
            limitesConsultados,
          },
        ),
        modulos: modulosMinimos,
        tenantsAtivos: async () => [T1],
        licencasNoTenant: licencasComIntegracao,
        chaves: CHAVES,
        consumidor,
        limitePollingRetornos: Number.NaN,
      });

      const resumo = await agendador.ciclo();
      expect(resumo.falhas).toBe(0);
      expect(resumo.preCadastrosRetornosAplicados).toBe(0);
      expect(resumo.pedidosRetornosAplicados).toBe(0);
      // limitePollingRetornos: NaN caiu para LIMITE_POLLING_RETORNOS_PADRAO (50) nas duas queries
      expect(limitesConsultados).toEqual([LIMITE_POLLING_RETORNOS_PADRAO, LIMITE_POLLING_RETORNOS_PADRAO]);
      // Interrompeu no 1º item: não chamou o 2º pré-cadastro nem iniciou o polling de pedidos
      expect(consumidor.consultarRetornoPreCadastro).toHaveBeenCalledTimes(1);
      expect(consumidor.consultarRetornoPreCadastro).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T1 }), { clienteUuid: cli1 });
      expect(consumidor.consultarRetornoPedido).not.toHaveBeenCalled();
    },
  );
});
