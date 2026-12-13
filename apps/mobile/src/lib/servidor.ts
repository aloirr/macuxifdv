/** Antes do login, exige que o servidor do build responda 200 e se identifique como macuxi-api. */
import { ErroHttp, ErroSemConexao, SaudeRespostaSchema } from '@macuxi/platform-sdk';

import { enderecoValido } from './api-url';
import { MENSAGEM_SERVIDOR_INDISPONIVEL } from './endereco-do-build';

/** Código do erro quando o endereço não é de um servidor Macuxi (o Core mostra a mensagem certa: `ehServidorInvalido`). */
export const CODIGO_SERVIDOR_INVALIDO = 'SERVIDOR_INVALIDO';

export const TEMPO_TESTE_MS = 8000;

/** Mínimo do `fetch` que o teste usa (o global do React Native/Node serve). */
export type BuscarHttp = (url: string, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;

export type MotivoFalhaServidor = 'endereco' | 'sem_resposta' | 'tempo_esgotado' | 'nao_encontrado' | 'erro_do_servidor' | 'nao_macuxi';

export type ResultadoTesteServidor =
  | { ok: true; versao: string }
  | { ok: false; motivo: MotivoFalhaServidor; status?: number };

export interface OpcoesTesteServidor {
  /** Rota de saúde relativa ao endereço (`rotaDeSaude`: `/saude` na API, `/health` no mock-api). */
  rota: string;
  /** Fora do desenvolvimento: só https. */
  exigirHttps: boolean;
  buscar: BuscarHttp;
  timeoutMs?: number;
}

function falha(motivo: MotivoFalhaServidor, status?: number): ResultadoTesteServidor {
  return { ok: false, motivo, ...(status !== undefined ? { status } : {}) };
}

export async function testarServidor(endereco: string, op: OpcoesTesteServidor): Promise<ResultadoTesteServidor> {
  const base = endereco.trim();
  const testado = `${base}${op.rota}`;
  if (!enderecoValido(base, op.exigirHttps)) return falha('endereco');

  const tempo = op.timeoutMs ?? TEMPO_TESTE_MS;
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), tempo);
  let status: number;
  let texto: string;
  try {
    const res = await op.buscar(testado, { method: 'GET', headers: { Accept: 'application/json' }, signal: controle.signal });
    status = res.status;
    texto = await res.text();
  } catch (e) {
    if (controle.signal.aborted || (e instanceof Error && e.name === 'AbortError'))
      return falha('tempo_esgotado');
    return falha('sem_resposta');
  } finally {
    clearTimeout(timer);
  }

  if (status === 404 || status === 405) return falha('nao_encontrado', status);
  if (status >= 500) return falha('erro_do_servidor', status);
  if (status !== 200) return falha('nao_macuxi', status);

  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return falha('nao_macuxi', status);
  }
  const saude = SaudeRespostaSchema.safeParse(corpo);
  if (!saude.success) return falha('nao_macuxi', status);
  return { ok: true, versao: saude.data.versao };
}

/**
 * Erro para o login quando o servidor não passou no teste: falha de conexão (`sem_resposta`)/tempo → `ErroSemConexao`; o resto →
 * `ErroHttp` com `codigo: SERVIDOR_INVALIDO` (formato combinado com o modulo-core, `mensagemDeErroDeLogin`).
 */
export function erroDoTesteServidor(r: Extract<ResultadoTesteServidor, { ok: false }>): Error {
  if (r.motivo === 'sem_resposta' || r.motivo === 'tempo_esgotado') return new ErroSemConexao(MENSAGEM_SERVIDOR_INDISPONIVEL);
  return new ErroHttp(r.status ?? 0, CODIGO_SERVIDOR_INVALIDO, MENSAGEM_SERVIDOR_INDISPONIVEL, { motivo: r.motivo });
}
