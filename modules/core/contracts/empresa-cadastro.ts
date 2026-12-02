/**
 * Empresa › Dados cadastrais no BKO (T-0214, ADR 0081 §6; ADR 0075): `GET|PUT /v1/core/empresa/cadastro`, ação `acesso.portal`.
 * CNPJ imutável; logo e nome fantasia continuam só no portal do time Macuxi. Textos aparados; vazio vira nulo (as validações finais
 * são as da função do banco `plataforma.gravar_dados_da_empresa_atual`, 0117).
 */
import { z } from 'zod';

const Texto = (max: number) => z.string().trim().max(max).nullable();

export const EmpresaCadastroSchema = z
  .object({
    tenant_id: z.string().uuid(),
    cnpj: z.string().nullable(),
    razao_social: z.string(),
    nome_fantasia: z.string().nullable(),
    logradouro: z.string().nullable(),
    numero: z.string().nullable(),
    complemento: z.string().nullable(),
    bairro: z.string().nullable(),
    municipio: z.string().nullable(),
    uf: z.string().nullable(),
    cep: z.string().nullable(),
    telefone: z.string().nullable(),
    email: z.string().nullable(),
    inscricao_estadual: z.string().nullable(),
    atualizado_em: z.string().nullable(),
  })
  .strict();
export type EmpresaCadastro = z.infer<typeof EmpresaCadastroSchema>;

/** Exatamente os 11 campos editáveis (todos presentes, texto ou nulo). */
export const EmpresaCadastroGravarSchema = z
  .object({
    razao_social: z.string().trim().min(2, 'Informe a razão social.').max(200),
    logradouro: Texto(200),
    numero: Texto(30),
    complemento: Texto(100),
    bairro: Texto(100),
    municipio: Texto(100),
    uf: Texto(2),
    cep: Texto(9),
    telefone: Texto(30),
    email: Texto(160),
    inscricao_estadual: Texto(30),
  })
  .strict();
export type EmpresaCadastroGravar = z.infer<typeof EmpresaCadastroGravarSchema>;

export const EmpresaCadastroGravarRespostaSchema = EmpresaCadastroSchema.extend({ campos_alterados: z.array(z.string()) }).strict();
export type EmpresaCadastroGravarResposta = z.infer<typeof EmpresaCadastroGravarRespostaSchema>;

/** Leitura do BKO. A resposta legada de empresa/cadastro é mantida para seus consumidores. */
export const EmpresaDadosSchema = EmpresaCadastroSchema.extend({ codigo: z.string(), fuso: z.string() });
export type EmpresaDados = z.infer<typeof EmpresaDadosSchema>;
