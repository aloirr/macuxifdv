/**
 * Regras puras, formatadores pt-BR/Manaus e cliente HTTP da tela `/config › Banco de Dados` (ADR 0091).
 *
 * - Zero cores literais; zero presets de servidor; zero segredos em estado persistido;
 * - Zero listagem de bancos ou tabelas de outros sistemas no servidor destino;
 * - `podeAtivarServidor`: ativa o botão "Ativar banco" SOMENTE quando `Testar conexão`,
 *   `Copiar banco` ou `Criar banco limpo` concluiu com sucesso para os MESMOS parâmetros atuais do formulário.
 */
import {
  AtivarBancoRespostaSchema,
  calcularHashParametrosDestino,
  CODIGOS_BANCO_DADOS,
  CopiarBancoRespostaSchema,
  DestinoBancoSchema,
  PrepararBancoRespostaSchema,
  ProgressoOperacaoBancoSchema,
  ReverterBancoRespostaSchema,
  StatusBancoRespostaSchema,
  TestarBancoRespostaSchema,
  type AtivarBancoResposta,
  type CopiarBancoResposta,
  type DestinoBanco,
  type PapelBancoStatus,
  type PrepararBancoResposta,
  type ProgressoOperacaoBanco,
  type ReverterBancoResposta,
  type StatusBancoResposta,
  type TestarBancoResposta,
} from '@macuxi/platform-sdk';

import { noPortal } from './portal';
import { chamarPortal, TIMEOUTS_BANCO_PORTAL_MS } from './portal-api';
import { ROTAS_PORTAL } from './portal-rotas';

/** Caminhos oficiais da tela no portal `/config` (ADR 0091). */
export const CAMINHO_BANCO_DADOS = noPortal('/banco');
export const CAMINHO_BANCO_DADOS_ALIAS = noPortal('/banco-dados');

/** Intervalo de acompanhamento da cópia assíncrona em andamento (3 s, só enquanto `status === 'em_andamento'`). */
export const INTERVALO_OPERACAO_BANCO_MS = 3_000;

/** Modo selecionado no popup único `Alterar servidor PostgreSQL`. */
export type ModoCopiaBanco = 'completo' | 'limpo';

export const OPCOES_MODO_COPIA: ReadonlyArray<{ valor: ModoCopiaBanco; rotulo: string }> = [
  { valor: 'completo', rotulo: 'Copiar banco completo (dados, estrutura e papéis)' },
  { valor: 'limpo', rotulo: 'Criar banco limpo (apenas estrutura e Superadmin)' },
];

export const TEXTOS_BANCO_DADOS = {
  titulo: 'Banco de Dados',
  carregando: 'Carregando monitoramento do banco de dados…',
  semAcesso: 'Apenas o perfil Master da plataforma pode acessar o gerenciamento de banco de dados.',
  tituloPopupAlterar: 'Alterar servidor PostgreSQL',
  tituloServidorAtual: 'Servidor atual',
  tituloNovoServidor: 'Novo servidor PostgreSQL',
  tituloAndamentoCopia: 'Andamento da cópia',
  tituloMaioresTabelas: 'Maiores tabelas / schemas',
  tituloPapeis: 'Papéis do PostgreSQL',
  tituloConferencia: 'Conferência pós-cópia (Origem × Destino)',
  statusNovoServidorInicial: 'Preencha os dados e clique em Testar conexão',
  btnAlterar: 'Alterar servidor',
  btnAtualizar: 'Atualizar',
  btnTestar: 'Testar conexão',
  btnCopiar: 'Copiar banco',
  btnCriarLimpo: 'Criar banco limpo',
  btnAtivar: 'Ativar banco',
  btnReverter: 'Reverter',
  btnCancelar: 'Cancelar',
} as const;

export interface FormularioServidorBanco {
  host: string;
  porta: string;
  banco: string;
  volume_gib: string;
  admin_usuario: string;
  admin_senha: string;
  ca_pem: string;
}

export const FORMULARIO_SERVIDOR_INICIAL: FormularioServidorBanco = {
  host: '',
  porta: '5432',
  banco: 'macuxi',
  volume_gib: '20',
  admin_usuario: '',
  admin_senha: '',
  ca_pem: '',
};

const FORMATO_INTEIRO = new Intl.NumberFormat('pt-BR');
const FORMATO_DECIMAL = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** Formata bytes em KB/MB/GB/TB no padrão pt-BR (`8,9 GB`, `720 MB`). */
export function formatarBytesBanco(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < unidades.length - 1) {
    v /= 1024;
    i += 1;
  }
  return i <= 1 ? `${FORMATO_INTEIRO.format(Math.round(v))} ${unidades[i]}` : `${FORMATO_DECIMAL.format(v)} ${unidades[i]}`;
}

/** Formata inteiros em pt-BR (`3.120.840`). */
export function formatarInteiroPtBr(n: number): string {
  return FORMATO_INTEIRO.format(Math.max(0, Math.round(n)));
}

/**
 * Remove sufixos poluídos de pacote SO da string `versao_pg`
 * (ex.: `"16.14 (Ubuntu 16.14-1.pgdg22.04+1)"` → `"16.14"`, `"PostgreSQL 16.4 on ..."` → `"16.4"`).
 */
export function formatarVersaoPgCurta(versaoPg: string | null | undefined): string {
  if (!versaoPg) return '—';
  const limpa = versaoPg.trim();
  if (!limpa) return '—';
  const match = /\b(\d+\.\d+(?:\.\d+)?)\b/.exec(limpa);
  if (match?.[1]) return match[1];
  return limpa.split(/[\s(]/)[0] || '—';
}

/** Remove extensão `.sql` do identificador da última migração para exibição limpa. */
export function formatarIdentificadorMigracao(migracao: string | null | undefined): string {
  if (!migracao) return '—';
  const limpa = migracao.trim().replace(/\.sql$/i, '');
  return limpa || '—';
}

/** Extrai tamanhos de pool (app/worker) de forma type-safe com fallback oficial do Macuxi FDV (API 10 · worker 2). */
export function extrairPoolsConexao(dados: StatusBancoResposta): { poolApp: number; poolWorker: number } {
  const bruto = dados as StatusBancoResposta & {
    pool_app?: unknown;
    pool_worker?: unknown;
    recursos?: StatusBancoResposta['recursos'] & { pool_app?: unknown; pool_worker?: unknown };
  };
  const appBruto = bruto.pool_app ?? bruto.recursos?.pool_app;
  const workerBruto = bruto.pool_worker ?? bruto.recursos?.pool_worker;
  const poolApp = typeof appBruto === 'number' && Number.isFinite(appBruto) && appBruto > 0 ? Math.round(appBruto) : 10;
  const poolWorker = typeof workerBruto === 'number' && Number.isFinite(workerBruto) && workerBruto > 0 ? Math.round(workerBruto) : 2;
  return { poolApp, poolWorker };
}

/** Extrai `admin_usuario` opcional de `status.servidor` de forma type-safe, sem vazar credenciais. */
export function extrairAdminUsuarioAtual(servidor: StatusBancoResposta['servidor']): string {
  const bruto = servidor as StatusBancoResposta['servidor'] & { admin_usuario?: unknown };
  if (typeof bruto.admin_usuario === 'string' && bruto.admin_usuario.trim().length > 0) {
    return bruto.admin_usuario.trim();
  }
  return 'Configurado na VM';
}

/** Descreve o estado de TLS/CA do servidor atual no campo somente leitura do Bloco 1. */
export function descricaoCertificadoAtual(
  tlsModo: StatusBancoResposta['servidor']['tls_modo'],
  tlsAtivo = true,
): string {
  if (!tlsAtivo) return 'TLS inativo';
  return tlsModo === 'verify-full' ? 'Certificado CA configurado (verify-full)' : 'TLS ativo (padrão do servidor)';
}

/** Formata carimbo ISO UTC no fuso oficial de Manaus (`dd/MM/yyyy às HH:mm`). */
export function formatarDataManausBanco(isoUtc: string | null | undefined): string {
  if (!isoUtc) return '—';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '—';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')}/${p('year')} às ${p('hour')}:${p('minute')}`;
}

/** Formata data curta em Manaus (`05/12 às 02:15`) para o subtítulo do KPI de backup. */
export function formatarDataCurtaManausBanco(isoUtc: string | null | undefined): string {
  if (!isoUtc) return 'Sem registro';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return 'Sem registro';
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Manaus',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? '';
  return `${p('day')}/${p('month')} às ${p('hour')}:${p('minute')}`;
}

/** Converte o estado do formulário em payload `DestinoBanco` validado pelo Zod do SDK. */
export function montarDestinoDoFormulario(
  form: FormularioServidorBanco,
): { ok: true; destino: DestinoBanco; hash: string } | { ok: false; erro: string } {
  const bruto = {
    host: form.host.trim(),
    porta: Number(form.porta),
    banco: form.banco.trim(),
    volume_gib: Number(form.volume_gib),
    admin_usuario: form.admin_usuario.trim(),
    admin_senha: form.admin_senha,
    ...(form.ca_pem.trim() ? { ca_pem: form.ca_pem.trim() } : {}),
  };
  const r = DestinoBancoSchema.safeParse(bruto);
  if (!r.success) {
    return { ok: false, erro: r.error.issues[0]?.message ?? 'Preencha corretamente os dados do servidor destino.' };
  }
  return { ok: true, destino: r.data, hash: calcularHashParametrosDestino(r.data) };
}

/** Calcula o hash dos campos de destino (mesmo com senha vazia) para invalidar pré-validação ao editar campos. */
export function hashCamposDestino(form: FormularioServidorBanco): string {
  const porta = Number.parseInt(form.porta, 10);
  const volume = Number.parseInt(form.volume_gib, 10);
  return calcularHashParametrosDestino({
    host: form.host.trim(),
    porta: Number.isFinite(porta) ? porta : 5432,
    banco: form.banco.trim(),
    volume_gib: Number.isFinite(volume) ? volume : 20,
    admin_usuario: form.admin_usuario.trim(),
    ca_pem: form.ca_pem.trim() || null,
  });
}

/**
 * Trava de interface (RN-BD-09): "Ativar banco" só habilita após `Testar conexão`, `Copiar banco`
 * ou `Criar banco limpo` concluído com sucesso para o MESMO hash de parâmetros.
 */
export function podeAtivarServidor(estado: {
  hashAtual: string;
  hashValidado: string | null;
  operacaoId: string | null;
  copiaEmAndamento: boolean;
  copiaFalhou: boolean;
}): boolean {
  if (!estado.operacaoId || !estado.hashValidado) return false;
  if (estado.hashAtual !== estado.hashValidado) return false;
  if (estado.copiaEmAndamento || estado.copiaFalhou) return false;
  return true;
}

/** Descrição legível dos privilégios de cada papel oficial do Macuxi FDV (RF-BD-04 / PNG 05). */
export function descricaoPrivilegiosPapel(papel: PapelBancoStatus): string {
  if (!papel.ativo) return 'Ausente';
  if (papel.motivo_desvio) return papel.motivo_desvio;
  if (papel.nome === 'macuxi_portal') return 'Exclusivo plataforma.sa_*';
  if (papel.nome === 'macuxi_manutencao') return 'Herdado pelo admin (B1)';
  return 'Padrão (sem superuser / bypassrls)';
}

/** Descrição da coluna RLS para cada papel oficial do Macuxi FDV (RF-BD-04 / PNG 05). */
export function descricaoRlsPapel(papel: PapelBancoStatus, tabelasProtegidas: number, violacoes: number): string {
  if (!papel.ativo) return '—';
  if (papel.nome === 'macuxi_portal') {
    return papel.grants_tabela === 0 ? 'Sem grant em tabelas' : `${papel.grants_tabela} grant(s) em tabela`;
  }
  if (papel.nome === 'macuxi_manutencao') return 'Manutenção controlada';
  return violacoes === 0
    ? `${formatarInteiroPtBr(tabelasProtegidas)} tabelas · 0 violações`
    : `${formatarInteiroPtBr(tabelasProtegidas)} tabelas · ${violacoes} violação(ões)`;
}

/** Confere se a versão do pgvector atende `>= 0.8` (RN-BD-07). */
export function vectorConforme(versao: string | null): boolean {
  if (!versao) return false;
  const m = /^(\d+)\.(\d+)/.exec(versao.trim());
  if (!m) return false;
  return Number(m[1]) > 0 || Number(m[2]) >= 8;
}

/** Duração legível entre dois carimbos UTC (`2m 18s` / `45s`). */
export function formatarDuracaoOperacao(inicioIso: string, fimIso: string | null): string | null {
  if (!fimIso) return null;
  const ms = new Date(fimIso).getTime() - new Date(inicioIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const seg = Math.max(1, Math.round(ms / 1000));
  const min = Math.floor(seg / 60);
  const resto = seg % 60;
  return min > 0 ? `${min}m ${resto}s` : `${seg}s`;
}

/** Indica se um erro retornado pelo dbctl/API exige confirmação explícita de sobrescrita. */
export function erroExigeSobrescritaBanco(codigo?: string | null, mensagem?: string | null): boolean {
  if (codigo === CODIGOS_BANCO_DADOS.sobrescritaNaoConfirmada) return true;
  if (!mensagem) return false;
  return /sobrescrita|sobrescrever|j[áa]\s+(?:possui|cont[ée]m)\s+tabelas/i.test(mensagem);
}

/**
 * Monta o estado visual das 4 etapas do Bloco 3 (`Andamento da cópia`) ao concluir `Criar banco limpo`
 * (`POST /v1/plataforma/banco/preparar` com `modo_preparo: 'superadmin'`).
 */
export function montarProgressoBancoLimpoConcluido(
  operacaoId: string,
  resp: PrepararBancoResposta,
  iniciadoEmIso: string,
  concluidoEmIso: string,
): ProgressoOperacaoBanco {
  const migracao = formatarIdentificadorMigracao(resp.resumo.ultima_migracao);
  const detalheConferencia = `Migração ${migracao} · RLS ${resp.resumo.rls_violacoes === 0 ? 'ok' : `${resp.resumo.rls_violacoes} violações`}`;
  return {
    operacao_id: operacaoId,
    tipo: 'preparar',
    status: 'concluida',
    etapa_atual: 4,
    progresso_pct: 100,
    etapas: [
      {
        numero: 1,
        codigo: 'validar_destino',
        titulo: 'Validar destino',
        status: 'concluida',
        iniciada_em_utc: iniciadoEmIso,
        concluida_em_utc: concluidoEmIso,
        detalhe: 'Destino validado com TLS',
      },
      {
        numero: 2,
        codigo: 'pausar_worker',
        titulo: 'Pausar escrita',
        status: 'concluida',
        iniciada_em_utc: iniciadoEmIso,
        concluida_em_utc: concluidoEmIso,
        detalhe: 'Banco limpo sem pausa da origem',
      },
      {
        numero: 3,
        codigo: 'preparar_e_copiar',
        titulo: 'Papéis e cópia',
        status: 'concluida',
        iniciada_em_utc: iniciadoEmIso,
        concluida_em_utc: concluidoEmIso,
        detalhe: `Estrutura e Superadmin · vector ${resp.resumo.vector_versao ?? 'ok'}`,
      },
      {
        numero: 4,
        codigo: 'conferencia_pos_copia',
        titulo: 'Conferência pós-cópia',
        status: 'concluida',
        iniciada_em_utc: iniciadoEmIso,
        concluida_em_utc: concluidoEmIso,
        detalhe: detalheConferencia,
      },
    ],
    conferencia_pos_copia: null,
    pronto_para_ativar: true,
    worker_retomado: true,
    erro_codigo: null,
    erro_mensagem: null,
    iniciada_em_utc: iniciadoEmIso,
    atualizada_em_utc: concluidoEmIso,
    concluida_em_utc: concluidoEmIso,
  };
}

// ---------- Chamadas HTTP tipadas ----------

export function lerStatusBanco(uso = true): Promise<StatusBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoStatus, { schema: StatusBancoRespostaSchema, uso });
}

export function testarConexaoBanco(destino: DestinoBanco): Promise<TestarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoTestar, {
    metodo: 'POST',
    corpo: { destino, modo_preparo: 'completo' },
    schema: TestarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.testar,
  });
}

export function prepararNovoBanco(entrada: {
  operacao_id: string;
  destino: DestinoBanco;
  modo_preparo: 'superadmin' | 'completo';
  confirmar_sobrescrita?: boolean;
  senha_superadmin?: string;
  codigo_totp?: string | null;
}): Promise<PrepararBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoPreparar, {
    metodo: 'POST',
    corpo: entrada,
    schema: PrepararBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.preparar,
  });
}

export function iniciarCopiaBanco(entrada: {
  operacao_id?: string;
  destino: DestinoBanco;
  banco_origem?: string;
  confirmar_sobrescrita?: boolean;
  senha_superadmin: string;
  codigo_totp?: string | null;
}): Promise<CopiarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoCopiar, {
    metodo: 'POST',
    corpo: entrada,
    schema: CopiarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.copiar,
  });
}

export function lerProgressoOperacaoBanco(operacaoId: string): Promise<ProgressoOperacaoBanco> {
  return chamarPortal(ROTAS_PORTAL.bancoOperacao(operacaoId), {
    schema: ProgressoOperacaoBancoSchema,
    uso: false,
  });
}

export function ativarNovoBanco(entrada: {
  operacao_id: string;
  destino: DestinoBanco;
  senha_superadmin: string;
  codigo_totp?: string | null;
}): Promise<AtivarBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoAtivar, {
    metodo: 'POST',
    corpo: entrada,
    schema: AtivarBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.ativar,
  });
}

export function reverterParaBancoAnterior(entrada: {
  senha_superadmin: string;
  codigo_totp?: string | null;
  motivo?: string;
}): Promise<ReverterBancoResposta> {
  return chamarPortal(ROTAS_PORTAL.bancoReverter, {
    metodo: 'POST',
    corpo: entrada,
    schema: ReverterBancoRespostaSchema,
    timeoutMs: TIMEOUTS_BANCO_PORTAL_MS.reverter,
  });
}

/**
 * Executa a ação de cópia/preparo a partir do popup único `Alterar servidor PostgreSQL`:
 * - Modo `'limpo'`: chama `preparar` com `modo_preparo: 'superadmin'` (testando o destino antes se o hash divergir)
 *   para liberar `Ativar banco` exclusivamente sobre `destino.banco`;
 * - Modo `'completo'`: chama `iniciarCopiaBanco` (`copiar`) a partir do banco atual (`bancoOrigem`)
 *   exclusivamente para `destino.banco`.
 */
export async function executarCopiaOuBancoLimpo(entrada: {
  modo: ModoCopiaBanco;
  bancoOrigem: string;
  destino: DestinoBanco;
  hashDestino: string;
  operacaoIdAtual: string | null;
  hashValidadoAtual: string | null;
  confirmarSobrescrita: boolean;
  senhaSuperadmin: string;
  codigoTotp: string | null;
  testar?: typeof testarConexaoBanco;
  preparar?: typeof prepararNovoBanco;
  copiar?: typeof iniciarCopiaBanco;
}): Promise<
  | {
      modo: 'limpo';
      operacaoId: string;
      hashValidado: string;
      testeAtualizado: TestarBancoResposta | null;
      resp: PrepararBancoResposta;
    }
  | {
      modo: 'copia';
      operacaoId: string;
      hashValidado: string;
      resp: CopiarBancoResposta;
    }
> {
  const testar = entrada.testar ?? testarConexaoBanco;
  const preparar = entrada.preparar ?? prepararNovoBanco;
  const copiar = entrada.copiar ?? iniciarCopiaBanco;

  if (entrada.modo === 'limpo') {
    let opIdPreparo = entrada.operacaoIdAtual;
    let testeAtualizado: TestarBancoResposta | null = null;
    if (!opIdPreparo || entrada.hashValidadoAtual !== entrada.hashDestino) {
      testeAtualizado = await testar(entrada.destino);
      opIdPreparo = testeAtualizado.operacao_id;
    }
    const resp = await preparar({
      operacao_id: opIdPreparo,
      destino: entrada.destino,
      modo_preparo: 'superadmin',
      confirmar_sobrescrita: entrada.confirmarSobrescrita,
      senha_superadmin: entrada.senhaSuperadmin,
      ...(entrada.codigoTotp ? { codigo_totp: entrada.codigoTotp } : {}),
    });
    return {
      modo: 'limpo',
      operacaoId: opIdPreparo,
      hashValidado: entrada.hashDestino,
      testeAtualizado,
      resp,
    };
  }

  const usarOpAtual = Boolean(entrada.operacaoIdAtual && entrada.hashValidadoAtual === entrada.hashDestino);
  const resp = await copiar({
    ...(usarOpAtual && entrada.operacaoIdAtual ? { operacao_id: entrada.operacaoIdAtual } : {}),
    destino: entrada.destino,
    ...(entrada.bancoOrigem ? { banco_origem: entrada.bancoOrigem } : {}),
    confirmar_sobrescrita: entrada.confirmarSobrescrita,
    senha_superadmin: entrada.senhaSuperadmin,
    ...(entrada.codigoTotp ? { codigo_totp: entrada.codigoTotp } : {}),
  });
  return {
    modo: 'copia',
    operacaoId: resp.operacao_id,
    hashValidado: entrada.hashDestino,
    resp,
  };
}
