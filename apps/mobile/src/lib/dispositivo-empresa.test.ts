import { describe, expect, it } from 'vitest';
import { ErroHttp } from '@macuxi/platform-sdk';

import {
  dominioDoEmail,
  ehDispositivoInvalidoDeOutroTenant,
  resolverDispositivoPorDominio,
  rotacionarDispositivoNoMapa,
} from './dispositivo-empresa';

describe('dispositivo-empresa — isolamento de dispositivo_id por domínio (RF-CORE-01 / RN-CORE-15)', () => {
  it('extrai e normaliza o domínio do e-mail', () => {
    expect(dominioDoEmail('Vendedor@Thathyany.MacuxiFDV.com.br ')).toBe('thathyany.macuxifdv.com.br');
    expect(dominioDoEmail('admin@macuxifdv.com.br')).toBe('macuxifdv.com.br');
    expect(dominioDoEmail('invalido')).toBeNull();
    expect(dominioDoEmail('a@b@c.com')).toBeNull();
    expect(dominioDoEmail('')).toBeNull();
  });

  it('migra o UUID legado para o 1º domínio e cria UUID isolado ao trocar de empresa no mesmo aparelho', () => {
    let seq = 0;
    const gerar = () => `00000000-0000-4000-8000-00000000000${++seq}`;
    const legado = '11111111-1111-4111-8111-111111111111';

    // 1ª empresa herda o legado (sem criar dispositivo extra no servidor para aparelhos já logados)
    const r1 = resolverDispositivoPorDominio(null, legado, 'vendedor@thathyany.macuxifdv.com.br', gerar);
    expect(r1.id).toBe(legado);
    expect(r1.alterouMapa).toBe(true);
    expect(r1.mapa).toEqual({ 'thathyany.macuxifdv.com.br': legado });

    // Mesmo domínio reutiliza o mesmo UUID (sem alteração no mapa)
    const r1b = resolverDispositivoPorDominio(r1.mapa, legado, 'gerente@thathyany.macuxifdv.com.br', gerar);
    expect(r1b.id).toBe(legado);
    expect(r1b.alterouMapa).toBe(false);

    // 2ª empresa (ex.: troca após logout para outro tenant) recebe UUID próprio
    const r2 = resolverDispositivoPorDominio(r1.mapa, legado, 'vendedor@outraempresa.macuxifdv.com.br', gerar);
    expect(r2.id).toBe('00000000-0000-4000-8000-000000000001');
    expect(r2.id).not.toBe(legado);
    expect(r2.alterouMapa).toBe(true);
    expect(r2.mapa).toEqual({
      'thathyany.macuxifdv.com.br': legado,
      'outraempresa.macuxifdv.com.br': '00000000-0000-4000-8000-000000000001',
    });
  });

  it('RN-CORE-15: detecta apenas 403 DISPOSITIVO_INVALIDO e NUNCA rotaciona em 423 DISPOSITIVO_BLOQUEADO', () => {
    expect(ehDispositivoInvalidoDeOutroTenant(new ErroHttp(403, 'DISPOSITIVO_INVALIDO', 'Aparelho de outra empresa.'))).toBe(true);
    expect(ehDispositivoInvalidoDeOutroTenant(new ErroHttp(423, 'DISPOSITIVO_BLOQUEADO', 'Aparelho bloqueado.'))).toBe(false);
    expect(ehDispositivoInvalidoDeOutroTenant(new ErroHttp(403, 'PERFIL_FORA_DO_APP', 'Fora do app.'))).toBe(false);
    expect(ehDispositivoInvalidoDeOutroTenant(new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'Senha errada.'))).toBe(false);
    expect(ehDispositivoInvalidoDeOutroTenant(new Error('DISPOSITIVO_INVALIDO'))).toBe(false);
  });

  it('rotaciona somente o domínio informado preservando demais empresas no mapa', () => {
    const inicial = {
      'empresa-a.macuxifdv.com.br': 'aaaa-1',
      'empresa-b.macuxifdv.com.br': 'bbbb-1',
    };
    const r = rotacionarDispositivoNoMapa(inicial, 'vendedor@empresa-b.macuxifdv.com.br', () => 'bbbb-2');
    expect(r.id).toBe('bbbb-2');
    expect(r.alterouMapa).toBe(true);
    expect(r.mapa).toEqual({
      'empresa-a.macuxifdv.com.br': 'aaaa-1',
      'empresa-b.macuxifdv.com.br': 'bbbb-2',
    });
  });
});
