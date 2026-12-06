/**
 * Consultas online da ficha (T-0186, P15 e P17): lista de notas, detalhe da NF e documentos vêm do servidor e NÃO ficam guardados no
 * aparelho (nem a NF, nem o arquivo). Só leitura (GET). A API revalida licença, perfil, carteira e permissão do documento.
 * Falha de rede ou de servidor vira mensagem em português com a ação seguinte ("Tentar de novo").
 */
import {
  CarteiraClienteRespostaSchema,
  DocumentoAbrirRespostaSchema,
  DocumentosRespostaSchema,
  HistoricoNfRespostaSchema,
  NotaDetalheSchema,
  ROTAS_CLIENTE360_V2,
  type CarteiraClienteResposta,
  type DocumentoAbrirResposta,
  type DocumentosResposta,
  type HistoricoNfResposta,
  type NotaDetalhe,
} from '../../contracts';
import type { ClienteHttp } from './http';

const rota = (modelo: string, valores: Record<string, string>): string => `/core/${modelo.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(valores[k] ?? ''))}`;

export interface FalhaOnline {
  /** `true` = sem conexão ou servidor fora: "Sem internet". */
  semInternet: boolean;
  mensagem: string;
}

export const FALHA_SEM_INTERNET: FalhaOnline = { semInternet: true, mensagem: 'Sem internet' };

/** Sem conexão: texto da folha ("Sem internet" + "Tentar de novo"). Resposta recusada pela API: a mensagem dela, em português. */
export function falhaDaConsulta(e: unknown): FalhaOnline {
  const x = e as { status?: unknown; message?: unknown; code?: unknown } | null;
  const status = typeof x?.status === 'number' ? x.status : null;
  if (status === 403 || status === 404) {
    const msg = typeof x?.message === 'string' && x.message.trim() ? x.message : 'Sem permissão para ver este item.';
    return { semInternet: false, mensagem: msg };
  }
  return FALHA_SEM_INTERNET;
}

export async function buscarNotas(
  http: ClienteHttp,
  clienteId: string,
  q: { de?: string; ate?: string; periodo?: '30d' | '90d' | '180d' | '12m' | 'todas'; busca?: string; incluir_itens?: boolean; limite?: number },
): Promise<HistoricoNfResposta> {
  const query: Record<string, string | number | undefined> = { limite: q.limite ?? 200 };
  if (q.de !== undefined) query.de = q.de;
  if (q.ate !== undefined) query.ate = q.ate;
  if (q.periodo !== undefined) query.periodo = q.periodo;
  if (q.busca !== undefined) query.busca = q.busca;
  if (q.incluir_itens !== undefined) query.incluir_itens = q.incluir_itens ? 'true' : 'false';
  const bruto = await http.get<unknown>(rota(ROTAS_CLIENTE360_V2.notas, { id: clienteId }), query);
  return HistoricoNfRespostaSchema.parse(bruto);
}

/** P17: o toque na linha busca a NF. Nada é gravado. */
export async function buscarNota(http: ClienteHttp, clienteId: string, notaId: string): Promise<NotaDetalhe> {
  return NotaDetalheSchema.parse(await http.get<unknown>(rota(ROTAS_CLIENTE360_V2.nota, { id: clienteId, nota_id: notaId })));
}

export async function buscarDocumentos(http: ClienteHttp, clienteId: string): Promise<DocumentosResposta> {
  return DocumentosRespostaSchema.parse(await http.get<unknown>(rota(ROTAS_CLIENTE360_V2.documentos, { id: clienteId })));
}

/** P15: só visualizar. A API devolve o arquivo a abrir no visualizador do shell, sem salvar. */
export async function buscarDocumento(http: ClienteHttp, clienteId: string, documentoId: string): Promise<DocumentoAbrirResposta> {
  return DocumentoAbrirRespostaSchema.parse(await http.get<unknown>(rota(ROTAS_CLIENTE360_V2.documento, { id: clienteId, documento_id: documentoId })));
}

/** Só no Gestão: quem atende o cliente. Nome e telefone vêm do servidor a cada abertura e não ficam guardados (T-0168). */
export async function buscarCarteiraDoCliente(http: ClienteHttp, clienteId: string): Promise<CarteiraClienteResposta> {
  return CarteiraClienteRespostaSchema.parse(await http.get<unknown>(rota(ROTAS_CLIENTE360_V2.carteira, { id: clienteId })));
}
