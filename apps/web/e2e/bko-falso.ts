/**
 * Peças comuns dos e2e do BKO (`bko-*.spec.ts`): a sessão do login real posta no navegador (usuário no `localStorage`, acesso
 * no `sessionStorage`, como o SDK grava) e a resposta JSON do `page.route`.
 */
import type { BrowserContext, Route } from '@playwright/test';

export const TENANT = '0b6f1a52-5c1e-4c4e-9a43-000000000001';
export const USUARIO = {
  id: '0b6f1a52-5c1e-4c4e-9a43-0000000000a1',
  name: 'Ana Souza',
  email: 'ana@uma.com.br',
  perfil: 'admin',
  empresa: 'Distribuidora Uma',
  fuso: 'America/Manaus',
  // sessão gravada antes da v1.0.44 (T-0209): o campo antigo continua no navegador e não derruba a sessão
  codigoEmpresa: 'AM2808',
};

/** JWT sintético válido (header.payload.sig base64url) com `sub` e `tid` compatíveis com `escopoDaEmpresa`. */
export function tokenFalsoBko(sub = USUARIO.id, tid = TENANT): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub, tid })}.assinatura-falsa-e2e`;
}

export const json = (route: Route, status: number, corpo: unknown) => route.fulfill({ status, contentType: 'application/json', body: status === 204 ? '' : JSON.stringify(corpo) });

/** Sessão como o `salvarSessaoReal` grava: usuário no `localStorage` e o acesso, com a cópia do usuário, no `sessionStorage`. */
export async function comSessao(ctx: BrowserContext, token = 'acesso-e2e') {
  await ctx.addInitScript(({ u, t }) => {
    if (sessionStorage.getItem('e2e.sessao-posta')) return;
    sessionStorage.setItem('e2e.sessao-posta', '1');
    const texto = JSON.stringify(u);
    localStorage.setItem('macuxi.web.user', texto);
    sessionStorage.setItem('macuxi.web.token', t);
    sessionStorage.setItem('macuxi.web.token.usuario', texto);
  }, { u: USUARIO, t: token });
}

/** Resposta vazia válida no contrato `MonitorResumo` para mocks de `GET /integracao/monitor` nos e2e do BKO. */
export function monitorVazioBko() {
  return {
    gerado_em: new Date().toISOString(),
    lotes_recentes: [],
    conectores: [],
    resumo_pedidos: {
      na_fila: 0,
      entregue_ao_conector: 0,
      rejeitado_pelo_erp: 0,
      presos_sem_retorno: 0,
      retidos_sem_mapeamento: 0,
      parados_desde: null,
    },
    ultima_carga_por_entidade: [],
  };
}

