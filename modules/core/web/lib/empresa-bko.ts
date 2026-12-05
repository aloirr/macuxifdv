import { formatarCep } from '@macuxi/comum/endereco';
import {
  GravarDadosCadastraisEmpresaSchema,
  type ConsultaCnpjResposta,
  type GravarDadosCadastraisEmpresa,
} from '@macuxi/platform-sdk';
import type { CepEncontrado } from '../../contracts';

export type CampoEmpresaCadastro = keyof GravarDadosCadastraisEmpresa;
export type FormEmpresaCadastro = Record<CampoEmpresaCadastro, string>;

export const CAMPOS_EMPRESA_CADASTRO = GravarDadosCadastraisEmpresaSchema.keyof().options;

export function completarCadastro<T extends Record<CampoEmpresaCadastro, string | null>>(
  atual: T,
  r: ConsultaCnpjResposta,
): T {
  const fonte: Record<CampoEmpresaCadastro, string | null> = {
    ...r.endereco,
    razao_social: r.razao_social,
    municipio: r.municipio,
    uf: r.uf,
    cep: r.cep,
    telefone: r.telefone,
    email: r.email,
    inscricao_estadual: null,
  };
  const novo = { ...atual };
  for (const campo of CAMPOS_EMPRESA_CADASTRO) {
    const valor = fonte[campo];
    if (!atual[campo]?.trim() && valor) novo[campo] = valor as T[typeof campo];
  }
  return novo;
}

/**
 * Aplica o resultado da consulta de CEP (`GET /core/cep?cep=`) no formulário sem gravar:
 * preenche Logradouro, Bairro, Município e UF (preservando logradouro/bairro anteriores quando o CEP único de cidade
 * vem sem eles) e formata o CEP no padrão `00000-000`.
 */
export function aplicarCepNoCadastro(atual: FormEmpresaCadastro, cep: CepEncontrado): FormEmpresaCadastro {
  const logradouro = cep.logradouro.trim();
  const bairro = cep.bairro.trim();
  const municipio = cep.cidade.trim();
  const uf = cep.uf.trim().toUpperCase();
  return {
    ...atual,
    cep: atual.cep.replace(/\D/g, '').length === 8 ? formatarCep(atual.cep) : atual.cep,
    logradouro: logradouro || atual.logradouro,
    bairro: bairro || atual.bairro,
    municipio: municipio || atual.municipio,
    uf: uf || atual.uf,
  };
}

/** Conta quantos campos mudaram entre o formulário atual e o salvo (ignorando espaços nas pontas). */
export function contarCamposAlteradosCadastro(
  atual: FormEmpresaCadastro,
  salvo: FormEmpresaCadastro,
): number {
  let n = 0;
  for (const campo of CAMPOS_EMPRESA_CADASTRO) {
    if (atual[campo].trim() !== salvo[campo].trim()) n += 1;
  }
  return n;
}

export function textoCamposAlteradosCadastro(n: number): string {
  if (n <= 0) return '';
  return n === 1 ? '1 campo alterado' : `${n} campos alterados`;
}
