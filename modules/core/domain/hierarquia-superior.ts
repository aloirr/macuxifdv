/**
 * Hierarquia por superior imediato (T-0214, ADR 0081). Funções puras, sem banco:
 * RN-CORE-83 (superior), RN-CORE-84 (gerente herdado), RN-CORE-85 (acessa o sistema), RN-CORE-88 (fotografia) e
 * RN-CORE-89 (escopo de leitura pela equipe). As regras de carteira (RN-CORE-86, 87 e 90) estão em `carteira-movimento.ts`.
 *
 * Arquivo novo e fora do `index.ts` do domain (a ligação, e a troca do `HIERARQUIA_DO_CARGO` e do `core.equipe`, é da etapa B).
 * Premissa Q1 (a confirmar com o dono do produto): o vendedor pode ter o gerente como superior direto; o gerente herdado é então
 * o próprio superior e o supervisor da fotografia fica vazio.
 * Correspondência com o ERP (T-0151): gerente herdado = RN-CORE-43 a 47 de lá; cargos e papéis seguem os mesmos nomes.
 */
import { conferirNovoUsuario, type Cargo, type ResultadoTrava, type SituacaoDeLicencas } from '@macuxi/platform-sdk';
import type { CodigoSuperior } from '../contracts/hierarquia-superior';
import { estadoDoLogin, type EntradaEstadoLogin, type EstadoLogin } from './auth';
import { ehUsuarioProvisorio } from './vinculo-erp';

export interface PessoaHierarquia {
  id: string;
  cargo: Cargo;
  superior_id: string | null;
  ativo: boolean;
  acessa_sistema: boolean;
}

/** Teto de níveis ao subir pelos superiores (dado corrompido ou ciclo nunca prende a função). */
export const NIVEIS_MAXIMOS = 10;

/** Cargos aceitos no superior, por cargo do usuário (§2.1 do desenho, com a premissa Q1 para o vendedor). */
export const CARGOS_ACEITOS_NO_SUPERIOR: Readonly<Record<Cargo, readonly Cargo[]>> = {
  vendedor: ['supervisor', 'gerente'],
  promotor: ['supervisor', 'gerente'],
  supervisor: ['gerente'],
  gerente: ['gerente'],
  administrativo: ['gerente', 'administrativo'],
};

/** Cargos que precisam de superior para ter acesso (os outros têm superior opcional). */
const SUPERIOR_EXIGIDO_COM_ACESSO: readonly Cargo[] = ['vendedor', 'promotor', 'supervisor'];

const porId = (pessoas: readonly PessoaHierarquia[]) => new Map(pessoas.map((x) => [x.id, x]));

/** Sobe pelos superiores a partir do superior imediato de `inicio` (sem ele), até o teto ou o ciclo. */
function ancestrais(inicio: string, pessoas: readonly PessoaHierarquia[]): PessoaHierarquia[] {
  const mapa = porId(pessoas);
  const vistos = new Set<string>([inicio]);
  const acima: PessoaHierarquia[] = [];
  let atual = mapa.get(inicio)?.superior_id ?? null;
  while (atual && acima.length < NIVEIS_MAXIMOS && !vistos.has(atual)) {
    vistos.add(atual);
    const x = mapa.get(atual);
    if (!x) break;
    acima.push(x);
    atual = x.superior_id;
  }
  return acima;
}

/** RN-CORE-83 caso 11: a cadeia acima de `inicio` volta a `usuarioId` ou atinge o teto de {@link NIVEIS_MAXIMOS} níveis sem terminar. */
function cadeiaVoltaOuEstoura(inicio: string, usuarioId: string, pessoas: readonly PessoaHierarquia[]): boolean {
  const acima = ancestrais(inicio, pessoas);
  if (acima.some((a) => a.id === usuarioId)) return true;
  return acima.length >= NIVEIS_MAXIMOS && (acima[acima.length - 1]?.superior_id ?? null) !== null;
}

/** RN-CORE-83: erros do superior pedido. Lista vazia = pode gravar. `subordinados` = os vivos que têm `usuario` como superior. */
export function errosDoSuperior(
  usuario: { id: string; cargo: Cargo; acessa_sistema: boolean },
  superiorPedido: string | null,
  pessoas: readonly PessoaHierarquia[],
  subordinados: readonly PessoaHierarquia[],
): CodigoSuperior[] {
  const erros: CodigoSuperior[] = [];
  if (superiorPedido === null) {
    if (usuario.acessa_sistema && SUPERIOR_EXIGIDO_COM_ACESSO.includes(usuario.cargo)) erros.push('SUPERIOR_OBRIGATORIO');
  } else {
    const superior = superiorPedido === usuario.id ? undefined : porId(pessoas).get(superiorPedido);
    if (!superior || !superior.ativo) erros.push('SUPERIOR_INVALIDO');
    else {
      if (!CARGOS_ACEITOS_NO_SUPERIOR[usuario.cargo].includes(superior.cargo)) erros.push('SUPERIOR_CARGO');
      if (cadeiaVoltaOuEstoura(superior.id, usuario.id, pessoas)) erros.push('SUPERIOR_CICLO');
    }
  }
  if (subordinados.some((s) => !CARGOS_ACEITOS_NO_SUPERIOR[s.cargo].includes(usuario.cargo))) erros.push('SUPERIOR_COM_SUBORDINADOS');
  return erros;
}

/**
 * RN-CORE-83: traduz o corpo antigo (`supervisor_id` e `gerente_id`, aba do BKO aberta durante o deploy da v1.0.46) para o
 * superior. Promotor com os dois: o superior é o supervisor e o gerente é só conferência (diferente do herdado = `SUPERIOR_CARGO`).
 */
export function superiorDoPedidoAntigo(
  cargo: Cargo,
  antigo: { supervisor_id: string | null; gerente_id: string | null },
  pessoas: readonly PessoaHierarquia[],
): { superior_id: string | null; erro?: 'SUPERIOR_CARGO' } {
  if (cargo === 'supervisor') return { superior_id: antigo.gerente_id };
  const superior_id = antigo.supervisor_id ?? antigo.gerente_id;
  if (cargo === 'promotor' && antigo.supervisor_id && antigo.gerente_id && gerenteHerdado(antigo.supervisor_id, pessoas) !== antigo.gerente_id)
    return { superior_id, erro: 'SUPERIOR_CARGO' };
  return { superior_id };
}

/**
 * RN-CORE-84: o primeiro usuário de cargo gerente subindo pelos superiores, a partir do superior imediato (o próprio usuário não
 * conta). Nulo sem superior, sem gerente na cadeia, em ciclo ou além de {@link NIVEIS_MAXIMOS}. Superior inativo não corta a cadeia.
 */
export function gerenteHerdado(usuarioId: string, pessoas: readonly PessoaHierarquia[]): string | null {
  return ancestrais(usuarioId, pessoas).find((a) => a.cargo === 'gerente')?.id ?? null;
}

/**
 * RN-CORE-88: supervisor e gerente "do momento" que o pedido e a meta guardam. Quem é supervisor (ou gerente) conta como o próprio
 * (meta do supervisor S = `{S, G}`; meta do gerente G = `{null, G}`). Usuário inexistente ou sem cadeia = nulos.
 */
export function fotografiaDaHierarquia(usuarioId: string, pessoas: readonly PessoaHierarquia[]): { supervisor_id: string | null; gerente_id: string | null } {
  const eu = porId(pessoas).get(usuarioId);
  if (!eu) return { supervisor_id: null, gerente_id: null };
  const linha = [eu, ...ancestrais(usuarioId, pessoas)];
  return {
    supervisor_id: linha.find((x) => x.cargo === 'supervisor')?.id ?? null,
    gerente_id: linha.find((x) => x.cargo === 'gerente')?.id ?? null,
  };
}

export interface UsuarioParaLigarAcesso {
  ativo: boolean;
  email: string;
  cargo: Cargo;
  superior_id: string | null;
  /** Bases e módulos do usuário, como a trava de licença (RN-PLA-04) os lê. */
  bases: Parameters<typeof conferirNovoUsuario>[1]['bases'];
  modulos: Parameters<typeof conferirNovoUsuario>[1]['modulos'];
}

export type ResultadoAcesso =
  | { pode: true }
  | { pode: false; codigo: 'USUARIO_INATIVO' | 'ACESSO_SEM_EMAIL' | 'SUPERIOR_OBRIGATORIO' | 'LICENCAS_ESGOTADAS' | 'TESTE_VENCIDO'; mensagem: string };

/** RN-CORE-85: ligar o acesso exige usuário ativo, e-mail real (RN-CORE-58), superior quando o cargo exige e vaga de licença (RN-PLA-04). */
export function podeLigarAcesso(usuario: UsuarioParaLigarAcesso, situacao: SituacaoDeLicencas, hoje: string): ResultadoAcesso {
  if (!usuario.ativo) return { pode: false, codigo: 'USUARIO_INATIVO', mensagem: 'Ative o usuário para liberar o acesso.' };
  if (ehUsuarioProvisorio(usuario.email)) return { pode: false, codigo: 'ACESSO_SEM_EMAIL', mensagem: 'Informe o e-mail da pessoa para liberar o acesso.' };
  if (!usuario.superior_id && SUPERIOR_EXIGIDO_COM_ACESSO.includes(usuario.cargo))
    return { pode: false, codigo: 'SUPERIOR_OBRIGATORIO', mensagem: 'Escolha o superior para liberar o acesso.' };
  const trava: ResultadoTrava = conferirNovoUsuario(situacao, { bases: usuario.bases, modulos: usuario.modulos }, hoje);
  return trava.pode ? { pode: true } : { pode: false, codigo: trava.codigo, mensagem: trava.mensagem };
}

/** RN-CORE-85: tirar o acesso derruba as sessões; o último admin com acesso não perde o dele (RN-CORE-35). */
export function podeTirarAcesso(e: { admin: boolean; outrosAdminsComAcesso: number }):
  | { pode: true; revogar_sessoes: true }
  | { pode: false; codigo: 'ULTIMO_ADMIN'; mensagem: string } {
  if (e.admin && e.outrosAdminsComAcesso === 0) return { pode: false, codigo: 'ULTIMO_ADMIN', mensagem: 'Este é o último administrador. Defina outro antes de tirar o acesso.' };
  return { pode: true, revogar_sessoes: true };
}

/** RN-CORE-85: `sem_acesso` entra no login (a resposta ao usuário é a do inativo); o inativo tem precedência. */
export function estadoDoLoginComAcesso(e: EntradaEstadoLogin & { acessaSistema: boolean }): EstadoLogin | 'sem_acesso' {
  if (!e.ativo) return 'inativo';
  if (!e.acessaSistema) return 'sem_acesso';
  return estadoDoLogin(e);
}

export interface Solicitante {
  id: string;
  cargo: Cargo;
  /** Perfil de administrador do tenant (vê tudo). */
  admin: boolean;
}

/**
 * RN-CORE-89 (H4): quem o solicitante enxerga em clientes, pedidos, notas e metas. Administrador: o tenant inteiro (`'tenant'`);
 * gerente e supervisor: ele mesmo e a equipe abaixo, diretos e indiretos (inativos incluídos, para o histórico); os demais, só ele.
 */
export function usuariosVisiveis(solicitante: Solicitante, pessoas: readonly PessoaHierarquia[]): ReadonlySet<string> | 'tenant' {
  if (solicitante.admin) return 'tenant';
  const visiveis = new Set<string>([solicitante.id]);
  if (solicitante.cargo !== 'gerente' && solicitante.cargo !== 'supervisor') return visiveis;
  const filhos = new Map<string, string[]>();
  for (const x of pessoas) if (x.superior_id) filhos.set(x.superior_id, [...(filhos.get(x.superior_id) ?? []), x.id]);
  const fila = [solicitante.id];
  while (fila.length > 0) {
    for (const f of filhos.get(fila.shift()!) ?? []) {
      if (visiveis.has(f)) continue;
      visiveis.add(f);
      fila.push(f);
    }
  }
  return visiveis;
}

/** RN-CORE-89: o alvo está no escopo de leitura do solicitante? */
export function enxerga(visiveis: ReadonlySet<string> | 'tenant', alvoId: string): boolean {
  return visiveis === 'tenant' || visiveis.has(alvoId);
}
