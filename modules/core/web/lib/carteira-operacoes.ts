/**
 * "Transferir carteira" e o histórico da carteira no BKO (T-0214, ADR 0081; RN-CORE-86, 87, 90): funções puras, sem React e sem rede.
 * A janela única tem três operações (Transferir, Acrescentar, Retirar), prévia e o número de clientes no botão. Quem decide quem
 * pode ser movido é a API (RN-CORE-90); a tela só lista o que ela devolve. Textos: docs/design/T-0214/README.md §5, §6 e §8.
 */
import { BOM_CSV, celulaCsv } from '@macuxi/comum/csv';
import { type HistoricoCarteiraItem, type OperacaoCarteira, type PapelCarteira, type ResultadoOperacaoCarteira } from '../../contracts';
import { compararPtBr } from '@macuxi/comum/ordem';

/** As três operações vêm do contrato (`OperacaoCarteira['tipo']`): a tela não redeclara a lista. */
export type TipoDeOperacao = OperacaoCarteira['tipo'];

const ROTULO_DA_OPERACAO: Readonly<Record<TipoDeOperacao, string>> = { transferir: 'Transferir', acrescentar: 'Acrescentar', retirar: 'Retirar' };
/** Em ordem de tela: Transferir, Acrescentar, Retirar. */
export const OPERACOES: ReadonlyArray<{ id: TipoDeOperacao; rotulo: string }> = (['transferir', 'acrescentar', 'retirar'] as const).map((id) => ({ id, rotulo: ROTULO_DA_OPERACAO[id] }));

const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

/** "Transferir 212 clientes", "Acrescentar 3 clientes", "Retirar 1 cliente"; sem clientes, sem número. */
export function rotuloDoBotao(op: TipoDeOperacao, n: number): string {
  const verbo = ROTULO_DA_OPERACAO[op];
  return n > 0 ? `${verbo} ${n} ${plural(n, 'cliente', 'clientes')}` : `${verbo} clientes`;
}

/** "212 clientes", "1 cliente". */
export const rotuloDeClientes = (n: number): string => `${n} ${plural(n, 'cliente', 'clientes')}`;

/** Parâmetros › Carteira já filtrada pelo vendedor ou promotor (a rota é do menu: `/parametros/carteira`, spec §2). */
export const rotaDaCarteira = (usuarioId: string, aba: 'clientes' | 'historico' = 'clientes'): string => `/parametros/carteira?usuario=${usuarioId}${aba === 'historico' ? '&aba=historico' : ''}`;

/** "Todos (212)" ou "Escolher". */
export const rotuloDeTodos = (n: number): string => `Todos (${n})`;

export interface EstadoDaOperacao {
  op: TipoDeOperacao;
  /** Quantos clientes a operação leva (todos ou os marcados). */
  clientes: number;
  /** Destino escolhido ("Para"); exigido em Transferir. */
  paraId: string;
  gravando: boolean;
}

/** O botão fica desligado enquanto falta escolha: nenhum cliente, ou sem "Para" ao transferir. */
export function botaoDesligado(e: EstadoDaOperacao): boolean {
  if (e.gravando || e.clientes === 0) return true;
  return e.op === 'transferir' && e.paraId === '';
}

export interface VendedorOuPromotor {
  id: string;
  name: string;
}

/**
 * "Para": só o nome, só do mesmo papel da origem e sem a própria origem. `permitidos` já vem recortado pela API (equipe de quem está
 * logado, RN-CORE-90); a tela não conta nem avisa o que ficou de fora.
 */
export function opcoesDoPara(permitidos: readonly VendedorOuPromotor[], papeis: Readonly<Record<string, PapelCarteira>>, origemId: string, papel: PapelCarteira): VendedorOuPromotor[] {
  return permitidos.filter((p) => p.id !== origemId && (papeis[p.id] ?? 'vendedor') === papel).sort((a, b) => compararPtBr(a.name, b.name));
}

/** Operação para a API (`/previa` e `/movimentos`); `id` gerado no navegador (reenvio idempotente). */
export function corpoDaOperacao(e: {
  id: string;
  op: TipoDeOperacao;
  papel: PapelCarteira;
  origemId: string;
  paraId: string;
  /** `null` = todos os clientes da carteira de origem. */
  clienteIds: readonly string[] | null;
}): OperacaoCarteira {
  const ids = e.clienteIds ? { ids: [...e.clienteIds] } : { todos: true as const };
  if (e.op === 'transferir') return { id: e.id, tipo: 'transferir', papel: e.papel, de_usuario_id: e.origemId, para_usuario_id: e.paraId, clientes: ids };
  if (e.op === 'retirar') return { id: e.id, tipo: 'retirar', papel: e.papel, de_usuario_id: e.origemId, clientes: ids };
  // Acrescentar sempre leva uma lista; o destino é o dono da janela
  return { id: e.id, tipo: 'acrescentar', papel: e.papel, para_usuario_id: e.origemId, clientes: { ids: [...(e.clienteIds ?? [])] } };
}

/** O aviso ao gravar (o rodapé da tela): "212 clientes transferidos para Júlia Nunes", "3 clientes acrescentados", "12 clientes retirados". */
export function avisoDoResultado(op: TipoDeOperacao, afetados: number, paraNome = ''): string {
  if (op === 'transferir') return `${afetados} ${plural(afetados, 'cliente transferido', 'clientes transferidos')}${paraNome ? ` para ${paraNome}` : ''}`;
  if (op === 'acrescentar') return `${afetados} ${plural(afetados, 'cliente acrescentado', 'clientes acrescentados')}`;
  return `${afetados} ${plural(afetados, 'cliente retirado', 'clientes retirados')}`;
}

/**
 * RN-CORE-86: quantos clientes de fato mudam. Com a prévia da API, é o `afetados` dela (quem já está no destino ou fora do escopo não
 * conta); sem a prévia ainda, o que foi selecionado. O botão e o aviso ao gravar dizem o mesmo número.
 */
export const clientesQueMudam = (selecionados: number, previa: Pick<ResultadoOperacaoCarteira, 'afetados'> | null | undefined): number => (previa ? previa.afetados : selecionados);

// ---------- histórico ----------

export const ROTULO_OPERACAO_HISTORICO: Readonly<Record<HistoricoCarteiraItem['operacao'], string>> = {
  transferir: 'Transferido',
  acrescentar: 'Acrescentado',
  retirar: 'Retirado',
  vincular: 'Acrescentado',
  desvincular: 'Retirado',
  erp: 'Pelo ERP',
  csv: 'Por planilha',
  migracao: 'Migração',
};

/** "Por": a pessoa, ou "Integração" quando veio do ERP, de planilha ou do sistema. */
export const porDoHistorico = (i: Pick<HistoricoCarteiraItem, 'autor_nome' | 'origem'>): string => i.autor_nome ?? (i.origem === 'bko' ? '—' : 'Integração');

export interface LinhaDoHistorico {
  chave: string;
  cliente: string;
  quando: string;
  operacao: string;
  /** "de Júlia Nunes", "para Otávio Reis" ou "—" (só com um vendedor no filtro). */
  outroVendedor: string;
  /** Sem vendedor no filtro: as duas pontas. */
  de: string;
  para: string;
  por: string;
}

/**
 * Cada movimento do banco é uma ponta (`efeito` entrou ou saiu). Une as pontas da mesma operação e cliente. Com `usuarioId` (vendedor
 * no filtro), a linha é a ponta dele e "Outro vendedor" vem da API (`outro_usuario_nome`), com a direção. Sem a outra ponta, "—".
 */
export function linhasDoHistorico(itens: readonly HistoricoCarteiraItem[], usuarioId: string, formatarData: (iso: string) => string): LinhaDoHistorico[] {
  const pontas = new Map<string, { entrou?: HistoricoCarteiraItem; saiu?: HistoricoCarteiraItem }>();
  for (const i of itens) {
    const k = `${i.operacao_id}:${i.cliente_id}`;
    const p = pontas.get(k) ?? {};
    p[i.efeito] = i;
    pontas.set(k, p);
  }
  const base = (i: HistoricoCarteiraItem) => ({ cliente: i.cliente_nome ?? '—', quando: formatarData(i.ocorrido_em), operacao: ROTULO_OPERACAO_HISTORICO[i.operacao] });
  if (usuarioId) {
    return itens
      .filter((i) => i.usuario_id === usuarioId)
      .map((i) => {
        const outro = i.outro_usuario_nome ? `${i.efeito === 'entrou' ? 'de' : 'para'} ${i.outro_usuario_nome}` : '—';
        return { chave: i.id, ...base(i), outroVendedor: outro, de: '', para: '', por: porDoHistorico(i) };
      });
  }
  // sem filtro: uma linha por operação e cliente (a ponta que entrou ou a que saiu), com De e Para
  return [...pontas.entries()].map(([chave, p]) => {
    const ref = (p.entrou ?? p.saiu)!;
    return { chave, ...base(ref), outroVendedor: '', de: p.saiu?.usuario_nome ?? '—', para: p.entrou?.usuario_nome ?? '—', por: porDoHistorico(ref) };
  });
}

/** CSV do histórico (ponto e vírgula, Excel pt-BR), com as colunas da tela. */
export function csvDoHistorico(linhas: readonly LinhaDoHistorico[], comVendedor: boolean): string {
  const cab = comVendedor ? ['Cliente', 'Quando', 'Operação', 'Outro vendedor', 'Por'] : ['Cliente', 'Quando', 'Operação', 'De', 'Para', 'Por'];
  const corpo = linhas.map((l) => (comVendedor ? [l.cliente, l.quando, l.operacao, l.outroVendedor, l.por] : [l.cliente, l.quando, l.operacao, l.de, l.para, l.por]).map(celulaCsv).join(';'));
  return BOM_CSV + `${[cab.map(celulaCsv).join(';'), ...corpo].join('\r\n')}\r\n`;
}

export const PERIODOS_DO_HISTORICO = [
  { dias: 7, rotulo: 'Últimos 7 dias' },
  { dias: 30, rotulo: 'Últimos 30 dias' },
  { dias: 90, rotulo: 'Últimos 90 dias' },
] as const;
export const PERIODO_PADRAO_DO_HISTORICO = 30;

/** Primeiro dia (AAAA-MM-DD) de "Últimos N dias", contando o dia de hoje. */
export function inicioDoPeriodo(hoje: string, dias: number): string {
  const d = new Date(`${hoje}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (dias - 1));
  return d.toISOString().slice(0, 10);
}
