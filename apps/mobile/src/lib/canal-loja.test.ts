/**
 * T-0221 (Play Store): no canal `loja` o botão do portão abre a página do app na Play Store (`market://` e, se falhar, a
 * página web), sem `POST /v1/core/app/apk`; no canal `apk` segue o link temporário do APK. Portão real, contagem zerada.
 */
import { describe, expect, it, vi } from 'vitest';

import { canalDaConfig, downloadDoCanal, enderecosDaLoja, pacoteDoApp, type CanalBuild } from './canal-loja';
import { criarPortaoAtualizacao, telaDoPortao } from './portao-atualizacao';

const URL_APK = 'https://pacotes.exemplo.com/campo/Campo-Oficial-v1.0.40.apk?assinatura=x';
const ZERO = { pendentes: 0, naoAceitos: 0, rascunhos: 0, hrefRascunhos: null, pendenciasComErro: null };

/** O portão como a plataforma o monta, com tudo em zero (o botão "Baixar a versão" na tela). */
function portaoNoCanal(canal: CanalBuild, pacote: string, abrirUrl: (url: string) => Promise<void> = async () => undefined) {
  const pedirLinkApk = vi.fn(async () => ({ tipo: 'ok' as const, url: URL_APK }));
  const abrir = vi.fn(abrirUrl);
  const portao = criarPortaoAtualizacao({
    temSessao: () => true,
    modoSemSinal: () => false,
    desligarModoSemSinal: async () => undefined,
    contar: async () => ZERO,
    enviar: async () => 'ok',
    ...downloadDoCanal(canal, pacote, { pedirLinkApk, abrirUrl: abrir }),
  });
  return { portao, pedirLinkApk, abrir };
}

describe('canalDaConfig e pacoteDoApp', () => {
  it('extra.canal "loja" = loja; ausente, vazio ou desconhecido = apk', () => {
    expect(canalDaConfig({ canal: 'loja' })).toBe('loja');
    expect(canalDaConfig({ canal: 'apk' })).toBe('apk');
    expect(canalDaConfig({})).toBe('apk');
    expect(canalDaConfig(undefined)).toBe('apk');
    expect(canalDaConfig({ canal: 'LOJA' })).toBe('apk');
  });
  it('o pacote do build ou, sem ele, o da variante', () => {
    expect(pacoteDoApp('br.com.macuxi.gestao', 'campo')).toBe('br.com.macuxi.gestao');
    expect(pacoteDoApp(undefined, 'campo')).toBe('br.com.macuxi.campo');
    expect(pacoteDoApp(null, 'gestao')).toBe('br.com.macuxi.gestao');
    expect(pacoteDoApp('não é pacote', 'gestao')).toBe('br.com.macuxi.gestao');
  });
  it('endereços da Play Store: market:// primeiro e a página web depois', () => {
    expect(enderecosDaLoja('br.com.macuxi.campo')).toEqual([
      'market://details?id=br.com.macuxi.campo',
      'https://play.google.com/store/apps/details?id=br.com.macuxi.campo',
    ]);
  });
});

describe('portão de atualização por canal', () => {
  it('apk: pede o link do APK à API e o abre no navegador', async () => {
    const t = portaoNoCanal('apk', 'br.com.macuxi.campo');
    await t.portao.entrar();
    await t.portao.baixar();
    expect(t.pedirLinkApk).toHaveBeenCalledTimes(1);
    expect(t.abrir).toHaveBeenCalledWith(URL_APK);
    expect(t.portao.estado().link).toBe('parado');
  });

  it('loja: abre market://details?id=<pacote> sem chamar o POST do APK', async () => {
    const t = portaoNoCanal('loja', 'br.com.macuxi.gestao');
    await t.portao.entrar();
    expect(telaDoPortao(t.portao.estado(), '1.0.40')).toMatchObject({ estado: 'pronto', principal: { rotulo: 'Baixar a versão 1.0.40' } });
    await t.portao.baixar();
    expect(t.pedirLinkApk).not.toHaveBeenCalled();
    expect(t.abrir.mock.calls).toEqual([['market://details?id=br.com.macuxi.gestao']]);
    expect(t.portao.estado().link).toBe('parado');
  });

  it('loja: sem app da Play Store para o market://, abre a página web da loja', async () => {
    const t = portaoNoCanal('loja', 'br.com.macuxi.campo', async (url) => {
      if (url.startsWith('market://')) throw new Error('No Activity found to handle Intent');
    });
    await t.portao.entrar();
    await t.portao.baixar();
    expect(t.pedirLinkApk).not.toHaveBeenCalled();
    expect(t.abrir.mock.calls).toEqual([['market://details?id=br.com.macuxi.campo'], ['https://play.google.com/store/apps/details?id=br.com.macuxi.campo']]);
    expect(t.portao.estado().link).toBe('parado');
  });

  it('loja: se nem a página web abrir, o portão mostra o erro do download', async () => {
    const t = portaoNoCanal('loja', 'br.com.macuxi.campo', async () => {
      throw new Error('sem navegador');
    });
    await t.portao.entrar();
    await t.portao.baixar();
    expect(t.abrir).toHaveBeenCalledTimes(2);
    expect(t.portao.estado()).toMatchObject({ link: 'erro', detalhe: 'sem navegador' });
    expect(telaDoPortao(t.portao.estado(), '1.0.40').estado).toBe('erro_link');
  });
});
