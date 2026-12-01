/**
 * Carteira com histórico (T-0214, ADR 0081): RN-CORE-86 (transferir, acrescentar e retirar), RN-CORE-87 (movimentos) e RN-CORE-90
 * (quem pode mexer na carteira de quem). Funções puras; a API lê os vínculos vigentes, aplica o plano numa transação e grava os
 * movimentos. Arquivo novo e fora do `index.ts` do domain (a ligação é da etapa B).
 * Correspondência com o ERP (T-0151): papel `vendedor` = RN-CAD-21/22 de lá; o vínculo com `external_id` pertence ao ERP.
 */
import type { Cargo } from '@macuxi/platform-sdk';
import {
  LIMITE_CLIENTES_OPERACAO,
  MENSAGENS_OPERACAO_CARTEIRA,
  type CodigoOperacaoCarteira,
  type MotivoIgnorado,
  type PapelCarteira,
} from '../contracts/carteira-movimento';
import { usuariosVisiveis, type PessoaHierarquia, type Solicitante } from './hierarquia-superior';

export interface ErroOperacao {
  codigo: CodigoOperacaoCarteira;
  mensagem: string;
}
const erro = (codigo: CodigoOperacaoCarteira): ErroOperacao => ({ codigo, mensagem: MENSAGENS_OPERACAO_CARTEIRA[codigo] });

type Clientes = { todos: true } | { ids: readonly string[] };
export type OperacaoDominio =
  | { id: string; tipo: 'transferir'; papel: PapelCarteira; de_usuario_id: string; para_usuario_id: string; clientes: Clientes }
  | { id: string; tipo: 'acrescentar'; papel: PapelCarteira; para_usuario_id: string; clientes: { ids: readonly string[] } }
  | { id: string; tipo: 'retirar'; papel: PapelCarteira; de_usuario_id: string; clientes: Clientes };

export interface VinculoVigente {
  id: string;
  cliente_id: string;
  usuario_id: string;
  papel: PapelCarteira;
  external_id: string | null;
  frequencia_semanas: number | null;
  dia_semana: number | null;
}

export type ResultadoEscopoCarteira = { pode: true } | { pode: false; codigo: 'CARTEIRA_FORA_DA_EQUIPE' | 'CARTEIRA_SEM_PERMISSAO'; mensagem: string };

/**
 * RN-CORE-90 (H5): administrador mexe em qualquer carteira do tenant; gerente só nas da equipe dele (diretos e indiretos);
 * supervisor só nas dos vendedores e promotores da equipe dele (nem a dele, nem a de outro supervisor); os demais, em nenhuma.
 * `envolvidos` = os usuários de origem e destino da operação.
 */
export function podeMexerNaCarteira(operador: Solicitante, envolvidos: readonly string[], pessoas: readonly PessoaHierarquia[]): ResultadoEscopoCarteira {
  if (operador.admin) return { pode: true };
  if (operador.cargo !== 'gerente' && operador.cargo !== 'supervisor')
    return { pode: false, codigo: 'CARTEIRA_SEM_PERMISSAO', mensagem: MENSAGENS_OPERACAO_CARTEIRA.CARTEIRA_SEM_PERMISSAO };
  const equipe = usuariosVisiveis(operador, pessoas) as ReadonlySet<string>;
  const cargos = new Map(pessoas.map((x) => [x.id, x.cargo] as const));
  const dentro = (uid: string): boolean => {
    if (!equipe.has(uid)) return false;
    if (operador.cargo === 'gerente') return true;
    const cargo: Cargo | undefined = cargos.get(uid);
    return uid !== operador.id && (cargo === 'vendedor' || cargo === 'promotor');
  };
  return envolvidos.every(dentro) ? { pode: true } : { pode: false, codigo: 'CARTEIRA_FORA_DA_EQUIPE', mensagem: MENSAGENS_OPERACAO_CARTEIRA.CARTEIRA_FORA_DA_EQUIPE };
}

const papelDoCargo = (c: Cargo): PapelCarteira | null => (c === 'vendedor' || c === 'promotor' ? c : null);

/**
 * RN-CORE-86 + RN-CORE-90: confere a operação antes de planejar (a API devolve 422 com o primeiro erro). Origem e destino vivos e
 * ativos (o destino pode estar sem acesso), papel de acordo com o cargo, tamanho da lista e escopo de quem opera.
 */
export function validarOperacao(op: OperacaoDominio, ctx: { operador: Solicitante; pessoas: readonly PessoaHierarquia[] }): ErroOperacao[] {
  const erros: ErroOperacao[] = [];
  const de = 'de_usuario_id' in op ? op.de_usuario_id : null;
  const para = 'para_usuario_id' in op ? op.para_usuario_id : null;
  if ('ids' in op.clientes && op.clientes.ids.length > LIMITE_CLIENTES_OPERACAO) erros.push(erro('OPERACAO_GRANDE_DEMAIS'));
  if (de && para && de === para) erros.push(erro('OPERACAO_INVALIDA'));
  const envolvidos = [de, para].filter((x): x is string => x !== null);
  const mapa = new Map(ctx.pessoas.map((x) => [x.id, x]));
  const vivos = envolvidos.map((uid) => mapa.get(uid));
  if (vivos.some((x) => !x || !x.ativo)) {
    erros.push(erro('USUARIO_INVALIDO'));
    return erros;
  }
  if (vivos.some((x) => papelDoCargo(x!.cargo) !== op.papel)) erros.push(erro('PAPEL_INCOMPATIVEL'));
  const escopo = podeMexerNaCarteira(ctx.operador, envolvidos, ctx.pessoas);
  if (!escopo.pode) erros.push({ codigo: escopo.codigo, mensagem: escopo.mensagem });
  return erros;
}

export interface Encerramento { vinculo_id: string; cliente_id: string; usuario_id: string; fim: string }
export interface Criacao { cliente_id: string; usuario_id: string; papel: PapelCarteira; inicio: string; frequencia_semanas: number | null; dia_semana: number | null }
export interface PlanoDeCarteira { encerrar: Encerramento[]; criar: Criacao[]; ignorados: { cliente_id: string; motivo: MotivoIgnorado }[] }

/** Vínculo do ERP: papel vendedor com `external_id`. A próxima carga o recriaria (RN-INT-04), então não se mexe nele no BKO. */
const doErp = (v: VinculoVigente) => v.papel === 'vendedor' && v.external_id !== null;

/**
 * RN-CORE-86: o plano da operação, sem gravar (a prévia devolve afetados e ignorados deste mesmo plano).
 * `vinculosAtuais` = vínculos vigentes de A e de B no papel; `hoje` = data civil no fuso do tenant;
 * `clientesNoEscopo` = clientes da carteira de quem opera (omitido = o tenant inteiro).
 */
export function planoDaOperacao(
  op: OperacaoDominio,
  vinculosAtuais: readonly VinculoVigente[],
  hoje: string,
  opcoes: { clientesNoEscopo?: ReadonlySet<string> } = {},
): PlanoDeCarteira {
  const de = 'de_usuario_id' in op ? op.de_usuario_id : null;
  const para = 'para_usuario_id' in op ? op.para_usuario_id : null;
  const vigente = (uid: string | null, cliente: string) => vinculosAtuais.find((v) => v.usuario_id === uid && v.cliente_id === cliente && v.papel === op.papel);
  const lista = 'todos' in op.clientes ? vinculosAtuais.filter((v) => v.usuario_id === de && v.papel === op.papel).map((v) => v.cliente_id) : op.clientes.ids;
  const plano: PlanoDeCarteira = { encerrar: [], criar: [], ignorados: [] };
  for (const cliente of new Set(lista)) {
    const ignorar = (motivo: MotivoIgnorado) => plano.ignorados.push({ cliente_id: cliente, motivo });
    if (opcoes.clientesNoEscopo && !opcoes.clientesNoEscopo.has(cliente)) {
      ignorar('fora_do_escopo');
      continue;
    }
    const deA = vigente(de, cliente);
    const noB = vigente(para, cliente);
    if (op.tipo === 'acrescentar') {
      if (noB) ignorar('ja_na_carteira');
      else plano.criar.push({ cliente_id: cliente, usuario_id: para!, papel: op.papel, inicio: hoje, frequencia_semanas: null, dia_semana: null });
      continue;
    }
    if (!deA) ignorar('fora_da_carteira');
    else if (doErp(deA)) ignorar('carteira_do_erp');
    else {
      plano.encerrar.push({ vinculo_id: deA.id, cliente_id: cliente, usuario_id: de!, fim: hoje });
      if (op.tipo === 'transferir' && !noB)
        plano.criar.push({ cliente_id: cliente, usuario_id: para!, papel: op.papel, inicio: hoje, frequencia_semanas: deA.frequencia_semanas, dia_semana: deA.dia_semana });
    }
  }
  return plano;
}

/** RN-CORE-87: `PUT /carteira`. Vínculo que já existe (só frequência ou dia novos) não gera movimento. */
export function planoDeVincular(existente: VinculoVigente | null, novo: Criacao): PlanoDeCarteira {
  return { encerrar: [], criar: existente ? [] : [novo], ignorados: [] };
}

/** RN-CORE-87: `DELETE /carteira/:id`. */
export function planoDeDesvincular(vinculo: VinculoVigente, hoje: string): PlanoDeCarteira {
  return { encerrar: [{ vinculo_id: vinculo.id, cliente_id: vinculo.cliente_id, usuario_id: vinculo.usuario_id, fim: hoje }], criar: [], ignorados: [] };
}

export interface ContextoMovimento {
  operacao_id: string;
  operacao: 'transferir' | 'acrescentar' | 'retirar' | 'vincular' | 'desvincular' | 'erp' | 'csv';
  origem: 'bko' | 'erp' | 'csv';
  autor_id: string | null;
  motivo: string | null;
  papel: PapelCarteira;
  /** Instante UTC (ISO). */
  ocorrido_em: string;
}
export interface MovimentoCarteira extends ContextoMovimento {
  cliente_id: string;
  usuario_id: string;
  efeito: 'entrou' | 'saiu';
}

/** RN-CORE-87: o que gravar no histórico a partir do plano (imutável): primeiro as saídas, depois as entradas. */
export function movimentosDoPlano(plano: PlanoDeCarteira, ctx: ContextoMovimento): MovimentoCarteira[] {
  return [
    ...plano.encerrar.map((e) => ({ ...ctx, cliente_id: e.cliente_id, usuario_id: e.usuario_id, efeito: 'saiu' as const })),
    ...plano.criar.map((c) => ({ ...ctx, cliente_id: c.cliente_id, usuario_id: c.usuario_id, papel: c.papel, efeito: 'entrou' as const })),
  ];
}
