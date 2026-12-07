import type { ClienteBanco } from '@macuxi/platform-sdk';
import { completarCnpj } from '@macuxi/comum/documento';
import { describe, expect, it } from 'vitest';
import { FilialCriarSchema, FilialEditarSchema, FilialSchema } from '../contracts';
import { consumidorFilialDoErp, ErroConflitoFilialErp } from './consumidores-erp-filial';
import { rotasDeFiliais } from './filiais';

const CNPJ = completarCnpj('123456780002');
const ID = '0f100000-0000-4000-8000-000000000009';
const MANAUS = '0f100000-0000-4000-8000-000000000001';
const base = { id: ID, codigo: '0004', nome: 'Santarém', cidade: 'Santarém', uf: 'PA', cnpj: CNPJ, logradouro: 'Rua A', numero: '10', bairro: 'Centro', cep: '68005-000' };

interface Chamada {
  sql: string;
  params: unknown[];
}
function banco(linhas: Record<string, unknown>[]) {
  const chamadas: Chamada[] = [];
  const db: ClienteBanco = {
    query: async (sql: string, params: unknown[] = []) => {
      chamadas.push({ sql, params });
      if (/^\s*select/i.test(sql) && /from core\.filial f/.test(sql)) {
        const gravada = chamadas.some((c) => /insert into core\.filial/.test(c.sql)) ? [{ ...linhas[0], id: ID, padrao: false, codigo: '0004' }] : [];
        const rows = /f\.id = \$1/.test(sql) ? [...linhas, ...gravada].filter((l) => l.id === params[0]) : linhas;
        return { rows, rowCount: rows.length } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  };
  return { db, chamadas };
}
const rota = (metodo: string, caminho: string) => rotasDeFiliais.find((r) => r.metodo === metodo && r.caminho === caminho)!;
const ctxRota = (db: ClienteBanco, corpo: unknown, params: unknown = {}) =>
  ({ corpo, params, usuario: { id: 'u' }, requestId: 'r', comTenant: async (fn: (d: ClienteBanco, tx: unknown) => unknown) => fn(db, {}) }) as never;
const filialBanco = (extra: Record<string, unknown> = {}) => ({ id: MANAUS, codigo: '0001', nome: 'Manaus', cidade: 'Manaus', uf: 'AM', padrao: true, ativo: true, external_id: null, clientes_ativos: 0, cnpj: null, logradouro: null, numero: null, complemento: null, bairro: null, cep: null, telefone: null, ...extra });

describe('RN-CORE-39 (T-0159): core.filiais@1 e cadastro com CNPJ e endereço', () => {
  it('RN-CORE-39: o contrato da filial aceita os campos novos como opcionais (filial antiga continua válida)', () => {
    const antiga = { id: MANAUS, codigo: '0001', nome: 'M', cidade: null, uf: null, padrao: true, ativo: true, external_id: null };
    expect(FilialSchema.safeParse(antiga).success).toBe(true);
    expect(FilialSchema.safeParse({ ...antiga, cnpj: CNPJ, logradouro: 'Rua A', numero: '1', complemento: null, bairro: 'B', cep: '69000000', telefone: null }).success).toBe(true);
  });
  it('RN-CORE-39: criar sem CNPJ ou endereço devolve 422 com a mensagem do que falta, sem gravar', async () => {
    const { db, chamadas } = banco([filialBanco()]);
    const corpo = FilialCriarSchema.parse({ ...base, cnpj: undefined, bairro: undefined });
    await expect(rota('POST', 'filiais').executar(ctxRota(db, corpo))).rejects.toMatchObject({ codigo: 'FILIAL_INVALIDA', message: expect.stringContaining('o CNPJ, o bairro') });
    expect(chamadas.some((c) => /insert into core\.filial/.test(c.sql))).toBe(false);
  });
  it('RN-CORE-39: criar com CNPJ de dígito errado é recusado; com tudo certo grava CNPJ e CEP só com dígitos', async () => {
    const { db, chamadas } = banco([filialBanco()]);
    const errado = CNPJ.slice(0, 13) + (CNPJ.endsWith('0') ? '1' : '0');
    await expect(rota('POST', 'filiais').executar(ctxRota(db, FilialCriarSchema.parse({ ...base, cnpj: errado })))).rejects.toMatchObject({ codigo: 'FILIAL_INVALIDA' });
    await rota('POST', 'filiais').executar(ctxRota(db, FilialCriarSchema.parse(base)));
    const ins = chamadas.find((c) => /insert into core\.filial/.test(c.sql))!;
    expect(ins.params).toEqual([ID, '0004', 'Santarém', 'Santarém', 'PA', CNPJ, 'Rua A', '10', null, 'Centro', '68005000', null, null, null, null]);
  });
  it('RN-CORE-39: editar a filial padrão antiga só trocando a situação não exige o cadastro; editar o nome exige', async () => {
    const { db } = banco([filialBanco({ id: ID, padrao: false })]);
    const p = { id: ID };
    await expect(rota('PUT', 'filiais/:id').executar(ctxRota(db, FilialEditarSchema.parse({ nome: 'Novo' }), p))).rejects.toMatchObject({ codigo: 'FILIAL_INVALIDA' });
    await expect(rota('PUT', 'filiais/:id').executar(ctxRota(db, FilialEditarSchema.parse({ ativo: false }), p))).resolves.toBeDefined();
  });
});

describe('RN-CORE-39 (T-0159 / CICLO-02/03): consumidor integracao.filial.atualizado@1 grava CNPJ, reconcilia e recusa conflito formalmente', () => {
  const contexto = (opts: {
    propria?: { id: string; codigo: string; external_id: string | null; cnpj?: string | null } | null;
    doCodigo?: { id: string; codigo: string; external_id: string | null; cnpj?: string | null } | null;
    doCnpj?: { id: string; codigo: string; external_id: string | null; cnpj?: string | null } | null;
  }) => {
    const chamadas: Chamada[] = [];
    const avisos: unknown[] = [];
    const db = {
      query: async (sql: string, params: unknown[] = []) => {
        chamadas.push({ sql, params });
        if (/where external_id = \$1/.test(sql)) return { rows: opts.propria ? [opts.propria] : [], rowCount: opts.propria ? 1 : 0 };
        if (/where codigo = \$1/.test(sql)) return { rows: opts.doCodigo ? [opts.doCodigo] : [], rowCount: opts.doCodigo ? 1 : 0 };
        if (/where cnpj = \$1/.test(sql)) return { rows: opts.doCnpj ? [opts.doCnpj] : [], rowCount: opts.doCnpj ? 1 : 0 };
        return { rows: [], rowCount: 0 };
      },
    };
    return { ctx: { db, log: { warn: (...a: unknown[]) => avisos.push(a) } } as never, chamadas, avisos };
  };
  const evento = (registro: Record<string, unknown>, externalId = 'ERP-ST') =>
    ({ acao: 'atualizado', external_id: externalId, registro: { codigo: '0004', nome: 'Santarém', ...registro } }) as never;

  it('RN-CORE-39: filial nova do ERP entra com CNPJ, endereço e telefone', async () => {
    const { ctx, chamadas } = contexto({});
    await consumidorFilialDoErp.executar(evento({ cidade: 'Santarém', uf: 'PA', cnpj: CNPJ, logradouro: 'Rua A', numero: '10', bairro: 'Centro', cep: '68005-000', telefone: '9330000000' }), ctx);
    const ins = chamadas.find((c) => /insert into core\.filial/.test(c.sql))!;
    expect(ins.params).toEqual(['ERP-ST', '0004', 'Santarém', 'Santarém', 'PA', CNPJ, 'Rua A', '10', null, 'Centro', '68005000', '9330000000', null, null, null]);
  });
  it('RN-CORE-39: filial já existente é atualizada sem apagar o que o ERP não mandou; CNPJ inválido é ignorado com aviso', async () => {
    const { ctx, chamadas, avisos } = contexto({ propria: { id: ID, codigo: '0004', external_id: 'ERP-ST' } });
    await consumidorFilialDoErp.executar(evento({ cnpj: '123', logradouro: 'Rua B' }), ctx);
    const up = chamadas.find((c) => /update core\.filial set external_id/.test(c.sql))!;
    expect(up.sql).toContain('coalesce($7, cnpj)');
    expect(up.params.slice(6)).toEqual([null, 'Rua B', null, null, null, null, null, false, null, false, null, false, null]);
    expect(avisos).toHaveLength(1);
  });
  it('CICLO-02/03 / RN-CORE-39: código já pertencente a outro external_id nunca é descartado em silêncio — lança ErroConflitoFilialErp sem gravar', async () => {
    const { ctx, chamadas, avisos } = contexto({ doCodigo: { id: MANAUS, codigo: '0002', external_id: 'ERP-ANTIGO' } });
    const erro = await consumidorFilialDoErp.executar(evento({ codigo: '0002', nome: 'Filial 02' }, 'ERP-NOVO'), ctx).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroConflitoFilialErp);
    expect(erro).toMatchObject({
      name: 'ErroConflitoFilialErp',
      codigo: 'conflito_filial_erp',
      motivo: 'codigo_ja_em_uso',
      externalId: 'ERP-NOVO',
      codigoFilial: '0002',
      conflitoExternalId: 'ERP-ANTIGO',
    });
    expect(avisos).toHaveLength(0);
    expect(chamadas.some((c) => /^(insert|update)/i.test(c.sql.trim()))).toBe(false);
  });
  it('CICLO-02/03 / RN-CORE-39: conflito de CNPJ com outra filial lança ErroConflitoFilialErp sem expor o CNPJ na mensagem', async () => {
    const { ctx, chamadas } = contexto({ doCnpj: { id: MANAUS, codigo: '0001', external_id: 'ERP-MATRIZ' } });
    const erro = await consumidorFilialDoErp.executar(evento({ codigo: '0002', nome: 'Filial 02', cnpj: CNPJ }, 'ERP-NOVO'), ctx).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroConflitoFilialErp);
    expect(erro).toMatchObject({ name: 'ErroConflitoFilialErp', motivo: 'cnpj_ja_em_uso', conflitoExternalId: 'ERP-MATRIZ' });
    expect((erro as Error).message).not.toContain(CNPJ);
    expect(chamadas.some((c) => /^(insert|update)/i.test(c.sql.trim()))).toBe(false);
  });
  it('CICLO-02/03 / RN-CORE-39: filial existente com external_id nulo é reconciliada deterministicamente adotando o external_id', async () => {
    const { ctx, chamadas } = contexto({ doCodigo: { id: MANAUS, codigo: '0002', external_id: null } });
    await consumidorFilialDoErp.executar(evento({ codigo: '0002', nome: 'Filial 02' }, 'ERP-0002'), ctx);
    const up = chamadas.find((c) => /update core\.filial set external_id/.test(c.sql))!;
    expect(up.params.slice(0, 4)).toEqual([MANAUS, 'ERP-0002', '0002', 'Filial 02']);
  });
  it('CICLO-02/03 / RN-CORE-39: filial legada com outro external_id é reconciliada por mesmo código + mesmo CNPJ válido (mesmo formatado)', async () => {
    const legada = { id: ID, codigo: '0002', external_id: 'FIL-BV', cnpj: '11222333000181' };
    const { ctx, chamadas } = contexto({ doCodigo: legada, doCnpj: legada });
    await consumidorFilialDoErp.executar(evento({ codigo: '0002', nome: 'Filial Boa Vista', cnpj: '11.222.333/0001-81' }, 'ERP-FIL-0002'), ctx);
    const up = chamadas.find((c) => /update core\.filial set external_id/.test(c.sql))!;
    expect(up.params.slice(0, 4)).toEqual([ID, 'ERP-FIL-0002', '0002', 'Filial Boa Vista']);
    expect(up.params[6]).toBe('11222333000181');
  });
});

