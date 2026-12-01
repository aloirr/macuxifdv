/**
 * T-0205 (RN-CAT-23; desenho docs/desenho/T-0205.md §6 e §7; simulação aprovada docs/design/galeria-produto-v1045.md) — as TELAS
 * da galeria vistas pelas regras, entre módulos e sem render:
 *  - GT-01..GT-05 app (C4) → SDK → shell (visor): a lista da ficha sai do `produto_conteudo` do aparelho na ordem, a pílula só com
 *    2+, `fotos` vazio/nulo usa a miniatura, a passagem ao visor (`pedidoDoVisor` do Catálogo → `galeriaDoPedido` do SDK →
 *    `rotaDoVisor`/`pedidoDoVisor` do shell) ida e volta, sem título; sem galeria o visor segue como a foto do PDV (T-0200);
 *  - GT-06..GT-09 BKO (C5): o plano do Salvar (`planoDeFotos` de modules/catalogo/web/lib/galeria.ts) executado na ORDEM da tela
 *    (DELETE → POST + PUT do arquivo → PUT da ordem) contra a API REAL com Postgres, e o aparelho do promotor (motor de sync real)
 *    abrindo a galeria na ordem que a tela mostrava; Salvar de novo depois de uma falha no meio (rede caiu) termina igual à tela.
 * ORÁCULO: a lista da tela (o que a pessoa vê ao clicar em Salvar) é a ordem que o servidor e o aparelho têm de mostrar
 * (RN-CAT-23: "a 1ª é a principal"; "as outras seguem na ordem em que estavam"). Matriz: docs/testes/T-0205-telas.md.
 * O toque na foto do app (baixa só a tocada) está em galeria-app-toque-t0205.test.ts.
 */
import { randomUUID } from 'node:crypto';
import {
  entidadeProdutoConteudo,
  ListaFotosProduto,
  type FotoGaleriaSync,
  type MiniaturaProduto,
  type ProdutoConteudoSync,
} from '@macuxi/catalogo/contracts';
import { semBanco } from '@macuxi/db/teste/estado';
import { galeriaDoPedido } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarArmazenamentoEmMemoria } from '../../apps/api/src/arquivos';
import { pedidoDoVisor as pedidoDaRotaDoVisor, rotaDoVisor } from '../../apps/mobile/src/lib/visor-foto';
import {
  fotosDaLinha,
  galeriaLocal,
  pedidoDoVisor,
  pilulaDaGaleria,
} from '../../modules/catalogo/app/lib/galeria';
import {
  enviarFotoNova,
  galeriaAlterada,
  moverFoto,
  planoDeFotos,
  planoVazio,
  removerFoto,
  tornarPrincipal,
  type FotoDaTela,
  type PlanoDeFotos,
} from '../../modules/catalogo/web/lib/galeria';
import { A, licenca, subirApi, type ApiDeTeste } from '../integracao/apoio/api';
import { aparelhoCampo, esperarHorizonte, jpeg, type AparelhoCampo } from '../integracao/apoio/campo';

const PRODUTO = '0ca00000-0000-4000-8000-000000000205';

function miniatura(arquivo: string, versao = 'v1'): MiniaturaProduto {
  return {
    arquivo_id: arquivo,
    url: `/v1/arquivos/${arquivo}/miniatura`,
    largura: 320,
    altura: 320,
    bytes_max: 30 * 1024,
    versao,
  };
}
function fotoSync(ordem: number): FotoGaleriaSync {
  const arquivo = randomUUID();
  return {
    midia_id: randomUUID(),
    ordem,
    miniatura: miniatura(arquivo),
    url: `/v1/arquivos/${arquivo}`,
    bytes_max: 2 * 1024 * 1024,
    versao: 'v1',
  };
}

describe('T-0205 telas — app → SDK → visor do shell (sem banco)', () => {
  it('GT-01 RN-CAT-23: a ficha mostra TODAS as fotos na ordem (chegue como chegar do pull); a 1ª é a principal', () => {
    const fotos = [1, 2, 3, 4, 5].map(fotoSync);
    const embaralhadas = [fotos[3]!, fotos[0]!, fotos[4]!, fotos[2]!, fotos[1]!];
    const lista = fotosDaLinha(PRODUTO, {
      fotos: embaralhadas,
      miniatura: fotos[0]!.miniatura,
      deleted_at: null,
    });
    expect(lista.map((f) => f.chave)).toEqual(fotos.map((f) => f.midia_id));
    expect(lista.map((f) => f.ordem)).toEqual([1, 2, 3, 4, 5]);
    // cada foto: miniatura para a galeria e a foto INTEIRA (a da rota sem /miniatura) para o visor
    for (const [i, f] of lista.entries()) {
      expect(f.miniatura.url).toBe(fotos[i]!.miniatura.url);
      expect(f.inteira?.url).toBe(fotos[i]!.url);
    }
  });

  it('GT-02 simulação: pílula "n de N" só com 2 fotos ou mais; rótulo × valor = posição da foto na tela + 1 e o total da lista', () => {
    expect(pilulaDaGaleria(0, 0)).toBeNull();
    expect(pilulaDaGaleria(0, 1)).toBeNull();
    expect(pilulaDaGaleria(0, 2)).toBe('1 de 2');
    expect(pilulaDaGaleria(4, 5)).toBe('5 de 5');
    // a lista encolheu num sync com a pessoa na 5ª: a pílula não passa do total
    expect(pilulaDaGaleria(4, 3)).toBe('3 de 3');
  });

  it('GT-03 critério "`fotos` vazio/null usa a miniatura" (APK/servidor antigo): uma foto, sem foto inteira; sem nada = sem galeria', () => {
    const mini = miniatura(randomUUID());
    for (const fotos of [[], null, undefined] as const) {
      const lista = fotosDaLinha(PRODUTO, { fotos, miniatura: mini, deleted_at: null } as Pick<
        ProdutoConteudoSync,
        'fotos' | 'miniatura' | 'deleted_at'
      >);
      expect(lista, String(fotos)).toEqual([{ chave: PRODUTO, ordem: 1, miniatura: mini, inteira: null }]);
      expect(pilulaDaGaleria(0, lista.length), 'uma foto: sem pílula').toBeNull();
    }
    expect(
      fotosDaLinha(PRODUTO, { fotos: [], miniatura: null, deleted_at: null }),
      'sem foto: a ficha começa pelo Preço',
    ).toEqual([]);
    expect(
      fotosDaLinha(PRODUTO, {
        fotos: [fotoSync(1)],
        miniatura: null,
        deleted_at: '2026-11-30T12:00:00.000Z',
      }),
      'linha apagada',
    ).toEqual([]);
  });

  it('GT-04 visor: o toque passa a galeria ao shell (ida e volta pela rota) com "n de N" e SEM título; o índice é o da foto tocada', () => {
    const enderecos = ['file:///cache/a.foto', 'file:///cache/b.foto', 'file:///cache/c.foto'];
    const pedido = pedidoDoVisor(enderecos, 1)!;
    expect(pedido).toEqual({ uri: enderecos[1], galeria: { uris: enderecos, indice: 1 } });
    expect(galeriaDoPedido(pedido), 'a regra do SDK aceita o pedido do Catálogo').toEqual({
      uris: enderecos,
      indice: 1,
    });
    const rota = rotaDoVisor(pedido);
    expect(rota.params).not.toHaveProperty('titulo');
    expect(rota.params).not.toHaveProperty('subtitulo');
    expect(pedidoDaRotaDoVisor(rota.params)).toEqual({
      uri: enderecos[1],
      galeria: { uris: enderecos, indice: 1 },
    });
  });

  it('GT-05 offline e uma foto: o que não está no aparelho sai da passagem; foto única = visor como a foto do PDV (T-0200, sem contador)', () => {
    // sem sinal: a 2ª nunca foi baixada (o resolvedor devolve null); tocar a 3ª abre na posição certa entre as que existem
    const comBuraco = pedidoDoVisor(['file:///cache/a.foto', null, 'file:///cache/c.foto'], 2)!;
    expect(comBuraco).toEqual({
      uri: 'file:///cache/c.foto',
      galeria: { uris: ['file:///cache/a.foto', 'file:///cache/c.foto'], indice: 1 },
    });
    expect(pedidoDaRotaDoVisor(rotaDoVisor(comBuraco).params)?.galeria?.indice).toBe(1);
    // a tocada não está no aparelho: null (a tela cai no arquivo_id e o visor mostra "Sem internet")
    expect(pedidoDoVisor(['file:///cache/a.foto', null], 1)).toBeNull();
    // só uma no aparelho: sem galeria → o visor de antes
    const so = pedidoDoVisor([null, 'file:///cache/b.foto', null], 1)!;
    expect(so).toEqual({ uri: 'file:///cache/b.foto' });
    expect(pedidoDaRotaDoVisor(rotaDoVisor(so).params)).toEqual({ uri: 'file:///cache/b.foto' });
    // foto do PDV (T-0200), sem galeria: título e subtítulo continuam indo ao topo
    const pdv = { uri: 'file:///fotos/fachada.jpg', titulo: 'Fachada', subtitulo: '30/11 às 10:00' };
    expect(pedidoDaRotaDoVisor(rotaDoVisor(pdv).params)).toEqual(pdv);
  });
});

describe.skipIf(semBanco())(
  'T-0205 telas — o Salvar do BKO pela API real e a ficha do aparelho (RN-CAT-23)',
  () => {
    let api: ApiDeTeste;
    const guarda = criarArmazenamentoEmMemoria();
    let analista = '';
    let promotor: AparelhoCampo;
    let produto = '';
    /** Bytes já escolhidos na tela (arquivo do navegador) por id de mídia. */
    const arquivos = new Map<string, { arquivoId: string; bytes: Uint8Array }>();
    let marca = 400;

    /** A tela: o que a janela mostra agora (FotoDaTela) e o que o servidor tinha quando ela abriu (`guardadas`). */
    async function abrirJanela(): Promise<{ guardadas: string[]; naTela: FotoDaTela[] }> {
      const r = await api.chamar(analista, { method: 'GET', url: `/v1/catalogo/produtos/${produto}/fotos` });
      expect(r.statusCode, r.body).toBe(200);
      const ids = ListaFotosProduto.parse(r.json()).fotos.map((f) => f.midia_id);
      return { guardadas: ids, naTela: ids.map((id) => ({ id, novo: false })) };
    }
    /** "+ Adicionar": a foto nova ganha o UUID no navegador e fica só na tela. */
    function escolher(bytes?: Uint8Array): FotoDaTela {
      const id = randomUUID();
      arquivos.set(id, { arquivoId: randomUUID(), bytes: bytes ?? jpeg((marca += 1)) });
      return { id, novo: true };
    }
    /**
     * O `enviar` da seção Fotos (galeria-produto.tsx), na ordem do contrato da tela: DELETE das que saíram → POST + PUT dos bytes de
     * cada nova (pelo `enviarFotoNova` real: bytes que falham apagam a mídia recém-criada) → PUT da ordem. `cairDepois` = quantas chamadas passam antes da rede cair (simula falha no meio do Salvar).
     */
    async function salvar(
      plano: PlanoDeFotos,
      cairDepois = Infinity,
    ): Promise<{ chamadas: string[]; ok: boolean }> {
      const chamadas: string[] = [];
      const chamar = async (rotulo: string, f: () => Promise<{ statusCode: number; body: string }>) => {
        if (chamadas.length >= cairDepois) throw new Error('rede caiu');
        const r = await f();
        chamadas.push(`${rotulo} ${r.statusCode}`);
        if (r.statusCode >= 300) throw new Error(`${rotulo}: ${r.statusCode} ${r.body}`);
      };
      try {
        for (const id of plano.remover)
          await chamar('DELETE', () =>
            api.chamar(analista, { method: 'DELETE', url: `/v1/catalogo/produtos/${produto}/fotos/${id}` }),
          );
        for (const id of plano.adicionar) {
          const a = arquivos.get(id)!;
          await enviarFotoNova({
            criar: () =>
              chamar('POST', () =>
                api.chamar(analista, {
                  method: 'POST',
                  url: `/v1/catalogo/produtos/${produto}/fotos`,
                  payload: { id, arquivo_id: a.arquivoId },
                }),
              ),
            enviarBytes: () =>
              chamar('PUT arquivo', () =>
                api.app.inject({
                  method: 'PUT',
                  url: `/v1/arquivos/${a.arquivoId}`,
                  headers: { authorization: `Bearer ${analista}`, 'content-type': 'image/jpeg' },
                  payload: Buffer.from(a.bytes),
                }),
              ),
            apagar: () =>
              chamar('DELETE nova', () =>
                api.chamar(analista, { method: 'DELETE', url: `/v1/catalogo/produtos/${produto}/fotos/${id}` }),
              ),
          });
        }
        if (plano.ordem)
          await chamar('PUT ordem', () =>
            api.chamar(analista, {
              method: 'PUT',
              url: `/v1/catalogo/produtos/${produto}/fotos/ordem`,
              payload: { midia_ids: plano.ordem },
            }),
          );
        return { chamadas, ok: true };
      } catch {
        return { chamadas, ok: false };
      }
    }
    /** A ficha do aparelho depois do sync: as chaves (midia_id) na ordem em que a galeria mostra. */
    async function fichaDoAparelho(): Promise<string[]> {
      await esperarHorizonte();
      expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
      return (await galeriaLocal(promotor.motor, produto)).map((f) => f.chave);
    }
    async function noServidor(): Promise<string[]> {
      return (await abrirJanela()).guardadas;
    }

    beforeAll(async () => {
      api = await subirApi({ arquivos: guarda });
      analista = (await api.sessao('analista@exemplo.com.br')).access_token;
      const admin = (await api.sessao('admin@exemplo.com.br')).access_token;
      expect((await licenca(api, admin, 'perfil', 'catalogo', true, 'promotor')).statusCode).toBe(200);
      produto = randomUUID();
      await api.admin.query(
        `insert into core.produto select (jsonb_populate_record(null::core.produto, to_jsonb(p) || jsonb_build_object('id', $1::uuid, 'sku', 'GAL205TELA', 'ean', null, 'external_id', null))).*
         from core.produto p where p.id = $2`,
        [produto, A.produtos.p2],
      );
      promotor = await aparelhoCampo(api, 'promotor@exemplo.com.br', {
        entidadesExtras: [entidadeProdutoConteudo],
      });
      expect(await promotor.sincronizar(), promotor.motor.estado().erro ?? '').toBe(true);
    });
    afterAll(async () => {
      await api?.fechar();
    });

    it('GT-06 BKO: 4 fotos adicionadas numa janela nova → só POST + PUT do arquivo (sem PUT da ordem); servidor e aparelho na ordem da tela', async () => {
      const { guardadas, naTela: vazia } = await abrirJanela();
      expect(guardadas).toEqual([]);
      const naTela = [...vazia, escolher(), escolher(), escolher(), escolher()];
      expect(galeriaAlterada(guardadas, naTela), 'Salvar ligado: a janela sabe que mudou').toBe(true);
      const plano = planoDeFotos(guardadas, naTela);
      expect(plano.ordem, 'novas entram no fim: a ordem do servidor já é a da tela').toBeNull();
      const r = await salvar(plano);
      expect(r.ok, r.chamadas.join(' · ')).toBe(true);
      expect(r.chamadas.map((c) => c.split(' ').slice(0, -1).join(' '))).toEqual([
        'POST',
        'PUT arquivo',
        'POST',
        'PUT arquivo',
        'POST',
        'PUT arquivo',
        'POST',
        'PUT arquivo',
      ]);
      const esperado = naTela.map((f) => f.id);
      expect(await noServidor()).toEqual(esperado);
      expect(
        await fichaDoAparelho(),
        'o aparelho mostra a mesma ordem; a 1ª é a "Principal" da tela',
      ).toEqual(esperado);
      expect(pilulaDaGaleria(0, esperado.length)).toBe('1 de 4');
    });

    it('GT-07 BKO: Remover a 2ª, Adicionar 2, Tornar principal a última nova e arrastar a 4ª para a 3ª → DELETE → POST + PUT arquivo → PUT ordem; aparelho igual à tela', async () => {
      const { guardadas, naTela: inicio } = await abrirJanela();
      const [f1, f2, f3, f4] = guardadas as [string, string, string, string];
      let tela = removerFoto(inicio, f2);
      const n1 = escolher();
      const n2 = escolher();
      tela = [...tela, n1, n2];
      tela = tornarPrincipal(tela, n2.id);
      tela = moverFoto(tela, 3, 2); // arrastar (ou Alt+←) a 4ª para a 3ª posição
      expect(tela.map((f) => f.id)).toEqual([n2.id, f1, f4, f3, n1.id]);
      const plano = planoDeFotos(guardadas, tela);
      expect(plano, 'as novas vão na ordem em que aparecem na tela').toEqual({
        remover: [f2],
        adicionar: [n2.id, n1.id],
        ordem: [n2.id, f1, f4, f3, n1.id],
      });
      const r = await salvar(plano);
      expect(r.ok, r.chamadas.join(' · ')).toBe(true);
      expect(r.chamadas.map((c) => c.replace(/ \d+$/, ''))).toEqual([
        'DELETE',
        'POST',
        'PUT arquivo',
        'POST',
        'PUT arquivo',
        'PUT ordem',
      ]);
      expect(await noServidor()).toEqual(tela.map((f) => f.id));
      expect(await fichaDoAparelho()).toEqual(tela.map((f) => f.id));
      // reabrir a janela: nada alterado, o Salvar não manda nada
      const depois = await abrirJanela();
      expect(planoVazio(planoDeFotos(depois.guardadas, depois.naTela))).toBe(true);
      expect(galeriaAlterada(depois.guardadas, depois.naTela)).toBe(false);
    });

    it('GT-08 Cancelar: o que se mexeu na tela não chega ao servidor nem ao aparelho', async () => {
      const antes = await noServidor();
      const { guardadas, naTela } = await abrirJanela();
      const mexida = tornarPrincipal(removerFoto([...naTela, escolher()], guardadas[0]!), guardadas[2]!);
      expect(galeriaAlterada(guardadas, mexida)).toBe(true);
      // Cancelar = a janela fecha sem chamar `enviar`
      expect(await noServidor()).toEqual(antes);
      expect(await fichaDoAparelho()).toEqual(antes);
    });

    it('GT-09 Salvar de novo depois de a rede cair no meio (DELETE e 1º POST feitos, bytes não) termina igual à tela, sem foto a mais', async () => {
      const { guardadas, naTela } = await abrirJanela();
      const n1 = escolher();
      const n2 = escolher();
      const tela = moverFoto([...removerFoto(naTela, guardadas[1]!), n1, n2], 4, 0); // n1 vira a principal
      const plano = planoDeFotos(guardadas, tela);
      const primeira = await salvar(plano, 2);
      expect(primeira.ok).toBe(false);
      expect(primeira.chamadas.map((c) => c.replace(/ \d+$/, ''))).toEqual(['DELETE', 'POST']);
      // a janela continua aberta com a mesma tela e as mesmas `guardadas` (galeria-produto.tsx não as troca na falha): Salvar de novo
      const segunda = await salvar(planoDeFotos(guardadas, tela));
      expect(segunda.ok, segunda.chamadas.join(' · ')).toBe(true);
      expect(await noServidor()).toEqual(tela.map((f) => f.id));
      expect(await fichaDoAparelho()).toEqual(tela.map((f) => f.id));
    });

    it('GT-11 envio dos bytes falha (413, acima de 2 MB) no Salvar → a mídia recém-criada é apagada; Cancelar deixa servidor e aparelho como antes, sem foto vazia', async () => {
      const antes = await noServidor();
      expect(antes.length, 'parte de uma galeria com fotos').toBeGreaterThan(0);
      const { guardadas, naTela } = await abrirJanela();
      const grande = new Uint8Array(2 * 1024 * 1024 + 1);
      grande.set(jpeg(1));
      const nova = escolher(grande);
      const r = await salvar(planoDeFotos(guardadas, [...naTela, nova]));
      expect(r.ok).toBe(false);
      expect(r.chamadas).toEqual(['POST 201', 'PUT arquivo 413', 'DELETE nova 200']);
      // Cancelar → Descartar: a janela fecha sem outro `enviar`
      expect(await noServidor(), 'nenhuma mídia viva sem bytes').toEqual(antes);
      expect(await fichaDoAparelho()).toEqual(antes);
      const pull = await api.chamar(analista, { method: 'GET', url: `/v1/catalogo/produtos/${produto}/fotos` });
      expect(pull.body).not.toContain(nova.id);
    });

    it('GT-10 remover todas: o servidor fica sem foto e a ficha do aparelho fica sem galeria (começa pelo Preço)', async () => {
      const { guardadas, naTela } = await abrirJanela();
      const tela = naTela.reduce((l, f) => removerFoto(l, f.id), naTela);
      const plano = planoDeFotos(guardadas, tela);
      expect(plano).toEqual({ remover: guardadas, adicionar: [], ordem: null });
      expect((await salvar(plano)).ok).toBe(true);
      expect(await noServidor()).toEqual([]);
      expect(await fichaDoAparelho()).toEqual([]);
    });
  },
);
