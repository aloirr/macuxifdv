import { describe, expect, it } from 'vitest';
import { foto, item, multipla, numero, publicada, regra, sim_nao, texto, u } from '../../domain/util-teste';
import { camposVisiveis, chaveDoRascunho, erroGeral, errosPorPergunta, fotosDoEnvio, novoRascunho, prepararEnvio, primeiraPerguntaComErro, progresso, responder, revalidarCampo } from './formulario';

const AGORA = '2026-10-31T13:00:00Z';
// P1 "Tem ponto extra?"; P2 obrigatória, só aparece se P1 = sim; P3 foto opcional
const v = publicada({
  perguntas: [sim_nao(1, { obrigatoria: true }), texto(2, { obrigatoria: true }), foto(3)],
  regras: [regra(90, 2, 1, 'igual', true)],
});
const base = () => novoRascunho({ id: u(5000), versao: v, cliente_id: u(51), visita_id: u(61), agora: AGORA });

describe('RF-PES-04: rascunho no aparelho', () => {
  it('RF-PES-04: um rascunho por pesquisa e contexto (visita, cliente ou avulsa)', () => {
    expect(chaveDoRascunho('q', { visita_id: 'v', cliente_id: 'c' })).toBe('q:v');
    expect(chaveDoRascunho('q', { visita_id: null, cliente_id: 'c' })).toBe('q:c');
    expect(chaveDoRascunho('q', { visita_id: null, cliente_id: null })).toBe('q:avulsa');
  });

  it('RF-PES-04: responder troca a resposta da pergunta; resposta em branco apaga', () => {
    let r = responder(base(), item.simNao(1, false));
    r = responder(r, item.simNao(1, true));
    expect(r.itens).toEqual([item.simNao(1, true)]);
    r = responder(responder(r, item.texto(2, 'ok')), item.texto(2, '   '));
    expect(r.itens.map((i) => i.pergunta_id)).toEqual([u(1)]);
  });
});

describe('RF-PES-01 / RN-PES-05: perguntas visíveis pelas regras', () => {
  it('RF-PES-01: P2 só aparece com P1 = sim; a numeração segue as visíveis', () => {
    expect(camposVisiveis(v, base()).map((c) => [c.pergunta.id, c.ordem])).toEqual([
      [u(1), 1],
      [u(3), 2],
    ]);
    expect(camposVisiveis(v, responder(base(), item.simNao(1, true))).map((c) => c.pergunta.id)).toEqual([u(1), u(2), u(3)]);
  });

  it('RF-PES-01: progresso conta só as visíveis e as obrigatórias que faltam', () => {
    expect(progresso(v, base())).toEqual({ visiveis: 2, respondidas: 0, obrigatorias_faltando: 1 });
    expect(progresso(v, responder(base(), item.simNao(1, true)))).toEqual({ visiveis: 3, respondidas: 1, obrigatorias_faltando: 1 });
  });
});

describe('RF-PES-04 / RN-PES-04: envio para a fila', () => {
  it('RF-PES-01: obrigatória visível sem resposta impede o envio, com o erro na pergunta', () => {
    const p = prepararEnvio(v, responder(base(), item.simNao(1, true)), { agora: AGORA });
    expect(p.ok).toBe(false);
    if (!p.ok) {
      expect(errosPorPergunta(p.erros, v.perguntas)).toEqual({ [u(2)]: 'Responda para continuar.' });
      expect(p.erros[0]?.mensagem).toContain(v.perguntas[1]!.enunciado);
    }
  });

  it('RF-PES-01: resposta de pergunta que ficou oculta é descartada antes de enviar', () => {
    let r = responder(base(), item.simNao(1, true));
    r = responder(r, item.texto(2, 'Descrição'));
    r = responder(r, item.simNao(1, false));
    const p = prepararEnvio(v, r, { agora: AGORA });
    expect(p.ok && p.envio.itens).toEqual([item.simNao(1, false)]);
  });

  it('RN-PES-04: o envio leva a hora do aparelho e o id do rascunho (idempotente)', () => {
    const p = prepararEnvio(v, responder(base(), item.simNao(1, false)), { agora: AGORA });
    expect(p.ok && p.envio).toEqual({ id: u(5000), questionario_id: v.questionario_id, versao_id: v.id, cliente_id: u(51), visita_id: u(61), respondida_em: AGORA, itens: [item.simNao(1, false)] });
  });

  it('ADR 0010: as fotos do envio vão para a fila de arquivos', () => {
    const p = prepararEnvio(v, responder(responder(base(), item.simNao(1, false)), item.foto(3, [10, 11])), { agora: AGORA });
    expect(p.ok && fotosDoEnvio(p.envio)).toEqual([u(10), u(11)]);
  });
});

describe('RD-0184: erro na própria pergunta, faixa só para erro geral', () => {
  it('RF-PES-01: a primeira pergunta inválida segue a ordem da tela e ignora perguntas ocultas', () => {
    const erros = errosPorPergunta([
      { codigo: 'FOTO_GRANDE_DEMAIS', pergunta_id: u(3), mensagem: 'Reduza o tamanho da foto.' },
      { codigo: 'OBRIGATORIA', pergunta_id: u(2), mensagem: 'Enunciado da pergunta' },
    ], v.perguntas);
    expect(erros[u(3)]).toBe('Reduza o tamanho da foto.');
    expect(primeiraPerguntaComErro(camposVisiveis(v, responder(base(), item.simNao(1, true))), erros)).toBe(u(2));
    expect(primeiraPerguntaComErro(camposVisiveis(v, base()), erros)).toBe(u(3));
    expect(primeiraPerguntaComErro(camposVisiveis(v, base()), {})).toBeUndefined();
  });

  it('revalida só o cartão alterado e preserva os outros avisos', () => {
    const pergunta = texto(2, { obrigatoria: true, min_caracteres: 3, max_caracteres: 5 });
    const avisos = { [u(1)]: 'Responda para continuar.', [u(2)]: 'Responda para continuar.' };
    expect(revalidarCampo(avisos, pergunta, item.texto(2, '  '))).toEqual(avisos);
    const parcial = revalidarCampo(avisos, pergunta, item.texto(2, 'ab'));
    expect(parcial[u(2)]).toBe('Escreva de 3 a 5 caracteres (agora são 2).');
    const corrigido = revalidarCampo(parcial, pergunta, item.texto(2, 'abc'));
    expect(corrigido).toEqual({ [u(1)]: avisos[u(1)] });
    expect(revalidarCampo(corrigido, sim_nao(1, { obrigatoria: true }), item.simNao(1, false))).toEqual({});
    expect(revalidarCampo(corrigido, pergunta, undefined)).toBe(corrigido);
  });

  it('mantém os limites e deixa o enunciado só no título, mesmo com aspas ou vírgula', () => {
    const versao = publicada({ perguntas: [
      numero(1, { enunciado: 'Qual "máximo", hoje?', minimo: 5, maximo: 10 }),
      multipla(2, [101, 102, 103], { min_selecoes: 2, max_selecoes: 3 }),
    ] });
    const r = responder(responder(base(), item.numero(1, 2)), item.multipla(2, [101]));
    const p = prepararEnvio(versao, r, { agora: AGORA });
    expect(p.ok).toBe(false);
    if (p.ok) return;
    const erros = errosPorPergunta(p.erros, versao.perguntas);
    expect(erros[u(1)]).toBe('Digite um valor entre 5 e 10.');
    expect(erros[u(2)]).toContain('Marque de 2 a 3');
    expect(erros[u(2)]).not.toContain(versao.perguntas[1]!.enunciado);
    expect(p.erros[0]!.mensagem).toContain(versao.perguntas[0]!.enunciado);
  });

  it('RN-CORE-36: erro de pergunta não vira faixa; erro sem pergunta vira', () => {
    expect(erroGeral([{ pergunta_id: 'a', mensagem: 'x' } as never])).toBeNull();
    expect(erroGeral([{ pergunta_id: 'a', mensagem: 'x' } as never, { mensagem: 'geral' } as never])).toBe('geral');
  });
});
