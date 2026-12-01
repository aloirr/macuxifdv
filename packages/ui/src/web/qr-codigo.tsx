import qrcode from 'qrcode-generator';

/**
 * T-0218 (docs/desenho/T-0218.md §3.5): QR code da URL na janela do link de download.
 * Gerado no navegador (a URL assinada nunca vai a serviço externo), desenhado como `<svg>` React, sem `dangerouslySetInnerHTML`.
 * Cor só por token: fundo `fill-surface` (branco) e módulos `fill-ink` (grafite); margem silenciosa de 4 módulos.
 */

/** Margem silenciosa, em módulos, em volta do código (mínimo da norma do QR). */
export const MARGEM_DO_QR = 4;

/** Matriz de módulos (true = escuro) da string, com correção M; `null` com string vazia ou longa demais para um QR. */
export function matrizDoQr(valor: string): boolean[][] | null {
  if (valor.trim() === '') return null;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(valor, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, l) => Array.from({ length: n }, (_, c) => qr.isDark(l, c)));
  } catch {
    return null;
  }
}

/** Caminho SVG com um quadrado de 1×1 por módulo escuro, já deslocado pela margem silenciosa. */
export function caminhoDoQr(matriz: boolean[][]): string {
  const partes: string[] = [];
  matriz.forEach((linha, l) =>
    linha.forEach((escuro, c) => {
      if (escuro) partes.push(`M${c + MARGEM_DO_QR} ${l + MARGEM_DO_QR}h1v1h-1z`);
    }),
  );
  return partes.join('');
}

export type PropsQrCodigo = {
  /** Texto codificado (a URL já validada por quem chama). Vazio: nada é desenhado. */
  valor: string;
  /** Nome acessível, lido pelo leitor de tela (ex.: "QR code do link de download"). */
  rotulo: string;
  /** Lado do quadrado, em px (padrão 192). */
  tamanho?: number;
  className?: string;
};

export function QrCodigo({ valor, rotulo, tamanho = 192, className }: PropsQrCodigo) {
  const matriz = matrizDoQr(valor);
  if (!matriz) return null;
  const lado = matriz.length + MARGEM_DO_QR * 2;
  return (
    <svg
      role="img"
      aria-label={rotulo}
      width={tamanho}
      height={tamanho}
      viewBox={`0 0 ${lado} ${lado}`}
      shapeRendering="crispEdges"
      className={['shrink-0', className].filter(Boolean).join(' ')}
    >
      <rect width={lado} height={lado} className="fill-surface" />
      <path d={caminhoDoQr(matriz)} className="fill-ink" />
    </svg>
  );
}
