/**
 * Menu lateral do BKO (R-20261114-192700; docs/design/telas/bko-revisao.md §M2–§M4; ADR 0060, spec
 * docs/design/menu-parametros/spec.md §2–§3): funções puras do shell.
 * - Todo grupo tem título; grupos pelo `compararGrupoMenu` do SDK (alfabético, com o bloco de administração fixo no fim:
 *   `GRUPOS_FIXOS_NO_FIM`, T-0214: Empresa, Parâmetros, Acesso) e itens em ordem alfabética pt-BR (`compararRotuloMenu`),
 *   menos Empresa e Acesso, na ordem de uso (`ORDEM_DE_USO`; spec docs/design/T-0214 §1).
 * - Divisa de 1 px entre os grupos de operação e o bloco de administração (`indiceDaDivisa`), só com os dois blocos.
 * - O grupo e o título vêm do SDK (`grupoMenu`/`rotuloGrupo`, ADR 0050); só o grupo "Mais" (slot `menu.itens` do Core)
 *   é do shell. Auditoria (página da plataforma) fica em Acesso (T-0214); página que ainda cai no grupo 'sistema' (que
 *   sai) entra em Empresa. O grupo "Parâmetros" tem uma opção por seção da página Parâmetros (`/parametros/<secao>`;
 *   seção de módulo sem licença com cadeado). Página de módulo no grupo 'parametros' em `parametros/<secao>` não vira item.
 * - Endereço antigo com destino novo no shell (`telaNovaDoEndereco`) sai do menu: a tela nova é o item.
 * - Todo grupo tem a seta, mesmo com um item só (R-20261124-094002, spec §3: D3/D9/D10 deixam de valer no BKO).
 * - Vitrine sem licença (ADR 0060): grupo com todos os itens `bloqueado` aparece desativado (cadeado, não abre nem navega).
 * - Grupo sem item visível não aparece (a licença e o perfil já filtraram a `navegacao`: RN-CORE-01/03, ADR 0004).
 * - Altura do menu aberto (título 30 px, item 32 px, 2 px entre grupos) decide entre "tudo aberto" e a sanfona (§M3);
 *   a entrada bloqueada ocupa só a linha do título. A conta supõe um item por linha; o shell confere a altura real.
 * - Densidade compacta (v1.0.18, notebook 1366×768 com ~650 px úteis): só na sanfona, quando o pior grupo aberto na densidade
 *   normal não cabe (`piorSanfona > disponivel`); título 24 px e item 28 px numa linha só (rótulo com reticências).
 * - Parâmetros (14 seções, T-0214) aberto passa da altura de 1366×768: só a lista do menu rola (spec §3, revisão de 24/11). Ele fica
 *   fora da conta da densidade, para os outros grupos não encolherem por causa dele.
 */
import { compararGrupoMenu, compararRotuloMenu, GRUPOS_FIXOS_NO_FIM, ROTULO_GRUPO_MENU, type ItemNavegacao, type SecaoParametrosVisivel } from '@macuxi/platform-sdk';
import { ehRotaParametros, secaoDaPagina } from './parametros';

export interface ItemMenuBko {
  href: string;
  label: string;
  testId: string;
  /** Seção de Parâmetros de módulo sem licença (ADR 0060): navega e mostra o cadeado; a página diz "Contrate o módulo para usar". */
  cadeado?: true;
}

export interface GrupoMenuBko {
  /** Chave estável do grupo (`grupoMenu` do SDK ou `mais`). */
  id: string;
  titulo: string;
  itens: ItemMenuBko[];
  /** ADR 0060: módulo de vitrine que a empresa não contratou (cadeado, "Contrate o módulo para usar"); não navega. */
  bloqueado: boolean;
  /** data-testid da linha de 1º nível: `nav-grupo-<id>`. */
  testId: string;
}

/** Item de navegação do SDK (`ItemNavegacao`), só com o que o menu usa. */
export type EntradaNavegacao = Pick<ItemNavegacao<unknown>, 'grupoMenu' | 'rotuloGrupo' | 'caminho' | 'rotulo' | 'testID' | 'bloqueado'>;

/** Item do slot `menu.itens` do Core (`ItemMenu`). */
export interface EntradaMais {
  caminho: string;
  rotulo: string;
  testID: string;
}

/** Páginas da própria plataforma (RN-AUD-01: trilha de auditoria, para todo perfil que entra no BKO), no grupo Acesso (T-0214). */
export const ITENS_PLATAFORMA: readonly ItemMenuBko[] = [{ href: '/auditoria', label: 'Auditoria', testId: 'nav-plataforma-auditoria' }];

/**
 * Itens na ordem de uso, não alfabética (spec T-0214 §1): Empresa = Dados cadastrais · Licenças · Integração (o monitor
 * `/integracao` no lugar dela enquanto `/empresa/integracao` não existe); Acesso = Usuários · Aparelhos · Auditoria. Item
 * fora da lista vem depois, em ordem alfabética.
 */
export const ORDEM_DE_USO: Readonly<Record<string, readonly string[]>> = {
  empresa: ['/empresa/dados', '/empresa/licencas', '/empresa/integracao', '/integracao'],
  acesso: ['/usuarios', '/aparelhos', '/auditoria'],
};

/** Grupo que saiu do menu (T-0214) → grupo do bloco de administração que recebe o que ainda cair nele. */
const GRUPO_QUE_SAIU: Readonly<Record<string, 'empresa'>> = { sistema: 'empresa' };

/** Seção da página Parâmetros (`secoesParametros`), só com o que o menu usa. */
export type SecaoMenuParametros = Pick<SecaoParametrosVisivel<unknown>, 'secao' | 'rotulo' | 'caminho' | 'bloqueado'>;

/** Texto do balão e da seção bloqueada (spec §3). */
export const TEXTO_SEM_LICENCA = 'Contrate o módulo para usar';

/** Medidas do menu (§M4), em px. */
export const ALTURA_TITULO = 30;
export const ALTURA_ITEM = 32;
export const ESPACO_ENTRE_GRUPOS = 2;
/** Divisa entre os blocos (T-0214): 8 px + 1 px + 8 px, no lugar dos 2 px entre grupos. */
export const ESPACO_DA_DIVISA = 17;
/** Densidade compacta (v1.0.18): título h-6 e item py-1 + leading-5. */
export const ALTURA_TITULO_COMPACTA = 24;
export const ALTURA_ITEM_COMPACTA = 28;

export type DensidadeMenu = 'normal' | 'compacta';
const MEDIDAS: Record<DensidadeMenu, { titulo: number; item: number }> = {
  normal: { titulo: ALTURA_TITULO, item: ALTURA_ITEM },
  compacta: { titulo: ALTURA_TITULO_COMPACTA, item: ALTURA_ITEM_COMPACTA },
};

/** Caminho do slot "Mais" (escrito pelo módulo, com ou sem barra inicial) → href. */
const href = (caminho: string) => `/${caminho.replace(/^\/+/, '')}`;

/** Comparador dos itens do grupo: a ordem de uso (`ORDEM_DE_USO`) e, fora dela, a alfabética. */
function compararItens(grupo: string) {
  const ordem = ORDEM_DE_USO[grupo] ?? [];
  const pos = (i: ItemMenuBko) => {
    const p = ordem.indexOf(i.href);
    return p < 0 ? ordem.length : p;
  };
  return (a: ItemMenuBko, b: ItemMenuBko) => pos(a) - pos(b) || compararRotuloMenu(a.label, b.label);
}

/** Grupos do menu (ordem do `compararGrupoMenu`), cada um com os itens em ordem alfabética (Empresa e Acesso: `ORDEM_DE_USO`). */
export function montarGruposMenu(entrada: {
  navegacao: readonly EntradaNavegacao[];
  mais?: readonly EntradaMais[];
  plataforma: boolean;
  /** Seções da página Parâmetros (`secoesParametros`): uma opção do grupo Parâmetros por seção. */
  parametros?: readonly SecaoMenuParametros[];
  /** A tela existe no shell (`existeNoShell`): o endereço antigo cuja tela nova existe sai do menu (`telaNovaDoEndereco`). */
  existe?: (caminho: string) => boolean;
}): GrupoMenuBko[] {
  const grupos = new Map<string, { id: string; titulo: string; itens: (ItemMenuBko & { bloqueado: boolean })[] }>();
  const incluir = (id: string, titulo: string, item: ItemMenuBko, bloqueado = false) => {
    const g = grupos.get(id) ?? { id, titulo, itens: [] };
    g.itens.push({ ...item, bloqueado });
    grupos.set(id, g);
  };
  const { existe } = entrada;
  for (const n of entrada.navegacao) {
    // página de módulo no grupo Parâmetros (ex.: o de-para em `parametros/integracao`): é seção da página Parâmetros
    if (secaoDaPagina(n)) continue;
    if (existe && telaNovaDoEndereco(`/${n.caminho}`, '', existe)) continue;
    const novo = GRUPO_QUE_SAIU[n.grupoMenu];
    incluir(novo ?? n.grupoMenu, novo ? ROTULO_GRUPO_MENU[novo] : n.rotuloGrupo, { href: `/${n.caminho}`, label: n.rotulo, testId: n.testID }, n.bloqueado === true);
  }
  for (const i of entrada.mais ?? []) incluir('mais', 'Mais', { href: href(i.caminho), label: i.rotulo, testId: i.testID });
  for (const s of entrada.parametros ?? [])
    incluir('parametros', ROTULO_GRUPO_MENU.parametros, { href: `/${s.caminho}`, label: s.rotulo, testId: `nav-parametros-${s.secao}`, ...(s.bloqueado ? { cadeado: true as const } : {}) });
  if (entrada.plataforma) for (const i of ITENS_PLATAFORMA) incluir('acesso', ROTULO_GRUPO_MENU.acesso, i);
  return [...grupos.values()]
    .map((g): GrupoMenuBko => {
      const bloqueado = g.itens.every((i) => i.bloqueado);
      // grupo misto: o item bloqueado não aparece (a vitrine é por grupo inteiro, spec §3)
      const itens = (bloqueado ? g.itens : g.itens.filter((i) => !i.bloqueado))
        .map(({ bloqueado: _b, ...item }): ItemMenuBko => item)
        .sort(compararItens(g.id));
      return { id: g.id, titulo: g.titulo, itens, bloqueado, testId: `nav-grupo-${g.id}` };
    })
    .sort(compararGrupoMenu);
}

/** Índice do 1º grupo do bloco de administração (`GRUPOS_FIXOS_NO_FIM`) quando há grupo de operação antes dele, ou null. */
export function indiceDaDivisa(grupos: readonly Pick<GrupoMenuBko, 'id'>[]): number | null {
  const i = grupos.findIndex((g) => GRUPOS_FIXOS_NO_FIM.includes(g.id));
  return i > 0 ? i : null;
}

/** Hrefs que a tela atual pode acender (sem as entradas bloqueadas). */
export function hrefsNavegaveis(grupos: readonly GrupoMenuBko[]): string[] {
  return grupos.filter((g) => !g.bloqueado).flatMap((g) => g.itens.map((i) => i.href));
}

/** Item da tela atual: a rota mais longa que casa com o endereço (`/catalogo/marcas` não acende `/catalogo`). */
export function hrefAtivo(pathname: string, hrefs: readonly string[]): string | null {
  let melhor: string | null = null;
  for (const h of hrefs) {
    const casa = pathname === h || pathname.startsWith(`${h}/`);
    if (casa && (melhor === null || h.length > melhor.length)) melhor = h;
  }
  return melhor;
}

/** Grupo que contém a tela atual (ou null). */
export function grupoDaTela(grupos: readonly GrupoMenuBko[], href: string | null): string | null {
  if (href === null) return null;
  return grupos.find((g) => !g.bloqueado && g.itens.some((i) => i.href === href))?.id ?? null;
}

/**
 * Altura da lista do menu (px): toda entrada mostra o título; os grupos em `abertos` mostram também os itens; a divisa
 * entre os blocos ocupa `ESPACO_DA_DIVISA` no lugar do espaço entre grupos. A entrada
 * bloqueada nunca abre. `abertos = 'todos'` mede o menu inteiro aberto. O balão da entrada bloqueada fica fora
 * da lista (fixo à direita do menu) e não conta.
 */
export function alturaDoMenu(grupos: readonly GrupoMenuBko[], abertos: 'todos' | ReadonlySet<string>, densidade: DensidadeMenu = 'normal'): number {
  if (grupos.length === 0) return 0;
  const { titulo, item } = MEDIDAS[densidade];
  const itens = grupos.reduce((soma, g) => soma + (!g.bloqueado && (abertos === 'todos' || abertos.has(g.id)) ? g.itens.length : 0), 0);
  const divisa = indiceDaDivisa(grupos) === null ? 0 : ESPACO_DA_DIVISA - ESPACO_ENTRE_GRUPOS;
  return grupos.length * titulo + itens * item + (grupos.length - 1) * ESPACO_ENTRE_GRUPOS + divisa;
}

/** Tudo aberto cabe na altura disponível (entre a marca e o rodapé)? Senão, sanfona (§M3). Sempre na densidade normal. */
export function cabeTudoAberto(grupos: readonly GrupoMenuBko[], alturaDisponivel: number): boolean {
  return alturaDoMenu(grupos, 'todos') <= alturaDisponivel;
}

/** Grupo que pode rolar a lista do menu quando aberto (spec §3, revisão de 24/11; T-0214: 14 seções). */
export const GRUPO_QUE_ROLA = 'parametros';

/** Altura da sanfona com o maior grupo aberto (fora Parâmetros): títulos + itens do maior grupo + espaços entre grupos. */
export function piorSanfona(grupos: readonly GrupoMenuBko[], densidade: DensidadeMenu = 'normal'): number {
  const maior = grupos.reduce<GrupoMenuBko | null>((m, g) => (!g.bloqueado && g.id !== GRUPO_QUE_ROLA && g.itens.length > (m?.itens.length ?? 0) ? g : m), null);
  return alturaDoMenu(grupos, new Set(maior ? [maior.id] : []), densidade);
}

/** Densidade da sanfona (regra no cabeçalho). */
export function densidadeDoMenu(grupos: readonly GrupoMenuBko[], alturaDisponivel: number): DensidadeMenu {
  return piorSanfona(grupos) > alturaDisponivel ? 'compacta' : 'normal';
}

/**
 * Destino do endereço antigo que virou painel de Parâmetros, com a query atual preservada antes da âncora
 * (`/usuarios-e-modulos?modulos_perfil=promotor` → `/parametros/acesso?modulos_perfil=promotor#core-usuarios-e-modulos`; ADR 0060).
 */
export function destinoComBusca(destino: string, busca: string): string {
  const q = busca.startsWith('?') ? busca.slice(1) : busca;
  if (!q) return destino;
  const i = destino.indexOf('#');
  const base = i < 0 ? destino : destino.slice(0, i);
  const ancora = i < 0 ? '' : destino.slice(i);
  return `${base}${base.includes('?') ? '&' : '?'}${q}${ancora}`;
}

/**
 * T-0214 (spec docs/design/T-0214 §3; desenho §8.2): endereços antigos sem `caminhosAntigos` no SDK → tela nova. A linha
 * só vale com a tela nova já no shell (`existe`): sem ela, o endereço antigo continua abrindo (nunca cai no 404). Com
 * `seAinda`, também não vale enquanto o painel antigo continuar lá.
 */
const ENDERECOS_ANTIGOS: readonly { de: string; ancoras?: readonly string[]; para: string; seAinda?: string }[] = [
  { de: '/carteira', para: 'parametros/carteira' },
  { de: '/integracao', para: 'empresa/integracao' },
  { de: '/usuarios-e-modulos', para: 'empresa/licencas' },
  { de: '/parametros/acesso', ancoras: ['#usuarios-e-modulos', '#core-usuarios-e-modulos'], para: 'empresa/licencas', seAinda: 'parametros/acesso#core-usuarios-e-modulos' },
];

/** Tela nova (com barra inicial) do endereço antigo da tabela do shell, ou null. `hash` com o `#` (ou vazio); `existe` recebe o caminho sem barra. */
export function telaNovaDoEndereco(pathname: string, hash: string, existe: (caminho: string) => boolean): string | null {
  const caminho = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const e = ENDERECOS_ANTIGOS.find((x) => x.de === caminho && (!x.ancoras || x.ancoras.includes(hash)));
  return e && existe(e.para) && !(e.seAinda && existe(e.seAinda)) ? `/${e.para}` : null;
}

/**
 * Destino do endereço antigo que o shell redireciona (sem a query; `destinoComBusca` a acrescenta), ou null: primeiro os
 * `caminhosAntigos` do SDK (`visao.destinoParametros`, nunca numa rota `/parametros/...`), depois a tabela do shell.
 */
export function destinoDeEnderecoAntigo(
  pathname: string,
  hash: string,
  visao: { destinoParametros(caminho: string): string | null },
  existe: (caminho: string) => boolean,
): string | null {
  return (ehRotaParametros(pathname) ? null : visao.destinoParametros(pathname)) ?? telaNovaDoEndereco(pathname, hash, existe);
}

/** A tela existe no shell? Caminho sem barra: página de módulo (`visao.pagina`) ou seção de Parâmetros sem cadeado; com `#ancora`, o painel da seção. */
export function existeNoShell(
  visao: { pagina(caminho: string): unknown },
  secoes: readonly Pick<SecaoParametrosVisivel<unknown>, 'caminho' | 'bloqueado' | 'paineis'>[],
): (caminho: string) => boolean {
  return (c) => {
    const [cam = '', ancora] = c.split('#');
    if (!ancora && visao.pagina(cam)) return true;
    const s = secoes.find((x) => x.caminho === cam && !x.bloqueado);
    return !!s && (!ancora || s.paineis.some((p) => p.ancora === ancora));
  };
}
