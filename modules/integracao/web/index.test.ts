import { describe, expect, it } from 'vitest';
import * as web from './index';

describe('web/index: API pública enxuta (RD-0964)', () => {
  it('RD-0964: exporta só o que o portal usa (rótulo e tom do lote, lote em andamento, o log da entidade, os detalhes, a chave do cache e o reprocessar, da chamada ao aviso) além do módulo', () => {
    expect(Object.keys(web).sort()).toEqual([
      'AreaIntegracaoEmpresa',
      'BaixarConectorEmpresa',
      'ControlesIntegracaoEmpresa',
      'EmpresaIntegracaoPage',
      'LogDaEntidade',
      'NOME_ARQUIVO_GUIA_CONECTOR',
      'NOME_DA_BASE',
      'PainelCredencialEmpresa',
      'SAUDE_DO_CONECTOR',
      'chaveDoCacheIntegracao',
      'gerarPdfGuiaConector',
      'loteEmAndamento',
      'mensagemDaIntegracao',
      'moduloWeb',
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
