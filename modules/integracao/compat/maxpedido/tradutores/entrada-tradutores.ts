/**
 * Tradutores de entrada Oracle MAIÚSCULO -> Payloads canônicos Zod do Macuxi FDV (ADR 0092 §5, RN-INT-34, RN-INT-38).
 * ZERO campo legado vaza além desta camada: toda saída é um conjunto de lotes canônicos (`Entidade` + `registros[]`)
 * prontos para `gravarLote` no pipeline único da ADR 0089, mais retornos operacionais de `HistoricosPedidos*`.
 */
import type { ClienteBanco } from '@macuxi/platform-sdk';
import type { Entidade, ItemCortadoRetornoPedido, PosicaoOperacionalPedido } from '../../../contracts';
import {
  apenasDigitos,
  dataOracleParaCivil,
  decimalOracleParaCentavos,
  decimalOracleParaQuantidade,
  normalizarEan,
  normalizarSiglaUnidade,
  sanitizarTextoSemPii,
  textoLimpo,
  timestampOracleParaUtc,
} from '../http/normalizador';
import { gravarStagingBatch, lerStagingPorChaves, lerStagingPorPais, type RegistroStaging } from '../staging/staging-repo';

export interface LoteTraduzido {
  readonly entidade: Entidade;
  readonly versaoContrato?: 'v1' | 'v2';
  readonly registros: Record<string, unknown>[];
}

export interface RetornoHistoricoTraduzido {
  readonly numpedrca: number;
  readonly numped: string | null;
  readonly posicaoErp: string | null;
  readonly posicaoOperacional: PosicaoOperacionalPedido | null;
  readonly status: 'integrado' | 'faturado_parcial' | 'faturado_total' | 'cancelado';
  readonly itensCortados: ItemCortadoRetornoPedido[];
  readonly ocorridoEm: string;
}

export interface ResultadoTraducaoEntrada {
  readonly lotes: LoteTraduzido[];
  readonly retornosHistorico: RetornoHistoricoTraduzido[];
}

export interface ContextoTraducao {
  readonly db: ClienteBanco;
  readonly tenantId: string;
  readonly fuso: string;
  readonly agora: Date;
}

const strId = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

const numInt = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

const naoExcluido = (r: Record<string, unknown>): boolean => {
  if (r.DTEXCLUSAO !== null && r.DTEXCLUSAO !== undefined && String(r.DTEXCLUSAO).trim() !== '') return false;
  if (r.DTINATIVO !== null && r.DTINATIVO !== undefined && String(r.DTINATIVO).trim() !== '') return false;
  if (String(r.ATIVO ?? '').trim().toUpperCase() === 'N') return false;
  return true;
};

const alteradoDe = (r: Record<string, unknown>, ctx: ContextoTraducao): string =>
  timestampOracleParaUtc(r.DTULTALTER ?? r.DTCADASTRO ?? r.DTSAIDA ?? r.DTEMISSAO ?? r.DTENT, ctx.fuso, ctx.agora);

function montarEnderecoIbge(
  campos: {
    logradouro?: unknown;
    numero?: unknown;
    complemento?: unknown;
    bairro?: unknown;
    cidade?: unknown;
    uf?: unknown;
    cep?: unknown;
  },
  codIbge7: string | null,
): Record<string, unknown> | null {
  const logradouro = textoLimpo(campos.logradouro, 160);
  const numero = textoLimpo(campos.numero, 20);
  const complemento = textoLimpo(campos.complemento, 80);
  const bairro = textoLimpo(campos.bairro, 80);
  const cidade = textoLimpo(campos.cidade, 80);
  const ufRaw = textoLimpo(campos.uf, 2)?.toUpperCase() ?? null;
  const uf = ufRaw && /^[A-Z]{2}$/.test(ufRaw) ? ufRaw : null;
  const cepDig = apenasDigitos(campos.cep);
  const cep = cepDig.length === 8 ? cepDig : textoLimpo(campos.cep, 9);
  const codigo_municipio = codIbge7 && /^\d{7}$/.test(codIbge7) ? codIbge7 : null;
  const codigo_uf = codigo_municipio ? codigo_municipio.slice(0, 2) : null;

  if (!logradouro && !cidade && !uf && !cep && !codigo_municipio) return null;
  return {
    ...(logradouro ? { logradouro } : {}),
    ...(numero ? { numero } : {}),
    ...(complemento ? { complemento } : {}),
    ...(bairro ? { bairro } : {}),
    ...(cidade ? { cidade } : {}),
    ...(uf ? { uf } : {}),
    ...(codigo_uf ? { codigo_uf } : {}),
    ...(codigo_municipio ? { codigo_municipio } : {}),
    ...(cep ? { cep } : {}),
  };
}

/** Traduz código de posição WinThor (`P`, `B`, `L`, `M`, `F`, `C`) para status + `posicao_operacional` (T-0242). */
export function mapearPosicaoPedidoErp(
  posicaoRaw: string | null | undefined,
  opcoes?: { motivo?: string | null; temCorte?: boolean; temPendencia?: boolean },
): { status: 'integrado' | 'faturado_parcial' | 'faturado_total' | 'cancelado'; posicao_operacional: PosicaoOperacionalPedido } {
  const pos = (posicaoRaw ?? '').trim().toUpperCase();
  const motivo = (opcoes?.motivo ?? '').toLowerCase();
  switch (pos) {
    case 'P':
      return { status: 'integrado', posicao_operacional: 'pendente' };
    case 'B': {
      const comercial = /comercial|pre[cç]o|margem|desconto|tabela|al[cç]ada/.test(motivo);
      return { status: 'integrado', posicao_operacional: comercial ? 'bloqueado_comercial' : 'bloqueado_credito' };
    }
    case 'L':
      return { status: 'integrado', posicao_operacional: 'liberado' };
    case 'M':
      return { status: 'integrado', posicao_operacional: 'em_separacao' };
    case 'F': {
      const parcial = opcoes?.temCorte === true || opcoes?.temPendencia === true;
      return parcial
        ? { status: 'faturado_parcial', posicao_operacional: 'faturado_parcial' }
        : { status: 'faturado_total', posicao_operacional: 'faturado' };
    }
    case 'C':
      return { status: 'cancelado', posicao_operacional: 'cancelado' };
    default:
      return { status: 'integrado', posicao_operacional: 'pendente' };
  }
}

/**
 * Traduz um lote de registros normalizados (chaves MAIÚSCULAS) de um endpoint maxPedido para
 * lotes canônicos Zod (`entidade` + `registros[]`), atualizando o staging quando necessário.
 */
export async function traduzirEntradaMaxPedido(
  endpointCanonico: string,
  registros: readonly Record<string, unknown>[],
  ctx: ContextoTraducao,
): Promise<ResultadoTraducaoEntrada> {
  const lotes: LoteTraduzido[] = [];
  const retornosHistorico: RetornoHistoricoTraduzido[] = [];
  const hojeCivil = dataOracleParaCivil(ctx.agora.toISOString()) ?? '2026-01-01';

  switch (endpointCanonico) {
    // ---------- 5.1 Estrutura e Equipe Comercial ----------
    case 'Filiais': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const cod = strId(r.CODFILIAL ?? r.CODIGO);
        if (!cod) continue;
        const cnpj = apenasDigitos(r.CGC ?? r.CNPJ);
        const cep = apenasDigitos(r.CEP);
        saida.push({
          external_id: cod,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          codigo: cod.slice(0, 20),
          nome: textoLimpo(r.FANTASIA ?? r.RAZAOSOCIAL, 80) ?? `Filial ${cod}`,
          cidade: textoLimpo(r.CIDADE, 80),
          uf: textoLimpo(r.UF, 2)?.toUpperCase() ?? null,
          cnpj: cnpj || null,
          logradouro: textoLimpo(r.ENDERECO, 160),
          numero: textoLimpo(r.NUMERO, 20) ?? 'S/N',
          complemento: textoLimpo(r.COMPLEMENTO, 80),
          bairro: textoLimpo(r.BAIRRO, 80),
          cep: cep || null,
          telefone: textoLimpo(r.TELEFONE, 30),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'filial', registros: saida });
      break;
    }

    case 'Gerentes': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const cod = strId(r.CODGERENTE);
        if (!cod) continue;
        staging.push({ tipoOrigem: 'gerente', chaveOrigem: cod, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Supervisores': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const cod = strId(r.CODSUPERVISOR);
        if (!cod) continue;
        staging.push({
          tipoOrigem: 'supervisor',
          chaveOrigem: cod,
          chavePai: strId(r.CODGERENTE),
          dados: r,
          ativo: naoExcluido(r) && String(r.POSICAO ?? 'A').trim().toUpperCase() !== 'I',
        });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Usuaris': {
      const supIds = registros.map((r) => strId(r.CODSUPERVISOR)).filter((x): x is string => Boolean(x));
      const supervisores = await lerStagingPorChaves(ctx.db, ctx.tenantId, 'supervisor', supIds);
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const cod = strId(r.CODUSUR);
        if (!cod) continue;
        const supId = strId(r.CODSUPERVISOR);
        const supDados = supId ? supervisores.get(supId) : undefined;
        const gerId = strId(r.CODGERENTE ?? supDados?.CODGERENTE);
        const bloqueado = String(r.BLOQUEIO ?? 'N').trim().toUpperCase() === 'S';
        const terminado = r.DTTERMINO !== null && r.DTTERMINO !== undefined && String(r.DTTERMINO).trim() !== '';
        saida.push({
          external_id: cod,
          alterado_em: alteradoDe(r, ctx),
          ativo: !bloqueado && !terminado && naoExcluido(r),
          nome: textoLimpo(r.NOME, 120) ?? `Vendedor ${cod}`,
          email: textoLimpo(r.EMAIL, 160),
          telefone: textoLimpo(r.TELEFONE1 ?? r.CELULAR ?? r.TELEFONE, 30),
          filial_external_id: strId(r.CODFILIAL),
          supervisor_external_id: supId,
          gerente_external_id: gerId,
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'vendedor', registros: saida });
      break;
    }

    // ---------- 5.2 Árvore Mercadológica, Catálogo, Caixa Master e Estoque ----------
    case 'Departamentos':
    case 'Secoes':
    case 'Categorias':
    case 'Subcategorias': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        if (endpointCanonico === 'Departamentos') {
          const id = strId(r.CODEPTO);
          if (!id) continue;
          saida.push({
            external_id: `DEP:${id}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            codigo: `DEP-${id}`.slice(0, 60),
            nome: textoLimpo(r.DESCRICAO, 120) ?? `Departamento ${id}`,
            pai_external_id: null,
            nivel: 1,
            ordem: numInt(r.CODEPTO) ?? 0,
          });
        } else if (endpointCanonico === 'Secoes') {
          const id = strId(r.CODSEC);
          const pai = strId(r.CODEPTO);
          if (!id) continue;
          saida.push({
            external_id: `SEC:${id}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            codigo: `SEC-${id}`.slice(0, 60),
            nome: textoLimpo(r.DESCRICAO, 120) ?? `Seção ${id}`,
            pai_external_id: pai ? `DEP:${pai}` : null,
            nivel: 2,
            ordem: numInt(r.CODSEC) ?? 0,
          });
        } else if (endpointCanonico === 'Categorias') {
          const id = strId(r.CODCATEGORIA);
          const pai = strId(r.CODSEC);
          if (!id) continue;
          saida.push({
            external_id: `CAT:${id}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            codigo: `CAT-${id}`.slice(0, 60),
            nome: textoLimpo(r.CATEGORIA ?? r.DESCRICAO, 120) ?? `Categoria ${id}`,
            pai_external_id: pai ? `SEC:${pai}` : null,
            nivel: 3,
            ordem: numInt(r.CODCATEGORIA) ?? 0,
          });
        } else {
          const id = strId(r.CODSUBCATEGORIA);
          const pai = strId(r.CODCATEGORIA);
          if (!id) continue;
          saida.push({
            external_id: `SUB:${id}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            codigo: `SUB-${id}`.slice(0, 60),
            nome: textoLimpo(r.SUBCATEGORIA ?? r.DESCRICAO, 120) ?? `Subcategoria ${id}`,
            pai_external_id: pai ? `CAT:${pai}` : null,
            nivel: 4,
            ordem: numInt(r.CODSUBCATEGORIA) ?? 0,
          });
        }
      }
      if (saida.length > 0) lotes.push({ entidade: 'catalogo_no', registros: saida });
      break;
    }

    case 'Marcas': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const cod = strId(r.CODMARCA);
        if (!cod) continue;
        staging.push({ tipoOrigem: 'marca', chaveOrigem: cod, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Produtos': {
      const marcaIds = registros.map((r) => strId(r.CODMARCA)).filter((x): x is string => Boolean(x));
      const prodIds = registros.map((r) => strId(r.CODPROD)).filter((x): x is string => Boolean(x));
      const marcas = await lerStagingPorChaves(ctx.db, ctx.tenantId, 'marca', marcaIds);
      const embalagensPorProd = await lerStagingPorPais(ctx.db, ctx.tenantId, 'embalagem', prodIds);
      const agregadosPorProd = await lerStagingPorPais(ctx.db, ctx.tenantId, 'agregado', prodIds);
      const similaresPorProd = await lerStagingPorPais(ctx.db, ctx.tenantId, 'similar', prodIds);

      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        if (!codProd) continue;
        const unidade = normalizarSiglaUnidade(r.UNIDADE, 'UN');
        const qtUnitCx = decimalOracleParaQuantidade(r.QTUNITCX as string | number | null | undefined);
        const embLista = embalagensPorProd.get(codProd) ?? [];
        const embMaster = embLista
          .filter((e) => (decimalOracleParaQuantidade(e.QTUNIT as string | number) ?? 0) > 1)
          .sort((a, b) => (decimalOracleParaQuantidade(b.QTUNIT as string | number) ?? 0) - (decimalOracleParaQuantidade(a.QTUNIT as string | number) ?? 0))[0];

        let caixaMasterUnidade: string | null = null;
        let caixaMasterQuantidade: number | null = null;
        let caixaMasterEan: string | null = null;
        if (qtUnitCx !== null && qtUnitCx > 1) {
          const uMaster = normalizarSiglaUnidade(r.UNIDADEMASTER, 'CX');
          caixaMasterUnidade = uMaster !== unidade ? uMaster : 'CX';
          caixaMasterQuantidade = qtUnitCx;
          caixaMasterEan = normalizarEan(r.CODAUXILIAR2);
        } else if (embMaster) {
          const qtEmb = decimalOracleParaQuantidade(embMaster.QTUNIT as string | number);
          if (qtEmb !== null && qtEmb > 1) {
            const uEmb = normalizarSiglaUnidade(embMaster.UNIDADE, 'CX');
            caixaMasterUnidade = uEmb !== unidade ? uEmb : 'CX';
            caixaMasterQuantidade = qtEmb;
            caixaMasterEan = normalizarEan(embMaster.CODAUXILIAR);
          }
        }

        const codMarca = strId(r.CODMARCA);
        const marcaNome = textoLimpo(r.MARCA ?? (codMarca ? marcas.get(codMarca)?.MARCA : null), 80);
        const noId =
          strId(r.CODSUBCATEGORIA)
            ? `SUB:${strId(r.CODSUBCATEGORIA)}`
            : strId(r.CODCATEGORIA)
              ? `CAT:${strId(r.CODCATEGORIA)}`
              : strId(r.CODSEC)
                ? `SEC:${strId(r.CODSEC)}`
                : strId(r.CODEPTO)
                  ? `DEP:${strId(r.CODEPTO)}`
                  : null;

        const ofereceJunto = (agregadosPorProd.get(codProd) ?? [])
          .map((a) => strId(a.CODPRODAGREGADO))
          .filter((x): x is string => Boolean(x))
          .slice(0, 5);
        const referencias = (similaresPorProd.get(codProd) ?? [])
          .map((s) => strId(s.CODPRODSIMILAR ?? s.CODSIMILAR))
          .filter((x): x is string => Boolean(x))
          .slice(0, 10)
          .map((codigo) => ({ codigo: codigo.slice(0, 30) }));

        const revenda = String(r.REVENDA ?? 'S').trim().toUpperCase();
        saida.push({
          external_id: codProd,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r) && revenda !== 'N',
          sku: textoLimpo(r.CODFAB, 60) ?? codProd.slice(0, 60),
          ean: normalizarEan(r.CODAUXILIAR),
          nome: textoLimpo(r.DESCRICAO, 200) ?? `Produto ${codProd}`,
          marca: marcaNome,
          marca_codigo: codMarca ? codMarca.slice(0, 30) : null,
          unidade,
          ...(caixaMasterUnidade && caixaMasterQuantidade
            ? {
                caixa_master_unidade: caixaMasterUnidade,
                caixa_master_quantidade: caixaMasterQuantidade,
                ...(caixaMasterEan ? { caixa_master_ean: caixaMasterEan } : {}),
              }
            : {}),
          catalogo_no_external_id: noId,
          ...(ofereceJunto.length > 0 ? { oferece_junto: ofereceJunto } : {}),
          ...(referencias.length > 0 ? { referencias } : {}),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'produto', registros: saida });
      break;
    }

    case 'Embalagens': {
      const staging: RegistroStaging[] = [];
      const precosEmb: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const codFilial = strId(r.CODFILIAL) ?? '1';
        const codAux = strId(r.CODAUXILIAR) ?? `${normalizarSiglaUnidade(r.UNIDADE, 'CX')}`;
        if (!codProd) continue;
        staging.push({
          tipoOrigem: 'embalagem',
          chaveOrigem: `${codFilial}:${codProd}:${codAux}`,
          chavePai: codProd,
          dados: r,
          ativo: naoExcluido(r),
        });
        const pvendaCents = decimalOracleParaCentavos(r.PVENDA as string | number | null | undefined);
        if (pvendaCents !== null && pvendaCents > 0) {
          const un = normalizarSiglaUnidade(r.UNIDADE, 'CX');
          const tabelaId = `EMB:${codFilial}`;
          precosEmb.push({
            external_id: `${tabelaId}:${codProd}:${un}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            tabela_external_id: tabelaId,
            tabela_nome: `Embalagem Filial ${codFilial}`,
            vigencia_inicio: hojeCivil,
            produto_external_id: codProd,
            preco_cents: pvendaCents,
            unidade: un,
            filial_external_id: codFilial,
          });
        }
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      if (precosEmb.length > 0) lotes.push({ entidade: 'preco', registros: precosEmb });
      break;
    }

    case 'ProdutosFiliais': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const codFilial = strId(r.CODFILIAL);
        if (!codProd || !codFilial) continue;
        staging.push({
          tipoOrigem: 'produto_filial',
          chaveOrigem: `${codFilial}:${codProd}`,
          chavePai: codProd,
          dados: r,
          ativo: naoExcluido(r) && String(r.FORALINHA ?? 'N').toUpperCase() !== 'S' && String(r.PROIBIDAVENDA ?? 'N').toUpperCase() !== 'S',
        });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'ProdutosAgregados': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const agg = strId(r.CODPRODAGREGADO);
        if (!codProd || !agg) continue;
        staging.push({ tipoOrigem: 'agregado', chaveOrigem: `${codProd}:${agg}`, chavePai: codProd, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'ProdutosSimilares': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const sim = strId(r.CODPRODSIMILAR ?? r.CODSIMILAR);
        if (!codProd || !sim) continue;
        staging.push({ tipoOrigem: 'similar', chaveOrigem: `${codProd}:${sim}`, chavePai: codProd, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Estoques': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codFilial = strId(r.CODFILIAL) ?? '1';
        const codProd = strId(r.CODPROD);
        if (!codProd) continue;
        const qtEstGer = decimalOracleParaQuantidade(r.QTESTGER as string | number) ?? 0;
        const qtReserv = decimalOracleParaQuantidade(r.QTRESERV as string | number) ?? 0;
        const qtBloq = decimalOracleParaQuantidade(r.QTBLOQUEADA as string | number) ?? 0;
        const qtInden = decimalOracleParaQuantidade(r.QTINDENIZ as string | number) ?? 0;
        const saldo = Math.max(0, Number((qtEstGer - qtReserv - qtBloq - qtInden).toFixed(4)));
        saida.push({
          external_id: `${codFilial}:${codProd}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: true,
          deposito_external_id: `FILIAL-${codFilial}`,
          deposito_nome: `Filial ${codFilial}`,
          produto_external_id: codProd,
          saldo,
          filial_external_id: codFilial,
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'estoque', registros: saida });
      break;
    }

    // ---------- 5.3 Preços, Regiões, Praças, Descontos e Promoções ----------
    case 'Pracas': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const cod = strId(r.CODPRACA);
        if (!cod) continue;
        staging.push({ tipoOrigem: 'praca', chaveOrigem: cod, chavePai: strId(r.NUMREGIAO), dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Regioes': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const num = strId(r.NUMREGIAO);
        if (!num) continue;
        staging.push({ tipoOrigem: 'regiao', chaveOrigem: num, chavePai: strId(r.CODFILIAL), dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'TabelasPrecosClientes': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        if (!codCli) continue;
        staging.push({ tipoOrigem: 'tabela_preco_cliente', chaveOrigem: codCli, chavePai: strId(r.NUMREGIAO ?? r.CODTAB), dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'TabelasPrecos': {
      const regIds = registros.map((r) => strId(r.NUMREGIAO)).filter((x): x is string => Boolean(x));
      const regioes = await lerStagingPorChaves(ctx.db, ctx.tenantId, 'regiao', regIds);
      const precos: Record<string, unknown>[] = [];
      const staging: RegistroStaging[] = [];

      for (const r of registros) {
        const numReg = strId(r.NUMREGIAO) ?? '1';
        const codProd = strId(r.CODPROD);
        if (!codProd) continue;
        const reg = regioes.get(numReg);
        const nomeTabela = textoLimpo(reg?.REGIAO, 120) ?? `Região ${numReg}`;
        const filialId = strId(r.CODFILIAL ?? reg?.CODFILIAL);
        const unidade = r.UNIDADE ? normalizarSiglaUnidade(r.UNIDADE, 'UN') : null;
        const vigIni = dataOracleParaCivil(r.DTINICIOVIG ?? r.DTINICIO) ?? hojeCivil;
        const vigFim = dataOracleParaCivil(r.DTFIMVIG ?? r.DTFIM);

        const pvPrincipal = decimalOracleParaCentavos((r.PVENDA ?? r.PVENDA1) as string | number | null | undefined);
        if (pvPrincipal !== null && pvPrincipal > 0) {
          const tabId = `REG:${numReg}`;
          precos.push({
            external_id: unidade ? `${tabId}:${codProd}:${unidade}` : `${tabId}:${codProd}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            tabela_external_id: tabId,
            tabela_nome: nomeTabela,
            vigencia_inicio: vigIni,
            ...(vigFim && vigFim >= vigIni ? { vigencia_fim: vigFim } : {}),
            produto_external_id: codProd,
            preco_cents: pvPrincipal,
            ...(unidade ? { unidade } : {}),
            filial_external_id: filialId,
          });
          staging.push({
            tipoOrigem: 'tabela_preco',
            chaveOrigem: `${numReg}:${codProd}`,
            chavePai: codProd,
            dados: { NUMREGIAO: numReg, CODPROD: codProd, PVENDA_CENTS: pvPrincipal, UNIDADE: unidade },
          });
        }

        // Faixas adicionais PVENDA2..7 quando presentes e > 0
        for (let faixa = 2; faixa <= 7; faixa++) {
          const pvFaixa = decimalOracleParaCentavos(r[`PVENDA${faixa}`] as string | number | null | undefined);
          if (pvFaixa !== null && pvFaixa > 0) {
            const tabId = `REG:${numReg}:P${faixa}`;
            precos.push({
              external_id: unidade ? `${tabId}:${codProd}:${unidade}` : `${tabId}:${codProd}`,
              alterado_em: alteradoDe(r, ctx),
              ativo: naoExcluido(r),
              tabela_external_id: tabId,
              tabela_nome: `${nomeTabela} P${faixa}`.slice(0, 120),
              vigencia_inicio: vigIni,
              ...(vigFim && vigFim >= vigIni ? { vigencia_fim: vigFim } : {}),
              produto_external_id: codProd,
              preco_cents: pvFaixa,
              ...(unidade ? { unidade } : {}),
              filial_external_id: filialId,
            });
          }
        }
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      if (precos.length > 0) lotes.push({ entidade: 'preco', registros: precos });
      break;
    }

    case 'PrecosPromocoes': {
      const precos: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const pvCents = decimalOracleParaCentavos((r.PVENDA ?? r.PRECOFIXO) as string | number | null | undefined);
        if (!codProd || pvCents === null || pvCents <= 0) continue;
        const numReg = strId(r.NUMREGIAO) ?? '1';
        const codPromo = strId(r.CODPROMOCAO ?? r.NUMPROMO) ?? 'PROMO';
        const vigIni = dataOracleParaCivil(r.DTINICIO) ?? hojeCivil;
        const vigFim = dataOracleParaCivil(r.DTFIM);
        const tabId = `REG:${numReg}`;
        precos.push({
          external_id: `PROMO:${codPromo}:${numReg}:${codProd}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          tabela_external_id: tabId,
          tabela_nome: `Região ${numReg} (Promoção)`,
          vigencia_inicio: vigIni,
          ...(vigFim && vigFim >= vigIni ? { vigencia_fim: vigFim } : {}),
          produto_external_id: codProd,
          preco_cents: pvCents,
          ...(r.UNIDADE ? { unidade: normalizarSiglaUnidade(r.UNIDADE, 'UN') } : {}),
          filial_external_id: strId(r.CODFILIAL),
        });
      }
      if (precos.length > 0) lotes.push({ entidade: 'preco', registros: precos });
      break;
    }

    case 'Descontos': {
      const prodIds = registros.map((r) => strId(r.CODPROD)).filter((x): x is string => Boolean(x));
      const tabelasPorProd = await lerStagingPorPais(ctx.db, ctx.tenantId, 'tabela_preco', prodIds);
      const escalonadas: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codProd = strId(r.CODPROD);
        const qtMin = numInt(r.QTMIN);
        if (!codProd || qtMin === null || qtMin <= 1) continue;
        const numReg = strId(r.NUMREGIAO);
        const percDesc = Number(String(r.PERCDESC ?? '0').replace(',', '.'));
        let precoUnidadeCents = decimalOracleParaCentavos(r.PVENDA as string | number | null | undefined);
        if ((precoUnidadeCents === null || precoUnidadeCents <= 0) && Number.isFinite(percDesc) && percDesc > 0 && percDesc < 100) {
          const refTabela = (tabelasPorProd.get(codProd) ?? []).find((t) => !numReg || String(t.NUMREGIAO) === numReg) ?? (tabelasPorProd.get(codProd) ?? [])[0];
          const baseCents = typeof refTabela?.PVENDA_CENTS === 'number' ? refTabela.PVENDA_CENTS : null;
          if (baseCents && baseCents > 0) {
            const fatorBps = BigInt(Math.round((100 - percDesc) * 100));
            precoUnidadeCents = Number((BigInt(baseCents) * fatorBps + 5000n) / 10_000n);
          }
        }
        if (precoUnidadeCents === null || precoUnidadeCents <= 0) continue;
        const codDesc = strId(r.CODDESCONTO) ?? `${codProd}:${qtMin}`;
        const vigIni = dataOracleParaCivil(r.DTINICIO) ?? hojeCivil;
        const vigFim = dataOracleParaCivil(r.DTFIM);
        escalonadas.push({
          external_id: `DESC:${codDesc}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          produto_external_id: codProd,
          quantidade_minima: qtMin,
          preco_unidade_cents: precoUnidadeCents,
          vigencia_inicio: vigIni,
          ...(vigFim && vigFim >= vigIni ? { vigencia_fim: vigFim } : {}),
          ...(numReg ? { tabela_external_id: `REG:${numReg}` } : {}),
          filial_external_id: strId(r.CODFILIAL),
        });
      }
      if (escalonadas.length > 0) lotes.push({ entidade: 'tabela_escalonada', registros: escalonadas });
      break;
    }

    // ---------- 5.4 Pagamentos, Clientes (3 Endereços IBGE), Carteira, Rotas e Financeiro ----------
    case 'Cobrancas': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const cod = strId(r.CODCOB)?.toUpperCase();
        if (!cod) continue;
        saida.push({
          external_id: cod,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          codigo: cod.slice(0, 20),
          nome: textoLimpo(r.COBRANCA, 60) ?? cod,
          ordem: 0,
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'forma_pagamento', registros: saida });
      break;
    }

    case 'CobrancasPlanosPagamentos': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codPl = strId(r.CODPLPAG);
        const codCob = strId(r.CODCOB)?.toUpperCase();
        if (!codPl || !codCob) continue;
        staging.push({ tipoOrigem: 'cobranca_plano', chaveOrigem: `${codCob}:${codPl}`, chavePai: codPl, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'PlanosPagamentos': {
      const plIds = registros.map((r) => strId(r.CODPLPAG)).filter((x): x is string => Boolean(x));
      const vinculos = await lerStagingPorPais(ctx.db, ctx.tenantId, 'cobranca_plano', plIds);
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codPl = strId(r.CODPLPAG);
        if (!codPl) continue;
        const numPr = Math.min(12, Math.max(1, numInt(r.NUMPR) ?? 1));
        const parcelas: number[] = [];
        for (let i = 1; i <= numPr; i++) {
          const p = numInt(r[`PRAZO${i}`]);
          if (p !== null && p >= 0 && p <= 365) parcelas.push(p);
        }
        if (parcelas.length === 0) parcelas.push(Math.max(0, Math.min(365, numInt(r.NUMDIAS) ?? 0)));
        parcelas.sort((a, b) => a - b);
        const menor = parcelas[0]!;
        const maior = parcelas[parcelas.length - 1]!;
        const numDiasRaw = numInt(r.NUMDIAS) ?? Math.round(parcelas.reduce((acc, x) => acc + x, 0) / parcelas.length);
        const prazoMedio = Math.min(maior, Math.max(menor, numDiasRaw));
        const pert = Number(String(r.PERTXVENDA ?? '0').replace(',', '.'));
        const percentualAjuste = Number.isFinite(pert) ? Math.max(-99.99, Math.min(99.99, Number(pert.toFixed(2)))) : 0;

        const cobrancas = (vinculos.get(codPl) ?? []).map((v) => strId(v.CODCOB)?.toUpperCase()).filter((x): x is string => Boolean(x));
        const codCobDireto = strId(r.CODCOB)?.toUpperCase();
        const listaCob = cobrancas.length > 0 ? cobrancas : [codCobDireto ?? 'PADRAO'];

        for (const codCob of [...new Set(listaCob)]) {
          saida.push({
            external_id: `${codCob}:${codPl}`,
            alterado_em: alteradoDe(r, ctx),
            ativo: naoExcluido(r),
            forma_external_id: codCob,
            codigo: `${codCob}-${codPl}`.slice(0, 20),
            descricao: textoLimpo(r.DESCRICAO, 60) ?? `${parcelas.join('/')} dias`,
            parcelas_dias: parcelas,
            prazo_medio_dias: prazoMedio,
            percentual_ajuste: percentualAjuste,
            ordem: numInt(r.CODPLPAG) ?? 0,
          });
        }
      }
      if (saida.length > 0) lotes.push({ entidade: 'prazo_pagamento', versaoContrato: 'v2', registros: saida });
      break;
    }

    case 'PlanosPagamentosClientes': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        const codPl = strId(r.CODPLPAG);
        if (!codCli || !codPl) continue;
        staging.push({ tipoOrigem: 'plano_cliente', chaveOrigem: `${codCli}:${codPl}`, chavePai: codCli, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'CobrancasClientes': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        const codCob = strId(r.CODCOB)?.toUpperCase();
        if (!codCli || !codCob) continue;
        staging.push({ tipoOrigem: 'cobranca_cliente', chaveOrigem: `${codCli}:${codCob}`, chavePai: codCli, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'ClientesEnderecos': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        const codEnd = strId(r.CODENDENT ?? r.SEQEND ?? r.ID) ?? '1';
        if (!codCli) continue;
        staging.push({ tipoOrigem: 'cliente_endereco', chaveOrigem: `${codCli}:${codEnd}`, chavePai: codCli, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'ClientesPorVendedores': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        const codUsur = strId(r.CODUSUR);
        if (!codCli || !codUsur) continue;
        staging.push({ tipoOrigem: 'cliente_vendedor', chaveOrigem: `${codCli}:${codUsur}`, chavePai: codCli, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'ClientesCreditosDisponiveis': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        if (!codCli) continue;
        staging.push({ tipoOrigem: 'cliente_credito', chaveOrigem: codCli, chavePai: codCli, dados: r, ativo: true });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Contatos': {
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        const idContato = strId(r.CODCONTATO ?? r.ID ?? r.NOMECONTATO);
        if (!codCli || !idContato) continue;
        staging.push({ tipoOrigem: 'contato', chaveOrigem: `${codCli}:${idContato}`, chavePai: codCli, dados: r, ativo: naoExcluido(r) });
      }
      await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Cidades': {
      // Endpoint passivo que também hidrata o lookup IBGE (CODCIDADE -> CODIBGE) sem nunca falhar o lote
      const staging: RegistroStaging[] = [];
      for (const r of registros) {
        const codCidade = strId(r.CODCIDADE);
        const codIbge = apenasDigitos(r.CODIBGE ?? r.CODIGOIBGE);
        if (!codCidade || !codIbge) continue;
        staging.push({
          tipoOrigem: 'cidade_ibge',
          chaveOrigem: codCidade,
          dados: { CODIBGE: codIbge.padStart(7, '0').slice(-7), NOMECIDADE: textoLimpo(r.NOMECIDADE ?? r.CIDADE, 80), UF: textoLimpo(r.UF, 2)?.toUpperCase() },
        });
      }
      if (staging.length > 0) await gravarStagingBatch(ctx.db, ctx.tenantId, staging);
      break;
    }

    case 'Clientes': {
      const cliIds = registros.map((r) => strId(r.CODCLI)).filter((x): x is string => Boolean(x));
      const pracaIds = registros.map((r) => strId(r.CODPRACA)).filter((x): x is string => Boolean(x));
      const cidadeIds = registros.map((r) => strId(r.CODCIDADE)).filter((x): x is string => Boolean(x));

      const [pracas, cidades, tabCli, creditos, contatosPorCli, cobPorCli, vendPorCli, endPorCli] = await Promise.all([
        lerStagingPorChaves(ctx.db, ctx.tenantId, 'praca', pracaIds),
        lerStagingPorChaves(ctx.db, ctx.tenantId, 'cidade_ibge', cidadeIds),
        lerStagingPorChaves(ctx.db, ctx.tenantId, 'tabela_preco_cliente', cliIds),
        lerStagingPorChaves(ctx.db, ctx.tenantId, 'cliente_credito', cliIds),
        lerStagingPorPais(ctx.db, ctx.tenantId, 'contato', cliIds),
        lerStagingPorPais(ctx.db, ctx.tenantId, 'cobranca_cliente', cliIds),
        lerStagingPorPais(ctx.db, ctx.tenantId, 'cliente_vendedor', cliIds),
        lerStagingPorPais(ctx.db, ctx.tenantId, 'cliente_endereco', cliIds),
      ]);

      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const codCli = strId(r.CODCLI);
        if (!codCli) continue;
        const codCidade = strId(r.CODCIDADE);
        const ibgeDireto = apenasDigitos(r.CODIBGE ?? r.CODIGOIBGE);
        const ibgeStaging = codCidade ? strId(cidades.get(codCidade)?.CODIBGE) : null;
        const codIbge7 = ibgeDireto.length === 7 ? ibgeDireto : ibgeStaging;

        const endPrincipal = montarEnderecoIbge(
          {
            logradouro: r.ENDERCOM ?? r.ENDERENT,
            numero: r.NUMEROCOM ?? r.NUMEROENT,
            complemento: r.COMPLEMENTOCOM ?? r.COMPLEMENTOENT,
            bairro: r.BAIRROCOM ?? r.BAIRROENT,
            cidade: r.MUNICCOM ?? r.MUNICENT,
            uf: r.ESTCOM ?? r.ESTENT,
            cep: r.CEPCOM ?? r.CEPENT,
          },
          codIbge7,
        );
        const endCobranca = montarEnderecoIbge(
          {
            logradouro: r.ENDERCOB ?? r.ENDERENT,
            numero: r.NUMEROCOB ?? r.NUMEROENT,
            complemento: r.COMPLEMENTOCOB ?? r.COMPLEMENTOENT,
            bairro: r.BAIRROCOB ?? r.BAIRROENT,
            cidade: r.MUNICCOB ?? r.MUNICENT,
            uf: r.ESTCOB ?? r.ESTENT,
            cep: r.CEPCOB ?? r.CEPENT,
          },
          codIbge7,
        );
        const endEntExtra = (endPorCli.get(codCli) ?? [])[0];
        const endEntrega = montarEnderecoIbge(
          {
            logradouro: r.ENDERENT ?? endEntExtra?.ENDERENT ?? endEntExtra?.ENDERECO,
            numero: r.NUMEROENT ?? endEntExtra?.NUMEROENT ?? endEntExtra?.NUMERO,
            complemento: r.COMPLEMENTOENT ?? endEntExtra?.COMPLEMENTOENT,
            bairro: r.BAIRROENT ?? endEntExtra?.BAIRROENT ?? endEntExtra?.BAIRRO,
            cidade: r.MUNICENT ?? endEntExtra?.MUNICENT ?? endEntExtra?.CIDADE,
            uf: r.ESTENT ?? endEntExtra?.ESTENT ?? endEntExtra?.UF,
            cep: r.CEPENT ?? endEntExtra?.CEPENT ?? endEntExtra?.CEP,
          },
          codIbge7,
        );

        const codPraca = strId(r.CODPRACA);
        const tabOverride = tabCli.get(codCli);
        const numRegiao = strId(tabOverride?.NUMREGIAO ?? tabOverride?.CODTAB ?? (codPraca ? pracas.get(codPraca)?.NUMREGIAO : null));

        const cred = creditos.get(codCli);
        const limCredCents = decimalOracleParaCentavos(r.LIMCRED as string | number | null | undefined);
        const credDevolCents = decimalOracleParaCentavos((r.VLCREDITO ?? r.VLCREDITODEVOLUCAO ?? cred?.VLCREDITO ?? cred?.SALDOCREDITO) as string | number | null | undefined);
        const credDispCents = decimalOracleParaCentavos((r.LIMDISP ?? cred?.LIMDISP) as string | number | null | undefined);

        const vendFallback = (vendPorCli.get(codCli) ?? []).find((v) => String(v.PRINCIPAL ?? '').toUpperCase() === 'S') ?? (vendPorCli.get(codCli) ?? [])[0];
        const vendedorId = strId(r.CODUSUR1 ?? vendFallback?.CODUSUR);
        const formas = [...new Set((cobPorCli.get(codCli) ?? []).map((c) => strId(c.CODCOB)?.toUpperCase()).filter((x): x is string => Boolean(x)))].slice(0, 20);
        const contatos = (contatosPorCli.get(codCli) ?? [])
          .map((c) => ({
            nome: textoLimpo(c.NOMECONTATO ?? c.NOME, 120) ?? '',
            cargo: textoLimpo(c.CARGO, 80),
            telefone: textoLimpo(c.TELEFONE ?? c.CELULAR, 30),
            email: textoLimpo(c.EMAIL, 160),
          }))
          .filter((c) => c.nome.length > 0)
          .slice(0, 10);

        const lat = Number(String(r.LATITUDE ?? '').replace(',', '.'));
        const lon = Number(String(r.LONGITUDE ?? '').replace(',', '.'));
        const doc = apenasDigitos(r.CGCENT ?? r.CNPJ ?? r.CPF);
        const contribuinte = String(r.CONTRIBUINTE ?? '').trim().toUpperCase();
        const indIe = contribuinte === 'S' ? '1' : contribuinte === 'I' ? '2' : contribuinte === 'N' ? '9' : undefined;

        saida.push({
          external_id: codCli,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          razao_social: textoLimpo(r.CLIENTE, 160) ?? `Cliente ${codCli}`,
          nome_fantasia: textoLimpo(r.FANTASIA, 160),
          documento: doc || null,
          vendedor_external_id: vendedorId,
          ...(endPrincipal ? { endereco: endPrincipal, endereco_principal: endPrincipal } : {}),
          ...(endCobranca ? { endereco_cobranca: endCobranca } : {}),
          ...(endEntrega ? { endereco_entrega: endEntrega } : {}),
          ...(Number.isFinite(lat) && lat >= -90 && lat <= 90 && r.LATITUDE != null && String(r.LATITUDE).trim() !== '' ? { latitude: lat } : {}),
          ...(Number.isFinite(lon) && lon >= -180 && lon <= 180 && r.LONGITUDE != null && String(r.LONGITUDE).trim() !== '' ? { longitude: lon } : {}),
          telefone: textoLimpo(r.TELENT ?? r.TELCOM, 30),
          email: textoLimpo(r.EMAIL, 160),
          ...(limCredCents !== null && limCredCents >= 0 ? { limite_credito_cents: limCredCents } : {}),
          ...(credDispCents !== null ? { credito_disponivel_cents: credDispCents } : {}),
          ...(credDevolCents !== null && credDevolCents >= 0 ? { credito_devolucao_cents: credDevolCents } : {}),
          inscricao_estadual: textoLimpo(r.IEENT, 20),
          ...(indIe ? { ind_ie_dest: indIe } : {}),
          observacao: textoLimpo(r.OBS, 1000),
          bloqueado: String(r.BLOQUEIO ?? 'N').trim().toUpperCase() === 'S',
          ...(contatos.length > 0 ? { contatos } : {}),
          ...(formas.length > 0 ? { formas_pagamento: formas } : {}),
          tabela_preco_external_id: numRegiao ? `REG:${numRegiao}` : null,
          filial_external_id: strId(r.CODFILIALNF ?? r.CODFILIAL),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'cliente', registros: saida });
      break;
    }

    case 'Transportadoras': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const id = strId(r.CODTRANSP ?? r.CODFORNEC);
        if (!id) continue;
        const cnpj = apenasDigitos(r.CGC ?? r.CNPJ);
        saida.push({
          external_id: id,
          alterado_em: alteradoDe(r, ctx),
          ativo: naoExcluido(r),
          nome: textoLimpo(r.FORNECEDOR ?? r.NOME, 120) ?? `Transportadora ${id}`,
          documento: cnpj.length === 14 ? cnpj : null,
          inscricao_estadual: textoLimpo(r.IE, 20),
          telefone: textoLimpo(r.TELFAB ?? r.TELEFONE, 30),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'transportadora', registros: saida });
      break;
    }

    case 'RotaCliente': {
      const grupos = new Map<string, { nome: string; vend: string; dia: number | null; alt: string; paradas: { seq: number; cli: string }[] }>();
      for (const r of registros) {
        const codRota = strId(r.CODROTA) ?? '1';
        const codUsur = strId(r.CODUSUR);
        const codCli = strId(r.CODCLI);
        if (!codUsur || !codCli) continue;
        const diaRaw = numInt(r.DIASEMANA);
        const dia = diaRaw !== null && diaRaw >= 0 && diaRaw <= 6 ? diaRaw : null;
        const chave = `${codRota}:${codUsur}:${dia ?? 'X'}`;
        const atual = grupos.get(chave) ?? {
          nome: textoLimpo(r.DESCRICAO, 120) ?? `Rota ${codRota}`,
          vend: codUsur,
          dia,
          alt: alteradoDe(r, ctx),
          paradas: [],
        };
        atual.paradas.push({ seq: numInt(r.SEQUENCIA) ?? atual.paradas.length + 1, cli: codCli });
        grupos.set(chave, atual);
      }
      const saida: Record<string, unknown>[] = [];
      for (const [chave, g] of grupos.entries()) {
        g.paradas.sort((a, b) => a.seq - b.seq);
        saida.push({
          external_id: chave,
          alterado_em: g.alt,
          ativo: true,
          nome: g.nome,
          vendedor_external_id: g.vend,
          dia_semana: g.dia,
          paradas: g.paradas.map((p, idx) => ({ ordem: idx + 1, cliente_external_id: p.cli })),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'rota', registros: saida });
      break;
    }

    case 'PrestacoesTitulos': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const numTrans = strId(r.NUMTRANSVENDA);
        const duplic = strId(r.DUPLIC);
        const prest = strId(r.PREST) ?? '1';
        const codCli = strId(r.CODCLI);
        const venc = dataOracleParaCivil(r.DTVENC);
        if (!numTrans || !duplic || !codCli || !venc) continue;
        const valorCents = Math.max(0, decimalOracleParaCentavos(r.VALOR as string | number) ?? 0);
        const vpagoCents = Math.max(0, decimalOracleParaCentavos(r.VPAGO as string | number) ?? 0);
        const saldoCents = Math.max(0, valorCents - vpagoCents);
        const cancelado = String(r.STATUS ?? '').trim().toUpperCase() === 'C';
        const dtPag = r.DTPAG !== null && r.DTPAG !== undefined && String(r.DTPAG).trim() !== '' ? timestampOracleParaUtc(r.DTPAG, ctx.fuso, ctx.agora) : null;
        const situacao = cancelado ? 'cancelado' : dtPag !== null || saldoCents === 0 ? 'baixado' : 'aberto';
        const parcela = numInt(r.PREST);
        saida.push({
          external_id: `${numTrans}:${duplic}:${prest}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: !cancelado,
          cliente_external_id: codCli,
          numero: duplic.slice(0, 40),
          parcela: parcela !== null && parcela > 0 ? parcela : null,
          emissao: dataOracleParaCivil(r.DTEMISSAO),
          vencimento: venc,
          valor_cents: valorCents,
          saldo_cents: saldoCents,
          situacao,
          baixado_em: dtPag,
          nf_numero: duplic.slice(0, 40),
          forma_pagamento: textoLimpo(r.CODCOB, 120),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'titulo', registros: saida });
      break;
    }

    case 'NotasSaidaCapas': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const numTrans = strId(r.NUMTRANSVENDA);
        const numNota = strId(r.NUMNOTA);
        const codCli = strId(r.CODCLI);
        if (!numTrans || !numNota || !codCli) continue;
        const cancelada = r.DTCANCEL !== null && r.DTCANCEL !== undefined && String(r.DTCANCEL).trim() !== '';
        saida.push({
          external_id: `SAI:${numTrans}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: !cancelada,
          cliente_external_id: codCli,
          vendedor_external_id: strId(r.CODUSUR),
          tipo: 'faturamento',
          numero: numNota.slice(0, 40),
          serie: textoLimpo(r.SERIE, 10),
          emitida_em: timestampOracleParaUtc(r.DTSAIDA ?? r.DTEMISSAO, ctx.fuso, ctx.agora),
          total_cents: decimalOracleParaCentavos(r.VLTOTAL as string | number) ?? 0,
          quantidade_itens: Math.max(0, numInt(r.NUMITENS) ?? 0),
          cancelada,
          forma_pagamento: textoLimpo(r.CODCOB, 120),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'nota', registros: saida });
      break;
    }

    case 'Nfent': {
      const saida: Record<string, unknown>[] = [];
      for (const r of registros) {
        const numTrans = strId(r.NUMTRANSENT);
        const numNota = strId(r.NUMNOTA);
        const codCli = strId(r.CODCLI);
        if (!numTrans || !numNota || !codCli) continue;
        const cancelada = r.DTCANCEL !== null && r.DTCANCEL !== undefined && String(r.DTCANCEL).trim() !== '';
        saida.push({
          external_id: `ENT:${numTrans}`,
          alterado_em: alteradoDe(r, ctx),
          ativo: !cancelada,
          cliente_external_id: codCli,
          vendedor_external_id: strId(r.CODUSUR),
          tipo: 'devolucao',
          numero: numNota.slice(0, 40),
          serie: textoLimpo(r.SERIE, 10),
          emitida_em: timestampOracleParaUtc(r.DTENT ?? r.DTEMISSAO, ctx.fuso, ctx.agora),
          total_cents: decimalOracleParaCentavos(r.VLTOTAL as string | number) ?? 0,
          quantidade_itens: Math.max(0, numInt(r.NUMITENS) ?? 0),
          cancelada,
          nf_origem_numero: textoLimpo(r.NUMNOTADEVOL, 40),
          nf_origem_serie: textoLimpo(r.SERIEDEVOL, 10),
        });
      }
      if (saida.length > 0) lotes.push({ entidade: 'nota', registros: saida });
      break;
    }

    case 'HistoricosPedidosCapas':
    case 'HistoricosPedidosCortes': {
      for (const r of registros) {
        const numpedrca = numInt(r.NUMPEDRCA);
        if (numpedrca === null || numpedrca < 1) continue;
        const qtPedida = decimalOracleParaQuantidade(r.QT as string | number) ?? 0;
        const qtCortada = decimalOracleParaQuantidade(r.QTCORTADA as string | number) ?? 0;
        const itensCortados: ItemCortadoRetornoPedido[] = [];
        if (qtCortada > 0 && strId(r.CODPROD)) {
          itensCortados.push({
            sequencia: Math.max(1, numInt(r.NUMSEQ) ?? 1),
            produto_external_id: strId(r.CODPROD)!,
            quantidade_pedida: Math.max(qtPedida, qtCortada),
            quantidade_atendida: Math.max(0, Number((qtPedida - qtCortada).toFixed(4))),
            quantidade_cortada: qtCortada,
            motivo: sanitizarTextoSemPii(String(r.MOTIVOCORTE ?? 'Corte informado pelo ERP'), 300),
          });
        }
        const mapeado = mapearPosicaoPedidoErp(strId(r.POSICAO), {
          motivo: strId(r.MOTIVOBLOQUEIO ?? r.MOTIVOCORTE),
          temCorte: itensCortados.length > 0,
        });
        retornosHistorico.push({
          numpedrca,
          numped: strId(r.NUMPED),
          posicaoErp: strId(r.POSICAO),
          posicaoOperacional: mapeado.posicao_operacional,
          status: mapeado.status,
          itensCortados,
          ocorridoEm: timestampOracleParaUtc(r.DTFAT ?? r.DTULTALTER, ctx.fuso, ctx.agora),
        });
      }
      break;
    }

    default:
      // NotasSaidaItens, HistoricosPedidosItens ou passivos sem ação adicional
      break;
  }

  return { lotes, retornosHistorico };
}
