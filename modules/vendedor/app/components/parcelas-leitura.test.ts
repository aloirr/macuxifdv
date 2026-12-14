import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// a tela importa react-native e não roda no Node: confere no fonte
const fonte = readFileSync(join(__dirname, 'novo-pedido-abas.tsx'), 'utf8');

describe('RN-VEN-24: campo Parcelas só leitura (ADR 0072)', () => {
  it('RN-VEN-24/25: avisa os dois campos ativos antes do envio e mantém a falta após a tentativa', () => {
    const campos = fonte.slice(fonte.indexOf('export function CardPagamento'), fonte.indexOf('export function AbaVenda'));
    const marcados = [...campos.matchAll(/<ListaSuspensa\s+testID="([^"]+)"([\s\S]*?)\/>/g)]
      .filter(([, , props]) => /\bobrigatorio\b/.test(props!));
    expect(marcados.map(([, id]) => id)).toEqual(['forma', 'prazo']);
    expect(marcados[0]?.[2]).toContain('falta={faltaForma ?? null}');
    expect(marcados[1]?.[2]).toContain('falta={faltaPrazo ?? null}');
    expect(marcados[1]?.[2]).toContain('desligado={!r.forma_pagamento_id}');
  });
  it('RN-VEN-24: Parcelas usa CampoLeitura, só quando o prazo do rascunho está na lista', () => {
    expect(fonte).toContain('parcelasComplementares(prazos, opcoesPrazo, r.prazo_pagamento_id)');
    expect(fonte).toMatch(/!semFormas && parcelas \? \(\s*<CampoLeitura testID="parcelas" rotulo="Parcelas" valor=\{parcelas\}/);
    expect(fonte).not.toContain('editable={false}');
  });
});
