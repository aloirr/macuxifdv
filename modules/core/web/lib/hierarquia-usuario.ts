/**
 * Superior imediato, gerente herdado e "Acessa o sistema" na janela do usuário (T-0214, ADR 0081; RN-CORE-83, 84, 85).
 * Funções puras, sem React e sem rede. A API revalida tudo; aqui só se monta a lista, o texto e o erro no campo certo.
 * Textos: docs/design/T-0214/README.md §5 e §8.
 */
import type { Cargo } from '@macuxi/platform-sdk';
import { MENSAGENS_ACESSO, MENSAGENS_SUPERIOR, ROTULO_CARGO, type SuperioresPossiveisResposta, type UsuarioItem } from '../../contracts';
import { gerenteHerdado, type PessoaHierarquia } from '../../domain';

export const ROTULO_SEM_SUPERIOR = 'Sem superior';
/** Nome do gerente quando não há gerente acima (campo só leitura). */
export const GERENTE_AUSENTE = '—';
/** RN-CORE-85: a contagem de licenças fica só em Empresa › Licenças; aqui só o erro que impede salvar. */
export const ERRO_SEM_LICENCA_LIVRE = 'Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças.';
/** O teste grátis terminou: outra causa e outra ação que "sem licença livre" (RN-CORE-85). */
export const ERRO_TESTE_VENCIDO = 'O período de teste terminou. Contrate um plano para liberar o acesso.';
/** Rodapé da janela quando algum campo foi marcado com erro (padrão T-0213, spec §5). */
export const AVISO_CORRIJA_O_CAMPO = 'Corrija o campo marcado e salve novamente';

/** O aviso do rodapé aparece quando o servidor marcou um campo, ou quando a tentativa de salvar achou erro de campo. */
export const avisoDoRodape = (e: { erroDoServidor: ErroNoCampo | null; tentou: boolean; errosDoFormulario: number }): string | null =>
  e.erroDoServidor || (e.tentou && e.errosDoFormulario > 0) ? AVISO_CORRIJA_O_CAMPO : null;

export interface OpcaoDeSuperior {
  id: string;
  /** Só o nome (o erro de ciclo usa este nome). */
  nome: string;
  /** "Nome · Perfil", o texto da opção. */
  texto: string;
}

/** "Nome · Perfil"; só ativos, por nome. A API já tirou o próprio e os subordinados (sem ciclo). */
export function opcoesDeSuperior(itens: SuperioresPossiveisResposta['itens']): OpcaoDeSuperior[] {
  return itens
    .filter((x) => x.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((x) => ({ id: x.id, nome: x.nome, texto: `${x.nome} · ${ROTULO_CARGO[x.cargo]}` }));
}

/** O superior gravado pode não estar mais na lista (inativo, fora do escopo): a opção dele continua para não apagar a escolha em silêncio. */
export function opcoesComOAtual(opcoes: readonly OpcaoDeSuperior[], atual: { id: string; nome: string | null } | null): OpcaoDeSuperior[] {
  if (!atual || opcoes.some((o) => o.id === atual.id)) return [...opcoes];
  const nome = atual.nome ?? 'Superior atual';
  return [{ id: atual.id, nome, texto: nome }, ...opcoes];
}

type PessoaDaCadeia = Pick<UsuarioItem, 'id' | 'nome' | 'cargo' | 'superior_id'> & Partial<Pick<UsuarioItem, 'ativo' | 'acessa_sistema'>>;
const ID_DO_FORMULARIO = '__formulario__';

/**
 * RN-CORE-84: o gerente herdado é o primeiro gerente subindo a partir do superior escolhido (o próprio superior, se for gerente).
 * Muda na hora com o superior. "—" sem superior ou sem gerente na cadeia. A regra é a do domain (`gerenteHerdado`); a tela só põe o
 * formulário na cadeia, com o superior ainda não gravado, e escreve o nome.
 */
export function gerenteHerdadoNaTela(superiorId: string, pessoas: readonly PessoaDaCadeia[]): string {
  const cadeia: PessoaHierarquia[] = [
    ...pessoas.map((p) => ({ id: p.id, cargo: p.cargo as Cargo, superior_id: p.superior_id ?? null, ativo: p.ativo ?? true, acessa_sistema: p.acessa_sistema ?? true })),
    { id: ID_DO_FORMULARIO, cargo: 'vendedor', superior_id: superiorId || null, ativo: true, acessa_sistema: true },
  ];
  const id = gerenteHerdado(ID_DO_FORMULARIO, cadeia);
  return pessoas.find((p) => p.id === id)?.nome ?? GERENTE_AUSENTE;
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
  if (codigo === 'LICENCAS_ESGOTADAS') return { campo: 'acessa_sistema', mensagem: ERRO_SEM_LICENCA_LIVRE };
  if (codigo === 'TESTE_VENCIDO') return { campo: 'acessa_sistema', mensagem: ERRO_TESTE_VENCIDO };
  if (codigo === 'ACESSO_SEM_EMAIL') return { campo: 'email', mensagem: MENSAGENS_ACESSO.ACESSO_SEM_EMAIL };
  return null;
}

/** "Carteira" só para Vendedor e Promotor já salvos; o "Transferir carteira" do "Ações ▾" segue a mesma regra. */
export const temCarteira = (u: Pick<UsuarioItem, 'cargo'> | null): boolean => u?.cargo === 'vendedor' || u?.cargo === 'promotor';

/**
 * Selo "Sem acesso" ao lado do nome, só na exceção (spec §5). O provisório do ERP nasce sem acesso (RN-CORE-85): ele já leva o selo
 * "Provisório", que diz o mesmo e leva à ação "Vincular vendedor do ERP"; os dois juntos seriam o mesmo fato escrito duas vezes.
 */
export const semAcesso = (u: Pick<UsuarioItem, 'acessa_sistema' | 'provisorio'>): boolean => u.acessa_sistema === false && u.provisorio !== true;

/** A 390 px, embaixo do nome: "Perfil · Superior" (spec §5); sem superior, só o perfil. */
export const resumoDoUsuario = (perfil: string, superiorNome: string | null | undefined): string => (superiorNome ? `${perfil} · ${superiorNome}` : perfil);
