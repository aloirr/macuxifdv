/** Apresentação dos perfis e ordenação das contas na demonstração do login. */
import { entraEm, type Perfil } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { ondeOPerfilEntra, ordenarUsuariosDaDemo } from './acesso';

describe('onde o perfil entra (lista da demonstração)', () => {
  it('RN-CORE-33: supervisor só no Gestão; gerente no Gestão e no BKO; vendedor no Campo; admin no BKO', () => {
    expect(ondeOPerfilEntra('supervisor')).toBe('o app Macuxi Gestão');
    expect(ondeOPerfilEntra('gerente')).toBe('o app Macuxi Gestão ou o backoffice (web)');
    expect(ondeOPerfilEntra('vendedor')).toBe('o app Macuxi Campo');
    expect(ondeOPerfilEntra('admin')).toBe('o backoffice (web)');
    expect(ondeOPerfilEntra(null)).toBeNull();
  });
});

describe('ordem da lista da demonstração (T-0223)', () => {
  it('ordena por nome em pt-BR dentro de cada cartão, inclusive entre vendedores e promotores', () => {
    const contas: { name: string; perfil: Perfil | null }[] = [
      { name: 'Zeca', perfil: 'vendedor' },
      { name: 'conta 10', perfil: 'promotor' },
      { name: 'Érica', perfil: 'supervisor' },
      { name: 'Ângela', perfil: 'promotor' },
      { name: 'Conta 2', perfil: 'vendedor' },
      { name: 'Sem perfil', perfil: null },
      { name: 'ana', perfil: 'supervisor' },
    ];
    const nomesOriginais = contas.map((u) => u.name);
    const ordenadas = ordenarUsuariosDaDemo(contas);
    expect(ordenadas.filter((u) => entraEm('campo', u.perfil)).map((u) => u.name))
      .toEqual(['Ângela', 'Conta 2', 'conta 10', 'Zeca']);
    expect(ordenadas.filter((u) => !entraEm('campo', u.perfil)).map((u) => u.name))
      .toEqual(['ana', 'Érica', 'Sem perfil']);
    expect(contas.map((u) => u.name)).toEqual(nomesOriginais);
  });
});
