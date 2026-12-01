/**
 * T-0200 (RN-CORE-81, RN-CORE-38; desenho docs/desenho/fotos-cliente.md §10 linha 6) — fotos do cliente de ponta a ponta, com o
 * MOTOR DE SYNC REAL do aparelho e a API REAL (`createApp`, Postgres como macuxi_app, RLS; migração 0110) e o laço do expurgo do
 * worker (`expurgarArquivos`, papel macuxi_worker) sobre o armazenamento falso em memória (a mesma porta `ArmazenamentoArquivos`).
 *
 * Cadeia: `enviarFotoPdv` do app do Core (captura do shell → fila de itens + fila de arquivos) → `POST /v1/sync/push` (a regra da
 * 4ª foto) → `PUT /v1/arquivos/:id` (bytes; o descartado responde 200 `{ descartado: true }` sem gravar) → pull `cliente_foto` (o
 * aparelho fica só com a última) → `GET /v1/core/clientes/:id/fotos` (o BKO vê 3, a mais recente primeiro) → `GET /v1/arquivos/:id`
 * (a excluída dá 404) → expurgo (os bytes da excluída saem da guarda).
 *
 * ORÁCULOS (texto da RN-CORE-81 e dos critérios 1, 2, 5 e 6 da T-0200, nunca o código):
 *  - "guarda no máximo 3 fotos; quando entra a 4ª, a mais antiga é excluída, sem aviso, e some do BKO e da guarda";
 *  - "mais antiga" = menor instante da foto (`tirada_em`): o esperado sai daqui, ordenando o que o aparelho mandou;
 *  - "o app mostra só a última"; "a API revalida o limite, o escopo de carteira e a licença do módulo";
 *  - "sem dado pessoal em log": o log da API não leva nome de cliente, nome de usuário nem e-mail.
 * Fixture: dois-tenants (nomes fictícios), UUIDs gerados no "aparelho"; o nome passado à fila é "Cliente Teste".
 */
import { randomUUID } from 'node:crypto';
import { ResumoFotosClienteSchema, type ClienteFotoSync, type FotoTipoSync, type ResumoFotosCliente } from '@macuxi/core/contracts';
import { semBanco } from '@macuxi/db/teste/estado';
import type { LinhaSync } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { criarArmazenamentoEmMemoria } from '../../apps/api/src/arquivos';
import { criarBancoApp } from '../../apps/api/src/banco';
import { opcoesLogger } from '../../apps/api/src/config';
import { expurgarArquivos } from '../../apps/api/src/expurgo-arquivos';
import { licencasDoBanco } from '../../apps/api/src/licencas';
import { resumoDeFotosDoPdv } from '../../modules/core/app/lib/cliente360-local';
import { enviarFotoPdv } from '../../modules/core/app/lib/enviar-foto-pdv';
import { definirCapturaFotoPdv, pedidoDeAbrirFotoPdv, type CapturaFotoPdv } from '../../modules/core/app/lib/foto-fachada';
import { fotosComPendentes, type FotoPdvPush } from '../../modules/core/domain';
import { contadorDoAmpliar, legendaDaFoto } from '../../modules/core/web/lib/fotos-cliente';
import { A, B, comToken, erroDe, puxarTudo, subirApi, type ApiDeTeste } from '../integracao/apoio/api';
import { aparelhoCampo, esperarHorizonte, jpeg, type AparelhoCampo } from '../integracao/apoio/campo';
import { coletor } from '../integracao/apoio/coletor-log';

const NOME_CLIENTE = 'Cliente Teste';
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A câmera do shell: grava `fotos/<id>.jpg` no aparelho e devolve a foto (id gerado no aparelho). */
function camera(ap: AparelhoCampo, ids: string[]): CapturaFotoPdv {
  return {
    escolher: async () => {
      const id = randomUUID();
      ap.fotos.set(`fotos/${id}.jpg`, jpeg(ids.length + 1));
      ids.push(id);
      return { id, origem: 'camera', largura_px: 1600, altura_px: 1200 };
    },
    camera: async () => null,
    galeria: async () => null,
  };
}

describe.skipIf(semBanco())('T-0200 — fotos do cliente de ponta a ponta: até 3 no BKO, só a última no app, a 4ª exclui a mais antiga (RN-CORE-81)', () => {
  let api: ApiDeTeste;
  let worker: pg.Pool;
  const guarda = criarArmazenamentoEmMemoria();
  const log = coletor();
  let tipos: FotoTipoSync[] = [];
  let fachada: FotoTipoSync;
  let documento: FotoTipoSync; // sensível (RN-CORE-38): só admin, analista, gerente e supervisor abrem
  const tk = { gerente: '', vendedor: '', adminB: '', vendedorB: '' };
  /** Comandos que o aparelho do vendedor mandou para a fachada do c3, na ordem da captura. */
  const enviadas: FotoPdvPush[] = [];
  const arquivosVendedor: string[] = [];

  beforeAll(async () => {
    api = await subirApi({ arquivos: guarda, logger: { ...opcoesLogger('info'), stream: log.stream } });
    if (!api.banco.urlWorker) throw new Error('banco de teste sem urlWorker (MACUXI_PG_WORKER_SENHA)');
    worker = new pg.Pool({ connectionString: api.banco.urlWorker, max: 2 });
    tipos = (await api.admin.query<FotoTipoSync>('select id, nome, obrigatorio, sensivel, fachada, ordem, ativo, external_id, updated_at, deleted_at from core.foto_tipo where tenant_id = $1 and deleted_at is null', [A.tenantId])).rows;
    fachada = tipos.find((t) => t.fachada)!;
    documento = tipos.find((t) => !t.fachada && t.sensivel)!;
    expect(fachada && documento, 'fixture dois-tenants sem a Fachada ou sem o documento sensível em A').toBeTruthy();
    tk.gerente = (await api.sessao('gerente@exemplo.com.br')).access_token;
    tk.vendedor = (await api.sessao('vendedor@exemplo.com.br')).access_token;
    tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
    tk.vendedorB = (await api.sessao('vendedor@exemplo.com.br', B)).access_token;
  });
  afterEach(() => definirCapturaFotoPdv(null));
  afterAll(async () => {
    await worker?.end().catch(() => undefined);
    await api?.fechar();
  });

  const resumoBko = async (token: string, cliente: string): Promise<ResumoFotosCliente> => {
    const r = await api.chamar(token, { method: 'GET', url: `/v1/core/clientes/${cliente}/fotos` });
    expect(r.statusCode, r.body).toBe(200);
    return ResumoFotosClienteSchema.parse(r.json());
  };
  const chaveDe = async (arquivoId: string) =>
    (await api.admin.query<{ chave_armazenamento: string | null }>('select chave_armazenamento from plataforma.arquivo where id = $1', [arquivoId])).rows[0]?.chave_armazenamento ?? null;
  /** O que a ficha do app mostra para o item (mesma composição do `montarFichaLocal`): linhas do pull + a fila sobreposta. */
  const fichaDoApp = async (ap: AparelhoCampo, cliente: string) => {
    const pendentes = ap.motor.sobreposicao(['cliente_foto']).map((i) => i.payload as FotoPdvPush);
    const linhas = (await ap.motor.linhas<ClienteFotoSync & LinhaSync>('cliente_foto')).filter((l) => l.cliente_id === cliente);
    const vivas = linhas.filter((l) => !l.deleted_at && l.foto_tipo_id === fachada.id);
    const r = resumoDeFotosDoPdv({ tipos, fotos: fotosComPendentes(linhas, pendentes, tipos) as ClienteFotoSync[], na_fila: pendentes.map((p) => p.foto_tipo_id) })!;
    return { vivas, item: r.itens.find((i) => i.tipo_id === fachada.id)! };
  };
  /** Captura offline (modo avião: a fila segura tudo) com instantes distintos; depois o sinal volta e o shell sincroniza. */
  async function fotografarEEnviar(ap: AparelhoCampo, cliente: string, n: number, ids: string[], guardarEm?: FotoPdvPush[]) {
    ap.online.valor = false;
    definirCapturaFotoPdv(camera(ap, ids));
    for (let i = 0; i < n; i += 1) {
      expect(await enviarFotoPdv(ap, { clienteId: cliente, nomeCliente: NOME_CLIENTE, tipo: fachada })).toEqual({ kind: 'enviada' });
      await pausa(15); // `tirada_em` em milissegundos: instantes distintos, como fotos tiradas uma depois da outra
    }
    const fila = ap.motor.estado().fila.filter((i) => i.entidade === 'cliente_foto' && i.situacao === 'pendente');
    guardarEm?.push(...fila.slice(-n).map((i) => i.payload as FotoPdvPush));
    ap.online.valor = true;
    expect(await ap.sincronizar(), ap.motor.estado().erro ?? '').toBe(true);
  }
  /** RN-CORE-81 pelo texto: as 3 de maior `tirada_em`, a mais recente primeiro. */
  const esperadoPelaRegra = (fotos: ReadonlyArray<Pick<FotoPdvPush, 'arquivo_id' | 'tirada_em'>>) => [...fotos].sort((a, b) => b.tirada_em.localeCompare(a.tirada_em)).slice(0, 3).map((f) => f.arquivo_id);

  it('critérios 1 e 2: 3 fotos e depois a 4ª da fachada (vendedor, c3) → o app fica só com a última; o BKO com as 3 mais recentes; a 1ª sai do BKO, dá 404 e some da guarda no laço do expurgo', async () => {
    const ap = await aparelhoCampo(api, 'vendedor@exemplo.com.br');
    expect(await ap.sincronizar(), ap.motor.estado().erro ?? '').toBe(true);

    await fotografarEEnviar(ap, A.clientes.c3, 3, arquivosVendedor, enviadas);
    // as 3 sobem com bytes: nenhuma exclusão ainda
    for (const a of arquivosVendedor) expect(guarda.chaves(), `bytes da foto ${a}`).toContain(await chaveDe(a));
    expect((await resumoBko(tk.gerente, A.clientes.c3)).itens.find((i) => i.tipo_id === fachada.id)!.fotos.map((f) => f.arquivo_id)).toEqual(esperadoPelaRegra(enviadas));

    await fotografarEEnviar(ap, A.clientes.c3, 1, arquivosVendedor, enviadas);
    expect(enviadas).toHaveLength(4);
    expect(ap.motor.estado().fila.filter((i) => i.situacao === 'pendente')).toEqual([]);
    expect(ap.motor.arquivosPendentes()).toEqual([]);
    const [primeira, , , quarta] = arquivosVendedor as [string, string, string, string];

    // BKO (critério 1 e valor × regra): exatamente as 3 de maior tirada_em, a mais recente primeiro, com a tirada_em que o aparelho mandou
    const bko = (await resumoBko(tk.gerente, A.clientes.c3)).itens.find((i) => i.tipo_id === fachada.id)!;
    expect(bko.fotos.map((f) => f.arquivo_id)).toEqual(esperadoPelaRegra(enviadas));
    expect(bko.fotos.map((f) => f.arquivo_id)).not.toContain(primeira);
    expect(bko).toMatchObject({ situacao: 'tem', pode_abrir: true });
    expect(bko.fotos[0]!.arquivo_id).toBe(quarta); // a vigente = a mais recente (destaque): fotos[0]
    expect(bko).not.toHaveProperty('arquivo_id'); // o item não repete o arquivo_id de fotos[0]
    for (const f of bko.fotos) expect(f.tirada_em).toBe(new Date(enviadas.find((e) => e.arquivo_id === f.arquivo_id)!.tirada_em).toISOString());
    expect(bko.fotos.every((f) => f.enviado_por_nome === 'Vendedor Um')).toBe(true);

    // banco: a 1ª com deleted_at (e sem vigente); o arquivo dela descartado (deleted_at + descartado_em); as outras vivas, uma vigente
    const linhas = (await api.admin.query<{ arquivo_id: string; deleted_at: Date | null; vigente: boolean }>(
      'select arquivo_id, deleted_at, vigente from core.cliente_foto where tenant_id = $1 and cliente_id = $2 and foto_tipo_id = $3',
      [A.tenantId, A.clientes.c3, fachada.id],
    )).rows;
    expect(linhas.filter((l) => !l.deleted_at).map((l) => l.arquivo_id).sort()).toEqual(arquivosVendedor.slice(1).sort());
    expect(linhas.filter((l) => l.vigente).map((l) => l.arquivo_id)).toEqual([quarta]);
    expect(linhas.find((l) => l.arquivo_id === primeira)).toMatchObject({ deleted_at: expect.any(Date), vigente: false });
    const arq = (await api.admin.query<{ id: string; deleted_at: Date | null; descartado_em: Date | null; bytes_removidos_em: Date | null }>(
      'select id, deleted_at, descartado_em, bytes_removidos_em from plataforma.arquivo where id = any($1::uuid[])',
      [arquivosVendedor],
    )).rows;
    const da = (id: string) => arq.find((a) => a.id === id)!;
    expect(da(primeira)).toMatchObject({ deleted_at: expect.any(Date), descartado_em: expect.any(Date), bytes_removidos_em: null });
    for (const a of arquivosVendedor.slice(1)) expect(da(a)).toMatchObject({ deleted_at: null, descartado_em: null });

    // abrir a foto (ADR 0010): a excluída dá 404 na hora; a vigente abre
    expect((await api.chamar(tk.gerente, { method: 'GET', url: `/v1/arquivos/${primeira}` })).statusCode).toBe(404);
    expect((await api.chamar(tk.gerente, { method: 'GET', url: `/v1/arquivos/${quarta}` })).statusCode).toBe(200);

    // app (critério 2): depois do pull incremental, o aparelho tem UMA linha viva no item, a última; a ficha aponta para ela
    await esperarHorizonte();
    expect(await ap.sincronizar(), ap.motor.estado().erro ?? '').toBe(true);
    const ficha = await fichaDoApp(ap, A.clientes.c3);
    expect(ficha.vivas.map((l) => l.arquivo_id)).toEqual([quarta]);
    expect(ficha.item).toMatchObject({ situacao: 'tem', na_fila: false, arquivo_id: quarta });
    expect(Date.parse(ficha.item.tirada_em!)).toBe(Date.parse(enviadas[3]!.tirada_em)); // o pull manda microssegundos; o instante é o mesmo
    // o Gestão lê o mesmo pull: o gerente também recebe só a última viva
    const pullGerente = (await puxarTudo<ClienteFotoSync>(api, tk.gerente, 'cliente_foto')).filter((l) => l.cliente_id === A.clientes.c3 && l.foto_tipo_id === fachada.id);
    expect(pullGerente.filter((l) => !l.deleted_at).map((l) => l.arquivo_id)).toEqual([quarta]);

    // a guarda: antes do laço os bytes da 1ª ainda estão lá; o laço do expurgo (macuxi_worker) tira original e miniatura e marca
    const chavePrimeira = (await chaveDe(primeira))!;
    expect(guarda.chaves()).toContain(chavePrimeira);
    for (let i = 0; i < 10; i += 1) if ((await expurgarArquivos(worker, guarda)).removidos === 0) break;
    expect(guarda.chaves()).not.toContain(chavePrimeira);
    expect(guarda.chaves().some((c) => c.includes(primeira))).toBe(false);
    for (const a of arquivosVendedor.slice(1)) expect(guarda.chaves()).toContain(await chaveDe(a));
    const marcada = (await api.admin.query<{ bytes_removidos_em: Date | null }>('select bytes_removidos_em from plataforma.arquivo where id = $1', [primeira])).rows[0]!;
    expect(marcada.bytes_removidos_em).toBeInstanceOf(Date);
    // reenvio do comando da 1ª (idempotência do aparelho): aceito, sem voltar a viver
    const r = await api.chamar(tk.vendedor, { method: 'POST', url: '/v1/sync/push', payload: { itens: [{ entidade: 'cliente_foto', id: enviadas[0]!.id, operacao: 'upsert', payload: enviadas[0] }] } });
    expect(r.statusCode, r.body).toBe(200);
    expect((r.json() as { resultados: Array<{ status: string }> }).resultados.map((x) => x.status)).toEqual(['aceito']);
    expect((await resumoBko(tk.gerente, A.clientes.c3)).itens.find((i) => i.tipo_id === fachada.id)!.fotos.map((f) => f.arquivo_id)).toEqual(esperadoPelaRegra(enviadas));
  });

  it('critério 1 e 5: promotor envia 4 fotos offline de uma vez (c1) → o servidor guarda as 3 mais recentes; o arquivo da excluída é dado por enviado (PUT 200 descartado) sem bytes na guarda; pedido do promotor é recusado', async () => {
    const ap = await aparelhoCampo(api, 'promotor@exemplo.com.br');
    expect(await ap.sincronizar(), ap.motor.estado().erro ?? '').toBe(true);
    const ids: string[] = [];
    const lote: FotoPdvPush[] = [];
    // a fixture dois-tenants já dá ao c1 uma fachada com tirada_em = "hoje" 12:00 UTC (hoje no fuso de A): entre 00h e 08h de
    // Manaus ela fica À FRENTE das fotos do lote (liberar da v1.0.46, 01/12 07h UTC). A RN-CORE-81 conta as fotos do item, não
    // só as do lote: o oráculo entra com ela, pela tirada_em gravada.
    const antes = (await api.admin.query<{ arquivo_id: string; tirada_em: Date }>(
      'select arquivo_id, tirada_em from core.cliente_foto where tenant_id = $1 and cliente_id = $2 and foto_tipo_id = $3 and deleted_at is null',
      [A.tenantId, A.clientes.c1, fachada.id],
    )).rows.map((f) => ({ arquivo_id: f.arquivo_id, tirada_em: f.tirada_em.toISOString() }));
    expect(antes, 'a fixture dá ao c1 uma fachada (vigente)').toHaveLength(1);
    await fotografarEEnviar(ap, A.clientes.c1, 4, ids, lote);
    expect(ap.motor.estado().fila.filter((i) => i.situacao === 'pendente')).toEqual([]);
    expect(ap.motor.arquivosPendentes()).toEqual([]); // a fila do aparelho não fica tentando o arquivo da excluída

    const esperado = esperadoPelaRegra([...antes, ...lote.map((f) => ({ arquivo_id: f.arquivo_id, tirada_em: new Date(f.tirada_em).toISOString() }))]);
    expect(esperado, 'a mais recente do lote fica').toContain(ids[3]);
    const bko = (await resumoBko(tk.gerente, A.clientes.c1)).itens.find((i) => i.tipo_id === fachada.id)!;
    expect(bko.fotos.map((f) => f.arquivo_id)).toEqual(esperado);
    expect(bko.fotos.filter((f) => ids.includes(f.arquivo_id)).every((f) => f.enviado_por_nome === 'Promotor Alfa')).toBe(true);
    // as do lote que saíram no próprio push (a 1ª sempre; a 2ª também quando a fachada da fixture é mais recente) não sobem
    // bytes à guarda; as que ficaram sobem
    expect(esperado).not.toContain(ids[0]);
    for (const a of ids) expect(guarda.chaves().some((c) => c.includes(a)), `bytes da foto ${a}`).toBe(esperado.includes(a));

    // RN-PRO-01 (CLAUDE.md, regra 7): o promotor envia foto do PDV, mas nunca pedido
    const pid = randomUUID();
    const p = await api.chamar(ap.token.valor, { method: 'POST', url: '/v1/sync/push', payload: { itens: [{ entidade: 'pedido', id: pid, operacao: 'upsert', payload: { id: pid, cliente_id: A.clientes.c1 } }] } });
    expect(p.statusCode, p.body).toBe(200);
    const [res] = (p.json() as { resultados: Array<{ status: string; codigo?: string }> }).resultados;
    expect(res!.status).toBe('rejeitado');
    expect(['MODULO_INATIVO', 'RN-PRO-01']).toContain(res!.codigo);
    expect((await api.admin.query('select 1 from vendedor.pedido where id = $1', [pid])).rowCount).toBe(0);
  });

  it('critério 5 (carteira e perfil): o vendedor não abre documento (pode_abrir falso, fotos []), não vê cliente fora da carteira e não envia para ele', async () => {
    const r = await resumoBko(tk.vendedor, A.clientes.c1);
    expect(r.itens.find((i) => i.tipo_id === documento.id)).toMatchObject({ situacao: 'tem', pode_abrir: false, fotos: [] });
    expect(r.itens.find((i) => i.tipo_id === fachada.id)!.pode_abrir).toBe(true);
    const g = await resumoBko(tk.gerente, A.clientes.c1);
    expect(g.itens.find((i) => i.tipo_id === documento.id)!.fotos.length).toBeGreaterThan(0);

    const fora = await api.chamar(tk.vendedor, { method: 'GET', url: `/v1/core/clientes/${A.clientes.c2}/fotos` });
    expect(fora.statusCode).toBe(404);
    expect(erroDe(fora).codigo).toBe('CLIENTE_NAO_ENCONTRADO');
    const id = randomUUID();
    const payload = { id, cliente_id: A.clientes.c2, foto_tipo_id: fachada.id, arquivo_id: randomUUID(), origem: 'camera', tirada_em: '2026-11-30T15:00:00.000Z' }; // recusado antes de gravar: o instante não importa
    const push = await api.chamar(tk.vendedor, { method: 'POST', url: '/v1/sync/push', payload: { itens: [{ entidade: 'cliente_foto', id, operacao: 'upsert', payload }] } });
    expect(push.statusCode, push.body).toBe(200);
    expect((push.json() as { resultados: Array<{ status: string; codigo?: string }> }).resultados[0]).toMatchObject({ status: 'rejeitado', codigo: 'FORA_DA_CARTEIRA' });
    expect((await api.admin.query('select 1 from core.cliente_foto where id = $1', [id])).rowCount).toBe(0);
  });

  it('multi-tenant: a empresa B não vê o cliente, as fotos nem os arquivos da empresa A (GET do BKO, pull e abrir)', async () => {
    // o admin de B tem o tenant inteiro como carteira: a rota não confere se o cliente existe (comportamento de antes da T-0200,
    // achado de gravidade baixa ao modulo-core) e responde os tipos de B com tudo "falta"; nada de A vaza (RLS)
    const r = await api.chamar(tk.adminB, { method: 'GET', url: `/v1/core/clientes/${A.clientes.c3}/fotos` });
    if (r.statusCode === 200) {
      const resumo = ResumoFotosClienteSchema.parse(r.json());
      expect(resumo.itens.every((i) => i.situacao === 'falta' && i.fotos.length === 0)).toBe(true);
      expect(resumo.itens.some((i) => tipos.some((t) => t.id === i.tipo_id && !t.fachada))).toBe(false); // nenhum tipo próprio de A
      for (const a of arquivosVendedor) expect(r.body).not.toContain(a);
    } else expect(r.statusCode, r.body).toBe(404);
    for (const a of arquivosVendedor.slice(1)) {
      const g = await api.chamar(tk.adminB, { method: 'GET', url: `/v1/arquivos/${a}` });
      expect([403, 404]).toContain(g.statusCode);
      expect(g.headers['content-type'] ?? '').not.toContain('image/');
    }
    const pullB = await puxarTudo<ClienteFotoSync>(api, tk.vendedorB, 'cliente_foto');
    const idsA = new Set(enviadas.map((e) => e.id));
    expect(pullB.filter((l) => idsA.has(l.id) || l.cliente_id === A.clientes.c3)).toEqual([]);
  });

  it('critério 5 (licença): o Core não desliga (RN-CORE-01: 422 nos 3 níveis) e, mesmo com a fonte de licenças sem nenhum módulo, a rota das fotos segue no ar só para o Core; o promotor sem o Vendedor recebe MODULO_INATIVO no pedido', async () => {
    const tkAdmin = (await api.sessao('admin@exemplo.com.br')).access_token;
    for (const [nivel, url] of [
      ['tenant', '/v1/core/licencas/tenant/core'],
      ['perfil', '/v1/core/licencas/perfis/vendedor/core'],
      ['usuario', `/v1/core/licencas/usuarios/${A.usuarios.vendedor1}/core`],
    ] as const) {
      const r = await api.chamar(tkAdmin, { method: 'PUT', url, payload: { ativo: false } });
      expect(r.statusCode, `${nivel}: ${r.body}`).toBe(422);
    }
    // a licença é lida a cada requisição (createApp real com a fonte de licenças sem módulo algum): o Core continua efetivo
    const semNada = createApp({
      banco: criarBancoApp(api.pool),
      modulos: api.modulos,
      logger: false,
      arquivos: guarda,
      licencas: async (u, b) => ({ ...(await licencasDoBanco(u, b)), ativosNoTenant: [], doPerfil: [] }),
    });
    await semNada.ready();
    try {
      const g = await semNada.inject({ method: 'GET', url: `/v1/core/clientes/${A.clientes.c3}/fotos`, headers: comToken(tk.gerente) });
      expect(g.statusCode, g.body).toBe(200);
      const m = await semNada.inject({ method: 'GET', url: '/v1/me/modulos', headers: comToken(tk.gerente) });
      expect((m.json() as { modulos: Array<{ id: string }> }).modulos.map((x) => x.id)).toEqual(['core']);
      // e o módulo que não está ativo cai em 403 MODULO_INATIVO na mesma montagem (a licença é conferida)
      const v = await semNada.inject({ method: 'GET', url: '/v1/vendedor/alcadas', headers: comToken(tk.gerente) });
      expect(v.statusCode, v.body).toBe(403);
      expect(erroDe(v).codigo).toBe('MODULO_INATIVO');
    } finally {
      await semNada.close();
    }
  });

  it('critério 6: o log da API não leva nome do cliente, nome de quem enviou nem e-mail', async () => {
    expect(log.linhas.length).toBeGreaterThan(0);
    const tudo = log.linhas.join('\n');
    const nomes = (await api.admin.query<{ nome: string }>('select n as nome from core.cliente, unnest(array[razao_social, nome_fantasia]) n where n is not null and tenant_id = $1 and id = any($2::uuid[])', [A.tenantId, [A.clientes.c1, A.clientes.c3]])).rows.map((r) => r.nome);
    for (const proibido of [NOME_CLIENTE, ...nomes, 'Vendedor Um', 'Promotor Alfa', 'Gerente Alfa', '@exemplo.com.br']) expect(tudo, proibido).not.toContain(proibido);
  });
});

/**
 * Valor × regra (decisão de 08/11, R-20261108-135639): a data da foto é gravada em UTC e mostrada no fuso do tenant, igual no BKO
 * (legenda do cartão e do ampliar) e no app (subtítulo do visor). O esperado é feito à mão a partir do instante UTC e do deslocamento
 * do fuso (Manaus UTC−4, São Paulo UTC−3, Rio Branco UTC−5; sem horário de verão em 2026), nunca pela função testada.
 * Dia útil × não útil não entra: a foto não tem regra de calendário (RN-CORE-81 só ordena pelo instante).
 */
describe('T-0200 valor × regra — data e hora da foto no fuso do tenant (BKO e app mostram o mesmo instante)', () => {
  const casos = [
    { iso: '2026-11-30T15:05:00.000Z', fuso: 'America/Manaus', esperado: '30/11/2026 11:05', caso: 'dia comum' },
    { iso: '2026-12-01T02:30:00.000Z', fuso: 'America/Manaus', esperado: '30/11/2026 22:30', caso: 'virada de mês: em UTC já é dezembro, no tenant ainda é novembro' },
    { iso: '2027-01-01T03:59:00.000Z', fuso: 'America/Manaus', esperado: '31/12/2026 23:59', caso: 'virada de ano' },
    { iso: '2026-11-30T15:05:00.000Z', fuso: 'America/Sao_Paulo', esperado: '30/11/2026 12:05', caso: 'outro fuso de tenant' },
    { iso: '2026-11-01T04:30:00.000Z', fuso: 'America/Rio_Branco', esperado: '31/10/2026 23:30', caso: 'fuso UTC−5 na virada de mês' },
  ] as const;

  it.each(casos)('$caso: $iso em $fuso = $esperado no BKO e no visor do app', ({ iso, fuso, esperado }) => {
    expect(legendaDaFoto({ tirada_em: iso, enviado_por_nome: 'Usuária Teste' }, fuso)).toBe(`${esperado} · Usuária Teste`);
    expect(legendaDaFoto({ tirada_em: iso, enviado_por_nome: null }, fuso)).toBe(esperado); // sem autor: só data e hora
    const pedido = pedidoDeAbrirFotoPdv(NOME_CLIENTE, { nome: 'Fachada', tirada_em: iso, arquivo_id: '0f200000-0000-4000-8000-000000000001', tipo_id: '0f200000-0000-4000-8000-000000000002' }, fuso);
    expect(pedido).toMatchObject({ titulo: NOME_CLIENTE, subtitulo: `Fachada · ${esperado}` });
  });

  it('rótulo × valor: o "n de 3" do ampliar conta as fotos do item (até 3), e some com uma foto só', () => {
    expect([contadorDoAmpliar(0, 3), contadorDoAmpliar(2, 3), contadorDoAmpliar(1, 2), contadorDoAmpliar(0, 1)]).toEqual(['1 de 3', '3 de 3', '2 de 2', null]);
  });
});
