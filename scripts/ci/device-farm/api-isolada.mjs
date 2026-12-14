// Empacotada com esbuild. A API e os papéis são os do FDV. E-mail, Receita,
// geocodificação, push e arquivos externos não recebem credenciais nem destinos.
import { randomBytes } from 'node:crypto';
import { criarPermissoes, ROTA_APP_VERSAO } from '@macuxi/platform-sdk';
import { adaptadoresBloqueados, fonteIaVisual } from './ia-isolada.mjs';
import pg from 'pg';
import { criarModuloApiCore } from '@macuxi/core/api';
import { carregarDoisTenants, criarBancoDeTeste } from '@macuxi/db/teste';
import { createApp } from '../../../apps/api/src/app';
import { criarBancoApp } from '../../../apps/api/src/banco';
import { criarModulosApi } from '../../../apps/api/src/modulos';
import { garantirFilialDosUsuarios } from '../../../tests/integracao/apoio/filial-usuario';
import { contaIsolada, midiasLocais, prepararCenarios } from './dados-isolados.mjs';

export async function criarApi(variante, senha, perfil = variante === 'campo' ? 'vendedor' : 'gerente', iaVisual = false) {
  const conta = contaIsolada(variante, perfil);
  const midias = midiasLocais();
  const banco = await criarBancoDeTeste({
    preparar: async c => {
      await carregarDoisTenants(c, { senha });
      await garantirFilialDosUsuarios(c);
      await prepararCenarios(c, conta, midias);
    },
  });
  const pool = new pg.Pool({ connectionString: banco.urlApp, max: 6 });
  const segredo = randomBytes(48).toString('hex');
  const core = criarModuloApiCore({ segredo: () => segredo });
  const modulos = criarModulosApi({ portal: null }).map(m => m.manifesto.id === 'core' ? core : m);
  const podeCriar = criarPermissoes(modulos.map(m => m.manifesto)).pode('pedido.criar', {
    perfil, modulosAtivos: conta.modulos,
  });
  const app = createApp({
    banco: criarBancoApp(pool), modulos, arquivos: midias.arquivos, logger: false,
    chavesIa: null, adaptadoresIa: adaptadoresBloqueados,
    ...(iaVisual ? { fonteExecucaoIa: fonteIaVisual(perfil, podeCriar) } : {}),
    consultaCnpj: { consultar: async () => ({ resultado: 'nao_encontrado', cache: false, tentativas: [] }) },
    diagnosticosPortal: true, diagnosticosApp: true,
    // Aviso opcional nas primeiras 24 horas, sem hospedar APK ou acionar instalação.
    versoesApp: { [variante]: { variante, versao: '2.0.0', publicada_em: new Date().toISOString() } },
    urlApiPublica: 'https://127.0.0.1:18443',
  });
  // Na abertura o Android pode guardar a versão por cinco minutos. Só no
  // ensaio cada toque precisa chegar ao HTTPS para comprovar queda e retorno.
  app.addHook('onSend', async (req, reply, corpo) => {
    if (req.method === 'GET' && req.routeOptions.url === ROTA_APP_VERSAO && reply.statusCode === 200)
      reply.header('cache-control', 'no-store');
    return corpo;
  });
  app.get('/amostra.jpg', async (_req, reply) => reply.type('image/jpeg').send(midias.foto));
  await app.ready();
  return { app, ...conta, async fechar() {
    await app.close();
    await pool.end();
    await banco.apagar();
  } };
}
