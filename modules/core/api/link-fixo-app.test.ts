import { criarServicoPacotesMemoria, SERVICO_PACOTES_DESLIGADO, type ContextoPublico, type ServicoPacotes } from '@macuxi/platform-sdk';
import { describe, expect, it, vi } from 'vitest';
import { LIMITE_LINK_FIXO_APP } from '../domain';
import { assinarApkVigente, rotaLinkFixoApp } from './link-fixo-app';

const CAMPO = { versao: '1.0.46', arquivo: 'Campo-Oficial-v1.0.46.apk', sha256: 'b'.repeat(64), tamanho_bytes: 1000 };
const GESTAO = { versao: '1.0.46', arquivo: 'Gestao-Oficial-v1.0.46.apk' };
const LOJA_CAMPO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo';
const LOJA_GESTAO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.gestao';

/** Porta espiã: conta cada leitura do bucket (`linkDoUltimo`, `manifestoDoUltimo`). */
function espia(base: ServicoPacotes) {
  const linkDoUltimo = vi.fn(base.linkDoUltimo);
  const manifestoDoUltimo = vi.fn(base.manifestoDoUltimo ?? (() => Promise.resolve(null)));
  return { porta: { disponivel: base.disponivel, linkDoUltimo, manifestoDoUltimo } as ServicoPacotes, linkDoUltimo, manifestoDoUltimo };
}
function ctx(variante: string, o: { pacotes?: unknown; destinosApp?: Record<string, string>; logs?: unknown[] } = {}) {
  const logs = o.logs ?? [];
  return {
    params: { variante },
    pacotes: 'pacotes' in o ? o.pacotes : criarServicoPacotesMemoria({ campo: CAMPO, gestao: GESTAO }),
    destinosApp: o.destinosApp,
    log: { info: (...a: unknown[]) => logs.push(a), warn: (...a: unknown[]) => logs.push(a), error: (...a: unknown[]) => logs.push(a) },
    comTenant: () => { throw new Error('rota pública não abre tenant'); },
  } as unknown as ContextoPublico;
}
const executar = (c: ContextoPublico) => rotaLinkFixoApp.executar(c) as Promise<{ local: string }>;

describe('T-0219: rota pública do link fixo (RN-CORE-67, ADR 0086)', () => {
  it('RN-CORE-67: GET público de redirecionamento em apps/baixar/:variante, com o limite do domínio por app', () => {
    expect(rotaLinkFixoApp).toMatchObject({ metodo: 'GET', caminho: 'apps/baixar/:variante', redireciona: true });
    expect(rotaLinkFixoApp.limite).toMatchObject(LIMITE_LINK_FIXO_APP);
    const chave = rotaLinkFixoApp.limite.chave!;
    expect(chave({ params: { variante: 'campo' } } as never)).toBe('campo');
    expect(chave({ params: { variante: 'gestao' } } as never)).toBe('gestao');
  });

  it('RN-CORE-67: destino apk (padrão) devolve a URL assinada do APK vigente, de cada variante', async () => {
    const c = await executar(ctx('campo'));
    expect(c.local).toContain(CAMPO.arquivo);
    expect((await executar(ctx('gestao', { destinosApp: { gestao: 'apk' } }))).local).toContain(GESTAO.arquivo);
    expect((await executar(ctx('campo', { destinosApp: { campo: '' } }))).local).toContain(CAMPO.arquivo);
  });

  it('RN-CORE-67: a cada clique lê o ultimo.json (versão nova chega ao mesmo link, sem cache)', async () => {
    const e = espia(criarServicoPacotesMemoria({ campo: CAMPO }));
    await executar(ctx('campo', { pacotes: e.porta }));
    await executar(ctx('campo', { pacotes: e.porta }));
    expect(e.linkDoUltimo).toHaveBeenCalledTimes(2);
    const nova = criarServicoPacotesMemoria({ campo: { ...CAMPO, versao: '1.0.47', arquivo: 'Campo-Oficial-v1.0.47.apk' } });
    expect((await executar(ctx('campo', { pacotes: nova }))).local).toContain('1.0.47');
  });

  it('RN-CORE-67 (PS3): destino loja devolve a URL canônica e NÃO toca no bucket (zero chamadas na porta)', async () => {
    const e = espia(criarServicoPacotesMemoria({ campo: CAMPO, gestao: GESTAO }));
    expect((await executar(ctx('campo', { pacotes: e.porta, destinosApp: { campo: LOJA_CAMPO } }))).local).toBe(LOJA_CAMPO);
    expect((await executar(ctx('gestao', { pacotes: e.porta, destinosApp: { gestao: LOJA_GESTAO } }))).local).toBe(LOJA_GESTAO);
    expect(e.linkDoUltimo).toHaveBeenCalledTimes(0);
    expect(e.manifestoDoUltimo).toHaveBeenCalledTimes(0);
  });

  it('RN-CORE-67 (PS3): com destino loja, sem pacote e sem armazenamento ainda redireciona (404 e 503 do bucket não acontecem)', async () => {
    expect((await executar(ctx('campo', { pacotes: undefined, destinosApp: { campo: LOJA_CAMPO } }))).local).toBe(LOJA_CAMPO);
    expect((await executar(ctx('campo', { pacotes: SERVICO_PACOTES_DESLIGADO, destinosApp: { campo: LOJA_CAMPO } }))).local).toBe(LOJA_CAMPO);
  });

  it('RN-CORE-67 (PS3): a troca de destino nos dois sentidos muda só o Location', async () => {
    const pacotes = criarServicoPacotesMemoria({ campo: CAMPO });
    const antes = await executar(ctx('campo', { pacotes }));
    const loja = await executar(ctx('campo', { pacotes, destinosApp: { campo: LOJA_CAMPO } }));
    const volta = await executar(ctx('campo', { pacotes, destinosApp: { campo: 'apk' } }));
    expect(antes.local).toContain(CAMPO.arquivo);
    expect(loja.local).toBe(LOJA_CAMPO);
    expect(volta.local).toContain(CAMPO.arquivo);
  });

  it('RN-CORE-67 (PS3): destino com URL de outra variante ou de outro host é recusado com erro interno (500 sem detalhe)', async () => {
    await expect(executar(ctx('campo', { destinosApp: { campo: LOJA_GESTAO } }))).rejects.toThrow('Destino do link fixo');
    await expect(executar(ctx('campo', { destinosApp: { campo: 'https://evil.example/?id=br.com.macuxi.campo' } }))).rejects.toThrow('Destino do link fixo');
  });

  it('RN-CORE-67: variante fora da lista (inclui maiúsculas, conector e lixo) = 404 APP_NAO_ENCONTRADO, sem ler o bucket', async () => {
    const e = espia(criarServicoPacotesMemoria({ campo: CAMPO }));
    for (const v of ['conector', 'Campo', 'campo ', '', '../x', 'x'.repeat(20)])
      await expect(executar(ctx(v, { pacotes: e.porta }))).rejects.toMatchObject({ status: 404, codigo: 'APP_NAO_ENCONTRADO' });
    expect(e.linkDoUltimo).toHaveBeenCalledTimes(0);
    const params = rotaLinkFixoApp.params as { safeParse: (v: unknown) => { success: boolean } };
    expect(params.safeParse({ variante: 'x'.repeat(21) }).success).toBe(false);
    expect(params.safeParse({ variante: 'campo', extra: 1 }).success).toBe(false);
  });

  it('RN-CORE-67: sem ultimo.json 404 APP_SEM_PACOTE; sem S3 ou porta 503 ARMAZENAMENTO_INDISPONIVEL', async () => {
    await expect(executar(ctx('campo', { pacotes: criarServicoPacotesMemoria({}) }))).rejects.toMatchObject({ status: 404, codigo: 'APP_SEM_PACOTE' });
    await expect(executar(ctx('campo', { pacotes: SERVICO_PACOTES_DESLIGADO }))).rejects.toMatchObject({ status: 503, codigo: 'ARMAZENAMENTO_INDISPONIVEL' });
    await expect(executar(ctx('campo', { pacotes: undefined }))).rejects.toMatchObject({ status: 503, codigo: 'ARMAZENAMENTO_INDISPONIVEL' });
  });

  it('RN-CORE-67: nada em log nem em auditoria (a rota nem abre tenant) e o corpo não traz tenant', async () => {
    const logs: unknown[] = [];
    const r = await executar(ctx('campo', { logs }));
    expect(logs).toEqual([]);
    expect(Object.keys(r)).toEqual(['local']);
  });

  it('RN-CORE-67: assinarApkVigente devolve a variante e o LinkPacote; 429 vem do limite da API (60 por 5 min)', async () => {
    const l = await assinarApkVigente(criarServicoPacotesMemoria({ campo: CAMPO }), 'campo');
    expect(l).toMatchObject({ variante: 'campo', versao: '1.0.46' });
    expect(LIMITE_LINK_FIXO_APP).toEqual({ max: 60, janelaMs: 300_000 });
  });
});
