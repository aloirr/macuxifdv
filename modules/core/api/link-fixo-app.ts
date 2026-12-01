/**
 * T-0219 (ADR 0086, RN-CORE-67): link fixo e permanente do APK. `GET /v1/apps/baixar/:variante` é público (sem login, sem tenant, sem
 * licença, sem auditoria) e responde 302: para a loja (destino `loja`, sem tocar no bucket) ou para a URL assinada do APK vigente
 * (destino `apk`, lido do `ultimo.json` a cada clique). A URL nunca vai a log nem a auditoria; a API cuida de `no-store` e do limite.
 */
import {
  ErroHttpModulo,
  erroArmazenamentoIndisponivel,
  type ContextoBase,
  type ContextoPublico,
  type ModuloId,
  type RedirecionamentoPublico,
  type RotaPublica,
  type ServicoPacotes,
  type VarianteApp,
} from '@macuxi/platform-sdk';
import { z } from 'zod';
import { CODIGO_APP_NAO_ENCONTRADO, CODIGO_APP_SEM_PACOTE } from '../contracts';
import { destinoDoLinkFixo, LIMITE_LINK_FIXO_APP, podeBaixarApp, varianteDoLinkFixo } from '../domain';

/** RN-CORE-67: a licença é da EMPRESA (tenant_modulo), só para a página Apps decidir o motivo `APP_SEM_LICENCA`. */
export async function empresaPodeBaixarApp(ctx: ContextoBase, variante: VarianteApp): Promise<boolean> {
  const ativos = await ctx.comTenant(async (db) => (await db.query<{ modulo: ModuloId }>('select modulo from plataforma.tenant_modulo where ativo and deleted_at is null')).rows.map((r) => r.modulo));
  return podeBaixarApp(variante, ativos);
}

/** RN-CORE-67: URL assinada curta do APK vigente (lê o `ultimo.json` a cada chamada). Sem licença e sem auditoria. Sem S3 = 503; sem pacote = 404. */
export async function assinarApkVigente(pacotes: ServicoPacotes | undefined, variante: VarianteApp) {
  if (!pacotes) throw erroArmazenamentoIndisponivel();
  const link = await pacotes.linkDoUltimo(variante);
  if (!link) throw new ErroHttpModulo(404, CODIGO_APP_SEM_PACOTE, 'O app ainda não foi publicado.');
  return { ...link, variante };
}

export async function redirecionarAoApk(ctx: ContextoPublico): Promise<RedirecionamentoPublico> {
  const variante = varianteDoLinkFixo((ctx.params as { variante: string }).variante);
  if (variante === null) throw new ErroHttpModulo(404, CODIGO_APP_NAO_ENCONTRADO, 'Não há app neste endereço.');
  const destino = destinoDoLinkFixo(variante, ctx.destinosApp?.[variante]);
  if (destino === null) throw new Error('Destino do link fixo do app inválido.'); // a API já recusou na subida; aqui é só a revalidação (vira 500 sem detalhe)
  if (destino.tipo === 'loja') return { local: destino.url };
  return { local: (await assinarApkVigente(ctx.pacotes, variante)).url };
}

export const rotaLinkFixoApp: RotaPublica = {
  metodo: 'GET',
  caminho: 'apps/baixar/:variante',
  redireciona: true,
  params: z.object({ variante: z.string().max(20) }).strict(),
  limite: { ...LIMITE_LINK_FIXO_APP, chave: (e) => (e.params as { variante: string }).variante },
  executar: (ctx) => redirecionarAoApk(ctx),
};
