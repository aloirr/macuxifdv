/**
 * Pedido de exclusão da conta pela página pública (RN-CORE-97 a; T-0221, ADR 0088): o serviço único da rota `POST /v1/publico/conta/exclusao`
 * do `apps/api`, que fica só com limite, tempo mínimo, log e `202`. A conferência é a do LOGIN (uma regra, um lugar): a empresa pelo
 * e-mail (`plataforma.tenant_por_email`, ADR 0078), no tenant o usuário do e-mail, DUAS conferências de senha sempre (atual e temporária,
 * com o hash falso quando não existe), `estadoDoLoginComAcesso` e `avaliarSenhaDoLogin`. Só quem acertou a senha, está ativo, sem bloqueio e
 * sem senha vencida grava o pedido (`registrarPedidoDeExclusao`, origem `web`). A tentativa NÃO conta para o bloqueio do login
 * (senão qualquer um bloquearia a conta de outra pessoa por aqui) e não abre sessão.
 * Não revela o e-mail: sem empresa, senha errada, usuário bloqueado ou recusa da regra voltam como resultado interno, para o log.
 */
import { ErroHttpModulo, type AcessoBanco, type ClienteBanco, type ServicoEmail, type TransacaoTenant } from '@macuxi/platform-sdk';
import { avaliarSenhaDoLogin, decidirEntradaPorEmail, estadoDoLoginComAcesso, normalizarEmail } from '../domain';
import type { ServicoDeSenhas } from './autenticacao';
import { registrarPedidoDeExclusao } from './conta-exclusao';
import { fabricaSql, type FabricaRepositorios } from './repositorio';
import { gastarTempoDeSenha, verificarSenha } from './seguranca';

/** Resultado interno (só para o log; a resposta da página não muda). */
export type ResultadoPedidoPublico = 'sem_empresa' | 'credenciais' | 'criado' | 'repetido' | 'recusado';

export interface EntradaPedidoPublico {
  /** UUID do pedido, gerado pela página. */
  id: string;
  email: string;
  senha: string;
  agora: Date;
  /** Porta de e-mail (`ctx.email`): pedido criado enfileira `conta_exclusao_recebida` na mesma transação do tenant. */
  servicoEmail?: ServicoEmail | null;
  /** Publicador de eventos da transação do tenant (a outbox é da plataforma). */
  publicador(db: ClienteBanco, quem: { tenantId: string; usuarioId: string }): Pick<TransacaoTenant, 'publicar'>;
}

/** Injeções dos testes (o padrão é o do login: SQL e argon2id reais). */
export interface DepsPedidoPublico {
  repos?: FabricaRepositorios;
  senhas?: Pick<ServicoDeSenhas, 'verificar' | 'gastar'>;
  registrar?: typeof registrarPedidoDeExclusao;
}

const senhasReais = { verificar: verificarSenha, gastar: gastarTempoDeSenha };

export async function pedirExclusaoPublica(banco: AcessoBanco, e: EntradaPedidoPublico, deps: DepsPedidoPublico = {}): Promise<{ resultado: ResultadoPedidoPublico; tenantId?: string }> {
  const repos = deps.repos ?? fabricaSql;
  const senhas = deps.senhas ?? senhasReais;
  const registrar = deps.registrar ?? registrarPedidoDeExclusao;
  /** Sempre uma conferência por senha possível; a que não existe gasta o mesmo tempo (o tempo não vira oráculo). */
  const conferir = async (phc: string | null): Promise<boolean> => {
    if (phc) return senhas.verificar(e.senha, phc);
    await senhas.gastar(e.senha);
    return false;
  };

  const email = normalizarEmail(e.email);
  const tenant = await repos.publico(banco).tenantPorEmail(email);
  if (!tenant || decidirEntradaPorEmail(tenant) === 'credenciais_sem_usuario') {
    await conferir(null);
    await conferir(null);
    return { resultado: 'sem_empresa' };
  }
  const resultado = await banco.comTenant<ResultadoPedidoPublico>(tenant.id, async (db) => {
    const u = await repos.doTenant(db).usuarioPorEmail(email);
    const certaAtual = await conferir(u?.senha_hash ?? null);
    const certaTemporaria = await conferir(u?.senha_temporaria_hash ?? null);
    if (!u) return 'credenciais';
    const senha = avaliarSenhaDoLogin({
      certaAtual,
      certaTemporaria,
      trocarSenha: u.trocar_senha,
      senhaExpiraEm: u.senha_expira_em,
      temporariaExpiraEm: u.senha_temporaria_expira_em,
      ultimoLoginEm: u.ultimo_login_em,
      agora: e.agora,
    });
    if (senha.tipo === 'errada') return 'credenciais';
    // senha certa, mas vencida ou usuário desativado/bloqueado: nada é gravado
    if (senha.tipo === 'vencida' || estadoDoLoginComAcesso({ ativo: u.ativo, acessaSistema: u.acessa_sistema !== false, bloqueadoEm: u.bloqueado_em, bloqueioAte: u.bloqueio_ate, agora: e.agora }) !== 'ok') return 'recusado';
    const tx = e.publicador(db, { tenantId: tenant.id, usuarioId: u.id });
    try {
      const r = await registrar(db, tx, { id: e.id, usuario_id: u.id, origem: 'web', agora: e.agora, email: e.servicoEmail });
      return r.criado ? 'criado' : 'repetido';
    } catch (err) {
      // RN-CORE-97 (único administrador, conta já desativada) e ID_EM_USO: a página não revela; nada foi gravado
      if (err instanceof ErroHttpModulo && err.status < 500) return 'recusado';
      throw err;
    }
  });
  return { resultado, tenantId: tenant.id };
}
