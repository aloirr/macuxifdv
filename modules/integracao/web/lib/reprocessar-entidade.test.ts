import { describe, expect, it, vi } from 'vitest';
import { reprocessarEntidadeNoPortal } from './reprocessar-entidade';

const A = '0b6f0c3e-0001-4a00-8000-00000000000a';
const B = '0b6f0c3e-0002-4a00-8000-00000000000b';
const C = '0b6f0c3e-0003-4a00-8000-00000000000c';
const ok = (id: string) => ({ lote_id: id, reenfileiradas: 1, status: 'recebido' }) as never;
const erro = (codigo: string, texto: string) => Object.assign(new Error(texto), { codigo });
const msg = (e: unknown) => (e as Error).message;

describe('RN-INT-15: reprocessar o cadastro no portal, com o texto do log', () => {
  it('RN-INT-15: um lote de cada vez, na ordem recebida, e o aviso curto quando tudo passa', async () => {
    const chamar = vi.fn(async (caminho: string) => ok(caminho.includes(A) ? A : B));
    const r = await reprocessarEntidadeNoPortal({ chamar }, [A, B], msg);
    expect(chamar.mock.calls.map((c) => c[0])).toEqual([`/integracao/lotes/${A}/reprocessar`, `/integracao/lotes/${B}/reprocessar`]);
    expect(chamar).toHaveBeenCalledWith(`/integracao/lotes/${A}/reprocessar`, { method: 'POST', body: {} });
    expect(r).toEqual({ tom: 'success', texto: 'Reprocessamento iniciado.' });
  });

  it('RN-INT-15: o lote com o conteúdo expirado não para os outros; o aviso diz quantos foram e qual falhou', async () => {
    const chamar = vi.fn(async (caminho: string) => {
      if (caminho.includes(B)) throw erro('conteudo_expirado', 'Conteúdo expirado.');
      return ok(caminho.includes(A) ? A : C);
    });
    const r = await reprocessarEntidadeNoPortal({ chamar }, [A, B, C], msg);
    expect(chamar).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ tom: 'danger', texto: '2 de 3 lotes reprocessados. Falhou o lote 0b6f0c3e: Conteúdo expirado.' });
  });

  it('RN-INT-16: erro que não é do lote (limite, serviço fora) para a fila e o aviso conta o lote em que parou', async () => {
    const chamar = vi.fn(async (caminho: string) => {
      if (caminho.includes(B)) throw erro('muitas_tentativas', 'Muitas tentativas. Aguarde.');
      return ok(A);
    });
    const r = await reprocessarEntidadeNoPortal({ chamar }, [A, B, C], msg);
    expect(chamar).toHaveBeenCalledTimes(2);
    expect(r).toEqual({ tom: 'danger', texto: '1 de 3 lotes reprocessados. Falhou o lote 0b6f0c3e: Muitas tentativas. Aguarde.' });
  });
});
