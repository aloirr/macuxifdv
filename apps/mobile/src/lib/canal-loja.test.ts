/**
 * T-0221 (Play Store): no canal `loja` o botão do portão abre a página do app na Play Store (`market://` e, se falhar, a
 * página web), sem `POST /v1/core/app/apk`; no canal `apk` segue o link temporário do APK. Portão real, contagem zerada.
 */
import { describe, expect, it, vi } from 'vitest';

import { canalDaConfig, downloadDoCanal, enderecosDaLoja, pacoteDoApp, type CanalBuild } from './canal-loja';
import { criarPortaoAtualizacao, telaDaAtualizacao, telaDoPortao, textosDoPortao, type ContagemAtualizacao } from './portao-atualizacao';
import PACOTES_ANDROID from './pacotes-android.json';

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
    expect(telaDoPortao(t.portao.estado(), '1.0.40', 'loja')).toMatchObject({
      estado: 'pronto',
      texto: null,
      principal: { rotulo: 'Atualizar na Play Store' },
    });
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
    expect(telaDoPortao(t.portao.estado(), '1.0.40', 'loja')).toMatchObject({
      estado: 'erro_link',
      linha: { texto: 'Não deu para abrir a Play Store.' },
    });
  });
});

describe('textos do portão por canal (revisão de UX C1, RD-4005)', () => {
  const base = { modoSemSinal: false, temSessao: true, envio: 'parado' as const, link: 'parado' as const, versao: '1.0.40' };
  const c = (x: Partial<ContagemAtualizacao>): ContagemAtualizacao => ({ ...ZERO, ...x });

  it('apk: sem mudança (reinstalar, instalar por cima, baixar a versão)', () => {
    const T = textosDoPortao('apk');
    expect(T.titulo).toBe('Versão desatualizada, reinstale para continuar.');
    expect(telaDaAtualizacao({ ...base, canal: 'apk', contagem: c({}) })).toMatchObject({
      texto: 'Instale por cima desta versão, sem desinstalar o app.',
      principal: { rotulo: 'Baixar a versão 1.0.40' },
    });
    expect(telaDaAtualizacao({ ...base, contagem: c({}) }).principal.rotulo).toBe('Baixar a versão 1.0.40');
    expect(T.erroLink).toBe('Não deu para preparar o download.');
  });

  it('loja: atualizar na Play Store, sem "reinstale", sem "Instale por cima" e sem número de versão', () => {
    const T = textosDoPortao('loja');
    expect(T.titulo).toBe('Versão desatualizada, atualize para continuar.');
    expect(T.erroLink).toBe('Não deu para abrir a Play Store.');
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({ pendentes: 1 }) }).texto).toBe(
      'Antes de atualizar, envie o que está neste aparelho. Não desinstale o app.',
    );
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({ naoAceitos: 1 }) }).texto).toBe(
      'Antes de atualizar, corrija ou descarte o item não aceito. Não desinstale o app.',
    );
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({ naoAceitos: 3 }) }).texto).toBe(
      'Antes de atualizar, corrija ou descarte 3 itens não aceitos. Não desinstale o app.',
    );
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({ rascunhos: 1, hrefRascunhos: '/m/pedidos' }) }).texto).toBe(
      'Antes de atualizar, envie ou descarte o rascunho. Não desinstale o app.',
    );
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({ rascunhos: 2, hrefRascunhos: '/m/pedidos' }) }).texto).toBe(
      'Antes de atualizar, envie ou descarte 2 rascunhos. Não desinstale o app.',
    );
    const pronto = telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({}) });
    // RD-4005: sem linha 3 no estado de baixar; o botão já diz o que fazer. No `apk` a linha continua.
    expect(pronto).toMatchObject({ texto: null, principal: { rotulo: 'Atualizar na Play Store', acao: 'baixar' } });
    expect(T.textoBaixar).toBeNull();
    expect(telaDaAtualizacao({ ...base, canal: 'loja', contagem: c({}), link: 'erro' })).toMatchObject({ estado: 'erro_link', texto: null });
    expect(telaDaAtualizacao({ ...base, contagem: c({}) }).texto).toBe(textosDoPortao('apk').textoBaixar);
    const todos = JSON.stringify(Object.values(T).map((v) => (typeof v === 'function' ? [(v as (n: number) => string)(1), (v as (n: number) => string)(2)] : v)));
    expect(todos).not.toMatch(/reinstal|Instale por cima|Baixar a versão/);
  });
});

describe('pacotes Android num lugar só (RD-4013)', () => {
  it('pacotes-android.json é a fonte do app.config.ts e do fallback da variante', () => {
    expect(PACOTES_ANDROID).toEqual({ campo: 'br.com.macuxi.campo', gestao: 'br.com.macuxi.gestao' });
    expect(pacoteDoApp(undefined, 'campo')).toBe(PACOTES_ANDROID.campo);
    expect(pacoteDoApp(undefined, 'gestao')).toBe(PACOTES_ANDROID.gestao);
  });
});
