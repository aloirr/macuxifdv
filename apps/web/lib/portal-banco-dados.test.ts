/**
 * Testes unitários puros de `/config › Banco de Dados` (ADR 0091):
 * - Menu `PLATAFORMA › Banco de Dados` exclusivo Master, em ordem alfabética (antes de `Comunicados`);
 * - Item ativo e trilha `Plataforma › Banco de Dados` (`/config/banco` e `/config/banco-dados`);
 * - Formatadores pt-BR / Manaus, versão curta do PG (sem sufixo de pacote SO), identificador de migração sem `.sql`,
 *   pools de conexão, extração type-safe de `admin_usuario`, certificado atual e progresso de banco limpo;
 * - Trava pré-ativação `podeAtivarServidor` (só habilita após testar/copiar/criar banco limpo para os mesmos parâmetros).
 */
import { describe, expect, it } from 'vitest';
import type { StatusBancoResposta } from '@macuxi/platform-sdk';
import {
  CAMINHO_BANCO_DADOS,
  CAMINHO_BANCO_DADOS_ALIAS,
  descricaoCertificadoAtual,
  descricaoPrivilegiosPapel,
  descricaoRlsPapel,
  erroExigeSobrescritaBanco,
  extrairAdminUsuarioAtual,
  extrairPoolsConexao,
  formatarBytesBanco,
  formatarDataCurtaManausBanco,
  formatarDataManausBanco,
  formatarDuracaoOperacao,
  formatarIdentificadorMigracao,
  formatarVersaoPgCurta,
  FORMULARIO_SERVIDOR_INICIAL,
  hashCamposDestino,
  montarDestinoDoFormulario,
  montarProgressoBancoLimpoConcluido,
  OPCOES_MODO_COPIA,
  podeAtivarServidor,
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

describe('ADR 0091: formatadores pt-BR/Manaus, PG curto, migração sem .sql e conformidade', () => {
  it('formata bytes, datas em Manaus (UTC-4) e durações', () => {
    expect(formatarBytesBanco(0)).toBe('0 B');
    expect(formatarBytesBanco(720 * 1024 * 1024)).toBe('720,0 MB');
    expect(formatarBytesBanco(Math.round(8.9 * 1024 * 1024 * 1024))).toBe('8,9 GB');
    expect(formatarDataManausBanco('2026-12-05T22:02:00.000Z')).toBe('05/12/2026 às 18:02');
    expect(formatarDataCurtaManausBanco('2026-12-05T06:15:00.000Z')).toBe('05/12 às 02:15');
    expect(formatarDuracaoOperacao('2026-12-05T22:00:00Z', '2026-12-05T22:02:18Z')).toBe('2m 18s');
  });

  it('corta sufixos de pacote SO da string versao_pg e remove extensão .sql da última migração', () => {
    expect(formatarVersaoPgCurta('16.14 (Ubuntu 16.14-1.pgdg22.04+1)')).toBe('16.14');
    expect(formatarVersaoPgCurta('PostgreSQL 16.4 (Debian 16.4-1.pgdg120+1) on x86_64')).toBe('16.4');
    expect(formatarVersaoPgCurta('16.6 (Ubuntu)')).toBe('16.6');
    expect(formatarVersaoPgCurta('16.4')).toBe('16.4');
    expect(formatarVersaoPgCurta(null)).toBe('—');
    expect(formatarVersaoPgCurta('   ')).toBe('—');

    expect(formatarIdentificadorMigracao('0127_ibge_enderecos.sql')).toBe('0127_ibge_enderecos');
    expect(formatarIdentificadorMigracao('0127_ibge_enderecos.SQL')).toBe('0127_ibge_enderecos');
    expect(formatarIdentificadorMigracao('0127_ibge_enderecos')).toBe('0127_ibge_enderecos');
    expect(formatarIdentificadorMigracao(null)).toBe('—');
    expect(formatarIdentificadorMigracao('   ')).toBe('—');
  });

  it('extrai pools de conexão, admin_usuario opcional de forma type-safe e descrição de certificado', () => {
    const statusBase = {
      servidor: {
        host: '10.42.0.18',
        porta: 5432,
        banco: 'macuxi',
        versao_pg: '16.14 (Ubuntu 16.14-1.pgdg22.04+1)',
        tls_ativo: true,
        tls_modo: 'verify-full' as const,
        tls_versao: 'TLSv1.3',
        vector_versao: '0.8.0',
      },
      recursos: {
        uso_bytes: 100,
        volume_gib: 20,
        uso_pct: 5,
        conexoes_ativas: 2,
        conexoes_totais: 10,
        conexoes_max: 100,
      },
    } as StatusBancoResposta;

    expect(extrairPoolsConexao(statusBase)).toEqual({ poolApp: 10, poolWorker: 2 });
    expect(
      extrairPoolsConexao({
        ...statusBase,
        pool_app: 16,
        pool_worker: 4,
      } as StatusBancoResposta),
    ).toEqual({ poolApp: 16, poolWorker: 4 });

    expect(extrairAdminUsuarioAtual(statusBase.servidor)).toBe('Configurado na VM');
    expect(
      extrairAdminUsuarioAtual({
        ...statusBase.servidor,
        admin_usuario: '  macuxiadmin  ',
      } as StatusBancoResposta['servidor']),
    ).toBe('macuxiadmin');

    expect(descricaoCertificadoAtual('verify-full', true)).toBe('Certificado CA configurado (verify-full)');
    expect(descricaoCertificadoAtual('require', true)).toBe('TLS ativo (padrão do servidor)');
    expect(descricaoCertificadoAtual('no-verify', true)).toBe('TLS ativo (padrão do servidor)');
    expect(descricaoCertificadoAtual('require', false)).toBe('TLS inativo');
  });

  it('monta progresso concluído em 4 etapas para Criar banco limpo sem extensão .sql', () => {
    const prog = montarProgressoBancoLimpoConcluido(
      '11111111-1111-4111-8111-111111111111',
      {
        ok: true,
        operacao_id: '11111111-1111-4111-8111-111111111111',
        preparo_ok: true,
        resumo: {
          banco_criado: true,
          ultima_migracao: '0127_ibge_enderecos.sql',
          papeis_ok: true,
          rls_violacoes: 0,
          vector_versao: '0.8.0',
          modo_preparo: 'superadmin',
          tabelas_copiadas: 0,
          duracao_ms: 4200,
        },
      },
      '2026-12-07T18:00:00.000Z',
      '2026-12-07T18:00:04.000Z',
    );
    expect(prog.status).toBe('concluida');
    expect(prog.progresso_pct).toBe(100);
    expect(prog.pronto_para_ativar).toBe(true);
    expect(prog.etapas).toHaveLength(4);
    expect(prog.etapas[3]?.detalhe).toBe('Migração 0127_ibge_enderecos · RLS ok');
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

describe('RN-BD-08 e RN-BD-09: formulário, modo da cópia e trava pré-ativação', () => {
  it('define valores padrão limpos (porta 5432, banco macuxi, volume 20 GiB) e opções oficiais de modo da cópia', () => {
    expect(FORMULARIO_SERVIDOR_INICIAL).toEqual({
      host: '',
      porta: '5432',
      banco: 'macuxi',
      volume_gib: '20',
      admin_usuario: '',
      admin_senha: '',
      ca_pem: '',
    });
    expect(OPCOES_MODO_COPIA).toEqual([
      { valor: 'completo', rotulo: 'Copiar banco completo (dados, estrutura e papéis)' },
      { valor: 'limpo', rotulo: 'Criar banco limpo (apenas estrutura e Superadmin)' },
    ]);
  });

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

  it('detecta erro de sobrescrita pelo código oficial ou mensagem do dbctl', () => {
    expect(erroExigeSobrescritaBanco('SOBRESCRITA_NAO_CONFIRMADA', null)).toBe(true);
    expect(erroExigeSobrescritaBanco(null, 'Destino já possui tabelas. Confirme sobrescrita.')).toBe(true);
    expect(erroExigeSobrescritaBanco('ERRO_CONEXAO', 'Falha de rede')).toBe(false);
  });
});
