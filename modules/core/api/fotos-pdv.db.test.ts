/**
 * Fotos do cliente (RN-CORE-81, RN-CORE-38; T-0200) × Postgres real (fixture dois-tenants, RLS, papel macuxi_app; migração 0110):
 * push da 1ª à 5ª foto do mesmo item (ficam 3, a mais antiga sai com o arquivo descartado), a nova mais antiga sai na hora, reenvio
 * pelo id (inclusive o excluído) sem nova escrita, dois pushes simultâneos não passam de 3, carteira, GET do BKO (ordem, `pode_abrir`,
 * `fotos` vazio para o vendedor em documento), licença do módulo e o pull incremental (a não vigente volta como removida). Pula sem Postgres.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { criarPermissoes, verificarAcao, type ItemPush, type UsuarioAutenticado } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ResumoFotosClienteSchema } from '../contracts';
import { FOTOS_POR_ITEM_MAX } from '../domain';
import { manifest } from '../manifest';
import { A, AmbienteBanco, idDe, U } from './apoio-teste-t0170';
import { rotasDeFotosPdv } from './fotos-pdv';
import { provedoresSyncCore } from './sync';

const FAIXA = '0f070000';
const id = idDe(FAIXA);
const CLIENTE = A.clientes.c3; // carteira do vendedor-1, sem foto na fixture
const FORA = A.clientes.c2; // carteira do vendedor-2
const dia = (n: number) => `2026-11-${String(n).padStart(2, '0')}T15:00:00.000Z`;

describe.skipIf(semBanco())('Core × Postgres: até 3 fotos por item do cliente (RN-CORE-81)', () => {
  const amb = new AmbienteBanco();
  const vendedor = amb.usuario(U.vendedor1, 'vendedor');
  const gerente = amb.usuario(U.gerente, 'gerente');
  const carteira = new Set([CLIENTE, A.clientes.c1]);
  let tipoFachada = '';
  let tipoCnh = '';

  const limpar = async () => {
    await amb.limpar(`delete from plataforma.arquivo where entidade = 'cliente_foto' and entidade_id::text like '${FAIXA}-%'`);
    await amb.limpar(`delete from core.cliente_foto where id::text like '${FAIXA}-%'`);
  };
  const foto = (n: number, tirada: string | null, extra: Record<string, unknown> = {}) => ({ id: id(n), cliente_id: CLIENTE, foto_tipo_id: tipoFachada, arquivo_id: id(100 + n), origem: 'camera', tirada_em: tirada, ...extra });
  const enviar = (n: number, tirada: string | null, u: UsuarioAutenticado = vendedor, extra: Record<string, unknown> = {}) => {
    const payload = foto(n, tirada, extra);
    const item = { entidade: 'cliente_foto', id: String(payload.id), operacao: 'upsert', payload } as ItemPush;
    return provedoresSyncCore.find((p) => p.entidade.nome === 'cliente_foto')!.receber!({ ...amb.ctx(u, { carteira }) } as never, [item]);
  };
  const vivas = async () =>
    (await amb.admin.query<{ id: string; vigente: boolean }>(`select id, vigente from core.cliente_foto where cliente_id = $1 and foto_tipo_id = $2 and deleted_at is null order by tirada_em desc`, [CLIENTE, tipoFachada])).rows;
  const arquivoDescartado = async (n: number) => {
    const a = (await amb.admin.query<{ deleted_at: Date | null; descartado_em: Date | null }>('select deleted_at, descartado_em from plataforma.arquivo where id = $1', [id(100 + n)])).rows[0];
    expect((a?.deleted_at != null)).toBe(a?.descartado_em != null); // as duas marcas andam juntas
    return a?.deleted_at != null;
  };
  const resumo = async (u: UsuarioAutenticado, cliente = CLIENTE) => ResumoFotosClienteSchema.parse(await amb.chamar(rotasDeFotosPdv, 'GET', 'clientes/:id/fotos', u, { params: { id: cliente } }));
  const pull = async (u = vendedor, desde: { updated_at: string; id: string } | null = null) => {
    const p = provedoresSyncCore.find((x) => x.entidade.nome === 'cliente_foto')!;
    const linhas = await p.puxar!(amb.ctx(u, { carteira }), { desde, ate: new Date(Date.now() + 60_000).toISOString(), limite: 1000 }); // hora-fixa-ok: horizonte do pull no banco real
    return (linhas as unknown as Array<{ id: string; deleted_at: string | null; updated_at: string; cliente_id: string; foto_tipo_id: string }>).filter((l) => l.id.startsWith(FAIXA));
  };

  beforeAll(async () => {
    await amb.abrir();
    tipoFachada = (await amb.admin.query<{ id: string }>("select id from core.foto_tipo where tenant_id = $1 and fachada and deleted_at is null", [A.tenantId])).rows[0]!.id;
    tipoCnh = (await amb.admin.query<{ id: string }>("select id from core.foto_tipo where tenant_id = $1 and not fachada and sensivel and deleted_at is null limit 1", [A.tenantId])).rows[0]!.id;
  });
  afterAll(async () => {
    await limpar();
    await amb.fechar();
  });

  it('RN-CORE-81: o limite do domínio e o dos contratos são o mesmo número', () => {
    expect(FOTOS_POR_ITEM_MAX).toBe(3);
  });

  it('RN-CORE-81: da 1ª à 3ª foto ficam todas vivas, só a mais recente é a vigente; a 4ª e a 5ª excluem as mais antigas e descartam o arquivo', async () => {
    await limpar();
    for (const n of [1, 2, 3]) expect(await enviar(n, dia(n))).toEqual([{ id: id(n), status: 'aceito' }]);
    expect(await vivas()).toEqual([{ id: id(3), vigente: true }, { id: id(2), vigente: false }, { id: id(1), vigente: false }]);
    expect(await arquivoDescartado(1)).toBe(false);
    await enviar(4, dia(4));
    expect((await vivas()).map((f) => f.id)).toEqual([id(4), id(3), id(2)]);
    expect((await vivas()).filter((f) => f.vigente).map((f) => f.id)).toEqual([id(4)]);
    expect(await arquivoDescartado(1)).toBe(true);
    expect(await arquivoDescartado(2)).toBe(false);
    await enviar(5, dia(5));
    expect((await vivas()).map((f) => f.id)).toEqual([id(5), id(4), id(3)]);
    expect(await arquivoDescartado(2)).toBe(true);
    const excluida = (await amb.admin.query<{ deleted_at: Date | null; vigente: boolean }>('select deleted_at, vigente from core.cliente_foto where id = $1', [id(1)])).rows[0]!;
    expect(excluida.deleted_at).not.toBeNull();
    expect(excluida.vigente).toBe(false);
  });

  it('RN-CORE-81: a nova mais antiga que as 3 vivas é aceita e sai na hora (a vigente continua a mesma)', async () => {
    expect(await enviar(6, dia(1))).toEqual([{ id: id(6), status: 'aceito' }]);
    expect((await vivas()).map((f) => f.id)).toEqual([id(5), id(4), id(3)]);
    expect((await vivas())[0]).toMatchObject({ vigente: true });
    expect(await arquivoDescartado(6)).toBe(true);
    expect((await amb.admin.query('select 1 from core.cliente_foto where id = $1 and deleted_at is not null', [id(6)])).rowCount).toBe(1);
  });

  it('RN-CORE-81: o reenvio pelo mesmo id (inclusive o da foto excluída) é aceito sem nova escrita', async () => {
    const antes = (await amb.admin.query('select id, deleted_at, vigente, updated_at from core.cliente_foto where id::text like $1 order by id', [`${FAIXA}-%`])).rows;
    expect(await enviar(5, dia(5))).toEqual([{ id: id(5), status: 'aceito' }]);
    expect(await enviar(1, dia(1))).toEqual([{ id: id(1), status: 'aceito' }]);
    expect(await enviar(6, dia(1))).toEqual([{ id: id(6), status: 'aceito' }]);
    const depois = (await amb.admin.query('select id, deleted_at, vigente, updated_at from core.cliente_foto where id::text like $1 order by id', [`${FAIXA}-%`])).rows;
    expect(depois).toEqual(antes);
    expect((await vivas()).map((f) => f.id)).toEqual([id(5), id(4), id(3)]);
  });

  it('RN-CORE-81: dois pushes simultâneos do mesmo item não passam de 3 vivas nem de 1 vigente', async () => {
    await limpar();
    await Promise.all([enviar(11, dia(11)), enviar(12, dia(12), gerente), enviar(13, dia(13)), enviar(14, dia(14), gerente), enviar(15, dia(15))]);
    const v = await vivas();
    expect(v).toHaveLength(3);
    expect(v.filter((f) => f.vigente)).toHaveLength(1);
    expect(v.map((f) => f.id)).toEqual([id(15), id(14), id(13)]);
    expect(v[0]!.vigente).toBe(true);
  });

  it('RN-CORE-04: cliente fora da carteira = FORA_DA_CARTEIRA e nada é gravado', async () => {
    const r = await enviar(20, dia(20), vendedor, { cliente_id: FORA });
    expect(r[0]).toMatchObject({ id: id(20), status: 'rejeitado', codigo: 'FORA_DA_CARTEIRA' });
    expect((await amb.admin.query('select 1 from core.cliente_foto where id = $1', [id(20)])).rowCount).toBe(0);
  });

  it('RN-CORE-81: o GET do BKO devolve até 3 por item, a mais recente primeiro, com autor e tirada_em em UTC; a vigente é o arquivo_id do item', async () => {
    await limpar();
    for (const n of [31, 32, 33, 34]) await enviar(n, dia(n - 20), n % 2 ? vendedor : gerente);
    const r = await resumo(gerente);
    const item = r.itens.find((i) => i.tipo_id === tipoFachada)!;
    expect(item).toMatchObject({ situacao: 'tem', pode_abrir: true, arquivo_id: id(134) });
    expect(item.fotos.map((f) => f.id)).toEqual([id(34), id(33), id(32)]);
    expect(item.fotos).toHaveLength(FOTOS_POR_ITEM_MAX);
    expect(item.fotos[0]).toMatchObject({ arquivo_id: id(134), tirada_em: '2026-11-14T15:00:00.000Z', enviado_por_nome: expect.any(String) });
  });

  it('RN-CORE-38: o vendedor não abre documento sensível (pode_abrir falso, fotos vazio, sem arquivo_id) e abre a fachada', async () => {
    const r = await resumo(vendedor, A.clientes.c1);
    const cnh = r.itens.find((i) => i.tipo_id === tipoCnh)!;
    expect(cnh).toMatchObject({ situacao: 'tem', pode_abrir: false, arquivo_id: null, fotos: [] });
    const fachada = r.itens.find((i) => i.tipo_id === tipoFachada)!;
    expect(fachada.pode_abrir).toBe(true);
    expect(fachada.fotos.length).toBeGreaterThan(0);
    const g = await resumo(gerente, A.clientes.c1);
    expect(g.itens.find((i) => i.tipo_id === tipoCnh)).toMatchObject({ pode_abrir: true });
    expect(g.itens.find((i) => i.tipo_id === tipoCnh)!.fotos.length).toBeGreaterThan(0);
  });

  it('RN-CORE-04: o GET de cliente fora da carteira do vendedor = 404 CLIENTE_NAO_ENCONTRADO', async () => {
    const rota = rotasDeFotosPdv.find((r) => r.metodo === 'GET' && r.caminho === 'clientes/:id/fotos')!;
    await expect(rota.executar({ ...amb.ctx(vendedor, { carteira }), params: { id: FORA } } as never)).rejects.toMatchObject({ codigo: 'CLIENTE_NAO_ENCONTRADO' });
  });

  it('RN-CORE-03: sem a licença do Core as rotas dão 403 MODULO_INATIVO (push e GET usam a mesma ação do manifesto)', () => {
    const permissoes = criarPermissoes([manifest]);
    for (const acao of ['cliente_foto.ver', 'cliente_foto.enviar']) {
      expect(verificarAcao({ id: 'x', tenant_id: A.tenantId, perfil: 'admin', modulos: [] }, permissoes, acao)).toMatchObject({ ok: false, codigo: 'MODULO_INATIVO', status: 403 });
      expect(verificarAcao({ id: 'x', tenant_id: A.tenantId, perfil: 'gerente', modulos: ['core'] }, permissoes, acao).ok).toBe(true);
    }
  });

  it('RN-CORE-81: pull incremental — a 2ª foto volta viva e a 1ª sai como removida; o aparelho fica com 1 linha; depois da 4ª só muda a que saiu', async () => {
    await limpar();
    await enviar(41, dia(1));
    const p1 = await pull();
    expect(p1.filter((l) => l.deleted_at === null).map((l) => l.id)).toEqual([id(41)]);
    const marca = p1.at(-1)!;
    await enviar(42, dia(2));
    const p2 = await pull(vendedor, { updated_at: marca.updated_at, id: marca.id });
    expect(p2.find((l) => l.id === id(41))!.deleted_at).not.toBeNull();
    expect(p2.find((l) => l.id === id(42))!.deleted_at).toBeNull();
    // o aparelho aplica as linhas na ordem: fica só a vigente
    const aparelho = new Map<string, string | null>();
    for (const l of [...p1, ...p2]) aparelho.set(l.id, l.deleted_at);
    expect([...aparelho].filter(([, d]) => d === null).map(([i]) => i)).toEqual([id(42)]);
    // carga inicial (sem cursor): a 3ª e a 4ª; a não vigente continua removida
    await enviar(43, dia(3));
    const todas = await pull();
    expect(todas.filter((l) => l.deleted_at === null).map((l) => l.id)).toEqual([id(43)]);
    expect(todas.filter((l) => l.deleted_at !== null).map((l) => l.id).sort()).toEqual([id(41), id(42)]);
  });

  it('RN-CORE-81: o push não grava dado pessoal em log (só o resultado por item)', async () => {
    expect(amb.linhasDeLog.join('')).not.toContain(CLIENTE);
  });
});
