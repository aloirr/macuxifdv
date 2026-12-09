/**
 * Empresa › Dados cadastrais no BKO (T-0214, ADR 0081 §6; ADR 0075): `GET|PUT /v1/core/empresa/cadastro`, ação `acesso.portal`.
 * CNPJ imutável; logo e nome fantasia continuam só no portal do time Macuxi. Textos aparados; vazio vira nulo (as validações finais
 * são as da função do banco `plataforma.gravar_dados_da_empresa_atual`, 0117).
 */
import {
  GravarFichaCadastralEmpresaSchema,
  PorteEmpresaSchema,
  RegimeTributarioSchema,
} from '@macuxi/platform-sdk';
import { z } from 'zod';

export const EmpresaCadastroSchema = z
  .object({
    tenant_id: z.string().uuid(),
    cnpj: z.string().nullable(),
    razao_social: z.string(),
    nome_fantasia: z.string().nullable(),
    slug_subdominio: z.string().nullable().optional(),
    logradouro: z.string().nullable(),
    numero: z.string().nullable(),
    complemento: z.string().nullable(),
    bairro: z.string().nullable(),
    municipio: z.string().nullable(),
    municipio_ibge: z.string().nullable().optional(),
    uf: z.string().nullable(),
    cep: z.string().nullable(),
    telefone: z.string().nullable(),
    email: z.string().nullable(),
    inscricao_estadual: z.string().nullable(),
    porte: PorteEmpresaSchema.nullable().optional(),
    regime_tributario: RegimeTributarioSchema.nullable().optional(),
    cnae_principal: z.string().nullable().optional(),
    cnae_principal_descricao: z.string().nullable().optional(),
    cnae_secundarios: z.string().nullable().optional(),
    situacao_cadastral: z.string().nullable().optional(),
    situacao_cadastral_data: z.string().nullable().optional(),
    data_abertura: z.string().nullable().optional(),
    natureza_juridica: z.string().nullable().optional(),
    receita_consultada_em: z.string().nullable().optional(),
    atualizado_em: z.string().nullable(),
  })
  .strict();
export type EmpresaCadastro = z.infer<typeof EmpresaCadastroSchema>;

/** Os 11 campos editáveis do SDK + porte (0125) + 10 campos opcionais da ficha da Receita (0126). */
export const EmpresaCadastroGravarSchema = GravarFichaCadastralEmpresaSchema;
export type EmpresaCadastroGravar = z.output<typeof EmpresaCadastroGravarSchema>;

export const EmpresaCadastroGravarRespostaSchema = EmpresaCadastroSchema.extend({ campos_alterados: z.array(z.string()) }).strict();
export type EmpresaCadastroGravarResposta = z.infer<typeof EmpresaCadastroGravarRespostaSchema>;

/** Leitura do BKO. A resposta legada de empresa/cadastro é mantida para seus consumidores. */
export const EmpresaDadosSchema = EmpresaCadastroSchema.extend({ codigo: z.string(), fuso: z.string() }).strict();
export type EmpresaDados = z.infer<typeof EmpresaDadosSchema>;
