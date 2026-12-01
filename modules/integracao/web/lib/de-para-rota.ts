/**
 * Janela do De-para na URL e rascunho do formulário (T-0213; RN-INT-08): `?editar=<id>`, `?novo=1` e `?novo=1&de=<id>` (Duplicar),
 * mais `&macuxi=<código>` quando o "Cadastrar" do alerta de pedido retido abre o novo já com a condição. Quem recarrega ou
 * compartilha o link vê a mesma janela. Funções puras; o hook que liga ao navegador está em `use-rota-de-para.ts`.
 */
import { Uuid, type Mapeamento, type MapeamentoItem } from '../../contracts';

export interface RotaDePara {
  modo: 'lista' | 'novo' | 'editar';
  /** `?editar=`: o de-para em edição. */
  id: string;
  /** `?de=`: o de-para copiado no Duplicar. */
  de: string;
  /** `?macuxi=`: código do Macuxi já preenchido (alerta de pedido retido). */
  macuxi: string;
}

export const ROTA_LISTA: RotaDePara = { modo: 'lista', id: '', de: '', macuxi: '' };

const PARAMETROS = ['editar', 'novo', 'de', 'macuxi'] as const;
const CODIGO_MAX = 60;

const uuid = (v: string | null): string => (v && Uuid.safeParse(v).success ? v : '');

export function lerRotaDePara(busca: string): RotaDePara {
  const p = new URLSearchParams(busca);
  const id = uuid(p.get('editar'));
  if (id) return { modo: 'editar', id, de: '', macuxi: '' };
  if (p.get('novo') !== '1') return ROTA_LISTA;
  const macuxi = (p.get('macuxi') ?? '').trim();
  return { modo: 'novo', id: '', de: uuid(p.get('de')), macuxi: macuxi.length <= CODIGO_MAX ? macuxi : '' };
}

/** Grava a rota na busca atual, sem tirar os parâmetros de quem monta a página. */
export function buscaDaRotaDePara(rota: RotaDePara, buscaAtual = ''): string {
  const p = new URLSearchParams(buscaAtual);
  for (const k of PARAMETROS) p.delete(k);
  if (rota.modo === 'editar') p.set('editar', rota.id);
  if (rota.modo === 'novo') {
    p.set('novo', '1');
    if (rota.de) p.set('de', rota.de);
    if (rota.macuxi) p.set('macuxi', rota.macuxi);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** URL com a rota (caminho + busca) ou `null` quando ela já está assim. */
export function urlComRotaDePara(rota: RotaDePara, local: { pathname: string; search: string }): string | null {
  const busca = buscaDaRotaDePara(rota, local.search);
  return busca === local.search ? null : `${local.pathname}${busca}`;
}

/** Editar: o item como está gravado. */
export const itemParaRascunho = (m: MapeamentoItem): Mapeamento => ({ tipo: m.tipo, codigo_erp: m.codigo_erp, codigo_macuxi: m.codigo_macuxi, descricao: m.descricao ?? '', ativo: m.ativo });

/** Novo: vazio, em Condição de pagamento (a entidade do alerta de pedido retido); `codigoMacuxi` vem do "Cadastrar" do alerta. */
export const rascunhoNovo = (codigoMacuxi = ''): Mapeamento => ({ tipo: 'condicao_pagamento', codigo_erp: '', codigo_macuxi: codigoMacuxi, descricao: '', ativo: true });

/** Duplicar: copia a entidade e a descrição e zera os códigos (o par entidade + código Macuxi ativo não pode repetir); nasce ativo. */
export const rascunhoDeDuplicar = (m: MapeamentoItem): Mapeamento => ({ tipo: m.tipo, codigo_erp: '', codigo_macuxi: '', descricao: m.descricao ?? '', ativo: true });

/** Há alteração não salva? Espaço nas pontas não conta (a gravação apara). */
export function alteradoDePara(inicial: Mapeamento, atual: Mapeamento): boolean {
  const norma = (m: Mapeamento) => [m.tipo, m.codigo_erp.trim(), m.codigo_macuxi.trim(), (m.descricao ?? '').trim(), m.ativo].join('\u0000');
  return norma(inicial) !== norma(atual);
}

export function filtrarMapeamentos(itens: readonly MapeamentoItem[], entidade: string, busca: string): MapeamentoItem[] {
  const b = busca.trim().toLowerCase();
  return itens.filter((m) => (!entidade || m.tipo === entidade) && (!b || [m.codigo_macuxi, m.codigo_erp, m.descricao ?? ''].some((t) => t.toLowerCase().includes(b))));
}

/**
 * RN-INT-08: o código do Macuxi não repete em par ativo da mesma entidade. Devolve o de-para ativo que já usa o código (de outro
 * código do ERP), ou `undefined`. `codigoErpAtual` é o do próprio de-para em edição (não conta contra si).
 */
export function parAtivoDoMacuxi(existentes: readonly MapeamentoItem[], tipo: string, codigoMacuxi: string, codigoErpAtual = ''): MapeamentoItem | undefined {
  const c = codigoMacuxi.trim();
  return c ? existentes.find((m) => m.tipo === tipo && m.ativo && m.codigo_macuxi === c && m.codigo_erp !== codigoErpAtual) : undefined;
}

/** Aviso depois de gravar: "De-para salvo" e, quando a gravação liberou pedidos retidos, quantos seguiram para o ERP (RN-INT-08). */
export function avisoDeParaSalvo(pedidosLiberados: number): string {
  const base = 'De-para salvo';
  if (pedidosLiberados <= 0) return base;
  return `${base}. ${pedidosLiberados} ${pedidosLiberados === 1 ? 'pedido seguiu' : 'pedidos seguiram'} para o ERP.`;
}
