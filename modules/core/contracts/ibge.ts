/**
 * Contratos IBGE (UF → Município → Bairro) e os 3 endereços oficiais do cliente
 * (`principal`, `cobranca`, `entrega`) — Frente B, paridade 1:1 FDV = Macuxi ERP.
 */
import { z } from 'zod';

export const CodigoUfIbgeSchema = z.string().trim().regex(/^[0-9]{2}$/, 'Código UF IBGE deve ter 2 dígitos.');
export const CodigoMunicipioIbgeSchema = z.string().trim().regex(/^[0-9]{7}$/, 'Código Município IBGE deve ter 7 dígitos.');
export const UfSiglaSchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'UF deve ter 2 letras.');

export const UfIbgeSchema = z.object({
  codigo: CodigoUfIbgeSchema,
  sigla: UfSiglaSchema,
  nome: z.string().min(1),
});
export type UfIbge = z.infer<typeof UfIbgeSchema>;

export const ListaUfsIbgeSchema = z.object({
  itens: z.array(UfIbgeSchema),
});
export type ListaUfsIbge = z.infer<typeof ListaUfsIbgeSchema>;

export const MunicipioIbgeSchema = z.object({
  codigo: CodigoMunicipioIbgeSchema,
  codigo_uf: CodigoUfIbgeSchema,
  uf: UfSiglaSchema,
  nome: z.string().min(1),
  /** True quando há malha oficial de bairros no IBGE; false libera digitação livre de bairro. */
  tem_malha_bairros: z.boolean(),
});
export type MunicipioIbge = z.infer<typeof MunicipioIbgeSchema>;

export const ListaMunicipiosIbgeSchema = z.object({
  uf: UfSiglaSchema,
  codigo_uf: CodigoUfIbgeSchema,
  itens: z.array(MunicipioIbgeSchema),
});
export type ListaMunicipiosIbge = z.infer<typeof ListaMunicipiosIbgeSchema>;

export const BairroIbgeSchema = z.object({
  codigo: z.string().trim().regex(/^[0-9]{10}$/),
  codigo_municipio: CodigoMunicipioIbgeSchema,
  nome: z.string().min(1),
});
export type BairroIbge = z.infer<typeof BairroIbgeSchema>;

export const ListaBairrosIbgeSchema = z.object({
  codigo_municipio: CodigoMunicipioIbgeSchema,
  tem_malha_bairros: z.boolean(),
  itens: z.array(BairroIbgeSchema),
});
export type ListaBairrosIbge = z.infer<typeof ListaBairrosIbgeSchema>;

export const IbgeUfParamSchema = z.object({
  uf: z.string().trim().min(2).max(2),
});

export const IbgeMunicipioParamSchema = z.object({
  codigo: CodigoMunicipioIbgeSchema,
});

const TextoOpcEndereco = z.string().trim().max(200).nullish();

/**
 * Endereço completo de cliente com códigos IBGE (`principal`, `cobranca`, `entrega`).
 * Aceita `municipio` ou `cidade` (alias) para paridade 1:1 entre BKO, App, Hub e Macuxi ERP.
 */
export const EnderecoClienteIbgeSchema = z.object({
  codigo_uf: z.string().trim().regex(/^[0-9]{2}$/, 'Código UF IBGE inválido.').nullish(),
  uf: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'UF deve ter 2 letras.').nullish(),
  codigo_municipio: z.string().trim().regex(/^[0-9]{7}$/, 'Código Município IBGE inválido.').nullish(),
  municipio: TextoOpcEndereco,
  cidade: TextoOpcEndereco,
  bairro: TextoOpcEndereco,
  cep: z.string().trim().max(12).nullish(),
  logradouro: TextoOpcEndereco,
  numero: z.string().trim().max(30).nullish(),
  complemento: z.string().trim().max(120).nullish(),
  mesmo_que_principal: z.boolean().optional(),
});
export type EnderecoClienteIbge = z.infer<typeof EnderecoClienteIbgeSchema>;
