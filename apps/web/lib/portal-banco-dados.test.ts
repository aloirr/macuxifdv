/**
 * Testes unitários puros de `/config › Banco de Dados` (ADR 0091):
 * - Menu `PLATAFORMA › Banco de Dados` exclusivo Master, em ordem alfabética (antes de `Comunicados`);
 * - Item ativo e trilha `Plataforma › Banco de Dados` (`/config/banco` e `/config/banco-dados`);
 * - Formatadores pt-BR / Manaus;
 * - Trava pré-ativação `podeAtivarServidor` (só habilita após testar ou copiar bem-sucedido para os mesmos parâmetros).
 */
import { describe, expect, it } from 'vitest';
import {
  bancoTemDadosOuTabelas,
  CAMINHO_BANCO_DADOS,
  CAMINHO_BANCO_DADOS_ALIAS,
  chaveServidorDestino,
  descricaoPrivilegiosPapel,
  descricaoRlsPapel,
  erroExigeSobrescritaBanco,
  formatarBytesBanco,
  formatarDataCurtaManausBanco,
  formatarDataManausBanco,
  formatarDuracaoOperacao,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  montarDestinoDoFormulario,
  montarOpcoesBancos,
  podeAtivarServidor,
  resolverDestinoInicialModal,
  rotuloSituacaoBanco,
  situacaoBancoExcecao,
  vectorConforme,
} from './portal-banco-dados';
import {
  ITEM_MENU_BANCO_DADOS,
  itemAtivoDaPlataforma,
  menuDaSessao,
  trilhaDaPlataforma,
} from './portal-plataforma';

describe('ADR 0091: menu, item ativo e trilha de Banco de Dados', () => {
  it('exibe Banco de Dados em ordem alfabética no grupo Plataforma apenas para o Master', () => {
    const naoMaster = menuDaSessao(true, false).find((g) => g.id === 'plataforma');
    expect(naoMaster?.itens.map((i) => i.rotulo)).toEqual([
      'Assistente IA',
      'Comunicados',
      'Diagnósticos',
      'Empresas',
      'Frases da carga',
    ]);

    const master = menuDaSessao(true, true).find((g) => g.id === 'plataforma');
    expect(master?.itens.map((i) => i.rotulo)).toEqual([
      'Assistente IA',
      'Banco de Dados',
      'Comunicados',
      'Diagnósticos',
      'Empresas',
      'Frases da carga',
      'Perfis',
      'Usuários',
    ]);
    expect(master?.itens[1]).toEqual(ITEM_MENU_BANCO_DADOS);
  });

  it('reconhece /config/banco e /config/banco-dados como ativos e gera a trilha Plataforma › Banco de Dados', () => {
    expect(itemAtivoDaPlataforma(CAMINHO_BANCO_DADOS)).toBe(CAMINHO_BANCO_DADOS_ALIAS);
    expect(itemAtivoDaPlataforma(CAMINHO_BANCO_DADOS_ALIAS)).toBe(CAMINHO_BANCO_DADOS_ALIAS);
    expect(itemAtivoDaPlataforma('/banco')).toBe(CAMINHO_BANCO_DADOS_ALIAS);
    expect(trilhaDaPlataforma(CAMINHO_BANCO_DADOS_ALIAS, CAMINHO_BANCO_DADOS_ALIAS)).toEqual([
      { rotulo: 'Plataforma', href: '/config/empresas' },
      { rotulo: 'Banco de Dados' },
    ]);
  });
});

describe('ADR 0091: formatadores pt-BR/Manaus e conformidade', () => {
  it('formata bytes, datas em Manaus (UTC-4) e durações', () => {
    expect(formatarBytesBanco(0)).toBe('0 B');
    expect(formatarBytesBanco(720 * 1024 * 1024)).toBe('720,0 MB');
    expect(formatarBytesBanco(Math.round(8.9 * 1024 * 1024 * 1024))).toBe('8,9 GB');
    expect(formatarDataManausBanco('2026-12-05T22:02:00.000Z')).toBe('05/12/2026 às 18:02');
    expect(formatarDataCurtaManausBanco('2026-12-05T06:15:00.000Z')).toBe('05/12 às 02:15');
    expect(formatarDuracaoOperacao('2026-12-05T22:00:00Z', '2026-12-05T22:02:18Z')).toBe('2m 18s');
  });

  it('valida versão pgvector >= 0.8 e monta descrições de papéis/RLS do FDV', () => {
    expect(vectorConforme('0.8.0')).toBe(true);
    expect(vectorConforme('1.0.0')).toBe(true);
    expect(vectorConforme('0.7.4')).toBe(false);
    expect(vectorConforme(null)).toBe(false);

    const portal = {
      nome: 'macuxi_portal',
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
    };
    expect(descricaoPrivilegiosPapel(portal)).toBe('Exclusivo plataforma.sa_*');
    expect(descricaoRlsPapel(portal, 74, 0)).toBe('Sem grant em tabelas');
  });
});

describe('RN-BD-08 e RN-BD-09: formulário e trava pré-ativação', () => {
  it('valida formulário de destino sem presets e rejeita localhost/SSRF', () => {
    const ok = montarDestinoDoFormulario({
      ...FORMULARIO_SERVIDOR_INICIAL,
      host: '10.42.0.45',
      admin_usuario: 'macuxi_admin',
      admin_senha: 'SenhaForte#2026',
    });
    expect(ok.ok).toBe(true);

    const ruim = montarDestinoDoFormulario({
      ...FORMULARIO_SERVIDOR_INICIAL,
      host: '127.0.0.1',
      admin_usuario: 'macuxi_admin',
      admin_senha: 'SenhaForte#2026',
    });
    expect(ruim.ok).toBe(false);
  });

  it('habilita Ativar somente quando testar/copiar concluiu com sucesso para o mesmo hash de parâmetros', () => {
    const form = { ...FORMULARIO_SERVIDOR_INICIAL, host: '10.42.0.45', admin_usuario: 'macuxi_admin' };
    const hash = hashCamposDestino(form);
    const outroHash = hashCamposDestino({ ...form, host: '10.42.0.99' });

    expect(
      podeAtivarServidor({ hashAtual: hash, hashValidado: null, operacaoId: null, copiaEmAndamento: false, copiaFalhou: false }),
    ).toBe(false);
    expect(
      podeAtivarServidor({ hashAtual: hash, hashValidado: hash, operacaoId: '11111111-1111-4111-8111-111111111111', copiaEmAndamento: false, copiaFalhou: false }),
    ).toBe(true);
    expect(
      podeAtivarServidor({ hashAtual: outroHash, hashValidado: hash, operacaoId: '11111111-1111-4111-8111-111111111111', copiaEmAndamento: false, copiaFalhou: false }),
    ).toBe(false);
    expect(
      podeAtivarServidor({ hashAtual: hash, hashValidado: hash, operacaoId: '11111111-1111-4111-8111-111111111111', copiaEmAndamento: true, copiaFalhou: false }),
    ).toBe(false);
    expect(
      podeAtivarServidor({ hashAtual: hash, hashValidado: hash, operacaoId: '11111111-1111-4111-8111-111111111111', copiaEmAndamento: false, copiaFalhou: true }),
    ).toBe(false);
  });

  it('trata situação de bancos, sobrescrita automática, chave de servidor e opções únicas nos seletores', () => {
    expect(rotuloSituacaoBanco('preparado')).toBe('Preparado');
    expect(rotuloSituacaoBanco('outro_sistema')).toBe('Outro sistema');
    expect(rotuloSituacaoBanco('com_dados')).toBe('Com dados');
    expect(rotuloSituacaoBanco('incompleto')).toBe('Incompleto');
    expect(rotuloSituacaoBanco('historico_ilegivel')).toBe('Histórico ilegível');
    expect(rotuloSituacaoBanco('vazio')).toBe('Vazio');

    expect(situacaoBancoExcecao('incompleto')).toBe(true);
    expect(situacaoBancoExcecao('historico_ilegivel')).toBe(true);
    expect(situacaoBancoExcecao('preparado')).toBe(false);
    expect(situacaoBancoExcecao('com_dados')).toBe(false);
    expect(situacaoBancoExcecao('outro_sistema')).toBe(false);
    expect(situacaoBancoExcecao('vazio')).toBe(false);

    const bancos = [
      { nome: 'macuxi_fdv', tamanho_bytes: 1000, tabelas_qtd: 68, ultima_migracao: '0127', rls_violacoes: 0, situacao: 'preparado' as const },
      { nome: 'macuxi_vazio', tamanho_bytes: 100, tabelas_qtd: 0, ultima_migracao: null, rls_violacoes: null, situacao: 'vazio' as const },
      { nome: 'macuxi_incompleto', tamanho_bytes: 200, tabelas_qtd: 1, ultima_migracao: '0139', rls_violacoes: 0, situacao: 'incompleto' as const },
      { nome: 'macuxi_ilegivel', tamanho_bytes: 200, tabelas_qtd: 1, ultima_migracao: null, rls_violacoes: null, situacao: 'historico_ilegivel' as const },
    ];
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_fdv', false)).toBe(true);
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_incompleto', false)).toBe(true);
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_ilegivel', false)).toBe(true);
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_vazio', true)).toBe(false);
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_novo', true)).toBe(true);
    expect(bancoTemDadosOuTabelas(bancos, 'macuxi_novo', false)).toBe(false);

    expect(erroExigeSobrescritaBanco('SOBRESCRITA_NAO_CONFIRMADA', null)).toBe(true);
    expect(erroExigeSobrescritaBanco(null, 'Destino já possui tabelas. Confirme sobrescrita.')).toBe(true);
    expect(erroExigeSobrescritaBanco('ERRO_CONEXAO', 'Falha de rede')).toBe(false);

    const k1 = chaveServidorDestino({ host: '10.42.0.45', porta: '5432', admin_usuario: 'macuxi_admin', ca_pem: '' });
    const k2 = chaveServidorDestino({ host: ' 10.42.0.45 ', porta: '5432', admin_usuario: 'macuxi_admin', ca_pem: '' });
    expect(k1).toBe(k2);

    expect(montarOpcoesBancos(['macuxi_fdv', 'macuxi_novo', 'macuxi_fdv'], 'macuxi_fdv')).toEqual([
      'macuxi_fdv',
      'macuxi_novo',
    ]);

    const bancosComErp = [
      { nome: 'macuxierp', tamanho_bytes: 500, tabelas_qtd: 90, ultima_migracao: '0042', rls_violacoes: 0, situacao: 'outro_sistema' as const },
      ...bancos,
    ];
    expect(resolverDestinoInicialModal({ formBanco: 'macuxi_fdv', bancoAtual: 'macuxi', bancosDestino: bancosComErp })).toBe('macuxi_fdv');
    expect(resolverDestinoInicialModal({ formBanco: '  ', bancoAtual: 'macuxi', bancosDestino: bancosComErp })).toBe('macuxi');
    expect(resolverDestinoInicialModal({ formBanco: 'macuxierp', bancoAtual: 'macuxi', bancosDestino: bancosComErp })).toBe('macuxi');
  });
});
