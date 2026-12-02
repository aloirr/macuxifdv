import type { ConsultaCnpjResposta } from '@macuxi/platform-sdk';
import { EmpresaCadastroGravarSchema, type EmpresaCadastroGravar } from '../../contracts';

export function completarCadastro(
  atual: EmpresaCadastroGravar,
  r: ConsultaCnpjResposta,
): EmpresaCadastroGravar {
  const fonte = {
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
  for (const campo of EmpresaCadastroGravarSchema.keyof().options) {
    const valor = fonte[campo];
    if (!atual[campo]?.trim() && valor) novo[campo] = valor;
  }
  return novo;
}
