/**
 * Exclusão da conta pedida pelo próprio usuário (RN-CORE-97; T-0221, ADR 0088, desenho `docs/desenho/T-0221.md` §3).
 * - Pedir: `registrarPedidoDeExclusao` é o serviço único (uma regra, um lugar). Quem chama: a rota `POST conta/exclusao` (BKO logado),
 *   o push `conta_exclusao` do app (offline, UUID do aparelho) e a rota pública do `apps/api` (e-mail e senha, `origem: 'web'`).
 *   O usuário é sempre o do token (ou o da senha conferida), nunca vem no corpo. Idempotente pelo `id` e pelo índice parcial.
 * - Decidir (só o `admin`): lista, executar e recusar; decisão única (422 `RN-CORE-97`), auditada sem dado pessoal do titular.
 * - Executar: numa transação, desativa o login, encerra as sessões, apaga localização e aparelhos, anonimiza os dados pessoais do
 *   Core e publica `core.usuario.anonimizado@1`. Pedidos, visitas, documentos fiscais e auditoria ficam (5 anos, RN-CORE-97 f).
 * - Consumidor de `core.usuario.exclusao_pedida@1`: avisa cada admin ativo do tenant (sino do BKO e push no Gestão).
 * Sem dado pessoal em log, auditoria ou evento: só ids.
 */
import { definirConsumidor, enfileirarEmailContaExclusao, ErroHttpModulo, ErroNaoEncontrado, type ClienteBanco, type ConsumidorEvento, type ContextoBase, type ItemPush, type ProvedorSync, type ResultadoItemPush, type RotaModulo, type ServicoEmail, type TransacaoTenant } from '@macuxi/platform-sdk';
import { z } from 'zod';
import {
  ACAO_CONTA_EXCLUSAO_DECIDIR,
  ACAO_CONTA_EXCLUSAO_PEDIR,
  DecisaoExclusaoContaSchema,
  ENTIDADE_SYNC_CONTA_EXCLUSAO,
  EVENTO_NOTIFICACAO_CRIADA,
  EVENTO_USUARIO_ANONIMIZADO,
  EVENTO_USUARIO_EXCLUSAO_PEDIDA,
  ExecutarExclusaoContaSchema,
  ListaPedidosExclusaoQuerySchema,
  ListaPedidosExclusaoRespostaSchema,
  PedidoExclusaoContaSchema,
  PedirExclusaoContaSchema,
  RecusarExclusaoContaSchema,
  type DecisaoExclusaoConta,
  type OrigemContaExclusao,
  type PedidoExclusaoConta,
  type SituacaoContaExclusao,
} from '../contracts';
import { decidirDecisaoDaExclusao, decidirPedidoDeExclusao, planoDeAnonimizacao } from '../domain/conta-exclusao';
import { idDoPayloadConfere } from '../domain/idempotencia';
import { auditar } from './auditoria';
import { notificarSistema, uuidDoTexto } from './consumidores-sistema';
import { empresaDoTenant, emailDoContexto } from './email';
import { aceito, idDivergente, rejeitado } from './push-resposta';

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const IdParam = z.object({ id: z.string().uuid() }).strict();

interface LinhaPedido {
  id: string;
  usuario_id: string;
  situacao: SituacaoContaExclusao;
  pedida_em: string;
}
const COLUNAS_PEDIDO = `id, usuario_id, situacao, to_char(pedida_em at time zone 'UTC', ${ISO}) as pedida_em`;

/** O pedido aberto (situação `pedida`) do usuário: usado na decisão e na corrida do índice parcial. */
const pedidoAberto = async (db: ClienteBanco, usuarioId: string): Promise<LinhaPedido | null> =>
  (await db.query<LinhaPedido>(`select ${COLUNAS_PEDIDO} from core.conta_exclusao_pedido where usuario_id = $1 and situacao = 'pedida' and deleted_at is null`, [usuarioId])).rows[0] ?? null;

const resposta = (p: LinhaPedido): PedidoExclusaoConta => PedidoExclusaoContaSchema.parse({ id: p.id, situacao: p.situacao, pedida_em: p.pedida_em });

export interface EntradaDoPedido {
  /** UUID do pedido (do aparelho ou da página web). */
  id: string;
  /** Quem pede: o do token, ou o da senha conferida na página pública. Nunca vem de um corpo livre. */
  usuario_id: string;
  origem: OrigemContaExclusao;
  agora: Date;
  /** Porta de e-mail (`ctx.email`): criado o pedido, enfileira `conta_exclusao_recebida` na MESMA transação. Ausente ou `indisponivel` não derruba o pedido. */
  email?: ServicoEmail | null;
}

/** Titular e empresa para a carga do e-mail da exclusão (lidos na transação do tenant, antes de qualquer anonimização). */
const dadosDoEmail = async (db: ClienteBanco, usuarioId: string): Promise<{ para: string; nome: string; empresa_nome: string } | null> => {
  const u = (await db.query<{ email: string; nome: string }>('select email, nome from core.usuario where id = $1', [usuarioId])).rows[0];
  if (!u) return null;
  return { para: u.email, nome: u.nome, empresa_nome: (await empresaDoTenant(db)).nome };
};

/**
 * RN-CORE-97 (a), (b) e (d). Registra o pedido na transação do tenant e publica `core.usuario.exclusao_pedida@1`. Chamado pela rota
 * do BKO, pelo push do app e pela rota pública do `apps/api` (dentro de `comTenant`, com `db` e `tx` da transação).
 * Lança `ErroHttpModulo` 422 `RN-CORE-97` (único administrador, conta já desativada) ou 409 `ID_EM_USO`.
 */
export async function registrarPedidoDeExclusao(db: ClienteBanco, tx: Pick<TransacaoTenant, 'publicar'>, e: EntradaDoPedido): Promise<{ pedido: PedidoExclusaoConta; criado: boolean }> {
  // serializa os pedidos do mesmo usuário (um aberto por usuário)
  await db.query('select pg_advisory_xact_lock(hashtext($1))', [`conta_exclusao:${e.usuario_id}`]);
  const u = (await db.query<{ eh_admin: boolean; ativo: boolean; email: string; nome: string }>("select perfil = 'admin' as eh_admin, ativo, email, nome from core.usuario where id = $1 and deleted_at is null", [e.usuario_id])).rows[0];
  if (!u) throw new ErroNaoEncontrado('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado. Entre de novo e tente de novo.');
  const doId = (await db.query<LinhaPedido>(`select ${COLUNAS_PEDIDO} from core.conta_exclusao_pedido where id = $1 and deleted_at is null`, [e.id])).rows[0] ?? null;
  const aberto = await pedidoAberto(db, e.usuario_id);
  const outros = Number((await db.query<{ n: string }>("select count(*) as n from core.usuario where perfil = 'admin' and ativo and acessa_sistema and deleted_at is null and id <> $1", [e.usuario_id])).rows[0]?.n ?? 0);
  const d = decidirPedidoDeExclusao({ idDoPedido: e.id, usuarioId: e.usuario_id, ehAdmin: u.eh_admin, ativo: u.ativo, email: u.email, outrosAdminsAtivos: outros, pedidoDoId: doId, pedidoAberto: aberto });
  if (d.acao === 'recusar') throw new ErroHttpModulo(d.codigo === 'ID_EM_USO' ? 409 : 422, d.codigo, d.mensagem);
  if (d.acao === 'devolver') return { pedido: resposta((doId ?? aberto)!), criado: false };

  const inserido = await db.query<LinhaPedido>(
    `insert into core.conta_exclusao_pedido (id, tenant_id, usuario_id, origem, situacao, pedida_em)
     values ($1, plataforma.tenant_atual(), $2, $3, 'pedida', $4::timestamptz)
     on conflict do nothing
     returning ${COLUNAS_PEDIDO}`,
    [e.id, e.usuario_id, e.origem, e.agora.toISOString()],
  );
  const novo = inserido.rows[0];
  if (!novo) {
    // 23505 no índice parcial (corrida): devolve o pedido aberto
    const igual = await pedidoAberto(db, e.usuario_id);
    if (!igual) throw new ErroHttpModulo(409, 'ID_EM_USO', 'Este identificador de pedido já pertence a outro registro. Gere um novo e tente de novo.');
    return { pedido: resposta(igual), criado: false };
  }
  await tx.publicar(EVENTO_USUARIO_EXCLUSAO_PEDIDA, { pedido_id: novo.id, usuario_id: novo.usuario_id, origem: e.origem, pedida_em: novo.pedida_em }, novo.id);
  if (e.email) {
    // RN-CORE-97 (a): o e-mail "recebido" entra na fila junto com o pedido (ou nenhum dos dois); `indisponivel` não derruba o pedido
    const empresa = await empresaDoTenant(db);
    await enfileirarEmailContaExclusao(e.email, db, { modelo: 'conta_exclusao_recebida', pedido_id: novo.id, usuario_id: e.usuario_id, para: u.email, empresa_nome: empresa.nome, nome: u.nome });
  }
  return { pedido: resposta(novo), criado: true };
}

/** Push `conta_exclusao` (app, offline): o usuário é o da sessão. O mesmo serviço da rota. */
export async function receberPedidosDeExclusao(ctx: ContextoBase, itens: readonly ItemPush[]): Promise<ResultadoItemPush[]> {
  const saida: ResultadoItemPush[] = [];
  for (const item of itens) {
    if (item.operacao === 'remover') {
      saida.push(rejeitado(item.id, 'OPERACAO_NAO_SUPORTADA', 'O pedido de exclusão da conta não pode ser removido pelo app. Fale com o administrador da sua empresa.'));
      continue;
    }
    if (!idDoPayloadConfere(item.id, item.payload as { id?: unknown })) {
      saida.push(idDivergente(item.id));
      continue;
    }
    const valido = PedirExclusaoContaSchema.safeParse(item.payload);
    if (!valido.success) {
      saida.push(rejeitado(item.id, 'PAYLOAD_INVALIDO', 'Os dados do pedido estão incompletos. Atualize o app e tente de novo.'));
      continue;
    }
    try {
      await ctx.comTenant((db, tx) => registrarPedidoDeExclusao(db, tx, { id: valido.data.id, usuario_id: ctx.usuario.id, origem: 'app', agora: ctx.agora(), email: emailDoContexto(ctx) }));
      saida.push(aceito(item.id));
    } catch (err) {
      if (!(err instanceof ErroHttpModulo) || err.status >= 500) throw err;
      saida.push(rejeitado(item.id, err.codigo, err.message));
    }
  }
  return saida;
}

/** Só envio: o app nunca puxa as linhas (a tabela está fora do sync). */
export const provedoresDeContaExclusao: readonly ProvedorSync[] = [{ entidade: ENTIDADE_SYNC_CONTA_EXCLUSAO, receber: receberPedidosDeExclusao }];

// ---------- Decisão do admin

const ZERAR_USUARIO = `update core.usuario set
    nome = $2, nome_curto = null, email = $3, telefone = null,
    casa_cep = null, casa_logradouro = null, casa_numero = null, casa_bairro = null, casa_cidade = null, casa_uf = null, casa_lat = null, casa_lng = null,
    base_tipo = null, base_cep = null, base_logradouro = null, base_numero = null, base_bairro = null, base_cidade = null, base_uf = null, base_lat = null, base_lng = null, base_alterada_em = null,
    senha_hash = null, senha_temporaria_hash = null, senha_temporaria_expira_em = null, senha_temporaria_criada_em = null, trocar_senha = false, senha_expira_em = null,
    tentativas_falhas = 0, bloqueio_ate = null,
    ativo = false, desligado_no_bko_em = now(), sessao_versao = sessao_versao + 1
  where id = $1`;

/** RN-CORE-97 (e) e (f): aplica o plano de anonimização do usuário na transação do tenant. Dado dos outros módulos sai pelo evento. */
export async function anonimizarUsuario(db: ClienteBanco, tx: Pick<TransacaoTenant, 'publicar'>, usuarioId: string, agora: Date): Promise<void> {
  const plano = planoDeAnonimizacao(usuarioId);
  await db.query(ZERAR_USUARIO, [usuarioId, plano.nome, plano.email]);
  await db.query('update core.sessao set revogado_em = now() where usuario_id = $1 and revogado_em is null', [usuarioId]);
  // RN-CORE-97 (e): convite de 1º acesso pendente não pode criar senha para a conta anonimizada
  await db.query('update core.usuario_convite set revogado_em = now() where usuario_id = $1 and usado_em is null and revogado_em is null and deleted_at is null', [usuarioId]);
  // aparelhos: a linha fica (a sessão aponta para ela e o bloqueio do aparelho vale para o tenant), sem nome nem token de push
  await db.query('update core.dispositivo set deleted_at = now(), nome = null, push_token = null, push_plataforma = null where usuario_id = $1 and deleted_at is null', [usuarioId]);
  // localização: trilha e resumo do km apagados de verdade. A ORDEM importa (RN-CORE-97 e): a política so_anonimizado (0120) só deixa
  // apagar se o usuário já está zerado acima (ativo=false, sem senha); antes disso o DELETE afeta 0 linhas, sem erro.
  await db.query('delete from core.ponto_trajeto where usuario_id = $1', [usuarioId]);
  await db.query('delete from core.deslocamento_dia where usuario_id = $1', [usuarioId]);
  // foto do perfil (linhas e arquivo) e último contato do aparelho
  await db.query("update plataforma.arquivo set deleted_at = now(), descartado_em = now() where entidade = 'usuario_avatar' and deleted_at is null and entidade_id in (select id from core.usuario_avatar where usuario_id = $1)", [usuarioId]);
  await db.query('update core.usuario_avatar set deleted_at = now() where usuario_id = $1 and deleted_at is null', [usuarioId]);
  await db.query('update core.usuario_contato set deleted_at = now() where usuario_id = $1 and deleted_at is null', [usuarioId]);
  await tx.publicar(EVENTO_USUARIO_ANONIMIZADO, { usuario_id: usuarioId, anonimizado_em: agora.toISOString() }, usuarioId);
}

type ContextoDecisao = Pick<ContextoBase, 'usuario' | 'requestId' | 'agora'> & { email?: ServicoEmail };

async function decidir(db: ClienteBanco, tx: Pick<TransacaoTenant, 'publicar'>, ctx: ContextoDecisao, pedidoId: string, acao: 'executar' | 'recusar', motivo?: string): Promise<DecisaoExclusaoConta> {
  const p = (await db.query<LinhaPedido>(`select ${COLUNAS_PEDIDO} from core.conta_exclusao_pedido where id = $1 and deleted_at is null for update`, [pedidoId])).rows[0];
  if (!p) throw new ErroNaoEncontrado('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado. Atualize a lista e tente de novo.');
  const decisor = (await db.query<{ eh_admin: boolean }>("select perfil = 'admin' as eh_admin from core.usuario where id = $1 and ativo and deleted_at is null", [ctx.usuario.id])).rows[0];
  const d = decidirDecisaoDaExclusao({ decisorEhAdmin: decisor?.eh_admin === true, decisorId: ctx.usuario.id, pedido: p, acao, motivo });
  if (!d.ok) throw new ErroHttpModulo(d.status, d.codigo, d.mensagem);
  const agora = ctx.agora();
  const r = await db.query<{ decidida_em: string }>(
    `update core.conta_exclusao_pedido set situacao = $2, motivo_recusa = $3, decidida_por = $4, decidida_em = $5::timestamptz where id = $1
     returning to_char(decidida_em at time zone 'UTC', ${ISO}) as decidida_em`,
    [p.id, d.situacao, d.motivo, ctx.usuario.id, agora.toISOString()],
  );
  // o endereço e o nome originais são lidos ANTES da anonimização (o `executada` vai para o e-mail original, sem nome)
  const titular = await dadosDoEmail(db, p.usuario_id);
  const email = emailDoContexto(ctx);
  if (d.situacao === 'executada') {
    await anonimizarUsuario(db, tx, p.usuario_id, agora);
    if (titular) await enfileirarEmailContaExclusao(email, db, { modelo: 'conta_exclusao_executada', pedido_id: p.id, usuario_id: p.usuario_id, para: titular.para, empresa_nome: titular.empresa_nome });
  } else {
    // a conta segue ativa: o motivo chega ao titular pelo sino do app e pelo e-mail
    const n = await db.query<{ id: string }>(
      `insert into core.notificacao (tenant_id, usuario_id, tipo, titulo, corpo, link, origem_modulo, envio_id, prioridade)
       values (plataforma.tenant_atual(), $1, 'sistema', $2, $3, null, 'core', $4, 'normal')
       on conflict (tenant_id, usuario_id, envio_id) where envio_id is not null do nothing returning id`,
      [p.usuario_id, 'Pedido de exclusão recusado', `Motivo: ${d.motivo}`, uuidDoTexto(`macuxi.conta_exclusao.recusada|${p.id}`)],
    );
    if (n.rows[0]) await tx.publicar(EVENTO_NOTIFICACAO_CRIADA, { notificacao_id: n.rows[0].id, usuario_id: p.usuario_id, tipo: 'sistema', prioridade: 'normal' }, n.rows[0].id);
    if (titular) await enfileirarEmailContaExclusao(email, db, { modelo: 'conta_exclusao_recusada', pedido_id: p.id, usuario_id: p.usuario_id, para: titular.para, empresa_nome: titular.empresa_nome, nome: titular.nome, motivo_recusa: d.motivo! });
  }
  // auditoria com o usuário que decidiu e só ids: nunca o nome nem o e-mail do titular
  await auditar(db, ctx, { acao: d.situacao === 'executada' ? 'conta_exclusao.executar' : 'conta_exclusao.recusar', entidade: 'conta_exclusao_pedido', entidadeId: p.id, antes: { situacao: p.situacao }, depois: { situacao: d.situacao, usuario_id: p.usuario_id, regra: 'RN-CORE-97' } });
  return DecisaoExclusaoContaSchema.parse({ id: p.id, situacao: d.situacao, decidida_em: r.rows[0]!.decidida_em });
}

export const rotasDeContaExclusao: readonly RotaModulo[] = [
  {
    // BKO logado (e qualquer app autenticado): pede a exclusão da PRÓPRIA conta. O corpo só tem o UUID do pedido.
    metodo: 'POST',
    caminho: 'conta/exclusao',
    acao: ACAO_CONTA_EXCLUSAO_PEDIR,
    carteira: 'nao_se_aplica',
    corpo: PedirExclusaoContaSchema,
    executar: async (ctx) => {
      const { id } = ctx.corpo as z.infer<typeof PedirExclusaoContaSchema>;
      const r = await ctx.comTenant((db, tx) => registrarPedidoDeExclusao(db, tx, { id, usuario_id: ctx.usuario.id, origem: 'app', agora: ctx.agora(), email: emailDoContexto(ctx) }));
      ctx.log.info({ pedido_id: r.pedido.id, criado: r.criado }, 'pedido de exclusão de conta');
      return r.pedido;
    },
  },
  {
    metodo: 'GET',
    caminho: 'conta/exclusao/solicitacoes',
    acao: ACAO_CONTA_EXCLUSAO_DECIDIR,
    superficie: 'bko',
    carteira: 'nao_se_aplica',
    query: ListaPedidosExclusaoQuerySchema,
    executar: async (ctx) => {
      const { situacao } = ctx.query as z.infer<typeof ListaPedidosExclusaoQuerySchema>;
      const itens = await ctx.comTenant(
        async (db) =>
          (
            await db.query(
              `select p.id, p.usuario_id, u.nome, u.email, u.perfil, p.origem, p.situacao, p.motivo_recusa,
                      to_char(p.pedida_em at time zone 'UTC', ${ISO}) as pedida_em, to_char(p.decidida_em at time zone 'UTC', ${ISO}) as decidida_em
                 from core.conta_exclusao_pedido p join core.usuario u on u.tenant_id = p.tenant_id and u.id = p.usuario_id
                where p.situacao = $1 and p.deleted_at is null
                order by p.pedida_em desc, p.id limit 500`,
              [situacao],
            )
          ).rows,
      );
      return ListaPedidosExclusaoRespostaSchema.parse({ itens });
    },
  },
  {
    metodo: 'POST',
    caminho: 'conta/exclusao/solicitacoes/:id/executar',
    acao: ACAO_CONTA_EXCLUSAO_DECIDIR,
    superficie: 'bko',
    carteira: 'nao_se_aplica',
    params: IdParam,
    corpo: ExecutarExclusaoContaSchema,
    executar: (ctx) => ctx.comTenant((db, tx) => decidir(db, tx, ctx, (ctx.params as z.infer<typeof IdParam>).id, 'executar')),
  },
  {
    metodo: 'POST',
    caminho: 'conta/exclusao/solicitacoes/:id/recusar',
    acao: ACAO_CONTA_EXCLUSAO_DECIDIR,
    superficie: 'bko',
    carteira: 'nao_se_aplica',
    params: IdParam,
    corpo: RecusarExclusaoContaSchema,
    executar: (ctx) => ctx.comTenant((db, tx) => decidir(db, tx, ctx, (ctx.params as z.infer<typeof IdParam>).id, 'recusar', (ctx.corpo as z.infer<typeof RecusarExclusaoContaSchema>).motivo)),
  },
];

/** `core.usuario.exclusao_pedida@1` → um aviso a cada admin ativo do tenant (menos quem pediu). Sem nome nem e-mail no texto. */
export const consumidorExclusaoPedida: ConsumidorEvento = definirConsumidor({
  evento: EVENTO_USUARIO_EXCLUSAO_PEDIDA,
  async executar(p, ctx) {
    const admins = await ctx.db.query<{ id: string }>("select id from core.usuario where perfil = 'admin' and ativo and acessa_sistema and deleted_at is null and id <> $1", [p.usuario_id]);
    for (const a of admins.rows) {
      await notificarSistema(ctx, a.id, { titulo: 'Pedido de exclusão de conta', // link null: o CHECK notificacao_link_formato (0006) só aceita rota do app (/m/...) e a decisão é no BKO
        corpo: 'Decida em Acesso › Pedidos de exclusão.', link: null, prioridade: 'alta' }, `exclusao|${p.pedido_id}`);
    }
  },
});
