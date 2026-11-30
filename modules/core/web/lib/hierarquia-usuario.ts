/**
 * Superior imediato, gerente herdado e "Acessa o sistema" na janela do usuário (T-0214, ADR 0081; RN-CORE-83, 84, 85).
 * Funções puras, sem React e sem rede. A API revalida tudo; aqui só se monta a lista, o texto e o erro no campo certo.
 * Textos: docs/design/T-0214/README.md §5 e §8.
 */
import type { Cargo } from '@macuxi/platform-sdk';
import { MENSAGENS_ACESSO, MENSAGENS_SUPERIOR, type SuperioresPossiveisResposta, type UsuarioItem } from '../../contracts';

export const ROTULO_SEM_SUPERIOR = 'Sem superior';
/** Nome do gerente quando não há gerente acima (campo só leitura). */
export const GERENTE_AUSENTE = '—';
/** RN-CORE-85: a contagem de licenças fica só em Empresa › Licenças; aqui só o erro que impede salvar. */
export const ERRO_SEM_LICENCA_LIVRE = 'Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças.';
export const AVISO_CORRIJA_O_CAMPO = 'Corrija o campo marcado e salve novamente';

export const ROTULO_DO_CARGO: Readonly<Record<Cargo, string>> = {
  vendedor: 'Vendedor',
  promotor: 'Promotor',
  supervisor: 'Supervisor',
  gerente: 'Gerente',
  administrativo: 'Administrativo',
};

export interface OpcaoDeSuperior {
  id: string;
  texto: string;
}

/** "Nome · Perfil"; só ativos, por nome. A API já tirou o próprio e os subordinados (sem ciclo). */
export function opcoesDeSuperior(itens: SuperioresPossiveisResposta['itens']): OpcaoDeSuperior[] {
  return itens
    .filter((x) => x.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((x) => ({ id: x.id, texto: `${x.nome} · ${ROTULO_DO_CARGO[x.cargo]}` }));
}

/** O superior gravado pode não estar mais na lista (inativo, fora do escopo): a opção dele continua para não apagar a escolha em silêncio. */
export function opcoesComOAtual(opcoes: readonly OpcaoDeSuperior[], atual: { id: string; nome: string | null } | null): OpcaoDeSuperior[] {
  if (!atual || opcoes.some((o) => o.id === atual.id)) return [...opcoes];
  return [{ id: atual.id, texto: atual.nome ?? 'Superior atual' }, ...opcoes];
}

type PessoaDaCadeia = Pick<UsuarioItem, 'id' | 'nome' | 'cargo' | 'superior_id'>;
const TETO_DA_CADEIA = 10;

/**
 * RN-CORE-84: o gerente herdado é o primeiro gerente subindo a partir do superior escolhido (o próprio superior, se for gerente).
 * Muda na hora com o superior. "—" sem superior ou sem gerente na cadeia.
 */
export function gerenteHerdadoNaTela(superiorId: string, pessoas: readonly PessoaDaCadeia[]): string {
  const porId = new Map(pessoas.map((p) => [p.id, p]));
  const vistos = new Set<string>();
  let atual = superiorId ? porId.get(superiorId) : undefined;
  for (let i = 0; atual && i < TETO_DA_CADEIA && !vistos.has(atual.id); i++) {
    if (atual.cargo === 'gerente') return atual.nome;
    vistos.add(atual.id);
    atual = atual.superior_id ? porId.get(atual.superior_id) : undefined;
  }
  return GERENTE_AUSENTE;
}

export interface ErroNoCampo {
  campo: 'superior_id' | 'acessa_sistema' | 'email';
  mensagem: string;
}

interface ErroDaApi {
  code?: string;
  details?: Record<string, unknown>;
}

/**
 * Leva o erro 422 do servidor ao campo dele (RN-CORE-83 e 85). `SUPERIOR_CICLO` diz quem está abaixo de quem; o resto usa o texto
 * do contrato. Sem relação com superior ou acesso = `null` (a janela mostra o erro no aviso de sempre).
 */
export function erroDoServidorNoCampo(e: ErroDaApi | null | undefined, ctx: { superiorEscolhido: string; usuario: string }): ErroNoCampo | null {
  const codigo = typeof e?.details?.erro === 'string' ? e.details.erro : null;
  if (!codigo) return null;
  if (codigo === 'SUPERIOR_CICLO') return { campo: 'superior_id', mensagem: `Escolha outro superior: ${ctx.superiorEscolhido || 'essa pessoa'} está abaixo de ${ctx.usuario || 'esta pessoa'}.` };
  if (codigo in MENSAGENS_SUPERIOR) return { campo: 'superior_id', mensagem: MENSAGENS_SUPERIOR[codigo as keyof typeof MENSAGENS_SUPERIOR] };
  if (codigo === 'LICENCAS_ESGOTADAS' || codigo === 'TESTE_VENCIDO') return { campo: 'acessa_sistema', mensagem: ERRO_SEM_LICENCA_LIVRE };
  if (codigo === 'ACESSO_SEM_EMAIL') return { campo: 'email', mensagem: MENSAGENS_ACESSO.ACESSO_SEM_EMAIL };
  return null;
}

/** "Carteira" só para Vendedor e Promotor já salvos; o "Transferir carteira" do "Ações ▾" segue a mesma regra. */
export const temCarteira = (u: Pick<UsuarioItem, 'cargo'> | null): boolean => u?.cargo === 'vendedor' || u?.cargo === 'promotor';

/** Selo "Sem acesso" ao lado do nome, só na exceção (spec §5). */
export const semAcesso = (u: Pick<UsuarioItem, 'acessa_sistema'>): boolean => u.acessa_sistema === false;
