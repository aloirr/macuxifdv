/**
 * Galeria de fotos do produto no BKO (T-0205, RN-CAT-23). Rotas em `/v1/catalogo/produtos/:id/fotos`, todas com a licença do
 * módulo (a plataforma confere antes) e `carteira: 'nao_se_aplica'` (a foto é do produto, vale para o tenant inteiro).
 *
 * GET    produtos/:id/fotos            produto.consultar   fotos vivas na ordem (a 1ª é a principal)
 * POST   produtos/:id/fotos            produto.enriquecer  adiciona no fim da fila; ids gerados pelo cliente (idempotente); 201
 * PUT    produtos/:id/fotos/ordem      produto.enriquecer  lista completa na ordem nova; a 1ª vira a principal ("tornar principal")
 * DELETE produtos/:id/fotos/:midia_id  produto.enriquecer  remove e sobe as seguintes
 *
 * Toda escrita pega a trava por produto (a mesma do lote por ZIP) e passa pelo ponto único `miniatura.ts`. As regras (teto,
 * ordem, renumeração) são do `domain/galeria.ts`; aqui entram I/O, auditoria e erros. Os bytes vão por `PUT /v1/arquivos/:id`.
 */
import { ErroHttpModulo, ErroNaoEncontrado, ErroRegraNegocio, implementarConsulta, type ClienteBanco, type ConsultaFotosHashResposta, type ContextoRota, type RotaModulo } from '@macuxi/platform-sdk';
import {
  AdicionarFotoProduto,
  CONSULTA_FOTOS_HASH_PRODUTO,
  ERROS_GALERIA,
  FOTOS_PRODUTO_MAX,
  OrdenarFotosProduto,
  ParamsFotoProduto,
  ParamsProduto,
  ROTAS_CATALOGO,
  type FotoProdutoBko,
  type ListaFotosProduto,
  type RespostaEscrita,
} from '../contracts';
import { ordemDaNovaFoto, ordenarGaleria, renumerarAposRemocao } from '../domain/galeria';
import { criarComTenantGravando, produtoOu404 } from './escrita';
import { definirFotosProduto, montarUrlMiniatura, PREFIXO_URL_ARQUIVO, removerFotoDaGaleria, reordenarFotosProduto, travarFotosDoProduto } from './miniatura';
import type { DependenciasRotas } from './rotas';

type Ctx<C = unknown, Q = unknown, P = unknown> = ContextoRota<C, Q, P>;

const TEXTO_LIMITE = `Este produto já tem ${FOTOS_PRODUTO_MAX} fotos. Remova uma para adicionar outra.`;
const TEXTO_DESATUALIZADA = 'A lista de fotos mudou. Recarregue a página e tente de novo.';
const TEXTO_ID_EM_USO = 'Esse envio já foi usado em outra foto. Recarregue a página e escolha a foto de novo.';
const TEXTO_NAO_ENCONTRADA = 'Foto não encontrada neste produto.';

interface LinhaFoto {
  id: string;
  ordem: number;
  principal: boolean;
  arquivo_id: string | null;
  url: string | null;
  titulo: string | null;
  criada_em: Date | string;
}

const SQL_FOTOS_VIVAS = `select id, ordem::int as ordem, principal, arquivo_id, url, titulo, created_at as criada_em
  from catalogo.produto_midia
  where tenant_id = $1::uuid and produto_id = $2::uuid and tipo = 'foto' and ordem >= 1 and deleted_at is null
  order by ordem, id`;

async function fotosVivas(db: ClienteBanco, tenantId: string, produtoId: string): Promise<LinhaFoto[]> {
  return (await db.query<LinhaFoto>(SQL_FOTOS_VIVAS, [tenantId, produtoId])).rows;
}

/** Url da foto inteira e da miniatura (mesma regra do pull): externa vale como está; senão a rota de arquivos da plataforma. */
function paraBko(l: LinhaFoto): FotoProdutoBko {
  const interna = l.arquivo_id ? `${PREFIXO_URL_ARQUIVO}${l.arquivo_id}` : '';
  return {
    midia_id: l.id,
    ordem: l.ordem,
    principal: l.ordem === 1,
    arquivo_id: l.arquivo_id,
    url: l.url ?? interna,
    url_miniatura: montarUrlMiniatura(l.arquivo_id, l.url) ?? '',
    titulo: l.titulo,
    criada_em: new Date(l.criada_em).toISOString(),
  };
}

/** A mídia pelo id (de qualquer produto do tenant; a RLS esconde as de outro tenant). */
async function midiaPorId(db: ClienteBanco, id: string): Promise<{ produto_id: string; arquivo_id: string | null } | undefined> {
  return (await db.query<{ produto_id: string; arquivo_id: string | null }>(`select produto_id, arquivo_id from catalogo.produto_midia where id = $1::uuid`, [id])).rows[0];
}

/** Mídia sem arquivo nem url não tem o que mostrar: fica fora da lista (o contrato exige url e miniatura). */
export const comImagem = (linhas: readonly LinhaFoto[]): LinhaFoto[] => linhas.filter((l) => l.arquivo_id !== null || (l.url ?? '') !== '');

const lista = (linhas: readonly LinhaFoto[]): ListaFotosProduto => ({ fotos: comImagem(linhas).map(paraBko), max: FOTOS_PRODUTO_MAX });

const naGaleria = (linhas: readonly LinhaFoto[]) => linhas.map((l) => ({ midia_id: l.id, ordem: l.ordem }));

export function criarRotasGaleria(dep: Pick<DependenciasRotas, 'repositorio' | 'aposGravar'>): RotaModulo[] {
  const comTenantGravando = criarComTenantGravando(dep.aposGravar);

  const listar: RotaModulo = {
    metodo: 'GET',
    caminho: ROTAS_CATALOGO.fotosProduto,
    acao: 'produto.consultar',
    carteira: 'nao_se_aplica',
    params: ParamsProduto,
    async executar(ctx: Ctx<unknown, unknown, ParamsProduto>): Promise<ListaFotosProduto> {
      return ctx.comTenant(async (db, tx) => {
        const produto = await produtoOu404(dep.repositorio(ctx, db, tx), ctx.params.id);
        return lista(await fotosVivas(db, ctx.usuario.tenant_id, produto.id));
      });
    },
  };

  const adicionar: RotaModulo = {
    metodo: 'POST',
    caminho: ROTAS_CATALOGO.fotosProduto,
    acao: 'produto.enriquecer',
    carteira: 'nao_se_aplica',
    params: ParamsProduto,
    corpo: AdicionarFotoProduto,
    status: 201,
    async executar(ctx: Ctx<AdicionarFotoProduto, unknown, ParamsProduto>): Promise<RespostaEscrita> {
      const { id, arquivo_id: arquivoId, titulo } = ctx.corpo;
      const tenantId = ctx.usuario.tenant_id;
      return comTenantGravando(ctx, async (db, tx) => {
        const produto = await produtoOu404(dep.repositorio(ctx, db, tx), ctx.params.id);
        await travarFotosDoProduto(db, tenantId, produto.id);
        // reenvio: a mesma mídia, do mesmo produto e do mesmo arquivo, não faz nada (nem ressuscita a removida)
        const existente = await midiaPorId(db, id);
        if (existente) {
          if (existente.produto_id !== produto.id || existente.arquivo_id !== arquivoId) throw new ErroHttpModulo(409, ERROS_GALERIA.idEmUso, TEXTO_ID_EM_USO);
          return { id, criado: false };
        }
        const vivas = await fotosVivas(db, tenantId, produto.id);
        const ordem = ordemDaNovaFoto(naGaleria(vivas));
        if (ordem === null) throw new ErroRegraNegocio(ERROS_GALERIA.limite, TEXTO_LIMITE, { max: FOTOS_PRODUTO_MAX });
        // a foto é do produto (vale para o tenant inteiro), não de um cliente: cliente_id nulo (como a foto principal)
        await tx.registrarArquivo({ id: arquivoId, finalidade: 'foto_produto', entidade: 'produto', entidade_id: produto.id, cliente_id: null });
        try {
          await definirFotosProduto({ db, publicar: tx.publicar }, tenantId, produto.id, [{ id, ordem, arquivoId, titulo: titulo ?? null }], { tipo: 'ficha' }, ctx.agora());
        } catch (e) {
          // id de mídia que já existe em outro tenant (a RLS escondeu na conferência): 409 igual ao do mesmo tenant, sem revelar nada
          const erro = e as { code?: string; constraint?: string };
          if (erro.code === '23505' && erro.constraint === 'produto_midia_pkey') throw new ErroHttpModulo(409, ERROS_GALERIA.idEmUso, TEXTO_ID_EM_USO);
          throw e;
        }
        await tx.auditar({ acao: 'produto.enriquecer', entidade: 'produto', entidade_id: produto.id, antes: null, depois: { foto_adicionada: id, ordem } });
        return { id, criado: true };
      });
    },
  };

  const remover: RotaModulo = {
    metodo: 'DELETE',
    caminho: ROTAS_CATALOGO.fotoProduto,
    acao: 'produto.enriquecer',
    carteira: 'nao_se_aplica',
    params: ParamsFotoProduto,
    async executar(ctx: Ctx<unknown, unknown, ParamsFotoProduto>): Promise<RespostaEscrita> {
      const { midia_id: midiaId } = ctx.params;
      const tenantId = ctx.usuario.tenant_id;
      return comTenantGravando(ctx, async (db, tx) => {
        const produto = await produtoOu404(dep.repositorio(ctx, db, tx), ctx.params.id);
        await travarFotosDoProduto(db, tenantId, produto.id);
        const vivas = await fotosVivas(db, tenantId, produto.id);
        if (!vivas.some((v) => v.id === midiaId)) {
          // removida antes = idempotente; id de outro produto (ou que nunca existiu) = 404
          const outra = await midiaPorId(db, midiaId);
          if (outra && outra.produto_id === produto.id) return { id: midiaId, criado: false };
          throw new ErroNaoEncontrado(ERROS_GALERIA.naoEncontrada, TEXTO_NAO_ENCONTRADA);
        }
        const r = renumerarAposRemocao(naGaleria(vivas), midiaId);
        await removerFotoDaGaleria({ db, publicar: tx.publicar }, tenantId, produto.id, midiaId, r.ordens, ctx.agora());
        await tx.auditar({ acao: 'produto.enriquecer', entidade: 'produto', entidade_id: produto.id, antes: null, depois: { foto_removida: midiaId } });
        return { id: midiaId, criado: false };
      });
    },
  };

  const ordenar: RotaModulo = {
    metodo: 'PUT',
    caminho: ROTAS_CATALOGO.ordemFotosProduto,
    acao: 'produto.enriquecer',
    carteira: 'nao_se_aplica',
    params: ParamsProduto,
    corpo: OrdenarFotosProduto,
    async executar(ctx: Ctx<OrdenarFotosProduto, unknown, ParamsProduto>): Promise<ListaFotosProduto> {
      const tenantId = ctx.usuario.tenant_id;
      return comTenantGravando(ctx, async (db, tx) => {
        const produto = await produtoOu404(dep.repositorio(ctx, db, tx), ctx.params.id);
        await travarFotosDoProduto(db, tenantId, produto.id);
        const vivas = await fotosVivas(db, tenantId, produto.id);
        const r = ordenarGaleria(naGaleria(vivas), ctx.corpo.midia_ids);
        if (!r) throw new ErroHttpModulo(409, ERROS_GALERIA.desatualizada, TEXTO_DESATUALIZADA);
        if (!r.mudou) return lista(vivas);
        await reordenarFotosProduto({ db }, tenantId, produto.id, r.ordens);
        await tx.auditar({
          acao: 'produto.enriquecer',
          entidade: 'produto',
          entidade_id: produto.id,
          antes: { ordem: vivas.map((v) => v.id) },
          depois: { ordem: r.ordens.map((o) => o.midia_id) },
        });
        return lista(await fotosVivas(db, tenantId, produto.id));
      });
    },
  };

  const listarHashes: RotaModulo = {
    metodo: 'GET',
    caminho: ROTAS_CATALOGO.fotosHashProduto,
    acao: 'produto.consultar',
    carteira: 'nao_se_aplica',
    params: ParamsProduto,
    async executar(ctx: Ctx<unknown, unknown, ParamsProduto>): Promise<ConsultaFotosHashResposta> {
      return ctx.comTenant(async (db, tx) => {
        const produto = await produtoOu404(dep.repositorio(ctx, db, tx), ctx.params.id);
        return consultarHashesFotosProduto(db, ctx.usuario.tenant_id, produto.id);
      });
    },
  };

  return [listar, listarHashes, adicionar, ordenar, remover];
}

interface LinhaFotoHash {
  id: string;
  arquivo_id: string | null;
  ordem: number;
  principal: boolean;
  hash_conteudo: string | null;
  updated_at: Date | string;
}

const SQL_FOTOS_HASH_VIVAS = `select id, arquivo_id, ordem::int as ordem, principal, hash_conteudo, updated_at
  from catalogo.produto_midia
  where tenant_id = $1::uuid and produto_id = $2::uuid and tipo = 'foto' and deleted_at is null
  order by ordem, id`;

/**
 * RN-CAT-25 (Benchmark Mercos, 0134): consulta os hashes SHA-256 das fotos vivas de um produto
 * utilizando o índice `produto_midia_fotos_hash_ix`, evitando reenvio desnecessário ao S3.
 */
export async function consultarHashesFotosProduto(
  db: ClienteBanco,
  tenantId: string,
  produtoId: string,
  produtoExternalId?: string | null,
): Promise<ConsultaFotosHashResposta> {
  const { rows } = await db.query<LinhaFotoHash>(SQL_FOTOS_HASH_VIVAS, [tenantId, produtoId]);
  const hashesVistos = new Set<string>();
  const hashes: string[] = [];

  const fotos = rows.map((r) => {
    const sha256 = r.hash_conteudo ? r.hash_conteudo.trim().toLowerCase() : null;
    if (sha256 && !hashesVistos.has(sha256)) {
      hashesVistos.add(sha256);
      hashes.push(sha256);
    }
    return {
      midia_id: r.id,
      arquivo_id: r.arquivo_id,
      ordem: r.ordem,
      principal: r.principal,
      sha256,
      atualizado_em: new Date(r.updated_at).toISOString(),
    };
  });

  return {
    produto_id: produtoId,
    ...(produtoExternalId !== undefined ? { produto_external_id: produtoExternalId } : {}),
    total_fotos: fotos.length,
    hashes,
    fotos,
  };
}

/** Consulta inter-módulo `catalogo.fotos_hash_produto@1` (usada pelo Hub de Integração sem cruzar schema). */
export const consultaFotosHashProduto = implementarConsulta(CONSULTA_FOTOS_HASH_PRODUTO, async (entrada, ctx) => {
  return consultarHashesFotosProduto(ctx.db, ctx.usuario.tenant_id, entrada.produto_id, entrada.produto_external_id);
});
