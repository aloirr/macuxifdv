/**
 * T-0119 (🟡 da revisão R-20261108-183906): corrida entre a invalidação do retrato do catálogo e a carga. Repositório com banco e Core
 * falsos: o Core responde quando o teste manda, e o catálogo "vira" de uma versão para outra entre as leituras.
 */
import type { ClienteBanco, ContextoBase, TransacaoTenant } from '@macuxi/platform-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provedoresSyncCatalogo } from './sync';
import { criarRepositorioPostgres, esquecerRetratoCatalogo, RECONFERENCIA_RETRATO_MS, SEM_MARCAS, TTL_RETRATO_MS } from './repositorio-postgres';

const TENANT = '0ca00000-0000-4000-8000-0000000000a1';
const PRODUTO = '0ca00000-0000-4000-8000-0000000000b1';

interface Core {
  nome: string;
  /** Segura a resposta do Core até `liberar()`. */
  espera: Promise<void> | null;
  /** Versão barata do Catálogo (`max(updated_at)`) que o banco devolve; ausente = sem versão. */
  versao?: string | null;
  /** Quantas vezes o cadastro foi lido do Core. */
  leituras?: number;
}

function repositorio(core: Core, tenant = TENANT, emSegundoPlano = false) {
  const ctx = { usuario: { id: 'u1', tenant_id: tenant, perfil: 'vendedor' } } as unknown as ContextoBase;
  const db = {
    query: async (sql: string) => ({ rows: sql.includes('greatest') ? [{ versao: core.versao ?? null }] : /tabela_preco_item/.test(sql) ? [{ produto_id: PRODUTO }] : [] }),
  } as unknown as ClienteBanco;
  const tx = {
    consultar: async () => {
      core.leituras = (core.leituras ?? 0) + 1;
      const nome = core.nome; // o catálogo é lido AGORA, a resposta só chega depois da espera
      if (core.espera) await core.espera;
      return { clientes: [], usuarios: [], produtos: [{ id: PRODUTO, sku: 'S-1', nome, unidade: 'UN', ativo: true }] };
    },
  } as unknown as TransacaoTenant;
  // com `emSegundoPlano` a renovação roda por `ctx.comTenant` (como na API); sem ele, na própria chamada
  if (emSegundoPlano) (ctx as unknown as { comTenant: unknown }).comTenant = (fn: (d: ClienteBanco, t: TransacaoTenant) => Promise<unknown>) => fn(db, tx);
  return criarRepositorioPostgres({ marcas: SEM_MARCAS })(ctx, db, tx);
}

function porta(): { espera: Promise<void>; liberar: () => void } {
  let liberar!: () => void;
  const espera = new Promise<void>((r) => (liberar = r));
  return { espera, liberar };
}

describe('Catálogo: retrato do catálogo em memória × invalidação (T-0119)', () => {
  beforeEach(() => esquecerRetratoCatalogo());

  it('T-0119: um descarte durante a carga não deixa o retrato velho (a carga em andamento não grava de volta)', async () => {
    const core: Core = { nome: 'Velho', espera: null };
    const { espera, liberar } = porta();
    core.espera = espera;
    const carga = repositorio(core).produtosEmCache!(); // lê "Velho" e fica esperando
    await Promise.resolve();
    esquecerRetratoCatalogo(TENANT); // a gravação chegou no meio da carga
    liberar();
    expect((await carga)[0]!.nome).toBe('Velho'); // quem pediu antes da gravação recebe o que leu
    core.nome = 'Novo';
    core.espera = null;
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Novo'); // mas o velho não virou retrato
  });

  it('T-0119: uma carga velha que termina depois de uma mais nova não a sobrescreve', async () => {
    const core: Core = { nome: 'Velho', espera: null };
    const { espera, liberar } = porta();
    core.espera = espera;
    const velha = repositorio(core).produtosEmCache!(); // fica presa
    await Promise.resolve();
    esquecerRetratoCatalogo(TENANT);
    core.nome = 'Novo';
    core.espera = null;
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Novo'); // carga nova termina primeiro e vira retrato
    liberar();
    await velha;
    core.nome = 'Outro'; // se o retrato tivesse sido sobrescrito, a próxima leitura viria dele; se estiver correto, é o Novo (dentro do TTL)
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Novo');
  });

  it('T-0119: gravação seguida de busca devolve o dado novo (busca no meio da transação + descarte depois do commit)', async () => {
    const core: Core = { nome: 'Velho', espera: null };
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Velho');
    // a rota descarta antes de gravar...
    esquecerRetratoCatalogo(TENANT);
    // ...outra requisição busca antes do COMMIT e enxerga o catálogo ainda sem a mudança (isolamento da transação): guarda o velho
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Velho');
    // COMMIT: o catálogo agora é outro, e a rota descarta de novo (aposGravar)
    core.nome = 'Novo';
    esquecerRetratoCatalogo(TENANT);
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Novo');
  });

  it('T-0119: o descarte de um tenant não derruba o retrato de outro; esquecer tudo derruba os dois', async () => {
    const outro = '0ca00000-0000-4000-8000-0000000000a2';
    const core: Core = { nome: 'V1', espera: null };
    await repositorio(core).produtosEmCache!();
    await repositorio(core, outro).produtosEmCache!();
    core.nome = 'V2';
    esquecerRetratoCatalogo(TENANT);
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('V2');
    expect((await repositorio(core, outro).produtosEmCache!())[0]!.nome).toBe('V1');
    esquecerRetratoCatalogo();
    expect((await repositorio(core, outro).produtosEmCache!())[0]!.nome).toBe('V2');
  });

  it('T-0119: falha na carga não deixa retrato nem trava a próxima leitura', async () => {
    const core: Core = { nome: 'V1', espera: null };
    const ctx = { usuario: { id: 'u1', tenant_id: TENANT, perfil: 'vendedor' } } as unknown as ContextoBase;
    const db = { query: async () => ({ rows: [{ produto_id: PRODUTO }] }) } as unknown as ClienteBanco;
    const quebrado = { consultar: async () => { throw new Error('Core fora do ar'); } } as unknown as TransacaoTenant;
    await expect(criarRepositorioPostgres({ marcas: SEM_MARCAS })(ctx, db, quebrado).produtosEmCache!()).rejects.toThrow('Core fora do ar');
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('V1');
  });
});

describe('Catálogo: retrato renovado em segundo plano (T-0119, stale-while-revalidate)', () => {
  beforeEach(() => {
    esquecerRetratoCatalogo();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const puxarConteudo = provedoresSyncCatalogo.find((p) => p.entidade.nome === 'produto_conteudo')!.puxar!;
  const pedido = { desde: null, ate: '2026-12-12T00:00:00Z', limite: 100 }; // hora-fixa-ok: horizonte do teste

  function contextoDeCarga(tamanho: number, falha = false) {
    const linhas = Array.from({ length: tamanho }, (_, i) => ({ id: String(i) }));
    const consultar = vi.fn(async () => {
      if (falha) throw new Error('Core indisponível');
      return { produtos: [{ id: PRODUTO, sku: 'SKU1', nome: 'Carregado', unidade: 'UN', ativo: true }] };
    });
    const db = {
      query: async (sql: string) => ({
        rows: sql.includes('limit $4') ? linhas : sql.includes('distinct produto_id') ? [{ produto_id: PRODUTO }] : [],
      }),
    } as unknown as ClienteBanco;
    const ctx = {
      usuario: { tenant_id: TENANT },
      agora: () => new Date(pedido.ate),
      comTenant: (fn: (d: ClienteBanco, t: TransacaoTenant) => Promise<unknown>) => fn(db, { consultar } as unknown as TransacaoTenant),
      log: { warn: vi.fn() },
    } as unknown as ContextoBase;
    return { ctx, consultar };
  }

  it('RN-CAT-01: primeira página cheia antecipa um único retrato, sem segurar o pull nem compartilhar entre empresas', async () => {
    const { ctx, consultar } = contextoDeCarga(100);
    await Promise.all([puxarConteudo(ctx, pedido), puxarConteudo(ctx, pedido)]);
    expect(consultar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(consultar).toHaveBeenCalledTimes(1);
    const core = { nome: 'Outra', espera: null };
    expect((await repositorio(core).produtosEmCache!())[0]!.nome).toBe('Carregado');
    expect((await repositorio(core, 'outro').produtosEmCache!())[0]!.nome).toBe('Outra');
  });

  it('RN-CAT-01: páginas curtas, deltas e invalidação durante a espera não iniciam carga', async () => {
    const curta = contextoDeCarga(1);
    const cheia = contextoDeCarga(100);
    await puxarConteudo(curta.ctx, pedido);
    await puxarConteudo(cheia.ctx, { ...pedido, desde: { id: PRODUTO, updated_at: pedido.ate } });
    await vi.advanceTimersByTimeAsync(2_000);
    await puxarConteudo(cheia.ctx, pedido);
    esquecerRetratoCatalogo(TENANT);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(curta.consultar).not.toHaveBeenCalled();
    expect(cheia.consultar).not.toHaveBeenCalled();
  });

  it('RN-CAT-01: falha no aquecimento não impede nova leitura do catálogo', async () => {
    const { ctx, consultar } = contextoDeCarga(100, true);
    await puxarConteudo(ctx, pedido);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(consultar).toHaveBeenCalledTimes(1);
    expect((await repositorio({ nome: 'Recuperado', espera: null }).produtosEmCache!())[0]!.nome).toBe('Recuperado');
  });

  it('RF-CAT-01 (T-0119): TTL vencido e versão igual — serve o mesmo retrato e não relê o cadastro', async () => {
    const core: Core = { nome: 'V1', espera: null, versao: '2026-11-11 10:00:00+00' };
    const primeira = await repositorio(core).produtosEmCache!();
    const leituras = core.leituras;
    await vi.advanceTimersByTimeAsync(TTL_RETRATO_MS + 1_000);
    expect(await repositorio(core).produtosEmCache!()).toBe(primeira);
    expect(core.leituras).toBe(leituras);
    // o retrato foi reconfirmado: dentro do novo TTL nem a versão é consultada
    expect(await repositorio(core).produtosEmCache!()).toBe(primeira);
  });

  it('RF-CAT-01 (T-0119): TTL vencido e versão nova — quem pede recebe o retrato antigo na hora e o novo entra depois, em segundo plano', async () => {
    const core: Core = { nome: 'V1', espera: null, versao: 'v1' };
    const primeira = await repositorio(core, TENANT, true).produtosEmCache!();
    core.nome = 'V2';
    core.versao = 'v2';
    await vi.advanceTimersByTimeAsync(TTL_RETRATO_MS + 1_000);
    const durante = await repositorio(core, TENANT, true).produtosEmCache!();
    expect(durante).toBe(primeira); // não esperou a renovação
    expect(durante[0]!.nome).toBe('V1');
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await repositorio(core, TENANT, true).produtosEmCache!())[0]!.nome).toBe('V2');
  });

  it('RF-CAT-01 (T-0119): uma só renovação por tenant, mesmo com várias requisições no TTL vencido', async () => {
    const core: Core = { nome: 'V1', espera: null, versao: 'v1' };
    await repositorio(core, TENANT, true).produtosEmCache!();
    const antes = core.leituras!;
    core.versao = 'v2';
    await vi.advanceTimersByTimeAsync(TTL_RETRATO_MS + 1_000);
    await Promise.all([1, 2, 3, 4, 5].map(() => repositorio(core, TENANT, true).produtosEmCache!()));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(core.leituras).toBe(antes + 1);
  });

  it('RF-CAT-01 (T-0119): versão mudou mas o conteúdo é o mesmo — mantém a lista (e o índice) em vez de trocar', async () => {
    const core: Core = { nome: 'V1', espera: null, versao: 'v1' };
    const primeira = await repositorio(core, TENANT, true).produtosEmCache!();
    core.versao = 'v2'; // por exemplo, só um preço mudou
    await vi.advanceTimersByTimeAsync(TTL_RETRATO_MS + 1_000);
    await repositorio(core, TENANT, true).produtosEmCache!();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await repositorio(core, TENANT, true).produtosEmCache!()).toBe(primeira);
  });

  it('RF-CAT-01 (T-0119): sem mudança de versão, o cadastro do Core ainda é relido depois da reconferência', async () => {
    const core: Core = { nome: 'V1', espera: null, versao: 'v1' };
    await repositorio(core, TENANT, true).produtosEmCache!();
    core.nome = 'V2'; // mudou no Core, que a versão não enxerga
    await vi.advanceTimersByTimeAsync(RECONFERENCIA_RETRATO_MS + 1_000);
    await repositorio(core, TENANT, true).produtosEmCache!();
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await repositorio(core, TENANT, true).produtosEmCache!())[0]!.nome).toBe('V2');
  });

  it('A-2C-03: dois tenants em pull simultâneo antecipam independentemente (sem flag global bloqueando o 2º tenant)', async () => {
    const TENANT_B = '0ca00000-0000-4000-8000-0000000000a2';
    const a = contextoDeCarga(100);
    const b = contextoDeCarga(100);
    (b.ctx.usuario as { tenant_id: string }).tenant_id = TENANT_B;
    await Promise.all([puxarConteudo(a.ctx, pedido), puxarConteudo(b.ctx, pedido)]);
    expect(a.consultar).not.toHaveBeenCalled();
    expect(b.consultar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(a.consultar).toHaveBeenCalledTimes(1);
    expect(b.consultar).toHaveBeenCalledTimes(1);
  });

  it('A-2C-03: páginas seguintes cheias de produto_conteudo adiam a antecipação até o fim do pull (zero competição no meio do sync)', async () => {
    const { ctx, consultar } = contextoDeCarga(100);
    // Página 1 cheia arma o debounce (1.500 ms)
    await puxarConteudo(ctx, pedido);
    await vi.advanceTimersByTimeAsync(800);
    expect(consultar).not.toHaveBeenCalled();
    // Página 2 cheia (desde !== null) adia o timer por mais 1.500 ms
    await puxarConteudo(ctx, { ...pedido, desde: { id: PRODUTO, updated_at: pedido.ate } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(consultar).not.toHaveBeenCalled();
    // Página 3 cheia adia novamente
    await puxarConteudo(ctx, { ...pedido, desde: { id: PRODUTO, updated_at: pedido.ate } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(consultar).not.toHaveBeenCalled();
    // Após terminar o pull (mais 1.000 ms), dispara uma única vez
    await vi.advanceTimersByTimeAsync(1_000);
    expect(consultar).toHaveBeenCalledTimes(1);
  });

  it('A-2C-05: ativosNoCore devolve apenas os produtos que seguem ativos no Core', async () => {
    const PROD_INATIVO = '0ca00000-0000-4000-8000-0000000000b2';
    const ctx = { usuario: { id: 'u1', tenant_id: TENANT, perfil: 'vendedor' } } as unknown as ContextoBase;
    const db = { query: async () => ({ rows: [] }) } as unknown as ClienteBanco;
    const tx = {
      consultar: async () => ({
        clientes: [],
        usuarios: [],
        produtos: [
          { id: PRODUTO, sku: 'S-1', nome: 'Ativo', unidade: 'UN', ativo: true },
          { id: PROD_INATIVO, sku: 'S-2', nome: 'Inativo', unidade: 'UN', ativo: false },
        ],
      }),
    } as unknown as TransacaoTenant;
    const repo = criarRepositorioPostgres({ marcas: SEM_MARCAS })(ctx, db, tx);
    const ativos = await repo.ativosNoCore!([PRODUTO, PROD_INATIVO]);
    expect([...ativos]).toEqual([PRODUTO]);
  });
});

