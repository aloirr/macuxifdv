/**
 * T-0221 (Play Store, PS1), critérios 2 e 8, do lado do app (código puro do shell `apps/mobile/src/lib`, sem aparelho):
 * - critério 2: no canal `loja` o portão de atualização abre a página do app na Play Store (`market://` e, se falhar, a página
 *   web), nunca o link do APK; no canal `apk` (o padrão) nada muda: o link vem do `POST /v1/core/app/apk` e os textos são os de
 *   sempre (link permanente da T-0219);
 * - critério 8 (RN-CORE-13, "T2 sim"): o aviso em destaque aparece antes da janela de localização no Campo (vendedor e promotor) e
 *   no Gestão do supervisor; o gerente não vê; "Agora não" só adia (a localização segue exigida e o aviso volta no próximo pedido);
 *   o texto diz para que serve, quando coleta (app fechado, horário de trabalho) e tem o link para `/privacidade`.
 * Matriz e roteiro manual (aparelho real): docs/testes/T-0221.md.
 */
import { describe, expect, it, vi } from 'vitest';

import { portaoDoAvisoDeLocalizacao, TEXTOS_AVISO_LOCALIZACAO, URL_POLITICA_PRIVACIDADE } from '@/lib/aviso-localizacao';
import { canalDaConfig, downloadDoCanal, enderecosDaLoja, pacoteDoApp } from '@/lib/canal-loja';
import PACOTES_ANDROID from '@/lib/pacotes-android.json';
import { pedirAsQueFaltam, permissoesExigidas, permissoesLiberadas, type EstadoPermissao, type EstadosPermissoes, type PedidoDePermissao } from '@/lib/permissoes';
import { telaDaAtualizacao, TEXTOS_ATUALIZACAO_APP, textosDoPortao } from '@/lib/portao-atualizacao';
import { TEXTOS_EXCLUSAO_CONTA } from '@macuxi/core/contracts';
import { FRASE_GUARDA_LEGAL_CONTA } from '@macuxi/platform-sdk';
import { estadoDoPedido, itemDoPedidoDeExclusao, podePedirExclusao, textoDoPedido } from '../../modules/core/app/lib/conta-exclusao';
import { TEXTOS_EXCLUIR_CONTA } from '../../apps/web/lib/excluir-conta';

// ------------------------------------------------------------------------------------------------ critério 2: canal loja × apk

const PRONTO = { modoSemSinal: false, temSessao: true, contagem: { pendentes: 0, naoAceitos: 0, rascunhos: 0, hrefRascunhos: null, pendenciasComErro: null }, envio: 'parado', link: 'parado', versao: '1.0.46' } as const;

describe('T-0221 critério 2 — canal do build no portão de atualização', () => {
  it.each(['campo', 'gestao'] as const)('loja (%s): o botão pede a página da Play Store do pacote do build, sem chamar o POST do APK', async (variante) => {
    const pacote = pacoteDoApp(null, variante);
    expect(pacote).toBe(PACOTES_ANDROID[variante]);
    const pedirLinkApk = vi.fn();
    const abertos: string[] = [];
    const d = downloadDoCanal('loja', pacote, { pedirLinkApk, abrirUrl: async (u) => void abertos.push(u) });
    const link = await d.pedirLink();
    expect(link).toEqual({ tipo: 'ok', url: `market://details?id=${pacote}` });
    await d.abrirNoNavegador((link as { url: string }).url);
    expect(abertos).toEqual([`market://details?id=${pacote}`]);
    expect(pedirLinkApk).not.toHaveBeenCalled();
  });

  it('loja: aparelho sem o app da Play (market:// falha) abre a página web; as duas falhando, o erro sobe ao portão', async () => {
    const pacote = PACOTES_ANDROID.campo;
    const [market, web] = enderecosDaLoja(pacote);
    expect(web).toBe(`https://play.google.com/store/apps/details?id=${pacote}`);
    const abertos: string[] = [];
    const d = downloadDoCanal('loja', pacote, {
      pedirLinkApk: vi.fn(),
      abrirUrl: async (u) => {
        abertos.push(u);
        if (u.startsWith('market://')) throw new Error('sem activity');
      },
    });
    await d.abrirNoNavegador(market);
    expect(abertos).toEqual([market, web]);
    const falha = downloadDoCanal('loja', pacote, { pedirLinkApk: vi.fn(), abrirUrl: () => Promise.reject(new Error('nada abre')) });
    await expect(falha.abrirNoNavegador(market)).rejects.toThrow('nada abre');
  });

  it('apk (padrão, link da T-0219): o link é o do POST do APK, passado ao navegador sem mudança; config sem canal = apk', async () => {
    expect(canalDaConfig({})).toBe('apk');
    expect(canalDaConfig(null)).toBe('apk');
    expect(canalDaConfig({ canal: 'outro' })).toBe('apk');
    expect(canalDaConfig({ canal: 'loja' })).toBe('loja');
    const pedirLinkApk = vi.fn(async () => ({ tipo: 'ok' as const, url: 'https://r2.exemplo/apk-assinado?x=1' }));
    const abertos: string[] = [];
    const d = downloadDoCanal('apk', PACOTES_ANDROID.campo, { pedirLinkApk, abrirUrl: async (u) => void abertos.push(u) });
    const link = await d.pedirLink();
    expect(link).toEqual({ tipo: 'ok', url: 'https://r2.exemplo/apk-assinado?x=1' });
    await d.abrirNoNavegador('https://r2.exemplo/apk-assinado?x=1');
    expect(abertos).toEqual(['https://r2.exemplo/apk-assinado?x=1']);
    expect(pedirLinkApk).toHaveBeenCalledTimes(1);
  });

  it('rótulo × canal: no apk o botão segue "Baixar a versão X.Y.Z" com a linha de sempre; na loja, "Atualizar na Play Store", sem linha, número de versão nem APK', () => {
    expect(textosDoPortao('apk')).toBe(TEXTOS_ATUALIZACAO_APP);
    const apk = telaDaAtualizacao({ ...PRONTO, canal: 'apk' });
    const semCanal = telaDaAtualizacao({ ...PRONTO });
    expect(apk).toEqual(semCanal);
    expect(apk.principal).toMatchObject({ rotulo: TEXTOS_ATUALIZACAO_APP.baixar('1.0.46'), acao: 'baixar' });
    expect(apk.principal.rotulo).toContain('1.0.46');
    const loja = telaDaAtualizacao({ ...PRONTO, canal: 'loja' });
    expect(loja.principal).toMatchObject({ rotulo: 'Atualizar na Play Store', acao: 'baixar' });
    // RD-4005: na loja o estado de baixar fica sem a linha de texto (o botão já diz o que fazer); no apk a linha segue
    expect(loja.texto).toBeNull();
    expect(apk.texto).toBe(TEXTOS_ATUALIZACAO_APP.textoBaixar);
    const textosLoja = JSON.stringify(textosDoPortao('loja'), (_k, v: unknown) => (typeof v === 'function' ? (v as (n: number) => string)(2) : v));
    expect(textosLoja).not.toMatch(/APK|Instale por cima|reinstal/i);
  });
});

// ------------------------------------------------------------------------------------------------ critério 8: aviso de localização

const OK: EstadoPermissao = { concedida: true, podePerguntar: true };
const FALTA: EstadoPermissao = { concedida: false, podePerguntar: true };
const tudoFaltando = (): EstadosPermissoes => ({ notificacoes: FALTA, localizacao: { duranteUso: FALTA, tempoTodo: FALTA }, camera: FALTA, galeria: FALTA });

/** Aparelho que aceita toda janela e um aviso com as respostas dadas; a linha do tempo junta janelas do Android e avisos. */
function aparelho(respostas: boolean[]) {
  let e = tudoFaltando();
  let aceito = false;
  const linha: string[] = [];
  const antes = portaoDoAvisoDeLocalizacao({
    aceito: () => aceito,
    marcarAceito: () => {
      aceito = true;
    },
    mostrar: async () => {
      const r = respostas.shift() ?? false;
      linha.push(r ? 'aviso:continuar' : 'aviso:agora-nao');
      return r;
    },
  });
  const pedir = async (p: PedidoDePermissao) => {
    linha.push(`${p.id}:${p.acao}`);
    if (p.id === 'localizacao') e = { ...e, localizacao: p.acao === 'pedir' ? { ...e.localizacao, duranteUso: OK } : { ...e.localizacao, tempoTodo: OK } };
    else e = { ...e, [p.id]: OK };
  };
  return { linha, rodar: (ids: Parameters<typeof pedirAsQueFaltam>[0]) => pedirAsQueFaltam(ids, async () => e, pedir, antes), estado: () => e };
}

const MATRIZ = [
  { variante: 'campo', cargo: 'vendedor', ve: true },
  { variante: 'campo', cargo: 'promotor', ve: true },
  { variante: 'gestao', cargo: 'supervisor', ve: true },
  { variante: 'gestao', cargo: 'gerente', ve: false },
] as const;

describe('T-0221 critério 8 — aviso em destaque da localização (RN-CORE-13) por app e cargo', () => {
  it.each(MATRIZ)('$variante / $cargo: aviso antes da janela de localização = $ve; "Continuar" abre as 2 janelas sem repetir o aviso', async ({ variante, cargo, ve }) => {
    const ids = permissoesExigidas(variante, cargo);
    expect(ids.includes('localizacao')).toBe(ve);
    const a = aparelho([true]);
    await a.rodar(ids);
    const avisos = a.linha.filter((x) => x.startsWith('aviso:'));
    expect(avisos).toEqual(ve ? ['aviso:continuar'] : []);
    if (ve) {
      const iAviso = a.linha.indexOf('aviso:continuar');
      expect(a.linha.indexOf('localizacao:pedir'), 'o aviso vem ANTES da janela do Android').toBeGreaterThan(iAviso);
      expect(a.linha).toContain('localizacao:pedir-tempo-todo');
      expect(a.estado().localizacao.tempoTodo.concedida).toBe(true);
    } else {
      expect(a.linha.some((x) => x.startsWith('localizacao'))).toBe(false);
    }
  });

  it.each(MATRIZ.filter((m) => m.ve))('$variante / $cargo: "Agora não" só adia — nenhuma janela de localização, as outras seguem, o app continua exigindo e o aviso volta no próximo pedido', async ({ variante, cargo }) => {
    const ids = permissoesExigidas(variante, cargo);
    const a = aparelho([false, true]);
    const depois = await a.rodar(ids);
    expect(a.linha.some((x) => x.startsWith('localizacao:'))).toBe(false);
    expect(permissoesLiberadas(variante, depois, ids), 'a localização segue exigida (RN-CORE-37)').toBe(false);
    for (const outra of ids.filter((x) => x !== 'localizacao')) expect(a.linha).toContain(`${outra}:pedir`);
    // próxima abertura (ou o botão da tela Permissões): o aviso aparece de novo, e com "Continuar" a janela abre
    await a.rodar(ids);
    expect(a.linha.filter((x) => x.startsWith('aviso:'))).toEqual(['aviso:agora-nao', 'aviso:continuar']);
    expect(a.estado().localizacao.tempoTodo.concedida).toBe(true);
  });

  it.each(['campo', 'gestao'] as const)('texto × regra (%s): para que serve, quando coleta (app fechado, horário de trabalho), link para /privacidade, "Continuar" e "Agora não"', (variante) => {
    const t = TEXTOS_AVISO_LOCALIZACAO[variante];
    expect(t.texto).toMatch(variante === 'campo' ? /^O Macuxi Campo coleta a localização/ : /^O Macuxi Gestão coleta a localização/);
    expect(t.texto).toMatch(/horário de trabalho/);
    expect(t.texto).toMatch(/app fechado/);
    expect(t.texto).toMatch(/trajeto/);
    if (variante === 'campo') expect(t.texto).toMatch(/check-in e o checkout/);
    // RD-4004: a garantia "Fora do horário de trabalho, nada é registrado" saiu
    expect(t.texto).not.toMatch(/Fora do horário/);
    expect(t.link).toBe('Política de privacidade');
    expect(new URL(URL_POLITICA_PRIVACIDADE).pathname).toBe('/privacidade');
    expect(URL_POLITICA_PRIVACIDADE.startsWith('https://')).toBe(true);
    expect([t.continuar, t.agoraNao]).toEqual(['Continuar', 'Agora não']);
    expect(t.passoSeguinte).toMatch(/Permitir o tempo todo/);
  });
});

// ------------------------------------------------------------------------------------------------ critério 4: tela do app e textos

describe('T-0221 critério 4 — "Excluir minha conta" no app (fila) e o texto da guarda legal (defeitos 1 e 3 do corretor)', () => {
  const id = '0f022100-0000-4000-8000-000000000001';

  it('defeito 1: sem sinal o pedido fica "na fila" e a tela NÃO diz "enviado ao administrador"; aceito pelo servidor, diz', () => {
    const item = itemDoPedidoDeExclusao(id);
    expect(item).toMatchObject({ id, entidade: 'conta_exclusao', payload: { id } });
    const naFila = estadoDoPedido([{ entidade: 'conta_exclusao', situacao: 'pendente', ultimo_erro: '' }], { id, pedido_em: '2026-11-30T22:00:00.000Z' });
    expect(naFila).toEqual({ tipo: 'na_fila' });
    expect(textoDoPedido(naFila)).toBe(TEXTOS_EXCLUSAO_CONTA.naFila);
    expect(textoDoPedido(naFila)).not.toMatch(/enviado/i);
    expect(podePedirExclusao(naFila), 'sem 2º pedido enquanto o 1º está na fila').toBe(false);
    const enviado = estadoDoPedido([], { id, pedido_em: '2026-11-30T22:00:00.000Z' });
    expect(textoDoPedido(enviado)).toBe(TEXTOS_EXCLUSAO_CONTA.enviado);
    const recusado = estadoDoPedido([{ entidade: 'conta_exclusao', situacao: 'falhou', ultimo_erro: TEXTOS_EXCLUSAO_CONTA.unicoAdmin }], null);
    expect(recusado).toEqual({ tipo: 'recusado', mensagem: TEXTOS_EXCLUSAO_CONTA.unicoAdmin });
  });

  it('defeito 3 (RN-CORE-97 f): a guarda legal cita pedidos, VISITAS, documentos fiscais e auditoria por 5 anos, e é a MESMA frase no app/BKO e na página pública', () => {
    for (const palavra of ['Pedidos', 'visitas', 'documentos fiscais', 'auditoria', '5 anos']) expect(FRASE_GUARDA_LEGAL_CONTA).toContain(palavra);
    expect(TEXTOS_EXCLUSAO_CONTA.guardaLegal).toBe(FRASE_GUARDA_LEGAL_CONTA);
    expect(TEXTOS_EXCLUIR_CONTA.guardaLegal).toBe(FRASE_GUARDA_LEGAL_CONTA);
    expect(TEXTOS_EXCLUIR_CONTA.pedir).toBe(TEXTOS_EXCLUSAO_CONTA.confirmar);
  });
});
