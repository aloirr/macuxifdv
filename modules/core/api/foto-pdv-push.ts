/**
 * Push `cliente_foto` (RN-CORE-38; T-0147; ADR 0041): o aparelho envia o comando (`ClienteFotoPushSchema`) e, pela fila de arquivos,
 * os bytes (`PUT /v1/arquivos/:id`). O servidor sempre revalida, item a item, cada um na própria transação:
 *  - carteira (RN-CORE-04): cliente fora da carteira = `FORA_DA_CARTEIRA`;
 *  - tipo vivo e ativo, senão 422 `FOTO_TIPO_NAO_ENCONTRADO`;
 *  - `podeEnviarFoto`: todo perfil só adiciona; RN-CORE-81: até 3 vivas por item (lock do item), a mais recente fica `vigente` e a 4ª exclui a mais antiga (`deleted_at` + `tx.descartarArquivos`);
 *  - `tx.registrarArquivo` com `perfis_leitura` do tipo (`perfisDeLeitura`): sensível só admin, analista, gerente e supervisor.
 * Idempotente pelo `id` (UUID do aparelho). Sem dado pessoal em log e sem evento.
 */
import { ErroHttpModulo, type ContextoBase, type ItemPush, type Perfil, type ResultadoItemPush } from '@macuxi/platform-sdk';
import type { ClienteFotoPush } from '../contracts';
import { ERROS_FOTO_PDV } from '../contracts';
import { idDoPayloadConfere, limitarFotosDoItem, perfisDeLeitura, podeEnviarFoto } from '../domain';
import { aceito, rejeitado, idDivergente, MENSAGEM_CLIENTE_NAO_ENCONTRADO, MENSAGEM_FORA_DA_CARTEIRA } from './push-resposta';


interface TipoLinha {
  id: string;
  sensivel: boolean;
  fachada: boolean;
  ativo: boolean;
}

export async function receberFotosPdv(ctx: ContextoBase, itens: readonly ItemPush[]): Promise<ResultadoItemPush[]> {
  const visiveis = await ctx.carteira();
  const eu = ctx.usuario.id;
  const perfil = ctx.usuario.perfil;
  const saida: ResultadoItemPush[] = [];
  for (const item of itens) {
    if (item.operacao === 'remover') {
      saida.push(rejeitado(item.id, 'OPERACAO_NAO_SUPORTADA', 'A foto do PDV não pode ser removida pelo aparelho.'));
      continue;
    }
    if (!idDoPayloadConfere(item.id, item.payload as { id?: unknown })) {
      saida.push(idDivergente(item.id));
      continue;
    }
    const p = item.payload as ClienteFotoPush;
    try {
      saida.push(
        await ctx.comTenant(async (db, tx) => {
          // serializa reenvios simultâneos do mesmo comando
          await db.query('select pg_advisory_xact_lock(hashtext($1))', [`cliente_foto:${p.id}`]);
          const ja = (await db.query<{ cliente_id: string; foto_tipo_id: string; enviado_por: string }>('select cliente_id, foto_tipo_id, enviado_por from core.cliente_foto where id = $1', [p.id])).rows[0];
          if (ja) return ja.enviado_por === eu && ja.cliente_id === p.cliente_id && ja.foto_tipo_id === p.foto_tipo_id ? aceito(item.id) : rejeitado(item.id, 'ID_EM_USO', 'Este identificador de foto já pertence a outro registro.');
          if (visiveis !== 'tenant' && !visiveis.has(p.cliente_id)) return rejeitado(item.id, 'FORA_DA_CARTEIRA', MENSAGEM_FORA_DA_CARTEIRA);
          const cli = (await db.query('select 1 from core.cliente where id = $1 and deleted_at is null', [p.cliente_id])).rows[0];
          if (!cli) return rejeitado(item.id, 'FORA_DA_CARTEIRA', MENSAGEM_CLIENTE_NAO_ENCONTRADO);
          const tipo = (await db.query<TipoLinha>('select id, sensivel, fachada, ativo from core.foto_tipo where id = $1 and deleted_at is null', [p.foto_tipo_id])).rows[0];
          if (!tipo || !tipo.ativo) return rejeitado(item.id, ERROS_FOTO_PDV.tipoNaoEncontrado, 'Este tipo de foto não está mais disponível. Atualize os dados e tente de novo.');
          // RN-CORE-81: lock do item, para dois aparelhos não passarem de 3 ao mesmo tempo
          await db.query('select pg_advisory_xact_lock(hashtext($1))', [`cliente_foto_item:${p.cliente_id}:${p.foto_tipo_id}`]);
          const vivas = (await db.query<{ id: string; tirada_em: string | null; recebida_em: string; vigente: boolean }>(
            `select id, to_char(tirada_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as tirada_em, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recebida_em, vigente
               from core.cliente_foto where cliente_id = $1 and foto_tipo_id = $2 and deleted_at is null`,
            [p.cliente_id, p.foto_tipo_id],
          )).rows;
          const pode = podeEnviarFoto(perfil, vivas.length > 0);
          if (!pode.ok) return rejeitado(item.id, pode.codigo, pode.mensagem);
          const nova = (
            await db.query<{ recebida_em: string }>(
              `insert into core.cliente_foto (id, tenant_id, cliente_id, foto_tipo_id, arquivo_id, origem, enviado_por, tirada_em, vigente)
               values ($1, plataforma.tenant_atual(), $2, $3, $4, $5, $6, $7, false) on conflict (id) do nothing
               returning to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as recebida_em`,
              [p.id, p.cliente_id, p.foto_tipo_id, p.arquivo_id, p.origem, eu, p.tirada_em],
            )
          ).rows[0];
          if (!nova) return aceito(item.id);
          const { vigente, excluir } = limitarFotosDoItem(vivas, { id: p.id, tirada_em: p.tirada_em ? new Date(p.tirada_em).toISOString() : null, recebida_em: nova.recebida_em });
          // ordem do índice único (uma vigente por item): desliga a antiga, exclui, liga a nova vigente
          const antiga = vivas.find((f) => f.vigente && f.id !== vigente);
          if (antiga) await db.query('update core.cliente_foto set vigente = false where id = $1', [antiga.id]);
          if (excluir.length > 0) await db.query('update core.cliente_foto set deleted_at = now(), vigente = false where id = any($1::uuid[])', [excluir]);
          await db.query('update core.cliente_foto set vigente = true where id = $1 and not vigente', [vigente]);
          await tx.registrarArquivo({
            id: p.arquivo_id,
            finalidade: 'pdv',
            entidade: 'cliente_foto',
            entidade_id: p.id,
            cliente_id: p.cliente_id,
            tipo: 'image/jpeg',
            perfis_leitura: (perfisDeLeitura(tipo) as readonly Perfil[] | null),
          });
          if (excluir.length > 0) {
            if (!tx.descartarArquivos) throw new Error('descartarArquivos ausente (T-0200)');
            await tx.descartarArquivos({ entidade: 'cliente_foto', entidade_ids: excluir });
          }
          return aceito(item.id);
        }),
      );
    } catch (e) {
      if (!(e instanceof ErroHttpModulo) || e.status >= 500) throw e;
      saida.push(rejeitado(item.id, e.codigo, e.message));
    }
  }
  return saida;
}
