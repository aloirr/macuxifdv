/**
 * Endereço das miniaturas do catálogo guardadas no armazenamento da plataforma (T-0097 (a); ADR 0010). O pull traz só a
 * referência relativa e autenticada (`/v1/arquivos/<uuid>/miniatura` desde a T-0097 b; `/v1/arquivos/<uuid>` = foto inteira); a tela do Catálogo pede ao shell um endereço que a `Image` abra.
 * O shell baixa os bytes UMA vez com o token da sessão (o `Image` do RN não manda cabeçalho), confere o teto (`bytes_max`),
 * guarda no cache do app e devolve o `file://`. Já baixada (mesmo arquivo e mesma versão) = devolve o arquivo sem rede.
 * Sem sinal, sem sessão, fora do teto ou em falha: `null` (a caixa fica vazia e a lista segue). Puro: a rede e o disco
 * entram por parâmetro (`services/miniaturas.ts`).
 */

/** O que a tela manda (subconjunto de `MiniaturaProduto` do contrato do Catálogo). */
export interface ReferenciaMiniatura {
  arquivo_id?: string | null;
  bytes_max: number;
  versao: string;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROTA_RE = new RegExp(`^/v1/arquivos/(${UUID})(/miniatura)?$`, 'i');

/** Qual rota de arquivos: a miniatura (320 px, T-0097 b) ou a foto inteira (o original). */
export type TipoArquivo = 'miniatura' | 'foto';

export interface ArquivoDaRota {
  id: string;
  tipo: TipoArquivo;
}

/**
 * Id e tipo da rota de arquivos da plataforma (`/v1/arquivos/<id>` ou `/v1/arquivos/<id>/miniatura`); qualquer outro
 * endereço (externo, outra rota) = `null`.
 */
export function arquivoDaMiniatura(url: string): ArquivoDaRota | null {
  const m = ROTA_RE.exec(url.trim());
  return m ? { id: m[1]!.toLowerCase(), tipo: m[2] ? 'miniatura' : 'foto' } : null;
}

/**
 * Nome do arquivo no cache: id + versão + tipo (a foto trocada tem outra versão e outro nome; miniatura e foto inteira do
 * mesmo arquivo não se sobrescrevem). Só caracteres seguros. Sem `.jpg`: o lote guarda PNG e WEBP, e a `Image` lê pelo conteúdo.
 */
export function nomeNoCache(arquivoId: string, versao: string, tipo: TipoArquivo): string {
  const v = versao.replace(/[^A-Za-z0-9-]/g, '').slice(0, 64) || 'v';
  return `${arquivoId}-${v}.${tipo === 'miniatura' ? 'm320' : 'foto'}`;
}

export interface DependenciasResolvedor {
  /** Endereço já gravado no cache com este nome, ou `null`. */
  noCache(nome: string): string | null;
  /** Há sinal e sessão? */
  online(): boolean;
  /** Bytes da rota autenticada até `maxBytes` (`null` = acima do teto ou vazio). Erro = falha (não guarda nada). */
  baixar(rota: string, maxBytes: number, tipo: TipoArquivo): Promise<Uint8Array | null>;
  /** Grava no cache e devolve o endereço `file://`. */
  gravar(nome: string, bytes: Uint8Array): string;
}

/**
 * Resolvedor para `definirResolvedorMiniatura` do Catálogo. Pedidos repetidos do mesmo arquivo enquanto o primeiro baixa
 * esperam o mesmo download (a lista mede de 350 em 350 ms).
 */
export function criarResolvedorMiniatura(d: DependenciasResolvedor): (url: string, m: ReferenciaMiniatura) => Promise<string | null> {
  const emAndamento = new Map<string, Promise<string | null>>();
  return async (url, m) => {
    const arquivo = arquivoDaMiniatura(url);
    if (!arquivo || (m.arquivo_id && m.arquivo_id.toLowerCase() !== arquivo.id)) return null;
    const { id, tipo } = arquivo;
    const nome = nomeNoCache(id, m.versao, tipo);
    const pronto = d.noCache(nome);
    if (pronto) return pronto;
    if (!d.online()) return null;
    const atual = emAndamento.get(nome);
    if (atual) return atual;
    const tarefa = (async () => {
      try {
        const rota = tipo === 'miniatura' ? `/arquivos/${id}/miniatura` : `/arquivos/${id}`;
        const bytes = await d.baixar(rota, m.bytes_max, tipo);
        return bytes ? d.gravar(nome, bytes) : null;
      } catch {
        return null;
      } finally {
        emAndamento.delete(nome);
      }
    })();
    emAndamento.set(nome, tarefa);
    return tarefa;
  };
}
