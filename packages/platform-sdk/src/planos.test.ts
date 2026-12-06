/**
 * Planos e licenças (ADR 0047; desenho docs/desenho/planos-e-licencas.md): RN-PLA-01 catálogo e adicionais, RN-PLA-02 tipo de
 * licença e contagem, RN-PLA-03 "por usuário" da Pesquisa e do Treinamento, RN-PLA-04 trava, RN-PLA-05 troca de plano,
 * RN-PLA-06 valor anual e teste. Os números dos planos aqui são de teste: os reais vêm do seed (dado, não código).
 */
import { describe, expect, it } from 'vitest';
import {
  conferirEscolhaDePlano,
  conferirNovoUsuario,
  conferirTrocaDePlano,
  contarLicencasEmUso,
  CriarEmpresaComPlanoSchema,
  EscolhaNaCriacaoSchema,
  FichaAssinaturaSchema,
  fimDoTeste,
  ITENS_CONTADOS,
  licencasAdicionaisDaFicha,
  licencasContratadas,
  modulosDaAssinatura,
  PlanoSchema,
  PRECO_BASE_LICENCA_CENTAVOS,
  resumoFinanceiroAssinatura,
  rotaPortalAssinatura,
  tipoDeLicencaDoUsuario,
  TrocarPlanoSchema,
  unitarioAdicionalCentavos,
  unitarioNoPlanoCentavos,
  usoPorItem,
  valorDaAssinatura,
  type ItemContado,
  type Plano,
  type SituacaoDeLicencas,
} from './planos';

const plano = (p: Partial<Plano> = {}): Plano =>
  PlanoSchema.parse({
    id: '9a000000-0000-4000-8000-000000000001',
    codigo: 'pme',
    nome: 'PME',
    ordem: 2,
    preco_mensal_centavos: 49_990,
    licencas: { vendedor: 5, gestor: 1, bko: 2, promotor: 0 },
    modulos: ['catalogo', 'vendedor', 'gestor'],
    adicionais: [
      { adicional: 'promotor', preco_unitario_centavos: 4_990 },
      { adicional: 'pesquisa', preco_unitario_centavos: 990 },
      { adicional: 'treinamento', preco_unitario_centavos: 1_490, incluidos: 2 },
    ],
    meses_gratis_anual: 2,
    dias_teste: 14,
    ativo: true,
    ...p,
  });

const zero = (): Record<ItemContado, number> => Object.fromEntries(ITENS_CONTADOS.map((i) => [i, 0])) as Record<ItemContado, number>;

describe('RN-PLA-02 tipo de licença pelo perfil de base', () => {
  it('mapa perfil → tipo: supervisor e gerente = gestor; analista, assistente e admin = BKO', () => {
    expect(tipoDeLicencaDoUsuario(['vendedor'])).toBe('vendedor');
    expect(tipoDeLicencaDoUsuario(['promotor'])).toBe('promotor');
    expect(tipoDeLicencaDoUsuario(['supervisor'])).toBe('gestor');
    expect(tipoDeLicencaDoUsuario(['gerente'])).toBe('gestor');
    for (const p of ['analista', 'assistente', 'admin'] as const) expect(tipoDeLicencaDoUsuario([p])).toBe('bko');
    expect(tipoDeLicencaDoUsuario([])).toBeNull();
  });

  it('multiperfil ocupa uma licença só, pela prioridade vendedor > gestor > promotor > bko', () => {
    expect(tipoDeLicencaDoUsuario(['admin', 'vendedor'])).toBe('vendedor');
    expect(tipoDeLicencaDoUsuario(['promotor', 'supervisor'])).toBe('gestor');
    expect(tipoDeLicencaDoUsuario(['admin', 'promotor'])).toBe('promotor');
    expect(tipoDeLicencaDoUsuario(['gerente', 'vendedor', 'promotor', 'admin'])).toBe('vendedor');
  });
});

describe('RN-PLA-02/03 contagem em uso', () => {
  it('inativo não conta; multiperfil conta uma vez; Pesquisa e Treinamento por usuário com o módulo efetivo', () => {
    const uso = contarLicencasEmUso([
      { ativo: true, bases: ['vendedor'], modulos: ['core', 'vendedor', 'pesquisa'] },
      { ativo: true, bases: ['admin', 'vendedor'], modulos: ['core', 'vendedor', 'treinamento'] },
      { ativo: true, bases: ['supervisor'], modulos: ['core', 'gestor', 'pesquisa', 'treinamento'] },
      { ativo: true, bases: ['analista'], modulos: ['core'] },
      { ativo: false, bases: ['vendedor'], modulos: ['core', 'vendedor', 'pesquisa'] },
      { ativo: true, bases: [], modulos: [] },
    ]);
    expect(uso).toEqual({ vendedor: 2, gestor: 1, bko: 1, promotor: 0, pesquisa: 2, treinamento: 2 });
  });
});

describe('RN-PLA-01 licenças contratadas e módulos', () => {
  it('plano + adicional; Pesquisa sem incluídos = só o adicional; Treinamento = incluídos + adicional', () => {
    const c = licencasContratadas(plano(), [
      { adicional: 'promotor', quantidade: 3 },
      { adicional: 'treinamento', quantidade: 5 },
    ]);
    expect(c).toEqual({ vendedor: 5, gestor: 1, bko: 2, promotor: 3, pesquisa: 0, treinamento: 7 });
  });

  it('null = sem limite (também com adicional); módulo do plano sem adicional no catálogo = sem limite', () => {
    const p = plano({ licencas: { vendedor: null, gestor: null, bko: null, promotor: null }, modulos: ['vendedor', 'pesquisa'], adicionais: [] });
    expect(licencasContratadas(p, [{ adicional: 'promotor', quantidade: 2 }])).toEqual({
      vendedor: null,
      gestor: null,
      bko: null,
      promotor: null,
      pesquisa: null,
      treinamento: 0,
    });
  });

  it('modulosDaAssinatura: core e integracao sempre, os do plano e os adicionais, na ordem de MODULOS', () => {
    expect(modulosDaAssinatura(plano({ modulos: [] }), [])).toEqual(['core', 'integracao']);
    expect(modulosDaAssinatura(plano(), [{ adicional: 'pesquisa', quantidade: 1 }])).toEqual(['core', 'catalogo', 'vendedor', 'gestor', 'pesquisa', 'integracao']);
  });

  it('conferirEscolhaDePlano: plano inativo e adicional que o plano não vende', () => {
    const p = plano({ ativo: false, adicionais: [] });
    expect(conferirEscolhaDePlano(p, [{ adicional: 'promotor', quantidade: 1 }]).map((x) => x.codigo)).toEqual(['PLANO_INATIVO', 'ADICIONAL_FORA_DO_PLANO']);
    expect(conferirEscolhaDePlano(plano(), [{ adicional: 'promotor', quantidade: 1 }])).toEqual([]);
  });
});

describe('RN-PLA-05 troca de plano', () => {
  it('abaixo do uso = PLANO_ABAIXO_DO_USO por item, com a mensagem', () => {
    const uso = { ...zero(), vendedor: 14, gestor: 2, pesquisa: 1 };
    const r = conferirTrocaDePlano(plano(), [], uso);
    expect(r.map((x) => [x.codigo, x.item])).toEqual([
      ['PLANO_ABAIXO_DO_USO', 'vendedor'],
      ['PLANO_ABAIXO_DO_USO', 'gestor'],
      ['PLANO_ABAIXO_DO_USO', 'pesquisa'],
    ]);
    // rótulo no plural (ROTULO_ITEM), quanto está em uso e quantos inativar
    expect(r.map((x) => x.mensagem)).toEqual([
      'Vendedores: 14 em uso. Inative 9 antes de trocar.',
      'Gestores: 2 em uso. Inative 1 antes de trocar.',
      'Pesquisa: 1 em uso. Inative 1 antes de trocar.',
    ]);
  });

  it('o adicional cobre o uso; uso igual ao limite passa; sem limite passa', () => {
    expect(conferirTrocaDePlano(plano(), [{ adicional: 'pesquisa', quantidade: 1 }], { ...zero(), vendedor: 5, pesquisa: 1 })).toEqual([]);
    const ilimitado = plano({ licencas: { vendedor: null, gestor: 1, bko: 2, promotor: 0 } });
    expect(conferirTrocaDePlano(ilimitado, [], { ...zero(), vendedor: 500 })).toEqual([]);
  });

  it('adicional fora do plano e plano inativo também recusam', () => {
    const r = conferirTrocaDePlano(plano({ ativo: false, adicionais: [] }), [{ adicional: 'treinamento', quantidade: 1 }], zero());
    expect(r.map((x) => x.codigo)).toEqual(['PLANO_INATIVO', 'ADICIONAL_FORA_DO_PLANO']);
  });
});

describe('RN-PLA-04 trava do cadastro de usuários', () => {
  const situacao = (s: Partial<SituacaoDeLicencas> = {}): SituacaoDeLicencas => ({
    contratadas: licencasContratadas(plano(), []),
    emUso: zero(),
    testeAte: '2026-11-27',
    paga: false,
    ...s,
  });
  const vendedor = { bases: ['vendedor'] as const, modulos: ['core', 'vendedor'] as const };

  it('empresa sem assinatura (legado) pode sempre', () => {
    expect(conferirNovoUsuario(situacao({ contratadas: null, emUso: { ...zero(), vendedor: 999 } }), vendedor, '2027-01-01')).toEqual({ pode: true });
  });

  it('teste vencido sem pagamento = TESTE_VENCIDO; no último dia do teste ainda pode; pago não vence', () => {
    expect(conferirNovoUsuario(situacao(), vendedor, '2026-11-28')).toMatchObject({ pode: false, codigo: 'TESTE_VENCIDO' });
    expect(conferirNovoUsuario(situacao(), vendedor, '2026-11-27')).toEqual({ pode: true });
    expect(conferirNovoUsuario(situacao({ paga: true }), vendedor, '2026-12-28')).toEqual({ pode: true });
  });

  it('a última vaga pode; esgotado = LICENCAS_ESGOTADAS com o item', () => {
    expect(conferirNovoUsuario(situacao({ emUso: { ...zero(), vendedor: 4 } }), vendedor, '2026-11-20')).toEqual({ pode: true });
    expect(conferirNovoUsuario(situacao({ emUso: { ...zero(), vendedor: 5 } }), vendedor, '2026-11-20')).toEqual({
      pode: false,
      codigo: 'LICENCAS_ESGOTADAS',
      item: 'vendedor',
      mensagem: 'Vendedores: 5 em uso, o limite do plano. Inative um usuário ou troque de plano.',
    });
  });

  it('liberar Pesquisa a quem já tem licença: conta só a Pesquisa', () => {
    const r = conferirNovoUsuario(situacao({ emUso: { ...zero(), vendedor: 5 } }), { bases: [], modulos: ['pesquisa'] }, '2026-11-20');
    expect(r).toMatchObject({ pode: false, codigo: 'LICENCAS_ESGOTADAS', item: 'pesquisa' });
    const comAdicional = situacao({ contratadas: licencasContratadas(plano(), [{ adicional: 'pesquisa', quantidade: 1 }]) });
    expect(conferirNovoUsuario(comAdicional, { bases: [], modulos: ['pesquisa'] }, '2026-11-20')).toEqual({ pode: true });
  });

  it('ilimitado (null) nunca trava', () => {
    const s = situacao({ contratadas: { ...licencasContratadas(plano(), []), gestor: null }, emUso: { ...zero(), gestor: 10_000 } });
    expect(conferirNovoUsuario(s, { bases: ['gerente'], modulos: ['gestor'] }, '2026-11-20')).toEqual({ pode: true });
  });
});

describe('RN-PLA-06 valor e teste', () => {
  it('mensal = plano + adicionais; anual com 2 meses grátis = 10× o mensal, em centavos inteiros', () => {
    const ad = [
      { adicional: 'promotor' as const, quantidade: 3 },
      { adicional: 'pesquisa' as const, quantidade: 2 },
    ];
    const mensal = 49_990 + 3 * 4_990 + 2 * 990;
    expect(valorDaAssinatura(plano(), ad, 'mensal')).toEqual({ mensal_centavos: mensal, por_ciclo_centavos: mensal, ciclo: 'mensal' });
    const anual = valorDaAssinatura(plano(), ad, 'anual');
    expect(anual).toEqual({ mensal_centavos: mensal, por_ciclo_centavos: 10 * mensal, ciclo: 'anual' });
    expect(Number.isInteger(anual.por_ciclo_centavos)).toBe(true);
  });

  it('fimDoTeste: 14 dias a partir de 2026-11-14 = 2026-11-27 (inclusive); vira mês e ano; 0 dias = sem teste', () => {
    expect(fimDoTeste('2026-11-14', 14)).toBe('2026-11-27');
    expect(fimDoTeste('2026-12-25', 14)).toBe('2027-01-07');
    expect(fimDoTeste('2026-11-14', 1)).toBe('2026-11-14');
    expect(fimDoTeste('2026-11-14', 0)).toBeNull();
  });
});

describe('contratos (Zod)', () => {
  it('plano: código normalizado, incluídos padrão 0, meses grátis até 11', () => {
    const p = plano({ codigo: ' PME ' as string });
    expect(p.codigo).toBe('pme');
    expect(p.adicionais[0]?.incluidos).toBe(0);
    expect(PlanoSchema.safeParse({ ...p, meses_gratis_anual: 12 }).success).toBe(false);
    expect(PlanoSchema.safeParse({ ...p, preco_mensal_centavos: 10.5 }).success).toBe(false);
  });

  it('escolha na criação: ciclo mensal e teste por padrão; exige pedido_id; adicional repetido e campo extra recusam', () => {
    const pedido_id = '9b000000-0000-4000-8000-000000000001';
    expect(EscolhaNaCriacaoSchema.parse({ plano: 'light', pedido_id })).toEqual({ plano: 'light', ciclo: 'mensal', adicionais: [], com_teste: true, pedido_id });
    expect(EscolhaNaCriacaoSchema.safeParse({ plano: 'light' }).success).toBe(false);
    const rep = [
      { adicional: 'pesquisa', quantidade: 1 },
      { adicional: 'pesquisa', quantidade: 2 },
    ];
    expect(EscolhaNaCriacaoSchema.safeParse({ plano: 'light', pedido_id, adicionais: rep }).success).toBe(false);
    expect(EscolhaNaCriacaoSchema.safeParse({ plano: 'light', pedido_id, preco: 1 }).success).toBe(false);
    expect(TrocarPlanoSchema.safeParse({ plano: 'pme', ciclo: 'anual', pedido_id }).success).toBe(true);
    expect(TrocarPlanoSchema.safeParse({ plano: 'pme', ciclo: 'semestral', pedido_id }).success).toBe(false);
  });

  it('criar empresa com plano: os campos da empresa sem `modulos`, mais a assinatura', () => {
    const base = {
      codigo: 'distrib-teste',
      razao_social: 'Distribuidora Teste',
      cnpj: '11222333000181',
      assinatura: { plano: 'pme', pedido_id: '9b000000-0000-4000-8000-000000000001' },
    };
    const r = CriarEmpresaComPlanoSchema.safeParse(base);
    expect(r.success).toBe(true);
    expect(r.success && 'modulos' in r.data).toBe(false);
    expect(CriarEmpresaComPlanoSchema.safeParse({ ...base, assinatura: undefined }).success).toBe(false);
  });

  it('ficha: os 6 itens contados; usoPorItem preenche o ausente com sem limite e 0', () => {
    const licencas = ITENS_CONTADOS.map((item) => ({ item, contratadas: 1, em_uso: 0 }));
    const ficha = {
      tenant_id: '0a000000-0000-4000-8000-000000000001',
      plano: plano(),
      ciclo: 'anual',
      adicionais: [],
      teste_ate: null,
      paga: true,
      licencas,
      valor: valorDaAssinatura(plano(), [], 'anual'),
      desde: '2026-11-14T12:00:00Z',
      atualizada_em: '2026-11-14T12:00:00.000+00:00',
    };
    expect(FichaAssinaturaSchema.safeParse(ficha).success).toBe(true);
    expect(FichaAssinaturaSchema.safeParse({ ...ficha, licencas: licencas.slice(1) }).success).toBe(false);
    const u = usoPorItem([{ item: 'gestor', contratadas: 2, em_uso: 1 }]);
    expect(u.contratadas).toEqual({ vendedor: null, gestor: 2, bko: null, promotor: null, pesquisa: null, treinamento: null });
    expect(u.emUso).toEqual({ ...zero(), gestor: 1 });
    expect(rotaPortalAssinatura('abc')).toBe('/v1/plataforma/empresas/abc/assinatura');
  });
});

describe('RN-PLA-06 tabela oficial de preços em centavos inteiros (BigInt HALF_UP) e licenças adicionais (+15%)', () => {
  const planoOficial = (codigo: string, nome: string, preco: number, vendedor: number, gestor: number, bko: number): Plano =>
    plano({
      codigo,
      nome,
      preco_mensal_centavos: preco,
      licencas: { vendedor, gestor, bko, promotor: 0 },
      adicionais: [
        { adicional: 'promotor', preco_unitario_centavos: 8000, incluidos: 0 },
        { adicional: 'pesquisa', preco_unitario_centavos: 1000, incluidos: 0 },
        { adicional: 'treinamento', preco_unitario_centavos: 1000, incluidos: 0 },
      ],
    });

  const LIGHT = planoOficial('light', 'Light', 61000, 10, 1, 1);
  const PME = planoOficial('pme', 'PME', 119700, 20, 2, 3);
  const ENTERPRISE = planoOficial('enterprise', 'Enterprise', 171900, 30, 3, 5);
  const CORPORATE = planoOficial('corporate', 'Corporate', 259250, 50, 5, 5);

  it('RN-PLA-06: preços cheios oficiais (Light 0%) e descontos por plano (PME -5%, Enterprise -10%, Corporate -15%)', () => {
    expect(PRECO_BASE_LICENCA_CENTAVOS).toEqual({ vendedor: 5000, gestor: 7000, bko: 4000 });

    // Light (0%)
    expect(unitarioNoPlanoCentavos(LIGHT, 'vendedor')).toBe(5000);
    expect(unitarioNoPlanoCentavos(LIGHT, 'gestor')).toBe(7000);
    expect(unitarioNoPlanoCentavos(LIGHT, 'bko')).toBe(4000);

    // PME (-5%)
    expect(unitarioNoPlanoCentavos(PME, 'vendedor')).toBe(4750);
    expect(unitarioNoPlanoCentavos(PME, 'gestor')).toBe(6650);
    expect(unitarioNoPlanoCentavos(PME, 'bko')).toBe(3800);

    // Enterprise (-10%)
    expect(unitarioNoPlanoCentavos(ENTERPRISE, 'vendedor')).toBe(4500);
    expect(unitarioNoPlanoCentavos(ENTERPRISE, 'gestor')).toBe(6300);
    expect(unitarioNoPlanoCentavos(ENTERPRISE, 'bko')).toBe(3600);

    // Corporate (-15%)
    expect(unitarioNoPlanoCentavos(CORPORATE, 'vendedor')).toBe(4250);
    expect(unitarioNoPlanoCentavos(CORPORATE, 'gestor')).toBe(5950);
    expect(unitarioNoPlanoCentavos(CORPORATE, 'bko')).toBe(3400);
  });

  it('RN-PLA-06: unitário adicional (+15%, HALF_UP em BigInt, zero float) para todos os planos', () => {
    // PME: 4750 -> 5463 (R$ 54,63), 6650 -> 7648 (R$ 76,48), 3800 -> 4370 (R$ 43,70)
    expect(unitarioAdicionalCentavos(4750)).toBe(5463);
    expect(unitarioAdicionalCentavos(6650)).toBe(7648);
    expect(unitarioAdicionalCentavos(3800)).toBe(4370);
    // Light: 5000 -> 5750, 7000 -> 8050, 4000 -> 4600
    expect(unitarioAdicionalCentavos(5000)).toBe(5750);
    expect(unitarioAdicionalCentavos(7000)).toBe(8050);
    expect(unitarioAdicionalCentavos(4000)).toBe(4600);
    // Enterprise: 4500 -> 5175, 6300 -> 7245, 3600 -> 4140
    expect(unitarioAdicionalCentavos(4500)).toBe(5175);
    expect(unitarioAdicionalCentavos(6300)).toBe(7245);
    expect(unitarioAdicionalCentavos(3600)).toBe(4140);
    // Corporate: 4250 -> 4888 (4887,5 HALF_UP), 5950 -> 6843 (6842,5 HALF_UP), 3400 -> 3910
    expect(unitarioAdicionalCentavos(4250)).toBe(4888);
    expect(unitarioAdicionalCentavos(5950)).toBe(6843);
    expect(unitarioAdicionalCentavos(3400)).toBe(3910);
  });

  it('RN-PLA-01/05/06: resumo financeiro completo do cenário PME (+2 Vendedor, +1 Gestor, 2 Promotor Avulso, 3 Pesquisa) sem mudar o plano', () => {
    const extras = { vendedor: 2, gestor: 1 };
    const avulsos = [
      { adicional: 'promotor' as const, quantidade: 2 },
      { adicional: 'pesquisa' as const, quantidade: 3 },
    ];
    const resumo = resumoFinanceiroAssinatura(PME, avulsos, 'mensal', extras);
    expect(resumo.planoMensalCentavos).toBe(119700); // R$ 1.197,00
    expect(resumo.adicionaisPacoteQtd).toBe(3); // +2 Vendedores + 1 Gestor
    expect(resumo.adicionaisPacoteMensalCentavos).toBe(2 * 5463 + 1 * 7648); // 10926 + 7648 = 18574 (R$ 185,74)
    expect(resumo.modulosAvulsosMensalCentavos).toBe(2 * 8000 + 3 * 1000); // 16000 + 3000 = 19000 (R$ 190,00)
    expect(resumo.totalMensalCentavos).toBe(119700 + 18574 + 19000); // 157274 (R$ 1.572,74)
    expect(valorDaAssinatura(PME, avulsos, 'mensal', extras)).toEqual({
      mensal_centavos: 157274,
      por_ciclo_centavos: 157274,
      ciclo: 'mensal',
    });
    expect(valorDaAssinatura(PME, avulsos, 'anual', extras)).toEqual({
      mensal_centavos: 157274,
      por_ciclo_centavos: 1572740,
      ciclo: 'anual',
    });

    // licencasContratadas e licencasAdicionaisDaFicha fecham o ciclo
    const c = licencasContratadas(PME, avulsos, extras);
    expect(c).toEqual({ vendedor: 22, gestor: 3, bko: 3, promotor: 2, pesquisa: 3, treinamento: 0 });
    expect(
      licencasAdicionaisDaFicha(
        PME,
        ITENS_CONTADOS.map((item) => ({ item, contratadas: c[item] })),
      ),
    ).toEqual({ vendedor: 2, gestor: 1 });

    // RN-PLA-05: 21 vendedores em uso cabe no PME com +2 adicionais (22), mas falha com +0 (20)
    expect(conferirTrocaDePlano(PME, avulsos, { ...zero(), vendedor: 21, gestor: 3 }, extras)).toEqual([]);
    expect(conferirTrocaDePlano(PME, avulsos, { ...zero(), vendedor: 21 }, {})).toEqual([
      { codigo: 'PLANO_ABAIXO_DO_USO', item: 'vendedor', mensagem: 'Vendedores: 21 em uso. Inative 1 antes de trocar.' },
    ]);
  });
});
