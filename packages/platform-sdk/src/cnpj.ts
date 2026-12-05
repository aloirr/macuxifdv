/**
 * Consulta de CNPJ na base pública da Receita Federal (ADR 0048; pedido do dono do produto, R-20261114-132600-alexandre):
 * no passo Empresa do portal `config.`, o CNPJ digitado preenche razão social, endereço, situação e CNAE.
 *   POST /v1/plataforma/cnpj  { cnpj }  (super-admin ou admin do cliente)
 * POST, e não GET com o CNPJ na URL, para o número não cair no log de acesso. Fonte grátis: BrasilAPI; reserva: CNPJá
 * (API aberta). Sem sócios/QSA (dado pessoal): a resposta é `.strict()` e só traz o que o cadastro da empresa usa.
 */
import { cnpjValido, somenteDigitos } from '@macuxi/comum/documento';
import { UFS_BRASIL } from '@macuxi/comum/endereco';
import { z } from 'zod';
import { PorteEmpresaSchema, RegimeTributarioSchema } from './porte';

export const ROTA_PORTAL_CNPJ = '/v1/plataforma/cnpj';

/** Erros da consulta (corpo `ErroApi`). */
export const CODIGOS_CNPJ = {
  /** 400: dígitos errados; a fonte nem é chamada. */
  invalido: 'CNPJ_INVALIDO',
  /** 404: a Receita não tem esse CNPJ (nas duas fontes). */
  naoEncontrado: 'CNPJ_NAO_ENCONTRADO',
  /** 503: as duas fontes fora (prazo, 5xx, 429, rede ou resposta fora do formato). */
  fonteFora: 'CNPJ_FONTE_FORA',
  /** 429 com `Retry-After`: consultas demais da mesma sessão do portal. */
  limite: 'CNPJ_LIMITE',
  /** 422 no `POST /v1/plataforma/empresas`: situação na Receita diferente de ATIVA (R-20261114-144000, item 3). */
  inativo: 'CNPJ_INATIVO',
} as const;
export type CodigoCnpj = (typeof CODIGOS_CNPJ)[keyof typeof CODIGOS_CNPJ];

/** Consultas por sessão do portal por minuto. */
export const CONSULTAS_CNPJ_POR_MINUTO = 20;

export const SITUACOES_CADASTRAIS = ['ativa', 'suspensa', 'inapta', 'baixada', 'nula'] as const;
export type SituacaoCadastral = (typeof SITUACOES_CADASTRAIS)[number];

/**
 * "CNPJ inválido não se cria empresa" (dono do produto, R-20261114-144000, item 3): o passo Empresa só cria com o CNPJ
 * ATIVO na Receita. Dígito errado, não encontrado, situação baixada/suspensa/inapta/nula ou a Receita fora = não cria.
 */
export function situacaoCriaEmpresa(s: SituacaoCadastral): boolean {
  return s === 'ativa';
}

export const FONTES_CNPJ = ['brasilapi', 'cnpja'] as const;
export type FonteCnpjNome = (typeof FONTES_CNPJ)[number];

/** Com ou sem máscara; sai só com os 14 dígitos. */
export const ConsultaCnpjPedidoSchema = z
  .object({
    cnpj: z
      .string()
      .max(30)
      .transform((v) => somenteDigitos(v))
      .refine(cnpjValido, 'CNPJ inválido: confira os dígitos.'),
  })
  .strict();
export type ConsultaCnpjPedido = z.output<typeof ConsultaCnpjPedidoSchema>;

/**
 * Campos do endereço que a Receita não trouxe e vieram da pesquisa do CEP da própria Receita (MEI e CNPJ recente costumam
 * vir só com o CEP; ADR 0075, item 5). Número e complemento nunca vêm do CEP.
 */
export const CAMPOS_PELO_CEP = ['logradouro', 'bairro', 'municipio', 'uf'] as const;
export type CampoPeloCep = (typeof CAMPOS_PELO_CEP)[number];

const Texto = z.string().min(1).max(500);
const TextoOuNulo = Texto.nullable();

export const ConsultaCnpjRespostaSchema = z
  .object({
    cnpj: z.string().regex(/^\d{14}$/),
    razao_social: Texto,
    nome_fantasia: TextoOuNulo,
    endereco: z
      .object({ logradouro: TextoOuNulo, numero: TextoOuNulo, complemento: TextoOuNulo, bairro: TextoOuNulo })
      .strict(),
    municipio: TextoOuNulo,
    /** Nula só para sede no exterior (ou UF fora da lista). */
    uf: z.enum(UFS_BRASIL).nullable(),
    cep: z.string().regex(/^\d{8}$/).nullable(),
    situacao_cadastral: z.enum(SITUACOES_CADASTRAIS),
    cnae_principal: z.object({ codigo: z.string().regex(/^\d{7}$/), descricao: Texto }).strict().nullable(),
    /** O primeiro telefone, só dígitos com DDD (10 ou 11). */
    telefone: z.string().regex(/^\d{10,11}$/).nullable(),
    email: z.string().max(254).email().nullable(),
    fonte: z.enum(FONTES_CNPJ),
    /** Os campos completados pelo CEP; ausente ou vazio = tudo veio da Receita. Opcional: cliente antigo ignora. */
    pelo_cep: z
      .array(z.enum(CAMPOS_PELO_CEP))
      .refine((l) => new Set(l).size === l.length, 'campo repetido')
      .optional(),
    /** Porte da empresa vindo da Receita (MEI, ME, EPP, DEMAIS); ausente ou nulo quando a fonte não informa. */
    porte: PorteEmpresaSchema.nullable().optional(),
    /** Regime tributário inferido pela Receita (mei, simples, normal). */
    regime_tributario: RegimeTributarioSchema.nullable().optional(),
    /** Código IBGE do município (7 dígitos). */
    municipio_ibge: z.string().regex(/^\d{7}$/).nullable().optional(),
    /** Atividades secundárias (CNAE 7 dígitos + descrição). */
    cnae_secundarios: z
      .array(z.object({ codigo: z.string().regex(/^\d{7}$/), descricao: Texto }).strict())
      .optional(),
    /** Data da situação cadastral (AAAA-MM-DD). */
    situacao_cadastral_data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    /** Data de abertura (AAAA-MM-DD). */
    data_abertura: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    /** Natureza jurídica (ex.: Empresário (Individual)). */
    natureza_juridica: TextoOuNulo.optional(),
  })
  .strict();
export type ConsultaCnpjResposta = z.output<typeof ConsultaCnpjRespostaSchema>;
