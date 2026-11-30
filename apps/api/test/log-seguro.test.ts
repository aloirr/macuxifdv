/**
 * T-0078 D-L1a (CLAUDE.md regra 8): o serializador `err` da API e do worker nunca leva `detail`, `where`, `hint`,
 * `internalQuery`, `parameters` nem a mensagem do Postgres (que pode trazer o valor) — só SQLSTATE e nomes.
 */
import { Writable } from 'node:stream';
import pg from 'pg';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { ZodError, z } from 'zod';
import { CAMPOS_SEGREDO_LOG } from '@macuxi/platform-sdk';
import { CAMINHOS_REDIGIDOS_LOG, opcoesLogger } from '../src/config';
import { ehErroPostgres, mensagemSegura, serializarErro } from '../src/log-seguro';
import { registrarMetricasWorker } from '../src/observabilidade';

const EMAIL = 'maria.pessoal@exemplo.com.br';

/** Logger real da API (opcoesLogger) gravando em memória; `texto()` devolve tudo o que saiu. */
function logEmTexto() {
  let saida = '';
  const stream = new Writable({
    write(c, _e, cb) {
      saida += String(c);
      cb();
    },
  });
  return { log: pino(opcoesLogger('trace'), stream), texto: () => saida };
}

function erroPg(code: string, mensagem: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new pg.DatabaseError(mensagem, 0, 'error'), { code, ...extra });
}

const duplicado = () =>
  erroPg('23505', 'duplicate key value violates unique constraint "cliente_contato_email_key"', {
    constraint: 'cliente_contato_email_key',
    schema: 'core',
    table: 'cliente_contato',
    routine: '_bt_check_unique',
    detail: `Key (tenant_id, email)=(0a000000-0000-4000-8000-0000000000f8, ${EMAIL}) already exists.`,
    where: `SQL function "x" statement 1 ${EMAIL}`,
    hint: EMAIL,
    internalQuery: `select '${EMAIL}'`,
    parameters: [EMAIL],
  });

describe('serializarErro (erro do Postgres)', () => {
  it('23505 com detail: só tipo, SQLSTATE, severity, constraint, schema, tabela e routine', () => {
    expect(serializarErro(duplicado())).toEqual({
      type: 'DatabaseError',
      code: '23505',
      message: 'erro do Postgres (SQLSTATE 23505)',
      constraint: 'cliente_contato_email_key',
      schema: 'core',
      table: 'cliente_contato',
      routine: '_bt_check_unique',
    });
  });

  it('22P02: a mensagem do Postgres com o valor não sai; coluna e tipo (nomes) saem', () => {
    const e = erroPg('22P02', `invalid input syntax for type uuid: "${EMAIL}"`, { column: 'cliente_id', dataType: 'uuid' });
    const s = serializarErro(e);
    expect(JSON.stringify(s)).not.toContain(EMAIL);
    expect(s).toMatchObject({ code: '22P02', column: 'cliente_id', dataType: 'uuid' });
    expect(mensagemSegura(e)).toBe('DatabaseError: erro do Postgres (SQLSTATE 22P02)');
  });

  it('erro do Postgres embrulhado em cause também passa pela regra', () => {
    const s = serializarErro(new Error('falha ao gravar', { cause: duplicado() }));
    expect(JSON.stringify(s)).not.toContain(EMAIL);
    expect(s.cause).toMatchObject({ code: '23505', constraint: 'cliente_contato_email_key' });
  });

  it('reconhece erro com SQLSTATE do driver (DatabaseError, severity ou detail); código de sistema não é do Postgres', () => {
    expect(ehErroPostgres(duplicado())).toBe(true);
    expect(ehErroPostgres(Object.assign(new Error('x'), { code: '23514', severity: 'ERROR' }))).toBe(true);
    expect(ehErroPostgres(Object.assign(new Error('x'), { code: 'EPIPE' }))).toBe(false);
    expect(ehErroPostgres(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(false);
    expect(ehErroPostgres(null)).toBe(false);
  });
});

describe('serializarErro (demais erros)', () => {
  it('Error comum: tipo, mensagem, code, statusCode e stack', () => {
    const s = serializarErro(Object.assign(new TypeError('quebrou'), { code: 'X1', statusCode: 500, segredo: EMAIL }));
    expect(s).toMatchObject({ type: 'TypeError', message: 'quebrou', code: 'X1', statusCode: 500 });
    expect(s.stack).toContain('quebrou');
    expect(JSON.stringify(s)).not.toContain(EMAIL);
  });

  it('ZodError: só caminho e código dos problemas (o valor recebido não sai)', () => {
    const r = z.object({ tipo: z.enum(['a', 'b']) }).safeParse({ tipo: EMAIL });
    const e = r.success ? new ZodError([]) : r.error;
    const s = serializarErro(e);
    expect(JSON.stringify(s)).not.toContain(EMAIL);
    expect(s.problemas).toEqual([{ caminho: 'tipo', codigo: 'invalid_enum_value' }]);
    expect(mensagemSegura(e)).toBe('ZodError: dados inválidos');
  });

  it('não-Error: só o tipo', () => {
    expect(serializarErro(EMAIL)).toEqual({ type: 'string', message: 'valor lançado que não é Error' });
  });
});

describe('logger real (opcoesLogger) e linha de métricas do worker', () => {
  it('o pino da API usa o serializador em err', () => {
    const { log, texto } = logEmTexto();
    log.error({ err: duplicado() }, 'erro não tratado');
    expect(texto()).not.toContain(EMAIL);
    expect(texto()).toContain('"constraint":"cliente_contato_email_key"');
  });

  it('banco fora no resumo da outbox: alerta BANCO_FALHA com a mensagem segura', async () => {
    const linhas: { o: object; msg: string }[] = [];
    const log = { info: (o: object, msg: string) => linhas.push({ o, msg }), warn: (o: object, msg: string) => linhas.push({ o, msg }) };
    await registrarMetricasWorker(async () => {
      throw duplicado();
    }, log);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.msg).toBe('alerta: banco');
    expect(JSON.stringify(linhas[0]!.o)).not.toContain(EMAIL);
    expect(linhas[0]!.o).toMatchObject({ alertas: ['BANCO_FALHA'], erro: 'DatabaseError: erro do Postgres (SQLSTATE 23505, cliente_contato_email_key)' });
  });
});

describe('redação do pino (T-0093 §6: login do portal e admin inicial)', () => {
  it('senha, e-mail e hash do corpo do login e do passo Empresa nunca saem no log', () => {
    const { log, texto } = logEmTexto();
    log.info({ corpo: { email: EMAIL, senha: 'Segredo#2026', admin: { email: EMAIL, nome: 'Maria', senha: 'Master#2026' } } }, 'corpo');
    log.info({ email: EMAIL, senha: 'Outra#2026', senha_hash: '$argon2id$v=19$m=1,t=1,p=1$c2FsdA$aGFzaA', admin: { senha: 'X#1aaaaa' } }, 'solto');
    expect(texto()).not.toContain(EMAIL);
    expect(texto()).not.toMatch(/Segredo#2026|Master#2026|Outra#2026|X#1aaaaa|argon2id/);
    expect(texto()).toContain('[omitido]');
  });
});

describe('redação do pino (T-0094 §12: troca de senha e e-mail transacional)', () => {
  it('senha_atual, senha_nova, destinatário e senha da mensagem de e-mail nunca saem no log', () => {
    const { log, texto } = logEmTexto();
    log.info({ corpo: { codigo_empresa: 'DEMO', email: EMAIL, senha_atual: 'Temporaria#2026', senha_nova: 'Minha-Nova#2026' } }, 'troca');
    log.info({ senha_atual: 'Solta#2026a', senha_nova: 'Solta#2026b' }, 'solto');
    log.info({ m: { para: EMAIL, dados: { login: EMAIL, senha: 'Email#2026' } } }, 'mensagem');
    expect(texto()).not.toContain(EMAIL);
    expect(texto()).not.toMatch(/Temporaria#2026|Minha-Nova#2026|Solta#2026|Email#2026/);
    expect(texto()).toContain('DEMO');
  });
});

describe('redação do pino (ADR 0061 decisão 8, RN-CORE-13: nenhuma coordenada no log)', () => {
  it('latitude, longitude e coords soltas, no 2º nível e no payload do push nunca saem', () => {
    const { log, texto } = logEmTexto();
    log.info({ latitude: -3.119027, longitude: -60.021731 }, 'solto');
    log.info({ ponto: { lat: -3.119028, lng: -60.021732, precisao_m: 12 } }, 'segundo nível');
    log.info({ item: { entidade: 'ponto_trajeto', payload: { latitude: -3.119029, longitude: -60.021733 } } }, 'push');
    log.info({ payload: { coords: { latitude: -3.11903, longitude: -60.02173 } } }, 'coords');
    expect(texto()).not.toMatch(/-3\.1190|-60\.0217/);
    expect(texto()).toContain('"precisao_m":12');
    expect(texto()).toContain('ponto_trajeto');
  });
});

describe('redação do pino (ADR 0066, RN-INT-18 proposta: credencial do ERP na busca pela API)', () => {
  it('set-cookie em lista sai como [omitido] no 2º e no 3º nível; o usuário do ERP (não é segredo) fica', () => {
    const { log, texto } = logEmTexto();
    log.info({ credencial: { usuario: 'manager' } }, '2º nível');
    log.info({ erp: { resposta: { 'set-cookie': ['B1SESSION=Nivel3-2'] } } }, '3º nível');
    log.info({ resposta: { 'set-cookie': ['B1SESSION=Nivel2-2', 'ROUTEID=Nivel2-3'] } }, 'set-cookie no 2º nível');
    expect(texto()).not.toMatch(/Nivel2-\d|Nivel3-\d/);
    expect(texto()).toContain('"usuario":"manager"');
    expect(texto()).toContain('[omitido]');
  });

  it('cada campo de CAMPOS_SEGREDO_LOG (SDK) é omitido no 2º e no 3º nível, e solto quando é identificador', () => {
    const { log, texto } = logEmTexto();
    CAMPOS_SEGREDO_LOG.forEach((campo, i) => {
      if (/^[A-Za-z_$][\w$]*$/.test(campo)) log.info({ [campo]: `Vazou-${i}-a` }, 'solto');
      log.info({ x: { [campo]: `Vazou-${i}-b` } }, '2º nível');
      log.info({ x: { y: { [campo]: `Vazou-${i}-c` } } }, '3º nível');
    });
    expect(texto()).not.toMatch(/Vazou-\d+-[abc]/);
  });

  it('a lista da API não repete caminho que o SDK já cobre', () => {
    expect(new Set(CAMINHOS_REDIGIDOS_LOG).size).toBe(CAMINHOS_REDIGIDOS_LOG.length);
  });
});

describe('redação do pino (RN-INT-23, ADR 0080: cópia da chave de API)', () => {
  it('a senha da reautenticação e a chave copiada nunca saem no log, soltas, no corpo ou na resposta; o prefixo fica', () => {
    const { log, texto } = logEmTexto();
    const CHAVE = 'mxc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';
    log.info({ senha: 'Copia#2026a', chave: CHAVE }, 'solto');
    log.info({ corpo: { senha: 'Copia#2026b' } }, 'corpo');
    log.info({ resposta: { chave: CHAVE, prefixo: 'mxc_AbCd' } }, 'resposta');
    log.info({ pedido: { corpo: { senha: 'Copia#2026c' } }, retorno: { corpo: { chave: CHAVE } } }, '3º nível');
    expect(texto()).not.toMatch(/Copia#2026|mxc_AbCdEfGh/);
    expect(texto()).toContain('"prefixo":"mxc_AbCd"');
  });
});
