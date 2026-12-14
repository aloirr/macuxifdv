/**
 * Push do pedido (`receber`; T-0029 §4, ADR 0011). Uma transação por item (como `visita-push.ts` do Core); regra violada
 * vira `rejeitado` só daquele item, erro de banco ou consulta indisponível (503) derruba o lote para o aparelho reenviar.
 * Ordem: remover → id do payload → perfil → idempotência (RN-VEN-33) → carteira (RN-CORE-04) → cadastro
 * (`core.cadastro_resumo@1`) → preço (`catalogo.precos_cliente@1`, RN-CAT-06) → condição (RN-VEN-14) → alçada (RN-VEN-10).
 * O total do servidor vale (RN-VEN-02). Sem dado pessoal em log.
 * T-0053 (pré-venda): `tipo = orcamento` não passa pela alçada, não publica evento e não vai para o ERP (RN-VEN-32); cliente
 * inativo só aceita orçamento (RN-VEN-13); pedido com `orcamento_origem_id` converte o orçamento uma vez (RF-VEN-03). As
 * colunas da pré-venda vão pelo repositório (`pre-venda.ts`) até a migração 0013.
 * Pedido em nome (RN-VEN-35, RF-GES-05): `vendedor_id` do payload ≠ usuário do token. O dono é o vendedor (conta na meta e no
 * ranking), o autor é SEMPRE o token (`autor_id`); a API confere perfil (supervisor/gerente), equipe/área e a alçada do gestor.
 */
import { createHash } from 'node:crypto';
import { CONSULTA_PRECOS_CLIENTE } from '@macuxi/catalogo/contracts';
import { CONSULTA_CADASTRO_RESUMO, CONSULTA_FILIAIS, type LimiteDesconto } from '@macuxi/core/contracts';
import { ErroHttpModulo, fracaoLiberadaNaPorta, promotorNaRequisicao, type ClienteBanco, type ContextoBase, type ItemPush, type ResultadoItemPush, type TransacaoTenant } from '@macuxi/platform-sdk';
import {
  EVENTO_PEDIDO_APROVACAO_SOLICITADA_V2,
  EVENTO_PEDIDO_APROVADO,
  EVENTO_PEDIDO_CRIADO,
  EVENTO_PEDIDO_CRIADO_V2,
  EVENTO_PEDIDO_STATUS_ALTERADO,
  PedidoPush,
} from '../contracts';
import {
  combinarObservacoesParaPersistencia,
  conteudoDoEnvio,
  retratoFilialDoPedido,
  dataDoPreco,
  emitidoEm,
  faixasDaConsulta,
  historicoDoOrcamento,
  precoDoOrcamentoVale,
  ehPedidoEmNome,
  momentoDaConversao,
  aplicacaoMaxOrcamento,
  mensagemCreditoSoOrcamento,
  mensagemPedidoMinimo,
  mensagemEstoqueSoOrcamento,
  marcaDoRetrato,
  modalidadePadraoDosParametros,
  MSG_RECUSA_FRETE,
  politicaDoAutor,
  politicaDosParametros,
  precoMinimoBaseCents,
  recusaDePerfil,
  enderecoDoPedido,
  enderecoHerdadoDoOrcamento,
  resolverUnidadeDoItem,
  revalidarPedido,
  situacaoDoEnvio,
  statusDoContrato,
  validadeDoOrcamento,
  validadeOrcamentoDias,
  precoDoItemNoPrazo,
  validarFrete,
  verificarPedidoEmNome,
  verificarConversao,
  verificarTipoParaCliente,
  type FaixaEscalonada,
  type FretePedido,
  type Recusa,
  type PrazoGravado,
} from '../domain';
import { enviadoAoErp } from '../domain/order';
import { haFracao, recusaDeFracao } from '../domain/quantidade';
import { quantidadeBase, temFracao } from '@macuxi/comum/quantidade';
import { verificarAcaoDaLista } from '../domain/acoes-da-lista';
import { MENSAGEM_CLIENTE_FORA_DA_CARTEIRA } from '../domain/orcamento';
import { payloadAprovado } from './aprovado-erp';
import { financeiroDoCliente } from './financeiro-aprovacao';
import { gravarAprovacoes } from './aprovacoes';
import { resolverPagamento, valoresPagamento, valorPercentualPrazo } from './pagamento';
import { montarInsertPedido, montarUpdatePedido, type ColunaPedido } from './colunas-pedido';
import { fotografarHierarquia } from './hierarquia-pedido';
import { preVenda } from './pre-venda';
import { precosCongeladosDoDocumento, type CongeladosDoDocumento } from './preco-congelado';
import { faltaDeEstoqueNaFilial, provedorSaldoDaFilial } from './estoque-filial';

/** Leitura do pedido já recebido, com trava de linha: dois reenvios iguais ao mesmo tempo não regravam itens nem eventos; o segundo espera e cai na idempotência (RN-VEN-33). */
export const SQL_PEDIDO_EXISTENTE = 'select vendedor_id, autor_id, cliente_id, hash_envio, status, numero from vendedor.pedido where id = $1 for update';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const aceito = (id: string, em?: string): ResultadoItemPush => (em ? { id, status: 'aceito', em } : { id, status: 'aceito' });
const rejeitado = (id: string, codigo: string, mensagem: string): ResultadoItemPush => ({ id, status: 'rejeitado', codigo, mensagem });
const recusa = (id: string, r: Recusa): ResultadoItemPush => rejeitado(id, r.codigo, r.mensagem);

const FORMATO_UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

/** Relógio do banco depois de gravar: o aparelho mantém o item sobreposto até um pull com horizonte posterior (ADR 0009 §3). */
async function relogioDoBanco(db: ClienteBanco): Promise<string> {
  const r = await db.query<{ em: string }>(`select to_char(clock_timestamp() at time zone 'UTC', ${FORMATO_UTC}) as em`);
  return r.rows[0]!.em;
}

interface CondicaoLinha {
  id: string;
  descricao: string;
  codigo: string;
  padrao: boolean;
}

/** RN-VEN-14: condições do cliente; sem lista própria (nenhuma linha viva) vale só a padrão do tenant. */
export async function condicoesPermitidas(db: ClienteBanco, clienteId: string): Promise<{ permitidas: CondicaoLinha[]; padrao: CondicaoLinha | null }> {
  const todas = (
    await db.query<CondicaoLinha>(
      'select id, descricao, codigo, padrao from vendedor.condicao_pagamento where ativo and deleted_at is null order by padrao desc, descricao',
    )
  ).rows;
  const doCliente = (
    await db.query<{ condicao_pagamento_id: string }>('select condicao_pagamento_id from vendedor.cliente_condicao where cliente_id = $1 and deleted_at is null', [clienteId])
  ).rows.map((r) => r.condicao_pagamento_id);
  const padrao = todas.find((c) => c.padrao) ?? null;
  const permitidas = doCliente.length > 0 ? todas.filter((c) => doCliente.includes(c.id)) : padrao ? [padrao] : [];
  return { permitidas, padrao };
}

/** RN-VEN-17: texto da recusa do endereço (nada do conteúdo digitado). */
export const MSG_ENDERECO_INVALIDO = 'Endereço de entrega incompleto. Confira CEP, rua, número, bairro, cidade e UF.';

const nomeDoEndereco = (logradouro: string | null, numero: string | null) => [logradouro, numero].filter((x) => x && x.trim() !== '').join(', ');

/**
 * Passos 4 a 7 do recebimento (cadastro, medida, frete, endereço, preço, condição, alçada), compartilhados com a edição do
 * orçamento (`orcamentos.ts`). Recusa devolve o `ResultadoItemPush` pronto; o chamador decide se vira 422 ou item rejeitado.
 */
export async function calcularDocumento(
  ctx: ContextoBase,
  db: ClienteBanco,
  tx: TransacaoTenant,
  p: PedidoPush,
  tipo: 'pedido' | 'orcamento',
  itemId: string,
  validadeFixa?: { data: string; ate: string },
  /** T-0134 (RN-VEN-18): preço de tabela por unidade já gravado no orçamento (edição ou Transformar) */
  congelados?: CongeladosDoDocumento,
  /** RN-VEN-45 */
  gravado?: PrazoGravado,
) {
  const eu = ctx.usuario.id;
  const agora = ctx.agora();
  // RN-VEN-35: dono do pedido (o vendedor) × autor (o token). Orçamento nunca é em nome.
  const donoId = tipo === 'pedido' && ehPedidoEmNome(eu, p.vendedor_id) ? p.vendedor_id! : eu;
  const emNome = donoId !== eu;
  const produtoIds = [...new Set(p.items.map((i) => i.product_id))];
  // 4) cadastro (core.cadastro_resumo@1): cliente e produtos existem e estão ativos
  const cad = await tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [p.customer_id], produto_ids: produtoIds, usuario_ids: emNome ? [eu, donoId] : [eu], endereco_ids: p.endereco_entrega_id ? [p.endereco_entrega_id] : [] });
  const cliente = cad.clientes.find((c) => c.id === p.customer_id);
  if (!cliente) return rejeitado(itemId, 'RN-VEN-13', 'Cliente inativo ou inexistente: não é possível vender.');
  // RN-VEN-13 (T-0071 §1.4 e): inativo, bloqueado ou cadastro incompleto só faz orçamento (422 com os campos que faltam)
  const soOrcamento = verificarTipoParaCliente(tipo, { ativo: cliente.ativo, bloqueado: cliente.bloqueado === true, cadastro_incompleto: cliente.cadastro_incompleto ?? false, campos_faltantes: cliente.cadastro_campos_faltantes ?? [] });
  if (soOrcamento) return recusa(itemId, soOrcamento);
  // RN-CORE-39 (T-0149): o pedido não escolhe filial; o servidor grava a filial EFETIVA do cliente (core.filiais@1), ignorando `branch_id` do aparelho
  const fil = await tx.consultar(CONSULTA_FILIAIS, { cliente_ids: [p.customer_id], external_ids: [], escopo: 'tenant' });
  // sem o dado de filiais (consulta antiga/ausente) o comportamento é o anterior: sem filial no retrato
  const filialId = fil?.clientes?.find((c) => c.cliente_id === p.customer_id)?.filial_id ?? fil?.padrao_id;
  const filialDoCliente = fil?.filiais?.find((f) => f.id === filialId);
  const retratoFilial = filialDoCliente ? retratoFilialDoPedido(filialDoCliente) : null;
  const produtos = new Map(cad.produtos.map((x) => [x.id, x]));
  const invalido = produtoIds.filter((id) => !produtos.get(id)?.ativo);
  if (invalido.length > 0) return rejeitado(itemId, 'RN-VEN-01', 'Há produto inativo ou inexistente no pedido. Atualize o catálogo e remova o item.');
  const vendedor = cad.usuarios.find((u) => u.id === donoId);
  const autor = cad.usuarios.find((u) => u.id === eu);
  if (emNome) {
    // RN-VEN-35: equipe do supervisor / área do gerente; dono precisa ser vendedor; o promotor nunca (RN-PRO-01)
    const nao = verificarPedidoEmNome({ autor: { id: eu, perfil: ctx.usuario.perfil, promotor: promotorNaRequisicao(ctx.usuario) }, vendedor_id: donoId, vendedor: vendedor ? { id: vendedor.id, perfil: vendedor.perfil } : null, visiveis: await ctx.usuariosVisiveis() });
    if (nao) return recusa(itemId, nao);
  }

  // 4b) medida vendida (RN-VEN-15; o fator vem do Core), frete (RN-VEN-16) e endereço de entrega (RN-VEN-17)
  const medidas = new Map<number, { unidade: string; fator: number }>();
  for (const [idx, it] of p.items.entries()) {
    const u = resolverUnidadeDoItem(it.unidade, produtos.get(it.product_id)!);
    if (!u.ok) return rejeitado(itemId, u.codigo, 'Medida inválida para um dos produtos. Atualize o catálogo e escolha a medida de novo.');
    medidas.set(idx, { unidade: u.unidade, fator: u.fator });
  }
  // RN-VEN-02 v3 (ADR 0076): a API revalida a fração (KG/M, 4 casas) e a trava das 24 h depois da publicação dos apps na `VERSAO_APP_FRACAO`
  const itensFracao = p.items.map((i, idx) => ({ quantidade: i.quantity, unidade: medidas.get(idx)!.unidade, fator: medidas.get(idx)!.fator }));
  const comFracao = haFracao(itensFracao);
  // sem fração a trava não importa; com fração e sem `ctx.versaoApp` ela fica fechada
  const liberada = !comFracao || (await fracaoLiberadaNaPorta(ctx.versaoApp, ctx.agora()));
  const fracao = recusaDeFracao(itensFracao, liberada);
  if (fracao) return recusa(itemId, fracao);
  const frete: FretePedido = p.frete ?? { modalidade: modalidadePadraoDosParametros(ctx.parametros()) };
  const recusaFrete = validarFrete(frete);
  if (recusaFrete) return rejeitado(itemId, recusaFrete, MSG_RECUSA_FRETE[recusaFrete]);
  let transportadora: { id: string | null; digitada: boolean; nome: string | null; documento: string | null; telefone: string | null } = { id: null, digitada: false, nome: null, documento: null, telefone: null };
  if (frete.modalidade === 'FOB') {
    if (frete.transportadora_id) {
      const t = (
        await db.query<{ id: string; nome: string; documento: string | null; telefone: string | null }>(
          'select id, nome, documento, telefone from vendedor.transportadora where id = $1 and ativo and deleted_at is null',
          [frete.transportadora_id],
        )
      ).rows[0];
      if (!t) return rejeitado(itemId, 'transportadora_invalida', 'Transportadora não encontrada ou inativa. Atualize a lista e escolha de novo.');
      transportadora = { id: t.id, digitada: false, nome: t.nome, documento: t.documento, telefone: t.telefone };
    } else if (frete.transportadora_digitada) {
      const d = frete.transportadora_digitada;
      transportadora = { id: null, digitada: true, nome: d.nome.trim(), documento: d.cnpj.replace(/\D/g, ''), telefone: d.telefone?.trim() || null };
    }
  }
  const enderecos = (cad.enderecos ?? []).filter((x) => x.cliente_id === p.customer_id);
  // RN-VEN-17 (T-0141): endereço do ERP ou o digitado só para este pedido; a API revalida (limites da NF-e) e nunca loga o conteúdo
  const alvo = enderecoDoPedido({ editado: p.endereco_entrega_editado, escolhido_id: p.endereco_entrega_id, enderecos });
  if (!alvo.ok) return rejeitado(itemId, alvo.codigo, MSG_ENDERECO_INVALIDO);
  const enderecoRetrato = alvo.retrato;

  // 5) preço na tabela do cliente, na data do pedido (RN-VEN-01, P-4; RN-CAT-06; RN-CAT-20 / RN-VEN-15)
  const em = dataDoPreco(p.created_offline_at, agora);
  const precos = await tx.consultar(CONSULTA_PRECOS_CLIENTE, { cliente_id: p.customer_id, produto_ids: produtoIds, em });
  const mapaPreco: Record<string, number | null> = {};
  const mapaFaixas: Record<string, FaixaEscalonada[]> = {};
  const mapaEmbalagens: Record<string, Record<string, number>> = {};
  for (const i of precos.itens) {
    mapaPreco[i.produto_id] = i.preco_cents;
    // RN-CAT-20 / RN-VEN-15 (Frente B): preço próprio da Caixa Master quando cadastrado na tabela; ausente = fallback automático UN × fator.
    const embLista = (i as { embalagens?: ReadonlyArray<{ unidade: string; preco_cents: number }> }).embalagens;
    if (Array.isArray(embLista) && embLista.length > 0) {
      const porUnidade: Record<string, number> = {};
      for (const u of embLista) {
        const sigla = u.unidade?.trim().toUpperCase();
        if (sigla && Number.isInteger(u.preco_cents) && u.preco_cents > 0) porUnidade[sigla] = u.preco_cents;
      }
      if (Object.keys(porUnidade).length > 0) mapaEmbalagens[i.produto_id] = porUnidade;
    }
    // RN-VEN-23: faixas vigentes da tabela escalonada (o Catálogo publica `faixas?`; ausente = sem faixa)
    const faixas = faixasDaConsulta(i);
    if (faixas.length > 0) mapaFaixas[i.produto_id] = faixas;
  }

  // 6) pagamento: forma + prazo (RN-VEN-24/25, T-0089) ou, no APK anterior, a condição de pagamento (RN-VEN-14 legado)
  const pg = await resolverPagamento(ctx, db, tx, p, cliente, tipo, gravado);
  if (!pg.ok) return rejeitado(itemId, pg.codigo, pg.mensagem);

  // RN-VEN-18/44: ver precoDoItemNoPrazo (a mesma função do aparelho)
  const bpDoProduto: Record<string, number> = {};
  for (const pid of produtoIds) {
    const e = precoDoItemNoPrazo({ congelado_cents: congelados?.precos[pid], congelado_bp: congelados?.percentual_ajuste_bp, hoje_cents: mapaPreco[pid] ?? null, faixas_hoje: mapaFaixas[pid], percentual_ajuste_bp: pg.percentual_ajuste_bp });
    bpDoProduto[pid] = e.percentual_ajuste_bp;
    if (!e.congelado) continue;
    mapaPreco[pid] = e.preco_unidade_cents;
    delete mapaFaixas[pid];
    delete mapaEmbalagens[pid];
  }
  const pagamento = pg.pagamento;
  let condicao: CondicaoLinha | null = null;
  if (!pagamento) {
    const { permitidas, padrao } = await condicoesPermitidas(db, p.customer_id);
    condicao = padrao;
    if (p.condicao_pagamento_id) {
      condicao = permitidas.find((c) => c.id === p.condicao_pagamento_id) ?? null;
      if (!condicao) return rejeitado(itemId, 'RN-VEN-14', 'Condição de pagamento não permitida para este cliente. Escolha outra.');
    }
  }

  // 6b) crédito (RN-VEN-12) e inadimplência (RN-VEN-13): o servidor recalcula e vale a lista dele (T-0184). Orçamento não passa por aqui.
  const financeiro = tipo === 'pedido' ? await financeiroDoCliente(ctx, db, tx, p.customer_id) : undefined;

  // RN-VEN-20 (T-0149, v1.0.39): sem estoque na FILIAL do cliente (saldo da filial − reservas da mesma filial); o que fazer vem de `estoque_insuficiente_acao`
  const faltaEstoque = tipo === 'pedido' ? await faltaDeEstoqueNaFilial(db, provedorSaldoDaFilial(tx), p.items.map((i, idx) => ({ produto_id: i.product_id, quantidade_base: quantidadeBase(i.quantity, medidas.get(idx)!.fator) })), retratoFilial?.filial_id ?? null, p.id) : [];

  // 7) alçada de desconto (RN-VEN-10), preço e totais do servidor (RN-VEN-02)
  const rv = revalidarPedido({
    perfil: ctx.usuario.perfil,
    promotor: promotorNaRequisicao(ctx.usuario),
    em_nome: emNome,
    tipo,
    // RN-VEN-11a (T-0168): o limite é o do AUTOR (o gestor, em nome); emissor antigo sem os campos = padrão
    limite: autor as Partial<LimiteDesconto> | undefined,
    vendedor_id: donoId,
    cliente_id: p.customer_id,
    carteira: [p.customer_id],
    desconto_pct: p.discount_pct,
    acrescimo_pct: p.acrescimo_pct ?? 0,
    desconto_valor_cents: p.desconto_valor_cents ?? 0,
    acrescimo_valor_cents: p.acrescimo_valor_cents ?? 0,
    itens: p.items.map((i, idx) => {
      const bpItem = bpDoProduto[i.product_id] ?? pg.percentual_ajuste_bp;
      return {
      product_id: i.product_id,
      sku: produtos.get(i.product_id)?.sku ?? i.product_id,
      quantity: i.quantity,
      unidade: medidas.get(idx)!.unidade,
      fator: medidas.get(idx)!.fator,
      desconto_pct: i.desconto_pct ?? 0,
      acrescimo_pct: i.acrescimo_pct ?? 0,
      desconto_unitario_cents: i.desconto_unitario_cents ?? 0,
      acrescimo_unitario_cents: i.acrescimo_unitario_cents ?? 0,
      // RN-VEN-11: mínimo por unidade base = preço de venda × (1 − desconto máximo efetivo), do Core (null = sem preço de venda, sem mínimo)
      // T-0084 (RN-VEN-19): retrato do aparelho; nulo/ausente = sem aplicação
      aplicacao: i.aplicacao ?? null,
      // RN-VEN-43: o mínimo parte da tabela ajustada pelo prazo; o preço congelado do orçamento (RN-VEN-18) já está gravado ajustado
      percentual_ajuste_bp: bpItem,
      preco_minimo_base_cents: precoMinimoBaseCents({ preco_venda_cents: produtos.get(i.product_id)?.preco_venda_cents ?? null, desconto_maximo_pct: produtos.get(i.product_id)?.desconto_maximo_pct ?? 100, percentual_ajuste_bp: bpItem }),
      };
    }),
    percentual_ajuste_bp: pg.percentual_ajuste_bp,
    precos: mapaPreco,
    precos_embalagens: mapaEmbalagens,
    faixas: mapaFaixas,
    financeiro: financeiro?.para_aprovacao,
    prazo_medio_dias: pagamento?.prazo.prazo_medio_dias,
    // RN-VEN-12/20/22 (v1.0.39): o domain decide pelos parâmetros do tenant (ação do crédito e do estoque, níveis de Alçadas, mínimo)
    parametros: ctx.parametros(),
    falta_estoque: faltaEstoque.length > 0,
    // RN-VEN-45: percentual divergente aceito = aviso na linha do tempo, fora da alçada
    percentual_mudou: pg.percentual_mudou,
    aplicacao_max: aplicacaoMaxOrcamento(ctx.parametros()),
    // RN-VEN-10: o pedido do gestor usa a alçada do gestor
    policy: emNome ? politicaDoAutor(politicaDosParametros(ctx.parametros()), ctx.usuario.perfil) : politicaDosParametros(ctx.parametros()),
    total_aparelho_cents: p.total_cents,
    // RN-GES-04 (T-0187, P4 A): no pedido em nome o autor não aprova o próprio pedido
    ...(emNome ? { autor_perfil: ctx.usuario.perfil } : {}),
  });
  if (!rv.ok) return recusa(itemId, rv);
  if (tipo === 'pedido') {
    // RN-VEN-22 (PA-3, PA-4), RN-VEN-12 (P-6) e RN-VEN-20: o que os parâmetros mandam fazer (o domain decide; consulta financeira indisponível não bloqueia)
    const ef = rv.efeitos;
    if (ef.abaixo_do_minimo_cents > 0) return rejeitado(itemId, 'RN-VEN-22', mensagemPedidoMinimo(ef.abaixo_do_minimo_cents));
    if (ef.credito_so_orcamento) return rejeitado(itemId, 'RN-VEN-12', mensagemCreditoSoOrcamento(true));
    if (ef.itens_sem_estoque_bloqueiam) return rejeitado(itemId, 'RN-VEN-20', mensagemEstoqueSoOrcamento());
  }
  // RN-VEN-32: orçamento não vai para aprovação nem para o ERP; fica `received` com a validade
  const recebidoEm = agora.toISOString();
  // RN-VEN-18: data civil no fuso do tenant, contada do momento do aparelho (mesma janela do preço, P-4)
  // edição do orçamento recebido NÃO renova a validade (desenho §1.3): `validadeFixa` traz a original
  const validadeCivil = tipo === 'orcamento' ? (validadeFixa ?? validadeDoOrcamento(momentoDaConversao(p.created_offline_at, agora).toISOString(), validadeOrcamentoDias(ctx.parametros()), ctx.fuso())) : null;
  const validade = validadeCivil?.ate ?? null;
  const v = validadeCivil
    ? { ...rv, status: 'received' as const, nivel: null, motivos: [], aprovacoes: [], aprovacao_automatica: false, pending_reason: '', historico: historicoDoOrcamento(validadeCivil.data, validadeOrcamentoDias(ctx.parametros())) }
    : rv;
  return { cliente, produtos, vendedor, autor, donoId, emNome, frete, transportadora, alvo, enderecoRetrato, precos, condicao, pagamento, v, validade, validadeCivil, recebidoEm, retratoFilial, percentualAjustePrazo: pg.percentual_ajuste, financeiro };
}

/** Tudo que o servidor decide sobre o documento antes de gravar (preço, alçada, medida, frete, endereço, condição). */
export type DocumentoCalculado = Exclude<Awaited<ReturnType<typeof calcularDocumento>>, ResultadoItemPush>;

async function receberUm(ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, item: ItemPush): Promise<ResultadoItemPush> {
  const p = item.payload as PedidoPush;
  const eu = ctx.usuario.id;
  const agora = ctx.agora();

  // 1) perfil (a plataforma já barrou o promotor; revalida) e carteira (RN-CORE-04)
  const perfil = recusaDePerfil(ctx.usuario.perfil, ehPedidoEmNome(eu, p.vendedor_id), promotorNaRequisicao(ctx.usuario));
  if (perfil) return recusa(item.id, perfil);

  // serializa envios simultâneos do mesmo pedido (timeout + retentativa): o segundo espera e cai na idempotência
  await db.query('select pg_advisory_xact_lock(hashtext($1))', [`pedido:${p.id}`]);

  // 2) idempotência (RN-VEN-33)
  const hash = createHash('sha256').update(conteudoDoEnvio(p as unknown as Record<string, unknown>)).digest('hex');
  const ja = (await db.query<{ vendedor_id: string; autor_id: string | null; cliente_id: string; hash_envio: string | null; status: string; numero: string | null }>(SQL_PEDIDO_EXISTENTE, [p.id])).rows[0];
  // em nome o pedido é do vendedor e quem enviou é o autor: o id só repete para quem o criou. O pedido devolvido (`rejected`) reenviado com
  // o conteúdo corrigido é reenvio: o servidor recalcula e abre o ciclo seguinte (T-0184 §2); o mesmo envio de novo é idempotente.
  const situacao = situacaoDoEnvio({ existente: ja ? { dono_id: ja.autor_id ?? ja.vendedor_id, status: ja.status, hash_envio: ja.hash_envio } : undefined, eu, hash });
  if (situacao === 'id_em_uso') return rejeitado(item.id, 'ID_EM_USO', 'Este identificador de pedido já pertence a outro registro.');
  if (situacao === 'idempotente') return aceito(item.id, await relogioDoBanco(db));
  // RN-VEN-48: pedido já enviado ao ERP não se edita pelo reenvio; a recusa é a mesma da lista de Pedidos
  if (situacao === 'conflito' && enviadoAoErp(ja!.status)) return recusa(item.id, verificarAcaoDaLista('editar', { tipo: 'pedido', status: ja!.status })!);
  if (situacao === 'conflito') {
    return { id: item.id, status: 'conflito', mensagem: 'Este pedido já foi recebido com outro conteúdo. Duplique-o para fazer um novo.', atual: { id: p.id, status: ja!.status, numero: ja!.numero } };
  }
  const reenvio = situacao === 'reenvio';

  // 3) carteira
  const carteira = await ctx.carteira();
  if (carteira !== 'tenant' && !carteira.has(p.customer_id)) {
    return rejeitado(item.id, 'FORA_DA_CARTEIRA', MENSAGEM_CLIENTE_FORA_DA_CARTEIRA);
  }
  if (!UUID.test(p.customer_id) || p.items.some((i) => !UUID.test(i.product_id))) {
    return rejeitado(item.id, 'PAYLOAD_INVALIDO', 'Cliente ou produto com identificador inválido.');
  }

  // 3b) pré-venda (T-0053): orçamento e conversão só com o repositório da 0013
  const tipo = p.tipo ?? 'pedido';
  // o reenvio corrige o pedido que já existe: não nasce de orçamento nem vira orçamento
  if (reenvio && (tipo !== 'pedido' || p.orcamento_origem_id || p.customer_id !== ja!.cliente_id)) return rejeitado(item.id, 'PAYLOAD_INVALIDO', 'O pedido devolvido só se corrige no mesmo cliente. Duplique-o para fazer um novo.');
  const origem = p.orcamento_origem_id ?? null;
  if (ehPedidoEmNome(eu, p.vendedor_id) && (tipo === 'orcamento' || origem)) {
    return rejeitado(item.id, 'EM_NOME_SO_PEDIDO', 'Pedido em nome vale só para pedido. Faça o orçamento no nome do próprio vendedor.');
  }
  const repo = preVenda();
  if ((tipo === 'orcamento' || origem) && !repo.disponivel) {
    return rejeitado(item.id, 'PRE_VENDA_INDISPONIVEL', 'Orçamento ainda não está liberado para a sua empresa. Envie como pedido ou fale com o administrador.');
  }
  if (tipo === 'orcamento' && origem) return rejeitado(item.id, 'PAYLOAD_INVALIDO', 'Orçamento não nasce de outro orçamento.');
  let precoVale = false;
  if (origem) {
    const orcOrigem = await repo.buscarOrcamento(db, origem, ctx.fuso());
    const momento = momentoDaConversao(p.created_offline_at, agora);
    const r = verificarConversao({ orcamento: orcOrigem, vendedor_id: eu, cliente_id: p.customer_id, pedido_id: p.id, momento });
    if (r) return recusa(item.id, r);
    // T-0141 (RN-VEN-18): o preço congelado vale até D+7 23:59 (fuso do tenant); depois, o pedido nasce pela tabela do dia
    precoVale = precoDoOrcamentoVale(orcOrigem?.validade_ate, momento);
  }

  // T-0134: Transformar mantém os preços do orçamento enquanto valem (RN-VEN-18); estoque, mínimo (RN-VEN-11) e alçada são revalidados abaixo
  const o = origem
    ? (await db.query<{ endereco_entrega: Record<string, unknown> | null; prazo_pagamento_id: string | null; prazo_percentual_ajuste: number | null }>("select endereco_entrega, prazo_pagamento_id, prazo_percentual_ajuste::float8 as prazo_percentual_ajuste from vendedor.pedido where id = $1 and tipo = 'orcamento'", [origem])).rows[0]
    : undefined;
  const congelados = origem && precoVale ? await precosCongeladosDoDocumento(db, origem, o?.prazo_percentual_ajuste ?? null) : undefined;
  // T-0141 (RN-VEN-17): Transformar sem endereço no corpo herda o retrato do orçamento (editado continua editado)
  let pDoc = p;
  if (origem && !p.endereco_entrega_id && !p.endereco_entrega_editado) {
    pDoc = { ...p, ...enderecoHerdadoDoOrcamento(o?.endereco_entrega as never) } as typeof p;
  }
  const calc = await calcularDocumento(ctx, db, tx, pDoc, tipo, item.id, undefined, congelados, o ? { prazo_id: o.prazo_pagamento_id, percentual: o.prazo_percentual_ajuste } : undefined);
  if ('status' in calc) return calc;
  const { cliente, produtos, vendedor, autor, donoId, emNome, frete, transportadora, alvo, enderecoRetrato, precos, condicao, pagamento, v, validade, validadeCivil, recebidoEm, retratoFilial, percentualAjustePrazo, financeiro } = calc;

  // 8) grava (pedido, itens, histórico, auditoria, eventos) na mesma transação
  if (reenvio && donoId !== ja!.vendedor_id) return rejeitado(item.id, 'PAYLOAD_INVALIDO', 'O pedido devolvido não troca de vendedor. Duplique-o para fazer um novo.');
  const numero = (reenvio ? ja!.numero : null) ?? (await db.query<{ n: string }>('select vendedor.proximo_numero_pedido() as n')).rows[0]!.n;
  const resumo = {
    razao_social: cliente.razao_social,
    nome_fantasia: cliente.nome_fantasia ?? '',
    documento: cliente.documento ?? '',
    endereco: nomeDoEndereco(cliente.logradouro, cliente.numero),
    bairro: cliente.bairro ?? '',
    cidade: cliente.cidade ?? '',
    uf: cliente.uf ?? '',
    codigo_erp: cliente.external_id ?? '',
  };
  // T-0184 §2: o reenvio do pedido devolvido regrava o pedido e abre o ciclo seguinte (max(ciclo)+1); as aprovações do ciclo anterior ficam como histórico
  const ciclo = reenvio ? Number((await db.query<{ c: number }>('select coalesce(max(ciclo), 0)::int + 1 as c from vendedor.pedido_aprovacao where pedido_id = $1', [p.id])).rows[0]!.c) : 1;
  // as colunas comuns ao insert e ao reenvio, montadas uma vez
  const textoPagamento = pagamento?.texto ?? condicao?.descricao ?? null;
  const [pgFormaId, pgPrazoId, pgFormaCodigo, pgFormaNome, pgPrazoCodigo, pgPrazoDescricao, pgParcelas, pgPrazoMedio] = valoresPagamento(pagamento);
  const colunas: ColunaPedido[] = [
    ['status', v.status], ['condicao_pagamento', textoPagamento], ['desconto_pct', v.desconto_pct], ['total_tabela_cents', v.total_tabela_cents],
    ['total_cents', v.total_cents], ['observacao', combinarObservacoesParaPersistencia(p.observacao, p.observacao_entrega)], ['visita_id', p.visita_id ?? null], ['rota_parada_id', p.route_stop_id ?? null],
    ['criado_no_aparelho_em', p.created_offline_at ?? null], ['recebido_em', recebidoEm], ['hash_envio', hash], ['cliente_resumo', JSON.stringify(resumo), 'jsonb'],
    ['cliente_nome', cliente.nome_fantasia || cliente.razao_social], ['vendedor_nome', vendedor?.nome ?? null], ['tabela_preco_id', precos.tabela_preco_id],
    ['condicao_pagamento_id', condicao?.id ?? null], ['condicao_pagamento_descricao', textoPagamento], ['nivel_aprovacao', v.nivel],
    ['motivos_aprovacao', v.motivos, 'text[]'], ['aprovacao_automatica', v.aprovacao_automatica], ['acrescimo_pct', v.acrescimo_pct],
    ['desconto_efetivo_pct', v.desconto_efetivo_pct], ['frete_modalidade', frete.modalidade], ['transportadora_id', transportadora.id],
    ['transportadora_digitada', transportadora.digitada], ['transportadora_nome', transportadora.nome], ['transportadora_documento', transportadora.documento],
    ['transportadora_telefone', transportadora.telefone], ['endereco_entrega_id', alvo.endereco_id],
    ['endereco_entrega', enderecoRetrato ? JSON.stringify(enderecoRetrato) : null, 'jsonb'], ['desconto_valor_cents', v.desconto_valor_cents],
    ['acrescimo_valor_cents', v.acrescimo_valor_cents], ['ajuste_em', v.ajuste_em],
    ['forma_pagamento_id', pgFormaId], ['prazo_pagamento_id', pgPrazoId], ['forma_pagamento_codigo', pgFormaCodigo], ['forma_pagamento_nome', pgFormaNome],
    ['prazo_codigo', pgPrazoCodigo], ['prazo_descricao', pgPrazoDescricao], ['prazo_parcelas_dias', pgParcelas, 'int[]'], ['prazo_medio_dias', pgPrazoMedio],
    ['filial_id', retratoFilial?.filial_id ?? null], ['filial', retratoFilial ? JSON.stringify(retratoFilial.filial) : null, 'jsonb'],
    ['prazo_percentual_ajuste', valorPercentualPrazo(pagamento, percentualAjustePrazo)],
  ];
  if (reenvio) {
    const up = montarUpdatePedido(p.id, colunas, ciclo);
    await db.query(up.sql, up.valores);
    // itens: os antigos saem por exclusão lógica (o pull leva a remoção) e os novos entram depois da última sequência
    await db.query('update vendedor.pedido_item set deleted_at = now() where pedido_id = $1 and deleted_at is null', [p.id]);
  } else {
    // RN-CORE-88: fotografia do momento em que o servidor recebe o pedido pela primeira vez; reenvio não passa por aqui
    const fotografia = await fotografarHierarquia(tx, donoId);
    const novo = montarInsertPedido({ id: p.id, cliente_id: p.customer_id, vendedor_id: donoId, autor_id: eu, numero, fotografia: fotografia.supervisor_id || fotografia.gerente_id ? fotografia : undefined }, colunas); // sem trio, o insert não toca nas colunas da 0116
    const ins = await db.query(novo.sql, novo.valores);
    // outro tenant com o mesmo id (chave primária global): não revela, só recusa
    if (ins.rows.length === 0) return rejeitado(item.id, 'ID_EM_USO', 'Este identificador de pedido já pertence a outro registro.');

  }

  const ultimaSequencia = reenvio ? Number((await db.query<{ n: number }>('select coalesce(max(sequencia), 0)::int as n from vendedor.pedido_item where pedido_id = $1', [p.id])).rows[0]!.n) : 0;
  for (const [idx, it] of v.itens.entries()) {
    const prod = produtos.get(it.product_id)!;
    await db.query(
      `insert into vendedor.pedido_item (tenant_id, pedido_id, sequencia, produto_id, quantidade, preco_tabela_cents, preco_unitario_cents, desconto_pct, total_cents,
          produto_sku, produto_nome, unidade, fator, acrescimo_pct, preco_minimo_cents, desconto_unitario_cents, acrescimo_unitario_cents, ajuste_em, aplicacao, marca)
       values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      [p.id, ultimaSequencia + idx + 1, it.product_id, it.quantity, it.preco_tabela_cents, it.preco_unitario_cents, it.desconto_pct, it.total_cents, prod.sku, prod.nome, it.unidade ?? prod.unidade, it.fator, it.acrescimo_pct, it.preco_minimo_cents, it.desconto_unitario_cents, it.acrescimo_unitario_cents, it.ajuste_em, it.aplicacao, marcaDoRetrato(prod.marca)],
    );
  }
  // T-0184 (P3 B): uma aprovação por motivo, no ciclo do envio (1, ou o seguinte no reenvio)
  if (v.status === 'pending_approval') await gravarAprovacoes(db, p.id, ciclo, v.aprovacoes);
  // no reenvio o histórico parte do `rejected` em que o pedido estava
  const historico = reenvio ? v.historico.map((h) => (h.de === null ? { ...h, de: 'rejected' as const } : h)) : v.historico;
  for (const h of historico) {
    await db.query(
      `insert into vendedor.pedido_evento (tenant_id, pedido_id, de, para, autor_id, autor_nome, autor_perfil, motivo, nivel, acima_do_nivel, ocorrido_em)
       values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, $6, $7, $8, false, $9)`,
      [p.id, h.de, h.para, eu, autor?.nome ?? null, ctx.usuario.perfil, h.motivo, h.para === 'pending_approval' ? v.nivel : null, recebidoEm],
    );
  }

  if (tipo === 'orcamento' || origem) await repo.marcarDocumento(db, p.id, { tipo, validade_ate: validade, validade_data: validadeCivil?.data ?? null, orcamento_origem_id: origem });
  if (origem) await repo.marcarConvertido(db, origem, p.id);

  await tx.auditar({
    acao: 'pedido.criar',
    entidade: 'pedido',
    entidade_id: p.id,
    antes: null,
    depois: { ...(reenvio ? { reenvio: true, ciclo } : {}), ...(emNome ? { em_nome: true, vendedor_id: donoId, autor_id: eu } : {}), status: v.status, numero, total_cents: v.total_cents, desconto_pct: v.desconto_pct, desconto_efetivo_pct: v.desconto_efetivo_pct, frete: frete.modalidade, nivel: v.nivel, itens: v.itens.length, tipo, ...(origem ? { orcamento_origem_id: origem } : {}) },
  });
  // RN-VEN-32: orçamento não publica evento de pedido (metas, Gestor e fila do ERP só veem pedido)
  if (tipo === 'orcamento') return aceito(item.id, await relogioDoBanco(db));

  // eventos (status no vocabulário RN-VEN-30; nenhum nome/documento/endereço); o reenvio não é um pedido novo, então não publica `criado`
  if (!reenvio) {
    const criado = {
      pedido_id: p.id,
      vendedor_id: donoId,
      autor_id: eu,
      cliente_id: p.customer_id,
      visita_id: p.visita_id ?? null,
      tipo: 'pedido' as const,
      total_cents: v.total_cents,
      total_tabela_cents: v.total_tabela_cents,
      criado_em: recebidoEm,
      emitido_em: emitidoEm(p.created_offline_at, recebidoEm),
      itens: v.itens.map((i) => ({ produto_id: i.product_id, quantidade: i.quantidade_base, total_cents: i.total_cents })),
      status: statusDoContrato(v.status),
    };
    // ADR 0076 D5: o `@2` (quantidade decimal) sempre; o `@1` em paralelo, na mesma transação, só sem item fracionário (D8: sai a partir da v1.0.36)
    await tx.publicar(EVENTO_PEDIDO_CRIADO_V2, criado, p.id);
    if (!criado.itens.some((i) => temFracao(i.quantidade))) await tx.publicar(EVENTO_PEDIDO_CRIADO, criado, p.id);
  }
  for (const h of historico) {
    await tx.publicar(
      EVENTO_PEDIDO_STATUS_ALTERADO,
      {
        pedido_id: p.id,
        vendedor_id: donoId,
        de: h.de ? statusDoContrato(h.de) : null,
        para: statusDoContrato(h.para),
        alterado_em: recebidoEm,
        autor_id: eu,
        motivo: h.motivo,
        pedido_numero: numero,
      },
      p.id,
    );
  }
  if (v.status === 'pending_approval' && v.nivel) {
    // T-0184 (ADR 0062): a partir da v1.0.15 sai só o `@2`; o `@1` fica no manifesto para o histórico da outbox
    await tx.publicar(
      EVENTO_PEDIDO_APROVACAO_SOLICITADA_V2,
      {
        pedido_id: p.id,
        vendedor_id: donoId,
        cliente_id: p.customer_id,
        solicitada_em: recebidoEm,
        nivel: v.nivel,
        motivos: v.motivos,
        aprovacoes: v.aprovacoes,
        desconto_efetivo_pct: Math.max(0, v.desconto_efetivo_pct),
        total_cents: v.total_cents,
        credito: financeiro?.credito ?? null,
        inadimplencia: v.motivos.includes('inadimplencia') && financeiro?.para_aprovacao ? { maior_atraso_dias: financeiro.para_aprovacao.maior_atraso_dias, vencidos_cents: financeiro.vencidos_cents } : null,
        historico: null,
        pedido_numero: numero,
      },
      p.id,
    );
  } else {
    await tx.publicar(EVENTO_PEDIDO_APROVADO, await payloadAprovado(db, tx, p.id, recebidoEm), p.id);
  }
  return aceito(item.id, await relogioDoBanco(db));
}

export async function receberPedidos(ctx: ContextoBase, itens: readonly ItemPush[]): Promise<ResultadoItemPush[]> {
  const saida: ResultadoItemPush[] = [];
  for (const item of itens) {
    if (item.operacao === 'remover') {
      saida.push(rejeitado(item.id, 'RN-VEN-31', 'Pedido não se remove pelo aparelho: use cancelar.'));
      continue;
    }
    if ((item.payload as { id?: unknown } | null)?.id !== item.id) {
      saida.push(rejeitado(item.id, 'PAYLOAD_INVALIDO', 'O id do item da fila não confere com o id do pedido.'));
      continue;
    }
    try {
      saida.push(await ctx.comTenant((db, tx) => receberUm(ctx, db, tx, item)));
    } catch (e) {
      // 4xx de módulo rejeita só o item; 5xx (inclui consulta indisponível, 503) derruba o lote: o motor reenvia
      if (!(e instanceof ErroHttpModulo) || e.status >= 500) throw e;
      saida.push(rejeitado(item.id, e.codigo, e.message));
    }
  }
  return saida;
}
