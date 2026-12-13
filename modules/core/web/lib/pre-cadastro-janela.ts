/**
 * Janela do pré-cadastro do BKO (T-0213; RN-CORE-78 e RN-CORE-79; docs/design/simulacoes/cadastro-bko): "+ Novo" (origem `bko`) e "Editar"
 * do recusado na `JanelaCadastro` grande, com as abas Dados e Endereço, e as rotas `?novo=1` e `?editar=<id>`. Funções puras, sem React
 * e sem rede; a API revalida tudo. Os campos, rótulos e o corpo enviado são os do formulário do Campo (fonte única em
 * `app/lib/pre-cadastro-formulario.ts`); a ordem e a largura de cada campo, as de `GRADE_DA_CORRECAO` (`pre-cadastro.ts`).
 */
import { textoDeSalvo } from '@macuxi/ui/web';
import { PreCadastroClienteSchema, type PreCadastroCliente, type SituacaoRecusado, type StatusCadastro } from '../../contracts';
import { dadosDoFormulario, primeiraColunaMarcada, type ColunaFormulario, type ValoresPreCadastro } from '../../app/lib/pre-cadastro-formulario';
import { ORDEM_DA_GRADE } from './pre-cadastro';

export type AbaPreCadastro = 'dados' | 'endereco';

/** Abas só com 2 grupos de 6 campos ou mais (Dados cadastrais: 7; Endereço: 6). */
export const ABAS_DA_JANELA: readonly { id: AbaPreCadastro; rotulo: string; colunas: readonly ColunaFormulario[] }[] = [
  { id: 'dados', rotulo: 'Dados cadastrais', colunas: ['documento', 'inscricao_estadual', 'porte', 'razao_social', 'nome_fantasia', 'telefone', 'email'] },
  { id: 'endereco', rotulo: 'Endereço', colunas: ['cep', 'logradouro', 'numero', 'bairro', 'cidade', 'uf'] },
];

export const abaDaColuna = (coluna: ColunaFormulario): AbaPreCadastro => ABAS_DA_JANELA.find((a) => a.colunas.includes(coluna))?.id ?? 'dados';

/** Aba da primeira coluna com erro, na ordem da grade; nula sem erro. A janela abre essa aba ao tentar salvar. */
export function abaDoPrimeiroErro(erros: Partial<Record<ColunaFormulario, unknown>>): AbaPreCadastro | null {
  const primeira = primeiraColunaMarcada(erros, ORDEM_DA_GRADE);
  return primeira ? abaDaColuna(primeira) : null;
}

export type JanelaDaUrl = { tipo: 'novo' } | { tipo: 'editar'; id: string };

/**
 * `?novo=1` abre o pré-cadastro novo; `?editar=<id>` abre a correção do recusado. Sem a permissão ou com id que não é UUID, nada abre
 * (sem Duplicar em Clientes: o CPF/CNPJ é único, então `de` é ignorado). A API revalida.
 */
export function janelaDaUrl(params: { get(chave: string): string | null }, pode: { podeNovo: boolean; podeEditar: boolean }): JanelaDaUrl | null {
  const id = params.get('editar');
  if (id !== null) return pode.podeEditar && PreCadastroClienteSchema.shape.id.safeParse(id).success ? { tipo: 'editar', id } : null;
  return params.get('novo') === '1' && pode.podeNovo ? { tipo: 'novo' } : null;
}

/** Patch da URL ao fechar a janela. */
export const LIMPAR_JANELA = { novo: null, editar: null, de: null } as const;

/** A API só aceita corrigir o cadastro que continua recusado. */
export const podeEditarOPreCadastro = (status: StatusCadastro): boolean => status === 'recusado';

/** Ações da linha do pré-cadastro: "Editar" só no recusado e com `cliente.pre_cadastro_corrigir`; "Ver histórico" sempre (quem vê a lista tem a permissão). */
export function acoesDaLinhaDoPreCadastro(situacao: SituacaoRecusado, pode: { podeEditar: boolean }): { editar: boolean; historico: true } {
  return { editar: pode.podeEditar && situacao === 'recusado', historico: true };
}

/** Corpo do `POST /v1/core/clientes/pre-cadastro` feito no BKO: o id nasce na tela (idempotente) e a origem é `bko`. */
export function corpoDoNovoPreCadastro(
  id: string,
  valores: ValoresPreCadastro,
  extras?: Partial<Pick<PreCadastroCliente, 'codigo_uf' | 'codigo_municipio' | 'endereco_principal' | 'endereco_cobranca' | 'endereco_entrega'>>,
): PreCadastroCliente {
  return PreCadastroClienteSchema.parse({ id, origem: 'bko', ...dadosDoFormulario(valores), ...(extras ?? {}) });
}

export const TEXTO_PRE_CADASTRO_SALVO = textoDeSalvo('Pré-cadastro', 'm');
