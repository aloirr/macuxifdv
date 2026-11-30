import { describe, expect, it } from 'vitest';
import {
  chavesDoArquivo,
  expurgarArquivos,
  LOTE_EXPURGO_ARQUIVOS,
  SQL_ARQUIVOS_DESCARTADOS,
  SQL_MARCAR_BYTES_REMOVIDOS,
} from './expurgo-arquivos';

const T1 = '00000000-0000-4000-8000-000000000001';
const A1 = '00000000-0000-4000-8000-0000000000a1';
const A2 = '00000000-0000-4000-8000-0000000000a2';
const A3 = '00000000-0000-4000-8000-0000000000a3';
const chave = (id: string) => `${T1}/core/2026-11/${id}.jpg`;

function poolFalso(lote: { id: string; tenant_id: string; chave: string }[]) {
  const chamadas: { sql: string; params: unknown[] }[] = [];
  return {
    chamadas,
    async query(sql: string, params: unknown[]) {
      chamadas.push({ sql, params });
      if (sql === SQL_ARQUIVOS_DESCARTADOS) return { rows: lote };
      if (sql === SQL_MARCAR_BYTES_REMOVIDOS) return { rows: [{ marcados: (params[0] as string[]).length }] };
      throw new Error(`sql inesperado: ${sql}`);
    },
  };
}

/** Armazenamento falso: guarda o que existe; `falhar` lança na remoção daquela chave. */
function armazenamentoFalso(existentes: string[], falhar: string[] = []) {
  const objetos = new Set(existentes);
  const removidas: string[] = [];
  return {
    objetos,
    removidas,
    async remover(c: string) {
      if (falhar.includes(c)) throw new Error('rede fora');
      removidas.push(c);
      objetos.delete(c); // inexistente: sem erro, como o disco (`rm force`) e o S3 (404)
    },
  };
}

describe('expurgo dos bytes dos arquivos descartados (T-0200, RN-CORE-81; desenho fotos-cliente §4.3)', () => {
  it('RN-CORE-81: remove o original e a miniatura e marca bytes_removidos_em só dos removidos', async () => {
    const pool = poolFalso([{ id: A1, tenant_id: T1, chave: chave(A1) }]);
    const arm = armazenamentoFalso([chave(A1), `${T1}/core/2026-11/${A1}.m320.jpg`]);
    const r = await expurgarArquivos(pool, arm);
    expect(r).toEqual({ removidos: 1, falhas: 0 });
    expect(arm.objetos.size).toBe(0);
    expect(pool.chamadas[0]).toEqual({ sql: SQL_ARQUIVOS_DESCARTADOS, params: [LOTE_EXPURGO_ARQUIVOS] });
    expect(pool.chamadas[1]).toEqual({ sql: SQL_MARCAR_BYTES_REMOVIDOS, params: [[A1]] });
  });

  it('RN-CORE-81: objeto inexistente (miniatura nunca gerada, ou já removido) conta como removido', async () => {
    const pool = poolFalso([{ id: A2, tenant_id: T1, chave: chave(A2) }]);
    const arm = armazenamentoFalso([]);
    expect(await expurgarArquivos(pool, arm)).toEqual({ removidos: 1, falhas: 0 });
    expect(pool.chamadas[1]?.params).toEqual([[A2]]);
  });

  it('RN-CORE-81: falha numa chave não para o lote; a linha que falhou fica para o próximo laço', async () => {
    const pool = poolFalso([
      { id: A1, tenant_id: T1, chave: chave(A1) },
      { id: A2, tenant_id: T1, chave: chave(A2) },
      { id: A3, tenant_id: T1, chave: chave(A3) },
    ]);
    const arm = armazenamentoFalso([chave(A1), chave(A2), chave(A3)], [chave(A2)]);
    expect(await expurgarArquivos(pool, arm)).toEqual({ removidos: 2, falhas: 1 });
    expect(pool.chamadas[1]?.params).toEqual([[A1, A3]]);
    expect(arm.objetos.has(chave(A2))).toBe(true);
  });

  it('lote vazio: não marca nada', async () => {
    const pool = poolFalso([]);
    expect(await expurgarArquivos(pool, armazenamentoFalso([]))).toEqual({ removidos: 0, falhas: 0 });
    expect(pool.chamadas).toHaveLength(1);
  });

  it('o resumo do log só tem contagens (sem id, chave nem tenant)', async () => {
    const pool = poolFalso([{ id: A1, tenant_id: T1, chave: chave(A1) }]);
    const r = await expurgarArquivos(pool, armazenamentoFalso([]));
    expect(Object.keys(r).sort()).toEqual(['falhas', 'removidos']);
    expect(JSON.stringify(r)).not.toContain(A1);
    expect(JSON.stringify(r)).not.toContain(T1);
  });

  it('chave sem miniatura possível (ex.: parte de ZIP) remove só o original', () => {
    expect(chavesDoArquivo(`${T1}/catalogo/2026-11/${A1}.p001.zip`)).toEqual([`${T1}/catalogo/2026-11/${A1}.p001.zip`]);
    expect(chavesDoArquivo(chave(A1))).toEqual([chave(A1), `${T1}/core/2026-11/${A1}.m320.jpg`]);
  });
});
