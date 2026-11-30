/**
 * Banco efêmero com a fixture completa dos testes e SEM o core.usuario_email_global_uk da 0111 (ADR 0078, RN-CORE-32): a base
 * de antes da regra "1 usuário = 1 empresa". Só para os casos das sa_* do portal que montam o mesmo e-mail de admin em várias
 * empresas: as sa_* não mudaram com a 0111 (ADR 0078 D1) e seguem cobertas. O banco compartilhado fica com o índice.
 */
import { criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { agoraDaFixture } from './estado';
import { carregarFixtureDosTestes } from './fixture-treinamento';

export async function bancoSemEmailGlobal(): Promise<BancoDeTeste> {
  return criarBancoDeTeste({
    preparar: async (c) => {
      await carregarFixtureDosTestes(c, { agora: agoraDaFixture() });
      await c.query('drop index core.usuario_email_global_uk');
    },
  });
}
