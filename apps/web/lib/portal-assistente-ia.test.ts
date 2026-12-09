/**
 * Testes unitários puros de `/config › Assistente IA` (ADR 0090, RF-IA-01..05, RN-IA-01..05, RN-IA-12):
 * - Menu `PLATAFORMA › Assistente IA` em ordem alfabética (`Assistente IA`, `Banco de Dados`, `Comunicados`, `Diagnósticos`, `Empresas`, `Frases da carga`, `Perfis`);
 * - Item ativo e trilha `Plataforma › Assistente IA` (`/config/ia` e `/ia`);
 * - Lista oficial Claude (`claude-haiku-5-5`, `claude-sonnet-5-5`);
 * - Formatadores pt-BR / Manaus e cálculos de teto/percentual;
 * - Coluna Situação unificada sem badge verde (selo só na exceção);
 * - Validação de formulários de provedor e travas financeiras.
 */
import { describe, expect, it } from 'vitest';

import {
  calcularPercentualTetoGlobal,
  calcularTetoBrlCents,
  CAMINHO_ASSISTENTE_IA,
  formatarBrlCents,
  formatarDataManausIa,
  formatarMicroUsd,
  formatarPercentualIa,
  formatarSituacaoEmpresaIa,
  formatarSituacaoUsuarioIa,
  formatarTokensCompactos,
  formatarUsdCents,
  formularioDasTravas,
  formularioDoProvedor,
  montarPayloadSalvarProvedor,
  montarPayloadSalvarTravas,
  obterCatalogoProvedor,
  OPCOES_PERIODO_IA,
  resumoUltimoTesteProvedor,
} from './portal-assistente-ia';
import {
  ITEM_MENU_ASSISTENTE_IA,
  itemAtivoDaPlataforma,
  menuDaSessao,
  trilhaDaPlataforma,
} from './portal-plataforma';

describe('ADR 0090: menu PLATAFORMA › Assistente IA, ordem alfabética e trilha', () => {
  it('exibe Assistente IA em ordem alfabética para time Macuxi e Master (junto com Banco de Dados e Perfis)', () => {
    const naoMaster = menuDaSessao(true, false).find((g) => g.id === 'plataforma');
    expect(naoMaster?.itens.map((i) => i.rotulo)).toEqual([
      'Assistente IA',
      'Comunicados',
      'Contas',
      'Diagnósticos',
      'Empresas',
      'Frases da carga',
    ]);

    const master = menuDaSessao(true, true).find((g) => g.id === 'plataforma');
    expect(master?.itens.map((i) => i.rotulo)).toEqual([
      'Assistente IA',
      'Banco de Dados',
      'Comunicados',
      'Contas',
      'Diagnósticos',
      'E-mail (SMTP)',
      'Empresas',
      'Frases da carga',
      'Perfis',
      'Usuários',
    ]);
    expect(master?.itens[0]).toEqual(ITEM_MENU_ASSISTENTE_IA);
  });

  it('reconhece /config/ia e /ia como ativos e gera a trilha Plataforma › Assistente IA', () => {
    expect(itemAtivoDaPlataforma(CAMINHO_ASSISTENTE_IA)).toBe(CAMINHO_ASSISTENTE_IA);
    expect(itemAtivoDaPlataforma('/ia')).toBe(CAMINHO_ASSISTENTE_IA);
    expect(trilhaDaPlataforma(CAMINHO_ASSISTENTE_IA, CAMINHO_ASSISTENTE_IA)).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Assistente IA' },
    ]);
  });
});

describe('RN-IA-01 e RN-IA-12: provedores oficiais, períodos autorizados e formatadores', () => {
  it('lista Claude com claude-haiku-5-5 e claude-sonnet-5-5 e expõe apenas os 4 períodos autorizados', () => {
    const claude = obterCatalogoProvedor('claude');
    expect(claude.modelosOficiais).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
    expect(OPCOES_PERIODO_IA.map((o) => o.rotulo)).toEqual(['Hoje', '7 dias', 'Mês atual', 'Mês anterior']);
  });

  it('formata moedas US$/R$, tokens, percentuais e data em Manaus (UTC-4)', () => {
    expect(formatarUsdCents(21840)).toBe('US$ 218,40');
    expect(formatarMicroUsd(218_400_000)).toBe('US$ 218,40');
    expect(formatarBrlCents(290000)).toBe('R$ 2.900,00');
    expect(calcularTetoBrlCents(50000, 5800)).toBe(290000);
    expect(calcularPercentualTetoGlobal(218_400_000, 50000)).toBe(43.7);
    expect(formatarPercentualIa(43.7)).toBe('43,7%');
    expect(formatarTokensCompactos(1_420_000)).toBe('1,42 M');
    expect(formatarTokensCompactos(48_200)).toBe('48 mil');
    expect(formatarTokensCompactos(850)).toBe('850');
    expect(formatarDataManausIa('2026-12-05T22:02:00.000Z')).toBe('05/12/2026 às 18:02');
  });

  it('resume o último teste de provedor de forma objetiva', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      provedor: 'claude' as const,
      ativo: true,
      modelo_padrao: 'claude-haiku-5-5',
      modelo_complexo: 'claude-sonnet-5-5',
      modelo_customizado_id: null,
      chave_configurada: true,
      chave_prefixo: 'sk-ant-a...',
      ultimo_teste_em: null,
      ultimo_teste_ok: null,
      ultimo_teste_latencia_ms: null,
    };
    expect(resumoUltimoTesteProvedor(base)).toEqual({ texto: 'Não testado', falha: false });
    expect(
      resumoUltimoTesteProvedor({ ...base, ultimo_teste_em: '2026-12-05T22:00:00Z', ultimo_teste_ok: true, ultimo_teste_latencia_ms: 420 }),
    ).toEqual({ texto: 'OK · 420 ms', falha: false });
    expect(
      resumoUltimoTesteProvedor({ ...base, ultimo_teste_em: '2026-12-05T22:00:00Z', ultimo_teste_ok: false, ultimo_teste_latencia_ms: 910 }),
    ).toEqual({ texto: 'Falha · 910 ms', falha: true });
  });
});

describe('Parecer de enxugamento: coluna Situação unificada (selo só na exceção, zero badge verde)', () => {
  it('retorna texto limpo (tom = null) para Ativa/Normal e selo apenas para exceções', () => {
    expect(formatarSituacaoEmpresaIa({ habilitado: true, pausada: false, excecao: null })).toEqual({
      rotulo: 'Ativa',
      tom: null,
    });
    expect(formatarSituacaoEmpresaIa({ habilitado: true, pausada: false, excecao: 'alerta_80' }, 85)).toEqual({
      rotulo: 'Alerta 85%',
      tom: 'warning',
    });
    expect(formatarSituacaoEmpresaIa({ habilitado: true, pausada: false, excecao: 'cota_atingida' })).toEqual({
      rotulo: 'Cota atingida',
      tom: 'danger',
    });
    expect(formatarSituacaoEmpresaIa({ habilitado: false, pausada: false, excecao: 'desligada' })).toEqual({
      rotulo: 'Desligada',
      tom: 'neutral',
    });

    expect(formatarSituacaoUsuarioIa({ excecao: null })).toEqual({ rotulo: 'Normal', tom: null });
    expect(formatarSituacaoUsuarioIa({ excecao: 'alerta_80' }, 80)).toEqual({ rotulo: 'Alerta 80%', tom: 'warning' });
    expect(formatarSituacaoUsuarioIa({ excecao: 'cota_atingida' })).toEqual({ rotulo: 'Cota atingida', tom: 'danger' });
    expect(formatarSituacaoUsuarioIa({ excecao: 'bloqueado' })).toEqual({ rotulo: 'Bloqueado', tom: 'danger' });
  });
});

describe('RN-IA-02 e RN-IA-04: montagem de payloads de provedor e travas', () => {
  it('omite chave_api quando vazia na edição de modelos e inclui quando preenchida', () => {
    const formSemChave = formularioDoProvedor(undefined, 'claude');
    const r1 = montarPayloadSalvarProvedor(formSemChave);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.dados.chave_api).toBeUndefined();
      expect(r1.dados.modelo_padrao).toBe('claude-haiku-5-5');
      expect(r1.dados.modelo_complexo).toBe('claude-sonnet-5-5');
    }

    const r2 = montarPayloadSalvarProvedor({
      ...formSemChave,
      definir_como_ativo: true,
      modelo_customizado_id: 'claude-sonnet-5-5-20261101',
      chave_api: 'sk-ant-api03-teste-1234567890',
    });
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.dados.chave_api).toBe('sk-ant-api03-teste-1234567890');
      expect(r2.dados.modelo_customizado_id).toBe('claude-sonnet-5-5-20261101');
      expect(r2.dados.definir_como_ativo).toBe(true);
    }
  });

  it('converte travas financeiras em formato pt-BR e rejeita valores fora dos limites', () => {
    const form = formularioDasTravas({
      teto_mensal_usd_cents: 50000,
      cambio_usd_brl_milesimos: 5800,
      alerta_percentual: 80,
      pausar_automaticamente_100: true,
      cota_mensal_usuario_padrao: 300,
    });
    const ok = montarPayloadSalvarTravas(form);
    expect(ok).toEqual({
      ok: true,
      dados: {
        teto_mensal_usd_cents: 50000,
        cambio_usd_brl_milesimos: 5800,
        alerta_percentual: 80,
        pausar_automaticamente_100: true,
        cota_mensal_usuario_padrao: 300,
      },
    });

    const ruim = montarPayloadSalvarTravas({ ...form, alerta_percentual: '120' });
    expect(ruim.ok).toBe(false);
  });
});
