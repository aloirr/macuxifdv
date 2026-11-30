import { describe, expect, it } from 'vitest';
import type { UsuarioItem } from '../../contracts';
import { abaDoCampo, abaDoPrimeiroErro, abasDoUsuario, abaValida, acoesDaLinha, alvoDaJanela, formularioAlterado, queryDaJanela, TEXTO_USUARIO_NAO_ENCONTRADO, TEXTO_SEM_PERMISSAO_NA_JANELA } from './usuarios-cadastro';
import { FORMULARIO_VAZIO } from './usuarios';
import type { SeloDoUsuario } from './usuarios';

const usuario = (extra: Partial<UsuarioItem> = {}): UsuarioItem =>
  ({ id: 'u1', nome: 'Vera', email: 'vera@exemplo.com.br', perfis: [], perfil: 'vendedor', ativo: true, sem_senha: false, ...extra }) as UsuarioItem;

const TUDO = { editar: true, desbloquear: true, senha: true, desativar: true };
const bloqueado: SeloDoUsuario = { tom: 'danger', texto: 'Bloqueado', bloqueado: true };

describe('RF-CORE-02: ações da linha de Usuários (F4, F10)', () => {
  it('RN-CORE-34: ativo com tudo liberado = Editar + Ações (Redefinir senha e Inativar); Desbloquear só quando há bloqueio', () => {
    expect(acoesDaLinha(usuario(), null, TUDO)).toEqual({ editar: true, extras: ['senha', 'inativar'] });
    expect(acoesDaLinha(usuario(), bloqueado, TUDO).extras).toEqual(['senha', 'desbloquear', 'inativar']);
  });

  it('F4: o nome é Inativar para o ativo e Reativar para o inativo (Desativar saiu); o inativo não tem senha nem Desbloquear', () => {
    expect(acoesDaLinha(usuario({ ativo: false }), null, TUDO)).toEqual({ editar: true, extras: ['reativar'] });
    expect(acoesDaLinha(usuario({ ativo: false }), bloqueado, TUDO).extras).toEqual(['desbloquear', 'reativar']);
  });

  it('RN-CORE-34 (P7): perfil admin e provisório do ERP nunca têm ação de senha; sem senha vira Enviar acesso na mesma ação', () => {
    expect(acoesDaLinha(usuario({ perfil: 'admin' }), null, TUDO).extras).toEqual(['inativar']);
    expect(acoesDaLinha(usuario({ email: 'v1@sem-email.invalid' }), null, TUDO).extras).toEqual(['inativar']);
    expect(acoesDaLinha(usuario({ sem_senha: true }), null, TUDO).extras).toEqual(['senha', 'inativar']);
  });

  it('Regra 6: cada ação some sem a permissão da chave (usuario.editar|desativar|desbloquear, senha.redefinir)', () => {
    expect(acoesDaLinha(usuario(), bloqueado, { editar: false, desbloquear: false, senha: false, desativar: false })).toEqual({ editar: false, extras: [] });
    expect(acoesDaLinha(usuario(), bloqueado, { ...TUDO, desativar: false }).extras).toEqual(['senha', 'desbloquear']);
    expect(acoesDaLinha(usuario(), null, { ...TUDO, senha: false }).extras).toEqual(['inativar']);
  });

  it('F10: Reativar sozinho e Redefinir senha sozinha são uma ação só (o MenuAcoes escreve a ação; 2 ou mais viram "Ações")', () => {
    expect(acoesDaLinha(usuario({ ativo: false }), null, TUDO).extras).toHaveLength(1);
    expect(acoesDaLinha(usuario(), null, { ...TUDO, desativar: false }).extras).toEqual(['senha']);
  });
});

describe('RF-CORE-02: rotas da janela (?editar=<id> e ?novo=1; sem Duplicar)', () => {
  const pode = { criar: true, editar: true };

  it('sem parâmetro, nenhuma janela', () => {
    expect(alvoDaJanela({ editar: null, novo: null }, pode)).toEqual({ tipo: 'nenhum' });
    expect(alvoDaJanela({ editar: '', novo: '0' }, pode)).toEqual({ tipo: 'nenhum' });
  });

  it('?editar=<id> abre a edição e ?novo=1 abre o novo; o editar vence quando vêm os dois', () => {
    expect(alvoDaJanela({ editar: 'u1', novo: null }, pode)).toEqual({ tipo: 'editar', id: 'u1' });
    expect(alvoDaJanela({ editar: null, novo: '1' }, pode)).toEqual({ tipo: 'novo' });
    expect(alvoDaJanela({ editar: 'u1', novo: '1' }, pode)).toEqual({ tipo: 'editar', id: 'u1' });
  });

  it('Regra 6: link direto sem a permissão não abre janela', () => {
    expect(alvoDaJanela({ editar: 'u1', novo: null }, { criar: true, editar: false })).toEqual({ tipo: 'sem_permissao' });
    expect(alvoDaJanela({ editar: null, novo: '1' }, { criar: false, editar: true })).toEqual({ tipo: 'sem_permissao' });
  });

  it('o aviso do link direto é curto e dá a ação seguinte', () => {
    expect(TEXTO_USUARIO_NAO_ENCONTRADO).toBe('Usuário não encontrado. Confira a lista.');
    expect(TEXTO_SEM_PERMISSAO_NA_JANELA).toBe('Você não tem permissão para esta ação.');
  });

  it('queryDaJanela monta ou limpa só os parâmetros da janela e preserva os filtros', () => {
    expect(queryDaJanela('q=ana&perfil=vendedor', { editar: 'u1' })).toBe('q=ana&perfil=vendedor&editar=u1');
    expect(queryDaJanela('q=ana&editar=u1', { editar: null })).toBe('q=ana');
    expect(queryDaJanela('editar=u1&novo=1', { editar: null, novo: null })).toBe('');
    expect(queryDaJanela('q=ana', { novo: '1' })).toBe('q=ana&novo=1');
  });
});

describe('RF-CORE-02: abas da janela de Usuários (abas só com 2+ grupos de 6+ campos)', () => {
  it('Dados · Equipe e expediente · Endereço · Módulos, nessa ordem', () => {
    expect(abasDoUsuario({ endereco: true, modulos: true }).map((a) => a.id)).toEqual(['dados', 'equipe', 'endereco', 'modulos']);
    expect(abasDoUsuario({ endereco: true, modulos: true }).map((a) => a.rotulo)).toEqual(['Dados', 'Equipe e expediente', 'Endereço', 'Módulos']);
  });

  it('RN-CORE-75: Endereço só para perfil com casa; Módulos só para quem lê as licenças', () => {
    expect(abasDoUsuario({ endereco: false, modulos: true }).map((a) => a.id)).toEqual(['dados', 'equipe', 'modulos']);
    expect(abasDoUsuario({ endereco: false, modulos: false }).map((a) => a.id)).toEqual(['dados', 'equipe']);
  });

  it('RN-CORE-85: Módulos só com acesso; Carteira só para Vendedor e Promotor salvos, por último', () => {
    expect(abasDoUsuario({ endereco: true, modulos: true, carteira: true }).map((a) => a.id)).toEqual(['dados', 'equipe', 'endereco', 'modulos', 'carteira']);
    expect(abasDoUsuario({ endereco: false, modulos: false }).map((a) => a.id)).toEqual(['dados', 'equipe']);
  });

  it('RN-CORE-86: Transferir carteira abre o Ações ▾ (só Vendedor e Promotor ativos, com carteira.editar); sem acesso não há Redefinir senha', () => {
    const v = usuario({ cargo: 'vendedor' });
    expect(acoesDaLinha(v, null, { ...TUDO, carteira: true }).extras).toEqual(['transferir', 'senha', 'inativar']);
    expect(acoesDaLinha(v, null, TUDO).extras).toEqual(['senha', 'inativar']);
    expect(acoesDaLinha(usuario({ cargo: 'gerente' }), null, { ...TUDO, carteira: true }).extras).toEqual(['senha', 'inativar']);
    expect(acoesDaLinha(usuario({ cargo: 'promotor', ativo: false }), null, { ...TUDO, carteira: true }).extras).toEqual(['reativar']);
    expect(acoesDaLinha({ ...v, acessa_sistema: false }, bloqueado, { ...TUDO, carteira: true }).extras).toEqual(['transferir', 'desbloquear', 'inativar']);
  });

  it('a aba ativa que sumiu (trocou o perfil) volta para Dados', () => {
    const abas = abasDoUsuario({ endereco: false, modulos: true });
    expect(abaValida('endereco', abas)).toBe('dados');
    expect(abaValida('modulos', abas)).toBe('modulos');
  });

  it('o erro de validação leva à aba do campo (Dados é o padrão)', () => {
    expect(abaDoCampo('nome')).toBe('dados');
    expect(abaDoCampo('external_id')).toBe('dados');
    expect(abaDoCampo('filial_cadastro')).toBe('dados');
    expect(abaDoCampo('superior_id')).toBe('equipe');
    expect(abaDoCampo('equipe_nome')).toBe('equipe');
    expect(abaDoCampo('almoco_inicio')).toBe('equipe');
    expect(abaDoCampo('almoco_fim')).toBe('equipe');
    expect(abaDoCampo('qualquer_outro')).toBe('dados');
  });
});

describe('RF-CORE-02: "Descartar as alterações?" só com alteração', () => {
  const base = { ...FORMULARIO_VAZIO, nome: 'Ana', perfis: ['vendedor'], filial_venda_ids: ['f1'] };

  it('igual ao aberto, sem alteração; qualquer campo mudado, com alteração', () => {
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: { ...base }, desmarcados: new Set() })).toBe(false);
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: { ...base, nome: 'Ana M' }, desmarcados: new Set() })).toBe(true);
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: { ...base, almoco_padrao: false }, desmarcados: new Set() })).toBe(true);
  });

  it('as listas contam pelo conteúdo (filiais de venda), na ordem em que foram marcadas', () => {
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: { ...base, filial_venda_ids: ['f1'] }, desmarcados: new Set() })).toBe(false);
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: { ...base, filial_venda_ids: ['f1', 'f2'] }, desmarcados: new Set() })).toBe(true);
  });

  it('RN-CORE-01: marcar ou desmarcar módulo (exceção do usuário) e mexer no endereço também contam', () => {
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: base, desmarcados: new Set(['vendedor']) })).toBe(true);
    expect(formularioAlterado({ form: base, desmarcados: new Set(['a', 'b']) }, { form: base, desmarcados: new Set(['b', 'a']) })).toBe(false);
    expect(formularioAlterado({ form: base, desmarcados: new Set() }, { form: base, desmarcados: new Set(), enderecoMexeu: true })).toBe(true);
  });
});

describe('RF-CORE-02: o Salvar que falha abre a aba do primeiro erro', () => {
  const abas = abasDoUsuario({ endereco: true, modulos: true });

  it('fica na aba atual se o erro está nela; senão vai à primeira aba com erro, na ordem das abas', () => {
    expect(abaDoPrimeiroErro(abas, new Set(['equipe', 'dados']), 'equipe')).toBe('equipe');
    expect(abaDoPrimeiroErro(abas, new Set(['endereco', 'equipe']), 'dados')).toBe('equipe');
    expect(abaDoPrimeiroErro(abas, new Set(['endereco']), 'modulos')).toBe('endereco');
  });

  it('sem erro, ou com erro em aba que não existe, não troca de aba', () => {
    expect(abaDoPrimeiroErro(abas, new Set(), 'modulos')).toBe('modulos');
    expect(abaDoPrimeiroErro(abasDoUsuario({ endereco: false, modulos: false }), new Set(['endereco']), 'dados')).toBe('dados');
  });
});
