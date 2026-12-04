/**
 * Configuração da API lida do ambiente na subida (`servidor.ts`). Segredos só no `.env` (CLAUDE.md regra 8).
 *
 * `MACUXI_JWT_SEGREDO` (mín. 32 caracteres) assina o JWT de acesso do Core (docs/modulos/core/auth-e-licencas.md):
 * - fora do ambiente local (NODE_ENV=production ou Postgres fora da máquina/container local) a API NÃO sobe sem ele
 *   (falha fechada: um servidor compartilhado nunca fica aberto com segredo fraco ou vazio);
 * - no ambiente local a API sobe com aviso e o login responde 503 `AUTENTICACAO_INDISPONIVEL` (ninguém autentica).
 */

import { CAMINHOS_COORDENADA_LOG, CAMINHOS_SEGREDO_LOG } from '@macuxi/platform-sdk';
import { serializarErro, type ErroDeLog } from './log-seguro';

/** Chave liga/desliga do ambiente: só `1`/`true`/`sim` liga; ausente ou outro valor = desligado. */
const ligado = (v: string | undefined): boolean => ['1', 'true', 'sim'].includes(String(v ?? '').trim().toLowerCase());

/** Mesmo mínimo do Core (`modules/core/api/seguranca.ts`). */
export const SEGREDO_JWT_MIN = 32;

/** Hosts do Postgres local de desenvolvimento (mesma lista de `HOSTS_LOCAIS` do @macuxi/db). */
const HOSTS_LOCAIS: readonly string[] = ['localhost', '127.0.0.1', '::1', 'macuxi-postgres'];

export function ehAmbienteLocal(env: NodeJS.ProcessEnv, hostBanco: string): boolean {
  return env.NODE_ENV !== 'production' && HOSTS_LOCAIS.includes(hostBanco.trim().toLowerCase());
}

export type SituacaoSegredoJwt = { ok: true } | { ok: false; fatal: boolean; mensagem: string };

/** Confere `MACUXI_JWT_SEGREDO` sem nunca devolver o valor (vai para log). */
export function conferirSegredoJwt(env: NodeJS.ProcessEnv, hostBanco: string): SituacaoSegredoJwt {
  const s = env.MACUXI_JWT_SEGREDO;
  if (s && s.length >= SEGREDO_JWT_MIN) return { ok: true };
  const problema = s ? `MACUXI_JWT_SEGREDO curto (mínimo ${SEGREDO_JWT_MIN} caracteres)` : 'MACUXI_JWT_SEGREDO não definido';
  if (ehAmbienteLocal(env, hostBanco)) {
    return { ok: false, fatal: false, mensagem: `${problema}: a API sobe, mas o login responde 503 até você definir a variável no .env.` };
  }
  return { ok: false, fatal: true, mensagem: `${problema} fora do ambiente local: a API não sobe (falha fechada). Defina a variável no .env do servidor.` };
}

/**
 * T-0158 (ADR 0043): `MACUXI_DIAGNOSTICOS` liga o diagnóstico na nuvem do lado do servidor (Portal › Diagnósticos na API;
 * alerta e expurgo no worker). Só `1`/`true`/`sim` liga; ausente ou outro valor = DESLIGADO (padrão até a v1.0.4).
 */
export function diagnosticosLigados(env: NodeJS.ProcessEnv): boolean {
  return ligado(env.MACUXI_DIAGNOSTICOS);
}

/**
 * ADR 0047: `MACUXI_PLANOS` liga as rotas de planos e licenças do portal. Só `1`/`true`/`sim` liga; ausente ou outro valor =
 * DESLIGADO (padrão até a migração de `plataforma.plano`/`plataforma.assinatura` do banco-dados).
 */
export function planosLigados(env: NodeJS.ProcessEnv): boolean {
  return ligado(env.MACUXI_PLANOS);
}

/**
 * ADR 0054 (desenho `docs/desenho/T-catalogo-pacote.md` §1.4 e §1.6): `MACUXI_SYNC_PACOTES` liga o pacote pronto da primeira
 * carga (manifesto `GET /v1/sync/pacotes` com pacotes e o gerador no worker). Só `1`/`true`/`sim` liga; ausente ou outro valor =
 * DESLIGADO (padrão): o manifesto responde `{ pacotes: [] }`, o gerador não roda e o aparelho segue no pull paginado.
 * Exige a migração 0074 (`plataforma.sync_pacote` e `plataforma.sync_pacote_pedido`).
 */
export function syncPacotesLigados(env: NodeJS.ProcessEnv): boolean {
  return ligado(env.MACUXI_SYNC_PACOTES);
}

/** Validade do link do pacote (s): padrão 900 (15 min, ADR 0054 §4), de 60 a 3600. */
export const VALIDADE_LINK_SYNC_PACOTE_S = { min: 60, max: 3600, padrao: 900 } as const;
/** Intervalo do laço do gerador (ms): padrão 60 s, mínimo 1 s. */
export const INTERVALO_SYNC_PACOTES_PADRAO_MS = 60_000;

export interface ConfigSyncPacotes {
  /** `MACUXI_SYNC_PACOTES_VALIDADE_S`. */
  validadeS: number;
  /** `MACUXI_SYNC_PACOTES_INTERVALO_MS` (worker). */
  intervaloMs: number;
  /** `MACUXI_SYNC_PACOTES_DIR_TEMP`: onde o worker monta o .sqlite antes do gzip; ausente = pasta temporária do sistema. */
  dirTemp: string | null;
}

/** Lê as variáveis do pacote pronto. Valor inválido = erro com o NOME da variável (falha fechada na subida). */
export function lerConfigSyncPacotes(env: NodeJS.ProcessEnv): ConfigSyncPacotes {
  const inteiro = (nome: string, padrao: number): number => {
    const v = env[nome]?.trim();
    if (!v) return padrao;
    if (!/^\d+$/.test(v)) throw new Error(`${nome} inválido: use um número inteiro`);
    return Number(v);
  };
  const { min, max, padrao } = VALIDADE_LINK_SYNC_PACOTE_S;
  const validadeS = inteiro('MACUXI_SYNC_PACOTES_VALIDADE_S', padrao);
  if (validadeS < min || validadeS > max) throw new Error(`MACUXI_SYNC_PACOTES_VALIDADE_S fora de ${min} a ${max} segundos`);
  const intervaloMs = inteiro('MACUXI_SYNC_PACOTES_INTERVALO_MS', INTERVALO_SYNC_PACOTES_PADRAO_MS);
  if (intervaloMs < 1000) throw new Error('MACUXI_SYNC_PACOTES_INTERVALO_MS abaixo de 1000 ms');
  return { validadeS, intervaloMs, dirTemp: env.MACUXI_SYNC_PACOTES_DIR_TEMP?.trim() || null };
}

/**
 * ADR 0052: `MACUXI_EMPRESA_ACOES` liga as ações da empresa no portal (Inativar/Reativar, Backup, Excluir e o bloco `acoes` da
 * lista). Só `1`/`true`/`sim` liga; ausente ou outro valor = DESLIGADO (padrão até a migração 0072 do banco-dados).
 */
export function empresaAcoesLigadas(env: NodeJS.ProcessEnv): boolean {
  return ligado(env.MACUXI_EMPRESA_ACOES);
}

/** Chave AES-256 do backup de empresa: 32 bytes em base64 ou em 64 caracteres hex. `null` = ausente ou inválida. Nunca vai a log. */
export function chaveBackupEmpresa(env: NodeJS.ProcessEnv): Buffer | null {
  const v = String(env.MACUXI_BACKUP_EMPRESA_CHAVE ?? '').trim();
  if (!v) return null;
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, 'hex');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  const b = Buffer.from(v, 'base64');
  return b.length === 32 ? b : null;
}

/**
 * ADR 0052 §2.3: o backup de empresa só existe com o bucket (`MACUXI_ARQUIVOS_DRIVER=s3`) e a chave de cifra
 * (`MACUXI_BACKUP_EMPRESA_CHAVE`, 32 bytes). Falso = o pedido de backup responde 503 `BACKUP_INDISPONIVEL` (falha fechada).
 */
export function backupEmpresaDisponivel(env: NodeJS.ProcessEnv): boolean {
  const driver = String(env.MACUXI_ARQUIVOS_DRIVER ?? '').trim().toLowerCase();
  return driver === 's3' && chaveBackupEmpresa(env) !== null;
}

/**
 * T-0158 (R-20261111-011107): `MACUXI_DIAGNOSTICOS_APP` é a chave remota do botão "Enviar diagnóstico" no app
 * (`recursos.diagnosticos` do `GET /v1/saude`). Flag próprio, fora dos `compose.yml`, para o `MACUXI_DIAGNOSTICOS=1` da demo
 * (portal, alerta, expurgo) não ligar o botão sem a decisão do dono do produto. Só vale com `MACUXI_DIAGNOSTICOS` também
 * ligado (o portal precisa existir para ler o que chega). Mesmos valores: `1`/`true`/`sim`; o resto = DESLIGADO.
 */
export function diagnosticosAppLigados(env: NodeJS.ProcessEnv): boolean {
  return diagnosticosLigados(env) && ligado(env.MACUXI_DIAGNOSTICOS_APP);
}

/**
 * T-0117 (ADR 0038): `MACUXI_SESSAO_COOKIE_SEGURO` → cookie do token de renovação do BKO com HTTPS (`__Secure-macuxi_rt`,
 * `Secure`) ou sem (`macuxi_rt`, para o `http://localhost` do PC). `1`/`true`/`sim` liga, `0`/`false`/`nao` desliga; ausente
 * ou outro valor: seguro fora do ambiente local (demo e produção) e local no PC (`ehAmbienteLocal`).
 */
export function lerSessaoWeb(env: NodeJS.ProcessEnv, hostBanco: string): { seguro: boolean } {
  const v = (env.MACUXI_SESSAO_COOKIE_SEGURO ?? '').trim().toLowerCase();
  if (ligado(v)) return { seguro: true };
  if (['0', 'false', 'nao', 'não'].includes(v)) return { seguro: false };
  return { seguro: !ehAmbienteLocal(env, hostBanco) };
}

/**
 * ADR 0071 (v1.0.33): endereços públicos do web nos links que o sistema gera. Até o corte, o BKO e o portal respondem nos
 * hosts antigos (`bko.`, `config.`) e no novo (`fdv.`, por caminho). O host dos links segue `hostsAntigosLigados` (ADR 0071, decisão 8).
 * A API fica em `api.macuxifdv.com.br` nos dois casos.
 */
export const ENDERECOS_WEB = {
  antigos: { bko: 'https://bko.macuxifdv.com.br', portal: 'https://config.macuxifdv.com.br' },
  fdv: { bko: 'https://fdv.macuxifdv.com.br/bko', portal: 'https://fdv.macuxifdv.com.br' },
} as const;

/**
 * `MACUXI_HOSTS_ANTIGOS` (api e worker), padrão DESLIGADA desde a v1.0.42 (R-20261127-174854): só `1`/`true`/`sim` (sem
 * caixa nem espaços) liga os hosts antigos; ausente, vazia ou qualquer outro valor = desligada (links no `fdv.`).
 */
export function hostsAntigosLigados(env: NodeJS.ProcessEnv): boolean {
  const v = (env.MACUXI_HOSTS_ANTIGOS ?? '').trim().toLowerCase();
  return ['1', 'true', 'sim'].includes(v);
}

/**
 * Bases padrão dos links (ADR 0071): `bko` = botão "Abrir o backoffice" dos e-mails; `portal` = base do link do recado de
 * diagnóstico (`<portal>/config/diagnosticos/<id>`). `MACUXI_EMAIL_URL_BKO` e `MACUXI_DIAGNOSTICOS_PORTAL_URL`, se definidas,
 * valem por cima (lidas em `email/config.ts` e no `worker.ts`).
 */
export function enderecosWebPadrao(env: NodeJS.ProcessEnv): { bko: string; portal: string } {
  return hostsAntigosLigados(env) ? ENDERECOS_WEB.antigos : ENDERECOS_WEB.fdv;
}

/** Base do link do recado de diagnóstico: `MACUXI_DIAGNOSTICOS_PORTAL_URL` ou o padrão de `enderecosWebPadrao`. */
export function urlPortalDiagnosticos(env: NodeJS.ProcessEnv): string {
  return env.MACUXI_DIAGNOSTICOS_PORTAL_URL?.trim() || enderecosWebPadrao(env).portal;
}

/**
 * `MACUXI_TRUST_PROXY` → opção `trustProxy` do Fastify (T-0026). Ausente, vazio, `false`/`0`: desligado (padrão).
 * `true`: confia em qualquer proxy (só atrás de um proxy que reescreve o `X-Forwarded-For`). Número inteiro: saltos.
 * Outro texto: lista de IPs/CIDR ou `loopback`/`linklocal`/`uniquelocal`, separados por vírgula (ex.: `loopback` para o
 * túnel `cloudflared` na mesma máquina, o que o `subir-demo.ps1` usa).
 */
export function lerTrustProxy(env: NodeJS.ProcessEnv): boolean | string[] | ((endereco: string, salto: number) => boolean) {
  const v = (env.MACUXI_TRUST_PROXY ?? '').trim();
  const baixo = v.toLowerCase();
  if (!v || baixo === 'false' || baixo === '0' || baixo === 'nao' || baixo === 'não') return false;
  if (baixo === 'true') return true;
  // saltos: confia nos n proxies mais próximos (mesma regra do Fastify para número, que o tipo dele não aceita)
  if (/^\d+$/.test(v)) {
    const saltos = Number(v);
    return (_endereco, salto) => salto < saltos;
  }
  return v.split(',').map((x) => x.trim()).filter(Boolean);
}

/**
 * Opções do logger pino da API (CLAUDE.md regra 8; ADR 0013 §6): `req` só com método, caminho sem query e `request_id`;
 * `res` só com o status. Redação de reforço: `Authorization`, `Cookie` e todo `X-Macuxi-*` (chave e identificador do Conector)
 * nunca saem, mesmo que alguém registre um objeto de cabeçalhos por engano. `err` passa pelo `serializarErro`
 * (`log-seguro.ts`, T-0078 D-L1a): erro do Postgres sai só com SQLSTATE, `constraint` e nomes de tabela/coluna — nunca
 * `detail`, `where`, `parameters` nem a mensagem com valores da linha.
 */
export const CAMINHOS_REDIGIDOS_LOG: readonly string[] = [
  'headers["x-macuxi-conector-id"]',
  'headers["x-macuxi-conector-versao"]',
  'cabecalhos["x-macuxi-conector-id"]',
  // T-0117 (ADR 0038): o token de renovação do BKO vai em cookie; o `Set-Cookie` sai pelo SDK (ADR 0066) e o campo do corpo aqui
  'refresh_token',
  '*.refresh_token',
  'req.headers["x-macuxi-conector-id"]',
  // ADR 0029 (T-0087): segredos do super-admin, se alguém registrar o corpo por engano (o Core não registra)
  'convite',
  // `codigo` solto fica de fora: é o código de erro dos logs (ex.: `modulo_inativo`); o TOTP só vem no corpo
  'codigo_recuperacao',
  'codigos_recuperacao',
  'segredo_base32',
  'otpauth_uri',
  'desafio',
  'corpo.convite',
  'corpo.codigo',
  'corpo.codigo_recuperacao',
  'corpo.desafio',
  // T-0093 (desenho §6): senha e e-mail do login do portal e do admin inicial no passo Empresa, se alguém registrar o corpo
  'email',
  'corpo.email',
  '*.email',
  'senha_hash',
  '*.senha_hash',
  'admin.email',
  'corpo.admin.email',
  // T-0094 (desenho §12, fatia S): "Crie sua senha" (`senha_atual`, `senha_nova`) e o e-mail transacional (`para`), se alguém
  // registrar o corpo ou a mensagem por engano (o Core e a porta do e-mail não registram)
  'senha_atual',
  'senha_nova',
  '*.senha_atual',
  '*.senha_nova',
  'corpo.senha_atual',
  'corpo.senha_nova',
  'para',
  '*.para',
  '*.login',
  'dados.login',
  '*.dados.login',
  // T-0227 (ADR 0089, RN-INT-28/30): assinatura HMAC do webhook e segredos da conexão Macuxi ERP
  'headers["x-macuxi-webhook-signature"]',
  'cabecalhos["x-macuxi-webhook-signature"]',
  'req.headers["x-macuxi-webhook-signature"]',
  'chave_api',
  '*.chave_api',
  'corpo.chave_api',
  'webhook_segredo',
  '*.webhook_segredo',
  'corpo.webhook_segredo',
  // ADR 0061 decisão 8 (RN-CORE-13): nenhuma coordenada no log (`latitude`, `longitude`, `lat`, `lng`, `lon`, `coords`)
  ...CAMINHOS_COORDENADA_LOG,
  // ADR 0066 (RN-INT-18 proposta): senha, token, chave, authorization, cookie e set-cookie (inclusive os do ERP) vêm do SDK
  ...CAMINHOS_SEGREDO_LOG,
];

export function opcoesLogger(nivel: string) {
  return {
    level: nivel,
    redact: { paths: [...CAMINHOS_REDIGIDOS_LOG], censor: '[omitido]' },
    serializers: {
      req: (req: { method: string; url: string; id: string }) => ({ method: req.method, url: req.url.split('?')[0], request_id: req.id }),
      res: (res: { statusCode: number }) => ({ status: res.statusCode }),
      // o tipo do Fastify exige `stack`; o erro do Postgres sai sem ela (a pilha é a do parser do driver, sem valor)
      err: serializarErro as (e: Error) => ErroDeLog & { stack: string },
    },
  };
}
