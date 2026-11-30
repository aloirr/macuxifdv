/**
 * Expurgo dos bytes dos arquivos descartados (T-0200, RN-CORE-81; desenho `docs/desenho/fotos-cliente.md` §4.3), no worker.
 *
 * - O módulo descarta a linha de `plataforma.arquivo` na transação do comando (`tx.descartarArquivos`, `deleted_at = now()`);
 *   aqui só entram linhas já confirmadas: bytes de transação em curso nunca são apagados.
 * - `plataforma.arquivos_descartados(p_limite)` (migração 0110, SECURITY DEFINER, EXECUTE só ao `macuxi_worker`) devolve o lote
 *   (só a foto do cliente nesta versão), mais antigos primeiro; para cada um remove o original e a miniatura (`.m320.jpg`).
 *   Objeto inexistente conta como removido (as portas de disco e S3 já tratam). Falha numa chave não para o lote: a linha
 *   fica para o próximo laço. No fim, `plataforma.marcar_bytes_removidos(p_ids)` grava `bytes_removidos_em`.
 * - Sem a função no banco (0110 ainda não aplicada), o worker não liga o laço (`SQL_EXISTE_EXPURGO_ARQUIVOS`).
 * - Log: só contagens; nunca id, chave nem tenant.
 */
import type { ArmazenamentoArquivos } from './arquivos';
import { chaveDaMiniatura } from './miniatura';

export const LOTE_EXPURGO_ARQUIVOS = 200;
/** A cada 10 min (`MACUXI_EXPURGO_ARQUIVOS_MS`; 0 desliga); o 1º ciclo roda na subida do worker. */
export const INTERVALO_EXPURGO_ARQUIVOS_MS = 10 * 60_000;

export const SQL_ARQUIVOS_DESCARTADOS = 'select id, tenant_id, chave from plataforma.arquivos_descartados($1::int)';
export const SQL_MARCAR_BYTES_REMOVIDOS = 'select plataforma.marcar_bytes_removidos($1::uuid[]) as marcados';
export const SQL_EXISTE_EXPURGO_ARQUIVOS = "select to_regprocedure('plataforma.arquivos_descartados(integer)') is not null as ok";

export interface ResumoExpurgoArquivos {
  removidos: number;
  falhas: number;
}

type Consulta = { query(sql: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };

/** Chaves a remover de um arquivo: o original e, se for imagem com miniatura possível, a `.m320.jpg`. */
export function chavesDoArquivo(chave: string): string[] {
  try {
    return [chave, chaveDaMiniatura(chave)];
  } catch {
    return [chave]; // ex.: parte de ZIP (não tem miniatura)
  }
}

/** Uma rodada: um lote de até `limite` descartados. */
export async function expurgarArquivos(
  pool: Consulta,
  armazenamento: Pick<ArmazenamentoArquivos, 'remover'>,
  limite = LOTE_EXPURGO_ARQUIVOS,
): Promise<ResumoExpurgoArquivos> {
  const { rows } = await pool.query(SQL_ARQUIVOS_DESCARTADOS, [limite]);
  const ok: string[] = [];
  let falhas = 0;
  for (const l of rows) {
    const id = String(l.id);
    const chave = String(l.chave);
    try {
      for (const c of chavesDoArquivo(chave)) await armazenamento.remover(c);
      ok.push(id);
    } catch {
      falhas += 1; // tenta de novo no próximo laço
    }
  }
  if (ok.length > 0) await pool.query(SQL_MARCAR_BYTES_REMOVIDOS, [ok]);
  return { removidos: ok.length, falhas };
}
