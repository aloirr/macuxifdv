import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { criarSmtpFalso, portaFechada, TLS_TESTE, type SmtpFalso } from './apoio-teste';
import { enviarEmailTesteSmtp, testarConexaoSmtp } from './diagnostico-smtp';

const USUARIO = 'smtp.teste@macuxifdv.com.br';
const SENHA_SECRETA = 'S3nh4-Ultra-Secreta-SMTP-999';
const REMETENTE = 'Macuxi FDV <nao-responda@macuxifdv.com.br>';
const DESTINATARIO = 'operador.teste@empresa.com.br';

let smtpFalso: SmtpFalso | null = null;
let servidorNet: net.Server | null = null;

afterEach(async () => {
  await smtpFalso?.fechar();
  smtpFalso = null;
  if (servidorNet) {
    await new Promise<void>((resolve) => servidorNet!.close(() => resolve()));
    servidorNet = null;
  }
});

/** Sobe um servidor SMTP mínimo em `node:net` (TCP puro em 127.0.0.1) para testar diagnóstico real em socket. */
async function criarServidorNetSmtp(respostas: Partial<Record<'AUTH' | 'MAIL' | 'RCPT' | 'DATA' | 'CORPO', string>> = {}): Promise<{ porta: number; comandos: string[] }> {
  const comandos: string[] = [];
  const srv = net.createServer((socket) => {
    let emDados = false;
    let buf = '';
    socket.write('220 local.macuxi.test ESMTP\r\n');
    socket.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      if (emDados) {
        const fim = buf.indexOf('\r\n.\r\n');
        if (fim !== -1) {
          emDados = false;
          buf = buf.slice(fim + 5);
          socket.write(`${respostas.CORPO ?? '250 2.0.0 OK queued'}\r\n`);
        }
        return;
      }
      let idx: number;
      while ((idx = buf.indexOf('\r\n')) !== -1) {
        const linha = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const verbo = linha.split(' ')[0]?.toUpperCase() ?? '';
        comandos.push(verbo);
        if (verbo === 'EHLO' || verbo === 'HELO') {
          socket.write('250-local.macuxi.test\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (verbo === 'AUTH') {
          socket.write(`${respostas.AUTH ?? '235 2.7.0 Authentication successful'}\r\n`);
        } else if (verbo === 'MAIL') {
          socket.write(`${respostas.MAIL ?? '250 2.1.0 OK'}\r\n`);
        } else if (verbo === 'RCPT') {
          socket.write(`${respostas.RCPT ?? '250 2.1.5 OK'}\r\n`);
        } else if (verbo === 'DATA') {
          const r = respostas.DATA ?? '354 End data with <CR><LF>.<CR><LF>';
          socket.write(`${r}\r\n`);
          if (r.startsWith('354')) {
            emDados = true;
            return;
          }
        } else if (verbo === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
          return;
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  servidorNet = srv;
  const addr = srv.address() as net.AddressInfo;
  return { porta: addr.port, comandos };
}

function garantirSemVazamento(obj: unknown): void {
  const texto = JSON.stringify(obj);
  expect(texto).not.toContain(SENHA_SECRETA);
  expect(texto).not.toContain(USUARIO);
}

describe('diagnóstico SMTP separado (testarConexaoSmtp e enviarEmailTesteSmtp)', () => {
  it('testarConexaoSmtp: sucesso com TLS implícito e AUTH PLAIN (sem disparar MAIL FROM)', async () => {
    smtpFalso = await criarSmtpFalso({ tlsImplicito: true });
    const res = await testarConexaoSmtp({
      host: '127.0.0.1',
      porta: smtpFalso.porta,
      tls: 'tls',
      usuario: USUARIO,
      senha: SENHA_SECRETA,
      timeoutMs: 2_000,
      tlsOpcoes: { ca: TLS_TESTE.cert, servername: 'localhost' },
    });
    expect(res.ok).toBe(true);
    expect(res.categoria).toBe('ok');
    expect(res.latencia_ms).toBeGreaterThanOrEqual(0);
    expect(smtpFalso.comandos).toContain('AUTH PLAIN ***');
    expect(smtpFalso.comandos.some((c) => c.startsWith('MAIL'))).toBe(false);
    garantirSemVazamento(res);
  });

  it('testarConexaoSmtp: falha DNS separada de rede/porta', async () => {
    const res = await testarConexaoSmtp({
      host: 'smtp.inexistente.invalid',
      porta: 587,
      tls: 'starttls',
      usuario: USUARIO,
      senha: SENHA_SECRETA,
      resolverDns: async () => {
        const err = new Error('getaddrinfo ENOTFOUND') as NodeJS.ErrnoException;
        err.code = 'ENOTFOUND';
        throw err;
      },
    });
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('dns');
    garantirSemVazamento(res);
  });

  it('testarConexaoSmtp: porta recusada -> categoria rede_porta', async () => {
    const porta = await portaFechada();
    const res = await testarConexaoSmtp({
      host: '127.0.0.1',
      porta,
      tls: 'starttls',
      usuario: USUARIO,
      senha: SENHA_SECRETA,
      timeoutMs: 2_000,
    });
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('rede_porta');
    garantirSemVazamento(res);
  });

  it('testarConexaoSmtp: servidor sem STARTTLS -> categoria tls', async () => {
    const srv = await criarServidorNetSmtp();
    const res = await testarConexaoSmtp({
      host: '127.0.0.1',
      porta: srv.porta,
      tls: 'starttls',
      usuario: USUARIO,
      senha: SENHA_SECRETA,
      timeoutMs: 2_000,
    });
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('tls');
    garantirSemVazamento(res);
  });

  it('testarConexaoSmtp: erro 535 no AUTH -> categoria autenticacao sem vazar senha', async () => {
    const srv = await criarServidorNetSmtp({ AUTH: `535 5.7.8 credenciais incorretas (${SENHA_SECRETA})` });
    const res = await testarConexaoSmtp({
      host: '127.0.0.1',
      porta: srv.porta,
      tls: 'nenhum',
      permitirCredencialSemTls: true,
      usuario: USUARIO,
      senha: SENHA_SECRETA,
      timeoutMs: 2_000,
    });
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('autenticacao');
    expect(res.mensagem).toContain('535');
    garantirSemVazamento(res);
  });

  it('enviarEmailTesteSmtp: remetente rejeitado com 550 -> categoria remetente_rejeitado', async () => {
    const srv = await criarServidorNetSmtp({ MAIL: '550 5.7.1 Sender address rejected' });
    const res = await enviarEmailTesteSmtp(
      {
        host: '127.0.0.1',
        porta: srv.porta,
        tls: 'nenhum',
        permitirCredencialSemTls: true,
        usuario: USUARIO,
        senha: SENHA_SECRETA,
        remetente: REMETENTE,
        timeoutMs: 2_000,
      },
      DESTINATARIO,
    );
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('remetente_rejeitado');
    expect(res.aceita_pelo_servidor).toBe(false);
    expect(res.mensagem).toContain('550');
    garantirSemVazamento(res);
  });

  it('enviarEmailTesteSmtp: entrega aceita (250 OK) informa explicitamente "Mensagem aceita pelo servidor SMTP"', async () => {
    const srv = await criarServidorNetSmtp();
    const res = await enviarEmailTesteSmtp(
      {
        host: '127.0.0.1',
        porta: srv.porta,
        tls: 'nenhum',
        permitirCredencialSemTls: true,
        usuario: USUARIO,
        senha: SENHA_SECRETA,
        remetente: REMETENTE,
        timeoutMs: 2_000,
      },
      DESTINATARIO,
    );
    expect(res.ok).toBe(true);
    expect(res.categoria).toBe('ok');
    expect(res.aceita_pelo_servidor).toBe(true);
    expect(res.mensagem).toContain('Mensagem aceita pelo servidor SMTP');
    expect(srv.comandos).toContain('DATA');
    garantirSemVazamento(res);
  });

  it('enviarEmailTesteSmtp: exige destinatário válido -> categoria validacao', async () => {
    const res = await enviarEmailTesteSmtp(
      {
        host: '127.0.0.1',
        porta: 587,
        tls: 'starttls',
        usuario: USUARIO,
        senha: SENHA_SECRETA,
        remetente: REMETENTE,
      },
      'email-invalido',
    );
    expect(res.ok).toBe(false);
    expect(res.categoria).toBe('validacao');
    expect(res.aceita_pelo_servidor).toBe(false);
    garantirSemVazamento(res);
  });
});
