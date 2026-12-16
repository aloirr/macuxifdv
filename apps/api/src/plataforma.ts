/**
 * Portal de implantação (`fdv.macuxifdv.com.br/config` e, até o corte da ADR 0071, `config.macuxifdv.com.br`; T-0087;
 * ADR 0029; desenho docs/desenho/T-0087.md §3–§6):
 * - rotas da plataforma sem tenant: `GET|POST /v1/plataforma/empresas` (o passo Empresa usa o `planoDeOnboarding` da
 *   T-0083 sobre TODOS os manifestos, por isso mora aqui, na raiz de composição, e não no Core);
 * - fonte de dados do portal (funções `SECURITY DEFINER` `plataforma.sa_*`, banco-dados) e a auditoria de toda requisição
 *   feita com o token do portal (`plataforma.auditoria_plataforma`, no fim da resposta, também quando recusada).
 * Sem dado pessoal no log nem na auditoria: ids, modelo da rota, status, `request_id` e o prefixo do IP.
 * T-0091: o `banco` que chega aqui é o do portal (papel `macuxi_portal`, só EXECUTE nas `sa_*`), nunca o `macuxi_app`.
 * T-0093 (ADR 0031; desenho docs/desenho/T-0093.md §4 e §6): dois tipos de acesso ao portal. `GET empresas` vale para os dois
 * (a `sa_listar_tenants` filtra: o admin do cliente só vê as empresas da sessão); `POST empresas` só o super-admin (403 para o
 * cliente) e cria o admin inicial do cliente (RN-CORE-34) com a senha na RN-CORE-32 (regra e hash do Core). A auditoria leva
 * `ator_tipo` e o `usuario_id` do admin do cliente.
 * T-0094 fatia S (R-20261107-220900; 0042): o super-admin lista os admins de uma empresa e redefine a senha de um deles (senha
 * temporária na RN-CORE-32, 72 h, `trocar_senha`, sessões encerradas, "Sua senha temporária" na outbox de e-mail), tudo numa só
 * `sa_redefinir_senha_admin`; a senha só existe na memória da requisição e, cifrada, na carga do e-mail.
 */
import { randomBytes } from 'node:crypto';
import * as apiDoCore from '@macuxi/core/api';
import { CODIGOS_USUARIO, faltasNaSenha, MENSAGEM_EMAIL_EM_OUTRA_EMPRESA } from '@macuxi/core/contracts';
import { hashSenha } from '@macuxi/db';
import {
  APPS_COM_LOGIN,
  CargaEmailSchema,
  cnpjComDigitosValidos,
  CODIGOS_CNPJ,
  CriarUsuarioPlataformaEntradaSchema,
  EditarPerfilPlataformaEntradaSchema,
  EditarPerfilPlataformaRespostaSchema,
  EditarUsuarioPlataformaEntradaSchema,
  EmpresaAtualRespostaSchema,
  empresaAtivaParaSelecao,
  EscolherEmpresaPortalSchema,
  escolherEmpresaInicial,
  ListaPerfisPlataformaSchema,
  ListaUsuariosPlataformaSchema,
  ordenarEmpresasPtBr,
  PERFIS_PLATAFORMA_EDITAVEIS,
  PerfilPlataformaSessaoSchema,
  RedefinirSenhaUsuarioPlataformaEntradaSchema,
  RedefinirSenhaUsuarioPlataformaRespostaSchema,
  ROTA_PORTAL_EMPRESA_ATUAL,
  ROTA_PORTAL_PERFIS,
  ROTA_PORTAL_SESSAO,
  ROTA_PORTAL_USUARIOS,
  SessaoAtivaPortalSchema,
  SituacaoUsuarioPlataformaEntradaSchema,
  situacaoCriaEmpresa,
  ListaAdminsDaEmpresaSchema,
  perfilUsaApp,
  RedefinirSenhaAdminRespostaSchema,
  RedefinirSenhaAdminSchema,
  UsuarioDoPortalSchema,
  UsuarioPlataformaSchema,
  VALIDADE_SENHA_PROVISORIA_HORAS,
  type CargaEmail,
  type CriarEmpresa,
  CriarEmpresaRespostaSchema,
  CriarEmpresaSchema,
  empresaEmTeste,
  fusoDoTenantOuPadrao,
  gerarCodigoEmpresaAutomatico,
  linhasDosParametrosIniciais,
  ListaEmpresasDoBancoSchema,
  MODULOS_SEMPRE,
  planoDeOnboardingSemAdmin,
  type AcessoBanco,
  type AcessoPortalAutenticado,
  type AcoesDaEmpresa,
  type CriarUsuarioPlataformaEntrada,
  type EditarPerfilPlataformaEntrada,
  type EditarUsuarioPlataformaEntrada,
  type Manifesto,
  type ModuloId,
  type PerfilPlataformaEditavel,
  type PerfilPlataformaSessao,
  type TipoAcessoPortal,
  type UsuarioDoPortal,
} from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { localIsoDate } from '@macuxi/comum/fuso';
import { PRAZO_PROVISIONAR_PORTAL_MS } from './banco';
import type { ConsultaCnpj } from './consulta-cnpj';
import { ErroHttp } from './erros';

/** Linha de `plataforma.auditoria_plataforma` gravada pela API (a do login é do Core). */
export interface LinhaAuditoriaPlataforma {
  /** T-0093: quem fez (o super-admin ou o admin do cliente). */
  ator_tipo: TipoAcessoPortal;
  /** Super-admin; `null` quando o ator é o admin do cliente. */
  super_admin_id: string | null;
  /** `core.usuario.id` do admin do cliente na empresa escolhida; `null` para o super-admin e para o cliente sem empresa. */
  usuario_id: string | null;
  sessao_id: string;
  tenant_id: string | null;
  acao: string;
  metodo: string;
  /** Modelo da rota (`/v1/integracao/lotes/:id`), nunca a URL com valores nem a query. */
  rota: string;
  status: number;
  request_id: string;
  ip_prefixo: string | null;
}

/** Ator da linha de auditoria pelo tipo de acesso (nada de nome ou e-mail). */
export function atorDaAuditoria(quem: AcessoPortalAutenticado): Pick<LinhaAuditoriaPlataforma, 'ator_tipo' | 'super_admin_id' | 'usuario_id' | 'sessao_id'> {
  return quem.tipo === 'super_admin'
    ? { ator_tipo: 'super_admin', super_admin_id: quem.id, usuario_id: null, sessao_id: quem.sessao_id }
    : { ator_tipo: 'admin_cliente', super_admin_id: null, usuario_id: quem.empresa?.usuario_id ?? null, sessao_id: quem.sessao_id };
}

/** Admin inicial do cliente (RN-CORE-34) como vai ao banco: só o hash argon2id, nunca a senha. */
export interface AdminInicialProvisionar {
  email: string;
  nome: string;
  senha_hash: string;
}

/**
 * Entrada de `plataforma.sa_provisionar_tenant(sid, p jsonb)` (desenho T-0087 §5.1 e §6 item 5; T-0093 §6): a da T-0083 com
 * parâmetros e, desde a T-0093 (0039), com o admin inicial do cliente (RN-CORE-34). Sem `admin` = a função chama a
 * `provisionar_tenant` com `sem_admin` (empresa que já existe). Nunca `sem_admin` nem `redefinir_senha` na entrada (a 0039 recusa
 * com 22023; RN-CORE-31: o portal não troca senha de admin existente).
 */
export interface EntradaProvisionarPlataforma {
  codigo: string;
  nome: string;
  documento: string | null;
  fuso: string;
  plano: string;
  modulos: { modulo: ModuloId; licencas: number | null; perfis: string[] }[];
  parametros: { modulo: string; chave: string; valor: unknown }[];
  admin?: AdminInicialProvisionar;
}

/**
 * Senha do admin inicial (RN-CORE-32; desenho T-0093 §6 e §8): a regra e a normalização do e-mail são do Core; o hash é o
 * argon2id (PHC) da plataforma (`@macuxi/db`, o mesmo do `tenant:criar` e dos seeds). A API só aplica. Testes injetam a sua.
 */
export interface SenhaDoPortal {
  normalizarEmail(email: string): string;
  /** `null` = serve; senão a mensagem do Core e as faltas da RN-CORE-32 (vazia quando o problema é ser igual ao e-mail). */
  validar(senha: string, email: string): { mensagem: string; faltas: readonly string[] } | null;
  /** argon2id (PHC). */
  hash(senha: string): Promise<string>;
  /** Senha temporária do Core (RN-CORE-32; T-0094): a do "Sua senha temporária" quando o super-admin redefine a do admin. */
  gerarTemporaria(): string;
}

/**
 * Gerador da senha temporária do Core (RN-CORE-32; domain `gerarSenhaTemporaria`). Lido do `@macuxi/core/api` sem exigir o nome
 * no tipo enquanto o Core não o reexporta (pedido R-20261108-002257): ausente = a rota falha fechada (500, nada muda no banco).
 * Quando o export chegar, trocar por `import { gerarSenhaTemporaria } from '@macuxi/core/api'`.
 */
const gerarSenhaDoCore = (apiDoCore as unknown as { gerarSenhaTemporaria?: (aleatorio: (n: number) => Uint8Array) => string }).gerarSenhaTemporaria;

export const senhaDoCore: SenhaDoPortal = {
  normalizarEmail: apiDoCore.normalizarEmail,
  validar: (senha, email) => {
    const mensagem = apiDoCore.validarSenhaInicial(senha, email);
    return mensagem === null ? null : { mensagem, faltas: faltasNaSenha(senha) };
  },
  // argon2id síncrono (dezenas de ms): só no cadastro de empresa pelo super-admin, raro; o login usa o pool do Core
  hash: async (senha) => hashSenha(senha),
  gerarTemporaria: () => {
    if (!gerarSenhaDoCore) throw new Error('@macuxi/core/api sem gerarSenhaTemporaria: a redefinição de senha do admin pelo portal fica indisponível');
    return gerarSenhaDoCore((n) => randomBytes(n));
  },
};

/** Acesso às funções do portal (0035/0038/0039; T-0093: valem para os dois tipos de acesso). Testes injetam a sua. */
export interface FontePlataforma {
  /** Tenant existe, está ativo e a sessão está viva (`sa_tenant_ativo`; só o super-admin chega aqui). */
  tenantAtivo(quem: AcessoPortalAutenticado, tenantId: string, banco: AcessoBanco): Promise<boolean>;
  /** Empresas para o portal (`sa_listar_tenants`: super-admin = todas; admin do cliente = as da sessão); conferida por `ListaEmpresasDoBancoSchema`. */
  listarEmpresas(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<unknown>;
  /** `sa_provisionar_tenant` (só super-admin); `simular` = mesma chamada numa transação desfeita. */
  provisionar(quem: AcessoPortalAutenticado, entrada: EntradaProvisionarPlataforma, simular: boolean, banco: AcessoBanco): Promise<unknown>;
  auditar(linha: LinhaAuditoriaPlataforma, banco: AcessoBanco): Promise<void>;
  /** Admins da empresa (`sa_admins_da_empresa`, 0042; só super-admin; nunca hash). Linhas cruas, conferidas na rota. */
  adminsDaEmpresa(quem: AcessoPortalAutenticado, tenantId: string, banco: AcessoBanco): Promise<unknown[]>;
  /** `sa_redefinir_senha_admin` (0042): senha, sessões e e-mail na mesma transação; idempotente por `email_id`. */
  redefinirSenhaAdmin(quem: AcessoPortalAutenticado, e: EntradaRedefinirSenhaAdmin, banco: AcessoBanco): Promise<unknown>;
  /** `plataforma.super_admin.ultima_empresa_id` do super-admin (0120); ausente = fallback pt-BR. */
  ultimaEmpresa?(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<string | null>;
  /** Persiste `plataforma.super_admin.ultima_empresa_id` ao trocar empresa ativa. */
  definirUltimaEmpresa?(quem: AcessoPortalAutenticado, tenantId: string, banco: AcessoBanco): Promise<void>;
  /** Dados mínimos do usuário logado no portal (`sa_quem_sou`). */
  quemSou?(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<UsuarioDoPortal | null>;
  /** Perfil e matriz de permissões do super-admin logado (`sa_perfil_da_sessao`, 0122). */
  perfilDaSessao?(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<PerfilPlataformaSessao | null>;
  /** Lista dos perfis editáveis e contagens de usuários da plataforma (`sa_perfis_ler`, 0122; só Master). */
  lerPerfis?(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<unknown>;
  /** Atualiza matriz de permissões de um perfil editável (`sa_perfis_editar`, 0122; só Master, respeitando trava D3). */
  editarPerfil?(
    quem: AcessoPortalAutenticado,
    perfil: PerfilPlataformaEditavel,
    permissoes: EditarPerfilPlataformaEntrada['permissoes'],
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0161 (0137): lista operadores da plataforma (`sa_usuarios_listar`). */
  listarUsuariosPlataforma?(quem: AcessoPortalAutenticado, banco: AcessoBanco): Promise<unknown>;
  /** T-0161 (0137/0149): cria operador da plataforma (`sa_usuario_criar`). */
  criarUsuarioPlataforma?(
    quem: AcessoPortalAutenticado,
    dados: Pick<CriarUsuarioPlataformaEntrada, 'nome' | 'email' | 'perfil' | 'data_nascimento' | 'email_recuperacao'> & { senhaHash: string },
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0161 (0137/0149): edita operador da plataforma (`sa_usuario_editar`). */
  editarUsuarioPlataforma?(
    quem: AcessoPortalAutenticado,
    alvoId: string,
    dados: EditarUsuarioPlataformaEntrada,
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0161 (0137): ativa ou inativa operador da plataforma (`sa_usuario_situacao`). */
  alterarSituacaoUsuarioPlataforma?(
    quem: AcessoPortalAutenticado,
    alvoId: string,
    ativo: boolean,
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0161 (0137): redefine a senha de um operador da plataforma (`sa_usuario_redefinir_senha`). */
  redefinirSenhaUsuarioPlataforma?(
    quem: AcessoPortalAutenticado,
    alvoId: string,
    senhaHash: string,
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0252 (0140): define o subdomínio único da empresa (`sa_definir_subdominio_empresa`). */
  definirSubdominio?(
    quem: AcessoPortalAutenticado,
    tenantId: string,
    slugSubdominio: string,
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0252 (0126): grava ficha cadastral e endereço da empresa (`sa_gravar_dados_da_empresa`). */
  gravarFichaEmpresa?(
    quem: AcessoPortalAutenticado,
    tenantId: string,
    dados: Record<string, string | null>,
    banco: AcessoBanco,
  ): Promise<unknown>;
  /** T-0252 (0079): grava nome fantasia da empresa (`sa_gravar_nome_fantasia`). */
  gravarNomeFantasia?(
    quem: AcessoPortalAutenticado,
    tenantId: string,
    nomeFantasia: string,
    banco: AcessoBanco,
  ): Promise<unknown>;
}

/** Entrada da `sa_redefinir_senha_admin` (0042): só o hash e a carga já cifrada; nunca a senha. */
export interface EntradaRedefinirSenhaAdmin {
  tenantId: string;
  usuarioId: string;
  senhaHash: string;
  /** O e-mail lido na lista: a função confere que é o atual (55000 se mudou) e grava o e-mail para ele. */
  email: string;
  emailId: string;
  carga: Buffer;
}

/** Marcador para desfazer a transação do `simular` levando o resultado para fora. */
class Desfazer {
  constructor(readonly valor: unknown) {}
}

/**
 * Sessão revogada ou vencida ENTRE a autenticação e a chamada: as funções da 0035 lançam 28000 (desenho §6);
 * vira 401 em vez de 500. Outros erros seguem iguais.
 */
async function comSessaoViva<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === '28000') throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Sua sessão do portal expirou. Entre de novo.');
    throw e;
  }
}

/** Implementação pelas funções `sa_*` (`semTenant`: só funções SECURITY DEFINER; o RLS dá 0 linhas no resto). */
export const fontePlataformaNoBanco: FontePlataforma = {
  tenantAtivo: (quem, tenantId, banco) =>
    banco.semTenant(async (db) => (await db.query<{ ok: boolean }>('select plataforma.sa_tenant_ativo($1, $2) as ok', [quem.sessao_id, tenantId])).rows[0]?.ok === true),
  listarEmpresas: (quem, banco) =>
    comSessaoViva(() =>
      banco.semTenant(async (db) => (await db.query<{ r: unknown }>('select plataforma.sa_listar_tenants($1) as r', [quem.sessao_id])).rows[0]?.r ?? { itens: [] }),
    ),
  provisionar: (quem, entrada, simular, banco) => comSessaoViva(() => provisionarNoBanco(quem, entrada, simular, banco)),
  auditar: (linha, banco) =>
    banco.semTenant(async (db) => {
      await db.query('select plataforma.sa_auditar($1::jsonb)', [JSON.stringify(linha)]);
    }),
  adminsDaEmpresa: (quem, tenantId, banco) =>
    comSessaoViva(() => banco.semTenant(async (db) => (await db.query('select * from plataforma.sa_admins_da_empresa($1, $2)', [quem.sessao_id, tenantId])).rows)),
  redefinirSenhaAdmin: (quem, e, banco) =>
    comSessaoViva(() =>
      banco.semTenant(
        async (db) =>
          (
            await db.query('select * from plataforma.sa_redefinir_senha_admin($1, $2, $3, $4, $5, $6, $7)', [
              quem.sessao_id,
              e.tenantId,
              e.usuarioId,
              e.senhaHash,
              e.email,
              e.emailId,
              e.carga,
            ])
          ).rows[0],
      ),
    ),
  ultimaEmpresa: (quem, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) => (await db.query<{ id: string | null }>('select plataforma.sa_ultima_empresa_super_admin($1) as id', [quem.sessao_id])).rows[0]?.id ?? null,
        );
      } catch (e) {
        if (codigoPg(e) === '42883') return null;
        throw e;
      }
    }),
  definirUltimaEmpresa: (quem, tenantId, banco) =>
    comSessaoViva(async () => {
      try {
        await banco.semTenant((db) => db.query('select plataforma.sa_definir_ultima_empresa($1, $2)', [quem.sessao_id, tenantId]));
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Preferência de empresa do super-admin indisponível neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu acesso não permite gravar a última empresa.');
        if (c === 'P0002') throw new ErroHttp(404, 'TENANT_NAO_ENCONTRADO', 'Empresa não encontrada.');
        throw e;
      }
    }),
  quemSou: (quem, banco) =>
    comSessaoViva(() =>
      banco.semTenant(async (db) => {
        const r = (await db.query<{ nome: string | null; perfil: string | null; cargo: string | null }>('select nome, perfil, cargo from plataforma.sa_quem_sou($1)', [quem.sessao_id])).rows[0];
        return r?.nome ? UsuarioDoPortalSchema.parse({ nome: r.nome, perfil: r.perfil ?? null, cargo: r.cargo ?? null }) : null;
      }),
    ),
  perfilDaSessao: (quem, banco) =>
    comSessaoViva(async () => {
      try {
        const bruto = await banco.semTenant(
          async (db) => (await db.query<{ r: unknown }>('select plataforma.sa_perfil_da_sessao($1) as r', [quem.sessao_id])).rows[0]?.r ?? null,
        );
        if (bruto === null) return null;
        return PerfilPlataformaSessaoSchema.parse(bruto);
      } catch (e) {
        if (codigoPg(e) === '42883') return null;
        throw e;
      }
    }),
  lerPerfis: (quem, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) => (await db.query<{ r: unknown }>('select plataforma.sa_perfis_ler($1) as r', [quem.sessao_id])).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Perfis da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o Master acessa os perfis da plataforma.');
        throw e;
      }
    }),
  editarPerfil: (quem, perfil, permissoes, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (await db.query<{ r: unknown }>('select plataforma.sa_perfis_editar($1, $2, $3::jsonb) as r', [quem.sessao_id, perfil, JSON.stringify(permissoes)])).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Perfis da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o Master edita os perfis da plataforma.');
        if (c === '23514') throw new ErroHttp(422, 'PAR_TRAVADO', 'Esta permissão é fixa e não pode ser alterada.');
        if (c === '22023') throw new ErroHttp(400, 'VALIDACAO', 'Dados de perfil ou permissão inválidos.');
        throw e;
      }
    }),
  listarUsuariosPlataforma: (quem, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) => (await db.query<{ r: unknown }>('select plataforma.sa_usuarios_listar($1) as r', [quem.sessao_id])).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Você não tem permissão para ver os usuários da plataforma.');
        throw e;
      }
    }),
  criarUsuarioPlataforma: (quem, dados, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(async (db) => {
          const usaCamposRecuperacao = dados.data_nascimento != null || dados.email_recuperacao != null;
          const res = usaCamposRecuperacao
            ? await db.query<{ r: unknown }>('select plataforma.sa_usuario_criar($1, $2, $3, $4, $5, $6, $7) as r', [
                quem.sessao_id,
                dados.nome,
                dados.email,
                dados.perfil,
                dados.senhaHash,
                dados.data_nascimento ?? null,
                dados.email_recuperacao ?? null,
              ])
            : await db.query<{ r: unknown }>('select plataforma.sa_usuario_criar($1, $2, $3, $4, $5) as r', [
                quem.sessao_id,
                dados.nome,
                dados.email,
                dados.perfil,
                dados.senhaHash,
              ]);
          return res.rows[0]?.r ?? null;
        });
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Você não tem permissão para criar este usuário.');
        if (c === '23505') throw new ErroHttp(409, 'EMAIL_EM_USO', 'Já existe um usuário da plataforma com este e-mail.');
        if (c === '22023') throw new ErroHttp(400, 'VALIDACAO', 'Dados inválidos para criar usuário da plataforma.');
        throw e;
      }
    }),
  editarUsuarioPlataforma: (quem, alvoId, dados, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(async (db) => {
          const usaCamposRecuperacao = dados.data_nascimento !== undefined || dados.email_recuperacao !== undefined;
          const res = usaCamposRecuperacao
            ? await db.query<{ r: unknown }>('select plataforma.sa_usuario_editar($1, $2, $3, $4, $5, $6, $7, $8, $9) as r', [
                quem.sessao_id,
                alvoId,
                dados.nome ?? null,
                dados.email ?? null,
                dados.perfil ?? null,
                dados.data_nascimento ?? null,
                dados.email_recuperacao ?? null,
                dados.data_nascimento !== undefined,
                dados.email_recuperacao !== undefined,
              ])
            : await db.query<{ r: unknown }>('select plataforma.sa_usuario_editar($1, $2, $3, $4, $5) as r', [
                quem.sessao_id,
                alvoId,
                dados.nome ?? null,
                dados.email ?? null,
                dados.perfil ?? null,
              ]);
          return res.rows[0]?.r ?? null;
        });
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Você não tem permissão para editar este usuário.');
        if (c === 'P0002') throw new ErroHttp(404, 'NAO_ENCONTRADO', 'Usuário da plataforma não encontrado.');
        if (c === '23505') throw new ErroHttp(409, 'EMAIL_EM_USO', 'Já existe um usuário da plataforma com este e-mail.');
        if (c === '22023') throw new ErroHttp(400, 'VALIDACAO', 'Dados inválidos para editar usuário da plataforma.');
        throw e;
      }
    }),
  alterarSituacaoUsuarioPlataforma: (quem, alvoId, ativo, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (await db.query<{ r: unknown }>('select plataforma.sa_usuario_situacao($1, $2, $3) as r', [quem.sessao_id, alvoId, ativo])).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Você não tem permissão para alterar a situação deste usuário.');
        if (c === 'P0002') throw new ErroHttp(404, 'NAO_ENCONTRADO', 'Usuário da plataforma não encontrado.');
        if (c === '22023') throw new ErroHttp(400, 'VALIDACAO', 'Dados inválidos.');
        throw e;
      }
    }),
  redefinirSenhaUsuarioPlataforma: (quem, alvoId, senhaHash, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (await db.query<{ r: unknown }>('select plataforma.sa_usuario_redefinir_senha($1, $2, $3) as r', [quem.sessao_id, alvoId, senhaHash])).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '42883') throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Você não tem permissão para redefinir a senha deste usuário.');
        if (c === 'P0002') throw new ErroHttp(404, 'NAO_ENCONTRADO', 'Usuário da plataforma não encontrado.');
        if (c === '22023') throw new ErroHttp(400, 'VALIDACAO', 'Dados inválidos.');
        throw e;
      }
    }),
  definirSubdominio: (quem, tenantId, slugSubdominio, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (
              await db.query<{ r: unknown }>('select plataforma.sa_definir_subdominio_empresa($1::uuid, $2::uuid, $3) as r', [
                quem.sessao_id,
                tenantId,
                slugSubdominio,
              ])
            ).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '23505') throw new ErroHttp(409, 'SUBDOMINIO_EM_USO', 'Este subdomínio já está em uso por outra empresa.', { campo: 'slug_subdominio' });
        if (c === '22023') throw new ErroHttp(422, 'SUBDOMINIO_INVALIDO', 'Subdomínio inválido ou reservado.', { campo: 'slug_subdominio' });
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu acesso não permite definir o subdomínio da empresa.');
        throw e;
      }
    }),
  gravarFichaEmpresa: (quem, tenantId, dados, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (
              await db.query<{ r: unknown }>('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb) as r', [
                quem.sessao_id,
                tenantId,
                JSON.stringify(dados),
              ])
            ).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '22023' || c === '23514') throw new ErroHttp(422, 'CADASTRO_EMPRESA_INVALIDO', 'Confira os dados cadastrais da empresa.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu acesso não permite gravar o cadastro da empresa.');
        throw e;
      }
    }),
  gravarNomeFantasia: (quem, tenantId, nomeFantasia, banco) =>
    comSessaoViva(async () => {
      try {
        return await banco.semTenant(
          async (db) =>
            (
              await db.query<{ r: unknown }>('select plataforma.sa_gravar_nome_fantasia($1, $2, $3) as r', [
                quem.sessao_id,
                tenantId,
                nomeFantasia,
              ])
            ).rows[0]?.r ?? null,
        );
      } catch (e) {
        const c = codigoPg(e);
        if (c === '22023' || c === '23514') throw new ErroHttp(422, 'CADASTRO_EMPRESA_INVALIDO', 'Nome fantasia inválido.');
        if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu acesso não permite gravar o nome fantasia.');
        throw e;
      }
    }),
};

/** `set local` do prazo da `sa_provisionar_tenant` (desenho T-0091 §3 item 5; o valor é constante, não entrada). */
export const SQL_PRAZO_PROVISIONAR = `set local statement_timeout = '${PRAZO_PROVISIONAR_PORTAL_MS}ms'`;

/**
 * `sa_provisionar_tenant`; com `simular`, a mesma chamada numa transação desfeita (o resultado sai pelo `Desfazer`).
 * T-0091: roda no papel `macuxi_portal`, invisível ao horizonte do pull do `macuxi_app`, e grava `plataforma.parametro`
 * (entidade de sync): o prazo curto da transação (abaixo da margem do horizonte) garante que a linha nunca fique atrás do cursor.
 */
async function provisionarNoBanco(quem: AcessoPortalAutenticado, entrada: EntradaProvisionarPlataforma, simular: boolean, banco: AcessoBanco): Promise<unknown> {
  const chamar = async (db: Parameters<Parameters<AcessoBanco['semTenant']>[0]>[0]) => {
    await db.query(SQL_PRAZO_PROVISIONAR);
    return (await db.query<{ r: unknown }>('select plataforma.sa_provisionar_tenant($1, $2::jsonb) as r', [quem.sessao_id, JSON.stringify(entrada)])).rows[0]?.r;
  };
  if (!simular) return banco.semTenant(chamar);
  try {
    await banco.semTenant(async (db) => {
      throw new Desfazer(await chamar(db));
    });
  } catch (e) {
    if (e instanceof Desfazer) return e.valor;
    throw e;
  }
  return undefined;
}

/** Prefixo do IP para a auditoria (LGPD: nunca o endereço inteiro): IPv4 /24, IPv6 /48. */
export function prefixoDoIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (ip.includes(':')) {
    const [cabeca = ''] = ip.split('::');
    const grupos = cabeca.split(':').filter(Boolean).slice(0, 3);
    while (grupos.length < 3) grupos.push('0');
    return `${grupos.join(':').toLowerCase()}::/48`;
  }
  return null;
}

/** Quem entrou pelo portal (super-admin ou admin do cliente) e o tenant da requisição, guardados para a auditoria do `onResponse`. */
export interface MarcaPortal {
  quem: AcessoPortalAutenticado;
  tenantId: string | null;
}
const MARCAS = new WeakMap<FastifyRequest, MarcaPortal>();
export const marcarPortal = (req: FastifyRequest, m: MarcaPortal): void => void MARCAS.set(req, m);
export const marcaPortal = (req: FastifyRequest): MarcaPortal | undefined => MARCAS.get(req);

/** Resposta da função `sa_provisionar_tenant` (o resumo da T-0083 §3, com os parâmetros gravados e, desde a T-0093, o admin). */
const RespostaProvisionarPlataformaSchema = z.object({
  tenant_id: z.string().uuid().nullable(),
  resultado: z.enum(['criado', 'atualizado', 'sem_mudanca']),
  modulos_adicionados: z.array(z.string()).default([]),
  parametros_gravados: z.array(z.string()).default([]),
  avisos: z.array(z.string()).default([]),
  admin: z.enum(['criado', 'existente', 'sem_admin']).optional(),
});

/**
 * Empresa NOVA sem admin inicial (RN-CORE-34): a `sa_provisionar_tenant` recusa com SQLSTATE 22023 e `hint` `RN-CORE-34`
 * (combinado com o banco-dados: só ele sabe, na mesma transação, se a empresa já existe).
 */
const ehSemAdminNaEmpresaNova = (e: unknown): boolean => {
  const x = e as { code?: unknown; hint?: unknown } | null;
  return x?.code === '22023' && x.hint === 'RN-CORE-34';
};

/**
 * Admin inicial com o e-mail de um usuário ativo de outra empresa (ADR 0078, D2 e D4; RN-CORE-32): o `insert into core.usuario`
 * da `sa_provisionar_tenant` bate no índice global `core.usuario_email_global_uk` (23505). A transação volta inteira.
 */
const ehEmailEmOutraEmpresa = (e: unknown): boolean => {
  const x = e as { code?: unknown; constraint?: unknown } | null;
  return x?.code === '23505' && x.constraint === 'usuario_email_global_uk';
};

export interface DepsRotasPlataforma {
  manifestos: readonly Manifesto[];
  acesso: AcessoBanco;
  fonte: FontePlataforma;
  /** Quem entrou pelo portal (`autenticarPortal` do Core); `null` = 401. */
  autenticar(req: FastifyRequest): Promise<AcessoPortalAutenticado | null>;
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  /** Regra, e-mail e hash da senha do admin inicial (padrão: `senhaDoCore`). */
  senha?: SenhaDoPortal;
  /**
   * T-0094: e-mail transacional para o "Sua senha temporária" do admin (a carga vai cifrada à `sa_redefinir_senha_admin`, que grava a
   * outbox na mesma transação). `null` ou `disponivel() = false` = 503 `EMAIL_INDISPONIVEL` antes de mudar nada.
   */
  email?: EmailDoPortal | null;
  /** ADR 0048 e R-20261114-144000 (item 3): a Receita confere o CNPJ antes de criar a empresa (sem ela, nada é criado). */
  consultaCnpj: ConsultaCnpj;
  /**
   * ADR 0052 (só com `MACUXI_EMPRESA_ACOES=1`): bloco `acoes` de cada empresa, por `id` (`Map<tenant_id, AcoesDaEmpresa>`).
   * Vazio para o admin do cliente (só o super-admin vê as ações). Ausente = a lista sai sem `acoes`.
   */
  acoesDasEmpresas?: (quem: AcessoPortalAutenticado) => Promise<Map<string, AcoesDaEmpresa>>;
  /** Relógio do `em_teste` da lista de empresas (padrão: agora). */
  agora?: () => Date;
}

/** O que a rota do portal precisa do e-mail: saber se há adaptador e cifrar a carga com o AAD da linha da outbox. */
export interface EmailDoPortal {
  disponivel(): boolean;
  cifrar(carga: CargaEmail, aad: { id: string; tenant_id: string; modelo: 'nova_senha' }): Buffer;
}

const LinhaRedefinirSenhaAdminSchema = z.object({ email_id: z.string().uuid(), senha_expira_em: z.coerce.date(), repetida: z.boolean() });
const iso = (d: unknown): string | null => (d instanceof Date ? d.toISOString() : typeof d === 'string' ? new Date(d).toISOString() : null);
const ParamsEmpresa = z.object({ tenant_id: z.string().uuid() }).strict();
const ParamsAdmin = z.object({ tenant_id: z.string().uuid(), usuario_id: z.string().uuid() }).strict();
const codigoPg = (e: unknown): unknown => (e as { code?: unknown } | null)?.code;

/** Segundos sugeridos no `Retry-After` quando a Receita está fora. */
const ESPERA_RECEITA_FORA_S = 30;

/**
 * "CNPJ inválido não se cria empresa" (dono do produto, R-20261114-144000, item 3; ADR 0048): antes de ir ao banco, o passo
 * Empresa confere o CNPJ na Receita (mesma consulta e cache do `POST /v1/plataforma/cnpj`). Só ATIVA segue; não encontrado,
 * outra situação ou a Receita fora recusam, também no `simular`. Log sem o CNPJ.
 */
export async function exigirCnpjAtivo(req: FastifyRequest, consulta: ConsultaCnpj, cnpj: string, reply: FastifyReply): Promise<void> {
  const r = await consulta.consultar(cnpj);
  req.log.info({ cnpj_empresa: { resultado: r.resultado, cache: r.cache, ...(r.resultado === 'ok' ? { situacao: r.dados.situacao_cadastral, fonte: r.dados.fonte } : {}) } }, 'CNPJ da empresa na Receita');
  if (r.resultado === 'ok') {
    const situacao = r.dados.situacao_cadastral;
    if (situacaoCriaEmpresa(situacao)) return;
    throw new ErroHttp(422, CODIGOS_CNPJ.inativo, `Este CNPJ não está ativo na Receita (situação: ${situacao}). A empresa não foi criada.`, { campo: 'cnpj', situacao_cadastral: situacao });
  }
  if (r.resultado === 'invalido') throw new ErroHttp(400, CODIGOS_CNPJ.invalido, 'CNPJ inválido: confira os dígitos.', { campo: 'cnpj' });
  if (r.resultado === 'nao_encontrado') {
    throw new ErroHttp(422, CODIGOS_CNPJ.naoEncontrado, 'CNPJ não encontrado na Receita Federal. Confira o número. A empresa não foi criada.', { campo: 'cnpj' });
  }
  reply.header('retry-after', String(ESPERA_RECEITA_FORA_S));
  throw new ErroHttp(503, CODIGOS_CNPJ.fonteFora, 'A consulta à Receita está fora do ar e a empresa não foi criada. Tente de novo em instantes.');
}

/** O que `criarEmpresaNoPortal` precisa (o mesmo de `registrarRotasPlataforma`). */
export type DepsCriarEmpresa = Pick<DepsRotasPlataforma, 'manifestos' | 'acesso' | 'fonte' | 'senha'>;

function textoLimpo(v: string | null | undefined): string | null {
  const s = (v ?? '').trim();
  return s ? s : null;
}

function digitosExatos(v: string | null | undefined, tamanho: number): string | null {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === tamanho ? d : null;
}

function montarFichaParaBanco(razaoSocial: string, ficha: NonNullable<CriarEmpresa['ficha']>): Record<string, string | null> {
  const ufLimpa = textoLimpo(ficha.uf)?.toUpperCase() ?? null;
  const telDig = textoLimpo(ficha.telefone)?.replace(/\D/g, '') ?? '';
  const telefoneLimpo = telDig.length >= 10 && telDig.length <= 11 ? telDig : null;
  const ieBruta = textoLimpo(ficha.inscricao_estadual);
  let ieLimpa: string | null = null;
  if (ieBruta) {
    if (ieBruta.toUpperCase() === 'ISENTO') ieLimpa = 'ISENTO';
    else {
      const ieDig = ieBruta.replace(/\D/g, '');
      ieLimpa = ieDig.length >= 2 && ieDig.length <= 14 ? ieDig : ieBruta;
    }
  }
  const base: Record<string, string | null> = {
    razao_social: razaoSocial.trim(),
    logradouro: textoLimpo(ficha.logradouro),
    numero: textoLimpo(ficha.numero),
    complemento: textoLimpo(ficha.complemento),
    bairro: textoLimpo(ficha.bairro),
    municipio: textoLimpo(ficha.municipio),
    uf: ufLimpa && /^[A-Z]{2}$/.test(ufLimpa) ? ufLimpa : null,
    cep: digitosExatos(ficha.cep, 8),
    telefone: telefoneLimpo,
    email: textoLimpo(ficha.email),
    inscricao_estadual: ieLimpa,
  };
  if (ficha.porte !== undefined) base.porte = ficha.porte ?? null;
  if (ficha.regime_tributario !== undefined) base.regime_tributario = ficha.regime_tributario ?? null;
  if (ficha.municipio_ibge !== undefined) base.municipio_ibge = digitosExatos(ficha.municipio_ibge, 7);
  if (ficha.cnae_principal !== undefined) base.cnae_principal = digitosExatos(ficha.cnae_principal, 7);
  if (ficha.cnae_principal_descricao !== undefined) base.cnae_principal_descricao = textoLimpo(ficha.cnae_principal_descricao);
  if (ficha.cnae_secundarios !== undefined) base.cnae_secundarios = textoLimpo(ficha.cnae_secundarios);
  if (ficha.situacao_cadastral !== undefined) base.situacao_cadastral = textoLimpo(ficha.situacao_cadastral);
  if (ficha.situacao_cadastral_data !== undefined) base.situacao_cadastral_data = textoLimpo(ficha.situacao_cadastral_data);
  if (ficha.data_abertura !== undefined) base.data_abertura = textoLimpo(ficha.data_abertura);
  if (ficha.natureza_juridica !== undefined) base.natureza_juridica = textoLimpo(ficha.natureza_juridica);
  if (ficha.receita_consultada_em !== undefined) base.receita_consultada_em = textoLimpo(ficha.receita_consultada_em);
  return base;
}

/**
 * Passo Empresa do portal (RN-CORE-31/32/34; desenho T-0087 §6 e T-0093 §6): o corpo do `POST /v1/plataforma/empresas`, reusado
 * pelo `POST /v1/plataforma/empresas-com-plano` (ADR 0047). Quem chama já conferiu o super-admin e validou `e`; marca a auditoria
 * com o `tenant_id` da resposta e responde com o `status`. `conferirCnpj` roda depois das validações locais e antes do banco
 * (ADR 0048, item 8: a Receita confere o CNPJ, também no `simular`).
 */
export async function criarEmpresaNoPortal(
  dep: DepsCriarEmpresa,
  quem: AcessoPortalAutenticado,
  e: CriarEmpresa,
  conferirCnpj?: () => Promise<void>,
): Promise<{ status: 200 | 201; resposta: z.output<typeof CriarEmpresaRespostaSchema> }> {
  const senha = dep.senha ?? senhaDoCore;
  const codigoResolvido = e.codigo ?? gerarCodigoEmpresaAutomatico(e.ficha?.uf, e.cnpj);
  const pedidos = new Set<ModuloId>([...MODULOS_SEMPRE, ...e.modulos.map((m) => m.modulo)]);
  const licencas = Object.fromEntries(e.modulos.filter((m) => m.licencas !== null).map((m) => [m.modulo, m.licencas as number]));
  const plano = planoDeOnboardingSemAdmin({ codigo: codigoResolvido, nome: e.razao_social, documento: e.cnpj, fuso: e.fuso, modulos: [...pedidos], licencas }, dep.manifestos);
  if (!plano.ok) {
    const [primeiro] = plano.erros;
    throw new ErroHttp(422, 'RN-CORE-31', primeiro?.mensagem ?? 'Empresa inválida.', {
      erros: plano.erros.map((x) => ({ codigo: x.codigo, campo: x.campo, ...(x.modulo ? { modulo: x.modulo } : {}), ...(x.dependencia ? { dependencia: x.dependencia } : {}), mensagem: x.mensagem })),
    });
  }
  // admin inicial (RN-CORE-34) com a senha master na RN-CORE-32; ao banco vai só o hash (também no simular: confere tudo)
  let admin: AdminInicialProvisionar | null = null;
  if (e.admin) {
    const email = senha.normalizarEmail(e.admin.email);
    const problema = senha.validar(e.admin.senha, email);
    if (problema) throw new ErroHttp(422, 'RN-CORE-32', problema.mensagem, { campo: 'admin.senha', faltas: [...problema.faltas] });
    admin = { email, nome: e.admin.nome, senha_hash: await senha.hash(e.admin.senha) };
  }
  if (conferirCnpj) await conferirCnpj();
  // parâmetros iniciais só valem para o Vendedor licenciado (sem ele, as chaves ficariam soltas)
  const parametros = pedidos.has('vendedor') ? linhasDosParametrosIniciais(e.parametros) : [];
  const entrada: EntradaProvisionarPlataforma = {
    ...plano.plano.tenant,
    modulos: plano.plano.modulos.map((m) => ({ modulo: m.modulo, licencas: m.licencas, perfis: [...m.perfis] })),
    parametros,
    ...(admin ? { admin } : {}),
  };

  const temComplemento = !e.simular && (Boolean(e.slug_subdominio) || Boolean(e.ficha));
  const executarProvisionamento = async (bancoExec: AcessoBanco): Promise<{ r: z.output<typeof RespostaProvisionarPlataformaSchema>; slugGravado: string | null }> => {
    let bruto: unknown;
    try {
      bruto = await dep.fonte.provisionar(quem, entrada, e.simular, bancoExec);
    } catch (erro) {
      if (ehSemAdminNaEmpresaNova(erro)) throw new ErroHttp(422, 'RN-CORE-34', 'Informe o administrador da empresa.', { campo: 'admin' });
      // 409 da ADR 0078 (D4), com a frase do Core; o erro do banco (o `detail` leva o e-mail) não segue adiante nem vai ao log
      if (ehEmailEmOutraEmpresa(erro)) throw new ErroHttp(409, CODIGOS_USUARIO.emailEmOutraEmpresa, MENSAGEM_EMAIL_EM_OUTRA_EMPRESA, { campo: 'admin.email' });
      throw erro;
    }
    const parsed = RespostaProvisionarPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_provisionar_tenant devolveu formato diferente do combinado (desenho T-0087 §6)');
    let slugGravado: string | null = e.slug_subdominio ?? null;
    if (!e.simular && parsed.data.tenant_id) {
      if (e.slug_subdominio && dep.fonte.definirSubdominio) {
        const resSub = await dep.fonte.definirSubdominio(quem, parsed.data.tenant_id, e.slug_subdominio, bancoExec);
        if (resSub && typeof resSub === 'object' && 'slug_subdominio' in resSub && typeof (resSub as { slug_subdominio?: unknown }).slug_subdominio === 'string') {
          slugGravado = (resSub as { slug_subdominio: string }).slug_subdominio;
        }
      }
      if (e.ficha && dep.fonte.gravarFichaEmpresa) {
        await dep.fonte.gravarFichaEmpresa(quem, parsed.data.tenant_id, montarFichaParaBanco(e.razao_social, e.ficha), bancoExec);
      }
      const fantasia = textoLimpo(e.ficha?.nome_fantasia);
      if (fantasia && dep.fonte.gravarNomeFantasia) {
        await dep.fonte.gravarNomeFantasia(quem, parsed.data.tenant_id, fantasia, bancoExec);
      }
    }
    return { r: parsed.data, slugGravado };
  };

  const { r, slugGravado } = temComplemento
    ? await dep.acesso.semTenant(async (db) => {
        const naTransacao: AcessoBanco = { semTenant: (fn) => fn(db), comTenant: () => Promise.reject(new Error('sem tenant no portal')) };
        return executarProvisionamento(naTransacao);
      })
    : await executarProvisionamento(dep.acesso);

  const resposta = CriarEmpresaRespostaSchema.parse({
    tenant_id: r.tenant_id,
    codigo: plano.plano.tenant.codigo,
    ...(slugGravado ? { slug_subdominio: slugGravado } : {}),
    resultado: r.resultado,
    modulos_adicionados: r.modulos_adicionados.filter((m) => pedidos.has(m as ModuloId)),
    parametros_gravados: r.parametros_gravados,
    avisos: r.avisos,
    admin: r.admin === 'criado' || r.admin === 'existente' ? r.admin : null,
    simulado: e.simular,
  });
  return { status: e.simular || r.resultado !== 'criado' ? 200 : 201, resposta };
}

/** `GET|POST /v1/plataforma/empresas`. */
export function registrarRotasPlataforma(app: FastifyInstance, dep: DepsRotasPlataforma): void {
  const senha = dep.senha ?? senhaDoCore;
  const exigir = async (req: FastifyRequest): Promise<AcessoPortalAutenticado> => {
    const quem = await dep.autenticar(req);
    if (!quem) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Entre no portal para continuar.');
    marcarPortal(req, { quem, tenantId: quem.tipo === 'admin_cliente' ? (quem.empresa?.tenant_id ?? null) : null });
    return quem;
  };

  const listarDoBanco = async (quem: AcessoPortalAutenticado) => {
    const r = ListaEmpresasDoBancoSchema.safeParse(await dep.fonte.listarEmpresas(quem, dep.acesso));
    if (!r.success) throw new Error('sa_listar_tenants devolveu formato diferente do combinado (desenho T-0087 §4)');
    return r.data.itens;
  };

  // Sessão ativa do portal: super_admin resolve ultima_empresa_id + fallback pt-BR; admin_cliente reflete a sessão viva.
  app.get(ROTA_PORTAL_SESSAO, async (req, reply) => {
    const quem = await exigir(req);
    const itens = await listarDoBanco(quem);
    const ativasOrdenadas = ordenarEmpresasPtBr(itens.filter(empresaAtivaParaSelecao)).map((e) => ({
      id: e.id,
      codigo: e.codigo,
      nome: e.razao_social,
    }));
    let empresa: { id: string; codigo: string; nome: string } | null = null;
    if (quem.tipo === 'super_admin') {
      const ultimaEmpresaId = (await dep.fonte.ultimaEmpresa?.(quem, dep.acesso)) ?? null;
      empresa = escolherEmpresaInicial({ empresas: ativasOrdenadas, ultimaEmpresaId, jaOrdenadas: true });
    } else if (quem.empresa) {
      const alvo = quem.empresa.tenant_id.toLowerCase();
      empresa = ativasOrdenadas.find((e) => e.id.toLowerCase() === alvo) ?? null;
    }
    let usuario: UsuarioDoPortal | null = null;
    if (dep.fonte.quemSou) {
      try {
        usuario = await dep.fonte.quemSou(quem, dep.acesso);
      } catch (e) {
        if (e instanceof ErroHttp) throw e;
        req.log.warn({ err: e }, 'quemSou falhou ao ler usuário da sessão do portal');
        usuario = null;
      }
    }
    let perfilPlataforma: PerfilPlataformaSessao | null = null;
    if (quem.tipo === 'super_admin' && dep.fonte.perfilDaSessao) {
      try {
        perfilPlataforma = await dep.fonte.perfilDaSessao(quem, dep.acesso);
      } catch (e) {
        if (e instanceof ErroHttp) throw e;
        req.log.warn({ err: e }, 'perfilDaSessao falhou ao ler perfil da plataforma na sessão');
        perfilPlataforma = null;
      }
    }
    marcarPortal(req, { quem, tenantId: empresa?.id ?? null });
    return reply.header('cache-control', 'private, no-store').send(
      SessaoAtivaPortalSchema.parse({
        tipo: quem.tipo,
        empresa,
        empresas: ativasOrdenadas,
        usuario,
        ...(perfilPlataforma ? { perfil_plataforma: perfilPlataforma.perfil, matriz_plataforma: perfilPlataforma.matriz } : { perfil_plataforma: null, matriz_plataforma: null }),
      }),
    );
  });

  // Perfis da plataforma (P1, 0122): só o Master lê e edita (403 para Administrador, Analista e admin_cliente).
  app.get(ROTA_PORTAL_PERFIS, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o Master acessa os perfis da plataforma.');
    }
    if (!dep.fonte.lerPerfis) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Perfis da plataforma indisponíveis neste servidor.');
    }
    const bruto = await dep.fonte.lerPerfis(quem, dep.acesso);
    const parsed = ListaPerfisPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_perfis_ler devolveu formato diferente do combinado (P1 / 0122)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  app.put<{ Params: { perfil: string } }>(`${ROTA_PORTAL_PERFIS}/:perfil`, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o Master edita os perfis da plataforma.');
    }
    const perfil = req.params.perfil;
    if (!(PERFIS_PLATAFORMA_EDITAVEIS as readonly string[]).includes(perfil)) {
      throw new ErroHttp(422, 'PERFIL_NAO_EDITAVEL', 'Apenas os perfis Administrador e Analista podem ser editados.');
    }
    const corpo = dep.validar(EditarPerfilPlataformaEntradaSchema, req.body, 'corpo') as z.output<typeof EditarPerfilPlataformaEntradaSchema>;
    if (!dep.fonte.editarPerfil) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Perfis da plataforma indisponíveis neste servidor.');
    }
    const bruto = await dep.fonte.editarPerfil(quem, perfil as PerfilPlataformaEditavel, corpo.permissoes, dep.acesso);
    const parsed = EditarPerfilPlataformaRespostaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_perfis_editar devolveu formato diferente do combinado (P1 / 0122)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  // T-0161 (0137): gestão dos operadores da plataforma (/config/usuarios).
  const ParamsUsuarioId = z.object({ id: z.string().uuid() });
  const hashDaSenha = dep.senha?.hash ?? ((s: string) => Promise.resolve(hashSenha(s)));

  app.get(ROTA_PORTAL_USUARIOS, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi acessa os usuários da plataforma.');
    }
    if (!dep.fonte.listarUsuariosPlataforma) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
    }
    const bruto = await dep.fonte.listarUsuariosPlataforma(quem, dep.acesso);
    const parsed = ListaUsuariosPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_usuarios_listar devolveu formato diferente do combinado (T-0161 / 0137)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  app.post(ROTA_PORTAL_USUARIOS, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi cria usuários da plataforma.');
    }
    const corpo = dep.validar(CriarUsuarioPlataformaEntradaSchema, req.body, 'corpo') as CriarUsuarioPlataformaEntrada;
    if (!dep.fonte.criarUsuarioPlataforma) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
    }
    const senhaHash = await hashDaSenha(corpo.senha);
    const bruto = await dep.fonte.criarUsuarioPlataforma(
      quem,
      {
        nome: corpo.nome,
        email: corpo.email,
        perfil: corpo.perfil,
        senhaHash,
        data_nascimento: corpo.data_nascimento ?? null,
        email_recuperacao: corpo.email_recuperacao ?? null,
      },
      dep.acesso,
    );
    const parsed = UsuarioPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_usuario_criar devolveu formato diferente do combinado (T-0161 / 0137)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.code(201).header('cache-control', 'private, no-store').send(parsed.data);
  });

  app.patch<{ Params: { id: string } }>(`${ROTA_PORTAL_USUARIOS}/:id`, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi edita usuários da plataforma.');
    }
    const { id } = dep.validar(ParamsUsuarioId, req.params, 'caminho') as z.output<typeof ParamsUsuarioId>;
    const corpo = dep.validar(EditarUsuarioPlataformaEntradaSchema, req.body, 'corpo') as EditarUsuarioPlataformaEntrada;
    if (!dep.fonte.editarUsuarioPlataforma) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
    }
    const bruto = await dep.fonte.editarUsuarioPlataforma(quem, id, corpo, dep.acesso);
    const parsed = UsuarioPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_usuario_editar devolveu formato diferente do combinado (T-0161 / 0137)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  app.post<{ Params: { id: string } }>(`${ROTA_PORTAL_USUARIOS}/:id/situacao`, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi altera a situação de usuários da plataforma.');
    }
    const { id } = dep.validar(ParamsUsuarioId, req.params, 'caminho') as z.output<typeof ParamsUsuarioId>;
    const { ativo } = dep.validar(SituacaoUsuarioPlataformaEntradaSchema, req.body, 'corpo') as z.output<typeof SituacaoUsuarioPlataformaEntradaSchema>;
    if (!dep.fonte.alterarSituacaoUsuarioPlataforma) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
    }
    const bruto = await dep.fonte.alterarSituacaoUsuarioPlataforma(quem, id, ativo, dep.acesso);
    const parsed = UsuarioPlataformaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_usuario_situacao devolveu formato diferente do combinado (T-0161 / 0137)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  app.post<{ Params: { id: string } }>(`${ROTA_PORTAL_USUARIOS}/:id/redefinir-senha`, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi redefine a senha de usuários da plataforma.');
    }
    const { id } = dep.validar(ParamsUsuarioId, req.params, 'caminho') as z.output<typeof ParamsUsuarioId>;
    const { senha } = dep.validar(RedefinirSenhaUsuarioPlataformaEntradaSchema, req.body, 'corpo') as z.output<typeof RedefinirSenhaUsuarioPlataformaEntradaSchema>;
    if (!dep.fonte.redefinirSenhaUsuarioPlataforma) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Usuários da plataforma indisponíveis neste servidor.');
    }
    const senhaHash = await hashDaSenha(senha);
    const bruto = await dep.fonte.redefinirSenhaUsuarioPlataforma(quem, id, senhaHash, dep.acesso);
    const parsed = RedefinirSenhaUsuarioPlataformaRespostaSchema.safeParse(bruto);
    if (!parsed.success) throw new Error('sa_usuario_redefinir_senha devolveu formato diferente do combinado (T-0161 / 0137)');
    marcarPortal(req, { quem, tenantId: null });
    return reply.header('cache-control', 'private, no-store').send(parsed.data);
  });

  // Troca de empresa ativa no portal (exclusivo super_admin: persiste ultima_empresa_id; admin_cliente usa /v1/plataforma/auth/empresa).
  app.patch(ROTA_PORTAL_EMPRESA_ATUAL, async (req, reply) => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Use a troca de empresa da sessão para alternar de empresa.');
    }
    const { tenant_id } = dep.validar(EscolherEmpresaPortalSchema, req.body, 'corpo') as z.output<typeof EscolherEmpresaPortalSchema>;
    const itens = await listarDoBanco(quem);
    const encontrada = itens.find((e) => e.id.toLowerCase() === tenant_id.toLowerCase());
    if (!encontrada) throw new ErroHttp(404, 'TENANT_NAO_ENCONTRADO', 'Empresa não encontrada.');
    if (!empresaAtivaParaSelecao(encontrada)) {
      throw new ErroHttp(422, 'EMPRESA_INATIVA', 'Somente empresas ativas podem ser selecionadas.');
    }
    if (!dep.fonte.definirUltimaEmpresa) {
      throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Preferência de empresa do super-admin indisponível neste servidor.');
    }
    await dep.fonte.definirUltimaEmpresa(quem, encontrada.id, dep.acesso);
    marcarPortal(req, { quem, tenantId: encontrada.id });
    return reply
      .header('cache-control', 'private, no-store')
      .send(EmpresaAtualRespostaSchema.parse({ empresa: { id: encontrada.id, codigo: encontrada.codigo, nome: encontrada.razao_social } }));
  });

  // os dois tipos (T-0093 §4): a função filtra; o admin do cliente vê só as empresas da sessão, também antes de escolher
  app.get('/v1/plataforma/empresas', async (req) => {
    const quem = await exigir(req);
    const bruto = await listarDoBanco(quem);
    // 0071: `em_teste` no fuso de cada empresa; o `paga` fica aqui (a tela não usa). Banco sem a 0071 = itens sem os 3 campos.
    const agora = (dep.agora ?? (() => new Date()))();
    const itens = bruto.map(({ paga, ...e }) =>
      e.teste_ate === undefined ? e : { ...e, em_teste: empresaEmTeste({ teste_ate: e.teste_ate, paga }, localIsoDate(agora, fusoDoTenantOuPadrao(e.fuso))) },
    );
    if (!dep.acoesDasEmpresas || quem.tipo !== 'super_admin') return { itens };
    // ADR 0052: junta o bloco `acoes` pelo id da empresa (aditivo; empresa sem bloco sai sem `acoes`)
    const acoes = await dep.acoesDasEmpresas(quem);
    return { itens: itens.map((e) => { const a = acoes.get(e.id); return a ? { ...e, acoes: a } : e; }) };
  });

  app.post('/v1/plataforma/empresas', async (req, reply) => {
    const quem = await exigir(req);
    // só o time da Macuxi cria ou altera empresa (RN-CORE-33/34; desenho T-0093 §4)
    if (quem.tipo !== 'super_admin') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi cadastra empresas.');
    // CNPJ com dígito errado tem código próprio (R-20261114-144000, item 3), antes da validação genérica do corpo
    const cnpjBruto = (req.body as { cnpj?: unknown } | null)?.cnpj;
    if (typeof cnpjBruto === 'string' && !cnpjComDigitosValidos(cnpjBruto.replace(/\D/g, ''))) {
      throw new ErroHttp(400, CODIGOS_CNPJ.invalido, 'CNPJ inválido: confira os dígitos.', { campo: 'cnpj' });
    }
    const e = dep.validar(CriarEmpresaSchema, req.body, 'corpo') as z.output<typeof CriarEmpresaSchema>;
    const { status, resposta } = await criarEmpresaNoPortal(dep, quem, e, () => exigirCnpjAtivo(req, dep.consultaCnpj, e.cnpj, reply));
    if (resposta.tenant_id) marcarPortal(req, { quem, tenantId: resposta.tenant_id });
    return reply.code(status).send(resposta);
  });

  // T-0094 fatia S: só o time da Macuxi (o admin do cliente recupera a própria senha pelo "Esqueci a senha")
  const exigirSuperAdmin = async (req: FastifyRequest, tenantId: string): Promise<AcessoPortalAutenticado> => {
    const quem = await exigir(req);
    if (quem.tipo !== 'super_admin') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Só o time da Macuxi redefine a senha do administrador.');
    marcarPortal(req, { quem, tenantId });
    return quem;
  };
  const listarAdmins = async (quem: AcessoPortalAutenticado, tenantId: string) => {
    const linhas = (await dep.fonte.adminsDaEmpresa(quem, tenantId, dep.acesso)).map((l) => {
      const x = l as Record<string, unknown>;
      return { ...x, senha_expira_em: iso(x.senha_expira_em) };
    });
    const r = ListaAdminsDaEmpresaSchema.safeParse({ itens: linhas });
    if (!r.success) throw new Error('sa_admins_da_empresa devolveu formato diferente do combinado (0042)');
    return r.data;
  };

  app.get('/v1/plataforma/empresas/:tenant_id/admins', async (req) => {
    const { tenant_id } = dep.validar(ParamsEmpresa, req.params, 'params') as z.output<typeof ParamsEmpresa>;
    const quem = await exigirSuperAdmin(req, tenant_id);
    return listarAdmins(quem, tenant_id);
  });

  app.post('/v1/plataforma/empresas/:tenant_id/admins/:usuario_id/redefinir-senha', async (req) => {
    const { tenant_id, usuario_id } = dep.validar(ParamsAdmin, req.params, 'params') as z.output<typeof ParamsAdmin>;
    const quem = await exigirSuperAdmin(req, tenant_id);
    const { email_id } = dep.validar(RedefinirSenhaAdminSchema, req.body, 'corpo') as z.output<typeof RedefinirSenhaAdminSchema>;
    const email = dep.email;
    if (!email || !email.disponivel()) {
      throw new ErroHttp(503, 'EMAIL_INDISPONIVEL', 'O envio de e-mail não está configurado: a senha não foi trocada. Fale com o suporte da Macuxi.');
    }
    const alvo = (await listarAdmins(quem, tenant_id)).itens.find((a) => a.usuario_id === usuario_id);
    if (!alvo || !alvo.ativo || alvo.bloqueado) throw new ErroHttp(404, 'USUARIO_NAO_ENCONTRADO', 'Administrador não encontrado nesta empresa.');
    const empresas = ListaEmpresasDoBancoSchema.safeParse(await dep.fonte.listarEmpresas(quem, dep.acesso));
    const empresa = empresas.success ? empresas.data.itens.find((x) => x.id === tenant_id) : undefined;
    if (!empresa) throw new ErroHttp(404, 'TENANT_NAO_ENCONTRADO', 'Empresa não encontrada ou inativa.');
    // a senha temporária só vive aqui e, cifrada, na carga do e-mail (RN-CORE-34); ao banco vai o hash
    const temporaria = senha.gerarTemporaria();
    const carga = CargaEmailSchema.parse({
      para: alvo.email,
      dados: {
        nome: alvo.nome,
        empresa_nome: empresa.razao_social,
        login: alvo.email,
        senha: temporaria,
        validade_horas: VALIDADE_SENHA_PROVISORIA_HORAS,
        // admin que não entra no portal (admin + vendedor, RN-CORE-33/35) não entra no backoffice: o e-mail não o manda para lá.
        // A lista do portal não traz os outros perfis dele, então o texto fica no genérico "Entre no Macuxi" (R-20261108-131924).
        apps: alvo.entra_no_portal ? APPS_COM_LOGIN.filter((a) => perfilUsaApp('admin', a)) : [],
        motivo: 'redefinida',
        // quem redefiniu foi o suporte da Macuxi, não o admin da empresa: muda só a abertura do e-mail (🟢 R-20261108-063325)
        redefinida_por: 'macuxi',
      },
    });
    const entrada: EntradaRedefinirSenhaAdmin = {
      tenantId: tenant_id,
      usuarioId: usuario_id,
      senhaHash: await senha.hash(temporaria),
      email: alvo.email,
      emailId: email_id,
      carga: email.cifrar(carga, { id: email_id, tenant_id, modelo: 'nova_senha' }),
    };
    let bruto: unknown;
    try {
      bruto = await dep.fonte.redefinirSenhaAdmin(quem, entrada, dep.acesso);
    } catch (e) {
      const c = codigoPg(e);
      if (c === 'P0002') throw new ErroHttp(404, 'USUARIO_NAO_ENCONTRADO', 'Administrador não encontrado nesta empresa.');
      if (c === '55000') throw new ErroHttp(409, 'ADMIN_ALTERADO', 'Os dados do administrador mudaram. Atualize a lista e tente de novo.');
      if (c === '22023') throw new ErroHttp(409, 'PEDIDO_REPETIDO_DIFERENTE', 'Este pedido já foi usado para outro administrador. Tente de novo.');
      throw e;
    }
    const r = LinhaRedefinirSenhaAdminSchema.safeParse(bruto);
    if (!r.success) throw new Error('sa_redefinir_senha_admin devolveu formato diferente do combinado (0042)');
    return RedefinirSenhaAdminRespostaSchema.parse({ email_id: r.data.email_id, email: 'enfileirado', senha_expira_em: r.data.senha_expira_em.toISOString(), repetida: r.data.repetida });
  });
}
