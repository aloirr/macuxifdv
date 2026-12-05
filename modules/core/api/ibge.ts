/**
 * Rotas IBGE do Core (`/v1/core/ibge/*`) — Frente B, paridade 1:1 FDV = Macuxi ERP:
 *  - `GET /v1/core/ibge/ufs` — lista as 27 UFs oficiais do Brasil;
 *  - `GET /v1/core/ibge/ufs/:uf/municipios` — municípios da UF (aceita sigla `AM` ou código IBGE `13`);
 *  - `GET /v1/core/ibge/municipios/:codigo/bairros` — bairros oficiais do Censo IBGE para o município
 *    (quando `tem_malha_bairros = false`, a tela libera digitação livre do bairro).
 *
 * Sem `superficie: 'bko'`: acessível tanto pelo BKO Web quanto pelo App (vendedor/promotor/admin).
 */
import { ErroNaoEncontrado, type RotaModulo } from '@macuxi/platform-sdk';
import {
  IbgeMunicipioParamSchema,
  IbgeUfParamSchema,
  ListaBairrosIbgeSchema,
  ListaMunicipiosIbgeSchema,
  ListaUfsIbgeSchema,
} from '../contracts';

export const rotasDeIbge: RotaModulo[] = [
  {
    metodo: 'GET',
    caminho: 'ibge/ufs',
    acao: 'carteira.ver',
    carteira: 'nao_se_aplica',
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const r = await db.query<{ codigo: string; sigla: string; nome: string }>(
          'select codigo, sigla, nome from core.uf_ibge where deleted_at is null order by sigla asc',
        );
        return ListaUfsIbgeSchema.parse({ itens: r.rows });
      }),
  },
  {
    metodo: 'GET',
    caminho: 'ibge/ufs/:uf/municipios',
    acao: 'carteira.ver',
    carteira: 'nao_se_aplica',
    params: IbgeUfParamSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const param = (ctx.params as { uf: string }).uf.trim().toUpperCase();
        const ehCodigo = /^[0-9]{2}$/.test(param);
        const ufRow = (
          await db.query<{ codigo: string; sigla: string }>(
            ehCodigo
              ? 'select codigo, sigla from core.uf_ibge where codigo = $1 and deleted_at is null limit 1'
              : 'select codigo, sigla from core.uf_ibge where sigla = $1 and deleted_at is null limit 1',
            [param],
          )
        ).rows[0];
        if (!ufRow) throw new ErroNaoEncontrado('UF_NAO_ENCONTRADA', 'UF IBGE não encontrada.');
        const muns = await db.query<{
          codigo: string;
          codigo_uf: string;
          uf: string;
          nome: string;
          tem_malha_bairros: boolean;
        }>(
          'select codigo, codigo_uf, uf, nome, tem_malha_bairros from core.municipio_ibge where codigo_uf = $1 and deleted_at is null order by nome asc',
          [ufRow.codigo],
        );
        return ListaMunicipiosIbgeSchema.parse({
          uf: ufRow.sigla,
          codigo_uf: ufRow.codigo,
          itens: muns.rows,
        });
      }),
  },
  {
    metodo: 'GET',
    caminho: 'ibge/municipios/:codigo/bairros',
    acao: 'carteira.ver',
    carteira: 'nao_se_aplica',
    params: IbgeMunicipioParamSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const codigo = (ctx.params as { codigo: string }).codigo.trim();
        const mun = (
          await db.query<{ codigo: string; tem_malha_bairros: boolean }>(
            'select codigo, tem_malha_bairros from core.municipio_ibge where codigo = $1 and deleted_at is null limit 1',
            [codigo],
          )
        ).rows[0];
        if (!mun) throw new ErroNaoEncontrado('MUNICIPIO_NAO_ENCONTRADO', 'Município IBGE não encontrado.');
        const bairros = mun.tem_malha_bairros
          ? (
              await db.query<{ codigo: string; codigo_municipio: string; nome: string }>(
                'select codigo, codigo_municipio, nome from core.bairro_ibge where codigo_municipio = $1 and deleted_at is null order by nome asc',
                [codigo],
              )
            ).rows
          : [];
        return ListaBairrosIbgeSchema.parse({
          codigo_municipio: mun.codigo,
          tem_malha_bairros: mun.tem_malha_bairros,
          itens: bairros,
        });
      }),
  },
];
