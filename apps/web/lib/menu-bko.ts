/**
 * Menu lateral do BKO (R-20261114-192700; docs/design/telas/bko-revisao.md §M2–§M4; ADR 0060, spec
 * docs/design/menu-parametros/spec.md §2–§3): funções puras do shell.
 * - Todo grupo tem título; grupos pelo `compararGrupoMenuAlfabetico` do SDK (alfabético pt-BR, só Início fixo no topo, T-0223) e
 *   itens em ordem alfabética pt-BR (`compararRotuloMenu`).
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
import { GRUPOS_SO_DA_PLATAFORMA, compararGrupoMenuAlfabetico, compararRotuloMenu, ROTULO_GRUPO_MENU, type ItemNavegacao, type SecaoParametrosVisivel } from '@macuxi/platform-sdk';
import { ehRotaParametros, secaoDaPagina } from './parametros';
import { CAMINHO_ASSISTENTE_IA } from './portal-assistente-ia';
import { CAMINHO_BANCO_DADOS, CAMINHO_BANCO_DADOS_ALIAS } from './portal-banco-dados';
import { CAMINHO_COMUNICADOS } from './portal-comunicados';
import { CAMINHO_CONTAS, CAMINHO_CONTAS_ALIAS } from './portal-contas';
import { CAMINHO_DIAGNOSTICOS } from './portal-diagnosticos';
import { CAMINHO_FRASES_CARGA } from './portal-frases-carga';
import { CAMINHO_PERFIS } from './portal-perfis';
import { CAMINHO_EMPRESAS } from './portal-sessao';
import { CAMINHO_EMAIL, CAMINHO_SMTP } from './portal-smtp';
import { CAMINHO_USUARIOS } from './portal-usuarios';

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
 * Itens exclusivos do grupo `Plataforma` na casca unificada (somente para `super_admin` do time Macuxi; NUNCA exibido para usuário comum do BKO).
 * Sem links duplicados para `/config/empresa/*`: o grupo `Empresa` aponta sempre para `/empresa/dados`, `/empresa/integracao` e `/empresa/licencas`.
 */
export function itensGrupoPlataforma(
  opcoes: {
    ehMaster?: boolean;
    podeVerUsuarios?: boolean;
  } = {},
): ItemMenuBko[] {
  const itens: ItemMenuBko[] = [
    { href: CAMINHO_ASSISTENTE_IA, label: 'Assistente IA', testId: 'portal.menu.assistente-ia' },
    { href: CAMINHO_COMUNICADOS, label: 'Comunicados', testId: 'portal.menu.comunicados' },
    { href: CAMINHO_CONTAS_ALIAS, label: 'Contas', testId: 'portal.menu.contas' },
    { href: CAMINHO_DIAGNOSTICOS, label: 'Diagnósticos', testId: 'portal.menu.diagnosticos' },
    { href: CAMINHO_EMPRESAS, label: 'Empresas', testId: 'portal.menu.empresas' },
    { href: CAMINHO_FRASES_CARGA, label: 'Frases da carga', testId: 'portal.menu.frases-carga' },
  ];
  if (opcoes.ehMaster) {
    itens.push(
      { href: CAMINHO_BANCO_DADOS_ALIAS, label: 'Banco de Dados', testId: 'portal.menu.banco-dados' },
      { href: CAMINHO_EMAIL, label: 'E-mail', testId: 'portal.menu.email' },
      { href: CAMINHO_PERFIS, label: 'Perfis', testId: 'portal.menu.perfis' },
      { href: CAMINHO_USUARIOS, label: 'Usuários', testId: 'portal.menu.usuarios' },
    );
  } else if (opcoes.podeVerUsuarios) {
    itens.push({ href: CAMINHO_USUARIOS, label: 'Usuários', testId: 'portal.menu.usuarios' });
  }
  return itens.sort((a, b) => compararRotuloMenu(a.label, b.label));
}

/** Grupo que saiu do menu (T-0214) → grupo que recebe o que ainda cair nele. */
const GRUPO_QUE_SAIU: Readonly<Record<string, 'empresa'>> = { sistema: 'empresa' };

/** Seção da página Parâmetros (`secoesParametros`), só com o que o menu usa. */
export type SecaoMenuParametros = Pick<SecaoParametrosVisivel<unknown>, 'secao' | 'rotulo' | 'caminho' | 'bloqueado'>;

/** Texto do balão e da seção bloqueada (spec §3). */
export const TEXTO_SEM_LICENCA = 'Contrate o módulo para usar';

/** Medidas do menu (§M4), em px. */
export const ALTURA_TITULO = 30;
export const ALTURA_ITEM = 32;
export const ESPACO_ENTRE_GRUPOS = 2;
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

/** Grupos do menu (ordem do `compararGrupoMenuAlfabetico`), cada um com os itens em ordem alfabética pt-BR. */
export function montarGruposMenu(entrada: {
  navegacao: readonly EntradaNavegacao[];
  mais?: readonly EntradaMais[];
  plataforma: boolean;
  /** Itens exclusivos do grupo `Plataforma` (somente para `super_admin`; omitido para usuário comum do BKO). */
  grupoPlataforma?: readonly ItemMenuBko[];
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
    if (GRUPOS_SO_DA_PLATAFORMA.some((grupo) => grupo === n.grupoMenu)) continue;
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
  for (const i of entrada.grupoPlataforma ?? []) incluir('plataforma', ROTULO_GRUPO_MENU.plataforma, i);
  return [...grupos.values()]
    .map((g): GrupoMenuBko => {
      const bloqueado = g.itens.every((i) => i.bloqueado);
      // grupo misto: o item bloqueado não aparece (a vitrine é por grupo inteiro, spec §3)
      const itens = (bloqueado ? g.itens : g.itens.filter((i) => !i.bloqueado))
        .map(({ bloqueado: _b, ...item }): ItemMenuBko => item)
        .sort((a, b) => compararRotuloMenu(a.label, b.label));
      return { id: g.id, titulo: g.titulo, itens, bloqueado, testId: `nav-grupo-${g.id}` };
    })
    .sort(compararGrupoMenuAlfabetico);
}

/** Hrefs que a tela atual pode acender (sem as entradas bloqueadas). */
export function hrefsNavegaveis(grupos: readonly GrupoMenuBko[]): string[] {
  return grupos.filter((g) => !g.bloqueado).flatMap((g) => g.itens.map((i) => i.href));
}

/** Item da tela atual: a rota mais longa que casa com o endereço (`/catalogo/marcas` não acende `/catalogo`). */
export function hrefAtivo(pathname: string, hrefs: readonly string[]): string | null {
  let normalizado = pathname;
  if (
    (pathname === CAMINHO_BANCO_DADOS || pathname.startsWith(`${CAMINHO_BANCO_DADOS}/`)) &&
    hrefs.includes(CAMINHO_BANCO_DADOS_ALIAS)
  ) {
    normalizado = `${CAMINHO_BANCO_DADOS_ALIAS}${pathname.slice(CAMINHO_BANCO_DADOS.length)}`;
  } else if (
    (pathname === CAMINHO_CONTAS || pathname.startsWith(`${CAMINHO_CONTAS}/`)) &&
    hrefs.includes(CAMINHO_CONTAS_ALIAS)
  ) {
    normalizado = `${CAMINHO_CONTAS_ALIAS}${pathname.slice(CAMINHO_CONTAS.length)}`;
  } else if (
    (pathname === CAMINHO_SMTP || pathname.startsWith(`${CAMINHO_SMTP}/`)) &&
    hrefs.includes(CAMINHO_EMAIL)
  ) {
    normalizado = `${CAMINHO_EMAIL}${pathname.slice(CAMINHO_SMTP.length)}`;
  }
  let melhor: string | null = null;
  for (const h of hrefs) {
    const casa = normalizado === h || normalizado.startsWith(`${h}/`);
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
 * Altura da lista do menu (px): toda entrada mostra o título; os grupos em `abertos` mostram também os itens. A entrada
 * bloqueada nunca abre. `abertos = 'todos'` mede o menu inteiro aberto. O balão da entrada bloqueada fica fora
 * da lista (fixo à direita do menu) e não conta.
 */
export function alturaDoMenu(grupos: readonly GrupoMenuBko[], abertos: 'todos' | ReadonlySet<string>, densidade: DensidadeMenu = 'normal'): number {
  if (grupos.length === 0) return 0;
  const { titulo, item } = MEDIDAS[densidade];
  const itens = grupos.reduce((soma, g) => soma + (!g.bloqueado && (abertos === 'todos' || abertos.has(g.id)) ? g.itens.length : 0), 0);
  return grupos.length * titulo + itens * item + (grupos.length - 1) * ESPACO_ENTRE_GRUPOS;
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
 * - T-0214 (spec docs/design/T-0214 §3–§4; desenho §8.2): endereços antigos sem `caminhosAntigos` no SDK → tela nova. A linha
 *   só vale com a tela nova já no shell (`existe`): sem ela, o endereço antigo continua abrindo (nunca cai no 404). Com
 *   `seAinda`, também não vale enquanto o painel antigo continuar lá.
 * - R5 (v1.0.49): `EmpresaIntegracaoPage` unifica Conector/API e o Monitor de cargas (aberta para `monitor.ver`, preservando
 *   o `analista`), então `/integracao` sai do menu e redireciona para `/empresa/integracao`.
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
