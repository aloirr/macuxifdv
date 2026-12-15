/** RN-CAT-09 e RN-CAT-11: o motor e o SQLite anteriores já gravam as linhas de pull em JSON. */
import { FilialSyncSchema, ProdutoSyncSchema } from '@macuxi/core/contracts';
import { criarArmazenamentoSqlite, criarMotorSync, criarRegistroSync, criarServidorSyncSimulado, defineModule, definirEntidadeSync } from '@macuxi/platform-sdk';
import { criarDriverNode } from '@macuxi/platform-sdk/sqlite-node';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { entidadesSyncCatalogo } from '../../../../tests/modulos/apoio/entidades-catalogo';
import { ProdutoConteudoSyncSchema, ProdutoReferenciaSyncSchema, TextosProdutoSaidaSchema } from '../../contracts';
import { migracoesAparelho } from '../../db/aparelho';
import { textosParaConsulta } from '../../domain/busca-consulta';
import { manifest } from '../../manifest';
import { INDICE_BUSCA_CATALOGO } from '../indice';
import { fichaLocal, produtosLocais } from './local';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = { updated_at: '2026-12-01T12:00:00.000000Z', deleted_at: null, external_id: null };
const produto = { ...base, id: id(1), sku: 'F1', nome: 'Filtro', marca: 'Marca', categoria: 'Peças', unidade: 'UN', ativo: true, ean: null };
const aplicacao = 'Gol 1.0 '.repeat(2498) + ' Corsa 2010 Flex';
const conteudo = { ...base, id: id(2), produto_id: produto.id, aplicacao, descricao: null, argumentos: [], faq: [], etiquetas: [], campanha: false };
const referencias = Array.from({ length: 32 }, (_, i) => ({
  ...base, id: id(100 - i), produto_id: produto.id, ordem: i + 1,
  marca_id: i === 2 || i === 31 ? null : id(i === 1 ? 4 : 3),
  marca_nome: i === 2 || i === 31 ? null : i === 1 ? 'Segunda' : 'Outra',
  codigo: i < 3 ? 'ALTX1' : `ALTX${i + 1}`,
}));

describe('RN-CAT-09 e RN-CAT-11: compatibilidade do pull e leitura offline', () => {
  it.each(['anterior', 'atual'])('sincroniza em várias páginas com o contrato %s, sem perder o fim da aplicação ou a 32ª referência', async (versao) => {
    const core = defineModule({ id: 'core', versao: '1.0.0', perfis: ['vendedor'], sync: ['produto', 'filial'] });
    const registro = criarRegistroSync([core, manifest]);
    registro.registrar(definirEntidadeSync({ nome: 'produto', modulo: 'core', direcao: 'pull', conflito: 'servidor_vence', schema: ProdutoSyncSchema }));
    registro.registrar(definirEntidadeSync({ nome: 'filial', modulo: 'core', direcao: 'pull', conflito: 'servidor_vence', schema: FilialSyncSchema }));
    const antigos = new Map<string, z.ZodTypeAny>([
      ['produto_conteudo', ProdutoConteudoSyncSchema.extend({ aplicacao: z.string().max(2000).nullish() })],
      ['produto_referencia', ProdutoReferenciaSyncSchema.extend({ marca_id: z.string().uuid(), ordem: z.number().int().min(1).max(3) })],
    ]);
    for (const def of entidadesSyncCatalogo()) {
      const schema = versao === 'anterior' ? antigos.get(def.nome) ?? def.schema : def.schema;
      registro.registrar({ ...def, schema });
    }
    // O contrato antigo recusaria validação individual. O motor usa esse schema apenas no push.
    expect(aplicacao).toHaveLength(20_000);
    expect(registro.entidade('produto_conteudo')!.schema.safeParse(conteudo).success).toBe(versao === 'atual');
    expect(registro.entidade('produto_referencia')!.schema.safeParse(referencias[31]).success).toBe(versao === 'atual');
    expect(registro.entidade('produto_referencia')!.schema.safeParse({ ...referencias[31], ordem: 1 }).success).toBe(versao === 'atual');
    const armazenamento = criarArmazenamentoSqlite(criarDriverNode(':memory:'), {
      entidades: registro.entidadesAtivas(['core', 'catalogo']),
      migracoesModulos: { catalogo: migracoesAparelho },
      indicesBusca: [INDICE_BUSCA_CATALOGO],
    });
    const servidor = criarServidorSyncSimulado(registro, {
      modulosAtivos: ['core', 'catalogo'], tamanhoPagina: 7,
      linhas: { produto: [produto], produto_conteudo: [conteudo], produto_referencia: referencias },
    });
    const motor = criarMotorSync({ registro, armazenamento, transporte: servidor });
    await motor.aplicarModulosAtivos(['core', 'catalogo']);
    expect(await motor.sincronizar()).toBe(true);
    servidor.online = false;
    expect(await motor.linhas('produto_referencia')).toHaveLength(32);
    expect((await motor.linhas('produto_conteudo'))[0]).toMatchObject({ aplicacao });
    expect(await motor.buscar(INDICE_BUSCA_CATALOGO.id, { grupos: [['altx32'], ['corsa']], prefixoNoUltimo: false })).toEqual([expect.objectContaining({ chave: produto.id })]);
    // Mesmo quando os dados chegaram antes da atualização, os novos leitores aproveitam a base existente.
    const itens = textosParaConsulta(await produtosLocais(motor), [produto.id]);
    const [item] = TextosProdutoSaidaSchema.parse({ itens }).itens;
    expect(item?.referencias.map((r) => r.codigo)).toEqual(referencias.map((r) => r.codigo));
    expect(item?.referencias.slice(0, 3).map((r) => [r.codigo, r.marca_id])).toEqual([['ALTX1', id(3)], ['ALTX1', id(4)], ['ALTX1', null]]);
    expect(item?.referencias[31]).toEqual({ marca_id: null, marca_nome: '', codigo: 'ALTX32' });
    expect(item?.aplicacao).toBe(aplicacao);
    for (const perfil of ['vendedor', 'promotor', 'supervisor', 'gerente'] as const) {
      const ficha = await fichaLocal(motor, { perfil, parametros: {}, agora: base.updated_at, clienteId: null, produtoId: produto.id });
      expect(ficha?.catalogo?.referencias).toEqual(item?.referencias);
      expect(ficha?.catalogo?.aplicacao).toBe(aplicacao);
    }
  });
});
