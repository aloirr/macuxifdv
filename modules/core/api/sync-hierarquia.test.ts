/**
 * T-0214 (ADR 0081 §5.4): superior e gerente herdado chegam ao aparelho pela entidade de pull `usuario_hierarquia`; `usuario` não muda,
 * porque o `UsuarioSyncSchema` do APK v1.0.45 é estrito e recusaria colunas novas.
 */
import { describe, expect, it } from 'vitest';
import { UsuarioHierarquiaSyncSchema, UsuarioSyncSchema } from '../contracts';
import { entidadesCliente } from '../app/lib/entidades-cliente';
import { manifest } from '../manifest';
import { provedoresSyncCore, sqlDoPull, TABELAS_SYNC } from './sync';

const U = '00000000-0000-4000-8000-000000000001';
const linhaUsuario = { id: U, updated_at: '2026-11-30T15:00:00.000000Z', deleted_at: null, external_id: null };

describe('RN-CORE-83/84: entidade de pull usuario_hierarquia', () => {
  it('RN-CORE-83: o schema novo aceita superior e gerente herdado e o do usuário continua estrito (o APK anterior não recebe colunas novas em `usuario`)', () => {
    expect(UsuarioHierarquiaSyncSchema.parse({ ...linhaUsuario, superior_id: U, gerente_id: null })).toMatchObject({ superior_id: U, gerente_id: null });
    expect(UsuarioSyncSchema.safeParse({ ...linhaUsuario, codigo_fdv: null, superior_id: U }).success).toBe(false);
    expect(UsuarioSyncSchema.safeParse(linhaUsuario).success).toBe(true);
  });

  it('RN-CORE-84: a entidade lê da view do banco (superior gravado e gerente herdado), filtra pelos usuários visíveis e vai no manifest e no app', () => {
    const t = TABELAS_SYNC.usuario_hierarquia;
    expect(t.tabela).toMatch(/from core\.v_usuario_hierarquia/);
    expect(t.colunas).toBe('superior_id, gerente_id');
    expect(t.colunaUsuario).toBe('usuario_id');
    const p = provedoresSyncCore.find((x) => x.entidade.nome === 'usuario_hierarquia')!;
    expect(p.escopo).toBe('usuarios');
    expect(p.entidade.direcao).toBe('pull');
    expect(p.receber).toBeUndefined();
    expect(manifest.sync).toContain('usuario_hierarquia');
    expect(entidadesCliente.map((e) => e.nome)).toContain('usuario_hierarquia');
    const desde = { updated_at: '2026-11-01T00:00:00.000000Z', id: U };
    const { sql } = sqlDoPull(t, { ate: '2026-11-30T16:00:00.000Z', desde, limite: 100 } as never, new Set([U]));
    expect(sql).toMatch(/usuario_id = any\(/);
  });

  it('RN-CORE-84: a entidade usuario (APK anterior) segue com as mesmas colunas, sem superior nem gerente', () => {
    expect(TABELAS_SYNC.usuario.colunas).not.toMatch(/superior|gerente/);
  });
});
