/**
 * Contratos do Conector on-premise com o Hub (T-0023): sinal de vida, política de versão e credencial por Conector.
 *
 * - Uma chave de API por Conector (`Authorization: Bearer <chave>`) + identificador do Conector (`X-Macuxi-Conector-Id`),
 *   escopo só `/integracao/v1`, rotacionável sem reinstalar.
 * - O Conector informa a própria versão em todo lote, sinal e chamada (`X-Macuxi-Conector-Versao`). O Hub responde ao sinal
 *   (`POST /integracao/v1/sinal`, a cada minuto) com a política de versão: mínima (abaixo dela o Conector PARA de enviar) e
 *   recomendada (abaixo dela só avisa "desatualizado"). Atualização automática fica para a v2.
 * - Tudo aqui é adição de campos/rota opcionais: compatível com `v1` (RN-INT-09).
 */
import { z } from 'zod';
import { ESCOPO_LEGADO_CONECTOR, EscopoCredencialFdvSchema } from '@macuxi/platform-sdk';
import { DataHoraUtc, Uuid } from './base';

/** Cabeçalhos que o Conector envia em toda chamada ao Hub. */
export const CABECALHO_CONECTOR_ID = 'X-Macuxi-Conector-Id';
export const CABECALHO_CONECTOR_VERSAO = 'X-Macuxi-Conector-Versao';

/** Semver estrito `MAIOR.MENOR.PATCH` (pré-lançamento opcional: `1.2.0-rc.1`). Metadado de build (`+x`) não é aceito. */
export const REGEX_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
export const VersaoSemver = z.string().regex(REGEX_SEMVER, 'versão deve seguir o formato MAIOR.MENOR.PATCH (ex.: 1.1.0)');
export type VersaoSemver = z.infer<typeof VersaoSemver>;

/** Onde baixar o pacote e como conferi-lo (SHA-256 e assinatura); o Conector só informa, não baixa (v2). */
export const PacoteConector = z.object({
  versao: VersaoSemver,
  url: z.string().url().nullish(),
  /** SHA-256 do arquivo do pacote, 64 hexadecimais minúsculos. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'sha256 deve ter 64 hexadecimais minúsculos'),
  /** Assinatura destacada do pacote (base64) e o id da chave pública que a verifica. */
  assinatura: z.string().min(1).nullish(),
  chave_publica_id: z.string().min(1).max(100).nullish(),
});
export type PacoteConector = z.infer<typeof PacoteConector>;

/**
 * Política de versão do Conector, por tenant (o Hub decide). Invariante: `versao_minima <= versao_recomendada`
 * (a função pura de comparação fica no próprio Conector, em `src/versao.ts`).
 */
export const PoliticaVersaoConector = z.object({
  /** Abaixo dela o Conector para de enviar dados ao Hub e mostra o motivo no `status` e no log. */
  versao_minima: VersaoSemver,
  /** Abaixo dela o Conector segue funcionando e apenas avisa que está desatualizado. */
  versao_recomendada: VersaoSemver,
  /** Texto curto para o operador do cliente (ex.: motivo da mínima ou onde obter o pacote). */
  mensagem: z.string().max(300).nullish(),
  pacote: PacoteConector.nullish(),
});
export type PoliticaVersaoConector = z.infer<typeof PoliticaVersaoConector>;

/**
 * Resultado da última atualização automática do Conector (T-0116, T-0100 item 3; aprovado pelo engenheiro-software em R-20261109-003706). Resumo SEM dado pessoal
 * (só códigos, versões e texto curto); chega no sinal de vida (`SinalConector.atualizacao`, campo aditivo opcional, v1) e fica em
 * `sinal_resumo.atualizacao`. Conector antigo ou sem atualização automática ligada = ausente.
 */
export const AtualizacaoConector = z.object({
  resultado: z.enum(['atualizado', 'mantido', 'revertido']),
  /** Motivo em código (`sha256_diferente`, `sem_saude`…); ausente em `atualizado`. */
  codigo: z.string().max(40).nullish(),
  /** `atualizado`: de → para. `mantido`: a versão em uso (`versao_de`) e a oferecida (`versao_para`). `revertido`: a que voltou e a que falhou. */
  versao_de: z.string().max(40).nullish(),
  versao_para: z.string().max(40).nullish(),
  em: DataHoraUtc,
  mensagem: z.string().min(1).max(300),
});
export type AtualizacaoConector = z.infer<typeof AtualizacaoConector>;

/** Corpo do `POST /integracao/v1/sinal` (sem dado pessoal). */
export const SinalConector = z.object({
  conector_id: z.string().min(1).max(100),
  versao_conector: VersaoSemver,
  versao_contrato: z.string().min(1),
  em: DataHoraUtc,
  fila: z.array(
    z.object({
      estado: z.string(),
      lotes: z.number().int().nonnegative(),
      linhas: z.number().int().nonnegative(),
      maisAntigo: DataHoraUtc.nullable(),
    }),
  ),
  entidades: z.array(
    z.object({
      entidade: z.string(),
      fase: z.string(),
      ultimo_sucesso: DataHoraUtc.nullable(),
      bloqueada: z.boolean(),
      lotes_na_fila: z.number().int().nonnegative(),
    }),
  ),
  /** O Conector parou de enviar por estar abaixo da versão mínima (o Hub destaca no monitor). */
  parado_por_versao: z.boolean().nullish(),
  /** Aditivo (v1): último resultado da atualização automática; o Hub guarda em `sinal_resumo.atualizacao`. Sem o campo = sem informação. */
  atualizacao: AtualizacaoConector.nullish(),
});
export type SinalConector = z.infer<typeof SinalConector>;

/** Resposta (200) do sinal de vida: a política de versão vigente para este Conector. */
export const RespostaSinal = z.object({
  /** Ausente = sem política cadastrada (nenhuma restrição). */
  politica_versao: PoliticaVersaoConector.nullish(),
  /** Cadastro do Conector no Hub, para conferência (campo informativo). */
  conector_id: z.string().min(1).max(100).nullish(),
  recebido_em: DataHoraUtc.nullish(),
});
export type RespostaSinal = z.infer<typeof RespostaSinal>;

export type EscopoCredencialFdv = z.infer<typeof EscopoCredencialFdvSchema>;

/** Nome amigável da credencial em `integracao.credencial.nome` (`1..120` chars, alinhado à migração 0123). */
export const NomeCredencialFdv = z
  .string()
  .trim()
  .min(1, 'informe o nome da credencial')
  .max(120, 'nome da credencial aceita até 120 caracteres');
export type NomeCredencialFdv = z.infer<typeof NomeCredencialFdv>;

/** Lista de escopos granulares `<recurso>:<acao>` (ou legado `integracao.v1`), sem repetição (RN-INT-26). */
export const ListaEscoposCredencialFdv = z
  .array(EscopoCredencialFdvSchema)
  .min(1, 'escolha ao menos um escopo para a credencial')
  .refine((l) => new Set(l).size === l.length, 'escopo repetido na lista da credencial');
export type ListaEscoposCredencialFdv = z.infer<typeof ListaEscoposCredencialFdv>;

/**
 * Cadastro/rotação de chave por Conector (lado do Hub, BKO). A chave em claro só aparece na criação/rotação, nunca mais.
 * Escopo legado `integracao.v1` mantido em 100% de compatibilidade; credenciais da API REST podem portar `escopos[]` e `nome` (RN-INT-26/27).
 */
export const ESCOPO_CHAVE_CONECTOR = ESCOPO_LEGADO_CONECTOR;
export const ChaveConectorCriada = z.object({
  conector_id: z.string().min(1).max(100),
  tenant_id: Uuid,
  escopo: z.literal(ESCOPO_CHAVE_CONECTOR),
  /** RN-INT-26 (aditivo): escopos granulares `<recurso>:<acao>` ou legado `['integracao.v1']`. */
  escopos: ListaEscoposCredencialFdv.optional(),
  /** RN-INT-27 (aditivo): nome amigável opcional da credencial. */
  nome: NomeCredencialFdv.nullish(),
  /** Mostrada uma única vez. */
  chave: z.string().min(32),
  /** Prefixo não secreto para identificar a chave no BKO e nos logs do Hub. */
  prefixo: z.string().min(4).max(12),
  criada_em: DataHoraUtc,
  /** A chave anterior segue válida até aqui, para o Conector trocar sem interrupção (janela de rotação). */
  anterior_valida_ate: DataHoraUtc.nullish(),
});
export type ChaveConectorCriada = z.infer<typeof ChaveConectorCriada>;

/** RN-INT-11: Conector que recebe pedidos exige 1.2.1 ou mais novo (o 1.2.0 reenvia itens no fechamento sem nota nova). */
export const VERSAO_PISO_PEDIDOS = '1.2.1';

/** Política que vale quando a empresa não gravou nenhuma e o Conector recebe pedidos (RN-INT-11). A linha do tenant sempre manda. */
export const POLITICA_VERSAO_PADRAO_PEDIDOS = {
  versao_minima: VERSAO_PISO_PEDIDOS,
  versao_recomendada: VERSAO_PISO_PEDIDOS,
  mensagem: 'O Conector 1.2.0 ou anterior reenvia itens no fechamento sem nota nova.',
  pacote: null,
} as const satisfies PoliticaVersaoConector;
