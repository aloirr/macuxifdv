/**
 * T-0205 (RN-CAT-23; desenho docs/desenho/T-0205.md §4, §9 linha 5) — galeria de fotos do produto de ponta a ponta, SEM tela:
 * a API REAL (`createApp`, Postgres como macuxi_app, RLS, licenças lidas a cada requisição), o MOTOR DE SYNC REAL do aparelho
 * (pull de `produto_conteudo` com o campo aditivo `fotos`), o resolvedor de miniaturas do shell (`miniatura-endereco.ts`, E1)
 * baixando pela rota de arquivos de verdade, e o trabalho do lote por ZIP (`processar_foto_lote`, RN-CAT-14) com um ZIP real
 * e a transação do worker (mesma montagem do `trabalhos.ts`), para provar a convivência pela mesma trava por produto.
 *
 * ORÁCULOS (texto da RN-CAT-23 no desenho §2 e dos critérios do pedido, nunca o código):
 *  - "até 99 fotos, numa ordem só; a 1ª é a principal";
 *  - "adiciona uma foto (entra no fim), remove, muda a ordem e escolhe a principal (a escolhida passa a ser a 1ª; as outras seguem
 *    na ordem em que estavam). Ao remover, as seguintes sobem uma posição: com fotos restantes, sempre há uma principal";
 *  - "o lote por ZIP segue gravando pela ordem do nome do arquivo e substitui a foto da mesma ordem";
 *  - "a miniatura baixa quando a ficha abre; a foto inteira, só quando é aberta; o que já foi aberto abre sem sinal";
 *  - "a API revalida o limite e a ordem em toda gravação"; licença do Catálogo e `produto.enriquecer` em toda escrita (RN-CAT-04).
 * O esperado de cada caso sai de um MODELO da regra mantido aqui (`modelo`), atualizado pelos passos do teste.
 * Fixture: dois-tenants (nomes fictícios); produtos novos do teste copiados do p2 de A com SKU próprio; UUIDs gerados no "BKO".
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BYTES_MAX_FOTO_PRODUTO,
  BYTES_MAX_MINIATURA,
  FOTOS_PRODUTO_MAX,
  entidadeProdutoConteudo,
  FotoGaleriaSyncSchema,
  ListaFotosProduto,
  LADO_MAX_MINIATURA_PX,
  ProdutoConteudoSyncSchema,
  type FotoGaleriaSync,
  type ProdutoConteudoSync,
} from '@macuxi/catalogo/contracts';
import { semBanco } from '@macuxi/db/teste/estado';
import { LIMITE_ARQUIVO_BYTES, LIMITES_ZIP_TETO, USUARIO_SISTEMA_ID, type ClienteBanco, type ContextoTrabalho, type LinhaSync, type ModuloId, type TipoImagem, type TransacaoTrabalho } from '@macuxi/platform-sdk';
import { encode } from 'jpeg-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chaveDoArquivo, criarArmazenamentoEmMemoria } from '../../apps/api/src/arquivos';
import { criarBancoApp } from '../../apps/api/src/banco';
import { abrirZipLocal } from '../../apps/api/src/leitor-zip';
import { infoArquivoNoBanco, publicadorTenant, registrarArquivoNoBanco, registroDeConsultas, transacaoTenant } from '../../apps/api/src/outbox';
import { montarZip } from '../../apps/api/test/zip-teste';
import { criarResolvedorMiniatura, type TipoArquivo } from '../../apps/mobile/src/lib/miniatura-endereco';
import { SQL_TRAVAR_FOTOS_DO_PRODUTO } from '../../modules/catalogo/api/miniatura';
import { trabalhoProcessarFotoLote } from '../../modules/catalogo/api/trabalho-fotos-lote';
import { A, B, erroDe, licenca, puxarTudo, subirApi, type ApiDeTeste } from '../integracao/apoio/api';
import { aparelhoCampo, esperarHorizonte, type AparelhoCampo } from '../integracao/apoio/campo';

const BASE = '/v1/catalogo/produtos';
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JPEG real (jpeg-js), para a rota de arquivos aceitar e a miniatura ser gerada; `marca` muda os pixels (e o SHA). */
function jpegReal(marca: number, largura = 64, altura = 48): Uint8Array {
  const dados = Buffer.alloc(largura * altura * 4);
  for (let i = 0; i < largura * altura; i += 1) dados.set([(marca * 37 + i) & 255, (marca * 91) & 255, (i * 7) & 255, 255], i * 4);
  return new Uint8Array(encode({ width: largura, height: altura, data: dados }, 85).data);
}

/** Uma foto da galeria do lado do BKO: ids gerados no navegador (idempotência). */
interface FotoBko {
  id: string;
  arquivo_id: string;
}
const novaFoto = (): FotoBko => ({ id: randomUUID(), arquivo_id: randomUUID() });

describe.skipIf(semBanco())('T-0205 — galeria de fotos do produto pela API real, o pull do aparelho e o lote por ZIP (RN-CAT-23)', () => {
  let api: ApiDeTeste;
  const guarda = criarArmazenamentoEmMemoria();
  const tk = { analista: '', admin: '', promotor: '', vendedor: '', supervisor: '', gerente: '', adminB: '', vendedorB: '' };
  /** Produtos novos do teste (tenant A, copiados do p2 com SKU próprio): um por bloco, para os casos não se misturarem. */
  const P = { galeria: '', teto: '', lote: '', concorrencia: '', limites: '' };
  const SKU_LOTE = 'GAL205LOTE';
  let produtoB = '';
  let promotor: AparelhoCampo;

  /** MODELO da RN-CAT-23 para o produto da galeria: a lista na ordem (o índice + 1 é a ordem; a [0] é a principal). */
  let modelo: FotoBko[] = [];

  async function criarProduto(sku: string): Promise<string> {
    const id = randomUUID();
    await api.admin.query(
      `insert into core.produto select (jsonb_populate_record(null::core.produto, to_jsonb(p) || jsonb_build_object('id', $1::uuid, 'sku', $2::text, 'ean', null, 'external_id', null))).*
         from core.produto p where p.id = $3`,
      [id, sku, A.produtos.p2],
    );
    return id;
  }

  const adicionar = (token: string, produto: string, f: FotoBko, extra: Record<string, unknown> = {}) =>
    api.chamar(token, { method: 'POST', url: `${BASE}/${produto}/fotos`, payload: { id: f.id, arquivo_id: f.arquivo_id, ...extra } });
  const remover = (token: string, produto: string, midia: string) => api.chamar(token, { method: 'DELETE', url: `${BASE}/${produto}/fotos/${midia}` });
  const ordenar = (token: string, produto: string, ids: string[]) => api.chamar(token, { method: 'PUT', url: `${BASE}/${produto}/fotos/ordem`, payload: { midia_ids: ids } });
  const enviarBytes = (token: string, arquivo: string, bytes: Uint8Array) =>
    api.app.inject({ method: 'PUT', url: `/v1/arquivos/${arquivo}`, headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' }, payload: Buffer.from(bytes) });
  async function listar(token: string, produto: string) {
    const r = await api.chamar(token, { method: 'GET', url: `${BASE}/${produto}/fotos` });
    expect(r.statusCode, r.body).toBe(200);
    return ListaFotosProduto.parse(r.json());
  }
  /** Linha de `produto_conteudo` do produto no pull HTTP (como o aparelho recebe), validada pelo contrato. */
  async function linhaDoPull(token: string, produto: string): Promise<(ProdutoConteudoSync & LinhaSync) | undefined> {
    await esperarHorizonte(); // o pull só entrega o que passou do horizonte (agora − 2 s)
    const linhas = await puxarTudo<ProdutoConteudoSync>(api, token, 'produto_conteudo');
    return linhas.find((l) => l.produto_id === produto);
  }
  /** Linha do produto no armazenamento local do aparelho (depois do motor sincronizar). */
  async function noAparelho(ap: AparelhoCampo, produto: string) {
    await esperarHorizonte();
    expect(await ap.sincronizar(), ap.motor.estado().erro ?? '').toBe(true);
    const linhas = await ap.motor.linhas<ProdutoConteudoSync & LinhaSync>('produto_conteudo');
    return linhas.find((l) => l.produto_id === produto && !l.deleted_at);
  }
  /** O que a regra manda: a lista do modelo com as ordens 1..n e a 1ª principal. */
  const esperadoPelaRegra = (m: readonly FotoBko[]) => m.map((f, i) => ({ midia_id: f.id, arquivo_id: f.arquivo_id, ordem: i + 1, principal: i === 0 }));
  /** Confere BKO e pull contra o modelo: mesma ordem, uma principal, miniatura da linha = a da 1ª. */
  async function conferirContraModelo(produto: string, m: readonly FotoBko[]) {
    const bko = await listar(tk.analista, produto);
    expect(bko.fotos.map((f) => ({ midia_id: f.midia_id, arquivo_id: f.arquivo_id, ordem: f.ordem, principal: f.principal }))).toEqual(esperadoPelaRegra(m));
    const linha = await linhaDoPull(tk.promotor, produto);
    expect(linha, 'o produto com foto tem linha de conteúdo no pull').toBeDefined();
    const parse = ProdutoConteudoSyncSchema.parse(linha);
    expect(parse.fotos!.map((f) => [f.midia_id, f.ordem])).toEqual(m.map((f, i) => [f.id, i + 1]));
    if (m.length > 0) expect(parse.miniatura?.arquivo_id, 'a miniatura da grade é a da principal (ordem 1)').toBe(m[0]!.arquivo_id);
    else expect(parse.miniatura).toBeNull();
    return parse;
  }

  beforeAll(async () => {
    api = await subirApi({ arquivos: guarda });
    tk.analista = (await api.sessao('analista@exemplo.com.br')).access_token;
    tk.admin = (await api.sessao('admin@exemplo.com.br')).access_token;
    // a fixture não liga o Catálogo no perfil admin nem no promotor de A; RN-CAT-04/RN-CAT-05 pedem os dois com o Catálogo
    for (const perfil of ['admin', 'promotor']) expect((await licenca(api, tk.admin, 'perfil', 'catalogo', true, perfil)).statusCode, perfil).toBe(200);
    tk.promotor = (await api.sessao('promotor@exemplo.com.br')).access_token;
    tk.vendedor = (await api.sessao('vendedor@exemplo.com.br')).access_token;
    tk.supervisor = (await api.sessao('supervisor@exemplo.com.br')).access_token;
    tk.gerente = (await api.sessao('gerente@exemplo.com.br')).access_token;
    tk.adminB = (await api.sessao('admin.b@exemplo.com.br', B)).access_token;
    tk.vendedorB = (await api.sessao('vendedor@exemplo.com.br', B)).access_token;
    P.galeria = await criarProduto('GAL205A');
    P.teto = await criarProduto('GAL205TETO');
    P.lote = await criarProduto(SKU_LOTE);
    P.concorrencia = await criarProduto('GAL205CONC');
    P.limites = await criarProduto('GAL205LIM');
    produtoB = (await api.admin.query<{ id: string }>(`select id from core.produto where tenant_id = $1 and deleted_at is null order by sku limit 1`, [B.tenantId])).rows[0]!.id;
    promotor = await aparelhoCampo(api, 'promotor@exemplo.com.br', { entidadesExtras: [entidadeProdutoConteudo] });
    expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
  });
  afterAll(async () => {
    await api?.fechar();
  });

  // ---------------------------------------------------------------- caminho feliz, pull e aparelho

  it('G-01 RN-CAT-23: o analista adiciona 3 fotos (POST + bytes) → ordens 1, 2, 3 no fim da fila, a 1ª é a principal; GET e pull batem com a regra', async () => {
    for (const [i, f] of [novaFoto(), novaFoto(), novaFoto()].entries()) {
      const r = await adicionar(tk.analista, P.galeria, f);
      expect(r.statusCode, r.body).toBe(201);
      expect(r.json()).toEqual({ id: f.id, criado: true });
      const b = await enviarBytes(tk.analista, f.arquivo_id, jpegReal(i + 1));
      expect([200, 201], b.body).toContain(b.statusCode);
      modelo.push(f);
    }
    const lista = await listar(tk.analista, P.galeria);
    expect(lista.max).toBe(FOTOS_PRODUTO_MAX);
    // rótulo × valor: `principal` só na ordem 1; `url` = foto inteira, `url_miniatura` = rota da miniatura do MESMO arquivo
    for (const f of lista.fotos) {
      expect(f.url).toBe(`/v1/arquivos/${f.arquivo_id}`);
      expect(f.url_miniatura).toBe(`/v1/arquivos/${f.arquivo_id}/miniatura`);
      expect(f.principal).toBe(f.ordem === 1);
    }
    const linha = await conferirContraModelo(P.galeria, modelo);
    // cada foto do pull: miniatura e foto inteira pelas rotas da plataforma, tetos do contrato
    for (const f of linha.fotos!) {
      const arquivo = modelo.find((m) => m.id === f.midia_id)!.arquivo_id;
      // bytes_max da foto inteira = o teto da foto do lote por ZIP (RN-CAT-14, ADR 0058), não o limite de envio do BKO
      expect(f).toMatchObject({ url: `/v1/arquivos/${arquivo}`, bytes_max: LIMITES_ZIP_TETO.bytesEntradaMax });
      expect(f.miniatura).toMatchObject({ arquivo_id: arquivo, url: `/v1/arquivos/${arquivo}/miniatura`, largura: LADO_MAX_MINIATURA_PX, altura: LADO_MAX_MINIATURA_PX, bytes_max: BYTES_MAX_MINIATURA, versao: f.versao });
    }
  });

  it('G-02 critério "pull com fotos": o motor de sync do promotor recebe a galeria na ordem e guarda no aparelho (RN-CAT-05: o promotor vê)', async () => {
    expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
    const local = await noAparelho(promotor, P.galeria);
    expect(local, 'linha do produto no aparelho').toBeDefined();
    expect((local!.fotos ?? []).map((f) => f.midia_id)).toEqual(modelo.map((f) => f.id));
    expect(local!.miniatura?.arquivo_id).toBe(modelo[0]!.arquivo_id);
  });

  it('G-03 shell (E1): a miniatura da galeria baixa pela rota /miniatura (≤ 30 KB), a foto inteira só quando aberta; sem sinal, a já aberta abre e a nunca aberta não pede rede', async () => {
    const local = (await noAparelho(promotor, P.galeria))!;
    const fotos = local.fotos as FotoGaleriaSync[];
    const cache = new Map<string, Uint8Array>();
    const rotasBaixadas: string[] = [];
    let online = true;
    const resolver = criarResolvedorMiniatura({
      noCache: (nome) => (cache.has(nome) ? `file:///cache/miniaturas/${nome}` : null),
      online: () => online,
      async baixar(rota: string, maxBytes: number, _tipo: TipoArquivo) {
        rotasBaixadas.push(rota);
        const r = await api.chamar(tk.promotor, { method: 'GET', url: `/v1${rota}` });
        if (r.statusCode !== 200) throw new Error(`${rota}: ${r.statusCode}`);
        return r.rawPayload.length > maxBytes ? null : new Uint8Array(r.rawPayload);
      },
      gravar(nome, bytes) {
        cache.set(nome, bytes);
        return `file:///cache/miniaturas/${nome}`;
      },
    });
    // a ficha abre: as 3 miniaturas
    for (const f of fotos) expect(await resolver(f.miniatura.url, f.miniatura), `miniatura ${f.ordem}`).toMatch(/^file:\/\/\/cache\/miniaturas\/.+\.m320$/);
    expect(rotasBaixadas).toEqual(fotos.map((f) => `/arquivos/${f.miniatura.arquivo_id}/miniatura`));
    for (const [nome, bytes] of cache) expect(bytes.length, nome).toBeLessThanOrEqual(BYTES_MAX_MINIATURA);
    // a pessoa abre a 2ª foto inteira
    const segunda = fotos[1]!;
    expect(await resolver(segunda.url, { arquivo_id: segunda.miniatura.arquivo_id, bytes_max: segunda.bytes_max, versao: segunda.versao })).toMatch(/\.foto$/);
    expect(rotasBaixadas.at(-1)).toBe(`/arquivos/${segunda.miniatura.arquivo_id}`);
    // sem sinal: a já aberta abre do cache; a 3ª inteira nunca foi aberta → null e nenhuma rede
    online = false;
    const antes = rotasBaixadas.length;
    expect(await resolver(segunda.url, { arquivo_id: segunda.miniatura.arquivo_id, bytes_max: segunda.bytes_max, versao: segunda.versao })).toMatch(/\.foto$/);
    const terceira = fotos[2]!;
    expect(await resolver(terceira.url, { arquivo_id: terceira.miniatura.arquivo_id, bytes_max: terceira.bytes_max, versao: terceira.versao })).toBeNull();
    expect(rotasBaixadas.length).toBe(antes);
  });

  it('G-04 critério "APK antigo ignora": o schema de antes da T-0205 (sem `fotos`) lê a linha nova com a miniatura da principal; servidor antigo (sem `fotos`) não quebra o APK novo', async () => {
    const linha = (await linhaDoPull(tk.promotor, P.galeria))!;
    expect(Array.isArray(linha.fotos)).toBe(true);
    const SchemaAntigo = ProdutoConteudoSyncSchema.omit({ fotos: true });
    const antigo = SchemaAntigo.parse(linha) as Record<string, unknown>;
    expect(antigo).not.toHaveProperty('fotos');
    expect((antigo.miniatura as { arquivo_id: string }).arquivo_id).toBe(modelo[0]!.arquivo_id);
    const { fotos: _sem, ...doServidorAntigo } = linha;
    const novo = ProdutoConteudoSyncSchema.parse(doServidorAntigo);
    expect(novo.fotos ?? null).toBeNull();
    expect(novo.miniatura?.arquivo_id).toBe(modelo[0]!.arquivo_id);
  });

  it('G-05 critério "foto inválida sai sozinha": uma foto ruim no meio da lista (ordem 0, url http, bytes_max acima do teto, lixo) sai e as outras ficam na ordem; lista acima de 99 ou que não é lista vira null; a linha segue', async () => {
    const linha = (await linhaDoPull(tk.promotor, P.galeria))!;
    const [f0, f1, f2] = linha.fotos as FotoGaleriaSync[];
    expect(f2, 'a galeria tem 3 fotos neste ponto').toBeDefined();
    const meioRuim: unknown[] = [{ ...f1, ordem: 0 }, { ...f1, url: 'http://inseguro/x.jpg' }, { ...f1, bytes_max: LIMITES_ZIP_TETO.bytesEntradaMax + 1 }, { midia_id: 'x' }, 'lixo', null];
    for (const ruim of meioRuim) {
      const r = ProdutoConteudoSyncSchema.safeParse({ ...linha, fotos: [f0, ruim, f2] });
      expect(r.success, JSON.stringify(ruim)?.slice(0, 80)).toBe(true);
      expect(r.data!.fotos!.map((f) => f.midia_id), JSON.stringify(ruim)?.slice(0, 80)).toEqual([f0!.midia_id, f2!.midia_id]);
      expect(r.data!.miniatura?.arquivo_id).toBe(modelo[0]!.arquivo_id);
      expect(r.data!.produto_id).toBe(P.galeria);
    }
    // todas ruins: lista vazia (a linha segue com a miniatura)
    expect(ProdutoConteudoSyncSchema.parse({ ...linha, fotos: [{ ...f0, ordem: 0 }] }).fotos).toEqual([]);
    for (const fotos of [Array.from({ length: FOTOS_PRODUTO_MAX + 1 }, (_, i) => ({ ...f0, ordem: Math.min(i + 1, FOTOS_PRODUTO_MAX) })), 'nao-e-lista', { 0: f0 }]) {
      const r = ProdutoConteudoSyncSchema.safeParse({ ...linha, fotos });
      expect(r.success).toBe(true);
      expect(r.data!.fotos).toBeNull();
      expect(r.data!.miniatura?.arquivo_id).toBe(modelo[0]!.arquivo_id);
    }
    // a lista boa passa inteira e na ordem
    expect(ProdutoConteudoSyncSchema.parse(linha).fotos!.map((f) => f.midia_id)).toEqual(modelo.map((f) => f.id));
    expect(FotoGaleriaSyncSchema.safeParse(f0).success).toBe(true);
  });

  it('G-05b limites (decisão do gerente): o envio do BKO por PUT /v1/arquivos aceita até LIMITE_ARQUIVO_BYTES (2 MB) e recusa 1 byte a mais com 413; o bytes_max do pull é o teto da foto do lote (8 MiB) e a foto enviada cabe nele', async () => {
    const f = novaFoto();
    expect((await adicionar(tk.analista, P.limites, f)).statusCode).toBe(201);
    const base = jpegReal(9);
    const comTamanho = (n: number) => {
      const b = new Uint8Array(n);
      b.set(base); // JPEG válido no início; o resto é enchimento depois do EOI
      return b;
    };
    const grande = await enviarBytes(tk.analista, f.arquivo_id, comTamanho(LIMITE_ARQUIVO_BYTES + 1));
    expect(grande.statusCode, grande.body).toBe(413);
    expect(erroDe(grande).codigo).toBe('ARQUIVO_GRANDE_DEMAIS');
    const exato = await enviarBytes(tk.analista, f.arquivo_id, comTamanho(LIMITE_ARQUIVO_BYTES));
    expect([200, 201], exato.body).toContain(exato.statusCode);
    const linha = ProdutoConteudoSyncSchema.parse(await linhaDoPull(tk.promotor, P.limites));
    const foto = linha.fotos![0]!;
    expect(foto.bytes_max, 'bytes_max do pull = teto da foto do lote').toBe(LIMITES_ZIP_TETO.bytesEntradaMax);
    expect(foto.bytes_max).toBeGreaterThanOrEqual(LIMITE_ARQUIVO_BYTES);
    expect(BYTES_MAX_FOTO_PRODUTO, 'a constante do contrato sai da mesma fonte').toBe(LIMITES_ZIP_TETO.bytesEntradaMax);
    // a foto de 2 MB baixa inteira dentro do bytes_max
    const baixada = await api.chamar(tk.promotor, { method: 'GET', url: foto.url });
    expect(baixada.statusCode).toBe(200);
    expect(baixada.rawPayload.length).toBe(LIMITE_ARQUIVO_BYTES);
    expect(baixada.rawPayload.length).toBeLessThanOrEqual(foto.bytes_max);
  });

  // ---------------------------------------------------------------- idempotência

  it('G-06 idempotência: reenvio do mesmo POST (resposta perdida) → criado:false sem nova foto; dois envios iguais ao mesmo tempo → uma foto só', async () => {
    const f = modelo[1]!;
    const r = await adicionar(tk.analista, P.galeria, f);
    expect(r.statusCode, r.body).toBeLessThan(300);
    expect(r.json()).toEqual({ id: f.id, criado: false });
    const nova = novaFoto();
    const [r1, r2] = await Promise.all([adicionar(tk.analista, P.galeria, nova), adicionar(tk.analista, P.galeria, nova)]);
    expect([r1.statusCode, r2.statusCode].every((s) => s < 300), `${r1.body} ${r2.body}`).toBe(true);
    expect([r1.json().criado, r2.json().criado].sort()).toEqual([false, true]);
    modelo.push(nova);
    expect([200, 201]).toContain((await enviarBytes(tk.analista, nova.arquivo_id, jpegReal(4))).statusCode);
    await conferirContraModelo(P.galeria, modelo);
  });

  // D-1 encerrado por decisão do gerente (desenho §4 em 225ba6cb): o SDK só tem status estático; o reenvio é 201 com criado:false.
  it('G-06b desenho §4 (decisão do gerente): o reenvio do POST responde 201 com criado:false e não cria outra foto', async () => {
    const f = modelo[1]!;
    const antes = (await listar(tk.analista, P.galeria)).fotos.length;
    const r = await adicionar(tk.analista, P.galeria, f);
    expect(r.json()).toEqual({ id: f.id, criado: false });
    expect(r.statusCode).toBe(201);
    expect((await listar(tk.analista, P.galeria)).fotos).toHaveLength(antes);
  });

  it('G-07 idempotência: o mesmo id de mídia com outro arquivo ou em outro produto → 409 FOTO_ID_EM_USO, nada muda', async () => {
    const f = modelo[0]!;
    const outroArquivo = await adicionar(tk.analista, P.galeria, { id: f.id, arquivo_id: randomUUID() });
    expect(outroArquivo.statusCode).toBe(409);
    expect(erroDe(outroArquivo).codigo).toBe('FOTO_ID_EM_USO');
    const outroProduto = await adicionar(tk.analista, P.teto, f);
    expect(outroProduto.statusCode).toBe(409);
    expect(erroDe(outroProduto).codigo).toBe('FOTO_ID_EM_USO');
    expect((await listar(tk.analista, P.teto)).fotos).toEqual([]);
    await conferirContraModelo(P.galeria, modelo);
  });

  // ---------------------------------------------------------------- reordenar, tornar principal, remover

  it('G-08 RN-CAT-23: reordenar muda a ordem e a principal; o pull reenvia a linha com a ordem nova SEM mudar a versão das fotos (o aparelho não baixa de novo)', async () => {
    const antes = (await linhaDoPull(tk.promotor, P.galeria))!;
    const versaoAntes = new Map(antes.fotos!.map((f) => [f.midia_id, f.versao]));
    modelo = [modelo[3]!, modelo[0]!, modelo[2]!, modelo[1]!];
    const r = await ordenar(tk.analista, P.galeria, modelo.map((f) => f.id));
    expect(r.statusCode, r.body).toBe(200);
    expect(ListaFotosProduto.parse(r.json()).fotos.map((f) => [f.midia_id, f.ordem, f.principal])).toEqual(esperadoPelaRegra(modelo).map((e) => [e.midia_id, e.ordem, e.principal]));
    const depois = await conferirContraModelo(P.galeria, modelo);
    for (const f of depois.fotos!) expect(f.versao, `versão de ${f.midia_id}`).toBe(versaoAntes.get(f.midia_id));
    // o aparelho recebe a mudança no pull incremental
    expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
    expect(((await noAparelho(promotor, P.galeria))!.fotos ?? []).map((f) => f.midia_id)).toEqual(modelo.map((f) => f.id));
  });

  it('G-09 RN-CAT-23: "tornar principal" = a escolhida em 1º e as demais na ordem em que estavam', async () => {
    const escolhida = modelo[2]!;
    modelo = [escolhida, ...modelo.filter((f) => f.id !== escolhida.id)];
    const r = await ordenar(tk.admin, P.galeria, modelo.map((f) => f.id));
    expect(r.statusCode, r.body).toBe(200);
    await conferirContraModelo(P.galeria, modelo);
  });

  it('G-10 RN-CAT-23: a mesma ordem → 200 sem tocar o conteúdo (o pull não reenvia); lista faltando, sobrando ou repetida → 409 FOTOS_DESATUALIZADAS sem gravar', async () => {
    const cursorAntes = (await linhaDoPull(tk.promotor, P.galeria))!.updated_at;
    expect((await ordenar(tk.analista, P.galeria, modelo.map((f) => f.id))).statusCode).toBe(200);
    expect((await linhaDoPull(tk.promotor, P.galeria))!.updated_at).toBe(cursorAntes);
    const ids = modelo.map((f) => f.id);
    for (const errada of [ids.slice(1), [...ids, randomUUID()], [ids[0]!, ...ids.slice(0, -1)]]) {
      const r = await ordenar(tk.analista, P.galeria, errada);
      expect(r.statusCode, JSON.stringify(errada)).toBe(409);
      expect(erroDe(r).codigo).toBe('FOTOS_DESATUALIZADAS');
    }
    await conferirContraModelo(P.galeria, modelo);
  });

  it('G-11 RN-CAT-23: remover a do meio sobe as seguintes; remover a principal faz a 2ª virar a principal; remover de novo é idempotente (200)', async () => {
    const meio = modelo[2]!;
    const rMeio = await remover(tk.analista, P.galeria, meio.id);
    expect(rMeio.statusCode).toBe(200);
    expect(rMeio.json(), 'o DELETE devolve o id da MÍDIA removida (desenho §4)').toEqual({ id: meio.id, criado: false });
    modelo = modelo.filter((f) => f.id !== meio.id);
    await conferirContraModelo(P.galeria, modelo);
    const principal = modelo[0]!;
    expect((await remover(tk.analista, P.galeria, principal.id)).statusCode).toBe(200);
    modelo = modelo.slice(1);
    await conferirContraModelo(P.galeria, modelo);
    const denovo = await remover(tk.analista, P.galeria, principal.id);
    expect(denovo.statusCode, denovo.body).toBe(200);
    expect(denovo.json(), 'o DELETE repetido também devolve o id da mídia').toEqual({ id: principal.id, criado: false });
    // o reenvio do POST da removida não a ressuscita
    expect((await adicionar(tk.analista, P.galeria, principal)).json()).toEqual({ id: principal.id, criado: false });
    await conferirContraModelo(P.galeria, modelo);
    // o aparelho fica com a galeria nova e a miniatura da nova principal
    expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
    const local = (await noAparelho(promotor, P.galeria))!;
    expect((local.fotos ?? []).map((f) => f.midia_id)).toEqual(modelo.map((f) => f.id));
    expect(local.miniatura?.arquivo_id).toBe(modelo[0]!.arquivo_id);
  });

  it('G-12 RN-CAT-23: remover todas deixa a galeria vazia no BKO e no pull (miniatura null); a foto removida dá 404 FOTO_NAO_ENCONTRADA em outro produto', async () => {
    const umaFoto = modelo[0]!;
    expect((await remover(tk.analista, P.teto, umaFoto.id)).statusCode).toBe(404);
    expect(erroDe(await remover(tk.analista, P.teto, umaFoto.id)).codigo).toBe('FOTO_NAO_ENCONTRADA');
    for (const f of [...modelo]) {
      const r = await remover(tk.analista, P.galeria, f.id);
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual({ id: f.id, criado: false });
    }
    modelo = [];
    await conferirContraModelo(P.galeria, modelo);
    expect((await linhaDoPull(tk.promotor, P.galeria))!.fotos).toEqual([]);
  });

  // ---------------------------------------------------------------- teto de 99

  it('G-13 critério "até 99 fotos": 99 POSTs passam; a 100ª → 422 RN-CAT-23 com a mensagem do teto; o pull com 99 fotos valida no contrato; remover uma libera a vaga no fim', async () => {
    const fotos = Array.from({ length: FOTOS_PRODUTO_MAX }, novaFoto);
    for (const f of fotos) {
      const r = await adicionar(tk.analista, P.teto, f);
      expect(r.statusCode, r.body).toBe(201);
    }
    const centesima = await adicionar(tk.analista, P.teto, novaFoto());
    expect(centesima.statusCode, centesima.body).toBe(422);
    expect(erroDe(centesima)).toMatchObject({ codigo: 'RN-CAT-23', mensagem: `Este produto já tem ${FOTOS_PRODUTO_MAX} fotos. Remova uma para adicionar outra.` });
    const lista = await listar(tk.analista, P.teto);
    expect(lista.fotos.map((f) => f.ordem)).toEqual(Array.from({ length: FOTOS_PRODUTO_MAX }, (_, i) => i + 1));
    const linha = ProdutoConteudoSyncSchema.parse(await linhaDoPull(tk.promotor, P.teto));
    expect(linha.fotos, 'as 99 fotos chegam (não viram null pelo teto do contrato)').toHaveLength(FOTOS_PRODUTO_MAX);
    expect((await remover(tk.analista, P.teto, fotos[0]!.id)).statusCode).toBe(200);
    const vaga = novaFoto();
    expect((await adicionar(tk.analista, P.teto, vaga)).statusCode).toBe(201);
    const final = await listar(tk.analista, P.teto);
    expect(final.fotos).toHaveLength(FOTOS_PRODUTO_MAX);
    expect(final.fotos.at(-1)).toMatchObject({ midia_id: vaga.id, ordem: FOTOS_PRODUTO_MAX });
    expect(final.fotos[0]).toMatchObject({ midia_id: fotos[1]!.id, ordem: 1, principal: true });
  });

  // ---------------------------------------------------------------- perfil, tenant e licença

  it('G-14 RN-CAT-04: vendedor, promotor, supervisor e gerente (sem produto.enriquecer) → 403 nas 3 escritas e nada muda; todos consultam (GET 200)', async () => {
    const antes = await listar(tk.analista, P.teto);
    const alguma = antes.fotos[0]!.midia_id;
    for (const [perfil, token] of Object.entries({ vendedor: tk.vendedor, promotor: tk.promotor, supervisor: tk.supervisor, gerente: tk.gerente })) {
      for (const r of [await adicionar(token, P.teto, novaFoto()), await remover(token, P.teto, alguma), await ordenar(token, P.teto, antes.fotos.map((f) => f.midia_id).reverse())]) {
        expect(r.statusCode, `${perfil} ${r.body}`).toBe(403);
        expect(erroDe(r).codigo, perfil).toBe('PERFIL_SEM_ACESSO');
      }
      expect((await api.chamar(token, { method: 'GET', url: `${BASE}/${P.teto}/fotos` })).statusCode, perfil).toBe(200);
    }
    expect(await listar(tk.analista, P.teto)).toEqual(antes);
  });

  it('G-15 RN-CORE-05: o tenant B não vê nem altera a galeria de A (404 no produto de A) e o pull de B não traz nada de A', async () => {
    const deA = await listar(tk.analista, P.teto);
    for (const r of [
      await api.chamar(tk.adminB, { method: 'GET', url: `${BASE}/${P.teto}/fotos` }),
      await adicionar(tk.adminB, P.teto, novaFoto()),
      await remover(tk.adminB, P.teto, deA.fotos[0]!.midia_id),
      await ordenar(tk.adminB, P.teto, deA.fotos.map((f) => f.midia_id)),
    ]) {
      expect(r.statusCode, r.body).toBe(404);
      expect(erroDe(r).codigo).toBe('PRODUTO_NAO_ENCONTRADO');
    }
    // B, no próprio produto, apontando a foto de A: não encontra
    const r = await remover(tk.adminB, produtoB, deA.fotos[0]!.midia_id);
    expect(r.statusCode).toBe(404);
    expect(erroDe(r).codigo).toBe('FOTO_NAO_ENCONTRADA');
    const fotoB = novaFoto();
    expect((await adicionar(tk.adminB, produtoB, fotoB)).statusCode).toBe(201);
    await esperarHorizonte();
    const pullB = JSON.stringify(await puxarTudo(api, tk.vendedorB, 'produto_conteudo'));
    for (const f of deA.fotos) expect(pullB).not.toContain(f.midia_id);
    expect(pullB).toContain(fotoB.id);
    // a foto de B não abre para A (arquivo de outro tenant = 404)
    expect([200, 201]).toContain((await enviarBytes(tk.adminB, fotoB.arquivo_id, jpegReal(77))).statusCode);
    expect((await api.chamar(tk.analista, { method: 'GET', url: `/v1/arquivos/${fotoB.arquivo_id}` })).statusCode).toBe(404);
    expect(await listar(tk.analista, P.teto)).toEqual(deA);
  });

  it('G-16 RN-CORE-05: B reusando o id de ARQUIVO de uma foto de A não abre nem sequestra a foto de A', async () => {
    const deA = (await listar(tk.analista, P.teto)).fotos[0]!;
    const mesmoArquivo = await adicionar(tk.adminB, produtoB, { id: randomUUID(), arquivo_id: deA.arquivo_id! });
    expect(mesmoArquivo.statusCode, `mesmo id de arquivo: ${mesmoArquivo.body}`).toBeLessThan(500);
    expect((await listar(tk.analista, P.teto)).fotos[0]).toEqual(deA);
    expect((await api.chamar(tk.adminB, { method: 'GET', url: `/v1/arquivos/${deA.arquivo_id}` })).statusCode).toBe(404);
    const dono = await api.admin.query<{ tenant_id: string; entidade_id: string }>('select tenant_id, entidade_id from plataforma.arquivo where id = $1', [deA.arquivo_id]);
    expect(dono.rows).toEqual([{ tenant_id: A.tenantId, entidade_id: P.teto }]);
  });

  // D-2 corrigido em 8ae2cf50 (o 23505 de produto_midia_pkey vira 409): desenho §4.1 passo 2.
  it('G-16b RN-CORE-05 × idempotência: B reusando o id de MÍDIA de uma foto de A → 409 FOTO_ID_EM_USO, nada gravado em B nem em A', async () => {
    const deA = (await listar(tk.analista, P.teto)).fotos[0]!;
    const galeriaB = await listar(tk.adminB, produtoB);
    const arquivoNovo = randomUUID();
    const r = await adicionar(tk.adminB, produtoB, { id: deA.midia_id, arquivo_id: arquivoNovo });
    expect(r.statusCode, r.body).toBe(409);
    expect(erroDe(r).codigo).toBe('FOTO_ID_EM_USO');
    expect((await listar(tk.analista, P.teto)).fotos[0]).toEqual(deA);
    expect(await listar(tk.adminB, produtoB)).toEqual(galeriaB);
    // a transação voltou: o arquivo registrado antes do insert não ficou
    expect((await api.admin.query('select 1 from plataforma.arquivo where id = $1', [arquivoNovo])).rowCount).toBe(0);
  });

  it('G-16c a foto-principal (rota antiga, compatibilidade) pega a MESMA trava da galeria: espera quem segura a trava do produto e depois substitui a ordem 1', async () => {
    const antes = (await listar(tk.analista, P.limites)).fotos;
    expect(antes).toHaveLength(1);
    const novoArquivo = randomUUID();
    const cliente = await api.admin.connect();
    let terminou = false;
    try {
      await cliente.query('begin');
      await cliente.query(SQL_TRAVAR_FOTOS_DO_PRODUTO, [A.tenantId, P.limites]);
      const put = api
        .chamar(tk.analista, { method: 'PUT', url: `${BASE}/${P.limites}/foto-principal`, payload: { arquivo_id: novoArquivo } })
        .then((r) => ((terminou = true), r));
      await pausa(600);
      expect(terminou, 'a foto-principal espera a trava').toBe(false);
      const espera = await api.admin.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`);
      expect(espera.rows[0]!.n, 'a foto-principal está na fila da trava do produto').toBeGreaterThanOrEqual(1);
      await cliente.query('commit');
      const r = await put;
      expect(r.statusCode, r.body).toBeLessThan(300);
    } finally {
      await cliente.query('rollback').catch(() => undefined);
      cliente.release();
    }
    const depois = (await listar(tk.analista, P.limites)).fotos;
    expect(depois.map((f) => [f.ordem, f.principal, f.arquivo_id])).toEqual([[1, true, novoArquivo]]);
    const linha = ProdutoConteudoSyncSchema.parse(await linhaDoPull(tk.promotor, P.limites));
    expect(linha.miniatura?.arquivo_id, 'a miniatura da grade é a da nova principal').toBe(novoArquivo);
  });

  it('G-17 RN-CORE-03: Catálogo desligado no tenant → 403 MODULO_INATIVO nas 4 rotas e no pull de produto_conteudo, nada gravado; religado, tudo volta', async () => {
    const antes = await listar(tk.analista, P.teto);
    const desl = await licenca(api, tk.admin, 'tenant', 'catalogo', false);
    expect(desl.statusCode, desl.body).toBe(200);
    try {
      const alguma = antes.fotos[0]!.midia_id;
      for (const r of [
        await api.chamar(tk.analista, { method: 'GET', url: `${BASE}/${P.teto}/fotos` }),
        await adicionar(tk.analista, P.teto, novaFoto()),
        await remover(tk.analista, P.teto, alguma),
        await ordenar(tk.analista, P.teto, antes.fotos.map((f) => f.midia_id).reverse()),
        await api.chamar(tk.promotor, { method: 'GET', url: '/v1/sync/pull?entidade=produto_conteudo' }),
      ]) {
        expect(r.statusCode, r.body).toBe(403);
        expect(erroDe(r).codigo).toBe('MODULO_INATIVO');
      }
    } finally {
      expect((await licenca(api, tk.admin, 'tenant', 'catalogo', true)).statusCode).toBe(200);
    }
    expect(await listar(tk.analista, P.teto)).toEqual(antes);
  });

  it('G-18 dados inválidos: corpo com campo extra, id fora do formato, título vazio ou lista vazia → 400 antes de gravar', async () => {
    const antes = await listar(tk.analista, P.concorrencia);
    for (const r of [
      await adicionar(tk.analista, P.concorrencia, novaFoto(), { ordem: 1 }),
      await adicionar(tk.analista, P.concorrencia, { id: 'x', arquivo_id: randomUUID() }),
      await adicionar(tk.analista, P.concorrencia, novaFoto(), { titulo: '   ' }),
      await ordenar(tk.analista, P.concorrencia, []),
      await api.chamar(tk.analista, { method: 'DELETE', url: `${BASE}/${P.concorrencia}/fotos/nao-e-uuid` }),
    ]) expect(r.statusCode, r.body).toBe(400);
    expect(await listar(tk.analista, P.concorrencia)).toEqual(antes);
  });

  it('G-19 concorrência no BKO: dois analistas adicionando e reordenando ao mesmo tempo → ordens 1..n sem repetir e uma principal', async () => {
    const fotos = Array.from({ length: 6 }, novaFoto);
    const rs = await Promise.all(fotos.map((f, i) => adicionar(i % 2 ? tk.admin : tk.analista, P.concorrencia, f)));
    expect(rs.map((r) => `${r.statusCode} ${r.statusCode === 201 ? '' : r.body}`.trim())).toEqual(Array(6).fill('201'));
    const ids = (await listar(tk.analista, P.concorrencia)).fotos.map((f) => f.midia_id);
    const [o1, o2] = await Promise.all([ordenar(tk.analista, P.concorrencia, [...ids].reverse()), ordenar(tk.admin, P.concorrencia, [ids[3]!, ...ids.filter((x) => x !== ids[3])])]);
    expect([o1.statusCode, o2.statusCode]).toEqual([200, 200]);
    const final = (await listar(tk.analista, P.concorrencia)).fotos;
    expect(final.map((f) => f.ordem)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(final.filter((f) => f.principal).map((f) => f.ordem)).toEqual([1]);
    const neg = await api.admin.query<{ n: number }>(`select count(*)::int as n from catalogo.produto_midia where produto_id = $1 and ordem < 0 and deleted_at is null`, [P.concorrencia]);
    expect(neg.rows[0]!.n).toBe(0);
  });

  // ---------------------------------------------------------------- convivência com o lote por ZIP (RN-CAT-14)

  describe('convivência com o lote por ZIP (mesma trava por produto)', () => {
    let dir: string;
    const loteId = randomUUID();
    const zipId = randomUUID();
    let caminhoZip = '';
    beforeAll(async () => {
      dir = await mkdtemp(join(tmpdir(), 't0205-lote-'));
      caminhoZip = join(dir, 'lote.zip');
      await writeFile(caminhoZip, montarZip([{ nome: `${SKU_LOTE}_2.jpg`, dados: jpegReal(200) }, { nome: `${SKU_LOTE}_5.jpg`, dados: jpegReal(205) }]));
    });
    afterAll(async () => {
      if (dir) await rm(dir, { recursive: true, force: true });
    });

    /**
     * Contexto do trabalho como o laço do worker (`apps/api/src/trabalhos.ts`, `ciclo`): cada `emTransacao` é uma transação nova
     * do `macuxi_app` no tenant, com `transacaoTenant`/`publicadorTenant`/`registrarArquivoNoBanco` reais. `segurar` pausa a
     * transação logo DEPOIS de a trava por produto ser concedida, até o teste soltar (para pôr o BKO na fila da trava).
     */
    function contextoDoTrabalho(segurar: { ativo: boolean; pegou?: () => void; soltar?: Promise<void> }): ContextoTrabalho {
      const bancoApp = criarBancoApp(api.pool);
      const manifestos = api.modulos.map((m) => m.manifesto);
      const consultas = registroDeConsultas(api.modulos);
      const efetivos: ModuloId[] = ['core', 'catalogo'];
      return {
        tenantId: A.tenantId,
        alvoId: loteId,
        fatia: 0,
        tentativa: 0,
        emTransacao: (fn) =>
          bancoApp.comTenant(A.tenantId, async (db0) => {
            const db: ClienteBanco = {
              async query(sql, v) {
                const r = await db0.query(sql, v);
                if (sql === SQL_TRAVAR_FOTOS_DO_PRODUTO && segurar.ativo) {
                  segurar.ativo = false;
                  segurar.pegou?.();
                  await segurar.soltar;
                }
                return r as never;
              },
            };
            const origem = { manifestos, modulo: 'catalogo' as ModuloId, tenantId: A.tenantId, usuarioId: null, requestId: randomUUID(), agora: () => new Date() };
            const tx = transacaoTenant(db, { ...origem, usuario: { id: USUARIO_SISTEMA_ID, tenant_id: A.tenantId, perfil: 'admin', modulos: efetivos }, modulosDoTenant: efetivos, consultas, parametros: () => ({}), fuso: () => A.fuso });
            const t: TransacaoTrabalho = {
              db,
              publicar: publicadorTenant(db, origem),
              consultar: tx.consultar,
              registrarArquivo: (a) => registrarArquivoNoBanco(db, { tenantId: A.tenantId, modulo: 'catalogo', enviadoPor: a.enviado_por }, a),
              infoArquivo: (id) => infoArquivoNoBanco(db, 'catalogo', id),
            };
            return fn(t);
          }),
        arquivos: {
          abrirZip: async (id) => (id === zipId ? abrirZipLocal(caminhoZip, LIMITES_ZIP_TETO, { tiposDecodificaveis: ['image/jpeg'] }) : { ok: false, motivo: 'zip_invalido' }),
          guardarImagem: async (e) => ({ ok: true, recebido: { sha256: randomUUID().replace(/-/g, '').padEnd(64, '0'), tamanho_bytes: e.bytes.length, largura_px: 64, altura_px: 48, tipo: e.tipo as TipoImagem, chave: chaveDoArquivo({ tenant_id: A.tenantId, modulo: 'catalogo', id: e.id }, new Date(), e.tipo as TipoImagem) } }),
          descartar: async () => undefined,
        },
        deveParar: () => false,
        parametros: () => ({}),
        fuso: () => A.fuso,
        agora: () => new Date(),
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
      };
    }

    it('G-20 RN-CAT-14 × RN-CAT-23: com o lote segurando a trava do produto, o POST e o PUT da ordem do BKO esperam; no fim, a foto do lote substitui a da ordem 2, a do BKO entra no fim e a ordem fica sem repetir, com uma principal', async () => {
      // BKO: 3 fotos no produto do lote
      const bko = [novaFoto(), novaFoto(), novaFoto()];
      for (const f of bko) expect((await adicionar(tk.analista, P.lote, f)).statusCode).toBe(201);
      // o lote é criado pela rota real (aguardando_envio); o envio das partes e o enfileirar são da T-0174: aqui o lote já está enfileirado
      const criado = await api.chamar(tk.analista, { method: 'POST', url: '/v1/catalogo/fotos-lote', payload: { id: loteId, arquivo_id: zipId, nome_arquivo: 'lote.zip', tamanho_bytes: 1000 } });
      expect(criado.statusCode, criado.body).toBe(201);
      await api.admin.query(`update catalogo.foto_lote set situacao = 'enfileirado' where id = $1`, [loteId]);

      // 1ª fatia: conferência (sem trava de produto)
      expect(await trabalhoProcessarFotoLote.executarFatia(loteId, contextoDoTrabalho({ ativo: false }))).toBe('continua');

      // 2ª fatia: o 1º item (ordem 2) pega a trava e fica parado
      let soltar!: () => void;
      let pegou!: () => void;
      const travou = new Promise<void>((r) => (pegou = r));
      const segurar = { ativo: true, pegou, soltar: new Promise<void>((r) => (soltar = r)) };
      const fatia = trabalhoProcessarFotoLote.executarFatia(loteId, contextoDoTrabalho(segurar));
      await travou;
      const extra = novaFoto();
      let terminouPost = false;
      let terminouPut = false;
      const post = adicionar(tk.analista, P.lote, extra).then((r) => ((terminouPost = true), r));
      const put = ordenar(tk.analista, P.lote, [bko[2]!.id, bko[0]!.id, bko[1]!.id]).then((r) => ((terminouPut = true), r));
      await pausa(600);
      expect({ terminouPost, terminouPut }, 'o BKO espera a trava do lote').toEqual({ terminouPost: false, terminouPut: false });
      const espera = await api.admin.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`);
      expect(espera.rows[0]!.n, 'as duas escritas do BKO estão na fila da MESMA trava').toBeGreaterThanOrEqual(2);
      soltar();
      expect(await fatia).toBe('continua');
      const [rPost, rPut] = await Promise.all([post, put]);
      expect(rPost.statusCode, rPost.body).toBe(201);
      // a lista do BKO ficou velha (a foto da ordem 2 foi substituída pelo lote): 409, sem gravar
      expect(rPut.statusCode, rPut.body).toBe(409);
      expect(erroDe(rPut).codigo).toBe('FOTOS_DESATUALIZADAS');
      // termina o lote
      for (let i = 0; i < 5; i += 1) if ((await trabalhoProcessarFotoLote.executarFatia(loteId, contextoDoTrabalho({ ativo: false }))) === 'concluido') break;
      const lote = await api.admin.query<{ situacao: string }>('select situacao from catalogo.foto_lote where id = $1', [loteId]);
      expect(lote.rows[0]!.situacao).toBe('concluido');
      const itens = await api.admin.query<{ ordem: number; situacao: string; midia_id: string }>('select ordem, situacao, midia_id from catalogo.foto_lote_item where lote_id = $1 order by ordem', [loteId]);
      expect(itens.rows.map((i) => [i.ordem, i.situacao])).toEqual([[2, 'ligado'], [5, 'ligado']]);

      // estado final pela regra: ordem 1 = bko[0] (principal), 2 = foto do lote (substituiu bko[1]), 3 = bko[2], e a do BKO e a 5 do lote
      const final = (await listar(tk.analista, P.lote)).fotos;
      const ordens = final.map((f) => f.ordem);
      expect(new Set(ordens).size, 'nenhuma ordem repetida').toBe(ordens.length);
      expect(ordens).toEqual([...ordens].sort((a, b) => a - b));
      expect(final.filter((f) => f.principal).map((f) => f.midia_id)).toEqual([bko[0]!.id]);
      expect(final.find((f) => f.ordem === 2)!.midia_id).toBe(itens.rows[0]!.midia_id);
      expect(final.map((f) => f.midia_id)).not.toContain(bko[1]!.id);
      expect(final.map((f) => f.midia_id)).toEqual(expect.arrayContaining([bko[0]!.id, bko[2]!.id, extra.id, itens.rows[1]!.midia_id]));
      expect(final).toHaveLength(5);
      // a foto do BKO entrou depois da maior ordem que existia quando pegou a trava (4 ou 6, conforme quem pegou antes)
      expect([4, 6]).toContain(final.find((f) => f.midia_id === extra.id)!.ordem);
      // o pull bate com o BKO
      const linha = ProdutoConteudoSyncSchema.parse(await linhaDoPull(tk.promotor, P.lote));
      expect(linha.fotos!.map((f) => [f.midia_id, f.ordem])).toEqual(final.map((f) => [f.midia_id, f.ordem]));
      // a 1ª gravação do BKO depois do lote fecha o buraco: 1..5
      const r = await ordenar(tk.analista, P.lote, final.map((f) => f.midia_id));
      expect(r.statusCode, r.body).toBe(200);
      expect(ListaFotosProduto.parse(r.json()).fotos.map((f) => f.ordem)).toEqual([1, 2, 3, 4, 5]);
    });
  });
});
