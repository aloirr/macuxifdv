import { describe, expect, it } from 'vitest';
import {
  AutorizarSetupEntradaSchema,
  ConcluirSetupEntradaSchema,
  ConfigSmtpEntradaSchema,
  EnviarTesteSmtpRespostaSchema,
  EstadoSetupSchema,
  MENSAGEM_SMTP_ACEITA,
  ModoServidorSchema,
  StatusSmtpSchema,
  TestarConexaoSmtpRespostaSchema,
} from './setup-smtp';

describe('contratos setup e painel SMTP (@macuxi/platform-sdk)', () => {
  it('valida ModoServidorSchema e EstadoSetupSchema', () => {
    expect(ModoServidorSchema.parse('primeira_configuracao')).toBe('primeira_configuracao');
    expect(ModoServidorSchema.parse('operacao')).toBe('operacao');
    expect(ModoServidorSchema.parse('manutencao_banco')).toBe('manutencao_banco');
    expect(() => ModoServidorSchema.parse('invalido')).toThrow();

    const estado = EstadoSetupSchema.parse({
      modo: 'primeira_configuracao',
      sessao_autenticada: true,
      produto: 'fdv',
      etapas: { banco: 'ativo', smtp: 'pendente', superadmin: 'pendente' },
      banco_resumo: { host: '10.0.0.10', porta: 5432, banco: 'macuxi' },
      smtp_resumo: { status: 'pendente', escopo: 'produto', tem_senha: false },
    });
    expect(estado.produto).toBe('fdv');
    expect(estado.etapas.banco).toBe('ativo');
  });

  it('valida AutorizarSetupEntradaSchema e ConcluirSetupEntradaSchema (senha >= 8 com letras e especial)', () => {
    expect(AutorizarSetupEntradaSchema.parse({ codigo: 'ABCD-1234-EFGH' }).codigo).toBe('ABCD-1234-EFGH');
    expect(() => AutorizarSetupEntradaSchema.parse({ codigo: '123' })).toThrow();

    for (const invalida of ['curta', 'abcdefgh', '1234567!', 'a      !', 'a   b  !']) {
      expect(() =>
        ConcluirSetupEntradaSchema.parse({
          nome: 'Admin Macuxi',
          email: 'admin@macuxifdv.com.br',
          senha: invalida,
        }),
      ).toThrow();
    }

    const ok = ConcluirSetupEntradaSchema.parse({
      nome: 'Admin Macuxi',
      email: 'ADMIN@MACUXIFDV.COM.BR',
      senha: 'Macuxi!@',
    });
    expect(ok.email).toBe('admin@macuxifdv.com.br');
  });

  it('valida ConfigSmtpEntradaSchema (senha opcional na edição, porta 1..65535)', () => {
    const semSenha = ConfigSmtpEntradaSchema.parse({
      host: 'smtp.provedor.com.br',
      porta: 587,
      tls: 'starttls',
      usuario: 'envio@provedor.com.br',
      remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
      escopo: 'produto',
    });
    expect(semSenha.senha).toBeUndefined();
    expect(semSenha.escopo).toBe('produto');

    expect(() =>
      ConfigSmtpEntradaSchema.parse({
        host: 'smtp.provedor.com.br',
        porta: 70000,
        tls: 'tls',
        usuario: 'envio@provedor.com.br',
        remetente: 'nao-responda@macuxifdv.com.br',
        escopo: 'ambos',
      }),
    ).toThrow();
  });

  it('valida respostas de teste de conexão, envio de teste e StatusSmtpSchema sem senha', () => {
    const conn = TestarConexaoSmtpRespostaSchema.parse({
      ok: false,
      categoria: 'autenticacao',
      mensagem: 'Falha de autenticação SMTP (535).',
      latencia_ms: 42,
    });
    expect(conn.categoria).toBe('autenticacao');

    const envio = EnviarTesteSmtpRespostaSchema.parse({
      ok: true,
      categoria: 'ok',
      mensagem: MENSAGEM_SMTP_ACEITA,
      aceita_pelo_servidor: true,
      latencia_ms: 88,
    });
    expect(envio.mensagem).toContain('Mensagem aceita pelo servidor SMTP');
    expect(envio.aceita_pelo_servidor).toBe(true);

    const status = StatusSmtpSchema.parse({
      status: 'ativo',
      host: 'smtp.provedor.com.br',
      porta: 587,
      tls: 'starttls',
      usuario: 'envio@provedor.com.br',
      tem_senha: true,
      remetente: 'Macuxi FDV <nao-responda@macuxifdv.com.br>',
      escopo: 'produto',
      atualizado_em: '2026-12-08T02:00:00.000Z',
      ultimo_teste: {
        tipo: 'envio',
        ok: true,
        categoria: 'ok',
        mensagem: MENSAGEM_SMTP_ACEITA,
        em: '2026-12-08T02:01:00.000Z',
      },
    });
    expect(status.tem_senha).toBe(true);
    // strict() rejeita qualquer tentativa de incluir campo senha
    expect(() => StatusSmtpSchema.parse({ ...status, senha: 'vazar' })).toThrow();
  });
});
