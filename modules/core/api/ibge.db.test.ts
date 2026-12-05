/**
 * Frente B × Postgres real (fixture dois-tenants, papel macuxi_app, RLS):
 * 1) Rotas IBGE (GET ibge/ufs, ibge/ufs/:uf/municipios, ibge/municipios/:codigo/bairros);
 * 2) 3 endereços do cliente com códigos UF/Município IBGE no pré-cadastro (BKO/App);
 * 3) Caixa Master (unidade, quantidade, EAN) + unidade base no cadastro/edição de produto.
 */
import { comTenant, definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, RotaModulo, TransacaoTenant, UsuarioAutenticado } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ListaBairrosIbgeSchema,
  ListaMunicipiosIbgeSchema,
  ListaUfsIbgeSchema,
  ProdutosPrecoListaSchema,
} from '../contracts';
import { rotasDeIbge } from './ibge';
import { rotasDeProdutos } from './produtos';
import { gravarPreCadastro } from './pre-cadastro-receber';

const A = DOIS_TENANTS.A;
const U = A.usuarios;
const id = (n: number) => `0f800000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P_CX = id(1);
const C_TRES = id(2);

const usuarioAdmin: UsuarioAutenticado = {
  id: U.admin,
  tenant_id: A.tenantId,
  perfil: 'admin',
};

function chamarRota(
  rotas: readonly RotaModulo[],
  pool: pg.Pool,
  metodo: string,
  caminho: string,
  opts: { params?: Record<string, string>; query?: Record<string, unknown>; corpo?: unknown } = {},
) {
  const rota = rotas.find((r) => r.metodo === metodo && r.caminho === caminho);
  if (!rota) throw new Error(`Rota não encontrada: ${metodo} ${caminho}`);
  const ctx = {
    usuario: usuarioAdmin,
    requestId: 'req-ibge-teste',
    agora: () => new Date(),
    fuso: () => 'America/Manaus',
    comTenant: (fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<unknown>) =>
      comTenant(pool, A.tenantId, (db) =>
        fn(db as unknown as ClienteBanco, {
          publicar: async () => ({}),
          auditar: async () => undefined,
        } as unknown as TransacaoTenant),
      ),
    params: rota.params ? rota.params.parse(opts.params ?? {}) : (opts.params ?? {}),
    query: rota.query ? rota.query.parse(opts.query ?? {}) : (opts.query ?? {}),
    corpo: rota.corpo ? rota.corpo.parse(opts.corpo ?? {}) : (opts.corpo ?? {}),
  };
  return rota.executar(ctx as never);
}

describe.skipIf(semBanco())('Core Frente B × Postgres: IBGE, 3 endereços e Caixa Master', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 6 });
    await limpar();
    await comTenant(pool, A.tenantId, async (c) => {
      await c.query(
        `insert into core.produto (id, tenant_id, sku, nome, unidade) values ($1, $2, 'FB-CX-01', 'Óleo 5W30 Sintético', 'UN')`,
        [P_CX, A.tenantId],
      );
    });
  });

  async function limpar() {
    await comTenant(pool, A.tenantId, async (c) => {
      await c.query('delete from core.produto where id = $1', [P_CX]);
    });
  }

  afterAll(async () => {
    if (pool) await limpar();
    await pool?.end();
  });

  it('GET ibge/ufs devolve as 27 UFs oficiais do IBGE (AM = 13)', async () => {
    const res = ListaUfsIbgeSchema.parse(await chamarRota(rotasDeIbge, pool, 'GET', 'ibge/ufs'));
    expect(res.itens).toHaveLength(27);
    const am = res.itens.find((u) => u.sigla === 'AM');
    expect(am).toEqual({ codigo: '13', sigla: 'AM', nome: 'Amazonas' });
  });

  it('GET ibge/ufs/:uf/municipios aceita sigla (AM) e código IBGE (13) e devolve Manaus (1302603)', async () => {
    const porSigla = ListaMunicipiosIbgeSchema.parse(
      await chamarRota(rotasDeIbge, pool, 'GET', 'ibge/ufs/:uf/municipios', { params: { uf: 'AM' } }),
    );
    const porCodigo = ListaMunicipiosIbgeSchema.parse(
      await chamarRota(rotasDeIbge, pool, 'GET', 'ibge/ufs/:uf/municipios', { params: { uf: '13' } }),
    );
    expect(porSigla.itens.length).toBeGreaterThan(50);
    expect(porCodigo.itens.length).toBe(porSigla.itens.length);
    const manaus = porSigla.itens.find((m) => m.codigo === '1302603');
    expect(manaus?.nome).toBe('Manaus');
    expect(manaus?.tem_malha_bairros).toBe(true);
  });

  it('GET ibge/municipios/:codigo/bairros devolve bairros oficiais para Manaus e tem_malha_bairros=false para município sem malha', async () => {
    const manaus = ListaBairrosIbgeSchema.parse(
      await chamarRota(rotasDeIbge, pool, 'GET', 'ibge/municipios/:codigo/bairros', {
        params: { codigo: '1302603' },
      }),
    );
    expect(manaus.tem_malha_bairros).toBe(true);
    expect(manaus.itens.length).toBeGreaterThan(20);

    const semMalhaRow = await comTenant(pool, A.tenantId, async (c) => {
      const r = await c.query<{ codigo: string }>(
        'select codigo from core.municipio_ibge where tem_malha_bairros = false limit 1',
      );
      return r.rows[0]?.codigo;
    });
    expect(semMalhaRow).toBeTruthy();
    const semMalha = ListaBairrosIbgeSchema.parse(
      await chamarRota(rotasDeIbge, pool, 'GET', 'ibge/municipios/:codigo/bairros', {
        params: { codigo: semMalhaRow! },
      }),
    );
    expect(semMalha.tem_malha_bairros).toBe(false);
    expect(semMalha.itens).toEqual([]);
  });

  it('RN-CORE-97: pré-cadastro persiste os 3 endereços únicos (principal, cobranca, entrega) com códigos UF e Município IBGE', async () => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await definirTenant(c, A.tenantId);
      const res = await gravarPreCadastro(
        c as unknown as ClienteBanco,
        { publicar: async () => ({}) } as unknown as TransacaoTenant,
        {
          usuario: { ...usuarioAdmin, modulos: ['core'] },
          requestId: 'req-pre-cad',
          carteira: async () => 'tenant' as const,
        },
        {
          id: C_TRES,
          origem: 'bko',
          documento: '11222333000181',
          razao_social: 'Auto Peças Manaus Ltda',
          inscricao_estadual: 'ISENTO',
          logradouro: 'Av. Djalma Batista',
          numero: '100',
          bairro: 'Chapada',
          cidade: 'Manaus',
          uf: 'AM',
          cep: '69050010',
          codigo_uf: '13',
          codigo_municipio: '1302603',
          endereco_principal: {
            codigo_uf: '13',
            uf: 'AM',
            codigo_municipio: '1302603',
            municipio: 'Manaus',
            bairro: 'Chapada',
            cep: '69050010',
            logradouro: 'Av. Djalma Batista',
            numero: '100',
          },
          endereco_cobranca: {
            codigo_uf: '13',
            uf: 'AM',
            codigo_municipio: '1302603',
            municipio: 'Manaus',
            bairro: 'Centro',
            cep: '69010000',
            logradouro: 'Rua Eduardo Ribeiro',
            numero: '50',
          },
          endereco_entrega: {
            mesmo_que_principal: true,
          },
        },
      );
      expect(res.id).toBe(C_TRES);
      expect(res.status_cadastro).toBe('pendente');

      const r = await c.query<{
        tipo: string;
        codigo_uf: string | null;
        codigo_municipio: string | null;
        logradouro: string;
        bairro: string | null;
      }>(
        `select tipo, codigo_uf, codigo_municipio, logradouro, bairro
           from core.cliente_endereco
          where cliente_id = $1 and deleted_at is null
          order by tipo`,
        [C_TRES],
      );
      expect(r.rows).toEqual([
        {
          tipo: 'cobranca',
          codigo_uf: '13',
          codigo_municipio: '1302603',
          logradouro: 'Rua Eduardo Ribeiro',
          bairro: 'Centro',
        },
        {
          tipo: 'entrega',
          codigo_uf: '13',
          codigo_municipio: '1302603',
          logradouro: 'Av. Djalma Batista',
          bairro: 'Chapada',
        },
        {
          tipo: 'principal',
          codigo_uf: '13',
          codigo_municipio: '1302603',
          logradouro: 'Av. Djalma Batista',
          bairro: 'Chapada',
        },
      ]);
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  });

  it('PUT produtos/:id/medidas grava Unidade base, EAN e Caixa Master (unidade, quantidade, EAN) diretamente em core.produto', async () => {
    await chamarRota(rotasDeProdutos, pool, 'PUT', 'produtos/:id/medidas', {
      params: { id: P_CX },
      corpo: {
        unidade: 'UN',
        ean: '7891234567895',
        caixa_master_unidade: 'CX',
        caixa_master_quantidade: 12,
        caixa_master_ean: '17891234567892',
      },
    });

    const lista = ProdutosPrecoListaSchema.parse(
      await chamarRota(rotasDeProdutos, pool, 'GET', 'produtos', { query: { q: 'FB-CX-01', limite: 50 } }),
    );
    expect(lista.itens).toHaveLength(1);
    const p = lista.itens[0]!;
    expect(p.unidade).toBe('UN');
    expect(p.ean).toBe('7891234567895');
    expect(p.caixa_master_unidade).toBe('CX');
    expect(p.caixa_master_quantidade).toBe(12);
    expect(p.caixa_master_ean).toBe('17891234567892');
  });
});
