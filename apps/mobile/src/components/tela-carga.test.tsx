/**
 * T-0059 e T-0172 — teste de componente da carga depois do login (rota `/sync`) na tela única de entrada, renderizada com
 * `react-dom/server` e com `react-native`, o roteador e o estado da plataforma simulados.
 * - R-20261102-091336: o motor termina com sucesso → a tela navega para `/` pelo ESTADO (também com a tela remontada e
 *   depois de sair e voltar ao app). T-0172: abre o Início sozinho, sem botão.
 * - R-20261102-090915 e T-0172: nenhum nome técnico; a linha "Etapa n de N · nome", o percentual e as etapas (MC-0088: a
 *   linha fica à vista, como na entrada aprovada, manual da marca §4); nenhuma frase sobre o que o app faz por trás; erro com
 *   "Tentar de novo" e "Trocar usuário". As etapas vêm do domain do Core (`progressoDaEntrada`, RN-CORE-48; RD-0240).
 * - T-0182: com a logo da empresa guardada, a variação A (logo Macuxi, filete e a placa com "Logo da <nome>"); sem ela, igual.
 * - R-20261102-090919 item 2: voltar do segundo plano no meio da carga não a reinicia.
 */
import { CARGA_VAZIA, type EstadoMotorSync, type ModuloId, type Perfil } from '@macuxi/platform-sdk';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deveSincronizar, type MotivoSync } from '@/lib/carga';
import { MANIFESTOS_INSTALADOS } from '@/lib/instalados';
import { LOGO_EMPILHADO_NEGATIVO, svgParaDesenho } from '@/lib/logo-marca';

/** Uma linha do tempo só: o instante "agora" do teste (a carga termina 1 s antes). */
const AGORA = Date.parse('2026-11-02T13:10:00.000Z');

// ---------- simulações ----------
type Props = { children?: ReactNode; testID?: string; accessibilityElementsHidden?: boolean };
const host = (tag: string) =>
  function Host({ children, testID, accessibilityElementsHidden }: Props) {
    return createElement(tag, { ...(testID ? { 'data-testid': testID } : {}), ...(accessibilityElementsHidden ? { 'aria-hidden': 'true' } : {}) }, children);
  };
/**
 * Text com `accessibilityLabel` (o rótulo da barra para o leitor de tela): fica em `aria-label` no HTML. `numberOfLines`
 * (corte com reticências) fica em `data-linhas`; `onTextLayout` (a tela mede as linhas), em `data-mede`.
 */
function TextoHost({
  children,
  testID,
  accessibilityLabel,
  numberOfLines,
  onTextLayout,
}: Props & { accessibilityLabel?: string; numberOfLines?: number; onTextLayout?: unknown }) {
  return createElement(
    'span',
    {
      ...(testID ? { 'data-testid': testID } : {}),
      ...(accessibilityLabel ? { 'aria-label': accessibilityLabel } : {}),
      ...(numberOfLines ? { 'data-linhas': numberOfLines } : {}),
      ...(onTextLayout ? { 'data-mede': 'sim' } : {}),
    },
    children,
  );
}

vi.mock('react-native', () => ({
  View: host('div'),
  ScrollView: host('article'),
  Text: TextoHost,
  Animated: {
    View: host('div'),
    Value: class {
      setValue() {}
      interpolate() {
        return '0%';
      }
    },
    timing: () => ({ start: () => undefined }),
  },
  Pressable: ({ children, testID }: Props) => createElement('button', testID ? { 'data-testid': testID } : {}, children),
  StyleSheet: { create: <T,>(s: T) => s, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 360, height: 800, scale: 3, fontScale: 1 }),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
vi.mock('react-native-svg', () => ({ SvgXml: ({ xml }: { xml: string }) => createElement('svg', { 'data-negativo': xml === svgParaDesenho(LOGO_EMPILHADO_NEGATIVO) }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: ({ style }: { style: string }) => createElement('div', { 'data-status': style }) }));
vi.mock('@/components/area-segura', () => ({ useFaixaSuperior: () => 24, useCorDaFaixa: () => undefined }));
vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => createElement('a', { 'data-redirect': href }),
  router: { replace: () => undefined },
  useLocalSearchParams: () => sim.params,
}));
/** Kit simulado. O resto do kit (usado pelas telas do Core, carregadas junto com o `@macuxi/core/app`) vira um vazio. */
vi.mock('@macuxi/ui/mobile', async () => {
  const { temaDaEntrada } = await import('@macuxi/ui/mobile/puro');
  const vazio: unknown = new Proxy(() => null, { get: (_alvo, chave) => (chave === 'then' ? undefined : vazio) });
  return new Proxy(
    {
      fonte: new Proxy({}, { get: () => ({}) }),
      temaDaEntrada,
      firstName: (n: string) => n.split(' ')[0],
      Icon: () => createElement('i'),
      useReduzirMovimento: () => true,
      Card: host('section'),
      space: { sm: 8 },
      Botao: ({ rotulo, testID, sobreEscuro }: { rotulo: string; testID?: string; sobreEscuro?: boolean }) =>
        createElement('button', { 'data-testid': testID, 'data-escuro': Boolean(sobreEscuro) }, rotulo),
      LinkTexto: ({ rotulo, testID, sobreEscuro }: { rotulo: string; testID?: string; sobreEscuro?: boolean }) =>
        createElement('a', { 'data-testid': testID, 'data-escuro': Boolean(sobreEscuro) }, rotulo),
      // RD-0635: a barra do kit (mesmo contrato: `${testID}-etapa` com o rótulo ao leitor e `${testID}-pct`)
      BarraProgresso: ({ rotulo, pct, testID = 'entrada' }: { rotulo: string; pct: number | null; testID?: string }) =>
        createElement(
          'div',
          null,
          createElement(TextoHost, { testID: `${testID}-etapa`, accessibilityLabel: rotulo }, rotulo),
          pct === null ? null : createElement(TextoHost, { testID: `${testID}-pct` }, `${pct}%`),
        ),
      PlacaLogoCliente: ({ testID, fonte, nomeEmpresa, borda }: { testID?: string; fonte: string; nomeEmpresa?: string | null; borda?: boolean }) =>
        createElement('img', { 'data-testid': testID, src: fonte, 'aria-label': `Logo da ${nomeEmpresa}`, 'data-borda': String(borda) }),
    } as Record<string | symbol, unknown>,
    { get: (simulado, chave) => (chave in simulado ? simulado[chave] : chave === 'then' ? undefined : vazio), has: () => true },
  );
});

const ESTADO_INICIAL: EstadoMotorSync = {
  fila: [],
  aceitos: [],
  enviando: false,
  sincronizando: false,
  etapa: '',
  progresso: 0,
  erro: null,
  sincronizado_em: null,
  modulosAtivos: [],
  limpezaPendente: [],
  avisos: [],
  arquivos: [],
  carga: CARGA_VAZIA,
};

const sim = vi.hoisted(() => ({
  estado: null as unknown as EstadoMotorSync,
  perfil: 'vendedor' as Perfil,
  variante: 'campo' as 'campo' | 'gestao',
  modulos: [] as ModuloId[],
  sincronizacoes: 0,
  ultimoInicio: null as number | null,
  params: {} as { detalhe?: string },
  empresa: { nome: null, logo: null, soLogoDoCliente: false } as {
    nome: string | null;
    logo: { uri: string; proporcao: number } | null;
    soLogoDoCliente: boolean;
  },
}));

/** Mesma regra do shell (`state/plataforma.tsx`): decide pelo estado do motor com `deveSincronizar`. */
function sincronizarSeNecessario(motivo: MotivoSync) {
  if (deveSincronizar(motivo, { estado: sim.estado, emCurso: false, ultimoInicio: sim.ultimoInicio, agora: AGORA })) sim.sincronizacoes++;
  return null;
}

// do `@macuxi/core/app` a tela usa só a regra das etapas (RN-CORE-48); o resto do pacote (telas do Core) fica de fora
vi.mock('@macuxi/core/app', async (importOriginal) => ({
  progressoDaEntrada: (await importOriginal<typeof import('@macuxi/core/app')>()).progressoDaEntrada,
}));
vi.mock('@macuxi/platform-sdk/react', () => ({ useMotorSync: () => ({ motor: null, estado: sim.estado }) }));
vi.mock('@/state/plataforma', () => ({
  usePlataforma: () => ({
    sessao: { token: 't', user: { id: 'u1', name: 'Lucas Andrade', email: 'lucas@demo', perfil: sim.perfil } },
    perfil: sim.perfil,
    variante: sim.variante,
    modulosAtivos: sim.modulos,
    sincronizar: () => Promise.resolve(true),
    sincronizarSeNecessario,
    logout: () => Promise.resolve(),
    empresa: sim.empresa,
  }),
}));

// T-0181: a frase é sorteada no aparelho (efeito da montagem, que não roda no render estático)
vi.mock('@/services/storage', () => ({ readJson: () => Promise.resolve(null), writeJson: () => Promise.resolve() }));

const { TelaCarga } = await import('./tela-carga');
const { FraseCarga } = await import('./frase-carga');
const { TelaEntrada } = await import('./tela-entrada');
const { ROTULO_ATUALIZANDO, ROTULO_SERVIDOR } = await import('@/lib/entrada');

// ---------- utilitários ----------
const montar = () => renderToStaticMarkup(createElement(TelaCarga));
const texto = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
/** Rótulo da barra para o leitor de tela (região viva; o mesmo texto da linha à vista). */
const rotuloLeitor = (html: string) => /data-testid="entrada-etapa" aria-label="([^"]*)"/.exec(html)?.[1] ?? null;
const redireciona = (html: string) => /data-redirect="\/"/.test(html);

/** Entidades de sync de todos os manifestos instalados (ex.: cliente_condicao, pedido_evento) e ids técnicos de módulo. */
const ENTIDADES = [...new Set(MANIFESTOS_INSTALADOS.flatMap((m) => m.sync))];
const IDS_TECNICOS = ['core', 'catalogo', 'gestor', 'integracao'];
const TODOS: ModuloId[] = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento'];

function semNomeTecnico(html: string) {
  const t = texto(html);
  expect(t).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  const palavras = new Set(t.toLowerCase().split(/[^a-zà-ú0-9_]+/i));
  for (const e of ENTIDADES) {
    if (e.includes('_')) expect(t).not.toContain(e);
  }
  for (const id of IDS_TECNICOS) expect(palavras.has(id)).toBe(false);
}

beforeEach(() => {
  sim.estado = { ...ESTADO_INICIAL };
  sim.perfil = 'vendedor';
  sim.variante = 'campo';
  sim.modulos = TODOS;
  sim.sincronizacoes = 0;
  sim.ultimoInicio = null;
  sim.params = {};
  sim.empresa = { nome: null, logo: null, soLogoDoCliente: false };
});

describe('Carga na tela de entrada — navegação pelo estado (R-20261102-091336, T-0172)', () => {
  it('motor termina com sucesso → "Pronto", 100%, tudo feito e abre o Início sozinho, sem botão', () => {
    sim.estado = { ...sim.estado, sincronizando: true, etapa: 'cliente_condicao', progresso: 0.1 };
    const durante = montar();
    expect(redireciona(durante)).toBe(false);

    sim.estado = { ...sim.estado, sincronizando: false, etapa: 'Pronto', progresso: 1, sincronizado_em: '2026-11-02T13:09:00.000Z' };
    const depois = montar();
    expect(redireciona(depois)).toBe(true);
    // MC-0088: "Pronto" fica à vista na linha da barra (e é a região viva do leitor)
    expect(rotuloLeitor(depois)).toBe('Pronto');
    expect(texto(depois)).toContain('Pronto');
    expect(texto(depois)).toContain('100%');
    expect(depois).not.toMatch(/data-testid="entrada-etapa-\d-(atual|pendente)"/);
    expect(depois).not.toContain('entrar-no-app');
    expect(depois).not.toContain('<button');
  });

  it('término com a tela remontada (a promessa se perdeu): a montagem nova já navega pelo estado', () => {
    sim.estado = { ...sim.estado, sincronizando: false, etapa: 'Pronto', progresso: 1, sincronizado_em: '2026-11-02T13:09:00.000Z' };
    expect(redireciona(montar())).toBe(true);
    // nada a fazer na montagem: a carga terminou agora
    expect(sim.sincronizacoes).toBe(0);
  });

  it('sair e voltar durante a carga: não reinicia; quando o motor termina com o app fora, a volta entra no Início', () => {
    sim.ultimoInicio = AGORA - 20_000;
    sim.estado = { ...sim.estado, sincronizando: true, etapa: 'historico_compra', progresso: 0.45 };
    expect(redireciona(montar())).toBe(false);
    // AppState background → active com a carga em andamento (regra do shell)
    sincronizarSeNecessario('volta');
    expect(sim.sincronizacoes).toBe(0);
    // o motor terminou enquanto o app estava em segundo plano; a volta re-renderiza a tela
    sim.estado = { ...sim.estado, sincronizando: false, etapa: 'Pronto', progresso: 1, sincronizado_em: new Date(AGORA - 1_000).toISOString() };
    sincronizarSeNecessario('volta');
    expect(sim.sincronizacoes).toBe(0);
    expect(redireciona(montar())).toBe(true);
  });

  it('abrir com a carga já gravada → entra direto, mesmo com a sincronização rodando em segundo plano', () => {
    sim.estado = { ...sim.estado, sincronizando: true, etapa: 'pedido_evento', progresso: 0.3, sincronizado_em: '2026-11-01T20:00:00.000Z' };
    const html = montar();
    expect(redireciona(html)).toBe(true);
    semNomeTecnico(html);
  });
});

describe('Carga na tela de entrada — entrada enquanto carrega (ADR 0054, solução 5)', () => {
  const LIBERADO = '2026-11-02T13:05:00.000Z';

  it('essenciais feitos (`liberado_em`) → entra na hora, com a carga ainda rodando', () => {
    sim.estado = { ...sim.estado, sincronizando: true, progresso: 0.42, carga: { ...CARGA_VAZIA, entidade: 'pedido', modulo: 'vendedor', total: 10, concluidas: 4 } };
    expect(redireciona(montar())).toBe(false);
    sim.estado = { ...sim.estado, liberado_em: LIBERADO, pendentes: ['produto'] };
    expect(redireciona(montar())).toBe(true);
  });

  it('motor sem `liberado_em` (sem a peça): como antes, só a carga completa libera', () => {
    sim.estado = { ...sim.estado, sincronizando: true, progresso: 0.8 };
    expect(redireciona(montar())).toBe(false);
  });

  it('aberta pelo indicador das abas (detalhe): mostra a carga e não volta sozinha', () => {
    sim.params = { detalhe: '1' };
    sim.estado = { ...sim.estado, sincronizando: true, progresso: 0.63, liberado_em: LIBERADO, pendentes: ['produto'], carga: { ...CARGA_VAZIA, entidade: 'produto', modulo: 'catalogo', total: 10, concluidas: 6 } };
    const html = montar();
    expect(redireciona(html)).toBe(false);
    expect(html).toContain('entrada-etapa-5-atual');
  });
});

describe('Carga na tela de entrada — etapas sem nome técnico (R-20261102-090915, T-0172)', () => {
  it('em nenhuma entidade do motor aparece entidade ou módulo; aparecem "Olá", "Etapa n de N · nome" e o percentual', () => {
    expect(ENTIDADES).toEqual(expect.arrayContaining(['cliente_condicao', 'cliente_tabela_preco', 'historico_compra', 'indicador_diario', 'pedido_evento']));
    for (const entidade of ENTIDADES) {
      sim.estado = { ...ESTADO_INICIAL, sincronizando: true, etapa: entidade, progresso: 0.5, carga: { ...CARGA_VAZIA, entidade, modulo: 'core', total: 10, concluidas: 5 } };
      const html = montar();
      semNomeTecnico(html);
      expect(rotuloLeitor(html)).toMatch(/^Etapa \d de \d · [A-ZÀ-Ú]/);
      expect(texto(html)).toMatch(/Etapa \d de \d · [A-ZÀ-Ú]/);
      expect(texto(html)).toContain('Olá, Lucas');
      expect(texto(html)).toContain('50%');
    }
  }, 120_000); // renderiza todas as entidades do motor: com a máquina carregada (bundle, outros agentes) passa de 30 s

  it('Campo: etapa atual pelo módulo em curso; as anteriores feitas e as seguintes a fazer', () => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.4, carga: { ...CARGA_VAZIA, entidade: 'produto', modulo: 'catalogo', total: 10, concluidas: 4 } };
    const html = montar();
    // MC-0088 (manual da marca §4): a linha da barra mostra a etapa, como na entrada aprovada
    // RN-CORE-48 revista (ADR 0054): o catálogo é a última etapa
    expect(rotuloLeitor(html)).toBe('Etapa 5 de 5 · Catálogo e preços');
    expect(texto(html)).toContain('Etapa 5 de 5 · Catálogo e preços');
    expect(html).toContain('entrada-etapa-4-feita');
    expect(html).toContain('entrada-etapa-5-atual');
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.2, carga: { ...CARGA_VAZIA, entidade: 'cliente', modulo: 'core', total: 10, concluidas: 2 } };
    const inicio = montar();
    expect(inicio).toContain('entrada-etapa-2-atual');
    expect(inicio).toContain('entrada-etapa-5-pendente');
  });

  it('sem frase sobre o que o app faz por trás (só o nome da etapa e o percentual)', () => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.2, carga: { ...CARGA_VAZIA, retomada: true } };
    expect(texto(montar())).not.toMatch(/Mantenha o app aberto|Continuando de onde parou|Preparando|Estamos deixando/);
  });

  it('RN-PRO-01 (RD-0240): o promotor não vê etapa de pedido mesmo com o módulo vendedor ativo', () => {
    sim.perfil = 'promotor';
    sim.variante = 'campo';
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.4, carga: { ...CARGA_VAZIA, entidade: 'produto', modulo: 'catalogo', total: 10, concluidas: 4 } };
    const html = montar();
    expect(rotuloLeitor(html)).toBe('Etapa 4 de 4 · Catálogo e preços');
    expect(texto(html)).toContain('Etapa 4 de 4 · Catálogo e preços');
    expect(html).toContain('entrada-etapa-4-atual');
    expect(html).not.toMatch(/entrada-etapa-5-/);
    expect(texto(html)).not.toMatch(/pedido/i);
  });

  it('Gestão: etapas da equipe', () => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.2 };
    sim.perfil = 'supervisor';
    sim.variante = 'gestao';
    const gestao = texto(montar());
    expect(gestao).toContain('Equipe');
    expect(gestao).toContain('Aprovações');
    expect(gestao).not.toMatch(/Clientes e rota/);
  });

  it('retomada: a barra parte do que já estava gravado', () => {
    sim.estado = {
      ...ESTADO_INICIAL,
      sincronizando: true,
      etapa: 'cliente_condicao',
      progresso: 0.6,
      carga: { entidade: 'cliente_condicao', modulo: 'core', concluidas: 6, total: 10, paginas: 3, retomada: true },
    };
    const html = montar();
    // 60% gravado + metade da fatia da entidade em andamento (3 páginas de ~6)
    expect(texto(html)).toContain('65%');
    semNomeTecnico(html);
  });
});

describe('Carga na tela de entrada — parou (T-0172)', () => {
  it('erro com a lista: "A sincronização parou", "Tentar de novo" e "Trocar usuário"; o detalhe técnico não aparece', () => {
    sim.estado = { ...ESTADO_INICIAL, erro: 'HTTP 500: falha ao puxar cliente_condicao (código SYNC_PULL)', carga: { ...CARGA_VAZIA, entidade: 'cliente_condicao', modulo: 'core' } };
    const html = montar();
    semNomeTecnico(html);
    // RD-0239: a lista já marca a etapa que parou; o erro não repete o número
    expect(texto(html)).toContain('A sincronização parou');
    expect(texto(html)).not.toMatch(/etapa \d de \d/);
    expect(html).toContain('data-testid="tentar-de-novo"');
    expect(texto(html)).toContain('Trocar usuário');
    // a lista continua, com a etapa que parou marcada
    expect(html).toContain('entrada-etapa-2-parou');
    expect(texto(html)).not.toContain('HTTP 500');
    expect(texto(html)).not.toContain('SYNC_PULL');
    expect(redireciona(html)).toBe(false);
  });

  it('sem sinal: "Sem internet" e nova tentativa sem chave manual', () => {
    sim.estado = { ...ESTADO_INICIAL, erro: 'Sem sinal: a sincronização fica para quando a conexão voltar.' };
    const semSinal = montar();
    expect(texto(semSinal)).toContain('Sem internet');
    expect(semSinal).toContain('entrada-etapa-1-parou');
    expect(semSinal).not.toContain('desligar-sem-sinal');
    expect(semSinal).toContain('data-testid="tentar-de-novo"');
    expect(texto(semSinal)).not.toContain('Desligar');
  });
});

describe('Carga na tela de entrada — aviso e "Você sabia?" (T-0181, spec carga-aviso-frases §1)', () => {
  const AVISO = 'Baixando os dados do servidor. Não desligue.';

  it('aviso com o texto literal durante a carga (estado 4) e no 100% (estado 5)', () => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.4 };
    const durante = montar();
    expect(durante).toContain('data-testid="carga-aviso"');
    expect(texto(durante)).toContain(AVISO);
    // acima da barra, na ordem da tela
    expect(durante.indexOf('carga-aviso')).toBeLessThan(durante.indexOf('entrada-etapa"'));
    sim.estado = { ...ESTADO_INICIAL, sincronizando: false, etapa: 'Pronto', progresso: 1, sincronizado_em: '2026-11-02T13:09:00.000Z' };
    expect(texto(montar())).toContain(AVISO);
  });

  it('no erro (estado 6) o aviso e o "Você sabia?" saem', () => {
    sim.estado = { ...ESTADO_INICIAL, erro: 'HTTP 500' };
    const html = montar();
    expect(html).not.toContain('carga-aviso');
    expect(html).not.toContain('carga-frase');
    expect(texto(html)).not.toContain('Não desligue');
  });

  it('"Você sabia?" com a lâmpada e a frase; título e frase lidos juntos; a fonte não aparece', () => {
    const html = renderToStaticMarkup(createElement(FraseCarga, { variante: 'campo', texto: 'O lavrado é a savana de Roraima.', linhas: 2 }));
    expect(texto(html)).toBe('Você sabia? O lavrado é a savana de Roraima.');
    expect(html).toContain('<i>');
    expect(html).not.toMatch(/https?:|Fonte|ISA|IBGE/);
  });

  it('frase sem reticências: desenhada sem corte, medida na tela e escondida até a medida confirmar que coube', () => {
    for (const linhas of [1, 2] as const) {
      const html = renderToStaticMarkup(createElement(FraseCarga, { variante: 'gestao', texto: 'O lavrado é a savana de Roraima.', linhas }));
      expect(html).not.toContain('data-linhas');
      expect(html).toMatch(/data-testid="carga-frase-texto" data-mede="sim"/);
      expect(html).toMatch(/data-testid="carga-frase" aria-hidden="true"/);
    }
  });

  it('aviso nunca cortado: sem limite de linhas (com fonte grande quebra em 2)', () => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.4 };
    expect(montar()).toMatch(/<span data-testid="carga-aviso">/);
  });
});

describe('Antes do login, aviso e "Você sabia?" não aparecem (T-0181, estados 1 a 3 da entrada-sync)', () => {
  const SRC = fileURLToPath(new URL('..', import.meta.url));
  /** Os .tsx de produção do shell (sem os testes). */
  function arquivosTsx(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? arquivosTsx(join(dir, e.name)) : e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx') ? [join(dir, e.name)] : [],
    );
  }
  const semCarga = (html: string) => {
    expect(html).not.toContain('carga-aviso');
    expect(html).not.toContain('carga-frase');
    expect(texto(html)).not.toMatch(/Não desligue|Você sabia/);
  };

  it.each(['campo', 'gestao'] as const)('%s conserva o logo negativo e os ícones claros da abertura até a carga e o erro', (variante) => {
    sim.variante = variante;
    sim.perfil = variante === 'campo' ? 'vendedor' : 'supervisor';
    const abertura = renderToStaticMarkup(createElement(TelaEntrada, { variante, sobreposta: true }));
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.4 };
    const carga = montar();
    expect(carga).toContain('entrada-pct');
    sim.estado = { ...ESTADO_INICIAL, erro: 'Sem sinal' };
    const erro = montar();
    expect(carga).not.toContain('carga-acoes');
    expect(carga).not.toContain('entrada-erro-rolagem');
    expect(erro).toMatch(/<article data-testid="entrada-erro-rolagem">.*entrada-saudacao.*entrada-erro.*carga-acoes.*<\/article>/);
    expect(erro).toMatch(/<section data-testid="carga-acoes">.*tentar-de-novo.*trocar-usuario.*<\/section>/);
    expect(erro.match(/data-escuro="false"/g)).toHaveLength(2);
    for (const html of [abertura, carga, erro]) {
      expect(html).toContain('data-negativo="true"');
      expect(html).toContain('data-status="light"');
    }
  });

  it('estado 1 (abertura sem nada a fazer): só o nome do app no rodapé', () => {
    for (const variante of ['campo', 'gestao'] as const) {
      const html = renderToStaticMarkup(createElement(TelaEntrada, { variante, sobreposta: true, nomeDoApp: 'Macuxi Campo' }));
      expect(html).toContain('entrada-nome-do-app');
      semCarga(html);
    }
  });

  it('estado 2 (antes do login, com o que fazer): "Atualizando o app" e "Conferindo o servidor" só com a barra', () => {
    for (const barra of [
      { rotulo: ROTULO_ATUALIZANDO, pct: 30 },
      { rotulo: ROTULO_SERVIDOR, pct: null },
    ]) {
      const html = renderToStaticMarkup(createElement(TelaEntrada, { variante: 'campo', sobreposta: true, barra }));
      expect(texto(html)).toContain(barra.rotulo);
      semCarga(html);
    }
  });

  it('só a carga depois do login (tela-carga.tsx) monta o aviso e o "Você sabia?": abertura e login (estados 1 a 3) não', () => {
    const usam = arquivosTsx(SRC)
      .filter((f) => /<(AvisoCarga|FraseCarga)\b/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(SRC.length).replaceAll('\\', '/'));
    expect(usam).toEqual(['components/tela-carga.tsx']);
  });
});

describe('Carga na tela de entrada — logo da empresa (T-0182, variação A)', () => {
  beforeEach(() => {
    sim.estado = { ...ESTADO_INICIAL, sincronizando: true, progresso: 0.2 };
  });

  it('sem logo guardada: igual a hoje (só o logo Macuxi, sem filete nem placa)', () => {
    sim.empresa = { nome: 'Exemplo Norte', logo: null, soLogoDoCliente: false };
    const html = montar();
    expect(html).not.toContain('entrada-com-logo-cliente');
    expect(html).not.toContain('entrada-logo-cliente');
  });

  it('Campo com logo: a linha Macuxi · filete · placa sem borda (Azul noite), lida como "Logo da <nome fantasia>"', () => {
    sim.empresa = { nome: 'Exemplo Norte', logo: { uri: 'file:///docs/empresa/t1/logo-abc.png', proporcao: 2.5 }, soLogoDoCliente: false };
    const html = montar();
    expect(html).toContain('data-testid="entrada-com-logo-cliente"');
    expect(html).toMatch(/data-testid="entrada-logo-cliente"[^>]*src="file:\/\/\/docs\/empresa\/t1\/logo-abc.png"/);
    expect(html).toContain('aria-label="Logo da Exemplo Norte"');
    expect(html).toContain('data-borda="false"');
    // o resto da tela não muda
    expect(texto(html)).toContain('Olá, Lucas');
    expect(html).toContain('entrada-etapa-1-atual');
  });

  it('Gestão com logo: a placa mantém o contraste sem borda sobre o Azul noite', () => {
    sim.variante = 'gestao';
    sim.perfil = 'supervisor';
    sim.empresa = { nome: 'Exemplo Norte', logo: { uri: 'file:///x.png', proporcao: 1 }, soLogoDoCliente: false };
    expect(montar()).toContain('data-borda="false"');
  });

  it('item 15: logomarca do Macuxi oculta e a logo guardada: só a placa do cliente, sem o logo Macuxi nem o filete', () => {
    sim.empresa = { nome: 'Exemplo Norte', logo: { uri: 'file:///x.png', proporcao: 2 }, soLogoDoCliente: true };
    const html = montar();
    expect(html).toContain('data-testid="entrada-so-logo-cliente"');
    expect(html).toContain('aria-label="Logo da Exemplo Norte"');
    expect(html).not.toContain('entrada-com-logo-cliente');
    // o logo Macuxi é o único SvgXml da tela
    expect(html).not.toContain('<svg');
    expect(texto(html)).toContain('Olá, Lucas');
  });

  it('item 15: sem a chave, o logo Macuxi continua na linha', () => {
    sim.empresa = { nome: 'Exemplo Norte', logo: { uri: 'file:///x.png', proporcao: 2 }, soLogoDoCliente: false };
    expect(montar()).toContain('<svg');
  });
});
