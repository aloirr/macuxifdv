import { createElement, Suspense, type ComponentType } from 'react';
import { definirModuloShell } from '@macuxi/platform-sdk';
export { entrarComSenha, mensagemDeErroDeLogin } from '../app/lib/login';
export { validarLogin } from '../contracts';
export { filiaisEmOrdem, type FilialOpcao } from './lib/filial-usuario';
import { manifest } from '../manifest';
import { CarteiraPage } from './components/carteira/carteira-page';
import { Cliente360Page } from './components/cliente360/cliente360-page';
import { CoordenadasPage } from './components/coordenadas/coordenadas-page';
import { ClientesPage } from './components/clientes/clientes-page';
import { PlanoRvPage } from './components/plano-rv/plano-rv-page';
import { ProdutosPage } from './components/produtos/produtos-page';
import { MotivosPage } from './components/motivos/motivos-page';
import { VisitasPage } from './components/visitas/visitas-page';
import { FotosPdvPage } from './components/fotos-pdv/fotos-pdv-page';
import { FiliaisPage } from './components/filiais/filiais-page';
import { AparelhosPage } from './components/aparelhos/aparelhos-page';
import {
  EmpresaLicencasPage,
  type EmpresaLicencasPageProps,
  type PayloadSalvarAssinaturaEmpresa,
} from './components/empresa/empresa-licencas';
import { EmpresaDadosPage, type EmpresaDadosPageProps } from './components/empresa/empresa-dados';
import { UsuariosPage } from './components/usuarios/usuarios-page';
import { PerfisPage } from './components/perfis/perfis-page';
import { MetasPage } from './components/metas/metas-page';
import { IndicadoresPage } from './components/indicadores/indicadores-page';
import { RecadosPage } from './components/recados/recados-page';
import { AlmocoPadraoPanel } from './components/calendario/almoco-padrao-panel';
import { CalendarioPage } from './components/calendario/calendario-page';
import { CurvasAbcParametrosPanel } from './components/farol/curvas-abc-parametros-panel';
import { FarolParametrosPanel } from './components/farol/farol-parametros-panel';
import { FrasesDoDiaPanel } from './components/frases-do-dia/frases-do-dia-panel';
import { CheckoutPendenciaPanel } from './components/metas/checkout-pendencia-panel';
import { InicioBkoPage } from './components/inicio/inicio-bko-page';
import { HorarioCargaPanel } from './components/inicio/horario-carga-panel';
import { InicioParametrosPanel } from './components/metas/inicio-parametros-panel';
import { DescontoPadraoPanel } from './components/produtos/desconto-padrao-panel';
import { MedidasParametrosPanel } from './components/produtos/medidas-parametros-panel';
import { DocumentosExcecoesPanel } from './components/documentos/excecoes-panel';
import { DocumentosPermissoesPanel } from './components/documentos/permissoes-panel';
import { AusenciasPanel } from './components/rastreamento/ausencias-panel';
import { CamposObrigatoriosPanel } from './components/pre-cadastro/campos-obrigatorios-panel';
import { RastreamentoParametrosPanel } from './components/rastreamento/rastreamento-parametros-panel';
import { RoutesPage } from './components/routes/routes-page';
import { AppsMacuxiPage } from './components/apps-macuxi/apps-macuxi-page';

/** Caminho da página Apps Macuxi (T-0218), para o portal apontar para ela sem repetir o texto. */
export { CAMINHO_APPS } from './lib/apps-macuxi';

/** T-0189 (RN-CORE-64): o Início do BKO; o shell o monta em `/`. */
export { InicioBkoPage };

/** Telas canônicas de Empresa (compostas pela casca unificada com slots opcionais de plataforma quando super_admin). */
export {
  EmpresaDadosPage,
  EmpresaLicencasPage,
  type EmpresaDadosPageProps,
  type EmpresaLicencasPageProps,
  type PayloadSalvarAssinaturaEmpresa,
};

/** A página de rotas lê filtros da URL (`useSearchParams`), que no Next exige Suspense. */
const RotasPagina: ComponentType = () => createElement(Suspense, null, createElement(RoutesPage));


/**
 * Páginas do Core no BKO (ADR 0003; desenho T-0001 §5 e §14). Os rótulos de `navegacao` são os de
 * `manifest.apps.web.menus`. O shell só mostra se o módulo estiver efetivo e o perfil puder.
 * "Usuários" (T-0067) é a gestão de usuários: lista para supervisor/gerente/admin (recortada pelo escopo), escrita só do admin.
 */
export const moduloWeb = definirModuloShell<ComponentType>({
  manifesto: manifest,
  // ADR 0058: página única de Parâmetros; o shell dá a caixa e o título de cada painel; cada painel mantém a ação de antes (a API revalida)
  paineisParametros: [
    { id: 'perfis', secao: 'acesso', titulo: 'Perfis de acesso', ordem: 10, acao: 'perfil.gerir', caminhosAntigos: ['perfis'], componente: PerfisPage },
    { id: 'motivos', secao: 'visitas', titulo: 'Motivos de não venda', ordem: 10, acao: 'motivo.editar', caminhosAntigos: ['motivos'], componente: MotivosPage },
    { id: 'fotos-pdv', secao: 'visitas', titulo: 'Fotos do PDV', ordem: 20, acao: 'foto_tipo.editar', caminhosAntigos: ['fotos-pdv'], componente: FotosPdvPage },
    { id: 'farol', secao: 'clientes', titulo: 'Farol', ordem: 10, acao: 'parametro.farol', componente: FarolParametrosPanel },
    { id: 'curvas-abc', secao: 'clientes', titulo: 'Curvas ABC', ordem: 20, acao: 'parametro.curva_abc', componente: CurvasAbcParametrosPanel },
    // v1.0.30 (ADR 0069 §6): uma lista só de campos obrigatórios, do cadastro e do pré-cadastro (RN-CORE-16 e RN-CORE-79)
    { id: 'campos-obrigatorios', secao: 'clientes', titulo: 'Campos obrigatórios', ordem: 25, acao: 'parametro.campos_obrigatorios', componente: CamposObrigatoriosPanel },
    // Seção própria "Documentos" (prancha 05, opção A) pede ADR e `SECOES_PARAMETROS` (packages); até lá, opção B: dentro de Clientes
    { id: 'documentos-permissoes', secao: 'clientes', titulo: 'Quem vê cada tipo de documento', ordem: 30, acao: 'documento.permissoes', componente: DocumentosPermissoesPanel },
    { id: 'documentos-excecoes', secao: 'clientes', titulo: 'Exceções por documento', ordem: 40, acao: 'documento.permissoes', componente: DocumentosExcecoesPanel },
    { id: 'inicio', secao: 'inicio', titulo: 'Dias úteis', ordem: 10, acao: 'parametro.inicio', componente: InicioParametrosPanel },
    { id: 'horario-carga', secao: 'inicio', titulo: 'Horário da carga do ERP', ordem: 15, acao: 'parametro.inicio', componente: HorarioCargaPanel },
    { id: 'frases-do-dia', secao: 'inicio', titulo: 'Frases do dia', ordem: 20, acao: 'frase_dia.editar', componente: FrasesDoDiaPanel },
    { id: 'etapa-pendente', secao: 'visitas', titulo: 'Etapa pendente', ordem: 50, acao: 'parametro.checkout_pendencia', componente: CheckoutPendenciaPanel },
    { id: 'calendario', secao: 'calendario', titulo: 'Feriados', ordem: 10, acao: 'parametro.inicio', componente: CalendarioPage },
    { id: 'almoco', secao: 'calendario', titulo: 'Almoço', ordem: 20, acao: 'parametro.inicio', componente: AlmocoPadraoPanel },
    // T-0156 (ADR 0061; RN-CORE-13): rastreamento no expediente — ligar, expediente e frequência (admin) e ausências (supervisor, gerente, admin)
    { id: 'rastreamento', secao: 'calendario', titulo: 'Rastreamento no expediente', ordem: 30, acao: 'rastreamento.configurar', componente: RastreamentoParametrosPanel },
    { id: 'ausencias', secao: 'calendario', titulo: 'Ausências', ordem: 50, acao: 'ausencia.cadastrar', componente: AusenciasPanel },
    { id: 'desconto', secao: 'produtos', titulo: 'Desconto máximo padrão', ordem: 10, acao: 'produto.parametros', componente: DescontoPadraoPanel },
    { id: 'medidas', secao: 'produtos', titulo: 'Medidas', ordem: 20, acao: 'produto.editar_preco', componente: MedidasParametrosPanel },
  ],
  // Perfis, Módulos, Motivos e Fotos do PDV vivem só nos painéis (ADR 0058); edição de perfil: ?editar_perfil=<codigo>, novo: ?novo=1; Módulos filtra por ?modulos_perfil=
  paginas: [
    { id: 'empresa-dados', caminho: 'empresa/dados', titulo: 'Dados cadastrais', navegacao: 'Dados cadastrais', grupo: 'empresa', apps: ['web'], acao: 'acesso.portal', componente: EmpresaDadosPage },
    { id: 'empresa-licencas', caminho: 'empresa/licencas', titulo: 'Licenças', navegacao: 'Licenças', grupo: 'empresa', apps: ['web'], acao: 'acesso.portal', componente: EmpresaLicencasPage },
    // v1.0.30: abas Farol | Pré-cadastros recusados (`?aba=pre-cadastros`, só com `cliente.pre_cadastro_recusados`)
    { id: 'clientes', caminho: 'clientes', titulo: 'Clientes', navegacao: 'Clientes', grupo: 'cadastros', ordem: 10, acao: 'farol.ver', componente: ClientesPage },
    { id: 'rotas', caminho: 'rotas', titulo: 'Rotas', navegacao: 'Rotas', grupo: 'operacao', ordem: 20, componente: RotasPagina },
    { id: 'visitas', caminho: 'visitas', titulo: 'Visitas', navegacao: 'Visitas', grupo: 'operacao', ordem: 30, componente: VisitasPage },
    { id: 'recados', caminho: 'recados', titulo: 'Recados', navegacao: 'Recados', grupo: 'comunicacao', ordem: 40, acao: 'notificacao.enviar', componente: RecadosPage },
    { id: 'carteira', caminho: 'carteira', titulo: 'Carteira', navegacao: 'Carteira', grupo: 'cadastros', ordem: 5, componente: CarteiraPage },
    // Cliente 360 (T-0017): abre da Carteira (`/cliente?id=…`); sem item de menu
    { id: 'cliente', caminho: 'cliente', titulo: 'Cliente 360', componente: Cliente360Page },
    // T-0218 (RN-CORE-67): download e novidades dos apps; sem item de menu (entra pelo Início, pelo portal e pelo sino)
    { id: 'apps', caminho: 'apps', titulo: 'Apps Macuxi', componente: AppsMacuxiPage },
    { id: 'coordenadas-sugeridas', caminho: 'coordenadas-sugeridas', titulo: 'Coordenadas sugeridas', navegacao: 'Coordenadas sugeridas', grupo: 'cadastros', ordem: 6, acao: 'cliente.aprovar_coordenada', componente: CoordenadasPage },
    { id: 'produtos', caminho: 'produtos', titulo: 'Preço e custo dos produtos', navegacao: 'Preço e custo', grupo: 'produtos', ordem: 8, acao: 'produto.editar_preco', componente: ProdutosPage },
    { id: 'filiais', caminho: 'filiais', titulo: 'Filiais', navegacao: 'Filiais', grupo: 'cadastros', ordem: 9, acao: 'filial.ver', componente: FiliaisPage },
    { id: 'metas', caminho: 'metas', titulo: 'Metas e RV', navegacao: 'Metas', grupo: 'analise', ordem: 10, componente: MetasPage },
    { id: 'indicadores', caminho: 'indicadores', titulo: 'Indicadores', navegacao: 'Indicadores', grupo: 'analise', ordem: 20, componente: IndicadoresPage },
    { id: 'plano-rv', caminho: 'plano-rv', titulo: 'Plano de RV', navegacao: 'Plano de RV', grupo: 'comercial', ordem: 10, acao: 'plano_rv.ver', componente: PlanoRvPage },
    {
      id: 'usuarios',
      caminho: 'usuarios',
      titulo: 'Usuários',
      navegacao: 'Usuários',
      grupo: 'acesso',
      ordem: 17,
      acao: 'usuario.ver',
      componente: UsuariosPage,
    },
    {
      id: 'aparelhos',
      caminho: 'aparelhos',
      titulo: 'Aparelhos',
      navegacao: 'Aparelhos',
      grupo: 'acesso',
      ordem: 20,
      acao: 'dispositivo.bloquear',
      componente: AparelhosPage,
    },
  ],
});
