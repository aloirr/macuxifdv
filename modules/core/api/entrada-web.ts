import { ErroHttpModulo, type ContextoPublico } from '@macuxi/platform-sdk';
import { CODIGOS_AUTH, type LoginSenhaRequest } from '../contracts/auth';
import { decidirEntrada } from '../domain/entrada-web';
import type { criarAutenticacao } from './autenticacao';
import { erroHttp } from './erros';
import type { SuperAdmin } from './super-admin';

type Auth = Pick<ReturnType<typeof criarAutenticacao>, 'login' | 'logout'>;

/** RN-CORE-33, ADR 0031 (emenda 2). O host retira o refresh_token antes de devolver a resposta pública. */
export async function entrarWeb(ctx: ContextoPublico<LoginSenhaRequest>, auth: Auth, sa: Pick<SuperAdmin, 'prepararLogin'>) {
  if (!ctx.dbPortal) throw erroHttp(503, 'AUTENTICACAO_INDISPONIVEL', 'O login está indisponível no momento.');
  const tentativa = await sa.prepararLogin(ctx, ctx.dbPortal, '/v1/auth/entrar');
  const portal = tentativa.conferirContas();
  const tenant = auth.login({ ...ctx, corpo: { ...ctx.corpo, app: 'web' } },
    async () => decidirEntrada(await portal) === 'plataforma');
  const [p, t] = await Promise.allSettled([portal, tenant]);
  if (p.status === 'rejected') throw p.reason;
  const acesso = p.value;
  if (acesso?.tipo === 'super_admin') {
    // Sem e-mail no tenant, ou quando a conferência do portal prevalece, o tenant devolve só a recusa genérica.
    if (t.status === 'rejected' && !(t.reason instanceof ErroHttpModulo && t.reason.codigo === CODIGOS_AUTH.credenciais)) throw t.reason;
    await tentativa.sucesso();
    return { destino: 'plataforma' as const, sessao: await tentativa.abrir(acesso) };
  }
  if (t.status === 'rejected') {
    const e: unknown = t.reason;
    if (e instanceof ErroHttpModulo && e.codigo === CODIGOS_AUTH.credenciais) {
      return tentativa.falhar('E-mail ou senha inválidos.');
    }
    // Erro de negócio do tenant só é revelado após conferir a senha certa.
    if (e instanceof ErroHttpModulo && [403, 410, 423].includes(e.status)) await tentativa.sucesso();
    throw e;
  }
  const sessao = t.value;
  try {
    await tentativa.sucesso();
    if (sessao.usuario.perfil === 'admin' && acesso?.tipo === 'admin_cliente') {
      const empresas = acesso.empresas.filter(e => e.tenant_id === sessao.tenant.id && e.usuario_id === sessao.usuario.id);
      if (empresas.length) {
        const auxiliar = await tentativa.abrir({ tipo: 'admin_cliente', empresas });
        return { destino: 'bko' as const, sessao, portal: auxiliar };
      }
    }
    return { destino: 'bko' as const, sessao };
  } catch (e) {
    // A renovação não deve sobreviver se a segunda metade da emissão falhar.
    await auth.logout({ ...ctx, corpo: { refresh_token: sessao.refresh_token } });
    throw e;
  }
}
