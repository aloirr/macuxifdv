/**
 * Exclusão da conta pela página pública (T-0221, RN-CORE-97 a; ADR 0088; desenho docs/desenho/T-0221.md §3.2 e §3.8):
 *   POST /v1/publico/conta/exclusao   sem login; corpo `{ id, email, senha }` (`PedirExclusaoContaPublicaSchema`, SDK).
 * - Resposta SEMPRE `202 {}` no mesmo tempo (`PISO_CONTA_EXCLUSAO_MS`): e-mail inexistente, senha errada, empresa encerrada,
 *   usuário inativo, único admin e pedido já aberto respondem igual. Fora disso: 400 (corpo), 429 (limite) e 503 (banco).
 * - A conferência é a do login: empresa pelo e-mail (`plataforma.tenant_por_email`, ADR 0078; só `ativo` ou `suspenso`), depois,
 *   no tenant, DUAS conferências argon2id sempre (a senha atual e a temporária do "Esqueci a senha", esta só dentro da validade),
 *   exista o usuário ou não. Só com a senha certa o pedido é gravado, pelo serviço do Core (`registrarPedidoDeExclusao`, origem
 *   `web`, UUID da página), na mesma transação do tenant e com `core.usuario.exclusao_pedida@1`.
 * - NÃO conta tentativa para o bloqueio do login (senão qualquer um bloquearia o login de outra pessoa por aqui) e não abre sessão.
 * - Limite por IP (5/min e 20/h) e por e-mail (5/h); acima, o 429 das outras rotas públicas.
 * - Nada de e-mail, senha ou token em log, auditoria ou evento; o log leva só o resultado, o tenant e o id do pedido.
 * - E-mail de recebimento ao usuário: pendente (a porta de e-mail só tem os modelos de senha; ver a entrega da T-0221).
 */
import { registrarPedidoDeExclusao } from '@macuxi/core/api';
import { hashSenha, verificarSenha } from '@macuxi/db';
import {
  ErroHttpModulo,
  MAX_BYTES_CONTA_EXCLUSAO_PUBLICA,
  PedirExclusaoContaPublicaSchema,
  ROTA_CONTA_EXCLUSAO_PUBLICA,
  type AcessoBanco,
  type ClienteBanco,
  type Manifesto,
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

export interface UsuarioParaExclusao {
  id: string;
  senha_hash: string | null;
  senha_temporaria_hash: string | null;
  senha_temporaria_expira_em: Date | null;
}

/** Leituras da rota (testes injetam a sua). */
export interface FonteContaExclusaoPublica {
  /** `plataforma.tenant_por_email` (SECURITY DEFINER, ADR 0078): só id e status. */
  tenantPorEmail(banco: AcessoBanco, email: string): Promise<{ id: string; status: string } | null>;
  /** No tenant (RLS): o usuário vivo do e-mail, só o que a conferência usa. */
  usuarioPorEmail(db: ClienteBanco, email: string): Promise<UsuarioParaExclusao | null>;
}

export const fonteContaExclusaoNoBanco: FonteContaExclusaoPublica = {
  async tenantPorEmail(banco, email) {
    const r = await banco.semTenant((db) => db.query<{ tenant_id: string; status: string }>('select tenant_id, status from plataforma.tenant_por_email($1)', [email]));
    const l = r.rows[0];
    return l ? { id: l.tenant_id, status: l.status } : null;
  },
  async usuarioPorEmail(db, email) {
    const r = await db.query<UsuarioParaExclusao>(
      'select id, senha_hash, senha_temporaria_hash, senha_temporaria_expira_em from core.usuario where lower(email) = lower($1) and deleted_at is null',
      [email],
    );
    const l = r.rows[0];
    if (!l) return null;
    const expira = l.senha_temporaria_expira_em;
    return { ...l, senha_temporaria_expira_em: expira === null ? null : new Date(expira) };
  },
};

/** Resultado interno (só no log; a resposta não muda). */
export type ResultadoContaExclusao = 'sem_empresa' | 'credenciais' | 'criado' | 'repetido' | 'recusado';

export interface DepsContaExclusaoPublica {
  /** Conexão do `macuxi_app`; `null` = 503. */
  banco: AcessoBanco | null;
  /** Manifestos instalados (o evento sai como publicação do `core`). */
  manifestos: readonly Manifesto[];
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  relogio: () => Date;
  fonte?: FonteContaExclusaoPublica;
  /** Serviço do Core (padrão: `registrarPedidoDeExclusao`). */
  registrar?: typeof registrarPedidoDeExclusao;
  /** argon2id (padrão: `verificarSenha` do `@macuxi/db`, o mesmo formato PHC do login). */
  conferirSenha?: (senha: string, phc: string) => boolean | Promise<boolean>;
  /** Hash de igualar o tempo quando a senha não existe (padrão: gerado uma vez). */
  hashFalso?: () => string;
  pisoMs?: number;
  /** Relógio monotônico (ms) e espera do piso: injetáveis nos testes. */
  cronometro?: () => number;
  esperar?: (ms: number) => Promise<void>;
}

/** O que os testes trocam (o resto vem do `createApp`). */
export type OpcoesContaExclusaoPublica = Omit<DepsContaExclusaoPublica, 'banco' | 'manifestos' | 'validar' | 'relogio'>;

let hashFalsoPadrao: string | null = null;
const hashFalsoDoProcesso = (): string => (hashFalsoPadrao ??= hashSenha('senha-falsa-para-igualar-o-tempo'));

export function registrarRotaContaExclusaoPublica(app: FastifyInstance, dep: DepsContaExclusaoPublica): void {
  const fonte = dep.fonte ?? fonteContaExclusaoNoBanco;
  const registrar = dep.registrar ?? registrarPedidoDeExclusao;
  const conferirSenha = dep.conferirSenha ?? verificarSenha;
  const hashFalso = dep.hashFalso ?? hashFalsoDoProcesso;
  const piso = dep.pisoMs ?? PISO_CONTA_EXCLUSAO_MS;
  const cronometro = dep.cronometro ?? (() => performance.now());
  const esperar = dep.esperar ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const agoraMs = () => dep.relogio().getTime();
  const porIpMin = criarLimitador(LIMITE_CONTA_EXCLUSAO_IP_MIN, MINUTO, agoraMs);
  const porIpHora = criarLimitador(LIMITE_CONTA_EXCLUSAO_IP_HORA, HORA, agoraMs);
  const porEmail = criarLimitador(LIMITE_CONTA_EXCLUSAO_EMAIL_HORA, HORA, agoraMs);

  /** Sempre uma conferência por senha possível; a que não existe gasta o mesmo tempo contra o hash falso. */
  const conferir = async (senha: string, phc: string | null): Promise<boolean> => {
    if (phc) return conferirSenha(senha, phc);
    await conferirSenha(senha, hashFalso());
    return false;
  };

  async function processar(banco: AcessoBanco, corpo: z.output<typeof PedirExclusaoContaPublicaSchema>, requestId: string): Promise<{ resultado: ResultadoContaExclusao; tenantId?: string }> {
    const tenant = await fonte.tenantPorEmail(banco, corpo.email);
    if (!tenant || (tenant.status !== 'ativo' && tenant.status !== 'suspenso')) {
      await conferir(corpo.senha, null);
      await conferir(corpo.senha, null);
      return { resultado: 'sem_empresa' };
    }
    const resultado = await banco.comTenant<ResultadoContaExclusao>(tenant.id, async (db) => {
      const u = await fonte.usuarioPorEmail(db, corpo.email);
      const agora = dep.relogio();
      const certaAtual = await conferir(corpo.senha, u?.senha_hash ?? null);
      const certaTemporaria = await conferir(corpo.senha, u?.senha_temporaria_hash ?? null);
      if (!u) return 'credenciais';
      const temporariaValida = certaTemporaria && u.senha_temporaria_expira_em !== null && u.senha_temporaria_expira_em.getTime() > agora.getTime();
      if (!certaAtual && !temporariaValida) return 'credenciais';
      const tx = { publicar: publicadorTenant(db, { manifestos: dep.manifestos, modulo: 'core', tenantId: tenant.id, usuarioId: u.id, requestId, agora: dep.relogio }) };
      try {
        const r = await registrar(db, tx, { id: corpo.id, usuario_id: u.id, origem: 'web', agora });
        return r.criado ? 'criado' : 'repetido';
      } catch (e) {
        // RN-CORE-97 (único admin, conta desativada) e ID_EM_USO: a página não revela; nada foi gravado
        if (e instanceof ErroHttpModulo && e.status < 500) return 'recusado';
        throw e;
      }
    });
    return { resultado, tenantId: tenant.id };
  }

  app.post(ROTA_CONTA_EXCLUSAO_PUBLICA, { bodyLimit: MAX_BYTES_CONTA_EXCLUSAO_PUBLICA }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!porIpMin.tentar(req.ip)) recusarPorLimite(reply, porIpMin.esperaSegundos(req.ip));
    if (!porIpHora.tentar(req.ip)) recusarPorLimite(reply, porIpHora.esperaSegundos(req.ip));
    const corpo = dep.validar(PedirExclusaoContaPublicaSchema, req.body, 'corpo') as z.output<typeof PedirExclusaoContaPublicaSchema>;
    if (!porEmail.tentar(corpo.email)) recusarPorLimite(reply, porEmail.esperaSegundos(corpo.email));
    if (!dep.banco) semBanco();

    const inicio = cronometro();
    let falha: unknown = null;
    let saida: { resultado: ResultadoContaExclusao; tenantId?: string } | null = null;
    try {
      saida = await processar(dep.banco, corpo, req.id);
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
    req.log.info({ modulo: 'core', request_id: req.id, tenant_id: saida.tenantId ?? null, resultado: saida.resultado, ...(saida.resultado === 'criado' || saida.resultado === 'repetido' ? { pedido_id: corpo.id } : {}) }, 'exclusão de conta pública');
    return reply.code(202).send({});
  });
}
