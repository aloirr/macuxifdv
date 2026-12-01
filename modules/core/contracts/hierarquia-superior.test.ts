import { describe, expect, it } from 'vitest';
import { CarteiraTransferidaSchema, HistoricoCarteiraQuerySchema, OperacaoCarteiraSchema, ResultadoOperacaoCarteiraSchema } from './carteira-movimento';
import {
  AcessoDoUsuarioSchema,
  HierarquiaDoUsuarioSaidaSchema,
  SuperioresPossiveisQuerySchema,
  UsuarioHierarquiaAlteradaSchema,
  UsuarioHierarquiaSyncSchema,
} from './hierarquia-superior';
import { UsuarioSyncSchema } from './sync';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('contratos da T-0214 (RN-CORE-83 a RN-CORE-90)', () => {
  it('RN-CORE-86: a operação de carteira é discriminada por tipo e limita a lista a 5.000 clientes', () => {
    const base = { id: u(1), papel: 'vendedor', de_usuario_id: u(2), para_usuario_id: u(3) };
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { todos: true } }).success).toBe(true);
    expect(OperacaoCarteiraSchema.safeParse({ id: u(1), tipo: 'acrescentar', papel: 'vendedor', para_usuario_id: u(3), clientes: { todos: true } }).success).toBe(false);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { ids: Array.from({ length: 5001 }, (_, i) => u(1000 + i)) } }).success).toBe(false);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { ids: [] } }).success).toBe(false);
    expect(OperacaoCarteiraSchema.safeParse({ ...base, tipo: 'transferir', clientes: { todos: true }, extra: 1 }).success).toBe(false);
  });
  it('RN-CORE-86: resultado e histórico', () => {
    expect(ResultadoOperacaoCarteiraSchema.safeParse({ id: u(1), afetados: 2, ignorados: [{ cliente_id: u(5), motivo: 'carteira_do_erp' }] }).success).toBe(true);
    expect(ResultadoOperacaoCarteiraSchema.safeParse({ id: u(1), afetados: 2, ignorados: [{ cliente_id: u(5), motivo: 'x' }] }).success).toBe(false);
    expect(HistoricoCarteiraQuerySchema.parse({}).limite).toBe(50);
    expect(HistoricoCarteiraQuerySchema.safeParse({ limite: '201' }).success).toBe(false);
  });
  it('RN-CORE-86: evento core.carteira.transferida@1', () => {
    const ok = { operacao_id: u(1), tipo: 'transferir', papel: 'vendedor', de_usuario_id: u(2), para_usuario_id: u(3), cliente_ids: [u(4)], origem: 'bko', ocorrida_em: '2026-11-30T20:00:00.000Z' };
    expect(CarteiraTransferidaSchema.safeParse(ok).success).toBe(true);
    expect(CarteiraTransferidaSchema.safeParse({ ...ok, origem: 'erp' }).success).toBe(false);
  });
  it('RN-CORE-83 e RN-CORE-84: evento core.usuario.hierarquia_alterada@1 e consulta core.hierarquia_do_usuario@1', () => {
    const ok = { usuario_id: u(1), superior_id: u(2), gerente_id: u(3), superior_anterior_id: null, gerente_anterior_id: null, origem: 'erp', alterado_em: '2026-11-30T20:00:00.000Z' };
    expect(UsuarioHierarquiaAlteradaSchema.safeParse(ok).success).toBe(true);
    expect(UsuarioHierarquiaAlteradaSchema.safeParse({ ...ok, origem: 'api' }).success).toBe(false);
    expect(HierarquiaDoUsuarioSaidaSchema.safeParse({ usuario_id: u(1), cargo: null, superior_id: null, supervisor_id: null, gerente_id: null }).success).toBe(true);
  });
  it('RN-CORE-83 e RN-CORE-85: consulta de superiores possíveis e acesso', () => {
    expect(SuperioresPossiveisQuerySchema.safeParse({ cargo: 'vendedor' }).success).toBe(true);
    expect(SuperioresPossiveisQuerySchema.safeParse({ cargo: 'dono' }).success).toBe(false);
    expect(AcessoDoUsuarioSchema.safeParse({ acessa_sistema: false }).success).toBe(true);
  });
  it('sync compatível com o APK anterior: o schema estrito de `usuario` recusa as colunas novas, por isso vão na entidade usuario_hierarquia', () => {
    const linha = { id: u(1), updated_at: '2026-11-30T20:00:00.000Z', deleted_at: null, external_id: null, superior_id: u(2), gerente_id: u(3) };
    const antiga = { id: linha.id, updated_at: linha.updated_at, deleted_at: null, external_id: null };
    expect(UsuarioSyncSchema.safeParse({ ...antiga, superior_id: u(2) }).success).toBe(false);
    expect(UsuarioSyncSchema.safeParse(antiga).success).toBe(true);
    expect(UsuarioHierarquiaSyncSchema.safeParse(linha).success).toBe(true);
  });
});
