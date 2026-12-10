/**
 * T-0144 — causa das quedas da 1ª abertura (relatório de bug do aparelho, 10/11): o app caía com SIGABRT em
 * `SQLiteModule.closeDatabase` ao fechar a conexão de cada transação exclusiva, porque o expo-sqlite finalizava em massa os
 * comandos que o FTS5 da busca guarda, e o `sqlite3_close` os finalizava de novo. O crash é nativo (não roda em Node); aqui
 * fica a garantia de que o banco abre SEM a finalização em massa e de que a conexão da transação herda a opção, como no
 * `withExclusiveTransactionAsync` do expo-sqlite (`{ ...db.options, useNewConnection: true }`).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
vi.mock('expo-file-system', () => ({ Directory: class {}, Paths: {} }));

import { abrirDriverCom, OPCOES_ABERTURA, type OpcoesAberturaExpo } from './sqlite-expo';

interface BancoFalso {
  execAsync(): Promise<void>;
  runAsync(): Promise<{ changes: number }>;
  getAllAsync(): Promise<never[]>;
  getFirstAsync(): Promise<null>;
  prepareAsync(): Promise<{ executeAsync(): Promise<void>; finalizeAsync(): Promise<void> }>;
  withExclusiveTransactionAsync(fn: (txn: BancoFalso) => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

/** Imita o expo-sqlite: cada transação exclusiva abre outra conexão com as opções do banco e a fecha no fim. */
function expoSqliteFalso() {
  const conexoes: { opcoes: OpcoesAberturaExpo | undefined; fechada: boolean }[] = [];
  const conexao = (opcoes: OpcoesAberturaExpo | undefined): BancoFalso => {
    const c = { opcoes, fechada: false };
    conexoes.push(c);
    const banco: BancoFalso = {
      execAsync: async () => undefined,
      runAsync: async () => ({ changes: 1 }),
      getAllAsync: async () => [],
      getFirstAsync: async () => null,
      prepareAsync: async () => ({ executeAsync: async () => undefined, finalizeAsync: async () => undefined }),
      async withExclusiveTransactionAsync(fn) {
        const txn = conexao(c.opcoes);
        try {
          await fn(txn);
        } finally {
          await txn.closeAsync();
        }
      },
      closeAsync: async () => {
        c.fechada = true;
      },
    };
    return banco;
  };
  return { conexoes, mod: { openDatabaseAsync: vi.fn(async (_nome: string, opcoes?: OpcoesAberturaExpo) => conexao(opcoes)) } };
}

describe('sqlite-expo — abertura sem a finalização em massa (T-0144)', () => {
  it('abre o banco com finalizeUnusedStatementsBeforeClosing: false', async () => {
    const { mod } = expoSqliteFalso();
    await abrirDriverCom(mod, 'macuxi-u-teste.db');
    expect(OPCOES_ABERTURA).toEqual({ finalizeUnusedStatementsBeforeClosing: false });
    expect(mod.openDatabaseAsync).toHaveBeenCalledWith('macuxi-u-teste.db', OPCOES_ABERTURA);
  });

  it('a conexão da transação exclusiva herda a opção e é fechada no fim (o fechamento que derrubava o app)', async () => {
    const { mod, conexoes } = expoSqliteFalso();
    const driver = await abrirDriverCom(mod, 'macuxi-u-teste.db');
    await driver.transacaoExclusiva(async (tx) => {
      await tx.rodar('INSERT INTO kv (chave, valor) VALUES (?, ?)', ['a', '1']);
    });
    expect(conexoes).toHaveLength(2);
    expect(conexoes[1]).toEqual({ opcoes: { finalizeUnusedStatementsBeforeClosing: false }, fechada: true });
    // a conexão principal continua aberta
    expect(conexoes[0]!.fechada).toBe(false);
  });

  it('serializa operações concorrentes na conexão principal (evita corrida JSI entre PRAGMA/escrita e leitura)', async () => {
    let ativas = 0;
    let picoAtivas = 0;
    const eventos: string[] = [];
    const aguardar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const banco: BancoFalso = {
      execAsync: async () => {
        ativas += 1;
        picoAtivas = Math.max(picoAtivas, ativas);
        eventos.push('exec:in');
        await aguardar(15);
        eventos.push('exec:out');
        ativas -= 1;
      },
      runAsync: async () => {
        ativas += 1;
        picoAtivas = Math.max(picoAtivas, ativas);
        eventos.push('run:in');
        await aguardar(10);
        eventos.push('run:out');
        ativas -= 1;
        return { changes: 1 };
      },
      getAllAsync: async () => {
        ativas += 1;
        picoAtivas = Math.max(picoAtivas, ativas);
        eventos.push('all:in');
        await aguardar(10);
        eventos.push('all:out');
        ativas -= 1;
        return [];
      },
      getFirstAsync: async () => null,
      prepareAsync: async () => ({ executeAsync: async () => undefined, finalizeAsync: async () => undefined }),
      withExclusiveTransactionAsync: async (fn) => {
        await fn(banco);
      },
      closeAsync: async () => undefined,
    };
    const driver = await abrirDriverCom({ openDatabaseAsync: vi.fn(async () => banco) }, 'macuxi-u-teste.db');
    await Promise.all([
      driver.executar('PRAGMA synchronous = FULL'),
      driver.todas('SELECT * FROM ent_pedido'),
      driver.rodar('INSERT INTO kv (chave, valor) VALUES (?, ?)', ['sync:fila', '[]']),
    ]);
    expect(picoAtivas).toBe(1);
    expect(eventos).toEqual(['exec:in', 'exec:out', 'all:in', 'all:out', 'run:in', 'run:out']);
  });

  it('recupera automaticamente reabrindo a conexão (1 tentativa) ao receber NativeDatabase.prepareAsync / shared object released', async () => {
    const pragmasAplicados: string[] = [];
    let aberturas = 0;
    const erroNativo = new Error(
      "Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: The 2nd argument cannot be cast to type class expo.modules.sqlite.NativeStatement (received class java.lang.Integer)\n→ Caused by: Cannot use shared object that was already released",
    );
    const openDatabaseAsync = vi.fn(async () => {
      const idx = ++aberturas;
      const b: BancoFalso = {
        execAsync: async () => {
          pragmasAplicados.push(`open-${idx}`);
        },
        runAsync: async () => {
          if (idx === 1) throw erroNativo;
          return { changes: 1 };
        },
        getAllAsync: async () => [],
        getFirstAsync: async () => null,
        prepareAsync: async () => ({ executeAsync: async () => undefined, finalizeAsync: async () => undefined }),
        withExclusiveTransactionAsync: async (fn) => {
          await fn(b);
        },
        closeAsync: async () => undefined,
      };
      return b;
    });
    const driver = await abrirDriverCom({ openDatabaseAsync }, 'macuxi-u-teste.db');
    const r = await driver.rodar('INSERT INTO kv (chave, valor) VALUES (?, ?)', ['sync:fila', '[1]']);
    expect(r).toEqual({ alteradas: 1 });
    expect(openDatabaseAsync).toHaveBeenCalledTimes(2);
    expect(openDatabaseAsync).toHaveBeenNthCalledWith(2, 'macuxi-u-teste.db', OPCOES_ABERTURA);
    expect(pragmasAplicados).toEqual(['open-2']);
  });

  it('não reabre a conexão em erro SQL comum nem após fechar()', async () => {
    const openDatabaseAsync = vi.fn(async () => {
      const b: BancoFalso = {
        execAsync: async () => undefined,
        runAsync: async () => {
          throw new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed');
        },
        getAllAsync: async () => {
          throw new Error('Cannot use shared object that was already released');
        },
        getFirstAsync: async () => null,
        prepareAsync: async () => ({ executeAsync: async () => undefined, finalizeAsync: async () => undefined }),
        withExclusiveTransactionAsync: async (fn) => {
          await fn(b);
        },
        closeAsync: async () => undefined,
      };
      return b;
    });
    const driver = await abrirDriverCom({ openDatabaseAsync }, 'macuxi-u-teste.db');
    await expect(driver.rodar('INSERT INTO kv VALUES (?, ?)', ['k', 'v'])).rejects.toThrow('SQLITE_CONSTRAINT');
    expect(openDatabaseAsync).toHaveBeenCalledTimes(1);

    await driver.fechar();
    await expect(driver.todas('SELECT 1')).rejects.toThrow('shared object that was already released');
    expect(openDatabaseAsync).toHaveBeenCalledTimes(1);
  });
});
