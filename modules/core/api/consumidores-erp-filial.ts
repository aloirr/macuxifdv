/**
 * `integracao.filial.atualizado@1` -> `core.filial` (T-0149; RN-CORE-39; RN-INT-02/04; CICLO-02/03). Upsert idempotente por `external_id`.
 * Sem `external_id` conhecido:
 * - filial sem `external_id` (ex.: padrão `0001`, cadastro manual no BKO ou pós-limpeza) é reconciliada deterministicamente por CÓDIGO ou CNPJ (mantendo `padrao`);
 * - filial existente já com outro `external_id` legado (ex.: `FIL-BV`) que coincida pelo mesmo CÓDIGO e pelo mesmo CNPJ normalizado válido (14 dígitos) é reconciliada deterministicamente adotando o novo `external_id` (mantendo o `id` UUID).
 * O ERP nunca define nem inativa a padrão: quem muda a padrão é o admin no BKO. Inativação do ERP = `ativo = false` (nunca apaga); o cliente de filial inativa cai na padrão (`filialEfetiva`).
 * Código ou CNPJ que já pertence a outra filial viva sob outro `external_id` sem coincidência de código + CNPJ válido NUNCA é descartado em silêncio:
 * lança `ErroConflitoFilialErp` para recusa formal e visibilidade na outbox/Monitor de Integração.
 * Cidade/UF ausentes não apagam o que o BKO preencheu.
 * T-0159: CNPJ, endereço e telefone vindos do ERP (campos opcionais do registro) são gravados quando válidos (`dadosFiscaisDoErp`); ausentes ou em
 * branco não apagam o que o BKO preencheu; CNPJ/CEP inválido é ignorado com aviso. A obrigatoriedade (rejeitar a carga sem CNPJ/endereço) é do Hub.
 */
import { definirConsumidor, eventoTolerante, type ConsumidorEvento, type ContextoConsumo } from '@macuxi/platform-sdk';
import { EVENTO_ERP_FILIAL_ATUALIZADO } from '../../integracao/contracts';
import { dadosFiscaisDoErp, decidirReconciliacaoFilialErp, type FilialExistenteErp, type MotivoConflitoFilialErp } from '../domain';
import type { FilialDadosFiscais } from '../contracts/filial';

export const EventoIntegracaoFilialAtualizado = eventoTolerante(EVENTO_ERP_FILIAL_ATUALIZADO);

/**
 * CICLO-02/03 (RN-CORE-39 / RN-INT-04): conflito de identidade de filial vinda do ERP (código ou CNPJ já pertence a outra
 * filial viva). O prefixo `Erro` garante classificação explícita (`core: ErroConflitoFilialErp`) na outbox e nos diagnósticos,
 * e a mensagem nunca expõe CNPJ nem dados pessoais.
 */
export class ErroConflitoFilialErp extends Error {
  readonly codigo = 'conflito_filial_erp';
  constructor(
    public readonly motivo: MotivoConflitoFilialErp,
    public readonly externalId: string,
    public readonly codigoFilial: string,
    public readonly conflitoExternalId: string | null,
    public readonly conflitoCodigo: string,
  ) {
    const alvo = conflitoExternalId ? `external_id '${conflitoExternalId}'` : `código '${conflitoCodigo}' sem external_id`;
    const detalhe =
      motivo === 'codigo_ja_em_uso'
        ? `o código '${codigoFilial}' já pertence a outra filial (${alvo})`
        : `o CNPJ informado na filial de código '${codigoFilial}' já pertence a outra filial (${alvo})`;
    super(`conflito_filial_erp: filial '${externalId}' recusada porque ${detalhe}. Reconcilie ou inative a filial conflitante e reprocesse.`);
    this.name = 'ErroConflitoFilialErp';
  }
}

export const consumidorFilialDoErp: ConsumidorEvento = definirConsumidor({
  evento: EventoIntegracaoFilialAtualizado,
  async executar(p, ctx: ContextoConsumo) {
    const r = p.registro;
    if (p.acao === 'inativado' || !r || r.ativo === false) {
      await ctx.db.query('update core.filial set ativo = false where external_id = $1 and deleted_at is null and ativo and not padrao', [p.external_id]);
      return;
    }
    const codigo = r.codigo.trim();
    const cidade = r.cidade?.trim() || null;
    const uf = r.uf?.trim().toUpperCase() || null;
    const fiscais = dadosFiscaisDoErp(r as FilialDadosFiscais);
    if (fiscais.invalidos.length > 0) ctx.log.warn({ external_id: p.external_id, campos: fiscais.invalidos }, 'filial do ERP com dado fiscal inválido: campos ignorados');
    const d = fiscais.dados;
    const regras = r as typeof r & { minimo_cif_cents?: number | null; minimo_faturamento_cents?: number | null; modalidade_frete_padrao?: 'cif' | 'fob' | null };
    const temMinCif = 'minimo_cif_cents' in regras && regras.minimo_cif_cents !== undefined;
    const temMinFat = 'minimo_faturamento_cents' in regras && regras.minimo_faturamento_cents !== undefined;
    const temModFrete = 'modalidade_frete_padrao' in regras && regras.modalidade_frete_padrao !== undefined;
    const minCif = typeof regras.minimo_cif_cents === 'number' && Number.isInteger(regras.minimo_cif_cents) && regras.minimo_cif_cents >= 0 ? regras.minimo_cif_cents : null;
    const minFat = typeof regras.minimo_faturamento_cents === 'number' && Number.isInteger(regras.minimo_faturamento_cents) && regras.minimo_faturamento_cents >= 0 ? regras.minimo_faturamento_cents : null;
    const modFrete = regras.modalidade_frete_padrao === 'cif' || regras.modalidade_frete_padrao === 'fob' ? regras.modalidade_frete_padrao : null;
    const valores = [d.cnpj ?? null, d.logradouro ?? null, d.numero ?? null, d.complemento ?? null, d.bairro ?? null, d.cep ?? null, d.telefone ?? null];
    const propria = (await ctx.db.query<FilialExistenteErp>('select id, codigo, external_id, cnpj from core.filial where external_id = $1 and deleted_at is null', [p.external_id])).rows[0];
    const doCodigo = (await ctx.db.query<FilialExistenteErp>('select id, codigo, external_id, cnpj from core.filial where codigo = $1 and deleted_at is null', [codigo])).rows[0];
    const doCnpj = d.cnpj
      ? (await ctx.db.query<FilialExistenteErp>('select id, codigo, external_id, cnpj from core.filial where cnpj = $1 and deleted_at is null', [d.cnpj])).rows[0]
      : undefined;
    const decisao = decidirReconciliacaoFilialErp({ propria, doCodigo, doCnpj, cnpj: d.cnpj ?? null });
    if (decisao.acao === 'conflito') {
      throw new ErroConflitoFilialErp(decisao.motivo, p.external_id, codigo, decisao.conflito_external_id, decisao.conflito_codigo);
    }
    if (decisao.acao === 'atualizar' || decisao.acao === 'reconciliar') {
      if (decisao.acao === 'reconciliar') {
        ctx.log.info?.({ filial_id: decisao.id, codigo, external_id: p.external_id, por: decisao.por }, 'filial do ERP reconciliada');
      }
      // a padrão/legada adotada só ganha a chave do ERP; cidade/UF/dados fiscais do ERP completam o que está nulo, sem apagar o do BKO
      await ctx.db.query(
        `update core.filial set external_id = $2, codigo = $3, nome = $4, cidade = coalesce($5, cidade), uf = coalesce($6, uf), ativo = true,
            cnpj = coalesce($7, cnpj), logradouro = coalesce($8, logradouro), numero = coalesce($9, numero), complemento = coalesce($10, complemento),
            bairro = coalesce($11, bairro), cep = coalesce($12, cep), telefone = coalesce($13, telefone),
            minimo_cif_cents = case when $14::boolean then $15::bigint else minimo_cif_cents end,
            minimo_faturamento_cents = case when $16::boolean then $17::bigint else minimo_faturamento_cents end,
            modalidade_frete_padrao = case when $18::boolean then $19::text else modalidade_frete_padrao end
          where id = $1 and (external_id, codigo, nome, cidade, uf, ativo, cnpj, logradouro, numero, complemento, bairro, cep, telefone, minimo_cif_cents, minimo_faturamento_cents, modalidade_frete_padrao) is distinct from
            ($2, $3, $4, coalesce($5, cidade), coalesce($6, uf), true, coalesce($7, cnpj), coalesce($8, logradouro), coalesce($9, numero), coalesce($10, complemento), coalesce($11, bairro), coalesce($12, cep), coalesce($13, telefone),
             case when $14::boolean then $15::bigint else minimo_cif_cents end,
             case when $16::boolean then $17::bigint else minimo_faturamento_cents end,
             case when $18::boolean then $19::text else modalidade_frete_padrao end)`,
        [decisao.id, p.external_id, codigo, r.nome.trim(), cidade, uf, ...valores, temMinCif, minCif, temMinFat, minFat, temModFrete, modFrete],
      );
      return;
    }
    await ctx.db.query(
      'insert into core.filial (tenant_id, external_id, codigo, nome, cidade, uf, cnpj, logradouro, numero, complemento, bairro, cep, telefone, minimo_cif_cents, minimo_faturamento_cents, modalidade_frete_padrao, padrao, ativo) values (plataforma.tenant_atual(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, false, true)',
      [p.external_id, codigo, r.nome.trim(), cidade, uf, ...valores, minCif, minFat, modFrete],
    );
  },
});

