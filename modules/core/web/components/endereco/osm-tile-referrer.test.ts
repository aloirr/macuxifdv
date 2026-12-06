import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('OpenStreetMap TileLayer — Referrer-Policy (correção HTTP 403)', () => {
  const arquivos = [
    resolve(__dirname, 'ponto-no-mapa.tsx'),
    resolve(__dirname, '../routes/route-map.tsx'),
  ];

  it('define referrerPolicy="strict-origin-when-cross-origin" em todos os TileLayer da OpenStreetMap', () => {
    for (const caminho of arquivos) {
      const codigo = readFileSync(caminho, 'utf8');
      expect(codigo, caminho).toContain('tile.openstreetmap.org');
      expect(codigo, caminho).toMatch(/<TileLayer[\s\S]*?referrerPolicy="strict-origin-when-cross-origin"[\s\S]*?\/>/);
    }
  });
});
