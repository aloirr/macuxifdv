/**
 * Recuperação de senha unificada (tenant + super_admin), Cenário A/B, bloqueio 5/15 min e troca obrigatória
 * de senha temporária para super_admin (0149).
 */
import { ErroHttpModulo } from '@macuxi/platform-sdk';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ConsultarEsqueciSenhaRequestSchema,
  EsqueciSenhaRequestSchema,
  TrocarSenhaRequestSchema,
} from '../contracts';
import {
  avaliarBloqueioRecuperacao,
  decidirModoConsultaRecuperacao,
  mascararEmailRecuperacao,
  registrarFalhaRecuperacao,
  validarEmailRecuperacao,
} from '../domain';
import { criarAutenticacao } from './autenticacao';
import {
  bancoDeTeste,
  contextoPublico,
  estadoInicial,
  fabricaEmMemoria,
  hashBarato,
  SEGREDO,
  senhasDeTeste,
  type EstadoMemoria,
} from './apoio-teste';
import type { MensagemEmail, ServicoEmail } from './email';
import { criarLimiteDeFalhas } from './limite-login';
import { criarSuperAdmin } from './super-admin';
import type { RepositorioSuperAdmin } from './super-admin-repositorio';

let t0: Date;
const relogio = () => t0;

let e: EstadoMemoria;
let senhas: ReturnType<typeof senhasDeTeste>;
let auth: ReturnType<typeof criarAutenticacao>;
let enviosOutbox: MensagemEmail[];
let enviosDiretos: { destinatario: string; mensagem: MensagemEmail }[];
let servicoEmail: ServicoEmail;
const { banco } = bancoDeTeste();

interface SaEstado {
  id: string;
  nome: string;
  email: string;
  ativo: boolean;
  senha_hash: string;
  data_nascimento: string | null;
  email_recuperacao: string | null;
  recuperacao_falhas: number;
  recuperacao_bloqueado_ate: Date | null;
  senha_temporaria_hash: string | null;
  senha_temporaria_expira_em: Date | null;
  senha_temporaria_criada_em: Date | null;
  trocar_senha: boolean;
  permanente: boolean;
}

let saConta: SaEstado;
let sa: ReturnType<typeof criarSuperAdmin>;

function criarSaEmMemoria(): ReturnType<typeof criarSuperAdmin> {
  const sessaoId = '5a000000-0000-4000-8000-000000000099';
  const repo: RepositorioSuperAdmin = {
    tentativaEstado: async () => ({ falhas: 0, bloqueado_ate: null }),
    tentativaFalha: async () => ({ falhas: 1, bloqueado_ate: null }),
    tentativaSucesso: async () => undefined,
    contasParaLogin: async (email) =>
      email === saConta.email
        ? [{
            conta_id: saConta.id,
            tipo: 'super_admin',
            tenant_id: null,
            tenant_codigo: null,
            tenant_nome: null,
            senha_hash: saConta.senha_hash,
          }]
        : [],
    abrirSessao: async () => ({
      sessao_id: sessaoId,
      expira_em: new Date(t0.getTime() + 8 * 3_600_000),
    }),
    escolherEmpresa: async () => null,
    sessaoValida: async (sid) =>
      sid === sessaoId
        ? {
            tipo: 'super_admin',
            super_admin_id: saConta.id,
            tenant_id: null,
            usuario_id: null,
            expira_em: new Date(t0.getTime() + 8 * 3_600_000),
            criada_em: t0,
            ultimo_uso_em: t0,
          }
        : null,
    marcarUso: async () => t0,
    listarEmpresas: async () => [{ id: '11111111-1111-4111-8111-111111111111', codigo: 'alfa', nome: 'Alfa' }],
    revogarSessao: async () => undefined,
    quemSou: async () => ({ nome: saConta.nome, perfil: 'superadmin', cargo: null }),
    reautenticar: async () => null,
    gravarSenhaSuperAdmin: async () => false,
    reautenticarAdmin: async () => null,
    falhaSenhaAdmin: async () => ({ falhas: 0, bloqueado_ate: null }),
    gravarSenhaAdmin: async () => false,
    auditar: async () => undefined,
    recuperacaoConsultar: async (email) =>
      email === saConta.email
        ? {
            id: saConta.id,
            nome: saConta.nome,
            email: saConta.email,
            ativo: saConta.ativo,
            data_nascimento: saConta.data_nascimento,
            email_recuperacao: saConta.email_recuperacao,
            recuperacao_falhas: saConta.recuperacao_falhas,
            recuperacao_bloqueado_ate: saConta.recuperacao_bloqueado_ate,
            senha_temporaria_criada_em: saConta.senha_temporaria_criada_em,
            permanente: saConta.permanente,
          }
        : null,
    recuperacaoRegistrarFalha: async () => {
      const r = registrarFalhaRecuperacao({ falhas: saConta.recuperacao_falhas, bloqueadoAte: saConta.recuperacao_bloqueado_ate }, t0);
      saConta.recuperacao_falhas = r.falhas;
      saConta.recuperacao_bloqueado_ate = r.bloqueadoAte;
      return { falhas: r.falhas, bloqueado_ate: r.bloqueadoAte };
    },
    recuperacaoEmitirTemporaria: async (_id, hash, expiraEm, emailRec) => {
      saConta.senha_temporaria_hash = hash;
      saConta.senha_temporaria_expira_em = expiraEm;
      saConta.senha_temporaria_criada_em = t0;
      saConta.recuperacao_falhas = 0;
      saConta.recuperacao_bloqueado_ate = null;
      if (emailRec) saConta.email_recuperacao = emailRec;
      return true;
    },
    superAdminTemporariaParaLogin: async (email) =>
      email === saConta.email
        ? {
            conta_id: saConta.id,
            senha_temporaria_hash: saConta.senha_temporaria_hash,
            senha_temporaria_expira_em: saConta.senha_temporaria_expira_em,
            trocar_senha: saConta.trocar_senha,
            senha_expira_em: null,
          }
        : null,
    consumirTemporariaETrocarSenha: async (_id, novaHash) => {
      saConta.senha_hash = novaHash;
      saConta.senha_temporaria_hash = null;
      saConta.senha_temporaria_expira_em = null;
      saConta.senha_temporaria_criada_em = null;
      saConta.trocar_senha = false;
      saConta.recuperacao_falhas = 0;
      saConta.recuperacao_bloqueado_ate = null;
      return true;
    },
  };
  return criarSuperAdmin({
    repo: () => repo,
    senha: { verificar: senhas.verificar, gastar: senhas.gastar, hash: senhas.hash },
    segredo: () => SEGREDO,
  });
}

async function falha(p: Promise<unknown>): Promise<ErroHttpModulo> {
  try {
    await p;
  } catch (x) {
    expect(x).toBeInstanceOf(ErroHttpModulo);
    return x as ErroHttpModulo;
  }
  throw new Error('deveria ter falhado');
}

beforeEach(async () => {
  t0 = new Date('2026-12-16T12:00:00Z');
  e = await estadoInicial();
  senhas = senhasDeTeste();
  enviosOutbox = [];
  enviosDiretos = [];
  servicoEmail = {
    disponivel: () => true,
    enfileirar: async (_db, m) => {
      enviosOutbox.push(m);
      return 'enfileirado';
    },
    enviarDireto: async (destinatario, mensagem) => {
      enviosDiretos.push({ destinatario, mensagem });
    },
  };
  saConta = {
    id: '5a000000-0000-4000-8000-000000000001',
    nome: 'Super Admin',
    email: 'superadmin@macuxifdv.com.br',
    ativo: true,
    senha_hash: await hashBarato('Admin@1234'),
    data_nascimento: '1988-07-10',
    email_recuperacao: null,
    recuperacao_falhas: 0,
    recuperacao_bloqueado_ate: null,
    senha_temporaria_hash: null,
    senha_temporaria_expira_em: null,
    senha_temporaria_criada_em: null,
    trocar_senha: false,
    permanente: true,
  };
  sa = criarSaEmMemoria();
  auth = criarAutenticacao({
    segredo: () => SEGREDO,
    repos: fabricaEmMemoria(e),
    senhas,
    limiteLogin: criarLimiteDeFalhas(),
    limiteEsqueciIp: criarLimiteDeFalhas(50, 15 * 60_000),
    limiteEsqueciChave: criarLimiteDeFalhas(50, 60 * 60_000),
  });
});

describe('Domínio da recuperação unificada', () => {
  it('mascara e-mail, valida distinção do e-mail de acesso e bloqueia na 5ª falha por 15 min', () => {
    expect(mascararEmailRecuperacao('recupera.conta@exemplo.com.br')).toBe('rec***@exemplo.com.br');
    expect(validarEmailRecuperacao('igual@exemplo.com.br', 'igual@exemplo.com.br')).toBeTruthy();
    expect(validarEmailRecuperacao('pessoal@exemplo.com.br', 'acesso@exemplo.com.br')).toBeNull();
    expect(decidirModoConsultaRecuperacao(null)).toEqual({
      modo: 'confirmar_email',
      email_mascarado: null,
    });
    expect(decidirModoConsultaRecuperacao({ ativo: true, emailRecuperacao: 'pessoal@exemplo.com.br', dataNascimento: '1990-01-01' })).toEqual({
      modo: 'confirmar_email',
      email_mascarado: 'pes***@exemplo.com.br',
    });
    expect(decidirModoConsultaRecuperacao({ ativo: true, emailRecuperacao: null, dataNascimento: '1990-01-01' })).toEqual({
      modo: 'cadastrar_recuperacao',
      email_mascarado: null,
      possui_data_nascimento: true,
    });
    const r5 = registrarFalhaRecuperacao({ falhas: 4, bloqueadoAte: null }, t0);
    expect(r5.bloqueouAgora).toBe(true);
    expect(avaliarBloqueioRecuperacao(r5.bloqueadoAte, t0).bloqueado).toBe(true);
  });
});

describe('Recuperação unificada para super_admin (Cenário B -> Cenário A -> Troca obrigatória)', () => {
  it('Cenário B cadastra email_recuperacao, envia temporária via enviarDireto e permite troca de senha retornando destino plataforma', async () => {
    const dbPortal = {} as never;
    const consulta1 = await auth.consultarEsqueciSenha(
      { ...contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'superadmin@macuxifdv.com.br' }), banco, relogio), dbPortal },
      sa,
    );
    expect(consulta1).toEqual({ modo: 'cadastrar_recuperacao', email_mascarado: null, possui_data_nascimento: true });

    // Data errada devolve 422 e contabiliza falha
    const errData = await falha(
      auth.esqueciSenha(
        {
          ...contextoPublico(
            EsqueciSenhaRequestSchema.parse({
              email: 'superadmin@macuxifdv.com.br',
              data_nascimento: '1999-01-01',
              email_recuperacao: 'pessoal@exemplo.com.br',
            }),
            banco,
            relogio,
          ),
          email: servicoEmail,
          dbPortal,
        } as never,
        sa,
      ),
    );
    expect(errData.status).toBe(422);
    expect(saConta.recuperacao_falhas).toBe(1);

    // Data certa salva email_recuperacao e envia senha temporária via enviarDireto
    await auth.esqueciSenha(
      {
        ...contextoPublico(
          EsqueciSenhaRequestSchema.parse({
            email: 'superadmin@macuxifdv.com.br',
            data_nascimento: '1988-07-10',
            email_recuperacao: 'pessoal@exemplo.com.br',
          }),
          banco,
          relogio,
        ),
        email: servicoEmail,
        dbPortal,
      } as never,
      sa,
    );
    expect(saConta.email_recuperacao).toBe('pessoal@exemplo.com.br');
    expect(enviosDiretos).toHaveLength(1);
    expect(enviosDiretos[0]?.destinatario).toBe('pessoal@exemplo.com.br');
    const senhaTemp = enviosDiretos[0]!.mensagem.dados.senha;

    // Nova consulta agora cai no Cenário A (confirmar_email com máscara)
    const consulta2 = await auth.consultarEsqueciSenha(
      { ...contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'superadmin@macuxifdv.com.br' }), banco, relogio), dbPortal },
      sa,
    );
    expect(consulta2).toEqual({ modo: 'confirmar_email', email_mascarado: 'pes***@exemplo.com.br' });

    // Troca obrigatória de senha temporária para super_admin retorna { destino: 'plataforma', sessao }
    const troca = await auth.trocarSenha(
      {
        ...contextoPublico(
          TrocarSenhaRequestSchema.parse({
            email: 'superadmin@macuxifdv.com.br',
            senha_atual: senhaTemp,
            senha_nova: 'NovaSenha#2026!',
            app: 'web',
          }),
          banco,
          relogio,
        ),
        dbPortal,
      } as never,
      sa,
    );
    expect(troca).toMatchObject({
      destino: 'plataforma',
      sessao: { tipo: 'super_admin' },
    });
    expect(saConta.senha_temporaria_hash).toBeNull();
    expect(await senhas.verificar('NovaSenha#2026!', saConta.senha_hash)).toBe(true);
  });

  it('Cenário A bloqueia super_admin por 15 min após 5 e-mails de recuperação errados', async () => {
    saConta.email_recuperacao = 'certo@exemplo.com.br';
    const dbPortal = {} as never;
    for (let i = 0; i < 4; i++) {
      const err = await falha(
        auth.esqueciSenha(
          {
            ...contextoPublico(
              EsqueciSenhaRequestSchema.parse({ email: 'superadmin@macuxifdv.com.br', email_recuperacao: 'errado@exemplo.com.br' }),
              banco,
              relogio,
            ),
            email: servicoEmail,
            dbPortal,
          } as never,
          sa,
        ),
      );
      expect(err.status).toBe(422);
    }
    const err5 = await falha(
      auth.esqueciSenha(
        {
          ...contextoPublico(
            EsqueciSenhaRequestSchema.parse({ email: 'superadmin@macuxifdv.com.br', email_recuperacao: 'errado@exemplo.com.br' }),
            banco,
            relogio,
          ),
          email: servicoEmail,
          dbPortal,
        } as never,
        sa,
      ),
    );
    expect(err5.status).toBe(429);
    expect(enviosDiretos).toHaveLength(0);
  });

  it('anti-enumeração: e-mail inexistente devolve confirmar_email com email_mascarado null', async () => {
    const consulta = await auth.consultarEsqueciSenha(
      { ...contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'ninguem@exemplo.com.br' }), banco, relogio), dbPortal: {} as never },
      sa,
    );
    expect(consulta).toEqual({ modo: 'confirmar_email', email_mascarado: null });
  });
});

describe('Recuperação unificada para usuário de tenant (Cenário B -> Cenário A)', () => {
  it('Cenário B valida data_nascimento, grava email_recuperacao e enfileira na outbox para o email_recuperacao', async () => {
    const u = e.usuarios.get('u-vend')!;
    u.data_nascimento = '1992-03-20';
    u.email_recuperacao = null;

    const consulta1 = await auth.consultarEsqueciSenha(
      contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: u.email }), banco, relogio),
    );
    expect(consulta1).toEqual({ modo: 'cadastrar_recuperacao', email_mascarado: null, possui_data_nascimento: true });

    await auth.esqueciSenha({
      ...contextoPublico(
        EsqueciSenhaRequestSchema.parse({
          email: u.email,
          data_nascimento: '1992-03-20',
          email_recuperacao: 'pessoal.vend@exemplo.com.br',
        }),
        banco,
        relogio,
      ),
      email: servicoEmail,
    } as never);

    expect(u.email_recuperacao).toBe('pessoal.vend@exemplo.com.br');
    expect(enviosOutbox).toHaveLength(1);
    expect(enviosOutbox[0]?.para).toBe('pessoal.vend@exemplo.com.br');

    const consulta2 = await auth.consultarEsqueciSenha(
      contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: u.email }), banco, relogio),
    );
    expect(consulta2).toEqual({ modo: 'confirmar_email', email_mascarado: 'pes***@exemplo.com.br' });
  });

  it('rejeita quando data_nascimento vem sem email_recuperacao e protege caminho legado contra bloqueio e desvio de destino', async () => {
    expect(
      EsqueciSenhaRequestSchema.safeParse({ email: 'vendedor@alfa.com', data_nascimento: '1992-03-20' }).success,
    ).toBe(false);

    const err422 = await falha(
      auth.esqueciSenha({
        ...contextoPublico({ email: 'vendedor@alfa.com', data_nascimento: '1992-03-20' }, banco, relogio),
        email: servicoEmail,
      } as never),
    );
    expect(err422.status).toBe(422);

    const u = e.usuarios.get('u-vend')!;
    u.email_recuperacao = 'destino.rec@exemplo.com.br';
    u.recuperacao_bloqueado_ate = new Date(t0.getTime() + 10 * 60_000);

    const err429 = await falha(
      auth.esqueciSenha({
        ...contextoPublico({ email: u.email }, banco, relogio),
        email: servicoEmail,
      } as never),
    );
    expect(err429.status).toBe(429);
    expect(enviosOutbox).toHaveLength(0);

    u.recuperacao_bloqueado_ate = null;
    await auth.esqueciSenha({
      ...contextoPublico({ email: u.email }, banco, relogio),
      email: servicoEmail,
    } as never);
    expect(enviosOutbox).toHaveLength(1);
    expect(enviosOutbox[0]?.para).toBe('destino.rec@exemplo.com.br');
  });

  it('se enviarDireto falhar no SMTP, não grava senha temporária nem email_recuperacao no super_admin', async () => {
    const emailComFalha: ServicoEmail = {
      ...servicoEmail,
      enviarDireto: async () => {
        throw new Error('SMTP fora do ar');
      },
    };
    await expect(
      auth.esqueciSenha(
        {
          ...contextoPublico(
            EsqueciSenhaRequestSchema.parse({
              email: 'superadmin@macuxifdv.com.br',
              data_nascimento: '1988-07-10',
              email_recuperacao: 'pessoal@exemplo.com.br',
            }),
            banco,
            relogio,
          ),
          email: emailComFalha,
          dbPortal: {} as never,
        } as never,
        sa,
      ),
    ).rejects.toThrow('SMTP fora do ar');
    expect(saConta.email_recuperacao).toBeNull();
    expect(saConta.senha_temporaria_hash).toBeNull();
  });

  it('consultarEsqueciSenha contabiliza rate limit por IP para bloquear varredura de múltiplos e-mails', async () => {
    const authLimiteCurto = criarAutenticacao({
      segredo: () => SEGREDO,
      repos: fabricaEmMemoria(e),
      senhas,
      limiteLogin: criarLimiteDeFalhas(),
      limiteEsqueciIp: criarLimiteDeFalhas(2, 15 * 60_000),
      limiteEsqueciChave: criarLimiteDeFalhas(50, 60 * 60_000),
    });
    await authLimiteCurto.consultarEsqueciSenha(
      contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'a@exemplo.com.br' }), banco, relogio, '10.0.0.9'),
    );
    await authLimiteCurto.consultarEsqueciSenha(
      contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'b@exemplo.com.br' }), banco, relogio, '10.0.0.9'),
    );
    const err429 = await falha(
      authLimiteCurto.consultarEsqueciSenha(
        contextoPublico(ConsultarEsqueciSenhaRequestSchema.parse({ email: 'c@exemplo.com.br' }), banco, relogio, '10.0.0.9'),
      ),
    );
    expect(err429.status).toBe(429);
  });

  it('trocarSenha cede ao fluxo de tenant sem bloquear super_admin quando ambos compartilham o e-mail e SA não tem temporária correspondente', async () => {
    const u = e.usuarios.get('u-vend')!;
    saConta.email = u.email;
    saConta.senha_temporaria_hash = null;
    u.senha_hash = await hashBarato('Tenant#1234');

    const res = await auth.trocarSenha(
      {
        ...contextoPublico(
          TrocarSenhaRequestSchema.parse({
            email: u.email,
            senha_atual: 'Tenant#1234',
            senha_nova: 'TenantNova#2026!',
            app: 'campo',
          }),
          banco,
          relogio,
        ),
        dbPortal: {} as never,
      } as never,
      sa,
    );
    expect('destino' in res).toBe(false);
  });
});
