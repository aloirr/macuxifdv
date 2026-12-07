import type { ClienteBanco } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import {
  aplicarFormaDoErp,
  aplicarPrazoDoErp,
  ErroConflitoFormaPagamentoErp,
  ErroConflitoPrazoPagamentoErp,
  ReferenciaAusente,
} from './formas-erp';

const RE_NOME_ERRO = /^(Erro[A-Z][A-Za-z]{0,40}|[A-Z][A-Za-z]{0,40}Error|ReferenciaAusenteErp)$/;

interface Linha {
  id: string;
  codigo: string;
  external_id: string | null;
  deleted_at: string | null;
}

/** Banco de mentira só para os SELECT/UPDATE/INSERT deste arquivo (a AVISTA semeada, a apagada e as do ERP). */
function banco(tabelas: { forma_pagamento: Linha[]; prazo_pagamento: Linha[] }) {
  const gravado: Array<{ sql: string; params: unknown[] }> = [];
  let seq = 100;
  const db = {
    async query(sql: string, params: unknown[] = []) {
      const t = /vendedor\.(forma_pagamento|prazo_pagamento)/.exec(sql)![1] as
        'forma_pagamento' | 'prazo_pagamento';
      const linhas = tabelas[t];
      const norm = sql.trim();
      if (/^select id(?:, external_id)? from .* where external_id = \$1/.test(norm)) {
        return {
          rows: linhas
            .filter((l) => l.external_id === params[0] && !l.deleted_at)
            .map((l) => ({ id: l.id, external_id: l.external_id })),
        };
      }
      if (/^select id, external_id from .* where upper\(btrim\(codigo\)\) = \$1/.test(norm)) {
        const alvo = String(params[0] ?? '');
        const candidatas = linhas
          .filter((l) => l.codigo.trim().toUpperCase() === alvo && !l.deleted_at)
          .sort((a, b) => Number(b.codigo === alvo) - Number(a.codigo === alvo));
        return {
          rows: candidatas.slice(0, 1).map((l) => ({ id: l.id, external_id: l.external_id })),
        };
      }
      gravado.push({ sql: norm.split(' ')[0]!, params });
      if (/^update/i.test(norm)) {
        const alvo = linhas.find((l) => l.id === params[0]);
        if (alvo) {
          alvo.external_id = String(params[1]);
          alvo.codigo = String(t === 'forma_pagamento' ? params[2] : params[3]);
        }
        return { rows: [] };
      }
      if (/^insert/i.test(norm)) {
        const id = `novo-${++seq}`;
        linhas.push({
          id,
          codigo: String(params[1] ?? ''),
          external_id: String(params[0]),
          deleted_at: null,
        });
        return { rows: [{ id }] };
      }
      return { rows: [] };
    },
  } as unknown as ClienteBanco;
  return { db, gravado };
}

describe('P7 (T-0089): o consumidor adota pelo código a AVISTA semeada', () => {
  it('FDV-02 / RN-VEN-24: adota idempotentemente forma manual/seed (BOLETO ou boleto) com external_id IS NULL e mantém recusa quando já pertence a FP-BOL', async () => {
    const t = {
      forma_pagamento: [{ id: 'f-manual-bol', codigo: 'boleto', external_id: null, deleted_at: null }],
      prazo_pagamento: [],
    };
    const { db, gravado } = banco(t);
    const adotada = await aplicarFormaDoErp(db, {
      external_id: 'FP-BOL',
      codigo: ' BOLETO ',
      nome: 'Boleto bancário',
      ativo: true,
      ordem: 4,
    });
    expect(adotada).toEqual({ id: 'f-manual-bol', acao: 'adotada' });
    expect(gravado.map((g) => g.sql)).toEqual(['update']);
    expect(gravado[0]!.params).toEqual(['f-manual-bol', 'FP-BOL', 'BOLETO', 'Boleto bancário', true, 4]);

    // Repetição com mesmo external_id (idempotente) apenas atualiza o mesmo registro
    const repetida = await aplicarFormaDoErp(db, {
      external_id: 'FP-BOL',
      codigo: 'boleto',
      nome: 'Boleto atualizado',
      ativo: false,
    });
    expect(repetida).toEqual({ id: 'f-manual-bol', acao: 'atualizada' });

    // Outro external_id tentando o mesmo código normalizado é recusado sem sobrescrever
    const err = await aplicarFormaDoErp(db, {
      external_id: 'FP-BOL-OUTRO',
      codigo: 'BOLETO',
      nome: 'Outro boleto',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
    expect((err as ErroConflitoFormaPagamentoErp).conflitoExternalId).toBe('FP-BOL');
    expect(t.forma_pagamento[0]!.external_id).toBe('FP-BOL');
  });
  it('RN-VEN-24: a forma AVISTA do ERP adota a linha viva semeada (1 linha viva, com external_id), sem inserir outra', async () => {
    const t = {
      forma_pagamento: [{ id: 'f-semeada', codigo: 'AVISTA', external_id: null, deleted_at: null }],
      prazo_pagamento: [],
    };
    const { db, gravado } = banco(t);
    const r = await aplicarFormaDoErp(db, { external_id: 'FP-AV', codigo: 'avista', nome: 'À vista' });
    expect(r).toEqual({ id: 'f-semeada', acao: 'adotada' });
    expect(gravado.map((g) => g.sql)).toEqual(['update']);
    expect(gravado[0]!.params[1]).toBe('FP-AV');
  });
  it('RN-VEN-24: com a AVISTA apagada (a demo apaga a padrão), insere uma linha nova', async () => {
    const t = {
      forma_pagamento: [{ id: 'f-velha', codigo: 'AVISTA', external_id: null, deleted_at: '2026-11-01' }],
      prazo_pagamento: [],
    };
    const { db, gravado } = banco(t);
    const r = await aplicarFormaDoErp(db, { external_id: 'FP-AV', codigo: 'AVISTA', nome: 'À vista' });
    expect(r.acao).toBe('inserida');
    expect(r.id).not.toBe('f-velha');
    expect(gravado.map((g) => g.sql)).toEqual(['insert']);
  });
  it('RN-VEN-24: forma já conhecida pelo external_id só atualiza', async () => {
    const { db } = banco({
      forma_pagamento: [{ id: 'f1', codigo: 'BOLETO', external_id: 'FP-BOL', deleted_at: null }],
      prazo_pagamento: [],
    });
    expect(
      (await aplicarFormaDoErp(db, { external_id: 'FP-BOL', codigo: 'BOLETO', nome: 'Boleto bancário' }))
        .acao,
    ).toBe('atualizada');
  });
  it('RN-VEN-24: o prazo AVISTA do ERP adota o prazo semeado', async () => {
    const t = {
      forma_pagamento: [{ id: 'f1', codigo: 'AVISTA', external_id: 'FP-AV', deleted_at: null }],
      prazo_pagamento: [{ id: 'p-semeado', codigo: 'AVISTA', external_id: null, deleted_at: null }],
    };
    const { db } = banco(t);
    const r = await aplicarPrazoDoErp(db, {
      external_id: 'PZ-AV',
      forma_external_id: 'FP-AV',
      codigo: 'AVISTA',
      parcelas_dias: [0],
      prazo_medio_dias: 0,
    });
    expect(r).toEqual({ id: 'p-semeado', acao: 'adotada', prazo_medio_dias: 0 });
  });
  it('RN-VEN-24 (ADR 0072): o prazo médio e a descrição recebidos do ERP são gravados como vieram, sem recalcular', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [{ id: 'f2', codigo: 'CARTAO', external_id: 'FP-CC', deleted_at: null }],
      prazo_pagamento: [],
    });
    const r = await aplicarPrazoDoErp(db, {
      external_id: 'PZ-3X',
      forma_external_id: 'FP-CC',
      codigo: 'cc-3x',
      descricao: 'Cartão 3X',
      parcelas_dias: [30, 60, 90],
      prazo_medio_dias: 75,
    });
    expect(r).toMatchObject({ acao: 'inserida', prazo_medio_dias: 75 });
    expect(gravado[0]!.params).toContain(75);
    expect(gravado[0]!.params).toContain('Cartão 3X');
  });
  it('RN-VEN-24: sem prazo médio nem descrição (emissor antigo), calcula 42 e gera "28/56 dias" como reserva', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [{ id: 'f2', codigo: 'BOLETO', external_id: 'FP-BOL', deleted_at: null }],
      prazo_pagamento: [],
    });
    const r = await aplicarPrazoDoErp(db, {
      external_id: 'PZ-2856',
      forma_external_id: 'FP-BOL',
      codigo: 'bol-28-56',
      parcelas_dias: [28, 56],
    });
    expect(r).toMatchObject({ acao: 'inserida', prazo_medio_dias: 42 });
    expect(gravado[0]!.params).toContain(42);
    expect(gravado[0]!.params).toContain('28/56 dias');
  });
  it('FDV-02 / RN-INT-04: prazo cuja forma ainda não chegou lança ReferenciaAusente com name ReferenciaAusenteErp (casa com RE_NOME_ERRO)', async () => {
    const { db } = banco({ forma_pagamento: [], prazo_pagamento: [] });
    const err = await aplicarPrazoDoErp(db, {
      external_id: 'PZ-1',
      forma_external_id: 'FP-X',
      codigo: 'X',
      parcelas_dias: [10],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReferenciaAusente);
    expect((err as ReferenciaAusente).name).toBe('ReferenciaAusenteErp');
    expect((err as ReferenciaAusente).codigo).toBe('referencia_ausente');
    expect(RE_NOME_ERRO.test((err as ReferenciaAusente).name)).toBe(true);
  });
  it('FDV-02 / RN-VEN-24: duas formas com external_id distintos disputando o mesmo código lançam ErroConflitoFormaPagamentoErp', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [{ id: 'f1', codigo: 'BOLETO', external_id: 'FP-BOL-1', deleted_at: null }],
      prazo_pagamento: [],
    });
    const err = await aplicarFormaDoErp(db, {
      external_id: 'FP-BOL-2',
      codigo: ' boleto ',
      nome: 'Boleto duplicado',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
    expect((err as ErroConflitoFormaPagamentoErp).name).toBe('ErroConflitoFormaPagamentoErp');
    expect(RE_NOME_ERRO.test((err as ErroConflitoFormaPagamentoErp).name)).toBe(true);
    expect((err as ErroConflitoFormaPagamentoErp).conflitoExternalId).toBe('FP-BOL-1');
    expect((err as ErroConflitoFormaPagamentoErp).message).toContain('BOLETO');
    expect((err as ErroConflitoFormaPagamentoErp).message).toContain('FP-BOL-1');
    expect(gravado).toEqual([]);
  });
  it('FDV-02 / RN-VEN-24: atualizar forma existente para código já ocupado por outra forma viva lança ErroConflitoFormaPagamentoErp', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [
        { id: 'f1', codigo: 'BOLETO', external_id: 'FP-BOL-1', deleted_at: null },
        { id: 'f2', codigo: 'PIX', external_id: 'FP-PIX-1', deleted_at: null },
      ],
      prazo_pagamento: [],
    });
    const err = await aplicarFormaDoErp(db, {
      external_id: 'FP-PIX-1',
      codigo: 'BOLETO',
      nome: 'Troca conflitante',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
    expect((err as ErroConflitoFormaPagamentoErp).conflitoExternalId).toBe('FP-BOL-1');
    expect(gravado).toEqual([]);
  });
  it('FDV-02 / RN-VEN-24: dois prazos com external_id distintos disputando o mesmo código lançam ErroConflitoPrazoPagamentoErp', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [{ id: 'f1', codigo: 'BOLETO', external_id: 'FP-BOL', deleted_at: null }],
      prazo_pagamento: [{ id: 'p1', codigo: '30D', external_id: 'PZ-30-A', deleted_at: null }],
    });
    const err = await aplicarPrazoDoErp(db, {
      external_id: 'PZ-30-B',
      forma_external_id: 'FP-BOL',
      codigo: ' 30d ',
      parcelas_dias: [30],
      prazo_medio_dias: 30,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErroConflitoPrazoPagamentoErp);
    expect((err as ErroConflitoPrazoPagamentoErp).name).toBe('ErroConflitoPrazoPagamentoErp');
    expect(RE_NOME_ERRO.test((err as ErroConflitoPrazoPagamentoErp).name)).toBe(true);
    expect((err as ErroConflitoPrazoPagamentoErp).conflitoExternalId).toBe('PZ-30-A');
    expect(gravado).toEqual([]);
  });
  it('FDV-02 / RN-VEN-24: condição de corrida 23505 em forma_pagamento_codigo_uk vira ErroConflitoFormaPagamentoErp', async () => {
    const db = {
      async query(sql: string) {
        if (/^select /i.test(sql.trim())) return { rows: [] };
        throw Object.assign(
          new Error('duplicate key value violates unique constraint "forma_pagamento_codigo_uk"'),
          { code: '23505', constraint: 'forma_pagamento_codigo_uk' },
        );
      },
    } as unknown as ClienteBanco;
    const err = await aplicarFormaDoErp(db, { external_id: 'FP-CORRIDA', codigo: 'PIX', nome: 'Pix' }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
    expect((err as ErroConflitoFormaPagamentoErp).name).toBe('ErroConflitoFormaPagamentoErp');
  });
  it('RN-VEN-46: o percentual do ERP é gravado no prazo (insert) e ausente vale 0', async () => {
    const mk = () =>
      banco({
        forma_pagamento: [{ id: 'f2', codigo: 'BOLETO', external_id: 'FP-BOL', deleted_at: null }],
        prazo_pagamento: [],
      });
    const a = mk();
    await aplicarPrazoDoErp(a.db, {
      external_id: 'PZ-1',
      forma_external_id: 'FP-BOL',
      codigo: 'A',
      parcelas_dias: [0],
      percentual_ajuste: -1.71,
    });
    expect(a.gravado[0]!.sql).toBe('insert');
    expect(a.gravado[0]!.params).toContain(-1.71);
    const b = mk();
    await aplicarPrazoDoErp(b.db, {
      external_id: 'PZ-2',
      forma_external_id: 'FP-BOL',
      codigo: 'B',
      parcelas_dias: [0],
    });
    expect(b.gravado[0]!.params).toContain(0);
  });
  it('RN-VEN-46: na atualização o percentual do ERP também é gravado', async () => {
    const { db, gravado } = banco({
      forma_pagamento: [{ id: 'f2', codigo: 'BOLETO', external_id: 'FP-BOL', deleted_at: null }],
      prazo_pagamento: [{ id: 'p1', codigo: 'A', external_id: 'PZ-1', deleted_at: null }],
    });
    await aplicarPrazoDoErp(db, {
      external_id: 'PZ-1',
      forma_external_id: 'FP-BOL',
      codigo: 'A',
      parcelas_dias: [0],
      percentual_ajuste: 3.5,
    });
    expect(gravado[0]!.sql).toBe('update');
    expect(gravado[0]!.params).toContain(3.5);
  });
});
