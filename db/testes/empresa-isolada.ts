import type pg from 'pg';
import { comAdmin, criarBancoDeTeste } from '../src/banco-teste';
import { agoraDaFixture } from './estado';
import { carregarFixtureDosTestes } from './fixture-treinamento';
import { emTransacao } from './util';

// excluir_tenant disputa linhas da empresa com outros testes antes mesmo do ROLLBACK (40P01).
export async function comEmpresaIsolada(teste: (admin: pg.Client) => Promise<void>): Promise<void> {
  const banco = await criarBancoDeTeste({ preparar: (c) => carregarFixtureDosTestes(c, { agora: agoraDaFixture() }) });
  try {
    await comAdmin(banco.nome, (admin) => emTransacao(admin, null, () => teste(admin)));
  } finally {
    await banco.apagar();
  }
}
