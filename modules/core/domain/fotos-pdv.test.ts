import { describe, expect, it } from 'vitest';
import { FOTOS_POR_ITEM_MAX, compararFotosRecentes, limitarFotosDoItem, apagarArquivoLocalAoEnviar, decidirApagarTipoFoto, fotosComPendentes, montarFotoPdvPush, perfisDeLeitura, PERFIS_DOC_SENSIVEL, podeAbrirFoto, podeEnviarFoto, fotoMaisRecente, resumoFotos, validarTipoFoto, type TipoFotoLike } from './fotos-pdv';
import { FOTOS_POR_ITEM_MAX as FOTOS_POR_ITEM_MAX_CONTRATO } from '../contracts/fotos-pdv';

const T = (id: string, nome: string, extra: Partial<TipoFotoLike> = {}): TipoFotoLike => ({ id, nome, obrigatorio: false, sensivel: false, fachada: false, ordem: 0, ativo: true, ...extra });
const FACHADA = T('f', 'Fachada', { fachada: true, obrigatorio: true });
const CNH = T('c', 'CNH do sócio', { sensivel: true, obrigatorio: true, ordem: 10 });
const CONTRATO = T('k', 'Contrato social', { sensivel: true, ordem: 20 });

describe('RN-CORE-38: tipos de foto do PDV', () => {
  it('RN-CORE-38: nome obrigatório de 1 a 60 caracteres, aparado', () => {
    expect(validarTipoFoto({ id: 'n', nome: '  Selfie do dono ', obrigatorio: false, sensivel: false }, [FACHADA])).toMatchObject({ ok: true, tipo: { nome: 'Selfie do dono' } });
    expect(validarTipoFoto({ id: 'n', nome: '   ', obrigatorio: false, sensivel: false }, [FACHADA])).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_INVALIDO' });
    expect(validarTipoFoto({ id: 'n', nome: 'x'.repeat(61), obrigatorio: false, sensivel: false }, [FACHADA])).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_INVALIDO' });
  });
  it('RN-CORE-38: nome único entre os vivos, sem diferenciar maiúscula; editar a si mesmo não conta', () => {
    expect(validarTipoFoto({ id: 'n', nome: 'cnh do sócio', obrigatorio: false, sensivel: true }, [FACHADA, CNH])).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_DUPLICADO' });
    expect(validarTipoFoto({ id: 'c', nome: 'CNH do sócio', obrigatorio: false, sensivel: true }, [FACHADA, CNH]).ok).toBe(true);
  });
  it('RN-CORE-38: a fachada nunca é sensível e o tipo fachada continua fachada', () => {
    expect(validarTipoFoto({ id: 'f', nome: 'Fachada', obrigatorio: true, sensivel: true }, [FACHADA])).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_FACHADA' });
    expect(validarTipoFoto({ id: 'f', nome: 'Fachada', obrigatorio: false, sensivel: false }, [FACHADA]).ok).toBe(true);
  });
  it('RN-CORE-38: o tipo fachada não é apagado nem inativado; os outros podem', () => {
    expect(decidirApagarTipoFoto(FACHADA)).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_FACHADA' });
    expect(decidirApagarTipoFoto(CNH)).toEqual({ ok: true });
    expect(validarTipoFoto({ id: 'f', nome: 'Fachada', obrigatorio: true, sensivel: false, ativo: false }, [FACHADA])).toMatchObject({ ok: false, codigo: 'FOTO_TIPO_FACHADA' });
  });
});

describe('RN-CORE-38: quem lê o quê', () => {
  it('RN-CORE-38: só a fachada não tem restrição de perfil; os demais tipos abrem só para admin, analista, gerente e supervisor', () => {
    expect([...PERFIS_DOC_SENSIVEL].sort()).toEqual(['admin', 'analista', 'gerente', 'supervisor']);
    expect(perfisDeLeitura(CNH)).toEqual(PERFIS_DOC_SENSIVEL);
    expect(perfisDeLeitura(FACHADA)).toBeNull();
    expect(perfisDeLeitura(T('x', 'Gôndola'))).toEqual(PERFIS_DOC_SENSIVEL);
  });
  it('RN-CORE-38: vendedor e promotor abrem só a fachada; dos demais tipos veem que existem e não os reabrem', () => {
    expect(podeAbrirFoto('vendedor', FACHADA)).toBe(true);
    expect(podeAbrirFoto('vendedor', T('x', 'Gôndola'))).toBe(false);
    expect(podeAbrirFoto('promotor', T('x', 'Gôndola'))).toBe(false);
    expect(podeAbrirFoto('promotor', FACHADA)).toBe(true);
    expect(podeAbrirFoto('supervisor', T('x', 'Gôndola'))).toBe(true);
    expect(podeAbrirFoto('vendedor', CNH)).toBe(false);
    expect(podeAbrirFoto('promotor', CNH)).toBe(false);
    for (const p of ['admin', 'analista', 'gerente', 'supervisor']) expect(podeAbrirFoto(p, CNH), p).toBe(true);
    expect(podeAbrirFoto('assistente', CNH)).toBe(false);
  });
  it('RN-CORE-38: todo perfil que envia pode ADICIONAR foto de tipo que já tem foto (nunca troca nem 422)', () => {
    for (const p of ['vendedor', 'promotor', 'admin', 'analista', 'supervisor']) {
      expect(podeEnviarFoto(p, false), p).toEqual({ ok: true });
      expect(podeEnviarFoto(p, true), p).toEqual({ ok: true });
    }
  });
  it('RN-CORE-38: fotoMaisRecente pega a foto mais recente, não a primeira viva', () => {
    const velha = { foto_tipo_id: 'f', arquivo_id: 'a1', tirada_em: '2026-10-01T10:00:00Z' };
    const nova = { foto_tipo_id: 'f', arquivo_id: 'a2', tirada_em: '2026-11-01T10:00:00Z' };
    expect(fotoMaisRecente([nova, velha])?.arquivo_id).toBe('a2');
    expect(fotoMaisRecente([velha, nova])?.arquivo_id).toBe('a2');
    expect(fotoMaisRecente([])).toBeNull();
  });
});

describe('RN-CORE-38: resumo tem/falta', () => {
  const tipos = [CONTRATO, FACHADA, CNH, T('i', 'Antigo', { ativo: false })];
  it('RN-CORE-38: um item por tipo ativo, obrigatórios primeiro, depois a ordem; conta as obrigatórias que faltam', () => {
    const r = resumoFotos(tipos, [{ foto_tipo_id: 'f' }]);
    expect(r.itens.map((i) => [i.nome, i.situacao])).toEqual([['Fachada', 'tem'], ['CNH do sócio', 'falta'], ['Contrato social', 'falta']]);
    expect(r.faltam_obrigatorias).toBe(1);
  });
  it('RN-CORE-38: foto apagada não conta como tem', () => {
    expect(resumoFotos(tipos, [{ foto_tipo_id: 'f', deleted_at: '2026-11-01T00:00:00Z' }]).faltam_obrigatorias).toBe(2);
  });
});

describe('RN-CORE-38: envio da foto do PDV pelo aparelho (push cliente_foto)', () => {
  const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  it('RN-CORE-38: o comando leva os ids do aparelho, a origem e o instante UTC', () => {
    const p = montarFotoPdvPush({ id: U(1), cliente_id: U(2), foto_tipo_id: U(3), arquivo_id: U(4), origem: 'galeria', agora: new Date('2026-11-10T15:00:00.000Z') });
    expect(p).toEqual({ id: U(1), cliente_id: U(2), foto_tipo_id: U(3), arquivo_id: U(4), origem: 'galeria', tirada_em: '2026-11-10T15:00:00.000Z' });
  });
  it('RN-CORE-38: só o tipo sensível apaga o arquivo local assim que o envio é aceito', () => {
    expect(apagarArquivoLocalAoEnviar(CNH)).toBe(true);
    expect(apagarArquivoLocalAoEnviar(CONTRATO)).toBe(true);
    expect(apagarArquivoLocalAoEnviar(FACHADA)).toBe(false);
  });
  it('RN-CORE-38: o que está na fila vira "tem" na hora; no sensível o arquivo continua oculto', () => {
    const pend = [
      { id: U(1), cliente_id: U(2), foto_tipo_id: 'f', arquivo_id: U(4), origem: 'camera' as const, tirada_em: '2026-11-10T15:00:00.000Z' },
      { id: U(5), cliente_id: U(2), foto_tipo_id: 'c', arquivo_id: U(6), origem: 'galeria' as const, tirada_em: '2026-11-10T15:01:00.000Z' },
    ];
    const r = fotosComPendentes([], pend, [FACHADA, CNH, CONTRATO]);
    expect(r.map((f) => [f.foto_tipo_id, f.arquivo_id])).toEqual([['f', U(4)], ['c', null]]);
    expect(resumoFotos([FACHADA, CNH, CONTRATO], r).faltam_obrigatorias).toBe(0);
  });
  it('RN-CORE-38: a foto da fila entra ao lado da do pull (só adiciona) e a mais recente vale; a mesma foto do pull não duplica', () => {
    const pull = [{ id: U(9), cliente_id: U(2), foto_tipo_id: 'f', arquivo_id: U(8), origem: 'camera' as const, tirada_em: null, deleted_at: null, updated_at: 'x', external_id: null }];
    const pend = [{ id: U(1), cliente_id: U(2), foto_tipo_id: 'f', arquivo_id: U(4), origem: 'camera' as const, tirada_em: '2026-11-10T15:00:00.000Z' }];
    const r = fotosComPendentes(pull, pend, [FACHADA]);
    expect(r.map((f) => f.id)).toEqual([U(9), U(1)]);
    expect(fotoMaisRecente(r.filter((f) => f.foto_tipo_id === 'f'))?.arquivo_id).toBe(U(4));
    expect(fotosComPendentes(pull, [{ ...pend[0]!, id: U(9) }], [FACHADA]).map((f) => f.id)).toEqual([U(9)]);
  });
});

describe('RN-CORE-81: até 3 fotos por item do cliente', () => {
  const F = (id: string, tirada: string | null, recebida: string) => ({ id, tirada_em: tirada, recebida_em: recebida });
  const a = F('a', '2026-11-01T10:00:00Z', '2026-11-01T10:05:00Z');
  const b = F('b', '2026-11-02T10:00:00Z', '2026-11-02T10:05:00Z');
  const c = F('c', '2026-11-03T10:00:00Z', '2026-11-03T10:05:00Z');
  const d = F('d', '2026-11-04T10:00:00Z', '2026-11-04T10:05:00Z');

  it('RN-CORE-81: o limite do domínio é 3', () => {
    expect(FOTOS_POR_ITEM_MAX).toBe(3);
  });
  it('RN-CORE-81: 0 vivas + nova: mantém a nova, é a vigente, nada sai', () => {
    expect(limitarFotosDoItem([], a)).toEqual({ manter: ['a'], vigente: 'a', excluir: [] });
  });
  it('RN-CORE-81: 1 e 2 vivas + nova: mantém todas, a mais recente é a vigente', () => {
    expect(limitarFotosDoItem([a], b)).toEqual({ manter: ['b', 'a'], vigente: 'b', excluir: [] });
    expect(limitarFotosDoItem([a, c], b)).toEqual({ manter: ['c', 'b', 'a'], vigente: 'c', excluir: [] });
  });
  it('RN-CORE-81: 3 vivas + nova: a 4ª exclui a mais antiga', () => {
    expect(limitarFotosDoItem([a, b, c], d)).toEqual({ manter: ['d', 'c', 'b'], vigente: 'd', excluir: ['a'] });
  });
  it('RN-CORE-81: a nova mais antiga que as 3 vivas é aceita e é a excluída', () => {
    const velha = F('v', '2026-10-01T10:00:00Z', '2026-11-10T10:00:00Z');
    expect(limitarFotosDoItem([b, c, d], velha)).toEqual({ manter: ['d', 'c', 'b'], vigente: 'd', excluir: ['v'] });
  });
  it('RN-CORE-81: empate de tirada_em desempata por recebida_em e depois por id, ambos decrescentes', () => {
    const x = F('x', '2026-11-01T10:00:00Z', '2026-11-01T11:00:00Z');
    const y = F('y', '2026-11-01T10:00:00Z', '2026-11-01T12:00:00Z');
    expect(limitarFotosDoItem([x], y).manter).toEqual(['y', 'x']);
    const m = F('m', '2026-11-01T10:00:00Z', '2026-11-01T11:00:00Z');
    const n = F('n', '2026-11-01T10:00:00Z', '2026-11-01T11:00:00Z');
    expect(limitarFotosDoItem([m], n).manter).toEqual(['n', 'm']);
  });
  it('RN-CORE-81: tirada_em nulo (foto antiga ou do ERP) vale pela recebida_em', () => {
    const sem = F('s', null, '2026-11-02T20:00:00Z');
    expect(limitarFotosDoItem([a, c], sem).manter).toEqual(['c', 's', 'a']);
    expect(limitarFotosDoItem([a, b, c], sem)).toMatchObject({ manter: ['c', 's', 'b'], excluir: ['a'] });
  });
  it('RN-CORE-81: 5 vivas (sobra no banco) + nova exclui 3', () => {
    const e = F('e', '2026-11-05T10:00:00Z', '2026-11-05T10:05:00Z');
    const g = F('g', '2026-11-06T10:00:00Z', '2026-11-06T10:05:00Z');
    expect(limitarFotosDoItem([a, b, c, d, e], g)).toEqual({ manter: ['g', 'e', 'd'], vigente: 'g', excluir: ['c', 'b', 'a'] });
  });
  it('RN-CORE-81: a ordem da entrada não muda o resultado', () => {
    const esperado = limitarFotosDoItem([a, b, c], d);
    expect(limitarFotosDoItem([c, a, b], d)).toEqual(esperado);
    expect(limitarFotosDoItem([b, c, a], d)).toEqual(esperado);
  });
  it('RN-CORE-81: id da nova já entre as vivas é erro de programação', () => {
    expect(() => limitarFotosDoItem([a, b], { ...b })).toThrow();
  });
  it('RN-CORE-81: max menor que 1 é erro', () => {
    expect(() => limitarFotosDoItem([a], b, 0)).toThrow();
  });
  it('RN-CORE-81: o comparador único põe a mais recente primeiro e fotoMaisRecente o usa', () => {
    expect([a, c, b].sort(compararFotosRecentes).map((f) => f.id)).toEqual(['c', 'b', 'a']);
    expect(fotoMaisRecente([{ tirada_em: null, arquivo_id: 'x' }, { tirada_em: '2026-11-01T00:00:00Z', arquivo_id: 'y' }])?.arquivo_id).toBe('y');
  });
});

describe('RN-CORE-81: domínio e contrato usam o mesmo limite', () => {
  it('RN-CORE-81: FOTOS_POR_ITEM_MAX do domínio é o do contrato', () => {
    expect(FOTOS_POR_ITEM_MAX).toBe(FOTOS_POR_ITEM_MAX_CONTRATO);
  });
});
