/**
 * Portal Plataforma (T-0214; desenho docs/desenho/T-0214.md §8.2 e §8.3, P5; spec docs/design/T-0214/README.md §1, §3 e §7):
 * o `/config` fica só para o time Macuxi, com o menu lateral do BKO (grupos Empresa e Plataforma) e o seletor de empresa.
 * - Admin do cliente em qualquer `/config/**`: o portal encerra a sessão do portal e leva ao BKO no destino equivalente
 *   (`destinoDoClienteNoBko`), mas só quando a página de destino existe no registro de páginas do BKO (`clienteVaiAoBko`); sem
 *   sessão do BKO, o BKO pede o login e volta (`/login?next=`). Enquanto a página não existe (as do modulo-core e do
 *   modulo-integracao), ele fica no grupo Empresa do portal, só na empresa da sessão (`menuDaSessao`, `empresaDaTela`).
 * - Empresa escolhida no seletor: no `sessionStorage` (`CHAVE_EMPRESA_ATUAL`), e no endereço (`?empresa=<id>`) quando a tela
 *   vem de um link ("Abrir" na lista de Empresas e a ficha antiga `/config/empresas/<id>`).
 * Tudo puro (o armazenamento recebe o `Storage` por parâmetro), para teste.
 */
import { CAMINHO_ASSISTENTE_IA } from './portal-assistente-ia';
import { CAMINHO_BANCO_DADOS, CAMINHO_BANCO_DADOS_ALIAS } from './portal-banco-dados';
import { CAMINHO_COMUNICADOS } from './portal-comunicados';
import { CAMINHO_CONTAS, CAMINHO_CONTAS_ALIAS } from './portal-contas';
import { CAMINHO_DIAGNOSTICOS } from './portal-diagnosticos';
import { CAMINHO_FRASES_CARGA } from './portal-frases-carga';
import { CAMINHO_PERFIS } from './portal-perfis';
import { CAMINHO_EMAIL, CAMINHO_SMTP } from './portal-smtp';
import { CAMINHO_USUARIOS } from './portal-usuarios';
import { ehCaminhoDoPortal, ENTRADA_DO_PORTAL, noPortal, ROTA_DO_PORTAL, tipoDoHost } from './portal';
import { CAMINHO_EMPRESAS, CAMINHO_INICIO, destinoDaSessao, ehTimeMacuxi, type SessaoPortal } from './portal-sessao';

// ---------------------------------------------------------------------------------------------------------------- rotas

/** Empresa › Dados cadastrais, Licenças e Integração no BKO do cliente (desenho §8.2). */
export const BKO_EMPRESA_DADOS = '/empresa/dados';
export const BKO_EMPRESA_LICENCAS = '/empresa/licencas';
export const BKO_EMPRESA_INTEGRACAO = '/empresa/integracao';

/** As mesmas três no portal Plataforma, da empresa do seletor. */
export const CAMINHO_EMPRESA_DADOS = noPortal(BKO_EMPRESA_DADOS);
export const CAMINHO_EMPRESA_LICENCAS = noPortal(BKO_EMPRESA_LICENCAS);
export const CAMINHO_EMPRESA_INTEGRACAO = noPortal(BKO_EMPRESA_INTEGRACAO);

/** Caminho sem o `/config` (o host `config.` antigo mostra `/x`; o `fdv.`, `/config/x`). */
function semPrefixo(caminho: string): string {
  const c = caminho || '/';
  if (!ehCaminhoDoPortal(c)) return c;
  return c.slice(ROTA_DO_PORTAL.length) || '/';
}

/**
 * Destino no BKO do admin do cliente que abriu um endereço do `/config` (desenho §8.3; spec §3, tabela do portal), pelo caminho
 * e pelo `#`: `#integracao` e `#dados` (a aba Dados era o monitor) → Empresa › Integração; Licenças e Integração do portal novo
 * → as mesmas do BKO; o resto (raiz, entrada, escolha da empresa, `#empresa`, lista e caminho desconhecido) → Dados cadastrais.
 * `retorno`: a página de onde a guarda mandou para a entrada (`caminhoDeRetornoSeguro`); vale quando o caminho é a entrada, a
 * raiz ou o próprio retorno (a entrada já navegou para ele, e o `#` ainda não chegou ao endereço).
 */
export function destinoDoClienteNoBko(caminho: string, hash = '', retorno: string | null = null): string {
  let c = semPrefixo(caminho);
  let h = hash;
  if (retorno) {
    const i = retorno.indexOf('#');
    const doRetorno = semPrefixo(i < 0 ? retorno : retorno.slice(0, i));
    if (c === ENTRADA_DO_PORTAL || c === '/entrar' || c === '/' || c === doRetorno) {
      c = doRetorno;
      h = i < 0 ? '' : retorno.slice(i);
    }
  }
  const aba = h.replace(/^#/, '');
  if (c === BKO_EMPRESA_INTEGRACAO || c.startsWith(`${BKO_EMPRESA_INTEGRACAO}/`))
    return BKO_EMPRESA_INTEGRACAO;
  if (c === BKO_EMPRESA_LICENCAS || c.startsWith(`${BKO_EMPRESA_LICENCAS}/`)) return BKO_EMPRESA_LICENCAS;
  if (/^\/empresas\/[^/]+$/.test(c) && (aba === 'integracao' || aba === 'dados'))
    return BKO_EMPRESA_INTEGRACAO;
  return BKO_EMPRESA_DADOS;
}

/**
 * Destino no BKO do admin do cliente (`destinoDoClienteNoBko`) só se a página existe no registro de páginas do BKO (`existe`
 * recebe o caminho sem a barra, como `empresa/dados`); senão `null`, e ele fica no portal. Quando as páginas entrarem no
 * registro, o admin do cliente passa a ir ao BKO sozinho.
 */
export function clienteVaiAoBko(
  caminho: string,
  hash: string,
  retorno: string | null,
  existe: (pagina: string) => boolean,
): string | null {
  const destino = destinoDoClienteNoBko(caminho, hash, retorno);
  return existe(destino.slice(1)) ? destino : null;
}

/**
 * A página existe no registro de páginas do BKO? Sem sessão: olha as páginas declaradas pelos módulos (`modules/<m>/web`,
 * `moduloWeb.paginas`) que valem para o web; licença e perfil o BKO confere quando o admin do cliente chega lá.
 */
export function paginaNoRegistro(
  modulos: readonly { paginas?: readonly { caminho: string; apps?: readonly string[] }[] }[],
): (pagina: string) => boolean {
  const caminhos = new Set(
    modulos.flatMap((m) => (m.paginas ?? []).filter((p) => !p.apps || p.apps.includes('web')).map((p) => p.caminho)),
  );
  return (pagina) => caminhos.has(pagina);
}

/**
 * Endereço do BKO para o navegador. No host `config.` antigo, `/x` é reescrito para o portal: o BKO fica no `fdv.` do mesmo
 * domínio (mesmo protocolo e porta). Nos outros hosts, o caminho basta (o BKO e o portal são a mesma origem, ADR 0071).
 */
export function enderecoDoBko(
  destino: string,
  local: { protocol: string; hostname: string; port?: string },
): string {
  const host = local.hostname.toLowerCase();
  if (tipoDoHost(host) !== 'portal') return destino;
  const porta = local.port ? `:${local.port}` : '';
  return `${local.protocol}//fdv.${host.slice('config.'.length)}${porta}${destino}`;
}

/**
 * Ficha antiga `/config/empresas/<id>` (time Macuxi): a rota canônica equivalente no BKO unificado, já com a empresa no endereço.
 * `#integracao` e `#dados` → `/empresa/integracao`; `#empresa`, sem `#` e o resto → `/empresa/dados`.
 */
export function destinoDaFichaAntiga(id: string, hash = ''): string {
  const aba = hash.replace(/^#/, '');
  const base = aba === 'integracao' || aba === 'dados' ? BKO_EMPRESA_INTEGRACAO : BKO_EMPRESA_DADOS;
  return comEmpresa(base, id);
}

/** Caminho com a empresa no endereço (`?empresa=<id>`). */
export const comEmpresa = (caminho: string, id: string): string =>
  `${caminho}?empresa=${encodeURIComponent(id)}`;

// ---------------------------------------------------------------------------------------------------------------- menu

export interface ItemMenuPlataforma {
  href: string;
  rotulo: string;
  testId: string;
}
export interface GrupoMenuPlataforma {
  id: 'empresa' | 'plataforma';
  titulo: string;
  itens: readonly ItemMenuPlataforma[];
}

/** Item Início unificado (`/bko`, em paridade com BKO e Macuxi ERP). */
export const ITEM_MENU_INICIO: ItemMenuPlataforma = {
  href: CAMINHO_INICIO,
  rotulo: 'Início',
  testId: 'portal.menu.inicio',
};

/** Item Assistente IA da plataforma (ADR 0090): primeiro item alfabético do grupo Plataforma. */
export const ITEM_MENU_ASSISTENTE_IA: ItemMenuPlataforma = {
  href: CAMINHO_ASSISTENTE_IA,
  rotulo: 'Assistente IA',
  testId: 'portal.menu.assistente-ia',
};

/** Menu do portal em ordem alfabética (T-0234 + unificação de casca): Empresa aponta sempre para `/empresa/*` e Plataforma para `/config/*`. */
export const MENU_PLATAFORMA: readonly GrupoMenuPlataforma[] = [
  {
    id: 'empresa',
    titulo: 'Empresa',
    itens: [
      { href: BKO_EMPRESA_DADOS, rotulo: 'Dados cadastrais', testId: 'portal.menu.empresa-dados' },
      { href: BKO_EMPRESA_INTEGRACAO, rotulo: 'Integração', testId: 'portal.menu.empresa-integracao' },
      { href: BKO_EMPRESA_LICENCAS, rotulo: 'Licenças', testId: 'portal.menu.empresa-licencas' },
    ],
  },
  {
    id: 'plataforma',
    titulo: 'Plataforma',
    itens: [
      ITEM_MENU_ASSISTENTE_IA,
      { href: CAMINHO_COMUNICADOS, rotulo: 'Comunicados', testId: 'portal.menu.comunicados' },
      { href: CAMINHO_CONTAS_ALIAS, rotulo: 'Contas', testId: 'portal.menu.contas' },
      { href: CAMINHO_DIAGNOSTICOS, rotulo: 'Diagnósticos', testId: 'portal.menu.diagnosticos' },
      { href: CAMINHO_EMPRESAS, rotulo: 'Empresas', testId: 'portal.menu.empresas' },
      { href: CAMINHO_FRASES_CARGA, rotulo: 'Frases da carga', testId: 'portal.menu.frases-carga' },
    ],
  },
];

/** Item Banco de Dados da plataforma (ADR 0091): visível apenas para o Master (`perfil_plataforma === 'superadmin'`). */
export const ITEM_MENU_BANCO_DADOS: ItemMenuPlataforma = {
  href: CAMINHO_BANCO_DADOS_ALIAS,
  rotulo: 'Banco de Dados',
  testId: 'portal.menu.banco-dados',
};

/** Item unificado E-mail da plataforma (T-0254, Paridade 1:1 com ERP): visível apenas para o Master (`perfil_plataforma === 'superadmin'`). */
export const ITEM_MENU_EMAIL: ItemMenuPlataforma = {
  href: CAMINHO_EMAIL,
  rotulo: 'E-mail',
  testId: 'portal.menu.email',
};
/** Alias legado mantido para compatibilidade de testes/imports (aponta para o item único E-mail). */
export const ITEM_MENU_SMTP: ItemMenuPlataforma = ITEM_MENU_EMAIL;

/** Item Perfis da plataforma (P1): visível apenas para o Master (`perfil_plataforma === 'superadmin'`). */
export const ITEM_MENU_PERFIS_PLATAFORMA: ItemMenuPlataforma = {
  href: CAMINHO_PERFIS,
  rotulo: 'Perfis',
  testId: 'portal.menu.perfis',
};

/** Item Usuários da plataforma (T-0161): visível para Master e perfis com `usuarios_plataforma.ver`. */
export const ITEM_MENU_USUARIOS_PLATAFORMA: ItemMenuPlataforma = {
  href: CAMINHO_USUARIOS,
  rotulo: 'Usuários',
  testId: 'portal.menu.usuarios',
};

/** Menu da sessão: o time Macuxi vê os dois grupos (e Banco de Dados + E-mail + Perfis só quando Master; Usuários quando Master ou autorizado, em ordem alfabética); o admin do cliente vê só Empresa. */
export const menuDaSessao = (
  timeMacuxi: boolean,
  ehMaster = false,
  podeVerUsuarios = false,
): readonly GrupoMenuPlataforma[] => {
  if (!timeMacuxi) return MENU_PLATAFORMA.filter((g) => g.id === 'empresa');
  const extras: ItemMenuPlataforma[] = [];
  if (ehMaster) {
    extras.push(ITEM_MENU_BANCO_DADOS, ITEM_MENU_EMAIL, ITEM_MENU_PERFIS_PLATAFORMA, ITEM_MENU_USUARIOS_PLATAFORMA);
  } else if (podeVerUsuarios) {
    extras.push(ITEM_MENU_USUARIOS_PLATAFORMA);
  }
  if (extras.length === 0) return MENU_PLATAFORMA;
  return MENU_PLATAFORMA.map((g) =>
    g.id === 'plataforma'
      ? {
          ...g,
          itens: [...g.itens, ...extras].sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR')),
        }
      : g,
  );
};

/** Item ativo pelo caminho (`/bko`, `/empresa/*`, `/config/*`, `/plataforma/contas` ou o `/x` do host `config.`); a lista e a Nova empresa ficam em Empresas. */
export function itemAtivoDaPlataforma(caminho: string | null): string | null {
  const bruto = caminho || '/';
  if (bruto === CAMINHO_INICIO || bruto === noPortal('/inicio') || bruto === '/inicio') return CAMINHO_INICIO;
  if (
    bruto === CAMINHO_CONTAS ||
    bruto.startsWith(`${CAMINHO_CONTAS}/`) ||
    bruto === CAMINHO_CONTAS_ALIAS ||
    bruto.startsWith(`${CAMINHO_CONTAS_ALIAS}/`)
  ) {
    return CAMINHO_CONTAS_ALIAS;
  }
  const sem = semPrefixo(bruto);
  for (const rotaEmpresa of [BKO_EMPRESA_DADOS, BKO_EMPRESA_INTEGRACAO, BKO_EMPRESA_LICENCAS]) {
    if (sem === rotaEmpresa || sem.startsWith(`${rotaEmpresa}/`)) return rotaEmpresa;
  }
  const c = ehCaminhoDoPortal(bruto) ? bruto : noPortal(bruto);
  if (
    c === CAMINHO_BANCO_DADOS ||
    c.startsWith(`${CAMINHO_BANCO_DADOS}/`) ||
    c === CAMINHO_BANCO_DADOS_ALIAS ||
    c.startsWith(`${CAMINHO_BANCO_DADOS_ALIAS}/`)
  ) {
    return CAMINHO_BANCO_DADOS_ALIAS;
  }
  if (c === CAMINHO_EMAIL || c.startsWith(`${CAMINHO_EMAIL}/`) || c === CAMINHO_SMTP || c.startsWith(`${CAMINHO_SMTP}/`)) {
    return CAMINHO_EMAIL;
  }
  if (c === CAMINHO_PERFIS || c.startsWith(`${CAMINHO_PERFIS}/`)) return CAMINHO_PERFIS;
  if (c === CAMINHO_USUARIOS || c.startsWith(`${CAMINHO_USUARIOS}/`)) return CAMINHO_USUARIOS;
  for (const g of MENU_PLATAFORMA) {
    const i = g.itens.find((x) => c === x.href || c.startsWith(`${x.href}/`));
    if (i) return i.href;
  }
  return null;
}

/** Trilha exibida no topo do conteúdo sobre o fundo Pérola (T-0234, paridade com BKO e ERP). */
export function trilhaDaPlataforma(
  ativo: string | null,
  caminho: string | null,
): readonly { rotulo: string; href?: string }[] {
  const bruto = caminho || '/';
  const c = ehCaminhoDoPortal(bruto) ? bruto : noPortal(bruto);
  if (ativo === CAMINHO_INICIO) return [{ rotulo: 'Início' }];
  if (ativo === CAMINHO_CONTAS || ativo === CAMINHO_CONTAS_ALIAS) {
    return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }, { rotulo: 'Contas' }];
  }
  if (ativo === CAMINHO_BANCO_DADOS || ativo === CAMINHO_BANCO_DADOS_ALIAS) {
    return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }, { rotulo: ITEM_MENU_BANCO_DADOS.rotulo }];
  }
  if (ativo === CAMINHO_EMAIL || ativo === CAMINHO_SMTP) {
    return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }, { rotulo: ITEM_MENU_EMAIL.rotulo }];
  }
  if (ativo === CAMINHO_PERFIS) {
    return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }, { rotulo: ITEM_MENU_PERFIS_PLATAFORMA.rotulo }];
  }
  if (ativo === CAMINHO_USUARIOS) {
    return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }, { rotulo: ITEM_MENU_USUARIOS_PLATAFORMA.rotulo }];
  }
  for (const g of MENU_PLATAFORMA) {
    const item = g.itens.find((i) => i.href === ativo);
    if (!item) continue;
    const primeiroHref = g.id === 'plataforma' ? CAMINHO_EMPRESAS : g.itens[0]?.href;
    if (item.href === CAMINHO_EMPRESAS && c.startsWith(`${CAMINHO_EMPRESAS}/nova`)) {
      return [
        { rotulo: g.titulo, href: primeiroHref },
        { rotulo: item.rotulo, href: item.href },
        { rotulo: 'Nova empresa' },
      ];
    }
    return [{ rotulo: g.titulo, href: primeiroHref }, { rotulo: item.rotulo }];
  }
  return [{ rotulo: 'Plataforma', href: CAMINHO_EMPRESAS }];
}

/** Fonte de navegação da moldura atual, consumida dentro da GuardaPortal. */
export function navegacaoDaSessaoPortal(
  sessao: SessaoPortal | null | undefined,
  caminho: string | null,
  ehMaster = false,
  podeVerUsuarios = false,
) {
  const time = ehTimeMacuxi(sessao);
  const ativo = itemAtivoDaPlataforma(caminho);
  return {
    menu: menuDaSessao(time, ehMaster, podeVerUsuarios),
    ativo,
    trilha: trilhaDaPlataforma(ativo, caminho),
    inicio: sessao ? destinoDaSessao(sessao) : CAMINHO_INICIO,
    exibeSeletor: time,
  };
}

/** Grupo da tela atual (o "Grupo ▾" da tela estreita abre nele). */
export function grupoDaPlataforma(ativo: string | null): GrupoMenuPlataforma['id'] {
  if (
    ativo === CAMINHO_CONTAS ||
    ativo === CAMINHO_CONTAS_ALIAS ||
    ativo === CAMINHO_PERFIS ||
    ativo === CAMINHO_USUARIOS ||
    ativo === CAMINHO_BANCO_DADOS ||
    ativo === CAMINHO_BANCO_DADOS_ALIAS ||
    ativo === CAMINHO_EMAIL ||
    ativo === CAMINHO_SMTP
  ) {
    return 'plataforma';
  }
  return MENU_PLATAFORMA.find((g) => g.itens.some((i) => i.href === ativo))?.id ?? 'plataforma';
}

/** As telas de Empresa usam a empresa do seletor; as de Plataforma valem para todas. */
export const ehTelaDaEmpresa = (ativo: string | null): boolean => grupoDaPlataforma(ativo) === 'empresa';

// ---------------------------------------------------------------------------------------------------------------- empresa atual

export const CHAVE_EMPRESA_ATUAL = 'macuxi.portal.empresa-atual';

const ID_VALIDO = /^[A-Za-z0-9-]{1,64}$/;

/** `?empresa=<id>` do endereço, ou `null`. */
export function empresaDoEndereco(busca: string): string | null {
  const id = new URLSearchParams(busca).get('empresa');
  return id && ID_VALIDO.test(id) ? id : null;
}

/** Busca sem o `empresa` (o seletor manda daí em diante; o F5 não volta a uma escolha antiga). */
export function buscaSemEmpresa(busca: string): string {
  const p = new URLSearchParams(busca);
  p.delete('empresa');
  const s = p.toString();
  return s ? `?${s}` : '';
}

function armazenamento(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

const ouvintes = new Set<() => void>();
let versao = 0;

export function lerEmpresaAtual(st: Storage | null = armazenamento()): string | null {
  try {
    const bruto = st?.getItem(CHAVE_EMPRESA_ATUAL) ?? null;
    const id: unknown = bruto ? JSON.parse(bruto) : null;
    return typeof id === 'string' && ID_VALIDO.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function guardarEmpresaAtual(id: string, st: Storage | null = armazenamento()) {
  if (!ID_VALIDO.test(id)) return;
  try {
    // em JSON, como as outras chaves do portal na aba
    st?.setItem(CHAVE_EMPRESA_ATUAL, JSON.stringify(id));
  } catch {
    // sem storage: a escolha vale até o F5
  }
  versao++;
  for (const o of ouvintes) o();
}

/** Para `useSyncExternalStore`: muda a cada escolha. */
export function assinarEmpresaAtual(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}
export const versaoDaEmpresaAtual = (): number => versao;

/** Empresa do seletor: a guardada, se ainda está na lista; senão a primeira da lista (ordem da API). */
export function empresaDoSeletor<T extends { id: string }>(
  lista: readonly T[],
  guardada: string | null,
): T | null {
  return lista.find((e) => e.id === guardada) ?? lista[0] ?? null;
}

/**
 * Empresa das telas de Empresa: a do seletor para o time Macuxi; para o admin do cliente, só a empresa da sessão (`daSessao`),
 * nunca a guardada nem a do endereço; sem ela na lista, nenhuma.
 */
export function empresaDaTela<T extends { id: string }>(
  lista: readonly T[],
  guardada: string | null,
  daSessao: { timeMacuxi: boolean; empresa: string | null },
): T | null {
  if (daSessao.timeMacuxi) return empresaDoSeletor(lista, guardada);
  return lista.find((e) => e.id === daSessao.empresa) ?? null;
}

/** Busca do seletor ("Buscar empresa ou código"): nome ou código, sem diferença de maiúsculas e acentos. */
export function filtrarEmpresas<T extends { razao_social: string; codigo: string }>(
  lista: readonly T[],
  busca: string,
): T[] {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  const b = norm(busca.trim());
  if (!b) return [...lista];
  return lista.filter((e) => norm(e.razao_social).includes(b) || norm(e.codigo).includes(b));
}
