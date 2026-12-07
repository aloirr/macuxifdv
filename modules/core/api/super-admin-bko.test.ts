/**
 * Fase FDV-2B (modulo-core): cobertura de `ctx.superAdmin` nas rotas BKO do módulo Core
 * (`inicio-bko`, `empresa/dados`, `empresa/cadastro`, `empresa/licencas*`, `licencas/*`, `usuarios`).
 * Garante ausência de erro de FK para `core.usuario`, auditoria com `usuario_id = null` e operação limpa sob `ctx.superAdmin`.
 */
import type { ClienteBanco, ContextoBase, RotaModulo, TransacaoTenant } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { rotasDeInicioBko } from './inicio-bko';
import { rotasDeLicencas } from './licencas';
import { rotasDeUsuarioAcesso } from './usuario-acesso';
import { rotasDeUsuarios } from './usuarios';

const TENANT_A = '0a000000-0000-4000-8000-0000000000aa';
const SUPER_ADMIN_ID = '0f000000-0000-4000-8000-000000000099';
const SESSAO_SA_ID = '0f000000-0000-4000-8000-000000000098';
const USUARIO_TENANT = '0b000000-0000-4000-8000-000000000001';

function fakeDb(respostas: Array<[RegExp, unknown[]]> = []) {
  const chamadas: Array<{ sql: string; valores: readonly unknown[] }> = [];
  const db: ClienteBanco = {
    query: async (sql, valores = []) => {
      chamadas.push({ sql, valores });
      const r = respostas.find(([re]) => re.test(sql));
      const rows = (r?.[1] ?? []) as never[];
      return { rows, rowCount: rows.length };
    },
  };
  return { db, chamadas };
}

function contextoSuperAdmin(
  db: ClienteBanco,
  extras: { nomeUsuario?: string; modulos?: readonly string[]; eventos?: Array<{ nome: string; payload: unknown }> } = {},
) {
  const eventos = extras.eventos ?? [];
  const tx = {
    publicar: async (def: { nome: string }, payload: unknown) => {
      eventos.push({ nome: def.nome, payload });
      return {} as never;
    },
  } as unknown as TransacaoTenant;
  return {
    usuario: {
      id: SUPER_ADMIN_ID,
      tenant_id: TENANT_A,
      perfil: 'admin' as const,
      modulos: (extras.modulos ?? ['core']) as never,
      ...(extras.nomeUsuario ? { nome: extras.nomeUsuario } : {}),
    },
    superAdmin: { id: SUPER_ADMIN_ID, sessao_id: SESSAO_SA_ID },
    requestId: 'req-sa-2b',
    agora: () => new Date('2026-12-07T15:00:00Z'),
    fuso: () => 'America/Manaus',
    comTenant: (fn: (d: ClienteBanco, t: TransacaoTenant) => Promise<unknown>) => fn(db, tx),
    carteira: async () => 'tenant' as const,
    usuariosVisiveis: async () => 'tenant' as const,
    log: { info() {}, warn() {}, error() {} },
  } as unknown as ContextoBase;
}

const acharRota = (lista: readonly RotaModulo[], metodo: string, caminho: string): RotaModulo =>
  lista.find((r) => r.metodo === metodo && r.caminho === caminho)!;

const executar = (r: RotaModulo, ctx: ContextoBase, extra: Record<string, unknown> = {}) =>
  r.executar({ ...ctx, corpo: {}, query: {}, params: {}, ...extra } as never);

describe('Core API sob ctx.superAdmin (Fase FDV-2B)', () => {
  it('GET inicio-bko: não consulta core.usuario pelo id do super_admin e devolve saudação limpa', async () => {
    const respostas: Array<[RegExp, unknown[]]> = [
      [/from plataforma\.parametro/i, []],
      [/from core\.cliente/i, []],
      [/count\(\*\)::int as n from core\.usuario/i, [{ n: 2 }]],
      [/from core\.rota_parada/i, [{ planejadas: 0, na_rota: 0 }]],
      [/from core\.visita/i, [{ n: 0 }]],
    ];

    const f1 = fakeDb(respostas);
    const semNome = (await executar(acharRota(rotasDeInicioBko, 'GET', 'inicio-bko'), contextoSuperAdmin(f1.db))) as {
      saudacao: string;
      usuarios_senha_vencida: number | null;
    };
    expect(semNome.saudacao).toBe('Bom dia.');
    expect(semNome.usuarios_senha_vencida).toBe(2);
    expect(f1.chamadas.some((c) => /select nome from core\.usuario/i.test(c.sql))).toBe(false);

    const f2 = fakeDb(respostas);
    const comNome = (await executar(
      acharRota(rotasDeInicioBko, 'GET', 'inicio-bko'),
      contextoSuperAdmin(f2.db, { nomeUsuario: 'Alexandre Silva' }),
    )) as { saudacao: string };
    expect(comNome.saudacao).toBe('Bom dia, Alexandre.');
    expect(f2.chamadas.some((c) => /select nome from core\.usuario/i.test(c.sql))).toBe(false);
  });

  it('GET empresa/dados e PUT empresa/cadastro: funcionam com ctx.superAdmin e auditam com usuario_id null', async () => {
    const cadastroBase = {
      tenant_id: TENANT_A,
      cnpj: '11222333000181',
      razao_social: 'Autopeças Norte Ltda',
      nome_fantasia: 'Norte',
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      municipio: null,
      uf: null,
      cep: null,
      telefone: null,
      email: null,
      inscricao_estadual: null,
      atualizado_em: '2026-12-07T10:00:00.000Z',
    };

    const fGet = fakeDb([[/plataforma\.dados_da_empresa_atual/i, [{ cadastro: cadastroBase, codigo: 'AM001', fuso: 'America/Manaus' }]]]);
    const dados = await executar(acharRota(rotasDeUsuarioAcesso, 'GET', 'empresa/dados'), contextoSuperAdmin(fGet.db));
    expect(dados).toMatchObject({ tenant_id: TENANT_A, codigo: 'AM001', razao_social: 'Autopeças Norte Ltda' });

    const fPut = fakeDb([
      [
        /plataforma\.gravar_dados_da_empresa_atual/i,
        [{ d: { ...cadastroBase, complemento: 'Sala 2', campos_alterados: ['complemento'], atualizado_em: '2026-12-07T15:00:00.000Z' } }],
      ],
    ]);
    const resp = await executar(acharRota(rotasDeUsuarioAcesso, 'PUT', 'empresa/cadastro'), contextoSuperAdmin(fPut.db), {
      corpo: { razao_social: 'Autopeças Norte Ltda', complemento: 'Sala 2' },
    });
    expect(resp).toMatchObject({ tenant_id: TENANT_A, campos_alterados: ['complemento'] });
    const aud = fPut.chamadas.find((c) => /insert into plataforma\.auditoria/i.test(c.sql));
    expect(aud).toBeDefined();
    expect(aud!.valores[0]).toBeNull();
  });

  it('PUT licencas/tenant/:modulo e PUT empresa/licencas/assinatura: super_admin grava auditoria com usuario_id null e não passa superAdmin.id para atualizar_assinatura_bko', async () => {
    const fMod = fakeDb([[/select ativo from plataforma\.tenant_modulo/i, [{ ativo: false }]]]);
    const eventos: Array<{ nome: string; payload: unknown }> = [];
    await executar(acharRota(rotasDeLicencas, 'PUT', 'licencas/tenant/:modulo'), contextoSuperAdmin(fMod.db, { eventos }), {
      params: { modulo: 'promotor' },
      corpo: { ativo: true },
    });
    const audMod = fMod.chamadas.find((c) => /insert into plataforma\.auditoria/i.test(c.sql));
    expect(audMod).toBeDefined();
    expect(audMod!.valores[0]).toBeNull();
    expect(eventos).toHaveLength(1);

    const pme = {
      id: '00830000-0000-4000-8000-000000000002',
      codigo: 'pme',
      nome: 'PME',
      ordem: 2,
      preco_mensal_centavos: 119700,
      licencas: { vendedor: 20, gestor: 2, bko: 3, promotor: 0 },
      modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'integracao'],
      adicionais: [{ adicional: 'promotor', preco_unitario_centavos: 8000, incluidos: 0 }],
      meses_gratis_anual: 2,
      dias_teste: 14,
      ativo: true,
    };
    const linhaAssinatura = {
      tenant_id: TENANT_A,
      ciclo: 'mensal',
      adicionais: [],
      teste_ate: null,
      paga: true,
      desde: '2026-11-15T12:00:00.000Z',
      atualizada_em: '2026-11-15T12:00:00.000Z',
      plano_id: pme.id,
      codigo: pme.codigo,
      nome: pme.nome,
      ordem: pme.ordem,
      preco_mensal_centavos: pme.preco_mensal_centavos,
      licenca_vendedor: 20,
      licenca_gestor: 2,
      licenca_bko: 3,
      licenca_promotor: 0,
      modulos: pme.modulos,
      plano_adicionais: pme.adicionais,
      meses_gratis_anual: 2,
      dias_teste: 14,
      ativo: true,
    };
    const licencasAtuais = [
      { item: 'vendedor', contratadas: 20, em_uso: 5 },
      { item: 'gestor', contratadas: 2, em_uso: 1 },
      { item: 'bko', contratadas: 3, em_uso: 1 },
      { item: 'promotor', contratadas: 0, em_uso: 0 },
      { item: 'pesquisa', contratadas: 0, em_uso: 0 },
      { item: 'treinamento', contratadas: 0, em_uso: 0 },
    ];
    const fAss = fakeDb([
      [/from plataforma\.assinatura a/i, [linhaAssinatura]],
      [/from plataforma\.licencas_do_tenant\(\)/i, licencasAtuais],
      [/plataforma\.planos_ativos_bko\(\)/i, [{ r: { itens: [pme] } }]],
      [/select id from core\.usuario/i, [{ id: USUARIO_TENANT }]],
      [/plataforma\.atualizar_assinatura_bko/i, [{ r: { resultado: 'trocada', modulos_ligados: [] } }]],
    ]);

    const atualizada = await executar(
      acharRota(rotasDeLicencas, 'PUT', 'empresa/licencas/assinatura'),
      contextoSuperAdmin(fAss.db),
      {
        corpo: {
          plano: 'pme',
          ciclo: 'anual',
          adicionais: [],
          licencas_adicionais: { vendedor: 1 },
          pedido_id: '9b000000-0000-4000-8000-0000000000aa',
        },
      },
    );
    expect(atualizada).toMatchObject({ tenant_id: TENANT_A, plano: { codigo: 'pme' } });
    const chamadaSql = fAss.chamadas.find((c) => /plataforma\.atualizar_assinatura_bko/i.test(c.sql));
    expect(chamadaSql).toBeDefined();
    expect(chamadaSql!.valores[0]).toBe(USUARIO_TENANT);
    expect(chamadaSql!.valores[0]).not.toBe(SUPER_ADMIN_ID);
    const audAss = fAss.chamadas.find((c) => /insert into plataforma\.auditoria/i.test(c.sql));
    expect(audAss).toBeDefined();
    expect(audAss!.valores[0]).toBeNull();
    expect(String(audAss!.valores[5])).toContain('"via":"super_admin"');

    // Sem usuário ativo no tenant, falha controlada com EMPRESA_SEM_USUARIO_ATIVO
    const fSemUsuario = fakeDb([
      [/from plataforma\.assinatura a/i, [linhaAssinatura]],
      [/from plataforma\.licencas_do_tenant\(\)/i, licencasAtuais],
      [/plataforma\.planos_ativos_bko\(\)/i, [{ r: { itens: [pme] } }]],
      [/select id from core\.usuario/i, []],
    ]);
    await expect(
      executar(acharRota(rotasDeLicencas, 'PUT', 'empresa/licencas/assinatura'), contextoSuperAdmin(fSemUsuario.db), {
        corpo: {
          plano: 'pme',
          ciclo: 'mensal',
          adicionais: [],
          licencas_adicionais: {},
          pedido_id: '9b000000-0000-4000-8000-0000000000ab',
        },
      }),
    ).rejects.toMatchObject({ codigo: 'EMPRESA_SEM_USUARIO_ATIVO' });
  });

  it('GET usuarios e PUT usuarios/:id/acesso: operam sob ctx.superAdmin sem depender de core.usuario para o ator e auditam com usuario_id null', async () => {
    const fLista = fakeDb([
      [/from core\.usuario u left join/i, []],
      [/from plataforma\.parametro/i, []],
    ]);
    const lista = await executar(acharRota(rotasDeUsuarios, 'GET', 'usuarios'), contextoSuperAdmin(fLista.db));
    expect(lista).toMatchObject({ itens: [] });

    const fAcesso = fakeDb([
      [
        /select id, email, ativo, acessa_sistema/i,
        [{ id: USUARIO_TENANT, email: 'vendedor@exemplo.com', ativo: true, acessa_sistema: true, superior_id: null, perfil: 'vendedor' }],
      ],
      [/select count\(\*\) as n from core\.usuario/i, [{ n: '1' }]],
    ]);
    const r = await executar(acharRota(rotasDeUsuarioAcesso, 'PUT', 'usuarios/:id/acesso'), contextoSuperAdmin(fAcesso.db), {
      params: { id: USUARIO_TENANT },
      corpo: { acessa_sistema: false },
    });
    expect(r).toEqual({ id: USUARIO_TENANT, acessa_sistema: false, sessoes_revogadas: true });
    const aud = fAcesso.chamadas.find((c) => /insert into plataforma\.auditoria/i.test(c.sql));
    expect(aud).toBeDefined();
    expect(aud!.valores[0]).toBeNull();
  });
});
