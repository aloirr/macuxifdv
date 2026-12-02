import { describe, expect, it } from 'vitest';
import * as web from './index';

describe('web/index: API pública enxuta (RD-0964)', () => {
  it('RD-0964: exporta só o que o portal usa (rótulo e tom do lote, lote em andamento, o log da entidade, os detalhes, a chave do cache e o reprocessar, da chamada ao aviso) além do módulo', () => {
    expect(Object.keys(web).sort()).toEqual([
      'AVISO_SEM_COPIA',
      'AreaIntegracaoEmpresa',
      'ControlesIntegracaoEmpresa',
      'Credencial',
      'DialogoBases',
      'DialogoConector',
      'ListaBases',
      'LogDaEntidade',
      'NOME_DA_BASE',
      'PainelCredencialEmpresa',
      'ProvedorControlesIntegracaoEmpresa',
      'SAUDE_DO_CONECTOR',
      'TabelaConectores',
      'TabelaCredenciais',
      'acoesDoConector',
      'chaveDoCacheIntegracao',
      'copiavelDaChaveNova',
      'corpoDaCredencial',
      'corpoDesativar',
      'entidadesLivres',
      'loteEmAndamento',
      'mensagemSemBases',
      'moduloWeb',
      'nomeDoAlvo',
      'outroRecebePedidos',
      'reprocessarEntidadeNoPortal',
      'reprocessarLote',
      'rotuloDoLote',
      'servicoIntegracaoDaEmpresa',
      'testIdDaChave',
      'textoDasBases',
      'textoFila',
      'tomDoLote',
      'useMonitorDetalhes',
    ]);
  });
});
