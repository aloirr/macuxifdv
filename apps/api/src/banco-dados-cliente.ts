/**
 * Cliente Unix socket para o controlador local `macuxi-fdv-dbctl` (ADR 0091 / RN-BD-02/03/04).
 *
 * - Conecta EXCLUSIVAMENTE por Unix socket (`/run/macuxi-fdv-dbctl/fdv.sock`), sem TCP e sem `docker.sock`.
 * - Envia uma linha JSON fechada por requisição (`\n`) e lê uma linha JSON de resposta.
 * - Redige qualquer segredo em mensagens de erro (RN-BD-13 / Regra 8).
 */
import net from 'node:net';
import { clearTimeout, setTimeout } from 'node:timers';
import { CODIGOS_BANCO_DADOS, redigirSegredosBanco } from '@macuxi/platform-sdk';
import { ErroHttp } from './erros';

export interface RequisicaoDbctl {
  verbo:
    | 'status'
    | 'testar'
    | 'inspecionar'
    | 'preparar'
    | 'copiar'
    | 'operacao'
    | 'ativar'
    | 'reverter'
    | 'setup_status'
    | 'setup_gerar_codigo'
    | 'setup_consumir_codigo'
    | 'setup_criar_superadmin'
    | 'setup_concluir'
    | 'email_status'
    | 'email_testar_conexao'
    | 'email_enviar_teste'
    | 'email_salvar'
    | 'email_pendente';
  request_id?: string;
  ator_id?: string;
  operacao_id?: string;
  destino?: Record<string, unknown>;
  banco_origem?: string;
  modo_preparo?: 'superadmin' | 'completo' | 'primeira_instalacao';
  confirmar_sobrescrita?: boolean;
  motivo?: string;
  smtp?: Record<string, unknown>;
  destinatario?: string;
  aplicar_servicos?: boolean;
  recriar_servicos?: boolean;
  codigo?: string;
  ttl_minutos?: number;
  superadmin_email_mascarado?: string;
  nome?: string;
  email?: string;
  senha_hash?: string;
}

export interface RespostaDbctl {
  ok: boolean;
  codigo?: string;
  mensagem?: string;
  rollback_executado?: boolean;
  [chave: string]: unknown;
}

export interface ClienteDbctl {
  chamar(req: RequisicaoDbctl, op?: { timeoutMs?: number }): Promise<RespostaDbctl>;
}

const TIMEOUT_PADRAO_MS = 45_000;
const MAX_RESPOSTA_BYTES = 512 * 1024;

/** Cria cliente Unix socket real para `/run/macuxi-fdv-dbctl/fdv.sock`. */
export function criarClienteDbctlSocket(socketPath: string): ClienteDbctl {
  return {
    chamar(req, op = {}) {
      const timeoutMs = op.timeoutMs ?? TIMEOUT_PADRAO_MS;
      const segredos = [
        typeof req.destino?.admin_senha === 'string' ? req.destino.admin_senha : undefined,
        typeof req.destino?.ca_pem === 'string' ? req.destino.ca_pem : undefined,
        typeof req.smtp?.senha === 'string' ? req.smtp.senha : undefined,
        typeof req.codigo === 'string' ? req.codigo : undefined,
      ];
      return new Promise<RespostaDbctl>((resolve, reject) => {
        const sock = net.createConnection({ path: socketPath });
        let buf = '';
        let concluido = false;

        const finalizarErro = (status: number, codigo: string, msg: string) => {
          if (concluido) return;
          concluido = true;
          sock.destroy();
          reject(new ErroHttp(status, codigo, redigirSegredosBanco(msg, segredos)));
        };

        const timer = setTimeout(() => {
          finalizarErro(504, CODIGOS_BANCO_DADOS.controladorIndisponivel, 'Tempo esgotado aguardando o controlador de banco da VM.');
        }, timeoutMs);
        if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
          (timer as { unref: () => void }).unref();
        }

        sock.setEncoding('utf8');

        sock.on('connect', () => {
          sock.write(`${JSON.stringify(req)}\n`);
        });

        sock.on('data', (chunk: string) => {
          buf += chunk;
          if (Buffer.byteLength(buf, 'utf8') > MAX_RESPOSTA_BYTES) {
            clearTimeout(timer);
            finalizarErro(502, CODIGOS_BANCO_DADOS.controladorIndisponivel, 'Resposta do controlador excedeu o limite permitido.');
            return;
          }
          const nl = buf.indexOf('\n');
          if (nl === -1) return;
          clearTimeout(timer);
          if (concluido) return;
          concluido = true;
          const linha = buf.slice(0, nl).trim();
          sock.end();
          try {
            const parsed = JSON.parse(linha) as RespostaDbctl;
            resolve(parsed);
          } catch {
            reject(new ErroHttp(502, CODIGOS_BANCO_DADOS.controladorIndisponivel, 'Resposta inválida do controlador local de banco.'));
          }
        });

        sock.on('error', (err: NodeJS.ErrnoException) => {
          clearTimeout(timer);
          const detalhe = err.code === 'ENOENT' || err.code === 'ECONNREFUSED'
            ? 'O controlador local macuxi-fdv-dbctl não está em execução nesta VM.'
            : `Falha de comunicação com o controlador macuxi-fdv-dbctl (${err.code ?? 'erro'}).`;
          finalizarErro(503, CODIGOS_BANCO_DADOS.controladorIndisponivel, detalhe);
        });

        sock.on('end', () => {
          if (!concluido) {
            clearTimeout(timer);
            finalizarErro(502, CODIGOS_BANCO_DADOS.controladorIndisponivel, 'O controlador encerrou a conexão sem resposta.');
          }
        });
      });
    },
  };
}
