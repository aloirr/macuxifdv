/** Responde só a requisição de login dos E2E do portal. O mesmo simulador alimenta as páginas na aba. */
import { expect, type Page } from '@playwright/test';
import { TENANT, tokenFalsoBko, USUARIO } from './bko-falso';

export async function simularEntrada(page: Page, tetoMinutos = 480) {
  await page.route('**/api-proxy/auth/entrar', async route => {
    const { email, senha, app } = route.request().postDataJSON() as { email: string; senha: string; app: string };
    expect(app).toBe('web');
    expect(route.request().headers()['x-macuxi-csrf']).toBe('1');
    const time = email === 'time@macuxi.com.br';
    if ((!time && email !== 'admin@uma.com.br') || senha === 'errada') {
      return route.fulfill({ status: 401, json: { codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'E-mail ou senha inválidos.' } });
    }
    // O fake do portal também confere a sessão em seu storage. Use o relógio da página (inclusive nos testes de inatividade).
    const portal = await page.evaluate(({ time, tenant, tetoMinutos }) => {
      const tipo = time ? 'super_admin' : 'admin_cliente';
      const nome = time ? 'Carla Menezes' : 'Paulo Ribeiro';
      const agora = Date.now();
      const fim = (minutos: number) => new Date(agora + minutos * 60_000).toISOString();
      const token = 'token-falso-' + crypto.randomUUID();
      const empresa = time ? null : tenant;
      const empresas = empresa ? [empresa] : [];
      const estado = JSON.parse(sessionStorage.getItem('macuxi.portal.falso') ?? '{}');
      estado.sessoes = { ...estado.sessoes, [token]: { tipo, nome, uso: fim(0), teto: fim(tetoMinutos), empresa: empresa?.id ?? null, empresas: empresas.map(e => e.id) } };
      sessionStorage.setItem('macuxi.portal.falso', JSON.stringify(estado));
      return { tipo, token, empresa, empresas, expira_em: fim(15), sessao_expira_em: fim(tetoMinutos), expira_inatividade_em: fim(60),
        usuario: { nome, perfil: time ? null : 'Administrador', cargo: time ? null : 'administrativo' } };
    }, { time, tetoMinutos, tenant: { id: TENANT, nome: 'Distribuidora Uma', codigo: 'AM2808' } });
    if (portal.tipo === 'super_admin') return route.fulfill({ json: { destino: 'plataforma', sessao: portal } });
    const sessao = {
      access_token: tokenFalsoBko(USUARIO.id, TENANT), token_type: 'Bearer', expires_in: 900,
      usuario: { id: USUARIO.id, nome: USUARIO.name, nome_curto: 'Ana', perfil: 'admin', email },
      tenant: { id: TENANT, nome: USUARIO.empresa, codigo: USUARIO.codigoEmpresa, fuso: USUARIO.fuso },
    };
    return route.fulfill({ json: { destino: 'bko', sessao, portal } });
  });
}
