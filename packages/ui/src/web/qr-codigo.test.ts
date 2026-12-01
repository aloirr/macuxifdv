import { describe, expect, it } from 'vitest';
import { MARGEM_DO_QR, QrCodigo, caminhoDoQr, matrizDoQr } from './qr-codigo';

// T-0218 (docs/desenho/T-0218.md §3.5). Sem react-dom: o componente é chamado como função e a árvore é inspecionada.
type No = { type: unknown; props: Record<string, unknown> & { children?: unknown; className?: string } };

const URL_ASSINADA =
  'https://pacotes.exemplo.com/campo/macuxi-campo-1.0.46.apk?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=86400&X-Amz-Signature=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('matrizDoQr', () => {
  it('gera matriz quadrada com o localizador no canto', () => {
    const m = matrizDoQr(URL_ASSINADA)!;
    expect(m.length).toBeGreaterThanOrEqual(21);
    expect(m.every((l) => l.length === m.length)).toBe(true);
    expect(m[0]![0]).toBe(true);
    expect(m[1]![1]).toBe(false);
  });
  it('string vazia ou só espaços não gera QR', () => {
    expect(matrizDoQr('')).toBeNull();
    expect(matrizDoQr('   ')).toBeNull();
  });
  it('texto longo demais para um QR devolve null em vez de quebrar', () => {
    expect(matrizDoQr('x'.repeat(5000))).toBeNull();
  });
});

describe('caminhoDoQr', () => {
  it('desloca os módulos pela margem silenciosa de 4', () => {
    expect(MARGEM_DO_QR).toBe(4);
    expect(caminhoDoQr([[true, false], [false, true]])).toBe('M4 4h1v1h-1zM5 5h1v1h-1z');
  });
});

describe('QrCodigo', () => {
  it('desenha um svg com role img, aria-label, tamanho e margem de 4 módulos', () => {
    const svg = QrCodigo({ valor: URL_ASSINADA, rotulo: 'QR code do link de download', tamanho: 160 }) as unknown as No;
    expect(svg.type).toBe('svg');
    expect(svg.props.role).toBe('img');
    expect(svg.props['aria-label']).toBe('QR code do link de download');
    expect(svg.props.width).toBe(160);
    expect(svg.props.height).toBe(160);
    const n = matrizDoQr(URL_ASSINADA)!.length + 2 * MARGEM_DO_QR;
    expect(svg.props.viewBox).toBe(`0 0 ${n} ${n}`);
  });
  it('cores só por token: fundo surface (branco) e módulos ink (grafite)', () => {
    const svg = QrCodigo({ valor: URL_ASSINADA, rotulo: 'QR' }) as unknown as No;
    const [fundo, modulos] = svg.props.children as No[];
    expect(fundo!.props.className).toBe('fill-surface');
    expect(modulos!.props.className).toBe('fill-ink');
    expect(String(modulos!.props.d)).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(JSON.stringify(svg.props)).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
  it('tamanho padrão de 192 px', () => {
    const svg = QrCodigo({ valor: 'https://exemplo.com', rotulo: 'QR' }) as unknown as No;
    expect(svg.props.width).toBe(192);
  });
  it('não renderiza com string vazia', () => {
    expect(QrCodigo({ valor: '', rotulo: 'QR' })).toBeNull();
  });
});
