/**
 * Detecção segura do modo operacional do servidor Macuxi FDV (`primeira_configuracao` | `operacao` | `manutencao_banco`).
 *
 * Regras inegociáveis:
 * - Executado ANTES de chamar `lerConfigApp()` em `servidor.ts` e `worker.ts` para permitir boot limpo sem PostgreSQL e sem SMTP.
 * - Se `/etc/macuxi/fdv/setup-concluido.json` EXISTIR, o servidor JAMAIS reabre `primeira_configuracao` — mesmo que o PG caia
 *   ou que `MACUXI_MODO_SETUP=1` seja passado por engano: entra em `manutencao_banco` e bloqueia `/v1/setup/*` com `403 SETUP_ENCERRADO`.
 */
import { existsSync } from 'node:fs';
import type { ModoServidor } from '@macuxi/platform-sdk';

export const CAMINHO_SETUP_CONCLUIDO_PADRAO = '/etc/macuxi/fdv/setup-concluido.json';

export interface OpcoesDetectarModo {
  /** Override explícito para testes (sem tocar no filesystem). */
  setupConcluido?: boolean;
  /** Caminho do marcador `setup-concluido.json`. */
  caminhoSetupConcluido?: string;
}

export function caminhoSetupConcluidoDoAmbiente(env: NodeJS.ProcessEnv = process.env): string {
  const explicito = env.MACUXI_SETUP_CONCLUIDO_ARQUIVO?.trim();
  if (explicito) return explicito;
  const dirConfig = env.MACUXI_DBCTL_CONFIG_DIR?.trim();
  if (dirConfig) return `${dirConfig.replace(/\/+$/, '')}/setup-concluido.json`;
  return CAMINHO_SETUP_CONCLUIDO_PADRAO;
}

export function setupJaConcluido(env: NodeJS.ProcessEnv = process.env, op: OpcoesDetectarModo = {}): boolean {
  if (op.setupConcluido !== undefined) return op.setupConcluido;
  const caminho = op.caminhoSetupConcluido ?? caminhoSetupConcluidoDoAmbiente(env);
  return existsSync(caminho);
}

/**
 * Determina o modo de boot da API e do Worker sem abrir conexão ao banco:
 * - `setup-concluido.json` existe + banco configurado -> `'operacao'`
 * - `setup-concluido.json` existe + banco ausente/incompleto -> `'manutencao_banco'` (JAMAIS reabre setup!)
 * - `setup-concluido.json` ausente + (`MACUXI_MODO_SETUP=1` ou `MACUXI_PG_APP_SENHA` ausente ou produção sem `MACUXI_PG_HOST`) -> `'primeira_configuracao'`
 * - Caso contrário -> `'operacao'`
 */
export function caminhoSetupTokenDoAmbiente(env: NodeJS.ProcessEnv = process.env): string {
  const dirConfig = env.MACUXI_DBCTL_CONFIG_DIR?.trim();
  if (dirConfig) return `${dirConfig.replace(/\/+$/, '')}/setup-token.json`;
  return '/etc/macuxi/fdv/setup-token.json';
}

export function setupTokenExiste(env: NodeJS.ProcessEnv = process.env, op: OpcoesDetectarModo = {}): boolean {
  if (op.setupConcluido === true) return false;
  if (op.caminhoSetupConcluido) {
    const dir = op.caminhoSetupConcluido.replace(/\/[^/]+$/, '');
    return existsSync(`${dir}/setup-token.json`);
  }
  return existsSync(caminhoSetupTokenDoAmbiente(env));
}

export function detectarModoServidor(env: NodeJS.ProcessEnv = process.env, op: OpcoesDetectarModo = {}): ModoServidor {
  const concluido = setupJaConcluido(env, op);
  const temSenhaApp = Boolean(env.MACUXI_PG_APP_SENHA?.trim());
  const temHostBanco = Boolean(env.MACUXI_PG_HOST?.trim());
  const producao = env.NODE_ENV === 'production';
  const bancoConfigurado = producao ? temSenhaApp && temHostBanco : temSenhaApp || env.MACUXI_MODO_SETUP !== '1';

  if (concluido) {
    if (env.MACUXI_MODO_SETUP === '1' && !temSenhaApp) return 'manutencao_banco';
    return bancoConfigurado ? 'operacao' : 'manutencao_banco';
  }
  if (env.MACUXI_MODO_SETUP === '1' || setupTokenExiste(env, op)) {
    return 'primeira_configuracao';
  }
  if (producao && (!temSenhaApp || !temHostBanco)) {
    return 'primeira_configuracao';
  }
  return 'operacao';
}
