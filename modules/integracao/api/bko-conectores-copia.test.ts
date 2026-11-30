/**
 * `POST /v1/integracao/conectores/:id/chave/copia` e a geração com cifra (RN-INT-23, ADR 0080), com banco falso e a porta
 * `ReautenticarAdmin` de dublê. Os testes contra o Postgres (RLS, gatilho da migração 0114) ficam no `*.db.test.ts`.
 */
import { randomBytes } from 'node:crypto';
import { ErroHttpModulo } from '@macuxi/platform-sdk';
import { describe, expect, it, vi } from 'vitest';
import { ChaveCopiada, CopiarChaveEntrada } from '../contracts';
import { criarRotasConectores, type ReautenticarAdmin, type ResultadoReautenticacao } from './bko-conectores';
import { cifrarChave, lerSegredosCifra } from './chave-cifra';
import { criarLimiteTentativas } from './bko-lotes-acoes';

const TENANT = '11111111-1111-4111-8111-111111111111';
const CONECTOR = '44444444-4444-4444-8444-444444444444';
const CRED = '33333333-3333-4333-8333-333333333333';
const CHAVE = 'mxc_chave-ficticia-so-de-teste-0123456789abcdef';
const SEGREDO = `1:${randomBytes(32).toString('base64')}`;
const PEPPER = 'pepper-ficticio-so-de-teste-0123456789abcdef';
const AGORA = new Date('2099-06-01T12:00:00Z');

type LinhaCred = { id: string; prefixo: string; papel: 'atual' | 'anterior'; chave_cifrada: Buffer | null; chave_nonce: Buffer | null; versao_cifra: number | null } | null;

function cifrada(): LinhaCred {
  const c = cifrarChave(lerSegredosCifra(SEGREDO)!, TENANT, CRED, CHAVE);
  return { id: CRED, prefixo: CHAVE.slice(0, 8), papel: 'atual', chave_cifrada: c.cifrada, chave_nonce: c.nonce, versao_cifra: c.versao };
}

function montar(o: { cred?: LinhaCred; conector?: boolean; segredo?: string | undefined; reautenticar?: ReautenticarAdmin | null; resultado?: ResultadoReautenticacao }) {
  const auditorias: Array<{ acao: string; depois?: unknown }> = [];
  const logs: unknown[] = [];
  const insercoes: Array<{ sql: string; params: unknown[] }> = [];
  const reaut = vi.fn<ReautenticarAdmin>(async () => o.resultado ?? 'ok');
  const rotas = criarRotasConectores({
    pepper: () => PEPPER,
    cifra: () => ('segredo' in o ? o.segredo : SEGREDO),
    reautenticar: o.reautenticar === null ? undefined : (o.reautenticar ?? reaut),
    limite: criarLimiteTentativas(),
  });
  const rota = (caminho: string) => rotas.find((r) => r.metodo === 'POST' && r.caminho === caminho)!;
  const db = {
    query: async (sql: string, params: unknown[]) => {
      if (sql.includes('from integracao.conector') && sql.includes('for update')) return { rows: [{ id: CONECTOR, identificador: 'api-01', ativo: true }] };
      if (sql.includes('from integracao.conector')) return { rows: o.conector === false ? [] : [{ id: CONECTOR, identificador: 'api-01' }] };
      if (sql.includes('select id, prefixo, papel, chave_cifrada')) return { rows: o.cred === undefined ? [cifrada()] : o.cred ? [o.cred] : [] };
      if (sql.includes('select id, papel, prefixo, created_at')) return { rows: [] };
      if (sql.startsWith('insert into integracao.credencial')) insercoes.push({ sql, params });
      return { rows: [] };
    },
  };
  const ctx = (extra: Record<string, unknown> = {}) =>
    ({
      usuario: { id: 'u-admin', tenant_id: TENANT, perfil: 'admin' },
      params: { id: CONECTOR },
      corpo: { senha: 'Senha-ficticia-1' },
      parametros: () => ({}),
      agora: () => AGORA,
      log: { info: (...a: unknown[]) => logs.push(a), warn: (...a: unknown[]) => logs.push(a), error: (...a: unknown[]) => logs.push(a) },
      comTenant: (fn: (d: typeof db, t: unknown) => Promise<unknown>) => fn(db, { auditar: async (r: { acao: string }) => void auditorias.push(r) }),
      ...extra,
    }) as never;
  return { rota, ctx, auditorias, logs, insercoes, reaut };
}

const COPIA = 'conectores/:id/chave/copia';
const recusa = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as ErroHttpModulo & { codigo?: string };
  }
  throw new Error('devia recusar');
};

describe('RN-INT-23: rota de cópia da chave de API', () => {
  it('RN-INT-23: a rota é só do conector.gerenciar, no-store, com a senha estrita no corpo', () => {
    const { rota } = montar({});
    const r = rota(COPIA);
    expect(r.acao).toBe('conector.gerenciar');
    expect(r.semCache).toBe(true);
    expect(r.superAdmin).toBe('aceita');
    expect(CopiarChaveEntrada.safeParse({ senha: 'x', extra: 1 }).success).toBe(false);
    expect(CopiarChaveEntrada.safeParse({ senha: '' }).success).toBe(false);
  });

  it('RN-INT-23: senha certa devolve a chave e o prefixo e audita sem o valor nem a senha', async () => {
    const m = montar({});
    const r = (await m.rota(COPIA).executar(m.ctx())) as ChaveCopiada;
    expect(ChaveCopiada.safeParse(r).success).toBe(true);
    expect(r).toEqual({ chave: CHAVE, prefixo: 'mxc_chav' });
    expect(m.auditorias).toHaveLength(1);
    expect(m.auditorias[0]).toMatchObject({ acao: 'conector.chave_copiar', depois: { identificador: 'api-01', prefixo: 'mxc_chav', credencial_id: CRED } });
    const texto = JSON.stringify([m.auditorias, m.logs]);
    expect(texto).not.toContain(CHAVE);
    expect(texto).not.toContain('Senha-ficticia-1');
    expect(m.reaut).toHaveBeenCalledWith(expect.objectContaining({ tenant_id: TENANT, usuario_id: 'u-admin', senha: 'Senha-ficticia-1', super_admin: null, acao: { modulo: 'integracao', acao: 'conector.gerenciar' } }), expect.anything());
  });

  it('RN-INT-23: o super-admin é repassado à porta (sessão) e copia', async () => {
    const m = montar({});
    await m.rota(COPIA).executar(m.ctx({ superAdmin: { id: 'sa-1', sessao_id: 'sess-1' } }));
    expect(m.reaut).toHaveBeenCalledWith(expect.objectContaining({ super_admin: { id: 'sa-1', sessao_id: 'sess-1' } }), expect.anything());
  });

  it('RN-INT-23: senha errada recusa com 422 senha_incorreta, não audita e a 5ª falha seguida vira 429', async () => {
    const m = montar({ resultado: 'incorreta' });
    for (let i = 0; i < 5; i++) {
      const e = await recusa(m.rota(COPIA).executar(m.ctx()));
      expect(e).toMatchObject({ status: 422, codigo: 'senha_incorreta' });
    }
    expect(await recusa(m.rota(COPIA).executar(m.ctx()))).toMatchObject({ status: 429, codigo: 'muitas_tentativas' });
    expect(m.reaut).toHaveBeenCalledTimes(5);
    expect(m.auditorias).toHaveLength(0);
  });

  it('RN-INT-23: bloqueio do mecanismo vira 429 e porta indisponível vira 503, sem copiar', async () => {
    const b = montar({ resultado: 'bloqueado' });
    expect(await recusa(b.rota(COPIA).executar(b.ctx()))).toMatchObject({ status: 429, codigo: 'muitas_tentativas' });
    const i = montar({ resultado: 'indisponivel' });
    expect(await recusa(i.rota(COPIA).executar(i.ctx()))).toMatchObject({ status: 503 });
    const s = montar({ reautenticar: null });
    expect(await recusa(s.rota(COPIA).executar(s.ctx()))).toMatchObject({ status: 503 });
  });

  it('RN-INT-23: chave antiga (sem cifra), anterior ou ausente = 409 chave_nao_copiavel, sem pedir a senha', async () => {
    for (const cred of [{ ...cifrada()!, chave_cifrada: null, chave_nonce: null, versao_cifra: null }, { ...cifrada()!, papel: 'anterior' as const }, null]) {
      const m = montar({ cred });
      const e = await recusa(m.rota(COPIA).executar(m.ctx()));
      expect(e).toMatchObject({ status: 409, codigo: 'chave_nao_copiavel' });
      expect(m.reaut).not.toHaveBeenCalled();
    }
  });

  it('RN-INT-23: sem o segredo do servidor e com cifra guardada, a cópia responde 503 e o log não leva dado', async () => {
    const m = montar({ segredo: undefined });
    expect(await recusa(m.rota(COPIA).executar(m.ctx()))).toMatchObject({ status: 503 });
    expect(m.reaut).not.toHaveBeenCalled();
    expect(JSON.stringify(m.logs)).not.toContain(CHAVE);
  });

  it('RN-INT-23: a cifra levada para outro tenant não abre (AAD) e responde 503 sem a chave', async () => {
    const m = montar({});
    const e = await recusa(m.rota(COPIA).executar(m.ctx({ usuario: { id: 'u-b', tenant_id: '22222222-2222-4222-8222-222222222222', perfil: 'admin' } })));
    expect(e).toMatchObject({ status: 503 });
    expect(JSON.stringify(e)).not.toContain(CHAVE);
    expect(m.auditorias).toHaveLength(0);
  });

  it('RN-INT-23: Conector que a empresa não enxerga = 404', async () => {
    const m = montar({ conector: false });
    expect(await recusa(m.rota(COPIA).executar(m.ctx()))).toMatchObject({ status: 404 });
  });
});

describe('RN-INT-23: geração da chave grava a cifra, ou segue sem ela', () => {
  it('RN-INT-23: gerar com o segredo grava hash e cifra na mesma linha, no-store', async () => {
    const m = montar({});
    const gerar = m.rota('conectores/:id/chave');
    expect(gerar.semCache).toBe(true);
    const r = (await gerar.executar(m.ctx({ corpo: undefined }))) as { chave: string };
    expect(m.insercoes).toHaveLength(1);
    expect(m.insercoes[0]!.sql).toContain('chave_cifrada');
    const [, , , , hash, cifra, nonce, versao] = m.insercoes[0]!.params as [string, string, string, string, string, Buffer, Buffer, number];
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(nonce).toHaveLength(12);
    expect(versao).toBe(1);
    expect(cifra.toString('utf8')).not.toContain(r.chave);
    expect(JSON.stringify(m.auditorias)).not.toContain(r.chave);
  });

  it('RN-INT-23: sem o segredo (decisão do gerente) gerar continua, grava sem cifra e avisa sem dado', async () => {
    const m = montar({ segredo: undefined });
    const r = (await m.rota('conectores/:id/chave').executar(m.ctx({ corpo: undefined }))) as { chave: string };
    expect(r.chave).toMatch(/^mxc_/);
    expect(m.insercoes[0]!.sql).not.toContain('chave_cifrada');
    expect(JSON.stringify(m.logs)).not.toContain(r.chave);
    expect(m.logs).toHaveLength(1);
  });
});
