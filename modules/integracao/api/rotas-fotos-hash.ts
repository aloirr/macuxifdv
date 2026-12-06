/**
 * Rota do Hub `GET /integracao/v1/produtos/{produto_id}/fotos-hash` (Benchmark Mercos, 0134):
 * retorna os hashes SHA-256 das fotos ativas do produto via consulta opcional `catalogo.fotos_hash_produto@1`
 * (ADR 0019 — zero leitura direta do schema `catalogo`), permitindo ao Conector/ERP pular reenvio ao S3.
 */
import {
  ConsultaFotosHashRespostaSchema,
  definirConsulta,
  type ConsultaFotosHashResposta,
  type ContextoConector,
} from '@macuxi/platform-sdk';
import { z } from 'zod';
import type { ParamsProdutoHub } from '../contracts';
import { exigirEscopoRest, type ConectorHub } from './autenticacao';

const CONSULTA_OPCIONAL_FOTOS_HASH = definirConsulta({
  nome: 'catalogo.fotos_hash_produto@1',
  entrada: z.object({
    produto_id: z.string().uuid(),
    produto_external_id: z.string().trim().min(1).max(200).nullable().optional(),
  }),
  saida: ConsultaFotosHashRespostaSchema,
});

type CtxFotosHash = ContextoConector<ConectorHub, unknown, unknown, ParamsProdutoHub>;

export async function consultarFotosHashHub(ctx: CtxFotosHash): Promise<ConsultaFotosHashResposta> {
  exigirEscopoRest(ctx, 'produtos', 'ler');
  const produtoId = ctx.params.produto_id;
  return ctx.comTenant(async (_db, tx) => {
    const consultar = (tx as unknown as { consultar?: <E, S>(def: unknown, entrada: E) => Promise<S> })?.consultar;
    if (typeof consultar !== 'function') {
      return { produto_id: produtoId, total_fotos: 0, hashes: [], fotos: [] };
    }
    try {
      return await consultar<
        { produto_id: string },
        ConsultaFotosHashResposta
      >(CONSULTA_OPCIONAL_FOTOS_HASH, { produto_id: produtoId });
    } catch {
      // Catálogo não licenciado/indisponível: resposta vazia segura sem quebrar a integração
      return { produto_id: produtoId, total_fotos: 0, hashes: [], fotos: [] };
    }
  });
}
