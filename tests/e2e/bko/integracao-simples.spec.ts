/**
 * T-0173, v1.0.19 e R5 — Empresa › Integração no BKO (Playwright), com a API SIMULADA por `page.route` (não precisa da demo nem de banco).
 *
 * v1.0.19 / R5 (monitor unificado em `/empresa/integracao`, UMA LINHA POR ENTIDADE; matriz em docs/testes/v1019-monitor-entidade.md). Confere, pela tela, valor × regra
 * (RF-INT-04, RN-INT-15, RN-INT-16):
 *  - redirecionamento de `/integracao` para `/empresa/integracao`, título "Integração", menu de ações ("Atualizar monitor") e seção "Monitor de cargas";
 *  - colunas exatas; uma linha por entidade, as com falha primeiro e depois a carga mais recente;
 *  - "Última carga" `dd/mm às hh:mm · falhou hh:mm` ou `· n lotes`, no fuso do tenant (America/Manaus), inclusive virada de dia e de mês;
 *  - chip "Com falha" / "Em dia"; "x de y" pt-BR (lote que falhou não integrou nada; em andamento e cancelado, vazio); "Reprocessar"
 *    só com falha reprocessável;
 *  - "Visualizar log" (T-0215; antes "Histórico (n)") abre o log com os n lotes da entidade e a coluna "Com erro", "Reprocessar os n
 *    lotes" (do mais antigo ao mais recente) e "Ver erros" abrindo a gaveta com a data e a hora da falha e a mensagem legível por linha
 *    (código do registro e motivo), sem CPF/CNPJ (RN-INT-15);
 *  - reprocessamento parcial (RN-INT-15): erro do próprio lote (409 `conteudo_expirado`, `lote_nao_pode_reprocessar`) segue com os
 *    demais e diz quantos foram e qual falhou; erro que não é do lote (serviço fora, 429) para a fila;
 *  - popup de autorização (RN-INT-16): senha errada, 429, uma autorização para os n lotes, depois de um erro no meio só os restantes,
 *    e a senha nunca na URL;
 *  - os filtros Entidade e Status e a tabela de lotes saíram;
 *  - De-para na seção Integração da página Parâmetros e os 5 cards de Pedidos com os números de `MonitorResumo.resumo_pedidos`; sem licença, tudo some.
 * O esperado é calculado À MÃO pela regra (não pelo código do módulo). Os dados são fictícios.
 *
 * Pré-requisito: o BKO no ar (`pnpm --filter web dev`, porta 3000). Rodar: `pnpm test:e2e tests/e2e/bko/integracao-simples.spec.ts`
 * (`MACUXI_PW_CANAL=` usa o Chromium do Playwright). Viewport 1366×768 (tela de referência da spec).
 * Em `next dev` o Next abre o próprio `role=dialog` (aviso "Security Insight", `data-nextjs-dialog`): os popups do BKO são
 * localizados pelo nome acessível, nunca por `[role="dialog"]` solto.
 */
import { expect, test, type Page } from '@playwright/test';

import { abrirGrupo } from './apoio';

const AGORA = '2026-11-15T18:40:00.000Z'; // 15/11 14:40 em Manaus
const FUSO = 'America/Manaus';
const MODULOS = ['core', 'catalogo', 'vendedor', 'integracao'];

const id = (prefixo: string, n: number) => `${prefixo}-1c2d-4e5f-8a9b-${String(n).padStart(12, '0')}`;
const lote = (
  n: number,
  prefixo: string,
  entidade: string,
  status: string,
  recebido_em: string,
  concluido_em: string | null,
  recebidas: number,
  com_erro: number,
) => ({
  lote_id: id(prefixo, n),
  conector_id: 'erp-matriz',
  entidade,
  modo: 'delta',
  status,
  recebidas,
  com_erro,
  novas: 0,
  atualizadas: Math.max(0, recebidas - com_erro),
  inalteradas: 0,
  obsoletas: 0,
  inativadas: 0,
  recebido_em,
  concluido_em,
});

/** Lotes recentes do tenant (horários em UTC; Manaus = UTC−4). */
const L = {
  rota: lote(0, '3f9c2a71', 'rota', 'recebido', '2026-11-15T18:39:50.000Z', null, 320, 0),
  produtoNovo: lote(
    1,
    'c7a2e913',
    'produto',
    'concluido',
    '2026-11-15T18:20:00.000Z',
    '2026-11-15T18:22:10.000Z',
    3500,
    0,
  ),
  produtoVelho: lote(
    2,
    'c7a2e914',
    'produto',
    'concluido',
    '2026-11-15T15:00:00.000Z',
    '2026-11-15T15:01:00.000Z',
    3500,
    0,
  ),
  preco: lote(
    3,
    '51de8a04',
    'preco',
    'concluido_com_erros',
    '2026-11-15T17:00:00.000Z',
    '2026-11-15T17:03:00.000Z',
    1240,
    60,
  ),
  clienteOk: lote(
    4,
    '8b14d0e2',
    'cliente',
    'concluido',
    '2026-11-15T16:00:00.000Z',
    '2026-11-15T16:01:00.000Z',
    500,
    0,
  ),
  // lote antigo que falhou: a linha fica Com falha, mas a Última carga e o "x de y" são do lote mais recente (o concluído)
  clienteFalhou: lote(
    5,
    '8b14d0e3',
    'cliente',
    'falhou',
    '2026-11-14T12:00:00.000Z',
    '2026-11-14T12:00:45.000Z',
    500,
    500,
  ),
  estoqueFalhou: lote(
    6,
    '0e6b7f35',
    'estoque',
    'falhou',
    '2026-11-15T15:10:00.000Z',
    '2026-11-15T15:10:45.000Z',
    800,
    800,
  ),
  // falha geral (sem erro por linha): nada aplicado
  estoqueFalhouAntes: lote(
    7,
    '0e6b7f36',
    'estoque',
    'falhou',
    '2026-11-15T13:00:00.000Z',
    '2026-11-15T13:00:30.000Z',
    800,
    0,
  ),
  estoqueOk: lote(
    8,
    '0e6b7f37',
    'estoque',
    'concluido',
    '2026-11-15T11:00:00.000Z',
    '2026-11-15T11:05:00.000Z',
    800,
    0,
  ),
  // virada de dia no fuso: 03:50Z de 15/11 = 14/11 23:50 em Manaus
  nota: lote(
    9,
    '72f0d3ab',
    'nota',
    'concluido',
    '2026-11-15T03:50:00.000Z',
    '2026-11-15T04:05:00.000Z',
    12000,
    0,
  ),
  // virada de mês no fuso: 03:30Z de 01/11 = 31/10 23:30 em Manaus
  endereco: lote(
    10,
    'e19b55c0',
    'cliente_endereco',
    'concluido',
    '2026-11-01T03:30:00.000Z',
    '2026-11-01T03:31:05.000Z',
    1,
    0,
  ),
  // recebido 14/11 23:58 e falhou 15/11 00:03 em Manaus: a falha é do dia seguinte ao recebimento
  titulo: lote(
    11,
    'a4c81b96',
    'titulo',
    'falhou',
    '2026-11-15T03:58:00.000Z',
    '2026-11-15T04:03:00.000Z',
    50,
    0,
  ),
  // cancelado no BKO (10:00Z = 06:00 em Manaus): não aplicou nada, a célula Linhas fica vazia; não é reprocessável (Em dia)
  vendedor: lote(
    12,
    '5d7e9f10',
    'vendedor',
    'cancelado',
    '2026-11-15T10:00:00.000Z',
    '2026-11-15T10:02:00.000Z',
    40,
    0,
  ),
};
const LOTES = Object.values(L);
const CONECTORES = [{ conector_id: 'erp-matriz', versao_conector: '1.4.2' }];
/** T-0189 (`MonitorResumo.ultima_carga_por_entidade`, campo obrigatório): o recebimento mais recente de cada entidade dos LOTES. */
const ULTIMA_CARGA_POR_ENTIDADE = [...new Set(LOTES.map((l) => l.entidade))].map((entidade) => ({
  entidade,
  recebido_em: LOTES.filter((l) => l.entidade === entidade)
    .map((l) => l.recebido_em)
    .sort()
    .at(-1)!,
}));

/**
 * Esperado pela regra, linha a linha e NA ORDEM da tela (com falha primeiro; depois a carga mais recente):
 * [entidade, Entidade, Última carga, Situação, Linhas integradas, Reprocessar?, n de lotes no log].
 * Última carga e Linhas integradas são do lote MAIS RECENTE da entidade: "falhou hh:mm" só quando ele falhou, senão "· n lotes" com
 * mais de um; integradas = recebidas − com erro, 0 no lote que falhou e vazio em andamento e no cancelado (RN-INT-15). "Com falha" = há lote
 * reprocessável (falhou ou concluído com avisos), o mesmo critério do botão Reprocessar. O menu "⋯" leva "Visualizar log" (T-0215; antes
 * "Histórico (n)"): o n saiu do rótulo e passa a ser conferido no log aberto (n linhas e "· n lote(s)" no subtítulo).
 */
const LINHAS: Array<[string, string, string, string, string, boolean, number]> = [
  // concluído com avisos não é "falhou": a Última carga não leva a hora da falha
  ['preco', 'Preços', '15/11 às 13:00', 'Com falha', '1.180 de 1.240', true, 1],
  ['cliente', 'Clientes', '15/11 às 12:00 · 2 lotes', 'Com falha', '500 de 500', true, 2],
  ['estoque', 'Estoque', '15/11 às 11:10 · falhou 11:10', 'Com falha', '0 de 800', true, 3],
  // a falha é do dia seguinte ao recebimento: a hora da falha leva a data no formato curto (spec do designer; D-V1019-01 não é defeito)
  ['titulo', 'Títulos', '14/11 às 23:58 · falhou 15/11 00:03', 'Com falha', '0 de 50', true, 1],
  // em andamento: nada integrado ainda, a célula fica vazia
  ['rota', 'Rotas', '15/11 às 14:39', 'Em dia', '', false, 1],
  ['produto', 'Produtos', '15/11 às 14:20 · 2 lotes', 'Em dia', '3.500 de 3.500', false, 2],
  // cancelado: não aplicou linha nenhuma, a célula fica vazia (não "0 de 40")
  ['vendedor', 'Vendedores', '15/11 às 06:00', 'Em dia', '', false, 1],
  ['nota', 'Notas fiscais', '14/11 às 23:50', 'Em dia', '12.000 de 12.000', false, 1],
  ['cliente_endereco', 'Endereços de clientes', '31/10 às 23:30', 'Em dia', '1 de 1', false, 1],
];

const ERROS_ESTOQUE = {
  itens: [
    {
      indice: 4,
      external_id: 'EST-005',
      codigo: 'campo_obrigatorio',
      campo: 'quantidade',
      mensagem: 'Falta a quantidade.',
      reprocessavel: true,
    },
  ],
  total: 1,
};

/**
 * Erros do lote de Preços (T-0215, Ver erros dentro do Visualizar log). A resposta simulada traz, FORA do contrato `LinhaErro`, o valor
 * bruto da linha com CPF e CNPJ fictícios (`valor_da_linha`): a tela só pode mostrar a mensagem do Hub e os códigos (RN-INT-15, sem
 * dado pessoal). Esperado à mão por linha: Linha = indice + 1; mensagem; "código do registro · campo · código do erro".
 */
const CPF_FICTICIO = '123.456.789-09';
const CNPJ_FICTICIO = '11.222.333/0001-81';
const ERROS_PRECO = {
  itens: [
    {
      indice: 11,
      external_id: 'PRC-0012',
      codigo: 'valor_fora_da_faixa',
      campo: 'preco_cents',
      mensagem: 'O preço tem de ser maior que zero.',
      reprocessavel: false,
      valor_da_linha: `cliente ${CPF_FICTICIO}`,
    },
    {
      indice: 37,
      external_id: 'PRC-0038',
      codigo: 'referencia_ausente',
      campo: 'produto_id',
      mensagem: 'O produto desta linha não existe no FDV.',
      reprocessavel: true,
      origem: 'conector',
      valor_da_linha: `cnpj ${CNPJ_FICTICIO} 11222333000181 12345678909`,
    },
  ],
  total: 2,
};
const ERROS_PRECO_ESPERADO: Array<[string, string, string, string]> = [
  ['12', 'O preço tem de ser maior que zero.', 'PRC-0012 · preco_cents · valor_fora_da_faixa', 'Corrigir no ERP'],
  ['38', 'O produto desta linha não existe no FDV.', 'PRC-0038 · produto_id · referencia_ausente · informado pelo Conector', 'Sim'],
];

/** RN-INT-08: os 5 números vêm PRONTOS em `MonitorResumo.resumo_pedidos` (a Integração calcula; a tela de Pedidos só formata). */
const RESUMO_PEDIDOS = {
  na_fila: 7,
  entregue_ao_conector: 1234,
  rejeitado_pelo_erp: 3,
  presos_sem_retorno: 2,
  retidos_sem_mapeamento: 5,
};
/** [testId, rótulo, valor exibido, classe de cor] — números de MonitorResumo.resumo_pedidos (contrato do Hub). */
const CARDS: Array<[string, string, string, string | null]> = [
  ['na_fila', 'Na fila', '7', null],
  ['entregue', 'Entregue ao Conector', '1.234', null],
  ['rejeitado', 'Rejeitado pelo ERP', '3', 'text-danger'],
  ['presos', 'Presos sem retorno', '2', 'text-danger'],
  ['retidos', 'Retidos sem mapeamento', '5', 'text-warning'],
];

const uuid = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const MAPEAMENTOS = {
  itens: [
    {
      id: uuid(101),
      tipo: 'condicao_pagamento',
      codigo_macuxi: 'AV',
      codigo_erp: '001',
      descricao: 'À vista',
      ativo: true,
      atualizado_em: '2026-11-10T12:00:00.000Z',
    },
    {
      id: uuid(103),
      tipo: 'condicao_pagamento',
      codigo_macuxi: '30-60',
      codigo_erp: '3060',
      descricao: null,
      ativo: false,
      atualizado_em: '2026-11-11T12:00:00.000Z',
    },
  ],
  condicoes_sem_correspondente: [{ codigo_macuxi: '28D', pedidos: 5 }],
};
const AUTORIZADORES = {
  itens: [
    { id: uuid(201), nome: 'Ana Ribeiro' },
    { id: uuid(202), nome: 'Bruno Lima' },
  ],
};
const pedido = (n: number, cliente: string, status: string, total: number) => ({
  id: uuid(300 + n),
  number: `PV-2026-${1000 + n}`,
  idempotency_key: uuid(400 + n),
  seller_id: uuid(500),
  seller_name: 'Carla Souza',
  customer_id: uuid(600 + n),
  customer_name: cliente,
  branch_id: null,
  branch_name: null,
  filial: null,
  price_table_id: null,
  discount_pct: 0,
  subtotal_cents: total,
  discount_cents: 0,
  total_cents: total,
  payment_terms: '30 dias',
  status,
  pending_reason: '',
  rejection_reason: '',
  erp_order_code: '',
  created_offline_at: null,
  received_at: '2026-11-15T14:00:00.000Z',
  updated_at: '2026-11-15T14:00:00.000Z',
  status_changed_at: null,
  items_count: 3,
  units: 24,
});

interface Cenario {
  perfil?: string;
  modulos?: string[];
  monitorStatus?: number;
  mapeamentosVazio?: boolean;
  /**
   * `direto`: 200 para todo lote. `autorizar`: pede autorizador (403) e responde 422 até a 5ª senha, 429 depois.
   * `autorizar-ok`: pede autorizador (403) e aceita `senha-ficticia-certa`. `expirado`: o lote `estoqueFalhouAntes` responde 409
   * `conteudo_expirado` e os outros 200. `expirado-todos`: `estoqueFalhouAntes` 409 `conteudo_expirado` e `estoqueFalhou` 409
   * `lote_nao_pode_reprocessar`. `fora`: `estoqueFalhouAntes` 503 `servico_indisponivel` (erro que não é do lote).
   * `autorizar-limite`: como `autorizar-ok`, mas o 2º POST autorizado recebe 429 uma vez. `autorizar-expirado`: como `autorizar-ok`,
   * com `estoqueFalhouAntes` 409 `conteudo_expirado`.
   */
  reprocessar?:
    | 'direto'
    | 'autorizar'
    | 'autorizar-ok'
    | 'expirado'
    | 'expirado-todos'
    | 'fora'
    | 'autorizar-limite'
    | 'autorizar-expirado';
}

interface Chamadas {
  urls: string[];
  /** Lotes que receberam POST de reprocessar, na ordem, com o corpo. */
  reprocessados: Array<{ lote_id: string; autorizador_id?: string }>;
  /** Todo POST de reprocessar, na ordem, com ou sem sucesso. */
  tentados: string[];
}

/** JWT sintético válido (header.payload.sig base64url) com `sub` e `tid` compatíveis com `escopoDaEmpresa`. */
function tokenFalsoBko(sub: string, tid: string): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub, tid })}.assinatura-falsa-e2e`;
}

/** Sessão fictícia no navegador + a API simulada (contratos Zod de integracao/vendedor/core). Devolve as chamadas feitas. */
async function preparar(page: Page, c: Cenario = {}): Promise<Chamadas> {
  const chamadas: Chamadas = { urls: [], reprocessados: [], tentados: [] };
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.setFixedTime(new Date(AGORA));
  const tenantId = uuid(998);
  const usuario = {
    id: uuid(999),
    tenant_id: tenantId,
    name: 'Teste Admin',
    email: 'teste@exemplo.invalid',
    perfil: c.perfil ?? 'admin',
    empresa: 'Distribuidora Fictícia',
    fuso: FUSO,
  };
  const token = tokenFalsoBko(usuario.id, tenantId);
  await page.addInitScript(
    ({ u, t }) => {
      const j = JSON.stringify(u);
      localStorage.setItem('macuxi.web.user', j);
      sessionStorage.setItem('macuxi.web.token', t);
      sessionStorage.setItem('macuxi.web.token.usuario', j);
    },
    { u: usuario, t: token },
  );
  let tentativas = 0;
  let limiteDado = false;
  await page.route('**/api-proxy/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api-proxy(\/v1)?/, '');
    chamadas.urls.push(req.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/me/modulos')
      return json(200, {
        modulos: (c.modulos ?? MODULOS).map((m) => ({ id: m, versao: '1.0.0' })),
        versao_licencas: 'v1',
        calculado_em: AGORA,
      });
    if (p === '/integracao/conectores' && req.method() === 'GET') return json(200, { itens: [] });
    if (p === '/integracao/monitor') {
      if ((c.monitorStatus ?? 200) !== 200)
        return json(c.monitorStatus!, { codigo: 'MODULO_INATIVO', mensagem: 'Módulo não contratado.' });
      return json(200, {
        gerado_em: AGORA,
        lotes_recentes: LOTES,
        conectores: CONECTORES,
        resumo_pedidos: RESUMO_PEDIDOS,
        ultima_carga_por_entidade: ULTIMA_CARGA_POR_ENTIDADE,
      });
    }
    if (p === '/integracao/mapeamentos' && req.method() === 'GET')
      return json(200, c.mapeamentosVazio ? { itens: [], condicoes_sem_correspondente: [] } : MAPEAMENTOS);
    if (p === '/integracao/mapeamentos/codigos-macuxi')
      return json(200, {
        tipo: u.searchParams.get('tipo'),
        disponivel: true,
        itens: [
          { codigo: '28D', nome: '28 dias', ativo: true },
          { codigo: 'AV', nome: 'À vista', ativo: true },
        ],
      });
    if (p === '/integracao/lotes/autorizadores') return json(200, AUTORIZADORES);
    if (/^\/integracao\/lotes\/[^/]+\/erros$/.test(p))
      return json(200, p.split('/')[3] === L.preco.lote_id ? ERROS_PRECO : ERROS_ESTOQUE);
    if (/^\/integracao\/lotes\/[^/]+\/reprocessar$/.test(p)) {
      const loteId = p.split('/')[3]!;
      const corpo = (req.postDataJSON() ?? {}) as { autorizador_id?: string; senha?: string };
      chamadas.tentados.push(loteId);
      const ok = () => {
        chamadas.reprocessados.push({
          lote_id: loteId,
          ...(corpo.autorizador_id ? { autorizador_id: corpo.autorizador_id } : {}),
        });
        return json(200, { lote_id: loteId, reenfileiradas: 0, status: 'recebido' });
      };
      const modo = c.reprocessar ?? 'direto';
      const antes = loteId === L.estoqueFalhouAntes.lote_id;
      if (modo === 'direto') return ok();
      if (modo === 'expirado') return antes ? json(409, EXPIRADO) : ok();
      if (modo === 'expirado-todos') return json(409, antes ? EXPIRADO : NAO_PODE);
      if (modo === 'fora') return antes ? json(503, FORA) : ok();
      if (!corpo.autorizador_id)
        return json(403, { codigo: 'autorizador_necessario', mensagem: 'Escolha quem autoriza.' });
      const certa = corpo.senha === 'senha-ficticia-certa';
      if (modo === 'autorizar-ok' && certa) return ok();
      if (modo === 'autorizar-expirado' && certa) return antes ? json(409, EXPIRADO) : ok();
      if (modo === 'autorizar-limite' && certa) {
        if (antes || limiteDado) return ok();
        limiteDado = true;
        return json(429, LIMITE);
      }
      tentativas++;
      return tentativas > 5
        ? // a mensagem do 429 é a da API (modules/integracao/domain/status-lote.ts); a tela mostra o que vem
          json(429, {
            codigo: 'muitas_tentativas',
            mensagem: 'Muitas tentativas. Tente de novo em alguns minutos.',
          })
        : json(422, { codigo: 'senha_incorreta', mensagem: 'Senha incorreta.' });
    }
    if (p === '/vendedor/pedidos') {
      const itens =
        u.searchParams.get('status') === 'pending_approval'
          ? []
          : [
              pedido(1, 'Mercadinho Boa Vista', 'sent_to_erp', 152390),
              pedido(2, 'Padaria Ponta Negra', 'approved', 41250),
            ];
      return json(200, {
        itens,
        proximo_cursor: null,
        total_filtro: { quantidade: itens.length, soma_cents: itens.reduce((s, i) => s + i.total_cents, 0) },
      });
    }
    return json(404, { codigo: 'nao_encontrado', mensagem: 'Rota não simulada.' });
  });
  return chamadas;
}

const EXPIRADO = {
  codigo: 'conteudo_expirado',
  mensagem: 'O conteúdo deste lote já foi apagado. Peça ao Conector para reenviar a carga.',
};
const NAO_PODE = { codigo: 'lote_nao_pode_reprocessar', mensagem: 'Este lote não pode ser reprocessado.' };
const FORA = {
  codigo: 'servico_indisponivel',
  mensagem: 'Serviço fora do ar. Tente de novo em alguns minutos.',
};
const LIMITE = {
  codigo: 'muitas_tentativas',
  mensagem: 'Muitas tentativas. Tente de novo em alguns minutos.',
};
/** Rótulo do lote na mensagem: `o lote de dd/mm às hh:mm` do recebimento em Manaus (13:00Z = 09:00; 15:10Z = 11:10). */
const ANTES = 'o lote de 15/11 às 09:00';
const DEPOIS = 'o lote de 15/11 às 11:10';

/** Área dos avisos (toasts) do BKO. */
const avisos = (page: Page) => page.locator('div[aria-live="polite"].fixed');

async function abrirMonitor(page: Page) {
  await page.goto('/integracao');
  await expect(page.getByTestId('integracao.entidades')).toBeVisible({ timeout: 120_000 });
  await expect(page).toHaveURL(/\/empresa\/integracao(?:\?.*)?$/);
}

const celulas = async (page: Page, testId: string) =>
  (await page.getByTestId(testId).locator('td').allInnerTexts()).map((t) => t.trim());

/**
 * T-0215: a caixa do elemento fica dentro da tela e de todo ancestral que corta (overflow), e o texto não passa da própria caixa
 * (reticências: `scrollWidth <= clientWidth`). Devolve a lista do que cortou (vazia = inteiro).
 */
const cabeInteiro = (el: Element) => {
  const r = el.getBoundingClientRect();
  const fora: string[] = [];
  if (r.left < 0 || r.right > window.innerWidth + 0.5) fora.push(`tela ${Math.round(r.left)}–${Math.round(r.right)}`);
  for (let a = el.parentElement; a; a = a.parentElement) {
    const st = getComputedStyle(a);
    if (st.overflowX === 'visible' && st.overflow === 'visible') continue;
    const q = a.getBoundingClientRect();
    if (r.left < q.left - 0.5 || r.right > q.right + 0.5) fora.push(`ancestral ${a.tagName} ${Math.round(q.left)}–${Math.round(q.right)}`);
  }
  if (el.scrollWidth > el.clientWidth) fora.push(`texto ${el.scrollWidth} > ${el.clientWidth}`);
  return fora;
};

/** v1.0.31 (desenho empresa-zerar §6.4): Reprocessar e Visualizar log (antes Histórico) ficam no menu "⋯" da linha; abre o menu e devolve o item. */
async function itemDoMenu(page: Page, acao: 'reprocessar' | 'historico', entidade: string) {
  await page.getByTestId(`integracao.entidades.acoes.${entidade}`).click();
  return page.getByTestId(`integracao.entidade.${acao}.${entidade}`);
}

test.describe('T-0173, v1.0.19 e R5 — Empresa › Integração (API simulada)', () => {
  test('RF-INT-04: /integracao redireciona para /empresa/integracao com menu de ações e Monitor de cargas; uma linha por entidade com Última carga, Situação, "x de y" e ações', async ({
    page,
  }) => {
    await preparar(page);
    await abrirMonitor(page);
    await expect(page.locator('h1').first()).toHaveText('Integração');
    await expect(page.getByTestId('empresa-integracao.monitor')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Monitor de cargas' })).toBeVisible();
    await page.getByTestId('empresa-integracao.acoes').click();
    await expect(page.getByTestId('empresa-integracao.atualizar')).toHaveText('Atualizar monitor');
    await page.keyboard.press('Escape');

    const cab = (await page.locator('[data-testid="integracao.entidades"] thead th').allTextContents()).map(
      (t) => t.trim(),
    );
    expect(cab, 'a última coluna é a do menu "⋯" (rótulo só para leitor de tela)').toEqual(['Entidade', 'Última carga', 'Situação', 'Linhas integradas', 'Ações']);
    const ordem = await page
      .locator('[data-testid="integracao.entidades"] tbody tr')
      .evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-testid')));
    expect(ordem, 'uma linha por entidade; com falha primeiro, depois a carga mais recente').toEqual(
      LINHAS.map(([e]) => `integracao.entidade.${e}`),
    );

    for (const [entidade, rotulo, ultima, situacao, linhas, reprocessar, historico] of LINHAS) {
      const cel = await celulas(page, `integracao.entidade.${entidade}`);
      expect(cel[0], entidade).toBe(rotulo);
      expect(cel[1], `${entidade}: Última carga`).toBe(ultima);
      expect(cel[2], `${entidade}: Situação`).toBe(situacao);
      expect(cel[3], `${entidade}: Linhas integradas`).toBe(linhas);
      // Reprocessar e Visualizar log no menu "⋯" da linha (v1.0.31; T-0215): abre, confere e abre o log
      await expect(page.getByTestId(`integracao.entidade.historico.${entidade}`)).toHaveCount(0);
      const historicoNoMenu = await itemDoMenu(page, 'historico', entidade);
      await expect(
        page.getByTestId(`integracao.entidade.reprocessar.${entidade}`),
        `${entidade}: Reprocessar`,
      ).toHaveCount(reprocessar ? 1 : 0);
      await expect(historicoNoMenu).toHaveText('Visualizar log');
      // o n de lotes saiu do rótulo (T-0215): confere no log aberto, título, conector no subtítulo e n linhas
      await historicoNoMenu.click();
      const log = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
      await expect(log, `${entidade}: título do log`).toContainText(`Log — ${rotulo}`);
      await expect(log, `${entidade}: conector no subtítulo`).toContainText('erp-matriz');
      await expect(log.locator('[data-testid="integracao.historico.lotes"] tbody tr'), `${entidade}: lotes no log`).toHaveCount(
        historico,
      );
      await log.getByRole('button', { name: 'Fechar' }).click();
      await expect(page.getByTestId('integracao.historico')).toHaveCount(0);
      await expect(historicoNoMenu, `${entidade}: o menu fechou`).toHaveCount(0);
    }

    // coluna Última carga com 300px: o texto mais longo (Títulos, com a data da falha) cabe numa linha só a 1366×768
    const larguraUltima = await page
      .locator('[data-testid="integracao.entidades"] thead th')
      .nth(1)
      .evaluate((th) => Math.round(th.getBoundingClientRect().width));
    expect(larguraUltima, 'largura da coluna Última carga').toBe(300);
    const linhasDoTexto = await page
      .getByTestId('integracao.entidade.titulo')
      .locator('td')
      .nth(1)
      .evaluate((td) => {
        const r = document.createRange();
        r.selectNodeContents(td);
        return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size;
      });
    expect(linhasDoTexto, 'Última carga do Títulos numa linha').toBe(1);

    // a lista de lotes e os filtros Entidade e Status saíram
    await expect(page.getByTestId('integracao.lotes')).toHaveCount(0);
    await expect(page.getByTestId('integracao.filtro-status')).toHaveCount(0);
    await expect(page.getByTestId('integracao.filtro-entidade')).toHaveCount(0);
    const conteudo = await page.getByTestId('pagina-integracao-monitor-conteudo').innerText();
    for (const fora of ['Duração', 'Conclusão', 'De-para', 'Pedidos no ERP', 'Exportar', 'Só com erro', '—'])
      expect(conteudo, `"${fora}" saiu da tela`).not.toContain(fora);
  });

  test('RF-INT-04: Visualizar log abre os lotes da entidade com a coluna Com erro; "Reprocessar os 2 lotes" refaz do mais antigo ao mais recente', async ({
    page,
  }) => {
    const chamadas = await preparar(page);
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'estoque')).click();
    await expect(page).toHaveURL(/historico=estoque/);
    const dialogo = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    // título, conector e n de lotes do Estoque já conferidos no laço das 9 entidades (RF-INT-04: cabeçalho …)
    const linhas = dialogo.locator('[data-testid="integracao.historico.lotes"] tbody tr');
    await expect(linhas).toHaveCount(3);
    await expect(dialogo).not.toContainText('Histórico — ');
    const cab = (
      await dialogo.locator('[data-testid="integracao.historico.lotes"] thead th').allTextContents()
    ).map((t) => t.trim());
    expect(cab).toEqual(['Recebido', 'Falhou', 'Situação', 'Linhas', 'Com erro', '']);
    // Recebido `dd/mm hh:mm` (célula de tabela); Falhou só a hora no mesmo dia do recebimento; Com erro = `com_erro` do lote em pt-BR
    // (o que falhou com erro por linha: 800; a falha geral sem erro por linha e o concluído: 0)
    const esperado = [
      ['15/11 11:10', '11:10', 'Com falha', '0 de 800', String(L.estoqueFalhou.com_erro)],
      ['15/11 09:00', '09:00', 'Com falha', '0 de 800', String(L.estoqueFalhouAntes.com_erro)],
      ['15/11 07:00', '', 'Concluído', '800 de 800', String(L.estoqueOk.com_erro)],
    ];
    expect(esperado.map((e) => e[4]), 'Com erro calculado à mão').toEqual(['800', '0', '0']);
    for (let i = 0; i < esperado.length; i++) {
      const cel = (await linhas.nth(i).locator('td').allInnerTexts()).map((t) => t.trim());
      expect(cel.slice(0, 5), `lote ${i + 1} do log`).toEqual(esperado[i]);
    }
    // Cancelar só em andamento (RN-INT-15): nenhum lote do Estoque está em andamento; Ver erros só no lote que falhou ou tem erro
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toHaveCount(0);
    await expect(dialogo.getByRole('button', { name: 'Ver erros' })).toHaveCount(2);
    await expect(page.getByTestId(`integracao.lote.ver-erros.${L.estoqueOk.lote_id}`)).toHaveCount(0);

    await expect(dialogo.getByTestId('integracao.historico.reprocessar')).toHaveText(
      'Reprocessar os 2 lotes',
    );
    await dialogo.getByTestId('integracao.historico.reprocessar').click();
    await expect(page.getByText('Reprocessamento iniciado.')).toBeVisible();
    await expect(page.getByTestId('integracao.historico')).toHaveCount(0);
    expect(chamadas.reprocessados.map((r) => r.lote_id)).toEqual([
      L.estoqueFalhouAntes.lote_id,
      L.estoqueFalhou.lote_id,
    ]);
  });

  test('RN-INT-15: lote em andamento leva Cancelar no log; Reprocessar da linha refaz o único lote com avisos', async ({
    page,
  }) => {
    const chamadas = await preparar(page);
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'rota')).click();
    const dialogo = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    await expect(dialogo.getByTestId(`integracao.lote.cancelar.${L.rota.lote_id}`)).toHaveCount(1);
    // em andamento: Linhas vazia e sem Ver erros
    const rota = (
      await dialogo
        .locator('[data-testid="integracao.historico.lotes"] tbody tr')
        .first()
        .locator('td')
        .allInnerTexts()
    ).map((t) => t.trim());
    // Linhas e Com erro vazias em andamento (T-0215: `textoComErro` segue `textoLinhas`)
    expect(rota.slice(0, 5)).toEqual(['15/11 14:39', '', 'Em andamento', '', '']);
    await expect(page.getByTestId(`integracao.lote.ver-erros.${L.rota.lote_id}`)).toHaveCount(0);
    await expect(dialogo.getByTestId('integracao.historico.reprocessar')).toHaveCount(0);
    await dialogo.getByRole('button', { name: 'Fechar' }).click();
    await expect(page).not.toHaveURL(/historico=/);

    await (await itemDoMenu(page, 'reprocessar', 'preco')).click();
    await expect(page.getByText('Reprocessamento iniciado.')).toBeVisible();
    expect(chamadas.reprocessados.map((r) => r.lote_id)).toEqual([L.preco.lote_id]);
  });

  test('RF-INT-04: "Ver erros" abre a gaveta do lote com a data e a hora da falha e os erros por linha', async ({
    page,
  }) => {
    await preparar(page);
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'estoque')).click();
    await page.getByTestId(`integracao.lote.ver-erros.${L.estoqueFalhou.lote_id}`).click();
    await expect(page).toHaveURL(new RegExp(`lote=${L.estoqueFalhou.lote_id}`));
    const detalhe = page.getByTestId('integracao.lote-detalhe');
    await expect(detalhe).toBeVisible();
    // 15:10:45Z = 11:10 em Manaus
    await expect(detalhe).toContainText('Com falha');
    await expect(detalhe).toContainText('falhou em 15/11/2026 11:10');
    await expect(detalhe.getByTestId('integracao.erros')).toContainText('Falta a quantidade.');
    await expect(detalhe.getByTestId('integracao.erros')).toContainText('EST-005');
    // com a gaveta aberta o log some
    await expect(page.getByTestId('integracao.historico')).toHaveCount(0);
  });

  test('RN-INT-15 (T-0215): Visualizar log → Ver erros mostra por linha o código do registro e o motivo, sem CPF/CNPJ; fechar volta ao log', async ({
    page,
  }) => {
    const chamadas = await preparar(page);
    await abrirMonitor(page);
    const item = await itemDoMenu(page, 'historico', 'preco');
    await expect(item).toHaveText('Visualizar log');
    await item.click();
    await expect(page).toHaveURL(/historico=preco/);
    const log = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    await expect(log).toContainText('Log — Preços');
    // concluído com avisos: 1.180 de 1.240 integradas e 60 com erro (1.240 − 60 = 1.180)
    const cel = (
      await log.locator('[data-testid="integracao.historico.lotes"] tbody tr').first().locator('td').allInnerTexts()
    ).map((t) => t.trim());
    expect(cel.slice(0, 5)).toEqual(['15/11 13:00', '', 'Concluído com avisos', '1.180 de 1.240', '60']);

    await log.getByTestId(`integracao.lote.ver-erros.${L.preco.lote_id}`).click();
    await expect(page).toHaveURL(new RegExp(`lote=${L.preco.lote_id}`));
    const detalhe = page.getByTestId('integracao.lote-detalhe');
    await expect(detalhe).toBeVisible();
    await expect(page.getByTestId('integracao.historico'), 'com a gaveta aberta o log some').toHaveCount(0);

    const linhas = detalhe.locator('[data-testid="integracao.erros"] tbody tr');
    await expect(linhas).toHaveCount(ERROS_PRECO_ESPERADO.length);
    expect(chamadas.urls.some((u) => u.includes(`/integracao/lotes/${L.preco.lote_id}/erros`))).toBe(true);
    for (let i = 0; i < ERROS_PRECO_ESPERADO.length; i++) {
      const [linha, motivo, codigos, reprocessavel] = ERROS_PRECO_ESPERADO[i]!;
      const tds = linhas.nth(i).locator('td');
      expect((await tds.nth(0).innerText()).trim(), `erro ${i + 1}: Linha`).toBe(linha);
      const mensagem = (await tds.nth(1).innerText())
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean);
      expect(mensagem, `erro ${i + 1}: motivo legível e código do registro`).toEqual([motivo, codigos]);
      expect((await tds.nth(2).innerText()).trim(), `erro ${i + 1}: Reprocessável`).toBe(reprocessavel);
    }
    // sem dado pessoal (RN-INT-15): o valor bruto da linha não aparece, nem formatado nem só com dígitos
    const texto = await detalhe.innerText();
    for (const proibido of [CPF_FICTICIO, CNPJ_FICTICIO, '11222333000181', '12345678909', 'valor_da_linha'])
      expect(texto, `"${proibido}" fora da gaveta`).not.toContain(proibido);
    expect(texto, 'nenhum CPF formatado').not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    expect(texto, 'nenhum CNPJ formatado').not.toMatch(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
    expect(texto, 'nenhuma sequência de 11 ou 14 dígitos').not.toMatch(/(^|\D)(\d{11}|\d{14})(\D|$)/);

    // fechar a gaveta volta ao log da mesma entidade
    await page.getByRole('button', { name: 'Fechar painel' }).click();
    await expect(page.getByTestId('integracao.lote-detalhe')).toHaveCount(0);
    await expect(page).not.toHaveURL(/lote=/);
    await expect(log).toContainText('Log — Preços');
  });

  test('T-0215 a 390 px: no log, o "Ver erros", a data de Recebido e a Situação cabem inteiros, sem corte na borda', async ({ page }) => {
    await preparar(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'estoque')).click();
    const log = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    const linhas = log.locator('[data-testid="integracao.historico.lotes"] tbody tr');
    await expect(linhas).toHaveCount(3);
    const verErros = log.getByRole('button', { name: 'Ver erros' });
    await expect(verErros).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(verErros.nth(i)).toBeVisible();
      expect(await verErros.nth(i).evaluate(cabeInteiro), `Ver erros ${i + 1} sem corte`).toEqual([]);
    }
    const recebido = ['15/11 11:10', '15/11 09:00', '15/11 07:00'];
    for (let i = 0; i < recebido.length; i++) {
      const td = linhas.nth(i).locator('td').first();
      await expect(td).toHaveText(recebido[i]!);
      expect(await td.evaluate(cabeInteiro), `Recebido ${recebido[i]} sem corte`).toEqual([]);
      // Situação inteira (o "Com falha" / "Concluído" da folha não pode ir para reticências)
      const situacao = linhas.nth(i).locator('td').nth(2);
      await expect(situacao).toHaveText(['Com falha', 'Com falha', 'Concluído'][i]!);
      expect(await situacao.evaluate(cabeInteiro), `Situação do lote ${i + 1} sem corte`).toEqual([]);
    }
  });

  test('T-0215 a 1366 px: log no diálogo de 880 px; cabeçalho "Com erro" e o "x de y" mais largo do log sem corte', async ({ page }) => {
    await preparar(page);
    await abrirMonitor(page);
    // Notas fiscais: o "x de y" mais largo da massa ("12.000 de 12.000", 1 lote, 0 com erro)
    await (await itemDoMenu(page, 'historico', 'nota')).click();
    const log = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    await expect(log).toContainText('Log — Notas fiscais');
    // diálogo extra-largo: 880 px (`sm:max-w-[880px]`) a 1366 px
    const larguraDialogo = await log.evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.round(larguraDialogo), 'diálogo do log com 880 px').toBe(880);
    const tabela = log.getByTestId('integracao.historico.lotes');
    // cabeçalhos com as larguras fixas do desenho; a Situação fica com o que sobra e é a maior coluna
    const ths = tabela.locator('thead th');
    const cab = (await ths.allTextContents()).map((t) => t.trim());
    expect(cab).toEqual(['Recebido', 'Falhou', 'Situação', 'Linhas', 'Com erro', '']);
    const larguras = await ths.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect([larguras[0], larguras[1], larguras[3], larguras[4], larguras[5]], 'Recebido, Falhou, Linhas, Com erro, ações').toEqual([
      116, 116, 156, 92, 92,
    ]);
    expect(larguras[2]!, 'Situação com o que sobra').toBeGreaterThan(156);
    expect(await ths.nth(4).evaluate(cabeInteiro), 'cabeçalho "Com erro" sem corte').toEqual([]);
    const linhas = tabela.locator('tbody tr');
    await expect(linhas).toHaveCount(1);
    const cel = (await linhas.first().locator('td').allInnerTexts()).map((t) => t.trim());
    expect(cel.slice(0, 5)).toEqual(['14/11 23:50', '', 'Concluído', '12.000 de 12.000', '0']);
    for (const [i, nome] of [
      [3, 'Linhas "12.000 de 12.000"'],
      [4, 'Com erro'],
      [0, 'Recebido'],
    ] as const) {
      const td = linhas.first().locator('td').nth(i);
      expect(await td.evaluate(cabeInteiro), `${nome} sem corte`).toEqual([]);
      // numa linha só: a altura do texto é a de uma linha
      const linhasDeTexto = await td.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(linhasDeTexto, `${nome} numa linha só`).toBe(1);
    }
  });

  test('RN-INT-16: sem permissão, o popup pede a senha de quem autoriza; erro limpa a senha; 429 avisa; a senha nunca vai na URL', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'autorizar' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    const dialogo = page.locator('[role="dialog"]').filter({ hasText: 'Autorizar reprocessamento' });
    await expect(dialogo).toBeVisible();
    await expect(page.getByTestId('integracao.autorizar.quem')).toHaveValue(AUTORIZADORES.itens[0]!.id);
    await expect(page.getByTestId('integracao.autorizar.confirmar')).toBeDisabled();
    // um rótulo só no popup ("Senha de" + quem autoriza); o campo leva o nome acessível da pessoa escolhida
    await expect(dialogo.locator('label:visible')).toHaveText(['Senha de']);
    await expect(page.getByLabel(`Senha de ${AUTORIZADORES.itens[0]!.nome}`)).toHaveCount(1);
    const senha = page.locator('#integracao-autorizar-senha');
    for (let i = 1; i <= 5; i++) {
      await senha.fill(`senha-ficticia-${i}`);
      await page.getByTestId('integracao.autorizar.confirmar').click();
      await expect(dialogo).toContainText('Senha incorreta.');
      await expect(senha).toHaveValue('');
    }
    await senha.fill('senha-ficticia-6');
    await page.getByTestId('integracao.autorizar.confirmar').click();
    await expect(dialogo).toContainText('Muitas tentativas. Tente de novo em alguns minutos.');
    expect(chamadas.urls.filter((u) => u.includes('senha-ficticia'))).toEqual([]);
    expect(chamadas.reprocessados).toEqual([]);
  });

  test('RN-INT-16: uma autorização vale para os n lotes da entidade, com quem autorizou em cada chamada', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'autorizar-ok' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    await page.locator('#integracao-autorizar-senha').fill('senha-ficticia-certa');
    await page.getByTestId('integracao.autorizar.confirmar').click();
    await expect(page.getByText('Reprocessamento iniciado.')).toBeVisible();
    await expect(
      page.locator('[role="dialog"]').filter({ hasText: 'Autorizar reprocessamento' }),
    ).toHaveCount(0);
    const quem = AUTORIZADORES.itens[0]!.id;
    expect(chamadas.reprocessados).toEqual([
      { lote_id: L.estoqueFalhouAntes.lote_id, autorizador_id: quem },
      { lote_id: L.estoqueFalhou.lote_id, autorizador_id: quem },
    ]);
    expect(chamadas.urls.filter((u) => u.includes('senha-ficticia'))).toEqual([]);
  });

  test('RN-INT-15: lote com o conteúdo apagado (409) não impede os outros; o aviso diz quantos foram e qual falhou (D-V1019-02)', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'expirado' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    await expect(avisos(page)).toContainText(
      `1 de 2 lotes reprocessados. Falhou ${ANTES}: ${EXPIRADO.mensagem}`,
    );
    // do mais antigo (o que expirou) ao mais recente, que tem de ir
    expect(chamadas.tentados).toEqual([L.estoqueFalhouAntes.lote_id, L.estoqueFalhou.lote_id]);
    expect(chamadas.reprocessados.map((r) => r.lote_id)).toEqual([L.estoqueFalhou.lote_id]);
    await expect(avisos(page)).not.toContainText('Reprocessamento iniciado.');
  });

  test('RN-INT-15: todos os lotes com erro do próprio lote: "Nenhum lote reprocessado." e cada falha com a sua mensagem', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'expirado-todos' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'estoque')).click();
    await page.getByTestId('integracao.historico.reprocessar').click();
    await expect(avisos(page)).toContainText(
      `Nenhum lote reprocessado. Falhou ${ANTES}: ${EXPIRADO.mensagem} Falhou ${DEPOIS}: ${NAO_PODE.mensagem}`,
    );
    await expect(avisos(page)).not.toContainText('0 de 2');
    expect(chamadas.tentados).toEqual([L.estoqueFalhouAntes.lote_id, L.estoqueFalhou.lote_id]);
    expect(chamadas.reprocessados).toEqual([]);
  });

  test('RN-INT-15: erro que não é do lote (serviço fora) para a fila e não tenta os outros', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'fora' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    await expect(avisos(page)).toContainText(`Nenhum lote reprocessado. Falhou ${ANTES}: ${FORA.mensagem}`);
    expect(chamadas.tentados).toEqual([L.estoqueFalhouAntes.lote_id]);
    expect(chamadas.reprocessados).toEqual([]);
    // o popup de senha não abre: não é caso de autorização
    await expect(
      page.locator('[role="dialog"]').filter({ hasText: 'Autorizar reprocessamento' }),
    ).toHaveCount(0);
  });

  test('RN-INT-16: limite (429) no meio da fila mantém o popup só com os lotes restantes; o que já foi não é refeito', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'autorizar-limite' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    const dialogo = page.locator('[role="dialog"]').filter({ hasText: 'Autorizar reprocessamento' });
    const senha = page.locator('#integracao-autorizar-senha');
    await senha.fill('senha-ficticia-certa');
    await page.getByTestId('integracao.autorizar.confirmar').click();
    await expect(dialogo).toContainText(LIMITE.mensagem);
    await expect(senha).toHaveValue('');
    expect(chamadas.reprocessados.map((r) => r.lote_id)).toEqual([L.estoqueFalhouAntes.lote_id]);

    await senha.fill('senha-ficticia-certa');
    await page.getByTestId('integracao.autorizar.confirmar').click();
    await expect(avisos(page)).toContainText('Reprocessamento iniciado.');
    await expect(dialogo).toHaveCount(0);
    const quem = AUTORIZADORES.itens[0]!.id;
    // 1º POST sem autorizador (403, abre o popup); com a senha: o 1º lote vai, o 2º leva 429; a 2ª autorização vai só para o lote
    // que faltava (sem 409 `lote_nao_pode_reprocessar` no que já foi)
    expect(chamadas.tentados).toEqual([
      L.estoqueFalhouAntes.lote_id,
      L.estoqueFalhouAntes.lote_id,
      L.estoqueFalhou.lote_id,
      L.estoqueFalhou.lote_id,
    ]);
    expect(chamadas.reprocessados).toEqual([
      { lote_id: L.estoqueFalhouAntes.lote_id, autorizador_id: quem },
      { lote_id: L.estoqueFalhou.lote_id, autorizador_id: quem },
    ]);
    expect(chamadas.urls.filter((u) => u.includes('senha-ficticia'))).toEqual([]);
  });

  test('RN-INT-16: no popup, lote com o conteúdo apagado segue com os outros e fecha com o aviso parcial', async ({
    page,
  }) => {
    const chamadas = await preparar(page, { reprocessar: 'autorizar-expirado' });
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'reprocessar', 'estoque')).click();
    await page.locator('#integracao-autorizar-senha').fill('senha-ficticia-certa');
    await page.getByTestId('integracao.autorizar.confirmar').click();
    await expect(avisos(page)).toContainText(
      `1 de 2 lotes reprocessados. Falhou ${ANTES}: ${EXPIRADO.mensagem}`,
    );
    await expect(
      page.locator('[role="dialog"]').filter({ hasText: 'Autorizar reprocessamento' }),
    ).toHaveCount(0);
    expect(chamadas.reprocessados.map((r) => r.lote_id)).toEqual([L.estoqueFalhou.lote_id]);
  });

  test('RN-INT-15: lote cancelado no log: Situação Cancelado, Linhas e Com erro vazias, sem Cancelar, Ver erros nem Reprocessar', async ({
    page,
  }) => {
    await preparar(page);
    await abrirMonitor(page);
    await (await itemDoMenu(page, 'historico', 'vendedor')).click();
    const dialogo = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    await expect(dialogo).toContainText('Log — Vendedores');
    const cel = (
      await dialogo
        .locator('[data-testid="integracao.historico.lotes"] tbody tr')
        .first()
        .locator('td')
        .allInnerTexts()
    ).map((t) => t.trim());
    // cancelado: Linhas e Com erro vazias (não "0")
    expect(cel.slice(0, 5)).toEqual(['15/11 06:00', '', 'Cancelado', '', '']);
    await expect(page.getByTestId(`integracao.lote.cancelar.${L.vendedor.lote_id}`)).toHaveCount(0);
    await expect(page.getByTestId(`integracao.lote.ver-erros.${L.vendedor.lote_id}`)).toHaveCount(0);
    await expect(dialogo.getByTestId('integracao.historico.reprocessar')).toHaveCount(0);
  });

  test('De-para na seção Integração de Parâmetros (opção Parâmetros › Integração acesa no menu), com Alertas, folha e vazio', async ({
    page,
  }) => {
    await preparar(page);
    await page.goto('/parametros/integracao');
    await expect(page.getByRole('heading', { name: 'De-para de códigos' })).toBeVisible({ timeout: 120_000 });
    const menu = page.getByTestId('menu-bko');
    await expect(menu.getByTestId('nav-parametros-integracao')).toHaveAttribute('aria-current', 'page');
    await expect(menu.locator('a[aria-current="page"]'), 'só a opção da seção acesa').toHaveCount(1);
    await expect(page.getByTestId('parametros-integracao-de-para')).toBeVisible();
    await expect(page.locator('main')).toContainText('5 pedidos retidos: condição 28D sem código do ERP');
    await page.getByRole('button', { name: 'Novo de-para' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Novo de-para' })).toBeVisible();
  });

  test('De-para vazio: só o texto, "Novo de-para" só no cabeçalho, sem filtros nem busca (RD-0967)', async ({
    page,
  }) => {
    await preparar(page, { mapeamentosVazio: true });
    await page.goto('/parametros/integracao');
    await expect(page.getByText('Nenhum de-para ainda.')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole('button', { name: 'Novo de-para' })).toHaveCount(1);
    await expect(page.getByTestId('integracao.mapeamento.filtro-entidade')).toHaveCount(0);
    await expect(page.getByTestId('integracao.mapeamento.busca')).toHaveCount(0);
  });

  test('RN-INT-08: os 5 cards de Pedidos mostram os números prontos de MonitorResumo.resumo_pedidos, só informativos', async ({
    page,
  }) => {
    await preparar(page);
    await page.goto('/pedidos');
    await expect(page.getByTestId('pedidos.cards-erp')).toBeVisible({ timeout: 120_000 });
    for (const [tid, rotulo, valor, cor] of CARDS) {
      const card = page.getByTestId(`pedidos.card-erp.${tid}`);
      await expect(card).toContainText(rotulo);
      await expect(card, `${rotulo}: número no padrão pt-BR`).toContainText(valor);
      if (cor) await expect(card.locator(`.${cor}`)).toHaveCount(1);
      await expect(card.locator('button, a')).toHaveCount(0);
    }
  });

  for (const [nome, c] of [
    ['sem licença do módulo Integração', { modulos: ['core', 'catalogo', 'vendedor'], monitorStatus: 403 }],
    ['sem monitor.ver (gerente)', { perfil: 'gerente', monitorStatus: 403 }],
  ] as Array<[string, Cenario]>) {
    test(`${nome}: cards e De-para somem e a página de Pedidos continua inteira`, async ({ page }) => {
      const erros: string[] = [];
      page.on('pageerror', (e) => erros.push(String(e)));
      await preparar(page, c);
      await page.goto('/pedidos');
      await expect(page.getByTestId('pedidos.tabela')).toBeVisible({ timeout: 120_000 });
      await page.waitForTimeout(1_000);
      await expect(page.getByTestId('pedidos.cards-erp')).toHaveCount(0);
      expect(erros).toEqual([]);
      const menu = page.getByTestId('menu-bko');
      await abrirGrupo(page, 'parametros');
      await expect(menu.getByTestId('nav-parametros-integracao'), 'Integração fora das opções de Parâmetros').toHaveCount(0);
      await menu.locator('a[data-testid^="nav-parametros-"]').first().click();
      await expect(page.getByTestId('pagina-parametros')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('parametros-conteudo-integracao')).toHaveCount(0);
    });
  }
});

/**
 * RN-INT-15 no BKO: a Situação de cada lote no log ("Visualizar log", T-0215) usa só os 5 status (`rotuloDoLote`), inclusive os estados brutos do Hub
 * (`recebido`, `concluido_com_erros`, `falhou`, `cancelado`), sem os rótulos antigos. Antes esta regra era conferida no selo da carga
 * por CSV do portal `config.`; a carga por arquivo saiu do portal (spec portal-config-enxuto §10.1) e o selo fica só no BKO.
 * Esperado à mão: rota recebido → Em andamento; preço concluido_com_erros → Concluído com avisos; estoque falhou → Com falha e
 * concluido → Concluído; vendedor cancelado → Cancelado. A coluna "Com erro" de cada um desses lotes é conferida nos testes do log de
 * cada entidade (Estoque, Preços, lote em andamento e lote cancelado).
 */
const CINCO_STATUS = ['Em andamento', 'Concluído', 'Concluído com avisos', 'Com falha', 'Cancelado'];
const SITUACAO_POR_ENTIDADE: Array<[string, string[]]> = [
  ['rota', ['Em andamento']],
  ['preco', ['Concluído com avisos']],
  ['estoque', ['Com falha', 'Com falha', 'Concluído']],
  ['vendedor', ['Cancelado']],
];

test('RN-INT-15: log do BKO — a Situação mostra os 5 status, sem os rótulos antigos', async ({
  page,
}) => {
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  await preparar(page);
  await abrirMonitor(page);
  const vistos = new Set<string>();
  for (const [entidade, esperado] of SITUACAO_POR_ENTIDADE) {
    await (await itemDoMenu(page, 'historico', entidade)).click();
    const dialogo = page.locator('[role="dialog"]').filter({ has: page.getByTestId('integracao.historico') });
    const linhas = dialogo.locator('[data-testid="integracao.historico.lotes"] tbody tr');
    await expect(linhas).toHaveCount(esperado.length);
    const situacoes: string[] = [];
    for (let i = 0; i < esperado.length; i++) {
      situacoes.push((await linhas.nth(i).locator('td').nth(2).innerText()).trim());
    }
    expect(situacoes, `Situação no log de ${entidade}`).toEqual(esperado);
    for (const s of situacoes) {
      expect(CINCO_STATUS, s).toContain(s);
      vistos.add(s);
    }
    for (const velho of [
      'Na fila',
      'Gravando',
      'Concluído com erros',
      'Falhou',
      'recebido',
      'concluido_com_erros',
      'falhou',
    ])
      expect(situacoes, velho).not.toContain(velho);
    await dialogo.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByTestId('integracao.historico')).toHaveCount(0);
  }
  expect([...vistos].sort()).toEqual([...CINCO_STATUS].sort());
  expect(erros).toEqual([]);
});

/**
 * Portal `config.` (spec portal-config-enxuto §10.1 e §10.2; R-20261124-090510): a página da empresa tem as abas "Integração · Dados ·
 * Empresa" para o time da Macuxi ("Dados" só para ele), com a Integração aberta por padrão; a aba Bases (carga por CSV) e a "Integração
 * automática" saíram. O `#bases` antigo cai na Integração, cada aba fica no `#` (o F5 volta nela), e o portal não chama mais a ordem de
 * carga, a carga por arquivo nem a Equipe por CSV. A aba Dados só monta quando é aberta.
 * Host `config.localhost` (o Chromium resolve `*.localhost` para o próprio aparelho); sessão fictícia do time da Macuxi.
 */
const TENANT_PORTAL = '0f000000-0000-4000-8000-0000000000aa';

test('Portal config.: abas Integração · Dados · Empresa para o time da Macuxi (Integração por padrão; #bases cai nela), sem a carga por CSV', async ({
  page,
  baseURL,
}) => {
  const portal = (baseURL ?? 'http://localhost:3000').replace('//localhost', '//config.localhost');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.clock.install({ time: new Date(AGORA) });
  const agoraMs = Date.parse(AGORA);
  await page.addInitScript((s) => sessionStorage.setItem('macuxi.portal.sessao', JSON.stringify(s)), {
    token: 'token-ficticio-do-portal-0123456789',
    expira_em: new Date(agoraMs + 4 * 3600_000).toISOString(),
    sessao_expira_em: new Date(agoraMs + 8 * 3600_000).toISOString(),
    tipo: 'super_admin',
    empresa: null,
    empresas: [],
  });
  const erros: string[] = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  const chamadas: string[] = [];
  await page.route('**/api-proxy/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api-proxy(\/v1)?/, '');
    chamadas.push(`${req.method()} ${p}`);
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/plataforma/empresas')
      return json(200, {
        itens: [
          {
            id: TENANT_PORTAL,
            codigo: 'DIST01',
            razao_social: 'Distribuidora Fictícia Ltda',
            cnpj: '11222333000181',
            fuso: FUSO,
            status: 'ativo',
            criada_em: '2026-11-01T12:00:00.000Z',
            modulos: [
              { modulo: 'core', licencas: 10 },
              { modulo: 'integracao', licencas: null },
            ],
          },
        ],
      });
    if (p === '/integracao/conectores') return json(200, { itens: [] });
    if (p === '/integracao/monitor/detalhes') return json(200, { gerado_em: AGORA, entidades: [], conectores: [] });
    return json(404, { codigo: 'nao_encontrado', mensagem: 'Rota não simulada.' });
  });

  // endereço antigo com `#bases`: abre na Integração
  await page.goto(`${portal}/empresas/${TENANT_PORTAL}#bases`);
  const abas = page.getByRole('tablist', { name: 'Seções da empresa' }).getByRole('tab');
  await expect(abas).toHaveCount(3, { timeout: 120_000 });
  expect((await abas.allInnerTexts()).map((t) => t.trim())).toEqual(['Integração', 'Dados', 'Empresa']);
  await expect(page.getByTestId('empresa-pagina.aba-integracao')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('empresa-pagina.aba-dados')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByTestId('empresa-pagina.aba-empresa')).toHaveAttribute('aria-selected', 'false');
  // a aba Dados só monta quando abre
  await expect(page.getByTestId('dados.aba')).toHaveCount(0);
  await expect(page.getByTestId('integracao.aba')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Integração via Conector' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Integração via API' })).toBeVisible();

  // o que saiu com a aba Bases e com a "Integração automática"
  const saiu = async () => {
    await expect(page.getByTestId('empresa-pagina.aba-bases')).toHaveCount(0);
    await expect(page.getByTestId('empresa-pagina.bases')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Bases' })).toHaveCount(0);
    await expect(page.locator('[data-testid^="base-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="equipe-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="integracao.confirmar-"]')).toHaveCount(0);
    await expect(page.getByTestId('integracao.ja-copiei')).toHaveCount(0);
    await expect(page.getByText('Integração automática')).toHaveCount(0);
    await expect(page.locator('#empresa-painel-integracao input[type="file"]')).toHaveCount(0);
  };
  await saiu();

  // aba Dados (só o time da Macuxi): o `#` guarda a aba e mostra a tabela por entidade dos detalhes do monitor (vazia na massa)
  await page.getByTestId('empresa-pagina.aba-dados').click();
  await expect(page).toHaveURL(/#dados$/);
  await expect(page.getByTestId('empresa-pagina.aba-dados')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('empresa-pagina.aba-integracao')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByTestId('dados.aba')).toBeVisible();
  await expect(page.getByTestId('integracao.aba')).toBeHidden();
  await expect(page.getByTestId('dados.aba')).toContainText('Nenhuma entidade no Hub.');
  await saiu();
  await page.reload();
  await expect(page.getByTestId('empresa-pagina.aba-dados')).toHaveAttribute('aria-selected', 'true', { timeout: 120_000 });
  await expect(page.getByTestId('dados.aba')).toBeVisible();

  // aba Empresa: o `#` guarda a aba e o F5 volta nela
  await page.getByTestId('empresa-pagina.aba-empresa').click();
  await expect(page).toHaveURL(/#empresa$/);
  await expect(page.getByTestId('empresa-pagina.aba-empresa')).toHaveAttribute('aria-selected', 'true');
  await saiu();
  await page.reload();
  await expect(page.getByTestId('empresa-pagina.aba-empresa')).toHaveAttribute('aria-selected', 'true', {
    timeout: 120_000,
  });
  await page.getByTestId('empresa-pagina.aba-integracao').click();
  await expect(page).toHaveURL(/#integracao$/);
  await expect(page.getByTestId('integracao.aba')).toBeVisible();
  await saiu();

  // o portal não chama mais a carga por arquivo, a ordem de carga nem a Equipe por CSV
  expect(
    chamadas.filter((c) => /\/integracao\/(cargas-arquivo|ordem-carga)|\/core\/equipe\//.test(c)),
  ).toEqual([]);
  expect(erros).toEqual([]);
});
