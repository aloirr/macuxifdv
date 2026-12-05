/**
 * Cliente novo no ERP (RF-CORE-10; RN-CORE-16, RN-CORE-78, RN-CORE-79, RN-INT-22; ADR 0069): pré-cadastro idempotente pelo id, pela
 * função compartilhada com o push e a correção do BKO (`gravarPreCadastro`, em pre-cadastro-receber.ts), e a consulta que o Hub usa para
 * buscar os pendentes sem código, com a revisão e o hash dos dados dela (o código do ERP volta pelo evento de retorno do Hub). Colunas das
 * migrações 0095, 0097 e 0098 (banco-dados).
 */
import { implementarConsulta, type RotaModulo } from '@macuxi/platform-sdk';
import { type z } from 'zod';
import {
  CONSULTA_CLIENTES_PRE_CADASTRO_SEM_ERP,
  PreCadastroClienteSaidaSchema,
  PreCadastroClienteSchema,
  type ClientePreCadastroParaErp,
  type ClientesPreCadastroSemErpSaida,
} from '../contracts';
import { gravarPreCadastro, hashPreCadastro } from './pre-cadastro-receber';

export const rotasDeClienteCadastro: RotaModulo[] = [
  {
    // Idempotente pelo id do corpo: repetir devolve o cliente existente com `ja_existia: true`, sem regravar. Com `revisao_base`, corrige o recusado.
    // RN-CORE-04: cliente novo não tem carteira; a correção e o id existente conferem a carteira em `gravarPreCadastro` (403 FORA_DA_CARTEIRA).
    metodo: 'POST',
    caminho: 'clientes/pre-cadastro',
    acao: 'cliente.pre_cadastrar',
    carteira: 'filtrar_no_dominio',
    corpo: PreCadastroClienteSchema,
    status: 200,
    executar: (ctx) =>
      ctx.comTenant(async (db, tx) => PreCadastroClienteSaidaSchema.parse(await gravarPreCadastro(db, tx, ctx, ctx.corpo as z.infer<typeof PreCadastroClienteSchema>))),
  },
];

/** RN-INT-22: o Hub lê os pré-cadastros pendentes sem código do ERP, em ordem de chegada, paginados por `depois_de` (id do último recebido). */
export const consultaClientesPreCadastroSemErp = implementarConsulta(CONSULTA_CLIENTES_PRE_CADASTRO_SEM_ERP, async (entrada, ctx): Promise<ClientesPreCadastroSemErpSaida> => {
  const valores: unknown[] = [];
  const param = (v: unknown) => `$${valores.push(v)}`;
  const depois = entrada.depois_de ? `and (c.created_at, c.id) > (select created_at, id from core.cliente where id = ${param(entrada.depois_de)})` : '';
  const r = await ctx.db.query<
    Omit<ClientePreCadastroParaErp, 'recebido_em' | 'hash' | 'endereco_principal' | 'endereco_cobranca' | 'endereco_entrega'> & {
      recebido_em: Date | string;
      filial_id: string | null;
    }
  >(
    `select c.id as cliente_id, c.created_at as recebido_em, coalesce(c.revisao_cadastro, 1) as revisao, c.codigo_fdv, c.filial_id, c.razao_social, c.nome_fantasia, c.documento, c.inscricao_estadual, c.porte, c.telefone, c.email,
            c.logradouro, c.numero, null::text as complemento, c.bairro, c.cidade, c.uf, c.codigo_uf, c.codigo_municipio, c.cep,
            c.latitude::float8 as latitude, c.longitude::float8 as longitude, f.external_id as filial_external_id,
            (select u.external_id from (select corrigido_por, corrigido_por_perfil from core.cliente_pre_cadastro_tentativa t where t.cliente_id = c.id and t.deleted_at is null order by t.revisao, t.created_at limit 1) p
              join core.usuario u on u.id = p.corrigido_por and u.deleted_at is null where p.corrigido_por_perfil = 'vendedor') as vendedor_external_id
       from core.cliente c left join core.filial f on f.id = c.filial_id and f.deleted_at is null
      where c.external_id is null and c.status_cadastro = 'pendente' and c.deleted_at is null ${depois}
      order by c.created_at, c.id limit ${param(entrada.limite + 1)}`,
    valores,
  );
  const fatia = r.rows.slice(0, entrada.limite);
  const ids = fatia.map((x) => x.cliente_id);
  const enderecosPorCliente = new Map<string, Partial<Pick<ClientePreCadastroParaErp, 'endereco_principal' | 'endereco_cobranca' | 'endereco_entrega'>>>();
  if (ids.length > 0) {
    const ends = await ctx.db.query<{
      cliente_id: string;
      tipo: string;
      codigo_uf: string | null;
      uf: string;
      codigo_municipio: string | null;
      cidade: string;
      bairro: string | null;
      cep: string | null;
      logradouro: string;
      numero: string | null;
      complemento: string | null;
    }>(
      `select cliente_id, tipo, codigo_uf, uf, codigo_municipio, cidade, bairro, cep, logradouro, numero, complemento
         from core.cliente_endereco
        where cliente_id = any($1::uuid[]) and deleted_at is null and ativo`,
      [ids],
    );
    for (const e of ends.rows) {
      const atual = enderecosPorCliente.get(e.cliente_id) ?? {};
      const bloco = {
        codigo_uf: e.codigo_uf,
        uf: e.uf,
        codigo_municipio: e.codigo_municipio,
        municipio: e.cidade,
        cidade: e.cidade,
        bairro: e.bairro,
        cep: e.cep,
        logradouro: e.logradouro,
        numero: e.numero,
        complemento: e.complemento,
      };
      if (e.tipo === 'principal') atual.endereco_principal = bloco;
      else if (e.tipo === 'cobranca') atual.endereco_cobranca = bloco;
      else if (e.tipo === 'entrega') atual.endereco_entrega = bloco;
      enderecosPorCliente.set(e.cliente_id, atual);
    }
  }
  // ADR 0069 §C: o hash é o dos dados atuais, que são os da revisão atual; sai só para o Hub, nunca a log. O Código FDV, o vendedor_external_id e o porte ficam fora do hash.
  const pagina = fatia.map(({ filial_id, recebido_em, codigo_fdv, vendedor_external_id, porte, ...l }) => ({
    ...l,
    ...(porte ? { porte } : {}),
    ...(enderecosPorCliente.get(l.cliente_id) ?? {}),
    codigo_fdv,
    vendedor_external_id,
    recebido_em: new Date(recebido_em).toISOString(),
    hash: hashPreCadastro({ ...l, filial_id }),
  }));
  return { clientes: pagina, proximo: r.rows.length > entrada.limite ? pagina[pagina.length - 1]!.cliente_id : null };
});
