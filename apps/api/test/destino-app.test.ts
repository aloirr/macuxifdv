/**
 * T-0219 (ADR 0086, RN-CORE-67, PS3): destino do link fixo de cada app pelo ambiente (`MACUXI_APP_DESTINO_CAMPO` e
 * `MACUXI_APP_DESTINO_GESTAO`). A subida da API recusa valor inválido (sai 1 e nomeia a variável); sem as variáveis, `apk`. A CLI
 * `conferir-destino-app` usa a mesma regra e dá o mesmo resultado. Dados fictícios.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { conferirDestinoApp, destinosAppDoAmbiente } from '../src/app-versao';
import { executarConferirDestinoApp } from '../src/cli/conferir-destino-app';

const LOJA = {
  campo: 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo',
  gestao: 'https://play.google.com/store/apps/details?id=br.com.macuxi.gestao',
} as const;

const RECUSADOS_CAMPO = [
  'http://play.google.com/store/apps/details?id=br.com.macuxi.campo',
  'https://play.google.com.evil.com/store/apps/details?id=br.com.macuxi.campo',
  LOJA.gestao,
  `${LOJA.campo}&hl=pt_BR`,
  'loja',
  'APK',
  ' apk',
];

describe('destinosAppDoAmbiente', () => {
  it('sem as variáveis (ou vazias) = nenhum destino configurado (apk); valores aceitos vão crus', () => {
    expect(destinosAppDoAmbiente({})).toEqual({});
    expect(destinosAppDoAmbiente({ MACUXI_APP_DESTINO_CAMPO: '', MACUXI_APP_DESTINO_GESTAO: 'apk' })).toEqual({ campo: '', gestao: 'apk' });
    expect(destinosAppDoAmbiente({ MACUXI_APP_DESTINO_CAMPO: LOJA.campo, MACUXI_APP_DESTINO_GESTAO: LOJA.gestao })).toEqual(LOJA);
  });

  it('valor inválido = erro que nomeia a variável e o formato aceito', () => {
    for (const valor of RECUSADOS_CAMPO)
      expect(() => destinosAppDoAmbiente({ MACUXI_APP_DESTINO_CAMPO: valor }), valor).toThrow(
        `MACUXI_APP_DESTINO_CAMPO inválido: use apk ou ${LOJA.campo}`,
      );
    expect(() => destinosAppDoAmbiente({ MACUXI_APP_DESTINO_GESTAO: LOJA.campo })).toThrow(/^MACUXI_APP_DESTINO_GESTAO inválido/);
  });

  it('conferirDestinoApp devolve o destino normalizado', () => {
    expect(conferirDestinoApp('campo', undefined)).toEqual({ tipo: 'apk' });
    expect(conferirDestinoApp('gestao', LOJA.gestao)).toEqual({ tipo: 'loja', url: LOJA.gestao });
  });
});

describe('CLI conferir-destino-app', () => {
  const rodar = (args: string[]) => {
    const saida: string[] = [];
    const erro: string[] = [];
    const codigo = executarConferirDestinoApp(args, { saida: (l) => saida.push(l), erro: (l) => erro.push(l) });
    return { codigo, saida, erro };
  };

  it('aceito: imprime apk ou a URL canônica da loja e sai 0', () => {
    expect(rodar(['campo', 'apk'])).toEqual({ codigo: 0, saida: ['apk'], erro: [] });
    expect(rodar(['gestao', LOJA.gestao])).toEqual({ codigo: 0, saida: [LOJA.gestao], erro: [] });
  });

  it('os mesmos recusados da subida: sai 1, sem saída, com a mensagem da variável', () => {
    for (const valor of RECUSADOS_CAMPO) {
      const r = rodar(['campo', valor]);
      expect([r.codigo, r.saida], valor).toEqual([1, []]);
      expect(r.erro[0]).toContain('MACUXI_APP_DESTINO_CAMPO inválido');
    }
  });

  it('uso errado (variante fora da lista, argumentos faltando ou sobrando) = 2', () => {
    for (const args of [[], ['campo'], ['conector', 'apk'], ['campo', 'apk', 'x']]) expect(rodar(args).codigo, args.join(' ')).toBe(2);
  });
});

describe('subida da API (servidor.ts)', () => {
  const servidor = fileURLToPath(new URL('../src/servidor.ts', import.meta.url));
  const subir = (env: NodeJS.ProcessEnv) =>
    new Promise<{ codigo: number | null; stderr: string }>((resolve) => {
      execFile(process.execPath, ['--import', 'tsx', servidor], { env: { ...process.env, ...env }, timeout: 60_000 }, (e, _out, stderr) =>
        resolve({ codigo: e ? ((e as { code?: number }).code ?? null) : 0, stderr }),
      );
    });

  it('não sobe com MACUXI_APP_DESTINO_* inválido: sai 1 e a mensagem nomeia a variável', async () => {
    const r = await subir({ MACUXI_APP_DESTINO_CAMPO: 'apk', MACUXI_APP_DESTINO_GESTAO: LOJA.campo });
    expect(r.codigo).toBe(1);
    expect(r.stderr).toContain(`[api] MACUXI_APP_DESTINO_GESTAO inválido: use apk ou ${LOJA.gestao}`);
  }, 70_000);
});
