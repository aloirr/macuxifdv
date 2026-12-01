/**
 * Expurgo dos bytes dos arquivos descartados × Postgres real (T-0200, RN-CORE-81; desenho fotos-cliente §4.3; migrações 0110 e 0121).
 * Papel `macuxi_worker` (as funções da 0110 são só dele): remove o original e a miniatura dos descartados da foto do cliente
 * e, desde a 0121 (T-0221, RN-CORE-97 e), da foto do perfil do usuário anonimizado,
 * marca `bytes_removidos_em` e não toca no arquivo vivo, no de outro módulo nem no apagado só pelo "zerar dados" (`deleted_at`
 * sem `descartado_em`). Sem a 0110 no banco o teste pula (o worker
 * também não liga o laço).
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarArmazenamentoEmMemoria } from '../src/arquivos';
import { expurgarArquivos, SQL_EXISTE_EXPURGO_ARQUIVOS } from '../src/expurgo-arquivos';

const A = DOIS_TENANTS.A;
const SHA = 'a'.repeat(64);

describe.skipIf(semBanco())('expurgo de arquivos × Postgres (T-0200, RN-CORE-81)', () => {
  let admin: pg.Client;
  let poolWorker: pg.Pool;
  let com0110 = false;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    const urlWorker = banco().urlWorker;
    if (!urlWorker) throw new Error('banco de teste sem urlWorker (MACUXI_PG_WORKER_SENHA)');
    poolWorker = new pg.Pool({ connectionString: urlWorker, max: 2 });
    com0110 = Boolean((await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_ARQUIVOS)).rows[0]?.ok);
  });
  afterAll(async () => {
    await admin?.end();
    await poolWorker?.end();
  });

  async function arquivo(o: {
    modulo: string;
    finalidade: string;
    entidade: string;
    descartado: boolean;
    soApagado?: boolean;
  }): Promise<{ id: string; chave: string }> {
    const id = randomUUID();
    const chave = `${A.tenantId}/${o.modulo}/2026-11/${id}.jpg`;
    await admin.query(
      `insert into plataforma.arquivo (id, tenant_id, modulo, finalidade, entidade, entidade_id, enviado_por, situacao, sha256,
                                       tamanho_bytes, recebido_em, chave_armazenamento, deleted_at, descartado_em)
       values ($1, $2, $3, $4, $5, $6, $7, 'recebido', $8, 10, now(), $9, case when $10 or $11 then now() end, case when $10 then now() end)`,
      [id, A.tenantId, o.modulo, o.finalidade, o.entidade, randomUUID(), A.usuarios.vendedor1, SHA, chave, o.descartado, o.soApagado ?? false],
    );
    return { id, chave };
  }
  const miniatura = (chave: string) => chave.replace(/\.jpg$/, '.m320.jpg');
  const removidosEm = async (id: string) =>
    (await admin.query<{ bytes_removidos_em: Date | null }>('select bytes_removidos_em from plataforma.arquivo where id = $1', [id])).rows[0]
      ?.bytes_removidos_em ?? null;

  it('RN-CORE-81: remove original e miniatura dos descartados da foto do cliente e marca bytes_removidos_em; o resto fica', async (ctx) => {
    if (!com0110) ctx.skip();
    const arm = criarArmazenamentoEmMemoria();
    const descartado = await arquivo({ modulo: 'core', finalidade: 'pdv', entidade: 'cliente_foto', descartado: true });
    const vivo = await arquivo({ modulo: 'core', finalidade: 'pdv', entidade: 'cliente_foto', descartado: false });
    const outroModulo = await arquivo({ modulo: 'vendedor', finalidade: 'comprovante', entidade: 'pedido', descartado: true });
    const semMiniatura = await arquivo({ modulo: 'core', finalidade: 'pdv', entidade: 'cliente_foto', descartado: true });
    // apagado só pelo "zerar dados" (0100): deleted_at sem descartado_em; os bytes ficam
    const zerado = await arquivo({ modulo: 'core', finalidade: 'pdv', entidade: 'cliente_foto', descartado: false, soApagado: true });
    for (const a of [descartado, vivo, outroModulo, semMiniatura, zerado]) await arm.gravar(a.chave, new Uint8Array([1]));
    for (const a of [descartado, vivo, outroModulo, zerado]) await arm.gravar(miniatura(a.chave), new Uint8Array([2]));

    // outros testes podem ter deixado descartados no mesmo banco: esvazia a fila (cada rodada tira um lote)
    for (let i = 0; i < 20; i++) if ((await expurgarArquivos(poolWorker, arm)).removidos === 0) break;

    const chaves = arm.chaves();
    expect(chaves).not.toContain(descartado.chave);
    expect(chaves).not.toContain(miniatura(descartado.chave));
    expect(chaves).not.toContain(semMiniatura.chave); // miniatura inexistente conta como removida
    expect(chaves).toEqual(
      expect.arrayContaining([vivo.chave, miniatura(vivo.chave), outroModulo.chave, miniatura(outroModulo.chave), zerado.chave, miniatura(zerado.chave)]),
    );
    expect(await removidosEm(descartado.id)).not.toBeNull();
    expect(await removidosEm(semMiniatura.id)).not.toBeNull();
    expect(await removidosEm(vivo.id)).toBeNull();
    expect(await removidosEm(outroModulo.id)).toBeNull();
    expect(await removidosEm(zerado.id)).toBeNull();

    // a próxima rodada não pega de novo o que já saiu
    expect(await expurgarArquivos(poolWorker, arm)).toEqual({ removidos: 0, falhas: 0 });
  });

  it('RN-CORE-97 e: a foto do perfil do usuário anonimizado (0121) perde os bytes; a foto só trocada fica', async (ctx) => {
    if (!com0110) ctx.skip();
    const arm = criarArmazenamentoEmMemoria();
    // anonimizarUsuario (modules/core/api/conta-exclusao.ts) grava deleted_at e descartado_em; a troca de foto, só deleted_at
    const anonimizado = await arquivo({ modulo: 'core', finalidade: 'avatar', entidade: 'usuario_avatar', descartado: true });
    const trocado = await arquivo({ modulo: 'core', finalidade: 'avatar', entidade: 'usuario_avatar', descartado: false, soApagado: true });
    for (const a of [anonimizado, trocado]) {
      await arm.gravar(a.chave, new Uint8Array([1]));
      await arm.gravar(miniatura(a.chave), new Uint8Array([2]));
    }
    for (let i = 0; i < 20; i++) if ((await expurgarArquivos(poolWorker, arm)).removidos === 0) break;

    const chaves = arm.chaves();
    expect(chaves).not.toContain(anonimizado.chave);
    expect(chaves).not.toContain(miniatura(anonimizado.chave));
    expect(chaves).toEqual(expect.arrayContaining([trocado.chave, miniatura(trocado.chave)]));
    expect(await removidosEm(anonimizado.id)).not.toBeNull();
    expect(await removidosEm(trocado.id)).toBeNull();
  });

  it('RN-CORE-81: falha no armazenamento deixa a linha para o próximo laço', async (ctx) => {
    if (!com0110) ctx.skip();
    const a = await arquivo({ modulo: 'core', finalidade: 'pdv', entidade: 'cliente_foto', descartado: true });
    const fora = { remover: async () => Promise.reject(new Error('rede fora')) };
    for (let i = 0; i < 20; i++) if ((await expurgarArquivos(poolWorker, fora)).removidos === 0) break;
    expect(await removidosEm(a.id)).toBeNull();
    const arm = criarArmazenamentoEmMemoria();
    for (let i = 0; i < 20; i++) if ((await expurgarArquivos(poolWorker, arm)).removidos === 0) break;
    expect(await removidosEm(a.id)).not.toBeNull();
  });
});
