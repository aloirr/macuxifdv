/**
 * Regras puras e acompanhamento resiliente para a virada de banco (Ativar / Reverter)
 * em `Plataforma › Banco de Dados` (ADR 0091).
 *
 * Durante a troca do banco na VM, o container `macuxi-api` reinicia intencionalmente,
 * provocando erros transitórios de transporte/gateway (`502`/`503`/`504`/`0`/`TypeError`/`AbortError`).
 * Este módulo distingue essas quedas esperadas de erros reais de negócio/validação e conduz o
 * polling resiliente de `lerStatusBanco(true)` até `operacao_vm_em_andamento` retornar `false`.
 */
import type { StatusBancoResposta } from '@macuxi/platform-sdk';

import { ErroPortal, MENSAGEM_PORTAL_SEM_SEGREDOS } from './portal-api';

/** Intervalo de consulta de status durante o reinício esperado da API na virada (2 s). */
export const INTERVALO_POLLING_VIRADA_MS = 2_000;

/** Limite máximo de espera na tela pela confirmação da virada (90 s). */
export const TIMEOUT_POLLING_VIRADA_MS = 90_000;

/** Mensagem exibida quando o acompanhamento da virada atinge o limite de 90 s. */
export const MENSAGEM_TIMEOUT_VIRADA =
  'A operação de banco excedeu o tempo de espera na tela (90 s). Clique em Atualizar para recarregar o status do servidor.';

export type TipoViradaBanco = 'ativar' | 'reverter';

export interface AlvoViradaBanco {
  host: string;
  porta: number;
  banco: string;
}

export interface ViradaBancoEmAndamento {
  tipo: TipoViradaBanco;
  alvo: AlvoViradaBanco | null;
  iniciadaEmMs: number;
}

export type ResultadoViradaBanco = { ok: true; mensagem: string } | { ok: false; mensagem: string };

export type EstadoRenderConsultaBanco = 'sem_acesso' | 'erro' | 'conteudo';

const RE_ERRO_TRANSPORTE_REDE =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|econnrefused|econnreset|socket hang up/i;

/**
 * Classifica se um erro corresponde à queda/reinício esperado do container `macuxi-api`
 * durante uma operação de virada de banco.
 *
 * - `true`: `ErroPortal` com status `0`, `502`, `503` ou `504` (exceto `PORTAL_SEM_SEGREDOS`)
 *   e erros de transporte/rede (`TypeError`, `Failed to fetch`, `AbortError`).
 * - `false`: erros de validação, autenticação, permissão, conflito ou negócio (`400`, `401`,
 *   `403`, `404`, `409`, `422`, `500` como `ROLLBACK_EXECUTADO`).
 */
export function ehQuedaReinicioApi(e: unknown): boolean {
  if (e instanceof ErroPortal) {
    if (e.codigo === 'PORTAL_SEM_SEGREDOS' || e.message === MENSAGEM_PORTAL_SEM_SEGREDOS) {
      return false;
    }
    return e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504;
  }
  if (e instanceof TypeError) return true;
  if (typeof e === 'object' && e !== null) {
    const nome = 'name' in e && typeof e.name === 'string' ? e.name : '';
    if (nome === 'AbortError') return true;
    const msg = 'message' in e && typeof e.message === 'string' ? e.message : '';
    if (RE_ERRO_TRANSPORTE_REDE.test(msg)) return true;
  }
  return false;
}

/**
 * Decide se `ConteudoBancoDados` renderiza bloqueio 403, `<ErrorBlock>` ou o conteúdo montado.
 * Nunca substitui uma tela já montada (`data` presente) por `<ErrorBlock>` em erros transitórios
 * de refetch (ex.: 502 durante reinício da API).
 */
export function estadoRenderConsultaBanco(consulta: {
  isError: boolean;
  error: unknown;
  data: StatusBancoResposta | undefined;
}): EstadoRenderConsultaBanco {
  if (consulta.isError) {
    if (consulta.error instanceof ErroPortal && consulta.error.status === 403) {
      return 'sem_acesso';
    }
    if (!consulta.data) {
      return 'erro';
    }
  }
  return 'conteudo';
}

/** Confere se o servidor ativo reportado pela API corresponde ao destino esperado da virada. */
export function bancoAtivoCorrespondeAlvo(servidor: AlvoViradaBanco, alvo: AlvoViradaBanco): boolean {
  return (
    servidor.host.trim().toLowerCase() === alvo.host.trim().toLowerCase() &&
    servidor.porta === alvo.porta &&
    servidor.banco === alvo.banco
  );
}

/** Texto enxuto do aviso com spinner exibido durante a virada ou quando a VM já opera em segundo plano. */
export function mensagemViradaEmAndamento(
  virada: ViradaBancoEmAndamento | null,
  operacaoVmEmAndamento: boolean,
): string | null {
  if (virada) {
    if (virada.alvo) {
      const destino = `${virada.alvo.host}:${virada.alvo.porta}/${virada.alvo.banco}`;
      return virada.tipo === 'ativar'
        ? `Ativando ${destino} e reiniciando a API… aguardando confirmação.`
        : `Revertendo para ${destino} e reiniciando a API… aguardando confirmação.`;
    }
    return virada.tipo === 'ativar'
      ? 'Ativando novo banco e reiniciando a API… aguardando confirmação.'
      : 'Revertendo para o banco anterior e reiniciando a API… aguardando confirmação.';
  }
  if (operacaoVmEmAndamento) {
    return 'Operação de banco em andamento na VM… aguardando conclusão.';
  }
  return null;
}

/** Avalia o desfecho final da virada quando `operacao_vm_em_andamento` retorna `false`. */
export function avaliarResultadoVirada(
  virada: ViradaBancoEmAndamento,
  status: StatusBancoResposta,
): ResultadoViradaBanco {
  const motivoRollback = status.ultima_virada?.motivo?.trim() || null;
  const bateuAlvo = virada.alvo
    ? bancoAtivoCorrespondeAlvo(status.servidor, virada.alvo)
    : status.ultima_virada?.resultado === 'ok';

  if (bateuAlvo) {
    return {
      ok: true,
      mensagem:
        virada.tipo === 'ativar'
          ? `Banco ativado: ${status.servidor.host}:${status.servidor.porta}/${status.servidor.banco} (TLS ${status.servidor.tls_modo}).`
          : `Banco revertido para ${status.servidor.host}:${status.servidor.porta}/${status.servidor.banco}.`,
    };
  }

  return {
    ok: false,
    mensagem:
      motivoRollback ??
      (virada.tipo === 'ativar'
        ? 'A ativação não foi concluída e o rollback automático manteve o banco anterior.'
        : 'A reversão não foi concluída e o banco atual foi mantido.'),
  };
}

/**
 * Executa a chamada de ativação ou reversão distinguindo sucesso imediato, queda esperada de reinício
 * da API (que inicia acompanhamento por polling) e erro real de negócio/validação (relançado ao modal).
 */
export async function executarAcaoViradaBanco<TResp>(opcoes: {
  tipo: TipoViradaBanco;
  alvo: AlvoViradaBanco | null;
  executar: () => Promise<TResp>;
  agora?: () => number;
}): Promise<
  | { status: 'concluida'; resp: TResp }
  | { status: 'aguardando_reinicio'; virada: ViradaBancoEmAndamento }
> {
  try {
    const resp = await opcoes.executar();
    return { status: 'concluida', resp };
  } catch (e) {
    if (!ehQuedaReinicioApi(e)) throw e;
    return {
      status: 'aguardando_reinicio',
      virada: {
        tipo: opcoes.tipo,
        alvo: opcoes.alvo,
        iniciadaEmMs: (opcoes.agora ?? Date.now)(),
      },
    };
  }
}

export interface OpcoesPollingViradaBanco {
  virada: ViradaBancoEmAndamento | null;
  consultarStatus: () => Promise<StatusBancoResposta>;
  aoAtualizarStatus: (status: StatusBancoResposta) => void;
  aoConcluirVirada: (resultado: ResultadoViradaBanco, status: StatusBancoResposta) => void;
  aoConcluirVm: (status: StatusBancoResposta) => void;
  aoExpirar: (mensagem: string) => void;
  aoErroFatal: (erro: unknown) => void;
  intervaloMs?: number;
  timeoutMs?: number;
  agora?: () => number;
}

/**
 * Inicia o polling resiliente de `lerStatusBanco(true)` a cada 2 s (por até 90 s) durante o reinício
 * esperado da API ou quando a tela carrega com `operacao_vm_em_andamento === true`.
 * Retorna a função de cancelamento para cleanup do efeito.
 */
export function iniciarPollingViradaBanco(opcoes: OpcoesPollingViradaBanco): () => void {
  const agora = opcoes.agora ?? Date.now;
  const intervaloMs = opcoes.intervaloMs ?? INTERVALO_POLLING_VIRADA_MS;
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_POLLING_VIRADA_MS;
  const inicioMs = opcoes.virada?.iniciadaEmMs ?? agora();

  let cancelado = false;
  let emVoo = false;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const parar = () => {
    cancelado = true;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };

  const tick = async () => {
    if (cancelado || emVoo) return;
    if (agora() - inicioMs >= timeoutMs) {
      parar();
      opcoes.aoExpirar(MENSAGEM_TIMEOUT_VIRADA);
      return;
    }

    emVoo = true;
    try {
      const status = await opcoes.consultarStatus();
      if (cancelado) return;
      opcoes.aoAtualizarStatus(status);

      if (status.operacao_vm_em_andamento === true) {
        if (agora() - inicioMs >= timeoutMs) {
          parar();
          opcoes.aoExpirar(MENSAGEM_TIMEOUT_VIRADA);
        }
        return;
      }

      parar();
      if (opcoes.virada) {
        opcoes.aoConcluirVirada(avaliarResultadoVirada(opcoes.virada, status), status);
      } else {
        opcoes.aoConcluirVm(status);
      }
    } catch (e) {
      if (cancelado) return;
      if (ehQuedaReinicioApi(e)) {
        if (agora() - inicioMs >= timeoutMs) {
          parar();
          opcoes.aoExpirar(MENSAGEM_TIMEOUT_VIRADA);
        }
        return;
      }
      parar();
      opcoes.aoErroFatal(e);
    } finally {
      emVoo = false;
    }
  };

  // timer-permitido: polling resiliente de 2 s (máx. 90 s) durante reinício da API na ativação/reversão de banco (ADR 0091)
  timerId = setInterval(() => {
    void tick();
  }, intervaloMs);

  return parar;
}
