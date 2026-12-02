import type { ComponentType } from 'react';
import { definirModuloShell } from '@macuxi/platform-sdk';
import { manifest } from '../manifest';
import { DeParaPage } from './components/de-para-page';
import { EmpresaIntegracaoPage } from './components/empresa-integracao-page';
import { MonitorPage } from './components/monitor-page';

/**
 * Páginas da Integração no BKO (ADR 0003; T-0051). O shell só monta se o módulo estiver efetivo (licença), o perfil for do módulo
 * (admin, analista) e a ação `monitor.ver` permitir; a API revalida tudo. O rótulo do menu é o de `manifest.apps.web.menus`.
 */
export const moduloWeb = definirModuloShell<ComponentType>({
  manifesto: manifest,
  paginas: [
    { id: 'monitor', caminho: 'integracao', titulo: 'Integração ERP', navegacao: 'Integração ERP', grupo: 'administracao', ordem: 30, acao: 'monitor.ver', componente: MonitorPage },
    { id: 'empresa-integracao', caminho: 'empresa/integracao', titulo: 'Integração', navegacao: 'Integração', grupo: 'empresa', ordem: 30, acao: 'conector.gerenciar', componente: EmpresaIntegracaoPage },
    // T-0173: o de-para sai do monitor e vai para Parâmetros > Integração (grupo 'parametros' do SDK).
    { id: 'de-para', caminho: 'parametros/integracao', titulo: 'Integração', navegacao: 'Integração', grupo: 'parametros', ordem: 32, acao: 'mapeamento.editar', componente: DeParaPage },
  ],
});

/** RD-0961: rótulos e tons dos 5 status do lote (RN-INT-15) e a função estado → status, para o portal e o BKO usarem um só texto. */
export { rotuloDoLote, tomDoLote } from './lib/apresentacao';

/** RN-INT-15: "lote em andamento" é o lote que ainda pode ser cancelado; o portal usa este nome para não repetir a regra. */
export { podeCancelarLote as loteEmAndamento } from '../domain/status-lote';

/**
 * T-0215: "Visualizar log" de um cadastro no portal, com as mesmas peças do monitor do BKO (histórico de lotes, "Ver erros", reprocessar),
 * em estado local (nada na URL, que no portal guarda a aba).
 */
export { LogDaEntidade, type LogDaEntidadeProps } from './components/log-da-entidade';
export { reprocessarLote, type CorpoReprocessarLote } from './lib/reprocessar-lote';
/** RD-3872: o "Reprocessar" do "⋯" do portal, com o mesmo aviso do log (um texto por resultado). */
export { reprocessarEntidadeNoPortal } from './lib/reprocessar-entidade';
export { type ClienteIntegracao, type OpcoesChamadaIntegracao } from './lib/cliente';
export { type LinhaEntidade } from './lib/entidades';
/** Desenho empresa-zerar §6.4: o detalhe por entidade e Conector do portal `config.` (aba Dados) e a chave do cache para atualizar depois de reprocessar ou zerar. */
export { chaveDoCacheIntegracao, useMonitorDetalhes } from './lib/queries';

export { AreaIntegracaoEmpresa, type AreaIntegracaoEmpresaProps } from './components/area-integracao-empresa';
export { PainelCredencialEmpresa, type PainelCredencialEmpresaProps, testIdDaChave, textoDasBases } from './components/painel-credencial-empresa';
export { NOME_DA_BASE, SAUDE_DO_CONECTOR, textoFila } from './lib/apresentacao-conectores';
export {
  AVISO_SEM_COPIA,
  ControlesIntegracaoEmpresa,
  Credencial,
  DialogoBases,
  DialogoConector,
  ListaBases,
  ProvedorControlesIntegracaoEmpresa,
  TabelaConectores,
  TabelaCredenciais,
  acoesDoConector,
  copiavelDaChaveNova,
  corpoDaCredencial,
  corpoDesativar,
  entidadesLivres,
  mensagemSemBases,
  nomeDoAlvo,
  outroRecebePedidos,
  type AcaoConector, type ControlesIntegracaoEmpresaProps, type ModoBases,
} from './components/controles-integracao-empresa';
export { servicoIntegracaoDaEmpresa } from './lib/empresa-integracao';
