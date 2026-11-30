/**
 * T-0205 × Postgres real (RLS, dois tenants): galeria de fotos do produto (RN-CAT-23). Cobre adicionar (ordens 1..n, 1ª principal,
 * reenvio, id em uso, teto de 99), remover (as seguintes sobem), reordenar e tornar principal (dois passos contra o índice
 * único, lista desatualizada, sem mudança, concorrência), o pull com `fotos`, o isolamento entre tenants, a licença e a
 * permissão (`produto.enriquecer`). A licença e o perfil são conferidos como o `createApp` (`verificarAcesso`/`verificarAcao`).
 * Pula sem Postgres (no CI, `MACUXI_PG_EXIGIR=1` transforma o pulo em falha).
 */
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import {
  criarPermissoes,
  ErroHttpModulo,
  verificarAcao,
  verificarAcesso,
  type ContextoBase,
  type ContextoRota,
  type LinhaSync,
  type ModuloId,
  type PedidoPull,
  type Perfil,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FOTOS_PRODUTO_MAX, ProdutoConteudoSyncSchema, ROTAS_CATALOGO, type ListaFotosProduto, type RespostaEscrita } from '../contracts';
import { manifest } from '../manifest';
import { criarRotasGaleria } from './galeria';
import { provedoresSyncCatalogo } from './sync';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const id = (n: number) => `0ca00000-0000-4000-8000-${String(205000 + n).padStart(12, '0')}`;
const P1 = id(1); // produto de A
const P2 = id(2); // produto de A (concorrência)
const P3 = id(3); // produto de A (teto)
const P_B = id(4); // produto de B
const AGORA = new Date('2026-11-30T12:00:00Z'); // hora-fixa-ok: instante fixo do relógio da rota; o now() do SQL só avança o cursor do conteúdo
const permissoes = criarPermissoes([manifest]);
const mid = (n: number) => id(100 + n);
const arq = (n: number) => id(300 + n);

interface Usuario {
  id: string;
  tenant_id: string;
  perfil: Perfil;
  modulos: ModuloId[];
}

describe.skipIf(semBanco())('Catálogo T-0205 × Postgres: galeria de fotos do produto (RN-CAT-23)', () => {
  let pool: pg.Pool;
  const eventos: Array<{ nome: string; payload: Record<string, unknown> }> = [];
  const auditorias: Array<Record<string, unknown>> = [];
  const registrados: Array<Record<string, unknown>> = [];
  const produtos = new Set([P1, P2, P3, P_B]);
  const rotas = criarRotasGaleria({ repositorio: (() => ({ produto: async (pid: string) => (produtos.has(pid) ? { id: pid } : null) })) as never });
  const rota = (metodo: string, caminho: string) => rotas.find((r) => r.metodo === metodo && r.caminho === caminho) as RotaModulo;
  const analista = (tenant = A.tenantId): Usuario => ({ id: A.usuarios.admin, tenant_id: tenant, perfil: 'analista', modulos: ['core', 'catalogo'] });

  const tx = {
    publicar: vi.fn(async (def: { nome: string }, payload: Record<string, unknown>) => {
      eventos.push({ nome: def.nome, payload });
      return {};
    }),
    auditar: vi.fn(async (r: Record<string, unknown>) => void auditorias.push(r)),
    registrarArquivo: vi.fn(async (a: Record<string, unknown>) => {
      registrados.push(a);
      return { criado: true };
    }),
  };

  /** Chama a rota como o `createApp`: licença → perfil/ação → Zod → executar numa transação do tenant que confirma. */
  async function chamar<T>(u: Usuario, metodo: string, caminho: string, e: { corpo?: unknown; params?: unknown } = {}): Promise<{ status: number; codigo?: string; corpo?: T }> {
    const r = rota(metodo, caminho);
    const lic = verificarAcesso(u, { modulo: 'catalogo', perfis: [u.perfil] });
    if (!lic.ok) return { status: lic.status, codigo: lic.codigo };
    const perfil = verificarAcao(u, permissoes, r.acao!);
    if (!perfil.ok) return { status: perfil.status, codigo: perfil.codigo };
    const p = r.params!.safeParse(e.params ?? {});
    const c = r.corpo ? r.corpo.safeParse(e.corpo) : { success: true as const, data: {} };
    if (!p.success || !c.success) return { status: 400, codigo: 'VALIDACAO' };
    const ctx = {
      usuario: u,
      agora: () => AGORA,
      fuso: () => 'America/Manaus',
      parametros: () => ({}),
      comTenant: (fn: (db: pg.ClientBase, t: typeof tx) => Promise<unknown>) => comTenant(pool, u.tenant_id, (cli) => fn(cli, tx)),
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      corpo: c.data,
      params: p.data,
      query: {},
    } as unknown as ContextoRota;
    try {
      return { status: r.status ?? 200, corpo: (await r.executar(ctx as never)) as T };
    } catch (erro) {
      if (erro instanceof ErroHttpModulo) return { status: erro.status, codigo: erro.codigo };
      throw erro;
    }
  }

  const adicionar = (produto: string, n: number, u = analista()) => chamar<RespostaEscrita>(u, 'POST', ROTAS_CATALOGO.fotosProduto, { params: { id: produto }, corpo: { id: mid(n), arquivo_id: arq(n) } });
  const listar = async (produto: string, u = analista()) => (await chamar<ListaFotosProduto>(u, 'GET', ROTAS_CATALOGO.fotosProduto, { params: { id: produto } })).corpo!.fotos;
  const ordemDe = async (produto: string, u = analista()) => (await listar(produto, u)).map((f) => [f.midia_id, f.ordem, f.principal]);
  const ordenar = (produto: string, ids: string[], u = analista()) => chamar<ListaFotosProduto>(u, 'PUT', ROTAS_CATALOGO.ordemFotosProduto, { params: { id: produto }, corpo: { midia_ids: ids } });
  const remover = (produto: string, n: number, u = analista()) => chamar<RespostaEscrita>(u, 'DELETE', ROTAS_CATALOGO.fotoProduto, { params: { id: produto, midia_id: mid(n) } });
  const sql = <R = Record<string, unknown>>(tenant: string, q: string, v: unknown[] = []) => comTenant(pool, tenant, async (c) => (await c.query(q, v)).rows as R[]);

  const ctxSync = (tenant: string) => ({ usuario: { perfil: 'promotor', tenant_id: tenant }, comTenant: (fn: (c: pg.ClientBase) => Promise<unknown>) => comTenant(pool, tenant, (c) => fn(c)), carteira: async () => 'tenant', parametros: () => ({}) }) as unknown as ContextoBase;
  const pedido = { ate: '2099-01-01T00:00:00.000Z', desde: null, limite: 1000 } as unknown as PedidoPull;
  const puxar = async (tenant: string, produto: string) => {
    const linhas = (await provedoresSyncCatalogo.find((x) => x.entidade.nome === 'produto_conteudo')!.puxar!(ctxSync(tenant), pedido)) as LinhaSync[];
    return linhas.find((l) => (l as unknown as { produto_id: string }).produto_id === produto) as unknown as { updated_at: string; miniatura: { arquivo_id: string } | null; fotos: Array<{ midia_id: string; ordem: number; versao: string }> | null } | undefined;
  };

  async function limpar() {
    for (const t of [A.tenantId, B.tenantId]) {
      await comTenant(pool, t, async (c) => {
        await c.query('delete from catalogo.produto_midia where produto_id = any($1::uuid[])', [[P1, P2, P3, P_B]]);
        await c.query('delete from catalogo.produto_conteudo where produto_id = any($1::uuid[])', [[P1, P2, P3, P_B]]);
      });
    }
  }

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 6 });
    await limpar();
  });
  afterAll(async () => {
    await limpar();
    await pool?.end();
  });

  it('RN-CAT-23: adicionar 3 fotos dá as ordens 1, 2, 3, a 1ª é a principal; audita, registra o arquivo do produto e publica catalogo.foto.definida@1', async () => {
    for (const n of [1, 2, 3]) expect(await adicionar(P1, n)).toMatchObject({ status: 201, corpo: { id: mid(n), criado: true } });
    expect(await ordemDe(P1)).toEqual([[mid(1), 1, true], [mid(2), 2, false], [mid(3), 3, false]]);
    const lista = (await chamar<ListaFotosProduto>(analista(), 'GET', ROTAS_CATALOGO.fotosProduto, { params: { id: P1 } })).corpo!;
    expect(lista.max).toBe(FOTOS_PRODUTO_MAX);
    expect(lista.fotos[0]).toMatchObject({ arquivo_id: arq(1), url: `/v1/arquivos/${arq(1)}`, url_miniatura: `/v1/arquivos/${arq(1)}/miniatura` });
    expect(registrados.at(-1)).toEqual({ id: arq(3), finalidade: 'foto_produto', entidade: 'produto', entidade_id: P1, cliente_id: null });
    expect(auditorias.at(-1)).toMatchObject({ acao: 'produto.enriquecer', entidade_id: P1, depois: { foto_adicionada: mid(3), ordem: 3 } });
    expect(eventos.filter((e) => e.nome.startsWith('catalogo.foto.definida')).map((e) => [e.payload.ordem, e.payload.principal, e.payload.origem])).toEqual([[1, true, 'ficha'], [2, false, 'ficha'], [3, false, 'ficha']]);
  });

  it('RN-CAT-23: o mesmo envio (mesmo id e arquivo) é idempotente; o id com outro arquivo ou outro produto dá 409 FOTO_ID_EM_USO', async () => {
    const antes = registrados.length;
    expect(await adicionar(P1, 2)).toMatchObject({ corpo: { id: mid(2), criado: false } });
    expect(registrados.length).toBe(antes);
    expect(await ordemDe(P1)).toHaveLength(3);
    expect(await chamar(analista(), 'POST', ROTAS_CATALOGO.fotosProduto, { params: { id: P1 }, corpo: { id: mid(2), arquivo_id: arq(99) } })).toMatchObject({ status: 409, codigo: 'FOTO_ID_EM_USO' });
    expect(await adicionar(P2, 2)).toMatchObject({ status: 409, codigo: 'FOTO_ID_EM_USO' });
  });

  it('RN-CAT-23: produto inexistente dá 404 PRODUTO_NAO_ENCONTRADO', async () => {
    expect(await adicionar(id(999), 50)).toMatchObject({ status: 404, codigo: 'PRODUTO_NAO_ENCONTRADO' });
  });

  it('RN-CAT-23: reordenar e tornar principal mudam a ordem, a principal acompanha a 1ª, há uma só principal viva e nenhuma ordem negativa', async () => {
    const r = await ordenar(P1, [mid(3), mid(1), mid(2)]);
    expect(r.status).toBe(200);
    expect(r.corpo!.fotos.map((f) => [f.midia_id, f.ordem, f.principal])).toEqual([[mid(3), 1, true], [mid(1), 2, false], [mid(2), 3, false]]);
    expect(await sql(A.tenantId, `select count(*)::int as n from catalogo.produto_midia where produto_id = $1 and principal and deleted_at is null`, [P1])).toEqual([{ n: 1 }]);
    expect(await sql(A.tenantId, `select count(*)::int as n from catalogo.produto_midia where produto_id = $1 and ordem < 0`, [P1])).toEqual([{ n: 0 }]);
    expect(auditorias.at(-1)).toMatchObject({ antes: { ordem: [mid(1), mid(2), mid(3)] }, depois: { ordem: [mid(3), mid(1), mid(2)] } });
    // tornar principal = a escolhida em 1º; a trava de ordem fica como os testes seguintes esperam
    expect((await ordenar(P1, [mid(2), mid(3), mid(1)])).corpo!.fotos.map((f) => [f.midia_id, f.principal])).toEqual([[mid(2), true], [mid(3), false], [mid(1), false]]);
  });

  it('RN-CAT-23: lista que não é a das fotos vivas dá 409 FOTOS_DESATUALIZADAS e não grava', async () => {
    const antes = await ordemDe(P1);
    for (const ids of [[mid(1), mid(2)], [mid(1), mid(2), mid(3), mid(9)], [mid(1), mid(1), mid(2)]]) expect(await ordenar(P1, ids)).toMatchObject({ status: 409, codigo: 'FOTOS_DESATUALIZADAS' });
    expect(await ordemDe(P1)).toEqual(antes);
  });

  it('RN-CAT-23: a mesma ordem responde 200 sem gravar nem tocar o conteúdo; nenhum evento de reordenação', async () => {
    const atual = (await listar(P1)).map((f) => f.midia_id);
    const antes = (await puxar(A.tenantId, P1))!.updated_at;
    const eventosAntes = eventos.length;
    const auditAntes = auditorias.length;
    expect((await ordenar(P1, atual)).status).toBe(200);
    expect((await puxar(A.tenantId, P1))!.updated_at).toBe(antes);
    expect(eventos.length).toBe(eventosAntes);
    expect(auditorias.length).toBe(auditAntes);
  });

  it('RN-CAT-23: o pull traz a galeria na ordem; reordenar toca o conteúdo e NÃO muda a versão das fotos; a miniatura segue a da ordem 1', async () => {
    const antes = (await puxar(A.tenantId, P1))!;
    expect(antes.fotos!.map((f) => f.midia_id)).toEqual([mid(2), mid(3), mid(1)]);
    ProdutoConteudoSyncSchema.parse(antes);
    expect(antes.miniatura!.arquivo_id).toBe(arq(2));
    const versoes = Object.fromEntries(antes.fotos!.map((f) => [f.midia_id, f.versao]));
    await ordenar(P1, [mid(1), mid(2), mid(3)]);
    const depois = (await puxar(A.tenantId, P1))!;
    expect(depois.updated_at > antes.updated_at).toBe(true);
    expect(depois.fotos!.map((f) => [f.midia_id, f.ordem])).toEqual([[mid(1), 1], [mid(2), 2], [mid(3), 3]]);
    for (const f of depois.fotos!) expect(f.versao).toBe(versoes[f.midia_id]);
    expect(depois.miniatura!.arquivo_id).toBe(arq(1));
  });

  it('RN-CAT-23: remover a principal faz a 2ª virar a 1ª e principal; as ordens ficam 1..n; publica catalogo.foto.removida@1 e toca o conteúdo', async () => {
    const antes = (await puxar(A.tenantId, P1))!.updated_at;
    expect(await remover(P1, 1)).toMatchObject({ status: 200, corpo: { id: mid(1), criado: false } });
    expect(await ordemDe(P1)).toEqual([[mid(2), 1, true], [mid(3), 2, false]]);
    expect(eventos.at(-1)).toMatchObject({ nome: expect.stringContaining('catalogo.foto.removida'), payload: { midia_id: mid(1), ordem: 1, motivo: 'removida' } });
    const depois = (await puxar(A.tenantId, P1))!;
    expect(depois.updated_at > antes).toBe(true);
    expect(depois.fotos!.map((f) => f.midia_id)).toEqual([mid(2), mid(3)]);
    expect(depois.miniatura!.arquivo_id).toBe(arq(2));
  });

  it('RN-CAT-23: remover de novo é idempotente (200); foto de outro produto ou inexistente dá 404 FOTO_NAO_ENCONTRADA; a removida não ressuscita no reenvio', async () => {
    expect(await remover(P1, 1)).toMatchObject({ status: 200, corpo: { criado: false } });
    expect(await remover(P2, 2)).toMatchObject({ status: 404, codigo: 'FOTO_NAO_ENCONTRADA' });
    expect(await remover(P1, 77)).toMatchObject({ status: 404, codigo: 'FOTO_NAO_ENCONTRADA' });
    expect(await adicionar(P1, 1)).toMatchObject({ corpo: { id: mid(1), criado: false } });
    expect(await ordemDe(P1)).toHaveLength(2);
  });

  it('RN-CAT-23: remover a última deixa o produto sem foto (miniatura null, galeria vazia no pull)', async () => {
    await remover(P1, 3);
    await remover(P1, 2);
    expect(await listar(P1)).toEqual([]);
    const l = (await puxar(A.tenantId, P1))!;
    expect(l.miniatura).toBeNull();
    expect(l.fotos).toEqual([]);
  });

  it('RN-CAT-23: lote com buraco (ordens 2 e 5) vai ao pull como está e a primeira gravação do BKO fecha o buraco', async () => {
    await sql(A.tenantId, `insert into catalogo.produto_midia (id, tenant_id, produto_id, tipo, arquivo_id, ordem, principal) values ($1, $2, $3, 'foto', $4, 2, false), ($5, $2, $3, 'foto', $6, 5, false)`, [mid(61), A.tenantId, P2, arq(61), mid(62), arq(62)]);
    expect(await puxar(A.tenantId, P2)).toBeUndefined(); // sem linha de conteúdo ainda: o lote real toca; aqui tocamos como ele
    await sql(A.tenantId, `insert into catalogo.produto_conteudo (tenant_id, produto_id) values ($1, $2) on conflict (tenant_id, produto_id) where deleted_at is null do update set updated_at = now()`, [A.tenantId, P2]); // hora-fixa-ok: só avança o cursor, nunca comparado
    expect((await puxar(A.tenantId, P2))!.fotos!.map((f) => f.ordem)).toEqual([2, 5]);
    expect((await ordenar(P2, [mid(61), mid(62)])).status).toBe(200);
    expect((await listar(P2)).map((f) => f.ordem)).toEqual([1, 2]);
    expect((await adicionar(P2, 63)).status).toBe(201);
    expect((await listar(P2)).map((f) => f.ordem)).toEqual([1, 2, 3]);
  });

  it('RN-CAT-23: duas reordenações concorrentes não violam os únicos e terminam numa ordem completa 1..n com uma principal', async () => {
    const ids = [mid(61), mid(62), mid(63)];
    const [r1, r2] = await Promise.all([ordenar(P2, [ids[2]!, ids[1]!, ids[0]!]), ordenar(P2, [ids[1]!, ids[2]!, ids[0]!])]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const final = await listar(P2);
    expect(final.map((f) => f.ordem)).toEqual([1, 2, 3]);
    expect(final.filter((f) => f.principal)).toHaveLength(1);
    expect(final[0]!.principal).toBe(true);
  });

  it('RN-CAT-23: adicionar em paralelo ao mesmo produto não repete a ordem (trava por produto)', async () => {
    const rs = await Promise.all([70, 71, 72, 73].map((n) => adicionar(P2, n)));
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect((await listar(P2)).map((f) => f.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('RN-CAT-23: a 100ª foto é recusada com 422 RN-CAT-23 (o teto é 99) e nada é gravado', async () => {
    await sql(A.tenantId, `insert into catalogo.produto_midia (id, tenant_id, produto_id, tipo, arquivo_id, ordem, principal)
      select gen_random_uuid(), $1, $2, 'foto', gen_random_uuid(), g, g = 1 from generate_series(1, ${FOTOS_PRODUTO_MAX}) g`, [A.tenantId, P3]);
    expect(await adicionar(P3, 80)).toMatchObject({ status: 422, codigo: 'RN-CAT-23' });
    expect(await listar(P3)).toHaveLength(FOTOS_PRODUTO_MAX);
    expect((await puxar(A.tenantId, P3)) ?? null).toBeNull(); // nenhum toque no conteúdo (nada foi gravado)
  });

  it('RN-CAT-23: tenant B não vê nem altera a galeria de A (RLS); as fotos de A não aparecem no pull de B', async () => {
    const b = analista(B.tenantId);
    b.id = B.usuarios.admin;
    expect(await adicionar(P_B, 90, b)).toMatchObject({ status: 201 });
    expect((await listar(P_B, b)).map((f) => f.midia_id)).toEqual([mid(90)]);
    // id de mídia que já existe em A: 409 igual ao do mesmo tenant, sem 500 e sem revelar nada
    expect(await adicionar(P_B, 61, b)).toMatchObject({ status: 409, codigo: 'FOTO_ID_EM_USO' });
    // B chamando o produto de A: o id da foto de A não existe para ele
    expect(await listar(P1, b)).toEqual([]);
    expect(await remover(P2, 61, b)).toMatchObject({ status: 404, codigo: 'FOTO_NAO_ENCONTRADA' });
    expect(await ordenar(P2, [mid(61)], b)).toMatchObject({ status: 409, codigo: 'FOTOS_DESATUALIZADAS' });
    expect((await listar(P2)).map((f) => f.midia_id)).toContain(mid(61));
    expect(JSON.stringify(await puxar(B.tenantId, P_B))).not.toContain(arq(61));
    expect(await puxar(B.tenantId, P2)).toBeUndefined();
  });

  it('RN-CAT-04/RN-CAT-23: perfil sem produto.enriquecer recebe 403 PERFIL_SEM_ACESSO nas escritas (promotor nunca escreve); todos consultam', async () => {
    for (const perfil of ['vendedor', 'promotor', 'supervisor', 'gerente'] as Perfil[]) {
      const u: Usuario = { ...analista(), perfil };
      expect(await adicionar(P1, 91, u), perfil).toMatchObject({ status: 403, codigo: 'PERFIL_SEM_ACESSO' });
      expect(await remover(P1, 2, u), perfil).toMatchObject({ status: 403, codigo: 'PERFIL_SEM_ACESSO' });
      expect(await ordenar(P1, [mid(2)], u), perfil).toMatchObject({ status: 403, codigo: 'PERFIL_SEM_ACESSO' });
      expect((await chamar(u, 'GET', ROTAS_CATALOGO.fotosProduto, { params: { id: P2 } })).status, perfil).toBe(200);
    }
    for (const perfil of ['analista', 'admin'] as Perfil[]) expect((await adicionar(P1, 92, { ...analista(), perfil })).status, perfil).toBe(201);
    await remover(P1, 92);
  });

  it('RN-CORE-03: sem a licença do Catálogo, 403 MODULO_INATIVO em todas as rotas e nada é gravado', async () => {
    const sem: Usuario = { ...analista(), modulos: ['core'] };
    const antes = await ordemDe(P2);
    expect(await adicionar(P2, 95, sem)).toMatchObject({ status: 403, codigo: 'MODULO_INATIVO' });
    expect(await remover(P2, 61, sem)).toMatchObject({ status: 403, codigo: 'MODULO_INATIVO' });
    expect(await ordenar(P2, [mid(61)], sem)).toMatchObject({ status: 403, codigo: 'MODULO_INATIVO' });
    expect(await chamar(sem, 'GET', ROTAS_CATALOGO.fotosProduto, { params: { id: P2 } })).toMatchObject({ status: 403, codigo: 'MODULO_INATIVO' });
    expect(await ordemDe(P2)).toEqual(antes);
  });

  it('RN-CAT-23: corpo inválido (id fora do formato, campo extra, lista vazia) dá 400', async () => {
    expect(await chamar(analista(), 'POST', ROTAS_CATALOGO.fotosProduto, { params: { id: P1 }, corpo: { id: 'x', arquivo_id: arq(1) } })).toMatchObject({ status: 400 });
    expect(await chamar(analista(), 'POST', ROTAS_CATALOGO.fotosProduto, { params: { id: P1 }, corpo: { id: mid(1), arquivo_id: arq(1), ordem: 1 } })).toMatchObject({ status: 400 });
    expect(await ordenar(P1, [])).toMatchObject({ status: 400 });
  });
});
