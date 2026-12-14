/**
 * T-0140 (teste de campo de 08/11 à noite, branch claude/relaxed-johnson-w2afvp aplicado à mão) — o que dá para provar sem
 * aparelho: (A) "Novo pedido" não fecha mais o app, pela ficha, pela Rota e pelo Catálogo; (B) o link do recado só navega para
 * tela que o perfil tem (RN-CORE-23; regra única do SDK `linkInternoNavegavel` desde a RD-0032). Sem banco: roda local e no CI.
 * Matriz e roteiro do aparelho: docs/testes/T-0140.md.
 *
 * (B) desde o 8b79045 (T-0170; D2, R-20261113-054158; RD-0249) o cartão Recados saiu do Início e o recado ficou só no sino:
 * `destinoDaNotificacao` e `recadosDoInicio` (apps/mobile/src/lib/inicio.ts) foram apagados. Hoje o toque no recado mora no Core,
 * em três entradas: o balão do sino (`BalaoRecadosETarefas`), a tela "Recados e tarefas" e a central antiga (`TelaNotificacoes`);
 * as três chamam `destinoDaNotificacao(n, (c) => visao.pagina(c) !== null)` (#722, RN-CORE-80: o aviso de versão do app abre
 * /atualizar-app; o resto vai a `linkInternoNavegavel`). O shell só abre o balão, o "Ver todos"
 * (`destinoVerTodos`) e a tarefa (`destinoDaTarefa`), em apps/mobile/src/lib/sino.ts.
 * Convenção (a de kit-piloto-t0162.test.ts): `it` = vale hoje; `it.fails` = desvio aberto D-T0140-n (fica vermelho quando
 * corrigido e vira `it` no mesmo commit).
 * - D-T0140-1 (modulo-core, balao-recados-e-tarefas.tsx): corrigido no #1230 com `else onVerTodos();` no `abrir` do balão,
 *   levando recado sem destino interno na visão (ex.: /m/rota no Gestão, /m/core-rota) para a central ("Recados e tarefas").
 *
 * (A) A causa era hook depois de `return` antecipado no `OrderEditor` (o 1º render saía em "Cliente não encontrado", o 2º chamava
 * mais hooks e o React lançava; sem tela de erro no build, o Android fechava o app). As telas importam react-native e não
 * renderizam no Node; a prova é o ESLint REAL do repositório (eslint.config.mjs → packages/config, `react-hooks/rules-of-hooks`)
 * sobre as telas do lote, mais a prova de que a regra pega o defeito original. As três entradas (ficha, check-in da Rota e
 * Catálogo) chamam a mesma `irParaNovoPedido` (modules/vendedor/app/rotas.ts), com o roteador simulado.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ESLint } from 'eslint';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const empurrados: string[] = [];
vi.mock('expo-router', () => ({
  router: {
    push: (h: string) => empurrados.push(h),
    navigate: (h: string) => empurrados.push(h),
    replace: (h: string) => empurrados.push(h),
  },
}));

import { caminhoDoLinkInterno as caminhoDoLink, linkInternoNavegavel as linkNavegavel } from '@macuxi/platform-sdk';
import { destinoDaTarefa, destinoVerTodos } from '../../apps/mobile/src/lib/sino';
import { destinoDaNotificacao } from '../../modules/core/app/lib/destino-notificacao';
import { CAMINHO_NOVO_PEDIDO, hrefNovoPedido, irParaNovoPedido } from '../../modules/vendedor/app/rotas';
import { CHECKIN_NA_FICHA, SO_ORCAMENTO } from './apoio/estado-prs';

const RAIZ = join(__dirname, '..', '..');
const ler = (rel: string) => readFileSync(join(RAIZ, rel), 'utf8');

// ---------------------------------------------------------------- (A) Novo pedido sem fechar o app
/** Telas tocadas pelo lote e as que levam ao Novo pedido (ficha, Rota, Catálogo), mais as telas de erro do shell. */
const TELAS_DO_LOTE = [
  'modules/vendedor/app/screens/new-order-screen.tsx',
  'modules/vendedor/app/screens/order-detail-screen.tsx',
  'modules/vendedor/app/screens/orders-screen.tsx',
  'modules/core/app/telas/cliente.tsx',
  'modules/core/app/telas/rota.tsx',
  'modules/core/app/telas/notificacoes.tsx',
  'modules/core/app/components/open-visit-bar.tsx',
  'modules/core/app/components/visit-sheets.tsx',
  'modules/core/app/components/checkin-sheet.tsx',
  'modules/catalogo/app/telas/catalogo.tsx',
  'modules/catalogo/app/telas/comum.tsx',
  'apps/mobile/src/components/tela-de-erro.tsx',
  'apps/mobile/src/app/_layout.tsx',
  'apps/mobile/src/app/(tabs)/index.tsx',
  'apps/mobile/src/app/(tabs)/m/[...caminho].tsx',
  'apps/mobile/src/app/profile.tsx',
];

const eslint = new ESLint({ cwd: RAIZ });

describe('T-0140 A — Novo pedido sem fechar o app (regra dos hooks, RF-VEN-05)', () => {
  it('A1. a regra `react-hooks/rules-of-hooks` está ligada como ERRO nas telas (.tsx) pela configuração real do repositório', async () => {
    for (const f of ['modules/vendedor/app/screens/new-order-screen.tsx', 'modules/core/app/telas/cliente.tsx', 'apps/mobile/src/app/_layout.tsx']) {
      const cfg = (await eslint.calculateConfigForFile(join(RAIZ, f))) as { rules?: Record<string, unknown> };
      const r = cfg.rules?.['react-hooks/rules-of-hooks'];
      expect(Array.isArray(r) ? r[0] : r, f).toBe(2);
    }
  });

  it('A2. a regra pega o defeito original: hook depois do `return` antecipado ("Cliente não encontrado") é erro de lint', async () => {
    const defeito = `
      import { useMemo, useState } from 'react';
      export function OrderEditor({ customerId, clientes }: { customerId: string; clientes: string[] }) {
        const [aba] = useState('venda');
        if (!clientes.includes(customerId)) return null; // 1º render: carga ainda vazia
        const total = useMemo(() => aba.length, [aba]); // 2º render: hook a mais → o React lança
        return total;
      }`;
    const [r] = await eslint.lintText(defeito, { filePath: join(RAIZ, 'modules/vendedor/app/screens/__sintetico-t0140.tsx') });
    expect(r!.messages.filter((m) => m.ruleId === 'react-hooks/rules-of-hooks').length).toBeGreaterThan(0);
  });

  it('A3. nenhuma violação da regra dos hooks no Novo pedido, no detalhe, na ficha, na Rota, no Catálogo e nas telas de erro', async () => {
    const resultados = await eslint.lintFiles(TELAS_DO_LOTE.map((f) => join(RAIZ, f)));
    const violacoes = resultados.flatMap((r) => r.messages.filter((m) => m.ruleId === 'react-hooks/rules-of-hooks').map((m) => `${r.filePath}:${m.line} ${m.message}`));
    expect(violacoes).toEqual([]);
    expect(resultados).toHaveLength(TELAS_DO_LOTE.length);
  }, 120_000);

  it('A4. o editor espera a carga do aparelho antes de decidir "Cliente não encontrado" (o 1º render não sai cedo)', () => {
    const editor = ler('modules/vendedor/app/screens/new-order-screen.tsx');
    const corpo = editor.slice(editor.indexOf('function OrderEditor('));
    const espera = corpo.indexOf('if (!app.carregado) return <Loading />;');
    expect(espera).toBeGreaterThan(0);
    expect(corpo.indexOf('titulo="Cliente não encontrado"')).toBeGreaterThan(espera);
  });

  describe('A5. as três entradas abrem a MESMA tela pela mesma rota (`irParaNovoPedido`)', () => {
    beforeEach(() => {
      empurrados.length = 0;
    });
    const C = '11111111-1111-4111-8111-111111111111';
    const V = '22222222-2222-4222-8222-222222222222';
    const S = '33333333-3333-4333-8333-333333333333';

    it('ficha do cliente (slot cliente.acoes): /m/novo-pedido?customerId=…', () => {
      irParaNovoPedido({ customerId: C });
      expect(empurrados).toEqual([`/m/novo-pedido?customerId=${C}`]);
    });
    it('com atendimento aberto (ficha aberta pela Rota): leva a visita e a parada', () => {
      irParaNovoPedido({ customerId: C, visitId: V, stopId: S });
      expect(empurrados).toEqual([`/m/novo-pedido?customerId=${C}&visitId=${V}&stopId=${S}`]);
    });
    it('sem cliente: /m/novo-pedido (abre o seletor de cliente, não o editor; era a entrada do Catálogo antes do R-20261114-151000)', () => {
      irParaNovoPedido({ customerId: undefined });
      expect(empurrados).toEqual(['/m/novo-pedido']);
    });
    it('o caminho é a página `novo-pedido` registrada no manifesto do shell e o link é navegável', () => {
      for (const h of [hrefNovoPedido({ customerId: C }), hrefNovoPedido({ customerId: C, visitId: V, stopId: S }), hrefNovoPedido()]) {
        expect(caminhoDoLink(h)).toBe(CAMINHO_NOVO_PEDIDO);
        expect(linkNavegavel(h)).toBe(h);
      }
      expect(ler('modules/vendedor/app/index.ts')).toMatch(/\{ id: 'novo-pedido', caminho: 'novo-pedido',[^}]*componente: NewOrderScreen \}/);
    });
    it('as extensões usam a mesma função: ficha e check-in (cliente.acoes) e Catálogo (produto.acoes)', () => {
      const idx = ler('modules/vendedor/app/index.ts');
      expect(idx).toContain("abrir: (ctx) => irParaNovoPedido({ customerId: ctx.clienteId, visitId: ctx.visitaId ?? undefined, stopId: ctx.paradaId ?? undefined, origem: 'cliente' })");
      // R-20261114-151000 (Catálogo só para consulta): com o PR do Vendedor, o Catálogo abre a folha do orçamento e não o novo
      // pedido; isso é conferido em tests/modulos/catalogo-so-consulta-r20261114.test.ts. Aqui ficam a ficha e o check-in.
      if (!SO_ORCAMENTO) expect(idx).toMatch(/slot: 'produto\.acoes'[\s\S]*?irParaNovoPedido\(origem \?\? \{ customerId: ctx\.clienteId \?\? undefined \}\)/);
      const ficha = ler('modules/core/app/telas/cliente.tsx');
      const folha = ler('modules/core/app/components/checkin-sheet.tsx');
      if (CHECKIN_NA_FICHA) {
        // PR #258 (R-20261114-150000/150500): a folha do check-in não oferece mais "Novo pedido"; o rodapé dela só fecha e volta à
        // ficha (`checkin-abrir-ficha`) e o único "+ Novo pedido" é o do rodapé da ficha, com o contexto (visita aberta incluída)
        expect(folha).toMatch(/onPress: onClose, testID: 'checkin-abrir-ficha'/);
        expect(folha).not.toMatch(/checkin-new-order|AcaoDaFolha|\bacao\b|rotulo="[^"]*Novo pedido/);
        expect(ficha).not.toMatch(/checkin-new-order|acaoDestaque/);
        expect(ficha.slice(ficha.indexOf('<CheckinSheet'))).not.toMatch(/\bacao=/);
        expect(ficha).toMatch(/(acoesDoRodapeCliente\(acoes\)|acoesRodape)\.map\([\s\S]*?onPress=\{\(\) => a\.payload\.abrir\(contexto\)\}/);
      } else {
        // até o #258: a folha do check-in (aberta pela Rota) chama a MESMA ação de destaque da ficha, com a visita recém-aberta
        expect(ficha).toMatch(/testID: 'checkin-new-order'[\s\S]*?acaoDestaque\.payload\.abrir\(\{ \.\.\.contexto, visitaId \}\)/);
      }
      // Campo v1.0.16 item 8 (RD-4): o título da origem é a constante TITULO_DA_ROTA do domain ('Rota'), não mais o texto fixo
      // 'Rota de hoje' nem o título que mudava com o filtro (tituloDaRota, do #385)
      const rota = ler('modules/core/app/telas/rota.tsx');
      expect(rota).toMatch(/import \{[^}]*\bTITULO_DA_ROTA\b[^}]*\} from '\.\.\/\.\.\/domain'/);
      expect(rota).toContain('abrirCliente(s.customer.id, TITULO_DA_ROTA, true)');
      expect(rota).not.toMatch(/\btituloDaRota\b|'Rota de hoje'/);
    });
    it('a tela decide editor × seletor só pelo `customerId` e remonta o editor por cliente (chave)', () => {
      const tela = ler('modules/vendedor/app/screens/new-order-screen.tsx');
      expect(tela).toContain('if (!customerId) return <CustomerPicker />;');
      // T-0187: + `emNomeLivre` na chave (novo pedido em nome aberto pela ficha do cliente no Gestão); RN-VEN-48: + `rascunhoId` (cada pedido salvo do cliente remonta o editor)
      expect(tela).toMatch(/<OrderEditor key=\{`\$\{customerId\}:\$\{editId \?\? ''\}:(\$\{rascunhoId \?\? ''\}:)?\$\{vendedorId \?\? ''\}(:\$\{emNomeLivre \? 'livre' : ''\})?`\}/);
    });
  });
});

// ---------------------------------------------------------------- (B) links do recado
/**
 * Páginas do Campo de um vendedor (manifesto real: rota é só do Campo) e do Gestão (sem rota). Recados e tarefas, tarefa e
 * notificações existem nos dois (modules/core/app/index.ts, conferido no B3).
 */
const PAGINAS_CAMPO = new Set(['rota', 'cliente', 'clientes', 'notificacoes', 'recados-e-tarefas', 'tarefa', 'metas', 'pedidos', 'pedido', 'novo-pedido', 'catalogo']);
const PAGINAS_GESTAO = new Set(['notificacoes', 'recados-e-tarefas', 'tarefa', 'cliente', 'pedidos', 'pedido', 'novo-pedido', 'equipe']);
const LINKS: Array<string | null | undefined> = [
  '/m/rota',
  '/m/core-rota', // o link gravado no seed antes da T-0140 (tela que não existe)
  '/m/pedido?id=00000000-0000-4000-8000-000000000001',
  '/m/rota#topo',
  '/m/notificacoes',
  '/m/novo-pedido?customerId=abc',
  '/m/promotor-loja', // tela de outro perfil
  '/m/',
  '/m/Rota',
  '/rota',
  'https://exemplo.com/m/rota',
  'javascript:alert(1)',
  '//m/rota',
  ' /m/rota',
  '',
  null,
  undefined,
];
/** A central de hoje: "Recados e tarefas" (o "Ver todos" do sino), que substitui a caixa de notificações. */
const CENTRAL = '/m/recados-e-tarefas';

const BALAO = 'modules/core/app/telas/recados-e-tarefas/balao-recados-e-tarefas.tsx';
const TELA_RECADOS = 'modules/core/app/telas/recados-e-tarefas/tela-recados-e-tarefas.tsx';
const NOTIFICACOES = 'modules/core/app/telas/notificacoes.tsx';
/** Desde o #722 (T-0195, RN-CORE-80) as três entradas chamam `destinoDaNotificacao`, que chama a regra do SDK. */
const DESTINO_NOTIFICACAO = 'modules/core/app/lib/destino-notificacao.ts';
/** As três entradas do toque no recado e o caminho com que cada uma importa `destinoDaNotificacao`. */
const ENTRADAS = [
  [BALAO, '../../lib/destino-notificacao'],
  [TELA_RECADOS, '../../lib/destino-notificacao'],
  [NOTIFICACOES, '../lib/destino-notificacao'],
] as const;

/** Corpo da função `abrir` da tela (de `const abrir =` até o `};` que a fecha). Falha alto se sumir, para o `it.fails` não passar por erro de leitura. */
function corpoDoAbrir(rel: string): string {
  const fonte = ler(rel);
  const inicio = fonte.indexOf('const abrir = (');
  if (inicio < 0) throw new Error(`${rel} sem \`const abrir = (\`: atualize os casos B do T-0140`);
  return fonte.slice(inicio, fonte.indexOf('\n  };', inicio));
}

describe('T-0140 B — link do recado: só abre tela que o perfil tem; senão, a central (RN-CORE-23, regra única do SDK)', () => {
  for (const [app, paginas] of [
    ['Campo', PAGINAS_CAMPO],
    ['Gestão', PAGINAS_GESTAO],
  ] as const) {
    const telaExiste = (c: string) => paginas.has(c);
    it.each(LINKS.map((l) => [JSON.stringify(l), l] as const))(`B1 ${app}: %s — a regra do SDK só devolve link interno de tela da visão`, (_n, link) => {
      // as três entradas chamam assim (B4, via `destinoDaNotificacao`): `linkInternoNavegavel(link ?? null, (c) => visao.pagina(c) !== null)`
      const destino = linkNavegavel(link ?? null, telaExiste);
      expect(destino).toBe(linkNavegavel(link, telaExiste)); // null e undefined decidem igual
      if (destino) {
        // nunca navega para fora do app nem para tela que o perfil não tem; o link sai como veio
        expect(destino).toBe(link);
        expect(destino.startsWith('/m/')).toBe(true);
        expect(telaExiste(caminhoDoLink(destino)!)).toBe(true);
      } else {
        // sem destino, quem chama fica na central (ou vai para ela via `onVerTodos()` no balão: D-T0140-1, #1230)
        expect(link == null || caminhoDoLink(link) === null || !telaExiste(caminhoDoLink(link)!)).toBe(true);
      }
    });
  }

  it('B2. sem `telaExiste`, a regra aceita exatamente os links com caminho interno (`caminhoDoLinkInterno`), e o shell não tem cópia', () => {
    for (const l of LINKS) {
      expect(caminhoDoLink(l) === null, String(l)).toBe(linkNavegavel(l) === null);
      if (linkNavegavel(l)) expect(linkNavegavel(l), String(l)).toBe(l);
    }
    // 8b79045 (RD-0249): `destinoDaNotificacao` e `recadosDoInicio` saíram de apps/mobile/src/lib/inicio.ts junto com o cartão
    expect(ler('apps/mobile/src/lib/inicio.ts')).not.toMatch(/destinoDaNotificacao|recadosDoInicio|linkInternoNavegavel/);
    expect(ler('apps/mobile/src/components/sino.tsx')).not.toContain('destinoDaNotificacao');
  });

  it('B3. casos do relato: /m/core-rota não abre tela (fica na central); /m/rota abre a Rota no Campo e não abre no Gestão', () => {
    const campo = (c: string) => PAGINAS_CAMPO.has(c);
    const gestao = (c: string) => PAGINAS_GESTAO.has(c);
    // o destino que a central "Recados e tarefas" e a central antiga dão ao toque: o link, ou continuar na central
    const naCentral = (link: string, telaExiste: (c: string) => boolean) => linkNavegavel(link, telaExiste) ?? CENTRAL;
    expect(naCentral('/m/core-rota', campo)).toBe(CENTRAL);
    expect(naCentral('/m/core-rota', gestao)).toBe(CENTRAL);
    expect(naCentral('/m/rota', campo)).toBe('/m/rota');
    expect(naCentral('/m/rota', gestao)).toBe(CENTRAL);
    expect(caminhoDoLink('/m/pedido?id=1#x')).toBe('pedido');
    // manifesto real: a Rota é só do Campo; a central e a tarefa existem nos dois apps
    const manifesto = ler('modules/core/app/index.ts');
    expect(manifesto).toMatch(/\{ id: 'rota', caminho: 'rota',[^}]*apps: \['campo'\]/);
    expect(manifesto).toMatch(/\{ id: 'recados-e-tarefas', caminho: 'recados-e-tarefas',[^}]*apps: \['campo', 'gestao'\]/);
    expect(manifesto).toMatch(/\{ id: 'tarefa', caminho: 'tarefa',[^}]*apps: \['campo', 'gestao'\]/);
    expect(manifesto).toMatch(/\{ id: 'notificacoes', caminho: 'notificacoes',[^}]*apps: \['campo', 'gestao'\]/);
    // o "Ver todos" do sino leva à central de hoje quando ela existe; senão, à antiga
    expect(destinoVerTodos(campo)).toBe(CENTRAL);
    expect(destinoVerTodos(gestao)).toBe(CENTRAL);
    expect(destinoVerTodos((c) => c === 'notificacoes')).toBe('/m/notificacoes');
    expect(destinoDaTarefa('a b/c')).toBe('/m/tarefa?id=a%20b%2Fc');
  });

  it('B4. o toque no recado passa pela visão do perfil nas três entradas do Core (balão, Recados e tarefas, central antiga); o Início não tem mais recado', () => {
    // #722 (T-0195, RN-CORE-80): as três entradas chamam `destinoDaNotificacao`; o aviso de versão do app abre /atualizar-app
    for (const [rel, de] of ENTRADAS) {
      const fonte = ler(rel);
      expect(fonte, rel).toContain(`import { destinoDaNotificacao } from '${de}';`);
      expect(fonte, rel).not.toMatch(/linkInternoNavegavel/); // sem cópia nem atalho para a regra fora de `destinoDaNotificacao`
      expect(corpoDoAbrir(rel), rel).toMatch(/destinoDaNotificacao\((\w+\.notificacao|n), \(c\) => visao\.pagina\(c\) !== null\)/);
    }
    // a regra do link continua a ÚNICA do SDK (RD-0032), sem cópia própria
    const destino = ler(DESTINO_NOTIFICACAO);
    expect(destino).toContain("import { linkInternoNavegavel } from '@macuxi/platform-sdk';");
    // comportamento: o aviso de versão (sistema/app_versao_nova, sem link) abre /atualizar-app; o resto segue a regra do SDK
    const campo = (c: string) => PAGINAS_CAMPO.has(c);
    const gestao = (c: string) => PAGINAS_GESTAO.has(c);
    expect(destinoDaNotificacao({ tipo: 'sistema', subtipo: 'app_versao_nova' }, gestao)).toBe('/atualizar-app');
    expect(destinoDaNotificacao({ tipo: 'recado', subtipo: 'app_versao_nova', link: null }, campo)).toBeNull();
    for (const l of LINKS) {
      expect(destinoDaNotificacao({ tipo: 'recado', link: l }, campo), String(l)).toBe(linkNavegavel(l ?? null, campo));
      expect(destinoDaNotificacao({ tipo: 'recado', link: l }, gestao), String(l)).toBe(linkNavegavel(l ?? null, gestao));
    }
    // 8b79045 (D2, RD-0249): o Início só mostra o sino; o recado não tem mais cartão nem navegação própria no Início
    const inicio = ler('apps/mobile/src/app/(tabs)/index.tsx');
    expect(inicio).not.toMatch(/<Recados\b|destinoDaNotificacao|recadosDoInicio/);
    // o shell entrega ao balão o "Ver todos" pela visão do usuário
    expect(ler('apps/mobile/src/components/sino.tsx')).toContain('destinoVerTodos((c) => visao.pagina(c) !== null)');
  });

  it('B4a. Campo e Gestão mantêm um único sino com o contraste da superfície que o recebe', () => {
    const inicio = ler('apps/mobile/src/app/(tabs)/index.tsx');
    const moldura = ler('modules/core/app/telas/inicio/moldura-inicio.tsx');
    const painelClaro = moldura.includes('<View style={[layoutCabecalho(insets.top), s.faixa]}>');
    const saudacaoDoCore = inicio.includes('saudacao={saudacaoComNome(inicio.saudacao, nome)}');
    const contraste = saudacaoDoCore ? 'sobreFaixa={false}' : 'sobreFaixa';
    expect(inicio.includes('saudacao={nomeado(inicio.saudacao, firstName(nome))}')).toBe(!saudacaoDoCore);
    for (const tela of ['InicioCampo', 'InicioGestao']) {
      const corpo = new RegExp(`function ${tela}\\(\\) \\{([\\s\\S]*?)\\n\\}`).exec(inicio)?.[1] ?? '';
      expect(corpo.match(/<Sino\b[^>]*>/g), tela).toEqual([`<Sino testID="inicio-sino" ${contraste} />`]);
      expect(corpo, tela).toContain(tela === 'InicioCampo' ? '<TelaInicioCampo' : '<MolduraInicio');
    }
    // No Campo o sino do provedor tem preferência sobre o fornecido pela tela.
    const campo = ler('modules/core/app/telas/inicio/tela-inicio-campo.tsx');
    expect(campo).toContain('<MolduraInicio');
    expect(campo).toContain('sino={sinoDoCabecalho ?? sino?.(v.sino.total)}');
    const provedor = ler('apps/mobile/src/app/(tabs)/_layout.tsx');
    expect(provedor.match(/resolvendo \? null : <Sino\b[^>]*>/g)).toEqual([`resolvendo ? null : <Sino ${contraste} />`]);

    expect(moldura.match(/\{sinoDoPainel\}/g)).toHaveLength(1);
    if (!painelClaro) {
      expect(saudacaoDoCore).toBe(false);
      expect(moldura).toContain('<View style={[layoutCabecalho(insets.top), s.painel]}>');
      expect(moldura).toMatch(/<View style=\{s\.linhaSaudacao\}>[\s\S]*?testID="inicio\.saudacao"[\s\S]*?<View style=\{s\.sinoBox\}>\{sinoDoPainel\}<\/View>/);
      expect(moldura).toContain('const sinoDoPainel = v.sino;');
      return;
    }
    if (saudacaoDoCore) {
      expect(ler('modules/core/app/index.ts')).toContain("export { saudacaoComNome } from '../domain/nome';");
    }
    // Na transição, o shell anterior entrega um sino claro. Só aceite a adaptação efetiva no painel.
    const adaptacao = /^\s*const sinoDoPainel =\s*isValidElement<\{ sobreFaixa\?: boolean \}>\(v\.sino\)\s*&&\s*v\.sino\.props\.sobreFaixa === true\s*\?\s*cloneElement\(v\.sino, \{ sobreFaixa: false \}\)\s*:\s*v\.sino;\s*$/m;
    if (!saudacaoDoCore || !/^\s*const sinoDoPainel = v\.sino;\s*$/m.test(moldura)) {
      expect(moldura, 'O painel claro precisa adaptar o sino do shell anterior').toMatch(adaptacao);
    }
    const faixa = /<View style=\{\[layoutCabecalho\(insets\.top\), s\.faixa\]\}>([\s\S]*?)<\/View>\s*<View style=\{s\.painel\}>/.exec(moldura)?.[1];
    expect(faixa).toMatch(/^\s*<Text\b[^>]*testID="inicio\.saudacao"[^>]*>\s*\{v\.saudacao\}\s*<\/Text>\s*$/);
    expect(faixa).not.toMatch(/onPress|onLongPress|onTouch|accessibilityRole="button"/);
    // O mesmo topo fica antes da rolagem ou dentro dela, conforme a altura disponível.
    const painel = /<View style=\{s\.painel\}>([\s\S]*?)<\/View>\s*<\/>/.exec(moldura)?.[1];
    expect(painel).toContain('testID="abrir-perfil"');
    expect(painel).toContain('{sinoDoPainel}');
    expect(moldura.match(/\?\s*topo\s*:\s*null/g)).toHaveLength(2);
    expect(moldura).toMatch(/\{!esc\.rolarTudo \? topo : null\}\s*<Screen\b[^>]*>\s*\{esc\.rolarTudo \? topo : null\}/);
    expect(moldura).toContain('painel: { backgroundColor: colors.surface');
  });

  it('B4b. D-T0140-1 (#1230): no balão, recado sem destino interno na visão chama `onVerTodos()` para abrir a central', () => {
    // Resolvido no PR #1230 (modulo-core, balao-recados-e-tarefas.tsx): quando `destinoDaNotificacao` devolve null
    // (ex.: recado com /m/rota no Gestão ou /m/core-rota), o `abrir` do balão cai em `else onVerTodos()` e abre a central.
    const corpo = corpoDoAbrir(BALAO);
    expect(corpo).toMatch(/if \(destino\) router\.navigate\(destino as never\);/);
    expect(corpo).toMatch(/else onVerTodos\(\);/);
  });

  it('B4c. nas duas centrais, o recado sem tela na visão não navega (o usuário continua na central)', () => {
    for (const rel of [TELA_RECADOS, NOTIFICACOES]) {
      expect(corpoDoAbrir(rel), rel).toMatch(/if \(destino\) router\.navigate\(destino as never\);/);
    }
  });

  it('B5. seed da demo e fixture dois-tenants gravam o recado com /m/rota (tela que existe), nunca /m/core-rota', () => {
    for (const f of ['db/seeds/demo/demo.ts', 'db/seeds/fixtures/dois-tenants.ts']) {
      const s = ler(f);
      expect(s, f).not.toContain('/m/core-rota');
      expect(s, f).toContain("link: '/m/rota'");
    }
  });
});
