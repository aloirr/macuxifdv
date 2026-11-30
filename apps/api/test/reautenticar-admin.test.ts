/** Porta `ReautenticarAdmin` (RN-INT-23, ADR 0080 passo 4): ver src/reautenticar-admin.ts. Dublês do Core, das `sa_*` e do argon2id. */
import { CONSULTA_CREDENCIAL_CONFERIR } from '@macuxi/core/contracts';
import type { AcessoBanco, TransacaoTenant } from '@macuxi/platform-sdk';
import { chaveDeTentativaDoPortal } from '@macuxi/platform-sdk/tentativas-portal';
import { describe, expect, it, vi } from 'vitest';
import type { EstadoTentativaPortal, FonteReautenticar } from '../src/empresa-acoes-portal';
import { criarModulosApi, MODULOS_API } from '../src/modulos';
import { criarReautenticarAdmin } from '../src/reautenticar-admin';

const TENANT = '00000000-0000-4000-8000-000000000001';
const USUARIO = '00000000-0000-4000-8000-0000000000aa';
const SA = { id: '00000000-0000-4000-8000-0000000000b1', sessao_id: '00000000-0000-4000-8000-0000000000e1' };
const ACAO = { modulo: 'integracao', acao: 'conector.gerenciar' };
const SEGREDO = 'segredo-da-plataforma-com-mais-de-32-caracteres';
const AGORA = new Date('2026-11-30T15:00:00Z');
const PORTAL = {} as AcessoBanco;
const CONTA = { super_admin_id: SA.id, email: 'sa@macuxi.test', senha_hash: '$argon2id$hash' };

function txQue(consultar: (...a: unknown[]) => Promise<unknown>) {
  const fn = vi.fn(consultar);
  return { tx: { consultar: fn } as unknown as TransacaoTenant, fn };
}
const txSemUso = () => txQue(async () => {
  throw new Error('o Core não pode ser chamado no caminho do super-admin');
});

/** `sa_tentativa_*` em memória: a 5ª falha seguida bloqueia 15 min (RN-CORE-31), como a função do banco. */
function fonteDupla(conta: typeof CONTA | null = CONTA) {
  const estado = new Map<string, EstadoTentativaPortal>();
  const ler = (k: string) => estado.get(k) ?? { falhas: 0, bloqueado_ate: null };
  const fonte: FonteReautenticar = {
    reautenticar: vi.fn(async () => conta),
    tentativaEstado: vi.fn(async (k: string) => ler(k)),
    tentativaFalha: vi.fn(async (k: string) => {
      const falhas = ler(k).falhas + 1;
      const e = { falhas, bloqueado_ate: falhas >= 5 ? new Date(AGORA.getTime() + 15 * 60_000) : null };
      estado.set(k, e);
      return e;
    }),
    tentativaSucesso: vi.fn(async (k: string) => {
      estado.delete(k);
    }),
  };
  return { fonte, estado };
}

const entrada = (senha: string, superAdmin: typeof SA | null) => ({ tenant_id: TENANT, usuario_id: superAdmin ? SA.id : USUARIO, senha, super_admin: superAdmin, acao: ACAO });

describe('criarReautenticarAdmin: admin do cliente (core.credencial_conferir@1)', () => {
  it('chama o Core com usuario_id, senha e a ação integracao.conector.gerenciar; não toca no portal', async () => {
    const { fonte } = fonteDupla();
    const porta = criarReautenticarAdmin({ portal: PORTAL, segredoPlataforma: () => SEGREDO, fonte });
    const { tx, fn } = txQue(async () => ({ resultado: 'ok' }));
    expect(await porta(entrada('s3nha', null), tx)).toBe('ok');
    expect(fn.mock.calls[0]?.[0]).toBe(CONSULTA_CREDENCIAL_CONFERIR);
    expect(fn.mock.calls[0]?.[1]).toEqual({ usuario_id: USUARIO, senha: 's3nha', acao: ACAO });
    expect(fonte.reautenticar).not.toHaveBeenCalled();
  });

  it.each([
    ['incorreta', 'incorreta'],
    ['bloqueado', 'incorreta'],
    ['sem_permissao', 'incorreta'],
  ] as const)('resultado %s do Core vira %s (o limite fica no módulo, RN-INT-16)', async (doCore, esperado) => {
    const porta = criarReautenticarAdmin({ portal: null, segredoPlataforma: () => undefined });
    expect(await porta(entrada('x', null), txQue(async () => ({ resultado: doCore })).tx)).toBe(esperado);
  });

  it('erro da consulta vira indisponivel', async () => {
    const porta = criarReautenticarAdmin({ portal: null, segredoPlataforma: () => undefined });
    const { tx } = txQue(async () => {
      throw new Error('conexão caiu');
    });
    expect(await porta(entrada('x', null), tx)).toBe('indisponivel');
  });
});

describe('criarReautenticarAdmin: super-admin (sa_reautenticar e sa_tentativa_*)', () => {
  const porta = (fonte: FonteReautenticar, conferir: (s: string) => boolean, extra: { portal?: AcessoBanco | null; segredo?: string } = {}) =>
    criarReautenticarAdmin({
      portal: extra.portal === undefined ? PORTAL : extra.portal,
      segredoPlataforma: () => (extra.segredo === undefined ? SEGREDO : extra.segredo),
      fonte,
      conferirSenha: (s, phc) => phc === CONTA.senha_hash && conferir(s),
      relogio: () => AGORA,
    });

  it('senha certa = ok: confere a sessão no portal e zera a tentativa (chave do login do portal); não chama o Core', async () => {
    const { fonte } = fonteDupla();
    const { tx } = txSemUso();
    expect(await porta(fonte, (s) => s === 'certa')(entrada('certa', SA), tx)).toBe('ok');
    expect(fonte.reautenticar).toHaveBeenCalledWith(SA.sessao_id, PORTAL);
    expect(fonte.tentativaSucesso).toHaveBeenCalledWith(chaveDeTentativaDoPortal(SEGREDO, CONTA.email), PORTAL);
  });

  it('senha errada = incorreta e conta tentativa; a 5ª falha seguida = bloqueado; depois, nem a certa entra (15 min)', async () => {
    const { fonte } = fonteDupla();
    const p = porta(fonte, (s) => s === 'certa');
    const { tx } = txSemUso();
    for (let i = 1; i <= 4; i++) expect(await p(entrada('errada', SA), tx)).toBe('incorreta');
    expect(await p(entrada('errada', SA), tx)).toBe('bloqueado');
    expect(await p(entrada('certa', SA), tx)).toBe('bloqueado');
    expect(fonte.tentativaFalha).toHaveBeenCalledTimes(5);
    expect(fonte.tentativaSucesso).not.toHaveBeenCalled();
  });

  it('sessão encerrada (sa_reautenticar sem linha) ou conta de outro super-admin = incorreta, sem conferir a senha', async () => {
    const conferir = vi.fn(() => true);
    const { tx } = txSemUso();
    expect(await porta(fonteDupla(null).fonte, conferir)(entrada('certa', SA), tx)).toBe('incorreta');
    expect(await porta(fonteDupla({ ...CONTA, super_admin_id: USUARIO }).fonte, conferir)(entrada('certa', SA), tx)).toBe('incorreta');
    expect(conferir).not.toHaveBeenCalled();
  });

  it('falha fechada: sem banco do portal, sem segredo, segredo curto ou erro das sa_* = indisponivel', async () => {
    const { tx } = txSemUso();
    expect(await porta(fonteDupla().fonte, () => true, { portal: null })(entrada('certa', SA), tx)).toBe('indisponivel');
    expect(await porta(fonteDupla().fonte, () => true, { segredo: '' })(entrada('certa', SA), tx)).toBe('indisponivel');
    expect(await porta(fonteDupla().fonte, () => true, { segredo: 'curto' })(entrada('certa', SA), tx)).toBe('indisponivel');
    const { fonte } = fonteDupla();
    fonte.reautenticar = vi.fn(async () => {
      throw new Error('PORTAL_INDISPONIVEL');
    });
    expect(await porta(fonte, () => true)(entrada('certa', SA), tx)).toBe('indisponivel');
  });
});

describe('criarModulosApi (T-0212)', () => {
  it('troca só a integração; os outros módulos são os mesmos objetos de MODULOS_API', () => {
    const modulos = criarModulosApi({ portal: PORTAL });
    expect(modulos.map((m) => m.manifesto.id)).toEqual(MODULOS_API.map((m) => m.manifesto.id));
    modulos.forEach((m, i) => {
      if (m.manifesto.id === 'integracao') expect(m).not.toBe(MODULOS_API[i]);
      else expect(m).toBe(MODULOS_API[i]);
    });
  });

  it('a integração expõe a rota de cópia da chave (POST conectores/:id/chave/copia)', () => {
    const integracao = criarModulosApi({ portal: null }).find((m) => m.manifesto.id === 'integracao');
    expect(integracao?.rotas?.some((r) => r.metodo === 'POST' && r.caminho === 'conectores/:id/chave/copia')).toBe(true);
  });
});
