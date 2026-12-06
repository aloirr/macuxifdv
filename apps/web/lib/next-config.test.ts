import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config';

describe('apps/web/next.config — cabeçalhos de segurança e Referrer-Policy (OpenStreetMap)', () => {
  it('envia Referrer-Policy: strict-origin-when-cross-origin para permitir tiles da OpenStreetMap sem vazar caminhos nem IDs', async () => {
    const regras = await nextConfig.headers?.();
    expect(regras).toBeDefined();
    const global = regras!.find((r) => r.source === '/:path*');
    expect(global).toBeDefined();
    expect(global!.headers).toContainEqual({ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' });
    expect(global!.headers).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' });
    expect(global!.headers).toContainEqual({ key: 'X-Content-Type-Options', value: 'nosniff' });
  });
});
