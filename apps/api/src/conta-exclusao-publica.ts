/**
 * Exclusão da conta pela página pública (T-0221, RN-CORE-97 a; ADR 0088; desenho docs/desenho/T-0221.md §3.2 e §3.8):
 *   POST /v1/publico/conta/exclusao   sem login; corpo `{ id, email, senha }` (`PedirExclusaoContaPublicaSchema`, SDK).
 * - Resposta SEMPRE `202 {}` no mesmo tempo (`PISO_CONTA_EXCLUSAO_MS`): e-mail inexistente, senha errada ou vencida, empresa
 *   encerrada, usuário inativo ou bloqueado, único admin e pedido já aberto respondem igual. Fora disso: 400 (corpo), 429 (limite)
 *   e 503 (banco).
 * - A conferência é a do login e fica no Core (`pedirExclusaoPublica`; uma regra, um lugar). A rota fica só com o limite de taxa,
 *   o tempo mínimo, o log sem dado pessoal e o `202`; o evento sai pelo publicador da plataforma (`publicadorTenant`).
 * - Limite por IP (5/min e 20/h) e por e-mail (5/h); acima, o 429 das outras rotas públicas.
 * - Nada de e-mail, senha ou token em log, auditoria ou evento; o log leva só o resultado, o tenant e o id do pedido.
 * - E-mail de recebimento ao usuário: o Core enfileira `conta_exclusao_recebida` na transação do tenant, só no pedido criado
 *   (a rota passa a porta de e-mail do app, `servicoEmail`).
 */
import { pedirExclusaoPublica, type DepsPedidoPublico, type ResultadoPedidoPublico } from '@macuxi/core/api';
import {
  MAX_BYTES_CONTA_EXCLUSAO_PUBLICA,
  PedirExclusaoContaPublicaSchema,
  ROTA_CONTA_EXCLUSAO_PUBLICA,
  type AcessoBanco,
  type Manifesto,
  type ServicoEmail,
} from '@macuxi/platform-sdk';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { criarLimitador, recusarPorLimite } from './limitador';
import { publicadorTenant } from './outbox';
import { semBanco } from './erros';

/** Tempo mínimo de toda resposta 202 (cobre o caminho mais longo: duas conferências argon2id e a gravação). */
export const PISO_CONTA_EXCLUSAO_MS = 1500;
export const LIMITE_CONTA_EXCLUSAO_IP_MIN = 5;
export const LIMITE_CONTA_EXCLUSAO_IP_HORA = 20;
export const LIMITE_CONTA_EXCLUSAO_EMAIL_HORA = 5;
const MINUTO = 60_000;
const HORA = 60 * MINUTO;

export interface DepsContaExclusaoPublica {
  /** Conexão do `macuxi_app`; `null` = 503. */
  banco: AcessoBanco | null;
  /** Manifestos instalados (o evento sai como publicação do `core`). */
  manifestos: readonly Manifesto[];
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  relogio: () => Date;
  /** Porta de e-mail do app (`ctx.email`): o pedido criado enfileira o e-mail de recebimento na mesma transação. */
  email: ServicoEmail;
  /** Injeções do serviço do Core nos testes (repositórios, senhas, registro); padrão: SQL e argon2id reais. */
  servico?: DepsPedidoPublico;
  pisoMs?: number;
  /** Relógio monotônico (ms) e espera do piso: injetáveis nos testes. */
  cronometro?: () => number;
  esperar?: (ms: number) => Promise<void>;
}

/** O que os testes trocam (o resto vem do `createApp`). */
export type OpcoesContaExclusaoPublica = Omit<DepsContaExclusaoPublica, 'banco' | 'manifestos' | 'validar' | 'relogio' | 'email'>;

export function registrarRotaContaExclusaoPublica(app: FastifyInstance, dep: DepsContaExclusaoPublica): void {
  const piso = dep.pisoMs ?? PISO_CONTA_EXCLUSAO_MS;
  const cronometro = dep.cronometro ?? (() => performance.now());
  const esperar = dep.esperar ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const agoraMs = () => dep.relogio().getTime();
  const porIpMin = criarLimitador(LIMITE_CONTA_EXCLUSAO_IP_MIN, MINUTO, agoraMs);
  const porIpHora = criarLimitador(LIMITE_CONTA_EXCLUSAO_IP_HORA, HORA, agoraMs);
  const porEmail = criarLimitador(LIMITE_CONTA_EXCLUSAO_EMAIL_HORA, HORA, agoraMs);

  app.post(ROTA_CONTA_EXCLUSAO_PUBLICA, { bodyLimit: MAX_BYTES_CONTA_EXCLUSAO_PUBLICA }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!porIpMin.tentar(req.ip)) recusarPorLimite(reply, porIpMin.esperaSegundos(req.ip));
    if (!porIpHora.tentar(req.ip)) recusarPorLimite(reply, porIpHora.esperaSegundos(req.ip));
    const corpo = dep.validar(PedirExclusaoContaPublicaSchema, req.body, 'corpo') as z.output<typeof PedirExclusaoContaPublicaSchema>;
    if (!porEmail.tentar(corpo.email)) recusarPorLimite(reply, porEmail.esperaSegundos(corpo.email));
    if (!dep.banco) semBanco();

    const inicio = cronometro();
    let falha: unknown = null;
    let saida: { resultado: ResultadoPedidoPublico; tenantId?: string } | null = null;
    try {
      saida = await pedirExclusaoPublica(
        dep.banco,
        {
          id: corpo.id,
          email: corpo.email,
          senha: corpo.senha,
          agora: dep.relogio(),
          servicoEmail: dep.email,
          publicador: (db, quem) => ({
            publicar: publicadorTenant(db, { manifestos: dep.manifestos, modulo: 'core', tenantId: quem.tenantId, usuarioId: quem.usuarioId, requestId: req.id, agora: dep.relogio }),
          }),
        },
        dep.servico,
      );
    } catch (e) {
      falha = e;
    }
    // o mesmo tempo em todos os casos (inclusive a falha de banco)
    await esperar(Math.max(0, piso - (cronometro() - inicio)));
    if (falha !== null || !saida) {
      // só o código do Postgres, nunca a mensagem (pode ecoar parâmetros)
      const sqlstate = (falha as { code?: unknown } | null)?.code;
      req.log.error({ modulo: 'core', request_id: req.id, sqlstate: typeof sqlstate === 'string' ? sqlstate : null }, 'exclusão de conta pública: falha');
      semBanco();
    }
    req.log.info(
      { modulo: 'core', request_id: req.id, tenant_id: saida.tenantId ?? null, resultado: saida.resultado, ...(saida.resultado === 'criado' || saida.resultado === 'repetido' ? { pedido_id: corpo.id } : {}) },
      'exclusão de conta pública',
    );
    return reply.code(202).send({});
  });
}
