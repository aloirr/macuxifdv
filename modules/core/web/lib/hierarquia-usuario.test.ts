import { describe, expect, it } from 'vitest';
import type { UsuarioItem } from '../../contracts';
import { AVISO_CORRIJA_O_CAMPO, avisoDoRodape, ERRO_SEM_LICENCA_LIVRE, ERRO_TESTE_VENCIDO, erroDoServidorNoCampo, gerenteHerdadoNaTela, opcoesComOAtual, opcoesDeSuperior, resumoDoUsuario, semAcesso, temCarteira } from './hierarquia-usuario';

const ID = (n: number) => `5d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const p = (n: number, nome: string, cargo: UsuarioItem['cargo'], superior: number | null): Pick<UsuarioItem, 'id' | 'nome' | 'cargo' | 'superior_id'> => ({ id: ID(n), nome, cargo, superior_id: superior ? ID(superior) : null });

describe('RN-CORE-83: lista de Superior imediato', () => {
  it('mostra "Nome · Perfil", só ativos, por nome', () => {
    const itens = [
      { id: ID(2), nome: 'Rafael Prado', cargo: 'supervisor' as const, ativo: true, acessa_sistema: true },
      { id: ID(1), nome: 'Diego Alves', cargo: 'gerente' as const, ativo: true, acessa_sistema: true },
      { id: ID(3), nome: 'Inativo', cargo: 'gerente' as const, ativo: false, acessa_sistema: true },
    ];
    expect(opcoesDeSuperior(itens).map((o) => o.texto)).toEqual(['Diego Alves · Gerente', 'Rafael Prado · Supervisor']);
    expect(opcoesDeSuperior(itens).map((o) => o.nome)).toEqual(['Diego Alves', 'Rafael Prado']);
  });

  it('o superior gravado que saiu da lista continua como opção (não apaga a escolha em silêncio)', () => {
    expect(opcoesComOAtual([], { id: ID(9), nome: 'Gabi' })).toEqual([{ id: ID(9), nome: 'Gabi', texto: 'Gabi' }]);
    expect(opcoesComOAtual([{ id: ID(9), nome: 'Gabi', texto: 'Gabi · Gerente' }], { id: ID(9), nome: 'Gabi' })).toHaveLength(1);
    expect(opcoesComOAtual([], null)).toEqual([]);
  });
});

describe('RN-CORE-84: Gerente herdado (só leitura)', () => {
  const pessoas = [p(1, 'Gil', 'gerente', null), p(2, 'Rafael', 'supervisor', 1), p(3, 'Teo', 'supervisor', null), p(4, 'Ana', 'administrativo', null)];

  it('muda com o superior: o gerente do supervisor; o próprio gerente quando é o superior direto; "—" sem gerente acima', () => {
    expect(gerenteHerdadoNaTela(ID(2), pessoas)).toBe('Gil');
    expect(gerenteHerdadoNaTela(ID(1), pessoas)).toBe('Gil');
    expect(gerenteHerdadoNaTela(ID(3), pessoas)).toBe('—');
    expect(gerenteHerdadoNaTela('', pessoas)).toBe('—');
  });

  it('RN-CORE-84: usa a regra do domain (superior inativo não corta a cadeia; o formulário ainda não gravado entra na cadeia)', () => {
    const inativo = { ...p(2, 'Rafael', 'supervisor', 1), ativo: false };
    expect(gerenteHerdadoNaTela(ID(2), [p(1, 'Gil', 'gerente', null), inativo])).toBe('Gil');
  });

  it('cadeia em ciclo não prende a tela', () => {
    expect(gerenteHerdadoNaTela(ID(5), [p(5, 'A', 'supervisor', 6), p(6, 'B', 'supervisor', 5)])).toBe('—');
  });
});

describe('RN-CORE-83/85: erro do servidor no campo certo', () => {
  const ctx = { superiorEscolhido: 'Fulano', usuario: 'Carlos Lima' };

  it('RN-CORE-85: sem licença livre, o erro vai no campo Acessa o sistema, sem a contagem', () => {
    const e = erroDoServidorNoCampo({ details: { erro: 'LICENCAS_ESGOTADAS' } }, ctx);
    expect(e).toEqual({ campo: 'acessa_sistema', mensagem: 'Nenhuma licença livre. Tire o acesso de outro usuário ou contrate mais licenças.' });
    expect(ERRO_SEM_LICENCA_LIVRE).not.toMatch(/\d/);
  });

  it('RN-CORE-85: teste vencido não diz "sem licença livre": é outra causa e pede outra ação', () => {
    const e = erroDoServidorNoCampo({ details: { erro: 'TESTE_VENCIDO' } }, ctx);
    expect(e).toEqual({ campo: 'acessa_sistema', mensagem: ERRO_TESTE_VENCIDO });
    expect(ERRO_TESTE_VENCIDO).not.toContain('licença livre');
    expect(ERRO_TESTE_VENCIDO).toMatch(/teste/i);
  });

  it('T-0213 (spec §5): o aviso do rodapé aparece quando há erro de campo (do servidor ou da tentativa de salvar) e some sem erro', () => {
    const campo = erroDoServidorNoCampo({ details: { erro: 'LICENCAS_ESGOTADAS' } }, ctx);
    expect(avisoDoRodape({ erroDoServidor: campo, tentou: false, errosDoFormulario: 0 })).toBe(AVISO_CORRIJA_O_CAMPO);
    expect(avisoDoRodape({ erroDoServidor: null, tentou: true, errosDoFormulario: 2 })).toBe('Corrija o campo marcado e salve novamente');
    expect(avisoDoRodape({ erroDoServidor: null, tentou: false, errosDoFormulario: 2 })).toBeNull();
    expect(avisoDoRodape({ erroDoServidor: null, tentou: true, errosDoFormulario: 0 })).toBeNull();
  });

  it('RN-CORE-83: ciclo diz quem está abaixo de quem; cargo e obrigatório usam o texto do contrato', () => {
    expect(erroDoServidorNoCampo({ details: { erro: 'SUPERIOR_CICLO' } }, ctx)?.mensagem).toBe('Escolha outro superior: Fulano está abaixo de Carlos Lima.');
    expect(erroDoServidorNoCampo({ details: { erro: 'SUPERIOR_OBRIGATORIO' } }, ctx)).toEqual({ campo: 'superior_id', mensagem: 'Escolha o superior para liberar o acesso.' });
    expect(erroDoServidorNoCampo({ details: { erro: 'SUPERIOR_CARGO' } }, ctx)?.campo).toBe('superior_id');
  });

  it('erro sem relação com superior ou acesso não vira erro de campo', () => {
    expect(erroDoServidorNoCampo({ details: { erro: 'ULTIMO_ADMIN' } }, ctx)).toBeNull();
    expect(erroDoServidorNoCampo(null, ctx)).toBeNull();
  });
});

describe('RN-CORE-85/86: selo e aba por usuário', () => {
  it('"Sem acesso" só na exceção; Carteira só para Vendedor e Promotor', () => {
    expect(semAcesso({ acessa_sistema: false })).toBe(true);
    expect(semAcesso({ acessa_sistema: true })).toBe(false);
    expect(semAcesso({})).toBe(false);
    // RN-CORE-85: o provisório do ERP nasce sem acesso e já leva o selo "Provisório": um selo só para o mesmo fato
    expect(semAcesso({ acessa_sistema: false, provisorio: true })).toBe(false);
    expect(semAcesso({ acessa_sistema: false, provisorio: false })).toBe(true);
    expect(temCarteira({ cargo: 'vendedor' })).toBe(true);
    expect(temCarteira({ cargo: 'promotor' })).toBe(true);
    expect(temCarteira({ cargo: 'gerente' })).toBe(false);
    expect(temCarteira(null)).toBe(false);
  });
});

describe('T-0214 (spec §5): lista de usuários a 390 px', () => {
  it('embaixo do nome: "Perfil · Superior"; sem superior, só o perfil', () => {
    expect(resumoDoUsuario('Vendedor', 'Rafael Prado')).toBe('Vendedor · Rafael Prado');
    expect(resumoDoUsuario('Gerente', null)).toBe('Gerente');
    expect(resumoDoUsuario('Gerente', undefined)).toBe('Gerente');
  });
});
