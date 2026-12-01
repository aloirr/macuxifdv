import { describe, expect, it } from 'vitest';
import {
  decidirDecisaoDaExclusao,
  decidirPedidoDeExclusao,
  ehContaAnonimizada,
  emailAnonimizado,
  nomeAnonimizado,
  planoDeAnonimizacao,
  podeAtivarUsuario,
} from './conta-exclusao';

const U = '11111111-aaaa-4bbb-8ccc-222222222222';
const OUTRO = '99999999-aaaa-4bbb-8ccc-222222222222';
const P1 = '33333333-aaaa-4bbb-8ccc-222222222222';
const P2 = '44444444-aaaa-4bbb-8ccc-222222222222';

const pedido = (extra: Partial<{ id: string; usuario_id: string; situacao: 'pedida' | 'executada' | 'recusada' }> = {}) => ({ id: P1, usuario_id: U, situacao: 'pedida' as const, ...extra });

describe('RN-CORE-97 (a): só o próprio usuário pede', () => {
  it('RN-CORE-97 (a): o usuário ativo, sem pedido aberto, cria o pedido', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: null })).toEqual({ acao: 'criar' });
  });
  it('RN-CORE-97 (a): conta já anonimizada ou desativada não pede', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: false, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: null })).toMatchObject({ acao: 'recusar', codigo: 'RN-CORE-97' });
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: true, email: emailAnonimizado(U), outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: null })).toMatchObject({ acao: 'recusar' });
  });
});

describe('RN-CORE-97 (b): no máximo um pedido aberto por usuário; repetir devolve o aberto', () => {
  it('RN-CORE-97 (b): o mesmo id (reenvio da fila) devolve o pedido que já existe', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: pedido(), pedidoAberto: pedido() })).toEqual({ acao: 'devolver', pedido_id: P1 });
  });
  it('RN-CORE-97 (b): id novo com pedido aberto devolve o aberto, sem criar outro', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P2, ehAdmin: false, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: pedido() })).toEqual({ acao: 'devolver', pedido_id: P1 });
  });
  it('RN-CORE-97 (b): id que já é pedido de outro usuário é conflito', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: pedido({ usuario_id: OUTRO }), pedidoAberto: null })).toMatchObject({ acao: 'recusar', codigo: 'ID_EM_USO' });
  });
});

describe('RN-CORE-97 (d): o único administrador ativo não pede a própria exclusão', () => {
  it('RN-CORE-97 (d): admin sem outro admin ativo recebe 422 com o texto da regra', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: true, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: null })).toEqual({
      acao: 'recusar',
      codigo: 'RN-CORE-97',
      mensagem: 'Antes de excluir sua conta, defina outro administrador.',
    });
  });
  it('RN-CORE-97 (d): com outro admin ativo, o admin pede', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: true, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 1, pedidoDoId: null, pedidoAberto: null })).toEqual({ acao: 'criar' });
  });
  it('RN-CORE-97 (d): a regra é só do perfil admin (gerente sem outro admin pede)', () => {
    expect(decidirPedidoDeExclusao({ usuarioId: U, idDoPedido: P1, ehAdmin: false, ativo: true, email: 'a@b.com', outrosAdminsAtivos: 0, pedidoDoId: null, pedidoAberto: null })).toEqual({ acao: 'criar' });
  });
});

describe('RN-CORE-97 (c): só o admin decide, uma única vez; a recusa tem motivo', () => {
  const base = { decisorEhAdmin: true, decisorId: OUTRO, pedido: pedido() };
  it('RN-CORE-97 (c): o admin executa o pedido aberto', () => {
    expect(decidirDecisaoDaExclusao({ ...base, acao: 'executar' })).toEqual({ ok: true, situacao: 'executada', motivo: null });
  });
  it('RN-CORE-97 (c): outro perfil não decide', () => {
    expect(decidirDecisaoDaExclusao({ ...base, decisorEhAdmin: false, acao: 'executar' })).toMatchObject({ ok: false, status: 403 });
  });
  it('RN-CORE-97 (c): pedido já decidido responde 422 RN-CORE-97', () => {
    expect(decidirDecisaoDaExclusao({ ...base, pedido: pedido({ situacao: 'executada' }), acao: 'executar' })).toMatchObject({ ok: false, status: 422, codigo: 'RN-CORE-97' });
    expect(decidirDecisaoDaExclusao({ ...base, pedido: pedido({ situacao: 'recusada' }), acao: 'recusar', motivo: 'Motivo suficiente' })).toMatchObject({ ok: false, status: 422, codigo: 'RN-CORE-97' });
  });
  it('RN-CORE-97 (c): a recusa exige motivo de 10 a 500 letras (depois de aparar)', () => {
    expect(decidirDecisaoDaExclusao({ ...base, acao: 'recusar', motivo: '  curto  ' })).toMatchObject({ ok: false, status: 422 });
    expect(decidirDecisaoDaExclusao({ ...base, acao: 'recusar', motivo: 'x'.repeat(501) })).toMatchObject({ ok: false, status: 422 });
    expect(decidirDecisaoDaExclusao({ ...base, acao: 'recusar', motivo: '  Há pedido em aberto  ' })).toEqual({ ok: true, situacao: 'recusada', motivo: 'Há pedido em aberto' });
  });
  it('RN-CORE-97 (c): o admin não decide o próprio pedido', () => {
    expect(decidirDecisaoDaExclusao({ ...base, decisorId: U, acao: 'executar' })).toMatchObject({ ok: false, status: 422, codigo: 'RN-CORE-97' });
  });
});

describe('RN-CORE-97 (e) e (f): a execução anonimiza o que identifica e guarda o vínculo legal', () => {
  const plano = planoDeAnonimizacao(U);
  it('RN-CORE-97 (e): nome e e-mail deixam de identificar a pessoa e só dependem do id', () => {
    expect(plano.nome).toBe('Usuário excluído 11111111');
    expect(plano.email).toBe(`excluido+${U}@excluido.invalid`);
    expect(nomeAnonimizado(U)).toBe(plano.nome);
  });
  it('RN-CORE-97 (e): o plano apaga localização e aparelhos e invalida o acesso', () => {
    expect(plano.apagar).toEqual(expect.arrayContaining(['ponto_trajeto', 'deslocamento_dia', 'dispositivo', 'usuario_avatar', 'usuario_contato']));
    expect(plano.encerrarSessoes).toBe(true);
    expect(plano.desativarLogin).toBe(true);
    expect(plano.limparSenhas).toBe(true);
  });
  it('RN-CORE-97 (f): pedidos, visitas, documentos fiscais e auditoria ficam por 5 anos', () => {
    expect(plano.guardar).toEqual(['pedido', 'visita', 'nota_erp', 'titulo', 'meta', 'auditoria']);
    expect(plano.guardar_anos).toBe(5);
    expect(plano.apagar).not.toContain('visita');
  });
});

describe('RN-CORE-97 (g): usuário anonimizado não volta a ficar ativo', () => {
  it('RN-CORE-97 (g): reconhece a conta anonimizada pelo e-mail gravado', () => {
    expect(ehContaAnonimizada(emailAnonimizado(U))).toBe(true);
    expect(ehContaAnonimizada('Maria@Empresa.com')).toBe(false);
  });
  it('RN-CORE-97 (g): nem a carga do ERP nem o BKO ativam a conta anonimizada', () => {
    expect(podeAtivarUsuario({ email: emailAnonimizado(U) })).toBe(false);
    expect(podeAtivarUsuario({ email: 'a@b.com' })).toBe(true);
  });
});
