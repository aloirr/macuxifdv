import { describe, expect, it } from 'vitest';
import type { ClienteBanco } from '../api';
import {
  CHAVE_IDEMPOTENCIA_EMAIL_RE,
  CODIGOS_EMAIL,
  CodigoEmailSchema,
  criarServicoEmailMemoria,
  enfileirarEmailContaExclusao,
  mensagemEmailContaExclusao,
  MensagemEmailContaExclusaoSchema,
  MensagemEmailSchema,
  type MensagemEmail,
  type ServicoEmail,
} from './porta';

const USUARIO = '0b6f3c2e-6d1a-4f7e-9c2b-1a2b3c4d5e6f';
const db = {} as ClienteBanco;

const mensagem = (extra: Partial<MensagemEmail> = {}): MensagemEmail => ({
  modelo: 'acesso_inicial',
  usuario_id: USUARIO,
  para: 'Joaquina.Teste@Exemplo.com.br',
  dados: {
    nome: 'Joaquina Teste',
    empresa_nome: 'Distribuidora Rio Branco',
    login: 'joaquina.teste@exemplo.com.br',
    senha: 'Prov1sor1a-Xq7',
    validade_horas: 72,
    apps: ['campo'],
  },
  chave_idempotencia: `${USUARIO}:acesso`,
  ...extra,
});

describe('porta ServicoEmail — MensagemEmail (desenho T-0094 §10)', () => {
  it('aceita a mensagem do desenho e normaliza o e-mail', () => {
    const v = MensagemEmailSchema.parse(mensagem());
    expect(v.para).toBe('joaquina.teste@exemplo.com.br');
  });

  it('RN-CORE-34: motivo obrigatório no nova_senha e proibido no acesso_inicial', () => {
    expect(() => MensagemEmailSchema.parse(mensagem({ modelo: 'nova_senha' }))).toThrowError();
    expect(MensagemEmailSchema.parse(mensagem({ modelo: 'nova_senha', dados: { ...mensagem().dados, motivo: 'esqueci' } })).modelo).toBe('nova_senha');
    expect(() => MensagemEmailSchema.parse(mensagem({ dados: { ...mensagem().dados, motivo: 'redefinida' } }))).toThrowError();
  });

  it('chave de idempotência no formato da coluna (sem @ nem espaço: nunca o e-mail)', () => {
    expect(CHAVE_IDEMPOTENCIA_EMAIL_RE.test(`${USUARIO}:redefinida:3`)).toBe(true);
    expect(() => MensagemEmailSchema.parse(mensagem({ chave_idempotencia: 'joaquina@exemplo.com.br' }))).toThrowError();
    expect(() => MensagemEmailSchema.parse(mensagem({ chave_idempotencia: 'a b' }))).toThrowError();
  });

  it('recusa campo a mais, CRLF no nome e senha com espaço nas pontas', () => {
    expect(() => MensagemEmailSchema.parse({ ...mensagem(), extra: 1 })).toThrowError();
    expect(() => MensagemEmailSchema.parse(mensagem({ dados: { ...mensagem().dados, nome: 'Ana\r\nBcc: x@y.z' } }))).toThrowError();
    expect(() => MensagemEmailSchema.parse(mensagem({ dados: { ...mensagem().dados, senha: ' Senha12345' } }))).toThrowError();
  });

  it('códigos com prefixo EMAIL_ e únicos', () => {
    const lista = Object.values(CODIGOS_EMAIL);
    expect(new Set(lista).size).toBe(lista.length);
    for (const c of lista) {
      expect(c).toMatch(/^EMAIL_[A-Z_]+$/);
      expect(CodigoEmailSchema.parse(c)).toBe(c);
    }
  });
});

describe('criarServicoEmailMemoria (contexto falso dos módulos)', () => {
  it('guarda a mensagem validada; a mesma chave não gera 2º e-mail', async () => {
    const s = criarServicoEmailMemoria();
    expect(await s.enfileirar(db, mensagem())).toBe('enfileirado');
    expect(await s.enfileirar(db, mensagem())).toBe('enfileirado');
    expect(s.enviados).toHaveLength(1);
  });

  it('desligado: indisponivel sem gravar', async () => {
    const s = criarServicoEmailMemoria({ disponivel: false });
    expect(s.disponivel()).toBe(false);
    expect(await s.enfileirar(db, mensagem())).toBe('indisponivel');
    expect(s.enviados).toHaveLength(0);
    s.ligar(true);
    expect(await s.enfileirar(db, mensagem())).toBe('enfileirado');
  });

  it('mensagem inválida lança (a rota desfaz a transação)', async () => {
    const s = criarServicoEmailMemoria();
    await expect(s.enfileirar(db, mensagem({ usuario_id: 'x' }))).rejects.toThrowError();
  });
});

describe('RN-CORE-97 — e-mails da exclusão da conta pela porta', () => {
  const PEDIDO = '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const base = { pedido_id: PEDIDO, usuario_id: USUARIO, para: 'Joaquina.Teste@Exemplo.com.br', empresa_nome: 'Distribuidora Exemplo' };

  it('mensagemEmailContaExclusao: chave conta_exclusao:<pedido>:<fato>; executada sem nome; motivo só na recusa', () => {
    expect(mensagemEmailContaExclusao({ ...base, modelo: 'conta_exclusao_recebida', nome: 'Joaquina' })).toEqual({
      modelo: 'conta_exclusao_recebida',
      usuario_id: USUARIO,
      para: base.para,
      dados: { nome: 'Joaquina', empresa_nome: 'Distribuidora Exemplo' },
      chave_idempotencia: `conta_exclusao:${PEDIDO}:recebida`,
    });
    const recusada = mensagemEmailContaExclusao({ ...base, modelo: 'conta_exclusao_recusada', motivo_recusa: 'Há pedidos em aberto.' });
    expect(recusada.dados).toEqual({ nome: '', empresa_nome: 'Distribuidora Exemplo', motivo_recusa: 'Há pedidos em aberto.' });
    expect(recusada.chave_idempotencia).toBe(`conta_exclusao:${PEDIDO}:recusada`);
    const executada = mensagemEmailContaExclusao({ ...base, modelo: 'conta_exclusao_executada' });
    expect(executada.dados).toEqual({ nome: '', empresa_nome: 'Distribuidora Exemplo' });
    for (const m of [recusada, executada]) expect(MensagemEmailContaExclusaoSchema.parse(m).para).toBe('joaquina.teste@exemplo.com.br');
  });

  it('enfileirarEmailContaExclusao: grava uma vez por pedido e modelo; sem porta, sem método ou desligada = indisponivel', async () => {
    const s = criarServicoEmailMemoria();
    expect(await enfileirarEmailContaExclusao(s, db, { ...base, modelo: 'conta_exclusao_executada' })).toBe('enfileirado');
    expect(await enfileirarEmailContaExclusao(s, db, { ...base, modelo: 'conta_exclusao_executada' })).toBe('enfileirado');
    expect(await enfileirarEmailContaExclusao(s, db, { ...base, modelo: 'conta_exclusao_recusada', motivo_recusa: 'Há pedidos em aberto.' })).toBe('enfileirado');
    expect(s.enviadosContaExclusao.map((m) => m.modelo)).toEqual(['conta_exclusao_executada', 'conta_exclusao_recusada']);
    expect(s.enviados).toHaveLength(0);

    const antigo: ServicoEmail = { disponivel: () => true, enfileirar: async () => 'enfileirado' };
    expect(await enfileirarEmailContaExclusao(antigo, db, { ...base, modelo: 'conta_exclusao_recebida' })).toBe('indisponivel');
    expect(await enfileirarEmailContaExclusao(null, db, { ...base, modelo: 'conta_exclusao_recebida' })).toBe('indisponivel');
    s.ligar(false);
    expect(await enfileirarEmailContaExclusao(s, db, { ...base, modelo: 'conta_exclusao_recebida' })).toBe('indisponivel');
  });

  it('motivo curto na recusa lança (a decisão desfaz a transação)', async () => {
    const s = criarServicoEmailMemoria();
    await expect(enfileirarEmailContaExclusao(s, db, { ...base, modelo: 'conta_exclusao_recusada', motivo_recusa: 'curto' })).rejects.toThrowError();
    expect(s.enviadosContaExclusao).toHaveLength(0);
  });
});
