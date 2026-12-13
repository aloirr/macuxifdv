// Empacotada com esbuild. A API e os papéis são os do FDV. E-mail, Receita,
// geocodificação, push e arquivos externos não recebem credenciais nem destinos.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { criarModuloApiCore } from '@macuxi/core/api';
import { carregarDoisTenants, criarBancoDeTeste } from '@macuxi/db/teste';
import { createApp } from '../../../apps/api/src/app';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarModulosApi } from '../../../apps/api/src/modulos';
import { garantirFilialDosUsuarios } from '../../../tests/integracao/apoio/filial-usuario';

export async function criarApi(variante, senha) {
  const perfil = variante === 'campo' ? 'vendedor' : 'gerente';
  const email = perfil + '@example.invalid';
  const banco = await criarBancoDeTeste({
    preparar: async c => {
      await carregarDoisTenants(c, { senha });
      await garantirFilialDosUsuarios(c);
      const r = await c.query('update core.usuario set email = $1 where email = $2', [email, perfil + '@exemplo.com.br']);
      if (r.rowCount !== 1) throw new Error('Perfil fictício ausente.');
    },
  });
  const pool = new pg.Pool({ connectionString: banco.urlApp, max: 6 });
  const segredo = randomBytes(48).toString('hex');
  const core = criarModuloApiCore({ segredo: () => segredo });
  const modulos = criarModulosApi({ portal: null }).map(m => m.manifesto.id === 'core' ? core : m);
  const app = createApp({ banco: criarBancoApp(pool), modulos, arquivos: null, logger: false });
  await app.ready();
  return { app, email, async fechar() {
    await app.close();
    await pool.end();
    await banco.apagar();
  } };
}
