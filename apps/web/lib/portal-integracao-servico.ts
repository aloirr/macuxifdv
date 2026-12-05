/**
 * Adaptador de serviço de integração para o portal Plataforma (`config.` / Superadmin, T-0236):
 * conecta `ControlesIntegracaoEmpresa` (`@macuxi/integracao/web`) às rotas do portal via `chamarPortal` com `x-macuxi-tenant`.
 */
import { servicoIntegracaoDaEmpresa } from '@macuxi/integracao/web';
import type { ResultadoDaCopia } from '@macuxi/ui/web';

import {
  chamarPortal,
  ehRotaAusente,
  ErroPortal,
  mensagemDoErro,
  TEXTO_INDISPONIVEL,
  type OpcoesChamada,
} from './portal-api';

type Chamar = <T>(caminho: string, o?: OpcoesChamada<T>) => Promise<T>;

export function mensagemErroIntegracaoPortal(erro: unknown): string {
  if (ehRotaAusente(erro)) return TEXTO_INDISPONIVEL;
  return mensagemDoErro(erro);
}

/** Cria o serviço de operações de integração (chaves, modo, conexão ERP, download do Conector) usando o token do portal + tenant. */
export function servicoIntegracaoDoPortal(tenant: string, chamar: Chamar = chamarPortal) {
  return servicoIntegracaoDaEmpresa((rota, opcoes) =>
    chamar(rota, {
      metodo: opcoes?.method ?? 'GET',
      corpo: opcoes?.body,
      tenant,
    }),
  );
}

/** Mapeia erros de reautenticação/cópia de chave do portal (`ErroPortal`) para o contrato de `useCopiarSegredo`. */
export async function copiarChaveNoPortal(
  operacoes: ReturnType<typeof servicoIntegracaoDoPortal>,
  id: string,
  senha: string,
): Promise<ResultadoDaCopia> {
  try {
    const { chave } = await operacoes.copiarChave(id, senha);
    return { chave };
  } catch (erro) {
    if (erro instanceof ErroPortal) {
      if (erro.status === 422) return { recusa: 'senha_incorreta' };
      if (erro.status === 429) return { recusa: 'bloqueado' };
      if (erro.status === 409) return { recusa: 'nao_copiavel' };
    }
    return { recusa: 'indisponivel' };
  }
}
