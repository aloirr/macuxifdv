/**
 * T-0221, critério 8 (RN-CORE-13, "T2 sim" de 30/11/2026): aviso em destaque da localização antes da janela do Android.
 * - só antes de uma janela de localização ("durante o uso" ou "o tempo todo"), nunca antes das outras nem do "Abrir
 *   configurações";
 * - não aparece com "o tempo todo" já concedido nem para o gerente (no Gestão a localização é só do supervisor);
 * - "Continuar" vale para os 2 passos; "Agora não" adia a localização inteira e as outras janelas seguem;
 * - textos literais da `docs/design/loja-play/ficha.md` §4.2.
 */
import { describe, expect, it } from 'vitest';

import {
  pedirPeloBotao,
  portaoDoAvisoDeLocalizacao,
  precisaDoAvisoDeLocalizacao,
  TEXTOS_AVISO_LOCALIZACAO,
  URL_POLITICA_PRIVACIDADE,
} from './aviso-localizacao';
import {
  pedirAsQueFaltam,
  permissoesExigidas,
  permissoesLiberadas,
  telaDePermissoes,
  type EstadoPermissao,
  type EstadosPermissoes,
  type PedidoDePermissao,
} from './permissoes';

const OK: EstadoPermissao = { concedida: true, podePerguntar: true };
const FALTA: EstadoPermissao = { concedida: false, podePerguntar: true };
const NEGADA: EstadoPermissao = { concedida: false, podePerguntar: false };

function estados(o: Partial<{ notificacoes: EstadoPermissao; duranteUso: EstadoPermissao; tempoTodo: EstadoPermissao; camera: EstadoPermissao; galeria: EstadoPermissao }> = {}): EstadosPermissoes {
  return {
    notificacoes: o.notificacoes ?? FALTA,
    localizacao: { duranteUso: o.duranteUso ?? FALTA, tempoTodo: o.tempoTodo ?? FALTA },
    camera: o.camera ?? FALTA,
    galeria: o.galeria ?? FALTA,
  };
}

const aceitaTudo = (p: PedidoDePermissao, e: EstadosPermissoes): EstadosPermissoes => {
  if (p.id === 'localizacao') {
    return p.acao === 'pedir'
      ? { ...e, localizacao: { ...e.localizacao, duranteUso: OK } }
      : { ...e, localizacao: { ...e.localizacao, tempoTodo: OK } };
  }
  return { ...e, [p.id]: OK };
};

/** Aparelho e aviso simulados: a linha do tempo junta as janelas do Android e as vezes em que o aviso apareceu. */
function cenario(inicial: EstadosPermissoes, respostasDoAviso: boolean[]) {
  let e = inicial;
  let aceito = false;
  const linha: string[] = [];
  const portao = portaoDoAvisoDeLocalizacao({
    aceito: () => aceito,
    marcarAceito: () => {
      aceito = true;
    },
    mostrar: () => {
      const r = respostasDoAviso.shift() ?? false;
      linha.push(r ? 'aviso:continuar' : 'aviso:agora-nao');
      return Promise.resolve(r);
    },
  });
  return {
    linha,
    portao,
    aceito: () => aceito,
    rodar: (ids: readonly ReturnType<typeof permissoesExigidas>[number][]) =>
      pedirAsQueFaltam(
        ids,
        () => Promise.resolve(e),
        (p) => {
          linha.push(`${p.id}:${p.acao}`);
          e = aceitaTudo(p, e);
          return Promise.resolve();
        },
        portao,
      ),
  };
}

const campo = permissoesExigidas('campo');

describe('precisaDoAvisoDeLocalizacao (RN-CORE-13)', () => {
  it('só antes de uma janela de localização, enquanto falta "o tempo todo" e sem aceite nesta abertura', () => {
    const e = estados();
    expect(precisaDoAvisoDeLocalizacao({ id: 'localizacao', acao: 'pedir' }, e, false)).toBe(true);
    expect(precisaDoAvisoDeLocalizacao({ id: 'localizacao', acao: 'pedir-tempo-todo' }, estados({ duranteUso: OK }), false)).toBe(true);
    expect(precisaDoAvisoDeLocalizacao({ id: 'localizacao', acao: 'pedir' }, e, true)).toBe(false);
    for (const id of ['notificacoes', 'camera', 'galeria'] as const) {
      expect(precisaDoAvisoDeLocalizacao({ id, acao: 'pedir' }, e, false)).toBe(false);
    }
  });

  it('não aparece com "o tempo todo" já concedido nem no "Abrir configurações"', () => {
    expect(precisaDoAvisoDeLocalizacao({ id: 'localizacao', acao: 'pedir' }, estados({ duranteUso: OK, tempoTodo: OK }), false)).toBe(false);
    expect(precisaDoAvisoDeLocalizacao({ id: 'localizacao', acao: 'abrir-configuracoes' }, estados({ duranteUso: NEGADA }), false)).toBe(false);
  });
});

describe('aviso na abertura (pedirAsQueFaltam com o portão)', () => {
  it('Campo, 1ª abertura: o aviso vem antes da 1ª janela de localização, uma vez só para os 2 passos', async () => {
    const c = cenario(estados(), [true]);
    const final = await c.rodar(campo);
    expect(c.linha).toEqual([
      'notificacoes:pedir',
      'aviso:continuar',
      'localizacao:pedir',
      'localizacao:pedir-tempo-todo',
      'camera:pedir',
      'galeria:pedir',
    ]);
    expect(permissoesLiberadas('campo', final, campo)).toBe(true);
  });

  it('só falta o passo 2 ("durante o uso" já dado): o aviso vem antes do "Permitir o tempo todo"', async () => {
    const c = cenario(estados({ notificacoes: OK, duranteUso: OK, camera: OK, galeria: OK }), [true]);
    await c.rodar(campo);
    expect(c.linha).toEqual(['aviso:continuar', 'localizacao:pedir-tempo-todo']);
  });

  it('"Agora não" adia: nenhuma janela de localização, as outras seguem e a tela "Permissões" continua exigindo', async () => {
    const c = cenario(estados(), [false]);
    const final = await c.rodar(campo);
    expect(c.linha).toEqual(['notificacoes:pedir', 'aviso:agora-nao', 'camera:pedir', 'galeria:pedir']);
    expect(c.aceito()).toBe(false);
    expect(permissoesLiberadas('campo', final, campo)).toBe(false);
    const tela = telaDePermissoes('campo', final, 30, 0, campo);
    expect(tela.linhas.map((l) => l.id)).toEqual(['localizacao']);
    // o botão da tela passa de novo pelo aviso (adiar não é recusar)
    expect(precisaDoAvisoDeLocalizacao(tela.botao!, final, c.aceito())).toBe(true);
  });

  it('localização já concedida: nenhum aviso', async () => {
    const c = cenario(estados({ duranteUso: OK, tempoTodo: OK }), []);
    await c.rodar(campo);
    expect(c.linha).not.toContain('aviso:continuar');
    expect(c.linha).not.toContain('aviso:agora-nao');
  });

  it('Gestão: o supervisor vê o aviso; o gerente e a abertura antes do login não', async () => {
    const supervisor = cenario(estados(), [true]);
    await supervisor.rodar(permissoesExigidas('gestao', 'supervisor'));
    expect(supervisor.linha).toEqual(['notificacoes:pedir', 'aviso:continuar', 'localizacao:pedir', 'localizacao:pedir-tempo-todo']);
    for (const ids of [permissoesExigidas('gestao', 'gerente'), permissoesExigidas('gestao')]) {
      const c = cenario(estados(), [true]);
      await c.rodar(ids);
      expect(c.linha).toEqual(['notificacoes:pedir']);
    }
  });

  it('aceito nesta abertura (ex.: antes do login): o portão segue direto, sem repetir o aviso', async () => {
    const c = cenario(estados(), [true]);
    expect(await c.portao({ id: 'localizacao', acao: 'pedir' }, estados())).toBe(true);
    expect(await c.portao({ id: 'localizacao', acao: 'pedir-tempo-todo' }, estados({ duranteUso: OK }))).toBe(true);
    expect(c.linha).toEqual(['aviso:continuar']);
  });
});

describe('botão da tela "Permissões" (pedirPeloBotao): toda janela de localização passa pelo aviso', () => {
  const botao = (acao: PedidoDePermissao['acao']): PedidoDePermissao => ({ id: 'localizacao', acao });
  /** Leitura e pedido simulados: a linha do tempo junta leituras, avisos e janelas. */
  function botaoSimulado(respostas: boolean[], e = estados()) {
    const c = cenario(e, respostas);
    const ler = () => {
      c.linha.push('ler');
      return Promise.resolve(e);
    };
    const pedir = (p: PedidoDePermissao) => {
      c.linha.push(`${p.id}:${p.acao}`);
      return Promise.resolve();
    };
    return { c, ler, pedir };
  }

  it('sem leitura guardada (antes da 1ª leitura): lê o aparelho e mostra o aviso antes da janela', async () => {
    const { c, ler, pedir } = botaoSimulado([true]);
    expect(await pedirPeloBotao(botao('pedir'), null, ler, c.portao, pedir)).toBe(true);
    expect(c.linha).toEqual(['ler', 'aviso:continuar', 'localizacao:pedir']);
  });

  it('passo 2 ("Permitir o tempo todo") pelo botão: aviso antes; "Agora não" não abre a janela', async () => {
    const e = estados({ duranteUso: OK });
    const { c, ler, pedir } = botaoSimulado([false], e);
    expect(await pedirPeloBotao(botao('pedir-tempo-todo'), e, ler, c.portao, pedir)).toBe(false);
    expect(c.linha).toEqual(['aviso:agora-nao']);
  });

  it('com leitura guardada e aviso aceito nesta abertura: segue direto para a janela', async () => {
    const { c, ler, pedir } = botaoSimulado([true]);
    await pedirPeloBotao(botao('pedir'), estados(), ler, c.portao, pedir);
    await pedirPeloBotao(botao('pedir-tempo-todo'), estados({ duranteUso: OK }), ler, c.portao, pedir);
    expect(c.linha).toEqual(['aviso:continuar', 'localizacao:pedir', 'localizacao:pedir-tempo-todo']);
  });

  it('outras permissões e "Abrir configurações": sem aviso', async () => {
    const { c, ler, pedir } = botaoSimulado([]);
    await pedirPeloBotao({ id: 'camera', acao: 'pedir' }, estados(), ler, c.portao, pedir);
    await pedirPeloBotao(botao('abrir-configuracoes'), estados({ duranteUso: NEGADA }), ler, c.portao, pedir);
    expect(c.linha).toEqual(['camera:pedir', 'localizacao:abrir-configuracoes']);
  });
});

describe('textos do aviso (ficha.md §4.2) e link da Política de privacidade', () => {
  it('Campo e Gestão com o texto da ficha; o mesmo passo seguinte e os botões', () => {
    const { campo: c, gestao: g } = TEXTOS_AVISO_LOCALIZACAO;
    expect(c.titulo).toBe('Localização');
    expect(c.texto).toBe(
      'O Macuxi Campo coleta a localização do celular para registrar o check-in e o checkout nas visitas e o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso.',
    );
    expect(c.quemVe).toBe('Quem vê: o seu supervisor e o escritório da empresa.');
    expect(g.texto).toBe(
      'O Macuxi Gestão coleta a localização do celular para registrar o trajeto do dia no horário de trabalho, também com o app fechado ou fora de uso.',
    );
    expect(g.quemVe).toBe('Quem vê: o seu gerente e o escritório da empresa.');
    for (const t of [c, g]) {
      expect(t.passoSeguinte).toBe('Na próxima tela, toque em "Durante o uso do app". Depois, marque "Permitir o tempo todo".');
      expect([t.continuar, t.agoraNao, t.link]).toEqual(['Continuar', 'Agora não', 'Política de privacidade']);
    }
  });

  it('o link abre /privacidade em https', () => {
    expect(URL_POLITICA_PRIVACIDADE).toMatch(/^https:\/\/[a-z0-9.-]+\/privacidade$/);
  });
});
