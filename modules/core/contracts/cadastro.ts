/**
 * Cadastro mínimo do cliente (RN-CORE-16/17; T-0060, desenho docs/desenho/T-0060.md §2.1). Fonte única da lista de
 * campos: o domain (`domain/cadastro.ts`) reexporta daqui; a integração e o Vendedor leem pela consulta
 * `core.cadastro_resumo@1`/`core.cadastro_cliente@1`.
 */
import { z } from 'zod';

/** indIEDest da NF-e, conforme o cadastro fiscal do ERP. Ausente em versões antigas. */
export const IndicadorIeDest = z.enum(['1', '2', '9']);
export type IndicadorIeDest = z.infer<typeof IndicadorIeDest>;

export const CAMPOS_CADASTRO_CLIENTE = [
  'razao_social',
  'documento',
  'inscricao_estadual',
  'logradouro',
  'numero',
  'bairro',
  'cidade',
  'uf',
  'cep',
  // extras que o tenant pode exigir
  'nome_fantasia',
  'telefone',
  'email',
  'complemento',
  'geolocalizacao',
] as const;
export const CampoCadastroCliente = z.enum(CAMPOS_CADASTRO_CLIENTE);
export type CampoCadastroCliente = z.infer<typeof CampoCadastroCliente>;

/** Padrão do doc 03 (RN-CORE-16). `inscricao_estadual` só vale para CNPJ ("ISENTO" conta como preenchida). */
export const CAMPOS_CADASTRO_PADRAO: readonly CampoCadastroCliente[] = [
  'razao_social',
  'documento',
  'inscricao_estadual',
  'logradouro',
  'numero',
  'bairro',
  'cidade',
  'uf',
  'cep',
];

/** Sempre exigidos (RN-CORE-16 e RN-CORE-79): o tenant não pode tirá-los. No pré-cadastro: Razão social é obrigatória; o CPF/CNPJ pode ficar vazio (cadastro incompleto, RN-CORE-17) e, preenchido, precisa ser válido. */
export const CAMPOS_CADASTRO_FIXOS = ['razao_social', 'documento'] as const;

/**
 * plataforma.parametro (core, 'cliente.campos_obrigatorios'); sem os fixos o domain acrescenta. Lista única do cadastro e do
 * pré-cadastro desde a v1.0.30 (ADR 0069).
 */
export const PARAMETRO_CAMPOS_OBRIGATORIOS = 'cliente.campos_obrigatorios';
export const ParametroCamposObrigatorios = z.array(CampoCadastroCliente).min(1).max(CAMPOS_CADASTRO_CLIENTE.length);

/**
 * `GET|PUT /v1/core/parametros/campos-obrigatorios` (Parâmetros › Clientes, RN-CORE-16/79). O GET devolve a lista efetiva, já com
 * os fixos; o PUT aceita sem eles e o servidor acrescenta.
 */
export const ParametroCamposObrigatoriosClienteSchema = z
  .object({
    obrigatorios: z
      .array(CampoCadastroCliente)
      .max(CAMPOS_CADASTRO_CLIENTE.length)
      .refine((v) => new Set(v).size === v.length, 'Campo repetido na lista de obrigatórios.'),
  })
  .strict();
export type ParametroCamposObrigatoriosCliente = z.infer<typeof ParametroCamposObrigatoriosClienteSchema>;
