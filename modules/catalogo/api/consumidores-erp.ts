/**
 * `integracao.catalogo_no.atualizado@1` -> `catalogo.catalogo_no` e o campo `catalogo_no_external_id` de
 * `integracao.produto.atualizado@1` -> `catalogo.produto_no` (árvore do catálogo, RF-CAT-04, T-0061).
 * `integracao.preco.atualizado@1` -> `catalogo.tabela_preco` / `tabela_preco_item` e `integracao.estoque.atualizado@1`
 * -> `catalogo.deposito` / `estoque_saldo` (T-0066; RN-INT-02, RN-INT-04). Upsert por `external_id`, idempotente
 * (reentrega não duplica); inativação do ERP = soft delete do item (nunca apaga de verdade). O produto do payload é achado
 * pelo `external_id` na consulta `core.cadastro_resumo@1` (ADR 0012, nunca `core.produto`); produto que ainda não chegou
 * lança `ReferenciaAusenteErp`: a transação do consumo desfaz e a outbox repete com espera crescente, sem gravar órfão.
 * Os payloads vêm do `contracts` do Integracao (`EVENTO_ERP_*_ATUALIZADO`, leitura tolerante; T-0024), sem cópia local.
 */
import { CONSULTA_CADASTRO_RESUMO, CONSULTA_FILIAIS } from '@macuxi/core/contracts';
import { definirConsumidor, eventoTolerante, type ClienteBanco, type ConsumidorEvento, type ContextoConsumo } from '@macuxi/platform-sdk';
import { z } from 'zod';
import { EVENTO_REFERENCIA_MARCA_DESCONHECIDA } from '../contracts';
import { CatalogoNoPayload, ClientePayload, EVENTO_ERP_CLIENTE_ATUALIZADO, EstoquePayload, EVENTO_ERP_CATALOGO_NO_ATUALIZADO, EVENTO_ERP_ESTOQUE_ATUALIZADO, EVENTO_ERP_PRECO_ATUALIZADO, EVENTO_ERP_PRODUTO_ATUALIZADO, EVENTO_ERP_TABELA_ESCALONADA_ATUALIZADO, PrecoPayload, TabelaEscalonadaPayload } from '../../integracao/contracts';
import { codigoCompacto, codigoDesambiguadoNo, decidirColisaoEscalonada, parametrosDoTenant, planejarCadastroCatalogoDoErp, marcasDesconhecidasDaLinha, resolverReferenciasDoErp, planejarEscalonadaDoErp, planejarEstoqueDoErp, planejarNoDoErp, planejarPrecoDoErp, planejarProdutoNoDoErp, planejarVinculoTabelaDoErp, type EventoErpBase, type MarcaDoCadastro, type SegmentoArvoreCatalogo } from '../domain';
import { esquecerRetratoCatalogo } from './repositorio-postgres';

/** A-2C-05: invalida o retrato do catálogo em memória do tenant quando chegam mutações do ERP no mesmo processo (agora e após commit). */
function invalidarRetratoDoTenant(ctx: ContextoConsumo): void {
  const c = ctx as unknown as { tenantId?: string; envelope?: { tenant_id?: string }; aposConfirmar?: ContextoConsumo['aposConfirmar'] };
  const tenantId = c.tenantId ?? c.envelope?.tenant_id;
  if (!tenantId) return;
  esquecerRetratoCatalogo(tenantId);
  c.aposConfirmar?.(async () => {
    esquecerRetratoCatalogo(tenantId);
  });
}

export class ReferenciaAusenteErp extends Error {
  constructor(
    public readonly entidade: string,
    quantidade = 1,
  ) {
    super(`referencia_ausente: ${String(quantidade)} registro(s) de ${entidade} ainda não chegaram do ERP; a entrega será repetida (RN-INT-04)`);
    this.name = 'ReferenciaAusenteErp';
  }
}

/** Resolve produtos do ERP (external_id) para o id interno. Injetável nos testes; o padrão usa a consulta do Core. */
export type ResolverProdutos = (ctx: ContextoConsumo, externalIds: string[]) => Promise<Map<string, string>>;

export const resolverProdutosPelaConsulta: ResolverProdutos = async (ctx, externalIds) => {
  const saida = await ctx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], usuario_ids: [], produto_ids: [], produto_external_ids: externalIds });
  const mapa = new Map<string, string>();
  for (const p of saida.produtos) if (p.external_id) mapa.set(p.external_id, p.id);
  return mapa;
};

/**
 * Filial do ERP (`filial_external_id`) para o id interno, por `core.filiais@1` (T-0149, RN-CORE-39). Ausente ou nulo = a filial padrão;
 * chave desconhecida = `referencia_ausente` (a outbox repete até a entidade `filial` chegar, RN-INT-04). Injetável nos testes.
 */
export type ResolverFilial = (ctx: ContextoConsumo, externalId: string | null) => Promise<string>;

export const resolverFilialPelaConsulta: ResolverFilial = async (ctx, externalId) => {
  const saida = await ctx.consultar(CONSULTA_FILIAIS, { cliente_ids: [], external_ids: externalId ? [externalId] : [], escopo: 'tenant' });
  if (!externalId) return saida.padrao_id;
  const id = saida.por_external_id.find((f) => f.external_id === externalId)?.filial_id;
  if (!id) throw new ReferenciaAusenteErp('filial');
  return id;
};

/** Unidade base (sigla) do produto do ERP, pela consulta do Core; nula se o produto não chegou. Injetável nos testes. */
export type ResolverUnidadeBase = (ctx: ContextoConsumo, externalId: string) => Promise<string | null>;

export const resolverUnidadeBasePelaConsulta: ResolverUnidadeBase = async (ctx, externalId) => {
  try {
    const saida = await ctx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], usuario_ids: [], produto_ids: [], produto_external_ids: [externalId] });
    return saida?.produtos?.find((p) => p.external_id === externalId)?.unidade ?? null;
  } catch {
    return null;
  }
};

/**
 * Campos do produto do ERP que o Catálogo lê além do nó (T-0084 C1/C2, T-0085 K11). Leitura tolerante e local: o contrato do
 * Hub (`ProdutoPayload`) ganha os campos no lote do modulo-integracao; aqui só se confere a forma do que interessa.
 */
const CadastroCatalogoErp = z
  .object({
    aplicacao: z.string().nullish().transform((v) => (v === null ? null : v)),
    oferece_junto: z.array(z.string()).nullish(),
    etiquetas: z.array(z.string()).nullish(),
    /** Doc 06: marca pelo `external_id` ou pelo nome da marca cadastrada em Marcas concorrentes (RN-CAT-09). */
    referencias: z.array(z.object({ marca_external_id: z.string().nullish(), marca_nome: z.string().nullish(), codigo: z.string() }).passthrough()).nullish(),
    /** T-0245 (0131): substitutos diretos do produto em caso de ruptura (`catalogo.produto_similar`). */
    similares: z
      .array(
        z.union([
          z.string().min(1),
          z.object({ similar_external_id: z.string().min(1), ordem: z.number().int().min(0).optional(), motivo: z.string().max(120).nullish() }).passthrough(),
        ]),
      )
      .nullish(),
  })
  .passthrough();

export const EventoIntegracaoPrecoAtualizado = eventoTolerante(EVENTO_ERP_PRECO_ATUALIZADO);
export const EventoIntegracaoTabelaEscalonadaAtualizado = eventoTolerante(EVENTO_ERP_TABELA_ESCALONADA_ATUALIZADO);
export const EventoIntegracaoEstoqueAtualizado = eventoTolerante(EVENTO_ERP_ESTOQUE_ATUALIZADO);
export const EventoIntegracaoCatalogoNoAtualizado = eventoTolerante(EVENTO_ERP_CATALOGO_NO_ATUALIZADO);
/** Do produto do ERP o Catálogo lê só o nó da árvore; o cadastro do produto é do Core (que consome o mesmo evento). */
export const EventoIntegracaoProdutoAtualizado = eventoTolerante(EVENTO_ERP_PRODUTO_ATUALIZADO);

/**
 * O `registro` do evento do dono pode vir tipado como união das 12 entidades: `safeParse` do schema da entidade devolve o
 * registro certo (inválido vira `undefined` = "ignorar", como registro ausente).
 */
function comRegistro<S extends z.ZodTypeAny>(p: { external_id: string; acao: 'criado' | 'atualizado' | 'inativado'; registro?: unknown }, schema: S): EventoErpBase<z.output<S>> {
  const r = p.registro === undefined ? undefined : schema.safeParse(p.registro);
  return { external_id: p.external_id, acao: p.acao, registro: r?.success ? (r.data as z.output<S>) : undefined };
}

async function produtoId(ctx: ContextoConsumo, resolver: ResolverProdutos, externalId: string): Promise<string> {
  const id = (await resolver(ctx, [externalId])).get(externalId);
  if (!id) throw new ReferenciaAusenteErp('produto');
  return id;
}

async function tabelaId(db: ClienteBanco, externalId: string, nome: string): Promise<string> {
  const achada = (await db.query<{ id: string }>('select id from catalogo.tabela_preco where external_id = $1 and deleted_at is null', [externalId])).rows[0];
  if (achada) {
    await db.query('update catalogo.tabela_preco set nome = $2, ativo = true where id = $1', [achada.id, nome]);
    return achada.id;
  }
  // Tabela cadastrada antes do ERP com o mesmo código: adota o external_id (o código é único por tenant).
  const mesmoCodigo = (await db.query<{ id: string }>('select id from catalogo.tabela_preco where codigo = $1 and deleted_at is null', [externalId])).rows[0];
  if (mesmoCodigo) {
    await db.query('update catalogo.tabela_preco set external_id = $2, nome = $3, ativo = true where id = $1', [mesmoCodigo.id, externalId, nome]);
    return mesmoCodigo.id;
  }
  const nova = await db.query<{ id: string }>(
    'insert into catalogo.tabela_preco (tenant_id, codigo, nome, external_id) values (plataforma.tenant_atual(), $1, $2, $1) returning id',
    [externalId, nome],
  );
  return nova.rows[0]!.id;
}

export function criarConsumidorPrecoDoErp(resolver: ResolverProdutos = resolverProdutosPelaConsulta, unidadeBase: ResolverUnidadeBase = resolverUnidadeBasePelaConsulta, resolverFilial: ResolverFilial = resolverFilialPelaConsulta): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoPrecoAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      const plano = planejarPrecoDoErp(comRegistro(p, PrecoPayload));
      if (plano.tipo === 'ignorar') return;
      if (plano.tipo === 'inativar') {
        await ctx.db.query('update catalogo.tabela_preco_item set deleted_at = now() where external_id = $1 and deleted_at is null', [plano.external_id]);
        invalidarRetratoDoTenant(ctx);
        return;
      }
      const l = plano.linha;
      const produto = await produtoId(ctx, resolver, l.produto_external_id);
      // RN-CAT-20 / RN-VEN-15 (Frente B): preço obrigatório por Produto + Unidade (base e Caixa Master convivem na mesma tabela).
      const unidadeResolvida = (l.unidade?.trim() || (await unidadeBase(ctx, l.produto_external_id)) || 'UN').toUpperCase();
      const tabela = await tabelaId(ctx.db, l.tabela_external_id, l.tabela_nome);
      const filial = await resolverFilial(ctx, l.filial_external_id);
      // RN-CORE-39 (T-0149): o item que muda de filial pelo mesmo external_id vira tombstone NA FILIAL ANTIGA (o pull filtra por filial, então
      // só a linha apagada que ainda tem a filial velha chega ao aparelho dela) e nasce uma linha nova na filial nova.
      await ctx.db.query('update catalogo.tabela_preco_item set deleted_at = now() where external_id = $1 and deleted_at is null and filial_id is distinct from $2::uuid', [l.external_id, filial]);
      // Fim da vigência do ERP é inclusivo (data civil); no Catálogo o fim é exclusivo: dia seguinte à meia-noite UTC.
      await ctx.db.query(
        `insert into catalogo.tabela_preco_item (tenant_id, tabela_preco_id, produto_id, unidade, preco_cents, vigencia_inicio, vigencia_fim, external_id, filial_id)
         values (plataforma.tenant_atual(), $1, $2, $3, $4, $5::date::timestamptz, case when $6::date is null then null else ($6::date + 1)::timestamptz end, $7, $8::uuid)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set tabela_preco_id = excluded.tabela_preco_id, produto_id = excluded.produto_id, unidade = excluded.unidade,
                       preco_cents = excluded.preco_cents, vigencia_inicio = excluded.vigencia_inicio,
                       vigencia_fim = excluded.vigencia_fim, filial_id = excluded.filial_id`,
        [tabela, produto, unidadeResolvida, l.preco_cents, l.vigencia_inicio, l.vigencia_fim, l.external_id, filial],
      );
      invalidarRetratoDoTenant(ctx);
    },
  });
}

interface SaldoCopiado {
  produto_id: string;
  quantidade: number;
  atualizado_erp_em: string | null;
  external_id: string | null;
  previsao_chegada_em: string | null;
  oc_numero: string | null;
  oc_quantidade_escala4: number | null;
}

/**
 * RN-CORE-39 (T-0149): depósito que troca de filial. O pull de estoque filtra pela filial do depósito, então a mesma linha não chega
 * como tombstone ao aparelho da filial antiga. Aqui o depósito e os saldos vivos dele são apagados (a linha apagada ainda tem a filial
 * velha e vai para o aparelho dela) e devolvidos para o consumidor recriá-los no depósito novo, na filial nova. Sem troca: não faz nada.
 */
async function moverDepositoDeFilial(db: ClienteBanco, depositoExternalId: string, filialNova: string): Promise<SaldoCopiado[]> {
  const atual = (await db.query<{ id: string; filial_id: string }>('select id, filial_id from catalogo.deposito where external_id = $1 and deleted_at is null', [depositoExternalId])).rows[0];
  if (!atual || atual.filial_id === filialNova) return [];
  const saldos = (
    await db.query<{ produto_id: string; quantidade: string; atualizado_erp_em: string | null; external_id: string | null; previsao_chegada_em: string | null; oc_numero: string | null; oc_quantidade_escala4: string | null }>(
      `select produto_id, quantidade::text as quantidade, atualizado_erp_em::text as atualizado_erp_em, external_id,
              to_char(previsao_chegada_em, 'YYYY-MM-DD') as previsao_chegada_em, oc_numero, oc_quantidade_escala4::text as oc_quantidade_escala4
         from catalogo.estoque_saldo where deposito_id = $1 and deleted_at is null`,
      [atual.id],
    )
  ).rows;
  await db.query('update catalogo.estoque_saldo set deleted_at = now() where deposito_id = $1 and deleted_at is null', [atual.id]);
  await db.query('update catalogo.deposito set deleted_at = now() where id = $1', [atual.id]);
  return saldos.map((x) => ({
    produto_id: x.produto_id,
    quantidade: Number(x.quantidade),
    atualizado_erp_em: x.atualizado_erp_em,
    external_id: x.external_id,
    previsao_chegada_em: x.previsao_chegada_em,
    oc_numero: x.oc_numero,
    oc_quantidade_escala4: x.oc_quantidade_escala4 !== null ? Number(x.oc_quantidade_escala4) : null,
  }));
}

export function criarConsumidorEstoqueDoErp(resolver: ResolverProdutos = resolverProdutosPelaConsulta, resolverFilial: ResolverFilial = resolverFilialPelaConsulta): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoEstoqueAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      const plano = planejarEstoqueDoErp(comRegistro(p, EstoquePayload));
      if (plano.tipo === 'ignorar') return;
      if (plano.tipo === 'inativar') {
        await ctx.db.query('update catalogo.estoque_saldo set deleted_at = now() where external_id = $1 and deleted_at is null', [plano.external_id]);
        return;
      }
      const l = plano.linha;
      const produto = await produtoId(ctx, resolver, l.produto_external_id);
      // RN-CORE-39: filial do depósito. Ausente no evento: depósito novo nasce na padrão e o conhecido não muda; informada (ou nula = padrão): vale
      const filial = await resolverFilial(ctx, l.filial_external_id ?? null);
      const copiados = l.filial_external_id !== undefined ? await moverDepositoDeFilial(ctx.db, l.deposito_external_id, filial) : [];
      const dep = await ctx.db.query<{ id: string }>(
        `insert into catalogo.deposito (tenant_id, codigo, nome, external_id, filial_id) values (plataforma.tenant_atual(), $1, $2, $1, $3::uuid)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set nome = excluded.nome, ativo = true,
                       filial_id = case when $4::boolean then excluded.filial_id else catalogo.deposito.filial_id end returning id`,
        [l.deposito_external_id, l.deposito_nome, filial, l.filial_external_id !== undefined],
      );
      for (const c of copiados) {
        await ctx.db.query(
          `insert into catalogo.estoque_saldo (tenant_id, deposito_id, produto_id, quantidade, atualizado_erp_em, external_id, previsao_chegada_em, oc_numero, oc_quantidade_escala4)
           values (plataforma.tenant_atual(), $1, $2, $3, $4::timestamptz, $5, $6::date, $7, $8::bigint)`,
          [dep.rows[0]!.id, c.produto_id, c.quantidade, c.atualizado_erp_em, c.external_id, c.previsao_chegada_em, c.oc_numero, c.oc_quantidade_escala4],
        );
      }
      // RN-INT-02/RN-INT-04: o par vivo (depósito, produto) é único (estoque_saldo_uk). Mais novo vence (atualizado_erp_em x ocorrido_em): evento mais velho que o saldo do par ou que a própria linha não muda nada;
      // senão, sem linha do evento o saldo do par é adotado; com ela (movida para o par), o do par é apagado.
      const vivos = (
        await ctx.db.query<{ id: string; external_id: string | null; velho: boolean }>(
          `select id, external_id, coalesce(atualizado_erp_em > $4::timestamptz, false) as velho from catalogo.estoque_saldo
           where deleted_at is null and ((deposito_id = $1 and produto_id = $2 and external_id is distinct from $3) or external_id = $3)`,
          [dep.rows[0]!.id, produto, l.external_id, p.ocorrido_em],
        )
      ).rows;
      if (vivos.some((v) => v.velho)) {
        ctx.log.warn({ external_id: l.external_id }, 'estoque do ERP mais velho que o saldo vivo; ignorado');
        return;
      }
      const doPar = vivos.find((v) => v.external_id !== l.external_id);
      if (doPar) {
        if (vivos.some((v) => v.external_id === l.external_id)) await ctx.db.query('update catalogo.estoque_saldo set deleted_at = now() where id = $1', [doPar.id]);
        else await ctx.db.query('update catalogo.estoque_saldo set external_id = $2 where id = $1', [doPar.id, l.external_id]);
      }
      const temPrev = l.previsao_chegada_em !== undefined;
      const temOcNum = l.oc_numero !== undefined;
      const temOcQtd = l.oc_quantidade_escala4 !== undefined;
      // o where do on conflict repete a guarda para a corrida entre entregas
      await ctx.db.query(
        `insert into catalogo.estoque_saldo (tenant_id, deposito_id, produto_id, quantidade, atualizado_erp_em, external_id, previsao_chegada_em, oc_numero, oc_quantidade_escala4)
         values (plataforma.tenant_atual(), $1, $2, $3, $4::timestamptz, $5, $6::date, $7, $8::bigint)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set deposito_id = excluded.deposito_id, produto_id = excluded.produto_id, quantidade = excluded.quantidade, atualizado_erp_em = excluded.atualizado_erp_em,
                       previsao_chegada_em = case when $9::boolean then excluded.previsao_chegada_em else catalogo.estoque_saldo.previsao_chegada_em end,
                       oc_numero = case when $10::boolean then excluded.oc_numero else catalogo.estoque_saldo.oc_numero end,
                       oc_quantidade_escala4 = case when $11::boolean then excluded.oc_quantidade_escala4 else catalogo.estoque_saldo.oc_quantidade_escala4 end
         where catalogo.estoque_saldo.atualizado_erp_em is null or catalogo.estoque_saldo.atualizado_erp_em <= excluded.atualizado_erp_em`,
        [dep.rows[0]!.id, produto, l.saldo, p.ocorrido_em, l.external_id, l.previsao_chegada_em ?? null, l.oc_numero ?? null, l.oc_quantidade_escala4 ?? null, temPrev, temOcNum, temOcQtd],
      );
    },
  });
}

async function noId(db: ClienteBanco, externalId: string): Promise<string> {
  const r = (await db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [externalId])).rows[0];
  if (!r) throw new ReferenciaAusenteErp('catalogo_no');
  return r.id;
}

/** RF-CAT-04 / RN-CAT-18 / FDV-01: nó da árvore. O pai tem de existir (senão repete na outbox, RN-INT-04); nó manual (sem external_id) é adotado pelo par pai + código quando este external_id ainda não existe; se outro external_id vivo já ocupa o mesmo par pai + código, o código é desambiguado deterministicamente sem sobrescrever o nó existente. */
export function criarConsumidorCatalogoNoDoErp(): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoCatalogoNoAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      const plano = planejarNoDoErp(comRegistro(p, CatalogoNoPayload));
      if (plano.tipo === 'ignorar') return;
      if (plano.tipo === 'inativar') {
        await ctx.db.query('update catalogo.catalogo_no set deleted_at = now() where external_id = $1 and deleted_at is null', [plano.external_id]);
        return;
      }
      const l = plano.linha;
      const pai = l.pai_external_id === null ? null : await noId(ctx.db, l.pai_external_id);
      const proprio = (
        await ctx.db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [l.external_id])
      ).rows[0];
      const mesmoCodigo = (
        await ctx.db.query<{ id: string; external_id: string | null }>(
          'select id, external_id from catalogo.catalogo_no where pai_id is not distinct from $1::uuid and codigo = $2 and deleted_at is null',
          [pai, l.codigo],
        )
      ).rows[0];
      let codigoEfetivo = l.codigo;
      if (mesmoCodigo && mesmoCodigo.id !== proprio?.id) {
        if (mesmoCodigo.external_id === null && !proprio) {
          await ctx.db.query('update catalogo.catalogo_no set external_id = $2 where id = $1', [mesmoCodigo.id, l.external_id]);
        } else {
          codigoEfetivo = codigoDesambiguadoNo(l.codigo, l.external_id);
        }
      }
      await ctx.db.query(
        `insert into catalogo.catalogo_no (tenant_id, pai_id, nivel, codigo, nome, ordem, ativo, external_id)
         values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, true, $6)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set pai_id = excluded.pai_id, nivel = excluded.nivel, codigo = excluded.codigo, nome = excluded.nome, ordem = excluded.ordem, ativo = true`,
        [pai, l.nivel, codigoEfetivo, l.nome, l.ordem, l.external_id],
      );
    },
  });
}

/** RN-CAT-09: referências cruzadas do ERP (substituem o conjunto atual; ordem 1..3). `marca_nome` é o retrato do nome da marca do cadastro do Catálogo (0034). */
async function aplicarReferenciasDoErp(ctx: ContextoConsumo, produto: string, externalId: string, entrada: NonNullable<z.infer<typeof CadastroCatalogoErp>['referencias']>, origem: { lote_id: string | undefined; sku: string | null }): Promise<void> {
  const marcas = entrada.length > 0 ? (await ctx.db.query<MarcaDoCadastro>(`select id, nome, ativo, external_id from catalogo.marca_concorrente where deleted_at is null`)).rows : [];
  const r = resolverReferenciasDoErp(entrada.map((x) => ({ marca_external_id: x.marca_external_id, marca_nome: x.marca_nome, codigo: x.codigo })), marcas);
  if (r.descartadas.length > 0) ctx.log.warn({ external_id: externalId, descartadas: r.descartadas.map((d) => d.motivo) }, 'referências do produto do ERP descartadas (marca desconhecida ou inativa, código inválido, repetida ou acima de 3)');
  // T-0103: um aviso por (lote, produto) para o monitor do Hub; sem lote no evento não há a quem avisar
  const desconhecidas = marcasDesconhecidasDaLinha(entrada.map((x) => ({ marca_external_id: x.marca_external_id, marca_nome: x.marca_nome, codigo: x.codigo })), r.descartadas);
  if (desconhecidas && origem.lote_id) {
    await ctx.publicar(
      EVENTO_REFERENCIA_MARCA_DESCONHECIDA,
      { produto_external_id: externalId, produto_codigo: origem.sku, ...desconhecidas, lote_id: origem.lote_id, entidade: 'produto', ocorrido_em: ctx.agora().toISOString() },
      produto,
    );
  }
  await ctx.db.query(`update catalogo.produto_referencia set deleted_at = now() where produto_id = $1::uuid and deleted_at is null`, [produto]);
  let ordem = 1;
  for (const ref of r.referencias) {
    await ctx.db.query(
      `insert into catalogo.produto_referencia (tenant_id, produto_id, marca_id, codigo, codigo_compacto, ordem, marca_nome)
       values (plataforma.tenant_atual(), $1::uuid, $2::uuid, $3, $4, $5::int, $6)`,
      [produto, ref.marca_id, ref.codigo, codigoCompacto(ref.codigo), ordem++, ref.marca_nome.trim().slice(0, 120) || null],
    );
  }
}

/**
 * RN-CAT-11 / RN-CAT-09: aplicação, etiquetas e "oferece junto" do produto do ERP (upsert idempotente em `produto_conteudo` e
 * `produto_relacao` 'complementar'). Produto de "oferece junto" que ainda não chegou lança `ReferenciaAusenteErp` (a outbox
 * repete). Referências cruzadas: a marca é resolvida pelo cadastro de marcas do Catálogo (doc 06, RN-CAT-13); marca desconhecida ou inativa
 * descarta a referência, com aviso no log.
 */
async function aplicarCadastroCatalogoDoErp(p: { external_id: string; acao: 'criado' | 'atualizado' | 'inativado'; registro?: unknown; lote_id?: string }, ctx: ContextoConsumo, resolver: ResolverProdutos): Promise<void> {
  const lido = p.registro === undefined ? undefined : CadastroCatalogoErp.safeParse(p.registro);
  if (!lido?.success) return;
  const plano = planejarCadastroCatalogoDoErp({ external_id: p.external_id, acao: p.acao, registro: lido.data }, { aplicacaoMax: parametrosDoTenant(ctx.parametros()).aplicacao_max_cadastro });
  const referenciasDoErp = p.acao === 'inativado' ? undefined : lido.data.referencias;
  const similaresDoErp = p.acao === 'inativado' ? undefined : lido.data.similares;
  if (plano.aplicacao === undefined && plano.etiquetas === undefined && plano.ofereceJunto === undefined && referenciasDoErp === undefined && similaresDoErp === undefined) return;
  const produto = await produtoId(ctx, resolver, p.external_id);
  if (referenciasDoErp !== undefined) await aplicarReferenciasDoErp(ctx, produto, p.external_id, referenciasDoErp ?? [], { lote_id: p.lote_id, sku: typeof (p.registro as { sku?: unknown } | undefined)?.sku === 'string' ? ((p.registro as { sku: string }).sku).slice(0, 60) : null });
  if (plano.aplicacao !== undefined || plano.etiquetas !== undefined) {
    await ctx.db.query(
      `insert into catalogo.produto_conteudo (tenant_id, produto_id, aplicacoes, etiquetas)
       values (plataforma.tenant_atual(), $1::uuid, $2, coalesce($3::text[], '{}'::text[]))
       on conflict (tenant_id, produto_id) where deleted_at is null
       do update set aplicacoes = case when $4::boolean then excluded.aplicacoes else catalogo.produto_conteudo.aplicacoes end,
                     etiquetas = case when $5::boolean then excluded.etiquetas else catalogo.produto_conteudo.etiquetas end`,
      [produto, plano.aplicacao ?? null, plano.etiquetas ?? null, plano.aplicacao !== undefined, plano.etiquetas !== undefined],
    );
  }
  if (plano.ofereceJunto !== undefined) {
    const mapa = plano.ofereceJunto.length > 0 ? await resolver(ctx, plano.ofereceJunto) : new Map<string, string>();
    const faltam = plano.ofereceJunto.filter((x) => !mapa.has(x));
    if (faltam.length > 0) throw new ReferenciaAusenteErp('produto', faltam.length);
    const ids = plano.ofereceJunto.map((x) => mapa.get(x)!);
    await ctx.db.query(`update catalogo.produto_relacao set deleted_at = now() where produto_id = $1::uuid and tipo = 'complementar' and deleted_at is null and relacionado_id <> all($2::uuid[])`, [produto, ids]);
    let ordem = 0;
    for (const outro of ids) {
      await ctx.db.query(
        `insert into catalogo.produto_relacao (tenant_id, produto_id, relacionado_id, tipo, ordem, ativo)
         values (plataforma.tenant_atual(), $1::uuid, $2::uuid, 'complementar', $3::int, true)
         on conflict (tenant_id, produto_id, relacionado_id, tipo) where deleted_at is null do update set ordem = excluded.ordem, ativo = true`,
        [produto, outro, ordem++],
      );
    }
  }
  if (similaresDoErp !== undefined) {
    const listaBruta = (similaresDoErp ?? []).map((item, idx) =>
      typeof item === 'string'
        ? { ext: item.trim(), ordem: idx + 1, motivo: null as string | null }
        : { ext: item.similar_external_id.trim(), ordem: item.ordem ?? idx + 1, motivo: item.motivo?.trim().slice(0, 120) || null },
    ).filter((x) => x.ext.length > 0 && x.ext !== p.external_id);
    const extUnicos = [...new Set(listaBruta.map((x) => x.ext))];
    const mapa = extUnicos.length > 0 ? await resolver(ctx, extUnicos) : new Map<string, string>();
    const faltam = extUnicos.filter((x) => !mapa.has(x));
    if (faltam.length > 0) throw new ReferenciaAusenteErp('produto', faltam.length);
    const vistos = new Set<string>();
    const normalizados: Array<{ similarId: string; ordem: number; motivo: string | null }> = [];
    for (const x of listaBruta) {
      const similarId = mapa.get(x.ext)!;
      if (similarId === produto || vistos.has(similarId)) continue;
      vistos.add(similarId);
      normalizados.push({ similarId, ordem: x.ordem, motivo: x.motivo });
    }
    const idsManter = normalizados.map((x) => x.similarId);
    await ctx.db.query(
      `update catalogo.produto_similar set deleted_at = now() where produto_id = $1::uuid and deleted_at is null and similar_produto_id <> all($2::uuid[])`,
      [produto, idsManter],
    );
    for (const sim of normalizados) {
      await ctx.db.query(
        `insert into catalogo.produto_similar (tenant_id, produto_id, similar_produto_id, ordem, motivo, ativo)
         values (plataforma.tenant_atual(), $1::uuid, $2::uuid, $3::int, $4, true)
         on conflict (tenant_id, produto_id, similar_produto_id) where deleted_at is null
         do update set ordem = excluded.ordem, motivo = excluded.motivo, ativo = true`,
        [produto, sim.similarId, sim.ordem, sim.motivo],
      );
    }
  }
}

/**
 * Campos do produto do ERP usados para o vínculo na árvore do catálogo (RF-CAT-04): leitura tolerante de `arvore_catalogo`
 * (prioridade 1) e do legado `catalogo_no_external_id` (prioridade 2, Conector on-premise e Modo 3).
 */
const ProdutoNoErp = z
  .object({
    ativo: z.boolean().optional(),
    catalogo_no_external_id: z.string().nullish(),
    arvore_catalogo: z.array(z.string()).nullish(),
  })
  .passthrough();

/**
 * RF-CAT-04 / RN-CAT-18: upsert determinístico e idempotente de um nível de `arvore_catalogo` pelo índice
 * `catalogo_no_pai_codigo_uk` (0092). Reativa nó soft-deleted no mesmo `(pai_id, codigo)` preservando o UUID, adota
 * `external_id` quando o nó era manual e preserva `external_id` legado quando já existia.
 */
async function garantirNoSegmento(db: ClienteBanco, paiId: string | null, seg: SegmentoArvoreCatalogo): Promise<string> {
  const vivo = (
    await db.query<{ id: string; external_id: string | null }>(
      `select id, external_id
         from catalogo.catalogo_no
        where pai_id is not distinct from $1::uuid
          and codigo = $2
          and deleted_at is null`,
      [paiId, seg.codigo],
    )
  ).rows[0];
  if (vivo) {
    if (vivo.external_id !== null && vivo.external_id !== seg.external_id) {
      return vivo.id;
    }
    const adotarExt =
      vivo.external_id === null
      && (await db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [seg.external_id])).rows.length === 0;
    await db.query(
      `update catalogo.catalogo_no
          set nome = $2,
              ativo = true,
              external_id = case when $3::boolean then $4 else external_id end
        where id = $1::uuid`,
      [vivo.id, seg.nome, adotarExt, seg.external_id],
    );
    return vivo.id;
  }

  const morto = (
    await db.query<{ id: string; external_id: string | null }>(
      `select id, external_id
         from catalogo.catalogo_no
        where pai_id is not distinct from $1::uuid
          and codigo = $2
          and deleted_at is not null
        order by updated_at desc
        limit 1`,
      [paiId, seg.codigo],
    )
  ).rows[0];
  if (morto) {
    let extFinal: string | null = morto.external_id ?? seg.external_id;
    if (extFinal !== null) {
      const emUso = (await db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [extFinal])).rows.length > 0;
      if (emUso) {
        const segEmUso =
          extFinal === seg.external_id
            ? true
            : (await db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [seg.external_id])).rows.length > 0;
        extFinal = segEmUso ? null : seg.external_id;
      }
    }
    const reativado = await db.query<{ id: string }>(
      `update catalogo.catalogo_no
          set deleted_at = null,
              ativo = true,
              nivel = $2::smallint,
              nome = $3,
              external_id = $4
        where id = $1::uuid
        returning id`,
      [morto.id, seg.nivel, seg.nome, extFinal],
    );
    return reativado.rows[0]!.id;
  }

  const extEmUso = (await db.query<{ id: string }>('select id from catalogo.catalogo_no where external_id = $1 and deleted_at is null', [seg.external_id])).rows.length > 0;
  const inserido = await db.query<{ id: string }>(
    `insert into catalogo.catalogo_no (tenant_id, pai_id, nivel, codigo, nome, ordem, ativo, external_id)
     values (plataforma.tenant_atual(), $1::uuid, $2::smallint, $3, $4, 0, true, $5)
     on conflict (tenant_id, coalesce(pai_id, '00000000-0000-0000-0000-000000000000'::uuid), codigo) where deleted_at is null
     do update set
       nome = case when catalogo.catalogo_no.external_id is null or catalogo.catalogo_no.external_id = excluded.external_id then excluded.nome else catalogo.catalogo_no.nome end,
       ativo = true,
       external_id = coalesce(catalogo.catalogo_no.external_id, excluded.external_id)
     returning id`,
    [paiId, seg.nivel, seg.codigo, seg.nome, extEmUso ? null : seg.external_id],
  );
  return inserido.rows[0]!.id;
}

async function garantirArvore(db: ClienteBanco, segmentos: readonly SegmentoArvoreCatalogo[]): Promise<string> {
  let paiId: string | null = null;
  for (const seg of segmentos) paiId = await garantirNoSegmento(db, paiId, seg);
  return paiId!;
}

/**
 * RF-CAT-04: limpeza automática de nós órfãos criados por `arvore_catalogo` (`external_id like 'ARV:%'`), subindo da folha
 * antiga até a raiz. Faz soft delete (`deleted_at = now(), ativo = false`) apenas se o nó não tiver nenhum `produto_no`
 * vivo nem filho vivo, parando no primeiro ancestral em uso ou nó legado/manual.
 */
async function limparNosOrfaos(db: ClienteBanco, noInicialId: string): Promise<void> {
  let atualId: string | null = noInicialId;
  const visitados = new Set<string>();
  while (atualId && !visitados.has(atualId)) {
    visitados.add(atualId);
    const removida: { pai_id: string | null } | undefined = (
      await db.query<{ pai_id: string | null }>(
        `update catalogo.catalogo_no n
            set deleted_at = now(), ativo = false
          where n.id = $1::uuid
            and n.deleted_at is null
            and n.external_id like 'ARV:%'
            and not exists (
              select 1 from catalogo.produto_no pn
               where pn.no_id = n.id and pn.deleted_at is null
            )
            and not exists (
              select 1 from catalogo.catalogo_no f
               where f.pai_id = n.id and f.deleted_at is null
            )
         returning n.pai_id`,
        [atualId],
      )
    ).rows[0];
    if (!removida) break;
    atualId = removida.pai_id;
  }
}

/**
 * RF-CAT-04: produto -> nó da árvore. Prioridade 1: `arvore_catalogo` (cria/reativa hierarquia por pai+código e vincula na
 * folha); prioridade 2: `catalogo_no_external_id` (retrocompatibilidade Conector on-premise e Modo 3). Um vínculo vivo por
 * produto; ao trocar de nó ou desvincular, limpa nós órfãos subindo da folha antiga até a raiz.
 */
export function criarConsumidorProdutoNoDoErp(resolver: ResolverProdutos = resolverProdutosPelaConsulta): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoProdutoAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      await aplicarCadastroCatalogoDoErp(p, ctx, resolver);
      const plano = planejarProdutoNoDoErp(comRegistro(p, ProdutoNoErp));
      if (plano.tipo === 'ignorar') {
        // A-2C-05: mesmo sem vínculo de árvore, `integracao.produto.atualizado@1` pode ter inativado ou alterado o produto no Core
        invalidarRetratoDoTenant(ctx);
        return;
      }
      if (plano.tipo === 'desvincular') {
        const removidos = (
          await ctx.db.query<{ no_id: string }>(
            'update catalogo.produto_no set deleted_at = now() where external_id = $1 and deleted_at is null returning no_id',
            [plano.produto_external_id],
          )
        ).rows;
        for (const row of removidos) await limparNosOrfaos(ctx.db, row.no_id);
        invalidarRetratoDoTenant(ctx);
        return;
      }
      const noAnterior = (
        await ctx.db.query<{ no_id: string }>(
          'select no_id from catalogo.produto_no where external_id = $1 and deleted_at is null',
          [plano.external_id],
        )
      ).rows[0]?.no_id ?? null;
      const produto = await produtoId(ctx, resolver, plano.produto_external_id);
      const no = plano.tipo === 'vincular_arvore'
        ? await garantirArvore(ctx.db, plano.segmentos)
        : await noId(ctx.db, plano.no_external_id);
      await ctx.db.query(
        `insert into catalogo.produto_no (tenant_id, produto_id, no_id, external_id)
         values (plataforma.tenant_atual(), $1, $2, $3)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set produto_id = excluded.produto_id, no_id = excluded.no_id`,
        [produto, no, plano.external_id],
      );
      if (noAnterior && noAnterior !== no) await limparNosOrfaos(ctx.db, noAnterior);
      invalidarRetratoDoTenant(ctx);
    },
  });
}

/**
 * RN-VEN-23: `integracao.tabela_escalonada.atualizado@1` -> `catalogo.tabela_escalonada`. Upsert por `external_id`; faixa já cadastrada
 * à mão no BKO com a mesma chave (produto, medida, mínimo, tabela, início) é adotada (grava o external_id) em vez de bater no
 * índice único e deixar o evento em loop. Produto ou tabela que ainda não chegaram = `referencia_ausente` (repete, RN-INT-04).
 * Inativação do ERP = soft delete (a faixa sai das consultas, nunca se apaga de verdade).
 */
export function criarConsumidorTabelaEscalonadaDoErp(resolver: ResolverProdutos = resolverProdutosPelaConsulta, resolverFilial: ResolverFilial = resolverFilialPelaConsulta): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoTabelaEscalonadaAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      const plano = planejarEscalonadaDoErp(comRegistro(p, TabelaEscalonadaPayload));
      if (plano.tipo === 'ignorar') return;
      if (plano.tipo === 'inativar') {
        await ctx.db.query('update catalogo.tabela_escalonada set deleted_at = now() where external_id = $1 and deleted_at is null', [plano.external_id]);
        return;
      }
      const l = plano.linha;
      const produto = await produtoId(ctx, resolver, l.produto_external_id);
      let tabela: string | null = null;
      if (l.tabela_external_id) {
        tabela = (await ctx.db.query<{ id: string }>('select id from catalogo.tabela_preco where external_id = $1 and deleted_at is null', [l.tabela_external_id])).rows[0]?.id ?? null;
        if (!tabela) throw new ReferenciaAusenteErp('tabela_preco');
      }
      // RN-CORE-39: sem filial = a faixa vale para todas (filial_id nulo); com filial, precisa existir (senão repete na outbox)
      const filial = l.filial_external_id ? await resolverFilial(ctx, l.filial_external_id) : null;
      const chave = [produto, l.medida, l.quantidade_minima, tabela, l.vigencia_inicio, filial];
      await ctx.db.query(
        `update catalogo.tabela_escalonada set external_id = $7
          where external_id is null and deleted_at is null and produto_id = $1::uuid and medida is not distinct from $2::text
            and quantidade_minima = $3::int and tabela_preco_id is not distinct from $4::uuid and vigencia_inicio = $5::date
            and filial_id is not distinct from $6::uuid
            and not exists (select 1 from catalogo.tabela_escalonada o where o.external_id = $7 and o.deleted_at is null)`,
        [...chave, l.external_id],
      );
      // colisão com OUTRA linha viva na mesma chave (outro external_id do ERP, ou manual que a adoção não pôde assumir): a do ERP vale,
      // a outra sai por soft delete e o aviso vai ao log. Sem isso o 23505 repetiria na outbox sem fim.
      const outras = await ctx.db.query<{ id: string; external_id: string | null }>(
        `select id, external_id from catalogo.tabela_escalonada
          where deleted_at is null and external_id is distinct from $7 and produto_id = $1::uuid and medida is not distinct from $2::text
            and quantidade_minima = $3::int and tabela_preco_id is not distinct from $4::uuid and vigencia_inicio = $5::date
            and filial_id is not distinct from $6::uuid`,
        [...chave, l.external_id],
      );
      for (const o of outras.rows) {
        if (decidirColisaoEscalonada(o.external_id, l.external_id, true) === 'nenhuma') continue;
        await ctx.db.query('update catalogo.tabela_escalonada set deleted_at = now() where id = $1::uuid', [o.id]);
        ctx.log.warn({ external_id: l.external_id, substituida: o.external_id ? 'erp' : 'manual' }, 'faixa escalonada do ERP colidiu com outra faixa viva na mesma chave: a do ERP vale e a anterior foi inativada');
      }
      await ctx.db.query(
        `insert into catalogo.tabela_escalonada (tenant_id, produto_id, medida, quantidade_minima, preco_unidade_cents, vigencia_inicio, vigencia_fim, tabela_preco_id, ativo, external_id, filial_id)
         values (plataforma.tenant_atual(), $1::uuid, $2, $3::int, $4::bigint, $5::date, $6::date, $7::uuid, true, $8, $9::uuid)
         on conflict (tenant_id, external_id) where external_id is not null and deleted_at is null
         do update set produto_id = excluded.produto_id, medida = excluded.medida, quantidade_minima = excluded.quantidade_minima,
                       preco_unidade_cents = excluded.preco_unidade_cents, vigencia_inicio = excluded.vigencia_inicio,
                       vigencia_fim = excluded.vigencia_fim, tabela_preco_id = excluded.tabela_preco_id, filial_id = excluded.filial_id, ativo = true`,
        [produto, l.medida, l.quantidade_minima, l.preco_unidade_cents, l.vigencia_inicio, l.vigencia_fim, tabela, l.external_id, filial],
      );
    },
  });
}

/** Resolve clientes do ERP (external_id) para o id interno. Injetável nos testes; o padrão usa `core.cadastro_resumo@1`. */
export type ResolverClientes = (ctx: ContextoConsumo, externalIds: string[]) => Promise<Map<string, string>>;

/**
 * Depende do campo aditivo `cliente_external_ids` na entrada de `core.cadastro_resumo@1` (pedido ao modulo-core, T-0120). Enquanto o
 * Core não o aceitar, a consulta recusa a entrada e o evento volta na outbox (nada é gravado errado).
 */
export const resolverClientesPelaConsulta: ResolverClientes = async (ctx, externalIds) => {
  const entrada = { cliente_ids: [], usuario_ids: [], produto_ids: [], produto_external_ids: [], endereco_ids: [], cliente_external_ids: externalIds };
  const saida = await ctx.consultar(CONSULTA_CADASTRO_RESUMO, entrada);
  const mapa = new Map<string, string>();
  for (const c of saida.clientes) if (c.external_id) mapa.set(c.external_id, c.id);
  return mapa;
};

export const EventoIntegracaoClienteAtualizado = eventoTolerante(EVENTO_ERP_CLIENTE_ATUALIZADO);

/**
 * RN-CAT-06 (T-0120): `tabela_preco_external_id` de `integracao.cliente.atualizado@1` -> `catalogo.cliente_tabela_preco` (uma viva por
 * cliente). Idempotente: atualiza a linha viva do cliente ou cria uma; `null` desvincula por soft delete. Cliente ou tabela que ainda
 * não chegaram = `referencia_ausente` (a outbox repete, RN-INT-04); desvincular cliente desconhecido não tem o que desfazer.
 */
export function criarConsumidorClienteTabelaDoErp(resolver: ResolverClientes = resolverClientesPelaConsulta): ConsumidorEvento {
  return definirConsumidor({
    evento: EventoIntegracaoClienteAtualizado,
    async executar(p, ctx: ContextoConsumo) {
      const plano = planejarVinculoTabelaDoErp(comRegistro(p, ClientePayload));
      if (plano.tipo === 'ignorar') return;
      const cliente = (await resolver(ctx, [plano.cliente_external_id])).get(plano.cliente_external_id);
      if (plano.tipo === 'desvincular') {
        if (cliente) await ctx.db.query('update catalogo.cliente_tabela_preco set deleted_at = now() where cliente_id = $1::uuid and deleted_at is null', [cliente]);
        return;
      }
      if (!cliente) throw new ReferenciaAusenteErp('cliente');
      const tabela = (await ctx.db.query<{ id: string }>('select id from catalogo.tabela_preco where external_id = $1 and deleted_at is null', [plano.tabela_external_id])).rows[0]?.id;
      if (!tabela) throw new ReferenciaAusenteErp('tabela_preco');
      const atualizada = await ctx.db.query<{ id: string }>(
        'update catalogo.cliente_tabela_preco set tabela_preco_id = $2::uuid, external_id = $3 where cliente_id = $1::uuid and deleted_at is null returning id',
        [cliente, tabela, plano.cliente_external_id],
      );
      if (atualizada.rows.length > 0) return;
      await ctx.db.query('insert into catalogo.cliente_tabela_preco (tenant_id, cliente_id, tabela_preco_id, external_id) values (plataforma.tenant_atual(), $1::uuid, $2::uuid, $3)', [cliente, tabela, plano.cliente_external_id]);
    },
  });
}

export const consumidoresDoErp: ConsumidorEvento[] = [
  criarConsumidorClienteTabelaDoErp(),
  criarConsumidorTabelaEscalonadaDoErp(),
  criarConsumidorPrecoDoErp(),
  criarConsumidorEstoqueDoErp(),
  criarConsumidorCatalogoNoDoErp(),
  criarConsumidorProdutoNoDoErp(),
];
