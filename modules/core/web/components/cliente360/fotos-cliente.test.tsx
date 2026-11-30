/**
 * RN-CORE-81 (T-0200): a seção "Fotos" do BKO (simulação docs/design/fotos-cliente-v1039.md), renderizada com react-dom/server:
 * estados 0/1/2/3 por cartão, carregando, erro, cartão escondido sem `pode_abrir`, "n de 3" e setas do ampliar.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartaoDeFotos } from '../../lib/fotos-cliente';

const estado = vi.hoisted(() => ({
  lista: { isPending: false, isError: false, isSuccess: true, data: undefined, error: null } as Record<string, unknown>,
  imagem: { isPending: false, isError: false, data: 'blob:foto' } as Record<string, unknown>,
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: readonly string[] }) => ({ ...(queryKey[1] === 'cliente-fotos' ? estado.lista : estado.imagem), refetch: vi.fn() }),
}));
vi.mock('@macuxi/platform-sdk/web', () => ({ api: vi.fn(), apiFetch: vi.fn(), errorMessage: (e: unknown) => String(e) }));

import { AmpliarFoto } from './ampliar-foto';
import { FotosCliente, GradeDeFotos } from './fotos-cliente';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const foto = (n: number, nome: string | null = 'Fulano Teste') => ({ id: U(n), arquivo_id: U(100 + n), tirada_em: `2026-11-${10 + n}T18:32:00Z`, enviado_por_nome: nome });
const cartao = (nome: string, n: number, pode_abrir = true): CartaoDeFotos => ({
  tipo_id: U(900 + n), nome, obrigatorio: false, sensivel: false, fachada: false, situacao: n ? 'tem' : 'falta', arquivo_id: n ? U(101) : null, pode_abrir,
  fotos: Array.from({ length: n }, (_, i) => foto(n - i)),
});
const html = (n: number) => renderToStaticMarkup(<GradeDeFotos cartoes={[cartao('Fachada', n)]} cliente="Cliente Teste" fuso="America/Manaus" />);
const conta = (h: string, t: string) => h.split(t).length - 1;

beforeEach(() => {
  estado.lista = { isPending: false, isError: false, isSuccess: true, data: undefined, error: null };
  estado.imagem = { isPending: false, isError: false, data: 'blob:foto' };
});

describe('RN-CORE-81: cartão por tipo, estados 0/1/2/3', () => {
  it('RN-CORE-81: 0 fotos = "Sem foto" tracejado e sem botão', () => {
    const h = html(0);
    expect(h).toContain('Sem foto');
    expect(h).toContain('border-dashed');
    expect(h).not.toContain('<button');
  });
  it('RN-CORE-81: 1 foto = só o destaque, com "Mais recente", Ampliar e legenda no fuso do tenant', () => {
    const h = html(1);
    expect(conta(h, 'fotos.destaque')).toBe(1);
    expect(conta(h, 'fotos.anterior-linha')).toBe(0);
    expect(h).toContain('Mais recente');
    expect(h).toContain('aspect-video');
    expect(h).toContain('11/11/2026 14:32 · Fulano Teste');
    expect(h).toContain('aria-label="Ampliar"');
  });
  it('RN-CORE-81: 2 fotos = destaque + 1 linha; 3 = destaque + 2 linhas, da mais nova para a mais antiga, miniatura de 64x48', () => {
    expect(conta(html(2), 'fotos.anterior-linha')).toBe(1);
    const h = html(3);
    expect(conta(h, 'fotos.anterior-linha')).toBe(2);
    expect(h.indexOf('12/11/2026')).toBeLessThan(h.indexOf('11/11/2026'));
    expect(h).toContain('h-12 w-16');
    expect(h).not.toMatch(/limite|exclu|apag/i);
  });
  it('RN-CORE-81: sem o autor, só data e hora, sem traço', () => {
    const c = { ...cartao('Fachada', 1), fotos: [foto(1, null)] };
    const h = renderToStaticMarkup(<GradeDeFotos cartoes={[c]} cliente="Cliente Teste" fuso="America/Manaus" />);
    expect(h).toContain('11/11/2026 14:32</span>');
    expect(h).not.toContain('14:32 · ');
  });
  it('RN-CORE-81: carregando da foto = retângulo no lugar; erro = "Foto indisponível" + "Tentar de novo"', () => {
    estado.imagem = { isPending: true, isError: false, data: undefined };
    expect(html(1)).toContain('fotos.carregando');
    estado.imagem = { isPending: false, isError: true, data: undefined };
    const h = html(1);
    expect(h).toContain('Foto indisponível');
    expect(h).toContain('Tentar de novo');
  });
  it('RN-CORE-81: o destaque tem uma parada de Tab só (o botão Ampliar); o que cobre a foto sai da ordem do Tab e do leitor de tela', () => {
    const h = html(1);
    const cobre = h.match(/<button[^>]*data-testid="fotos.destaque"[^>]*>/)?.[0] ?? '';
    expect(cobre).toContain('tabindex="-1"');
    expect(cobre).toContain('aria-hidden="true"');
    expect(conta(h, 'aria-label="Ampliar"')).toBe(1);
  });
  it('RN-CORE-81: 1 coluna na gaveta e 2 na ficha', () => {
    expect(html(1)).toContain('grid-cols-2');
    expect(renderToStaticMarkup(<GradeDeFotos cartoes={[cartao('Fachada', 1)]} cliente="X" fuso="America/Manaus" colunas={1} />)).toContain('grid-cols-1');
  });
});

describe('RN-CORE-81: a seção Fotos', () => {
  it('RN-CORE-38: o cartão do tipo sem pode_abrir fica escondido; sem nenhum cartão a seção some', () => {
    estado.lista = { isPending: false, isError: false, isSuccess: true, error: null, data: { itens: [cartao('Fachada', 1), cartao('CNH do sócio', 2, false)], faltam_obrigatorias: 0 } };
    const h = renderToStaticMarkup(<FotosCliente clienteId={U(1)} nomeCliente="Cliente Teste" fuso="America/Manaus" />);
    expect(h).toContain('>Fotos<');
    expect(h).toContain('Fachada');
    expect(h).not.toContain('CNH do sócio');
    estado.lista = { isPending: false, isError: false, isSuccess: true, error: null, data: { itens: [cartao('CNH do sócio', 2, false)], faltam_obrigatorias: 0 } };
    expect(renderToStaticMarkup(<FotosCliente clienteId={U(1)} nomeCliente="Cliente Teste" fuso="America/Manaus" />)).toBe('');
  });
  it('RN-CORE-81: carregando mostra retângulos neutros; erro da lista, "Tentar de novo"', () => {
    estado.lista = { isPending: true, isError: false, isSuccess: false, data: undefined, error: null };
    expect(renderToStaticMarkup(<FotosCliente clienteId={U(1)} nomeCliente="X" fuso="America/Manaus" />)).toContain('fotos.carregando-secao');
    estado.lista = { isPending: false, isError: true, isSuccess: false, data: undefined, error: new Error('falhou') };
    expect(renderToStaticMarkup(<FotosCliente clienteId={U(1)} nomeCliente="X" fuso="America/Manaus" />)).toContain('Tentar de novo');
  });
});

describe('RN-CORE-81: ampliar', () => {
  const ampliar = (n: number, inicial: number) => renderToStaticMarkup(<AmpliarFoto tipo="Fachada" cliente="Cliente Teste" fotos={cartao('Fachada', n).fotos} inicial={inicial} fuso="America/Manaus" aoFechar={() => undefined} gatilho={null} />);
  it('RN-CORE-81: "2 de 3", as duas setas no meio e o rodapé da foto', () => {
    const h = ampliar(3, 1);
    expect(h).toContain('2 de 3');
    expect(h).toContain('Foto anterior');
    expect(h).toContain('Próxima foto');
    expect(h).toContain('aria-label="Fechar"');
    expect(h).toContain('12/11/2026 14:32 · Fulano Teste');
  });
  it('RN-CORE-81: carregando e erro do ampliar têm tamanho próprio (a classe max-h/max-w deixaria 0x0)', () => {
    estado.imagem = { isPending: true, isError: false, data: undefined };
    expect(ampliar(3, 0)).toMatch(/class="[^"]*h-\[60vh\] w-full max-w-\[960px\][^"]*"[^>]*data-testid="fotos.carregando"/);
    estado.imagem = { isPending: false, isError: true, data: undefined };
    expect(ampliar(3, 0)).toMatch(/h-\[60vh\] w-full max-w-\[960px\][^"]*[^>]*data-testid="fotos.erro"/);
  });
  it('RN-CORE-81: setas somem nas pontas e, com 1 foto, não há contador nem setas', () => {
    expect(ampliar(3, 0)).not.toContain('Foto anterior');
    expect(ampliar(3, 0)).toContain('Próxima foto');
    expect(ampliar(3, 2)).not.toContain('Próxima foto');
    const um = ampliar(1, 0);
    expect(um).not.toContain(' de 1');
    expect(um).not.toContain('Foto anterior');
    expect(um).not.toContain('Próxima foto');
  });
});
