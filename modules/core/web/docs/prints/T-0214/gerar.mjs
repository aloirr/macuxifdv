/**
 * Prints reais da T-0214 (telas de hierarquia do BKO) em 1366 e 390 px, escala 1, contra o `next dev` do apps/web (porta 3000),
 * com a API respondida pelo `page.route` (dados de exemplo da spec docs/design/T-0214/README.md: empresa Distribuidora Exemplo,
 * Ana Souza administradora, Carlos Lima com 212 clientes). Sem banco: só valida as telas, os estados e os textos.
 * Rodar: `pnpm --filter web dev` e, na raiz, `node modules/core/web/docs/prints/T-0214/gerar.mjs` (`PW_CHROMIUM` = Chromium da sessão).
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const PASTA = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.MACUXI_BKO_URL ?? 'http://fdv.localhost:3000';
const uuid = (n) => `5d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ANA = uuid(1), GIL = uuid(2), RAFAEL = uuid(3), CARLOS = uuid(4), JULIA = uuid(5), OTAVIO = uuid(6), DIEGO = uuid(7);

const FILIAL = uuid(300);
const base = { nome_curto: null, equipe_id: null, equipe_nome: null, ultimo_login_em: null, trocar_senha: false, senha_expira_em: null, sem_senha: false, desconto_limita_item: true, desconto_limita_pedido: false, desconto_maximo_pedido_permil: null, ativo: true, perfis: [] };
const u = (id, nome, perfil, cargo, extra = {}) => ({ ...base, id, nome, email: `${nome.split(' ')[0].toLowerCase()}@exemplo.com.br`, perfil, cargo, superior_id: null, superior_nome: null, external_id: null, codigo_fdv: null, acessa_sistema: true, gerente_id: null, gerente_nome: null, filial_cadastro_id: FILIAL, filial_venda_ids: [FILIAL], sem_filial: false, ...extra });
const USUARIOS = [
  u(ANA, 'Ana Souza', 'admin', 'administrativo', { external_id: 'AD-01' }),
  u(GIL, 'Gil Moreira', 'gerente', 'gerente', { external_id: 'G-01' }),
  u(RAFAEL, 'Rafael Prado', 'supervisor', 'supervisor', { external_id: 'S-01', superior_id: GIL, superior_nome: 'Gil Moreira', gerente_id: GIL, gerente_nome: 'Gil Moreira', equipe_nome: 'Equipe Norte' }),
  u(CARLOS, 'Carlos Lima', 'vendedor', 'vendedor', { external_id: 'V-10', superior_id: RAFAEL, superior_nome: 'Rafael Prado', gerente_id: GIL, gerente_nome: 'Gil Moreira' }),
  u(JULIA, 'Júlia Nunes', 'vendedor', 'vendedor', { external_id: 'V-11', superior_id: RAFAEL, superior_nome: 'Rafael Prado', gerente_id: GIL, gerente_nome: 'Gil Moreira' }),
  u(OTAVIO, 'Otávio Reis', 'vendedor', 'vendedor', { external_id: 'V-12', acessa_sistema: false, superior_id: RAFAEL, superior_nome: 'Rafael Prado', gerente_id: GIL, gerente_nome: 'Gil Moreira' }),
  u(DIEGO, 'Diego Alves', 'vendedor', 'vendedor', { external_id: 'V-13', superior_id: GIL, superior_nome: 'Gil Moreira', gerente_id: GIL, gerente_nome: 'Gil Moreira' }),
].map((x) => ({ ...x, perfis: [{ codigo: x.perfil, nome: x.perfil === 'admin' ? 'Administrador' : x.perfil[0].toUpperCase() + x.perfil.slice(1), base: x.perfil }] }));
// Licenças (só o admin lê, `modulo.gerir_licencas`): sem esta rota a aba Módulos não aparece (E7 da rodada 3)
const MODULOS = ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa'];
const LICENCAS = {
  modulos: MODULOS,
  dependencias: {},
  tenant: Object.fromEntries(MODULOS.map((m) => [m, true])),
  perfis: Object.fromEntries(['admin', 'gerente', 'supervisor', 'vendedor', 'promotor'].map((c) => [c, MODULOS])),
  usuarios: USUARIOS.map((x) => ({ id: x.id, nome: x.nome, email: x.email, perfil: x.perfil, perfil_codigo: x.perfil, removidos: [] })),
};
const MEMBROS = USUARIOS.map((x) => ({ id: x.id, nome: x.nome, perfil: x.perfil, superior_id: x.superior_id, ativo: true }));
const CLIENTES = Array.from({ length: 212 }, (_, i) => ({ id: uuid(1000 + i), nome: i === 0 ? 'Mercadinho Bom Preço' : `Cliente ${i + 1}`, razao_social: `Razão ${i + 1}`, external_id: `C${i + 1}`, codigo_fdv: null, documento: null, cidade: ['Manaus', 'Parintins', 'Itacoatiara'][i % 3], bairro: null, lat: -3.1, lng: -60, ultima_compra_em: null, carteira_id: uuid(5000 + i), papel: 'vendedor', frequencia_semanas: i % 2 ? 2 : 1, dia_semana: (i % 5) + 1 }));
const mov = (n, operacao, efeito, usuario, nome, dia, cli, outro) => ({ outro_usuario_id: outro?.[0] ?? null, outro_usuario_nome: outro?.[1] ?? null, id: uuid(9000 + n), operacao_id: uuid(8000 + Math.floor(n / 2)), operacao, origem: 'bko', ocorrido_em: `2026-11-${String(dia).padStart(2, "0")}T14:00:00.000Z`, cliente_id: uuid(1000 + cli), cliente_nome: cli === 0 ? 'Mercadinho Bom Preço' : `Cliente ${cli + 1}`, papel: 'vendedor', usuario_id: usuario, usuario_nome: nome, efeito, autor_id: ANA, autor_nome: 'Ana Souza', motivo: null });
const HISTORICO = [mov(1, 'transferir', 'saiu', JULIA, 'Júlia Nunes', 30, 0, [CARLOS, 'Carlos Lima']), mov(0, 'transferir', 'entrou', CARLOS, 'Carlos Lima', 30, 0, [JULIA, 'Júlia Nunes']), mov(3, 'retirar', 'saiu', CARLOS, 'Carlos Lima', 21, 4), mov(5, 'acrescentar', 'entrou', CARLOS, 'Carlos Lima', 12, 7), mov(4, 'transferir', 'saiu', CARLOS, 'Carlos Lima', 9, 9, [OTAVIO, 'Otávio Reis']), mov(2, 'transferir', 'entrou', OTAVIO, 'Otávio Reis', 9, 9, [CARLOS, 'Carlos Lima'])];

const ACHADOS = [
  { cli: 'Mercearia Rio Negro', cidade: 'Manaus', vendedor: 'Júlia Nunes' },
  { cli: 'Padaria Boa Vista', cidade: 'Parintins', vendedor: null },
  { cli: 'Supermercado Amazonas', cidade: 'Manaus', vendedor: 'Diego Alves' },
  { cli: 'Armazém do Porto', cidade: 'Itacoatiara', vendedor: null },
].map((x, i) => ({ id: uuid(2000 + i), documento: null, razao_social: x.cli, nome_fantasia: x.cli, segmento: null, cidade: x.cidade, uf: 'AM', ativo: true, bloqueado: false, vencidos_qtd: 0, codigo_fdv: null, external_id: null, vendedor_id: x.vendedor ? JULIA : null, vendedor_nome: x.vendedor }));

const SUPERIORES = [
  { id: RAFAEL, nome: 'Rafael Prado', cargo: 'supervisor', ativo: true, acessa_sistema: true },
  { id: GIL, nome: 'Gil Moreira', cargo: 'gerente', ativo: true, acessa_sistema: true },
  { id: DIEGO, nome: 'Diego Alves', cargo: 'vendedor', ativo: true, acessa_sistema: true },
];

const USUARIO = { id: ANA, name: 'Ana Souza', email: 'ana@exemplo.com.br', perfil: 'admin', empresa: 'Distribuidora Exemplo', fuso: 'America/Manaus', codigoEmpresa: 'AM4821' };
const json = (route, status, corpo) => route.fulfill({ status, contentType: 'application/json', body: status === 204 ? '' : JSON.stringify(corpo) });

async function api(ctx, opcoes) {
  await ctx.route('**/api-proxy/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^\/api-proxy(\/v1)?/, '');
    const m = route.request().method();
    if (p === '/me/modulos') return json(route, 200, { modulos: [{ id: 'core', versao: '1.0.0', parametros: {} }], versao_licencas: 'v1', calculado_em: new Date().toISOString(), modulos_contratados: ['core'] });
    if (p === '/auth/refresh') return json(route, 200, { access_token: 'acesso-e2e', token_type: 'Bearer', expires_in: 900 });
    if (p === '/core/usuarios' && m === 'GET') return json(route, 200, { itens: USUARIOS, almoco_padrao: { inicio_min: 720, fim_min: 810 } });
    if (p === '/core/filiais') return json(route, 200, { itens: [{ id: FILIAL, codigo: '01', nome: 'Matriz Manaus', cidade: 'Manaus', uf: 'AM', padrao: true, ativo: true, external_id: null, clientes_ativos: 212, incompleta: false }] });
    if (p === '/core/usuarios/superiores-possiveis') return json(route, 200, { itens: SUPERIORES });
    if (p === '/core/perfis/opcoes') return json(route, 200, { itens: ['administrativo', 'gerente', 'supervisor', 'vendedor', 'promotor'].map((c) => ({ codigo: c === 'administrativo' ? 'admin' : c, nome: c === 'administrativo' ? 'Administrador' : c[0].toUpperCase() + c.slice(1), cargo: c, onde_entra: [] })) });
    if (p === '/core/equipe/hierarquia') return json(route, 200, { membros: MEMBROS.filter((x) => opcoes.membros(x)) });
    if (/^\/core\/usuarios\/[^/]+\/clientes$/.test(p)) return json(route, 200, { itens: CLIENTES });
    if (p === '/core/licencas') return json(route, 200, LICENCAS);
    // 25 de 25 licenças em uso: gravar "Acessa o sistema: Sim" no Otávio Reis volta o erro de licença (spec §5)
    if (p === `/core/usuarios/${OTAVIO}` && m === 'PUT') return json(route, 422, { code: 'RN-CORE-85', message: 'Sem licença livre.', details: { erro: 'LICENCAS_ESGOTADAS' } });
    if (p === '/core/clientes' && m === 'GET') {
      // como a API: `q` filtra pelo nome (sem acento nem caixa) e `sem_vendedor` só devolve quem não tem vendedor (E8 da rodada 3)
      const q = (url.searchParams.get('q') ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
      const achados = ACHADOS.filter((x) => (url.searchParams.get('sem_vendedor') !== 'true' || !x.vendedor_nome) && (!q || x.nome_fantasia.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(q)));
      return json(route, 200, { itens: achados, proximo_cursor: null });
    }
    if (p === '/core/carteira/movimentos' && m === 'GET') return json(route, 200, { itens: HISTORICO, proximo_cursor: null });
    if (p === '/core/carteira/movimentos/previa') return json(route, 200, { id: uuid(1), afetados: 212, ignorados: [] });
    if (p === '/core/carteira/movimentos') return json(route, 200, { id: uuid(1), afetados: 212, ignorados: [] });
    return json(route, 404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' });
  });
}

async function comSessao(ctx) {
  await ctx.addInitScript((usuario) => {
    const texto = JSON.stringify(usuario);
    localStorage.setItem('macuxi.web.user', texto);
    sessionStorage.setItem('macuxi.web.token', 'acesso-e2e');
    sessionStorage.setItem('macuxi.web.token.usuario', texto);
  }, USUARIO);
}

const TELAS = [
  { nome: 'usuarios-lista', caminho: '/usuarios', pronto: 'usuarios.tabela' },
  { nome: 'usuarios-acoes-aberto', caminho: '/usuarios', pronto: 'usuarios.tabela', antes: async (page) => { await page.getByTestId(`usuarios.linha.${CARLOS}`).getByRole('button', { name: /Ações/ }).first().click().catch(async () => page.getByRole('button', { name: /Ações/ }).nth(3).click()); } },
  { nome: 'usuario-janela-dados', caminho: `/usuarios?editar=${CARLOS}`, pronto: 'usuarios.campo-nome' },
  { nome: 'usuario-janela-equipe', caminho: `/usuarios?editar=${CARLOS}`, pronto: 'usuarios.campo-nome', antes: async (page) => { await page.getByTestId('usuarios.aba-equipe').click(); await page.getByTestId('usuarios.campo-superior').waitFor(); } },
  { nome: 'usuario-janela-modulos', caminho: `/usuarios?editar=${CARLOS}`, pronto: 'usuarios.campo-nome', antes: async (page) => { await page.getByTestId('usuarios.aba-modulos').click(); } },
  { nome: 'usuario-janela-sem-licenca', caminho: `/usuarios?editar=${OTAVIO}`, pronto: 'usuarios.campo-nome', antes: async (page) => { await page.getByTestId('usuarios.campo-acessa.sim').click(); await page.getByTestId('usuarios.janela.salvar').click(); await page.getByTestId('usuarios.erro-acesso').waitFor(); } },
  { nome: 'usuario-janela-sem-acesso', caminho: `/usuarios?editar=${OTAVIO}`, pronto: 'usuarios.campo-nome' },
  { nome: 'usuario-janela-carteira', caminho: `/usuarios?editar=${CARLOS}`, pronto: 'usuarios.campo-nome', antes: async (page) => { await page.getByTestId('usuarios.aba-carteira').click(); await page.getByTestId('usuarios.carteira-total').waitFor(); } },
  { nome: 'transferir-carteira', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela', antes: async (page) => { await page.getByTestId('carteira.transferir').click(); await page.getByTestId('transferir.janela').waitFor(); } },
  { nome: 'transferir-carteira-para-aberto', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela', membros: (x) => x.id !== DIEGO, antes: async (page) => { await page.getByTestId('carteira.transferir').click(); await page.getByTestId('transferir.janela').waitFor(); await page.getByTestId('transferir.para').selectOption({ index: 1 }); } },
  { nome: 'transferir-carteira-acrescentar', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela', antes: async (page) => { await page.getByTestId('carteira.transferir').click(); await page.getByTestId('transferir.operacao.acrescentar').click(); await page.getByTestId('transferir.busca').fill('mer'); await page.getByTestId('transferir.lista').waitFor(); } },
  { nome: 'transferir-carteira-acrescentar-sem-vendedor', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela', antes: async (page) => { await page.getByTestId('carteira.transferir').click(); await page.getByTestId('transferir.operacao.acrescentar').click(); await page.getByTestId('transferir.busca').fill('a'); await page.getByTestId('transferir.sem-vendedor').check(); await page.getByTestId('transferir.lista').waitFor(); } },
  { nome: 'usuario-janela-novo-sem-acesso', caminho: '/usuarios?novo=1', pronto: 'usuarios.campo-nome', antes: async (page) => { await page.getByTestId('usuarios.campo-nome').fill('Marcos Tavares'); await page.getByTestId('usuarios.campo-perfis').selectOption('vendedor'); await page.getByTestId('usuarios.campo-acessa.nao').click(); } },
  { nome: 'transferir-carteira-retirar', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela', antes: async (page) => { await page.getByTestId('carteira.transferir').click(); await page.getByTestId('transferir.operacao.retirar').click(); } },
  { nome: 'parametros-carteira-sem-vendedor', caminho: '/carteira?usuario=sem-vendedor', pronto: 'carteira.tabela' },
  { nome: 'transferir-carteira-escolher-vendedor', caminho: '/carteira?usuario=sem-vendedor', pronto: 'carteira.tabela', antes: async (page) => { await page.getByRole('button', { name: 'Escolher vendedor' }).first().click(); await page.getByTestId('transferir.janela').waitFor(); } },
  { nome: 'parametros-carteira', caminho: '/carteira?usuario=' + CARLOS, pronto: 'carteira.tabela' },
  { nome: 'parametros-carteira-historico', caminho: '/carteira?aba=historico&usuario=' + CARLOS, pronto: 'carteira.historico-tabela' },
];

const navegador = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined, args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1'] });
mkdirSync(PASTA, { recursive: true });
const falhas = [];
for (const [sufixo, viewport] of [['1366', { width: 1366, height: 900 }], ['390', { width: 390, height: 844 }]]) {
  for (const tela of TELAS) {
    if (process.env.PRINTS_SO && !tela.nome.includes(process.env.PRINTS_SO)) continue;
    const ctx = await navegador.newContext({ viewport, deviceScaleFactor: 1 });
    await api(ctx, { membros: tela.membros ?? (() => true) });
    await comSessao(ctx);
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE}${tela.caminho}`);
      await page.getByTestId(tela.pronto).waitFor({ timeout: 25000 });
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      if (tela.antes) await tela.antes(page);
      await page.waitForTimeout(600);
      await page.screenshot({ path: join(PASTA, `${tela.nome}-${sufixo}.png`) });
      console.log('ok', tela.nome, sufixo);
    } catch (e) {
      falhas.push(`${tela.nome}-${sufixo}: ${e.message.split('\n')[0]}`);
      await page.screenshot({ path: join(PASTA, `falha-${tela.nome}-${sufixo}.png`) }).catch(() => undefined);
    }
    await ctx.close();
  }
}
await navegador.close();
if (falhas.length) {
  console.error('FALHAS:\n' + falhas.join('\n'));
  process.exit(1);
}
