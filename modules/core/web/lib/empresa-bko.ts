import { GravarDadosCadastraisEmpresaSchema, type ConsultaCnpjResposta, type GravarDadosCadastraisEmpresa } from '@macuxi/platform-sdk';

export function completarCadastro<T extends Record<keyof GravarDadosCadastraisEmpresa, string | null>>(
  atual: T,
  r: ConsultaCnpjResposta,
): T {
  const fonte: Record<keyof GravarDadosCadastraisEmpresa, string | null> = {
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
  for (const campo of GravarDadosCadastraisEmpresaSchema.keyof().options) {
    const valor = fonte[campo];
    if (!atual[campo]?.trim() && valor) novo[campo] = valor as T[typeof campo];
  }
  return novo;
}
