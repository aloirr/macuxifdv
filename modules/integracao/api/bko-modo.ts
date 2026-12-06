/**
 * Gestão do modo de integração da empresa no BKO (`/v1/integracao/modo`, ADR 0089, RN-INT-24, RN-INT-33):
 * - `GET /v1/integracao/modo` (`monitor.ver`): lê `integracao.empresa_modo` (ausência = `hub_proprio`, `origem: 'padrao'`).
 * - `PUT /v1/integracao/modo` (`conector.gerenciar`, só admin): aplica a máquina de estados da RN-INT-33 com trava
 *   transacional por empresa (`pg_advisory_xact_lock`), pausa o consumidor ERP ao reverter para `hub_proprio` e audita.
 */
import {
  ErroHttpModulo,
  MODO_INTEGRACAO_PADRAO,
  TRANSICOES_MODO_INTEGRACAO,
  type ClienteBanco,
  type ContextoRota,
  type ModoIntegracaoEmpresa,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import { EmpresaModoAlterarEntrada, type EmpresaModoResumo } from '../contracts';
import { avaliarMudancaModoIntegracao, resolverModoIntegracao } from '../domain';
import { iso } from './bko-comum';

interface LinhaEmpresaModo {
  id: string;
  modo: ModoIntegracaoEmpresa;
  alterado_por_usuario_id: string | null;
  alterado_em: Date | string;
  motivo: string | null;
  virada_iniciada_em: Date | string | null;
  virada_concluida_em: Date | string | null;
  ultima_reconciliacao_em: Date | string | null;
  reconciliacao_ok: boolean;
}

const COLUNAS_MODO =
  'id, modo, alterado_por_usuario_id, alterado_em, motivo, virada_iniciada_em, virada_concluida_em, ultima_reconciliacao_em, reconciliacao_ok';

const travarModoEmpresa = (db: ClienteBanco, tenantId: string) =>
  db.query(`select pg_advisory_xact_lock(hashtextextended('integracao.empresa_modo:' || $1::text, 0))`, [tenantId]);

async function lerLinhaModo(db: ClienteBanco, tenantId: string): Promise<LinhaEmpresaModo | null> {
  const { rows } = await db.query<LinhaEmpresaModo>(
    `select ${COLUNAS_MODO} from integracao.empresa_modo where tenant_id = $1 and deleted_at is null limit 1`,
    [tenantId],
  );
  return rows[0] ?? null;
}

function montarResumoModo(linha: LinhaEmpresaModo | null): EmpresaModoResumo {
  if (!linha) {
    return {
      modo: MODO_INTEGRACAO_PADRAO,
      origem: 'padrao',
      alterado_em: null,
      alterado_por_usuario_id: null,
      motivo: null,
      virada_iniciada_em: null,
      virada_concluida_em: null,
      ultima_reconciliacao_em: null,
      reconciliacao_ok: false,
      transicoes_permitidas: [...TRANSICOES_MODO_INTEGRACAO[MODO_INTEGRACAO_PADRAO]],
    };
  }
  const modo = resolverModoIntegracao(linha.modo);
  return {
    modo,
    origem: 'configurado',
    alterado_em: iso(linha.alterado_em),
    alterado_por_usuario_id: linha.alterado_por_usuario_id,
    motivo: linha.motivo,
    virada_iniciada_em: iso(linha.virada_iniciada_em),
    virada_concluida_em: iso(linha.virada_concluida_em),
    ultima_reconciliacao_em: iso(linha.ultima_reconciliacao_em),
    reconciliacao_ok: linha.reconciliacao_ok === true,
    transicoes_permitidas: [...TRANSICOES_MODO_INTEGRACAO[modo]],
  };
}

export const rotaLerModo: RotaModulo = {
  metodo: 'GET',
  caminho: 'modo',
  acao: 'monitor.ver',
  superAdmin: 'aceita',
  carteira: 'nao_se_aplica',
  executar: async (ctx: ContextoRota): Promise<EmpresaModoResumo> =>
    ctx.comTenant(async (db) => montarResumoModo(await lerLinhaModo(db, ctx.usuario.tenant_id))),
};

export const rotaAlterarModo: RotaModulo = {
  metodo: 'PUT',
  caminho: 'modo',
  acao: 'conector.gerenciar',
  superAdmin: 'aceita',
  carteira: 'nao_se_aplica',
  corpo: EmpresaModoAlterarEntrada,
  executar: async (ctx: ContextoRota<EmpresaModoAlterarEntrada>): Promise<EmpresaModoResumo> => {
    const entrada = ctx.corpo;
    const tenantId = ctx.usuario.tenant_id;
    const agoraIso = ctx.agora().toISOString();
    const autorId = ctx.superAdmin ? null : ctx.usuario.id;

    return ctx.comTenant(async (db, tx) => {
      await travarModoEmpresa(db, tenantId);
      const atual = await lerLinhaModo(db, tenantId);
      const modoAtual = atual ? resolverModoIntegracao(atual.modo) : MODO_INTEGRACAO_PADRAO;

      // No rollback `consumidor_erp_rest -> hub_proprio`, se o chamador omitiu `worker_erp_pausado`,
      // confere se já não existe conexão ativa sem pausa em `integracao.conexao_erp_rest` (RN-INT-33).
      let workerErpPausado = entrada.worker_erp_pausado;
      if (modoAtual === 'consumidor_erp_rest' && entrada.modo === 'hub_proprio' && workerErpPausado === undefined) {
        const { rows: conexoes } = await db.query<{ pausado_em: Date | string | null }>(
          'select pausado_em from integracao.conexao_erp_rest where tenant_id = $1 and ativo and deleted_at is null limit 1',
          [tenantId],
        );
        workerErpPausado = conexoes.length === 0 || conexoes[0]?.pausado_em !== null;
      }

      const decisao = avaliarMudancaModoIntegracao({
        de: modoAtual,
        para: entrada.modo,
        agoraIso,
        motivo: entrada.motivo,
        reconciliacaoOk: entrada.reconciliacao_ok ?? atual?.reconciliacao_ok ?? false,
        pedidoTesteValidado: entrada.pedido_teste_validado,
        workerErpPausado,
        viradaIniciadaEmAtual: iso(atual?.virada_iniciada_em),
        viradaConcluidaEmAtual: iso(atual?.virada_concluida_em),
        ultimaReconciliacaoEmAtual: iso(atual?.ultima_reconciliacao_em),
      });

      if (!decisao.ok) {
        throw new ErroHttpModulo(decisao.status, decisao.motivo, decisao.mensagem, {
          de: modoAtual,
          para: entrada.modo,
          regra: 'RN-INT-33',
        });
      }

      // Garante na mesma transação que nenhuma conexão ativa do consumidor ERP permaneça despausada no rollback
      if (decisao.estado.pausarWorkerErp) {
        await db.query(
          `update integracao.conexao_erp_rest
              set pausado_em = coalesce(pausado_em, $2::timestamptz),
                  motivo_pausa = coalesce(motivo_pausa, $3)
            where tenant_id = $1 and ativo and deleted_at is null and pausado_em is null`,
          [tenantId, agoraIso, (decisao.estado.motivo ?? 'Reversão controlada para hub_proprio').slice(0, 300)],
        );
      }

      // ADR 0092 (RN-INT-35): ao sair de compatibilidade_maxpedido para hub_proprio, revoga credenciais ativas na mesma transação
      if (modoAtual === 'compatibilidade_maxpedido' && decisao.estado.modo === 'hub_proprio') {
        await db.query(
          `update integracao.compat_credencial
              set ativo = false,
                  revogada_em = coalesce(revogada_em, $2::timestamptz)
            where tenant_id = $1 and ativo and deleted_at is null`,
          [tenantId, agoraIso],
        );
      }

      const { rows } = await db.query<LinhaEmpresaModo>(
        `insert into integracao.empresa_modo
           (tenant_id, modo, alterado_por_usuario_id, alterado_em, motivo, virada_iniciada_em, virada_concluida_em, ultima_reconciliacao_em, reconciliacao_ok)
         values ($1, $2, $3, $4::timestamptz, $5, $6::timestamptz, $7::timestamptz, $8::timestamptz, $9)
         on conflict (tenant_id) where deleted_at is null do update set
           modo = excluded.modo,
           alterado_por_usuario_id = excluded.alterado_por_usuario_id,
           alterado_em = excluded.alterado_em,
           motivo = excluded.motivo,
           virada_iniciada_em = excluded.virada_iniciada_em,
           virada_concluida_em = excluded.virada_concluida_em,
           ultima_reconciliacao_em = excluded.ultima_reconciliacao_em,
           reconciliacao_ok = excluded.reconciliacao_ok
         returning ${COLUNAS_MODO}`,
        [
          tenantId,
          decisao.estado.modo,
          autorId,
          agoraIso,
          decisao.estado.motivo,
          decisao.estado.virada_iniciada_em,
          decisao.estado.virada_concluida_em,
          decisao.estado.ultima_reconciliacao_em,
          decisao.estado.reconciliacao_ok,
        ],
      );

      const gravada = rows[0] as LinhaEmpresaModo;
      await tx.auditar({
        acao: 'integracao.empresa_modo.alterar',
        entidade: 'empresa_modo',
        entidade_id: gravada.id,
        antes: { modo: modoAtual, reconciliacao_ok: atual?.reconciliacao_ok ?? false },
        depois: {
          modo: decisao.estado.modo,
          motivo: decisao.estado.motivo,
          reconciliacao_ok: decisao.estado.reconciliacao_ok,
        },
      });
      return montarResumoModo(gravada);
    });
  },
};
