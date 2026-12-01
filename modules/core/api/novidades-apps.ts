/**
 * `GET apps/novidades` (T-0218, RN-CORE-67): changelog dos apps (arquivo versionado `novidades-apps.json`) e, por app, a versão vigente
 * (a mesma fonte do 426: `ctx.versaoApp.publicada`) com o motivo e, só para quem tem `app.baixar` com o app licenciado e publicado, o link
 * fixo (T-0219). Qualquer perfil do BKO lê. Não gera link nem audita. Arquivo inválido derruba o carregamento do módulo (falha fechada).
 */
import { pode, URL_API_PUBLICA_PADRAO, VARIANTES_APP, type ContextoRota, type RotaModulo } from '@macuxi/platform-sdk';
import { NovidadesAppsArquivoSchema, NovidadesAppsRespostaSchema, type NovidadesAppsResposta } from '../contracts';
import { linkDoAppNaPagina, motivoDoApp, versoesVisiveis, type VigentesDosApps } from '../domain';
import { empresaPodeBaixarApp } from './link-fixo-app';
import dados from './novidades-apps.json';

export const NOVIDADES_APPS = NovidadesAppsArquivoSchema.parse(dados);

export const rotaNovidadesApps: RotaModulo = {
  metodo: 'GET',
  caminho: 'apps/novidades',
  superficie: 'bko',
  carteira: 'nao_se_aplica',
  semCache: true,
  executar: async (ctx: ContextoRota): Promise<NovidadesAppsResposta> => {
    const podeBaixar = pode(ctx.usuario.perfis, 'app.baixar');
    const vigentes: VigentesDosApps = {};
    const apps = [];
    for (const variante of VARIANTES_APP) {
      const publicada = (await ctx.versaoApp?.publicada(variante)) ?? null;
      vigentes[variante] = publicada?.versao ?? null;
      // Quem não administra não fica sabendo de licença: nem consulta.
      const licenciado = podeBaixar ? await empresaPodeBaixarApp(ctx, variante) : false;
      const motivo = motivoDoApp({ podeBaixar, licenciado, versao: vigentes[variante] ?? null });
      apps.push({ variante, versao: vigentes[variante] ?? null, publicada_em: publicada?.publicada_em ?? null, motivo, link: linkDoAppNaPagina({ variante, motivo, urlApiPublica: ctx.urlApiPublica ?? URL_API_PUBLICA_PADRAO }) });
    }
    return NovidadesAppsRespostaSchema.parse({ apps, versoes: versoesVisiveis(NOVIDADES_APPS.versoes, vigentes) });
  },
};

export const rotasDeNovidadesApps: RotaModulo[] = [rotaNovidadesApps];
