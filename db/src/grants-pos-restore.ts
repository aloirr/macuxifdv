/**
 * Rotina oficial e idempotente de reaplicação de GRANTs pós-restore (BD-02).
 * Dono: banco-dados.
 *
 * Lê o SQL oficial em `db/sql/reaplicar-grants-pos-restore.sql` (o mesmo arquivo
 * consumido diretamente por `psql -f` no `dbctl-servidor.mjs`) e executa via conexão admin.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ClientBase } from 'pg';
import { PASTA_DB } from './config';

/** Caminho absoluto estável do script SQL oficial de reaplicação de GRANTs pós-restore. */
export const CAMINHO_SQL_REAPLICAR_GRANTS = join(PASTA_DB, 'sql', 'reaplicar-grants-pos-restore.sql');

/** Carrega o conteúdo SQL oficial de reaplicação de GRANTs pós-restore. */
export function lerSqlReaplicarGrantsPosRestore(): string {
  return readFileSync(CAMINHO_SQL_REAPLICAR_GRANTS, 'utf8');
}

/**
 * Executa a rotina oficial e idempotente de reaplicação de GRANTs pós-restore no banco atual.
 * Deve ser chamada com a conexão admin (dono dos objetos/migrador), após `pg_restore --no-owner --no-privileges`.
 */
export async function reaplicarGrantsPosRestore(admin: ClientBase): Promise<void> {
  const sql = lerSqlReaplicarGrantsPosRestore();
  await admin.query(sql);
}
